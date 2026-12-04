import JsBarcode from 'jsbarcode';
import { Invoice, RepairJob, ShopSettings } from '../types';
import { getCurrencyDecimals, getShopCountryLabels, sanitizeItemWarranty } from './helpers';
import { isExclusiveVatInvoice } from './calculations';
import { generateVatQrPrintHtml, shouldShowVatQr } from './vatQrGenerator';

export type ThermalPaperWidth = '80mm' | '58mm';

/**
 * Generates pure vector SVG barcode string synchronously without any external CDN or network requests.
 * 100% offline, local, and desktop Nativefier friendly.
 */
export const generateInlineBarcodeSvg = (
  code: string,
  widthScale: number = 1.3,
  heightPx: number = 26
): string => {
  try {
    const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const safeCode = (code || '').trim() || 'INV-0000';
    JsBarcode(svgNode, safeCode, {
      format: 'CODE128',
      width: widthScale,
      height: heightPx,
      displayValue: false,
      margin: 0,
      background: 'transparent',
      lineColor: '#000000',
    });
    return svgNode.outerHTML;
  } catch {
    try {
      const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const sanitized = code.replace(/[^A-Za-z0-9]/g, '') || '00000000';
      JsBarcode(svgNode, sanitized, {
        format: 'CODE128',
        width: widthScale,
        height: heightPx,
        displayValue: false,
        margin: 0,
        background: 'transparent',
        lineColor: '#000000',
      });
      return svgNode.outerHTML;
    } catch {
      return `<div style="font-family:monospace;font-size:11px;font-weight:900;text-align:center;letter-spacing:1px;">*${code}*</div>`;
    }
  }
};

/**
 * Escapes HTML characters safely.
 */
const escapeHtml = (text: string = ''): string => {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
};

/**
 * Detects if app is running inside Nativefier or Electron desktop wrapper.
 */
export const isDesktopApp = (): boolean => {
  if (typeof window === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('electron') || ua.includes('nativefier')) return true;
  const win = window as unknown as { process?: { versions?: { electron?: string } } };
  return Boolean(win?.process?.versions?.electron);
};

/**
 * Formats date and time cleanly.
 */
const getSplitDateTime = (dateStr: string): { date: string; time: string } => {
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const date = d.toLocaleDateString('en-GB', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
      const time = d.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
      return { date, time };
    }
  } catch {
    // fallback
  }
  return { date: dateStr || '', time: '' };
};

export interface ThermalDarknessStyles {
  textDarkness: number;
  logoDarkness: number;
  logoMonochrome: boolean;
  logoInvert: boolean;
  qrDarkness: number;
  textColorHex: string;
  textWeight: number;
  subTextWeight: number;
  textStrokeCss: string;
  borderPx: number;
  dashedBorderPx: number;
  logoFilterCss: string;
  qrFilterCss: string;
}

const clampNum = (val: unknown, min: number, max: number, fallback: number): number => {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

export const computeThermalDarknessStyles = (
  settings?: Partial<ShopSettings>
): ThermalDarknessStyles => {
  const textDarkness = clampNum(settings?.thermalTextDarkness, 70, 220, 135);
  const logoDarkness = clampNum(settings?.thermalLogoDarkness, 50, 250, 130);
  const logoMonochrome = settings?.thermalLogoMonochrome !== false;
  const logoInvert = settings?.thermalLogoInvert === true;
  const qrDarkness = clampNum(settings?.thermalQrDarkness, 70, 250, 165);

  const textWeight =
    textDarkness < 90
      ? 500
      : textDarkness < 110
      ? 600
      : textDarkness < 140
      ? 700
      : textDarkness < 175
      ? 800
      : 900;
  const subTextWeight = Math.min(900, textWeight + 100);

  let textColorHex = '#000000';
  if (textDarkness < 100) {
    const grayLevel = Math.round(((100 - textDarkness) / 30) * 72);
    const hex = grayLevel.toString(16).padStart(2, '0');
    textColorHex = `#${hex}${hex}${hex}`;
  }

  const strokePx =
    textDarkness <= 105
      ? 0
      : +(((textDarkness - 105) / 115) * 0.44).toFixed(2);
  const textStrokeCss = strokePx > 0 ? `${strokePx}px ${textColorHex}` : '0px transparent';

  const borderPx = +(Math.max(0.8, 1 + (textDarkness - 100) / 110)).toFixed(2);
  const dashedBorderPx = +(Math.max(0.7, 0.9 + (textDarkness - 100) / 130)).toFixed(2);

  // Logo filter: high-resolution crisp edge contrast for 203 DPI thermal heads + optional B&W & Invert
  const logoContrast =
    logoDarkness <= 100
      ? Math.round(96 + (logoDarkness - 50) * 0.56)
      : Math.round(128 + (logoDarkness - 100) * 1.5);
  const logoBrightness =
    logoDarkness <= 100
      ? Math.round(100 + (100 - logoDarkness) * 1.0)
      : Math.max(54, Math.round(100 - (logoDarkness - 100) * 0.22));

  const logoFilterParts: string[] = [];
  if (logoInvert) logoFilterParts.push('invert(100%)');
  if (logoMonochrome) logoFilterParts.push('grayscale(100%)');
  logoFilterParts.push(`contrast(${logoContrast}%)`);
  logoFilterParts.push(`brightness(${logoBrightness}%)`);
  const logoFilterCss = logoFilterParts.join(' ');

  // QR & Barcode filter: high-contrast pure black & white modules
  const qrContrast =
    qrDarkness <= 100
      ? Math.round(110 + (qrDarkness - 70) * 0.65)
      : Math.round(135 + (qrDarkness - 100) * 1.55);
  const qrBrightness =
    qrDarkness <= 100
      ? Math.round(100 + (100 - qrDarkness) * 0.85)
      : Math.max(56, Math.round(100 - (qrDarkness - 100) * 0.2));
  const qrFilterCss = `grayscale(100%) contrast(${qrContrast}%) brightness(${qrBrightness}%)`;

  return {
    textDarkness,
    logoDarkness,
    logoMonochrome,
    logoInvert,
    qrDarkness,
    textColorHex,
    textWeight,
    subTextWeight,
    textStrokeCss,
    borderPx,
    dashedBorderPx,
    logoFilterCss,
    qrFilterCss,
  };
};

/**
 * Builds the centered Thermal Header Brand Block:
 * - If custom Payment QR is configured: renders [QR + "Scan To Pay"] side-by-side with [Shop Logo]
 * - If no Payment QR is configured: renders [Shop Logo] centered alone
 * Respects custom logoSizePx, paymentQrSizePx, and thermal darkness settings while safely fitting 80mm / 58mm roll paper.
 */
const buildThermalBrandHeaderHtml = (settings: ShopSettings, is58: boolean): string => {
  const scaleFactor = is58 ? 0.78 : 1;
  const maxTotalWidth = is58 ? 156 : 242;

  let logoPx = Math.round(Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48)) * scaleFactor);
  let qrPx = Math.round(Math.max(36, Math.min(140, Number(settings.paymentQrSizePx) || 64)) * scaleFactor);

  const hasPaymentQr = Boolean(settings.paymentQrUrl && settings.paymentQrUrl.trim());
  const logoSrc = escapeHtml(settings.logoUrl || '/quick-bill-logo.png');

  if (hasPaymentQr) {
    if (logoPx + qrPx > maxTotalWidth) {
      const ratio = maxTotalWidth / (logoPx + qrPx);
      logoPx = Math.max(24, Math.floor(logoPx * ratio));
      qrPx = Math.max(34, Math.floor(qrPx * ratio));
    }
    const qrSrc = escapeHtml((settings.paymentQrUrl || '').trim());
    const qrLabel = escapeHtml((settings.paymentQrLabel || 'Scan To Pay').trim() || 'Scan To Pay');

    return `
      <div class="header-brand-row">
        <div class="header-qr-col">
          <img src="${qrSrc}" alt="Payment QR" class="header-qr-img" style="width:${qrPx}px;height:${qrPx}px;" onerror="this.parentElement.style.display='none'" />
          <div class="header-qr-caption">${qrLabel}</div>
        </div>
        <div class="header-logo-col">
          <img src="${logoSrc}" alt="Logo" class="header-logo-paired" style="width:${logoPx}px;height:${logoPx}px;" onerror="this.style.display='none'" />
        </div>
      </div>
    `;
  }

  const soloLogoPx = Math.min(is58 ? 100 : 120, logoPx);
  return `
    <div class="header-logo-solo-wrap">
      <img src="${logoSrc}" alt="Logo" class="header-logo" style="width:${soloLogoPx}px;height:${soloLogoPx}px;display:block;margin:0 auto;" onerror="this.parentElement.style.display='none'" />
    </div>
  `;
};

/**
 * Removes any leftover top-level desktop thermal print portal & dynamic @page style.
 */
export const cleanupThermalPrintPortal = (): void => {
  if (typeof document === 'undefined') return;
  document.body?.classList.remove('printing-thermal-portal');
  document.getElementById('quickbill-thermal-print-root')?.remove();
  document.getElementById('quickbill-thermal-page-style')?.remove();
};

/**
 * Resolves effective horizontal wrap padding based on thermalFitMode setting.
 * Default 'fit-paper' uses 0.25mm side padding so the receipt fills 100% of the 72mm printable head edge-to-edge.
 */
export const getThermalWrapPadding = (settings: ShopSettings, is58: boolean): string => {
  if (settings.thermalFitMode === 'centered') {
    const customSideMm = Math.max(1, Math.min(12, Number(settings.desktopThermalLeftMarginMm) || 4));
    return `1.5mm ${customSideMm}mm 2.5mm ${customSideMm}mm`;
  }
  return is58 ? '1mm 0.2mm 2mm 0.2mm' : '1mm 0.25mm 2mm 0.25mm';
};

/**
 * Triggers printing cleanly on both Nativefier/Electron desktop and standard web/mobile browsers:
 * - On Electron/Nativefier (`isDesktopApp()`): mounts a direct top-level `#quickbill-thermal-print-root`
 *   and injects `@page { size: <width> auto; margin: 0mm; }` directly into `<head>`, avoiding
 *   Electron's offscreen-iframe scaling and Default-margin bugs that leave blank side gaps.
 * - On Web/Mobile browsers: prints via dedicated iframe with 100% `@media print` width fill.
 */
const executeThermalPrintDocument = (
  bodyInnerHtml: string,
  innerCss: string,
  printWidth: string,
  wrapPadding: string,
  is58: boolean,
  frameId: string,
  docTitle: string,
  immediate: boolean = false,
  darkness?: ThermalDarknessStyles
): void => {
  cleanupThermalPrintPortal();
  const oldFrame = document.getElementById(frameId);
  if (oldFrame) oldFrame.remove();

  const bodyFontSize = is58 ? '10.5px' : '11.8px';
  const activeDarkness = darkness || computeThermalDarknessStyles();

  // Desktop / Nativefier (Electron) Path: direct top-level print portal
  if (isDesktopApp()) {
    const styleEl = document.createElement('style');
    styleEl.id = 'quickbill-thermal-page-style';

    styleEl.textContent = `
      @page {
        size: ${printWidth} auto;
        margin: 0mm;
      }
      #quickbill-thermal-print-root {
        display: none;
      }
      @media print {
        html, body {
          width: 100% !important;
          max-width: 100% !important;
          min-width: 0 !important;
          height: auto !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          color: ${activeDarkness.textColorHex} !important;
          overflow: visible !important;
          display: block !important;
        }
        body.printing-thermal-portal > *:not(#quickbill-thermal-print-root) {
          display: none !important;
        }
        body.printing-thermal-portal #quickbill-thermal-print-root {
          display: block !important;
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #ffffff !important;
          color: ${activeDarkness.textColorHex} !important;
          font-family: Arial, Helvetica, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
          font-size: ${bodyFontSize} !important;
          line-height: 1.28 !important;
          font-weight: ${activeDarkness.textWeight} !important;
          -webkit-text-stroke: ${activeDarkness.textStrokeCss} !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        #quickbill-thermal-print-root * {
          box-sizing: border-box !important;
          margin: 0;
          padding: 0;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        #quickbill-thermal-print-root .thermal-wrap {
          display: block !important;
          width: 100% !important;
          max-width: 100% !important;
          height: auto !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: ${wrapPadding} !important;
          box-sizing: border-box !important;
          text-align: left !important;
          background: #ffffff !important;
          page-break-after: avoid !important;
          break-after: avoid !important;
        }
        ${innerCss}
      }
    `;
    document.head.appendChild(styleEl);

    const portalEl = document.createElement('div');
    portalEl.id = 'quickbill-thermal-print-root';
    portalEl.innerHTML = bodyInnerHtml;
    document.body.appendChild(portalEl);
    document.body.classList.add('printing-thermal-portal');

    let cleaned = false;
    const doCleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.removeEventListener('afterprint', doCleanup);
      cleanupThermalPrintPortal();
    };
    window.addEventListener('afterprint', doCleanup, { once: true });
    setTimeout(doCleanup, 90000);

    const runWindowPrint = () => {
      try {
        window.focus();
        window.print();
      } catch (e) {
        console.error('Desktop thermal print error:', e);
        doCleanup();
      }
    };

    const imgs = Array.from(portalEl.querySelectorAll('img'));
    const pendingImgs = imgs.filter((img) => !img.complete);
    if (pendingImgs.length === 0) {
      setTimeout(runWindowPrint, immediate ? 0 : 90);
    } else {
      let settled = false;
      const finishOnce = () => {
        if (settled) return;
        settled = true;
        setTimeout(runWindowPrint, 70);
      };
      const safetyTimer = setTimeout(finishOnce, 450);
      Promise.all(
        pendingImgs.map(
          (img) =>
            new Promise<void>((res) => {
              img.addEventListener('load', () => res(), { once: true });
              img.addEventListener('error', () => res(), { once: true });
            })
        )
      ).then(() => {
        clearTimeout(safetyTimer);
        finishOnce();
      });
    }
    return;
  }

  // Standard Web / Mobile Browser Path: clean iframe with 100% print width fill
  const iframe = document.createElement('iframe');
  iframe.id = frameId;
  iframe.style.position = 'fixed';
  iframe.style.top = '-9999px';
  iframe.style.left = '-9999px';
  iframe.style.width = printWidth;
  iframe.style.minWidth = printWidth;
  iframe.style.height = '150px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    window.print();
    return;
  }

  const iframeCss = `
    * {
      box-sizing: border-box !important;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @page {
      size: ${printWidth} auto;
      margin: 0mm;
    }
    html, body {
      width: ${printWidth} !important;
      max-width: ${printWidth} !important;
      height: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: ${activeDarkness.textColorHex} !important;
      font-family: Arial, Helvetica, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      font-size: ${bodyFontSize};
      line-height: 1.28;
      font-weight: ${activeDarkness.textWeight};
      -webkit-text-stroke: ${activeDarkness.textStrokeCss};
      -webkit-font-smoothing: antialiased;
    }
    .thermal-wrap {
      display: block !important;
      width: 100% !important;
      max-width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: ${wrapPadding} !important;
      box-sizing: border-box !important;
      text-align: left !important;
      background: #ffffff;
    }
    @media print {
      html, body {
        width: 100% !important;
        max-width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: ${activeDarkness.textColorHex} !important;
        overflow: visible !important;
      }
      .thermal-wrap {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: ${wrapPadding} !important;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
    }
    ${innerCss}
  `;

  const fullHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8" />
      <title>${escapeHtml(docTitle)}</title>
      <style>${iframeCss}</style>
    </head>
    <body>
      ${bodyInnerHtml}
    </body>
    </html>
  `;

  doc.open();
  doc.write(fullHtml);
  doc.close();

  const triggerThermalPrint = () => {
    try {
      const wrapEl = doc.querySelector('.thermal-wrap') as HTMLElement;
      if (wrapEl) {
        const measuredHeight = wrapEl.scrollHeight || wrapEl.offsetHeight;
        if (measuredHeight > 0) {
          iframe.style.height = `${measuredHeight + 12}px`;
        }
      }
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (e) {
      console.error('Thermal receipt iframe error, falling back:', e);
      window.print();
    } finally {
      setTimeout(() => {
        iframe.remove();
      }, 5000);
    }
  };

  const imgs = Array.from(doc.images || []);
  const pendingImgs = imgs.filter((img) => !img.complete);
  if (pendingImgs.length === 0) {
    setTimeout(triggerThermalPrint, immediate ? 0 : 120);
  } else {
    let settled = false;
    const finishOnce = () => {
      if (settled) return;
      settled = true;
      setTimeout(triggerThermalPrint, 80);
    };
    const safetyTimer = setTimeout(finishOnce, 450);
    Promise.all(
      pendingImgs.map(
        (img) =>
          new Promise<void>((res) => {
            img.addEventListener('load', () => res(), { once: true });
            img.addEventListener('error', () => res(), { once: true });
          })
      )
    ).then(() => {
      clearTimeout(safetyTimer);
      finishOnce();
    });
  }
};

export interface BuiltThermalReceiptDocument {
  bodyInnerHtml: string;
  innerCss: string;
  printWidth: string;
  wrapPadding: string;
  is58: boolean;
  docTitle: string;
  fullHtml: string;
}

/**
 * Renders non-collapsing vertical line spacers at the bottom of a thermal receipt
 * or repair ticket so the printer feeds exact blank lines before auto-cut.
 */
function buildThermalExtraEndLinesHtml(extraLinesRaw?: number, is58?: boolean): string {
  const count = Math.max(0, Math.min(20, Math.floor(Number(extraLinesRaw) || 0)));
  if (count <= 0) return '';
  const lineH = is58 ? '4mm' : '4.5mm';
  const divs = Array.from({ length: count })
    .map(() => `<div style="height:${lineH};line-height:${lineH};font-size:1px;">&nbsp;</div>`)
    .join('');
  return `<div class="thermal-extra-feed" aria-hidden="true">${divs}</div>`;
}

/**
 * Builds a complete standalone thermal receipt HTML document + CSS payload.
 * Shared by both standard browser printing and Electron Silent Print Bridge.
 */
export const buildThermalReceiptDocument = (
  invoice: Invoice,
  settings: ShopSettings,
  paperWidth: ThermalPaperWidth = '80mm'
): BuiltThermalReceiptDocument => {
  const is58 = paperWidth === '58mm';
  // 72mm matches the active POS-80 / Gainscha GA-E200i printhead width (72.00mm in driver)
  const printWidth = is58 ? '48mm' : '72mm';
  const wrapPadding = getThermalWrapPadding(settings, is58);
  const darkness = computeThermalDarknessStyles(settings);

  const countryLabels = getShopCountryLabels(settings);
  const isBD = countryLabels.isBD;
  const shopName = settings.shopName || 'QUICK LINE PHONE ACCESSORIES';
  const crNumber = settings.crNumber || (isBD ? '' : '94103-1');
  const phone = settings.phone || (isBD ? '' : '34392298');
  const address = settings.address || (isBD ? countryLabels.defaultAddress : 'Sitra Wadiyan BLOCK:608-ROAD:821-Building:A720, Kingdom of Bahrain');
  const currency = settings.currency || (isBD ? 'BDT' : 'BD');
  const decimals = getCurrencyDecimals(currency);
  const isVat = settings.enableVat === true || (Number(invoice.tax) || 0) > 0;
  const vatTrn = settings.vatAccountNumber || '';

  const paidAmt = typeof invoice.paidAmount === 'number' ? invoice.paidAmount : invoice.total;
  const dueAmt = Math.max(0, +(invoice.total - paidAmt).toFixed(decimals));
  const isPaidInFull = dueAmt <= 0.001;

  const { date: formattedDate, time: formattedTime } = getSplitDateTime(invoice.date);

  // Exact warranty & return policy from Shop Settings (empty = omit completely from receipt)
  const hasExplicitShopPolicy = settings.warrantyPolicy !== undefined;
  const rawTerms = (
    hasExplicitShopPolicy
      ? settings.warrantyPolicy || ''
      : (settings.defaultTerms && settings.defaultTerms.trim()) ||
        (invoice.termsAndConditions && invoice.termsAndConditions.trim()) ||
        ''
  ).trim();

  const customFooter = (
    (settings.invoiceFooterNote && settings.invoiceFooterNote.trim()) ||
    'THANK YOU FOR YOUR BUSINESS'
  ).trim();

  // Avoid repeating shop name in footer if already in customFooter note
  const footerContainsShop = customFooter
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .includes(shopName.toLowerCase().replace(/[^a-z]/g, '').slice(0, 8));

  // Generate crisp inline vector barcode
  const barcodeSvgHtml = generateInlineBarcodeSvg(
    invoice.id,
    is58 ? 1.2 : 1.3,
    is58 ? 22 : 26
  );

  // Generate crisp vector VAT verification QR code when VAT is enabled (or invoice carries tax)
  const showVatQr = shouldShowVatQr(settings, invoice);
  const vatQrHtml = showVatQr
    ? generateVatQrPrintHtml(invoice, settings, is58 ? 118 : 132)
    : '';

  // Address lines formatted cleanly
  const addressLines = address
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // 4-Column Item Table Rows with strict separation to prevent RATE and TOTAL collision
  const itemsTableRowsHtml = invoice.items
    .map((item, idx) => {
      const priceFormatted = item.sellPrice.toFixed(3);
      const totalFormatted = item.lineTotal.toFixed(3);
      const cleanWarranty = sanitizeItemWarranty(item.warranty);
      const hasImeis = Boolean(item.imeis && item.imeis.length > 0);

      return `
        <tr class="item-main-tr">
          <td class="col-name">
            <span class="item-title">${idx + 1}. ${escapeHtml(item.productName)}</span>
          </td>
          <td class="col-qty">${item.quantity}</td>
          <td class="col-rate">${priceFormatted}</td>
          <td class="col-tot">${totalFormatted}</td>
        </tr>
        ${
          hasImeis || cleanWarranty
            ? `
            <tr class="item-sub-tr">
              <td colspan="4" class="col-sub">
                ${
                  hasImeis
                    ? `<div class="sub-imei">IMEI: ${escapeHtml(item.imeis.join(', '))}</div>`
                    : ''
                }
                ${
                  cleanWarranty
                    ? `<div class="sub-warranty">Warranty: ${escapeHtml(cleanWarranty)}</div>`
                    : ''
                }
              </td>
            </tr>
          `
            : ''
        }
      `;
    })
    .join('');

  // Warranty Change / Replacement History Log (when present on invoice)
  const warrantyClaims = Array.isArray(invoice.warrantyClaims) ? invoice.warrantyClaims : [];
  const warrantyClaimsHtml =
    warrantyClaims.length > 0
      ? `<div class="warranty-log-box">
          <div class="warranty-log-head">*** WARRANTY CHANGE LOG (${warrantyClaims.length}x) ***</div>
          <div class="warranty-log-orig">Orig. Sale Date: ${escapeHtml(formattedDate)}</div>
          ${warrantyClaims
            .map((c, idx) => {
              const changeDateFmt = getSplitDateTime(c.replacementDate || c.createdAt).date;
              const imeiSwapLine =
                c.imei || c.replacementImei
                  ? `<div class="warranty-log-imei">${c.imei ? `Old: ${escapeHtml(c.imei)}` : ''}${
                      c.replacementImei ? ` -> New: ${escapeHtml(c.replacementImei)}` : ''
                    }</div>`
                  : '';
              return `<div class="warranty-log-entry">
                <div><strong>#${c.claimNumber || idx + 1} ${escapeHtml(c.actionType)}:</strong> ${escapeHtml(
                c.productName
              )}</div>
                <div><strong>Change Date:</strong> ${escapeHtml(changeDateFmt)}</div>
                ${imeiSwapLine}
                <div><strong>Remark:</strong> ${escapeHtml(c.issueRemark)}</div>
              </div>`;
            })
            .join('')}
        </div>`
      : '';

  const receiptCss = `

        .center {
          text-align: center !important;
          width: 100% !important;
        }

        .bold {
          font-weight: 900;
        }

        .divider-solid {
          width: 100%;
          border-bottom: ${darkness.borderPx}px solid ${darkness.textColorHex};
          margin: 3px 0;
          clear: both;
        }

        .divider-dashed {
          width: 100%;
          border-bottom: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex};
          margin: 3px 0;
          clear: both;
        }

        .header-logo-solo-wrap {
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          width: 100% !important;
          text-align: center !important;
          margin: 0 auto 3px auto !important;
        }

        .header-logo {
          object-fit: contain;
          border-radius: 6px;
          margin: 0 auto !important;
          display: block !important;
          image-rendering: -webkit-optimize-contrast;
          image-rendering: crisp-edges;
          filter: ${darkness.logoFilterCss};
        }

        .header-brand-row {
          display: flex;
          align-items: flex-start;
          justify-content: center;
          gap: ${is58 ? '7px' : '11px'};
          margin: 0 auto 3px auto;
          width: 100%;
        }

        .header-qr-col {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
        }

        .header-qr-img {
          object-fit: contain;
          display: block;
          margin: 0 auto;
          image-rendering: pixelated;
          image-rendering: crisp-edges;
          background: #ffffff;
          filter: ${darkness.qrFilterCss};
        }

        .header-qr-caption {
          font-size: ${is58 ? '8.5px' : '10px'};
          font-weight: ${darkness.subTextWeight};
          color: ${darkness.textColorHex};
          text-align: center;
          line-height: 1.15;
          margin-top: 2px;
          white-space: nowrap;
        }

        .header-logo-col {
          display: flex;
          align-items: flex-start;
          justify-content: center;
        }

        .header-logo-paired {
          object-fit: contain;
          border-radius: 6px;
          display: block;
          background: #ffffff;
          image-rendering: -webkit-optimize-contrast;
          image-rendering: crisp-edges;
          filter: ${darkness.logoFilterCss};
        }

        .shop-title {
          font-size: ${is58 ? '13px' : '15.5px'};
          font-weight: ${darkness.subTextWeight};
          text-transform: uppercase;
          line-height: 1.2;
          letter-spacing: 0.15px;
          color: ${darkness.textColorHex};
          text-align: center;
          margin-bottom: 1px;
          word-break: break-word;
        }

        .shop-subtitle {
          font-size: ${is58 ? '9.5px' : '10.5px'};
          font-weight: ${darkness.textWeight};
          color: ${darkness.textColorHex};
          text-align: center;
          margin-bottom: 1px;
          line-height: 1.2;
        }

        .shop-meta-line {
          font-size: ${is58 ? '9.5px' : '10.8px'};
          font-weight: ${darkness.textWeight};
          color: ${darkness.textColorHex};
          text-align: center;
          margin-bottom: 1px;
          line-height: 1.25;
          word-break: break-word;
        }

        .invoice-type-box {
          display: inline-block;
          border: ${darkness.borderPx}px solid ${darkness.textColorHex};
          border-radius: 3px;
          padding: 1.5px 7px;
          font-size: ${is58 ? '9.5px' : '10.5px'};
          font-weight: ${darkness.subTextWeight};
          margin: 2px 0 1px 0;
          text-transform: uppercase;
          letter-spacing: 0.25px;
          text-align: center;
        }

        /* 2-Column Structured Metadata Table */
        .meta-table {
          width: 100% !important;
          table-layout: fixed !important;
          border-collapse: collapse !important;
          margin: 2px 0 !important;
        }

        .meta-table tr {
          width: 100% !important;
        }

        .meta-table td {
          padding: 1.2px 0 !important;
          font-size: ${is58 ? '9.5px' : '11px'} !important;
          line-height: 1.28 !important;
          vertical-align: top !important;
        }

        .meta-td-left {
          width: 54% !important;
          text-align: left !important;
          padding-right: 2px !important;
          word-break: break-word !important;
        }

        .meta-td-right {
          width: 46% !important;
          text-align: right !important;
          word-break: break-word !important;
        }

        .meta-td-full {
          width: 100% !important;
          text-align: left !important;
          padding: 1px 0 !important;
          word-break: break-word !important;
        }

        /* 4-Column Items Table (Readable, Bold, Perfectly Separated) */
        .items-table {
          width: 100% !important;
          table-layout: fixed !important;
          border-collapse: collapse !important;
          margin: 2px 0 !important;
        }

        .items-table th {
          font-size: ${is58 ? '9.5px' : '11px'} !important;
          font-weight: ${darkness.subTextWeight} !important;
          padding: 2.2px 0 !important;
          border-bottom: ${darkness.borderPx}px solid ${darkness.textColorHex} !important;
          line-height: 1.25 !important;
        }

        .th-name {
          text-align: left !important;
          width: 43% !important;
          padding-right: 2px !important;
        }

        .th-qty {
          text-align: center !important;
          width: 13% !important;
        }

        .th-rate {
          text-align: right !important;
          width: 22% !important;
          padding-right: 5px !important;
          box-sizing: border-box !important;
        }

        .th-tot {
          text-align: right !important;
          width: 22% !important;
          box-sizing: border-box !important;
        }

        .item-main-tr td {
          padding: 2px 0 1px 0 !important;
          font-size: ${is58 ? '10px' : '11.5px'} !important;
          line-height: 1.28 !important;
          vertical-align: top !important;
        }

        .col-name {
          width: 43% !important;
          text-align: left !important;
          padding-right: 2px !important;
          word-break: break-word !important;
          overflow-wrap: break-word !important;
        }

        .item-title {
          font-weight: 900 !important;
        }

        .col-qty {
          width: 13% !important;
          text-align: center !important;
          font-weight: 800 !important;
          white-space: nowrap !important;
        }

        .col-rate {
          width: 22% !important;
          text-align: right !important;
          font-weight: 800 !important;
          white-space: nowrap !important;
          padding-right: 5px !important;
          box-sizing: border-box !important;
        }

        .col-tot {
          width: 22% !important;
          text-align: right !important;
          font-weight: 900 !important;
          white-space: nowrap !important;
          box-sizing: border-box !important;
        }

        .item-sub-tr td {
          padding: 0 0 2px 0 !important;
          border-bottom: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex} !important;
          font-size: ${is58 ? '9px' : '10px'} !important;
          line-height: 1.25 !important;
        }

        .sub-imei {
          font-weight: ${darkness.textWeight} !important;
          word-break: break-all !important;
          color: ${darkness.textColorHex} !important;
        }

        .sub-warranty {
          font-style: italic !important;
          font-weight: ${darkness.textWeight} !important;
          color: ${darkness.textColorHex} !important;
        }

        /* Totals Table */
        .totals-table {
          width: 100% !important;
          table-layout: fixed !important;
          border-collapse: collapse !important;
          margin: 2px 0 !important;
        }

        .totals-table tr {
          width: 100% !important;
        }

        .totals-table td {
          padding: 1.5px 0 !important;
          font-size: ${is58 ? '10px' : '11.5px'} !important;
          line-height: 1.3 !important;
        }

        .tot-lbl {
          width: 56% !important;
          text-align: left !important;
          font-weight: 800 !important;
          white-space: nowrap !important;
        }

        .tot-val {
          width: 44% !important;
          text-align: right !important;
          font-weight: 900 !important;
          white-space: nowrap !important;
        }

        .grand-tr td {
          font-size: ${is58 ? '12px' : '14px'} !important;
          font-weight: ${darkness.subTextWeight} !important;
          padding: 3px 0 !important;
          border-top: ${darkness.borderPx}px solid ${darkness.textColorHex} !important;
          border-bottom: ${darkness.borderPx}px solid ${darkness.textColorHex} !important;
        }

        .paid-tr td {
          padding-top: 2px !important;
        }

        .due-tr td {
          font-weight: ${darkness.subTextWeight} !important;
          padding-top: 1.5px !important;
        }

        /* Notes Box */
        .notes-box {
          border: ${darkness.borderPx}px solid ${darkness.textColorHex};
          border-radius: 2px;
          padding: 2px 4px;
          margin: 2.5px 0 2px 0;
          font-size: ${is58 ? '9px' : '10.5px'};
          font-weight: ${darkness.textWeight};
          line-height: 1.25;
          word-break: break-word;
        }

        /* Warranty Change / Replacement Log Box */
        .warranty-log-box {
          border: ${darkness.borderPx}px solid ${darkness.textColorHex};
          border-radius: 3px;
          padding: 3px 4px;
          margin: 3px 0;
          font-size: ${is58 ? '8.5px' : '9.5px'};
          line-height: 1.28;
          word-break: break-word;
        }
        .warranty-log-head {
          text-align: center;
          font-weight: 900;
          text-transform: uppercase;
        }
        .warranty-log-orig {
          text-align: center;
          font-weight: 800;
          margin-bottom: 2px;
          border-bottom: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex};
          padding-bottom: 2px;
        }
        .warranty-log-entry {
          padding: 2px 0;
          border-bottom: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex};
        }
        .warranty-log-entry:last-child {
          border-bottom: none;
          padding-bottom: 0;
        }
        .warranty-log-imei {
          font-family: monospace;
          font-weight: 800;
        }

        /* Barcode Box */
        .barcode-box {
          text-align: center;
          margin: 3.5px auto 1px auto;
          width: 100% !important;
          overflow: hidden;
        }

        .barcode-box svg {
          width: 100% !important;
          max-width: 94% !important;
          height: ${is58 ? '22px' : '26px'} !important;
          display: block;
          margin: 0 auto;
          filter: ${darkness.qrFilterCss};
        }

        .barcode-code {
          font-family: Arial, Helvetica, sans-serif;
          font-size: ${is58 ? '9.5px' : '10.8px'};
          font-weight: 900;
          letter-spacing: 0.8px;
          margin-top: 1px;
          text-align: center;
        }

        /* Terms Box */
        .terms-box {
          font-size: ${is58 ? '9px' : '10px'};
          line-height: 1.28;
          margin-top: 3px;
          text-align: center;
          word-break: break-word;
        }

        .terms-head {
          font-weight: 900;
          text-transform: uppercase;
          margin-bottom: 1px;
        }

        .terms-content {
          margin-top: 1px;
          text-align: center;
          font-weight: 600;
          white-space: pre-line;
          word-break: break-word;
          line-height: 1.28;
        }

        /* Footer Note */
        .footer-note {
          font-size: ${is58 ? '9.5px' : '11px'};
          font-weight: 900;
          text-transform: uppercase;
          text-align: center;
          margin-top: 3px;
          line-height: 1.28;
        }

        .footer-sub {
          margin-top: 1px;
          font-size: ${is58 ? '9px' : '10px'};
          font-weight: 800;
        }

        /* VAT Verification QR Code */
        .vat-qr-box {
          margin-top: 4px;
          padding: 4px 2px 2px;
          border-top: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex};
          text-align: center;
          width: 100%;
          background: #ffffff;
        }

        .vat-qr-title {
          font-size: ${is58 ? '8.5px' : '9.5px'};
          font-weight: ${darkness.subTextWeight};
          text-transform: uppercase;
          letter-spacing: 0.3px;
          margin-bottom: 2px;
        }

        .vat-qr-box svg,
        .vat-qr-box img.vat-qr-img {
          display: block;
          margin: 0 auto;
          width: ${is58 ? '118px' : '132px'} !important;
          height: ${is58 ? '118px' : '132px'} !important;
          background: #ffffff !important;
          border: none !important;
          padding: 0 !important;
          filter: none !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          shape-rendering: crispEdges;
          image-rendering: pixelated;
          image-rendering: crisp-edges;
        }

        .vat-qr-sub {
          font-size: ${is58 ? '8px' : '8.8px'};
          font-weight: 700;
          margin-top: 3px;
          line-height: 1.2;
        }
  `;

  const receiptBodyHtml = `
      <div class="thermal-wrap">
        <!-- 1. HEADER (Balanced & Clean) -->
        <div class="center">
          ${buildThermalBrandHeaderHtml(settings, is58)}
          <h1 class="shop-title">${escapeHtml(shopName)}</h1>
          <div class="shop-subtitle">Mobile Phones, Accessories &amp; Repair Center</div>
          ${addressLines.map((line) => `<div class="shop-meta-line">${escapeHtml(line)}</div>`).join('')}
          <div class="shop-meta-line">${[phone ? `Tel: ${escapeHtml(phone)}` : '', crNumber ? `${escapeHtml(countryLabels.regShort)}: ${escapeHtml(crNumber)}` : ''].filter(Boolean).join(' • ')}</div>
          ${
            isVat && vatTrn
              ? `<div class="shop-meta-line bold">${escapeHtml(countryLabels.taxShort)}: ${escapeHtml(vatTrn)}</div>`
              : ''
          }
          ${
            settings.tinNumber
              ? `<div class="shop-meta-line">e-TIN: ${escapeHtml(settings.tinNumber)}</div>`
              : ''
          }
          <div class="invoice-type-box">
            ${isVat ? 'TAX INVOICE / فاتورة ضريبية' : 'SALES INVOICE / فاتورة مبيعات'}
          </div>
          ${
            invoice.invoiceStatus && invoice.invoiceStatus !== 'Active'
              ? `<div style="margin-top:4px;padding:3px 6px;border:1px solid #000;font-weight:900;font-size:${is58 ? '9px' : '10px'};text-transform:uppercase;">
                  *** ${escapeHtml(invoice.invoiceStatus)} ***${
                    (Number(invoice.refundAmount) || 0) > 0
                      ? ` | REFUND: ${(Number(invoice.refundAmount) || 0).toFixed(decimals)} ${escapeHtml(currency)}`
                      : ''
                  }
                </div>`
              : ''
          }
        </div>

        <div class="divider-solid"></div>

        <!-- 2. INVOICE METADATA (Structured 2-Column Table) -->
        <table class="meta-table">
          <colgroup>
            <col style="width: 54%;" />
            <col style="width: 46%;" />
          </colgroup>
          <tr>
            <td class="meta-td-left">Invoice: <b>${escapeHtml(invoice.id)}</b></td>
            <td class="meta-td-right">Time: <b>${escapeHtml(formattedTime || '12:00 PM')}</b></td>
          </tr>
          <tr>
            <td class="meta-td-left">Date: <b>${escapeHtml(formattedDate)}</b></td>
            <td class="meta-td-right">Cashier: <b>Admin</b></td>
          </tr>
          <tr>
            <td class="meta-td-left">Customer: <b>${escapeHtml(invoice.customerName || 'Walk-In Customer')}</b></td>
            <td class="meta-td-right">Payment: <b>${escapeHtml(invoice.paymentMethod || 'Cash')}</b></td>
          </tr>
          ${
            invoice.customerPhone
              ? `<tr>
                  <td colspan="2" class="meta-td-full">Phone: <b>${escapeHtml(invoice.customerPhone)}</b></td>
                </tr>`
              : ''
          }
        </table>

        <!-- 3. ITEMS TABLE (Strict Separation with Fixed Layout) -->
        <table class="items-table">
          <colgroup>
            <col style="width: 43%;" />
            <col style="width: 13%;" />
            <col style="width: 22%;" />
            <col style="width: 22%;" />
          </colgroup>
          <thead>
            <tr>
              <th class="th-name">ITEM / IMEI</th>
              <th class="th-qty">QTY</th>
              <th class="th-rate">RATE</th>
              <th class="th-tot">TOTAL ${escapeHtml(currency)}</th>
            </tr>
          </thead>
          <tbody>
            ${itemsTableRowsHtml}
          </tbody>
        </table>

        <div class="divider-dashed"></div>

        <!-- 4. TOTALS TABLE (Balanced & Clear) -->
        <table class="totals-table">
          <colgroup>
            <col style="width: 56%;" />
            <col style="width: 44%;" />
          </colgroup>
          <tr>
            <td class="tot-lbl">Subtotal:</td>
            <td class="tot-val">${invoice.subtotal.toFixed(3)} ${currency}</td>
          </tr>
          ${
            invoice.discount > 0
              ? `<tr>
                  <td class="tot-lbl">Discount:</td>
                  <td class="tot-val">-${invoice.discount.toFixed(3)} ${currency}</td>
                </tr>`
              : ''
          }
          ${
            invoice.tax > 0
              ? `<tr>
                  <td class="tot-lbl">VAT (${invoice.vatRatePercent || settings.defaultVatRate || 10}% ${isExclusiveVatInvoice(invoice) ? 'Excl.' : 'Incl.'}):</td>
                  <td class="tot-val">${isExclusiveVatInvoice(invoice) ? '+' : ''}${invoice.tax.toFixed(3)} ${currency}</td>
                </tr>`
              : ''
          }
          <tr class="grand-tr">
            <td class="tot-lbl">Grand Total / الإجمالي:</td>
            <td class="tot-val">${invoice.total.toFixed(3)} ${currency}</td>
          </tr>
          <tr class="paid-tr">
            <td class="tot-lbl">Payment:</td>
            <td class="tot-val">${escapeHtml(invoice.paymentMethod || 'Cash')}</td>
          </tr>
          <tr>
            <td class="tot-lbl">Paid Amount:</td>
            <td class="tot-val">${paidAmt.toFixed(3)} ${currency}</td>
          </tr>
          <tr class="due-tr">
            <td class="tot-lbl">Due Amount:</td>
            <td class="tot-val">${
              isPaidInFull ? `0.000 ${currency} (Settled)` : `${dueAmt.toFixed(3)} ${currency}`
            }</td>
          </tr>
        </table>

        ${
          invoice.notes
            ? `<div class="notes-box">Notes: ${escapeHtml(invoice.notes)}</div>`
            : ''
        }

        ${warrantyClaimsHtml}

        <div class="divider-solid"></div>

        <!-- 5. INLINE VECTOR BARCODE -->
        <div class="barcode-box">
          ${barcodeSvgHtml}
          <div class="barcode-code">${escapeHtml(invoice.id)}</div>
        </div>

        <!-- 6. WARRANTY & TERMS -->
        ${
          rawTerms
            ? `<div class="terms-box">
                <div class="terms-head">*** WARRANTY &amp; RETURN POLICY ***</div>
                <div class="terms-content">${escapeHtml(rawTerms).replace(/\n/g, '<br />')}</div>
              </div>`
            : ''
        }

        <!-- 7. FOOTER NOTE -->
        <div class="footer-note">
          <div>*** ${escapeHtml(customFooter)} ***</div>
          ${
            !footerContainsShop
              ? `<div class="footer-sub">${escapeHtml(shopName)}</div>`
              : ''
          }
        </div>

        <!-- 8. VAT TAX VERIFICATION QR CODE (ONLY WHEN VAT ENABLED) -->
        ${
          showVatQr && vatQrHtml
            ? `<div class="vat-qr-box">
                <div class="vat-qr-title">INVOICE QR • SCAN TO VERIFY</div>
                ${vatQrHtml}
                <div class="vat-qr-sub">${vatTrn ? `${escapeHtml(countryLabels.taxMini)}: ${escapeHtml(vatTrn)} • ` : ''}${escapeHtml(invoice.id)}</div>
              </div>`
            : ''
        }
        ${buildThermalExtraEndLinesHtml(settings.thermalExtraEndLines, is58)}
      </div>
  `;

  const docTitle = `Receipt - ${invoice.id}`;
  const bodyFontSize = is58 ? '10.5px' : '11.8px';
  const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    * {
      box-sizing: border-box !important;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    @page {
      size: ${printWidth} auto;
      margin: 0mm;
    }
    html, body {
      width: ${printWidth} !important;
      max-width: ${printWidth} !important;
      height: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: ${darkness.textColorHex} !important;
      font-family: Arial, Helvetica, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
      font-size: ${bodyFontSize};
      line-height: 1.28;
      font-weight: ${darkness.textWeight};
      -webkit-text-stroke: ${darkness.textStrokeCss};
      -webkit-font-smoothing: antialiased;
    }
    .thermal-wrap {
      display: block !important;
      width: 100% !important;
      max-width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      margin: 0 !important;
      padding: ${wrapPadding} !important;
      box-sizing: border-box !important;
      text-align: left !important;
      background: #ffffff;
    }
    @media print {
      html, body {
        width: 100% !important;
        max-width: 100% !important;
        height: auto !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        color: ${darkness.textColorHex} !important;
        overflow: visible !important;
      }
      .thermal-wrap {
        width: 100% !important;
        max-width: 100% !important;
        margin: 0 !important;
        padding: ${wrapPadding} !important;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
    }
    ${receiptCss}
  </style>
</head>
<body>
  ${receiptBodyHtml}
</body>
</html>`;

  return {
    bodyInnerHtml: receiptBodyHtml,
    innerCss: receiptCss,
    printWidth,
    wrapPadding,
    is58,
    docTitle,
    fullHtml,
  };
};

/**
 * Prints a clean, balanced, professional POS thermal receipt (80mm or 58mm).
 */
export const printThermalReceipt = (
  invoice: Invoice,
  settings: ShopSettings,
  paperWidth: ThermalPaperWidth = '80mm',
  _customMarginOffsetMm?: number,
  immediate: boolean = false
): void => {
  const built = buildThermalReceiptDocument(invoice, settings, paperWidth);
  executeThermalPrintDocument(
    built.bodyInnerHtml,
    built.innerCss,
    built.printWidth,
    built.wrapPadding,
    built.is58,
    'thermal-receipt-print-frame',
    built.docTitle,
    immediate,
    computeThermalDarknessStyles(settings)
  );
};

/**
 * Prints a crisp, clean customer Repair & Service Ticket on 80mm or 58mm thermal paper.
 * STRICT PRIVACY: Shows ONLY customer Total Bill, Advance Paid, and Balance Due.
 * Internal Spare Parts Cost, Service Charge breakdown, and Shop Profit are NEVER printed.
 */
export const buildThermalRepairTicketDocument = (
  repair: RepairJob,
  settings: ShopSettings,
  paperWidth: ThermalPaperWidth = '80mm'
): {
  bodyInnerHtml: string;
  innerCss: string;
  printWidth: string;
  wrapPadding: string;
  is58: boolean;
  docTitle: string;
  fullHtml: string;
} => {
  const is58 = paperWidth === '58mm';
  const printWidth = is58 ? '48mm' : '72mm';
  const wrapPadding = getThermalWrapPadding(settings, is58);
  const darkness = computeThermalDarknessStyles(settings);

  const countryLabels = getShopCountryLabels(settings);
  const isBD = countryLabels.isBD;
  const shopName = settings.shopName || 'QUICK LINE PHONE ACCESSORIES';
  const crNumber = settings.crNumber || (isBD ? '' : '94103-1');
  const phone = settings.phone || (isBD ? '' : '34392298');
  const address = settings.address || countryLabels.defaultAddress;
  const currency = settings.currency || (isBD ? 'BDT' : 'BD');
  const decimals = getCurrencyDecimals(currency);

  const totalBill = +Math.max(0, Number(repair.estimatedCost) || 0).toFixed(decimals);
  const advancePaid = +Math.max(0, Number(repair.advancePaid) || 0).toFixed(decimals);
  const dueAmt = +Math.max(0, Number(repair.dueAmount ?? totalBill - advancePaid)).toFixed(decimals);
  const isSettled = dueAmt <= 0.001;

  const { date: formattedDate, time: formattedTime } = getSplitDateTime(
    repair.receivedDate || repair.createdAt
  );
  const deliveryDisplay = repair.deliveryDate ? getSplitDateTime(repair.deliveryDate).date : '';
  const barcodeSvgHtml = generateInlineBarcodeSvg(
    repair.id,
    is58 ? 1.2 : 1.35,
    is58 ? 22 : 26
  );

  const addressLines = address
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const customFooter = (
    (settings.invoiceFooterNote && settings.invoiceFooterNote.trim()) ||
    'THANK YOU FOR YOUR BUSINESS'
  ).trim();

  const ticketCss = `
        .center { text-align: center !important; width: 100% !important; }
        .divider-solid {
          width: 100%;
          border-bottom: ${darkness.borderPx}px solid ${darkness.textColorHex};
          margin: 3.5px 0;
        }
        .divider-dashed {
          width: 100%;
          border-bottom: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex};
          margin: 3.5px 0;
        }
        .header-logo-solo-wrap {
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          width: 100% !important;
          text-align: center !important;
          margin: 0 auto 3px auto !important;
        }
        .header-logo {
          object-fit: contain;
          border-radius: 6px;
          margin: 0 auto !important;
          display: block !important;
          image-rendering: -webkit-optimize-contrast;
          image-rendering: crisp-edges;
          filter: ${darkness.logoFilterCss};
        }
        .header-brand-row {
          display: flex;
          align-items: flex-start;
          justify-content: center;
          gap: ${is58 ? '7px' : '11px'};
          margin: 0 auto 3px auto;
          width: 100%;
        }
        .header-qr-col {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
        }
        .header-qr-img {
          object-fit: contain;
          display: block;
          margin: 0 auto;
          image-rendering: pixelated;
          image-rendering: crisp-edges;
          background: #ffffff;
          filter: ${darkness.qrFilterCss};
        }
        .header-qr-caption {
          font-size: ${is58 ? '8.5px' : '10px'};
          font-weight: ${darkness.subTextWeight};
          color: ${darkness.textColorHex};
          text-align: center;
          line-height: 1.15;
          margin-top: 2px;
          white-space: nowrap;
        }
        .header-logo-col {
          display: flex;
          align-items: flex-start;
          justify-content: center;
        }
        .header-logo-paired {
          object-fit: contain;
          border-radius: 6px;
          display: block;
          background: #ffffff;
          image-rendering: -webkit-optimize-contrast;
          image-rendering: crisp-edges;
          filter: ${darkness.logoFilterCss};
        }
        .shop-title {
          font-size: ${is58 ? '13px' : '15.5px'};
          font-weight: 900;
          text-transform: uppercase;
          line-height: 1.2;
          text-align: center;
          margin-bottom: 1px;
          word-break: break-word;
        }
        .shop-subtitle {
          font-size: ${is58 ? '9.5px' : '10.5px'};
          font-weight: 700;
          text-align: center;
          margin-bottom: 1px;
        }
        .shop-meta-line {
          font-size: ${is58 ? '9.5px' : '10.6px'};
          font-weight: 800;
          text-align: center;
          margin-bottom: 1px;
          line-height: 1.25;
          word-break: break-word;
        }
        .ticket-badge {
          display: inline-block;
          border: ${darkness.borderPx}px solid ${darkness.textColorHex};
          border-radius: 3px;
          padding: 2px 8px;
          font-size: ${is58 ? '10px' : '11px'};
          font-weight: ${darkness.subTextWeight};
          margin: 3px 0 1px 0;
          text-transform: uppercase;
          letter-spacing: 0.3px;
        }
        .meta-table {
          width: 100% !important;
          table-layout: fixed !important;
          border-collapse: collapse !important;
          margin: 2px 0 !important;
        }
        .meta-table td {
          padding: 1.4px 0 !important;
          font-size: ${is58 ? '9.5px' : '11px'} !important;
          line-height: 1.28 !important;
          vertical-align: top !important;
          word-break: break-word !important;
        }
        .meta-left { width: 55%; text-align: left; padding-right: 2px; }
        .meta-right { width: 45%; text-align: right; }
        .detail-box {
          border: ${darkness.borderPx}px solid ${darkness.textColorHex};
          border-radius: 3px;
          padding: 4px 5px;
          margin: 3px 0;
        }
        .detail-row {
          font-size: ${is58 ? '9.8px' : '11px'};
          line-height: 1.32;
          margin-bottom: 2px;
          word-break: break-word;
        }
        .fault-box {
          margin-top: 3px;
          padding-top: 3px;
          border-top: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex};
          font-size: ${is58 ? '9.5px' : '10.8px'};
          line-height: 1.3;
          word-break: break-word;
        }
        .totals-table {
          width: 100% !important;
          table-layout: fixed !important;
          border-collapse: collapse !important;
          margin: 2px 0 !important;
        }
        .totals-table td {
          padding: 1.8px 0 !important;
          font-size: ${is58 ? '10px' : '11.5px'} !important;
          line-height: 1.3 !important;
        }
        .tot-lbl { width: 52%; text-align: left; font-weight: 800; }
        .tot-val { width: 48%; text-align: right; font-weight: 900; white-space: nowrap; }
        .grand-tr td {
          font-size: ${is58 ? '12px' : '14px'} !important;
          font-weight: ${darkness.subTextWeight} !important;
          padding: 3px 0 !important;
          border-top: ${darkness.borderPx}px solid ${darkness.textColorHex} !important;
          border-bottom: ${darkness.borderPx}px solid ${darkness.textColorHex} !important;
        }
        .due-tr td {
          font-size: ${is58 ? '11px' : '12.5px'} !important;
          font-weight: ${darkness.subTextWeight} !important;
          padding-top: 2px !important;
          border-top: ${darkness.dashedBorderPx}px dashed ${darkness.textColorHex} !important;
        }
        .barcode-box {
          text-align: center;
          margin: 4px auto 2px auto;
          width: 100%;
        }
        .barcode-box svg {
          width: 100% !important;
          max-width: 90% !important;
          height: ${is58 ? '22px' : '26px'} !important;
          display: block;
          margin: 0 auto;
          filter: ${darkness.qrFilterCss};
        }
        .barcode-code {
          font-size: ${is58 ? '9.5px' : '11px'};
          font-weight: 900;
          letter-spacing: 0.8px;
          margin-top: 1.5px;
          text-align: center;
        }
        .terms-box {
          font-size: ${is58 ? '8.5px' : '9.5px'};
          line-height: 1.28;
          margin-top: 3px;
          text-align: left;
          font-weight: 600;
        }
        .sign-row {
          display: flex;
          justify-content: space-between;
          margin-top: 10px;
          padding-top: 3px;
          border-top: 1px dashed #000;
          font-size: ${is58 ? '8.5px' : '9.5px'};
          font-weight: 700;
        }
        .footer-note {
          font-size: ${is58 ? '9.5px' : '10.8px'};
          font-weight: 900;
          text-transform: uppercase;
          text-align: center;
          margin-top: 4px;
        }
  `;

  const ticketBodyHtml = `
      <div class="thermal-wrap">
        <div class="center">
          ${buildThermalBrandHeaderHtml(settings, is58)}
          <h1 class="shop-title">${escapeHtml(shopName)}</h1>
          <div class="shop-subtitle">Mobile Phones, Accessories &amp; Repair Center</div>
          ${addressLines.map((line) => `<div class="shop-meta-line">${escapeHtml(line)}</div>`).join('')}
          <div class="shop-meta-line">${[phone ? `Tel: ${escapeHtml(phone)}` : '', crNumber ? `${escapeHtml(countryLabels.regShort)}: ${escapeHtml(crNumber)}` : ''].filter(Boolean).join(' • ')}</div>
          <div class="ticket-badge">REPAIR &amp; SERVICE TICKET</div>
        </div>

        <div class="divider-solid"></div>

        <table class="meta-table">
          <tr>
            <td class="meta-left">Ticket: <b>${escapeHtml(repair.id)}</b></td>
            <td class="meta-right">Time: <b>${escapeHtml(formattedTime || '12:00 PM')}</b></td>
          </tr>
          <tr>
            <td class="meta-left">Date: <b>${escapeHtml(formattedDate)}</b></td>
            <td class="meta-right">Status: <b>${escapeHtml(repair.status)}</b></td>
          </tr>
          ${
            deliveryDisplay
              ? `<tr><td colspan="2">Est. Delivery: <b>${escapeHtml(deliveryDisplay)}</b></td></tr>`
              : ''
          }
        </table>

        <div class="detail-box">
          <div class="detail-row">Customer: <b>${escapeHtml(repair.customerName || 'Customer')}</b></div>
          ${repair.customerPhone ? `<div class="detail-row">Phone: <b>${escapeHtml(repair.customerPhone)}</b></div>` : ''}
          <div class="detail-row">Device: <b>${escapeHtml(repair.deviceModel)}</b></div>
          ${repair.imeiOrSerial ? `<div class="detail-row">IMEI/SN: <b>${escapeHtml(repair.imeiOrSerial)}</b></div>` : ''}
          ${repair.faultCategory ? `<div class="detail-row">Issue Type: <b>${escapeHtml(repair.faultCategory)}</b></div>` : ''}
          <div class="fault-box"><b>Fault Note:</b> ${escapeHtml(repair.problemDescription)}</div>
        </div>

        <table class="totals-table">
          <tr class="grand-tr">
            <td class="tot-lbl">Total Bill / الإجمالي:</td>
            <td class="tot-val">${totalBill.toFixed(3)} ${escapeHtml(currency)}</td>
          </tr>
          <tr>
            <td class="tot-lbl">Advance Paid:</td>
            <td class="tot-val">${advancePaid.toFixed(3)} ${escapeHtml(currency)}</td>
          </tr>
          <tr class="due-tr">
            <td class="tot-lbl">Balance Due:</td>
            <td class="tot-val">${
              isSettled ? `0.000 ${escapeHtml(currency)} (Settled)` : `${dueAmt.toFixed(3)} ${escapeHtml(currency)}`
            }</td>
          </tr>
        </table>

        <div class="divider-solid"></div>

        <div class="barcode-box">
          ${barcodeSvgHtml}
          <div class="barcode-code">${escapeHtml(repair.id)}</div>
        </div>

        <div class="terms-box">
          <div>• Please present this ticket when collecting your device.</div>
          <div>• Shop is not responsible for data loss; kindly backup data.</div>
          <div>• Unclaimed devices after 30 days may be disposed of.</div>
        </div>

        <div class="sign-row">
          <span>Customer Sign</span>
          <span>Shop Sign</span>
        </div>

        <div class="footer-note">*** ${escapeHtml(customFooter)} ***</div>
        ${buildThermalExtraEndLinesHtml(settings.thermalExtraEndLines, is58)}
      </div>
  `;

  const bodyFontSize = is58 ? '10.5px' : '11.8px';
  const docTitle = `Repair Ticket - ${repair.id}`;
  const fullHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    * { box-sizing: border-box !important; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    @page { size: ${printWidth} auto; margin: 0mm; }
    html, body { width: ${printWidth} !important; max-width: ${printWidth} !important; height: auto !important; margin: 0 !important; padding: 0 !important; background: #ffffff !important; color: ${darkness.textColorHex} !important; font-family: Arial, Helvetica, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important; font-size: ${bodyFontSize}; line-height: 1.28; font-weight: ${darkness.textWeight}; -webkit-text-stroke: ${darkness.textStrokeCss}; }
    .thermal-wrap { display: block !important; width: 100% !important; max-width: 100% !important; height: auto !important; margin: 0 !important; padding: ${wrapPadding} !important; box-sizing: border-box !important; text-align: left !important; background: #ffffff; }
    ${ticketCss}
  </style>
</head>
<body>
  ${ticketBodyHtml}
</body>
</html>`;

  return {
    bodyInnerHtml: ticketBodyHtml,
    innerCss: ticketCss,
    printWidth,
    wrapPadding,
    is58,
    docTitle,
    fullHtml,
  };
};

/**
 * Prints a crisp, clean customer Repair & Service Ticket on 80mm or 58mm thermal paper.
 * STRICT PRIVACY: Shows ONLY customer Total Bill, Advance Paid, and Balance Due.
 * Internal Spare Parts Cost, Service Charge breakdown, and Shop Profit are NEVER printed.
 */
export const printThermalRepairTicket = (
  repair: RepairJob,
  settings: ShopSettings,
  paperWidth: ThermalPaperWidth = '80mm',
  immediate: boolean = false
): void => {
  const built = buildThermalRepairTicketDocument(repair, settings, paperWidth);
  executeThermalPrintDocument(
    built.bodyInnerHtml,
    built.innerCss,
    built.printWidth,
    built.wrapPadding,
    built.is58,
    'thermal-repair-print-frame',
    built.docTitle,
    immediate,
    computeThermalDarknessStyles(settings)
  );
};
