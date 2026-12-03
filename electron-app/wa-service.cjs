const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const QRCode = require('qrcode');

const SAFE_SHOP_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_BODY_BYTES = 16 * 1024 * 1024;

// Increment WA_SESSION_EPOCH ONLY when pushing a major breaking WhatsApp protocol/Baileys update
// that requires all shops to scan QR once again. Minor app updates keep the same epoch so logins persist.
const WA_SESSION_EPOCH = '1';
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

let baileysPromise = null;
async function loadBaileys() {
  if (!baileysPromise) {
    baileysPromise = import('@whiskeysockets/baileys');
  }
  return baileysPromise;
}

const silentLogger = {
  level: 'silent',
  child: () => silentLogger,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

let dynamicAllowedOrigin = '';

function setDynamicAllowedOrigin(origin) {
  try {
    dynamicAllowedOrigin = origin ? new URL(origin).origin : '';
  } catch {
    dynamicAllowedOrigin = '';
  }
}

function isAllowedOrigin(origin) {
  if (!origin || origin === 'null') return true;
  if (
    origin.startsWith('http://localhost') ||
    origin.startsWith('https://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    origin.startsWith('https://127.0.0.1') ||
    origin.startsWith('file://') ||
    origin.startsWith('app://')
  ) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    if (dynamicAllowedOrigin && parsed.origin === dynamicAllowedOrigin) {
      return true;
    }
    return (
      parsed.hostname.endsWith('.netlify.app') ||
      parsed.hostname.endsWith('.vercel.app') ||
      parsed.hostname.endsWith('.pages.dev') ||
      parsed.hostname.endsWith('.workers.dev') ||
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname.endsWith('.aistudio.google.com')
    );
  } catch {
    return false;
  }
}

function normalizePhoneDigitsForWhatsApp(rawPhone, shopCountry) {
  let digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('01')) {
    return `880${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('1') && shopCountry === 'BD') {
    return `880${digits}`;
  }
  if (digits.length === 8 && (shopCountry !== 'BD' || /^[136]/.test(digits))) {
    return `973${digits}`;
  }
  if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 12) {
    digits = digits.slice(1);
    if (digits.length === 8) digits = `973${digits}`;
  }
  return digits;
}

function createWhatsAppDesktopService(sessionsRootDir, port = 3777) {
  const WA_SESSIONS_ROOT = path.resolve(sessionsRootDir);
  const EPOCH_FILE_PATH = path.join(WA_SESSIONS_ROOT, '.wa-epoch');
  const sessions = new Map();
  let server = null;
  let cachedWaVersion = null;
  let cachedWaVersionAt = 0;

  function sanitizeShopId(rawShopId) {
    const value = typeof rawShopId === 'string' ? rawShopId.trim() : '';
    if (!SAFE_SHOP_ID_RE.test(value)) {
      throw new Error('Invalid shopId parameter. Must match [a-zA-Z0-9_-]{1,64}.');
    }
    return value;
  }

  function resolveShopSessionDir(safeShopId) {
    const dir = path.resolve(WA_SESSIONS_ROOT, safeShopId);
    if (dir !== WA_SESSIONS_ROOT && !dir.startsWith(WA_SESSIONS_ROOT + path.sep)) {
      throw new Error('Invalid session directory path.');
    }
    return dir;
  }

  function hasSavedCredsOnDisk(safeShopId) {
    try {
      const credsPath = path.resolve(resolveShopSessionDir(safeShopId), 'creds.json');
      if (!fs.existsSync(credsPath)) return false;
      const raw = fs.readFileSync(credsPath, 'utf8');
      if (!raw || raw.length < 10) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && (parsed.registered === true || parsed.me?.id) && (parsed.me?.id || parsed.noiseKey));
    } catch {
      return false;
    }
  }

  function ensureEpochCompatibilitySync() {
    try {
      fs.mkdirSync(WA_SESSIONS_ROOT, { recursive: true });
      if (!fs.existsSync(EPOCH_FILE_PATH)) {
        // First time writing epoch marker — preserve any existing valid sessions from earlier builds
        fs.writeFileSync(EPOCH_FILE_PATH, WA_SESSION_EPOCH, 'utf8');
        return;
      }
      const existingEpoch = String(fs.readFileSync(EPOCH_FILE_PATH, 'utf8') || '').trim();
      if (existingEpoch && existingEpoch !== WA_SESSION_EPOCH) {
        console.log(
          `[Electron WA] Major WhatsApp update epoch (${existingEpoch} -> ${WA_SESSION_EPOCH}). Clearing old sessions for fresh QR.`
        );
        const entries = fs.readdirSync(WA_SESSIONS_ROOT, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory() && SAFE_SHOP_ID_RE.test(entry.name)) {
            fs.rmSync(path.join(WA_SESSIONS_ROOT, entry.name), { recursive: true, force: true });
          }
        }
        fs.writeFileSync(EPOCH_FILE_PATH, WA_SESSION_EPOCH, 'utf8');
      }
    } catch (err) {
      console.warn('[Electron WA] Epoch check warning:', err?.message || err);
    }
  }

  async function resolveStableWaVersion(fetchLatestWaWebVersion, fetchLatestBaileysVersion) {
    if (cachedWaVersion && Date.now() - cachedWaVersionAt < WA_VERSION_CACHE_TTL_MS) {
      return cachedWaVersion;
    }
    const withTimeout = (promise, ms) =>
      Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error('WA version lookup timeout')), ms)),
      ]);

    let version;
    try {
      if (typeof fetchLatestWaWebVersion === 'function') {
        const waLatest = await withTimeout(fetchLatestWaWebVersion({}), 5000);
        if (waLatest?.version) version = waLatest.version;
      }
    } catch {
      // Fall back below
    }
    if (!version) {
      try {
        const latest = await withTimeout(fetchLatestBaileysVersion(), 5000);
        if (latest?.version) version = latest.version;
      } catch {
        // Use bundled Baileys version
      }
    }
    if (version) {
      cachedWaVersion = version;
      cachedWaVersionAt = Date.now();
    }
    return version;
  }

  function extractPhoneFromJid(jid) {
    if (!jid) return null;
    const userPart = jid.split('@')[0] || '';
    const baseNumber = userPart.split(':')[0] || '';
    const digits = baseNumber.replace(/\D/g, '');
    return digits.length >= 6 ? digits : null;
  }

  function getOrCreateSession(safeShopId) {
    let existing = sessions.get(safeShopId);
    if (!existing) {
      existing = {
        shopId: safeShopId,
        status: 'disconnected',
        qrDataUrl: null,
        qrUpdatedAt: null,
        connectedPhone: null,
        connectedName: null,
        lastError: null,
        sock: null,
        connectPromise: null,
        manualDisconnect: false,
        reconnectTimer: null,
        generation: 0,
        failureRetries: 0,
        updateRequired: false,
        credsWriteChain: Promise.resolve(),
      };
      sessions.set(safeShopId, existing);
    }
    return existing;
  }

  function toPublicStatus(session) {
    return {
      shopId: session.shopId,
      status: session.status,
      qrDataUrl: session.qrDataUrl,
      qrUpdatedAt: session.qrUpdatedAt,
      connectedPhone: session.connectedPhone,
      connectedName: session.connectedName,
      lastError: session.lastError,
      hasSavedCreds: hasSavedCredsOnDisk(session.shopId),
      oneWaySendOnly: true,
      updateRequired: Boolean(session.updateRequired),
    };
  }

  function clearReconnectTimer(session) {
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
  }

  async function destroySocket(session) {
    clearReconnectTimer(session);
    const currentSock = session.sock;
    session.sock = null;
    if (currentSock) {
      try {
        currentSock.ev.removeAllListeners('connection.update');
        currentSock.ev.removeAllListeners('creds.update');
        currentSock.ws.close();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  async function removeSavedSessionDir(safeShopId) {
    const dir = resolveShopSessionDir(safeShopId);
    try {
      await fsp.rm(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }

  async function getWhatsAppStatus(rawShopId) {
    const safeShopId = sanitizeShopId(rawShopId);
    const session = getOrCreateSession(safeShopId);
    if (
      (session.status === 'disconnected' || session.status === 'error') &&
      !session.sock &&
      !session.connectPromise &&
      !session.manualDisconnect &&
      hasSavedCredsOnDisk(safeShopId)
    ) {
      void connectWhatsAppSession(safeShopId).catch(() => {});
    }
    return toPublicStatus(session);
  }

  async function connectWhatsAppSession(rawShopId, options = {}) {
    const safeShopId = sanitizeShopId(rawShopId);
    const session = getOrCreateSession(safeShopId);

    if (session.status === 'connected' && session.sock && !options.forceFreshQr) {
      return toPublicStatus(session);
    }
    if (session.connectPromise && !options.forceFreshQr) {
      return session.connectPromise;
    }

    // Set connecting state synchronously so concurrent getWhatsAppStatus() returns 'connecting' immediately
    session.manualDisconnect = false;
    session.status = 'connecting';
    session.lastError = null;

    const runConnect = async () => {
      session.generation += 1;
      const myGen = session.generation;
      session.manualDisconnect = false;
      session.status = 'connecting';
      session.lastError = null;
      clearReconnectTimer(session);

      await destroySocket(session);
      await session.credsWriteChain.catch(() => {});

      if (options.forceFreshQr) {
        await removeSavedSessionDir(safeShopId);
        session.qrDataUrl = null;
        session.qrUpdatedAt = null;
        session.connectedPhone = null;
        session.connectedName = null;
        session.failureRetries = 0;
        session.updateRequired = false;
      }

      session.status = 'connecting';

      const sessionDir = resolveShopSessionDir(safeShopId);
      await fsp.mkdir(WA_SESSIONS_ROOT, { recursive: true });
      await fsp.mkdir(sessionDir, { recursive: true });

      const baileys = await loadBaileys();
      const makeWASocket = baileys.default || baileys.makeWASocket;
      const {
        Browsers,
        DisconnectReason,
        fetchLatestBaileysVersion,
        fetchLatestWaWebVersion,
        useMultiFileAuthState,
      } = baileys;

      const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
      const version = await resolveStableWaVersion(fetchLatestWaWebVersion, fetchLatestBaileysVersion);

      const browserTuple = Browsers?.macOS ? Browsers.macOS('Chrome') : ['Mac OS', 'Chrome', '128.0.0'];

      // Strictly 1-Way Send-Only configuration (zero incoming message/chat/history listeners)
      const sock = makeWASocket({
        ...(version ? { version } : {}),
        auth: state,
        logger: silentLogger,
        browser: browserTuple,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        getMessage: async () => undefined,
        generateHighQualityLinkPreview: false,
        connectTimeoutMs: 45000,
        qrTimeout: 45000,
      });

      session.sock = sock;

      sock.ev.on('creds.update', () => {
        session.credsWriteChain = session.credsWriteChain
          .then(async () => {
            if (session.generation === myGen) {
              await saveCreds();
            }
          })
          .catch((err) => {
            console.error(`[Electron WA][${safeShopId}] Failed saving creds:`, err);
          });
      });

      sock.ev.on('connection.update', async (update) => {
        if (session.generation !== myGen) return;

        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            const dataUrl = await QRCode.toDataURL(qr, {
              width: 320,
              margin: 2,
              color: { dark: '#0f172a', light: '#ffffff' },
            });
            if (session.generation !== myGen) return;
            session.status = 'qr_ready';
            session.qrDataUrl = dataUrl;
            session.qrUpdatedAt = Date.now();
            session.lastError = null;
          } catch (qrErr) {
            session.status = 'error';
            session.lastError = qrErr?.message || 'Failed to render QR code.';
          }
        }

        if (connection === 'open') {
          session.status = 'connected';
          session.qrDataUrl = null;
          session.qrUpdatedAt = null;
          session.lastError = null;
          session.failureRetries = 0;
          session.updateRequired = false;
          session.connectedPhone = extractPhoneFromJid(sock.user?.id);
          session.connectedName = sock.user?.name?.trim() || null;
          // Persist creds cleanly right after opening so login survives immediate restart/reboot
          session.credsWriteChain = session.credsWriteChain
            .then(() => saveCreds())
            .catch(() => {});
        }

        if (connection === 'close') {
          const statusCode = lastDisconnect?.error?.output?.statusCode;
          const errMessage = lastDisconnect?.error?.message || '';

          if (session.manualDisconnect) {
            session.status = 'disconnected';
            session.qrDataUrl = null;
            session.qrUpdatedAt = null;
            session.connectedPhone = null;
            session.connectedName = null;
            return;
          }

          // Only wipe saved auth if WhatsApp explicitly logged out/unlinked the device (401)
          const isExplicitLogout =
            statusCode === DisconnectReason.loggedOut ||
            statusCode === 401 ||
            /\b(logged\s*out|device_removed|unpaired)\b/i.test(errMessage);

          if (isExplicitLogout) {
            await destroySocket(session);
            await removeSavedSessionDir(safeShopId);
            session.status = 'disconnected';
            session.qrDataUrl = null;
            session.qrUpdatedAt = null;
            session.connectedPhone = null;
            session.connectedName = null;
            session.failureRetries = 0;
            session.lastError = 'Device unlinked from WhatsApp on your phone. Scan QR once to reconnect.';
            return;
          }

          const isRegistered = Boolean(state.creds?.registered) || hasSavedCredsOnDisk(safeShopId);
          const isConnectionFailure =
            statusCode === 405 ||
            statusCode === DisconnectReason.forbidden ||
            statusCode === DisconnectReason.badSession ||
            statusCode === DisconnectReason.multideviceMismatch ||
            errMessage.toLowerCase().includes('connection failure');

          if (isConnectionFailure) {
            session.failureRetries = (session.failureRetries || 0) + 1;

            if (!isRegistered) {
              if (session.failureRetries <= 1) {
                await destroySocket(session);
                await removeSavedSessionDir(safeShopId);
                session.status = 'connecting';
                session.lastError = null;
                clearReconnectTimer(session);
                session.reconnectTimer = setTimeout(() => {
                  if (session.generation === myGen && !session.manualDisconnect) {
                    void connectWhatsAppSession(safeShopId, { forceFreshQr: true }).catch((err) => {
                      session.status = 'error';
                      session.lastError = err?.message || 'WhatsApp connection failed.';
                    });
                  }
                }, 800);
                return;
              }
              await destroySocket(session);
              await removeSavedSessionDir(safeShopId);
              session.status = 'disconnected';
              session.qrDataUrl = null;
              session.qrUpdatedAt = null;
              session.connectedPhone = null;
              session.connectedName = null;
              session.failureRetries = 0;
              session.updateRequired = true;
              session.lastError =
                'WhatsApp Update Required: New WhatsApp protocol update detected (Connection Failure). Update the WhatsApp library, push to GitHub, and build/download the latest PC release.';
              return;
            }

            // Already registered! Never delete saved creds on transient 405 / network errors — back off & retry silently.
            if (session.failureRetries <= 4) {
              const delayMs = Math.min(20000, 2000 * session.failureRetries);
              session.status = 'connecting';
              session.lastError = null;
              clearReconnectTimer(session);
              session.reconnectTimer = setTimeout(() => {
                if (session.generation === myGen && !session.manualDisconnect) {
                  void connectWhatsAppSession(safeShopId).catch((err) => {
                    session.status = 'error';
                    session.lastError = err?.message || 'WhatsApp reconnect failed.';
                  });
                }
              }, delayMs);
              return;
            }

            await destroySocket(session);
            session.status = 'error';
            session.qrDataUrl = null;
            session.qrUpdatedAt = null;
            session.failureRetries = 0;
            session.updateRequired =
              statusCode === 405 || statusCode === DisconnectReason.multideviceMismatch;
            session.lastError = session.updateRequired
              ? 'WhatsApp connection paused after repeated 405 errors. Saved login kept — check internet, click Reconnect Saved Session, or publish a major WhatsApp update.'
              : 'Temporary WhatsApp connection error (saved login preserved). Check internet and click Reconnect Saved Session.';
            return;
          }

          const isQrTimeout =
            !isRegistered &&
            (errMessage.toLowerCase().includes('qr refs attempts ended') ||
              statusCode === DisconnectReason.timedOut);

          if (isQrTimeout) {
            await destroySocket(session);
            await removeSavedSessionDir(safeShopId);
            session.status = 'disconnected';
            session.qrDataUrl = null;
            session.qrUpdatedAt = null;
            session.failureRetries = 0;
            session.lastError = 'QR code expired before scanning. Click Generate QR to try again.';
            return;
          }

          const shouldReconnect =
            statusCode === DisconnectReason.restartRequired ||
            statusCode === DisconnectReason.connectionClosed ||
            statusCode === DisconnectReason.connectionLost ||
            statusCode === DisconnectReason.timedOut ||
            statusCode === DisconnectReason.unavailableService ||
            isRegistered;

          if (shouldReconnect) {
            session.status = 'connecting';
            session.lastError = null;
            clearReconnectTimer(session);
            session.reconnectTimer = setTimeout(() => {
              if (session.generation === myGen && !session.manualDisconnect) {
                void connectWhatsAppSession(safeShopId).catch((err) => {
                  session.status = 'error';
                  session.lastError = err?.message || 'WhatsApp reconnect failed.';
                });
              }
            }, statusCode === DisconnectReason.restartRequired ? 450 : 2200);
          } else {
            session.status = 'error';
            session.qrDataUrl = null;
            session.lastError = errMessage || `Connection closed (${statusCode || 'unknown'}).`;
          }
        }
      });

      return toPublicStatus(session);
    };

    session.connectPromise = runConnect().finally(() => {
      if (session.connectPromise) session.connectPromise = null;
    });
    return session.connectPromise;
  }

  async function disconnectWhatsAppSession(rawShopId) {
    const safeShopId = sanitizeShopId(rawShopId);
    const session = getOrCreateSession(safeShopId);
    session.manualDisconnect = true;
    session.generation += 1;
    clearReconnectTimer(session);

    const activeSock = session.sock;
    if (activeSock) {
      try {
        await activeSock.logout();
      } catch {
        // Ignore
      }
    }
    await destroySocket(session);
    await session.credsWriteChain.catch(() => {});
    await removeSavedSessionDir(safeShopId);

    session.status = 'disconnected';
    session.qrDataUrl = null;
    session.qrUpdatedAt = null;
    session.connectedPhone = null;
    session.connectedName = null;
    session.lastError = null;
    return toPublicStatus(session);
  }

  async function waitForConnectedSocket(session, maxWaitMs = 9000) {
    if (session.status === 'connected' && session.sock) return true;
    if (!hasSavedCredsOnDisk(session.shopId) || session.manualDisconnect) return false;

    void connectWhatsAppSession(session.shopId).catch(() => {});
    const started = Date.now();
    while (Date.now() - started < maxWaitMs) {
      if (session.status === 'connected' && session.sock) return true;
      if (session.status === 'disconnected' && !hasSavedCredsOnDisk(session.shopId)) return false;
      await new Promise((r) => setTimeout(r, 300));
    }
    return session.status === 'connected' && Boolean(session.sock);
  }

  async function sendWhatsAppInvoiceMessage(params) {
    const safeShopId = sanitizeShopId(params.shopId);
    const session = getOrCreateSession(safeShopId);

    if (session.status !== 'connected' || !session.sock) {
      const recovered = await waitForConnectedSocket(session, 9000);
      if (!recovered) {
        const err = new Error(
          'WhatsApp is not connected for this shop. Scan QR in Shop Settings → WhatsApp.'
        );
        err.statusCode = 409;
        throw err;
      }
    }

    const rawPhone = typeof params.phone === 'string' ? params.phone.trim() : '';
    const shopCountry = params.country === 'BD' ? 'BD' : 'BH';
    const digits = normalizePhoneDigitsForWhatsApp(rawPhone, shopCountry);

    if (digits.length < 7 || digits.length > 15) {
      const err = new Error('Invalid customer WhatsApp phone number.');
      err.statusCode = 400;
      throw err;
    }

    const caption = typeof params.caption === 'string' ? params.caption.trim().slice(0, 4096) : '';
    let imageBuffer = null;

    if (typeof params.imageBase64 === 'string' && params.imageBase64.trim()) {
      const cleanB64 = params.imageBase64
        .trim()
        .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
        .replace(/[\r\n\s]+/g, '');
      if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
        const err = new Error('Invalid imageBase64 payload.');
        err.statusCode = 400;
        throw err;
      }
      const decoded = Buffer.from(cleanB64, 'base64');
      if (decoded.length === 0 || decoded.length > MAX_IMAGE_BYTES) {
        const err = new Error('Invoice image exceeds maximum allowed size (8 MB).');
        err.statusCode = 400;
        throw err;
      }
      imageBuffer = decoded;
    }

    if (!imageBuffer && !caption) {
      const err = new Error('Either caption text or invoice image is required.');
      err.statusCode = 400;
      throw err;
    }

    let targetJid = `${digits}@s.whatsapp.net`;
    try {
      const lookup = await session.sock.onWhatsApp(digits);
      if (Array.isArray(lookup) && lookup.length > 0) {
        if (lookup[0].exists === false) {
          const err = new Error(`Phone number +${digits} is not registered on WhatsApp.`);
          err.statusCode = 400;
          throw err;
        }
        if (lookup[0].jid) targetJid = lookup[0].jid;
      }
    } catch (lookupErr) {
      if (lookupErr?.statusCode === 400) throw lookupErr;
    }

    const sent = imageBuffer
      ? await session.sock.sendMessage(targetJid, {
          image: imageBuffer,
          mimetype: 'image/png',
          ...(caption ? { caption } : {}),
        })
      : await session.sock.sendMessage(targetJid, {
          text: caption,
        });

    return {
      success: true,
      messageId: sent?.key?.id || null,
      jid: targetJid,
      sentWithImage: Boolean(imageBuffer),
      oneWaySendOnly: true,
    };
  }

  async function initExistingSessions() {
    try {
      ensureEpochCompatibilitySync();
      if (!fs.existsSync(WA_SESSIONS_ROOT)) return;
      const entries = await fsp.readdir(WA_SESSIONS_ROOT, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && SAFE_SHOP_ID_RE.test(entry.name) && hasSavedCredsOnDisk(entry.name)) {
          void connectWhatsAppSession(entry.name).catch(() => {});
        }
      }
    } catch {
      // Ignore scan errors
    }
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          reject(new Error('Request payload too large.'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (chunks.length === 0) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch {
          reject(new Error('Invalid JSON payload.'));
        }
      });
      req.on('error', reject);
    });
  }

  function sendJson(res, statusCode, data) {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(data));
  }

  function start() {
    return new Promise((resolve, reject) => {
      server = http.createServer(async (req, res) => {
        const origin = req.headers.origin;
        const hasAppHeader = req.headers['x-quickbill-client'] === 'pos-web';
        const reqAccessHeaders = String(req.headers['access-control-request-headers'] || '').toLowerCase();
        const isAppPreflight =
          req.method === 'OPTIONS' && reqAccessHeaders.includes('x-quickbill-client');
        if (origin && (isAllowedOrigin(origin) || hasAppHeader || isAppPreflight)) {
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Vary', 'Origin');
        } else if (!origin) {
          res.setHeader('Access-Control-Allow-Origin', '*');
        }
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, Origin, Accept, X-QuickBill-Client'
        );
        res.setHeader('Access-Control-Allow-Private-Network', 'true');

        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }

        if (origin && !hasAppHeader && !isAllowedOrigin(origin)) {
          sendJson(res, 403, { error: 'Origin not permitted.' });
          return;
        }

        const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
        const pathname = reqUrl.pathname;

        try {
          if (req.method === 'GET' && pathname === '/api/health') {
            sendJson(res, 200, { status: 'ok', engine: 'electron-local', oneWaySendOnly: true });
            return;
          }
          if (req.method === 'GET' && pathname === '/api/whatsapp/status') {
            const st = await getWhatsAppStatus(reqUrl.searchParams.get('shopId'));
            sendJson(res, 200, st);
            return;
          }
          if (req.method === 'POST' && pathname === '/api/whatsapp/connect') {
            const body = await readJsonBody(req);
            const st = await connectWhatsAppSession(body.shopId, {
              forceFreshQr: Boolean(body.forceFreshQr),
            });
            sendJson(res, 200, st);
            return;
          }
          if (req.method === 'POST' && pathname === '/api/whatsapp/disconnect') {
            const body = await readJsonBody(req);
            const st = await disconnectWhatsAppSession(body.shopId);
            sendJson(res, 200, st);
            return;
          }
          if (req.method === 'POST' && pathname === '/api/whatsapp/send-invoice') {
            const body = await readJsonBody(req);
            const result = await sendWhatsAppInvoiceMessage(body);
            sendJson(res, 200, result);
            return;
          }
          sendJson(res, 404, { error: 'Not found' });
        } catch (err) {
          const code = Number(err?.statusCode) || 400;
          sendJson(res, code, { error: err?.message || 'WhatsApp service error' });
        }
      });

      server.on('error', reject);
      server.listen(port, '127.0.0.1', () => {
        console.log(`[Quick BILL Electron] 1-Way WhatsApp Engine listening on http://127.0.0.1:${port}`);
        void initExistingSessions();
        resolve();
      });
    });
  }

  async function stop() {
    for (const session of sessions.values()) {
      session.manualDisconnect = true;
      await destroySocket(session);
      await session.credsWriteChain.catch(() => {});
    }
    if (server) {
      await new Promise((res) => server.close(() => res()));
      server = null;
    }
  }

  return {
    start,
    stop,
    setAllowedOrigin: setDynamicAllowedOrigin,
  };
}

module.exports = { createWhatsAppDesktopService };
