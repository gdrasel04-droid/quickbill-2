import {
  Invoice,
  PurchaseRecord,
  RepairJob,
  ShopSettings,
} from '../types';
import { generateWhatsAppInvoiceText, formatCurrency } from './helpers';
import {
  createInstantInvoiceCanvas,
  preloadLogoImage,
  preloadOptionalImage,
} from './whatsappDispatch';
import {
  createDueStatementCanvas,
  createPurchaseVoucherCanvas,
  createRepairTicketCanvas,
  DueStatementEntryInput,
} from './whatsappSlipCanvases';
import { getActiveStorageShopId } from './storage';
import { DEFAULT_MAIN_SHOP_ID } from './rbac';
import { emitWhatsAppBanner } from './whatsappToastBus';

export type WhatsAppBackendConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr_ready'
  | 'connected'
  | 'error';

export interface WhatsAppBackendStatusResponse {
  shopId: string;
  status: WhatsAppBackendConnectionStatus;
  qrDataUrl: string | null;
  qrUpdatedAt: number | null;
  connectedPhone: string | null;
  connectedName: string | null;
  lastError: string | null;
  hasSavedCreds: boolean;
  oneWaySendOnly?: boolean;
  updateRequired?: boolean;
}

export interface WhatsAppBackendSendResult {
  success: boolean;
  messageId?: string | null;
  jid?: string;
  notConnected?: boolean;
  error?: string;
}

function resolveShopId(shopId?: string): string {
  const clean = (shopId || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim();
  return clean || DEFAULT_MAIN_SHOP_ID;
}

function sanitizeHttpBaseUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function resolveEffectiveWhatsAppBackendInfo(customBackendUrl?: string): {
  baseUrl: string;
  source: 'custom' | 'electron' | 'file-fallback' | 'same-origin';
} {
  const cleanCustom = sanitizeHttpBaseUrl(customBackendUrl);
  if (cleanCustom) {
    return { baseUrl: cleanCustom, source: 'custom' };
  }

  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      electronAPI?: { whatsappBackendUrl?: string; isElectronApp?: boolean };
      electronPOS?: { whatsappBackendUrl?: string };
      quickBillElectron?: { whatsappBackendUrl?: string };
    };
    const electronUrl = sanitizeHttpBaseUrl(
      win.electronAPI?.whatsappBackendUrl ||
        win.electronPOS?.whatsappBackendUrl ||
        win.quickBillElectron?.whatsappBackendUrl
    );
    if (electronUrl) {
      return { baseUrl: electronUrl, source: 'electron' };
    }
    if (window.location?.protocol === 'file:') {
      return { baseUrl: 'http://localhost:3000', source: 'file-fallback' };
    }
  }

  return { baseUrl: '', source: 'same-origin' };
}

let cachedLocalEngineAvailable: { checkedAt: number; ok: boolean } | null = null;

async function resolveDynamicWhatsAppApiBaseUrl(customBackendUrl?: string): Promise<string> {
  const info = resolveEffectiveWhatsAppBackendInfo(customBackendUrl);
  if (info.baseUrl) return info.baseUrl;

  if (typeof window !== 'undefined') {
    const host = (window.location?.hostname || '').toLowerCase();
    const isStaticHost =
      host.endsWith('.netlify.app') ||
      host.endsWith('.vercel.app') ||
      host.endsWith('.pages.dev');
    if (isStaticHost) {
      const now = Date.now();
      if (cachedLocalEngineAvailable && now - cachedLocalEngineAvailable.checkedAt < 5000) {
        return cachedLocalEngineAvailable.ok ? 'http://127.0.0.1:3777' : '';
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 900);
        const healthRes = await fetch('http://127.0.0.1:3777/api/health', {
          method: 'GET',
          signal: controller.signal,
          headers: { 'X-QuickBill-Client': 'pos-web' },
        });
        clearTimeout(timer);
        const ok = healthRes.ok;
        cachedLocalEngineAvailable = { checkedAt: now, ok };
        if (ok) return 'http://127.0.0.1:3777';
      } catch {
        cachedLocalEngineAvailable = { checkedAt: now, ok: false };
      }
    }
  }
  return '';
}

async function parseErrorResponse(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) return String(parsed.error);
    } catch {
      // non-JSON response
    }
    if (
      res.status === 404 &&
      typeof window !== 'undefined' &&
      window.location?.hostname?.endsWith('.netlify.app')
    ) {
      return 'Netlify static web cannot host WhatsApp QR directly. Open via Quick BILL POS Desktop App (shortcut) or enter a Backend URL.';
    }
    return `HTTP ${res.status}: ${text.slice(0, 140)}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function getWhatsAppBackendStatus(
  shopId?: string,
  customBackendUrl?: string
): Promise<WhatsAppBackendStatusResponse> {
  const sid = resolveShopId(shopId);
  const base = await resolveDynamicWhatsAppApiBaseUrl(customBackendUrl);
  const res = await fetch(`${base}/api/whatsapp/status?shopId=${encodeURIComponent(sid)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-QuickBill-Client': 'pos-web',
    },
  });
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return (await res.json()) as WhatsAppBackendStatusResponse;
}

export async function connectWhatsAppBackend(
  shopId?: string,
  forceFreshQr: boolean = false,
  customBackendUrl?: string
): Promise<WhatsAppBackendStatusResponse> {
  const sid = resolveShopId(shopId);
  const base = await resolveDynamicWhatsAppApiBaseUrl(customBackendUrl);
  const res = await fetch(`${base}/api/whatsapp/connect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-QuickBill-Client': 'pos-web',
    },
    body: JSON.stringify({ shopId: sid, forceFreshQr }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return (await res.json()) as WhatsAppBackendStatusResponse;
}

export async function disconnectWhatsAppBackend(
  shopId?: string,
  customBackendUrl?: string
): Promise<WhatsAppBackendStatusResponse> {
  const sid = resolveShopId(shopId);
  const base = await resolveDynamicWhatsAppApiBaseUrl(customBackendUrl);
  const res = await fetch(`${base}/api/whatsapp/disconnect`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-QuickBill-Client': 'pos-web',
    },
    body: JSON.stringify({ shopId: sid }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res));
  }
  return (await res.json()) as WhatsAppBackendStatusResponse;
}

/**
 * Core unified 1-Way Backend WhatsApp dispatcher (text-only OR PNG + caption).
 * Automatically emits global top-of-screen Green/Red status banner.
 */
export async function sendCustomWhatsAppViaBackend(params: {
  shopId?: string;
  phone: string;
  caption: string;
  imageBase64?: string;
  country?: string;
  backendUrl?: string;
  showBanner?: boolean;
}): Promise<WhatsAppBackendSendResult> {
  const sid = resolveShopId(params.shopId);
  const phone = (params.phone || '').trim();
  const shouldBanner = params.showBanner !== false;

  if (!phone) {
    const err = 'Phone number is empty.';
    if (shouldBanner) emitWhatsAppBanner({ ok: false, detail: err });
    return { success: false, error: err };
  }

  try {
    const base = await resolveDynamicWhatsAppApiBaseUrl(params.backendUrl);
    const res = await fetch(`${base}/api/whatsapp/send-invoice`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-QuickBill-Client': 'pos-web',
      },
      body: JSON.stringify({
        shopId: sid,
        phone,
        caption: params.caption || '',
        imageBase64: params.imageBase64,
        country: params.country || 'BH',
      }),
    });
    if (!res.ok) {
      const errMsg = await parseErrorResponse(res);
      if (shouldBanner) emitWhatsAppBanner({ ok: false, detail: `${phone} • ${errMsg}` });
      return {
        success: false,
        notConnected: res.status === 409,
        error: errMsg,
      };
    }
    const data = await res.json().catch(() => ({}));
    if (shouldBanner) emitWhatsAppBanner({ ok: true, detail: phone });
    return {
      success: true,
      messageId: data?.messageId || null,
      jid: data?.jid,
    };
  } catch (err: any) {
    const errMsg = err?.message || 'Network error calling WhatsApp backend.';
    if (shouldBanner) emitWhatsAppBanner({ ok: false, detail: `${phone} • ${errMsg}` });
    return {
      success: false,
      error: errMsg,
    };
  }
}

/**
 * Generates crisp Invoice PNG + formatted text and sends directly via Backend WhatsApp.
 */
export async function sendInvoiceViaWhatsAppBackend(params: {
  shopId?: string;
  invoice: Invoice;
  settings: ShopSettings;
  customerPhone: string;
  backendUrl?: string;
  showBanner?: boolean;
}): Promise<WhatsAppBackendSendResult> {
  const caption = generateWhatsAppInvoiceText(params.invoice, params.settings);

  let imageBase64: string | undefined;
  try {
    const [logoImg, qrImg] = await Promise.all([
      preloadLogoImage(params.settings.logoUrl || '/logo.png'),
      preloadOptionalImage(params.settings.paymentQrUrl),
    ]);
    const canvas = createInstantInvoiceCanvas(
      params.invoice,
      params.settings,
      logoImg,
      qrImg
    );
    imageBase64 = canvas.toDataURL('image/png');
  } catch (imgErr) {
    console.warn('[WhatsApp Backend] Invoice PNG generation failed, sending text only:', imgErr);
  }

  return sendCustomWhatsAppViaBackend({
    shopId: params.shopId,
    phone: params.customerPhone,
    caption,
    imageBase64,
    country: params.settings.country || 'BH',
    backendUrl: params.backendUrl ?? params.settings.whatsappBackendUrl,
    showBanner: params.showBanner,
  });
}

/**
 * Generates Due Statement PNG + message and sends directly via Backend WhatsApp.
 */
export async function sendDueViaWhatsAppBackend(params: {
  shopId?: string;
  customerName: string;
  customerPhone: string;
  totalDue: number;
  entries: DueStatementEntryInput[];
  settings: ShopSettings;
  caption?: string;
  invoiceForPng?: Invoice | null;
  showBanner?: boolean;
}): Promise<WhatsAppBackendSendResult> {
  const caption =
    (params.caption || '').trim() ||
    `Hello ${params.customerName}, this is ${params.settings.shopName}. Your outstanding due balance is ${formatCurrency(params.totalDue, params.settings.currency)}. Helpline: ${params.settings.phone || '—'}`;

  let imageBase64: string | undefined;
  try {
    const [logoImg, qrImg] = await Promise.all([
      preloadLogoImage(params.settings.logoUrl || '/logo.png'),
      preloadOptionalImage(params.settings.paymentQrUrl),
    ]);
    if (params.invoiceForPng) {
      const canvas = createInstantInvoiceCanvas(
        params.invoiceForPng,
        params.settings,
        logoImg,
        qrImg
      );
      imageBase64 = canvas.toDataURL('image/png');
    } else {
      const canvas = createDueStatementCanvas({
        customerName: params.customerName,
        customerPhone: params.customerPhone,
        totalDue: params.totalDue,
        entries: params.entries,
        settings: params.settings,
        logoImg,
        paymentQrImg: qrImg,
      });
      imageBase64 = canvas.toDataURL('image/png');
    }
  } catch (imgErr) {
    console.warn('[WhatsApp Backend] Due PNG generation failed, sending text only:', imgErr);
  }

  return sendCustomWhatsAppViaBackend({
    shopId: params.shopId,
    phone: params.customerPhone,
    caption,
    imageBase64,
    country: params.settings.country || 'BH',
    backendUrl: params.settings.whatsappBackendUrl,
    showBanner: params.showBanner,
  });
}

/**
 * Generates Repair Service Ticket PNG + message and sends directly via Backend WhatsApp.
 */
export async function sendRepairViaWhatsAppBackend(params: {
  shopId?: string;
  repair: RepairJob;
  settings: ShopSettings;
  phoneOverride?: string;
  caption?: string;
  showBanner?: boolean;
}): Promise<WhatsAppBackendSendResult> {
  const targetPhone = (params.phoneOverride || params.repair.customerPhone || '').trim();
  const caption =
    (params.caption || '').trim() ||
    `Hello ${params.repair.customerName}, this is ${params.settings.shopName}. Your repair device (${params.repair.deviceModel}, Token: ${params.repair.id}) status: ${params.repair.status}. Due balance: ${formatCurrency(params.repair.dueAmount || 0, params.settings.currency)}. Contact: ${params.settings.phone || '—'}`;

  let imageBase64: string | undefined;
  try {
    const [logoImg, qrImg] = await Promise.all([
      preloadLogoImage(params.settings.logoUrl || '/logo.png'),
      preloadOptionalImage(params.settings.paymentQrUrl),
    ]);
    const canvas = createRepairTicketCanvas({
      repair: params.repair,
      settings: params.settings,
      logoImg,
      paymentQrImg: qrImg,
    });
    imageBase64 = canvas.toDataURL('image/png');
  } catch (imgErr) {
    console.warn('[WhatsApp Backend] Repair Ticket PNG generation failed, sending text only:', imgErr);
  }

  return sendCustomWhatsAppViaBackend({
    shopId: params.shopId,
    phone: targetPhone,
    caption,
    imageBase64,
    country: params.settings.country || 'BH',
    backendUrl: params.settings.whatsappBackendUrl,
    showBanner: params.showBanner,
  });
}

/**
 * Generates Purchase Voucher PNG + summary text and sends to Supplier/Party WhatsApp via Backend.
 */
export async function sendPurchaseViaWhatsAppBackend(params: {
  shopId?: string;
  purchase: PurchaseRecord;
  settings: ShopSettings;
  phoneOverride?: string;
  caption?: string;
  showBanner?: boolean;
}): Promise<WhatsAppBackendSendResult> {
  const targetPhone = (params.phoneOverride || params.purchase.supplierPhone || '').trim();
  const totalAmt = Number(params.purchase.totalAmount) || 0;
  const paidAmt =
    typeof params.purchase.paidAmount === 'number' ? params.purchase.paidAmount : totalAmt;
  const dueAmt =
    typeof params.purchase.dueAmount === 'number'
      ? params.purchase.dueAmount
      : Math.max(0, +(totalAmt - paidAmt).toFixed(3));

  const caption =
    (params.caption || '').trim() ||
    `*${params.settings.shopName}* — Purchase Voucher #${params.purchase.id}\nParty: ${params.purchase.supplierName}\nTotal: ${formatCurrency(totalAmt, params.settings.currency)} | Paid: ${formatCurrency(paidAmt, params.settings.currency)}${dueAmt > 0.001 ? ` | Due: ${formatCurrency(dueAmt, params.settings.currency)}` : ''}\nItems: ${(params.purchase.items || []).length}\nThank you!`;

  let imageBase64: string | undefined;
  try {
    const logoImg = await preloadLogoImage(params.settings.logoUrl || '/logo.png');
    const canvas = createPurchaseVoucherCanvas({
      purchase: params.purchase,
      settings: params.settings,
      logoImg,
    });
    imageBase64 = canvas.toDataURL('image/png');
  } catch (imgErr) {
    console.warn('[WhatsApp Backend] Purchase PNG generation failed, sending text only:', imgErr);
  }

  return sendCustomWhatsAppViaBackend({
    shopId: params.shopId,
    phone: targetPhone,
    caption,
    imageBase64,
    country: params.settings.country || 'BH',
    backendUrl: params.settings.whatsappBackendUrl,
    showBanner: params.showBanner,
  });
}
