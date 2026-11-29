import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

const PWA_INSTALLED_STORAGE_KEY = 'quick_bill_2_pwa_installed_v1';

// Module-level store so multiple mounted install buttons (Login + Navbar) stay 100% synced
let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();

function notifyPromptListeners() {
  promptListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function detectElectronOrNativefier(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('electron') || ua.includes('nativefier')) return true;
  const winAny = window as unknown as { process?: { versions?: { electron?: string } } };
  return Boolean(winAny?.process?.versions?.electron);
}

export function detectStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (detectElectronOrNativefier()) return true;
  const displayStandalone =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches);
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(displayStandalone || iosStandalone);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    // Chrome/Edge only fires `beforeinstallprompt` when the app is NOT currently installed on this device.
    // Clearing the stored flag ensures uninstalling/deleting the app brings the Install button back immediately.
    try {
      localStorage.removeItem(PWA_INSTALLED_STORAGE_KEY);
    } catch {
      // ignore
    }
    notifyPromptListeners();
  });

  window.addEventListener('appinstalled', () => {
    sharedDeferredPrompt = null;
    try {
      localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    notifyPromptListeners();
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedDeferredPrompt
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandaloneApp());
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (detectStandaloneApp()) return true;
    if (sharedDeferredPrompt) return false;
    try {
      return localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isIOS, setIsIOS] = useState<boolean>(false);

  useEffect(() => {
    const syncState = () => {
      const standaloneNow = detectStandaloneApp();
      setIsStandalone(standaloneNow);
      setDeferredPrompt(sharedDeferredPrompt);

      if (standaloneNow) {
        setIsInstalled(true);
        return;
      }
      if (sharedDeferredPrompt) {
        setIsInstalled(false);
        return;
      }
      try {
        setIsInstalled(localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) === '1');
      } catch {
        setIsInstalled(false);
      }
    };

    syncState();

    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setIsIOS(isIOSDevice);

    // Check WebAPK / desktop related apps API when available
    const navAny = navigator as unknown as {
      getInstalledRelatedApps?: () => Promise<Array<{ id?: string; platform?: string; url?: string }>>;
    };
    if (typeof navAny.getInstalledRelatedApps === 'function') {
      navAny
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0 && !sharedDeferredPrompt) {
            setIsInstalled(true);
          }
        })
        .catch(() => {
          // ignore
        });
    }

    promptListeners.add(syncState);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const handleDisplayChange = () => syncState();
    mediaQuery?.addEventListener?.('change', handleDisplayChange);

    return () => {
      promptListeners.delete(syncState);
      mediaQuery?.removeEventListener?.('change', handleDisplayChange);
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const activePrompt = sharedDeferredPrompt || deferredPrompt;
    if (!activePrompt) return false;

    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === 'accepted') {
        sharedDeferredPrompt = null;
        try {
          localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, '1');
        } catch {
          // ignore
        }
        setDeferredPrompt(null);
        setIsInstalled(true);
        notifyPromptListeners();
        return true;
      }
    } catch (err) {
      console.warn('[PWA Install] Prompt cancelled or unavailable:', err);
    }
    return false;
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt) && !isStandalone && !isInstalled,
    isInstalled,
    isStandalone,
    isIOS,
    install,
  };
}
