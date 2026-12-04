import { InventoryItem, Invoice, ShopSettings } from '../types';

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  shopName: 'Quick Line Phone Accessories',
  country: 'BH',
  phone: '34392298',
  address: 'Sitra Wadiyan BLOCK:608-ROAD:821-Building:A720',
  crNumber: '94103-1',
  email: 'quicklinephone@gmail.com',
  currency: 'BHD',
  defaultTerms: `1. 7 Days Replacement guarantee for official manufacturing defects.
2. No warranty claims will be accepted for physical cracks, liquid/water damage, or unauthorized repairs.
3. Original Invoice and intact IMEI/Serial tag are mandatory for all warranty claims.
For warranty support & inquiries, call: 34392298`,
  warrantyPolicy: `1. 7 Days Replacement guarantee for official manufacturing defects.
2. No warranty claims will be accepted for physical cracks, liquid/water damage, or unauthorized repairs.
3. Original Invoice and intact IMEI/Serial tag are mandatory for all warranty claims.
For warranty support & inquiries, call: 34392298`,
  logoUrl: '/quick-bill-logo.png',
  invoiceFooterNote: 'THANK YOU FOR YOUR BUSINESS • QUICK LINE PHONE ACCESSORIES',
  whatsAppTargetApp: 'web',
  invoiceStartNumber: 1,
  nextInvoiceSeq: 1,
  enableVat: false,
  defaultVatRate: 10,
  vatAccountNumber: '',
  vatPricingMode: 'inclusive',
  desktopThermalLeftMarginMm: 11,
  thermalFitMode: 'fit-paper',
  thermalTextDarkness: 135,
  thermalLogoDarkness: 130,
  thermalLogoMonochrome: true,
  thermalLogoInvert: false,
  thermalQrDarkness: 165,
  thermalExtraEndLines: 0,
  a4InvoiceTheme: 'classic',
  enableCardFee: false,
  cardFeePercent: 0,
};

// Default empty collections - No mock or placeholder items
export const INITIAL_INVENTORY: InventoryItem[] = [];

export const INITIAL_INVOICES: Invoice[] = [];

// Legacy mock placeholder IDs from earlier template seeds to permanently purge
export const LEGACY_MOCK_PROD_IDS: string[] = [
  'prod-001',
  'prod-002',
  'prod-003',
  'prod-004',
  'prod-005',
  'prod-006',
  'prod-007',
  'prod-008',
];

// Never mark real sequential invoice numbers (e.g. INV-2026-1001) as legacy mock data
export const LEGACY_MOCK_INV_IDS: string[] = [];
