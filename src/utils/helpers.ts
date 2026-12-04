import { Invoice, PurchaseRecord, RepairJob, ShopCountry, ShopSettings } from '../types';

export const getCurrencyDecimals = (currency?: string): number => {
  const raw = (currency || 'BHD').trim();
  const code = (raw.includes(' ') ? raw.split(' ')[0] : raw).toUpperCase();
  if (code === 'BHD' || code === 'OMR' || code === 'KWD' || code === 'JOD') {
    return 3;
  }
  return 2;
};

export const formatCurrency = (amount: number, currency?: string): string => {
  const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const raw = (currency || 'BHD').trim();
  const code = (raw.includes(' ') ? raw.split(' ')[0] : raw).toUpperCase() || 'BHD';
  const decimals = getCurrencyDecimals(code);
  return `${code} ${val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
};

export const resolveShopCountry = (
  settingsOrTenant?: { country?: ShopCountry | string; currency?: string } | null
): ShopCountry => {
  if (settingsOrTenant?.country === 'BD' || settingsOrTenant?.country === 'BH') {
    return settingsOrTenant.country;
  }
  const cur = (settingsOrTenant?.currency || '').trim().toUpperCase();
  if (cur === 'BDT') return 'BD';
  return 'BH';
};

export const getShopCountryLabels = (
  settingsOrTenant?: { country?: ShopCountry | string; currency?: string } | null
) => {
  const country = resolveShopCountry(settingsOrTenant);
  const isBD = country === 'BD';
  return {
    country,
    isBD,
    flag: isBD ? '🇧🇩' : '🇧🇭',
    countryNameEn: isBD ? 'Bangladesh' : 'Kingdom of Bahrain',
    countryNameBn: isBD ? 'বাংলাদেশ' : 'কিংডম অফ বাহরাইন',
    regShort: isBD ? 'Trade License' : 'CR',
    regLongEn: isBD ? 'Trade License No.' : 'CR NUMBER',
    regLabelEn: isBD ? 'Trade License No.' : 'Commercial Registration (CR No.)',
    regLabelBn: isBD ? 'ট্রেড লাইসেন্স নম্বর' : 'বাণিজ্যিক নিবন্ধন (CR নম্বর)',
    regPlaceholder: isBD ? 'e.g. TRAD/DSCC/012345/2026' : 'e.g. 94103-1',
    taxShort: isBD ? 'VAT BIN' : 'VAT TRN',
    taxMini: isBD ? 'BIN' : 'TRN',
    taxAuthorityShort: isBD ? 'BD NBR (Mushak)' : 'Bahrain NBR',
    taxDigitsCount: isBD ? 13 : 15,
    taxLabelEn: isBD
      ? 'Bangladesh VAT BIN / Mushak Reg. No. (13 Digits)'
      : 'Bahrain Official VAT Account Number / TRN (15 Digits)',
    taxLabelBn: isBD
      ? 'বাংলাদেশ ভ্যাট BIN / মূসক নিবন্ধন নম্বর (১৩ ডিজিট)'
      : 'বাহরাইন অফিসিয়াল ভ্যাট অ্যাকাউন্ট নম্বর / TRN (১৫ ডিজিট)',
    taxPlaceholder: isBD ? '0012345670101 (13 Digits)' : '200000000000002 (15 Digits)',
    tinLabelEn: isBD ? 'e-TIN Number (12 Digits, Optional)' : 'Taxpayer ID (Optional)',
    tinLabelBn: isBD ? 'ই-টিআইএন (e-TIN) নম্বর (ঐচ্ছিক)' : 'ট্যাক্সপেয়ার আইডি (ঐচ্ছিক)',
    tinPlaceholder: isBD ? 'e.g. 123456789012' : 'Optional Taxpayer ID',
    phonePlaceholder: isBD ? '+880 1...' : '+973 ...',
    defaultAddress: isBD ? 'Dhaka, Bangladesh' : 'Kingdom of Bahrain',
    defaultCurrency: isBD ? 'BDT' : 'BHD',
    defaultVatRate: isBD ? 15 : 10,
  };
};

export const formatDate = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return isoString;
  }
};

export const formatDateTime = (isoString: string): string => {
  try {
    const d = new Date(isoString);
    return d.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoString;
  }
};

/**
 * Safely parses any date string (including DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, or ISO)
 * into a valid ISO string without ever crashing with RangeError: Invalid time value.
 */
export const parseSafeIsoDate = (inputDate?: string): string => {
  if (!inputDate || !inputDate.trim()) return new Date().toISOString();
  const trimmed = inputDate.trim();

  // Try native Date parsing first
  const d1 = new Date(trimmed);
  if (!isNaN(d1.getTime())) {
    return d1.toISOString();
  }

  // Handle DD/MM/YYYY or DD-MM-YYYY formats (common in South Asia & Middle East)
  const parts = trimmed.split(/[/.-]/);
  if (parts.length === 3) {
    const p0 = parseInt(parts[0], 10);
    const p1 = parseInt(parts[1], 10);
    const p2 = parseInt(parts[2], 10);

    // If format is DD/MM/YYYY (e.g. 30/10/2026)
    if (p2 >= 1970 && p2 <= 2100 && p1 >= 1 && p1 <= 12 && p0 >= 1 && p0 <= 31) {
      const d2 = new Date(Date.UTC(p2, p1 - 1, p0));
      if (!isNaN(d2.getTime())) return d2.toISOString();
    }

    // If format is YYYY/MM/DD (e.g. 2026/10/30)
    if (p0 >= 1970 && p0 <= 2100 && p1 >= 1 && p1 <= 12 && p2 >= 1 && p2 <= 31) {
      const d3 = new Date(Date.UTC(p0, p1 - 1, p2));
      if (!isNaN(d3.getTime())) return d3.toISOString();
    }
  }

  return new Date().toISOString();
};

/**
 * Computes the next sequential retail invoice number starting strictly from 1 (or settings.invoiceStartNumber).
 * E.g.: #1, #2, #3, #4...
 * Completely isolates and ignores old random mock IDs (e.g. 9820, 526745) so the sequence cleanly starts from 1.
 */
const MONOTONIC_INV_SEQ_KEY_PREFIX = 'bulbul_monotonic_inv_seq_v1_';
const TAB_SESSION_STORAGE_KEY = 'bulbul_rbac_auth_session_v1';

const resolveTabShopIdForSequence = (shopIdOverride?: string): string => {
  if (shopIdOverride && shopIdOverride.trim()) return shopIdOverride.trim();
  try {
    if (typeof sessionStorage !== 'undefined') {
      const rawSession = sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
      if (rawSession) {
        const parsed = JSON.parse(rawSession);
        if (parsed?.roleType === 'super_admin' && parsed?.activeShopId) {
          return String(parsed.activeShopId).trim() || 'bulbul_main';
        }
        if (parsed?.assignedShopId) {
          return String(parsed.assignedShopId).trim() || 'bulbul_main';
        }
      }
    }
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('bulbul_active_shop_id_v1');
      if (saved && saved.trim()) return saved.trim();
    }
  } catch {
    // ignore
  }
  return 'bulbul_main';
};

export const getMonotonicInvoiceSeqKey = (shopIdOverride?: string): string => {
  try {
    const activeShop = resolveTabShopIdForSequence(shopIdOverride);
    return `${MONOTONIC_INV_SEQ_KEY_PREFIX}${activeShop}_${new Date().getFullYear()}`;
  } catch {
    return `${MONOTONIC_INV_SEQ_KEY_PREFIX}bulbul_main_${new Date().getFullYear()}`;
  }
};

export const getStoredMaxInvoiceSeq = (shopIdOverride?: string): number => {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(getMonotonicInvoiceSeqKey(shopIdOverride));
    const parsed = raw ? parseInt(raw, 10) : 0;
    return !isNaN(parsed) && parsed > 0 && parsed < 1000000 ? parsed : 0;
  } catch {
    return 0;
  }
};

export const bumpMonotonicInvoiceSeq = (
  invoiceId?: string | null,
  shopIdOverride?: string
): void => {
  try {
    if (!invoiceId || typeof localStorage === 'undefined') return;
    const match = invoiceId.match(/^INV-\d{4}-(\d+)$|^INV-(\d+)$|^#?(\d+)$/);
    if (!match) return;
    const num = parseInt(match[1] || match[2] || match[3], 10);
    if (isNaN(num) || num <= 0 || num >= 1000000) return;
    const current = getStoredMaxInvoiceSeq(shopIdOverride);
    if (num > current) {
      localStorage.setItem(getMonotonicInvoiceSeqKey(shopIdOverride), String(num));
    }
  } catch {
    // ignore storage errors
  }
};

export const getNextInvoiceSequenceNumber = (
  invoices?: Invoice[],
  settings?: ShopSettings
): number => {
  const baseStart =
    settings?.invoiceStartNumber && settings.invoiceStartNumber > 0
      ? settings.invoiceStartNumber
      : 1;

  // 1. Initial max sequence based on baseStart & monotonic high-water tracker
  let maxSeq = Math.max(baseStart - 1, getStoredMaxInvoiceSeq());

  // If explicit nextInvoiceSeq is stored in settings and is valid, use it as baseline
  if (settings?.nextInvoiceSeq && settings.nextInvoiceSeq >= baseStart) {
    maxSeq = Math.max(maxSeq, settings.nextInvoiceSeq - 1);
  }

  // 2. Scan invoices to find the highest sequential number
  if (Array.isArray(invoices)) {
    for (const inv of invoices) {
      if (!inv || !inv.id) continue;

      // Skip known legacy non-sequential invoices
      if (inv.id === 'INV-526745' || inv.id === 'INV-086684') continue;

      // Match invoice IDs like INV-2026-0001, INV-2026-1001, INV-1002, or #1003
      const match = inv.id.match(/^INV-\d{4}-(\d+)$|^INV-(\d+)$|^#?(\d+)$/);
      if (match) {
        const rawNumStr = match[1] || match[2] || match[3];
        const num = parseInt(rawNumStr, 10);
        const isBareCurrentYear = !match[1] && !match[2] && num === new Date().getFullYear();

        if (!isNaN(num) && !isBareCurrentYear) {
          // Valid sequence numbers (e.g. 1, 2, 1001, 2026, 2027...)
          if (num > maxSeq && num < 1000000) {
            maxSeq = num;
          }
        }
      }
    }
  }

  return maxSeq + 1;
};

export const cleanPhoneNumber = (phone: string): string => {
  return phone.replace(/[^\d+]/g, '');
};

export const formatWhatsAppPhoneNumber = (phone: string): string => {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';

  // If already starts with 00, remove it
  const clean = digits.replace(/^00/, '');

  // Bahrain standard mobile 8 digits (e.g. 33782356, 39xxxxxx, 38xxxxxx, 66xxxxxx)
  if (clean.length === 8) {
    return `973${clean}`;
  }

  // Bahrain with leading 0 (9 digits e.g. 033782356)
  if (clean.length === 9 && clean.startsWith('0')) {
    return `973${clean.slice(1)}`;
  }

  // Bangladesh 11 digits starting with 01 (e.g. 017xxxxxxxx)
  if (clean.length === 11 && clean.startsWith('01')) {
    return `880${clean.slice(1)}`;
  }

  // Bangladesh double zero typo e.g. 880017...
  if (clean.startsWith('88001') && clean.length === 14) {
    return `880${clean.slice(4)}`;
  }

  // Saudi Arabia / UAE 10 digits starting with 05
  if (clean.length === 10 && clean.startsWith('05')) {
    return `966${clean.slice(1)}`;
  }

  return clean;
};

export const DEFAULT_WHATSAPP_CORE_TEMPLATE = `Greetings from {shop_name}
We are pleased to have you as a valuable customer. Please find the details of your transaction.

{transaction_title} : ({invoice_id})
Original Date: {date}
Invoice Amount: {amount}
Balance: {balance}{warranty_log}

Thanks for doing business with us.
Regards,
{shop_name}`;

export const resolveInvoiceTransactionTitle = (
  invoice: Partial<Invoice>,
  settings: ShopSettings
): string => {
  const isVatEnabled = Boolean(
    settings.enableVat ||
      (Number(invoice.tax) || 0) > 0 ||
      Boolean((invoice as { isVatInvoice?: boolean }).isVatInvoice)
  );
  if (invoice.invoiceStatus === 'Returned') {
    return isVatEnabled ? 'Tax Credit / Sales Return' : 'Sales Return';
  }
  if (invoice.invoiceStatus === 'Cancelled') {
    return 'Cancelled Invoice';
  }
  return isVatEnabled ? 'Tax Invoice' : 'Sale Invoice';
};

export const formatWhatsAppCoreMessage = (params: {
  template?: string;
  shopName: string;
  transactionTitle: string;
  recordId: string;
  dateLabel: string;
  amountLabel: string;
  balanceLabel: string;
  warrantyLogSection?: string;
  settings?: ShopSettings;
}): string => {
  const rawTemplate = (params.template || '').trim();
  const baseTemplate = (rawTemplate || DEFAULT_WHATSAPP_CORE_TEMPLATE).replace(
    /\{transaction_title\}\s*\(\{invoice_id\}\)\s*:/gi,
    '{transaction_title} : ({invoice_id})'
  );

  let core = baseTemplate
    .replace(/\{shop_name\}/gi, params.shopName)
    .replace(/\{transaction_title\}/gi, params.transactionTitle)
    .replace(/\{invoice_id\}/gi, params.recordId)
    .replace(/\{date\}/gi, params.dateLabel)
    .replace(/\{amount\}/gi, params.amountLabel)
    .replace(/\{balance\}/gi, params.balanceLabel)
    .replace(/\{warranty_log\}/gi, params.warrantyLogSection || '');

  // If an edited template omitted {transaction_title} and left literal "Sale Invoice" / "Tax Invoice",
  // keep transaction title automatic for Purchase / Repair / VAT invoices.
  if (!/\{transaction_title\}/i.test(baseTemplate)) {
    core = core.replace(
      /^(Sale Invoice|Tax Invoice|Purchase Invoice|Repair Ticket)\b/gm,
      params.transactionTitle
    );
  }

  // Normalize any saved legacy line like "Sale Invoice (INV-2026-0001) :" -> "Sale Invoice : (INV-2026-0001)"
  core = core.replace(
    /^((?:Sale Invoice|Tax Invoice|Tax Credit \/ Sales Return|Sales Return|Cancelled Invoice|Purchase Invoice|Repair Ticket))\s*\(([^)]+)\)\s*:\s*$/gm,
    '$1 : ($2)'
  );

  // If custom template didn't include {warranty_log} but claims exist, append cleanly after Balance line
  if (params.warrantyLogSection && !/\{warranty_log\}/i.test(baseTemplate)) {
    const balanceLineRegex = /(^.*Balance:.*$)/m;
    if (balanceLineRegex.test(core)) {
      core = core.replace(balanceLineRegex, `$1${params.warrantyLogSection}`);
    } else {
      core = `${core}${params.warrantyLogSection}`;
    }
  }

  const parts: string[] = [];
  if (params.settings?.whatsappHeader?.trim()) {
    parts.push(params.settings.whatsappHeader.trim());
  }
  parts.push(core.trim());
  if (params.settings?.whatsappFooter?.trim()) {
    parts.push(params.settings.whatsappFooter.trim());
  }

  return parts.join('\n\n');
};

export const generateWhatsAppInvoiceText = (
  invoice: Invoice,
  settings: ShopSettings
): string => {
  const firmName = settings.shopName || 'Quick Line Phone Accessories';
  const invoiceAmount = formatCurrency(invoice.total, settings.currency);
  const due = Math.max(0, +(invoice.total - (invoice.paidAmount || 0)).toFixed(3));
  const transactionBalance = formatCurrency(due, settings.currency);
  const transactionTitle = resolveInvoiceTransactionTitle(invoice, settings);

  const claims = Array.isArray(invoice.warrantyClaims) ? invoice.warrantyClaims : [];
  const warrantyClaimSection =
    claims.length > 0
      ? `\nWarranty Change / Replacement Log (${claims.length}x):
Original Sale Date: ${formatDate(invoice.date)}
${claims
  .map(
    (c, i) =>
      `${i + 1}. ${c.productName} | ${c.actionType} on ${formatDate(c.replacementDate)}${
        c.replacementImei ? ` | New IMEI: ${c.replacementImei}` : ''
      } | Remark: ${c.issueRemark}`
  )
  .join('\n')}`
      : '';

  return formatWhatsAppCoreMessage({
    template: settings.whatsappCoreTemplate,
    shopName: firmName,
    transactionTitle,
    recordId: invoice.id,
    dateLabel: formatDate(invoice.date),
    amountLabel: invoiceAmount,
    balanceLabel: transactionBalance,
    warrantyLogSection: warrantyClaimSection,
    settings,
  });
};

export const generateWhatsAppPurchaseText = (
  purchase: PurchaseRecord,
  settings: ShopSettings
): string => {
  const firmName = settings.shopName || 'Quick Line Phone Accessories';
  const totalAmt = Number(purchase.totalAmount) || 0;
  const paidAmt =
    typeof purchase.paidAmount === 'number' ? purchase.paidAmount : totalAmt;
  const dueAmt =
    typeof purchase.dueAmount === 'number'
      ? purchase.dueAmount
      : Math.max(0, +(totalAmt - paidAmt).toFixed(3));

  return formatWhatsAppCoreMessage({
    template: settings.whatsappCoreTemplate,
    shopName: firmName,
    transactionTitle: 'Purchase Invoice',
    recordId: purchase.id,
    dateLabel: formatDate(purchase.date),
    amountLabel: formatCurrency(totalAmt, settings.currency),
    balanceLabel: formatCurrency(dueAmt, settings.currency),
    settings,
  });
};

export const generateWhatsAppRepairText = (
  repair: RepairJob,
  settings: ShopSettings
): string => {
  const firmName = settings.shopName || 'Quick Line Phone Accessories';
  const est = Number(repair.estimatedCost) || 0;
  const adv = Number(repair.advancePaid) || 0;
  const due =
    typeof repair.dueAmount === 'number'
      ? repair.dueAmount
      : Math.max(0, +(est - adv).toFixed(3));
  const detailLine = `\nDevice: ${repair.deviceModel || 'Device'} | Status: ${repair.status || 'Received'}`;

  return formatWhatsAppCoreMessage({
    template: settings.whatsappCoreTemplate,
    shopName: firmName,
    transactionTitle: 'Repair Ticket',
    recordId: repair.id,
    dateLabel: formatDate(repair.receivedDate),
    amountLabel: formatCurrency(est, settings.currency),
    balanceLabel: formatCurrency(due, settings.currency),
    warrantyLogSection: detailLine,
    settings,
  });
};

export const isNativefierOrElectron = (): boolean => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  const appVer = (navigator.appVersion || '').toLowerCase();
  return (
    ua.includes('nativefier') ||
    ua.includes('electron') ||
    appVer.includes('electron') ||
    Boolean((window as any).process?.versions?.electron) ||
    Boolean((window as any).nativefier)
  );
};

export type WhatsAppClientMode = 'desktop' | 'web' | 'wa_me';

export const isMobileDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
};

export const generateWhatsAppInvoiceUrl = (
  invoice: Invoice,
  settings: ShopSettings,
  targetPhone?: string,
  mode: WhatsAppClientMode | boolean = 'desktop'
): string => {
  const phoneToUse = targetPhone || invoice.customerPhone || settings.phone;
  const cleanedPhone = formatWhatsAppPhoneNumber(phoneToUse);
  const message = generateWhatsAppInvoiceText(invoice, settings);
  const encoded = encodeURIComponent(message);
  const isMobile = isMobileDevice();

  const phoneParam = cleanedPhone ? `phone=${cleanedPhone}&` : '';

  // On Mobile: Always prefer native mobile app deep-link so iOS and Android launch WhatsApp app directly!
  if (isMobile) {
    return cleanedPhone
      ? `whatsapp://send?phone=${cleanedPhone}&text=${encoded}`
      : `whatsapp://send?text=${encoded}`;
  }

  if (mode === 'web') {
    // Direct WhatsApp Web (web.whatsapp.com)
    return `https://web.whatsapp.com/send?${phoneParam}text=${encoded}`;
  }

  if (mode === 'wa_me') {
    // Universal wa.me link
    return cleanedPhone
      ? `https://wa.me/${cleanedPhone}?text=${encoded}`
      : `https://api.whatsapp.com/send?text=${encoded}`;
  }

  // DEFAULT & 'desktop': Native PC WhatsApp / Nativefier Desktop App compatible URL
  // Uses https://api.whatsapp.com/send to prevent Nativefier issue #1459 "Navigation blocked: URL protocol is disallowed"
  // while automatically launching WhatsApp desktop through the browser protocol handler.
  return `https://api.whatsapp.com/send?${phoneParam}text=${encoded}`;
};

export const openWhatsAppLink = (url: string) => {
  if (!url) return;
  const isMobile = isMobileDevice();

  // 1. If URL uses raw whatsapp:// on non-mobile desktop, convert it to https://api.whatsapp.com
  // so that Nativefier desktop app and desktop browsers don't trigger protocol blocking errors!
  let safeUrl = url;
  if (!isMobile && safeUrl.startsWith('whatsapp://send')) {
    safeUrl = safeUrl.replace('whatsapp://send', 'https://api.whatsapp.com/send');
  }

  // 2. Check if Electron shell is available (Nativefier with node integration or preload)
  try {
    if (typeof window !== 'undefined') {
      const win = window as any;
      const electron = win.require ? win.require('electron') : win.electron;
      if (electron?.shell?.openExternal) {
        electron.shell.openExternal(safeUrl);
        return;
      }
    }
  } catch {
    // Continue with DOM/browser dispatch
  }

  // 3. On Mobile (iOS / Android): Direct window navigation or anchor trigger to launch WhatsApp app
  if (isMobile) {
    try {
      const a = document.createElement('a');
      a.href = safeUrl;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try {
          a.remove();
        } catch {}
      }, 500);
    } catch {
      window.location.href = safeUrl;
    }
    return;
  }

  // 4. On Desktop (PC / Nativefier / Browsers):
  // ALWAYS open with target="_blank" and rel="noopener noreferrer"
  // Nativefier intercepts internal navigation and blocks external protocols.
  // Using target="_blank" with HTTPS allows Nativefier's external window handler to safely open the OS browser.
  try {
    const opened = window.open(safeUrl, '_blank', 'noopener,noreferrer');
    if (!opened) {
      const a = document.createElement('a');
      a.href = safeUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try {
          a.remove();
        } catch {}
      }, 500);
    }
  } catch (err) {
    console.warn('[WhatsApp Link Open Error]:', err);
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
  }
};

/**
 * Normalizes an item's warranty string for storage and invoice printing.
 * Returns empty string ('') when no explicit warranty exists or when the string
 * contains internal consignment origin metadata (e.g. "Consignment Accessory from ...").
 */
export const sanitizeItemWarranty = (raw?: string | null): string => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Treat explicit "none / no warranty" markers as empty so no Warranty line prints
  if (/^(none|no\s*warranty(\s*\(accessories\))?|without\s*warranty|n\/?a|nil|-+|no|ওয়ারেন্টি\s*(নেই|নাই)|ওয়ারেন্টি\s*(নেই|নাই))$/i.test(trimmed)) {
    return '';
  }

  // Filter out internal consignment/import stock notes that were previously stored in item.description
  if (
    /^(consignment\s+(accessory|device|stock|item)?\s*from\b|restored to inventory\b|imported via quick paste\b)/i.test(trimmed)
  ) {
    return '';
  }

  return trimmed;
};

/**
 * Extracts explicit numeric warranty duration in days from manually entered warranty text.
 * Returns 0 when empty, "No Warranty", or when no explicit duration was written (never fabricates a 180-day default).
 */
export const extractWarrantyDays = (raw?: string | null): number => {
  const clean = sanitizeItemWarranty(raw);
  if (!clean) return 0;

  const lower = clean.toLowerCase().trim();

  if (
    lower.includes('no warranty') ||
    lower.includes('without warranty') ||
    lower.includes('ওয়ারেন্টি নাই') ||
    lower.includes('ওয়ারেন্টি নেই') ||
    lower.includes('ওয়ারেন্টি নেই') ||
    lower.includes('ওয়ারেন্টি নাই')
  ) {
    return 0;
  }

  // Convert Bengali digits (০-৯) to English digits (0-9)
  const normalized = lower.replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString());

  const yearMatch = normalized.match(/(\d+)\s*(?:years?|yrs?|বছর)\b|\b(\d+)\s*y\b/);
  if (yearMatch) {
    const yrs = parseInt(yearMatch[1] || yearMatch[2], 10);
    if (!isNaN(yrs) && yrs > 0) return yrs * 365;
  }

  const monthMatch = normalized.match(/(\d+)\s*(?:months?|mos?|মাস)|\b(\d+)\s*m\b/);
  if (monthMatch) {
    const mos = parseInt(monthMatch[1] || monthMatch[2], 10);
    if (!isNaN(mos) && mos > 0) return mos * 30;
  }

  const weekMatch = normalized.match(/(\d+)\s*(?:weeks?|wks?|সপ্তাহ)|\b(\d+)\s*w\b/);
  if (weekMatch) {
    const wks = parseInt(weekMatch[1] || weekMatch[2], 10);
    if (!isNaN(wks) && wks > 0) return wks * 7;
  }

  const dayMatch = normalized.match(/(\d+)\s*(?:days?|দিন)|\b(\d+)\s*d\b/);
  if (dayMatch) {
    const days = parseInt(dayMatch[1] || dayMatch[2], 10);
    if (!isNaN(days) && days > 0) return days;
  }

  return 0;
};

/**
 * Sanitizes text for built-in jsPDF standard fonts (Helvetica/Times/Courier),
 * which only support single-byte ASCII/WinAnsi encoding. Any character with
 * code unit > 255 (e.g., flag emojis like Bahrain flag, Unicode bullets,
 * em-dashes) causes jsPDF to switch to 2-byte UTF-16 mode and render garbled
 * mojibake and stretched character spacing.
 */
export const sanitizePdfText = (input?: string | number | null): string => {
  if (input === null || input === undefined) return '';
  let str = String(input);
  if (!str) return '';

  // Normalize common Unicode punctuation to crisp printable ASCII equivalents
  str = str
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/[\u2022\u2023\u25E6\u2043\u2219]/g, '|')
    .replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2000-\u200B\u202F\u205F\u3000\uFEFF]/g, ' ');

  // Remove surrogate pairs (all emojis, regional indicator flags, pictographs),
  // variation selectors, zero-width joiners, and any remaining char > 255
  str = str
    .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]?/g, '')
    .replace(/[\uDC00-\uDFFF]/g, '')
    .replace(/[\uFE00-\uFE0F]/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '');

  // Collapse extra horizontal spaces while preserving explicit newlines
  return str
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .trim();
};

export interface OptimizedImageResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
}

const estimateBase64Bytes = (dataUrl: string): number => {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.round((b64.length * 3) / 4);
};

/**
 * Aggressively optimizes uploaded Shop Logo, Payment QR codes, and Attached Receipt/Bill Photos
 * so Firestore documents and local storage consume minimal KB (~8-40 KB for Logo/QR, <85 KB for docs)
 * while preserving crisp legibility and 100% QR scannability.
 */
export const optimizeImageForStorage = async (
  source: File | Blob | string,
  target: 'logo' | 'qr' | 'document' = 'logo'
): Promise<OptimizedImageResult> => {
  const rawDataUrl: string = await new Promise((resolve, reject) => {
    if (typeof source === 'string') {
      resolve(source);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => resolve(String(e.target?.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(source);
  });

  const originalBytes =
    typeof source === 'string' ? estimateBase64Bytes(rawDataUrl) : source.size || estimateBase64Bytes(rawDataUrl);

  if (!rawDataUrl || rawDataUrl.startsWith('data:application/pdf')) {
    return { dataUrl: rawDataUrl, originalBytes, compressedBytes: originalBytes, width: 0, height: 0 };
  }

  const maxTargetBytes = target === 'qr' ? 32 * 1024 : target === 'logo' ? 42 * 1024 : 90 * 1024;
  const maxDimInitial = target === 'qr' ? 280 : target === 'logo' ? 300 : 1024;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Image load failed'));
      i.src = rawDataUrl;
    });

    const natW = Math.max(1, img.naturalWidth || img.width || 240);
    const natH = Math.max(1, img.naturalHeight || img.height || 240);

    const renderVariant = (dimCap: number, mime: string, quality?: number): { url: string; w: number; h: number } => {
      let w = natW;
      let h = natH;
      if (w > dimCap || h > dimCap) {
        if (w > h) {
          h = Math.max(1, Math.round((h * dimCap) / w));
          w = dimCap;
        } else {
          w = Math.max(1, Math.round((w * dimCap) / h));
          h = dimCap;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { url: rawDataUrl, w, h };

      if (target === 'qr') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = false;
      } else if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }

      ctx.drawImage(img, 0, 0, w, h);

      // High-contrast monochrome binarization for QR images drastically shrinks PNG size while making scanning sharper
      if (target === 'qr') {
        try {
          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;
          for (let p = 0; p < d.length; p += 4) {
            const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
            const bw = lum < 148 ? 0 : 255;
            d[p] = bw;
            d[p + 1] = bw;
            d[p + 2] = bw;
            d[p + 3] = 255;
          }
          ctx.putImageData(imgData, 0, 0);
        } catch {
          // ignore security/tainted canvas errors if any
        }
      }

      const url = quality !== undefined ? canvas.toDataURL(mime, quality) : canvas.toDataURL(mime);
      return { url, w, h };
    };

    const candidates: { url: string; w: number; h: number; bytes: number }[] = [];
    const dimSteps =
      target === 'document'
        ? [maxDimInitial, 820, 640]
        : target === 'qr'
        ? [maxDimInitial, 220, 180]
        : [maxDimInitial, 220, 160];

    for (const dim of dimSteps) {
      if (target === 'qr') {
        // Pure crisp PNG first for QR (binarized QR PNGs are typically only 3-18 KB!)
        const png = renderVariant(dim, 'image/png');
        candidates.push({ ...png, bytes: estimateBase64Bytes(png.url) });
        const webp = renderVariant(dim, 'image/webp', 0.9);
        if (webp.url.startsWith('data:image/webp')) {
          candidates.push({ ...webp, bytes: estimateBase64Bytes(webp.url) });
        }
      } else if (target === 'logo') {
        const webpHi = renderVariant(dim, 'image/webp', 0.78);
        if (webpHi.url.startsWith('data:image/webp')) {
          candidates.push({ ...webpHi, bytes: estimateBase64Bytes(webpHi.url) });
        }
        const webpMid = renderVariant(dim, 'image/webp', 0.62);
        if (webpMid.url.startsWith('data:image/webp')) {
          candidates.push({ ...webpMid, bytes: estimateBase64Bytes(webpMid.url) });
        }
        const jpgMid = renderVariant(dim, 'image/jpeg', 0.72);
        candidates.push({ ...jpgMid, bytes: estimateBase64Bytes(jpgMid.url) });
        const jpgLo = renderVariant(dim, 'image/jpeg', 0.56);
        candidates.push({ ...jpgLo, bytes: estimateBase64Bytes(jpgLo.url) });
      } else {
        const webpDoc = renderVariant(dim, 'image/webp', 0.72);
        if (webpDoc.url.startsWith('data:image/webp')) {
          candidates.push({ ...webpDoc, bytes: estimateBase64Bytes(webpDoc.url) });
        }
        const jpgDoc = renderVariant(dim, 'image/jpeg', 0.68);
        candidates.push({ ...jpgDoc, bytes: estimateBase64Bytes(jpgDoc.url) });
        const jpgDocLo = renderVariant(dim, 'image/jpeg', 0.52);
        candidates.push({ ...jpgDocLo, bytes: estimateBase64Bytes(jpgDocLo.url) });
      }
    }

    // Pick the first candidate under target size (preferring higher quality/resolution first), or smallest overall
    const validFirstUnderCap = candidates.find((c) => c.bytes > 0 && c.bytes <= maxTargetBytes);
    const chosen =
      validFirstUnderCap ||
      candidates.reduce((best, cur) => (cur.bytes < best.bytes ? cur : best), candidates[0]);

    if (chosen && chosen.url && (chosen.bytes < originalBytes || chosen.bytes <= maxTargetBytes)) {
      return {
        dataUrl: chosen.url,
        originalBytes,
        compressedBytes: chosen.bytes,
        width: chosen.w,
        height: chosen.h,
      };
    }

    return {
      dataUrl: rawDataUrl,
      originalBytes,
      compressedBytes: originalBytes,
      width: natW,
      height: natH,
    };
  } catch {
    return { dataUrl: rawDataUrl, originalBytes, compressedBytes: originalBytes, width: 0, height: 0 };
  }
};



