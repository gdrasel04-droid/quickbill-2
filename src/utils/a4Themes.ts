import { A4InvoiceTheme } from '../types';

export interface A4ThemeConfig {
  id: A4InvoiceTheme;
  nameEn: string;
  nameBn: string;
  descriptionEn: string;
  descriptionBn: string;
  // Optional decorative top bar on A4 sheet (0px on classic for 100% backward compatibility)
  topAccentColor: string;
  topAccentHeightPx: number;
  // Header styling
  headerBorderColor: string;
  logoBorderColor: string;
  shopNameColor: string;
  crColor: string;
  vatTrnColor: string;
  phoneColor: string;
  // Top-right invoice badge & ID
  badgeBg: string;
  badgeText: string;
  badgeBorder?: string;
  invoiceIdColor: string;
  // Customer Details card
  cardBg: string;
  cardBorder: string;
  cardLabelColor: string;
  supportPhoneColor: string;
  // Table Header
  tableHeaderBg: string;
  tableHeaderText: string;
  tableHeaderBorderBottom?: string;
  tableRowDivider: string;
  imeiBg: string;
  imeiText: string;
  imeiBorder: string;
  warrantyColor: string;
  // Totals box
  totalsBoxBg: string;
  totalsBoxBorder: string;
  totalsDividerColor: string;
  grandTotalColor: string;
  // Policy & Signature accents
  policyIconColor: string;
  policyBg: string;
  policyBorder: string;
  signShopColor: string;
  // Swatches for theme picker UI
  swatchPrimary: string;
  swatchSecondary: string;
  swatchBg: string;
}

export const A4_INVOICE_THEMES: A4ThemeConfig[] = [
  {
    id: 'classic',
    nameEn: 'Classic Royal Blue',
    nameBn: 'ক্লাসিক রয়্যাল ব্লু',
    descriptionEn: 'Official vibrant royal blue business layout',
    descriptionBn: 'অফিশিয়াল রয়্যাল ব্লু স্ট্যান্ডার্ড ডিজাইন',
    topAccentColor: 'transparent',
    topAccentHeightPx: 0,
    headerBorderColor: '#1e3a8a',
    logoBorderColor: '#1e3a8a',
    shopNameColor: '#172554',
    crColor: '#1d4ed8',
    vatTrnColor: '#065f46',
    phoneColor: '#1d4ed8',
    badgeBg: '#1e3a8a',
    badgeText: '#ffffff',
    invoiceIdColor: '#1e3a8a',
    cardBg: '#f8fafc',
    cardBorder: '#e2e8f0',
    cardLabelColor: '#94a3b8',
    supportPhoneColor: '#1e3a8a',
    tableHeaderBg: '#1e3a8a',
    tableHeaderText: '#ffffff',
    tableRowDivider: '#e2e8f0',
    imeiBg: '#eff6ff',
    imeiText: '#1e40af',
    imeiBorder: '#bfdbfe',
    warrantyColor: '#047857',
    totalsBoxBg: '#f8fafc',
    totalsBoxBorder: '#cbd5e1',
    totalsDividerColor: '#cbd5e1',
    grandTotalColor: '#1e3a8a',
    policyIconColor: '#2563eb',
    policyBg: '#f8fafc',
    policyBorder: '#e2e8f0',
    signShopColor: '#1e3a8a',
    swatchPrimary: '#1e3a8a',
    swatchSecondary: '#1d4ed8',
    swatchBg: '#eff6ff',
  },
  {
    id: 'emerald',
    nameEn: 'Emerald Executive',
    nameBn: 'এমেরাল্ড গ্রিন প্রো',
    descriptionEn: 'Fresh executive emerald green accents',
    descriptionBn: 'আকর্ষণীয় এমেরাল্ড গ্রিন ও ফ্রেশ লুক',
    topAccentColor: '#059669',
    topAccentHeightPx: 5,
    headerBorderColor: '#065f46',
    logoBorderColor: '#059669',
    shopNameColor: '#064e3b',
    crColor: '#047857',
    vatTrnColor: '#065f46',
    phoneColor: '#047857',
    badgeBg: '#065f46',
    badgeText: '#ffffff',
    invoiceIdColor: '#065f46',
    cardBg: '#f0fdf4',
    cardBorder: '#bbf7d0',
    cardLabelColor: '#16a34a',
    supportPhoneColor: '#065f46',
    tableHeaderBg: '#065f46',
    tableHeaderText: '#ffffff',
    tableRowDivider: '#dcfce7',
    imeiBg: '#ecfdf5',
    imeiText: '#065f46',
    imeiBorder: '#a7f3d0',
    warrantyColor: '#047857',
    totalsBoxBg: '#f0fdf4',
    totalsBoxBorder: '#86efac',
    totalsDividerColor: '#86efac',
    grandTotalColor: '#064e3b',
    policyIconColor: '#059669',
    policyBg: '#f0fdf4',
    policyBorder: '#bbf7d0',
    signShopColor: '#065f46',
    swatchPrimary: '#065f46',
    swatchSecondary: '#10b981',
    swatchBg: '#ecfdf5',
  },
  {
    id: 'modern-dark',
    nameEn: 'Midnight Charcoal',
    nameBn: 'মিডনাইট চারকোল',
    descriptionEn: 'Sleek obsidian slate & amber executive style',
    descriptionBn: 'আধুনিক স্লেট ডার্ক ও গোল্ডেন অ্যাক্সেন্ট',
    topAccentColor: '#0f172a',
    topAccentHeightPx: 6,
    headerBorderColor: '#0f172a',
    logoBorderColor: '#334155',
    shopNameColor: '#0f172a',
    crColor: '#b45309',
    vatTrnColor: '#0f172a',
    phoneColor: '#334155',
    badgeBg: '#0f172a',
    badgeText: '#fbbf24',
    invoiceIdColor: '#0f172a',
    cardBg: '#f8fafc',
    cardBorder: '#cbd5e1',
    cardLabelColor: '#64748b',
    supportPhoneColor: '#0f172a',
    tableHeaderBg: '#0f172a',
    tableHeaderText: '#ffffff',
    tableRowDivider: '#e2e8f0',
    imeiBg: '#f1f5f9',
    imeiText: '#0f172a',
    imeiBorder: '#cbd5e1',
    warrantyColor: '#b45309',
    totalsBoxBg: '#f8fafc',
    totalsBoxBorder: '#94a3b8',
    totalsDividerColor: '#94a3b8',
    grandTotalColor: '#0f172a',
    policyIconColor: '#d97706',
    policyBg: '#f8fafc',
    policyBorder: '#cbd5e1',
    signShopColor: '#0f172a',
    swatchPrimary: '#0f172a',
    swatchSecondary: '#d97706',
    swatchBg: '#f1f5f9',
  },
  {
    id: 'gold-luxury',
    nameEn: 'Royal Gold & Navy',
    nameBn: 'রয়্যাল গোল্ড ও নেভি',
    descriptionEn: 'Premium flagship boutique navy with warm gold',
    descriptionBn: 'প্রিমিয়াম মোবাইল বুটিক গোল্ড ও নেভি ডিজাইন',
    topAccentColor: '#d97706',
    topAccentHeightPx: 6,
    headerBorderColor: '#b45309',
    logoBorderColor: '#d97706',
    shopNameColor: '#172554',
    crColor: '#b45309',
    vatTrnColor: '#1e3a8a',
    phoneColor: '#b45309',
    badgeBg: '#172554',
    badgeText: '#fde68a',
    badgeBorder: '#d97706',
    invoiceIdColor: '#92400e',
    cardBg: '#fffbeb',
    cardBorder: '#fde68a',
    cardLabelColor: '#b45309',
    supportPhoneColor: '#172554',
    tableHeaderBg: '#172554',
    tableHeaderText: '#fef3c7',
    tableHeaderBorderBottom: '#d97706',
    tableRowDivider: '#fef3c7',
    imeiBg: '#fffbeb',
    imeiText: '#92400e',
    imeiBorder: '#fcd34d',
    warrantyColor: '#047857',
    totalsBoxBg: '#fffbeb',
    totalsBoxBorder: '#fcd34d',
    totalsDividerColor: '#f59e0b',
    grandTotalColor: '#92400e',
    policyIconColor: '#d97706',
    policyBg: '#fffbeb',
    policyBorder: '#fde68a',
    signShopColor: '#92400e',
    swatchPrimary: '#172554',
    swatchSecondary: '#d97706',
    swatchBg: '#fffbeb',
  },
  {
    id: 'teal-corporate',
    nameEn: 'Corporate Teal',
    nameBn: 'কর্পোরেট টিল ব্লু',
    descriptionEn: 'Clean Gulf corporate teal & cyan VAT layout',
    descriptionBn: 'কর্পোরেট টিল ও মডার্ন বিজনেস লেআউট',
    topAccentColor: '#0f766e',
    topAccentHeightPx: 5,
    headerBorderColor: '#0f766e',
    logoBorderColor: '#0d9488',
    shopNameColor: '#134e4a',
    crColor: '#0f766e',
    vatTrnColor: '#0369a1',
    phoneColor: '#0f766e',
    badgeBg: '#0f766e',
    badgeText: '#ffffff',
    invoiceIdColor: '#0f766e',
    cardBg: '#f0fdfa',
    cardBorder: '#99f6e4',
    cardLabelColor: '#0d9488',
    supportPhoneColor: '#134e4a',
    tableHeaderBg: '#0f766e',
    tableHeaderText: '#ffffff',
    tableRowDivider: '#ccfbf1',
    imeiBg: '#f0fdfa',
    imeiText: '#115e59',
    imeiBorder: '#5eead4',
    warrantyColor: '#0f766e',
    totalsBoxBg: '#f0fdfa',
    totalsBoxBorder: '#5eead4',
    totalsDividerColor: '#5eead4',
    grandTotalColor: '#134e4a',
    policyIconColor: '#0d9488',
    policyBg: '#f0fdfa',
    policyBorder: '#99f6e4',
    signShopColor: '#0f766e',
    swatchPrimary: '#0f766e',
    swatchSecondary: '#14b8a6',
    swatchBg: '#f0fdfa',
  },
  {
    id: 'minimal',
    nameEn: 'Minimal Clean',
    nameBn: 'মিনিমাল ক্লিন (হালকা কালি)',
    descriptionEn: 'Editorial crisp hairline layout, saves printer ink',
    descriptionBn: 'সিম্পল, নিখুঁত ও প্রিন্টার কালি সাশ্রয়ী ডিজাইন',
    topAccentColor: '#18181b',
    topAccentHeightPx: 2,
    headerBorderColor: '#18181b',
    logoBorderColor: '#d4d4d8',
    shopNameColor: '#18181b',
    crColor: '#3f3f46',
    vatTrnColor: '#3f3f46',
    phoneColor: '#18181b',
    badgeBg: '#ffffff',
    badgeText: '#18181b',
    badgeBorder: '#18181b',
    invoiceIdColor: '#18181b',
    cardBg: '#ffffff',
    cardBorder: '#d4d4d8',
    cardLabelColor: '#71717a',
    supportPhoneColor: '#18181b',
    tableHeaderBg: '#f4f4f5',
    tableHeaderText: '#18181b',
    tableHeaderBorderBottom: '#18181b',
    tableRowDivider: '#e4e4e7',
    imeiBg: '#fafafa',
    imeiText: '#27272a',
    imeiBorder: '#d4d4d8',
    warrantyColor: '#27272a',
    totalsBoxBg: '#ffffff',
    totalsBoxBorder: '#d4d4d8',
    totalsDividerColor: '#18181b',
    grandTotalColor: '#18181b',
    policyIconColor: '#3f3f46',
    policyBg: '#fafafa',
    policyBorder: '#e4e4e7',
    signShopColor: '#18181b',
    swatchPrimary: '#18181b',
    swatchSecondary: '#71717a',
    swatchBg: '#f4f4f5',
  },
];

export function getA4ThemeConfig(themeId?: A4InvoiceTheme | string): A4ThemeConfig {
  return A4_INVOICE_THEMES.find((t) => t.id === themeId) || A4_INVOICE_THEMES[0];
}
