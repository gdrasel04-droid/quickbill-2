import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  type SocketConfig,
  type WASocket,
} from '@whiskeysockets/baileys';

export type WhatsAppSessionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'error';

export interface WhatsAppPublicStatus {
  shopId: string;
  status: WhatsAppSessionStatus;
  qrDataUrl: string | null;
  qrUpdatedAt: number | null;
  connectedPhone: string | null;
  connectedName: string | null;
  lastError: string | null;
  hasSavedCreds: boolean;
  oneWaySendOnly: boolean;
  updateRequired?: boolean;
}

interface InternalWhatsAppSession {
  shopId: string;
  status: WhatsAppSessionStatus;
  qrDataUrl: string | null;
  qrUpdatedAt: number | null;
  connectedPhone: string | null;
  connectedName: string | null;
  lastError: string | null;
  sock: WASocket | null;
  connectPromise: Promise<WhatsAppPublicStatus> | null;
  manualDisconnect: boolean;
  reconnectTimer: NodeJS.Timeout | null;
  generation: number;
  failureRetries: number;
  updateRequired: boolean;
  credsWriteChain: Promise<void>;
}

const WA_SESSIONS_ROOT = path.resolve(process.cwd(), '.wa-sessions');
const EPOCH_FILE_PATH = path.join(WA_SESSIONS_ROOT, '.wa-epoch');
// Increment WA_SESSION_EPOCH only when pushing a major breaking WhatsApp protocol update
const WA_SESSION_EPOCH = '1';
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SAFE_SHOP_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB safety cap

let cachedWaVersion: [number, number, number] | undefined;
let cachedWaVersionAt = 0;

const silentLogger: SocketConfig['logger'] = {
  level: 'silent',
  child: () => silentLogger,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

const sessions = new Map<string, InternalWhatsAppSession>();

export function sanitizeShopId(rawShopId: unknown): string {
  const value = typeof rawShopId === 'string' ? rawShopId.trim() : '';
  if (!SAFE_SHOP_ID_RE.test(value)) {
    throw new Error('Invalid shopId parameter. Must match [a-zA-Z0-9_-]{1,64}.');
  }
  return value;
}

function resolveShopSessionDir(safeShopId: string): string {
  const dir = path.resolve(WA_SESSIONS_ROOT, safeShopId);
  if (dir !== WA_SESSIONS_ROOT && !dir.startsWith(WA_SESSIONS_ROOT + path.sep)) {
    throw new Error('Invalid session directory path.');
  }
  return dir;
}

function hasSavedCredsOnDisk(safeShopId: string): boolean {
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

function ensureEpochCompatibilitySync(): void {
  try {
    fs.mkdirSync(WA_SESSIONS_ROOT, { recursive: true });
    if (!fs.existsSync(EPOCH_FILE_PATH)) {
      fs.writeFileSync(EPOCH_FILE_PATH, WA_SESSION_EPOCH, 'utf8');
      return;
    }
    const existingEpoch = String(fs.readFileSync(EPOCH_FILE_PATH, 'utf8') || '').trim();
    if (existingEpoch && existingEpoch !== WA_SESSION_EPOCH) {
      const entries = fs.readdirSync(WA_SESSIONS_ROOT, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && SAFE_SHOP_ID_RE.test(entry.name)) {
          fs.rmSync(path.join(WA_SESSIONS_ROOT, entry.name), { recursive: true, force: true });
        }
      }
      fs.writeFileSync(EPOCH_FILE_PATH, WA_SESSION_EPOCH, 'utf8');
    }
  } catch {
    // Ignore
  }
}

async function resolveStableWaVersion(): Promise<[number, number, number] | undefined> {
  if (cachedWaVersion && Date.now() - cachedWaVersionAt < WA_VERSION_CACHE_TTL_MS) {
    return cachedWaVersion;
  }
  const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> =>
    Promise.race([
      p,
      new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms)),
    ]);

  let version: [number, number, number] | undefined;
  try {
    const waLatest = await withTimeout(fetchLatestWaWebVersion({}), 5000);
    if (waLatest?.version) version = waLatest.version;
  } catch {
    // Ignore
  }
  if (!version) {
    try {
      const latest = await withTimeout(fetchLatestBaileysVersion(), 5000);
      if (latest?.version) version = latest.version;
    } catch {
      // Fallback
    }
  }
  if (version) {
    cachedWaVersion = version;
    cachedWaVersionAt = Date.now();
  }
  return version;
}

function extractPhoneFromJid(jid?: string | null): string | null {
  if (!jid) return null;
  const userPart = jid.split('@')[0] || '';
  const baseNumber = userPart.split(':')[0] || '';
  const digits = baseNumber.replace(/\D/g, '');
  return digits.length >= 6 ? digits : null;
}

function getOrCreateSession(safeShopId: string): InternalWhatsAppSession {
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

function toPublicStatus(session: InternalWhatsAppSession): WhatsAppPublicStatus {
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
    updateRequired: session.updateRequired,
  };
}

function clearReconnectTimer(session: InternalWhatsAppSession): void {
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
}

async function destroySocket(session: InternalWhatsAppSession): Promise<void> {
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

async function removeSavedSessionDir(safeShopId: string): Promise<void> {
  const dir = resolveShopSessionDir(safeShopId);
  try {
    await fsp.rm(dir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

export async function getWhatsAppStatus(rawShopId: unknown): Promise<WhatsAppPublicStatus> {
  const safeShopId = sanitizeShopId(rawShopId);
  const session = getOrCreateSession(safeShopId);

  // If saved credentials exist on disk and socket is completely idle, auto-resume silently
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

export async function connectWhatsAppSession(
  rawShopId: unknown,
  options?: { forceFreshQr?: boolean }
): Promise<WhatsAppPublicStatus> {
  const safeShopId = sanitizeShopId(rawShopId);
  const session = getOrCreateSession(safeShopId);

  if (session.status === 'connected' && session.sock && !options?.forceFreshQr) {
    return toPublicStatus(session);
  }

  if (session.connectPromise && !options?.forceFreshQr) {
    return session.connectPromise;
  }

  session.manualDisconnect = false;
  session.status = 'connecting';
  session.lastError = null;

  const runConnect = async (): Promise<WhatsAppPublicStatus> => {
    session.generation += 1;
    const myGen = session.generation;
    session.manualDisconnect = false;
    session.status = 'connecting';
    session.lastError = null;
    clearReconnectTimer(session);

    await destroySocket(session);
    await session.credsWriteChain.catch(() => {});

    if (options?.forceFreshQr) {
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

    const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
    const version = await resolveStableWaVersion();

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: silentLogger,
      browser: Browsers.macOS('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      getMessage: async () => undefined,
      generateHighQualityLinkPreview: false,
      connectTimeoutMs: 45_000,
      qrTimeout: 45_000,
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
          console.error(`[WhatsApp][${safeShopId}] Failed saving creds:`, err);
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
        } catch (qrErr: any) {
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
          session.credsWriteChain = session.credsWriteChain
            .then(() => saveCreds())
            .catch(() => {});
          console.log(
            `[WhatsApp][${safeShopId}] Connected real device: ${session.connectedPhone || 'linked'}`
          );
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
            ?.output?.statusCode;
          const errMessage = lastDisconnect?.error?.message || '';

          if (session.manualDisconnect) {
            session.status = 'disconnected';
            session.qrDataUrl = null;
            session.qrUpdatedAt = null;
            session.connectedPhone = null;
            session.connectedName = null;
            return;
          }

          const isExplicitLogout =
            statusCode === DisconnectReason.loggedOut ||
            statusCode === 401 ||
            /\b(logged\s*out|device_removed|unpaired)\b/i.test(errMessage);

          if (isExplicitLogout) {
            console.warn(`[WhatsApp][${safeShopId}] Logged out (401). Clearing saved auth state.`);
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
            session.failureRetries += 1;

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
              ? 'WhatsApp connection paused after repeated 405 errors. Saved login kept — check internet or click Reconnect Saved Session.'
              : 'Temporary WhatsApp connection error (saved login preserved). Check internet and click Reconnect Saved Session.';
            return;
          }

          // QR expired before scanning (Baileys 408 QR refs attempts ended)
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

          // Transient error or restartRequired (515) right after QR scan: reconnect seamlessly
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
    if (session.connectPromise) {
      session.connectPromise = null;
    }
  });

  return session.connectPromise;
}

export async function disconnectWhatsAppSession(rawShopId: unknown): Promise<WhatsAppPublicStatus> {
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
      // Socket may already be closed
    }
  }

  await destroySocket(session);
  await removeSavedSessionDir(safeShopId);

  session.status = 'disconnected';
  session.qrDataUrl = null;
  session.qrUpdatedAt = null;
  session.connectedPhone = null;
  session.connectedName = null;
  session.lastError = null;

  return toPublicStatus(session);
}

export function normalizePhoneDigitsForWhatsApp(
  rawPhone: string,
  shopCountry?: 'BH' | 'BD'
): string {
  let digits = String(rawPhone || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Bangladesh local numbers (01XXXXXXXXX -> 8801XXXXXXXXX)
  if (digits.length === 11 && digits.startsWith('01')) {
    return `880${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('1') && shopCountry === 'BD') {
    return `880${digits}`;
  }
  // Bahrain local 8-digit numbers
  if (digits.length === 8 && (shopCountry !== 'BD' || /^[136]/.test(digits))) {
    return `973${digits}`;
  }
  // Generic leading 0 removal if local length > 8
  if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 12) {
    digits = digits.slice(1);
    if (digits.length === 8) {
      digits = `973${digits}`;
    }
  }
  return digits;
}

export interface SendInvoiceWhatsAppParams {
  shopId: unknown;
  phone: unknown;
  caption?: unknown;
  imageBase64?: unknown;
  country?: unknown;
}

async function waitForConnectedSocket(
  session: InternalWhatsAppSession,
  maxWaitMs: number = 9000
): Promise<boolean> {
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

export async function sendWhatsAppInvoiceMessage(params: SendInvoiceWhatsAppParams): Promise<{
  success: boolean;
  messageId: string | null;
  jid: string;
  sentWithImage: boolean;
}> {
  const safeShopId = sanitizeShopId(params.shopId);
  const session = getOrCreateSession(safeShopId);

  if (session.status !== 'connected' || !session.sock) {
    const recovered = await waitForConnectedSocket(session, 9000);
    if (!recovered) {
      const err = new Error(
        'WhatsApp is not connected for this shop. Please scan QR code in Shop Settings → WhatsApp.'
      ) as Error & { statusCode?: number };
      err.statusCode = 409;
      throw err;
    }
  }

  const rawPhone = typeof params.phone === 'string' ? params.phone.trim() : '';
  const shopCountry: 'BH' | 'BD' = params.country === 'BD' ? 'BD' : 'BH';
  const digits = normalizePhoneDigitsForWhatsApp(rawPhone, shopCountry);

  if (digits.length < 7 || digits.length > 15) {
    const err = new Error('Invalid customer WhatsApp phone number.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  const caption =
    typeof params.caption === 'string' ? params.caption.trim().slice(0, 4096) : '';

  let imageBuffer: Buffer | null = null;
  if (typeof params.imageBase64 === 'string' && params.imageBase64.trim()) {
    const cleanB64 = params.imageBase64
      .trim()
      .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
      .replace(/[\r\n\s]+/g, '');
    if (!cleanB64 || !/^[A-Za-z0-9+/=]+$/.test(cleanB64)) {
      const err = new Error('Invalid imageBase64 payload.') as Error & { statusCode?: number };
      err.statusCode = 400;
      throw err;
    }
    const decoded = Buffer.from(cleanB64, 'base64');
    if (decoded.length === 0 || decoded.length > MAX_IMAGE_BYTES) {
      const err = new Error('Invoice image exceeds maximum allowed size (8 MB).') as Error & {
        statusCode?: number;
      };
      err.statusCode = 400;
      throw err;
    }
    imageBuffer = decoded;
  }

  if (!imageBuffer && !caption) {
    const err = new Error('Either caption text or invoice image is required.') as Error & {
      statusCode?: number;
    };
    err.statusCode = 400;
    throw err;
  }

  let targetJid = `${digits}@s.whatsapp.net`;
  try {
    const lookup = await session.sock.onWhatsApp(digits);
    if (Array.isArray(lookup) && lookup.length > 0) {
      if (lookup[0].exists === false) {
        const err = new Error(`Phone number +${digits} is not registered on WhatsApp.`) as Error & {
          statusCode?: number;
        };
        err.statusCode = 400;
        throw err;
      }
      if (lookup[0].jid) {
        targetJid = lookup[0].jid;
      }
    }
  } catch (lookupErr: any) {
    if (lookupErr?.statusCode === 400) {
      throw lookupErr;
    }
    // Proceed with standard JID if lookup transiently timed out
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
  };
}

export async function initExistingWhatsAppSessions(): Promise<void> {
  try {
    ensureEpochCompatibilitySync();
    if (!fs.existsSync(WA_SESSIONS_ROOT)) return;
    const entries = await fsp.readdir(WA_SESSIONS_ROOT, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (!SAFE_SHOP_ID_RE.test(entry.name)) continue;
      if (hasSavedCredsOnDisk(entry.name)) {
        void connectWhatsAppSession(entry.name).catch((err) => {
          console.warn(`[WhatsApp][${entry.name}] Auto-resume warning:`, err?.message || err);
        });
      }
    }
  } catch (err) {
    console.warn('[WhatsApp] Session auto-resume scan skipped:', err);
  }
}
