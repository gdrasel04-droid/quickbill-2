import {
  InventoryItem,
  Invoice,
  ShopSettings,
  ShopExpense,
  BalanceTransferRecord,
  BalanceTransferPools,
  RepairJob,
  CustomerDueRecord,
  PurchaseRecord,
  UsedPhonePurchase,
  DailyCashClosing,
  ConsignmentItem,
  CustomerRecord,
  PartySupplierRecord,
  CustomerAdvanceRecord,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  CashBankEntry,
  BankAccount,
  FieldAgent,
  AgentHandoverRecord,
  Godown,
  StockTransferRecord,
  PdcChequeRecord,
  SaleOrder,
  CreditDebitNote,
  PartyPaymentRecord,
  ShopTenant,
  AppUserAccount,
  AuthSession,
} from '../types';
import {
  DEFAULT_SHOP_SETTINGS,
  INITIAL_INVENTORY,
  INITIAL_INVOICES,
  LEGACY_MOCK_PROD_IDS,
} from '../data/initialData';
import {
  DEFAULT_MAIN_SHOP_ID,
  LEGACY_SHOP1_EMAIL,
  PRIMARY_SHOP1_EMAIL,
  buildDefaultShopSettingsForTenant,
  getDefaultMainShopTenant,
  normalizeShop1TenantEmail,
} from './rbac';
import { idbGetDataset, idbPutDataset, idbPurgeShopNamespace } from './offlineDb';
import { dedupeById, getCustomerMergeKey } from './dedupe';

const persistMirroredDataset = (storageKey: string, value: any): void => {
  void idbPutDataset(storageKey, value);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(storageKey, JSON.stringify(value));
    }
  } catch (e) {
    console.warn(`[LocalStorage Quota/Save Warning for ${storageKey} — saved safely in IndexedDB]:`, e);
  }
};

const INVENTORY_KEY = 'bulbul_inventory_bhd_v2';
const INVOICES_KEY = 'bulbul_invoices_bhd_v2';
const SETTINGS_KEY = 'bulbul_settings_bhd_v2';
const EXPENSES_KEY = 'bulbul_expenses_bhd_v1';
const BALANCE_TRANSFERS_KEY = 'bulbul_balance_transfers_v1';
const BALANCE_POOLS_KEY = 'bulbul_balance_pools_v1';
const CUSTOMER_ADVANCES_KEY = 'bulbul_customer_advances_v1';
const REPAIRS_KEY = 'bulbul_repairs_bhd_v1';
const DUES_KEY = 'bulbul_customer_dues_bhd_v1';
const PURCHASES_KEY = 'bulbul_purchases_bhd_v1';
const USED_PHONES_KEY = 'bulbul_used_phones_v1';
const CASH_CLOSINGS_KEY = 'bulbul_cash_closings_v1';
const DELETED_CASH_CLOSINGS_KEY = 'bulbul_deleted_cash_closings_v1';
const CONSIGNMENTS_KEY = 'bulbul_consignments_v1';
const DELETED_INVOICES_KEY = 'bulbul_deleted_invoices_v2';
const DELETED_INVENTORY_KEY = 'bulbul_deleted_inventory_v2';
const DELETED_EXPENSES_KEY = 'bulbul_deleted_expenses_v2';
const DELETED_TRANSFERS_KEY = 'bulbul_deleted_transfers_v2';
const DELETED_REPAIRS_KEY = 'bulbul_deleted_repairs_v1';
const DELETED_DUES_KEY = 'bulbul_deleted_dues_v1';
const DELETED_PURCHASES_KEY = 'bulbul_deleted_purchases_v1';
const DELETED_USED_PHONES_KEY = 'bulbul_deleted_used_phones_v1';
const DELETED_CONSIGNMENTS_KEY = 'bulbul_deleted_consignments_v1';
const DELETED_CUSTOMER_ADVANCES_KEY = 'bulbul_deleted_customer_advances_v1';
const OWNER_HANDOVER_PURCHASES_KEY = 'bulbul_owner_handover_purchases_v1';
const OWNER_HANDOVERS_KEY = 'bulbul_owner_handovers_v1';
const DELETED_OWNER_HANDOVER_PURCHASES_KEY = 'bulbul_deleted_owner_handover_purchases_v1';
const DELETED_OWNER_HANDOVERS_KEY = 'bulbul_deleted_owner_handovers_v1';
const CASH_BANK_ENTRIES_KEY = 'bulbul_cash_bank_entries_v1';
const DELETED_CASH_BANK_ENTRIES_KEY = 'bulbul_deleted_cash_bank_entries_v1';
const BANK_ACCOUNTS_KEY = 'bulbul_bank_accounts_v1';
const DELETED_BANK_ACCOUNTS_KEY = 'bulbul_deleted_bank_accounts_v1';
const FIELD_AGENTS_KEY = 'bulbul_field_agents_v1';
const DELETED_FIELD_AGENTS_KEY = 'bulbul_deleted_field_agents_v1';
const AGENT_HANDOVERS_KEY = 'bulbul_agent_handovers_v1';
const DELETED_AGENT_HANDOVERS_KEY = 'bulbul_deleted_agent_handovers_v1';
const GODOWNS_KEY = 'bulbul_godowns_v1';
const DELETED_GODOWNS_KEY = 'bulbul_deleted_godowns_v1';
const STOCK_TRANSFERS_KEY = 'bulbul_stock_transfers_v1';
const DELETED_STOCK_TRANSFERS_KEY = 'bulbul_deleted_stock_transfers_v1';
const PDC_CHEQUES_KEY = 'bulbul_pdc_cheques_v1';
const DELETED_PDC_CHEQUES_KEY = 'bulbul_deleted_pdc_cheques_v1';
const SALE_ORDERS_KEY = 'bulbul_sale_orders_v1';
const DELETED_SALE_ORDERS_KEY = 'bulbul_deleted_sale_orders_v1';
const CREDIT_DEBIT_NOTES_KEY = 'bulbul_credit_debit_notes_v1';
const DELETED_CREDIT_DEBIT_NOTES_KEY = 'bulbul_deleted_credit_debit_notes_v1';
const PARTY_PAYMENTS_KEY = 'bulbul_party_payments_v1';
const DELETED_PARTY_PAYMENTS_KEY = 'bulbul_deleted_party_payments_v1';
const CUSTOM_LOGO_KEY = 'bulbul_custom_shop_logo_v1';
const CUSTOM_PAYMENT_QR_KEY = 'bulbul_custom_payment_qr_v1';

// Global (Cross-Shop) Registry & Auth Session Keys
const ACTIVE_SHOP_ID_KEY = 'bulbul_active_shop_id_v1';
const SHOP_TENANTS_KEY = 'bulbul_multi_shop_tenants_v1';
const DELETED_SHOP_TENANTS_KEY = 'bulbul_deleted_multi_shop_tenants_v1';
const APP_USERS_KEY = 'bulbul_multi_shop_app_users_v1';
const DELETED_APP_USERS_KEY = 'bulbul_deleted_multi_shop_app_users_v1';
const AUTH_SESSION_KEY = 'bulbul_rbac_auth_session_v1';

let _activeShopId: string = (() => {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const s = sessionStorage.getItem(AUTH_SESSION_KEY);
      if (s) {
        const parsed = JSON.parse(s) as AuthSession;
        if (parsed?.activeShopId) return parsed.activeShopId;
      }
    }
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(ACTIVE_SHOP_ID_KEY);
      if (saved && saved.trim()) return saved.trim();
    }
  } catch {
    // ignore in non-browser contexts
  }
  return DEFAULT_MAIN_SHOP_ID;
})();

export const getActiveStorageShopId = (): string => _activeShopId || DEFAULT_MAIN_SHOP_ID;

export const setActiveStorageShopId = (shopId: string, persistLocalStorage: boolean = true): void => {
  const clean = (shopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  _activeShopId = clean;
  if (!persistLocalStorage) return;
  try {
    localStorage.setItem(ACTIVE_SHOP_ID_KEY, clean);
  } catch {
    // ignore
  }
};

/**
 * Resolves shop-isolated storage key.
 * Shop 1 ('bulbul_main') preserves exact legacy `bulbul_*` keys with zero data migration risk.
 * Shops 2..10 use strictly isolated `shop_<id>__<key>` namespaces.
 */
export const scopedKey = (baseKey: string, shopIdOverride?: string): string => {
  const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  return sid === DEFAULT_MAIN_SHOP_ID ? baseKey : `shop_${sid}__${baseKey}`;
};

export const DEFAULT_BALANCE_POOLS: BalanceTransferPools = {
  localRechargeBalance: 50.0,
  bdRemittanceBalance: 150.0,
  bdCostRate: 3.05,
  bdSellingRate: 3.2,
  bdExchangeRate: 3.2,
  updatedAt: new Date().toISOString(),
};

// --------------------------------------------------------
// Global Multi-Shop Registry, Users & Session Storage
// --------------------------------------------------------
export const getStoredAuthSession = (): AuthSession | null => {
  try {
    const saved = sessionStorage.getItem(AUTH_SESSION_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as AuthSession;
      if (parsed && parsed.userId && parsed.roleType && parsed.activeShopId) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return null;
};

export const saveStoredAuthSession = (session: AuthSession | null): void => {
  try {
    if (!session) {
      sessionStorage.removeItem(AUTH_SESSION_KEY);
      sessionStorage.removeItem('bulbul_auth_session');
    } else {
      sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
      sessionStorage.setItem('bulbul_auth_session', 'authenticated_session_v1');
      setActiveStorageShopId(session.activeShopId);
    }
  } catch {
    // ignore
  }
};

export const getDeletedShopTenantIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(DELETED_SHOP_TENANTS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {
    // ignore
  }
  return new Set();
};

export const addDeletedShopTenantId = (id: string): void => {
  try {
    if (id === DEFAULT_MAIN_SHOP_ID) return; // Never delete primary shop
    const set = getDeletedShopTenantIds();
    set.add(id);
    localStorage.setItem(DELETED_SHOP_TENANTS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
};

export const getStoredShopTenants = (): ShopTenant[] => {
  try {
    const saved = localStorage.getItem(SHOP_TENANTS_KEY);
    const deleted = getDeletedShopTenantIds();
    const map = new Map<string, ShopTenant>();
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        for (const raw of parsed) {
          if (!raw || !raw.id) continue;
          if (raw.id !== DEFAULT_MAIN_SHOP_ID && deleted.has(raw.id)) continue;
          map.set(raw.id, normalizeShop1TenantEmail(raw));
        }
      }
    }
    if (!map.has(DEFAULT_MAIN_SHOP_ID)) {
      map.set(DEFAULT_MAIN_SHOP_ID, getDefaultMainShopTenant());
    }
    return Array.from(map.values()).sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
  } catch {
    return [getDefaultMainShopTenant()];
  }
};

export const saveStoredShopTenants = (shops: ShopTenant[]): void => {
  try {
    const deleted = getDeletedShopTenantIds();
    const map = new Map<string, ShopTenant>();
    for (const raw of shops) {
      if (!raw || !raw.id) continue;
      if (raw.id !== DEFAULT_MAIN_SHOP_ID && deleted.has(raw.id)) continue;
      map.set(raw.id, normalizeShop1TenantEmail(raw));
    }
    if (!map.has(DEFAULT_MAIN_SHOP_ID)) {
      map.set(DEFAULT_MAIN_SHOP_ID, getDefaultMainShopTenant());
    }
    const clean = Array.from(map.values()).sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
    persistMirroredDataset(SHOP_TENANTS_KEY, clean);
  } catch (e) {
    console.error('Failed to save shop tenants to localStorage', e);
  }
};

export const getDeletedAppUserIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(DELETED_APP_USERS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch {
    // ignore
  }
  return new Set();
};

export const addDeletedAppUserId = (id: string): void => {
  try {
    const set = getDeletedAppUserIds();
    set.add(id);
    localStorage.setItem(DELETED_APP_USERS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
};

const normalizeLegacyShop1AppUser = (user: AppUserAccount): AppUserAccount => {
  if (
    user.shopId === DEFAULT_MAIN_SHOP_ID &&
    (user.email || '').trim().toLowerCase() === LEGACY_SHOP1_EMAIL
  ) {
    return { ...user, email: PRIMARY_SHOP1_EMAIL };
  }
  return user;
};

export const getStoredAppUsers = (): AppUserAccount[] => {
  try {
    const saved = localStorage.getItem(APP_USERS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deleted = getDeletedAppUserIds();
        return parsed
          .filter((u: AppUserAccount) => u && u.id && !deleted.has(u.id))
          .map(normalizeLegacyShop1AppUser);
      }
    }
  } catch (e) {
    console.error('Failed to load app users from localStorage', e);
  }
  return [];
};

export const saveStoredAppUsers = (users: AppUserAccount[]): void => {
  try {
    const deleted = getDeletedAppUserIds();
    const clean = users
      .filter((u) => u && u.id && !deleted.has(u.id))
      .map(normalizeLegacyShop1AppUser);
    persistMirroredDataset(APP_USERS_KEY, clean);
  } catch (e) {
    console.error('Failed to save app users to localStorage', e);
  }
};

/**
 * Permanently erases all localStorage & IndexedDB data ONLY for a deleted shop slot (Shops 2..10).
 * Primary Shop 1 ('bulbul_main') is strictly guarded against deletion.
 */
export const purgeShopLocalAndIndexedDbData = (shopId: string): void => {
  const cleanId = (shopId || '').trim();
  if (!cleanId || cleanId === DEFAULT_MAIN_SHOP_ID) return;

  const prefix = `shop_${cleanId}__`;
  try {
    if (typeof localStorage !== 'undefined') {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(prefix)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
      if (localStorage.getItem(ACTIVE_SHOP_ID_KEY) === cleanId) {
        localStorage.setItem(ACTIVE_SHOP_ID_KEY, DEFAULT_MAIN_SHOP_ID);
      }
    }
  } catch (e) {
    console.error(`Failed to purge localStorage keys for deleted shop ${cleanId}:`, e);
  }

  void idbPurgeShopNamespace(cleanId);
};

// --------------------------------------------------------
// Custom Shop Logo Permanent Safeguard (Shop-Scoped)
// --------------------------------------------------------
const isDefaultLogoSentinel = (url?: string | null): boolean => {
  const clean = (url || '').trim();
  return !clean || clean === '/logo.jpg' || clean === '/quick-bill-logo.png';
};

export const getStoredCustomLogo = (shopIdOverride?: string): string | null => {
  try {
    const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    const custom = localStorage.getItem(scopedKey(CUSTOM_LOGO_KEY, sid));
    if (custom && !isDefaultLogoSentinel(custom)) {
      return custom.trim();
    }
  } catch (e) {
    console.error('Failed to load custom logo from localStorage', e);
  }
  return null;
};

export const saveStoredCustomLogo = (logoUrl: string, shopIdOverride?: string): void => {
  try {
    const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    if (logoUrl && !isDefaultLogoSentinel(logoUrl)) {
      localStorage.setItem(scopedKey(CUSTOM_LOGO_KEY, sid), logoUrl.trim());
    }
  } catch (e) {
    console.error('Failed to save custom logo to localStorage', e);
  }
};

export const clearStoredCustomLogo = (shopIdOverride?: string): void => {
  try {
    const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    localStorage.removeItem(scopedKey(CUSTOM_LOGO_KEY, sid));
  } catch (e) {
    console.error('Failed to remove custom logo from localStorage', e);
  }
};

export const getStoredCustomPaymentQr = (shopIdOverride?: string): string | null => {
  try {
    const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    const custom = localStorage.getItem(scopedKey(CUSTOM_PAYMENT_QR_KEY, sid));
    if (custom && custom.trim()) {
      return custom.trim();
    }
  } catch (e) {
    console.error('Failed to load custom payment QR from localStorage', e);
  }
  return null;
};

export const saveStoredCustomPaymentQr = (qrUrl: string, shopIdOverride?: string): void => {
  try {
    const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    if (qrUrl && qrUrl.trim()) {
      localStorage.setItem(scopedKey(CUSTOM_PAYMENT_QR_KEY, sid), qrUrl.trim());
    }
  } catch (e) {
    console.error('Failed to save custom payment QR to localStorage', e);
  }
};

export const clearStoredCustomPaymentQr = (shopIdOverride?: string): void => {
  try {
    const sid = (shopIdOverride || _activeShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    localStorage.removeItem(scopedKey(CUSTOM_PAYMENT_QR_KEY, sid));
  } catch (e) {
    console.error('Failed to remove custom payment QR from localStorage', e);
  }
};

// --------------------------------------------------------
// Inventory Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedInventoryIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_INVENTORY_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted inventory IDs', e);
  }
  return new Set();
};

export const addDeletedInventoryId = (id: string): void => {
  try {
    const set = getDeletedInventoryIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_INVENTORY_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted inventory ID', e);
  }
};

export const getStoredInventory = (): InventoryItem[] => {
  try {
    const saved = localStorage.getItem(scopedKey(INVENTORY_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedInventoryIds();
        return parsed.filter(
          (item) => item && item.id && !LEGACY_MOCK_PROD_IDS.includes(item.id) && !deletedIds.has(item.id)
        );
      }
    }
  } catch (e) {
    console.error('Failed to load inventory from localStorage', e);
  }
  return INITIAL_INVENTORY;
};

export const saveStoredInventory = (items: InventoryItem[]): void => {
  try {
    if (Array.isArray(items)) {
      const deletedIds = getDeletedInventoryIds();
      const cleaned = items.filter(
        (item) => item && item.id && !LEGACY_MOCK_PROD_IDS.includes(item.id) && !deletedIds.has(item.id)
      );
      persistMirroredDataset(scopedKey(INVENTORY_KEY), cleaned);
    }
  } catch (e) {
    console.error('Failed to save inventory to localStorage', e);
  }
};

// --------------------------------------------------------
// Invoice Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedInvoiceIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_INVOICES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted invoice IDs', e);
  }
  return new Set();
};

export const addDeletedInvoiceId = (id: string): void => {
  try {
    const set = getDeletedInvoiceIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_INVOICES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted invoice ID', e);
  }
};

export const clearDeletedInvoiceIdsExcept = (keepIds: Set<string>): void => {
  try {
    const next = Array.from(getDeletedInvoiceIds()).filter((id) => keepIds.has(id));
    localStorage.setItem(scopedKey(DELETED_INVOICES_KEY), JSON.stringify(next));
  } catch (e) {
    console.error('Failed to prune deleted invoice IDs', e);
  }
};

export const getStoredInvoices = (): Invoice[] => {
  try {
    const saved = localStorage.getItem(scopedKey(INVOICES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedInvoiceIds();
        return parsed.filter(
          (inv) => inv && inv.id && !deletedIds.has(inv.id)
        );
      }
    }
  } catch (e) {
    console.error('Failed to load invoices from localStorage', e);
  }
  return INITIAL_INVOICES;
};

export const saveStoredInvoices = (invoices: Invoice[]): void => {
  try {
    if (Array.isArray(invoices)) {
      const deletedIds = getDeletedInvoiceIds();
      let modified = false;
      for (const inv of invoices) {
        if (inv && inv.id && deletedIds.has(inv.id)) {
          deletedIds.delete(inv.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_INVOICES_KEY), JSON.stringify(Array.from(deletedIds)));
      }

      const cleaned = invoices.filter((inv) => inv && inv.id);
      persistMirroredDataset(scopedKey(INVOICES_KEY), cleaned);
    }
  } catch (e) {
    console.error('Failed to save invoices to localStorage', e);
  }
};

// --------------------------------------------------------
// Expenses Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedExpenseIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_EXPENSES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted expense IDs', e);
  }
  return new Set();
};

export const addDeletedExpenseId = (id: string): void => {
  try {
    const set = getDeletedExpenseIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_EXPENSES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted expense ID', e);
  }
};

export const getStoredExpenses = (): ShopExpense[] => {
  try {
    const saved = localStorage.getItem(scopedKey(EXPENSES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedExpenseIds();
        return parsed.filter((exp) => exp && exp.id && !deletedIds.has(exp.id));
      }
    }
  } catch (e) {
    console.error('Failed to load expenses from localStorage', e);
  }
  return [];
};

export const saveStoredExpenses = (expenses: ShopExpense[]): void => {
  try {
    if (Array.isArray(expenses)) {
      const deletedIds = getDeletedExpenseIds();
      const cleaned = expenses.filter((exp) => exp && exp.id && !deletedIds.has(exp.id));
      persistMirroredDataset(scopedKey(EXPENSES_KEY), cleaned);
    }
  } catch (e) {
    console.error('Failed to save expenses to localStorage', e);
  }
};

// --------------------------------------------------------
// Balance Transfers Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedTransferIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_TRANSFERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted transfer IDs', e);
  }
  return new Set();
};

export const addDeletedTransferId = (id: string): void => {
  try {
    const set = getDeletedTransferIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_TRANSFERS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted transfer ID', e);
  }
};

export const getStoredBalanceTransfers = (): BalanceTransferRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(BALANCE_TRANSFERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedTransferIds();
        return parsed.filter((r) => r && r.id && !deletedIds.has(r.id));
      }
    }
  } catch (e) {
    console.error('Failed to load balance transfers from localStorage', e);
  }
  return [];
};

export const saveStoredBalanceTransfers = (records: BalanceTransferRecord[]): void => {
  try {
    if (Array.isArray(records)) {
      const deletedIds = getDeletedTransferIds();
      const cleaned = records.filter((r) => r && r.id && !deletedIds.has(r.id));
      persistMirroredDataset(scopedKey(BALANCE_TRANSFERS_KEY), cleaned);
    }
  } catch (e) {
    console.error('Failed to save balance transfers to localStorage', e);
  }
};

// --------------------------------------------------------
// Balance Pools Storage
// --------------------------------------------------------
export const getStoredBalancePools = (): BalanceTransferPools => {
  try {
    const saved = localStorage.getItem(scopedKey(BALANCE_POOLS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && typeof parsed.localRechargeBalance === 'number') {
        const costRate = typeof parsed.bdCostRate === 'number' ? parsed.bdCostRate : 3.05;
        const sellingRate =
          typeof parsed.bdSellingRate === 'number' ? parsed.bdSellingRate : parsed.bdExchangeRate || 3.2;
        return {
          ...DEFAULT_BALANCE_POOLS,
          ...parsed,
          bdCostRate: costRate,
          bdSellingRate: sellingRate,
          bdExchangeRate: sellingRate,
        };
      }
    }
  } catch (e) {
    console.error('Failed to load balance pools from localStorage', e);
  }
  if (getActiveStorageShopId() !== DEFAULT_MAIN_SHOP_ID) {
    return {
      localRechargeBalance: 0,
      bdRemittanceBalance: 0,
      bdCostRate: 3.05,
      bdSellingRate: 3.2,
      bdExchangeRate: 3.2,
      updatedAt: new Date().toISOString(),
    };
  }
  return DEFAULT_BALANCE_POOLS;
};

export const saveStoredBalancePools = (pools: BalanceTransferPools): void => {
  try {
    persistMirroredDataset(scopedKey(BALANCE_POOLS_KEY), pools);
  } catch (e) {
    console.error('Failed to save balance pools to localStorage', e);
  }
};

// --------------------------------------------------------
// Settings Storage with Robust Custom Logo Preservation
// --------------------------------------------------------
export const getDefaultBaseSettingsForShop = (shopId?: string): ShopSettings => {
  const sid = (shopId || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  if (sid === DEFAULT_MAIN_SHOP_ID) {
    return DEFAULT_SHOP_SETTINGS;
  }
  const tenant = getStoredShopTenants().find((t) => t.id === sid);
  if (tenant) {
    return buildDefaultShopSettingsForTenant(tenant);
  }
  return buildDefaultShopSettingsForTenant({
    id: sid,
    slotNumber: 2,
    shopName: `Shop (${sid})`,
    ownerEmail: '',
    status: 'active',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
};

export const getDefaultBaseSettingsForCurrentShop = (): ShopSettings => {
  return getDefaultBaseSettingsForShop(getActiveStorageShopId());
};

export const hasStoredSettingsForShop = (shopId?: string): boolean => {
  try {
    if (typeof localStorage === 'undefined') return false;
    const sid = (shopId || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    return Boolean(localStorage.getItem(scopedKey(SETTINGS_KEY, sid)));
  } catch {
    return false;
  }
};

export const getStoredSettings = (shopIdOverride?: string): ShopSettings => {
  const sid = (shopIdOverride || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const customLogo = getStoredCustomLogo(sid);
  const customQr = getStoredCustomPaymentQr(sid);
  const baseDefaults = getDefaultBaseSettingsForShop(sid);
  try {
    const saved = localStorage.getItem(scopedKey(SETTINGS_KEY, sid));
    if (saved) {
      const parsed = JSON.parse(saved);
      const parsedLogo = typeof parsed.logoUrl === 'string' ? parsed.logoUrl.trim() : '';
      const sanitizedParsedLogo =
        sid !== DEFAULT_MAIN_SHOP_ID && parsedLogo === '/logo.jpg' ? '' : parsedLogo;
      const activeLogo =
        sanitizedParsedLogo && !isDefaultLogoSentinel(sanitizedParsedLogo)
          ? sanitizedParsedLogo
          : customLogo || sanitizedParsedLogo || baseDefaults.logoUrl;
      const activeQr =
        typeof parsed.paymentQrUrl === 'string'
          ? parsed.paymentQrUrl.trim()
          : customQr || baseDefaults.paymentQrUrl || '';

      return {
        ...baseDefaults,
        ...parsed,
        logoUrl: activeLogo,
        logoSizePx: typeof parsed.logoSizePx === 'number' ? parsed.logoSizePx : baseDefaults.logoSizePx ?? 48,
        paymentQrUrl: activeQr,
        paymentQrSizePx:
          typeof parsed.paymentQrSizePx === 'number' ? parsed.paymentQrSizePx : baseDefaults.paymentQrSizePx ?? 64,
        paymentQrLabel:
          typeof parsed.paymentQrLabel === 'string' && parsed.paymentQrLabel.trim()
            ? parsed.paymentQrLabel.trim()
            : baseDefaults.paymentQrLabel || 'Scan To Pay',
        warrantyPolicy:
          parsed.warrantyPolicy ?? parsed.defaultTerms ?? baseDefaults.warrantyPolicy,
      };
    }
  } catch (e) {
    console.error('Failed to load settings from localStorage', e);
  }
  return {
    ...baseDefaults,
    logoUrl: customLogo || baseDefaults.logoUrl,
    logoSizePx: baseDefaults.logoSizePx ?? 48,
    paymentQrUrl: customQr || baseDefaults.paymentQrUrl || '',
    paymentQrSizePx: baseDefaults.paymentQrSizePx ?? 64,
    paymentQrLabel: baseDefaults.paymentQrLabel || 'Scan To Pay',
  };
};

export const saveStoredSettings = (settings: ShopSettings, shopIdOverride?: string): void => {
  try {
    const sid = (shopIdOverride || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    const sanitizedLogo =
      sid !== DEFAULT_MAIN_SHOP_ID && (settings.logoUrl || '').trim() === '/logo.jpg'
        ? '/quick-bill-logo.png'
        : settings.logoUrl;
    const settingsToPersist: ShopSettings =
      sanitizedLogo !== settings.logoUrl ? { ...settings, logoUrl: sanitizedLogo } : settings;
    if (settingsToPersist.logoUrl && !isDefaultLogoSentinel(settingsToPersist.logoUrl)) {
      saveStoredCustomLogo(settingsToPersist.logoUrl, sid);
    } else if (isDefaultLogoSentinel(settingsToPersist.logoUrl)) {
      clearStoredCustomLogo(sid);
    }
    if (settingsToPersist.paymentQrUrl && settingsToPersist.paymentQrUrl.trim()) {
      saveStoredCustomPaymentQr(settingsToPersist.paymentQrUrl, sid);
    } else {
      clearStoredCustomPaymentQr(sid);
    }
    persistMirroredDataset(scopedKey(SETTINGS_KEY, sid), settingsToPersist);
  } catch (e) {
    console.error('Failed to save settings to localStorage', e);
  }
};

// --------------------------------------------------------
// Repairs Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedRepairIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_REPAIRS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted repair IDs', e);
  }
  return new Set();
};

export const addDeletedRepairId = (id: string): void => {
  try {
    const set = getDeletedRepairIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_REPAIRS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted repair ID', e);
  }
};

export const getStoredRepairs = (): RepairJob[] => {
  try {
    const saved = localStorage.getItem(scopedKey(REPAIRS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedRepairIds();
        return parsed.filter((r: RepairJob) => r && r.id && !deletedIds.has(r.id));
      }
    }
  } catch (e) {
    console.error('Failed to parse repairs from localStorage', e);
  }
  return [];
};

export const saveStoredRepairs = (repairs: RepairJob[]): void => {
  try {
    const deletedIds = getDeletedRepairIds();
    const clean = repairs.filter((r) => r && r.id && !deletedIds.has(r.id));
    persistMirroredDataset(scopedKey(REPAIRS_KEY), clean);
  } catch (e) {
    console.error('Failed to save repairs to localStorage', e);
  }
};

// --------------------------------------------------------
// Customer Dues Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedDueIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_DUES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted due IDs', e);
  }
  return new Set();
};

export const addDeletedDueId = (id: string): void => {
  try {
    const set = getDeletedDueIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_DUES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted due ID', e);
  }
};

export const getStoredCustomerDues = (): CustomerDueRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(DUES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedDueIds();
        return parsed.filter((d: CustomerDueRecord) => d && d.id && !deletedIds.has(d.id));
      }
    }
  } catch (e) {
    console.error('Failed to parse customer dues from localStorage', e);
  }
  return [];
};

export const saveStoredCustomerDues = (dues: CustomerDueRecord[]): void => {
  try {
    const deletedIds = getDeletedDueIds();
    const clean = dues.filter((d) => d && d.id && !deletedIds.has(d.id));
    persistMirroredDataset(scopedKey(DUES_KEY), clean);
  } catch (e) {
    console.error('Failed to save customer dues to localStorage', e);
  }
};

// --------------------------------------------------------
// Purchases Storage & Tombstone Deletion Handling
// --------------------------------------------------------
export const getDeletedPurchaseIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_PURCHASES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted purchase IDs', e);
  }
  return new Set();
};

export const addDeletedPurchaseId = (id: string): void => {
  try {
    const set = getDeletedPurchaseIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_PURCHASES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted purchase ID', e);
  }
};

export const getStoredPurchases = (): PurchaseRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(PURCHASES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedPurchaseIds();
        return parsed.filter((p: PurchaseRecord) => p && p.id && !deletedIds.has(p.id));
      }
    }
  } catch (e) {
    console.error('Failed to load purchases from localStorage', e);
  }
  return [];
};

export const saveStoredPurchases = (purchases: PurchaseRecord[]): void => {
  try {
    if (Array.isArray(purchases)) {
      const deletedIds = getDeletedPurchaseIds();
      let modified = false;
      for (const p of purchases) {
        if (p && p.id && deletedIds.has(p.id)) {
          deletedIds.delete(p.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_PURCHASES_KEY), JSON.stringify(Array.from(deletedIds)));
      }

      const clean = purchases.filter((p) => p && p.id);
      persistMirroredDataset(scopedKey(PURCHASES_KEY), clean);
    }
  } catch (e) {
    console.error('Failed to save purchases to localStorage', e);
  }
};

// --------------------------------------------------------
// Used Phone Purchases (পুরাতন ফোন এক্সচেঞ্জ ও ক্রয় খাতা)
// --------------------------------------------------------
export const getDeletedUsedPhoneIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_USED_PHONES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted used phone IDs', e);
  }
  return new Set();
};

export const addDeletedUsedPhoneId = (id: string): void => {
  try {
    const set = getDeletedUsedPhoneIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_USED_PHONES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted used phone ID', e);
  }
};

export const getStoredUsedPhones = (): UsedPhonePurchase[] => {
  try {
    const saved = localStorage.getItem(scopedKey(USED_PHONES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedUsedPhoneIds();
        return parsed.filter((u: UsedPhonePurchase) => u && u.id && !deletedIds.has(u.id));
      }
    }
  } catch (e) {
    console.error('Failed to load used phones from localStorage', e);
  }
  return [];
};

export const saveStoredUsedPhones = (usedPhones: UsedPhonePurchase[]): void => {
  try {
    const deletedIds = getDeletedUsedPhoneIds();
    const clean = usedPhones.filter((u) => u && u.id && !deletedIds.has(u.id));
    persistMirroredDataset(scopedKey(USED_PHONES_KEY), clean);
  } catch (e) {
    console.error('Failed to save used phones to localStorage', e);
  }
};

// --------------------------------------------------------
// Daily Cash Closings (দৈনিক ক্যাশ ড্রয়ার ও সমাপনী হিসাব)
// --------------------------------------------------------
export const getDeletedCashClosingIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_CASH_CLOSINGS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted cash closing IDs', e);
  }
  return new Set();
};

export const addDeletedCashClosingId = (id: string): void => {
  try {
    const set = getDeletedCashClosingIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_CASH_CLOSINGS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted cash closing ID', e);
  }
};

export const getStoredCashClosings = (): DailyCashClosing[] => {
  try {
    const saved = localStorage.getItem(scopedKey(CASH_CLOSINGS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedCashClosingIds();
        return parsed.filter((c: DailyCashClosing) => c && c.id && !deletedIds.has(c.id));
      }
    }
  } catch (e) {
    console.error('Failed to load cash closings from localStorage', e);
  }
  return [];
};

export const saveStoredCashClosings = (closings: DailyCashClosing[]): void => {
  try {
    const deletedIds = getDeletedCashClosingIds();
    const clean = closings.filter((c) => c && c.id && !deletedIds.has(c.id));
    persistMirroredDataset(scopedKey(CASH_CLOSINGS_KEY), clean);
  } catch (e) {
    console.error('Failed to save cash closings to localStorage', e);
  }
};

// --------------------------------------------------------
// Consignments (কনসাইনমেন্ট ও আমানত পণ্য খাতা)
// --------------------------------------------------------
export const getDeletedConsignmentIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_CONSIGNMENTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return new Set(parsed);
      }
    }
  } catch (e) {
    console.error('Failed to load deleted consignment IDs', e);
  }
  return new Set();
};

export const addDeletedConsignmentId = (id: string): void => {
  try {
    const set = getDeletedConsignmentIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_CONSIGNMENTS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted consignment ID', e);
  }
};

export const getStoredConsignments = (): ConsignmentItem[] => {
  try {
    const saved = localStorage.getItem(scopedKey(CONSIGNMENTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedConsignmentIds();
        return parsed.filter((c: ConsignmentItem) => c && c.id && !deletedIds.has(c.id));
      }
    }
  } catch (e) {
    console.error('Failed to load consignments from localStorage', e);
  }
  return [];
};

export const saveStoredConsignments = (consignments: ConsignmentItem[]): void => {
  try {
    const deletedIds = getDeletedConsignmentIds();
    const clean = consignments.filter((c) => c && c.id && !deletedIds.has(c.id));
    persistMirroredDataset(scopedKey(CONSIGNMENTS_KEY), clean);
  } catch (e) {
    console.error('Failed to save consignments to localStorage', e);
  }
};

// --------------------------------------------------------
// Clear / Reset Helpers (Strictly Shop-Scoped)
// --------------------------------------------------------
export const clearDeletedIds = (): void => {
  try {
    localStorage.removeItem(scopedKey(DELETED_INVOICES_KEY));
    localStorage.removeItem(scopedKey(DELETED_INVENTORY_KEY));
    localStorage.removeItem(scopedKey(DELETED_EXPENSES_KEY));
    localStorage.removeItem(scopedKey(DELETED_TRANSFERS_KEY));
    localStorage.removeItem(scopedKey(DELETED_REPAIRS_KEY));
    localStorage.removeItem(scopedKey(DELETED_DUES_KEY));
    localStorage.removeItem(scopedKey(DELETED_PURCHASES_KEY));
    localStorage.removeItem(scopedKey(DELETED_USED_PHONES_KEY));
    localStorage.removeItem(scopedKey(DELETED_CONSIGNMENTS_KEY));
    localStorage.removeItem(scopedKey(DELETED_CASH_CLOSINGS_KEY));
    localStorage.removeItem(scopedKey(DELETED_CUSTOMER_ADVANCES_KEY));
    localStorage.removeItem(scopedKey(DELETED_OWNER_HANDOVER_PURCHASES_KEY));
    localStorage.removeItem(scopedKey(DELETED_OWNER_HANDOVERS_KEY));
    localStorage.removeItem(scopedKey(DELETED_CASH_BANK_ENTRIES_KEY));
    localStorage.removeItem(scopedKey(DELETED_BANK_ACCOUNTS_KEY));
    localStorage.removeItem(scopedKey(DELETED_FIELD_AGENTS_KEY));
    localStorage.removeItem(scopedKey(DELETED_AGENT_HANDOVERS_KEY));
    localStorage.removeItem(scopedKey(DELETED_GODOWNS_KEY));
    localStorage.removeItem(scopedKey(DELETED_STOCK_TRANSFERS_KEY));
    localStorage.removeItem(scopedKey(DELETED_PDC_CHEQUES_KEY));
    localStorage.removeItem(scopedKey(DELETED_SALE_ORDERS_KEY));
    localStorage.removeItem(scopedKey(DELETED_CREDIT_DEBIT_NOTES_KEY));
    localStorage.removeItem(scopedKey(DELETED_PARTY_PAYMENTS_KEY));
  } catch (e) {
    console.error('Failed to clear deleted IDs', e);
  }
};

export const removeDeletedId = (id: string): void => {
  try {
    const invSet = getDeletedInventoryIds();
    if (invSet.has(id)) {
      invSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_INVENTORY_KEY), JSON.stringify(Array.from(invSet)));
    }
    const invoSet = getDeletedInvoiceIds();
    if (invoSet.has(id)) {
      invoSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_INVOICES_KEY), JSON.stringify(Array.from(invoSet)));
    }
    const expSet = getDeletedExpenseIds();
    if (expSet.has(id)) {
      expSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_EXPENSES_KEY), JSON.stringify(Array.from(expSet)));
    }
    const trSet = getDeletedTransferIds();
    if (trSet.has(id)) {
      trSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_TRANSFERS_KEY), JSON.stringify(Array.from(trSet)));
    }
    const repSet = getDeletedRepairIds();
    if (repSet.has(id)) {
      repSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_REPAIRS_KEY), JSON.stringify(Array.from(repSet)));
    }
    const dueSet = getDeletedDueIds();
    if (dueSet.has(id)) {
      dueSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_DUES_KEY), JSON.stringify(Array.from(dueSet)));
    }
    const purSet = getDeletedPurchaseIds();
    if (purSet.has(id)) {
      purSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_PURCHASES_KEY), JSON.stringify(Array.from(purSet)));
    }
    const uphSet = getDeletedUsedPhoneIds();
    if (uphSet.has(id)) {
      uphSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_USED_PHONES_KEY), JSON.stringify(Array.from(uphSet)));
    }
    const ccSet = getDeletedCashClosingIds();
    if (ccSet.has(id)) {
      ccSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_CASH_CLOSINGS_KEY), JSON.stringify(Array.from(ccSet)));
    }
    const csgSet = getDeletedConsignmentIds();
    if (csgSet.has(id)) {
      csgSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_CONSIGNMENTS_KEY), JSON.stringify(Array.from(csgSet)));
    }
    const advSet = getDeletedCustomerAdvanceIds();
    if (advSet.has(id)) {
      advSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_CUSTOMER_ADVANCES_KEY), JSON.stringify(Array.from(advSet)));
    }
    const ohpSet = getDeletedOwnerHandoverPurchaseIds();
    if (ohpSet.has(id)) {
      ohpSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_OWNER_HANDOVER_PURCHASES_KEY), JSON.stringify(Array.from(ohpSet)));
    }
    const ohoSet = getDeletedOwnerHandoverIds();
    if (ohoSet.has(id)) {
      ohoSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_OWNER_HANDOVERS_KEY), JSON.stringify(Array.from(ohoSet)));
    }
    const cbSet = getDeletedCashBankEntryIds();
    if (cbSet.has(id)) {
      cbSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_CASH_BANK_ENTRIES_KEY), JSON.stringify(Array.from(cbSet)));
    }
    const faSet = getDeletedFieldAgentIds();
    if (faSet.has(id)) {
      faSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_FIELD_AGENTS_KEY), JSON.stringify(Array.from(faSet)));
    }
    const ahSet = getDeletedAgentHandoverIds();
    if (ahSet.has(id)) {
      ahSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_AGENT_HANDOVERS_KEY), JSON.stringify(Array.from(ahSet)));
    }
    const baSet = getDeletedBankAccountIds();
    if (baSet.has(id)) {
      baSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_BANK_ACCOUNTS_KEY), JSON.stringify(Array.from(baSet)));
    }
    const gdSet = getDeletedGodownIds();
    if (gdSet.has(id)) {
      gdSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_GODOWNS_KEY), JSON.stringify(Array.from(gdSet)));
    }
    const stfSet = getDeletedStockTransferIds();
    if (stfSet.has(id)) {
      stfSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_STOCK_TRANSFERS_KEY), JSON.stringify(Array.from(stfSet)));
    }
    const pdcSet = getDeletedPdcChequeIds();
    if (pdcSet.has(id)) {
      pdcSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_PDC_CHEQUES_KEY), JSON.stringify(Array.from(pdcSet)));
    }
    const soSet = getDeletedSaleOrderIds();
    if (soSet.has(id)) {
      soSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_SALE_ORDERS_KEY), JSON.stringify(Array.from(soSet)));
    }
    const cdnSet = getDeletedCreditDebitNoteIds();
    if (cdnSet.has(id)) {
      cdnSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_CREDIT_DEBIT_NOTES_KEY), JSON.stringify(Array.from(cdnSet)));
    }
    const ppSet = getDeletedPartyPaymentIds();
    if (ppSet.has(id)) {
      ppSet.delete(id);
      localStorage.setItem(scopedKey(DELETED_PARTY_PAYMENTS_KEY), JSON.stringify(Array.from(ppSet)));
    }
  } catch (e) {
    console.error('Failed to remove deleted ID', e);
  }
};

export const resetToInitialData = (): {
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
} => {
  localStorage.removeItem(scopedKey(INVENTORY_KEY));
  localStorage.removeItem(scopedKey(INVOICES_KEY));
  clearDeletedIds();
  const currentSettings = getStoredSettings();
  return {
    inventory: [],
    invoices: [],
    settings: currentSettings,
  };
};

// --------------------------------------------------------
// Registered Customers & Parties Storage (Shop-Scoped)
// --------------------------------------------------------
const CUSTOMERS_KEY = 'bulbul_pos_registered_customers_v1';
const PARTIES_KEY = 'bulbul_pos_registered_parties_v1';
const DELETED_CUSTOMERS_KEY = 'bulbul_pos_deleted_customers_v1';
const DELETED_PARTIES_KEY = 'bulbul_pos_deleted_parties_v1';

export const getDeletedCustomerIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_CUSTOMERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted customer IDs', e);
  }
  return new Set();
};

export const addDeletedCustomerId = (id: string): void => {
  try {
    const set = getDeletedCustomerIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_CUSTOMERS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted customer ID', e);
  }
};

export const getDeletedPartyIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_PARTIES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted party IDs', e);
  }
  return new Set();
};

export const addDeletedPartyId = (id: string): void => {
  try {
    const set = getDeletedPartyIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_PARTIES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted party ID', e);
  }
};

export const getStoredCustomers = (): CustomerRecord[] => {
  try {
    const deletedIds = getDeletedCustomerIds();
    const customCust = localStorage.getItem(scopedKey('pos_custom_customers'));
    let importedCustomers: CustomerRecord[] = [];
    if (customCust) {
      try {
        const parsed = JSON.parse(customCust);
        if (Array.isArray(parsed)) {
          importedCustomers = parsed.map((c: any, idx: number) => ({
            id: c.id || `cust-legacy-${idx + 1}`,
            name: c.name || '',
            phone: c.phone || '',
            email: c.email || '',
            address: c.address || '',
            cprOrCr: c.cpr || '',
            notes: c.notes || '',
            customerType: 'Retail' as const,
            createdAt: new Date().toISOString(),
          }));
        }
      } catch {}
    }

    const saved = localStorage.getItem(scopedKey(CUSTOMERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const map = new Map<string, CustomerRecord>();
        importedCustomers.forEach((c) => {
          if (!deletedIds.has(c.id)) {
            const key = getCustomerMergeKey(c.name, c.phone) || c.id;
            map.set(key, c);
          }
        });
        parsed.forEach((c: CustomerRecord) => {
          if (c && c.id && !deletedIds.has(c.id)) {
            const key = getCustomerMergeKey(c.name, c.phone) || c.id;
            map.set(key, c);
          }
        });
        return Array.from(map.values());
      }
    }
    return importedCustomers.filter((c) => !deletedIds.has(c.id));
  } catch (e) {
    console.error('Failed to parse customers from localStorage', e);
  }
  return [];
};

export const saveStoredCustomers = (customers: CustomerRecord[]): void => {
  try {
    const deletedIds = getDeletedCustomerIds();
    const clean = customers.filter((c) => c && c.id && !deletedIds.has(c.id));
    persistMirroredDataset(scopedKey(CUSTOMERS_KEY), clean);
    localStorage.setItem(
      scopedKey('pos_custom_customers'),
      JSON.stringify(
        clean.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          cpr: c.cprOrCr,
          email: c.email,
          address: c.address,
          notes: c.notes,
        }))
      )
    );
  } catch (e) {
    console.error('Failed to save customers to localStorage', e);
  }
};

export const getStoredParties = (): PartySupplierRecord[] => {
  try {
    const deletedIds = getDeletedPartyIds();
    const customSup = localStorage.getItem(scopedKey('pos_custom_suppliers'));
    let importedSuppliers: PartySupplierRecord[] = [];
    if (customSup) {
      try {
        const parsed = JSON.parse(customSup);
        if (Array.isArray(parsed)) {
          importedSuppliers = parsed.map((s: any, idx: number) => ({
            id: s.id || `sup-legacy-${idx + 1}`,
            name: s.name || '',
            phone: s.phone || '',
            vatTrn: s.vatTrn || '',
            address: s.address || '',
            notes: s.notes || '',
            createdAt: new Date().toISOString(),
          }));
        }
      } catch {}
    }

    const saved = localStorage.getItem(scopedKey(PARTIES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const map = new Map<string, PartySupplierRecord>();
        importedSuppliers.forEach((s) => {
          if (!deletedIds.has(s.id)) map.set(s.name.toLowerCase().trim(), s);
        });
        parsed.forEach((s: PartySupplierRecord) => {
          if (s && s.id && !deletedIds.has(s.id)) map.set(s.name.toLowerCase().trim(), s);
        });
        return Array.from(map.values());
      }
    }
    return importedSuppliers.filter((s) => !deletedIds.has(s.id));
  } catch (e) {
    console.error('Failed to parse parties from localStorage', e);
  }
  return [];
};

export const saveStoredParties = (parties: PartySupplierRecord[]): void => {
  try {
    const deletedIds = getDeletedPartyIds();
    const clean = parties.filter((p) => p && p.id && !deletedIds.has(p.id));
    persistMirroredDataset(scopedKey(PARTIES_KEY), clean);
    localStorage.setItem(
      scopedKey('pos_custom_suppliers'),
      JSON.stringify(
        clean.map((p) => ({
          id: p.id,
          name: p.name,
          phone: p.phone,
          vatTrn: p.vatTrn,
          address: p.address,
          notes: p.notes,
        }))
      )
    );
  } catch (e) {
    console.error('Failed to save parties to localStorage', e);
  }
};

// --------------------------------------------------------
// Customer Advances Storage & History (Tombstone Protected)
// --------------------------------------------------------
export const getDeletedCustomerAdvanceIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_CUSTOMER_ADVANCES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted customer advance IDs', e);
  }
  return new Set();
};

export const addDeletedCustomerAdvanceId = (id: string): void => {
  try {
    const set = getDeletedCustomerAdvanceIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_CUSTOMER_ADVANCES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted customer advance ID', e);
  }
};

export const getStoredCustomerAdvances = (): CustomerAdvanceRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(CUSTOMER_ADVANCES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedCustomerAdvanceIds();
        return parsed.filter((a: CustomerAdvanceRecord) => a && a.id && !deletedIds.has(a.id));
      }
    }
  } catch (e) {
    console.error('Failed to parse customer advances from localStorage', e);
  }
  return [];
};

export const saveStoredCustomerAdvances = (advances: CustomerAdvanceRecord[]): void => {
  try {
    const deletedIds = getDeletedCustomerAdvanceIds();
    const clean = advances.filter((a) => a && a.id && !deletedIds.has(a.id));
    persistMirroredDataset(scopedKey(CUSTOMER_ADVANCES_KEY), clean);
  } catch (e) {
    console.error('Failed to save customer advances to localStorage', e);
  }
};

// --------------------------------------------------------
// Owner Handover Purchases Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedOwnerHandoverPurchaseIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_OWNER_HANDOVER_PURCHASES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted owner handover purchase IDs', e);
  }
  return new Set();
};

export const addDeletedOwnerHandoverPurchaseId = (id: string): void => {
  try {
    const set = getDeletedOwnerHandoverPurchaseIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_OWNER_HANDOVER_PURCHASES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted owner handover purchase ID', e);
  }
};

export const getStoredOwnerHandoverPurchases = (): OwnerHandoverPurchase[] => {
  try {
    const saved = localStorage.getItem(scopedKey(OWNER_HANDOVER_PURCHASES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedOwnerHandoverPurchaseIds();
        return parsed.filter((p: OwnerHandoverPurchase) => p && p.id && !deletedIds.has(p.id));
      }
    }
  } catch (e) {
    console.error('Failed to load owner handover purchases from localStorage', e);
  }
  return [];
};

export const saveStoredOwnerHandoverPurchases = (items: OwnerHandoverPurchase[]): void => {
  try {
    if (Array.isArray(items)) {
      const deletedIds = getDeletedOwnerHandoverPurchaseIds();
      const clean = items.filter((p) => p && p.id && !deletedIds.has(p.id));
      persistMirroredDataset(scopedKey(OWNER_HANDOVER_PURCHASES_KEY), clean);
    }
  } catch (e) {
    console.error('Failed to save owner handover purchases to localStorage', e);
  }
};

// --------------------------------------------------------
// Owner Handover Settlements Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedOwnerHandoverIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_OWNER_HANDOVERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted owner handover IDs', e);
  }
  return new Set();
};

export const addDeletedOwnerHandoverId = (id: string): void => {
  try {
    const set = getDeletedOwnerHandoverIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_OWNER_HANDOVERS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted owner handover ID', e);
  }
};

export const getStoredOwnerHandovers = (): OwnerHandoverRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(OWNER_HANDOVERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedOwnerHandoverIds();
        return parsed.filter((h: OwnerHandoverRecord) => h && h.id && !deletedIds.has(h.id));
      }
    }
  } catch (e) {
    console.error('Failed to load owner handovers from localStorage', e);
  }
  return [];
};

export const saveStoredOwnerHandovers = (items: OwnerHandoverRecord[]): void => {
  try {
    if (Array.isArray(items)) {
      const deletedIds = getDeletedOwnerHandoverIds();
      const clean = items.filter((h) => h && h.id && !deletedIds.has(h.id));
      persistMirroredDataset(scopedKey(OWNER_HANDOVERS_KEY), clean);
    }
  } catch (e) {
    console.error('Failed to save owner handovers to localStorage', e);
  }
};

// --------------------------------------------------------
// Shop Cash & Bank Ledger Entries Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedCashBankEntryIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_CASH_BANK_ENTRIES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted cash bank entry IDs', e);
  }
  return new Set();
};

export const addDeletedCashBankEntryId = (id: string): void => {
  try {
    const set = getDeletedCashBankEntryIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_CASH_BANK_ENTRIES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted cash bank entry ID', e);
  }
};

export const getStoredCashBankEntries = (): CashBankEntry[] => {
  try {
    const saved = localStorage.getItem(scopedKey(CASH_BANK_ENTRIES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedCashBankEntryIds();
        return parsed.filter((e: CashBankEntry) => e && e.id && !deletedIds.has(e.id));
      }
    }
  } catch (err) {
    console.error('Failed to load cash bank entries from localStorage', err);
  }
  return [];
};

export const saveStoredCashBankEntries = (entries: CashBankEntry[]): void => {
  try {
    if (Array.isArray(entries)) {
      const deletedIds = getDeletedCashBankEntryIds();
      const clean = entries.filter((e) => e && e.id && !deletedIds.has(e.id));
      persistMirroredDataset(scopedKey(CASH_BANK_ENTRIES_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save cash bank entries to localStorage', err);
  }
};

// --------------------------------------------------------
// Field Sale Agents Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedFieldAgentIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_FIELD_AGENTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted field agent IDs', e);
  }
  return new Set();
};

export const addDeletedFieldAgentId = (id: string): void => {
  try {
    const set = getDeletedFieldAgentIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_FIELD_AGENTS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted field agent ID', e);
  }
};

export const getStoredFieldAgents = (): FieldAgent[] => {
  try {
    const saved = localStorage.getItem(scopedKey(FIELD_AGENTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedFieldAgentIds();
        return parsed.filter((a: FieldAgent) => a && a.id && !deletedIds.has(a.id));
      }
    }
  } catch (err) {
    console.error('Failed to load field agents from localStorage', err);
  }
  return [];
};

export const saveStoredFieldAgents = (agents: FieldAgent[]): void => {
  try {
    if (Array.isArray(agents)) {
      const deletedIds = getDeletedFieldAgentIds();
      const clean = agents.filter((a) => a && a.id && !deletedIds.has(a.id));
      persistMirroredDataset(scopedKey(FIELD_AGENTS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save field agents to localStorage', err);
  }
};

// --------------------------------------------------------
// Bank Accounts Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedBankAccountIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_BANK_ACCOUNTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted bank account IDs', e);
  }
  return new Set();
};

export const addDeletedBankAccountId = (id: string): void => {
  try {
    const set = getDeletedBankAccountIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_BANK_ACCOUNTS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted bank account ID', e);
  }
};

export const getStoredBankAccounts = (): BankAccount[] => {
  try {
    const saved = localStorage.getItem(scopedKey(BANK_ACCOUNTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedBankAccountIds();
        return parsed.filter((b: BankAccount) => b && b.id && !deletedIds.has(b.id));
      }
    }
  } catch (err) {
    console.error('Failed to load bank accounts from localStorage', err);
  }
  return [];
};

export const saveStoredBankAccounts = (accounts: BankAccount[]): void => {
  try {
    if (Array.isArray(accounts)) {
      const deletedIds = getDeletedBankAccountIds();
      const clean = accounts.filter((b) => b && b.id && !deletedIds.has(b.id));
      persistMirroredDataset(scopedKey(BANK_ACCOUNTS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save bank accounts to localStorage', err);
  }
};

// --------------------------------------------------------
// Agent Hand Cash Handover Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedAgentHandoverIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_AGENT_HANDOVERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted agent handover IDs', e);
  }
  return new Set();
};

export const addDeletedAgentHandoverId = (id: string): void => {
  try {
    const set = getDeletedAgentHandoverIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_AGENT_HANDOVERS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted agent handover ID', e);
  }
};

export const getStoredAgentHandovers = (): AgentHandoverRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(AGENT_HANDOVERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedAgentHandoverIds();
        return parsed.filter((h: AgentHandoverRecord) => h && h.id && !deletedIds.has(h.id));
      }
    }
  } catch (err) {
    console.error('Failed to load agent handovers from localStorage', err);
  }
  return [];
};

export const saveStoredAgentHandovers = (handovers: AgentHandoverRecord[]): void => {
  try {
    if (Array.isArray(handovers)) {
      const deletedIds = getDeletedAgentHandoverIds();
      const clean = handovers.filter((h) => h && h.id && !deletedIds.has(h.id));
      persistMirroredDataset(scopedKey(AGENT_HANDOVERS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save agent handovers to localStorage', err);
  }
};

// --------------------------------------------------------
// Multi-Godown Locations Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedGodownIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_GODOWNS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted godown IDs', e);
  }
  return new Set();
};

export const addDeletedGodownId = (id: string): void => {
  try {
    const set = getDeletedGodownIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_GODOWNS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted godown ID', e);
  }
};

export const getStoredGodowns = (): Godown[] => {
  try {
    const saved = localStorage.getItem(scopedKey(GODOWNS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedGodownIds();
        return parsed.filter((g: Godown) => g && g.id && !deletedIds.has(g.id));
      }
    }
  } catch (err) {
    console.error('Failed to load godowns from localStorage', err);
  }
  return [];
};

export const saveStoredGodowns = (godowns: Godown[]): void => {
  try {
    if (Array.isArray(godowns)) {
      const deletedIds = getDeletedGodownIds();
      let modified = false;
      for (const g of godowns) {
        if (g && g.id && deletedIds.has(g.id)) {
          deletedIds.delete(g.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_GODOWNS_KEY), JSON.stringify(Array.from(deletedIds)));
      }
      const clean = godowns.filter((g) => g && g.id);
      persistMirroredDataset(scopedKey(GODOWNS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save godowns to localStorage', err);
  }
};

// --------------------------------------------------------
// Godown Stock Transfer History Storage & Tombstone Handling
// --------------------------------------------------------
export const getDeletedStockTransferIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_STOCK_TRANSFERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted stock transfer IDs', e);
  }
  return new Set();
};

export const addDeletedStockTransferId = (id: string): void => {
  try {
    const set = getDeletedStockTransferIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_STOCK_TRANSFERS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted stock transfer ID', e);
  }
};

export const getStoredStockTransfers = (): StockTransferRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(STOCK_TRANSFERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedStockTransferIds();
        return parsed.filter((t: StockTransferRecord) => t && t.id && !deletedIds.has(t.id));
      }
    }
  } catch (err) {
    console.error('Failed to load stock transfers from localStorage', err);
  }
  return [];
};

export const saveStoredStockTransfers = (transfers: StockTransferRecord[]): void => {
  try {
    if (Array.isArray(transfers)) {
      const deletedIds = getDeletedStockTransferIds();
      let modified = false;
      for (const t of transfers) {
        if (t && t.id && deletedIds.has(t.id)) {
          deletedIds.delete(t.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_STOCK_TRANSFERS_KEY), JSON.stringify(Array.from(deletedIds)));
      }
      const clean = transfers.filter((t) => t && t.id);
      persistMirroredDataset(scopedKey(STOCK_TRANSFERS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save stock transfers to localStorage', err);
  }
};

// --------------------------------------------------------
// Post-Dated Cheques (PDC) Register Storage & Tombstones
// --------------------------------------------------------
export const getDeletedPdcChequeIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_PDC_CHEQUES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted PDC cheque IDs', e);
  }
  return new Set();
};

export const addDeletedPdcChequeId = (id: string): void => {
  try {
    const set = getDeletedPdcChequeIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_PDC_CHEQUES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted PDC cheque ID', e);
  }
};

export const getStoredPdcCheques = (): PdcChequeRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(PDC_CHEQUES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedPdcChequeIds();
        return parsed.filter((c: PdcChequeRecord) => c && c.id && !deletedIds.has(c.id));
      }
    }
  } catch (err) {
    console.error('Failed to load PDC cheques from localStorage', err);
  }
  return [];
};

export const saveStoredPdcCheques = (cheques: PdcChequeRecord[]): void => {
  try {
    if (Array.isArray(cheques)) {
      const deletedIds = getDeletedPdcChequeIds();
      let modified = false;
      for (const c of cheques) {
        if (c && c.id && deletedIds.has(c.id)) {
          deletedIds.delete(c.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_PDC_CHEQUES_KEY), JSON.stringify(Array.from(deletedIds)));
      }
      const clean = cheques.filter((c) => c && c.id);
      persistMirroredDataset(scopedKey(PDC_CHEQUES_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save PDC cheques to localStorage', err);
  }
};

// --------------------------------------------------------
// Sale Orders Storage & Tombstones
// --------------------------------------------------------
export const getDeletedSaleOrderIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_SALE_ORDERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted sale order IDs', e);
  }
  return new Set();
};

export const addDeletedSaleOrderId = (id: string): void => {
  try {
    const set = getDeletedSaleOrderIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_SALE_ORDERS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted sale order ID', e);
  }
};

export const getStoredSaleOrders = (): SaleOrder[] => {
  try {
    const saved = localStorage.getItem(scopedKey(SALE_ORDERS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedSaleOrderIds();
        return parsed.filter((o: SaleOrder) => o && o.id && !deletedIds.has(o.id));
      }
    }
  } catch (err) {
    console.error('Failed to load sale orders from localStorage', err);
  }
  return [];
};

export const saveStoredSaleOrders = (orders: SaleOrder[]): void => {
  try {
    if (Array.isArray(orders)) {
      const deletedIds = getDeletedSaleOrderIds();
      let modified = false;
      for (const o of orders) {
        if (o && o.id && deletedIds.has(o.id)) {
          deletedIds.delete(o.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_SALE_ORDERS_KEY), JSON.stringify(Array.from(deletedIds)));
      }
      const clean = orders.filter((o) => o && o.id);
      persistMirroredDataset(scopedKey(SALE_ORDERS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save sale orders to localStorage', err);
  }
};

// --------------------------------------------------------
// Credit & Debit Notes Storage & Tombstones
// --------------------------------------------------------
export const getDeletedCreditDebitNoteIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_CREDIT_DEBIT_NOTES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted credit/debit note IDs', e);
  }
  return new Set();
};

export const addDeletedCreditDebitNoteId = (id: string): void => {
  try {
    const set = getDeletedCreditDebitNoteIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_CREDIT_DEBIT_NOTES_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted credit/debit note ID', e);
  }
};

export const getStoredCreditDebitNotes = (): CreditDebitNote[] => {
  try {
    const saved = localStorage.getItem(scopedKey(CREDIT_DEBIT_NOTES_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedCreditDebitNoteIds();
        return parsed.filter((n: CreditDebitNote) => n && n.id && !deletedIds.has(n.id));
      }
    }
  } catch (err) {
    console.error('Failed to load credit/debit notes from localStorage', err);
  }
  return [];
};

export const saveStoredCreditDebitNotes = (notes: CreditDebitNote[]): void => {
  try {
    if (Array.isArray(notes)) {
      const deletedIds = getDeletedCreditDebitNoteIds();
      let modified = false;
      for (const n of notes) {
        if (n && n.id && deletedIds.has(n.id)) {
          deletedIds.delete(n.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_CREDIT_DEBIT_NOTES_KEY), JSON.stringify(Array.from(deletedIds)));
      }
      const clean = notes.filter((n) => n && n.id);
      persistMirroredDataset(scopedKey(CREDIT_DEBIT_NOTES_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save credit/debit notes to localStorage', err);
  }
};

// --------------------------------------------------------
// Payment In & Payment Out Storage & Tombstones
// --------------------------------------------------------
export const getDeletedPartyPaymentIds = (): Set<string> => {
  try {
    const saved = localStorage.getItem(scopedKey(DELETED_PARTY_PAYMENTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return new Set(parsed);
    }
  } catch (e) {
    console.error('Failed to load deleted party payment IDs', e);
  }
  return new Set();
};

export const addDeletedPartyPaymentId = (id: string): void => {
  try {
    const set = getDeletedPartyPaymentIds();
    set.add(id);
    localStorage.setItem(scopedKey(DELETED_PARTY_PAYMENTS_KEY), JSON.stringify(Array.from(set)));
  } catch (e) {
    console.error('Failed to record deleted party payment ID', e);
  }
};

export const getStoredPartyPayments = (): PartyPaymentRecord[] => {
  try {
    const saved = localStorage.getItem(scopedKey(PARTY_PAYMENTS_KEY));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const deletedIds = getDeletedPartyPaymentIds();
        return parsed.filter((p: PartyPaymentRecord) => p && p.id && !deletedIds.has(p.id));
      }
    }
  } catch (err) {
    console.error('Failed to load party payments from localStorage', err);
  }
  return [];
};

export const saveStoredPartyPayments = (payments: PartyPaymentRecord[]): void => {
  try {
    if (Array.isArray(payments)) {
      const deletedIds = getDeletedPartyPaymentIds();
      let modified = false;
      for (const p of payments) {
        if (p && p.id && deletedIds.has(p.id)) {
          deletedIds.delete(p.id);
          modified = true;
        }
      }
      if (modified) {
        localStorage.setItem(scopedKey(DELETED_PARTY_PAYMENTS_KEY), JSON.stringify(Array.from(deletedIds)));
      }
      const clean = payments.filter((p) => p && p.id);
      persistMirroredDataset(scopedKey(PARTY_PAYMENTS_KEY), clean);
    }
  } catch (err) {
    console.error('Failed to save party payments to localStorage', err);
  }
};

// --------------------------------------------------------
// IndexedDB Full Hydration Helpers (Global & Per-Shop)
// --------------------------------------------------------
function mergeArraysFromLsAndIdb<T extends { id: string }>(
  lsItems: T[],
  idbItems: T[] | null,
  deletedIds?: Set<string>,
  storageKey?: string
): T[] {
  const safeIdb = Array.isArray(idbItems) ? idbItems : [];
  const merged = dedupeById<T>([...safeIdb, ...lsItems]).filter(
    (item) => item && item.id && (!deletedIds || !deletedIds.has(item.id))
  );
  if (storageKey && (!idbItems || merged.length > safeIdb.length)) {
    void idbPutDataset(storageKey, merged);
  }
  return merged;
}

export async function hydrateGlobalDataFromIndexedDb(): Promise<{
  shops: ShopTenant[];
  appUsers: AppUserAccount[];
}> {
  const [idbShops, idbUsers] = await Promise.all([
    idbGetDataset<ShopTenant[]>(SHOP_TENANTS_KEY),
    idbGetDataset<AppUserAccount[]>(APP_USERS_KEY),
  ]);

  const deletedShops = getDeletedShopTenantIds();
  const lsShops = getStoredShopTenants();
  let shops = mergeArraysFromLsAndIdb(lsShops, idbShops, deletedShops, SHOP_TENANTS_KEY).map(
    normalizeShop1TenantEmail
  );
  if (!shops.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)) {
    shops = [getDefaultMainShopTenant(), ...shops];
  }
  shops.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));

  const deletedUsers = getDeletedAppUserIds();
  const lsUsers = getStoredAppUsers();
  const appUsers = mergeArraysFromLsAndIdb(lsUsers, idbUsers, deletedUsers, APP_USERS_KEY).map(
    normalizeLegacyShop1AppUser
  );

  return { shops, appUsers };
}

export interface HydratedShopDatasets {
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
  expenses: ShopExpense[];
  balanceTransfers: BalanceTransferRecord[];
  balancePools: BalanceTransferPools;
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  cashClosings: DailyCashClosing[];
  consignments: ConsignmentItem[];
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  cashBankEntries: CashBankEntry[];
  bankAccounts: BankAccount[];
  fieldAgents: FieldAgent[];
  agentHandovers: AgentHandoverRecord[];
  godowns: Godown[];
  stockTransfers: StockTransferRecord[];
  pdcCheques: PdcChequeRecord[];
  saleOrders: SaleOrder[];
  creditDebitNotes: CreditDebitNote[];
  partyPayments: PartyPaymentRecord[];
}

export async function hydrateShopDataFromIndexedDb(
  shopId: string
): Promise<HydratedShopDatasets> {
  const prevShopId = _activeShopId;
  _activeShopId = (shopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const k = (base: string) => scopedKey(base, _activeShopId);

  try {
    const [
      idbInv,
      idbInvoices,
      idbSettings,
      idbExpenses,
      idbTransfers,
      idbPools,
      idbRepairs,
      idbDues,
      idbPurchases,
      idbUsedPhones,
      idbCashClosings,
      idbConsignments,
      idbCustomers,
      idbParties,
      idbAdvances,
      idbHandoverPurchases,
      idbHandovers,
      idbCashBank,
      idbBankAccounts,
      idbFieldAgents,
      idbAgentHandovers,
      idbGodowns,
      idbStockTransfers,
      idbPdcCheques,
      idbSaleOrders,
      idbCreditDebitNotes,
      idbPartyPayments,
    ] = await Promise.all([
      idbGetDataset<InventoryItem[]>(k(INVENTORY_KEY)),
      idbGetDataset<Invoice[]>(k(INVOICES_KEY)),
      idbGetDataset<ShopSettings>(k(SETTINGS_KEY)),
      idbGetDataset<ShopExpense[]>(k(EXPENSES_KEY)),
      idbGetDataset<BalanceTransferRecord[]>(k(BALANCE_TRANSFERS_KEY)),
      idbGetDataset<BalanceTransferPools>(k(BALANCE_POOLS_KEY)),
      idbGetDataset<RepairJob[]>(k(REPAIRS_KEY)),
      idbGetDataset<CustomerDueRecord[]>(k(DUES_KEY)),
      idbGetDataset<PurchaseRecord[]>(k(PURCHASES_KEY)),
      idbGetDataset<UsedPhonePurchase[]>(k(USED_PHONES_KEY)),
      idbGetDataset<DailyCashClosing[]>(k(CASH_CLOSINGS_KEY)),
      idbGetDataset<ConsignmentItem[]>(k(CONSIGNMENTS_KEY)),
      idbGetDataset<CustomerRecord[]>(k(CUSTOMERS_KEY)),
      idbGetDataset<PartySupplierRecord[]>(k(PARTIES_KEY)),
      idbGetDataset<CustomerAdvanceRecord[]>(k(CUSTOMER_ADVANCES_KEY)),
      idbGetDataset<OwnerHandoverPurchase[]>(k(OWNER_HANDOVER_PURCHASES_KEY)),
      idbGetDataset<OwnerHandoverRecord[]>(k(OWNER_HANDOVERS_KEY)),
      idbGetDataset<CashBankEntry[]>(k(CASH_BANK_ENTRIES_KEY)),
      idbGetDataset<BankAccount[]>(k(BANK_ACCOUNTS_KEY)),
      idbGetDataset<FieldAgent[]>(k(FIELD_AGENTS_KEY)),
      idbGetDataset<AgentHandoverRecord[]>(k(AGENT_HANDOVERS_KEY)),
      idbGetDataset<Godown[]>(k(GODOWNS_KEY)),
      idbGetDataset<StockTransferRecord[]>(k(STOCK_TRANSFERS_KEY)),
      idbGetDataset<PdcChequeRecord[]>(k(PDC_CHEQUES_KEY)),
      idbGetDataset<SaleOrder[]>(k(SALE_ORDERS_KEY)),
      idbGetDataset<CreditDebitNote[]>(k(CREDIT_DEBIT_NOTES_KEY)),
      idbGetDataset<PartyPaymentRecord[]>(k(PARTY_PAYMENTS_KEY)),
    ]);

    const lsSettings = getStoredSettings();
    const lsUpdated = lsSettings?.updatedAt ? new Date(lsSettings.updatedAt).getTime() : 0;
    const idbUpdated = idbSettings?.updatedAt ? new Date(idbSettings.updatedAt).getTime() : 0;
    const settings = idbSettings && idbUpdated >= lsUpdated ? { ...lsSettings, ...idbSettings } : lsSettings;
    if (!idbSettings || lsUpdated > idbUpdated) {
      void idbPutDataset(k(SETTINGS_KEY), settings);
    }

    const lsPools = getStoredBalancePools();
    const lsPoolTs = lsPools?.updatedAt ? new Date(lsPools.updatedAt).getTime() : 0;
    const idbPoolTs = idbPools?.updatedAt ? new Date(idbPools.updatedAt).getTime() : 0;
    const balancePools = idbPools && idbPoolTs >= lsPoolTs ? { ...lsPools, ...idbPools } : lsPools;
    if (!idbPools || lsPoolTs > idbPoolTs) {
      void idbPutDataset(k(BALANCE_POOLS_KEY), balancePools);
    }

    const invoices = mergeArraysFromLsAndIdb(getStoredInvoices(), idbInvoices, getDeletedInvoiceIds(), k(INVOICES_KEY));
    invoices.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const inventory = mergeArraysFromLsAndIdb(getStoredInventory(), idbInv, getDeletedInventoryIds(), k(INVENTORY_KEY))
      .filter((it) => !LEGACY_MOCK_PROD_IDS.includes(it.id));

    return {
      inventory,
      invoices,
      settings,
      expenses: mergeArraysFromLsAndIdb(getStoredExpenses(), idbExpenses, getDeletedExpenseIds(), k(EXPENSES_KEY)),
      balanceTransfers: mergeArraysFromLsAndIdb(getStoredBalanceTransfers(), idbTransfers, getDeletedTransferIds(), k(BALANCE_TRANSFERS_KEY)),
      balancePools,
      repairs: mergeArraysFromLsAndIdb(getStoredRepairs(), idbRepairs, getDeletedRepairIds(), k(REPAIRS_KEY)),
      customerDues: mergeArraysFromLsAndIdb(getStoredCustomerDues(), idbDues, getDeletedDueIds(), k(DUES_KEY)),
      purchases: mergeArraysFromLsAndIdb(getStoredPurchases(), idbPurchases, getDeletedPurchaseIds(), k(PURCHASES_KEY)),
      usedPhones: mergeArraysFromLsAndIdb(getStoredUsedPhones(), idbUsedPhones, getDeletedUsedPhoneIds(), k(USED_PHONES_KEY)),
      cashClosings: mergeArraysFromLsAndIdb(getStoredCashClosings(), idbCashClosings, getDeletedCashClosingIds(), k(CASH_CLOSINGS_KEY)),
      consignments: mergeArraysFromLsAndIdb(getStoredConsignments(), idbConsignments, getDeletedConsignmentIds(), k(CONSIGNMENTS_KEY)),
      customers: mergeArraysFromLsAndIdb(getStoredCustomers(), idbCustomers, getDeletedCustomerIds(), k(CUSTOMERS_KEY)),
      parties: mergeArraysFromLsAndIdb(getStoredParties(), idbParties, getDeletedPartyIds(), k(PARTIES_KEY)),
      customerAdvances: mergeArraysFromLsAndIdb(getStoredCustomerAdvances(), idbAdvances, getDeletedCustomerAdvanceIds(), k(CUSTOMER_ADVANCES_KEY)),
      ownerHandoverPurchases: mergeArraysFromLsAndIdb(getStoredOwnerHandoverPurchases(), idbHandoverPurchases, getDeletedOwnerHandoverPurchaseIds(), k(OWNER_HANDOVER_PURCHASES_KEY)),
      ownerHandovers: mergeArraysFromLsAndIdb(getStoredOwnerHandovers(), idbHandovers, getDeletedOwnerHandoverIds(), k(OWNER_HANDOVERS_KEY)),
      cashBankEntries: mergeArraysFromLsAndIdb(getStoredCashBankEntries(), idbCashBank, getDeletedCashBankEntryIds(), k(CASH_BANK_ENTRIES_KEY)),
      bankAccounts: mergeArraysFromLsAndIdb(getStoredBankAccounts(), idbBankAccounts, getDeletedBankAccountIds(), k(BANK_ACCOUNTS_KEY)),
      fieldAgents: mergeArraysFromLsAndIdb(getStoredFieldAgents(), idbFieldAgents, getDeletedFieldAgentIds(), k(FIELD_AGENTS_KEY)),
      agentHandovers: mergeArraysFromLsAndIdb(getStoredAgentHandovers(), idbAgentHandovers, getDeletedAgentHandoverIds(), k(AGENT_HANDOVERS_KEY)),
      godowns: mergeArraysFromLsAndIdb(getStoredGodowns(), idbGodowns, getDeletedGodownIds(), k(GODOWNS_KEY)),
      stockTransfers: mergeArraysFromLsAndIdb(getStoredStockTransfers(), idbStockTransfers, getDeletedStockTransferIds(), k(STOCK_TRANSFERS_KEY)),
      pdcCheques: mergeArraysFromLsAndIdb(getStoredPdcCheques(), idbPdcCheques, getDeletedPdcChequeIds(), k(PDC_CHEQUES_KEY)),
      saleOrders: mergeArraysFromLsAndIdb(getStoredSaleOrders(), idbSaleOrders, getDeletedSaleOrderIds(), k(SALE_ORDERS_KEY)),
      creditDebitNotes: mergeArraysFromLsAndIdb(getStoredCreditDebitNotes(), idbCreditDebitNotes, getDeletedCreditDebitNoteIds(), k(CREDIT_DEBIT_NOTES_KEY)),
      partyPayments: mergeArraysFromLsAndIdb(getStoredPartyPayments(), idbPartyPayments, getDeletedPartyPaymentIds(), k(PARTY_PAYMENTS_KEY)),
    };
  } finally {
    _activeShopId = prevShopId;
  }
}

export function patchShopTenantSettingsInStorage(tenant: ShopTenant): ShopSettings {
  const prevShopId = _activeShopId;
  _activeShopId = (tenant.id || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  try {
    const existing = getStoredSettings();
    const resolvedCountry =
      tenant.country === 'BD' || tenant.country === 'BH'
        ? tenant.country
        : existing.country || ((tenant.currency || existing.currency || '').trim().toUpperCase() === 'BDT' ? 'BD' : 'BH');
    const patched: ShopSettings = {
      ...existing,
      shopName: tenant.shopName || existing.shopName,
      country: resolvedCountry,
      phone: tenant.phone ?? existing.phone,
      address: tenant.address ?? existing.address,
      crNumber: tenant.crNumber ?? existing.crNumber,
      tinNumber: tenant.tinNumber !== undefined ? tenant.tinNumber : existing.tinNumber,
      vatAccountNumber:
        tenant.vatAccountNumber !== undefined && tenant.vatAccountNumber !== ''
          ? tenant.vatAccountNumber
          : tenant.vatAccountNumber === '' && existing.vatAccountNumber
          ? existing.vatAccountNumber
          : tenant.vatAccountNumber ?? existing.vatAccountNumber,
      currency: tenant.currency || existing.currency,
      email: tenant.ownerEmail || existing.email,
      updatedAt: new Date().toISOString(),
    };
    saveStoredSettings(patched);
    return patched;
  } finally {
    _activeShopId = prevShopId;
  }
}
