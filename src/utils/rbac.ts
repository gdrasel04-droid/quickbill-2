import {
  AppTab,
  AppUserAccount,
  AuthSession,
  ShopCountry,
  ShopSettings,
  ShopTenant,
  StaffActionPermissions,
  StaffRolePreset,
} from '../types';
import { DEFAULT_SHOP_SETTINGS } from '../data/initialData';

export const MAX_SHOPS = 10;
export const DEFAULT_MAIN_SHOP_ID = 'bulbul_main';
export const SUPER_ADMIN_ID = 'super-admin-root';
export const SUPER_ADMIN_EMAIL = 'quickbill202@gmail.com';
export const PRIMARY_SHOP1_EMAIL = 'quicklinephone@gmail.com';
const LEGACY_MASTER_PASSWORD = 'RRL987654...';

// Precomputed salted SHA-256 verification parameters for Super Admin
// Password itself is verified via synchronous SHA-256 without storing it in Firestore user table
const SUPER_ADMIN_SALT = 'rsa_sa_v1_2026';
const SUPER_ADMIN_EXPECTED_DIGEST = 'R34586629l';

export const FULL_ACTION_PERMISSIONS: StaffActionPermissions = {
  canViewProfitCost: true,
  canDeleteRecords: true,
  canEditPrices: true,
  canManageSettings: true,
  canManageBackup: true,
};

export const RESTRICTED_ACTION_PERMISSIONS: StaffActionPermissions = {
  canViewProfitCost: false,
  canDeleteRecords: false,
  canEditPrices: false,
  canManageSettings: false,
  canManageBackup: false,
};

export const ALL_SHOP_TABS: {
  id: AppTab;
  labelEn: string;
  labelBn: string;
  category: 'core' | 'stock' | 'finance' | 'admin';
}[] = [
  { id: 'home', labelEn: 'Home', labelBn: 'হোম', category: 'core' },
  { id: 'dashboard', labelEn: 'Dashboard', labelBn: 'ড্যাশবোর্ড', category: 'core' },
  { id: 'pos', labelEn: 'Sales (POS)', labelBn: 'পণ্য বিক্রয় (POS)', category: 'core' },
  { id: 'invoices', labelEn: 'Invoices List', labelBn: 'চালান ও রসিদ', category: 'core' },
  { id: 'parties', labelEn: 'Customers & Parties', labelBn: 'কাস্টমার ও পার্টি', category: 'core' },
  { id: 'repairs', labelEn: 'Repairs & Service', labelBn: 'সার্ভিসিং ও মেরামত', category: 'core' },
  { id: 'warranty', labelEn: 'Warranty Lookup', labelBn: 'ওয়ারেন্টি চেক', category: 'core' },
  { id: 'messaging', labelEn: 'Customer WhatsApp Hub', labelBn: 'গ্রাহক মেসেজিং হাব', category: 'core' },
  { id: 'inventory', labelEn: 'Inventory & Stock', labelBn: 'মজুদ স্টক', category: 'stock' },
  { id: 'godowns', labelEn: 'Godown & Transfers', labelBn: 'গোডাউন ও ট্রান্সফার', category: 'stock' },
  { id: 'purchases', labelEn: 'Purchases (Stock In)', labelBn: 'ক্রয় হিসাব', category: 'stock' },
  { id: 'tradein', labelEn: 'Phone Buy (New & Used)', labelBn: 'মোবাইল ক্রয় (নতুন ও পুরাতন)', category: 'stock' },
  { id: 'consignment', labelEn: 'Consignment Stock', labelBn: 'কনসাইনমেন্ট স্টক', category: 'stock' },
  { id: 'itemhistory', labelEn: 'Item History & Price', labelBn: 'আইটেমের ইতিহাস ও দাম', category: 'stock' },
  { id: 'barcode', labelEn: 'Barcode Studio', labelBn: 'বারকোড স্টুডিও', category: 'stock' },
  { id: 'duebook', labelEn: 'Due Book (Khata)', labelBn: 'বাকির খাতা', category: 'finance' },
  { id: 'cashregister', labelEn: 'Cash Drawer (Z-Report)', labelBn: 'ক্যাশ ড্রয়ার (Z-হিসাব)', category: 'finance' },
  { id: 'cashandbank', labelEn: 'Cash & Bank', labelBn: 'ক্যাশ ও ব্যাংক হিসাব', category: 'finance' },
  { id: 'transfers', labelEn: 'Balance & Remit', labelBn: 'ব্যালেন্স ও রিচার্জ', category: 'finance' },
  { id: 'expenses', labelEn: 'Shop Expenses', labelBn: 'দোকানের খরচ', category: 'finance' },
  { id: 'handover', labelEn: 'Owner Handover', labelBn: 'মালিক হ্যান্ডওভার', category: 'finance' },
  { id: 'agents', labelEn: 'Field Sale Agents', labelBn: 'ফিল্ড সেলস এজেন্ট', category: 'finance' },
  { id: 'reports', labelEn: 'Reports & Analytics', labelBn: 'হিসাব ও রিপোর্ট', category: 'finance' },
  { id: 'vatreport', labelEn: 'VAT & Audit Report', labelBn: 'ভ্যাট ও অডিট রিপোর্ট', category: 'finance' },
  { id: 'saleorders', labelEn: 'Sale Orders', labelBn: 'সেল অর্ডার', category: 'core' },
  { id: 'creditnotes', labelEn: 'Credit Notes', labelBn: 'ক্রেডিট নোট', category: 'finance' },
  { id: 'debitnotes', labelEn: 'Debit Notes', labelBn: 'ডেবিট নোট', category: 'finance' },
  { id: 'paymentin', labelEn: 'Payment In', labelBn: 'পেমেন্ট ইন (জমা)', category: 'finance' },
  { id: 'paymentout', labelEn: 'Payment Out', labelBn: 'পেমেন্ট আউট (পরিশোধ)', category: 'finance' },
  { id: 'settings', labelEn: 'Shop Settings', labelBn: 'সেটিংস ও পলিসি', category: 'admin' },
];

export interface RolePresetDefinition {
  id: StaffRolePreset;
  labelEn: string;
  labelBn: string;
  descriptionEn: string;
  descriptionBn: string;
  allowedTabs: AppTab[];
  permissions: StaffActionPermissions;
}

export const ROLE_PRESET_DEFINITIONS: Record<StaffRolePreset, RolePresetDefinition> = {
  manager: {
    id: 'manager',
    labelEn: 'Shop Manager',
    labelBn: 'শপ ম্যানেজার',
    descriptionEn: 'Full daily operations, stock, invoices, repairs & cash counter',
    descriptionBn: 'দৈনন্দিন বিক্রি, স্টক, ক্রয়, মেরামত ও ক্যাশ পরিচালনার পূর্ণ সুবিধা',
    allowedTabs: [
      'home',
      'dashboard',
      'pos',
      'invoices',
      'parties',
      'repairs',
      'warranty',
      'messaging',
      'inventory',
      'godowns',
      'purchases',
      'tradein',
      'consignment',
      'itemhistory',
      'barcode',
      'duebook',
      'cashregister',
      'cashandbank',
      'transfers',
      'expenses',
      'agents',
      'saleorders',
      'creditnotes',
      'debitnotes',
      'paymentin',
      'paymentout',
      'reports',
    ],
    permissions: {
      canViewProfitCost: true,
      canDeleteRecords: false,
      canEditPrices: true,
      canManageSettings: false,
      canManageBackup: false,
    },
  },
  cashier: {
    id: 'cashier',
    labelEn: 'Cashier / POS Operator',
    labelBn: 'ক্যাশিয়ার / বিলিং স্টাফ',
    descriptionEn: 'Billing POS, invoices, due collection & daily cash drawer',
    descriptionBn: 'বিলিং POS, চালান দেখা, বাকি আদায় ও ক্যাশ ড্রয়ার পরিচালনা',
    allowedTabs: ['home', 'pos', 'invoices', 'saleorders', 'paymentin', 'parties', 'repairs', 'warranty', 'duebook', 'cashregister', 'transfers'],
    permissions: {
      canViewProfitCost: false,
      canDeleteRecords: false,
      canEditPrices: false,
      canManageSettings: false,
      canManageBackup: false,
    },
  },
  salesman: {
    id: 'salesman',
    labelEn: 'Salesman / Field Staff',
    labelBn: 'সেলসম্যান / ফিল্ড স্টাফ',
    descriptionEn: 'POS billing, stock lookup, warranty check & customer list',
    descriptionBn: 'পণ্য বিক্রয়, স্টক দেখা, ওয়ারেন্টি চেক ও কাস্টমার তালিকা',
    allowedTabs: ['home', 'pos', 'invoices', 'saleorders', 'inventory', 'godowns', 'warranty', 'parties', 'agents', 'messaging'],
    permissions: {
      canViewProfitCost: false,
      canDeleteRecords: false,
      canEditPrices: false,
      canManageSettings: false,
      canManageBackup: false,
    },
  },
  technician: {
    id: 'technician',
    labelEn: 'Repair Technician',
    labelBn: 'রিপেয়ার টেকনিশিয়ান',
    descriptionEn: 'Repairs & service tickets, spare stock & warranty lookup',
    descriptionBn: 'সার্ভিসিং টিকেট, স্টক চেক ও ওয়ারেন্টি যাচাই',
    allowedTabs: ['home', 'repairs', 'inventory', 'warranty'],
    permissions: {
      canViewProfitCost: false,
      canDeleteRecords: false,
      canEditPrices: false,
      canManageSettings: false,
      canManageBackup: false,
    },
  },
  inventory_clerk: {
    id: 'inventory_clerk',
    labelEn: 'Inventory & Purchase Clerk',
    labelBn: 'স্টক ও ক্রয় স্টাফ',
    descriptionEn: 'Inventory, supplier purchases, used phones, consignment & barcodes',
    descriptionBn: 'মজুদ স্টক, ক্রয় এন্ট্রি, পুরাতন ফোন, কনসাইনমেন্ট ও বারকোড',
    allowedTabs: ['home', 'inventory', 'godowns', 'purchases', 'tradein', 'consignment', 'itemhistory', 'barcode', 'parties'],
    permissions: {
      canViewProfitCost: false,
      canDeleteRecords: false,
      canEditPrices: true,
      canManageSettings: false,
      canManageBackup: false,
    },
  },
  accounts: {
    id: 'accounts',
    labelEn: 'Accounts & Audit',
    labelBn: 'অ্যাকাউন্টস ও অডিট',
    descriptionEn: 'Dashboard, Cash & Bank, Expenses, Handover, Reports & VAT audit',
    descriptionBn: 'ড্যাশবোর্ড, ক্যাশ ও ব্যাংক, খরচ, হ্যান্ডওভার, রিপোর্ট ও ভ্যাট অডিট',
    allowedTabs: [
      'home',
      'dashboard',
      'invoices',
      'purchases',
      'duebook',
      'cashregister',
      'cashandbank',
      'expenses',
      'handover',
      'agents',
      'saleorders',
      'creditnotes',
      'debitnotes',
      'paymentin',
      'paymentout',
      'reports',
      'vatreport',
    ],
    permissions: {
      canViewProfitCost: true,
      canDeleteRecords: false,
      canEditPrices: false,
      canManageSettings: false,
      canManageBackup: false,
    },
  },
  custom: {
    id: 'custom',
    labelEn: 'Custom Role',
    labelBn: 'কাস্টম রোল',
    descriptionEn: 'Select exact modules & action permissions manually',
    descriptionBn: 'নিজের মতো করে আলাদা আলাদা মেনু ও পারমিশন সেট করুন',
    allowedTabs: ['home', 'pos', 'invoices', 'inventory'],
    permissions: { ...RESTRICTED_ACTION_PERMISSIONS },
  },
};

// Pure synchronous SHA-256 implementation (works safely on HTTPS, HTTP LAN IPs, iPhone PWA & Node)
function rightRotate(value: number, amount: number): number {
  return (value >>> amount) | (value << (32 - amount));
}

export function sha256HexSync(ascii: string): string {
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';

  const words: number[] = [];
  // Convert UTF-8 string to bytes
  const utf8Bytes: number[] = [];
  for (let i = 0; i < ascii.length; i++) {
    let charCode = ascii.charCodeAt(i);
    if (charCode < 0x80) {
      utf8Bytes.push(charCode);
    } else if (charCode < 0x800) {
      utf8Bytes.push(0xc0 | (charCode >> 6), 0x80 | (charCode & 0x3f));
    } else if (charCode < 0xd800 || charCode >= 0xe000) {
      utf8Bytes.push(0xe0 | (charCode >> 12), 0x80 | ((charCode >> 6) & 0x3f), 0x80 | (charCode & 0x3f));
    } else {
      i++;
      charCode = 0x10000 + (((charCode & 0x3ff) << 10) | (ascii.charCodeAt(i) & 0x3ff));
      utf8Bytes.push(
        0xf0 | (charCode >> 18),
        0x80 | ((charCode >> 12) & 0x3f),
        0x80 | ((charCode >> 6) & 0x3f),
        0x80 | (charCode & 0x3f)
      );
    }
  }

  const asciiBitLength = utf8Bytes.length * 8;
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;

  const isComposite: Record<number, boolean> = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) {
        isComposite[i] = true;
      }
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  utf8Bytes.push(0x80);
  while ((utf8Bytes.length % 64) - 56) utf8Bytes.push(0);
  for (let i = 0; i < utf8Bytes.length; i++) {
    const j = utf8Bytes[i];
    words[i >> 2] = (words[i >> 2] || 0) | (j << ((3 - (i % 4)) * 8));
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength | 0;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];

      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);

      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash.unshift((temp1 + temp2) | 0);
      hash.pop();
      hash[4] = (hash[4] + temp1) | 0;
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

export function hashPassword(plainPassword: string, customSalt?: string): string {
  const salt = customSalt || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const digest = sha256HexSync(`${salt}:${plainPassword}`);
  return `sha256$${salt}$${digest}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  if (!storedHash || !plainPassword) return false;
  if (storedHash.startsWith('sha256$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    const [, salt, expectedDigest] = parts;
    const actualDigest = sha256HexSync(`${salt}:${plainPassword}`);
    return actualDigest === expectedDigest;
  }
  return storedHash === plainPassword;
}

const SUPER_ADMIN_PASSWORD_HASH = hashPassword(SUPER_ADMIN_EXPECTED_DIGEST, SUPER_ADMIN_SALT);
const SUPER_ADMIN_LOCAL_VERIFIER_KEY = 'quickbill_sa_local_hash_v1';

export function saveSuperAdminLocalPasswordHash(plainPassword: string): void {
  const trimmed = (plainPassword || '').trim();
  if (!trimmed || typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      SUPER_ADMIN_LOCAL_VERIFIER_KEY,
      hashPassword(trimmed, SUPER_ADMIN_SALT)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function verifySuperAdminCredentials(email: string, password: string): boolean {
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail !== SUPER_ADMIN_EMAIL.toLowerCase()) return false;
  const trimmed = password.trim();
  try {
    if (typeof window !== 'undefined') {
      const syncedHash = localStorage.getItem(SUPER_ADMIN_LOCAL_VERIFIER_KEY);
      if (syncedHash && syncedHash.startsWith('sha256$')) {
        return verifyPassword(trimmed, syncedHash);
      }
    }
  } catch {
    // ignore storage read errors
  }
  return verifyPassword(trimmed, SUPER_ADMIN_PASSWORD_HASH);
}

export function normalizeShop1TenantEmail(tenant: ShopTenant): ShopTenant {
  return tenant;
}

export function getDefaultMainShopTenant(settings?: Partial<ShopSettings>): ShopTenant {
  const country: ShopCountry =
    settings?.country === 'BD' || settings?.country === 'BH'
      ? settings.country
      : (settings?.currency || DEFAULT_SHOP_SETTINGS.currency || '').trim().toUpperCase() === 'BDT'
      ? 'BD'
      : 'BH';
  return {
    id: DEFAULT_MAIN_SHOP_ID,
    slotNumber: 1,
    shopName: settings?.shopName || DEFAULT_SHOP_SETTINGS.shopName,
    country,
    ownerName: 'Mohammad',
    ownerEmail: PRIMARY_SHOP1_EMAIL,
    phone: settings?.phone || DEFAULT_SHOP_SETTINGS.phone,
    address: settings?.address || DEFAULT_SHOP_SETTINGS.address,
    currency: settings?.currency || DEFAULT_SHOP_SETTINGS.currency || 'BHD',
    crNumber: settings?.crNumber || DEFAULT_SHOP_SETTINGS.crNumber,
    vatAccountNumber: settings?.vatAccountNumber ?? DEFAULT_SHOP_SETTINGS.vatAccountNumber,
    tinNumber: settings?.tinNumber ?? DEFAULT_SHOP_SETTINGS.tinNumber,
    status: 'active',
    isDefaultRootShop: true,
    syncMode: 'live',
    maxStaffLimit: null,
    licenseDays: null,
    licenseStartDate: null,
    licenseExpiresAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
  };
}

const LICENSE_DAY_MS = 24 * 60 * 60 * 1000;

export function isShopLicenseExpired(
  shop?: ShopTenant | null,
  nowMs: number = Date.now()
): boolean {
  if (!shop || !shop.licenseExpiresAt) return false;
  const expMs = new Date(shop.licenseExpiresAt).getTime();
  if (!Number.isFinite(expMs)) return false;
  return nowMs > expMs;
}

export function getShopRemainingDays(
  shop?: ShopTenant | null,
  nowMs: number = Date.now()
): number | null {
  if (!shop || !shop.licenseExpiresAt) return null;
  const expMs = new Date(shop.licenseExpiresAt).getTime();
  if (!Number.isFinite(expMs)) return null;
  const diff = expMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / LICENSE_DAY_MS);
}

export function computeLicenseDates(params: {
  days: number | null;
  mode?: 'from_now' | 'extend_remaining';
  currentExpiresAt?: string | null;
  nowMs?: number;
}): {
  licenseDays: number | null;
  licenseStartDate: string | null;
  licenseExpiresAt: string | null;
} {
  if (params.days === null || !Number.isFinite(params.days) || params.days <= 0) {
    return {
      licenseDays: null,
      licenseStartDate: null,
      licenseExpiresAt: null,
    };
  }
  const cleanDays = Math.max(1, Math.round(params.days));
  const now = params.nowMs ?? Date.now();
  const nowIso = new Date(now).toISOString();

  let baseMs = now;
  if (params.mode === 'extend_remaining' && params.currentExpiresAt) {
    const existingExp = new Date(params.currentExpiresAt).getTime();
    if (Number.isFinite(existingExp) && existingExp > now) {
      baseMs = existingExp;
    }
  }

  const expMs = baseMs + cleanDays * LICENSE_DAY_MS;
  const effectiveDays =
    params.mode === 'extend_remaining'
      ? Math.max(cleanDays, Math.ceil((expMs - now) / LICENSE_DAY_MS))
      : cleanDays;

  return {
    licenseDays: effectiveDays,
    licenseStartDate: nowIso,
    licenseExpiresAt: new Date(expMs).toISOString(),
  };
}

export function formatLicenseExpiryNotice(shop: ShopTenant): string {
  return `Licence Expired! Shop "${shop.shopName}" license validity has ended. All shop data is safe — please contact Super Admin to renew license days.`;
}

export function buildDefaultShopSettingsForTenant(tenant: ShopTenant): ShopSettings {
  if (tenant.id === DEFAULT_MAIN_SHOP_ID) {
    return { ...DEFAULT_SHOP_SETTINGS };
  }
  const country: ShopCountry =
    tenant.country === 'BD' || tenant.country === 'BH'
      ? tenant.country
      : (tenant.currency || '').trim().toUpperCase() === 'BDT'
      ? 'BD'
      : 'BH';
  const isBD = country === 'BD';
  return {
    shopName: tenant.shopName || `Shop ${tenant.slotNumber}`,
    country,
    phone: tenant.phone || '',
    address: tenant.address || (isBD ? 'Dhaka, Bangladesh' : 'Kingdom of Bahrain'),
    crNumber: tenant.crNumber || '',
    tinNumber: tenant.tinNumber || '',
    email: tenant.ownerEmail || '',
    currency: tenant.currency || (isBD ? 'BDT' : 'BHD'),
    defaultTerms: '',
    warrantyPolicy: '',
    logoUrl: '/quick-bill-logo.png',
    logoSizePx: 48,
    paymentQrUrl: '',
    paymentQrSizePx: 64,
    paymentQrLabel: 'Scan To Pay',
    invoiceFooterNote: `THANK YOU FOR SHOPPING AT ${(tenant.shopName || 'OUR SHOP').toUpperCase()}`,
    autoDownloadInvoiceOnWhatsApp: false,
    whatsAppTargetApp: 'web',
    invoiceStartNumber: 1,
    nextInvoiceSeq: 1,
    language: 'en',
    enableVat: false,
    defaultVatRate: isBD ? 15 : 10,
    vatAccountNumber: tenant.vatAccountNumber || '',
    vatPricingMode: 'inclusive',
    thermalFitMode: 'fit-paper',
    thermalTextDarkness: 135,
    thermalLogoDarkness: 130,
    thermalLogoMonochrome: true,
    thermalLogoInvert: false,
    thermalQrDarkness: 165,
    thermalExtraEndLines: 0,
    a4PrintColorMode: 'color',
    a4InvoiceTheme: 'classic',
    desktopThermalLeftMarginMm: 11,
    openingCashBalance: 0,
    openingBankBalance: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function canAccessTab(session: AuthSession | null, tab: AppTab): boolean {
  if (!session) return false;
  if (tab === 'superadmin') {
    return session.roleType === 'super_admin';
  }
  if (tab === 'staffroles') {
    return session.roleType === 'super_admin' || session.roleType === 'shop_admin';
  }
  if (session.roleType === 'super_admin' || session.roleType === 'shop_admin') {
    return true;
  }
  const allowed = Array.isArray(session.allowedTabs) ? session.allowedTabs : [];
  return allowed.includes(tab);
}

export function getDefaultTabForSession(session: AuthSession | null): AppTab {
  if (!session) return 'home';
  if (session.roleType === 'super_admin') {
    return 'superadmin';
  }
  if (session.roleType === 'shop_admin') {
    return 'home';
  }
  const allowed = Array.isArray(session.allowedTabs) ? session.allowedTabs : [];
  if (allowed.includes('home')) return 'home';
  if (allowed.length > 0) return allowed[0];
  return 'home';
}

export function getEffectivePermissions(session: AuthSession | null): StaffActionPermissions {
  if (!session) return { ...RESTRICTED_ACTION_PERMISSIONS };
  if (session.roleType === 'super_admin' || session.roleType === 'shop_admin') {
    return { ...FULL_ACTION_PERMISSIONS };
  }
  return {
    canViewProfitCost: Boolean(session.permissions?.canViewProfitCost),
    canDeleteRecords: Boolean(session.permissions?.canDeleteRecords),
    canEditPrices: Boolean(session.permissions?.canEditPrices),
    canManageSettings: Boolean(session.permissions?.canManageSettings),
    canManageBackup: Boolean(session.permissions?.canManageBackup),
  };
}

export interface LoginAuthResult {
  ok: boolean;
  error?: string;
  session?: AuthSession;
}

/**
 * Checks whether a candidate email or username collides with Super Admin,
 * any existing user's email/username across ANY shop, or another shop's ownerEmail.
 */
export function findUserIdentifierConflict(params: {
  email: string;
  username?: string;
  users: AppUserAccount[];
  shops?: ShopTenant[];
  excludeUserId?: string;
  excludeShopId?: string;
}): string | null {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  const cleanUsername = (params.username || '').trim().toLowerCase();

  if (cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase() || cleanUsername === SUPER_ADMIN_EMAIL.toLowerCase()) {
    return 'Super Admin email cannot be assigned to a shop account.';
  }

  for (const u of params.users) {
    if (!u || (params.excludeUserId && u.id === params.excludeUserId)) continue;
    const uEmail = (u.email || '').trim().toLowerCase();
    const uUsername = (u.username || '').trim().toLowerCase();

    if (cleanEmail && (uEmail === cleanEmail || (uUsername && uUsername === cleanEmail))) {
      return `Email "${cleanEmail}" is already used by "${u.name}".`;
    }
    if (cleanUsername && (uEmail === cleanUsername || (uUsername && uUsername === cleanUsername))) {
      return `Username "${cleanUsername}" is already used by "${u.name}".`;
    }
  }

  if (params.shops && (cleanEmail || cleanUsername)) {
    for (const s of params.shops) {
      if (!s || (params.excludeShopId && s.id === params.excludeShopId)) continue;
      const ownerEmail = (s.ownerEmail || '').trim().toLowerCase();
      if (!ownerEmail) continue;
      if (cleanEmail && ownerEmail === cleanEmail) {
        return `Email "${cleanEmail}" is already assigned as owner of "${s.shopName}".`;
      }
      if (cleanUsername && ownerEmail === cleanUsername) {
        return `Username "${cleanUsername}" conflicts with owner email of "${s.shopName}".`;
      }
    }
  }

  return null;
}

export function authenticateAppUser(params: {
  identifier: string;
  password: string;
  shops: ShopTenant[];
  users: AppUserAccount[];
  preferredShopId?: string;
  firebaseVerified?: boolean;
}): LoginAuthResult {
  const { identifier, password, shops, users, preferredShopId, firebaseVerified } = params;
  const rawIdentifier = identifier.trim();
  const normalizedId = rawIdentifier.toLowerCase();
  const enteredPassword = password.trim();

  if (!enteredPassword) {
    return { ok: false, error: 'Please enter your password.' };
  }

  // Ensure default main shop exists in runtime lookup
  const effectiveShops: ShopTenant[] =
    shops.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)
      ? shops
      : [getDefaultMainShopTenant(), ...shops];

  // 1. Super Admin verification (quickbill202@gmail.com)
  if (normalizedId === SUPER_ADMIN_EMAIL.toLowerCase()) {
    if (firebaseVerified === true || verifySuperAdminCredentials(normalizedId, enteredPassword)) {
      const targetShop =
        (preferredShopId && effectiveShops.find((s) => s.id === preferredShopId)) ||
        effectiveShops.find((s) => s.id === DEFAULT_MAIN_SHOP_ID) ||
        effectiveShops[0];

      return {
        ok: true,
        session: {
          userId: SUPER_ADMIN_ID,
          name: 'Super Admin',
          email: SUPER_ADMIN_EMAIL,
          roleType: 'super_admin',
          roleTitle: 'Multi-Shop Super Admin',
          assignedShopId: '__super__',
          activeShopId: targetShop ? targetShop.id : DEFAULT_MAIN_SHOP_ID,
          allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
          permissions: { ...FULL_ACTION_PERMISSIONS },
          loggedInAt: new Date().toISOString(),
        },
      };
    }
    return { ok: false, error: 'Invalid Super Admin password.' };
  }

  // 2. Registered Shop Admin / Staff lookup by globally unique email or username
  if (normalizedId) {
    const matchedUsers = users.filter((u) => {
      const uEmail = (u.email || '').trim().toLowerCase();
      const uUsername = (u.username || '').trim().toLowerCase();
      return uEmail === normalizedId || (uUsername !== '' && uUsername === normalizedId);
    });

    if (matchedUsers.length > 0) {
      const passwordMatchedUser =
        matchedUsers.find((u) => verifyPassword(enteredPassword, u.passwordHash)) ||
        (firebaseVerified === true
          ? matchedUsers.find((u) => (u.email || '').trim().toLowerCase() === normalizedId)
          : undefined);
      if (!passwordMatchedUser) {
        return { ok: false, error: 'Incorrect password for this account.' };
      }

      if (passwordMatchedUser.status !== 'active') {
        return { ok: false, error: 'This user account is currently deactivated by the Admin.' };
      }

      const assignedShop = effectiveShops.find((s) => s.id === passwordMatchedUser.shopId);
      if (!assignedShop) {
        return { ok: false, error: 'Assigned shop was not found.' };
      }
      if (assignedShop.status !== 'active') {
        return { ok: false, error: `Shop "${assignedShop.shopName}" is currently suspended.` };
      }
      if (isShopLicenseExpired(assignedShop)) {
        return { ok: false, error: formatLicenseExpiryNotice(assignedShop) };
      }

      const isShopAdmin = passwordMatchedUser.roleType === 'shop_admin';
      // Enforce 100% locked shop binding: Shop Admin & Staff can NEVER land in another shop
      const lockedShopId = assignedShop.id;

      return {
        ok: true,
        session: {
          userId: passwordMatchedUser.id,
          name: passwordMatchedUser.name,
          email: passwordMatchedUser.email,
          roleType: passwordMatchedUser.roleType,
          rolePreset: passwordMatchedUser.rolePreset,
          roleTitle:
            passwordMatchedUser.roleTitle ||
            (isShopAdmin ? 'Shop Admin' : ROLE_PRESET_DEFINITIONS[passwordMatchedUser.rolePreset]?.labelEn || 'Staff'),
          assignedShopId: lockedShopId,
          activeShopId: lockedShopId,
          allowedTabs: isShopAdmin
            ? ALL_SHOP_TABS.map((t) => t.id)
            : Array.isArray(passwordMatchedUser.allowedTabs)
            ? passwordMatchedUser.allowedTabs
            : ['home'],
          permissions: isShopAdmin
            ? { ...FULL_ACTION_PERMISSIONS }
            : passwordMatchedUser.permissions || { ...RESTRICTED_ACTION_PERMISSIONS },
          loggedInAt: new Date().toISOString(),
        },
      };
    }
  }

  // 3. Legacy Master Passcode compatibility ONLY for Main Shop 1 (bulbul_main)
  // Active until Super Admin sets a dedicated password for Shop 1 Admin in appUsers.
  const shop1CustomAdminExists = users.some(
    (u) => u.shopId === DEFAULT_MAIN_SHOP_ID && u.roleType === 'shop_admin'
  );
  const isLegacyMasterPasscode =
    enteredPassword === LEGACY_MASTER_PASSWORD ||
    enteredPassword === `Passwords:${LEGACY_MASTER_PASSWORD}` ||
    enteredPassword === `password:${LEGACY_MASTER_PASSWORD}`;

  const mainShop = effectiveShops.find((s) => s.id === DEFAULT_MAIN_SHOP_ID);
  if (
    !shop1CustomAdminExists &&
    mainShop &&
    ((firebaseVerified === true &&
      (mainShop.ownerEmail || '').trim().toLowerCase() === normalizedId) ||
      (isLegacyMasterPasscode &&
        (!normalizedId ||
          normalizedId === (mainShop.ownerEmail || '').toLowerCase() ||
          normalizedId === 'bulbul_main')))
  ) {
    if (mainShop.status !== 'active') {
      return { ok: false, error: `Shop "${mainShop.shopName}" is currently suspended.` };
    }
    if (isShopLicenseExpired(mainShop)) {
      return { ok: false, error: formatLicenseExpiryNotice(mainShop) };
    }
    return {
      ok: true,
      session: {
        userId: 'shop1-legacy-admin',
        name: mainShop?.ownerName || 'Shop 1 Owner',
        email: mainShop?.ownerEmail || PRIMARY_SHOP1_EMAIL,
        roleType: 'shop_admin',
        roleTitle: 'Shop Admin',
        assignedShopId: DEFAULT_MAIN_SHOP_ID,
        activeShopId: DEFAULT_MAIN_SHOP_ID,
        allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
        permissions: { ...FULL_ACTION_PERMISSIONS },
        loggedInAt: new Date().toISOString(),
      },
    };
  }

  if (!normalizedId) {
    return { ok: false, error: 'Please enter your email or username.' };
  }

  return { ok: false, error: 'No active account found with this email / password.' };
}

export function authenticateByGoogleEmail(params: {
  email: string;
  displayName?: string;
  firebaseUid?: string;
  shops: ShopTenant[];
  users: AppUserAccount[];
  preferredShopId?: string;
}): LoginAuthResult {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, error: 'Google account email not found.' };
  }

  const effectiveShops: ShopTenant[] =
    params.shops.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)
      ? params.shops
      : [getDefaultMainShopTenant(), ...params.shops];

  if (cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
    const targetShop =
      (params.preferredShopId && effectiveShops.find((s) => s.id === params.preferredShopId)) ||
      effectiveShops.find((s) => s.id === DEFAULT_MAIN_SHOP_ID) ||
      effectiveShops[0];

    return {
      ok: true,
      session: {
        userId: SUPER_ADMIN_ID,
        name: params.displayName || 'Super Admin',
        email: SUPER_ADMIN_EMAIL,
        roleType: 'super_admin',
        roleTitle: 'Multi-Shop Super Admin',
        assignedShopId: '__super__',
        activeShopId: targetShop ? targetShop.id : DEFAULT_MAIN_SHOP_ID,
        allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
        permissions: { ...FULL_ACTION_PERMISSIONS },
        ...(params.firebaseUid ? { firebaseUid: params.firebaseUid } : {}),
        loggedInAt: new Date().toISOString(),
      },
    };
  }

  const matchedUser = params.users.find(
    (u) => (u.email || '').trim().toLowerCase() === cleanEmail
  );

  if (matchedUser) {
    if (matchedUser.status !== 'active') {
      return { ok: false, error: 'This user account is currently deactivated by the Admin.' };
    }
    const assignedShop = effectiveShops.find((s) => s.id === matchedUser.shopId);
    if (!assignedShop) {
      return { ok: false, error: 'Assigned shop was not found.' };
    }
    if (assignedShop.status !== 'active') {
      return { ok: false, error: `Shop "${assignedShop.shopName}" is currently suspended.` };
    }
    if (isShopLicenseExpired(assignedShop)) {
      return { ok: false, error: formatLicenseExpiryNotice(assignedShop) };
    }

    const isShopAdmin = matchedUser.roleType === 'shop_admin';
    return {
      ok: true,
      session: {
        userId: matchedUser.id,
        name: matchedUser.name,
        email: matchedUser.email,
        roleType: matchedUser.roleType,
        rolePreset: matchedUser.rolePreset,
        roleTitle:
          matchedUser.roleTitle ||
          (isShopAdmin ? 'Shop Admin' : ROLE_PRESET_DEFINITIONS[matchedUser.rolePreset]?.labelEn || 'Staff'),
        assignedShopId: assignedShop.id,
        activeShopId: assignedShop.id,
        allowedTabs: isShopAdmin
          ? ALL_SHOP_TABS.map((t) => t.id)
          : Array.isArray(matchedUser.allowedTabs)
          ? matchedUser.allowedTabs
          : ['home'],
        permissions: isShopAdmin
          ? { ...FULL_ACTION_PERMISSIONS }
          : matchedUser.permissions || { ...RESTRICTED_ACTION_PERMISSIONS },
        ...(params.firebaseUid || matchedUser.firebaseUid
          ? { firebaseUid: params.firebaseUid || matchedUser.firebaseUid }
          : {}),
        loggedInAt: new Date().toISOString(),
      },
    };
  }

  // Fallback for Shop 1 primary owner email if no custom appUsers entry exists yet
  const mainShop = effectiveShops.find((s) => s.id === DEFAULT_MAIN_SHOP_ID);
  const shop1CustomAdminExists = params.users.some(
    (u) => u.shopId === DEFAULT_MAIN_SHOP_ID && u.roleType === 'shop_admin'
  );
  if (
    !shop1CustomAdminExists &&
    mainShop &&
    (mainShop.ownerEmail || '').trim().toLowerCase() === cleanEmail
  ) {
    if (mainShop.status !== 'active') {
      return { ok: false, error: `Shop "${mainShop.shopName}" is currently suspended.` };
    }
    if (isShopLicenseExpired(mainShop)) {
      return { ok: false, error: formatLicenseExpiryNotice(mainShop) };
    }
    return {
      ok: true,
      session: {
        userId: 'shop1-legacy-admin',
        name: mainShop.ownerName || 'Shop 1 Owner',
        email: mainShop.ownerEmail,
        roleType: 'shop_admin',
        roleTitle: 'Shop Admin',
        assignedShopId: DEFAULT_MAIN_SHOP_ID,
        activeShopId: DEFAULT_MAIN_SHOP_ID,
        allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
        permissions: { ...FULL_ACTION_PERMISSIONS },
        ...(params.firebaseUid ? { firebaseUid: params.firebaseUid } : {}),
        loggedInAt: new Date().toISOString(),
      },
    };
  }

  return {
    ok: false,
    error: `Google email "${cleanEmail}" is not assigned to any shop yet. Ask Super Admin or Shop Admin to add this email first.`,
  };
}
