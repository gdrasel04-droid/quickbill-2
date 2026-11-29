import QRCode from 'qrcode';
import { Invoice, ShopSettings } from '../types';
import { getCurrencyDecimals, getShopCountryLabels } from './helpers';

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
  items?: Array<{
    productName: string;
    quantity: number;
    lineTotal?: number;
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
  items: Array<{ name: string; qty: number; total?: number }>;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  vatRate: number;
  total: number;
  paidAmount: number;
  paymentMethod: string;
  isVatEnabled: boolean;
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

/**
 * Resolves the verification base URL for URL-based iPhone Camera QR codes.
 * Returns null if offline plain-text QR mode should be used instead (including localhost
 * and AI Studio preview *.run.app origins which block external phones with a cookie/auth screen).
 */
export const resolveVatQrBaseUrl = (settings: ShopSettings): string | null => {
  if (settings.vatQrFormat === 'text') return null;

  const customUrl = (settings.publicVerifyBaseUrl || '').trim().replace(/\/+$/, '');
  if (customUrl) {
    const normalized = /^https?:\/\//i.test(customUrl) ? customUrl : `https://${customUrl}`;
    if (!isAuthWalledOrLocalOrigin(normalized)) {
      return normalized;
    }
  }

  if (typeof window !== 'undefined' && window.location && window.location.origin) {
    const origin = window.location.origin.replace(/\/+$/, '');
    if (!isAuthWalledOrLocalOrigin(origin) && /^https?:\/\//i.test(origin)) {
      return origin;
    }
  }

  return null;
};

/**
 * Encodes live shop + invoice details into a compact URL-safe token so any smartphone
 * opening the link immediately displays the verified Tax Invoice card offline from URL state.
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
  const customerRaw = cleanQrText(invoice.customerName || 'Walk-in Customer') || 'Walk-in Customer';
  const customer = customerRaw.length > 28 ? `${customerRaw.slice(0, 25)}...` : customerRaw;
  const payMethod = cleanQrText(invoice.paymentMethod || 'Cash') || 'Cash';

  // Store compact unix seconds timestamp when valid to save QR bytes
  let compactDate: number | string = cleanQrText(invoice.date || '');
  const parsedMs = Date.parse(invoice.date || '');
  if (!isNaN(parsedMs)) {
    compactDate = Math.floor(parsedMs / 1000);
  }

  // Up to 4 compact items [name, qty, lineTotal]
  const rawItems = Array.isArray(invoice.items) ? invoice.items : [];
  const compactItems = rawItems.slice(0, 4).map((it) => {
    const nm = cleanQrText(it?.productName || 'Item');
    const shortNm = nm.length > 26 ? `${nm.slice(0, 23)}...` : nm;
    const qt = Number(it?.quantity) || 1;
    const lt = typeof it?.lineTotal === 'number' ? +it.lineTotal.toFixed(3) : undefined;
    return lt !== undefined ? [shortNm, qt, lt] : [shortNm, qt];
  });
  if (rawItems.length > 4) {
    const rem = rawItems.length - 4;
    compactItems.push([`+${rem} more item${rem > 1 ? 's' : ''}`, 1]);
  }

  const tuple = [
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

  return utf8ToBase64Url(JSON.stringify(tuple));
};

/**
 * Decodes a `?v=` token back into structured invoice verification fields.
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
    }));

    return {
      shopName: String(arr[1] || 'BULBUL PHONES AND ELECTRONICS'),
      vatTrn: String(arr[2] || ''),
      crNumber: String(arr[3] || ''),
      phone: String(arr[4] || ''),
      address: String(arr[5] || ''),
      invoiceId: String(arr[6] || ''),
      dateIsoOrText,
      customerName: String(arr[8] || 'Walk-in Customer'),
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
 * Builds clean structured plain-text details (used in offline text QR mode).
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
  const phone = cleanQrText(settings.phone || '');
  const rawAddress = cleanQrText((settings.address || '').replace(/\s*\n+\s*/g, ', '));
  const address = rawAddress.length > 64 ? `${rawAddress.slice(0, 61)}...` : rawAddress;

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
  const due = Math.max(0, +(total - paid).toFixed(3));
  const customerRaw = cleanQrText(invoice.customerName || 'Walk-in Customer') || 'Walk-in Customer';
  const customer = customerRaw.length > 26 ? `${customerRaw.slice(0, 23)}...` : customerRaw;
  const payMethod = cleanQrText(invoice.paymentMethod || 'Cash') || 'Cash';

  let itemsLine = '';
  if (Array.isArray(invoice.items) && invoice.items.length > 0) {
    const first = invoice.items[0];
    const firstName = cleanQrText(first?.productName || 'Item');
    const shortName = firstName.length > 24 ? `${firstName.slice(0, 21)}...` : firstName;
    const totalPcs = invoice.items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
    if (invoice.items.length === 1) {
      itemsLine = `Item: ${first.quantity || 1}x ${shortName}`;
    } else {
      itemsLine = `Items (${totalPcs} pcs): ${first.quantity || 1}x ${shortName} +${invoice.items.length - 1} more`;
    }
  }

  const shopMetaParts = [
    crNumber ? `${countryLabels.regShort}: ${crNumber}` : '',
    phone ? `Tel: ${phone}` : '',
  ].filter(Boolean);

  const vatLine =
    tax > 0
      ? `VAT(${vatRate}%): ${curr} ${tax.toFixed(decimals)}`
      : settings.enableVat
        ? `VAT(${vatRate}%): Incl.`
        : `VAT: ${curr} ${(0).toFixed(decimals)}`;

  const lines: string[] = [
    'TAX INVOICE',
    shopName ? `Shop: ${shopName}` : '',
    vatTrn ? `${countryLabels.taxShort}: ${vatTrn}` : '',
    shopMetaParts.length > 0 ? shopMetaParts.join(' | ') : '',
    address ? `Addr: ${address}` : '',
    `Inv: ${cleanQrText(invoice.id)} | ${formattedDate}`,
    `Cust: ${customer}`,
    itemsLine,
    discount > 0
      ? `Sub: ${curr} ${subtotal.toFixed(decimals)} | Disc: -${discount.toFixed(decimals)}`
      : `Sub: ${curr} ${subtotal.toFixed(decimals)}`,
    `${vatLine} | Total: ${curr} ${total.toFixed(decimals)}`,
    `Paid: ${curr} ${paid.toFixed(decimals)}${due > 0.0001 ? ` | Due: ${curr} ${due.toFixed(decimals)}` : ' (PAID)'} | ${payMethod}`,
  ].filter(Boolean);

  return lines.join('\n');
};

/**
 * Primary QR Payload Builder:
 * - In URL/Auto mode (with public HTTPS origin or configured publicVerifyBaseUrl), builds
 *   `https://<origin>/?v=<token>` so iPhone Direct Camera triggers Safari and opens the full
 *   Tax Invoice Verification Card cleanly (avoiding iOS Data Detector's CR-only trap).
 * - In Offline Text mode (or localhost without a public domain configured), encodes clean plain text.
 */
export const buildVatInvoiceQrPayload = (
  invoice: VatQrInvoiceInput,
  settings: ShopSettings
): string => {
  const baseUrl = resolveVatQrBaseUrl(settings);
  if (baseUrl) {
    const token = encodeVatVerifyToken(invoice, settings);
    return `${baseUrl}/?v=${token}`;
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
  moduleScale: number = 6
): string => {
  if (typeof document === 'undefined') return '';
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings);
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
  pixelSize: number = 128
): string => {
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings);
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
  displayPx: number = 132
): string => {
  const pngUrl = generateVatQrPngDataUrl(invoice, settings, 6);
  if (pngUrl) {
    return `<img src="${pngUrl}" alt="VAT Invoice QR" width="${displayPx}" height="${displayPx}" class="vat-qr-img" style="width:${displayPx}px;height:${displayPx}px;display:block;margin:0 auto;background:#ffffff;image-rendering:pixelated;" />`;
  }
  return generateVatQrSvgHtml(invoice, settings, displayPx);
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
  size: number
): void => {
  try {
    const payload = buildVatInvoiceQrPayload(invoice, settings);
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
