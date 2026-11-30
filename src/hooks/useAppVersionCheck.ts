import { useCallback, useEffect, useRef, useState } from 'react';

export interface RemoteVersionManifest {
  buildId: string;
  version: string;
  builtAt: string;
}

export interface DesktopUpdateStatusEvent {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'not-available' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export function isNewerRemoteManifest(
  remote: Partial<RemoteVersionManifest> | null | undefined,
  currentBuildId: string
): remote is RemoteVersionManifest {
  if (!remote || typeof remote.buildId !== 'string') return false;
  const remoteId = remote.buildId.trim();
  const localId = String(currentBuildId || '').trim();
  if (!remoteId || !localId) return false;
  return remoteId !== localId;
}

const POLL_INTERVAL_MS = 3 * 60 * 1000;
const MIN_FOCUS_GAP_MS = 30 * 1000;

export function useAppVersionCheck(isOnline: boolean = true) {
  const currentBuildId =
    typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : 'dev-local';
  const currentVersion =
    typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '2.6.0';
  const currentBuiltAt =
    typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    (window as unknown as {
      __QUICKBILL_APP_VERSION__?: {
        buildId: string;
        version: string;
        builtAt: string;
      };
    }).__QUICKBILL_APP_VERSION__ = {
      buildId: currentBuildId,
      version: currentVersion,
      builtAt: currentBuiltAt,
    };
  }, [currentBuildId, currentVersion, currentBuiltAt]);

  const [webUpdateAvailable, setWebUpdateAvailable] = useState(false);
  const [latestBuildInfo, setLatestBuildInfo] = useState<RemoteVersionManifest | null>(null);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null);

  const [desktopUpdateState, setDesktopUpdateState] = useState<DesktopUpdateStatusEvent>({
    status: 'idle',
  });
  const [dismissedDesktopVersion, setDismissedDesktopVersion] = useState<string | null>(null);

  const lastCheckAtRef = useRef<number>(0);

  const checkForWebUpdate = useCallback(
    async (force: boolean = false) => {
      if (typeof window === 'undefined') return false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      const now = Date.now();
      if (!force && now - lastCheckAtRef.current < MIN_FOCUS_GAP_MS) {
        return false;
      }
      lastCheckAtRef.current = now;

      try {
        const res = await fetch(`/version.json?t=${now}`, {
          method: 'GET',
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
          },
        });
        if (!res.ok) return false;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json') && !ct.includes('text/json')) {
          return false;
        }
        const data = (await res.json()) as Partial<RemoteVersionManifest>;
        if (isNewerRemoteManifest(data, currentBuildId)) {
          setLatestBuildInfo(data);
          setWebUpdateAvailable(true);
          return true;
        }
      } catch {
        // Offline or transient network error — do not disturb POS workflow
      }
      return false;
    },
    [currentBuildId]
  );

  // Periodic + focus + online polling of /version.json
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const initialTimer = window.setTimeout(() => {
      void checkForWebUpdate(true);
    }, 2500);

    const intervalTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForWebUpdate(false);
      }
    }, POLL_INTERVAL_MS);

    const handleFocus = () => {
      void checkForWebUpdate(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForWebUpdate(false);
      }
    };
    const handleOnline = () => {
      void checkForWebUpdate(true);
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalTimer);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [checkForWebUpdate, isOnline]);

  // Listen to Service Worker updatefound / waiting worker in browser / PWA mode
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    let cancelled = false;
    let activeReg: ServiceWorkerRegistration | null = null;

    const handleUpdateFound = () => {
      if (!activeReg?.installing) return;
      const worker = activeReg.installing;
      worker.addEventListener('statechange', () => {
        if (
          !cancelled &&
          worker.state === 'installed' &&
          navigator.serviceWorker.controller
        ) {
          void checkForWebUpdate(true);
        }
      });
    };

    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (!reg || cancelled) return;
        activeReg = reg;
        if (reg.waiting && navigator.serviceWorker.controller) {
          void checkForWebUpdate(true);
        }
        reg.addEventListener('updatefound', handleUpdateFound);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (activeReg) {
        activeReg.removeEventListener('updatefound', handleUpdateFound);
      }
    };
  }, [checkForWebUpdate]);

  // Listen to Electron Desktop App (.exe) auto-updater events if available
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const api = (window as unknown as {
      electronAPI?: {
        onDesktopUpdateEvent?: (cb: (ev: DesktopUpdateStatusEvent) => void) => () => void;
      };
    }).electronAPI;
    if (typeof api?.onDesktopUpdateEvent !== 'function') return;

    const unsubscribe = api.onDesktopUpdateEvent((ev) => {
      if (!ev || typeof ev !== 'object') return;
      setDesktopUpdateState(ev);
      if (ev.status === 'downloaded' || ev.status === 'available') {
        setDismissedDesktopVersion(null);
      }
    });
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, []);

  const applyWebUpdate = useCallback(async () => {
    if (typeof window === 'undefined') return;
    setIsApplyingUpdate(true);
    try {
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(
          keys
            .filter(
              (k) =>
                k.startsWith('bulbul-pos-offline-') ||
                k.startsWith('quick-bill-2-offline-')
            )
            .map((k) => window.caches.delete(k))
        );
      }

      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          reg.active?.postMessage({ type: 'CLEAR_CACHE' });
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
          await reg.update().catch(() => {});
        }
      }

      const api = (window as unknown as {
        electronAPI?: { reloadIgnoringCache?: () => Promise<void> };
      }).electronAPI;

      if (typeof api?.reloadIgnoringCache === 'function') {
        await api.reloadIgnoringCache();
        return;
      }
    } catch {
      // Fallback straight to reload
    }

    window.location.reload();
  }, []);

  const installDesktopUpdate = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const api = (window as unknown as {
      electronAPI?: { installDesktopUpdate?: () => Promise<{ ok?: boolean }> };
    }).electronAPI;
    if (typeof api?.installDesktopUpdate === 'function') {
      await api.installDesktopUpdate();
    }
  }, []);

  const showWebBanner =
    webUpdateAvailable &&
    Boolean(latestBuildInfo) &&
    dismissedBuildId !== latestBuildInfo?.buildId;

  const showDesktopBanner =
    (desktopUpdateState.status === 'downloaded' ||
      desktopUpdateState.status === 'downloading' ||
      desktopUpdateState.status === 'available') &&
    dismissedDesktopVersion !== (desktopUpdateState.version || 'desktop');

  const dismissBanner = useCallback(() => {
    if (showWebBanner && latestBuildInfo?.buildId) {
      setDismissedBuildId(latestBuildInfo.buildId);
    } else if (showDesktopBanner) {
      setDismissedDesktopVersion(desktopUpdateState.version || 'desktop');
    }
  }, [showWebBanner, latestBuildInfo, showDesktopBanner, desktopUpdateState.version]);

  return {
    currentBuildId,
    webUpdateAvailable: showWebBanner,
    latestBuildInfo,
    desktopUpdateState,
    showDesktopBanner,
    isApplyingUpdate,
    checkForWebUpdate,
    applyWebUpdate,
    installDesktopUpdate,
    dismissBanner,
  };
}
