import { A4InvoiceTheme, Invoice, ShopSettings } from '../types';
import { isExclusiveVatInvoice } from './calculations';
import { getCurrencyDecimals, getShopCountryLabels, sanitizeItemWarranty } from './helpers';

export interface CurrencyDisplayInfo {
  code: string;
  short: string;
  fullName: string;
  majorUnit: string;
  minorUnit: string;
  minorFactor: number;
  decimals: number;
}

const CURRENCY_META: Record<string, Omit<CurrencyDisplayInfo, 'decimals'>> = {
  BHD: {
    code: 'BHD',
    short: 'BD',
    fullName: 'Bahraini Dinar (BHD)',
    majorUnit: 'Bahraini Dinar',
    minorUnit: 'Fils',
    minorFactor: 1000,
  },
  BDT: {
    code: 'BDT',
    short: 'BDT',
    fullName: 'Bangladeshi Taka (BDT)',
    majorUnit: 'Bangladeshi Taka',
    minorUnit: 'Paisa',
    minorFactor: 100,
  },
  SAR: {
    code: 'SAR',
    short: 'SAR',
    fullName: 'Saudi Riyal (SAR)',
    majorUnit: 'Saudi Riyal',
    minorUnit: 'Halala',
    minorFactor: 100,
  },
  AED: {
    code: 'AED',
    short: 'AED',
    fullName: 'UAE Dirham (AED)',
    majorUnit: 'UAE Dirham',
    minorUnit: 'Fils',
    minorFactor: 100,
  },
  OMR: {
    code: 'OMR',
    short: 'OMR',
    fullName: 'Omani Rial (OMR)',
    majorUnit: 'Omani Rial',
    minorUnit: 'Baisa',
    minorFactor: 1000,
  },
  KWD: {
    code: 'KWD',
    short: 'KD',
    fullName: 'Kuwaiti Dinar (KWD)',
    majorUnit: 'Kuwaiti Dinar',
    minorUnit: 'Fils',
    minorFactor: 1000,
  },
  QAR: {
    code: 'QAR',
    short: 'QAR',
    fullName: 'Qatari Riyal (QAR)',
    majorUnit: 'Qatari Riyal',
    minorUnit: 'Dirham',
    minorFactor: 100,
  },
  USD: {
    code: 'USD',
    short: 'USD',
    fullName: 'US Dollar (USD)',
    majorUnit: 'US Dollar',
    minorUnit: 'Cents',
    minorFactor: 100,
  },
  EUR: {
    code: 'EUR',
    short: 'EUR',
    fullName: 'Euro (EUR)',
    majorUnit: 'Euro',
    minorUnit: 'Cents',
    minorFactor: 100,
  },
  GBP: {
    code: 'GBP',
    short: 'GBP',
    fullName: 'British Pound (GBP)',
    majorUnit: 'Pound',
    minorUnit: 'Pence',
    minorFactor: 100,
  },
};

export function getCurrencyDisplayInfo(currency?: string): CurrencyDisplayInfo {
  const raw = (currency || 'BHD').trim();
  const code = (raw.includes(' ') ? raw.split(' ')[0] : raw).toUpperCase() || 'BHD';
  const decimals = getCurrencyDecimals(code);
  const preset = CURRENCY_META[code];
  if (preset) {
    return { ...preset, decimals };
  }
  return {
    code,
    short: code,
    fullName: code,
    majorUnit: code,
    minorUnit: decimals === 3 ? 'Fils' : 'Cents',
    minorFactor: decimals === 3 ? 1000 : 100,
    decimals,
  };
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

function intToEnglishWords(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return 'Zero';
  let num = Math.floor(n);
  const parts: string[] = [];
  let scaleIdx = 0;

  while (num > 0) {
    const chunk = num % 1000;
    if (chunk > 0) {
      const words: string[] = [];
      const hundreds = Math.floor(chunk / 100);
      const rem = chunk % 100;
      if (hundreds > 0) {
        words.push(`${ONES[hundreds]} Hundred`);
      }
      if (rem >= 20) {
        words.push(TENS[Math.floor(rem / 10)]);
        if (rem % 10 > 0) words.push(ONES[rem % 10]);
      } else if (rem > 0) {
        words.push(ONES[rem]);
      }
      if (SCALES[scaleIdx]) {
        words.push(SCALES[scaleIdx]);
      }
      parts.unshift(words.join(' '));
    }
    num = Math.floor(num / 1000);
    scaleIdx += 1;
  }

  return parts.join(' ').trim();
}

export function amountToWords(amount: number, currency?: string): string {
  const info = getCurrencyDisplayInfo(currency);
  const safeVal = typeof amount === 'number' && Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const totalMinor = Math.round(safeVal * info.minorFactor);
  const major = Math.floor(totalMinor / info.minorFactor);
  const minor = totalMinor % info.minorFactor;

  const majorWords = `${intToEnglishWords(major)} ${info.majorUnit}`;
  if (minor > 0) {
    return `${majorWords} and ${intToEnglishWords(minor)} ${info.minorUnit} Only.`;
  }
  return `${majorWords} Only.`;
}

export interface InvoiceVisualPalette {
  headerBg: string;
  headerBorder: string;
  titleColor: string;
  logoBorder: string;
  accentText: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  cardBg: string;
  cardBorder: string;
  cardLabel: string;
  tableHeaderBg: string;
  tableHeaderText: string;
  tableBorder: string;
  warrantyBg: string;
  warrantyBorder: string;
  warrantyText: string;
  notesBg: string;
  notesBorder: string;
  notesText: string;
  totalsBg: string;
  totalsBorder: string;
  grandTotalColor: string;
  balanceBg: string;
  balanceBorder: string;
  balanceText: string;
  thankYouBg: string;
  thankYouBorder: string;
  thankYouText: string;
}

export function getInvoiceVisualPalette(
  themeId?: A4InvoiceTheme | string,
  isBw: boolean = false
): InvoiceVisualPalette {
  if (isBw) {
    return {
      headerBg: '#ffffff',
      headerBorder: '#000000',
      titleColor: '#000000',
      logoBorder: '#000000',
      accentText: '#000000',
      badgeBg: '#ffffff',
      badgeBorder: '#000000',
      badgeText: '#000000',
      cardBg: '#ffffff',
      cardBorder: '#000000',
      cardLabel: '#000000',
      tableHeaderBg: '#000000',
      tableHeaderText: '#ffffff',
      tableBorder: '#000000',
      warrantyBg: '#f8fafc',
      warrantyBorder: '#000000',
      warrantyText: '#000000',
      notesBg: '#ffffff',
      notesBorder: '#000000',
      notesText: '#000000',
      totalsBg: '#ffffff',
      totalsBorder: '#000000',
      grandTotalColor: '#000000',
      balanceBg: '#f8fafc',
      balanceBorder: '#000000',
      balanceText: '#000000',
      thankYouBg: '#f8fafc',
      thankYouBorder: '#000000',
      thankYouText: '#000000',
    };
  }

  if (themeId === 'gold-luxury') {
    return {
      headerBg: '#fffbeb',
      headerBorder: '#fcd34d',
      titleColor: '#172554',
      logoBorder: '#d97706',
      accentText: '#92400e',
      badgeBg: '#ffffff',
      badgeBorder: '#d97706',
      badgeText: '#172554',
      cardBg: '#f8fafc',
      cardBorder: '#cbd5e1',
      cardLabel: '#92400e',
      tableHeaderBg: '#172554',
      tableHeaderText: '#fef3c7',
      tableBorder: '#cbd5e1',
      warrantyBg: '#fffbeb',
      warrantyBorder: '#fde68a',
      warrantyText: '#92400e',
      notesBg: '#eff6ff',
      notesBorder: '#bfdbfe',
      notesText: '#1e3a8a',
      totalsBg: '#f8fafc',
      totalsBorder: '#cbd5e1',
      grandTotalColor: '#172554',
      balanceBg: '#ecfdf5',
      balanceBorder: '#a7f3d0',
      balanceText: '#065f46',
      thankYouBg: '#fffbeb',
      thankYouBorder: '#fde68a',
      thankYouText: '#172554',
    };
  }

  if (themeId === 'modern-dark') {
    return {
      headerBg: '#f8fafc',
      headerBorder: '#cbd5e1',
      titleColor: '#0f172a',
      logoBorder: '#94a3b8',
      accentText: '#334155',
      badgeBg: '#ffffff',
      badgeBorder: '#475569',
      badgeText: '#0f172a',
      cardBg: '#f8fafc',
      cardBorder: '#cbd5e1',
      cardLabel: '#334155',
      tableHeaderBg: '#0f172a',
      tableHeaderText: '#ffffff',
      tableBorder: '#cbd5e1',
      warrantyBg: '#f1f5f9',
      warrantyBorder: '#cbd5e1',
      warrantyText: '#0f172a',
      notesBg: '#eff6ff',
      notesBorder: '#c7d2fe',
      notesText: '#1e3a8a',
      totalsBg: '#f8fafc',
      totalsBorder: '#cbd5e1',
      grandTotalColor: '#0f172a',
      balanceBg: '#ecfdf5',
      balanceBorder: '#a7f3d0',
      balanceText: '#065f46',
      thankYouBg: '#f1f5f9',
      thankYouBorder: '#cbd5e1',
      thankYouText: '#0f172a',
    };
  }

  if (themeId === 'teal-corporate') {
    return {
      headerBg: '#f0fdfa',
      headerBorder: '#99f6e4',
      titleColor: '#134e4a',
      logoBorder: '#5eead4',
      accentText: '#0f766e',
      badgeBg: '#ffffff',
      badgeBorder: '#2dd4bf',
      badgeText: '#0f766e',
      cardBg: '#f8fafc',
      cardBorder: '#cbd5e1',
      cardLabel: '#0f766e',
      tableHeaderBg: '#115e59',
      tableHeaderText: '#ffffff',
      tableBorder: '#cbd5e1',
      warrantyBg: '#f0fdfa',
      warrantyBorder: '#99f6e4',
      warrantyText: '#0f766e',
      notesBg: '#eff6ff',
      notesBorder: '#c7d2fe',
      notesText: '#1e3a8a',
      totalsBg: '#f8fafc',
      totalsBorder: '#cbd5e1',
      grandTotalColor: '#115e59',
      balanceBg: '#f0fdfa',
      balanceBorder: '#99f6e4',
      balanceText: '#115e59',
      thankYouBg: '#f0fdfa',
      thankYouBorder: '#99f6e4',
      thankYouText: '#134e4a',
    };
  }

  if (themeId === 'minimal') {
    return {
      headerBg: '#ffffff',
      headerBorder: '#d4d4d8',
      titleColor: '#18181b',
      logoBorder: '#d4d4d8',
      accentText: '#27272a',
      badgeBg: '#ffffff',
      badgeBorder: '#27272a',
      badgeText: '#18181b',
      cardBg: '#ffffff',
      cardBorder: '#d4d4d8',
      cardLabel: '#3f3f46',
      tableHeaderBg: '#18181b',
      tableHeaderText: '#ffffff',
      tableBorder: '#d4d4d8',
      warrantyBg: '#fafafa',
      warrantyBorder: '#d4d4d8',
      warrantyText: '#18181b',
      notesBg: '#fafafa',
      notesBorder: '#d4d4d8',
      notesText: '#18181b',
      totalsBg: '#ffffff',
      totalsBorder: '#d4d4d8',
      grandTotalColor: '#18181b',
      balanceBg: '#fafafa',
      balanceBorder: '#d4d4d8',
      balanceText: '#18181b',
      thankYouBg: '#fafafa',
      thankYouBorder: '#d4d4d8',
      thankYouText: '#18181b',
    };
  }

  // Default ('classic' & 'emerald'): Signature Emerald & Mint layout matching the reference invoice
  return {
    headerBg: '#f1fbf6',
    headerBorder: '#a7f3d0',
    titleColor: '#064e3b',
    logoBorder: '#a7f3d0',
    accentText: '#065f46',
    badgeBg: '#ffffff',
    badgeBorder: '#34d399',
    badgeText: '#065f46',
    cardBg: '#f8fafc',
    cardBorder: '#d1d5db',
    cardLabel: '#065f46',
    tableHeaderBg: '#064e3b',
    tableHeaderText: '#ffffff',
    tableBorder: '#d1d5db',
    warrantyBg: '#ecfdf5',
    warrantyBorder: '#a7f3d0',
    warrantyText: '#047857',
    notesBg: '#eff6ff',
    notesBorder: '#c7d2fe',
    notesText: '#1e3a8a',
    totalsBg: '#f8fafc',
    totalsBorder: '#cbd5e1',
    grandTotalColor: '#065f46',
    balanceBg: '#ecfdf5',
    balanceBorder: '#a7f3d0',
    balanceText: '#065f46',
    thankYouBg: '#ecfdf5',
    thankYouBorder: '#a7f3d0',
    thankYouText: '#064e3b',
  };
}

export interface A4BreakdownItem {
  index: number;
  productId: string;
  productName: string;
  brand: string;
  category: string;
  isService: boolean;
  warranty: string;
  imeis: string[];
  skuOrSerialLine: string;
  qty: number;
  unitExVat: number;
  unitVat: number;
  unitInclVat: number;
  lineTotalInclVat: number;
}

export interface A4InvoiceBreakdown {
  shopName: string;
  address: string;
  phone: string;
  email: string;
  crNumber: string;
  tinNumber: string;
  vatTrn: string;
  logoUrl: string;
  paymentQrUrl: string;
  paymentQrLabel: string;
  countryLabels: ReturnType<typeof getShopCountryLabels>;
  currInfo: CurrencyDisplayInfo;
  showVat: boolean;
  isExclusiveVat: boolean;
  vatRate: number;
  invoiceDateYmd: string;
  invoiceTime12h: string;
  staffName: string;
  customerName: string;
  customerPhone: string;
  customerAccountType: string;
  statusBadgeText: string;
  statusBadgeTone: 'emerald' | 'amber' | 'rose';
  subtotalNet: number;
  discount: number;
  tax: number;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  changeReturned: number;
  advanceUsed: number;
  amountInWordsLine: string;
  notesLine: string;
  exchangeTerms: string;
  invoiceTerms: string;
  items: A4BreakdownItem[];
}

export function computeA4InvoiceBreakdown(
  invoice: Invoice,
  settings: ShopSettings,
  overrides?: {
    customerName?: string;
    customerPhone?: string;
    terms?: string;
  }
): A4InvoiceBreakdown {
  const countryLabels = getShopCountryLabels(settings);
  const currInfo = getCurrencyDisplayInfo(settings.currency || countryLabels.defaultCurrency);
  const decimals = currInfo.decimals;

  const showVat = Boolean(settings.enableVat) || (Number(invoice.tax) || 0) > 0;
  const isExclusive = isExclusiveVatInvoice(invoice);
  const vatRate =
    typeof invoice.vatRatePercent === 'number'
      ? invoice.vatRatePercent
      : typeof settings.defaultVatRate === 'number'
      ? settings.defaultVatRate
      : countryLabels.defaultVatRate;

  const rawSubtotal = Number(invoice.subtotal) || 0;
  const discount = Number(invoice.discount) || 0;
  const tax = Number(invoice.tax) || 0;
  const grandTotal = Number(invoice.total) || 0;
  const paidAmount = typeof invoice.paidAmount === 'number' ? invoice.paidAmount : grandTotal;
  const dueAmount = Math.max(0, +(grandTotal - paidAmount).toFixed(decimals));
  const changeReturned = paidAmount > grandTotal ? +(paidAmount - grandTotal).toFixed(decimals) : 0;
  const advanceUsed = Number(invoice.advanceUsed) || 0;

  const subtotalNet = showVat
    ? isExclusive
      ? rawSubtotal
      : Math.max(0, +(rawSubtotal - tax).toFixed(decimals))
    : rawSubtotal;

  // Format date & time cleanly
  let invoiceDateYmd = '';
  let invoiceTime12h = '';
  try {
    const d = new Date(invoice.date);
    if (!isNaN(d.getTime())) {
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      invoiceDateYmd = `${y}-${m}-${day}`;
      invoiceTime12h = d.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } else {
      invoiceDateYmd = String(invoice.date || '').slice(0, 10);
    }
  } catch {
    invoiceDateYmd = String(invoice.date || '').slice(0, 10);
  }

  const resolvedCustomerName =
    (overrides?.customerName !== undefined ? overrides.customerName : invoice.customerName || '').trim() ||
    'Walk-in Customer';
  const resolvedCustomerPhone =
    (overrides?.customerPhone !== undefined ? overrides.customerPhone : invoice.customerPhone || '').trim();

  let statusBadgeText = 'FULLY SETTLED / مدفوع بالكامل';
  let statusBadgeTone: 'emerald' | 'amber' | 'rose' = 'emerald';
  if (invoice.invoiceStatus && invoice.invoiceStatus !== 'Active') {
    statusBadgeText = invoice.invoiceStatus.toUpperCase();
    statusBadgeTone = 'rose';
  } else if (dueAmount > 0.001) {
    if (paidAmount > 0.001) {
      statusBadgeText = 'PARTIAL / مدفوع جزئياً';
      statusBadgeTone = 'amber';
    } else {
      statusBadgeText = 'DUE / آجل';
      statusBadgeTone = 'rose';
    }
  }

  const rawNotes = (invoice.notes || '').trim();
  const advTag =
    advanceUsed > 0.0001 && !rawNotes.toLowerCase().includes('advance used')
      ? `[Customer Advance Used: ${advanceUsed.toFixed(decimals)} ${currInfo.short}]`
      : '';
  const notesLine = [rawNotes, advTag].filter(Boolean).join(' • ');

  // Terms strictly from shop settings / invoice without duplicating or hardcoding fake brand names
  const warrantyPolicyText = (settings.warrantyPolicy || '').trim();
  const defaultTermsText = (settings.defaultTerms || '').trim();
  const hasExplicitSetting = settings.warrantyPolicy !== undefined;
  const invTermsText = (overrides?.terms !== undefined ? overrides.terms : invoice.termsAndConditions || '').trim();
  const footerNoteText = (settings.invoiceFooterNote || '').trim();

  const exchangeTerms = hasExplicitSetting
    ? overrides?.terms !== undefined
      ? overrides.terms.trim()
      : warrantyPolicyText
    : invTermsText || warrantyPolicyText || defaultTermsText;
  let invoiceTerms = '';
  if (defaultTermsText && defaultTermsText !== exchangeTerms) {
    invoiceTerms = defaultTermsText;
  } else if (footerNoteText && footerNoteText !== exchangeTerms) {
    invoiceTerms = footerNoteText;
  }

  const items: A4BreakdownItem[] = (invoice.items || []).map((item, idx) => {
    const qty = Number(item.quantity) || 1;
    const sellPrice = Number(item.sellPrice) || 0;
    const rawLineTotal =
      typeof item.lineTotal === 'number' ? item.lineTotal : +(sellPrice * qty).toFixed(decimals);

    let unitExVat = sellPrice;
    let unitVat = 0;
    let unitInclVat = sellPrice;
    let lineTotalInclVat = rawLineTotal;

    if (showVat && vatRate > 0) {
      if (isExclusive) {
        unitExVat = sellPrice;
        unitVat = +((unitExVat * vatRate) / 100).toFixed(decimals);
        unitInclVat = +(unitExVat + unitVat).toFixed(decimals);
        lineTotalInclVat = +(unitInclVat * qty).toFixed(decimals);
      } else {
        unitInclVat = sellPrice;
        unitExVat = +(unitInclVat / (1 + vatRate / 100)).toFixed(decimals);
        unitVat = +(unitInclVat - unitExVat).toFixed(decimals);
        lineTotalInclVat = rawLineTotal;
      }
    }

    const imeis = Array.isArray(item.imeis) ? item.imeis.filter(Boolean) : [];
    const warranty = sanitizeItemWarranty(item.warranty);
    const pid = (item.productId || '').trim();
    const skuParts: string[] = [];
    if (imeis.length > 0) {
      skuParts.push(`IMEI: ${imeis.join(', ')}`);
    } else if (pid && !/^srv-|^custom-|^quick-/i.test(pid)) {
      skuParts.push(`SKU: ${pid}`);
    }
    if (item.brand && item.brand.trim() && !item.productName.toLowerCase().includes(item.brand.trim().toLowerCase())) {
      skuParts.push(item.brand.trim());
    }

    return {
      index: idx + 1,
      productId: pid,
      productName: item.productName || 'Item',
      brand: (item.brand || '').trim(),
      category: (item.category || '').trim(),
      isService: Boolean(item.isService),
      warranty,
      imeis,
      skuOrSerialLine: skuParts.join(' • '),
      qty,
      unitExVat,
      unitVat,
      unitInclVat,
      lineTotalInclVat,
    };
  });

  const amountInWordsLine = `${grandTotal.toFixed(decimals)} — ${amountToWords(grandTotal, currInfo.code)}`;

  return {
    shopName: (settings.shopName || 'Shop').trim(),
    address: (settings.address || '').trim(),
    phone: (settings.phone || '').trim(),
    email: (settings.email || '').trim(),
    crNumber: (settings.crNumber || '').trim(),
    tinNumber: (settings.tinNumber || '').trim(),
    vatTrn: (settings.vatAccountNumber || '').trim(),
    logoUrl: (settings.logoUrl || '').trim(),
    paymentQrUrl: (settings.paymentQrUrl || '').trim(),
    paymentQrLabel: (settings.paymentQrLabel || 'SCAN TO PAY').trim().toUpperCase(),
    countryLabels,
    currInfo,
    showVat,
    isExclusiveVat: isExclusive,
    vatRate,
    invoiceDateYmd,
    invoiceTime12h,
    staffName: (invoice.agentName || '').trim() || 'Not Assigned',
    customerName: resolvedCustomerName,
    customerPhone: resolvedCustomerPhone,
    customerAccountType:
      resolvedCustomerName.toLowerCase() !== 'walk-in customer'
        ? 'Registered Customer'
        : 'Walk-in Customer',
    statusBadgeText,
    statusBadgeTone,
    subtotalNet,
    discount,
    tax,
    grandTotal,
    paidAmount,
    dueAmount,
    changeReturned,
    advanceUsed,
    amountInWordsLine,
    notesLine,
    exchangeTerms,
    invoiceTerms,
    items,
  };
}
