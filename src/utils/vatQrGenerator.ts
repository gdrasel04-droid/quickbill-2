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
    .replace(/[\x00-\x1f\x7f]/g, ' ')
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

const utf8ToNumericToken = (input: string): string => {
  const bytes = new TextEncoder().encode(input);
  let acc = BigInt(1);
  const shift = BigInt(8);
  for (let i = 0; i < bytes.length; i++) {
    acc = (acc << shift) | BigInt(bytes[i]);
  }
  return '2' + acc.toString(10);
};

const numericTokenToUtf8 = (token: string): string | null => {
  if (!/^2[0-9]+$/.test(token)) return null;
  let acc = BigInt(token.slice(1));
  const one = BigInt(1);
  const eight = BigInt(8);
  const mask = BigInt(255);
  const reversed: number[] = [];
  while (acc > one) {
    reversed.push(Number(acc & mask));
    acc = acc >> eight;
  }
  if (acc !== one) return null;
  reversed.reverse();
  return new TextDecoder().decode(new Uint8Array(reversed));
};

const CURR_TO_CODE: Record<string, string> = {
  BHD: 'B',
  BDT: 'D',
  SAR: 'S',
  AED: 'A',
  USD: 'U',
  OMR: 'O',
  KWD: 'K',
  QAR: 'Q',
  EUR: 'E',
  GBP: 'G',
};
const CODE_TO_CURR: Record<string, string> = Object.fromEntries(
  Object.entries(CURR_TO_CODE).map(([k, v]) => [v, k])
);

const PAY_TO_CODE: Record<string, string> = {
  Cash: 'C',
  Card: 'K',
  BenefitPay: 'B',
  UPI: 'U',
  Credit: 'R',
  'Mobile Banking': 'M',
  'Bank Transfer': 'T',
};
const CODE_TO_PAY: Record<string, string> = Object.fromEntries(
  Object.entries(PAY_TO_CODE).map(([k, v]) => [v, k])
);

const formatCompactNum = (num: number): string => {
  const rounded = +Number(num || 0).toFixed(3);
  return rounded === 0 ? '' : String(rounded);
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
  const currCode = CURR_TO_CODE[curr.toUpperCase()] || curr;
  const vatRate =
    typeof invoice.vatRatePercent === 'number'
      ? invoice.vatRatePercent
      : typeof settings.defaultVatRate === 'number'
      ? settings.defaultVatRate
      : 10;

  const rawShopName = cleanQrText(settings.shopName || '');
  const vatTrn = cleanQrText(settings.vatAccountNumber || '');
  const crNumber = cleanQrText(settings.crNumber || '');
  const phone = cleanQrText(settings.phone || '');
  const rawAddress = cleanQrText((settings.address || '').replace(/\s*\n+\s*/g, ', '));

  const subtotal = +(Number(invoice.subtotal) || 0).toFixed(3);
  const discount = +(Number(invoice.discount) || 0).toFixed(3);
  const tax = +(Number(invoice.tax) || 0).toFixed(3);
  const total = +(Number(invoice.total) || 0).toFixed(3);
  const paid = +(
    typeof invoice.paidAmount === 'number' ? invoice.paidAmount : total
  ).toFixed(3);
  const payMethod = cleanQrText(invoice.paymentMethod || 'Cash') || 'Cash';
  const payCode = PAY_TO_CODE[payMethod] || payMethod;

  // Store compact base36 unix seconds timestamp when valid to save QR bytes
  let compactDate = cleanQrText(invoice.date || '');
  const parsedMs = Date.parse(invoice.date || '');
  if (!isNaN(parsedMs)) {
    compactDate = Math.floor(parsedMs / 1000).toString(36);
  }

  const rawItems = Array.isArray(invoice.items) ? invoice.items : [];
  const rawStaff = cleanQrText(invoice.agentName || '');
  const rawNotes = cleanQrText(invoice.notes || '').replace(/\[Customer[^\]]*\]/gi, '').trim();
  const invId = cleanQrText(invoice.id);
  const isVatFlag = settings.enableVat || tax > 0 ? '1' : '';

  const buildPackedPayload = (
    maxShopLen: number,
    maxItems: number,
    maxItemNameLen: number,
    includeItemPrice: boolean,
    maxAddrLen: number,
    maxStaffLen: number,
    maxNotesLen: number
  ): string => {
    const shopName =
      rawShopName.length > maxShopLen
        ? `${rawShopName.slice(0, Math.max(4, maxShopLen - 2))}..`
        : rawShopName;
    const address =
      maxAddrLen <= 0
        ? ''
        : rawAddress.length > maxAddrLen
        ? `${rawAddress.slice(0, Math.max(4, maxAddrLen - 2))}..`
        : rawAddress;

    const itemEntries = rawItems.slice(0, maxItems).map((it) => {
      const nm = cleanQrText(it?.productName || 'Item')
        .replace(/[\x1d\x1e\x1f]/g, ' ')
        .trim();
      const shortNm =
        nm.length > maxItemNameLen
          ? `${nm.slice(0, Math.max(4, maxItemNameLen - 2))}..`
          : nm;
      const qt = Number(it?.quantity) || 1;
      const lt =
        includeItemPrice && typeof it?.lineTotal === 'number'
          ? formatCompactNum(it.lineTotal)
          : '';
      return lt ? `${shortNm}\x1d${qt}\x1d${lt}` : qt !== 1 ? `${shortNm}\x1d${qt}` : shortNm;
    });
    if (rawItems.length > maxItems) {
      itemEntries.push(`+${rawItems.length - maxItems} more`);
    }

    const staffName =
      maxStaffLen <= 0
        ? ''
        : rawStaff.length > maxStaffLen
        ? `${rawStaff.slice(0, Math.max(4, maxStaffLen - 2))}..`
        : rawStaff;
    const notes =
      maxNotesLen <= 0
        ? ''
        : rawNotes.length > maxNotesLen
        ? `${rawNotes.slice(0, Math.max(4, maxNotesLen - 2))}..`
        : rawNotes;

    const fields = [
      shopName,
      vatTrn,
      crNumber,
      phone,
      invId,
      compactDate,
      currCode,
      formatCompactNum(subtotal) || '0',
      formatCompactNum(discount),
      formatCompactNum(tax),
      String(vatRate),
      formatCompactNum(total) || '0',
      Math.abs(paid - total) < 0.0005 ? '' : formatCompactNum(paid) || '0',
      payCode,
      isVatFlag,
      itemEntries.join('\x1e'),
      address,
      staffName,
      notes,
    ];
    while (fields.length > 16 && !fields[fields.length - 1]) {
      fields.pop();
    }
    return fields.join('\x1f');
  };

  // Adaptive target: keep UTF-8 payload <= 116 bytes so QR Numeric mode lands in compact Version 8-9 (49x49..53x53)
  const encoder = new TextEncoder();
  let packed = buildPackedPayload(26, 3, 18, true, 22, 12, 18);
  if (encoder.encode(packed).length > 120) {
    packed = buildPackedPayload(22, 2, 16, true, 0, 10, 0);
  }
  if (encoder.encode(packed).length > 116) {
    packed = buildPackedPayload(20, 2, 14, false, 0, 0, 0);
  }
  if (encoder.encode(packed).length > 112) {
    packed = buildPackedPayload(18, 1, 14, false, 0, 0, 0);
  }

  return utf8ToNumericToken(packed);
};

/**
 * Decodes a `?v=` token (v2 numeric or legacy v1 base64url JSON) back into verification fields.
 * Customer identity remains redacted for privacy.
 */
export const decodeVatVerifyToken = (token: string): DecodedVatVerifyPayload | null => {
  try {
    const cleanToken = (token || '').trim();
    if (!cleanToken) return null;

    // 1. Decode dense v2 numeric token (`2` + BigInt decimal UTF-8 bytes)
    if (/^2[0-9]+$/.test(cleanToken)) {
      const packed = numericTokenToUtf8(cleanToken);
      if (packed !== null) {
        const f = packed.split('\x1f');
        if (f.length >= 15) {
          const rawDate = f[5] || '';
          let dateIsoOrText = '';
          if (/^[0-9a-z]+$/i.test(rawDate) && rawDate.length >= 5 && rawDate.length <= 8) {
            const sec = parseInt(rawDate, 36);
            if (!isNaN(sec) && sec > 100000000) {
              dateIsoOrText = new Date(sec * 1000).toISOString();
            }
          }
          if (!dateIsoOrText) dateIsoOrText = rawDate;

          const items = (f[15] || '')
            .split('\x1e')
            .filter(Boolean)
            .map((entry) => {
              const parts = entry.split('\x1d');
              const parsedTotal =
                parts[2] !== undefined && parts[2] !== '' ? Number(parts[2]) : undefined;
              return {
                name: parts[0] || 'Item',
                qty: Number(parts[1]) || 1,
                total: parsedTotal !== undefined && !isNaN(parsedTotal) ? parsedTotal : undefined,
              };
            });

          const currRaw = f[6] || 'BHD';
          const currency = CODE_TO_CURR[currRaw] || currRaw;
          const total = Number(f[11]) || 0;
          const paidAmount = f[12] === '' || f[12] === undefined ? total : Number(f[12]) || 0;
          const payRaw = f[13] || 'Cash';
          const paymentMethod = CODE_TO_PAY[payRaw] || payRaw;

          return {
            shopName: f[0] || 'Shop',
            vatTrn: f[1] || '',
            crNumber: f[2] || '',
            phone: f[3] || '',
            address: f[16] || '',
            invoiceId: f[4] || '',
            dateIsoOrText,
            customerName: '',
            items,
            currency,
            subtotal: Number(f[7]) || 0,
            discount: Number(f[8]) || 0,
            tax: Number(f[9]) || 0,
            vatRate: f[10] !== '' && f[10] !== undefined ? Number(f[10]) : 10,
            total,
            paidAmount,
            paymentMethod,
            isVatEnabled: f[14] === '1',
            staffName: f[17] && f[17].trim() ? f[17].trim() : undefined,
            notes: f[18] && f[18].trim() ? f[18].trim() : undefined,
          };
        }
      }
    }

    // 2. Legacy v1 base64url JSON tuple fallback (full backward compatibility)
    const jsonStr = base64UrlToUtf8(cleanToken);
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
    invoice.items.slice(0, 4).forEach((it, idx) => {
      const nm = cleanQrText(it?.productName || 'Item');
      const shortNm = nm.length > 20 ? `${nm.slice(0, 18)}..` : nm;
      const qt = Number(it?.quantity) || 1;
      const lt =
        typeof it?.lineTotal === 'number' ? ` = ${curr} ${it.lineTotal.toFixed(decimals)}` : '';
      itemLines.push(`${idx + 1}. ${shortNm} x${qt}${lt}`);
    });
    if (invoice.items.length > 4) {
      itemLines.push(`+${invoice.items.length - 4} more items`);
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
  const effectiveLen = /[?&]v=2[0-9]+/.test(payload)
    ? Math.round(payload.length * 0.52)
    : payload.length;
  const ecLevel: 'Q' | 'M' | 'L' =
    effectiveLen <= 95 ? 'Q' : effectiveLen <= 240 ? 'M' : 'L';
  return QRCode.create(payload, { errorCorrectionLevel: ecLevel });
};

/**
 * Synchronously generates a crisp vector QR matrix path with clean 3-module quiet zone.
 */
export const createQrVectorData = (payload: string): VatQrMatrix => {
  const qr = getQrMatrix(payload);
  const size = qr.modules.size;
  const quiet = 3;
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
 * Synchronously renders a razor-sharp integer-scaled PNG Data URL (default 8px/module + 4-module quiet zone).
 */
export const generateVatQrPngDataUrl = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  moduleScale: number = 8,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  if (typeof document === 'undefined') return '';
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings, shopIdOverride, globalUrlOverride);
    const qr = getQrMatrix(payload);
    const count = qr.modules.size;
    const quiet = 3;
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
  pixelSize: number = 132,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings, shopIdOverride, globalUrlOverride);
    const { viewBoxSize, pathD } = createQrVectorData(payload);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${viewBoxSize} ${viewBoxSize}" shape-rendering="crispEdges" role="img" aria-label="VAT Invoice QR Code" style="width:${pixelSize}px;height:${pixelSize}px;display:block;margin:0 auto;background:#ffffff;shape-rendering:crispEdges;"><rect width="${viewBoxSize}" height="${viewBoxSize}" fill="#ffffff"/><path d="${pathD}" fill="#000000"/></svg>`;
  } catch (err) {
    console.warn('[VAT QR SVG Generation Error]:', err);
    return '';
  }
};

/**
 * Generates crisp vector SVG HTML (native 203/300 DPI printer sharpness with zero bitmap blurring)
 * with high-res PNG fallback for thermal receipt printing.
 */
export const generateVatQrPrintHtml = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings,
  displayPx: number = 132,
  shopIdOverride?: string,
  globalUrlOverride?: string
): string => {
  const svgHtml = generateVatQrSvgHtml(invoice, settings, displayPx, shopIdOverride, globalUrlOverride);
  if (svgHtml) {
    return svgHtml;
  }
  const pngUrl = generateVatQrPngDataUrl(invoice, settings, 10, shopIdOverride, globalUrlOverride);
  if (pngUrl) {
    return `<img src="${pngUrl}" alt="VAT Invoice QR" width="${displayPx}" height="${displayPx}" class="vat-qr-img" style="width:${displayPx}px;height:${displayPx}px;display:block;margin:0 auto;background:#ffffff;image-rendering:pixelated;" />`;
  }
  return '';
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
    const quiet = 3;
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
