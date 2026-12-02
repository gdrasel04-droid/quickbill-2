import { InventoryItem, Invoice, ShopSettings } from '../types';

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  shopName: 'BULBUL PHONES AND ELECTRONICS',
  country: 'BH',
  phone: '+973 33782356',
  address: 'SHOP 1979A, AIN ABDAN ROAD 846, Block 608 WADIYAN _ SITRA, KINGDOM OF BAHRAIN',
  crNumber: '40977-09',
  email: 'bulbulphones@gmail.com',
  currency: 'BHD',
  defaultTerms: `1. 7 Days Replacement guarantee for official manufacturing defects.
2. 6 Months standard Shop Service Warranty for eligible smartphones & devices.
3. No warranty claims will be accepted for physical cracks, liquid/water damage, or unauthorized repairs.
4. Original Invoice and intact IMEI/Serial tag are mandatory for all warranty claims.
5. Accessories & Cables carry 1 month replacement guarantee if physically undamaged.
For warranty support & inquiries, call: +973 33782356`,
  warrantyPolicy: `1. 7 Days Replacement guarantee for official manufacturing defects.
2. 6 Months standard Shop Service Warranty for eligible smartphones & devices.
3. No warranty claims will be accepted for physical cracks, liquid/water damage, or unauthorized repairs.
4. Original Invoice and intact IMEI/Serial tag are mandatory for all warranty claims.
5. Accessories & Cables carry 1 month replacement guarantee if physically undamaged.
For warranty support & inquiries, call: +973 33782356`,
  logoUrl: '/logo.jpg',
  invoiceFooterNote: 'THANK YOU FOR YOUR BUSINESS • BULBUL PHONES & ELECTRONICS',
  whatsAppTargetApp: 'web',
  invoiceStartNumber: 1,
  nextInvoiceSeq: 1,
  enableVat: true,
  defaultVatRate: 10,
  vatAccountNumber: '200004097700002',
  vatPricingMode: 'inclusive',
  desktopThermalLeftMarginMm: 11,
  thermalFitMode: 'fit-paper',
  thermalTextDarkness: 135,
  thermalLogoDarkness: 130,
  thermalLogoMonochrome: true,
  thermalLogoInvert: false,
  thermalQrDarkness: 165,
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
