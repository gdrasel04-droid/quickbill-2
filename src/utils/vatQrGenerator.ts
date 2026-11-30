import QRCode from 'qrcode';
import { Invoice, ShopSettings } from '../types';
import { getCurrencyDecimals, getShopCountryLabels } from './helpers';
import { getActiveStorageShopId } from './storage';

export type VatQrInvoiceInput = Pick<
  Invoice,
  | 'id'
  | 'date'
  | 'customerName'
  | 'subtotal'
  | 'discount'
  | 'tax'
  | 'total'
  | 'paidAmount'
  | 'paymentMethod'
  | 'paymentStatus'
> & {
  vatRatePercent?: number;
  agentName?: string;
  notes?: string;
  items?: Array<{
    productName: string;
    quantity: number;
    lineTotal?: number;
    warranty?: string;
    productId?: string;
    imeis?: string[];
  }>;
};

export interface DecodedVatVerifyPayload {
  shopName: string;
  vatTrn: string;
  crNumber: string;
  phone: string;
  address: string;
  invoiceId: string;
  dateIsoOrText: string;
  customerName: string;
  items: Array<{ name: string; qty: number; total?: number; meta?: string }>;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  vatRate: number;
  total: number;
  paidAmount: number;
  paymentMethod: string;
  isVatEnabled: boolean;
  staffName?: string;
  notes?: string;
}

/**
 * Determines whether the real VAT Verification QR code should appear on an invoice.
 * Appears whenever VAT is enabled in Shop Settings (or if the invoice itself carries VAT).
 */
export const shouldShowVatQr = (
  settings: ShopSettings,
  invoice?: { tax?: number } | null
): boolean => {
  return Boolean(settings.enableVat) || (Number(invoice?.tax) || 0) > 0;
};

/**
 * Removes emoji/flag surrogates that bloat QR byte density or fail on strict barcode/QR scanners.
 */
const cleanQrText = (value: string = ''): string => {
  return String(value)
    .replace(/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const utf8ToBase64Url = (input: string): string => {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const base64UrlToUtf8 = (token: string): string => {
  const normalized = token.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  return Buffer.from(padded, 'base64').toString('utf8');
};

const isAuthWalledOrLocalOrigin = (origin: string): boolean => {
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(origin) ||
    /\.run\.app$/i.test(origin) ||
    /^file:/i.test(origin)
  );
};

const GLOBAL_PUBLIC_VERIFY_URL_STORAGE_KEY = 'bulbul_global_public_verify_url_v1';
let _globalPublicVerifyUrlCache: string | null = null;
const _globalUrlListeners = new Set<(url: string) => void>();

export const normalizeVerifyBaseUrl = (rawUrl: string = ''): string => {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (isAuthWalledOrLocalOrigin(withProto)) return '';
  return withProto.replace(/\/+$/, '');
};

export const getGlobalPublicVerifyBaseUrl = (): string => {
  if (_globalPublicVerifyUrlCache !== null) {
    return _globalPublicVerifyUrlCache;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(GLOBAL_PUBLIC_VERIFY_URL_STORAGE_KEY) || '';
      const normalized = normalizeVerifyBaseUrl(saved);
      _globalPublicVerifyUrlCache = normalized;
      return normalized;
    }
  } catch {
    // ignore storage errors
  }
  _globalPublicVerifyUrlCache = '';
  return '';
};

export const setGlobalPublicVerifyBaseUrl = (rawUrl: string): string => {
  const normalized = normalizeVerifyBaseUrl(rawUrl);
  _globalPublicVerifyUrlCache = normalized;
  try {
    if (typeof localStorage !== 'undefined') {
      if (normalized) {
        localStorage.setItem(GLOBAL_PUBLIC_VERIFY_URL_STORAGE_KEY, normalized);
      } else {
        localStorage.removeItem(GLOBAL_PUBLIC_VERIFY_URL_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
  _globalUrlListeners.forEach((cb) => {
    try {
      cb(normalized);
    } catch {
      // ignore subscriber errors
    }
  });
  return normalized;
};

export const subscribeGlobalPublicVerifyBaseUrl = (
  listener: (url: string) => void
): (() => void) => {
  _globalUrlListeners.add(listener);
  return () => {
    _globalUrlListeners.delete(listener);
  };
};

const readActiveShopIdSafe = (): string => {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const rawSession = sessionStorage.getItem('bulbul_rbac_auth_session_v1');
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as {
          roleType?: string;
          assignedShopId?: string;
          activeShopId?: string;
        };
        const sid =
          parsed?.roleType === 'super_admin'
            ? parsed?.activeShopId
            : parsed?.assignedShopId || parsed?.activeShopId;
        if (sid && cleanQrText(sid)) {
          return cleanQrText(sid);
        }
      }
    }
  } catch {
    // ignore
  }
  try {
    const inMemorySid = cleanQrText(getActiveStorageShopId() || '');
    if (inMemorySid) return inMemorySid;
  } catch {
    // ignore
  }
  try {
    if (typeof localStorage !== 'undefined') {
      return cleanQrText(localStorage.getItem('bulbul_active_shop_id_v1') || '');
    }
  } catch {
    // ignore
  }
  return '';
};

/**
 * Resolves the verification base URL for URL-based iPhone/Android Camera QR codes.
 * Uses the Super Admin global Netlify link first, then live public origin, then legacy shop URL.
 * Returns null if offline plain-text QR mode should be used instead.
 */
export const resolveVatQrBaseUrl = (
  settings: ShopSettings,
  globalUrlOverride?: string
): string | null => {
  if (settings.vatQrFormat === 'text') return null;

  const globalUrl = normalizeVerifyBaseUrl(
    globalUrlOverride !== undefined ? globalUrlOverride : getGlobalPublicVerifyBaseUrl()
  );
  if (globalUrl) {
    return globalUrl;
  }

  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    const origin = normalizeVerifyBaseUrl(window.location.origin);
    if (origin && /^https?:\/\//i.test(origin)) {
      return origin;
    }
  }

  const legacyCustomUrl = normalizeVerifyBaseUrl(settings.publicVerifyBaseUrl || '');
  if (legacyCustomUrl) {
    return legacyCustomUrl;
  }

  return null;
};

/**
 * Encodes live shop + invoice details into a compact URL-safe token so any smartphone
 * opening the Netlify link immediately displays the verified Tax Invoice card.
 * Customer details are intentionally omitted for customer privacy.
 */
export const encodeVatVerifyToken = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings
): string => {
  const curr = cleanQrText(settings.currency || 'BHD') || 'BHD';
  const vatRate =
    typeof invoice.vatRatePercent === 'number'
      ? invoice.vatRatePercent
      : typeof settings.defaultVatRate === 'number'
      ? settings.defaultVatRate
      : 10;

  const shopName = cleanQrText(settings.shopName || '');
  const vatTrn = cleanQrText(settings.vatAccountNumber || '');
  const crNumber = cleanQrText(settings.crNumber || '');
  const phone = cleanQrText(settings.phone || '');
  const rawAddress = cleanQrText((settings.address || '').replace(/\s*\n+\s*/g, ', '));
  const address = rawAddress.length > 72 ? `${rawAddress.slice(0, 69)}...` : rawAddress;

  const subtotal = +(Number(invoice.subtotal) || 0).toFixed(3);
  const discount = +(Number(invoice.discount) || 0).toFixed(3);
  const tax = +(Number(invoice.tax) || 0).toFixed(3);
  const total = +(Number(invoice.total) || 0).toFixed(3);
  const paid = +(
    typeof invoice.paidAmount === 'number' ? invoice.paidAmount : total
  ).toFixed(3);
  // Customer details are hidden on public QR verification
  const customer = '';
  const payMethod = cleanQrText(invoice.paymentMethod || 'Cash') || 'Cash';

  // Store compact unix seconds timestamp when valid to save QR bytes
  let compactDate: number | string = cleanQrText(invoice.date || '');
  const parsedMs = Date.parse(invoice.date || '');
  if (!isNaN(parsedMs)) {
    compactDate = Math.floor(parsedMs / 1000);
  }

  // Up to 8 compact items [name, qty, lineTotal, warranty/imei]
  const rawItems = Array.isArray(invoice.items) ? invoice.items : [];
  const compactItems = rawItems.slice(0, 8).map((it) => {
    const nm = cleanQrText(it?.productName || 'Item');
    const shortNm = nm.length > 28 ? `${nm.slice(0, 25)}...` : nm;
    const qt = Number(it?.quantity) || 1;
    const lt = typeof it?.lineTotal === 'number' ? +it.lineTotal.toFixed(3) : null;
    const imei = Array.isArray(it?.imeis) && it.imeis.length > 0 ? cleanQrText(it.imeis[0]) : '';
    const warr = cleanQrText(it?.warranty || '');
    const metaRaw = [warr, imei ? `SN:${imei}` : ''].filter(Boolean).join(' • ');
    const meta = metaRaw.length > 32 ? `${metaRaw.slice(0, 29)}...` : metaRaw;
    if (meta) return [shortNm, qt, lt, meta];
    return lt !== null ? [shortNm, qt, lt] : [shortNm, qt];
  });
  if (rawItems.length > 8) {
    const rem = rawItems.length - 8;
    compactItems.push([`+${rem} more item${rem > 1 ? 's' : ''}`, 1]);
  }

  const staffName = cleanQrText(invoice.agentName || '');
  const rawNotes = cleanQrText(invoice.notes || '').replace(/\[Customer[^\]]*\]/gi, '').trim();
  const notes = rawNotes.length > 80 ? `${rawNotes.slice(0, 77)}...` : rawNotes;

  const tuple: any[] = [
    1,
    shopName,
    vatTrn,
    crNumber,
    phone,
    address,
    cleanQrText(invoice.id),
    compactDate,
    customer,
    compactItems,
    curr,
    subtotal,
    discount,
    tax,
    vatRate,
    total,
    paid,
    payMethod,
    settings.enableVat || tax > 0 ? 1 : 0,
  ];
  if (staffName || notes) {
    tuple.push(staffName, notes);
  }

  return utf8ToBase64Url(JSON.stringify(tuple));
};

/**
 * Decodes a `?v=` token back into structured invoice verification fields.
 * Customer identity remains redacted for privacy.
 */
export const decodeVatVerifyToken = (token: string): DecodedVatVerifyPayload | null => {
  try {
    if (!token || !token.trim()) return null;
    const jsonStr = base64UrlToUtf8(token.trim());
    const arr = JSON.parse(jsonStr);
    if (!Array.isArray(arr) || arr[0] !== 1) return null;

    const rawDate = arr[7];
    let dateIsoOrText = '';
    if (typeof rawDate === 'number' && rawDate > 100000000) {
      dateIsoOrText = new Date(rawDate * 1000).toISOString();
    } else {
      dateIsoOrText = String(rawDate || '');
    }

    const rawItems = Array.isArray(arr[9]) ? arr[9] : [];
    const items = rawItems.map((entry: any) => ({
      name: String(entry?.[0] || 'Item'),
      qty: Number(entry?.[1]) || 1,
      total: typeof entry?.[2] === 'number' ? entry[2] : undefined,
      meta: typeof entry?.[3] === 'string' && entry[3].trim() ? entry[3].trim() : undefined,
    }));

    return {
      shopName: String(arr[1] || 'Shop'),
      vatTrn: String(arr[2] || ''),
      crNumber: String(arr[3] || ''),
      phone: String(arr[4] || ''),
      address: String(arr[5] || ''),
      invoiceId: String(arr[6] || ''),
      dateIsoOrText,
      customerName: '',
      items,
      currency: String(arr[10] || 'BHD'),
      subtotal: Number(arr[11]) || 0,
      discount: Number(arr[12]) || 0,
      tax: Number(arr[13]) || 0,
      vatRate: typeof arr[14] === 'number' ? arr[14] : 10,
      total: Number(arr[15]) || 0,
      paidAmount: Number(arr[16]) || 0,
      paymentMethod: String(arr[17] || 'Cash'),
      isVatEnabled: Boolean(arr[18]),
      staffName: typeof arr[19] === 'string' && arr[19].trim() ? arr[19].trim() : undefined,
      notes: typeof arr[20] === 'string' && arr[20].trim() ? arr[20].trim() : undefined,
    };
  } catch (err) {
    console.warn('[VAT QR Decode Error]:', err);
    return null;
  }
};

/**
 * Reads `?v=` or `?vat_verify=` from current browser URL if present.
 */
export const parseVatVerifyFromLocation = (): DecodedVatVerifyPayload | null => {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('v') || params.get('vat_verify');
    if (!token) return null;
    return decodeVatVerifyToken(token);
  } catch {
    return null;
  }
};

/**
 * Reads optional `&s=` or `&shopId=` parameter from current browser URL for shop logo & name lookup.
 */
export const parseVatShopIdFromLocation = (): string | null => {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const shopId = (params.get('s') || params.get('shopId') || '').trim();
    return shopId || null;
  } catch {
    return null;
  }
};

/**
 * Builds clean structured plain-text details (used in offline text QR mode).
 * Intentionally omits bare `Tel:` / phone numbers and customer details for privacy and clean scanning.
 */
export const buildVatInvoiceTextPayload = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings
): string => {
  const countryLabels = getShopCountryLabels(settings);
  const curr = cleanQrText(settings.currency || countryLabels.defaultCurrency) || countryLabels.defaultCurrency;
  const decimals = getCurrencyDecimals(curr);
  const vatRate =
    typeof invoice.vatRatePercent === 'number'
      ? invoice.vatRatePercent
      : typeof settings.defaultVatRate === 'number'
      ? settings.defaultVatRate
      : countryLabels.defaultVatRate;

  const shopName = cleanQrText(settings.shopName || '');
  const vatTrn = cleanQrText(settings.vatAccountNumber || '');
  const crNumber = cleanQrText(settings.crNumber || '');

  let formattedDate = cleanQrText(invoice.date || '');
  try {
    const parsed = new Date(invoice.date);
    if (!isNaN(parsed.getTime())) {
      formattedDate = parsed.toLocaleString('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    }
  } catch {
    // Keep original date string
  }

  const subtotal = Number(invoice.subtotal) || 0;
  const discount = Number(invoice.discount) || 0;
  const tax = Number(invoice.tax) || 0;
  const total = Number(invoice.total) || 0;
  const paid = typeof invoice.paidAmount === 'number' ? invoice.paidAmount : total;
  const due = Math.max(0, +(total - paid).toFixed(decimals));
  const payMethod = cleanQrText(invoice.paymentMethod || 'Cash') || 'Cash';
  const isVatInv = Boolean(settings.enableVat) || tax > 0;

  const itemLines: string[] = [];
  if (Array.isArray(invoice.items) && invoice.items.length > 0) {
    invoice.items.slice(0, 5).forEach((it, idx) => {
      const nm = cleanQrText(it?.productName || 'Item');
      const shortNm = nm.length > 26 ? `${nm.slice(0, 23)}...` : nm;
      const qt = Number(it?.quantity) || 1;
      const lt =
        typeof it?.lineTotal === 'number' ? ` = ${curr} ${it.lineTotal.toFixed(decimals)}` : '';
      itemLines.push(`${idx + 1}. ${shortNm} x${qt}${lt}`);
    });
    if (invoice.items.length > 5) {
      itemLines.push(`+${invoice.items.length - 5} more items`);
    }
  }

  const lines: string[] = [
    isVatInv ? 'TAX INVOICE VERIFICATION' : 'INVOICE VERIFICATION',
    `Invoice: ${cleanQrText(invoice.id)}`,
    `Date: ${formattedDate}`,
    shopName ? `Shop: ${shopName}` : '',
    ...itemLines,
    discount > 0
      ? `Subtotal: ${curr} ${subtotal.toFixed(decimals)} | Disc: -${discount.toFixed(decimals)}`
      : `Subtotal: ${curr} ${subtotal.toFixed(decimals)}`,
    isVatInv
      ? `VAT (${vatRate}%): ${tax > 0 ? `${curr} ${tax.toFixed(decimals)}` : 'Included'}`
      : '',
    `Grand Total: ${curr} ${total.toFixed(decimals)}`,
    `Paid: ${curr} ${paid.toFixed(decimals)}${due > 0.0001 ? ` | Due: ${curr} ${due.toFixed(decimals)}` : ' (PAID)'} | ${payMethod}`,
    vatTrn ? `${countryLabels.taxShort}: ${vatTrn}` : '',
    crNumber ? `${countryLabels.regShort}: ${crNumber}` : '',
  ].filter(Boolean);

  return lines.join('\n');
};

/**
 * Primary QR Payload Builder:
 * - In URL/Auto mode (with Super Admin global Netlify link or live public origin), builds
 *   `https://<origin>/?v=<token>&s=<shopId>` so scanning displays the verified Tax Invoice +
 *   the issuing shop's own Name & Logo (while hiding customer details).
 * - In Offline Text mode (or localhost without a public domain configured), encodes clean plain text.
 */
export const buildVatInvoiceQrPayload = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  const baseUrl = resolveVatQrBaseUrl(settings, globalUrlOverride);
  if (baseUrl) {
    const token = encodeVatVerifyToken(invoice, settings);
    const sid = cleanQrText(shopIdOverride || readActiveShopIdSafe());
    return sid
      ? `${baseUrl}/?v=${token}&s=${encodeURIComponent(sid)}`
      : `${baseUrl}/?v=${token}`;
  }
  return buildVatInvoiceTextPayload(invoice, settings);
};

export interface VatQrMatrix {
  viewBoxSize: number;
  pathD: string;
  moduleCount: number;
  quietModules: number;
}

const getQrMatrix = (payload: string) => {
  const ecLevel: 'M' | 'L' = payload.length <= 220 ? 'M' : 'L';
  return QRCode.create(payload, { errorCorrectionLevel: ecLevel });
};

/**
 * Synchronously generates a crisp vector QR matrix path with ISO-18004 standard 4-module quiet zone.
 */
export const createQrVectorData = (payload: string): VatQrMatrix => {
  const qr = getQrMatrix(payload);
  const size = qr.modules.size;
  const quiet = 4;
  const viewBoxSize = size + quiet * 2;

  let pathD = '';
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (qr.modules.get(r, c)) {
        let run = 1;
        while (c + run < size && qr.modules.get(r, c + run)) {
          run++;
        }
        pathD += `M${c + quiet},${r + quiet}h${run}v1h-${run}z`;
        c += run;
      } else {
        c++;
      }
    }
  }

  return { viewBoxSize, pathD, moduleCount: size, quietModules: quiet };
};

/**
 * Synchronously renders a razor-sharp integer-scaled PNG Data URL (e.g. 6px/module + 4-module quiet zone).
 */
export const generateVatQrPngDataUrl = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  moduleScale: number = 6,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  if (typeof document === 'undefined') return '';
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings, shopIdOverride, globalUrlOverride);
    const qr = getQrMatrix(payload);
    const count = qr.modules.size;
    const quiet = 4;
    const totalModules = count + quiet * 2;
    const scale = Math.max(4, Math.round(moduleScale));
    const canvasSize = totalModules * scale;

    const canvas = document.createElement('canvas');
    canvas.width = canvasSize;
    canvas.height = canvasSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r++) {
      let c = 0;
      while (c < count) {
        if (qr.modules.get(r, c)) {
          let run = 1;
          while (c + run < count && qr.modules.get(r, c + run)) {
            run++;
          }
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, run * scale, scale);
          c += run;
        } else {
          c++;
        }
      }
    }

    return canvas.toDataURL('image/png');
  } catch (err) {
    console.warn('[VAT QR PNG Generation Error]:', err);
    return '';
  }
};

/**
 * Generates an inline <svg> HTML string with ISO 4-module quiet zone & merged horizontal runs.
 */
export const generateVatQrSvgHtml = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  pixelSize: number = 128,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings, shopIdOverride, globalUrlOverride);
    const { viewBoxSize, pathD } = createQrVectorData(payload);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" shape-rendering="crispEdges" role="img" aria-label="VAT Invoice QR Code"><rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#ffffff"/><path d="${pathD}" fill="#000000"/></svg>`;
  } catch (err) {
    console.warn('[VAT QR SVG Generation Error]:', err);
    return '';
  }
};

/**
 * Generates the best HTML image tag (integer-scaled PNG with SVG fallback) for thermal receipt printing.
 */
export const generateVatQrPrintHtml = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  displayPx: number = 132,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  const pngUrl = generateVatQrPngDataUrl(invoice, settings, 6, shopIdOverride, globalUrlOverride);
  if (pngUrl) {
    return `<img src="${pngUrl}" alt="VAT Invoice QR" width="${displayPx}" height="${displayPx}" class="vat-qr-img" style="width:${displayPx}px;height:${displayPx}px;display:block;margin:0 auto;background:#ffffff;image-rendering:pixelated;" />`;
  }
  return generateVatQrSvgHtml(invoice, settings, displayPx, shopIdOverride, globalUrlOverride);
};

/**
 * Synchronously draws a crisp, scannable VAT QR Code onto an HTML5 Canvas context
 * using integer pixel alignment and ISO 4-module white quiet zone.
 */
export const drawVatQrOnCanvas = (
  ctx: CanvasRenderingContext2D,
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  x: number,
  y: number,
  size: number,
  shopIdOverride?: string,
  globalUrlOverride?: string
): void => {
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings, shopIdOverride, globalUrlOverride);
    const qr = getQrMatrix(payload);
    const count = qr.modules.size;
    const quiet = 4;
    const totalModules = count + quiet * 2;

    // Detect active canvas scaling (e.g. 2x Retina) so each QR module aligns 1:1 on physical pixels
    const transform = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    const scaleFactor = transform && transform.a > 0 ? Math.max(1, transform.a) : 1;
    const availablePhysicalPx = Math.floor(size * scaleFactor);
    const intModulePx = Math.max(2, Math.floor(availablePhysicalPx / totalModules));
    const exactQrPhysicalPx = totalModules * intModulePx;
    const drawnLogicalSize = exactQrPhysicalPx / scaleFactor;
    const padX = Math.max(0, (size - drawnLogicalSize) / 2);
    const padY = Math.max(0, (size - drawnLogicalSize) / 2);

    ctx.save();
    // Crisp pure white background across the full QR container
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, size, size);

    if (typeof document !== 'undefined') {
      const offscreen = document.createElement('canvas');
      offscreen.width = exactQrPhysicalPx;
      offscreen.height = exactQrPhysicalPx;
      const octx = offscreen.getContext('2d');
      if (octx) {
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, exactQrPhysicalPx, exactQrPhysicalPx);
        octx.fillStyle = '#000000';
        for (let r = 0; r < count; r++) {
          let c = 0;
          while (c < count) {
            if (qr.modules.get(r, c)) {
              let run = 1;
              while (c + run < count && qr.modules.get(r, c + run)) {
                run++;
              }
              octx.fillRect(
                (c + quiet) * intModulePx,
                (r + quiet) * intModulePx,
                run * intModulePx,
                intModulePx
              );
              c += run;
            } else {
              c++;
            }
          }
        }
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(offscreen, x + padX, y + padY, drawnLogicalSize, drawnLogicalSize);
        ctx.restore();
        return;
      }
    }

    // Fallback without overlapping floor/ceil bleed
    const cell = size / totalModules;
    ctx.fillStyle = '#000000';
    for (let r = 0; r < count; r++) {
      let c = 0;
      while (c < count) {
        if (qr.modules.get(r, c)) {
          let run = 1;
          while (c + run < count && qr.modules.get(r, c + run)) {
            run++;
          }
          ctx.fillRect(
            x + (c + quiet) * cell,
            y + (r + quiet) * cell,
            run * cell,
            cell
          );
          c += run;
        } else {
          c++;
        }
      }
    }
    ctx.restore();
  } catch (err) {
    console.warn('[VAT QR Canvas Draw Error]:', err);
  }
};
