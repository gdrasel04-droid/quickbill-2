const { app, BrowserWindow, ipcMain, Menu, shell, screen, dialog, net } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createWhatsAppDesktopService } = require('./wa-service.cjs');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const SUPER_ADMIN_EMAIL = 'quickbill202@gmail.com';
let mainWindow = null;
let waService = null;
let isSuperAdminSession = false;
let isUrlSetupActive = false;
let lastUrlLoadFailed = false;
let currentTargetOrigin = '';
let updaterInitialized = false;
let desktopUpdateTimer = null;
let cachedGitHubRelease = null;
let desktopUpdatePromptedVersion = '';
let isDownloadingDesktopUpdate = false;

function sanitizeShopUrl(rawUrl) {
  let trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function getLocalBundleConfig() {
  try {
    const cfgPath = path.join(__dirname, 'config.json');
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    }
  } catch {
    // ignore
  }
  return { appUrl: '', whatsappPort: 3777 };
}

function getUserConfigPath() {
  return path.join(app.getPath('userData'), 'quickbill-desktop-config.json');
}

function readSavedShopUrl() {
  try {
    const p = getUserConfigPath();
    if (fs.existsSync(p)) {
      const data = JSON.parse(fs.readFileSync(p, 'utf8'));
      return sanitizeShopUrl(data?.appUrl);
    }
  } catch {
    // ignore
  }
  return '';
}

function writeSavedShopUrl(url) {
  const clean = sanitizeShopUrl(url);
  if (!clean) {
    throw new Error('Please enter a valid http:// or https:// URL.');
  }
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(
    getUserConfigPath(),
    JSON.stringify({ appUrl: clean, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
  return clean;
}

function resolveInitialUrl() {
  // 1. CLI arg: --url=https://... or positional https://...
  for (const arg of process.argv.slice(1)) {
    if (arg.startsWith('--url=')) {
      const u = sanitizeShopUrl(arg.slice(6));
      if (u) return u;
    } else if (/^https?:\/\//i.test(arg)) {
      const u = sanitizeShopUrl(arg);
      if (u) return u;
    }
  }
  // 2. Environment variable
  const envUrl = sanitizeShopUrl(process.env.QUICKBILL_URL);
  if (envUrl) return envUrl;
  // 3. Previously remembered user URL
  const saved = readSavedShopUrl();
  if (saved) return saved;
  // 4. Local config.json defaultUrl
  const localCfg = getLocalBundleConfig();
  return sanitizeShopUrl(localCfg.appUrl);
}

function buildUrlSetupHtml(currentUrl = '') {
  const safeCurrent = String(currentUrl || '').replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Quick BILL POS — Desktop Setup</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
    body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #0f172a, #1e3a8a); color: #0f172a; padding: 24px; }
    .card { width: 100%; max-width: 520px; background: #ffffff; border-radius: 18px; padding: 28px; box-shadow: 0 24px 60px rgba(0,0,0,0.35); }
    h1 { margin: 0 0 8px; font-size: 20px; font-weight: 800; color: #0f172a; }
    p { margin: 0 0 18px; font-size: 13px; color: #475569; line-height: 1.5; }
    label { display: block; font-size: 12px; font-weight: 700; color: #1e293b; margin-bottom: 6px; }
    input { width: 100%; padding: 12px 14px; font-size: 13px; border: 2px solid #cbd5e1; border-radius: 10px; outline: none; font-family: monospace; }
    input:focus { border-color: #2563eb; }
    button { margin-top: 14px; width: 100%; padding: 12px; border: none; border-radius: 10px; background: #059669; color: #fff; font-size: 14px; font-weight: 800; cursor: pointer; }
    button:hover { background: #047857; }
    .btn-secondary { margin-top: 8px; background: #e2e8f0; color: #0f172a; font-size: 13px; }
    .btn-secondary:hover { background: #cbd5e1; }
    .err { margin-top: 10px; color: #be123c; font-size: 12px; font-weight: 700; display: none; }
    .note { margin-top: 16px; padding: 10px 12px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; font-size: 11.5px; color: #065f46; line-height: 1.45; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Quick BILL POS — PC Desktop Launcher</h1>
    <p>Enter your POS Web App URL once below (Netlify, Vercel, Cloudflare Pages, or custom HTTPS domain). From the next launch onward, the desktop app will open your POS directly with Silent Thermal Print &amp; 1-Way WhatsApp enabled.</p>
    <label for="shopUrl">Web App URL — Netlify / Vercel / Cloudflare (https://...)</label>
    <input id="shopUrl" type="url" placeholder="https://your-shop.pages.dev or .vercel.app or .netlify.app" value="${safeCurrent}" autofocus />
    <button id="launchBtn">Save &amp; Launch POS App</button>
    ${safeCurrent ? '<button id="backBtn" type="button" class="btn-secondary">Back to Current POS App</button>' : ''}
    <div id="err" class="err"></div>
    <div class="note">
      ✓ Silent Thermal Print Bridge Active<br/>
      ✓ 1-Way Send-Only WhatsApp Local Engine Active (Port 3777)
    </div>
  </div>
  <script>
    const input = document.getElementById('shopUrl');
    const btn = document.getElementById('launchBtn');
    const backBtn = document.getElementById('backBtn');
    const errEl = document.getElementById('err');
    async function submit() {
      errEl.style.display = 'none';
      const val = (input.value || '').trim();
      try {
        const res = await window.electronAPI.setShopUrl(val);
        if (!res || !res.ok) {
          errEl.textContent = (res && res.error) || 'Invalid URL. Must start with https:// or http://';
          errEl.style.display = 'block';
        }
      } catch (e) {
        errEl.textContent = e.message || 'Failed to save URL';
        errEl.style.display = 'block';
      }
    }
    btn.addEventListener('click', submit);
    if (backBtn && window.electronAPI && typeof window.electronAPI.cancelShopUrl === 'function') {
      backBtn.addEventListener('click', () => {
        void window.electronAPI.cancelShopUrl();
      });
    }
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  </script>
</body>
</html>`;
}

function canEditShopUrl() {
  const saved = readSavedShopUrl();
  if (!saved) return true;
  if (lastUrlLoadFailed) return true;
  return isSuperAdminSession;
}

function sendDesktopUpdateStatus(payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send('quickbill:update-status', payload);
  } catch {
    // ignore
  }
}

function hasPackagedUpdateFeed() {
  try {
    return (
      Boolean(autoUpdater) &&
      app.isPackaged &&
      fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
    );
  } catch {
    return false;
  }
}

function initDesktopAutoUpdater() {
  if (updaterInitialized || !hasPackagedUpdateFeed()) return;
  updaterInitialized = true;
  try {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      sendDesktopUpdateStatus({ status: 'checking' });
    });
    autoUpdater.on('update-available', (info) => {
      sendDesktopUpdateStatus({
        status: 'available',
        version: info?.version ? String(info.version) : undefined,
      });
    });
    autoUpdater.on('update-not-available', () => {
      sendDesktopUpdateStatus({
        status: 'not-available',
        version: app.getVersion(),
      });
    });
    autoUpdater.on('download-progress', (progress) => {
      sendDesktopUpdateStatus({
        status: 'downloading',
        percent: Math.max(0, Math.min(100, Math.round(Number(progress?.percent) || 0))),
      });
    });
    autoUpdater.on('update-downloaded', (info) => {
      sendDesktopUpdateStatus({
        status: 'downloaded',
        version: info?.version ? String(info.version) : undefined,
      });
    });
    autoUpdater.on('error', (err) => {
      sendDesktopUpdateStatus({
        status: 'error',
        message: err?.message || 'Update check skipped.',
      });
    });
  } catch {
    updaterInitialized = false;
  }
}

function formatReadableReleaseDate(isoText) {
  if (!isoText) return '';
  try {
    const d = new Date(isoText);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}

function compareSemverVersions(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function isTrustedGitHubAssetUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

async function fetchLatestGitHubDesktopRelease() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const fetchFn = typeof net?.fetch === 'function' ? net.fetch.bind(net) : fetch;
    const res = await fetchFn(
      'https://api.github.com/repos/gdrasel04-droid/quickbill-2/releases/latest',
      {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'QuickBILL-POS-Desktop',
        },
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const rawTag = String(data?.tag_name || data?.name || '').trim();
    const cleanVer = rawTag.replace(/^v/i, '').trim();
    if (!cleanVer || !/^\d+(\.\d+)+/.test(cleanVer)) return null;
    const assets = Array.isArray(data?.assets) ? data.assets : [];
    const setupAsset = assets.find((a) => /setup.*\.exe$/i.test(String(a?.name || '')));
    const anyExeAsset = assets.find((a) => /\.exe$/i.test(String(a?.name || '')));
    const chosenAsset = setupAsset || anyExeAsset || null;
    const rawDownloadUrl = chosenAsset?.browser_download_url || '';
    const htmlUrl = isTrustedGitHubAssetUrl(data?.html_url)
      ? String(data.html_url)
      : 'https://github.com/gdrasel04-droid/quickbill-2/releases/latest';
    const releaseInfo = {
      version: cleanVer,
      assetName: String(chosenAsset?.name || ''),
      isSetupInstaller: Boolean(setupAsset),
      downloadUrl: isTrustedGitHubAssetUrl(rawDownloadUrl) ? rawDownloadUrl : htmlUrl,
      htmlUrl,
      publishedAt: String(data?.published_at || '').trim(),
    };
    cachedGitHubRelease = releaseInfo;
    return releaseInfo;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function downloadAndSilentInstallUpdate(ghRelease) {
  if (!ghRelease || isDownloadingDesktopUpdate) return { ok: false, reason: 'busy' };
  const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  const canSilentInstall =
    process.platform === 'win32' &&
    !isPortable &&
    ghRelease.isSetupInstaller &&
    isTrustedGitHubAssetUrl(ghRelease.downloadUrl) &&
    /\.exe(\?|$)/i.test(ghRelease.downloadUrl);

  if (!canSilentInstall) {
    const fallbackUrl = ghRelease.downloadUrl || ghRelease.htmlUrl;
    if (fallbackUrl) {
      void shell.openExternal(fallbackUrl);
    }
    return { ok: true, mode: 'external' };
  }

  isDownloadingDesktopUpdate = true;
  const safeVersion = String(ghRelease.version || 'latest').replace(/[^0-9A-Za-z._-]/g, '') || 'latest';
  const tmpExePath = path.join(os.tmpdir(), `QuickBILLPOS-Setup-${safeVersion}-${Date.now()}.exe`);
  const tmpVbsPath = path.join(os.tmpdir(), `quickbill-apply-update-${Date.now()}.vbs`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);

  try {
    sendDesktopUpdateStatus({
      status: 'downloading',
      version: ghRelease.version,
      percent: 1,
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(0.02);
    }

    const fetchFn = typeof net?.fetch === 'function' ? net.fetch.bind(net) : fetch;
    const res = await fetchFn(ghRelease.downloadUrl, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'QuickBILL-POS-Desktop',
      },
      signal: controller.signal,
    });

    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status || 'network'} while downloading installer`);
    }

    const totalBytes = Number(res.headers?.get?.('content-length') || 0);
    const reader = res.body.getReader();
    const chunks = [];
    let receivedBytes = 0;
    let lastReportedPct = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(Buffer.from(value));
        receivedBytes += value.byteLength;
        let pct = 50;
        if (totalBytes > 0) {
          pct = Math.max(1, Math.min(99, Math.round((receivedBytes / totalBytes) * 100)));
        } else {
          pct = Math.min(95, 10 + Math.floor(receivedBytes / (2 * 1024 * 1024)));
        }
        if (pct >= lastReportedPct + 3 || pct === 99) {
          lastReportedPct = pct;
          sendDesktopUpdateStatus({
            status: 'downloading',
            version: ghRelease.version,
            percent: pct,
          });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.setProgressBar(pct / 100);
          }
        }
      }
    }

    const installerBuffer = Buffer.concat(chunks);
    if (
      installerBuffer.length < 1024 * 1024 ||
      installerBuffer[0] !== 0x4d ||
      installerBuffer[1] !== 0x5a
    ) {
      throw new Error('Downloaded file is incomplete or not a valid Windows installer.');
    }

    fs.writeFileSync(tmpExePath, installerBuffer);
    sendDesktopUpdateStatus({
      status: 'downloaded',
      version: ghRelease.version,
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
    }

    const installedExePath = app.getPath('exe');
    const escVbs = (s) => String(s || '').replace(/"/g, '""');
    const vbsLines = [
      'On Error Resume Next',
      'Set shell = CreateObject("WScript.Shell")',
      'Set fso = CreateObject("Scripting.FileSystemObject")',
      `targetPid = ${Number(process.pid) || 0}`,
      `setupExe = "${escVbs(tmpExePath)}"`,
      `installedExe = "${escVbs(installedExePath)}"`,
      'Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")',
      'For i = 1 To 30',
      '  If targetPid <= 0 Or IsEmpty(wmi) Then Exit For',
      '  Set procs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId = " & targetPid)',
      '  If Err.Number <> 0 Or procs.Count = 0 Then Exit For',
      '  WScript.Sleep 400',
      'Next',
      'WScript.Sleep 500',
      'Err.Clear',
      'rc = shell.Run(Chr(34) & setupExe & Chr(34) & " /S", 1, True)',
      'If Err.Number <> 0 Or rc <> 0 Then',
      '  Err.Clear',
      '  shell.Run Chr(34) & setupExe & Chr(34), 1, True',
      'End If',
      'If fso.FileExists(installedExe) Then',
      '  shell.Run Chr(34) & installedExe & Chr(34), 1, False',
      'End If',
      'fso.DeleteFile setupExe, True',
      'fso.DeleteFile WScript.ScriptFullName, True',
      '',
    ];
    fs.writeFileSync(tmpVbsPath, vbsLines.join('\r\n'), 'utf8');

    if (desktopUpdateTimer) {
      clearInterval(desktopUpdateTimer);
      desktopUpdateTimer = null;
    }
    if (waService) {
      await Promise.race([
        waService.stop().catch(() => {}),
        new Promise((r) => setTimeout(r, 2000)),
      ]);
    }

    const child = spawn('wscript.exe', ['//B', '//Nologo', tmpVbsPath], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    child.unref();

    try {
      app.releaseSingleInstanceLock();
    } catch {
      // ignore
    }
    app.exit(0);
    return { ok: true, mode: 'silent-reinstall' };
  } catch (err) {
    try {
      if (fs.existsSync(tmpExePath)) fs.unlinkSync(tmpExePath);
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(tmpVbsPath)) fs.unlinkSync(tmpVbsPath);
    } catch {
      // ignore
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
    }
    sendDesktopUpdateStatus({
      status: 'error',
      message: err?.message || 'Desktop update download failed.',
    });
    if (mainWindow && !mainWindow.isDestroyed()) {
      const fallback = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Desktop Update Download Failed',
        message: `Could not auto-install v${ghRelease.version}`,
        detail: `${err?.message || 'Network interrupted during download.'}\n\nYou can still download the installer in your browser.`,
        buttons: ['Download in Browser', 'Cancel'],
        defaultId: 0,
        cancelId: 1,
      });
      if (fallback.response === 0 && (ghRelease.downloadUrl || ghRelease.htmlUrl)) {
        void shell.openExternal(ghRelease.downloadUrl || ghRelease.htmlUrl);
      }
    }
    return { ok: false, error: err?.message || 'Download failed' };
  } finally {
    clearTimeout(timeout);
    isDownloadingDesktopUpdate = false;
  }
}

async function getLoadedAppVersionInfo() {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  try {
    const info = await mainWindow.webContents.executeJavaScript(
      'window.__QUICKBILL_APP_VERSION__ || null',
      true
    );
    if (info && typeof info === 'object' && typeof info.buildId === 'string') {
      return {
        buildId: String(info.buildId || '').trim(),
        version: String(info.version || '').trim(),
        builtAt: String(info.builtAt || '').trim(),
      };
    }
  } catch {
    // ignore if page is not ready or setup screen is open
  }
  return null;
}

async function fetchLiveAppVersionManifest(originUrl) {
  const cleanOrigin = String(originUrl || '').trim().replace(/\/+$/, '');
  if (!cleanOrigin || !/^https?:\/\//i.test(cleanOrigin)) return null;
  const manifestUrl = `${cleanOrigin}/version.json?t=${Date.now()}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const fetchFn = typeof net?.fetch === 'function' ? net.fetch.bind(net) : fetch;
    const res = await fetchFn(manifestUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
    if (ct && !ct.includes('json')) return null;
    const data = await res.json();
    if (!data || typeof data.buildId !== 'string' || !data.buildId.trim()) return null;
    return {
      buildId: String(data.buildId).trim(),
      version: String(data.version || '').trim(),
      builtAt: String(data.builtAt || '').trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function applyLiveAppUpdateNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    await mainWindow.webContents.session.clearCache();
  } catch {
    // ignore
  }
  mainWindow.webContents.reloadIgnoringCache();
}

async function checkDesktopUpdates(interactive = false) {
  let remoteManifest = null;
  let loadedInfo = null;

  if (currentTargetOrigin) {
    [remoteManifest, loadedInfo] = await Promise.all([
      fetchLiveAppVersionManifest(currentTargetOrigin),
      getLoadedAppVersionInfo(),
    ]);
  }

  const hasWebUpdate = Boolean(
    remoteManifest &&
      remoteManifest.buildId &&
      (!loadedInfo || !loadedInfo.buildId || remoteManifest.buildId !== loadedInfo.buildId)
  );

  if (hasWebUpdate && remoteManifest) {
    const nextVer = remoteManifest.version || loadedInfo?.version || 'Latest';
    const currVer = loadedInfo?.version || app.getVersion();
    const releasedStr = formatReadableReleaseDate(remoteManifest.builtAt);

    sendDesktopUpdateStatus({
      status: 'available',
      version: nextVer,
    });

    if (interactive && mainWindow && !mainWindow.isDestroyed()) {
      const choice = await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Update Available — Quick BILL POS',
        message: `New Update Available (v${nextVer})`,
        detail: [
          loadedInfo?.version ? `Current Version: v${currVer}` : 'Current Version: Older Build',
          `Latest Version: v${nextVer}`,
          releasedStr ? `Updated: ${releasedStr}` : '',
          '',
          'Click "Update Now" to apply the latest version immediately.',
        ]
          .filter((line) => line !== undefined)
          .join('\n'),
        buttons: ['Update Now', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });

      if (choice.response === 0) {
        await applyLiveAppUpdateNow();
      }
    }
    return { ok: true, updateAvailable: true, version: nextVer };
  }

  // Also check packaged desktop shell updater silently if feed exists
  if (hasPackagedUpdateFeed()) {
    initDesktopAutoUpdater();
    try {
      const res = await autoUpdater.checkForUpdates();
      const nextDesktopVer = res?.updateInfo?.version ? String(res.updateInfo.version) : '';
      if (nextDesktopVer && compareSemverVersions(nextDesktopVer, app.getVersion()) > 0) {
        if (interactive && mainWindow && !mainWindow.isDestroyed()) {
          await dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'Update Available — Quick BILL POS',
            message: `New Desktop App Update Available (v${nextDesktopVer})`,
            detail: `Current Version: v${app.getVersion()}\nLatest Version: v${nextDesktopVer}\n\nThe new update is downloading automatically and will notify you once ready to install.`,
            buttons: ['OK'],
          });
        }
        return { ok: true, updateAvailable: true, version: nextDesktopVer };
      }
    } catch {
      // Fall through cleanly below
    }
  } else {
    // Check GitHub Releases latest version when local publish feed is disabled
    const ghRelease = await fetchLatestGitHubDesktopRelease();
    if (ghRelease && compareSemverVersions(ghRelease.version, app.getVersion()) > 0) {
      const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
      const canSilent = !isPortable && ghRelease.isSetupInstaller && process.platform === 'win32';
      sendDesktopUpdateStatus({
        status: 'available',
        version: ghRelease.version,
      });

      const shouldPrompt =
        interactive ||
        (desktopUpdatePromptedVersion !== ghRelease.version && !isDownloadingDesktopUpdate);

      if (shouldPrompt && mainWindow && !mainWindow.isDestroyed()) {
        desktopUpdatePromptedVersion = ghRelease.version;
        const releasedStr = formatReadableReleaseDate(ghRelease.publishedAt);
        const choice = await dialog.showMessageBox(mainWindow, {
          type: 'info',
          title: 'Desktop App Update Available — Quick BILL POS',
          message: `New PC App Update Available (v${ghRelease.version})`,
          detail: [
            `Current Desktop Version: v${app.getVersion()}`,
            `Latest GitHub Release: v${ghRelease.version}`,
            releasedStr ? `Released: ${releasedStr}` : '',
            '',
            canSilent
              ? 'Click "Update & Restart Now" to automatically download, install, and reopen Quick BILL POS (no browser or manual setup needed).'
              : 'Click "Download Update" to download the latest portable PC app.',
          ]
            .filter((line) => line !== undefined)
            .join('\n'),
          buttons: [canSilent ? 'Update & Restart Now' : 'Download Update', 'Later'],
          defaultId: 0,
          cancelId: 1,
        });
        if (choice.response === 0) {
          void downloadAndSilentInstallUpdate(ghRelease);
        }
      }
      return { ok: true, updateAvailable: true, version: ghRelease.version };
    }
  }

  if (interactive && mainWindow && !mainWindow.isDestroyed()) {
    if (!currentTargetOrigin) {
      await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Quick BILL POS — Check for Updates',
        message: 'Connect your Shop App URL first to check for updates.',
        buttons: ['OK'],
      });
      return { ok: false, reason: 'no-app-url' };
    }

    if (!remoteManifest) {
      await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Update Check Unavailable',
        message: 'Unable to check for updates right now.',
        detail: 'Please verify your internet connection and try again.',
        buttons: ['OK'],
      });
      return { ok: false, reason: 'network-unavailable' };
    }

    const activeVersion = remoteManifest.version || loadedInfo?.version || app.getVersion();
    const lastUpdatedStr = formatReadableReleaseDate(remoteManifest.builtAt || loadedInfo?.builtAt);
    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Quick BILL POS — Up to Date',
      message: `You are using the latest update! (v${activeVersion})`,
      detail: [
        `App Version: v${activeVersion}`,
        `Desktop Shell: v${app.getVersion()}`,
        lastUpdatedStr ? `Last Updated: ${lastUpdatedStr}` : '',
        '',
        'Everything is up to date. No new update is available right now.',
      ]
        .filter((line) => line !== undefined)
        .join('\n'),
      buttons: ['OK'],
    });
  }

  return {
    ok: Boolean(remoteManifest),
    updateAvailable: false,
    version: remoteManifest?.version || loadedInfo?.version || app.getVersion(),
  };
}

async function openTargetInMainWindow(targetUrl) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (targetUrl) {
    isUrlSetupActive = false;
    try {
      currentTargetOrigin = new URL(targetUrl).origin;
    } catch {
      currentTargetOrigin = '';
    }
    if (waService && typeof waService.setAllowedOrigin === 'function') {
      waService.setAllowedOrigin(currentTargetOrigin);
    }
    lastUrlLoadFailed = false;
    await mainWindow.loadURL(targetUrl);
  } else {
    isUrlSetupActive = true;
    currentTargetOrigin = '';
    await mainWindow.loadURL(
      'data:text/html;charset=utf-8,' + encodeURIComponent(buildUrlSetupHtml(readSavedShopUrl()))
    );
  }
  buildAppMenu();
}

function buildAppMenu() {
  const canChangeUrl = canEditShopUrl();
  const template = [
    {
      label: 'Shop App',
      submenu: [
        {
          label: 'Reload POS (F5)',
          accelerator: 'F5',
          click: () => mainWindow && mainWindow.webContents.reload(),
        },
        {
          label: 'Hard Reload (Ctrl+Shift+R)',
          accelerator: 'CmdOrCtrl+Shift+R',
          click: async () => {
            if (!mainWindow || mainWindow.isDestroyed()) return;
            try {
              await mainWindow.webContents.session.clearCache();
            } catch {
              // ignore
            }
            mainWindow.webContents.reloadIgnoringCache();
          },
        },
        {
          label: canChangeUrl
            ? 'Change Web App / Shop URL'
            : 'Change Web App / Shop URL (Super Admin Only)',
          enabled: canChangeUrl,
          click: () => {
            if (!mainWindow || !canEditShopUrl()) return;
            isUrlSetupActive = true;
            void mainWindow.loadURL(
              'data:text/html;charset=utf-8,' +
                encodeURIComponent(buildUrlSetupHtml(readSavedShopUrl()))
            );
          },
        },
        {
          label: 'Check for Updates',
          click: () => {
            void checkDesktopUpdates(true);
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit Quick BILL POS' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const localCfg = getLocalBundleConfig();
  const waPort = Number(localCfg.whatsappPort) || 3777;
  process.env.QUICKBILL_WA_PORT = String(waPort);

  const sessionsDir = path.join(app.getPath('userData'), 'wa-sessions');
  try {
    const appDataDir = app.getPath('appData');
    const candidateDirs = [
      path.join(appDataDir, 'Quick BILL POS', 'wa-sessions'),
      path.join(appDataDir, 'quick-bill-pos-desktop', 'wa-sessions'),
      path.join(appDataDir, 'Quick BILL-2', 'wa-sessions'),
    ];
    const hasActiveSessions =
      fs.existsSync(sessionsDir) &&
      fs.readdirSync(sessionsDir, { withFileTypes: true }).some((d) => d.isDirectory());
    if (!hasActiveSessions) {
      for (const oldDir of candidateDirs) {
        if (oldDir !== sessionsDir && fs.existsSync(oldDir)) {
          fs.mkdirSync(sessionsDir, { recursive: true });
          fs.cpSync(oldDir, sessionsDir, { recursive: true, force: false });
          break;
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }
  waService = createWhatsAppDesktopService(sessionsDir, waPort);
  await waService.start();

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Quick BILL POS',
    icon: path.join(__dirname, 'icon.ico'),
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: false,
    },
  });

  mainWindow.webContents.on('devtools-opened', () => {
    try {
      mainWindow.webContents.closeDevTools();
    } catch {
      // ignore
    }
  });

  buildAppMenu();

  mainWindow.webContents.on('did-start-navigation', (_event, url, _isInPlace, isMainFrame) => {
    if (!isMainFrame) return;
    const strUrl = String(url || '');
    if (isUrlSetupActive && strUrl.startsWith('data:text/html')) {
      return;
    }
    try {
      const nextOrigin = /^https?:\/\//i.test(strUrl) ? new URL(strUrl).origin : '';
      if (nextOrigin !== currentTargetOrigin) {
        if (isSuperAdminSession) {
          isSuperAdminSession = false;
          buildAppMenu();
        }
      }
    } catch {
      if (isSuperAdminSession) {
        isSuperAdminSession = false;
        buildAppMenu();
      }
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, _desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (/^https?:\/\//i.test(validatedURL || '')) {
      lastUrlLoadFailed = true;
      buildAppMenu();
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    const loadedUrl = mainWindow?.webContents?.getURL() || '';
    if (/^https?:\/\//i.test(loadedUrl) && lastUrlLoadFailed) {
      lastUrlLoadFailed = false;
      buildAppMenu();
    }
  });

  // Keep external WhatsApp Web / external http(s) links opening safely in OS browser if clicked
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const initialUrl = resolveInitialUrl();
  await openTargetInMainWindow(initialUrl);

  if (hasPackagedUpdateFeed()) {
    initDesktopAutoUpdater();
  }
  setTimeout(() => {
    void checkDesktopUpdates(false);
  }, 12000);
  desktopUpdateTimer = setInterval(() => {
    void checkDesktopUpdates(false);
  }, 4 * 60 * 60 * 1000);
}

ipcMain.handle('quickbill:set-auth-role', (_event, payload) => {
  const email = String(payload?.email || '').trim().toLowerCase();
  const requestedSuperAdmin = Boolean(payload?.isSuperAdmin);
  const nextSuperAdmin = requestedSuperAdmin && email === SUPER_ADMIN_EMAIL;
  if (isSuperAdminSession !== nextSuperAdmin) {
    isSuperAdminSession = nextSuperAdmin;
    buildAppMenu();
  }
  return { ok: true, isSuperAdmin: isSuperAdminSession };
});

ipcMain.handle('quickbill:reload-ignore-cache', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  try {
    await mainWindow.webContents.session.clearCache();
  } catch {
    // ignore
  }
  mainWindow.webContents.reloadIgnoringCache();
  return { ok: true };
});

ipcMain.handle('quickbill:check-desktop-updates', async () => {
  return checkDesktopUpdates(false);
});

ipcMain.handle('quickbill:install-desktop-update', async () => {
  if (autoUpdater && hasPackagedUpdateFeed()) {
    setImmediate(() => {
      autoUpdater.quitAndInstall();
    });
    return { ok: true };
  }
  const ghRelease = cachedGitHubRelease || (await fetchLatestGitHubDesktopRelease());
  if (ghRelease && compareSemverVersions(ghRelease.version, app.getVersion()) > 0) {
    void downloadAndSilentInstallUpdate(ghRelease);
    return { ok: true };
  }
  return { ok: false };
});

ipcMain.handle('quickbill:set-shop-url', async (_event, rawUrl) => {
  if (!canEditShopUrl()) {
    return {
      ok: false,
      error: 'Locked: Only Super Admin (quickbill202@gmail.com) can change the Shop Web App URL.',
    };
  }
  try {
    const clean = writeSavedShopUrl(rawUrl);
    await openTargetInMainWindow(clean);
    return { ok: true, url: clean };
  } catch (err) {
    return { ok: false, error: err?.message || 'Invalid URL.' };
  }
});

ipcMain.handle('quickbill:cancel-shop-url', async () => {
  const fallback = readSavedShopUrl() || resolveInitialUrl();
  if (fallback) {
    await openTargetInMainWindow(fallback);
    return { ok: true, url: fallback };
  }
  return { ok: false };
});

ipcMain.handle('quickbill:get-printers', async () => {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  try {
    const printers = await mainWindow.webContents.getPrintersAsync();
    return printers.map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      description: p.description || '',
      isDefault: Boolean(p.isDefault),
      role: classifyElectronPrinter(p),
    }));
  } catch {
    return [];
  }
});

ipcMain.handle('quickbill:open-printer-prefs', async (_event, payload) => {
  try {
    const mode = String(payload?.mode || 'preferences').toLowerCase();
    const requestedName = String(payload?.printerName || '').trim();

    if (process.platform !== 'win32') {
      return { ok: false, error: 'Printer driver preferences shortcut is available on Windows PC.' };
    }

    if (mode === 'settings' || !requestedName) {
      await shell.openExternal('ms-settings:printers');
      return { ok: true, mode: 'settings' };
    }

    const printers =
      mainWindow && !mainWindow.isDestroyed()
        ? await mainWindow.webContents.getPrintersAsync().catch(() => [])
        : [];
    const reqLower = requestedName.toLowerCase();
    const matched =
      printers.find(
        (p) =>
          String(p.name || '').trim().toLowerCase() === reqLower ||
          String(p.displayName || '').trim().toLowerCase() === reqLower
      ) ||
      printers.find((p) =>
        `${p.name || ''} ${p.displayName || ''}`.toLowerCase().includes(reqLower)
      );

    if (!matched?.name) {
      await shell.openExternal('ms-settings:printers');
      return { ok: true, mode: 'settings-fallback' };
    }

    const flag = mode === 'properties' ? '/p' : '/e';
    const child = spawn('rundll32.exe', ['printui.dll,PrintUIEntry', flag, '/n', matched.name], {
      detached: true,
      windowsHide: false,
      stdio: 'ignore',
    });
    child.unref();
    return { ok: true, mode, printerUsed: matched.name };
  } catch (err) {
    return { ok: false, error: err?.message || 'Unable to open Windows printer settings.' };
  }
});

const BARCODE_PRINTER_RE =
  /(\bzebra\b|zdesigner|\bzd\d*\b|\bgk\d+\b|\bgt\d+\b|\bgc\d+\b|\blp\d+\b|barcode|label|\bzpl\b|\btspl\b|\btsc\b|te2\d+|ttp-?\d+|godex|argox|\bsato\b|brother\s*ql|dymo|niimbot|phomemo|munbyn\s*itpp)/i;
const THERMAL_RECEIPT_RE =
  /(\bpos\d*\b|pos[-_\s]?80|pos[-_\s]?58|pos[-_\s]?76|thermal|receipt|bill\s*printer|counter\s*printer|slip\s*printer|gainscha|ga-?[ep]\d+|\be200\w*\b|xprinter|\bxp[-_\s]?\w+|80mm|58mm|72mm|76mm|2\s*inch|3\s*inch|epson\s*tm|\btm-[tm]\d*\b|bixolon|\bsrp[-_\s]?\d+\b|star\s*tsp|\btsp\d+\b|mc-?print|sewoo|\bslk[-_\s]?\w+|rongta|\brp\d+\w*\b|hoin|\bhop[-_\s]?\w+|zjiang|\bzj[-_\s]?\d+\b|munbyn|gprinter|\bgp[-_\s]?\d*\b|snbc|\bbtp[-_\s]?\w+|citizen\s*ct|\btvs[-_\s]?\w+|everycom|\bec[-_\s]?\d+\w*|rugtek|\bbp[-_\s]?\d+|zywell|zonerich|sprt|sunmi|seiko|sam4s|custom\s*k\d*|wincor|generic\s*\/?\s*text)/i;
const VIRTUAL_PDF_RE =
  /(microsoft\s+print\s+to\s+pdf|onenote|fax|xps\s+document\s+writer|adobe\s+pdf|foxit\s+pdf|cutepdf|pdfcreator|send\s+to\s+onenote)/i;

function classifyElectronPrinter(p) {
  const txt = `${p.name || ''} ${p.displayName || ''} ${p.description || ''}`.trim();
  if (BARCODE_PRINTER_RE.test(txt)) return 'barcode';
  if (THERMAL_RECEIPT_RE.test(txt)) return 'thermal';
  if (VIRTUAL_PDF_RE.test(txt)) return 'virtual';
  return 'a4';
}

function resolveElectronDeviceName(printers, requestedName, role) {
  const cleanReq = String(requestedName || '').trim().toLowerCase();
  if (cleanReq) {
    const exact = printers.find(
      (p) =>
        String(p.name || '').trim().toLowerCase() === cleanReq ||
        String(p.displayName || '').trim().toLowerCase() === cleanReq
    );
    if (exact) return { deviceName: exact.name };

    const fuzzy = printers.find((p) =>
      `${p.name || ''} ${p.displayName || ''}`.toLowerCase().includes(cleanReq)
    );
    if (fuzzy) return { deviceName: fuzzy.name };
  }

  const targetRole = role || 'receipt';

  if (targetRole === 'barcode') {
    const barcodes = printers.filter((p) => classifyElectronPrinter(p) === 'barcode');
    if (barcodes.length > 0) {
      const def = barcodes.find((p) => p.isDefault) || barcodes[0];
      return { deviceName: def.name };
    }
    return {
      error: 'No Barcode label printer found (e.g. ZDesigner ZD220 / Zebra / TSC).',
    };
  }

  if (targetRole === 'a4') {
    const standards = printers.filter((p) => classifyElectronPrinter(p) === 'a4');
    if (standards.length > 0) {
      const def = standards.find((p) => p.isDefault) || standards[0];
      return { deviceName: def.name };
    }
    const nonSpecial = printers.filter((p) => {
      const c = classifyElectronPrinter(p);
      return c !== 'barcode' && c !== 'thermal';
    });
    if (nonSpecial.length > 0) {
      const def = nonSpecial.find((p) => p.isDefault) || nonSpecial[0];
      return { deviceName: def.name };
    }
    return { error: 'No A4 printer available on this PC.' };
  }

  // targetRole === 'receipt': NEVER route to a Barcode printer even if it's Windows Default
  const thermals = printers.filter((p) => classifyElectronPrinter(p) === 'thermal');
  if (thermals.length > 0) {
    const def = thermals.find((p) => p.isDefault) || thermals[0];
    return { deviceName: def.name };
  }

  const def = printers.find((p) => p.isDefault);
  if (def && classifyElectronPrinter(def) !== 'barcode' && classifyElectronPrinter(def) !== 'virtual') {
    return { deviceName: def.name };
  }

  const physicalNonBarcode = printers.find((p) => {
    const c = classifyElectronPrinter(p);
    return c !== 'barcode' && c !== 'virtual';
  });
  if (physicalNonBarcode) {
    return { deviceName: physicalNonBarcode.name };
  }

  return {
    error: 'No Thermal Receipt printer found (skipped Windows Barcode printer).',
  };
}

function injectBaseHref(html, baseUrl) {
  const safeBase = sanitizeShopUrl(baseUrl);
  if (!safeBase || /<base\s/i.test(html)) return html;
  const escapedBase = safeBase.replace(/"/g, '&quot;');
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1><base href="${escapedBase}" />`);
  }
  return `<base href="${escapedBase}" />` + html;
}

async function printHtmlWindowViaWindowsGdi(printWin, deviceName, docMetrics, widthPx) {
  if (process.platform !== 'win32' || !printWin || printWin.isDestroyed()) {
    return { success: false, error: 'Windows GDI fallback unavailable.' };
  }
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const tmpPngPath = path.join(os.tmpdir(), `quickbill-gdi-${stamp}.png`);
  const tmpPs1Path = path.join(os.tmpdir(), `quickbill-gdi-${stamp}.ps1`);

  try {
    const captureHeight = Math.min(3400, Math.max(220, Math.ceil(Number(docMetrics?.scrollHeight) || 600) + 12));
    try {
      printWin.setContentSize(widthPx, captureHeight);
    } catch {
      printWin.setSize(widthPx, captureHeight);
    }
    await new Promise((r) => setTimeout(r, 90));

    const nativeImage = await printWin.webContents.capturePage({
      x: 0,
      y: 0,
      width: widthPx,
      height: captureHeight,
    });
    const pngBuffer = nativeImage.toPNG();
    if (!pngBuffer || pngBuffer.length < 256) {
      return { success: false, error: 'Captured receipt image was empty.' };
    }
    fs.writeFileSync(tmpPngPath, pngBuffer);

    const psLines = [
      'Add-Type -AssemblyName System.Drawing',
      '$printerName = $env:QB_PRINTER_NAME',
      '$pngPath = $env:QB_PNG_PATH',
      'if (-not (Test-Path -LiteralPath $pngPath)) { throw "Image missing" }',
      '$bmp = [System.Drawing.Image]::FromFile($pngPath)',
      '$pd = New-Object System.Drawing.Printing.PrintDocument',
      'try {',
      '  $pd.PrinterSettings.PrinterName = $printerName',
      '  if (-not $pd.PrinterSettings.IsValid) { throw "Invalid printer" }',
      '  $pd.PrintController = New-Object System.Drawing.Printing.StandardPrintController',
      '  $script:currentY = 0',
      '  $pd.add_PrintPage({',
      '    param($sender, $e)',
      '    $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
      '    $e.Graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality',
      '    $area = $e.PageSettings.PrintableArea',
      '    $targetW = [double]([Math]::Max(150, $area.Width))',
      '    $targetH = [double]([Math]::Max(150, $area.Height))',
      '    $scale = $targetW / [double]$bmp.Width',
      '    $srcSliceH = [int][Math]::Max(50, [Math]::Ceiling($targetH / $scale))',
      '    $remainSrcH = [int]($bmp.Height - $script:currentY)',
      '    $takeSrcH = [int][Math]::Min($srcSliceH, $remainSrcH)',
      '    $destH = [single]([double]$takeSrcH * $scale)',
      '    $destRect = New-Object System.Drawing.RectangleF(0, 0, [single]$targetW, $destH)',
      '    $srcRect = New-Object System.Drawing.RectangleF(0, [single]$script:currentY, [single]$bmp.Width, [single]$takeSrcH)',
      '    $e.Graphics.DrawImage($bmp, $destRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)',
      '    $script:currentY = $script:currentY + $takeSrcH',
      '    $e.HasMorePages = ($script:currentY -lt $bmp.Height)',
      '  })',
      '  $pd.Print()',
      '} finally {',
      '  if ($pd) { $pd.Dispose() }',
      '  if ($bmp) { $bmp.Dispose() }',
      '}',
      '',
    ];
    fs.writeFileSync(tmpPs1Path, psLines.join('\r\n'), 'utf8');

    const psResult = await new Promise((resolve) => {
      let settled = false;
      const proc = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpPs1Path],
        {
          windowsHide: true,
          env: {
            ...process.env,
            QB_PRINTER_NAME: deviceName,
            QB_PNG_PATH: tmpPngPath,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
      let stderr = '';
      proc.stderr?.on('data', (chunk) => {
        stderr += String(chunk || '');
      });
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          proc.kill();
        } catch {
          // ignore
        }
        resolve({ success: false, error: 'Windows GDI silent print timed out.' });
      }, 12000);
      proc.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ success: false, error: err?.message || 'PowerShell GDI print failed.' });
      });
      proc.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code === 0) {
          resolve({ success: true, printerUsed: deviceName, strategy: 'windows-gdi-fallback' });
        } else {
          resolve({
            success: false,
            error: stderr.trim() || `Windows GDI print exited with code ${code}.`,
          });
        }
      });
    });

    return psResult;
  } catch (err) {
    return { success: false, error: err?.message || 'Windows GDI fallback failed.' };
  } finally {
    try {
      if (fs.existsSync(tmpPngPath)) fs.unlinkSync(tmpPngPath);
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(tmpPs1Path)) fs.unlinkSync(tmpPs1Path);
    } catch {
      // ignore
    }
  }
}

ipcMain.handle('quickbill:silent-print', async (_event, payload) => {
  if (!payload || typeof payload.html !== 'string') {
    return { success: false, error: 'Missing print HTML payload.' };
  }

  const isA4 = payload.paperWidth === 'a4';
  const is58 = payload.paperWidth === '58mm';
  const isBarcodeRole =
    payload.printerRole === 'barcode' || payload.paperWidth === 'barcode';
  const printableWidthMm = is58 ? 48 : 72;
  const nominalWidthMm = is58 ? 58 : 80;
  const winWidthPx = isA4
    ? 794
    : isBarcodeRole
    ? Math.max(180, Math.round(((Number(payload.printWidthMm) || 38) * 96) / 25.4))
    : Math.round((printableWidthMm * 96) / 25.4);
  let targetBounds = { x: 0, y: 0 };
  try {
    targetBounds = screen.getPrimaryDisplay().bounds || { x: 0, y: 0 };
  } catch {
    targetBounds = { x: 0, y: 0 };
  }

  const printWin = new BrowserWindow({
    show: false,
    x: targetBounds.x || 0,
    y: targetBounds.y || 0,
    width: winWidthPx,
    height: 900,
    frame: false,
    transparent: false,
    skipTaskbar: true,
    focusable: false,
    opacity: 0,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      offscreen: false,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    printWin.setIgnoreMouseEvents(true);
  } catch {
    // ignore
  }

  let tmpHtmlPath = null;
  const safeDestroy = () => {
    try {
      if (!printWin.isDestroyed()) printWin.destroy();
    } catch {
      // ignore
    }
    if (tmpHtmlPath) {
      try {
        if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath);
      } catch {
        // ignore
      }
      tmpHtmlPath = null;
    }
  };

  try {
    const printers = await mainWindow.webContents.getPrintersAsync().catch(() => []);
    if (!Array.isArray(printers) || printers.length === 0) {
      safeDestroy();
      return { success: false, error: 'No printers installed on this Windows PC.' };
    }

    const resolvedPrinter = resolveElectronDeviceName(
      printers,
      payload.printerName,
      payload.printerRole ||
        (payload.paperWidth === 'barcode' ? 'barcode' : payload.paperWidth === 'a4' ? 'a4' : 'receipt')
    );
    if (!resolvedPrinter.deviceName) {
      safeDestroy();
      return {
        success: false,
        error: resolvedPrinter.error || 'Target silent printer not found.',
      };
    }
    const deviceName = resolvedPrinter.deviceName;

    const htmlWithBase = injectBaseHref(payload.html, payload.baseUrl);
    tmpHtmlPath = path.join(
      os.tmpdir(),
      `quickbill-print-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.html`
    );
    fs.writeFileSync(tmpHtmlPath, htmlWithBase, 'utf8');

    await new Promise((resolve, reject) => {
      const loadTimer = setTimeout(() => resolve(), 3500);
      printWin.webContents.once('did-finish-load', () => {
        clearTimeout(loadTimer);
        resolve();
      });
      printWin.webContents.once('did-fail-load', (_ev, _code, desc) => {
        clearTimeout(loadTimer);
        reject(new Error(desc || 'Failed to load receipt document.'));
      });
      void printWin.loadFile(tmpHtmlPath);
    });

    // Wait briefly for inline/external logo images & compute content height without rAF throttling
    const docMetrics = await printWin.webContents
      .executeJavaScript(
        `new Promise((res) => {
          const finish = () => {
            const h = Math.max(
              document.body ? document.body.scrollHeight : 0,
              document.documentElement ? document.documentElement.scrollHeight : 0,
              260
            );
            setTimeout(() => res({ scrollHeight: h }), 20);
          };
          const imgs = Array.from(document.images || []);
          const pending = imgs.filter((i) => !i.complete);
          if (pending.length === 0) return finish();
          const t = setTimeout(finish, 500);
          Promise.all(pending.map((i) => new Promise((r) => {
            i.addEventListener('load', r, { once: true });
            i.addEventListener('error', r, { once: true });
          }))).then(() => { clearTimeout(t); finish(); });
        })`,
        true
      )
      .catch(() => ({ scrollHeight: 600 }));

    // Prime native Chromium render compositor on primary display with opacity 0 + click-through
    // (Off-monitor coordinates like -12000 cause Windows 10/11 DWM compositor stalls in Electron 35)
    if (!printWin.isDestroyed()) {
      try {
        printWin.setOpacity(0);
        printWin.setIgnoreMouseEvents(true);
        printWin.setPosition(targetBounds.x || 0, targetBounds.y || 0);
        printWin.showInactive();
      } catch {
        // ignore if unsupported on OS
      }
      await new Promise((r) => setTimeout(r, 35));
    }

    const baseOptions = {
      silent: true,
      printBackground: true,
      margins: { marginType: 'none' },
      deviceName,
    };

    const preferredOptions = { ...baseOptions };
    if (
      payload.pageSizeMm &&
      Number(payload.pageSizeMm.width) > 0 &&
      Number(payload.pageSizeMm.height) > 0
    ) {
      preferredOptions.pageSize = {
        width: Math.max(1000, Math.round(Number(payload.pageSizeMm.width) * 1000)),
        height: Math.max(1000, Math.round(Number(payload.pageSizeMm.height) * 1000)),
      };
    } else if (isA4) {
      preferredOptions.pageSize = 'A4';
    }

    const runPrintAttempt = (opts, timeoutMs, strategyName) =>
      new Promise((resolve) => {
        if (printWin.isDestroyed()) {
          resolve({ success: false, error: 'Print window was closed.' });
          return;
        }
        let settled = false;
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          resolve({
            success: false,
            timedOut: true,
            strategy: strategyName,
            error: `Printer "${deviceName}" did not respond (${Math.round(timeoutMs / 1000)}s). Check USB/Power or Windows Print Queue.`,
          });
        }, timeoutMs);

        try {
          printWin.webContents.print(opts, (success, failureReason) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve({
              success: Boolean(success),
              printerUsed: deviceName,
              strategy: strategyName,
              error: failureReason || undefined,
            });
          });
        } catch (invokeErr) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({
              success: false,
              strategy: strategyName,
              error: invokeErr?.message || 'Silent print invocation failed.',
            });
          }
        }
      });

    const setElectronPageCss = async (pageRule) => {
      if (printWin.isDestroyed()) return;
      try {
        await printWin.webContents.executeJavaScript(
          `(() => {
            let el = document.getElementById('qb-electron-page-override');
            if (!el) {
              el = document.createElement('style');
              el.id = 'qb-electron-page-override';
              (document.head || document.documentElement).appendChild(el);
            }
            el.textContent = ${JSON.stringify(pageRule)};
          })()`,
          true
        );
      } catch {
        // ignore CSS injection errors
      }
    };

    let result = { success: false, error: 'Print did not run.' };

    if (isBarcodeRole) {
      result = await runPrintAttempt(preferredOptions, 7500, 'barcode-preferred');
      if (!result.success && preferredOptions.pageSize) {
        result = await runPrintAttempt(baseOptions, 6500, 'barcode-no-pagesize');
      }
    } else if (isA4) {
      result = await runPrintAttempt(preferredOptions, 7000, 'a4-preferred');
      if (!result.success && !result.timedOut) {
        result = await runPrintAttempt(
          { silent: true, printBackground: true, deviceName, pageSize: 'A4' },
          5500,
          'a4-driver-margins'
        );
      }
    } else {
      // Universal Thermal Receipt Silent Print Pipeline (POS80, Gainscha, Xprinter, Epson, Rongta, 58mm, etc.)
      const measuredHeightMm = Math.max(
        55,
        Math.min(2000, Math.ceil(((Number(docMetrics?.scrollHeight) || 500) * 25.4) / 96) + 8)
      );
      const measuredHeightMicrons = measuredHeightMm * 1000;

      // 1. Exact printable roll width (72mm/48mm) + exact measured height (matches valid @page CSS -> crisp auto-cut)
      await setElectronPageCss(`@page { size: ${printableWidthMm}mm ${measuredHeightMm}mm; margin: 0mm !important; }`);
      result = await runPrintAttempt(
        {
          silent: true,
          printBackground: true,
          deviceName,
          margins: { marginType: 'none' },
          pageSize: {
            width: printableWidthMm * 1000,
            height: measuredHeightMicrons,
          },
        },
        4500,
        'thermal-printable-mm'
      );

      // 2. Printer's native DevMode paper size + zero margins (Electron 35 usePrinterDefaultPageSize + valid @page)
      if (!result.success && !result.timedOut) {
        await setElectronPageCss(`@page { size: auto; margin: 0mm !important; }`);
        result = await runPrintAttempt(
          {
            silent: true,
            printBackground: true,
            deviceName,
            usePrinterDefaultPageSize: true,
            margins: { marginType: 'none' },
          },
          4500,
          'thermal-driver-default-nomargin'
        );
      }

      // 3. Pure Windows driver paper & hardware margins (same settings Windows/Chrome dialog uses)
      if (!result.success && !result.timedOut) {
        await setElectronPageCss(`@page { size: auto; margin: 0mm !important; }`);
        result = await runPrintAttempt(
          {
            silent: true,
            printBackground: true,
            deviceName,
            usePrinterDefaultPageSize: true,
          },
          4500,
          'thermal-driver-default-pure'
        );
      }

      // 4. Nominal roll width (80mm / 58mm) with driver margins (for Epson/Star/Rongta 80mm DevModes)
      if (!result.success && !result.timedOut) {
        await setElectronPageCss(`@page { size: ${nominalWidthMm}mm ${measuredHeightMm}mm; margin: 0mm !important; }`);
        result = await runPrintAttempt(
          {
            silent: true,
            printBackground: true,
            deviceName,
            pageSize: {
              width: nominalWidthMm * 1000,
              height: measuredHeightMicrons,
            },
          },
          4500,
          'thermal-nominal-mm'
        );
      }

      // 5. Universal Windows GDI Bitmap Fallback (.NET PrintDocument) if all Chromium print attempts reject the driver
      if (!result.success && process.platform === 'win32') {
        const gdiRes = await printHtmlWindowViaWindowsGdi(
          printWin,
          deviceName,
          docMetrics,
          winWidthPx
        );
        if (gdiRes.success) {
          result = gdiRes;
        } else if (!result.error && gdiRes.error) {
          result.error = gdiRes.error;
        }
      }
    }

    safeDestroy();
    return {
      success: Boolean(result.success),
      timedOut: Boolean(result.timedOut),
      printerUsed: deviceName,
      strategy: result.strategy,
      error: result.error,
    };
  } catch (err) {
    safeDestroy();
    return { success: false, error: err?.message || 'Silent print failed.' };
  }
});

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    void createWindow();
  });
}

app.on('before-quit', () => {
  if (desktopUpdateTimer) {
    clearInterval(desktopUpdateTimer);
    desktopUpdateTimer = null;
  }
  if (waService) {
    void waService.stop().catch(() => {});
  }
});

app.on('window-all-closed', async () => {
  if (desktopUpdateTimer) {
    clearInterval(desktopUpdateTimer);
    desktopUpdateTimer = null;
  }
  if (waService) {
    await waService.stop().catch(() => {});
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

