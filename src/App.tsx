import React, { useState, useEffect, useRef } from 'react';
import {
  AppTab,
  BalanceTransferPools,
  BalanceTransferRecord,
  InventoryItem,
  InventoryAdjustmentLog,
  Invoice,
  InvoiceReturnCancelRefundPayload,
  PaymentMethod,
  ReturnedInvoiceItem,
  SaleItem,
  ShopExpense,
  ShopSettings,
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
  FieldAgent,
  BankAccount,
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
} from './types';
import {
  getActiveStorageShopId,
  setActiveStorageShopId,
  getStoredAuthSession,
  saveStoredAuthSession,
  getStoredShopTenants,
  saveStoredShopTenants,
  addDeletedShopTenantId,
  getDeletedShopTenantIds,
  getStoredAppUsers,
  saveStoredAppUsers,
  addDeletedAppUserId,
  getDeletedAppUserIds,
  getStoredInventory,
  saveStoredInventory,
  getStoredInvoices,
  saveStoredInvoices,
  getStoredSettings,
  saveStoredSettings,
  getStoredExpenses,
  saveStoredExpenses,
  getStoredBalanceTransfers,
  saveStoredBalanceTransfers,
  getStoredBalancePools,
  saveStoredBalancePools,
  getStoredRepairs,
  saveStoredRepairs,
  addDeletedRepairId,
  getStoredCustomerDues,
  saveStoredCustomerDues,
  addDeletedDueId,
  getStoredPurchases,
  saveStoredPurchases,
  addDeletedPurchaseId,
  getStoredUsedPhones,
  saveStoredUsedPhones,
  addDeletedUsedPhoneId,
  getStoredCashClosings,
  saveStoredCashClosings,
  getStoredConsignments,
  saveStoredConsignments,
  addDeletedConsignmentId,
  getDeletedConsignmentIds,
  getStoredCustomers,
  saveStoredCustomers,
  getStoredParties,
  saveStoredParties,
  getStoredCustomerAdvances,
  saveStoredCustomerAdvances,
  addDeletedCustomerAdvanceId,
  getDeletedCustomerAdvanceIds,
  getStoredOwnerHandoverPurchases,
  saveStoredOwnerHandoverPurchases,
  getStoredOwnerHandovers,
  saveStoredOwnerHandovers,
  getStoredCashBankEntries,
  saveStoredCashBankEntries,
  addDeletedCashBankEntryId,
  getStoredFieldAgents,
  saveStoredFieldAgents,
  addDeletedFieldAgentId,
  getStoredBankAccounts,
  saveStoredBankAccounts,
  addDeletedBankAccountId,
  getDeletedBankAccountIds,
  getStoredAgentHandovers,
  saveStoredAgentHandovers,
  addDeletedAgentHandoverId,
  getDeletedAgentHandoverIds,
  getStoredGodowns,
  saveStoredGodowns,
  addDeletedGodownId,
  getDeletedGodownIds,
  getStoredStockTransfers,
  saveStoredStockTransfers,
  addDeletedStockTransferId,
  getDeletedStockTransferIds,
  getStoredPdcCheques,
  saveStoredPdcCheques,
  addDeletedPdcChequeId,
  getDeletedPdcChequeIds,
  getStoredSaleOrders,
  saveStoredSaleOrders,
  addDeletedSaleOrderId,
  getDeletedSaleOrderIds,
  getStoredCreditDebitNotes,
  saveStoredCreditDebitNotes,
  addDeletedCreditDebitNoteId,
  getDeletedCreditDebitNoteIds,
  getStoredPartyPayments,
  saveStoredPartyPayments,
  addDeletedPartyPaymentId,
  getDeletedPartyPaymentIds,
  clearDeletedIds,
  addDeletedInventoryId,
  addDeletedInvoiceId,
  addDeletedExpenseId,
  addDeletedTransferId,
  removeDeletedId,
  getDeletedInventoryIds,
  getDeletedInvoiceIds,
  getDeletedExpenseIds,
  getDeletedTransferIds,
  getDeletedRepairIds,
  getDeletedDueIds,
  getDeletedPurchaseIds,
  getDeletedUsedPhoneIds,
  getDeletedCustomerIds,
  getDeletedPartyIds,
  getDeletedOwnerHandoverPurchaseIds,
  getDeletedOwnerHandoverIds,
  getDeletedCashBankEntryIds,
  getDeletedFieldAgentIds,
  getDeletedCashClosingIds,
  addDeletedCashClosingId,
  DEFAULT_BALANCE_POOLS,
  patchShopTenantSettingsInStorage,
  hydrateGlobalDataFromIndexedDb,
  hydrateShopDataFromIndexedDb,
  HydratedShopDatasets,
  purgeShopLocalAndIndexedDbData,
} from './utils/storage';
import {
  INITIAL_INVENTORY,
  INITIAL_INVOICES,
  DEFAULT_SHOP_SETTINGS,
} from './data/initialData';
import {
  CloudSyncMode,
  OfflineSyncSnapshot,
  setActiveFirebaseShopId,
  isBrowserOnline,
  pauseFirestoreNetwork,
  resumeFirestoreNetwork,
  flushOfflineOutbox,
  pullShopSnapshotOnce,
  getCloudSyncMode,
  setCloudSyncMode,
  getDeviceId,
  hydrateOutboxFromIndexedDb,
  setOutboxAllowedShopId,
  subscribeOutboxInvoiceReconciled,
  getOfflineSnapshot,
  subscribeOfflineSnapshot,
  getPendingOutboxIdsFor,
  provisionFirebaseAuthUser,
  signOutFirebaseAuth,
  subscribeToShopTenants,
  syncSaveShopTenant,
  syncDeleteShopTenant,
  syncPurgeDeletedShopCollections,
  seedInitialShopSettingsForTenant,
  syncTenantMetadataToShopSettings,
  subscribeToAppUsers,
  syncSaveAppUser,
  syncDeleteAppUser,
  subscribeToInventory,
  subscribeToInvoices,
  subscribeToSettings,
  subscribeToExpenses,
  subscribeToBalanceTransfers,
  subscribeToBalancePools,
  subscribeToRepairs,
  subscribeToCustomerDues,
  subscribeToPurchases,
  subscribeToConsignments,
  subscribeToCustomers,
  subscribeToParties,
  subscribeToOwnerHandoverPurchases,
  subscribeToOwnerHandovers,
  subscribeToCashBankEntries,
  subscribeToFieldAgents,
  subscribeToBankAccounts,
  subscribeToAgentHandovers,
  subscribeToUsedPhones,
  subscribeToCustomerAdvances,
  subscribeToCashClosings,
  subscribeToGodowns,
  subscribeToStockTransfers,
  subscribeToPdcCheques,
  subscribeToSaleOrders,
  subscribeToCreditDebitNotes,
  subscribeToPartyPayments,
  syncSaveInventoryItem,
  syncDeleteInventoryItem,
  syncSaveInvoice,
  syncDeleteInvoice,
  syncSaveSettings,
  syncSaveExpense,
  syncDeleteExpense,
  syncSaveBalanceTransfer,
  subscribeToGlobalVerifyConfig,
  syncSaveGlobalVerifyUrl,
  syncPublicShopBranding,
  fetchPublicShopBranding,
  syncDeleteBalanceTransfer,
  syncSaveBalancePools,
  syncSaveRepair,
  syncDeleteRepair,
  syncSaveCustomerDue,
  syncDeleteCustomerDue,
  syncSavePurchase,
  syncDeletePurchase,
  syncSaveConsignment,
  syncDeleteConsignment,
  syncSaveCustomer,
  syncDeleteCustomer,
  syncSaveParty,
  syncDeleteParty,
  syncSaveOwnerHandoverPurchase,
  syncDeleteOwnerHandoverPurchase,
  syncSaveOwnerHandover,
  syncDeleteOwnerHandover,
  syncSaveCashBankEntry,
  syncDeleteCashBankEntry,
  syncSaveFieldAgent,
  syncDeleteFieldAgent,
  syncSaveBankAccount,
  syncDeleteBankAccount,
  syncSaveAgentHandover,
  syncDeleteAgentHandover,
  syncSaveGodown,
  syncDeleteGodown,
  syncSaveStockTransfer,
  syncDeleteStockTransfer,
  syncSavePdcCheque,
  syncDeletePdcCheque,
  syncSaveSaleOrder,
  syncDeleteSaleOrder,
  syncSaveCreditDebitNote,
  syncDeleteCreditDebitNote,
  syncSavePartyPayment,
  syncDeletePartyPayment,
  syncMultiDocBatch,
  MultiDocBatchOp,
  syncSaveUsedPhone,
  syncDeleteUsedPhone,
  syncSaveCustomerAdvance,
  syncDeleteCustomerAdvance,
  syncSaveCashClosing,
  syncDeleteCashClosing,
  subscribeToFirebaseAuthState,
  syncUserAccessEntry,
  deleteUserAccessEntry,
  syncAuthDirectoryFromRegistry,
  purgeLegacyMockData,
  syncFullRestore,
  cleanupObsoleteOutboxMutations,
  pushMissingLocalRecordsToCloud,
} from './utils/firebase';
import {
  DEFAULT_MAIN_SHOP_ID,
  MAX_SHOPS,
  PRIMARY_SHOP1_EMAIL,
  SUPER_ADMIN_EMAIL,
  buildDefaultShopSettingsForTenant,
  canAccessTab,
  findUserIdentifierConflict,
  formatLicenseExpiryNotice,
  getDefaultMainShopTenant,
  getDefaultTabForSession,
  getEffectivePermissions,
  getShopRemainingDays,
  isShopLicenseExpired,
} from './utils/rbac';
import { Navbar } from './components/Navbar';
import { HomeView } from './components/HomeView';
import { Dashboard } from './components/Dashboard';
import { Inventory } from './components/Inventory';
import { POS } from './components/POS';
import { InvoicesList } from './components/InvoicesList';
import { InvoiceMaker } from './components/InvoiceMaker';
import { Reports } from './components/Reports';
import { ShopSettingsView } from './components/ShopSettingsView';
import { BalanceTransferView } from './components/BalanceTransferView';
import { ExpensesView } from './components/ExpensesView';
import { RepairsView, RepairCompletionPayload } from './components/RepairsView';
import { DueBookView } from './components/DueBookView';
import { WarrantyLookupView } from './components/WarrantyLookupView';
import { PurchasesView } from './components/PurchasesView';
import { PartiesCustomersView } from './components/PartiesCustomersView';
import { UsedPhoneBuyView } from './components/UsedPhoneBuyView';
import { ConsignmentView } from './components/ConsignmentView';
import { CashRegisterView } from './components/CashRegisterView';
import { CashAndBankView } from './components/CashAndBankView';
import { CustomerMessagingView } from './components/CustomerMessagingView';
import { VatAuditReportView } from './components/VatAuditReportView';
import { ItemHistoryView } from './components/ItemHistoryView';
import { OwnerHandoverView } from './components/OwnerHandoverView';
import { FieldSaleAgentsView } from './components/FieldSaleAgentsView';
import { SuperAdminShopsView } from './components/SuperAdminShopsView';
import { StaffRolesManagementView } from './components/StaffRolesManagementView';
import { GodownView } from './components/GodownView';
import {
  OrdersNotesPaymentsView,
  SaleOrderConvertPaymentPayload,
} from './components/OrdersNotesPaymentsView';
import { RSDialogContainer, rsAlert } from './components/RSDialog';
import { NewSaleModal } from './components/NewSaleModal';
import { BarcodeGeneratorModal } from './components/BarcodeGeneratorModal';
import { BarcodeGeneratorPage, BatchPrintItem } from './components/BarcodeGeneratorPage';
import { LoginOverlay } from './components/LoginOverlay';
import { GlobalImeiSearchModal } from './components/GlobalImeiSearchModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Language, getStoredLanguage, saveStoredLanguage } from './utils/i18n';
import { bumpMonotonicInvoiceSeq, getNextInvoiceSequenceNumber, getShopCountryLabels, sanitizeItemWarranty } from './utils/helpers';
import {
  dedupeById,
  deductCartItemsFromInventory,
  generateUniqueInvoiceId,
  mergeLocalAndRemoteById,
  upsertCustomerFromSale,
  validateCandidateImeis,
} from './utils/dedupe';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  applyLocationDeductionToItem,
  applyLocationRestoreToItem,
  applyLocationStockAddition,
  applyStockTransferToItem,
  generateNextStockTransferId,
  getItemGodownTotal,
  getItemMainShowroomQty,
  getLocationLabel,
  normalizeItemLocationData,
  resolveTransferType,
} from './utils/godowns';
import { calculateFifoSaleAllocation, deductFifoFromCostBatches, restoreStockToCostBatches } from './utils/fifoBatches';
import {
  PendingSettlementItem,
  applyInvoiceSaleToConsignments,
  isExclusiveVatInvoice,
  revertInvoiceSaleFromConsignments,
  syncEditedInvoiceToConsignments,
  syncInventoryEditToConsignments,
} from './utils/calculations';
import {
  PaymentSettlementMetadata,
  buildRecordPaymentFields,
  formatBankAccountLabel,
  resolvePreferredBankForPayment,
} from './utils/paymentRouting';
import { PublicVatInvoiceVerifyView } from './components/PublicVatInvoiceVerifyView';
import { DesktopContextMenu } from './components/DesktopContextMenu';
import {
  DecodedVatVerifyPayload,
  getGlobalPublicVerifyBaseUrl,
  parseVatShopIdFromLocation,
  parseVatVerifyFromLocation,
} from './utils/vatQrGenerator';
import {
  subscribeWhatsAppBanner,
  WhatsAppBannerEvent,
} from './utils/whatsappToastBus';
import { ensureWhatsAppAutoConnected } from './utils/whatsappBackendClient';
import { installGlobalClickRipple } from './utils/clickRipple';
import { useAppVersionCheck } from './hooks/useAppVersionCheck';
import { Database, ShieldCheck, Lock, Store, UserCog, CheckCircle2, AlertCircle, X, RefreshCw, Download } from 'lucide-react';

export type DeviceViewMode = 'auto' | 'mobile' | 'pc';

export default function App() {
  const [publicVerifyData, setPublicVerifyData] = useState<DecodedVatVerifyPayload | null>(() =>
    parseVatVerifyFromLocation()
  );
  const [publicVerifyShopId] = useState<string | null>(() => parseVatShopIdFromLocation());
  const [publicVerifyBranding, setPublicVerifyBranding] = useState<{
    shopName: string;
    logoUrl: string;
  } | null>(null);
  const [globalPublicVerifyUrl, setGlobalPublicVerifyUrl] = useState<string>(() =>
    getGlobalPublicVerifyBaseUrl()
  );
  const [authSession, setAuthSession] = useState<AuthSession | null>(() => {
    try {
      // Security credentials required on app launch
      localStorage.removeItem('bulbul_saved_device_auth');
      const existing = getStoredAuthSession();
      if (existing) {
        if (
          existing.roleType === 'super_admin' &&
          (existing.email || '').trim().toLowerCase() !== SUPER_ADMIN_EMAIL.toLowerCase()
        ) {
          saveStoredAuthSession(null);
          setActiveStorageShopId(DEFAULT_MAIN_SHOP_ID);
          setActiveFirebaseShopId(DEFAULT_MAIN_SHOP_ID);
          return null;
        }
        const enforcedShopId =
          existing.roleType === 'super_admin'
            ? existing.activeShopId || DEFAULT_MAIN_SHOP_ID
            : existing.assignedShopId || DEFAULT_MAIN_SHOP_ID;
        const normalizedSession: AuthSession =
          enforcedShopId !== existing.activeShopId
            ? { ...existing, activeShopId: enforcedShopId }
            : existing;
        setActiveStorageShopId(enforcedShopId);
        setActiveFirebaseShopId(enforcedShopId);
        return normalizedSession;
      }
    } catch {
      // ignore
    }
    setActiveStorageShopId(DEFAULT_MAIN_SHOP_ID, false);
    setActiveFirebaseShopId(DEFAULT_MAIN_SHOP_ID);
    return null;
  });
  const isAuthenticated = Boolean(authSession);
  const [authLockNotice, setAuthLockNotice] = useState<string | null>(null);
  const [firebaseAuthUser, setFirebaseAuthUser] = useState<{ uid: string; email: string } | null>(null);
  const [firebaseAuthReady, setFirebaseAuthReady] = useState<boolean>(false);
  const [registryServerReady, setRegistryServerReady] = useState<{ shops: boolean; users: boolean }>({
    shops: false,
    users: false,
  });
  const lastAuthDirectorySigRef = useRef<string>('');
  const [licenseTick, setLicenseTick] = useState<number>(() => Date.now());
  const [waGlobalBanner, setWaGlobalBanner] = useState<WhatsAppBannerEvent | null>(null);

  useEffect(() => {
    const unsubAuth = subscribeToFirebaseAuthState((user) => {
      setFirebaseAuthUser(
        user ? { uid: user.uid, email: (user.email || '').trim().toLowerCase() } : null
      );
      setFirebaseAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => installGlobalClickRipple(), []);

  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeWhatsAppBanner((ev) => {
      setWaGlobalBanner(ev);
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        setWaGlobalBanner((curr) => (curr && curr.id === ev.id ? null : curr));
      }, 4500);
    });
    return () => {
      unsub();
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);
  const activeShopId =
    authSession && authSession.roleType !== 'super_admin'
      ? authSession.assignedShopId || DEFAULT_MAIN_SHOP_ID
      : authSession?.activeShopId || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID;

  // Global Multi-Shop Registry & Account List (for up to 10 isolated shops)
  const [shops, setShops] = useState<ShopTenant[]>(() => dedupeById(getStoredShopTenants()));
  const [appUsers, setAppUsers] = useState<AppUserAccount[]>(() => dedupeById(getStoredAppUsers()));

  const [inventory, setInventory] = useState<InventoryItem[]>(() => dedupeById(getStoredInventory()));
  const [invoices, setInvoices] = useState<Invoice[]>(() => dedupeById(getStoredInvoices()));
  const [settings, setSettings] = useState<ShopSettings>(() => getStoredSettings());
  const [expenses, setExpenses] = useState<ShopExpense[]>(() => dedupeById(getStoredExpenses()));
  const [balanceTransfers, setBalanceTransfers] = useState<BalanceTransferRecord[]>(() => dedupeById(getStoredBalanceTransfers()));
  const [balancePools, setBalancePools] = useState<BalanceTransferPools>(() => getStoredBalancePools());
  const [repairs, setRepairs] = useState<RepairJob[]>(() => dedupeById(getStoredRepairs()));
  const [customerDues, setCustomerDues] = useState<CustomerDueRecord[]>(() => dedupeById(getStoredCustomerDues()));
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => dedupeById(getStoredPurchases()));
  const [usedPhones, setUsedPhones] = useState<UsedPhonePurchase[]>(() => dedupeById(getStoredUsedPhones()));
  const [consignments, setConsignments] = useState<ConsignmentItem[]>(() => dedupeById(getStoredConsignments()));
  const [cashClosings, setCashClosings] = useState<DailyCashClosing[]>(() => dedupeById(getStoredCashClosings()));
  const [customers, setCustomers] = useState<CustomerRecord[]>(() => dedupeById(getStoredCustomers()));
  const [parties, setParties] = useState<PartySupplierRecord[]>(() => dedupeById(getStoredParties()));
  const [customerAdvances, setCustomerAdvances] = useState<CustomerAdvanceRecord[]>(() => dedupeById(getStoredCustomerAdvances()));
  const [ownerHandoverPurchases, setOwnerHandoverPurchases] = useState<OwnerHandoverPurchase[]>(() =>
    dedupeById(getStoredOwnerHandoverPurchases())
  );
  const [ownerHandovers, setOwnerHandovers] = useState<OwnerHandoverRecord[]>(() =>
    dedupeById(getStoredOwnerHandovers())
  );
  const [cashBankEntries, setCashBankEntries] = useState<CashBankEntry[]>(() =>
    dedupeById(getStoredCashBankEntries())
  );
  const [fieldAgents, setFieldAgents] = useState<FieldAgent[]>(() =>
    dedupeById(getStoredFieldAgents())
  );
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>(() =>
    dedupeById(getStoredBankAccounts())
  );
  const [agentHandovers, setAgentHandovers] = useState<AgentHandoverRecord[]>(() =>
    dedupeById(getStoredAgentHandovers())
  );
  const [godowns, setGodowns] = useState<Godown[]>(() =>
    dedupeById(getStoredGodowns())
  );
  const [stockTransfers, setStockTransfers] = useState<StockTransferRecord[]>(() =>
    dedupeById(getStoredStockTransfers())
  );
  const [pdcCheques, setPdcCheques] = useState<PdcChequeRecord[]>(() =>
    dedupeById(getStoredPdcCheques())
  );
  const [saleOrders, setSaleOrders] = useState<SaleOrder[]>(() =>
    dedupeById(getStoredSaleOrders())
  );
  const [creditDebitNotes, setCreditDebitNotes] = useState<CreditDebitNote[]>(() =>
    dedupeById(getStoredCreditDebitNotes())
  );
  const [partyPayments, setPartyPayments] = useState<PartyPaymentRecord[]>(() =>
    dedupeById(getStoredPartyPayments())
  );
  const convertingSaleOrdersRef = useRef<Set<string>>(new Set());
  const completingRepairsRef = useRef<Set<string>>(new Set());
  const lastLocalSettingsSaveRef = useRef<{ shopId: string; ts: number }>({ shopId: '', ts: 0 });
  const settingsRef = useRef<ShopSettings>(settings);
  const settingsLoadedShopIdRef = useRef<string>(activeShopId);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const activeShopIdRef = useRef<string>(activeShopId);
  useEffect(() => {
    activeShopIdRef.current = activeShopId;
    setOutboxAllowedShopId(authSession?.roleType === 'super_admin' ? null : activeShopId);
  }, [activeShopId, authSession?.roleType]);

  const [isOnline, setIsOnline] = useState<boolean>(() => isBrowserOnline());
  const {
    webUpdateAvailable,
    latestBuildInfo,
    desktopUpdateState,
    showDesktopBanner,
    isApplyingUpdate,
    applyWebUpdate,
    installDesktopUpdate,
    dismissBanner: dismissUpdateBanner,
  } = useAppVersionCheck(isOnline);

  // Sync Super Admin role status to Electron desktop shell so only Super Admin can edit Netlify / Shop URL
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const api = (window as unknown as {
      electronAPI?: {
        setAuthRole?: (payload: { isSuperAdmin: boolean; email: string }) => Promise<unknown>;
      };
    }).electronAPI;
    if (typeof api?.setAuthRole !== 'function') return;
    const isSuper =
      Boolean(authSession) &&
      authSession?.roleType === 'super_admin' &&
      (authSession?.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
    void api.setAuthRole({
      isSuperAdmin: isSuper,
      email: authSession?.email || '',
    }).catch(() => {});
  }, [authSession?.roleType, authSession?.email, authSession?.userId]);

  // Auto-connect any QR-linked WhatsApp session silently on app launch / shop switch / reconnect
  useEffect(() => {
    if (!authSession || !isOnline || !activeShopId) return;
    const timer = window.setTimeout(() => {
      void ensureWhatsAppAutoConnected(activeShopId, settings.whatsappBackendUrl);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [authSession?.userId, activeShopId, isOnline, settings.whatsappBackendUrl]);

  const [offlineSnapshot, setOfflineSnapshot] = useState<OfflineSyncSnapshot>(() =>
    getOfflineSnapshot(activeShopId)
  );
  const syncMode: CloudSyncMode = offlineSnapshot.syncMode;
  const [isCloudSynced, setIsCloudSynced] = useState<boolean>(() => isBrowserOnline());
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(() =>
    offlineSnapshot.lastSyncedAt ? new Date(offlineSnapshot.lastSyncedAt) : isBrowserOnline() ? new Date() : null
  );

  const [currentTab, setCurrentTab] = useState<AppTab>(() =>
    getDefaultTabForSession(authSession)
  );
  const [language, setLanguage] = useState<Language>(() => getStoredLanguage());

  const activeShop: ShopTenant =
    shops.find((s) => s.id === activeShopId) ||
    getDefaultMainShopTenant(activeShopId === DEFAULT_MAIN_SHOP_ID ? settings : undefined);
  const actionPermissions = getEffectivePermissions(authSession);

  const requireDeletePermission = (recordLabel: string): boolean => {
    if (actionPermissions.canDeleteRecords) return true;
    void rsAlert(
      language === 'bn'
        ? `আপনার রোলে ${recordLabel} ডিলিট করার অনুমতি নেই। কেবলমাত্র শপ অ্যাডমিন বা অনুমোদিত স্টাফ ডিলিট করতে পারবেন।`
        : `Permission denied: Your account does not have permission to delete ${recordLabel}. Ask your Shop Admin to enable "Can Delete Records".`,
      language === 'bn' ? 'ডিলিট অনুমতি নেই' : 'Delete Permission Required'
    );
    return false;
  };

  // View Mode: Auto detect device vs explicit Mobile / PC choice
  const [viewModePreference, setViewModePreference] = useState<DeviceViewMode>(() => {
    try {
      const saved = localStorage.getItem('bulbul_view_mode_pref');
      if (saved === 'mobile' || saved === 'pc' || saved === 'auto') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });

  const [isMobileScreen, setIsMobileScreen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const isMobileAgent =
        /iPhone|iPod|iPad|Android|Mobile/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      return window.innerWidth < 1024 || isMobileAgent;
    }
    return false;
  });

  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);

  useEffect(() => {
    const handleResize = () => {
      const isMobileAgent =
        /iPhone|iPod|iPad|Android|Mobile/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      setIsMobileScreen(window.innerWidth < 1024 || isMobileAgent);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleSetViewModePreference = (mode: DeviceViewMode) => {
    setViewModePreference(mode);
    try {
      localStorage.setItem('bulbul_view_mode_pref', mode);
    } catch {
      // ignore
    }
  };

  const isActualMobileHardware =
    typeof navigator !== 'undefined' &&
    (/iPhone|iPod|Android|Mobile/i.test(navigator.userAgent) ||
      (typeof window !== 'undefined' && window.innerWidth < 768));

  const isMobileView =
    viewModePreference === 'mobile'
      ? true
      : viewModePreference === 'pc' && !isActualMobileHardware
      ? false
      : isMobileScreen || isActualMobileHardware;

  // Collapsible sidebar state (persisted to localStorage)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('bulbul_sidebar_collapsed_v1');
      return saved === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('bulbul_sidebar_collapsed_v1', String(next));
      } catch {}
      return next;
    });
  };

  const handleToggleLanguage = () => {
    const nextLang: Language = language === 'bn' ? 'en' : 'bn';
    handleSetLanguage(nextLang);
  };

  const handleSetLanguage = (lang: Language) => {
    setLanguage(lang);
    saveStoredLanguage(lang);
    if (!authSession) return;
    setSettings((prev) => {
      const updated: ShopSettings = {
        ...prev,
        language: lang,
        updatedAt: new Date().toISOString(),
      };
      saveStoredSettings(updated);
      syncSaveSettings(updated).catch((err) => {
        console.warn('[Language Settings Sync Error]', err);
      });
      return updated;
    });
  };

  // Modal controls
  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(null);
  const [activeInvoiceInitialEdit, setActiveInvoiceInitialEdit] = useState<boolean>(false);
  const [activeInvoiceAutoWhatsApp, setActiveInvoiceAutoWhatsApp] = useState<boolean>(false);
  const [isAddStockOpen, setIsAddStockOpen] = useState<boolean>(false);
  const [isNewSaleOpen, setIsNewSaleOpen] = useState<boolean>(false);
  const [preselectedSaleAgentId, setPreselectedSaleAgentId] = useState<string>('');
  const [isBarcodeGeneratorOpen, setIsBarcodeGeneratorOpen] = useState<boolean>(false);
  const [lookupImei, setLookupImei] = useState<string | null>(null);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState<boolean>(false);
  const [barcodeInitialPurchaseId, setBarcodeInitialPurchaseId] = useState<string | undefined>(undefined);
  const [barcodeInitialBatchItems, setBarcodeInitialBatchItems] = useState<BatchPrintItem[] | undefined>(undefined);
  const [selectedHistoryProductId, setSelectedHistoryProductId] = useState<string | null>(null);
  const [invoicesInitialSearch, setInvoicesInitialSearch] = useState<string>('');
  const customersRef = useRef<CustomerRecord[]>(customers);
  customersRef.current = customers;
  const remoteSyncedCollectionsRef = useRef<Set<string>>(new Set());

  const handleOpenItemHistory = (itemOrId?: InventoryItem | string) => {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id || null;
    setSelectedHistoryProductId(id);
    if (isPosOpen) {
      setIsPosMinimized(true);
    }
    setCurrentTab('itemhistory');
  };

  // Persistent Sales POS Window state (stays alive & preserves open tabs/cart when minimized across all sections)
  const [isPosOpen, setIsPosOpen] = useState<boolean>(false);
  const [isPosMinimized, setIsPosMinimized] = useState<boolean>(false);

  const applyHydratedShopDatasets = (hydrated: HydratedShopDatasets) => {
    const synced = remoteSyncedCollectionsRef.current;

    if (!synced.has('inventory')) {
      const del = getDeletedInventoryIds();
      setInventory((prev) =>
        dedupeById<InventoryItem>([...prev, ...hydrated.inventory.filter((x) => !del.has(x.id))])
      );
    }
    if (!synced.has('invoices')) {
      const del = getDeletedInvoiceIds();
      setInvoices((prev) => {
        const merged = dedupeById<Invoice>([
          ...prev,
          ...hydrated.invoices.filter((x) => !del.has(x.id)),
        ]);
        merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        return merged;
      });
    }
    if (!synced.has('settings')) {
      setSettings((prev) => {
        const prevTs = prev?.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
        const hydTs = hydrated.settings?.updatedAt ? new Date(hydrated.settings.updatedAt).getTime() : 0;
        return hydTs > prevTs ? hydrated.settings : prev;
      });
    }
    if (!synced.has('expenses')) {
      const del = getDeletedExpenseIds();
      setExpenses((prev) =>
        dedupeById<ShopExpense>([...prev, ...hydrated.expenses.filter((x) => !del.has(x.id))])
      );
    }
    if (!synced.has('balanceTransfers')) {
      const del = getDeletedTransferIds();
      setBalanceTransfers((prev) =>
        dedupeById<BalanceTransferRecord>([
          ...prev,
          ...hydrated.balanceTransfers.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('balancePools')) {
      setBalancePools((prev) => {
        const prevTs = prev?.updatedAt ? new Date(prev.updatedAt).getTime() : 0;
        const hydTs = hydrated.balancePools?.updatedAt
          ? new Date(hydrated.balancePools.updatedAt).getTime()
          : 0;
        return hydTs > prevTs ? hydrated.balancePools : prev;
      });
    }
    if (!synced.has('repairs')) {
      const del = getDeletedRepairIds();
      setRepairs((prev) =>
        dedupeById<RepairJob>([...prev, ...hydrated.repairs.filter((x) => !del.has(x.id))])
      );
    }
    if (!synced.has('customerDues')) {
      const del = getDeletedDueIds();
      setCustomerDues((prev) =>
        dedupeById<CustomerDueRecord>([
          ...prev,
          ...hydrated.customerDues.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('purchases')) {
      const del = getDeletedPurchaseIds();
      setPurchases((prev) =>
        dedupeById<PurchaseRecord>([...prev, ...hydrated.purchases.filter((x) => !del.has(x.id))])
      );
    }
    if (!synced.has('usedPhones')) {
      const del = getDeletedUsedPhoneIds();
      setUsedPhones((prev) =>
        dedupeById<UsedPhonePurchase>([
          ...prev,
          ...hydrated.usedPhones.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('consignments')) {
      const del = getDeletedConsignmentIds();
      setConsignments((prev) =>
        dedupeById<ConsignmentItem>([
          ...prev,
          ...hydrated.consignments.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('cashClosings')) {
      const del = getDeletedCashClosingIds();
      setCashClosings((prev) =>
        dedupeById<DailyCashClosing>([
          ...prev,
          ...hydrated.cashClosings.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('customers')) {
      const del = getDeletedCustomerIds();
      setCustomers((prev) => {
        const merged = dedupeById<CustomerRecord>([
          ...prev,
          ...hydrated.customers.filter((x) => !del.has(x.id)),
        ]);
        customersRef.current = merged;
        return merged;
      });
    }
    if (!synced.has('parties')) {
      const del = getDeletedPartyIds();
      setParties((prev) =>
        dedupeById<PartySupplierRecord>([
          ...prev,
          ...hydrated.parties.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('customerAdvances')) {
      const del = getDeletedCustomerAdvanceIds();
      setCustomerAdvances((prev) =>
        dedupeById<CustomerAdvanceRecord>([
          ...prev,
          ...hydrated.customerAdvances.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('ownerHandoverPurchases')) {
      const del = getDeletedOwnerHandoverPurchaseIds();
      setOwnerHandoverPurchases((prev) =>
        dedupeById<OwnerHandoverPurchase>([
          ...prev,
          ...hydrated.ownerHandoverPurchases.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('ownerHandovers')) {
      const del = getDeletedOwnerHandoverIds();
      setOwnerHandovers((prev) =>
        dedupeById<OwnerHandoverRecord>([
          ...prev,
          ...hydrated.ownerHandovers.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('cashBankEntries')) {
      const del = getDeletedCashBankEntryIds();
      setCashBankEntries((prev) =>
        dedupeById<CashBankEntry>([
          ...prev,
          ...hydrated.cashBankEntries.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('fieldAgents')) {
      const del = getDeletedFieldAgentIds();
      setFieldAgents((prev) =>
        dedupeById<FieldAgent>([...prev, ...hydrated.fieldAgents.filter((x) => !del.has(x.id))])
      );
    }
    if (!synced.has('bankAccounts')) {
      const del = getDeletedBankAccountIds();
      setBankAccounts((prev) =>
        dedupeById<BankAccount>([...prev, ...hydrated.bankAccounts.filter((x) => !del.has(x.id))])
      );
    }
    if (!synced.has('agentHandovers')) {
      const del = getDeletedAgentHandoverIds();
      setAgentHandovers((prev) =>
        dedupeById<AgentHandoverRecord>([
          ...prev,
          ...hydrated.agentHandovers.filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('godowns')) {
      const del = getDeletedGodownIds();
      setGodowns((prev) =>
        dedupeById<Godown>([
          ...prev,
          ...(hydrated.godowns || []).filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('stockTransfers')) {
      const del = getDeletedStockTransferIds();
      setStockTransfers((prev) =>
        dedupeById<StockTransferRecord>([
          ...prev,
          ...(hydrated.stockTransfers || []).filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('pdcCheques')) {
      const del = getDeletedPdcChequeIds();
      setPdcCheques((prev) =>
        dedupeById<PdcChequeRecord>([
          ...prev,
          ...(hydrated.pdcCheques || []).filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('saleOrders')) {
      const del = getDeletedSaleOrderIds();
      setSaleOrders((prev) =>
        dedupeById<SaleOrder>([
          ...prev,
          ...(hydrated.saleOrders || []).filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('creditDebitNotes')) {
      const del = getDeletedCreditDebitNoteIds();
      setCreditDebitNotes((prev) =>
        dedupeById<CreditDebitNote>([
          ...prev,
          ...(hydrated.creditDebitNotes || []).filter((x) => !del.has(x.id)),
        ])
      );
    }
    if (!synced.has('partyPayments')) {
      const del = getDeletedPartyPaymentIds();
      setPartyPayments((prev) =>
        dedupeById<PartyPaymentRecord>([
          ...prev,
          ...(hydrated.partyPayments || []).filter((x) => !del.has(x.id)),
        ])
      );
    }
  };

  const reloadShopStateFromStorage = (targetShopId: string) => {
    remoteSyncedCollectionsRef.current.clear();
    activeShopIdRef.current = targetShopId;
    setActiveStorageShopId(targetShopId);
    setActiveFirebaseShopId(targetShopId);

    setActiveInvoice(null);
    setActiveInvoiceInitialEdit(false);
    setActiveInvoiceAutoWhatsApp(false);
    setIsAddStockOpen(false);
    setIsNewSaleOpen(false);
    setPreselectedSaleAgentId('');
    setIsBarcodeGeneratorOpen(false);
    setLookupImei(null);
    setIsBackupModalOpen(false);
    setSelectedHistoryProductId(null);
    setInvoicesInitialSearch('');
    lastLocalSettingsSaveRef.current = { shopId: '', ts: 0 };
    setIsPosOpen(false);
    setIsPosMinimized(false);

    setInventory(dedupeById(getStoredInventory()));
    setInvoices(dedupeById(getStoredInvoices()));
    settingsLoadedShopIdRef.current = targetShopId;
    setSettings(getStoredSettings(targetShopId));
    setExpenses(dedupeById(getStoredExpenses()));
    setBalanceTransfers(dedupeById(getStoredBalanceTransfers()));
    setBalancePools(getStoredBalancePools());
    setRepairs(dedupeById(getStoredRepairs()));
    setCustomerDues(dedupeById(getStoredCustomerDues()));
    setPurchases(dedupeById(getStoredPurchases()));
    setUsedPhones(dedupeById(getStoredUsedPhones()));
    setConsignments(dedupeById(getStoredConsignments()));
    setCashClosings(dedupeById(getStoredCashClosings()));
    const loadedCustomers = dedupeById(getStoredCustomers());
    customersRef.current = loadedCustomers;
    setCustomers(loadedCustomers);
    setParties(dedupeById(getStoredParties()));
    setCustomerAdvances(dedupeById(getStoredCustomerAdvances()));
    setOwnerHandoverPurchases(dedupeById(getStoredOwnerHandoverPurchases()));
    setOwnerHandovers(dedupeById(getStoredOwnerHandovers()));
    setCashBankEntries(dedupeById(getStoredCashBankEntries()));
    setFieldAgents(dedupeById(getStoredFieldAgents()));
    setBankAccounts(dedupeById(getStoredBankAccounts()));
    setAgentHandovers(dedupeById(getStoredAgentHandovers()));
    setGodowns(dedupeById(getStoredGodowns()));
    setStockTransfers(dedupeById(getStoredStockTransfers()));
    setPdcCheques(dedupeById(getStoredPdcCheques()));
    setSaleOrders(dedupeById(getStoredSaleOrders()));
    setCreditDebitNotes(dedupeById(getStoredCreditDebitNotes()));
    setPartyPayments(dedupeById(getStoredPartyPayments()));
    setOfflineSnapshot(getOfflineSnapshot(targetShopId));

    void hydrateShopDataFromIndexedDb(targetShopId).then((hydrated) => {
      if (activeShopIdRef.current !== targetShopId) return;
      applyHydratedShopDatasets(hydrated);
    });
  };

  // Clears only in-memory React workspace state on logout/lock so no previous shop's records linger behind LoginOverlay.
  // Never erases any persisted localStorage or IndexedDB shop records.
  const resetShopWorkspaceInMemory = () => {
    remoteSyncedCollectionsRef.current.clear();
    activeShopIdRef.current = DEFAULT_MAIN_SHOP_ID;
    setActiveStorageShopId(DEFAULT_MAIN_SHOP_ID);
    setActiveFirebaseShopId(DEFAULT_MAIN_SHOP_ID);

    setActiveInvoice(null);
    setActiveInvoiceInitialEdit(false);
    setActiveInvoiceAutoWhatsApp(false);
    setIsAddStockOpen(false);
    setIsNewSaleOpen(false);
    setPreselectedSaleAgentId('');
    setIsBarcodeGeneratorOpen(false);
    setLookupImei(null);
    setIsBackupModalOpen(false);
    setSelectedHistoryProductId(null);
    setInvoicesInitialSearch('');
    lastLocalSettingsSaveRef.current = { shopId: '', ts: 0 };
    setIsPosOpen(false);
    setIsPosMinimized(false);

    setInventory([]);
    setInvoices([]);
    settingsLoadedShopIdRef.current = '';
    setSettings({ ...DEFAULT_SHOP_SETTINGS });
    setExpenses([]);
    setBalanceTransfers([]);
    setBalancePools({ ...DEFAULT_BALANCE_POOLS });
    setRepairs([]);
    setCustomerDues([]);
    setPurchases([]);
    setUsedPhones([]);
    setConsignments([]);
    setCashClosings([]);
    customersRef.current = [];
    setCustomers([]);
    setParties([]);
    setCustomerAdvances([]);
    setOwnerHandoverPurchases([]);
    setOwnerHandovers([]);
    setCashBankEntries([]);
    setFieldAgents([]);
    setBankAccounts([]);
    setAgentHandovers([]);
    setGodowns([]);
    setStockTransfers([]);
    setPdcCheques([]);
    setSaleOrders([]);
    setCreditDebitNotes([]);
    setPartyPayments([]);
  };

  const handleSelectTab = (tab: AppTab) => {
    if (authSession && !canAccessTab(authSession, tab)) {
      setCurrentTab(getDefaultTabForSession(authSession));
      return;
    }
    if (tab === 'pos') {
      setIsPosOpen(true);
      setIsPosMinimized(false);
      return;
    }
    // If POS is open in full view and user navigates to another module, minimize POS to keep it alive
    if (isPosOpen) {
      setIsPosMinimized(true);
    }
    setCurrentTab(tab);
  };

  // Enforce RBAC route guard whenever authSession or currentTab changes
  useEffect(() => {
    if (authSession && !canAccessTab(authSession, currentTab)) {
      setCurrentTab(getDefaultTabForSession(authSession));
    }
  }, [authSession, currentTab]);

  // Fallback guard: if any legacy code triggers setCurrentTab('pos'), open persistent POS
  useEffect(() => {
    if (currentTab === 'pos') {
      if (!authSession || canAccessTab(authSession, 'pos')) {
        setIsPosOpen(true);
        setIsPosMinimized(false);
      }
      setCurrentTab(getDefaultTabForSession(authSession));
    }
  }, [currentTab, authSession]);

  const handleNavigateToBarcodeStudio = (purchaseId: string, items: BatchPrintItem[]) => {
    if (authSession && !canAccessTab(authSession, 'barcode')) return;
    setBarcodeInitialPurchaseId(purchaseId);
    setBarcodeInitialBatchItems(items);
    setCurrentTab('barcode');
  };

  // Hydrate full IndexedDB datasets & outbox on boot, plus Online/Offline & Reconnect listeners
  useEffect(() => {
    let cancelled = false;
    const unsubSnap = subscribeOfflineSnapshot(() => {
      if (!cancelled) setOfflineSnapshot(getOfflineSnapshot(activeShopIdRef.current));
    });

    // Reconcile local state cleanly if an offline invoice was auto-renumbered or inventory merged on reconnect
    const unsubReconciled = subscribeOutboxInvoiceReconciled(
      (reconciledShopId, originalInvoiceId, reconciledInvoice, reconciledInventory) => {
        if (cancelled || activeShopIdRef.current !== reconciledShopId) return;
        setInvoices((prev) => {
          const withoutOld = prev.filter(
            (inv) => inv.id !== originalInvoiceId && inv.id !== reconciledInvoice.id
          );
          const next = dedupeById<Invoice>([reconciledInvoice, ...withoutOld]);
          next.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          saveStoredInvoices(next);
          return next;
        });
        setActiveInvoice((curr) =>
          curr && curr.id === originalInvoiceId ? reconciledInvoice : curr
        );
        if (reconciledInventory && reconciledInventory.length > 0) {
          const recMap = new Map(reconciledInventory.map((it) => [it.id, it]));
          setInventory((prev) => {
            const next = dedupeById<InventoryItem>(
              prev.map((it) => recMap.get(it.id) || it)
            );
            saveStoredInventory(next);
            return next;
          });
        }
      }
    );

    // Recover any records saved solely in IndexedDB (even if >5MB localStorage quota was reached)
    void hydrateGlobalDataFromIndexedDb().then(({ shops: idbShops, appUsers: idbUsers }) => {
      if (cancelled) return;
      setShops((prev) => dedupeById<ShopTenant>([...prev, ...idbShops]));
      setAppUsers((prev) => dedupeById<AppUserAccount>([...prev, ...idbUsers]));
    });

    const initialShopId = activeShopIdRef.current;
    void hydrateShopDataFromIndexedDb(initialShopId).then((hydrated) => {
      if (cancelled || activeShopIdRef.current !== initialShopId) return;
      applyHydratedShopDatasets(hydrated);
    });

    const tryFlushNow = async () => {
      if (!isBrowserOnline()) return;
      const res = await flushOfflineOutbox();
      if (!cancelled && res.synced > 0) {
        setLastSyncTime(new Date());
        setIsCloudSynced(true);
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      const isEconomy = getCloudSyncMode() === 'economy';
      const hasPending = getOfflineSnapshot().pendingCount > 0;
      if (isEconomy && !hasPending) {
        return;
      }
      void resumeFirestoreNetwork().then(async () => {
        if (hasPending) {
          await tryFlushNow();
        }
      });
    };
    const handleOffline = () => {
      setIsOnline(false);
      setIsCloudSynced(false);
    };
    const handleFocusOrConnectionChange = () => {
      const onlineNow = isBrowserOnline();
      setIsOnline(onlineNow);
      if (!onlineNow) return;
      if (getCloudSyncMode() === 'economy' && getOfflineSnapshot().pendingCount === 0) {
        return;
      }
      void resumeFirestoreNetwork().then(() => tryFlushNow());
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocusOrConnectionChange);
    const navConn = typeof navigator !== 'undefined' ? (navigator as any).connection : undefined;
    navConn?.addEventListener?.('change', handleFocusOrConnectionChange);

    // Always hydrate outbox from IndexedDB BEFORE initial flush check on cold boot
    void hydrateOutboxFromIndexedDb().then(() => {
      if (cancelled) return;
      if (isBrowserOnline() && getOfflineSnapshot().pendingCount > 0) {
        void tryFlushNow();
      }
    });

    const flushInterval = setInterval(() => {
      const onlineNow = isBrowserOnline();
      setIsOnline((prev) => (prev === onlineNow ? prev : onlineNow));
      if (onlineNow && getOfflineSnapshot().pendingCount > 0) {
        void tryFlushNow();
      }
    }, 8000);

    return () => {
      cancelled = true;
      unsubSnap();
      unsubReconciled();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocusOrConnectionChange);
      navConn?.removeEventListener?.('change', handleFocusOrConnectionChange);
      clearInterval(flushInterval);
    };
  }, []);

  // Tab Visibility Idle-Sleep (pauses Firestore network if tab stays hidden > 2 mins to cut cloud reads)
  useEffect(() => {
    let sleepTimer: ReturnType<typeof setTimeout> | null = null;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (sleepTimer) clearTimeout(sleepTimer);
        sleepTimer = setTimeout(() => {
          void pauseFirestoreNetwork();
        }, 120000);
      } else {
        if (sleepTimer) {
          clearTimeout(sleepTimer);
          sleepTimer = null;
        }
        if (!isBrowserOnline()) return;
        if (syncMode === 'live') {
          void resumeFirestoreNetwork().then(() => {
            if (getOfflineSnapshot().pendingCount > 0) {
              return flushOfflineOutbox().then(() => undefined);
            }
          });
        } else if (getOfflineSnapshot().pendingCount > 0) {
          void resumeFirestoreNetwork().then(() => flushOfflineOutbox());
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      if (sleepTimer) clearTimeout(sleepTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncMode]);

  // Enforce Super-Admin-controlled per-shop Cloud Sync Mode (Live vs Economy Low-Read).
  // While logged out (Login screen), keep Live mode active so newly created shops/staff & password updates load immediately.
  useEffect(() => {
    if (!authSession) {
      if (syncMode !== 'live') {
        setCloudSyncMode('live');
      }
      if (isBrowserOnline()) {
        void resumeFirestoreNetwork();
      }
      return;
    }
    const expectedMode: CloudSyncMode =
      authSession.roleType === 'super_admin' && currentTab === 'superadmin'
        ? 'live'
        : activeShop.syncMode === 'economy'
        ? 'economy'
        : 'live';
    if (syncMode === expectedMode) return;
    setCloudSyncMode(expectedMode);
    if (expectedMode === 'economy') {
      void pauseFirestoreNetwork();
    } else if (isBrowserOnline()) {
      void resumeFirestoreNetwork().then(() => flushOfflineOutbox());
    }
  }, [authSession, currentTab, activeShop.id, activeShop.syncMode, syncMode]);

  const handleChangeSyncMode = (mode: CloudSyncMode) => {
    if (authSession?.roleType !== 'super_admin') {
      void rsAlert(
        language === 'bn'
          ? 'Live Auto-Sync এবং Economy (Low Read) মোড শুধুমাত্র Super Admin পরিবর্তন করতে পারবেন।'
          : 'Live Auto-Sync and Economy (Low Read) sync mode can only be changed by Super Admin.',
        language === 'bn' ? 'Super Admin নিয়ন্ত্রিত' : 'Super Admin Controlled'
      );
      return;
    }

    if (currentTab !== 'superadmin' && activeShop) {
      const updatedShop: ShopTenant = {
        ...activeShop,
        syncMode: mode,
        updatedAt: new Date().toISOString(),
      };
      void handleSaveShopTenant(updatedShop, false).then(() => {
        setCloudSyncMode(mode);
        if (mode === 'economy') {
          void pauseFirestoreNetwork();
        } else if (isBrowserOnline()) {
          void resumeFirestoreNetwork().then(() => flushOfflineOutbox());
        }
      });
      return;
    }

    setCloudSyncMode(mode);
    if (mode === 'economy') {
      void pauseFirestoreNetwork();
    } else if (isBrowserOnline()) {
      void resumeFirestoreNetwork().then(() => flushOfflineOutbox());
    }
  };

  const handleManualSyncNow = async () => {
    if (!isBrowserOnline()) {
      void rsAlert(
        language === 'bn'
          ? 'ডিভাইসটি এখন অফলাইন আছে। আপনার সব এন্ট্রি IndexedDB-তে নিরাপদে সেভ করা আছে; ইন্টারনেট আসলেই অটো Cloud-এ চলে যাবে।'
          : 'Device is offline. Your records are safely stored in IndexedDB and will sync automatically when online.',
        language === 'bn' ? 'অফলাইন মোড' : 'Offline Mode'
      );
      return;
    }

    const shopSnapshotId = activeShopIdRef.current;
    const allowedFlushId = authSession?.roleType === 'super_admin' ? null : shopSnapshotId;
    await cleanupObsoleteOutboxMutations();
    const pulled = await pullShopSnapshotOnce(shopSnapshotId, allowedFlushId, {
      roleType: authSession?.roleType,
      userEmail: authSession?.email,
    });
    if (!pulled || activeShopIdRef.current !== shopSnapshotId) return;

    [
      'inventory',
      'invoices',
      'settings',
      'expenses',
      'balanceTransfers',
      'balancePools',
      'repairs',
      'customerDues',
      'purchases',
      'consignments',
      'customers',
      'parties',
      'ownerHandoverPurchases',
      'ownerHandovers',
      'cashBankEntries',
      'fieldAgents',
      'bankAccounts',
      'agentHandovers',
      'usedPhones',
      'customerAdvances',
      'cashClosings',
      'godowns',
      'stockTransfers',
      'pdcCheques',
      'saleOrders',
      'creditDebitNotes',
      'partyPayments',
    ].forEach((c) => remoteSyncedCollectionsRef.current.add(c));

    if (pulled.shopTenants.length > 0) {
      setShops((prev) => {
        const merged = mergeLocalAndRemoteById(
          prev,
          pulled.shopTenants,
          getDeletedShopTenantIds(),
          getPendingOutboxIdsFor('__global__', 'shopTenants')
        );
        merged.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
        saveStoredShopTenants(merged);
        return merged;
      });
    }
    if (pulled.appUsers.length > 0 || authSession?.roleType !== 'shop_staff') {
      setAppUsers((prev) => {
        const merged = mergeLocalAndRemoteById(
          prev,
          pulled.appUsers,
          getDeletedAppUserIds(),
          getPendingOutboxIdsFor('__global__', 'appUsers')
        );
        saveStoredAppUsers(merged);
        return merged;
      });
    }
    setInventory((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.inventory,
        getDeletedInventoryIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'inventory')
      );
      saveStoredInventory(merged);
      return merged;
    });
    setInvoices((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.invoices,
        getDeletedInvoiceIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'invoices')
      );
      merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      saveStoredInvoices(merged);
      return merged;
    });
    if (pulled.settings && !getPendingOutboxIdsFor(shopSnapshotId, 'settings').has('shop_settings')) {
      setSettings(pulled.settings);
      saveStoredSettings(pulled.settings);
    }
    if (typeof pulled.globalPublicVerifyUrl === 'string') {
      setGlobalPublicVerifyUrl(pulled.globalPublicVerifyUrl);
    }
    setExpenses((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.expenses,
        getDeletedExpenseIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'expenses')
      );
      saveStoredExpenses(merged);
      return merged;
    });
    setBalanceTransfers((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.balanceTransfers,
        getDeletedTransferIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'balanceTransfers')
      );
      saveStoredBalanceTransfers(merged);
      return merged;
    });
    if (
      pulled.balancePools &&
      !getPendingOutboxIdsFor(shopSnapshotId, 'balancePools').has('main_pools')
    ) {
      setBalancePools(pulled.balancePools);
      saveStoredBalancePools(pulled.balancePools);
    }
    setRepairs((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.repairs,
        getDeletedRepairIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'repairs')
      );
      saveStoredRepairs(merged);
      return merged;
    });
    setCustomerDues((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.customerDues,
        getDeletedDueIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'customerDues')
      );
      saveStoredCustomerDues(merged);
      return merged;
    });
    setPurchases((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.purchases,
        getDeletedPurchaseIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'purchases')
      );
      merged.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
      saveStoredPurchases(merged);
      return merged;
    });
    setConsignments((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.consignments,
        getDeletedConsignmentIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'consignments')
      );
      saveStoredConsignments(merged);
      return merged;
    });
    setCustomers((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.customers,
        getDeletedCustomerIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'customers')
      );
      customersRef.current = merged;
      saveStoredCustomers(merged);
      return merged;
    });
    setParties((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.parties,
        getDeletedPartyIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'parties')
      );
      saveStoredParties(merged);
      return merged;
    });
    setOwnerHandoverPurchases((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.ownerHandoverPurchases,
        getDeletedOwnerHandoverPurchaseIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'ownerHandoverPurchases')
      );
      saveStoredOwnerHandoverPurchases(merged);
      return merged;
    });
    setOwnerHandovers((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.ownerHandovers,
        getDeletedOwnerHandoverIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'ownerHandovers')
      );
      saveStoredOwnerHandovers(merged);
      return merged;
    });
    setCashBankEntries((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.cashBankEntries,
        getDeletedCashBankEntryIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'cashBankEntries')
      );
      saveStoredCashBankEntries(merged);
      return merged;
    });
    setFieldAgents((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.fieldAgents,
        getDeletedFieldAgentIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'fieldAgents')
      );
      saveStoredFieldAgents(merged);
      return merged;
    });
    setBankAccounts((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.bankAccounts || [],
        getDeletedBankAccountIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'bankAccounts')
      );
      saveStoredBankAccounts(merged);
      return merged;
    });
    setAgentHandovers((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.agentHandovers || [],
        getDeletedAgentHandoverIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'agentHandovers')
      );
      merged.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
      saveStoredAgentHandovers(merged);
      return merged;
    });
    setUsedPhones((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.usedPhones,
        getDeletedUsedPhoneIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'usedPhones')
      );
      saveStoredUsedPhones(merged);
      return merged;
    });
    setCustomerAdvances((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.customerAdvances,
        getDeletedCustomerAdvanceIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'customerAdvances')
      );
      saveStoredCustomerAdvances(merged);
      return merged;
    });
    setCashClosings((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.cashClosings || [],
        getDeletedCashClosingIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'cashClosings')
      );
      merged.sort(
        (a, b) =>
          new Date(b.closedAt || b.date).getTime() - new Date(a.closedAt || a.date).getTime()
      );
      saveStoredCashClosings(merged);
      return merged;
    });
    setGodowns((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.godowns || [],
        getDeletedGodownIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'godowns')
      );
      saveStoredGodowns(merged);
      return merged;
    });
    setStockTransfers((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.stockTransfers || [],
        getDeletedStockTransferIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'stockTransfers')
      );
      merged.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredStockTransfers(merged);
      return merged;
    });
    setPdcCheques((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.pdcCheques || [],
        getDeletedPdcChequeIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'pdcCheques')
      );
      merged.sort((a, b) =>
        (b.dueDate || b.issueDate || '').localeCompare(a.dueDate || a.issueDate || '')
      );
      saveStoredPdcCheques(merged);
      return merged;
    });
    setSaleOrders((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.saleOrders || [],
        getDeletedSaleOrderIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'saleOrders')
      );
      merged.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredSaleOrders(merged);
      return merged;
    });
    setCreditDebitNotes((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.creditDebitNotes || [],
        getDeletedCreditDebitNoteIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'creditDebitNotes')
      );
      merged.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredCreditDebitNotes(merged);
      return merged;
    });
    setPartyPayments((prev) => {
      const merged = mergeLocalAndRemoteById(
        prev,
        pulled.partyPayments || [],
        getDeletedPartyPaymentIds(),
        getPendingOutboxIdsFor(shopSnapshotId, 'partyPayments')
      );
      merged.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredPartyPayments(merged);
      return merged;
    });

    setOfflineSnapshot(getOfflineSnapshot(shopSnapshotId));
    setIsCloudSynced(true);
    setLastSyncTime(new Date());
  };

  const handlePushMissingLocalToCloud = async (): Promise<{
    pushedTotal: number;
    pushedInvoices: number;
    pushedOther: number;
  }> => {
    const shopSnapshotId = activeShopIdRef.current;
    if (!isBrowserOnline()) {
      void rsAlert(
        language === 'bn'
          ? 'ক্লাউডে পাঠাতে ইন্টারনেট সংযোগ প্রয়োজন।'
          : 'Internet connection is required to push local records to Cloud.',
        language === 'bn' ? 'অফলাইন' : 'Offline'
      );
      return { pushedTotal: 0, pushedInvoices: 0, pushedOther: 0 };
    }
    const res = await pushMissingLocalRecordsToCloud({
      targetShopId: shopSnapshotId,
      scanOrphanedShopCaches: shopSnapshotId === DEFAULT_MAIN_SHOP_ID,
      localDatasets: {
        inventory,
        invoices,
        expenses,
        balanceTransfers,
        repairs,
        customerDues,
        purchases,
        usedPhones,
        consignments,
        customers,
        parties,
        customerAdvances,
        ownerHandoverPurchases,
        ownerHandovers,
        cashBankEntries,
        bankAccounts,
        fieldAgents,
        agentHandovers,
        cashClosings,
        godowns,
        stockTransfers,
        pdcCheques,
        saleOrders,
        creditDebitNotes,
        partyPayments,
      },
    });
    await cleanupObsoleteOutboxMutations();
    await handleManualSyncNow();
    return res;
  };

  // Re-lock old pre-security localStorage sessions cleanly when online without an active Firebase Auth token
  useEffect(() => {
    if (!authSession || !firebaseAuthReady || !isOnline) return;
    if (!firebaseAuthUser) {
      setAuthLockNotice(
        language === 'bn'
          ? 'ক্লাউড সিঙ্ক নিরাপদ রাখতে অনুগ্রহ করে একবার পুনরায় লগইন করুন।'
          : 'Security update applied — please sign in once to reconnect Cloud Sync.'
      );
      saveStoredAuthSession(null);
      setOutboxAllowedShopId(null);
      resetShopWorkspaceInMemory();
      setAuthSession(null);
    }
  }, [authSession, firebaseAuthReady, firebaseAuthUser, isOnline, language]);

  // Global Subscriptions: 10-Shop Registry & Multi-Role App Users
  // Strictly requires active login + Firebase Auth token; queries are role/shop scoped for non-SuperAdmin accounts.
  useEffect(() => {
    const shouldListenGlobal =
      isOnline &&
      Boolean(authSession) &&
      Boolean(firebaseAuthUser) &&
      (authSession!.roleType === 'super_admin' || syncMode !== 'economy');
    if (!shouldListenGlobal || !authSession) {
      setRegistryServerReady({ shops: false, users: false });
      return;
    }

    const isSuper = authSession.roleType === 'super_admin';
    const tenantSubOptions = isSuper
      ? undefined
      : { shopId: authSession.assignedShopId || activeShopId };
    const userSubOptions = isSuper
      ? undefined
      : authSession.roleType === 'shop_admin'
      ? { shopId: authSession.assignedShopId || activeShopId }
      : { email: authSession.email };

    const unsubTenants = subscribeToShopTenants(
      (remoteShops, meta) => {
        if (!remoteShops) return;
        const deletedIds = getDeletedShopTenantIds();
        const protectedIds = getPendingOutboxIdsFor('__global__', 'shopTenants');
        setShops((prevLocal) => {
          const merged = mergeLocalAndRemoteById(prevLocal, remoteShops, deletedIds, protectedIds);
          if (isSuper && !merged.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)) {
            merged.unshift(getDefaultMainShopTenant());
          }
          merged.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
          saveStoredShopTenants(merged);
          return merged;
        });
        if (isSuper && !meta?.fromCache) {
          setRegistryServerReady((prev) => (prev.shops ? prev : { ...prev, shops: true }));
        }
      },
      (err) => {
        console.warn('[Firestore Sub ShopTenants Warning]', err);
      },
      tenantSubOptions
    );

    const unsubUsers = subscribeToAppUsers(
      (remoteUsers, meta) => {
        if (!remoteUsers) return;
        const deletedIds = getDeletedAppUserIds();
        const protectedIds = getPendingOutboxIdsFor('__global__', 'appUsers');
        setAppUsers((prevLocal) => {
          const merged = mergeLocalAndRemoteById(prevLocal, remoteUsers, deletedIds, protectedIds);
          saveStoredAppUsers(merged);
          return merged;
        });
        if (isSuper && !meta?.fromCache) {
          setRegistryServerReady((prev) => (prev.users ? prev : { ...prev, users: true }));
        }
      },
      (err) => {
        console.warn('[Firestore Sub AppUsers Warning]', err);
      },
      userSubOptions
    );

    return () => {
      unsubTenants();
      unsubUsers();
    };
  }, [
    authSession?.roleType,
    authSession?.assignedShopId,
    authSession?.email,
    activeShopId,
    firebaseAuthUser?.uid,
    syncMode,
    isOnline,
  ]);

  // Synchronize /userAccess directory and enable strict enforcement once Super Admin server snapshots settle
  useEffect(() => {
    if (
      !isOnline ||
      !authSession ||
      authSession.roleType !== 'super_admin' ||
      !firebaseAuthUser ||
      firebaseAuthUser.email !== SUPER_ADMIN_EMAIL.toLowerCase() ||
      !registryServerReady.shops ||
      !registryServerReady.users
    ) {
      return;
    }
    const sig =
      shops.map((s) => `${s.id}:${s.status}:${(s.ownerEmail || '').toLowerCase()}`).join('|') +
      '::' +
      appUsers.map((u) => `${u.id}:${u.shopId}:${u.roleType}:${u.status}:${(u.email || '').toLowerCase()}`).join('|');
    if (lastAuthDirectorySigRef.current === sig) return;
    lastAuthDirectorySigRef.current = sig;

    const timer = window.setTimeout(() => {
      void syncAuthDirectoryFromRegistry(shops, appUsers).catch((err) => {
        console.warn('[Auth Directory Sync Warning]', err);
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [isOnline, authSession, firebaseAuthUser, registryServerReady, shops, appUsers]);

  // Global Super Admin VAT Verification URL Listener (authenticated only; paused in Economy shop mode)
  useEffect(() => {
    const shouldListenVerifyConfig =
      isOnline &&
      Boolean(authSession) &&
      Boolean(firebaseAuthUser) &&
      (syncMode === 'live' ||
        (authSession!.roleType === 'super_admin' && currentTab === 'superadmin'));
    if (!shouldListenVerifyConfig) return;
    const unsubVerifyConfig = subscribeToGlobalVerifyConfig(
      (url) => {
        setGlobalPublicVerifyUrl(url);
      },
      (err) => {
        console.warn('[Firestore Global Verify Config Warning]', err);
      }
    );
    return () => {
      unsubVerifyConfig();
    };
  }, [isOnline, authSession, firebaseAuthUser, syncMode, currentTab]);

  // Fetch the issuing shop's public name & logo when a customer scans a VAT QR link (?v=...&s=<shopId>)
  useEffect(() => {
    if (!publicVerifyData || !publicVerifyShopId || !isOnline) return;
    let cancelled = false;
    fetchPublicShopBranding(publicVerifyShopId)
      .then((branding) => {
        if (!cancelled && branding) {
          setPublicVerifyBranding(branding);
        }
      })
      .catch(() => {
        // fallback gracefully to decoded token shopName
      });
    return () => {
      cancelled = true;
    };
  }, [publicVerifyData, publicVerifyShopId, isOnline]);

  // Legacy Shop 1 email auto-override removed so Primary S1 identity cannot be overwritten.

  // Periodic 60-second clock tick for live shop license expiry checks
  useEffect(() => {
    const timer = setInterval(() => {
      setLicenseTick(Date.now());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  // Auto-revoke session if Super Admin email changed, non-SuperAdmin user is deactivated, shop suspended, license expired, or shop ID mismatched;
  // also live-sync staff role/permission changes immediately without requiring manual re-login.
  useEffect(() => {
    if (!authSession) return;
    if (authSession.roleType === 'super_admin') {
      if ((authSession.email || '').trim().toLowerCase() !== SUPER_ADMIN_EMAIL.toLowerCase()) {
        void signOutFirebaseAuth();
        saveStoredAuthSession(null);
        resetShopWorkspaceInMemory();
        setAuthSession(null);
      }
      return;
    }
    const assignedShop = shops.find((s) => s.id === authSession.assignedShopId);
    if (assignedShop && assignedShop.status === 'suspended') {
      setAuthLockNotice(
        `Shop "${assignedShop.shopName}" is currently suspended. All shop data is safely preserved — contact Super Admin to reactivate.`
      );
      void signOutFirebaseAuth();
      saveStoredAuthSession(null);
      resetShopWorkspaceInMemory();
      setAuthSession(null);
      return;
    }
    if (assignedShop && isShopLicenseExpired(assignedShop, licenseTick)) {
      setAuthLockNotice(formatLicenseExpiryNotice(assignedShop));
      void signOutFirebaseAuth();
      saveStoredAuthSession(null);
      resetShopWorkspaceInMemory();
      setAuthSession(null);
      return;
    }
    if (authSession.assignedShopId && authSession.activeShopId !== authSession.assignedShopId) {
      const lockedSession: AuthSession = { ...authSession, activeShopId: authSession.assignedShopId };
      saveStoredAuthSession(lockedSession);
      reloadShopStateFromStorage(authSession.assignedShopId);
      setAuthSession(lockedSession);
      return;
    }
    if (authSession.userId !== 'shop1-legacy-admin') {
      const account = appUsers.find((u) => u.id === authSession.userId);
      if (account) {
        if (account.status !== 'active' || account.shopId !== authSession.assignedShopId) {
          void signOutFirebaseAuth();
          saveStoredAuthSession(null);
          resetShopWorkspaceInMemory();
          setAuthSession(null);
          return;
        }
        const nextTabsJson = JSON.stringify(account.allowedTabs || []);
        const curTabsJson = JSON.stringify(authSession.allowedTabs || []);
        const nextPermsJson = JSON.stringify(account.permissions || {});
        const curPermsJson = JSON.stringify(authSession.permissions || {});
        if (
          nextTabsJson !== curTabsJson ||
          nextPermsJson !== curPermsJson ||
          account.name !== authSession.name ||
          account.roleTitle !== authSession.roleTitle ||
          account.rolePreset !== authSession.rolePreset
        ) {
          const updatedSession: AuthSession = {
            ...authSession,
            name: account.name,
            rolePreset: account.rolePreset,
            roleTitle: account.roleTitle,
            allowedTabs: account.allowedTabs,
            permissions: account.permissions,
          };
          saveStoredAuthSession(updatedSession);
          setAuthSession(updatedSession);
        }
      }
    }
  }, [authSession, shops, appUsers, licenseTick]);

  // Initialize shop-scoped data and real-time Firestore synchronization for ACTIVE SHOP ONLY
  useEffect(() => {
    if (!isAuthenticated) return;

    const subShopId = activeShopId;
    remoteSyncedCollectionsRef.current.clear();
    setActiveStorageShopId(subShopId);
    setActiveFirebaseShopId(subShopId);

    // Clean up obsolete legacy v1 tombstone key only (never wipe real v2 admin delete tombstones)
    try {
      localStorage.removeItem('bulbul_deleted_invoices_v1');
    } catch {
      // ignore
    }

    // In Economy (Low-Read) Mode, Offline state, or before Firebase Auth resolves, do NOT attach live listeners
    if (syncMode === 'economy') {
      if (getOfflineSnapshot().pendingCount === 0) {
        void pauseFirestoreNetwork();
      }
      return;
    }
    if (!isOnline || !firebaseAuthUser) {
      return;
    }

    void resumeFirestoreNetwork();

    // 1. Mark legacy purge migration version without deleting any invoices
    if (subShopId === DEFAULT_MAIN_SHOP_ID) {
      purgeLegacyMockData().catch((err) => {
        console.warn('[Firestore Purge Legacy]', err);
      });
    }

    // 2. Real-time Subscription: Inventory collection
    const unsubInventory = subscribeToInventory(
      (remoteItems, meta) => {
        if (!remoteItems || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('inventory');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setInventory((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteItems,
            getDeletedInventoryIds(),
            getPendingOutboxIdsFor(subShopId, 'inventory'),
            meta
          );
          saveStoredInventory(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Inventory Error]', err);
        if (activeShopIdRef.current === subShopId) setIsCloudSynced(false);
      }
    );

    // 3. Real-time Subscription: Invoices collection
    const unsubInvoices = subscribeToInvoices(
      (remoteInvoices, meta) => {
        if (!remoteInvoices || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('invoices');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setInvoices((prevLocal) => {
          const deletedIds = getDeletedInvoiceIds();
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteInvoices,
            deletedIds,
            getPendingOutboxIdsFor(subShopId, 'invoices'),
            meta
          );
          merged.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          saveStoredInvoices(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Invoices Error]', err);
        if (activeShopIdRef.current === subShopId) setIsCloudSynced(false);
      }
    );

    // 4. Real-time Subscription: Settings document
    const unsubSettings = subscribeToSettings(
      (savedSettings) => {
        if (activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('settings');
        if (savedSettings) {
          const hasPendingSettings = getPendingOutboxIdsFor(subShopId, 'settings').has('shop_settings');
          const recentSave = lastLocalSettingsSaveRef.current;
          const isRecentLocalSave =
            recentSave.shopId === subShopId && Date.now() - recentSave.ts < 15000;
          const localUpdatedAt = settingsRef.current?.updatedAt || '';
          const remoteUpdatedAt = savedSettings.updatedAt || '';

          if (
            hasPendingSettings ||
            (isRecentLocalSave && localUpdatedAt && (!remoteUpdatedAt || remoteUpdatedAt < localUpdatedAt))
          ) {
            setIsCloudSynced(true);
            setLastSyncTime(new Date());
            return;
          }

          settingsLoadedShopIdRef.current = subShopId;
          setSettings(savedSettings);
          saveStoredSettings(savedSettings, subShopId);
          if (savedSettings.language && (savedSettings.language === 'en' || savedSettings.language === 'bn')) {
            setLanguage(savedSettings.language);
            saveStoredLanguage(savedSettings.language);
          }
        }
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
      },
      (err) => {
        console.error('[Firestore Sub Settings Error]', err);
      }
    );

    // 5. Real-time Subscription: Expenses collection
    const unsubExpenses = subscribeToExpenses(
      (remoteExpenses, meta) => {
        if (!remoteExpenses || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('expenses');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setExpenses((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteExpenses,
            getDeletedExpenseIds(),
            getPendingOutboxIdsFor(subShopId, 'expenses'),
            meta
          );
          saveStoredExpenses(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Expenses Error]', err);
      }
    );

    // 6. Real-time Subscription: Balance Transfers collection
    const unsubTransfers = subscribeToBalanceTransfers(
      (remoteTransfers, meta) => {
        if (!remoteTransfers || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('balanceTransfers');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setBalanceTransfers((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteTransfers,
            getDeletedTransferIds(),
            getPendingOutboxIdsFor(subShopId, 'balanceTransfers'),
            meta
          );
          saveStoredBalanceTransfers(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Transfers Error]', err);
      }
    );

    // 7. Real-time Subscription: Balance Pools document
    const unsubPools = subscribeToBalancePools(
      (remotePools) => {
        if (!remotePools || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('balancePools');
        if (getPendingOutboxIdsFor(subShopId, 'balancePools').has('main_pools')) {
          return;
        }
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setBalancePools(remotePools);
        saveStoredBalancePools(remotePools);
      },
      (err) => {
        console.error('[Firestore Sub Pools Error]', err);
      }
    );

    // 8. Real-time Subscription: Repairs collection
    const unsubRepairs = subscribeToRepairs(
      (remoteRepairs, meta) => {
        if (!remoteRepairs || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('repairs');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setRepairs((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteRepairs,
            getDeletedRepairIds(),
            getPendingOutboxIdsFor(subShopId, 'repairs'),
            meta
          );
          saveStoredRepairs(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Repairs Error]', err);
      }
    );

    // 9. Real-time Subscription: Customer Dues collection
    const unsubDues = subscribeToCustomerDues(
      (remoteDues, meta) => {
        if (!remoteDues || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('customerDues');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setCustomerDues((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteDues,
            getDeletedDueIds(),
            getPendingOutboxIdsFor(subShopId, 'customerDues'),
            meta
          );
          saveStoredCustomerDues(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Customer Dues Error]', err);
      }
    );

    // 10. Real-time Subscription: Purchases collection
    const unsubPurchases = subscribeToPurchases(
      (remotePurchases, meta) => {
        if (!remotePurchases || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('purchases');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setPurchases((prevLocal) => {
          const deletedIds = getDeletedPurchaseIds();
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remotePurchases,
            deletedIds,
            getPendingOutboxIdsFor(subShopId, 'purchases'),
            meta
          );
          merged.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
          saveStoredPurchases(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Purchases Error]', err);
      }
    );

    // 11. Real-time Subscription: Consignments collection
    const unsubConsignments = subscribeToConsignments(
      (remoteConsignments, meta) => {
        if (!remoteConsignments || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('consignments');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setConsignments((prevLocal) => {
          const deletedIds = getDeletedConsignmentIds();
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteConsignments,
            deletedIds,
            getPendingOutboxIdsFor(subShopId, 'consignments'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredConsignments(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Consignments Error]', err);
      }
    );

    // 12. Real-time Subscription: Customers collection
    const unsubCustomers = subscribeToCustomers(
      (remoteCustomers, meta) => {
        if (!remoteCustomers || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('customers');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setCustomers((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteCustomers,
            getDeletedCustomerIds(),
            getPendingOutboxIdsFor(subShopId, 'customers'),
            meta
          );
          customersRef.current = merged;
          saveStoredCustomers(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Customers Error]', err);
      }
    );

    // 13. Real-time Subscription: Parties collection
    const unsubParties = subscribeToParties(
      (remoteParties, meta) => {
        if (!remoteParties || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('parties');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setParties((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteParties,
            getDeletedPartyIds(),
            getPendingOutboxIdsFor(subShopId, 'parties'),
            meta
          );
          saveStoredParties(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Parties Error]', err);
      }
    );

    // 14. Real-time Subscription: Owner Handover Purchases
    const unsubHandoverPurchases = subscribeToOwnerHandoverPurchases(
      (remoteItems, meta) => {
        if (!remoteItems || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('ownerHandoverPurchases');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setOwnerHandoverPurchases((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteItems,
            getDeletedOwnerHandoverPurchaseIds(),
            getPendingOutboxIdsFor(subShopId, 'ownerHandoverPurchases'),
            meta
          );
          saveStoredOwnerHandoverPurchases(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub OwnerHandoverPurchases Error]', err);
      }
    );

    // 15. Real-time Subscription: Owner Handover Settlements
    const unsubHandovers = subscribeToOwnerHandovers(
      (remoteItems, meta) => {
        if (!remoteItems || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('ownerHandovers');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setOwnerHandovers((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteItems,
            getDeletedOwnerHandoverIds(),
            getPendingOutboxIdsFor(subShopId, 'ownerHandovers'),
            meta
          );
          saveStoredOwnerHandovers(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub OwnerHandovers Error]', err);
      }
    );

    // 16. Real-time Subscription: Cash & Bank Entries
    const unsubCashBankEntries = subscribeToCashBankEntries(
      (remoteItems, meta) => {
        if (!remoteItems || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('cashBankEntries');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setCashBankEntries((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteItems,
            getDeletedCashBankEntryIds(),
            getPendingOutboxIdsFor(subShopId, 'cashBankEntries'),
            meta
          );
          saveStoredCashBankEntries(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub CashBankEntries Error]', err);
      }
    );

    // 17. Real-time Subscription: Field Sale Agents & Staff
    const unsubFieldAgents = subscribeToFieldAgents(
      (remoteAgents, meta) => {
        if (!remoteAgents || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('fieldAgents');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setFieldAgents((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteAgents,
            getDeletedFieldAgentIds(),
            getPendingOutboxIdsFor(subShopId, 'fieldAgents'),
            meta
          );
          saveStoredFieldAgents(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub FieldAgents Error]', err);
      }
    );

    // 18. Real-time Subscription: Used Phone / Trade-In History
    const unsubUsedPhones = subscribeToUsedPhones(
      (remoteUsedPhones, meta) => {
        if (!remoteUsedPhones || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('usedPhones');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setUsedPhones((prevLocal) => {
          const deletedIds = getDeletedUsedPhoneIds();
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteUsedPhones,
            deletedIds,
            getPendingOutboxIdsFor(subShopId, 'usedPhones'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredUsedPhones(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub UsedPhones Error]', err);
      }
    );

    // 19. Real-time Subscription: Customer Advances History
    const unsubCustomerAdvances = subscribeToCustomerAdvances(
      (remoteAdvances, meta) => {
        if (!remoteAdvances || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('customerAdvances');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setCustomerAdvances((prevLocal) => {
          const deletedIds = getDeletedCustomerAdvanceIds();
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteAdvances,
            deletedIds,
            getPendingOutboxIdsFor(subShopId, 'customerAdvances'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredCustomerAdvances(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub CustomerAdvances Error]', err);
      }
    );

    // 20. Real-time Subscription: Daily Cash Closings (Z-Closing)
    const unsubCashClosings = subscribeToCashClosings(
      (remoteClosings, meta) => {
        if (!remoteClosings || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('cashClosings');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setCashClosings((prevLocal) => {
          const deletedIds = getDeletedCashClosingIds();
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteClosings,
            deletedIds,
            getPendingOutboxIdsFor(subShopId, 'cashClosings'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.closedAt || b.date).getTime() - new Date(a.closedAt || a.date).getTime()
          );
          saveStoredCashClosings(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub CashClosings Error]', err);
      }
    );

    // 21. Real-time Subscription: Shop Bank Accounts
    const unsubBankAccounts = subscribeToBankAccounts(
      (remoteAccounts, meta) => {
        if (!remoteAccounts || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('bankAccounts');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setBankAccounts((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteAccounts,
            getDeletedBankAccountIds(),
            getPendingOutboxIdsFor(subShopId, 'bankAccounts'),
            meta
          );
          saveStoredBankAccounts(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub BankAccounts Error]', err);
      }
    );

    // 22. Real-time Subscription: Field Agent Cash Handovers
    const unsubAgentHandovers = subscribeToAgentHandovers(
      (remoteHandovers, meta) => {
        if (!remoteHandovers || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('agentHandovers');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setAgentHandovers((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteHandovers,
            getDeletedAgentHandoverIds(),
            getPendingOutboxIdsFor(subShopId, 'agentHandovers'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredAgentHandovers(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub AgentHandovers Error]', err);
      }
    );

    // 23. Real-time Subscription: Godowns (Warehouses)
    const unsubGodowns = subscribeToGodowns(
      (remoteGodowns, meta) => {
        if (!remoteGodowns || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('godowns');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setGodowns((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteGodowns,
            getDeletedGodownIds(),
            getPendingOutboxIdsFor(subShopId, 'godowns'),
            meta
          );
          saveStoredGodowns(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub Godowns Error]', err);
      }
    );

    // 24. Real-time Subscription: Godown Stock Transfers
    const unsubStockTransfers = subscribeToStockTransfers(
      (remoteTransfers, meta) => {
        if (!remoteTransfers || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('stockTransfers');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setStockTransfers((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteTransfers,
            getDeletedStockTransferIds(),
            getPendingOutboxIdsFor(subShopId, 'stockTransfers'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredStockTransfers(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub StockTransfers Error]', err);
      }
    );

    // 25. Real-time Subscription: Post-Dated Cheques (PDC Register)
    const unsubPdcCheques = subscribeToPdcCheques(
      (remoteCheques, meta) => {
        if (!remoteCheques || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('pdcCheques');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setPdcCheques((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteCheques,
            getDeletedPdcChequeIds(),
            getPendingOutboxIdsFor(subShopId, 'pdcCheques'),
            meta
          );
          merged.sort((a, b) =>
            (b.dueDate || b.issueDate || '').localeCompare(a.dueDate || a.issueDate || '')
          );
          saveStoredPdcCheques(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub PdcCheques Error]', err);
      }
    );

    // 26. Real-time Subscription: Sale Orders / Quotations
    const unsubSaleOrders = subscribeToSaleOrders(
      (remoteOrders, meta) => {
        if (!remoteOrders || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('saleOrders');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setSaleOrders((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteOrders,
            getDeletedSaleOrderIds(),
            getPendingOutboxIdsFor(subShopId, 'saleOrders'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredSaleOrders(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub SaleOrders Error]', err);
      }
    );

    // 27. Real-time Subscription: Credit & Debit Notes
    const unsubCreditDebitNotes = subscribeToCreditDebitNotes(
      (remoteNotes, meta) => {
        if (!remoteNotes || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('creditDebitNotes');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setCreditDebitNotes((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remoteNotes,
            getDeletedCreditDebitNoteIds(),
            getPendingOutboxIdsFor(subShopId, 'creditDebitNotes'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredCreditDebitNotes(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub CreditDebitNotes Error]', err);
      }
    );

    // 28. Real-time Subscription: Party Payments (Payment In / Payment Out)
    const unsubPartyPayments = subscribeToPartyPayments(
      (remotePayments, meta) => {
        if (!remotePayments || activeShopIdRef.current !== subShopId) return;
        remoteSyncedCollectionsRef.current.add('partyPayments');
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
        setPartyPayments((prevLocal) => {
          const merged = mergeLocalAndRemoteById(
            prevLocal,
            remotePayments,
            getDeletedPartyPaymentIds(),
            getPendingOutboxIdsFor(subShopId, 'partyPayments'),
            meta
          );
          merged.sort(
            (a, b) =>
              new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
          );
          saveStoredPartyPayments(merged);
          return merged;
        });
      },
      (err) => {
        console.error('[Firestore Sub PartyPayments Error]', err);
      }
    );

    return () => {
      unsubInventory();
      unsubInvoices();
      unsubSettings();
      unsubExpenses();
      unsubTransfers();
      unsubPools();
      unsubRepairs();
      unsubDues();
      unsubPurchases();
      unsubConsignments();
      unsubCustomers();
      unsubParties();
      unsubHandoverPurchases();
      unsubHandovers();
      unsubCashBankEntries();
      unsubFieldAgents();
      unsubBankAccounts();
      unsubAgentHandovers();
      unsubUsedPhones();
      unsubCustomerAdvances();
      unsubCashClosings();
      unsubGodowns();
      unsubStockTransfers();
      unsubPdcCheques();
      unsubSaleOrders();
      unsubCreditDebitNotes();
      unsubPartyPayments();
    };
  }, [isAuthenticated, activeShopId, syncMode, isOnline, firebaseAuthUser?.uid]);

  // Save inventory changes (Add/Edit) - updates locally and pushes to Firestore
  const handleSaveInventoryItem = async (item: InventoryItem) => {
    const canModifyStockFromFlow =
      actionPermissions.canEditPrices ||
      canAccessTab(authSession, 'purchases') ||
      canAccessTab(authSession, 'consignment') ||
      canAccessTab(authSession, 'tradein');
    if (!canModifyStockFromFlow) {
      void rsAlert(
        'Permission denied: Your role does not allow adding or editing inventory items.',
        'Permission Denied'
      );
      return;
    }
    removeDeletedId(item.id);
    const prevExisting = inventory.find((i) => i.id === item.id);
    const nowIso = new Date().toISOString();
    const dedupedImeis = Array.from(
      new Set((item.imeiList || []).map((im) => im.trim()).filter(Boolean))
    );
    const updatedItem = normalizeItemLocationData({
      ...item,
      imeiList: dedupedImeis,
      updatedAt: nowIso,
    });

    setInventory((prev) => {
      const exists = prev.some((i) => i.id === updatedItem.id);
      const updated = dedupeById<InventoryItem>(
        exists ? prev.map((i) => (i.id === updatedItem.id ? updatedItem : i)) : [updatedItem, ...prev]
      );
      saveStoredInventory(updated);
      return updated;
    });

    // If a brand-new item was created with initial Godown stock split, record audit transfer entries
    const initialGodownTransfers: StockTransferRecord[] = [];
    if (!prevExisting && getItemGodownTotal(updatedItem) > 0) {
      let existingRefList = [...stockTransfers];
      Object.entries(updatedItem.godownStocks || {}).forEach(([gid, gQty]) => {
        if (gQty <= 0) return;
        const trfId = generateNextStockTransferId(existingRefList);
        const rec: StockTransferRecord = {
          id: trfId,
          date: nowIso,
          productId: updatedItem.id,
          productName: updatedItem.name,
          brand: updatedItem.brand,
          category: updatedItem.category,
          fromLocationId: MAIN_SHOWROOM_ID,
          fromLocationName: MAIN_SHOWROOM_LABEL,
          toLocationId: gid,
          toLocationName: getLocationLabel(gid, godowns),
          quantity: gQty,
          ...(updatedItem.godownImeis?.[gid]?.length
            ? { imeis: updatedItem.godownImeis[gid] }
            : {}),
          transferType: 'purchase_split',
          referenceId: updatedItem.id,
          transferredBy: authSession?.displayName || 'Admin',
          notes: `Initial stock split (${getItemMainShowroomQty(updatedItem)} Main + ${gQty} ${getLocationLabel(gid, godowns)})`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        initialGodownTransfers.push(rec);
        existingRefList = [rec, ...existingRefList];
      });
      if (initialGodownTransfers.length > 0) {
        setStockTransfers((prev) => {
          const merged = dedupeById([...initialGodownTransfers, ...prev]);
          saveStoredStockTransfers(merged);
          return merged;
        });
      }
    }

    // If this inventory item belongs to a consignment, sync stock/price edits back
    const { nextConsignments, changedConsignment } = syncInventoryEditToConsignments(
      consignments,
      updatedItem
    );
    if (changedConsignment) {
      setConsignments(nextConsignments);
      saveStoredConsignments(nextConsignments);
    }

    // Sync to Cloud Firestore in real-time
    try {
      await syncSaveInventoryItem(updatedItem);
      if (initialGodownTransfers.length > 0) {
        await Promise.all(initialGodownTransfers.map((rec) => syncSaveStockTransfer(rec)));
      }
      if (changedConsignment) {
        await syncSaveConsignment(changedConsignment);
      }
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Sync Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Bulk import inventory items (CSV / Excel) with batch Cloud/Outbox sync
  const handleBulkImportInventory = async (itemsToUpsert: InventoryItem[]) => {
    if (!actionPermissions.canEditPrices) {
      void rsAlert(
        'Permission denied: Your role does not allow importing or editing inventory items.',
        'Permission Denied'
      );
      return;
    }
    if (!itemsToUpsert || itemsToUpsert.length === 0) return;

    const nowIso = new Date().toISOString();
    const normalizedItems = itemsToUpsert.map((item) => {
      removeDeletedId(item.id);
      const dedupedImeis = Array.from(
        new Set((item.imeiList || []).map((im) => im.trim()).filter(Boolean))
      );
      return normalizeItemLocationData({
        ...item,
        imeiList: dedupedImeis,
        updatedAt: item.updatedAt || nowIso,
      });
    });

    setInventory((prev) => {
      const incomingMap = new Map(normalizedItems.map((it) => [it.id, it]));
      const keptExisting = prev.filter((it) => !incomingMap.has(it.id));
      const updated = dedupeById<InventoryItem>([...normalizedItems, ...keptExisting]);
      saveStoredInventory(updated);
      return updated;
    });

    try {
      const ops: MultiDocBatchOp[] = normalizedItems.map((item) => ({
        collection: 'inventory',
        docId: item.id,
        data: item,
      }));
      await syncMultiDocBatch(`inv-import-${Date.now()}`, ops);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Bulk Import Sync Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Delete inventory item - deletes locally and from Firestore
  const handleDeleteInventoryItem = async (id: string) => {
    if (!requireDeletePermission('inventory item')) return;
    addDeletedInventoryId(id);
    setInventory((prev) => {
      const updated = prev.filter((i) => i.id !== id);
      saveStoredInventory(updated);
      return updated;
    });

    try {
      await syncDeleteInventoryItem(id);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Item Error]', err);
    }
  };

  // Restock inventory item - updates stock, location split, and deduplicated non-conflicting IMEIs in Firestore
  const handleRestockInventory = async (
    id: string,
    additionalQty: number,
    newImeis: string[] = [],
    locationSplit?: {
      locationMode: 'main' | 'godown' | 'split';
      godownId?: string;
      godownQty?: number;
    }
  ) => {
    if (!actionPermissions.canEditPrices) {
      void rsAlert(
        'Permission denied: Your role does not allow restocking or editing stock.',
        'Permission Denied'
      );
      return;
    }
    const existing = inventory.find((i) => i.id === id);
    if (!existing) return;

    // Validate new IMEIs against all stock/sold IMEIs so duplicates can never be injected
    const check = validateCandidateImeis(newImeis, inventory, { checkSameItemStock: true });
    const conflictingSet = new Set(
      [...check.conflictsInStock.map((c) => c.imei), ...check.conflictsInSold.map((c) => c.imei)].map(
        (m) => m.toLowerCase()
      )
    );
    const cleanNewImeis = check.uniqueImeis.filter((im) => !conflictingSet.has(im.toLowerCase()));

    const nowIso = new Date().toISOString();
    const prevQty = Number(existing.stockQuantity || 0);
    const batchRestored = restoreStockToCostBatches(
      existing,
      additionalQty,
      Number(existing.buyPrice) || 0,
      Number(existing.sellPrice) || 0,
      nowIso
    );
    const nextQty = batchRestored.nextStockQty;

    const targetGodownId =
      locationSplit && locationSplit.locationMode !== 'main' ? locationSplit.godownId : undefined;
    const rawGodownAdd =
      !targetGodownId
        ? 0
        : locationSplit!.locationMode === 'godown'
        ? additionalQty
        : Math.min(additionalQty, Math.max(0, Number(locationSplit!.godownQty) || 0));
    const mainAdd = Math.max(0, additionalQty - rawGodownAdd);

    const restockLog: InventoryAdjustmentLog = {
      id: `ADJ-RST-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      type: 'stock_adjustment',
      previousBuyPrice: Number(existing.buyPrice) || 0,
      newBuyPrice: batchRestored.nextBuyPrice,
      previousSellPrice: Number(existing.sellPrice) || 0,
      newSellPrice: batchRestored.nextSellPrice,
      previousStockQty: prevQty,
      newStockQty: nextQty,
      reason: `Quick restock (+${additionalQty} pcs${
        targetGodownId && rawGodownAdd > 0
          ? ` — ${mainAdd} Main / ${rawGodownAdd} ${getLocationLabel(targetGodownId, godowns)}`
          : ''
      }${cleanNewImeis.length > 0 ? `, IMEIs: ${cleanNewImeis.length}` : ''})`,
      adjustedBy: 'Inventory Restock',
    };

    const mergedImeis = Array.from(
      new Set([...(existing.imeiList || []), ...cleanNewImeis].map((im) => im.trim()).filter(Boolean))
    );

    const baseUpdatedItem: InventoryItem = {
      ...existing,
      stockQuantity: nextQty,
      buyPrice: batchRestored.nextBuyPrice,
      sellPrice: batchRestored.nextSellPrice,
      ...(batchRestored.nextCostBatches ? { costBatches: batchRestored.nextCostBatches } : {}),
      imeiList: mergedImeis,
      adjustmentHistory: [restockLog, ...(existing.adjustmentHistory || [])],
      updatedAt: nowIso,
    };

    const updatedItem = applyLocationStockAddition(baseUpdatedItem, {
      addedQty: additionalQty,
      godownId: targetGodownId,
      godownQty: rawGodownAdd,
      addedImeis: cleanNewImeis,
    });

    setInventory((prev) => {
      const updated = dedupeById<InventoryItem>(
        prev.map((item) => (item.id === id ? updatedItem : item))
      );
      saveStoredInventory(updated);
      return updated;
    });

    let restockTransfer: StockTransferRecord | null = null;
    if (targetGodownId && rawGodownAdd > 0) {
      const godownSliceImeis = cleanNewImeis.slice(mainAdd, mainAdd + rawGodownAdd);
      restockTransfer = {
        id: generateNextStockTransferId(stockTransfers),
        date: nowIso,
        productId: updatedItem.id,
        productName: updatedItem.name,
        brand: updatedItem.brand,
        category: updatedItem.category,
        fromLocationId: MAIN_SHOWROOM_ID,
        fromLocationName: MAIN_SHOWROOM_LABEL,
        toLocationId: targetGodownId,
        toLocationName: getLocationLabel(targetGodownId, godowns),
        quantity: rawGodownAdd,
        ...(godownSliceImeis.length > 0 ? { imeis: godownSliceImeis } : {}),
        transferType: 'purchase_split',
        referenceId: restockLog.id,
        transferredBy: authSession?.displayName || 'Admin',
        notes: `Restock allocation (+${mainAdd} Main, +${rawGodownAdd} ${getLocationLabel(targetGodownId, godowns)})`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setStockTransfers((prev) => {
        const next = dedupeById([restockTransfer!, ...prev]);
        saveStoredStockTransfers(next);
        return next;
      });
    }

    try {
      if (restockTransfer) {
        await syncSaveStockTransfer(restockTransfer, [updatedItem]);
      } else {
        await syncSaveInventoryItem(updatedItem);
      }
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Restock Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Complete POS sale - atomically syncs invoice and updated inventory to localStorage & Firestore
  const handleCompleteSale = async (
    newInvoice: Invoice,
    updatedInventory: InventoryItem[],
    options?: { skipInvoiceMaker?: boolean }
  ) => {
    removeDeletedId(newInvoice.id);
    bumpMonotonicInvoiceSeq(newInvoice.id);
    // 1. Immediately and synchronously persist both updated inventory & new invoice to localStorage
    saveStoredInventory(updatedInventory);

    let didPersistInvoices = false;
    setInvoices((prev) => {
      const filtered = prev.filter((inv) => inv.id !== newInvoice.id);
      const updatedInvoices = [newInvoice, ...filtered];
      saveStoredInvoices(updatedInvoices);
      didPersistInvoices = true;
      return updatedInvoices;
    });

    // Ensure immediate persistence even if React 18 defers state updater execution
    if (!didPersistInvoices) {
      const updatedInvoices = [newInvoice, ...invoices.filter((inv) => inv.id !== newInvoice.id)];
      saveStoredInvoices(updatedInvoices);
    }

    // 2. Immediately update local inventory state
    setInventory(updatedInventory);

    // 2b. Update linked Consignment records if any consignment items were sold on this invoice
    const { nextConsignments, changedConsignments } = applyInvoiceSaleToConsignments(
      consignments,
      newInvoice
    );
    if (changedConsignments.length > 0) {
      setConsignments(nextConsignments);
      saveStoredConsignments(nextConsignments);
    }

    // 3. Auto-register/enrich customer into Customers & Wholesale Parties directory
    const autoCust = upsertCustomerFromSale(customersRef.current, {
      name: newInvoice.customerName,
      phone: newInvoice.customerPhone,
      date: newInvoice.date,
    });
    if (autoCust.changed && autoCust.savedCustomer) {
      removeDeletedId(autoCust.savedCustomer.id);
      customersRef.current = autoCust.nextCustomers;
      setCustomers(autoCust.nextCustomers);
      saveStoredCustomers(autoCust.nextCustomers);
    }

    // 4. Automatically open the Advanced Invoice Maker modal unless caller handled silent print/next bill
    if (!options?.skipInvoiceMaker) {
      setActiveInvoice(newInvoice);
    }

    // 5. Atomically persist to Firestore (syncs to all other devices in real-time)
    try {
      await syncSaveInvoice(newInvoice, updatedInventory);
      if (autoCust.changed && autoCust.savedCustomer) {
        await syncSaveCustomer(autoCust.savedCustomer);
      }
      if (changedConsignments.length > 0) {
        await Promise.all(changedConsignments.map((c) => syncSaveConsignment(c)));
      }
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Complete Sale Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Update existing invoice (e.g. phone, items, or warranty update + live inventory FIFO/IMEI sync)
  const handleUpdateInvoice = async (updatedInvoice: Invoice) => {
    removeDeletedId(updatedInvoice.id);
    const stampedInvoice: Invoice = {
      ...updatedInvoice,
      deviceId: updatedInvoice.deviceId || getDeviceId(),
      createdAt: updatedInvoice.createdAt || updatedInvoice.date || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const prevInvoice = invoices.find((inv) => inv.id === stampedInvoice.id);

    setInvoices((prev) => {
      const updated = prev.map((inv) => (inv.id === stampedInvoice.id ? stampedInvoice : inv));
      saveStoredInvoices(updated);
      return updated;
    });
    setActiveInvoice(stampedInvoice);

    // Sync inventory if item quantities/products/IMEIs were edited on an active invoice
    const changedInventoryItems: InventoryItem[] = [];
    if (
      prevInvoice &&
      prevInvoice.invoiceStatus !== 'Cancelled' &&
      prevInvoice.invoiceStatus !== 'Returned' &&
      stampedInvoice.invoiceStatus !== 'Cancelled' &&
      stampedInvoice.invoiceStatus !== 'Returned'
    ) {
      const sig = (items: SaleItem[]) =>
        items
          .filter(
            (it) =>
              !it.isService &&
              !(it.productId && (it.productId.startsWith('REP-JOB-') || it.productId.startsWith('custom-')))
          )
          .map((it) => `${it.productId}:${it.stockSourceLocation || MAIN_SHOWROOM_ID}:${it.quantity}:${(it.imeis || []).join(',')}`)
          .join('|');

      if (sig(prevInvoice.items || []) !== sig(stampedInvoice.items || [])) {
        const nowIso = new Date().toISOString();
        const nextInv = [...inventory];
        const touchedIds = new Set<string>();

        // Track units/IMEIs already returned & restocked ONLY when invoice kept original items intact (e.g. 'Refunded' status)
        // Partially Returned invoices already stripped returned qty/IMEIs from prevInvoice.items
        const alreadyRestockedQty = new Map<string, number>();
        const alreadyRestockedImeis = new Set<string>();
        if (prevInvoice.invoiceStatus === 'Refunded') {
          (prevInvoice.returnedItems || []).forEach((ri) => {
            if (ri.restocked === false) return;
            if (ri.productId) {
              alreadyRestockedQty.set(
                ri.productId,
                (alreadyRestockedQty.get(ri.productId) || 0) + (Number(ri.quantity) || 0)
              );
            }
            (ri.imeis || []).forEach((im) => alreadyRestockedImeis.add(im));
          });
        }

        // 1. Revert previous active invoice items back into inventory (excluding already-restocked units)
        (prevInvoice.items || []).forEach((it) => {
          if (
            it.isService ||
            !it.productId ||
            it.productId.startsWith('REP-JOB-') ||
            it.productId.startsWith('custom-')
          ) {
            return;
          }
          const idx = nextInv.findIndex((p) => p.id === it.productId);
          if (idx < 0) return;
          const prod = nextInv[idx];
          touchedIds.add(prod.id);
          const skipQty = alreadyRestockedQty.get(it.productId) || 0;
          const qtyToRevert = Math.max(0, (Number(it.quantity) || 0) - skipQty);
          alreadyRestockedQty.set(it.productId, Math.max(0, skipQty - (Number(it.quantity) || 0)));

          const itemImeis = (it.imeis || []).filter((im) => !alreadyRestockedImeis.has(im));
          const restored =
            qtyToRevert > 0
              ? restoreStockToCostBatches(
                  prod,
                  qtyToRevert,
                  Number(it.buyPrice) || 0,
                  Number(it.sellPrice) || 0,
                  nowIso,
                  stampedInvoice.id
                )
              : {
                  nextStockQty: prod.stockQuantity,
                  nextBuyPrice: prod.buyPrice,
                  nextSellPrice: prod.sellPrice,
                  nextCostBatches: prod.costBatches,
                };
          const normalizedItemImeis = new Set(itemImeis.map((im) => im.trim().toLowerCase()));
          const existingNormalizedImeis = new Set(
            (prod.imeiList || []).map((im) => im.trim().toLowerCase())
          );
          const mergedImeiList = [...(prod.imeiList || [])];
          itemImeis.forEach((im) => {
            const norm = im.trim().toLowerCase();
            if (norm && !existingNormalizedImeis.has(norm)) {
              existingNormalizedImeis.add(norm);
              mergedImeiList.push(im);
            }
          });
          const updatedSold = (prod.soldImeiList || []).filter(
            (s) =>
              s.invoiceId !== stampedInvoice.id &&
              !normalizedItemImeis.has((s.imei || '').trim().toLowerCase())
          );
          const baseReverted: InventoryItem = {
            ...prod,
            stockQuantity: restored.nextStockQty,
            buyPrice: restored.nextBuyPrice,
            sellPrice: restored.nextSellPrice,
            ...(restored.nextCostBatches ? { costBatches: restored.nextCostBatches } : {}),
            imeiList: mergedImeiList,
            soldImeiList: updatedSold,
            updatedAt: nowIso,
          };
          nextInv[idx] = applyLocationRestoreToItem(baseReverted, [
            {
              locationId: it.stockSourceLocation || MAIN_SHOWROOM_ID,
              quantity: qtyToRevert,
              imeis: itemImeis,
            },
          ]);
        });

        // 2. Deduct updated invoice items from inventory
        (stampedInvoice.items || []).forEach((it) => {
          if (
            it.isService ||
            !it.productId ||
            it.productId.startsWith('REP-JOB-') ||
            it.productId.startsWith('custom-')
          ) {
            return;
          }
          const idx = nextInv.findIndex((p) => p.id === it.productId);
          if (idx < 0) return;
          const prod = nextInv[idx];
          touchedIds.add(prod.id);
          const deducted = deductFifoFromCostBatches(prod, it.quantity, nowIso);
          const soldSet = new Set((it.imeis || []).map((im) => im.trim().toLowerCase()));
          const nextImeis = (prod.imeiList || []).filter(
            (im) => !soldSet.has(im.trim().toLowerCase())
          );
          const existingSoldKeys = new Set(
            (prod.soldImeiList || []).map(
              (s) => `${(s.imei || '').trim().toLowerCase()}::${s.invoiceId}`
            )
          );
          const newSoldEntries = (it.imeis || [])
            .filter(
              (imei) => !existingSoldKeys.has(`${imei.trim().toLowerCase()}::${stampedInvoice.id}`)
            )
            .map((imei) => ({
              imei,
              invoiceId: stampedInvoice.id,
              soldDate: stampedInvoice.date || nowIso,
              customerPhone: stampedInvoice.customerPhone || '',
              sellPrice: it.sellPrice,
            }));
          const baseDeducted: InventoryItem = {
            ...prod,
            stockQuantity: deducted.nextStockQty,
            buyPrice: deducted.nextBuyPrice,
            sellPrice: deducted.nextSellPrice,
            ...(deducted.nextCostBatches ? { costBatches: deducted.nextCostBatches } : {}),
            imeiList: nextImeis,
            soldImeiList: [...(prod.soldImeiList || []), ...newSoldEntries],
            updatedAt: nowIso,
          };
          nextInv[idx] = applyLocationDeductionToItem(baseDeducted, [
            {
              locationId: it.stockSourceLocation || MAIN_SHOWROOM_ID,
              quantity: Number(it.quantity) || 0,
              imeis: it.imeis || [],
            },
          ]);
        });

        if (touchedIds.size > 0) {
          const dedupedInv = dedupeById(nextInv);
          setInventory(dedupedInv);
          saveStoredInventory(dedupedInv);
          dedupedInv.forEach((p) => {
            if (touchedIds.has(p.id)) changedInventoryItems.push(p);
          });
        }
      }
    }

    const autoCust = upsertCustomerFromSale(customersRef.current, {
      name: stampedInvoice.customerName,
      phone: stampedInvoice.customerPhone,
      date: stampedInvoice.date,
    });
    if (autoCust.changed && autoCust.savedCustomer) {
      removeDeletedId(autoCust.savedCustomer.id);
      customersRef.current = autoCust.nextCustomers;
      setCustomers(autoCust.nextCustomers);
      saveStoredCustomers(autoCust.nextCustomers);
    }

    const { nextConsignments, changedConsignments } = syncEditedInvoiceToConsignments(
      consignments,
      prevInvoice,
      stampedInvoice
    );
    if (changedConsignments.length > 0) {
      setConsignments(nextConsignments);
      saveStoredConsignments(nextConsignments);
    }

    try {
      const batchOps: MultiDocBatchOp[] = [
        { collection: 'invoices', docId: stampedInvoice.id, data: stampedInvoice },
      ];
      changedInventoryItems.forEach((item) => {
        batchOps.push({ collection: 'inventory', docId: item.id, data: item });
      });
      if (autoCust.changed && autoCust.savedCustomer) {
        batchOps.push({
          collection: 'customers',
          docId: autoCust.savedCustomer.id,
          data: autoCust.savedCustomer,
        });
      }
      changedConsignments.forEach((c) => {
        batchOps.push({ collection: 'consignments', docId: c.id, data: c });
      });
      if (batchOps.length === 1) {
        await syncSaveInvoice(stampedInvoice);
      } else {
        await syncMultiDocBatch(`inv-edit-${stampedInvoice.id}-${Date.now()}`, batchOps);
      }
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Update Invoice Error]', err);
    }
  };

  // Delete Invoice and automatically restore items & IMEIs (guarding against double-restore if already Cancelled/Returned) + Customer Advance
  const handleDeleteInvoice = async (invoiceId: string) => {
    if (!requireDeletePermission('invoice')) return;
    addDeletedInvoiceId(invoiceId);
    const targetInvoice = invoices.find((inv) => inv.id === invoiceId);
    if (!targetInvoice) return;

    const alreadyFullyRestored =
      targetInvoice.invoiceStatus === 'Cancelled' || targetInvoice.invoiceStatus === 'Returned';

    // Track items already restocked via Refund step so we don't double-restore
    const alreadyRestockedQtyByProd = new Map<string, number>();
    const alreadyRestockedImeis = new Set<string>();
    if (targetInvoice.invoiceStatus === 'Refunded' && Array.isArray(targetInvoice.returnedItems)) {
      targetInvoice.returnedItems.forEach((ret) => {
        if (!ret.restocked) return;
        alreadyRestockedQtyByProd.set(
          ret.productId,
          (alreadyRestockedQtyByProd.get(ret.productId) || 0) + (Number(ret.quantity) || 0)
        );
        (ret.imeis || []).forEach((im) => alreadyRestockedImeis.add(im));
      });
    }

    // 1. Restore items and their tracked IMEIs back into inventory synchronously (unless already Cancelled/Returned)
    const updatedInventory = [...inventory];
    const restoredProductIds = new Set<string>();
    if (!alreadyFullyRestored) {
      targetInvoice.items.forEach((item) => {
        if (
          item.isService ||
          (item.productId &&
            (item.productId.startsWith('REP-JOB-') ||
              item.productId.startsWith('custom-')))
        ) {
          return;
        }
        const alreadyQty = alreadyRestockedQtyByProd.get(item.productId) || 0;
        const restoreQty = Math.max(0, (Number(item.quantity) || 0) - alreadyQty);
        if (alreadyQty > 0) {
          alreadyRestockedQtyByProd.set(item.productId, Math.max(0, alreadyQty - (Number(item.quantity) || 0)));
        }
        const itemImeis = (item.imeis || []).filter((im) => !alreadyRestockedImeis.has(im));
        if (restoreQty <= 0 && itemImeis.length === 0) return;

        const existingIdx = updatedInventory.findIndex((p) => p.id === item.productId);

        if (existingIdx >= 0) {
          const prod = updatedInventory[existingIdx];
          restoredProductIds.add(prod.id);
          const nowIso = new Date().toISOString();
          const batchRestored = restoreStockToCostBatches(
            prod,
            restoreQty,
            Number(item.buyPrice) || 0,
            Number(item.sellPrice) || 0,
            nowIso,
            invoiceId
          );
          const newStock = batchRestored.nextStockQty;
          const currentImeis = prod.imeiList || [];
          const combinedImeis = Array.from(new Set([...currentImeis, ...itemImeis]));

          // Remove returned IMEIs from sold history
          const currentSold = prod.soldImeiList || [];
          const updatedSold = currentSold.filter(
            (s) => s.invoiceId !== invoiceId && !itemImeis.includes(s.imei)
          );

          const returnLog: InventoryAdjustmentLog = {
            id: `ADJ-RET-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
            date: nowIso,
            type: 'sales_return',
            previousBuyPrice: Number(prod.buyPrice) || 0,
            newBuyPrice: batchRestored.nextBuyPrice,
            previousSellPrice: Number(prod.sellPrice) || 0,
            newSellPrice: batchRestored.nextSellPrice,
            previousStockQty: Number(prod.stockQuantity) || 0,
            newStockQty: newStock,
            referenceId: invoiceId,
            reason: `Invoice deleted / returned stock (${targetInvoice.customerName || 'Customer'})`,
            adjustedBy: 'Sales Return / Cancel',
          };

          const baseRestoredItem: InventoryItem = {
            ...prod,
            stockQuantity: newStock,
            buyPrice: batchRestored.nextBuyPrice,
            sellPrice: batchRestored.nextSellPrice,
            ...(batchRestored.nextCostBatches ? { costBatches: batchRestored.nextCostBatches } : {}),
            imeiList: combinedImeis,
            soldImeiList: updatedSold,
            adjustmentHistory: [returnLog, ...(prod.adjustmentHistory || [])],
            updatedAt: nowIso,
          };
          updatedInventory[existingIdx] = applyLocationRestoreToItem(baseRestoredItem, [
            {
              locationId: item.stockSourceLocation || MAIN_SHOWROOM_ID,
              quantity: restoreQty,
              imeis: itemImeis,
            },
          ]);
        } else if (item.productId && restoreQty > 0) {
          restoredProductIds.add(item.productId);
          // If product was deleted, restore it so stock is preserved
          const restoredNowIso = new Date().toISOString();
          const recreatedBase: InventoryItem = {
            id: item.productId,
            name: item.productName,
            category: (item.category as any) || 'Smartphones',
            brand: item.brand || 'Restored Device',
            buyPrice: item.buyPrice || 0,
            sellPrice: item.sellPrice || 0,
            stockQuantity: restoreQty,
            costBatches: [
              {
                id: `BATCH-RET-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
                date: restoredNowIso,
                buyPrice: Math.max(0, Number(item.buyPrice) || 0),
                sellPrice: Math.max(0, Number(item.sellPrice) || 0),
                initialQty: restoreQty,
                remainingQty: restoreQty,
                source: 'return',
                referenceId: invoiceId,
                note: `Restored from deleted invoice ${invoiceId}`,
              },
            ],
            description: sanitizeItemWarranty(item.warranty),
            imeiList: itemImeis,
            soldImeiList: [],
            ...(item.isConsignment ? { isConsignment: true } : {}),
            ...(item.consignmentId ? { consignmentId: item.consignmentId } : {}),
            ...(item.consignorName ? { consignorName: item.consignorName } : {}),
            createdAt: restoredNowIso,
            updatedAt: restoredNowIso,
          };
          updatedInventory.unshift(
            applyLocationRestoreToItem(recreatedBase, [
              {
                locationId: item.stockSourceLocation || MAIN_SHOWROOM_ID,
                quantity: restoreQty,
                imeis: itemImeis,
              },
            ])
          );
        }
      });
    }

    const dedupedRestoredInventory = dedupeById(updatedInventory);
    const changedRestoredItems = dedupedRestoredInventory.filter((item) =>
      restoredProductIds.has(item.id)
    );
    if (changedRestoredItems.length > 0) {
      setInventory(dedupedRestoredInventory);
      saveStoredInventory(dedupedRestoredInventory);
    }

    // 1b. Revert linked Consignment records synchronously (only if not already reverted via Return/Cancel)
    let changedConsignments: ConsignmentItem[] = [];
    if (!alreadyFullyRestored) {
      const csgRes = revertInvoiceSaleFromConsignments(consignments, targetInvoice);
      changedConsignments = csgRes.changedConsignments;
      if (changedConsignments.length > 0) {
        setConsignments(csgRes.nextConsignments);
        saveStoredConsignments(csgRes.nextConsignments);
      }
    }

    // 1c. Restore Customer Advance balance if advanceUsed was deducted and not already refunded to advance
    let restoredCustomerForAdvance: CustomerRecord | null = null;
    const advUsed = Number(targetInvoice.advanceUsed) || 0;
    const alreadyRefundedToAdvance =
      targetInvoice.refundMethod === 'Customer Advance' && (Number(targetInvoice.refundAmount) || 0) > 0;
    if (advUsed > 0 && !alreadyRefundedToAdvance) {
      const phoneDigits = (targetInvoice.customerPhone || '').replace(/\D/g, '');
      const nameClean = (targetInvoice.customerName || '').toLowerCase().trim();
      const targetCust = customersRef.current.find(
        (c) =>
          (phoneDigits && c.phone && c.phone.replace(/\D/g, '') === phoneDigits) ||
          (nameClean && c.name && c.name.toLowerCase().trim() === nameClean)
      );
      if (targetCust) {
        restoredCustomerForAdvance = {
          ...targetCust,
          advanceBalance: +((Number(targetCust.advanceBalance) || 0) + advUsed).toFixed(3),
          updatedAt: new Date().toISOString(),
        };
        const nextCusts = customersRef.current.map((c) =>
          c.id === restoredCustomerForAdvance!.id ? restoredCustomerForAdvance! : c
        );
        customersRef.current = nextCusts;
        setCustomers(nextCusts);
        saveStoredCustomers(nextCusts);
      }
    }

    // 2. Remove invoice from invoices list
    setInvoices((prev) => {
      const updated = prev.filter((inv) => inv.id !== invoiceId);
      saveStoredInvoices(updated);
      return updated;
    });

    // 3. Close modal if opened
    if (activeInvoice?.id === invoiceId) {
      setActiveInvoice(null);
    }

    // 4. Batch delete on Firestore and sync ONLY changed inventory items, consignments & customer
    try {
      await syncDeleteInvoice(invoiceId, changedRestoredItems);
      if (changedConsignments.length > 0) {
        await Promise.all(changedConsignments.map((c) => syncSaveConsignment(c)));
      }
      if (restoredCustomerForAdvance) {
        await syncSaveCustomer(restoredCustomerForAdvance);
      }
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Delete Invoice Error]', err);
    }
  };

  // Return Items / Cancel Invoice / Refund Payment — restores selected stock/IMEIs/FIFO, updates invoice & dues/reports/cash
  const handleReturnCancelRefundInvoice = async (
    payload: InvoiceReturnCancelRefundPayload
  ) => {
    const targetInvoice = invoices.find((inv) => inv.id === payload.invoiceId);
    if (!targetInvoice) return;
    if (
      targetInvoice.invoiceStatus === 'Cancelled' ||
      targetInvoice.invoiceStatus === 'Returned'
    ) {
      return;
    }

    const nowIso = new Date().toISOString();
    const origTotal = Number(targetInvoice.originalTotal ?? targetInvoice.total) || 0;
    const currentPaid =
      targetInvoice.paymentStatus === 'Due'
        ? 0
        : targetInvoice.paymentStatus === 'Paid'
        ? Number(targetInvoice.paidAmount) > 0
          ? Number(targetInvoice.paidAmount)
          : Number(targetInvoice.total) || 0
        : Math.max(0, Number(targetInvoice.paidAmount) || 0);
    const origPaid =
      targetInvoice.originalPaidAmount !== undefined
        ? Number(targetInvoice.originalPaidAmount) || 0
        : currentPaid;

    const totalOriginalUnits = (targetInvoice.items || []).reduce(
      (sum, it) => sum + Math.max(1, Number(it.quantity) || 1),
      0
    );
    const totalReturnedUnits = payload.returnedItems.reduce(
      (sum, r) => sum + Math.max(0, Number(r.quantity) || 0),
      0
    );
    const isFullReturn =
      payload.actionType === 'cancel' ||
      (payload.actionType === 'return' &&
        totalOriginalUnits > 0 &&
        totalReturnedUnits >= totalOriginalUnits);

    // 1. Restore selected items & IMEIs back to inventory when requested
    let changedRestoredItems: InventoryItem[] = [];
    const itemsToRestore =
      payload.actionType === 'refund' && payload.restoreStock && payload.returnedItems.length === 0
        ? (targetInvoice.items || []).map((it, idx) => ({
            itemIndex: idx,
            productId: it.productId,
            productName: it.productName,
            quantity: Math.max(1, Number(it.quantity) || 1),
            imeis: [...(it.imeis || [])],
            refundAmount: Number(it.lineTotal) || 0,
          }))
        : payload.returnedItems;

    if (payload.restoreStock && itemsToRestore.length > 0) {
      const updatedInventory = [...inventory];
      const restoredProductIds = new Set<string>();

      itemsToRestore.forEach((ret) => {
        const origItem =
          targetInvoice.items[ret.itemIndex] ||
          targetInvoice.items.find((it) => it.productId === ret.productId);
        if (
          !origItem ||
          origItem.isService ||
          (origItem.productId &&
            (origItem.productId.startsWith('REP-JOB-') ||
              origItem.productId.startsWith('custom-')))
        ) {
          return;
        }
        const existingIdx = updatedInventory.findIndex((p) => p.id === origItem.productId);
        const retImeis = (ret.imeis || []).filter(Boolean);

        if (existingIdx >= 0) {
          const prod = updatedInventory[existingIdx];
          restoredProductIds.add(prod.id);
          const batchRestored = restoreStockToCostBatches(
            prod,
            ret.quantity,
            Number(origItem.buyPrice) || 0,
            Number(origItem.sellPrice) || 0,
            nowIso,
            payload.invoiceId
          );
          const combinedImeis = Array.from(
            new Set([...(prod.imeiList || []), ...retImeis])
          );
          const updatedSold = (prod.soldImeiList || []).filter((s) => {
            if (isFullReturn) {
              return s.invoiceId !== payload.invoiceId && !retImeis.includes(s.imei);
            }
            return !(s.invoiceId === payload.invoiceId && retImeis.includes(s.imei));
          });

          const returnLog: InventoryAdjustmentLog = {
            id: `ADJ-RET-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
            date: nowIso,
            type: 'sales_return',
            previousBuyPrice: Number(prod.buyPrice) || 0,
            newBuyPrice: batchRestored.nextBuyPrice,
            previousSellPrice: Number(prod.sellPrice) || 0,
            newSellPrice: batchRestored.nextSellPrice,
            previousStockQty: Number(prod.stockQuantity) || 0,
            newStockQty: batchRestored.nextStockQty,
            referenceId: payload.invoiceId,
            reason:
              payload.reason ||
              `Invoice ${payload.actionType} (${targetInvoice.customerName || 'Customer'})`,
            adjustedBy:
              payload.actionType === 'cancel' ? 'Invoice Cancel' : 'Sales Return',
          };

          const baseReturnedItem: InventoryItem = {
            ...prod,
            stockQuantity: batchRestored.nextStockQty,
            buyPrice: batchRestored.nextBuyPrice,
            sellPrice: batchRestored.nextSellPrice,
            ...(batchRestored.nextCostBatches ? { costBatches: batchRestored.nextCostBatches } : {}),
            imeiList: combinedImeis,
            soldImeiList: updatedSold,
            adjustmentHistory: [returnLog, ...(prod.adjustmentHistory || [])],
            updatedAt: nowIso,
          };
          updatedInventory[existingIdx] = applyLocationRestoreToItem(baseReturnedItem, [
            {
              locationId: origItem.stockSourceLocation || MAIN_SHOWROOM_ID,
              quantity: Number(ret.quantity) || 0,
              imeis: retImeis,
            },
          ]);
        } else if (origItem.productId) {
          restoredProductIds.add(origItem.productId);
          const recreatedRetItem: InventoryItem = {
            id: origItem.productId,
            name: origItem.productName,
            category: (origItem.category as any) || 'Smartphones',
            brand: origItem.brand || 'Restored Device',
            buyPrice: origItem.buyPrice || 0,
            sellPrice: origItem.sellPrice || 0,
            stockQuantity: ret.quantity,
            costBatches: [
              {
                id: `BATCH-RET-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
                date: nowIso,
                buyPrice: Math.max(0, Number(origItem.buyPrice) || 0),
                sellPrice: Math.max(0, Number(origItem.sellPrice) || 0),
                initialQty: Math.max(0, Number(ret.quantity) || 0),
                remainingQty: Math.max(0, Number(ret.quantity) || 0),
                source: 'return',
                referenceId: payload.invoiceId,
                note: `Returned from invoice ${payload.invoiceId}`,
              },
            ],
            description: sanitizeItemWarranty(origItem.warranty),
            imeiList: retImeis,
            soldImeiList: [],
            ...(origItem.isConsignment ? { isConsignment: true } : {}),
            ...(origItem.consignmentId ? { consignmentId: origItem.consignmentId } : {}),
            ...(origItem.consignorName ? { consignorName: origItem.consignorName } : {}),
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          updatedInventory.unshift(
            applyLocationRestoreToItem(recreatedRetItem, [
              {
                locationId: origItem.stockSourceLocation || MAIN_SHOWROOM_ID,
                quantity: Number(ret.quantity) || 0,
                imeis: retImeis,
              },
            ])
          );
        }
      });

      if (restoredProductIds.size > 0) {
        const dedupedRestored = dedupeById(updatedInventory);
        changedRestoredItems = dedupedRestored.filter((it) => restoredProductIds.has(it.id));
        setInventory(dedupedRestored);
        saveStoredInventory(dedupedRestored);
      }
    }

    // 2. Revert linked Consignment records if full cancel/return or returned consignment items
    let changedConsignments: ConsignmentItem[] = [];
    if (isFullReturn) {
      const rev = revertInvoiceSaleFromConsignments(consignments, targetInvoice);
      if (rev.changedConsignments.length > 0) {
        changedConsignments = rev.changedConsignments;
        setConsignments(rev.nextConsignments);
        saveStoredConsignments(rev.nextConsignments);
      }
    } else if (payload.actionType === 'return' && payload.restoreStock && itemsToRestore.length > 0) {
      const syntheticItems: SaleItem[] = [];
      itemsToRestore.forEach((r) => {
        const orig =
          targetInvoice.items[r.itemIndex] ||
          targetInvoice.items.find((it) => it.productId === r.productId);
        if (!orig) return;
        syntheticItems.push({
          ...orig,
          quantity: r.quantity,
          imeis: r.imeis,
          lineTotal: r.refundAmount,
        });
      });
      if (syntheticItems.length > 0) {
        const rev = revertInvoiceSaleFromConsignments(consignments, {
          ...targetInvoice,
          items: syntheticItems,
        });
        if (rev.changedConsignments.length > 0) {
          changedConsignments = rev.changedConsignments;
          setConsignments(rev.nextConsignments);
          saveStoredConsignments(rev.nextConsignments);
        }
      }
    }

    // 3. Build updated Invoice document (strictly keeping subtotal >= 0 and total >= 0, and never refunding unpaid due cash)
    const previousRefunded = Math.max(0, Number(targetInvoice.refundAmount) || 0);
    const requestedRefund = Math.max(0, +(Number(payload.refundAmount) || 0).toFixed(3));
    const refundThisStep = +Math.min(requestedRefund, currentPaid).toFixed(3);
    const cumulativeRefund = +(previousRefunded + refundThisStep).toFixed(3);

    const newReturnedEntries: ReturnedInvoiceItem[] = itemsToRestore.map((r) => {
      const origIt =
        targetInvoice.items[r.itemIndex] ||
        targetInvoice.items.find((it) => it.productId === r.productId);
      return {
        productId: r.productId,
        productName: r.productName,
        quantity: r.quantity,
        imeis: r.imeis,
        refundAmount: +r.refundAmount.toFixed(3),
        restocked: payload.restoreStock,
        returnedAt: nowIso,
        ...(origIt?.stockSourceLocation
          ? {
              stockSourceLocation: origIt.stockSourceLocation,
              stockSourceName: origIt.stockSourceName || getLocationLabel(origIt.stockSourceLocation, godowns),
            }
          : {}),
      };
    });
    const mergedReturnedHistory = [
      ...(targetInvoice.returnedItems || []),
      ...newReturnedEntries,
    ];

    let updatedInvoice: Invoice;
    if (payload.actionType === 'cancel' || isFullReturn) {
      const nextPaid = Math.max(0, +(currentPaid - refundThisStep).toFixed(3));
      updatedInvoice = {
        ...targetInvoice,
        invoiceStatus: payload.actionType === 'cancel' ? 'Cancelled' : 'Returned',
        originalTotal: origTotal,
        originalPaidAmount: origPaid,
        paidAmount: nextPaid,
        paymentStatus: 'Paid',
        refundAmount: cumulativeRefund,
        refundMethod: payload.refundMethod,
        refundDate: nowIso,
        returnReason: payload.reason || targetInvoice.returnReason,
        returnedAt: nowIso,
        returnedItems: mergedReturnedHistory,
        updatedAt: nowIso,
      };
    } else if (payload.actionType === 'return') {
      const returnMap = new Map<number, typeof itemsToRestore[number]>();
      itemsToRestore.forEach((r) => returnMap.set(r.itemIndex, r));

      const nextItems: SaleItem[] = [];
      (targetInvoice.items || []).forEach((it, idx) => {
        const ret = returnMap.get(idx);
        if (!ret) {
          nextItems.push(it);
          return;
        }
        const origQty = Math.max(1, Number(it.quantity) || 1);
        const remQty = origQty - ret.quantity;
        if (remQty <= 0) return;
        const unitSell = Number(it.sellPrice) || (Number(it.lineTotal) || 0) / origQty;
        const unitProfit = (Number(it.profit) || 0) / origQty;
        const retImeisSet = new Set(ret.imeis || []);
        nextItems.push({
          ...it,
          quantity: remQty,
          imeis: (it.imeis || []).filter((im) => !retImeisSet.has(im)),
          lineTotal: +(unitSell * remQty).toFixed(3),
          profit: +(unitProfit * remQty).toFixed(3),
        });
      });

      const nextSubtotal = Math.max(
        0,
        +nextItems.reduce((s, it) => s + (Number(it.lineTotal) || 0), 0).toFixed(3)
      );
      const ratio = targetInvoice.subtotal > 0 ? nextSubtotal / targetInvoice.subtotal : 0;
      const nextDiscount = Math.max(0, +((Number(targetInvoice.discount) || 0) * ratio).toFixed(3));
      const nextTax = Math.max(0, +((Number(targetInvoice.tax) || 0) * ratio).toFixed(3));
      const nextTotal = isExclusiveVatInvoice(targetInvoice)
        ? Math.max(0, +(nextSubtotal - nextDiscount + nextTax).toFixed(3))
        : Math.max(0, +(nextSubtotal - nextDiscount).toFixed(3));
      const nextTotalProfit = Math.max(
        0,
        +(
          nextItems.reduce((s, it) => s + (Number(it.profit) || 0), 0) - nextDiscount
        ).toFixed(3)
      );
      const nextPaid = Math.max(0, +(currentPaid - refundThisStep).toFixed(3));
      const nextPayStatus: Invoice['paymentStatus'] =
        nextPaid >= nextTotal - 0.001 ? 'Paid' : nextPaid > 0.001 ? 'Partial' : 'Due';

      updatedInvoice = {
        ...targetInvoice,
        items: nextItems.length > 0 ? nextItems : targetInvoice.items,
        subtotal: nextSubtotal,
        discount: nextDiscount,
        tax: nextTax,
        total: nextTotal,
        totalProfit: nextTotalProfit,
        paidAmount: nextPaid,
        paymentStatus: nextPayStatus,
        invoiceStatus: 'Partially Returned',
        originalTotal: origTotal,
        originalPaidAmount: origPaid,
        refundAmount: cumulativeRefund,
        refundMethod: payload.refundMethod,
        refundDate: nowIso,
        returnReason: payload.reason || targetInvoice.returnReason,
        returnedAt: nowIso,
        returnedItems: mergedReturnedHistory,
        updatedAt: nowIso,
      };
    } else {
      // Refund only (financial adjustment)
      const nextPaid = Math.max(0, +(currentPaid - refundThisStep).toFixed(3));
      const nextFinancialRefund = +(
        (Number(targetInvoice.financialRefundAmount) || 0) + refundThisStep
      ).toFixed(3);
      updatedInvoice = {
        ...targetInvoice,
        invoiceStatus: 'Refunded',
        originalTotal: origTotal,
        originalPaidAmount: origPaid,
        paidAmount: nextPaid,
        refundAmount: cumulativeRefund,
        financialRefundAmount: nextFinancialRefund,
        refundMethod: payload.refundMethod,
        refundDate: nowIso,
        returnReason: payload.reason || targetInvoice.returnReason,
        returnedAt: nowIso,
        returnedItems:
          newReturnedEntries.length > 0 ? mergedReturnedHistory : targetInvoice.returnedItems,
        updatedAt: nowIso,
      };
    }

    // 4. Credit customer Advance balance if refundMethod === 'Customer Advance'
    let updatedCustomerToSync: CustomerRecord | null = null;
    let newAdvanceRecordToSync: CustomerAdvanceRecord | null = null;

    if (refundThisStep > 0 && payload.refundMethod === 'Customer Advance') {
      const phoneDigits = (p?: string) => (p || '').replace(/\D/g, '').slice(-8);
      const targetDigits = phoneDigits(targetInvoice.customerPhone);
      const targetName = (targetInvoice.customerName || '').trim().toLowerCase();
      const matched = customersRef.current.find(
        (c) =>
          (targetDigits && phoneDigits(c.phone) === targetDigits) ||
          (targetName && c.name.trim().toLowerCase() === targetName)
      );
      if (matched) {
        updatedCustomerToSync = {
          ...matched,
          advanceBalance: +((matched.advanceBalance || 0) + refundThisStep).toFixed(3),
          updatedAt: nowIso,
        };
      } else {
        updatedCustomerToSync = {
          id: `CUST-${Date.now().toString(36).toUpperCase()}`,
          name: targetInvoice.customerName || 'Walk-in Customer',
          phone: targetInvoice.customerPhone || '',
          customerType: 'Retail',
          advanceBalance: refundThisStep,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      newAdvanceRecordToSync = {
        id: `ADV-REF-${Date.now().toString(36).toUpperCase()}`,
        customerId: updatedCustomerToSync.id,
        customerName: updatedCustomerToSync.name,
        customerPhone: updatedCustomerToSync.phone,
        amount: refundThisStep,
        paymentMethod: 'Customer Advance',
        date: nowIso,
        notes: `Invoice Refund Credit (${targetInvoice.id})${payload.reason ? ` - ${payload.reason}` : ''}`,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      removeDeletedId(updatedCustomerToSync.id);
      removeDeletedId(newAdvanceRecordToSync.id);

      setCustomers((prev) => {
        const exists = prev.some((c) => c.id === updatedCustomerToSync!.id);
        const list = dedupeById<CustomerRecord>(
          exists
            ? prev.map((c) =>
                c.id === updatedCustomerToSync!.id ? updatedCustomerToSync! : c
              )
            : [updatedCustomerToSync!, ...prev]
        );
        customersRef.current = list;
        saveStoredCustomers(list);
        return list;
      });

      setCustomerAdvances((prev) => {
        const next = dedupeById<CustomerAdvanceRecord>([newAdvanceRecordToSync!, ...prev]);
        saveStoredCustomerAdvances(next);
        return next;
      });
    }

    // 5. Persist updated invoice locally & update active modal if open
    removeDeletedId(updatedInvoice.id);
    setInvoices((prev) => {
      const next = dedupeById<Invoice>(
        prev.map((inv) => (inv.id === updatedInvoice.id ? updatedInvoice : inv))
      );
      saveStoredInvoices(next);
      return next;
    });
    setActiveInvoice((curr) =>
      curr && curr.id === updatedInvoice.id ? updatedInvoice : curr
    );

    // 6. Atomically sync invoice, all restored inventory items, consignments & customer advance credit to Firestore
    try {
      const batchOps: MultiDocBatchOp[] = [
        { collection: 'invoices', docId: updatedInvoice.id, data: updatedInvoice },
      ];
      changedRestoredItems.forEach((item) => {
        batchOps.push({ collection: 'inventory', docId: item.id, data: item });
      });
      changedConsignments.forEach((c) => {
        batchOps.push({ collection: 'consignments', docId: c.id, data: c });
      });
      if (updatedCustomerToSync) {
        batchOps.push({
          collection: 'customers',
          docId: updatedCustomerToSync.id,
          data: updatedCustomerToSync,
        });
      }
      if (newAdvanceRecordToSync) {
        batchOps.push({
          collection: 'customerAdvances',
          docId: newAdvanceRecordToSync.id,
          data: newAdvanceRecordToSync,
        });
      }
      if (batchOps.length === 1) {
        await syncSaveInvoice(updatedInvoice);
      } else {
        await syncMultiDocBatch(`inv-ret-${updatedInvoice.id}-${Date.now()}`, batchOps);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Return/Cancel/Refund Error]', err);
    }
  };

  // Save shop branding and warranty settings - updates locally and syncs to Firestore
  const handleSaveSettings = async (updatedSettings: ShopSettings) => {
    if (!actionPermissions.canManageSettings) {
      void rsAlert(
        language === 'bn'
          ? 'আপনার রোলে দোকানের সেটিংস বা লোগো পরিবর্তন করার অনুমতি নেই।'
          : 'Permission denied: Your account cannot modify shop settings or logo.',
        'Permission Denied'
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const finalSettings: ShopSettings = {
      ...updatedSettings,
      updatedAt: nowIso,
    };

    const prevSettings = settingsRef.current;
    lastLocalSettingsSaveRef.current = { shopId: activeShopId, ts: Date.now() };
    settingsRef.current = finalSettings;

    if (finalSettings.language && (finalSettings.language === 'en' || finalSettings.language === 'bn')) {
      setLanguage(finalSettings.language);
      saveStoredLanguage(finalSettings.language);
    }
    setSettings(finalSettings);
    saveStoredSettings(finalSettings);

    const brandingChanged =
      (prevSettings.shopName || '') !== (finalSettings.shopName || '') ||
      (prevSettings.logoUrl || '') !== (finalSettings.logoUrl || '');

    // Keep ShopTenant directory synced only when tenant-level profile fields changed
    const currentShopTenant = shops.find((s) => s.id === activeShopId);
    let updatedTenantForSync: ShopTenant | null = null;
    if (currentShopTenant) {
      const nextShopName = finalSettings.shopName || currentShopTenant.shopName;
      const nextPhone = finalSettings.phone ?? currentShopTenant.phone;
      const nextAddress = finalSettings.address ?? currentShopTenant.address;
      const nextCountry = finalSettings.country ?? currentShopTenant.country;
      const nextCr = finalSettings.crNumber ?? currentShopTenant.crNumber;
      const nextTin = finalSettings.tinNumber ?? currentShopTenant.tinNumber;
      const nextVatAcc = finalSettings.vatAccountNumber ?? currentShopTenant.vatAccountNumber;
      const nextCurr = finalSettings.currency || currentShopTenant.currency;

      const tenantChanged =
        nextShopName !== currentShopTenant.shopName ||
        nextPhone !== currentShopTenant.phone ||
        nextAddress !== currentShopTenant.address ||
        nextCountry !== currentShopTenant.country ||
        nextCr !== currentShopTenant.crNumber ||
        nextTin !== currentShopTenant.tinNumber ||
        nextVatAcc !== currentShopTenant.vatAccountNumber ||
        nextCurr !== currentShopTenant.currency;

      if (tenantChanged) {
        updatedTenantForSync = {
          ...currentShopTenant,
          shopName: nextShopName,
          phone: nextPhone,
          address: nextAddress,
          country: nextCountry,
          crNumber: nextCr,
          tinNumber: nextTin,
          vatAccountNumber: nextVatAcc,
          currency: nextCurr,
          updatedAt: nowIso,
        };
        setShops((prev) => {
          const nextShops = prev.map((s) => (s.id === activeShopId ? updatedTenantForSync! : s));
          saveStoredShopTenants(nextShops);
          return nextShops;
        });
      }
    }

    try {
      await syncSaveSettings(finalSettings);
      if (brandingChanged) {
        await syncPublicShopBranding(activeShopId, finalSettings.shopName, finalSettings.logoUrl);
      }
      if (updatedTenantForSync) {
        await syncSaveShopTenant(updatedTenantForSync);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Settings Sync Error]', err);
    }
  };

  const handleSaveGlobalPublicVerifyUrl = async (url: string) => {
    if (!authSession || authSession.roleType !== 'super_admin') {
      await rsAlert(
        language === 'bn'
          ? 'শুধুমাত্র সুপার অ্যাডমিন গ্লোবাল নেটলিফাই ভেরিফিকেশন লিংক পরিবর্তন করতে পারবেন।'
          : 'Permission denied: Only Super Admin can update the global verification link.',
        'Permission Denied'
      );
      return;
    }
    const savedUrl = await syncSaveGlobalVerifyUrl(url);
    setGlobalPublicVerifyUrl(savedUrl);
  };

  // Save new stock purchase and update inventory
  const handleSavePurchase = async (
    newPurchase: PurchaseRecord,
    updatedInventory?: InventoryItem[]
  ) => {
    removeDeletedId(newPurchase.id);
    let nextPurchases: PurchaseRecord[] = [];
    setPurchases((prev) => {
      nextPurchases = dedupeById([newPurchase, ...prev.filter((p) => p.id !== newPurchase.id)]);
      saveStoredPurchases(nextPurchases);
      return nextPurchases;
    });

    if (updatedInventory) {
      const dedupedInv = dedupeById(updatedInventory);
      setInventory(dedupedInv);
      saveStoredInventory(dedupedInv);
    }

    try {
      await syncSavePurchase(newPurchase, updatedInventory);
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Purchase Sync Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Delete purchase record and revert unsold stock/batches/IMEIs from inventory
  const handleDeletePurchase = async (purchaseId: string) => {
    if (!requireDeletePermission('purchase record')) return;
    addDeletedPurchaseId(purchaseId);
    const targetPurchase = purchases.find((p) => p.id === purchaseId);

    const changedInvItems: InventoryItem[] = [];
    if (targetPurchase && Array.isArray(targetPurchase.items) && targetPurchase.items.length > 0) {
      const nowIso = new Date().toISOString();
      const updatedInv = [...inventory];
      const changedIds = new Set<string>();

      targetPurchase.items.forEach((pItem) => {
        const idx = updatedInv.findIndex(
          (i) =>
            (pItem.productId && i.id === pItem.productId) ||
            (i.name.trim().toLowerCase() === (pItem.productName || '').trim().toLowerCase() &&
              (i.brand || 'General').trim().toLowerCase() === (pItem.brand || 'General').trim().toLowerCase())
        );
        if (idx < 0) return;
        const prod = updatedInv[idx];
        const purchaseImeis = new Set((pItem.imeis || []).map((s) => s.trim()).filter(Boolean));
        const nextImeis = (prod.imeiList || []).filter((im) => !purchaseImeis.has(im));
        const currentStock = Math.max(0, Number(prod.stockQuantity) || 0);

        let nextCostBatches = prod.costBatches ? prod.costBatches.map((b) => ({ ...b })) : undefined;
        let deductQty = Math.min(currentStock, Math.max(0, Number(pItem.quantity) || 0));

        if (nextCostBatches && nextCostBatches.length > 0) {
          const matchingBatch = nextCostBatches.find((b) => b.referenceId === purchaseId);
          if (matchingBatch) {
            const batchAvail = Math.max(0, Number(matchingBatch.remainingQty) || 0);
            deductQty = Math.min(currentStock, batchAvail);
            matchingBatch.remainingQty = Math.max(0, batchAvail - deductQty);
            nextCostBatches = nextCostBatches.filter((b) => b.remainingQty > 0);
          } else {
            const fifoDed = deductFifoFromCostBatches(prod, deductQty, nowIso);
            nextCostBatches = fifoDed.nextCostBatches;
          }
        }

        const nextStock = Math.max(0, currentStock - deductQty);
        const firstActiveBatch = (nextCostBatches || []).find((b) => b.remainingQty > 0);
        const nextBuy = firstActiveBatch ? firstActiveBatch.buyPrice : Number(prod.buyPrice) || 0;
        const nextSell = firstActiveBatch?.sellPrice ?? (Number(prod.sellPrice) || 0);

        const adjLog: InventoryAdjustmentLog = {
          id: `ADJ-PDEL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
          date: nowIso,
          type: 'supplier_return',
          previousBuyPrice: Number(prod.buyPrice) || 0,
          newBuyPrice: nextBuy,
          previousSellPrice: Number(prod.sellPrice) || 0,
          newSellPrice: nextSell,
          previousStockQty: currentStock,
          newStockQty: nextStock,
          referenceId: purchaseId,
          reason: `Purchase deleted (${targetPurchase.supplierName || 'Supplier'})`,
          adjustedBy: 'Purchase Delete Reversal',
        };

        const baseReversed: InventoryItem = {
          ...prod,
          stockQuantity: nextStock,
          buyPrice: nextBuy,
          sellPrice: nextSell,
          ...(nextCostBatches ? { costBatches: nextCostBatches } : {}),
          imeiList: nextImeis,
          adjustmentHistory: [adjLog, ...(prod.adjustmentHistory || [])],
          updatedAt: nowIso,
        };
        const reverseGodownId = pItem.godownId;
        const reverseGodownQty =
          reverseGodownId && Number(pItem.godownQty) > 0
            ? Math.min(
                deductQty,
                Math.max(0, Number(pItem.godownQty) || 0),
                Math.max(0, Number(prod.godownStocks?.[reverseGodownId] || 0))
              )
            : 0;
        updatedInv[idx] =
          reverseGodownId && reverseGodownQty > 0
            ? applyLocationDeductionToItem(baseReversed, [
                {
                  locationId: reverseGodownId,
                  quantity: reverseGodownQty,
                  imeis: pItem.imeis || [],
                },
              ])
            : normalizeItemLocationData(baseReversed);
        changedIds.add(prod.id);
      });

      if (changedIds.size > 0) {
        const dedupedInv = dedupeById(updatedInv);
        setInventory(dedupedInv);
        saveStoredInventory(dedupedInv);
        dedupedInv.forEach((it) => {
          if (changedIds.has(it.id)) changedInvItems.push(it);
        });
      }
    }

    setPurchases((prev) => {
      const updated = prev.filter((p) => p.id !== purchaseId);
      saveStoredPurchases(updated);
      return updated;
    });

    try {
      await syncDeletePurchase(purchaseId);
      if (changedInvItems.length > 0) {
        await Promise.all(changedInvItems.map((it) => syncSaveInventoryItem(it)));
      }
      setIsCloudSynced(true);
    } catch (err) {
      console.error('[Firebase Delete Purchase Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Used Phone / Trade-in Handlers (Persisted locally + Cloud Firestore)
  const handleSaveUsedPhone = async (
    record: UsedPhonePurchase,
    addToInventoryItem?: InventoryItem
  ) => {
    removeDeletedId(record.id);
    setUsedPhones((prev) => {
      const updated = dedupeById([record, ...prev.filter((p) => p.id !== record.id)]);
      saveStoredUsedPhones(updated);
      return updated;
    });

    let syncedInvItem: InventoryItem | undefined = addToInventoryItem;
    if (!syncedInvItem && record.addedToInventory && record.inventoryProductId) {
      const linked = inventory.find((it) => it.id === record.inventoryProductId);
      if (linked) {
        const isNewMode = record.phoneCondition === 'new';
        const baseName = `${record.brand} ${record.model}${record.storage ? ` ${record.storage}` : ''}${record.color ? ` (${record.color})` : ''}`;
        const updatedName = isNewMode ? baseName : `[Used] ${baseName}`;
        const updatedSell = Number(record.expectedSellPrice) > 0 ? Number(record.expectedSellPrice) : linked.sellPrice;
        const updatedImeiList =
          linked.stockQuantity > 0 && linked.imeiList?.length === 1 && record.imei1
            ? [record.imei1]
            : linked.imeiList;
        syncedInvItem = {
          ...linked,
          name: updatedName,
          brand: record.brand,
          buyPrice: Number(record.buyPrice) || 0,
          sellPrice: updatedSell,
          barcode: record.imei1 || linked.barcode,
          imeiList: updatedImeiList,
          description: isNewMode ? (record.warranty || '') : linked.description,
          costBatches: Array.isArray(linked.costBatches) && linked.costBatches.length === 1
            ? [
                {
                  ...linked.costBatches[0],
                  buyPrice: Number(record.buyPrice) || 0,
                  sellPrice: updatedSell,
                },
              ]
            : linked.costBatches,
          updatedAt: new Date().toISOString(),
        };
      }
    }

    if (syncedInvItem) {
      removeDeletedId(syncedInvItem.id);
      setInventory((prev) => {
        const nextInv = dedupeById([
          syncedInvItem!,
          ...prev.filter((item) => item.id !== syncedInvItem!.id),
        ]);
        saveStoredInventory(nextInv);
        return nextInv;
      });
    }

    try {
      await syncSaveUsedPhone(record);
      if (syncedInvItem) {
        await syncSaveInventoryItem(syncedInvItem);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save UsedPhone Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteUsedPhone = async (id: string) => {
    if (!requireDeletePermission('used phone record')) return;
    const targetUsed = usedPhones.find((p) => p.id === id);
    addDeletedUsedPhoneId(id);
    setUsedPhones((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      saveStoredUsedPhones(updated);
      return updated;
    });

    let deletedInvId: string | null = null;
    if (targetUsed?.inventoryProductId) {
      const linked = inventory.find((it) => it.id === targetUsed.inventoryProductId);
      const isReferencedInInvoices = invoices.some((inv) =>
        inv.items?.some((it) => it.productId === targetUsed.inventoryProductId)
      );
      if (linked && !isReferencedInInvoices && (linked.soldImeiList || []).length === 0) {
        deletedInvId = linked.id;
        addDeletedInventoryId(linked.id);
        setInventory((prev) => {
          const next = prev.filter((it) => it.id !== linked.id);
          saveStoredInventory(next);
          return next;
        });
      }
    }

    try {
      await syncDeleteUsedPhone(id);
      if (deletedInvId) {
        await syncDeleteInventoryItem(deletedInvId);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete UsedPhone Error]', err);
    }
  };

  // Consignment Handlers (Party Stock / আমানত পণ্য)
  const handleSaveConsignment = async (
    item: ConsignmentItem,
    addedToInventoryItem?: InventoryItem
  ) => {
    removeDeletedId(item.id);

    if (addedToInventoryItem) {
      removeDeletedId(addedToInventoryItem.id);
      setInventory((prev) => {
        const nextInv = dedupeById([addedToInventoryItem, ...prev.filter((i) => i.id !== addedToInventoryItem.id)]);
        saveStoredInventory(nextInv);
        return nextInv;
      });
    }

    setConsignments((prev) => {
      const nextConsignments = dedupeById([item, ...prev.filter((c) => c.id !== item.id)]);
      saveStoredConsignments(nextConsignments);
      return nextConsignments;
    });

    try {
      await syncSaveConsignment(item, addedToInventoryItem ? [addedToInventoryItem] : undefined);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Consignment Sync Error]', err);
    }
  };

  const handleDeleteConsignment = async (id: string) => {
    if (!requireDeletePermission('consignment item')) return;
    const target = consignments.find((c) => c.id === id);
    addDeletedConsignmentId(id);
    setConsignments((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      saveStoredConsignments(updated);
      return updated;
    });

    // Clean up or zero out linked POS inventory item so deleted consignment stock cannot remain sellable
    const linkedInvId = target?.inventoryItemId || `PROD-${id}`;
    const linkedInvItem = inventory.find((i) => i.id === linkedInvId || i.consignmentId === id);
    let deletedInvId: string | null = null;
    let zeroedInvItem: InventoryItem | null = null;

    if (linkedInvItem) {
      const isReferencedInInvoices = invoices.some((inv) =>
        (inv.items || []).some(
          (it) => it.productId === linkedInvItem.id || it.consignmentId === id
        )
      );
      if (isReferencedInInvoices) {
        zeroedInvItem = {
          ...linkedInvItem,
          stockQuantity: 0,
          imeiList: [],
          updatedAt: new Date().toISOString(),
        };
        setInventory((prev) => {
          const updated = prev.map((i) => (i.id === zeroedInvItem!.id ? zeroedInvItem! : i));
          saveStoredInventory(updated);
          return updated;
        });
      } else {
        deletedInvId = linkedInvItem.id;
        addDeletedInventoryId(deletedInvId);
        setInventory((prev) => {
          const updated = prev.filter((i) => i.id !== deletedInvId);
          saveStoredInventory(updated);
          return updated;
        });
      }
    }

    try {
      await syncDeleteConsignment(id);
      if (deletedInvId) {
        await syncDeleteInventoryItem(deletedInvId);
      } else if (zeroedInvItem) {
        await syncSaveInventoryItem(zeroedInvItem);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Consignment Delete Error]', err);
    }
  };

  // Daily Cash Closing Handlers
  const handleSaveCashClosing = async (closing: DailyCashClosing) => {
    removeDeletedId(closing.id);
    setCashClosings((prev) => {
      const updated = dedupeById([closing, ...prev.filter((c) => c.id !== closing.id && c.date !== closing.date)]);
      saveStoredCashClosings(updated);
      return updated;
    });
    try {
      await syncSaveCashClosing(closing);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase CashClosing Sync Error]', err);
    }
  };

  const handleDeleteCashClosing = async (id: string) => {
    if (!requireDeletePermission('cash closing record')) return;
    addDeletedCashClosingId(id);
    setCashClosings((prev) => {
      const updated = prev.filter((c) => c.id !== id);
      saveStoredCashClosings(updated);
      return updated;
    });
    try {
      await syncDeleteCashClosing(id);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase CashClosing Delete Error]', err);
    }
  };

  // Expense Handlers
  const handleSaveExpense = async (expense: ShopExpense) => {
    removeDeletedId(expense.id);
    const updated = dedupeById([expense, ...expenses.filter((e) => e.id !== expense.id)]);
    setExpenses(updated);
    saveStoredExpenses(updated);

    try {
      await syncSaveExpense(expense);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Expense Sync Error]', err);
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (!requireDeletePermission('expense record')) return;
    addDeletedExpenseId(expenseId);
    const updated = expenses.filter((e) => e.id !== expenseId);
    setExpenses(updated);
    saveStoredExpenses(updated);

    try {
      await syncDeleteExpense(expenseId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Expense Delete Error]', err);
    }
  };

  // Balance Transfer Handlers
  const handleSaveBalanceTransfer = async (
    record: BalanceTransferRecord,
    updatedPools?: BalanceTransferPools
  ) => {
    removeDeletedId(record.id);
    const updatedRecords = dedupeById([record, ...balanceTransfers.filter((r) => r.id !== record.id)]);
    setBalanceTransfers(updatedRecords);
    saveStoredBalanceTransfers(updatedRecords);

    if (updatedPools) {
      setBalancePools(updatedPools);
      saveStoredBalancePools(updatedPools);
    }

    try {
      await syncSaveBalanceTransfer(record, updatedPools);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Balance Transfer Sync Error]', err);
    }
  };

  const handleDeleteBalanceTransfer = async (
    recordId: string,
    restoredPools?: BalanceTransferPools
  ) => {
    if (!requireDeletePermission('balance transfer')) return;
    addDeletedTransferId(recordId);
    const updatedRecords = balanceTransfers.filter((r) => r.id !== recordId);
    setBalanceTransfers(updatedRecords);
    saveStoredBalanceTransfers(updatedRecords);

    if (restoredPools) {
      setBalancePools(restoredPools);
      saveStoredBalancePools(restoredPools);
    }

    try {
      await syncDeleteBalanceTransfer(recordId, restoredPools);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Balance Transfer Error]', err);
    }
  };

  const handleSaveBalancePools = async (pools: BalanceTransferPools) => {
    setBalancePools(pools);
    saveStoredBalancePools(pools);

    try {
      await syncSaveBalancePools(pools);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Pools Error]', err);
    }
  };

  // Save Repair Job
  const handleSaveRepair = async (repair: RepairJob) => {
    removeDeletedId(repair.id);
    const updated = {
      ...repair,
      updatedAt: new Date().toISOString(),
    };

    setRepairs((prev) => {
      const exists = prev.some((r) => r.id === updated.id);
      const list = exists ? prev.map((r) => (r.id === updated.id ? updated : r)) : [updated, ...prev];
      saveStoredRepairs(list);
      return list;
    });

    try {
      await syncSaveRepair(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Repair Error]', err);
    }
  };

  // Complete Repair Job -> Generate Official Customer Invoice + Update Daily Sales, Cost & Profit
  const handleCompleteRepairToInvoice = async (
    repair: RepairJob,
    settlement: RepairCompletionPayload
  ): Promise<Invoice | void> => {
    // 1. Check if repair already has an invoice or one was created referencing REP-JOB-<id>
    const linkedExisting =
      (repair.invoiceId && invoices.find((inv) => inv.id === repair.invoiceId)) ||
      invoices.find((inv) =>
        (inv.items || []).some((it) => it.productId === `REP-JOB-${repair.id}`)
      );

    if (linkedExisting) {
      setActiveInvoice(linkedExisting);
      return linkedExisting;
    }

    // 2. Synchronous double-click / race-condition lock per repair job
    if (completingRepairsRef.current.has(repair.id)) {
      return;
    }
    completingRepairsRef.current.add(repair.id);

    try {
      const nowIso = new Date().toISOString();
      const totalBill = +Math.max(0, Number(settlement.totalBill) || 0).toFixed(3);
      const partsCost = +Math.max(0, Number(settlement.partsCost) || 0).toFixed(3);
      const serviceCharge = +Math.max(0, Number(settlement.serviceCharge) || 0).toFixed(3);
      const paidAmount = +Math.max(0, Math.min(totalBill, Number(settlement.paidAmount) || 0)).toFixed(3);
      const dueAmount = Math.max(0, +(totalBill - paidAmount).toFixed(3));
      const profit = Math.max(0, +(totalBill - partsCost).toFixed(3));
      const paymentStatus: Invoice['paymentStatus'] =
        dueAmount <= 0.001 ? 'Paid' : paidAmount <= 0.001 ? 'Due' : 'Partial';

      const invoiceId = generateUniqueInvoiceId(
        dedupeById<Invoice>([...invoices, ...getStoredInvoices()]),
        settings
      );
      bumpMonotonicInvoiceSeq(invoiceId);

      const newInvoice: Invoice = {
        id: invoiceId,
        date: nowIso,
        deviceId: getDeviceId(),
        createdAt: nowIso,
        updatedAt: nowIso,
        customerName: repair.customerName || 'Customer',
        customerPhone: repair.customerPhone || '',
        items: [
          {
            productId: `REP-JOB-${repair.id}`,
            productName: `Mobile Repair & Service: ${repair.deviceModel}${
              repair.faultCategory ? ` (${repair.faultCategory})` : ''
            }`,
            category: 'Repairs & Parts',
            brand: 'Service',
            description: repair.problemDescription,
            buyPrice: partsCost, // Internal spare parts cost (never shown to customer)
            sellPrice: totalBill, // Customer sees ONLY Total Bill
            quantity: 1,
            imeis: repair.imeiOrSerial ? [repair.imeiOrSerial] : [],
            warranty: `Repair Token: ${repair.id}`,
            lineTotal: totalBill,
            profit,
            isService: partsCost <= 0,
          },
        ],
        subtotal: totalBill,
        discount: 0,
        tax: 0,
        total: totalBill,
        totalProfit: profit,
        paymentStatus,
        paidAmount,
        paymentMethod: settlement.paymentMethod || 'Cash',
        ...(settlement.bankAccountId ? { bankAccountId: settlement.bankAccountId } : {}),
        ...(settlement.bankName ? { bankName: settlement.bankName } : {}),
        ...(settlement.settlementStatus ? { settlementStatus: settlement.settlementStatus } : {}),
        ...(settlement.settledDate ? { settledDate: settlement.settledDate } : {}),
        ...(settlement.settledBankAccountId ? { settledBankAccountId: settlement.settledBankAccountId } : {}),
        ...(settlement.settledBankName ? { settledBankName: settlement.settledBankName } : {}),
        notes: settlement.notes || `Repair & Service (${repair.deviceModel} · ${repair.id})`,
        termsAndConditions: (settings.warrantyPolicy ?? settings.defaultTerms ?? '').trim(),
      };

      const updatedRepair: RepairJob = {
        ...repair,
        estimatedCost: totalBill,
        partsCost,
        serviceCharge,
        actualCost: partsCost,
        advancePaid: paidAmount,
        dueAmount,
        paymentMethod: settlement.paymentMethod || 'Cash',
        ...(settlement.bankAccountId ? { bankAccountId: settlement.bankAccountId } : {}),
        ...(settlement.bankName ? { bankName: settlement.bankName } : {}),
        ...(settlement.settlementStatus ? { settlementStatus: settlement.settlementStatus } : {}),
        ...(settlement.settledDate ? { settledDate: settlement.settledDate } : {}),
        ...(settlement.settledBankAccountId ? { settledBankAccountId: settlement.settledBankAccountId } : {}),
        ...(settlement.settledBankName ? { settledBankName: settlement.settledBankName } : {}),
        status: 'Delivered',
        invoiceId: newInvoice.id,
        completedAt: nowIso,
        deliveryDate: nowIso.slice(0, 10),
        updatedAt: nowIso,
      };

      removeDeletedId(newInvoice.id);
      removeDeletedId(updatedRepair.id);

      setInvoices((prev) => {
        const list = dedupeById<Invoice>([
          newInvoice,
          ...prev.filter((inv) => inv.id !== newInvoice.id),
        ]);
        saveStoredInvoices(list);
        return list;
      });

      setRepairs((prev) => {
        const exists = prev.some((r) => r.id === updatedRepair.id);
        const list = dedupeById<RepairJob>(
          exists
            ? prev.map((r) => (r.id === updatedRepair.id ? updatedRepair : r))
            : [updatedRepair, ...prev]
        );
        saveStoredRepairs(list);
        return list;
      });

      // Auto-register customer from repair invoice
      const autoCust = upsertCustomerFromSale(customersRef.current, {
        name: newInvoice.customerName,
        phone: newInvoice.customerPhone,
        date: newInvoice.date,
      });
      if (autoCust.changed && autoCust.savedCustomer) {
        removeDeletedId(autoCust.savedCustomer.id);
        customersRef.current = autoCust.nextCustomers;
        setCustomers(autoCust.nextCustomers);
        saveStoredCustomers(autoCust.nextCustomers);
      }

      // Open official customer Invoice immediately for Print / Thermal / PDF / WhatsApp
      setActiveInvoice(newInvoice);

      try {
        const batchOps: MultiDocBatchOp[] = [
          { collection: 'invoices', docId: newInvoice.id, data: newInvoice },
          { collection: 'repairs', docId: updatedRepair.id, data: updatedRepair },
        ];
        if (autoCust.changed && autoCust.savedCustomer) {
          batchOps.push({
            collection: 'customers',
            docId: autoCust.savedCustomer.id,
            data: autoCust.savedCustomer,
          });
        }
        await syncMultiDocBatch(`rep-inv-${updatedRepair.id}-${newInvoice.id}`, batchOps);
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
      } catch (err) {
        console.error('[Firebase Complete Repair Invoice Error]', err);
        setIsCloudSynced(false);
      }

      return newInvoice;
    } finally {
      completingRepairsRef.current.delete(repair.id);
    }
  };

  // Delete Repair Job
  const handleDeleteRepair = async (id: string) => {
    if (!requireDeletePermission('repair ticket')) return;
    addDeletedRepairId(id);
    setRepairs((prev) => {
      const filtered = prev.filter((r) => r.id !== id);
      saveStoredRepairs(filtered);
      return filtered;
    });

    try {
      await syncDeleteRepair(id);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Repair Error]', err);
    }
  };

  // Save Customer Due Record
  const handleSaveCustomerDue = async (due: CustomerDueRecord) => {
    removeDeletedId(due.id);
    const updated = {
      ...due,
      updatedAt: new Date().toISOString(),
    };

    setCustomerDues((prev) => {
      const exists = prev.some((d) => d.id === updated.id);
      const list = dedupeById<CustomerDueRecord>(
        exists ? prev.map((d) => (d.id === updated.id ? updated : d)) : [updated, ...prev]
      );
      saveStoredCustomerDues(list);
      return list;
    });

    try {
      await syncSaveCustomerDue(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Customer Due Error]', err);
    }
  };

  // Delete Customer Due Record
  const handleDeleteCustomerDue = async (id: string) => {
    if (!requireDeletePermission('due record')) return;
    addDeletedDueId(id);
    setCustomerDues((prev) => {
      const filtered = prev.filter((d) => d.id !== id);
      saveStoredCustomerDues(filtered);
      return filtered;
    });

    try {
      await syncDeleteCustomerDue(id);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Customer Due Error]', err);
    }
  };

  // Update Invoice Due Payment from DueBook
  const handleUpdateInvoiceDue = async (
    invoiceId: string,
    collectedAmount: number,
    paymentMethod: PaymentMethod = 'Cash',
    settlementMeta?: PaymentSettlementMetadata
  ) => {
    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    const nowIso = new Date().toISOString();
    const currentPaid =
      inv.paymentStatus === 'Due'
        ? 0
        : inv.paidAmount ?? (inv.paymentStatus === 'Paid' ? inv.total : 0);
    const newPaid = +Math.min(inv.total, currentPaid + collectedAmount).toFixed(3);
    const newStatus = newPaid >= inv.total - 0.001 ? 'Paid' : 'Partial';
    const paymentLog = {
      id: `PAY-INV-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      amount: +collectedAmount.toFixed(3),
      paymentMethod,
      notes: 'Due Book Collection',
      ...(settlementMeta || {}),
    };
    const updatedInv: Invoice = {
      ...inv,
      paidAmount: newPaid,
      paymentStatus: newStatus,
      paymentHistory: [...(inv.paymentHistory || []), paymentLog],
      updatedAt: nowIso,
    };
    removeDeletedId(updatedInv.id);
    setInvoices((prev) => {
      const next = prev.map((item) => (item.id === updatedInv.id ? updatedInv : item));
      saveStoredInvoices(next);
      return next;
    });
    setActiveInvoice((curr) => (curr && curr.id === updatedInv.id ? updatedInv : curr));
    try {
      await syncSaveInvoice(updatedInv);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Invoice Due Collection Sync Error]', err);
      setIsCloudSynced(false);
    }
  };

  // Update Transfer Due Payment from DueBook
  const handleUpdateTransferDue = async (
    transferId: string,
    collectedAmount: number,
    paymentMethod: PaymentMethod = 'Cash',
    settlementMeta?: PaymentSettlementMetadata
  ) => {
    const tr = balanceTransfers.find((t) => t.id === transferId);
    if (!tr) return;
    const nowIso = new Date().toISOString();
    const totalCharge =
      typeof tr.amountBhd === 'number' && !isNaN(tr.amountBhd)
        ? tr.amountBhd
        : tr.customerChargeBhd ?? tr.sendAmountBhd ?? 0;
    const currentPaid =
      tr.paymentStatus === 'Due'
        ? 0
        : tr.paidAmount ?? (tr.paymentStatus === 'Paid' ? totalCharge : 0);
    const newPaid = +Math.min(totalCharge, currentPaid + collectedAmount).toFixed(3);
    const newDue = Math.max(0, +(totalCharge - newPaid).toFixed(3));
    const newStatus = newDue <= 0.001 ? 'Paid' : 'Partial';
    const paymentLog = {
      id: `PAY-TR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      amount: +collectedAmount.toFixed(3),
      paymentMethod,
      notes: 'Due Book Collection',
      ...(settlementMeta || {}),
    };
    const updatedTr: BalanceTransferRecord = {
      ...tr,
      paidAmount: newPaid,
      dueAmount: newDue,
      paymentStatus: newStatus,
      paymentHistory: [...(tr.paymentHistory || []), paymentLog],
      updatedAt: nowIso,
    };
    handleSaveBalanceTransfer(updatedTr);
  };

  // Update Repair Due Payment from DueBook
  const handleUpdateRepairDue = async (
    repairId: string,
    collectedAmount: number,
    paymentMethod: PaymentMethod = 'Cash',
    settlementMeta?: PaymentSettlementMetadata
  ) => {
    const rep = repairs.find((r) => r.id === repairId);
    if (!rep) return;
    const nowIso = new Date().toISOString();
    const newAdvance = +(rep.advancePaid + collectedAmount).toFixed(3);
    const newDue = Math.max(0, +(rep.estimatedCost - newAdvance).toFixed(3));
    const paymentLog = {
      id: `PAY-REP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      amount: +collectedAmount.toFixed(3),
      paymentMethod,
      notes: 'Due Book Collection',
      ...(settlementMeta || {}),
    };
    const updatedRep: RepairJob = {
      ...rep,
      advancePaid: newAdvance,
      dueAmount: newDue,
      paymentHistory: [...(rep.paymentHistory || []), paymentLog],
      updatedAt: nowIso,
    };
    handleSaveRepair(updatedRep);
  };

  // Update Purchase Supplier Due Payment from DueBook or Purchases
  const handleUpdatePurchaseDue = async (
    purchaseId: string,
    collectedAmount: number,
    paymentMethod: PaymentMethod = 'Cash',
    settlementMeta?: PaymentSettlementMetadata
  ) => {
    const purchase = purchases.find((p) => p.id === purchaseId);
    if (!purchase) return;
    const nowIso = new Date().toISOString();
    const curPaid = purchase.paymentStatus === 'Due' ? 0 : purchase.paidAmount || 0;
    const newPaid = +Math.min(purchase.totalAmount, curPaid + collectedAmount).toFixed(3);
    const newDue = Math.max(0, +(purchase.totalAmount - newPaid).toFixed(3));
    const newStatus = newDue <= 0.001 ? 'Paid' : 'Partial';
    const paymentLog = {
      id: `PAY-PUR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      amount: +collectedAmount.toFixed(3),
      paymentMethod,
      notes: 'Supplier Due Payment',
      ...(settlementMeta || {}),
    };
    const updatedPurchase: PurchaseRecord = {
      ...purchase,
      paidAmount: newPaid,
      dueAmount: newDue,
      paymentStatus: newStatus,
      paymentHistory: [...(purchase.paymentHistory || []), paymentLog],
      updatedAt: nowIso,
    };
    handleSavePurchase(updatedPurchase);
  };

  // Customer Handlers
  const handleSaveCustomer = async (customer: CustomerRecord) => {
    removeDeletedId(customer.id);
    const updated = {
      ...customer,
      updatedAt: new Date().toISOString(),
    };
    const computeNextCustomers = (prev: CustomerRecord[]) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
    };
    const syncList = computeNextCustomers(customersRef.current);
    customersRef.current = syncList;
    saveStoredCustomers(syncList);
    setCustomers((prev) => {
      const list = computeNextCustomers(prev);
      customersRef.current = list;
      return list;
    });

    try {
      await syncSaveCustomer(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Customer Error]', err);
    }
  };

  const handleReceiveAdvance = async (
    advance: CustomerAdvanceRecord,
    updatedCustomer: CustomerRecord
  ) => {
    removeDeletedId(advance.id);
    await handleSaveCustomer(updatedCustomer);
    setCustomerAdvances((prev) => {
      const next = dedupeById<CustomerAdvanceRecord>([
        advance,
        ...prev.filter((a) => a.id !== advance.id),
      ]);
      saveStoredCustomerAdvances(next);
      return next;
    });

    try {
      await syncSaveCustomerAdvance(advance);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save CustomerAdvance Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteCustomerAdvance = async (advanceId: string) => {
    if (!requireDeletePermission('customer advance record')) return;
    const targetAdvance = customerAdvances.find((a) => a.id === advanceId);
    addDeletedCustomerAdvanceId(advanceId);

    setCustomerAdvances((prev) => {
      const next = prev.filter((a) => a.id !== advanceId);
      saveStoredCustomerAdvances(next);
      return next;
    });

    if (targetAdvance) {
      const matchedCustomer = customers.find(
        (c) =>
          (targetAdvance.customerId && c.id === targetAdvance.customerId) ||
          (targetAdvance.customerPhone &&
            c.phone &&
            c.phone.replace(/\D/g, '') === targetAdvance.customerPhone.replace(/\D/g, '')) ||
          c.name.trim().toLowerCase() === (targetAdvance.customerName || '').trim().toLowerCase()
      );
      if (matchedCustomer && (matchedCustomer.advanceBalance || 0) > 0) {
        const nextBalance = Math.max(
          0,
          +((matchedCustomer.advanceBalance || 0) - (Number(targetAdvance.amount) || 0)).toFixed(3)
        );
        await handleSaveCustomer({
          ...matchedCustomer,
          advanceBalance: nextBalance,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    try {
      await syncDeleteCustomerAdvance(advanceId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete CustomerAdvance Error]', err);
    }
  };

  const handleDeleteCustomer = async (customerId: string) => {
    if (!requireDeletePermission('customer')) return;
    const nextSync = customersRef.current.filter((c) => c.id !== customerId);
    customersRef.current = nextSync;
    saveStoredCustomers(nextSync);
    setCustomers((prev) => {
      const filtered = prev.filter((c) => c.id !== customerId);
      customersRef.current = filtered;
      return filtered;
    });

    try {
      await syncDeleteCustomer(customerId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Customer Error]', err);
    }
  };

  // Party Supplier Handlers
  const handleSaveParty = async (party: PartySupplierRecord) => {
    removeDeletedId(party.id);
    const updated = {
      ...party,
      updatedAt: new Date().toISOString(),
    };
    setParties((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      const list = dedupeById<PartySupplierRecord>(
        exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev]
      );
      saveStoredParties(list);
      return list;
    });

    try {
      await syncSaveParty(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Party Error]', err);
    }
  };

  const handleDeleteParty = async (partyId: string) => {
    if (!requireDeletePermission('party / supplier')) return;
    setParties((prev) => {
      const filtered = prev.filter((p) => p.id !== partyId);
      saveStoredParties(filtered);
      return filtered;
    });

    try {
      await syncDeleteParty(partyId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Party Error]', err);
    }
  };

  // Owner Handover Purchases & Settlements Handlers (100% isolated from Main Purchases)
  const handleSaveHandoverPurchase = async (purchase: OwnerHandoverPurchase) => {
    removeDeletedId(purchase.id);
    const updated = {
      ...purchase,
      updatedAt: new Date().toISOString(),
    };
    setOwnerHandoverPurchases((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      const list = dedupeById<OwnerHandoverPurchase>(
        exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev]
      );
      saveStoredOwnerHandoverPurchases(list);
      return list;
    });

    try {
      await syncSaveOwnerHandoverPurchase(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save OwnerHandoverPurchase Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteHandoverPurchase = async (purchaseId: string) => {
    if (!requireDeletePermission('owner handover purchase')) return;
    setOwnerHandoverPurchases((prev) => {
      const filtered = prev.filter((p) => p.id !== purchaseId);
      saveStoredOwnerHandoverPurchases(filtered);
      return filtered;
    });

    try {
      await syncDeleteOwnerHandoverPurchase(purchaseId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete OwnerHandoverPurchase Error]', err);
    }
  };

  const handleSaveHandover = async (record: OwnerHandoverRecord) => {
    removeDeletedId(record.id);
    const updated = {
      ...record,
      updatedAt: new Date().toISOString(),
    };
    setOwnerHandovers((prev) => {
      const exists = prev.some((h) => h.id === updated.id);
      const list = dedupeById<OwnerHandoverRecord>(
        exists ? prev.map((h) => (h.id === updated.id ? updated : h)) : [updated, ...prev]
      );
      saveStoredOwnerHandovers(list);
      return list;
    });

    try {
      await syncSaveOwnerHandover(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save OwnerHandover Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteHandover = async (handoverId: string) => {
    if (!requireDeletePermission('owner handover settlement')) return;
    setOwnerHandovers((prev) => {
      const filtered = prev.filter((h) => h.id !== handoverId);
      saveStoredOwnerHandovers(filtered);
      return filtered;
    });

    try {
      await syncDeleteOwnerHandover(handoverId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete OwnerHandover Error]', err);
    }
  };

  // Cash & Bank Manual Entries / Transfers Handlers
  const handleSaveCashBankEntry = async (entry: CashBankEntry) => {
    removeDeletedId(entry.id);
    const updated = {
      ...entry,
      updatedAt: new Date().toISOString(),
    };
    setCashBankEntries((prev) => {
      const exists = prev.some((e) => e.id === updated.id);
      const list = dedupeById<CashBankEntry>(
        exists ? prev.map((e) => (e.id === updated.id ? updated : e)) : [updated, ...prev]
      );
      saveStoredCashBankEntries(list);
      return list;
    });

    try {
      await syncSaveCashBankEntry(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save CashBankEntry Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteCashBankEntry = async (entryId: string) => {
    if (!requireDeletePermission('cash/bank entry')) return;
    addDeletedCashBankEntryId(entryId);
    setCashBankEntries((prev) => {
      const filtered = prev.filter((e) => e.id !== entryId);
      saveStoredCashBankEntries(filtered);
      return filtered;
    });

    try {
      await syncDeleteCashBankEntry(entryId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete CashBankEntry Error]', err);
    }
  };

  // Field Sale Agents & Staff Handlers
  const handleSaveFieldAgent = async (agent: FieldAgent) => {
    removeDeletedId(agent.id);
    const updated: FieldAgent = {
      ...agent,
      updatedAt: new Date().toISOString(),
    };
    setFieldAgents((prev) => {
      const exists = prev.some((a) => a.id === updated.id);
      const list = dedupeById<FieldAgent>(
        exists
          ? prev.map((a) => (a.id === updated.id ? updated : a))
          : [updated, ...prev]
      );
      saveStoredFieldAgents(list);
      return list;
    });

    try {
      await syncSaveFieldAgent(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save FieldAgent Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteFieldAgent = async (agentId: string) => {
    if (!requireDeletePermission('field sales agent')) return;
    addDeletedFieldAgentId(agentId);
    setFieldAgents((prev) => {
      const filtered = prev.filter((a) => a.id !== agentId);
      saveStoredFieldAgents(filtered);
      return filtered;
    });

    try {
      await syncDeleteFieldAgent(agentId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete FieldAgent Error]', err);
    }
  };

  const handleAssignInvoiceAgent = async (invoice: Invoice, agent: FieldAgent | null) => {
    removeDeletedId(invoice.id);
    const updatedInvoice: Invoice = {
      ...invoice,
      agentId: agent ? agent.id : undefined,
      agentName: agent ? agent.name : undefined,
      agentCommission: undefined,
      updatedAt: new Date().toISOString(),
    };

    setInvoices((prev) => {
      const list = prev.map((inv) => (inv.id === updatedInvoice.id ? updatedInvoice : inv));
      saveStoredInvoices(list);
      return list;
    });

    try {
      await syncSaveInvoice(updatedInvoice);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Assign Invoice Agent Error]', err);
    }
  };

  // Shop Bank Accounts Handlers
  const handleSaveBankAccount = async (account: BankAccount) => {
    removeDeletedId(account.id);
    const updated: BankAccount = {
      ...account,
      updatedAt: new Date().toISOString(),
    };
    const otherUpdates: BankAccount[] = [];
    setBankAccounts((prev) => {
      const exists = prev.some((b) => b.id === updated.id);
      let nextList = exists
        ? prev.map((b) => (b.id === updated.id ? updated : b))
        : [updated, ...prev];
      if (updated.isDefault) {
        nextList = nextList.map((b) => {
          if (b.id !== updated.id && b.isDefault) {
            const cleared = { ...b, isDefault: false, updatedAt: new Date().toISOString() };
            otherUpdates.push(cleared);
            return cleared;
          }
          return b;
        });
      }
      const deduped = dedupeById<BankAccount>(nextList);
      saveStoredBankAccounts(deduped);
      return deduped;
    });

    try {
      await syncSaveBankAccount(updated);
      for (const other of otherUpdates) {
        await syncSaveBankAccount(other);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save BankAccount Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteBankAccount = async (accountId: string) => {
    if (!requireDeletePermission('bank account')) return;
    addDeletedBankAccountId(accountId);
    setBankAccounts((prev) => {
      const filtered = prev.filter((b) => b.id !== accountId);
      saveStoredBankAccounts(filtered);
      return filtered;
    });

    try {
      await syncDeleteBankAccount(accountId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete BankAccount Error]', err);
    }
  };

  // Post-Dated Cheque (PDC) Register & Pending Card/Bank Settlement Handlers
  const handleSavePdcCheque = async (cheque: PdcChequeRecord) => {
    removeDeletedId(cheque.id);
    const updated: PdcChequeRecord = {
      ...cheque,
      amount: +Math.max(0, Number(cheque.amount) || 0).toFixed(3),
      updatedAt: new Date().toISOString(),
    };
    setPdcCheques((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      const list = dedupeById<PdcChequeRecord>(
        exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev]
      );
      list.sort((a, b) =>
        (b.dueDate || b.issueDate || '').localeCompare(a.dueDate || a.issueDate || '')
      );
      saveStoredPdcCheques(list);
      return list;
    });

    try {
      await syncSavePdcCheque(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save PdcCheque Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeletePdcCheque = async (chequeId: string) => {
    if (!requireDeletePermission('PDC cheque')) return;
    addDeletedPdcChequeId(chequeId);
    setPdcCheques((prev) => {
      const filtered = prev.filter((c) => c.id !== chequeId);
      saveStoredPdcCheques(filtered);
      return filtered;
    });

    try {
      await syncDeletePdcCheque(chequeId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete PdcCheque Error]', err);
    }
  };

  const handleClearPdcCheque = async (
    cheque: PdcChequeRecord,
    bankAccountId: string,
    clearedDate: string
  ) => {
    const nowIso = new Date().toISOString();
    const targetBank =
      bankAccounts.find((b) => b.id === bankAccountId) ||
      resolvePreferredBankForPayment(bankAccounts, 'Bank Transfer');
    const targetBankName = targetBank
      ? formatBankAccountLabel(targetBank)
      : cheque.targetBankName || 'Bank Account';
    const clearedLocalDate = clearedDate || nowIso.slice(0, 10);
    const clearedIso =
      clearedLocalDate.length === 10 ? `${clearedLocalDate}T12:00:00.000Z` : clearedLocalDate;

    const updatedCheque: PdcChequeRecord = {
      ...cheque,
      status: 'cleared',
      clearedDate: clearedLocalDate,
      targetBankAccountId: targetBank?.id || bankAccountId || cheque.targetBankAccountId,
      targetBankName,
      updatedAt: nowIso,
    };

    removeDeletedId(updatedCheque.id);
    const batchOps: MultiDocBatchOp[] = [
      { collection: 'pdcCheques', docId: updatedCheque.id, data: updatedCheque },
    ];

    setPdcCheques((prev) => {
      const exists = prev.some((c) => c.id === updatedCheque.id);
      const list = dedupeById<PdcChequeRecord>(
        exists
          ? prev.map((c) => (c.id === updatedCheque.id ? updatedCheque : c))
          : [updatedCheque, ...prev]
      );
      list.sort((a, b) =>
        (b.dueDate || b.issueDate || '').localeCompare(a.dueDate || a.issueDate || '')
      );
      saveStoredPdcCheques(list);
      return list;
    });

    const chequeAmount = +Math.max(0, Number(cheque.amount) || 0).toFixed(3);

    // Atomically link PDC clearance to Invoice / Manual Due / Supplier Purchase using viaPdcId (prevents double counting)
    if (chequeAmount > 0 && cheque.referenceId && cheque.referenceType === 'invoice') {
      const inv = invoices.find((i) => i.id === cheque.referenceId);
      const alreadyLinked = inv?.paymentHistory?.some((p) => p.viaPdcId === cheque.id);
      if (inv && !alreadyLinked) {
        const currentPaid =
          inv.paymentStatus === 'Due'
            ? 0
            : inv.paidAmount ?? (inv.paymentStatus === 'Paid' ? inv.total : 0);
        const remainingDue = Math.max(0, +((Number(inv.total) || 0) - currentPaid).toFixed(3));
        const appliedAmt = +Math.min(remainingDue, chequeAmount).toFixed(3);
        if (appliedAmt > 0) {
          const newPaid = +(currentPaid + appliedAmt).toFixed(3);
          const newStatus: Invoice['paymentStatus'] =
            newPaid >= (Number(inv.total) || 0) - 0.001 ? 'Paid' : 'Partial';
          const updatedInv: Invoice = {
            ...inv,
            paidAmount: newPaid,
            paymentStatus: newStatus,
            paymentHistory: [
              ...(inv.paymentHistory || []),
              {
                id: `PAY-PDC-${cheque.id}`,
                date: clearedIso,
                amount: appliedAmt,
                paymentMethod: 'Bank Transfer',
                bankAccountId: updatedCheque.targetBankAccountId,
                bankName: targetBankName,
                notes: `PDC Cheque #${cheque.chequeNumber} Cleared`,
                viaPdcId: cheque.id,
                settlementStatus: 'settled',
                settledDate: clearedIso,
                settledBankAccountId: updatedCheque.targetBankAccountId,
                settledBankName: targetBankName,
              },
            ],
            updatedAt: nowIso,
          };
          removeDeletedId(updatedInv.id);
          setInvoices((prev) => {
            const next = prev.map((i) => (i.id === updatedInv.id ? updatedInv : i));
            saveStoredInvoices(next);
            return next;
          });
          batchOps.push({ collection: 'invoices', docId: updatedInv.id, data: updatedInv });
        }
      }
    } else if (chequeAmount > 0 && cheque.referenceId && cheque.referenceType === 'customer_due') {
      const due = customerDues.find((d) => d.id === cheque.referenceId);
      const alreadyLinked = due?.payments?.some((p) => p.viaPdcId === cheque.id);
      if (due && !alreadyLinked) {
        const currentPaid = Number(due.paidAmount) || 0;
        const totalDueAmt = Number(due.totalAmount) || 0;
        const remainingDue = Math.max(0, +(totalDueAmt - currentPaid).toFixed(3));
        const appliedAmt = +Math.min(remainingDue, chequeAmount).toFixed(3);
        if (appliedAmt > 0) {
          const newPaid = +(currentPaid + appliedAmt).toFixed(3);
          const newDue = Math.max(0, +(totalDueAmt - newPaid).toFixed(3));
          const newStatus: CustomerDueRecord['status'] = newDue <= 0.001 ? 'Cleared' : 'Partial';
          const updatedDue: CustomerDueRecord = {
            ...due,
            paidAmount: newPaid,
            dueAmount: newDue,
            status: newStatus,
            payments: [
              ...(due.payments || []),
              {
                id: `PAY-PDC-${cheque.id}`,
                date: clearedIso,
                amount: appliedAmt,
                paymentMethod: 'Bank Transfer',
                bankAccountId: updatedCheque.targetBankAccountId,
                bankName: targetBankName,
                notes: `PDC Cheque #${cheque.chequeNumber} Cleared`,
                viaPdcId: cheque.id,
                settlementStatus: 'settled',
                settledDate: clearedIso,
                settledBankAccountId: updatedCheque.targetBankAccountId,
                settledBankName: targetBankName,
              },
            ],
            updatedAt: nowIso,
          };
          removeDeletedId(updatedDue.id);
          setCustomerDues((prev) => {
            const next = prev.map((d) => (d.id === updatedDue.id ? updatedDue : d));
            saveStoredCustomerDues(next);
            return next;
          });
          batchOps.push({ collection: 'customerDues', docId: updatedDue.id, data: updatedDue });
        }
      }
    } else if (chequeAmount > 0 && cheque.referenceId && cheque.referenceType === 'purchase') {
      const pur = purchases.find((p) => p.id === cheque.referenceId);
      const alreadyLinked = pur?.paymentHistory?.some((p) => p.viaPdcId === cheque.id);
      if (pur && !alreadyLinked) {
        const currentPaid = pur.paymentStatus === 'Due' ? 0 : Number(pur.paidAmount) || 0;
        const totalPurAmt = Number(pur.totalAmount) || 0;
        const remainingDue = Math.max(0, +(totalPurAmt - currentPaid).toFixed(3));
        const appliedAmt = +Math.min(remainingDue, chequeAmount).toFixed(3);
        if (appliedAmt > 0) {
          const newPaid = +(currentPaid + appliedAmt).toFixed(3);
          const newDue = Math.max(0, +(totalPurAmt - newPaid).toFixed(3));
          const newStatus: PurchaseRecord['paymentStatus'] =
            newDue <= 0.001 ? 'Paid' : 'Partial';
          const updatedPur: PurchaseRecord = {
            ...pur,
            paidAmount: newPaid,
            dueAmount: newDue,
            paymentStatus: newStatus,
            paymentHistory: [
              ...(pur.paymentHistory || []),
              {
                id: `PAY-PDC-${cheque.id}`,
                date: clearedIso,
                amount: appliedAmt,
                paymentMethod: 'Bank Transfer',
                bankAccountId: updatedCheque.targetBankAccountId,
                bankName: targetBankName,
                notes: `PDC Cheque #${cheque.chequeNumber} Cleared`,
                viaPdcId: cheque.id,
                settlementStatus: 'settled',
                settledDate: clearedIso,
                settledBankAccountId: updatedCheque.targetBankAccountId,
                settledBankName: targetBankName,
              },
            ],
            updatedAt: nowIso,
          };
          removeDeletedId(updatedPur.id);
          setPurchases((prev) => {
            const next = prev.map((p) => (p.id === updatedPur.id ? updatedPur : p));
            saveStoredPurchases(next);
            return next;
          });
          batchOps.push({ collection: 'purchases', docId: updatedPur.id, data: updatedPur });
        }
      }
    }

    try {
      await syncMultiDocBatch(`pdc-clear-${cheque.id}-${Date.now()}`, batchOps);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Clear PdcCheque Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleSettlePendingPayments = async (
    items: PendingSettlementItem[],
    bankAccountId: string,
    settledDate: string,
    processingFee: number,
    referenceNo: string
  ) => {
    if (!items || items.length === 0) return;
    const nowIso = new Date().toISOString();
    const targetBank =
      bankAccounts.find((b) => b.id === bankAccountId) ||
      resolvePreferredBankForPayment(bankAccounts, 'Card');
    const resolvedBankId = targetBank?.id || bankAccountId || undefined;
    const resolvedBankName = targetBank ? formatBankAccountLabel(targetBank) : 'Bank Account';
    const settledLocalDate = settledDate || nowIso.slice(0, 10);
    const settledIso =
      settledLocalDate.length === 10 ? `${settledLocalDate}T12:00:00.000Z` : settledLocalDate;
    const cleanFee = +Math.max(0, Number(processingFee) || 0).toFixed(3);
    const cleanRef = (referenceNo || '').trim() || undefined;
    const feeExpenseId =
      cleanFee > 0 ? `EXP-FEE-${Date.now()}-${Math.floor(100 + Math.random() * 900)}` : undefined;

    const invoiceMap = new Map<string, Invoice>(invoices.map((i) => [i.id, i]));
    const modifiedInvoiceIds = new Set<string>();

    const transferMap = new Map<string, BalanceTransferRecord>(
      balanceTransfers.map((t) => [t.id, t])
    );
    const modifiedTransferIds = new Set<string>();

    const repairMap = new Map<string, RepairJob>(repairs.map((r) => [r.id, r]));
    const modifiedRepairIds = new Set<string>();

    const dueMap = new Map<string, CustomerDueRecord>(customerDues.map((d) => [d.id, d]));
    const modifiedDueIds = new Set<string>();

    const advanceMap = new Map<string, CustomerAdvanceRecord>(
      customerAdvances.map((a) => [a.id, a])
    );
    const modifiedAdvanceIds = new Set<string>();

    const partyPaymentMap = new Map<string, PartyPaymentRecord>(
      partyPayments.map((p) => [p.id, p])
    );
    const modifiedPartyPaymentIds = new Set<string>();

    const totalGross = items.reduce((s, it) => s + Math.max(0, Number(it.amount) || 0), 0);

    items.forEach((item, idx) => {
      const shareFee =
        cleanFee > 0 && idx === 0
          ? cleanFee
          : 0;
      const settlementPatch = {
        settlementStatus: 'settled' as const,
        settledDate: settledIso,
        settledBankAccountId: resolvedBankId,
        settledBankName: resolvedBankName,
        ...(shareFee > 0 ? { settlementFee: shareFee } : {}),
        ...(feeExpenseId ? { settlementExpenseId: feeExpenseId } : {}),
        ...(cleanRef ? { settlementRef: cleanRef } : {}),
      };

      if (item.sourceType === 'invoice') {
        const inv = invoiceMap.get(item.recordId);
        if (inv) {
          invoiceMap.set(inv.id, {
            ...inv,
            ...settlementPatch,
            bankAccountId: inv.bankAccountId || resolvedBankId,
            bankName: inv.bankName || resolvedBankName,
            updatedAt: nowIso,
          });
          modifiedInvoiceIds.add(inv.id);
        }
      } else if (item.sourceType === 'invoice_due' && item.paymentLogId) {
        const inv = invoiceMap.get(item.recordId);
        if (inv) {
          invoiceMap.set(inv.id, {
            ...inv,
            paymentHistory: (inv.paymentHistory || []).map((log) =>
              log.id === item.paymentLogId
                ? {
                    ...log,
                    ...settlementPatch,
                    bankAccountId: log.bankAccountId || resolvedBankId,
                    bankName: log.bankName || resolvedBankName,
                  }
                : log
            ),
            updatedAt: nowIso,
          });
          modifiedInvoiceIds.add(inv.id);
        }
      } else if (item.sourceType === 'transfer') {
        const tr = transferMap.get(item.recordId);
        if (tr) {
          transferMap.set(tr.id, {
            ...tr,
            ...settlementPatch,
            bankAccountId: tr.bankAccountId || resolvedBankId,
            bankName: tr.bankName || resolvedBankName,
            updatedAt: nowIso,
          });
          modifiedTransferIds.add(tr.id);
        }
      } else if (item.sourceType === 'transfer_due' && item.paymentLogId) {
        const tr = transferMap.get(item.recordId);
        if (tr) {
          transferMap.set(tr.id, {
            ...tr,
            paymentHistory: (tr.paymentHistory || []).map((log) =>
              log.id === item.paymentLogId
                ? {
                    ...log,
                    ...settlementPatch,
                    bankAccountId: log.bankAccountId || resolvedBankId,
                    bankName: log.bankName || resolvedBankName,
                  }
                : log
            ),
            updatedAt: nowIso,
          });
          modifiedTransferIds.add(tr.id);
        }
      } else if (item.sourceType === 'repair') {
        const rep = repairMap.get(item.recordId);
        if (rep) {
          repairMap.set(rep.id, {
            ...rep,
            ...settlementPatch,
            bankAccountId: rep.bankAccountId || resolvedBankId,
            bankName: rep.bankName || resolvedBankName,
            updatedAt: nowIso,
          });
          modifiedRepairIds.add(rep.id);
        }
      } else if (item.sourceType === 'repair_due' && item.paymentLogId) {
        const rep = repairMap.get(item.recordId);
        if (rep) {
          repairMap.set(rep.id, {
            ...rep,
            paymentHistory: (rep.paymentHistory || []).map((log) =>
              log.id === item.paymentLogId
                ? {
                    ...log,
                    ...settlementPatch,
                    bankAccountId: log.bankAccountId || resolvedBankId,
                    bankName: log.bankName || resolvedBankName,
                  }
                : log
            ),
            updatedAt: nowIso,
          });
          modifiedRepairIds.add(rep.id);
        }
      } else if (item.sourceType === 'manual_due' && item.paymentLogId) {
        const due = dueMap.get(item.recordId);
        if (due) {
          dueMap.set(due.id, {
            ...due,
            payments: (due.payments || []).map((log) =>
              log.id === item.paymentLogId
                ? {
                    ...log,
                    ...settlementPatch,
                    bankAccountId: log.bankAccountId || resolvedBankId,
                    bankName: log.bankName || resolvedBankName,
                  }
                : log
            ),
            updatedAt: nowIso,
          });
          modifiedDueIds.add(due.id);
        }
      } else if (item.sourceType === 'customer_advance') {
        const adv = advanceMap.get(item.recordId);
        if (adv) {
          advanceMap.set(adv.id, {
            ...adv,
            ...settlementPatch,
            bankAccountId: adv.bankAccountId || resolvedBankId,
            bankName: adv.bankName || resolvedBankName,
            updatedAt: nowIso,
          });
          modifiedAdvanceIds.add(adv.id);
        }
      } else if (item.sourceType === 'party_payment') {
        const pp = partyPaymentMap.get(item.recordId);
        if (pp) {
          partyPaymentMap.set(pp.id, {
            ...pp,
            ...settlementPatch,
            bankAccountId: pp.bankAccountId || resolvedBankId,
            bankName: pp.bankName || resolvedBankName,
            updatedAt: nowIso,
          });
          modifiedPartyPaymentIds.add(pp.id);
        }
      }
    });

    const batchOps: MultiDocBatchOp[] = [];

    if (modifiedInvoiceIds.size > 0) {
      const nextInvoices = Array.from(invoiceMap.values());
      setInvoices(nextInvoices);
      saveStoredInvoices(nextInvoices);
      modifiedInvoiceIds.forEach((id) => {
        const doc = invoiceMap.get(id);
        if (doc) batchOps.push({ collection: 'invoices', docId: doc.id, data: doc });
      });
    }

    if (modifiedTransferIds.size > 0) {
      const nextTransfers = Array.from(transferMap.values());
      setBalanceTransfers(nextTransfers);
      saveStoredBalanceTransfers(nextTransfers);
      modifiedTransferIds.forEach((id) => {
        const doc = transferMap.get(id);
        if (doc) batchOps.push({ collection: 'balanceTransfers', docId: doc.id, data: doc });
      });
    }

    if (modifiedRepairIds.size > 0) {
      const nextRepairs = Array.from(repairMap.values());
      setRepairs(nextRepairs);
      saveStoredRepairs(nextRepairs);
      modifiedRepairIds.forEach((id) => {
        const doc = repairMap.get(id);
        if (doc) batchOps.push({ collection: 'repairs', docId: doc.id, data: doc });
      });
    }

    if (modifiedDueIds.size > 0) {
      const nextDues = Array.from(dueMap.values());
      setCustomerDues(nextDues);
      saveStoredCustomerDues(nextDues);
      modifiedDueIds.forEach((id) => {
        const doc = dueMap.get(id);
        if (doc) batchOps.push({ collection: 'customerDues', docId: doc.id, data: doc });
      });
    }

    if (modifiedAdvanceIds.size > 0) {
      const nextAdvances = Array.from(advanceMap.values());
      setCustomerAdvances(nextAdvances);
      saveStoredCustomerAdvances(nextAdvances);
      modifiedAdvanceIds.forEach((id) => {
        const doc = advanceMap.get(id);
        if (doc) batchOps.push({ collection: 'customerAdvances', docId: doc.id, data: doc });
      });
    }

    if (modifiedPartyPaymentIds.size > 0) {
      const nextPartyPayments = Array.from(partyPaymentMap.values());
      setPartyPayments(nextPartyPayments);
      saveStoredPartyPayments(nextPartyPayments);
      modifiedPartyPaymentIds.forEach((id) => {
        const doc = partyPaymentMap.get(id);
        if (doc) batchOps.push({ collection: 'partyPayments', docId: doc.id, data: doc });
      });
    }

    if (cleanFee > 0 && feeExpenseId) {
      removeDeletedId(feeExpenseId);
      const feeExpense: ShopExpense = {
        id: feeExpenseId,
        title: `Card / Bank Settlement Fee (${items.length} tx)${cleanRef ? ` · Ref: ${cleanRef}` : ''}`,
        category: 'Other',
        amount: cleanFee,
        date: settledLocalDate,
        paymentMethod: 'Bank Transfer',
        bankAccountId: resolvedBankId,
        bankName: resolvedBankName,
        notes: `Bank processing fee deducted on settling ${totalGross.toFixed(3)} ${settings.currency} (${items.map((it) => it.recordId).join(', ')})`,
        createdAt: nowIso,
      };
      setExpenses((prev) => {
        const next = dedupeById<ShopExpense>([feeExpense, ...prev]);
        saveStoredExpenses(next);
        return next;
      });
      batchOps.push({ collection: 'expenses', docId: feeExpense.id, data: feeExpense });
    }

    if (batchOps.length > 0) {
      try {
        await syncMultiDocBatch(`settle-${Date.now()}`, batchOps);
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
      } catch (err) {
        console.error('[Firebase SettlePendingPayments Error]', err);
        setIsCloudSynced(false);
      }
    }
  };

  // Field Agent Cash Handover Handlers
  const handleSaveAgentHandover = async (handover: AgentHandoverRecord) => {
    removeDeletedId(handover.id);
    const updated: AgentHandoverRecord = {
      ...handover,
      updatedAt: new Date().toISOString(),
    };
    setAgentHandovers((prev) => {
      const exists = prev.some((h) => h.id === updated.id);
      const list = dedupeById<AgentHandoverRecord>(
        exists
          ? prev.map((h) => (h.id === updated.id ? updated : h))
          : [updated, ...prev]
      );
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredAgentHandovers(list);
      return list;
    });

    try {
      await syncSaveAgentHandover(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save AgentHandover Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteAgentHandover = async (handoverId: string) => {
    if (!requireDeletePermission('agent handover record')) return;
    addDeletedAgentHandoverId(handoverId);
    setAgentHandovers((prev) => {
      const filtered = prev.filter((h) => h.id !== handoverId);
      saveStoredAgentHandovers(filtered);
      return filtered;
    });

    try {
      await syncDeleteAgentHandover(handoverId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete AgentHandover Error]', err);
    }
  };

  // ==================== SALE ORDERS, CREDIT/DEBIT NOTES & PARTY PAYMENTS ====================
  const handleSaveSaleOrder = async (order: SaleOrder) => {
    removeDeletedId(order.id);
    const nowIso = new Date().toISOString();
    const updated: SaleOrder = {
      ...order,
      updatedAt: nowIso,
    };
    setSaleOrders((prev) => {
      const exists = prev.some((o) => o.id === updated.id);
      const list = dedupeById<SaleOrder>(
        exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev]
      );
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredSaleOrders(list);
      return list;
    });
    try {
      await syncSaveSaleOrder(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save SaleOrder Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteSaleOrder = async (orderId: string) => {
    if (!requireDeletePermission('sale order')) return;
    addDeletedSaleOrderId(orderId);
    setSaleOrders((prev) => {
      const filtered = prev.filter((o) => o.id !== orderId);
      saveStoredSaleOrders(filtered);
      return filtered;
    });
    try {
      await syncDeleteSaleOrder(orderId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete SaleOrder Error]', err);
    }
  };

  const handleConvertSaleOrderToSale = async (
    order: SaleOrder,
    payment: SaleOrderConvertPaymentPayload
  ): Promise<Invoice | null> => {
    const latestOrder = saleOrders.find((o) => o.id === order.id) || order;
    if (latestOrder.status === 'converted' && latestOrder.convertedInvoiceId) {
      const existingInv = invoices.find((i) => i.id === latestOrder.convertedInvoiceId);
      if (existingInv) {
        setActiveInvoice(existingInv);
        setActiveInvoiceInitialEdit(false);
        setActiveInvoiceAutoWhatsApp(false);
        return existingInv;
      }
      return null;
    }
    if (convertingSaleOrdersRef.current.has(latestOrder.id)) {
      return null;
    }
    convertingSaleOrdersRef.current.add(latestOrder.id);

    try {
      const nowIso = new Date().toISOString();
      const storedInvs = getStoredInvoices();
      const invId = generateUniqueInvoiceId(
        dedupeById([...invoices, ...storedInvs]),
        settings
      );

      // Recompute FIFO cost/profit per line and track stock deductions
      const saleItems: SaleItem[] = [];
      const cartDeductions: {
        productId: string;
        quantity: number;
        sellPrice: number;
        warranty?: string;
        imeis?: string[];
        stockSourceLocation?: string;
      }[] = [];

      for (const line of latestOrder.items || []) {
        const qty = Math.max(1, Math.round(Number(line.quantity) || 1));
        const sellPrice = Math.max(0, Number(line.sellPrice) || 0);
        const lineTotal = +(qty * sellPrice).toFixed(3);
        const prod =
          !line.isService && line.productId && !line.productId.startsWith('custom-')
            ? inventory.find((p) => p.id === line.productId)
            : undefined;
        const locId = line.stockSourceLocation || MAIN_SHOWROOM_ID;
        const locName = line.stockSourceName || getLocationLabel(locId, godowns);

        const fifo = prod ? calculateFifoSaleAllocation(prod, qty, sellPrice) : null;
        const unitBuy = fifo ? fifo.unitBuyPrice : Math.max(0, Number(line.buyPrice) || 0);
        const profit = fifo
          ? fifo.totalProfit
          : +(lineTotal - unitBuy * qty).toFixed(3);

        saleItems.push({
          productId: line.productId,
          productName: line.productName,
          category: line.category || prod?.category || 'Other',
          buyPrice: unitBuy,
          sellPrice,
          quantity: qty,
          imeis: line.imeis || [],
          warranty: sanitizeItemWarranty(line.warranty),
          lineTotal,
          profit,
          isService: Boolean(line.isService || !prod),
          stockSourceLocation: locId,
          stockSourceName: locName,
          ...(prod?.isConsignment ? { isConsignment: true } : {}),
          ...(prod?.consignmentId ? { consignmentId: prod.consignmentId } : {}),
          ...(prod?.consignorName ? { consignorName: prod.consignorName } : {}),
        });

        if (prod && !line.isService && !line.productId.startsWith('custom-')) {
          cartDeductions.push({
            productId: prod.id,
            quantity: qty,
            sellPrice,
            warranty: line.warranty,
            imeis: line.imeis || [],
            stockSourceLocation: locId,
          });
        }
      }

      const subtotal = +saleItems.reduce((s, it) => s + it.lineTotal, 0).toFixed(3);
      const discount = Math.max(0, Number(latestOrder.discount) || 0);
      const isVatEnabled = Boolean(settings.enableVat);
      const vatRate =
        isVatEnabled && typeof settings.defaultVatRate === 'number'
          ? settings.defaultVatRate
          : 10;
      const isVatExclusive = settings.vatPricingMode === 'exclusive';
      const netBase = Math.max(0, +(subtotal - discount).toFixed(3));
      const computedTax =
        !isVatEnabled || vatRate <= 0
          ? 0
          : isVatExclusive
          ? +((netBase * vatRate) / 100).toFixed(3)
          : +(netBase - netBase / (1 + vatRate / 100)).toFixed(3);
      const grandTotal =
        isVatEnabled && isVatExclusive
          ? +(netBase + computedTax).toFixed(3)
          : netBase;
      const rawProfitSum = saleItems.reduce((s, it) => s + it.profit, 0);
      const totalProfit = +(rawProfitSum - discount).toFixed(3);

      const clampedPaid = +Math.min(grandTotal, Math.max(0, Number(payment.paidAmount) || 0)).toFixed(3);
      const paymentStatus: Invoice['paymentStatus'] =
        clampedPaid <= 0.0001
          ? 'Due'
          : clampedPaid >= grandTotal - 0.0001
          ? 'Paid'
          : 'Partial';

      const settlementFields = buildRecordPaymentFields({
        paymentMethod: payment.paymentMethod,
        paidAmount: clampedPaid,
        bankAccounts,
        selectedBankId: payment.bankAccountId,
        dateIso: nowIso,
      });

      const orderNoteTag = `Converted from Sale Order #${latestOrder.orderNumber || latestOrder.id}`;
      const combinedNotes = [orderNoteTag, payment.notes].filter(Boolean).join(' | ');

      const newInvoice: Invoice = {
        id: invId,
        customerName:
          latestOrder.customerName?.trim() ||
          (paymentStatus === 'Due' || paymentStatus === 'Partial' ? 'Due Customer' : 'Walk-in Customer'),
        customerPhone: latestOrder.customerPhone?.trim() || '',
        date: nowIso,
        deviceId: getDeviceId(),
        createdAt: nowIso,
        updatedAt: nowIso,
        items: saleItems,
        subtotal,
        discount,
        tax: isVatEnabled ? computedTax : 0,
        vatPricingMode: isVatEnabled ? (isVatExclusive ? 'exclusive' : 'inclusive') : 'none',
        vatRatePercent: isVatEnabled ? vatRate : 0,
        total: grandTotal,
        totalProfit,
        paymentMethod: payment.paymentMethod,
        paymentStatus,
        paidAmount: clampedPaid,
        ...settlementFields,
        termsAndConditions: (settings.warrantyPolicy || settings.defaultTerms || '').trim(),
        notes: combinedNotes,
      };

      const updatedInventory = deductCartItemsFromInventory(
        inventory,
        cartDeductions,
        invId,
        newInvoice.customerPhone,
        nowIso
      );

      const convertedOrder: SaleOrder = {
        ...latestOrder,
        status: 'converted',
        convertedInvoiceId: invId,
        convertedAt: nowIso,
        updatedAt: nowIso,
      };

      removeDeletedId(invId);
      removeDeletedId(convertedOrder.id);
      bumpMonotonicInvoiceSeq(invId);

      // Persist invoices, inventory, and converted order locally
      setInvoices((prev) => {
        const next = dedupeById<Invoice>([newInvoice, ...prev.filter((i) => i.id !== invId)]);
        saveStoredInvoices(next);
        return next;
      });
      setInventory(updatedInventory);
      saveStoredInventory(updatedInventory);
      setSaleOrders((prev) => {
        const next = dedupeById<SaleOrder>(
          prev.map((o) => (o.id === convertedOrder.id ? convertedOrder : o))
        );
        saveStoredSaleOrders(next);
        return next;
      });

      const batchOps: MultiDocBatchOp[] = [
        { collection: 'invoices', docId: newInvoice.id, data: newInvoice },
        { collection: 'saleOrders', docId: convertedOrder.id, data: convertedOrder },
      ];

      // Include only changed inventory items in batch
      const prevInvById = new Map(inventory.map((it) => [it.id, it]));
      updatedInventory.forEach((it) => {
        if (prevInvById.get(it.id) !== it) {
          batchOps.push({ collection: 'inventory', docId: it.id, data: it });
        }
      });

      const { nextConsignments, changedConsignments } = applyInvoiceSaleToConsignments(
        consignments,
        newInvoice
      );
      if (changedConsignments.length > 0) {
        setConsignments(nextConsignments);
        saveStoredConsignments(nextConsignments);
        changedConsignments.forEach((c) => {
          batchOps.push({ collection: 'consignments', docId: c.id, data: c });
        });
      }

      const autoCust = upsertCustomerFromSale(customersRef.current, {
        name: newInvoice.customerName,
        phone: newInvoice.customerPhone,
        date: newInvoice.date,
      });
      if (autoCust.changed && autoCust.savedCustomer) {
        removeDeletedId(autoCust.savedCustomer.id);
        customersRef.current = autoCust.nextCustomers;
        setCustomers(autoCust.nextCustomers);
        saveStoredCustomers(autoCust.nextCustomers);
        batchOps.push({
          collection: 'customers',
          docId: autoCust.savedCustomer.id,
          data: autoCust.savedCustomer,
        });
      }

      setActiveInvoice(newInvoice);
      setActiveInvoiceInitialEdit(false);
      setActiveInvoiceAutoWhatsApp(false);

      try {
        await syncMultiDocBatch(`convert-so-${convertedOrder.id}-${invId}`, batchOps);
        setIsCloudSynced(true);
        setLastSyncTime(new Date());
      } catch (err) {
        console.error('[Firebase Convert SaleOrder Error]', err);
        setIsCloudSynced(false);
      }

      return newInvoice;
    } finally {
      convertingSaleOrdersRef.current.delete(latestOrder.id);
    }
  };

  const handleSaveCreditDebitNote = async (note: CreditDebitNote) => {
    removeDeletedId(note.id);
    const nowIso = new Date().toISOString();
    const updated: CreditDebitNote = {
      ...note,
      updatedAt: nowIso,
    };
    setCreditDebitNotes((prev) => {
      const exists = prev.some((n) => n.id === updated.id);
      const list = dedupeById<CreditDebitNote>(
        exists ? prev.map((n) => (n.id === updated.id ? updated : n)) : [updated, ...prev]
      );
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredCreditDebitNotes(list);
      return list;
    });
    try {
      await syncSaveCreditDebitNote(updated);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save CreditDebitNote Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteCreditDebitNote = async (noteId: string) => {
    if (!requireDeletePermission('credit / debit note')) return;
    addDeletedCreditDebitNoteId(noteId);
    setCreditDebitNotes((prev) => {
      const filtered = prev.filter((n) => n.id !== noteId);
      saveStoredCreditDebitNotes(filtered);
      return filtered;
    });
    try {
      await syncDeleteCreditDebitNote(noteId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete CreditDebitNote Error]', err);
    }
  };

  const handleSavePartyPayment = async (payment: PartyPaymentRecord) => {
    removeDeletedId(payment.id);
    const nowIso = new Date().toISOString();
    const updated: PartyPaymentRecord = {
      ...payment,
      updatedAt: nowIso,
    };
    setPartyPayments((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      const list = dedupeById<PartyPaymentRecord>(
        exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [updated, ...prev]
      );
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      saveStoredPartyPayments(list);
      return list;
    });

    const batchOps: MultiDocBatchOp[] = [
      { collection: 'partyPayments', docId: updated.id, data: updated },
    ];
    const payAmt = +Math.max(0, Number(updated.amount) || 0).toFixed(3);
    const voucherTag = updated.voucherNumber || updated.receiptNumber || updated.id;
    const payDateIso =
      updated.date && updated.date.length === 10
        ? `${updated.date}T12:00:00.000Z`
        : updated.date || nowIso;

    // Auto-apply voucher to linked Invoice / Manual Due / Supplier Purchase using viaPartyPaymentId
    if (payAmt > 0 && updated.referenceId && updated.referenceType === 'invoice') {
      const inv = invoices.find((i) => i.id === updated.referenceId);
      const alreadyLinked = inv?.paymentHistory?.some((p) => p.viaPartyPaymentId === updated.id);
      if (inv && !alreadyLinked) {
        const currentPaid =
          inv.paymentStatus === 'Due'
            ? 0
            : inv.paidAmount ?? (inv.paymentStatus === 'Paid' ? inv.total : 0);
        const remainingDue = Math.max(0, +((Number(inv.total) || 0) - currentPaid).toFixed(3));
        const appliedAmt = +Math.min(remainingDue, payAmt).toFixed(3);
        if (appliedAmt > 0) {
          const newPaid = +(currentPaid + appliedAmt).toFixed(3);
          const newStatus: Invoice['paymentStatus'] =
            newPaid >= (Number(inv.total) || 0) - 0.001 ? 'Paid' : 'Partial';
          const updatedInv: Invoice = {
            ...inv,
            paidAmount: newPaid,
            paymentStatus: newStatus,
            paymentHistory: [
              ...(inv.paymentHistory || []),
              {
                id: `PAY-VOUCHER-${updated.id}`,
                date: payDateIso,
                amount: appliedAmt,
                paymentMethod: updated.paymentMethod,
                ...(updated.bankAccountId ? { bankAccountId: updated.bankAccountId } : {}),
                ...(updated.bankName ? { bankName: updated.bankName } : {}),
                notes: `Payment In Voucher #${voucherTag}${updated.notes ? ` · ${updated.notes}` : ''}`,
                viaPartyPaymentId: updated.id,
                ...(updated.settlementStatus ? { settlementStatus: updated.settlementStatus } : {}),
                ...(updated.settledDate ? { settledDate: updated.settledDate } : {}),
                ...(updated.settledBankAccountId
                  ? { settledBankAccountId: updated.settledBankAccountId }
                  : {}),
                ...(updated.settledBankName ? { settledBankName: updated.settledBankName } : {}),
              },
            ],
            updatedAt: nowIso,
          };
          removeDeletedId(updatedInv.id);
          setInvoices((prev) => {
            const next = prev.map((i) => (i.id === updatedInv.id ? updatedInv : i));
            saveStoredInvoices(next);
            return next;
          });
          batchOps.push({ collection: 'invoices', docId: updatedInv.id, data: updatedInv });
        }
      }
    } else if (payAmt > 0 && updated.referenceId && updated.referenceType === 'customer_due') {
      const due = customerDues.find((d) => d.id === updated.referenceId);
      const alreadyLinked = due?.payments?.some((p) => p.viaPartyPaymentId === updated.id);
      if (due && !alreadyLinked) {
        const currentPaid = Number(due.paidAmount) || 0;
        const totalDueAmt = Number(due.totalAmount) || 0;
        const remainingDue = Math.max(0, +(totalDueAmt - currentPaid).toFixed(3));
        const appliedAmt = +Math.min(remainingDue, payAmt).toFixed(3);
        if (appliedAmt > 0) {
          const newPaid = +(currentPaid + appliedAmt).toFixed(3);
          const newDue = Math.max(0, +(totalDueAmt - newPaid).toFixed(3));
          const newStatus: CustomerDueRecord['status'] = newDue <= 0.001 ? 'Cleared' : 'Partial';
          const updatedDue: CustomerDueRecord = {
            ...due,
            paidAmount: newPaid,
            dueAmount: newDue,
            status: newStatus,
            payments: [
              ...(due.payments || []),
              {
                id: `PAY-VOUCHER-${updated.id}`,
                date: payDateIso,
                amount: appliedAmt,
                paymentMethod: updated.paymentMethod,
                ...(updated.bankAccountId ? { bankAccountId: updated.bankAccountId } : {}),
                ...(updated.bankName ? { bankName: updated.bankName } : {}),
                notes: `Payment In Voucher #${voucherTag}${updated.notes ? ` · ${updated.notes}` : ''}`,
                viaPartyPaymentId: updated.id,
                ...(updated.settlementStatus ? { settlementStatus: updated.settlementStatus } : {}),
                ...(updated.settledDate ? { settledDate: updated.settledDate } : {}),
                ...(updated.settledBankAccountId
                  ? { settledBankAccountId: updated.settledBankAccountId }
                  : {}),
                ...(updated.settledBankName ? { settledBankName: updated.settledBankName } : {}),
              },
            ],
            updatedAt: nowIso,
          };
          removeDeletedId(updatedDue.id);
          setCustomerDues((prev) => {
            const next = prev.map((d) => (d.id === updatedDue.id ? updatedDue : d));
            saveStoredCustomerDues(next);
            return next;
          });
          batchOps.push({ collection: 'customerDues', docId: updatedDue.id, data: updatedDue });
        }
      }
    } else if (payAmt > 0 && updated.referenceId && updated.referenceType === 'purchase') {
      const pur = purchases.find((p) => p.id === updated.referenceId);
      const alreadyLinked = pur?.paymentHistory?.some((p) => p.viaPartyPaymentId === updated.id);
      if (pur && !alreadyLinked) {
        const currentPaid = pur.paymentStatus === 'Due' ? 0 : Number(pur.paidAmount) || 0;
        const totalPurAmt = Number(pur.totalAmount) || 0;
        const remainingDue = Math.max(0, +(totalPurAmt - currentPaid).toFixed(3));
        const appliedAmt = +Math.min(remainingDue, payAmt).toFixed(3);
        if (appliedAmt > 0) {
          const newPaid = +(currentPaid + appliedAmt).toFixed(3);
          const newDue = Math.max(0, +(totalPurAmt - newPaid).toFixed(3));
          const newStatus: PurchaseRecord['paymentStatus'] =
            newDue <= 0.001 ? 'Paid' : 'Partial';
          const updatedPur: PurchaseRecord = {
            ...pur,
            paidAmount: newPaid,
            dueAmount: newDue,
            paymentStatus: newStatus,
            paymentHistory: [
              ...(pur.paymentHistory || []),
              {
                id: `PAY-VOUCHER-${updated.id}`,
                date: payDateIso,
                amount: appliedAmt,
                paymentMethod: updated.paymentMethod,
                ...(updated.bankAccountId ? { bankAccountId: updated.bankAccountId } : {}),
                ...(updated.bankName ? { bankName: updated.bankName } : {}),
                notes: `Payment Out Voucher #${voucherTag}${updated.notes ? ` · ${updated.notes}` : ''}`,
                viaPartyPaymentId: updated.id,
                ...(updated.settlementStatus ? { settlementStatus: updated.settlementStatus } : {}),
                ...(updated.settledDate ? { settledDate: updated.settledDate } : {}),
                ...(updated.settledBankAccountId
                  ? { settledBankAccountId: updated.settledBankAccountId }
                  : {}),
                ...(updated.settledBankName ? { settledBankName: updated.settledBankName } : {}),
              },
            ],
            updatedAt: nowIso,
          };
          removeDeletedId(updatedPur.id);
          setPurchases((prev) => {
            const next = prev.map((p) => (p.id === updatedPur.id ? updatedPur : p));
            saveStoredPurchases(next);
            return next;
          });
          batchOps.push({ collection: 'purchases', docId: updatedPur.id, data: updatedPur });
        }
      }
    }

    try {
      if (batchOps.length === 1) {
        await syncSavePartyPayment(updated);
      } else {
        await syncMultiDocBatch(`party-pay-${updated.id}-${Date.now()}`, batchOps);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save PartyPayment Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeletePartyPayment = async (paymentId: string) => {
    if (!requireDeletePermission('payment voucher')) return;
    const nowIso = new Date().toISOString();
    addDeletedPartyPaymentId(paymentId);
    setPartyPayments((prev) => {
      const filtered = prev.filter((p) => p.id !== paymentId);
      saveStoredPartyPayments(filtered);
      return filtered;
    });

    const batchOps: MultiDocBatchOp[] = [];

    // Reverse linked payment logs across invoices, manual dues, and purchases
    const modifiedInv: Invoice[] = [];
    const nextInvoices = invoices.map((inv) => {
      const matched = (inv.paymentHistory || []).filter((p) => p.viaPartyPaymentId === paymentId);
      if (matched.length === 0) return inv;
      const revSum = matched.reduce((s, m) => s + (Number(m.amount) || 0), 0);
      const prevPaid = inv.paymentStatus === 'Due' ? 0 : Number(inv.paidAmount) || 0;
      const newPaid = Math.max(0, +(prevPaid - revSum).toFixed(3));
      const total = Number(inv.total) || 0;
      const newStatus: Invoice['paymentStatus'] =
        newPaid >= total - 0.001 ? 'Paid' : newPaid > 0.001 ? 'Partial' : 'Due';
      const upd: Invoice = {
        ...inv,
        paidAmount: newPaid,
        paymentStatus: newStatus,
        paymentHistory: (inv.paymentHistory || []).filter((p) => p.viaPartyPaymentId !== paymentId),
        updatedAt: nowIso,
      };
      modifiedInv.push(upd);
      return upd;
    });
    if (modifiedInv.length > 0) {
      setInvoices(nextInvoices);
      saveStoredInvoices(nextInvoices);
      modifiedInv.forEach((d) => batchOps.push({ collection: 'invoices', docId: d.id, data: d }));
    }

    const modifiedDues: CustomerDueRecord[] = [];
    const nextDues = customerDues.map((due) => {
      const matched = (due.payments || []).filter((p) => p.viaPartyPaymentId === paymentId);
      if (matched.length === 0) return due;
      const revSum = matched.reduce((s, m) => s + (Number(m.amount) || 0), 0);
      const newPaid = Math.max(0, +((Number(due.paidAmount) || 0) - revSum).toFixed(3));
      const total = Number(due.totalAmount) || 0;
      const newDue = Math.max(0, +(total - newPaid).toFixed(3));
      const newStatus: CustomerDueRecord['status'] =
        newDue <= 0.001 ? 'Cleared' : newPaid > 0.001 ? 'Partial' : 'Unpaid';
      const upd: CustomerDueRecord = {
        ...due,
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
        payments: (due.payments || []).filter((p) => p.viaPartyPaymentId !== paymentId),
        updatedAt: nowIso,
      };
      modifiedDues.push(upd);
      return upd;
    });
    if (modifiedDues.length > 0) {
      setCustomerDues(nextDues);
      saveStoredCustomerDues(nextDues);
      modifiedDues.forEach((d) => batchOps.push({ collection: 'customerDues', docId: d.id, data: d }));
    }

    const modifiedPurs: PurchaseRecord[] = [];
    const nextPurchases = purchases.map((pur) => {
      const matched = (pur.paymentHistory || []).filter((p) => p.viaPartyPaymentId === paymentId);
      if (matched.length === 0) return pur;
      const revSum = matched.reduce((s, m) => s + (Number(m.amount) || 0), 0);
      const prevPaid = pur.paymentStatus === 'Due' ? 0 : Number(pur.paidAmount) || 0;
      const newPaid = Math.max(0, +(prevPaid - revSum).toFixed(3));
      const total = Number(pur.totalAmount) || 0;
      const newDue = Math.max(0, +(total - newPaid).toFixed(3));
      const newStatus: PurchaseRecord['paymentStatus'] =
        newDue <= 0.001 ? 'Paid' : newPaid > 0.001 ? 'Partial' : 'Due';
      const upd: PurchaseRecord = {
        ...pur,
        paidAmount: newPaid,
        dueAmount: newDue,
        paymentStatus: newStatus,
        paymentHistory: (pur.paymentHistory || []).filter((p) => p.viaPartyPaymentId !== paymentId),
        updatedAt: nowIso,
      };
      modifiedPurs.push(upd);
      return upd;
    });
    if (modifiedPurs.length > 0) {
      setPurchases(nextPurchases);
      saveStoredPurchases(nextPurchases);
      modifiedPurs.forEach((d) => batchOps.push({ collection: 'purchases', docId: d.id, data: d }));
    }

    try {
      await syncDeletePartyPayment(paymentId);
      if (batchOps.length > 0) {
        await syncMultiDocBatch(`del-party-pay-${paymentId}-${Date.now()}`, batchOps);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete PartyPayment Error]', err);
    }
  };

  // Multi-Godown Management & Stock Transfer Handlers
  const handleSaveGodown = async (godown: Godown) => {
    removeDeletedId(godown.id);
    const nowIso = new Date().toISOString();
    const updatedGodown: Godown = {
      ...godown,
      name: godown.name.trim() || 'Main Godown',
      updatedAt: nowIso,
    };
    setGodowns((prev) => {
      const exists = prev.some((g) => g.id === updatedGodown.id);
      let next = dedupeById<Godown>(
        exists ? prev.map((g) => (g.id === updatedGodown.id ? updatedGodown : g)) : [...prev, updatedGodown]
      );
      if (updatedGodown.isDefault) {
        next = next.map((g) => (g.id === updatedGodown.id ? g : { ...g, isDefault: false }));
      }
      saveStoredGodowns(next);
      return next;
    });
    try {
      await syncSaveGodown(updatedGodown);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Godown Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleDeleteGodown = async (godownId: string) => {
    if (!requireDeletePermission('godown')) return;
    const itemsInGodown = inventory.filter((item) => Number(item.godownStocks?.[godownId] || 0) > 0);
    if (itemsInGodown.length > 0) {
      const totalUnits = itemsInGodown.reduce((s, it) => s + Number(it.godownStocks?.[godownId] || 0), 0);
      const targetName = getLocationLabel(godownId, godowns);
      void rsAlert(
        language === 'bn'
          ? `"${targetName}" গোডাউনে এখনো ${itemsInGodown.length}টি পণ্যের মোট ${totalUnits} পিস স্টক আছে। ডিলিট করার আগে স্টক মেইন শোরুমে বা অন্য গোডাউনে ট্রান্সফার করুন।`
          : `Cannot delete "${targetName}": ${totalUnits} unit(s) across ${itemsInGodown.length} product(s) are still stored here. Please transfer stock back to Main Showroom or another Godown first.`,
        language === 'bn' ? 'গোডাউনে স্টক রয়েছে' : 'Godown Not Empty'
      );
      return;
    }

    addDeletedGodownId(godownId);
    setGodowns((prev) => {
      const next = prev.filter((g) => g.id !== godownId);
      saveStoredGodowns(next);
      return next;
    });

    try {
      await syncDeleteGodown(godownId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete Godown Error]', err);
    }
  };

  const handleRecordPurchaseSplitTransfers = async (records: StockTransferRecord[]) => {
    if (!records || records.length === 0) return;
    records.forEach((r) => removeDeletedId(r.id));
    setStockTransfers((prev) => {
      const next = dedupeById<StockTransferRecord>([...records, ...prev]);
      next.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
      saveStoredStockTransfers(next);
      return next;
    });
    try {
      await Promise.all(records.map((rec) => syncSaveStockTransfer(rec)));
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save Purchase Split Transfers Error]', err);
      setIsCloudSynced(false);
    }
  };

  const handleExecuteStockTransfer = async (params: {
    productId: string;
    fromLocationId: string;
    toLocationId: string;
    quantity: number;
    imeis?: string[];
    notes?: string;
    transferredBy?: string;
  }): Promise<boolean> => {
    const prod = inventory.find((i) => i.id === params.productId);
    if (!prod) {
      void rsAlert('Selected product was not found in inventory.', 'Transfer Error');
      return false;
    }
    const nowIso = new Date().toISOString();
    const res = applyStockTransferToItem(prod, {
      fromLocationId: params.fromLocationId,
      toLocationId: params.toLocationId,
      quantity: params.quantity,
      imeis: params.imeis,
      nowIso,
    });
    if (!res.ok) {
      void rsAlert(res.error || 'Could not transfer stock between locations.', 'Transfer Error');
      return false;
    }

    const fromName = getLocationLabel(params.fromLocationId, godowns);
    const toName = getLocationLabel(params.toLocationId, godowns);
    const transferId = generateNextStockTransferId(stockTransfers);
    const actor = params.transferredBy || authSession?.displayName || 'Admin';

    const adjLog: InventoryAdjustmentLog = {
      id: `ADJ-TRF-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      type: 'godown_transfer',
      previousBuyPrice: Number(prod.buyPrice) || 0,
      newBuyPrice: Number(res.updatedItem.buyPrice) || 0,
      previousSellPrice: Number(prod.sellPrice) || 0,
      newSellPrice: Number(res.updatedItem.sellPrice) || 0,
      previousStockQty: Number(prod.stockQuantity) || 0,
      newStockQty: Number(res.updatedItem.stockQuantity) || 0,
      referenceId: transferId,
      reason: `${fromName} → ${toName} (${params.quantity} pcs${res.movedImeis.length > 0 ? `, ${res.movedImeis.length} IMEI` : ''})${params.notes ? ` — ${params.notes}` : ''}`,
      adjustedBy: actor,
    };

    const updatedItem: InventoryItem = {
      ...res.updatedItem,
      adjustmentHistory: [adjLog, ...(res.updatedItem.adjustmentHistory || [])],
      updatedAt: nowIso,
    };

    const transferRecord: StockTransferRecord = {
      id: transferId,
      date: nowIso,
      productId: updatedItem.id,
      productName: updatedItem.name,
      brand: updatedItem.brand,
      category: updatedItem.category,
      fromLocationId: params.fromLocationId,
      fromLocationName: fromName,
      toLocationId: params.toLocationId,
      toLocationName: toName,
      quantity: Math.max(1, Math.floor(params.quantity)),
      ...(res.movedImeis.length > 0 ? { imeis: res.movedImeis } : {}),
      transferType: resolveTransferType(params.fromLocationId, params.toLocationId),
      transferredBy: actor,
      ...(params.notes ? { notes: params.notes } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    removeDeletedId(updatedItem.id);
    removeDeletedId(transferRecord.id);

    setInventory((prev) => {
      const next = dedupeById<InventoryItem>(
        prev.map((it) => (it.id === updatedItem.id ? updatedItem : it))
      );
      saveStoredInventory(next);
      return next;
    });

    setStockTransfers((prev) => {
      const next = dedupeById<StockTransferRecord>([transferRecord, ...prev]);
      saveStoredStockTransfers(next);
      return next;
    });

    try {
      await syncSaveStockTransfer(transferRecord, [updatedItem]);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase StockTransfer Error]', err);
      setIsCloudSynced(false);
    }

    return true;
  };

  const handlePullStockFromGodown = async (params: {
    productId: string;
    fromGodownId: string;
    quantity: number;
    imeis?: string[];
  }): Promise<InventoryItem | null> => {
    const prod = inventory.find((i) => i.id === params.productId);
    if (!prod) return null;
    const nowIso = new Date().toISOString();
    const res = applyStockTransferToItem(prod, {
      fromLocationId: params.fromGodownId,
      toLocationId: MAIN_SHOWROOM_ID,
      quantity: params.quantity,
      imeis: params.imeis,
      nowIso,
    });
    if (!res.ok) {
      void rsAlert(res.error || 'Could not transfer stock from Godown.', 'Transfer Error');
      return null;
    }

    const fromName = getLocationLabel(params.fromGodownId, godowns);
    const transferId = generateNextStockTransferId(stockTransfers);
    const actor = authSession?.displayName || 'POS Cashier';

    const adjLog: InventoryAdjustmentLog = {
      id: `ADJ-TRF-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      type: 'godown_transfer',
      previousBuyPrice: Number(prod.buyPrice) || 0,
      newBuyPrice: Number(res.updatedItem.buyPrice) || 0,
      previousSellPrice: Number(prod.sellPrice) || 0,
      newSellPrice: Number(res.updatedItem.sellPrice) || 0,
      previousStockQty: Number(prod.stockQuantity) || 0,
      newStockQty: Number(res.updatedItem.stockQuantity) || 0,
      referenceId: transferId,
      reason: `${fromName} → ${MAIN_SHOWROOM_LABEL} (${params.quantity} pcs via POS)`,
      adjustedBy: actor,
    };

    const updatedItem: InventoryItem = {
      ...res.updatedItem,
      adjustmentHistory: [adjLog, ...(res.updatedItem.adjustmentHistory || [])],
      updatedAt: nowIso,
    };

    const transferRecord: StockTransferRecord = {
      id: transferId,
      date: nowIso,
      productId: updatedItem.id,
      productName: updatedItem.name,
      brand: updatedItem.brand,
      category: updatedItem.category,
      fromLocationId: params.fromGodownId,
      fromLocationName: fromName,
      toLocationId: MAIN_SHOWROOM_ID,
      toLocationName: MAIN_SHOWROOM_LABEL,
      quantity: Math.max(1, Math.floor(params.quantity)),
      ...(res.movedImeis.length > 0 ? { imeis: res.movedImeis } : {}),
      transferType: 'godown_to_main',
      transferredBy: actor,
      notes: 'Pulled to Main Showroom during POS billing',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    removeDeletedId(updatedItem.id);
    removeDeletedId(transferRecord.id);

    setInventory((prev) => {
      const next = dedupeById<InventoryItem>(
        prev.map((it) => (it.id === updatedItem.id ? updatedItem : it))
      );
      saveStoredInventory(next);
      return next;
    });

    setStockTransfers((prev) => {
      const next = dedupeById<StockTransferRecord>([transferRecord, ...prev]);
      saveStoredStockTransfers(next);
      return next;
    });

    try {
      await syncSaveStockTransfer(transferRecord, [updatedItem]);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Pull Stock Error]', err);
      setIsCloudSynced(false);
    }

    return updatedItem;
  };

  const handleDeleteStockTransfer = async (transferId: string) => {
    if (!requireDeletePermission('stock transfer log')) return;
    addDeletedStockTransferId(transferId);
    setStockTransfers((prev) => {
      const next = prev.filter((t) => t.id !== transferId);
      saveStoredStockTransfers(next);
      return next;
    });
    try {
      await syncDeleteStockTransfer(transferId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete StockTransfer Error]', err);
    }
  };

  // Multi-Shop Super Admin & RBAC User Management Handlers
  const handleAuthenticated = (newSession: AuthSession) => {
    setAuthLockNotice(null);
    const enforcedSession: AuthSession =
      newSession.roleType === 'super_admin'
        ? newSession
        : {
            ...newSession,
            activeShopId: newSession.assignedShopId || DEFAULT_MAIN_SHOP_ID,
          };
    const targetShop = shops.find((s) => s.id === enforcedSession.activeShopId);
    const enforcedSyncMode: CloudSyncMode =
      enforcedSession.roleType === 'super_admin'
        ? 'live'
        : targetShop?.syncMode === 'economy'
        ? 'economy'
        : 'live';
    const allowedFlush =
      enforcedSession.roleType === 'super_admin' ? null : enforcedSession.activeShopId;
    setOutboxAllowedShopId(allowedFlush);
    setCloudSyncMode(enforcedSyncMode);
    if (enforcedSyncMode === 'economy') {
      if (isBrowserOnline() && getOfflineSnapshot(enforcedSession.activeShopId).pendingCount > 0) {
        void flushOfflineOutbox(allowedFlush);
      } else {
        void pauseFirestoreNetwork();
      }
    } else if (isBrowserOnline()) {
      void resumeFirestoreNetwork().then(() => flushOfflineOutbox(allowedFlush));
    }
    saveStoredAuthSession(enforcedSession);
    reloadShopStateFromStorage(enforcedSession.activeShopId);
    const snapAfterLogin = getOfflineSnapshot(enforcedSession.activeShopId);
    setLastSyncTime(snapAfterLogin.lastSyncedAt ? new Date(snapAfterLogin.lastSyncedAt) : null);
    setAuthSession(enforcedSession);
    setCurrentTab(getDefaultTabForSession(enforcedSession));
  };

  const handleLockApp = () => {
    void signOutFirebaseAuth();
    saveStoredAuthSession(null);
    setOutboxAllowedShopId(null);
    resetShopWorkspaceInMemory();
    setAuthSession(null);
    setCloudSyncMode('live');
    if (isBrowserOnline()) {
      void resumeFirestoreNetwork();
    }
  };

  const handleSwitchShop = (targetShopId: string) => {
    if (!authSession || authSession.roleType !== 'super_admin') return;
    const targetShop = shops.find((s) => s.id === targetShopId);
    if (!targetShop) return;
    const targetSyncMode: CloudSyncMode = targetShop.syncMode === 'economy' ? 'economy' : 'live';
    setOutboxAllowedShopId(null);
    setCloudSyncMode(targetSyncMode);
    if (targetSyncMode === 'economy') {
      void pauseFirestoreNetwork();
    } else if (isBrowserOnline()) {
      void resumeFirestoreNetwork().then(() => flushOfflineOutbox(null));
    }
    const updatedSession: AuthSession = {
      ...authSession,
      activeShopId: targetShopId,
    };
    saveStoredAuthSession(updatedSession);
    reloadShopStateFromStorage(targetShopId);
    const snapAfterSwitch = getOfflineSnapshot(targetShopId);
    setLastSyncTime(snapAfterSwitch.lastSyncedAt ? new Date(snapAfterSwitch.lastSyncedAt) : null);
    setAuthSession(updatedSession);
    if (currentTab === 'superadmin') {
      setCurrentTab('dashboard');
    }
  };

  const handleSaveShopTenant = async (shop: ShopTenant, isNew?: boolean) => {
    if (authSession?.roleType !== 'super_admin') {
      void rsAlert('Only Super Admin can create or modify shops.', 'Super Admin Required');
      return;
    }
    const cleanShop: ShopTenant = {
      ...shop,
      shopName: (shop.shopName && shop.shopName.trim()) ? shop.shopName.trim() : `Shop ${shop.slotNumber}`,
      ownerEmail: (shop.ownerEmail || '').trim().toLowerCase(),
    };
    const isExisting = shops.some((s) => s.id === cleanShop.id);
    if (!isExisting && shops.length >= MAX_SHOPS) {
      return;
    }
    const duplicateName = shops.find(
      (s) =>
        s.id !== cleanShop.id &&
        s.shopName.trim().toLowerCase() === cleanShop.shopName.trim().toLowerCase()
    );
    if (duplicateName) {
      void rsAlert(`Shop name "${duplicateName.shopName}" already exists.`, 'Duplicate Shop Name');
      return;
    }
    const prevShop = shops.find((s) => s.id === cleanShop.id);
    const nextList = dedupeById<ShopTenant>(
      isExisting ? shops.map((s) => (s.id === cleanShop.id ? cleanShop : s)) : [...shops, cleanShop]
    );
    nextList.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
    setShops(nextList);
    saveStoredShopTenants(nextList);

    let updatedTargetSettings: ShopSettings | null = null;
    if (isExisting) {
      updatedTargetSettings = patchShopTenantSettingsInStorage(cleanShop);
      if (cleanShop.id === activeShopIdRef.current) {
        lastLocalSettingsSaveRef.current = { shopId: cleanShop.id, ts: Date.now() };
        setSettings(updatedTargetSettings);
      }
    }

    try {
      await syncSaveShopTenant(cleanShop);
      if (cleanShop.ownerEmail) {
        await syncUserAccessEntry({
          email: cleanShop.ownerEmail,
          shopId: cleanShop.id,
          roleType: 'shop_admin',
          status: cleanShop.status === 'active' ? 'active' : 'inactive',
        });
      }
      if (
        prevShop?.ownerEmail &&
        prevShop.ownerEmail.trim().toLowerCase() !== cleanShop.ownerEmail &&
        !appUsers.some((u) => (u.email || '').trim().toLowerCase() === prevShop.ownerEmail.trim().toLowerCase())
      ) {
        await deleteUserAccessEntry(prevShop.ownerEmail);
      }
      if (isNew && cleanShop.id !== DEFAULT_MAIN_SHOP_ID) {
        await seedInitialShopSettingsForTenant(cleanShop);
      } else if (isExisting) {
        await syncTenantMetadataToShopSettings(cleanShop);
      }
      void syncPublicShopBranding(
        cleanShop.id,
        cleanShop.shopName,
        isNew && cleanShop.id !== DEFAULT_MAIN_SHOP_ID
          ? '/quick-bill-logo.png'
          : updatedTargetSettings?.logoUrl || undefined
      ).catch(() => {});
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save ShopTenant Error]', err);
    }
  };

  const handleDeleteShopTenant = async (shopId: string) => {
    if (authSession?.roleType !== 'super_admin') {
      void rsAlert('Only Super Admin can delete shops.', 'Super Admin Required');
      return;
    }
    if (shopId === DEFAULT_MAIN_SHOP_ID) return; // Primary Shop 1 is permanently protected
    addDeletedShopTenantId(shopId);

    const removedShop = shops.find((s) => s.id === shopId);
    const nextShops = shops.filter((s) => s.id !== shopId);
    setShops(nextShops);
    saveStoredShopTenants(nextShops);

    // Delete user accounts belonging solely to removed shop
    const doomedUsers = appUsers.filter((u) => u.shopId === shopId);
    doomedUsers.forEach((u) => addDeletedAppUserId(u.id));
    const remainingUsers = appUsers.filter((u) => u.shopId !== shopId);
    setAppUsers(remainingUsers);
    saveStoredAppUsers(remainingUsers);

    // Wipe ONLY the deleted shop's isolated localStorage & IndexedDB data (never touches other shops or Shop 1)
    purgeShopLocalAndIndexedDbData(shopId);

    // If Super Admin was inspecting the deleted shop, return safely to Shop 1
    if (activeShopId === shopId && authSession?.roleType === 'super_admin') {
      const nextSession: AuthSession = {
        ...authSession,
        activeShopId: DEFAULT_MAIN_SHOP_ID,
      };
      saveStoredAuthSession(nextSession);
      reloadShopStateFromStorage(DEFAULT_MAIN_SHOP_ID);
      setAuthSession(nextSession);
    }

    try {
      await syncDeleteShopTenant(shopId);
      if (removedShop?.ownerEmail) {
        await deleteUserAccessEntry(removedShop.ownerEmail);
      }
      await Promise.all(
        doomedUsers.flatMap((u) => [
          syncDeleteAppUser(u.id),
          ...(u.email ? [deleteUserAccessEntry(u.email)] : []),
        ])
      );
      await syncPurgeDeletedShopCollections(shopId);
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete ShopTenant Error]', err);
    }
  };

  const handlePromoteShopToPrimary = async (sourceShopId: string): Promise<boolean> => {
    if (authSession?.roleType !== 'super_admin') {
      void rsAlert('Only Super Admin can promote a shop to Primary S1.', 'Super Admin Required');
      return false;
    }
    if (!sourceShopId || sourceShopId === DEFAULT_MAIN_SHOP_ID) {
      return false;
    }
    if (!isBrowserOnline()) {
      void rsAlert(
        language === 'bn'
          ? 'S2-কে S1 প্রাইমারি করতে ইন্টারনেট সংযোগ প্রয়োজন।'
          : 'An internet connection is required to safely promote this shop to Primary S1.',
        language === 'bn' ? 'ইন্টারনেট প্রয়োজন' : 'Online Required'
      );
      return false;
    }

    const wasEconomyMode = getCloudSyncMode() === 'economy';
    try {
      await resumeFirestoreNetwork();
      const pulled = await pullShopSnapshotOnce(sourceShopId, null, {
        ignoreDeletedTombstones: true,
      });
      if (!pulled) {
        void rsAlert(
          language === 'bn'
            ? 'ক্লাউড থেকে দোকানের সম্পূর্ণ ডেটা আনা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।'
            : 'Could not fetch complete cloud snapshot for migration. Please try again.',
          language === 'bn' ? 'সিঙ্ক ত্রুটি' : 'Sync Error'
        );
        return false;
      }
      await resumeFirestoreNetwork();

      const sourceShop =
        pulled.shopTenants.find((s) => s.id === sourceShopId) ||
        shops.find((s) => s.id === sourceShopId);
      if (!sourceShop) {
        void rsAlert('Source shop record was not found.', 'Shop Not Found');
        return false;
      }

      const nowIso = new Date().toISOString();
      const fallbackLocalSettings = getStoredSettings(sourceShopId);
      const baseDefaults = buildDefaultShopSettingsForTenant(sourceShop);
      const rawSrcSettings = pulled.settings || fallbackLocalSettings;
      const rawLogo = typeof rawSrcSettings?.logoUrl === 'string' ? rawSrcSettings.logoUrl.trim() : '';
      const migratedLogo = rawLogo && rawLogo !== '/logo.jpg' ? rawLogo : '/quick-bill-logo.png';

      const migratedSettings: ShopSettings = {
        ...baseDefaults,
        ...rawSrcSettings,
        shopName: (rawSrcSettings?.shopName || sourceShop.shopName || 'Shop 1').trim(),
        email: (rawSrcSettings?.email || sourceShop.ownerEmail || '').trim(),
        phone: rawSrcSettings?.phone ?? sourceShop.phone ?? '',
        address: rawSrcSettings?.address ?? sourceShop.address ?? '',
        crNumber: rawSrcSettings?.crNumber ?? sourceShop.crNumber ?? '',
        tinNumber: rawSrcSettings?.tinNumber ?? sourceShop.tinNumber ?? '',
        vatAccountNumber: rawSrcSettings?.vatAccountNumber ?? sourceShop.vatAccountNumber ?? '',
        currency: rawSrcSettings?.currency || sourceShop.currency || baseDefaults.currency,
        logoUrl: migratedLogo,
        updatedAt: nowIso,
      };

      const migratedPools: BalanceTransferPools = pulled.balancePools
        ? { ...pulled.balancePools, updatedAt: nowIso }
        : { ...DEFAULT_BALANCE_POOLS, updatedAt: nowIso };

      // Clear old Primary S1 deleted tombstones FIRST so migrated records are never hidden on PC
      setActiveStorageShopId(DEFAULT_MAIN_SHOP_ID, false);
      clearDeletedIds();

      await syncFullRestore(
        {
          inventory: pulled.inventory,
          invoices: pulled.invoices,
          settings: migratedSettings,
          expenses: pulled.expenses,
          balanceTransfers: pulled.balanceTransfers,
          balancePools: migratedPools,
          repairs: pulled.repairs,
          customerDues: pulled.customerDues,
          purchases: pulled.purchases,
          consignments: pulled.consignments,
          customers: pulled.customers,
          parties: pulled.parties,
          ownerHandoverPurchases: pulled.ownerHandoverPurchases,
          ownerHandovers: pulled.ownerHandovers,
          cashBankEntries: pulled.cashBankEntries,
          bankAccounts: pulled.bankAccounts,
          fieldAgents: pulled.fieldAgents,
          agentHandovers: pulled.agentHandovers,
          usedPhones: pulled.usedPhones,
          customerAdvances: pulled.customerAdvances,
          cashClosings: pulled.cashClosings,
          godowns: pulled.godowns,
          stockTransfers: pulled.stockTransfers,
          pdcCheques: pulled.pdcCheques,
          saleOrders: pulled.saleOrders,
          creditDebitNotes: pulled.creditDebitNotes,
          partyPayments: pulled.partyPayments,
        },
        { targetShopId: DEFAULT_MAIN_SHOP_ID, isShopMigration: true }
      );

      // Switch active pointers to DEFAULT_MAIN_SHOP_ID BEFORE tenant/user/cleanup writes
      activeShopIdRef.current = DEFAULT_MAIN_SHOP_ID;
      setActiveStorageShopId(DEFAULT_MAIN_SHOP_ID);
      setActiveFirebaseShopId(DEFAULT_MAIN_SHOP_ID);

      const promotedMainShop: ShopTenant = {
        ...sourceShop,
        id: DEFAULT_MAIN_SHOP_ID,
        slotNumber: 1,
        isDefaultRootShop: true,
        status: 'active',
        updatedAt: nowIso,
      };

      addDeletedShopTenantId(sourceShopId);
      const baseShops = mergeLocalAndRemoteById(
        shops,
        pulled.shopTenants,
        getDeletedShopTenantIds(),
        getPendingOutboxIdsFor('__global__', 'shopTenants')
      );
      const nextShops = dedupeById<ShopTenant>([
        promotedMainShop,
        ...baseShops.filter((s) => s.id !== DEFAULT_MAIN_SHOP_ID && s.id !== sourceShopId),
      ]).sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
      setShops(nextShops);
      saveStoredShopTenants(nextShops);

      await syncSaveShopTenant(promotedMainShop);
      await syncPublicShopBranding(DEFAULT_MAIN_SHOP_ID, promotedMainShop.shopName, migratedLogo);

      const mergedUsers = mergeLocalAndRemoteById(
        appUsers,
        pulled.appUsers,
        getDeletedAppUserIds(),
        getPendingOutboxIdsFor('__global__', 'appUsers')
      );
      const oldMainUsers = mergedUsers.filter((u) => u.shopId === DEFAULT_MAIN_SHOP_ID);
      oldMainUsers.forEach((u) => addDeletedAppUserId(u.id));
      const migratedUsers: AppUserAccount[] = [];
      const nextUsers = mergedUsers
        .filter((u) => u.shopId !== DEFAULT_MAIN_SHOP_ID)
        .map((u) => {
          if (u.shopId === sourceShopId) {
            const updated: AppUserAccount = { ...u, shopId: DEFAULT_MAIN_SHOP_ID, updatedAt: nowIso };
            migratedUsers.push(updated);
            return updated;
          }
          return u;
        });
      setAppUsers(nextUsers);
      saveStoredAppUsers(nextUsers);

      // Paced sequential user updates avoid triggering Firestore resource-exhausted after bulk restore
      for (const u of oldMainUsers) {
        await syncDeleteAppUser(u.id);
        await new Promise((r) => setTimeout(r, 80));
      }
      for (const u of migratedUsers) {
        await syncSaveAppUser(u);
        await new Promise((r) => setTimeout(r, 80));
      }

      await syncDeleteShopTenant(sourceShopId);
      await syncPurgeDeletedShopCollections(sourceShopId);
      purgeShopLocalAndIndexedDbData(sourceShopId);
      await cleanupObsoleteOutboxMutations();

      saveStoredInventory(pulled.inventory);
      saveStoredInvoices(pulled.invoices);
      saveStoredSettings(migratedSettings, DEFAULT_MAIN_SHOP_ID);
      saveStoredExpenses(pulled.expenses);
      saveStoredBalanceTransfers(pulled.balanceTransfers);
      saveStoredBalancePools(migratedPools);
      saveStoredRepairs(pulled.repairs);
      saveStoredCustomerDues(pulled.customerDues);
      saveStoredPurchases(pulled.purchases);
      saveStoredConsignments(pulled.consignments);
      saveStoredCustomers(pulled.customers);
      saveStoredParties(pulled.parties);
      saveStoredOwnerHandoverPurchases(pulled.ownerHandoverPurchases);
      saveStoredOwnerHandovers(pulled.ownerHandovers);
      saveStoredCashBankEntries(pulled.cashBankEntries);
      saveStoredBankAccounts(pulled.bankAccounts);
      saveStoredFieldAgents(pulled.fieldAgents);
      saveStoredAgentHandovers(pulled.agentHandovers);
      saveStoredUsedPhones(pulled.usedPhones);
      saveStoredCustomerAdvances(pulled.customerAdvances);
      saveStoredCashClosings(pulled.cashClosings);
      saveStoredGodowns(pulled.godowns);
      saveStoredStockTransfers(pulled.stockTransfers);
      saveStoredPdcCheques(pulled.pdcCheques);
      saveStoredSaleOrders(pulled.saleOrders);
      saveStoredCreditDebitNotes(pulled.creditDebitNotes);
      saveStoredPartyPayments(pulled.partyPayments);

      if (authSession.activeShopId !== DEFAULT_MAIN_SHOP_ID) {
        const nextSession: AuthSession = {
          ...authSession,
          activeShopId: DEFAULT_MAIN_SHOP_ID,
        };
        saveStoredAuthSession(nextSession);
        setAuthSession(nextSession);
      }

      reloadShopStateFromStorage(DEFAULT_MAIN_SHOP_ID);
      setOfflineSnapshot(getOfflineSnapshot(DEFAULT_MAIN_SHOP_ID));
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
      return true;
    } catch (err) {
      console.error('[Promote Shop To Primary S1 Error]', err);
      void rsAlert(
        language === 'bn'
          ? 'দোকান স্থানান্তরের সময় সমস্যা হয়েছে। আপনার আগের ডেটা নিরাপদ আছে, দয়া করে আবার চেষ্টা করুন।'
          : 'Failed promoting shop to Primary S1. Please verify your internet connection and retry.',
        language === 'bn' ? 'স্থানান্তর ব্যর্থ' : 'Migration Failed'
      );
      return false;
    } finally {
      if (wasEconomyMode && getOfflineSnapshot().pendingCount === 0) {
        await pauseFirestoreNetwork();
      }
    }
  };

  const handleSaveAppUser = async (user: AppUserAccount, plainPassword?: string) => {
    const isSuper = authSession?.roleType === 'super_admin';
    const isShopAdmin = authSession?.roleType === 'shop_admin';
    if (!isSuper && !isShopAdmin) {
      void rsAlert(
        'Permission denied: Only Shop Admin or Super Admin can manage user accounts.',
        'Permission Denied'
      );
      return;
    }

    if (!isSuper) {
      if (user.shopId !== authSession?.assignedShopId) {
        void rsAlert(
          'Cross-shop access denied: You can only manage staff for your own shop.',
          'Shop Isolation Violation'
        );
        return;
      }
      if (user.roleType === 'shop_admin' || (user.roleType as string) === 'super_admin') {
        void rsAlert(
          language === 'bn'
            ? 'শপ অ্যাডমিন পাসওয়ার্ড বা অ্যাডমিন অ্যাকাউন্ট পরিবর্তন/রিসেট কেবল সুপার অ্যাডমিন করতে পারবেন।'
            : 'Only Super Admin can create, modify, or reset Shop Admin passwords.',
          'Super Admin Only'
        );
        return;
      }
      if (user.roleType === 'shop_staff') {
        const targetShop = shops.find((s) => s.id === user.shopId);
        const isEditingExisting = appUsers.some((u) => u.id === user.id);
        if (
          !isEditingExisting &&
          targetShop &&
          typeof targetShop.maxStaffLimit === 'number' &&
          targetShop.maxStaffLimit >= 0
        ) {
          const currentStaffCount = appUsers.filter(
            (u) => u.shopId === user.shopId && u.roleType === 'shop_staff'
          ).length;
          if (currentStaffCount >= targetShop.maxStaffLimit) {
            void rsAlert(
              language === 'bn'
                ? `স্টাফ লিমিট পূর্ণ হয়েছে (${currentStaffCount}/${targetShop.maxStaffLimit})। এই দোকানে আর স্টাফ যোগ করা যাবে না — লিমিট বাড়াতে Super Admin-এর সাথে যোগাযোগ করুন।`
                : `Staff permission limit reached (${currentStaffCount}/${targetShop.maxStaffLimit}). Ask Super Admin to increase the allowed staff limit for this shop.`,
              language === 'bn' ? 'স্টাফ লিমিট পূর্ণ' : 'Staff Limit Reached'
            );
            return;
          }
        }
      }
    }

    const normalizedUser: AppUserAccount = {
      ...user,
      email: (user.email || '').trim().toLowerCase(),
      ...(user.username?.trim() ? { username: user.username.trim().toLowerCase() } : {}),
    };
    if (!normalizedUser.username?.trim()) {
      delete normalizedUser.username;
    }

    const identifierConflict = findUserIdentifierConflict({
      email: normalizedUser.email,
      username: normalizedUser.username,
      users: appUsers,
      shops,
      excludeUserId: normalizedUser.id,
      excludeShopId: normalizedUser.roleType === 'shop_admin' ? normalizedUser.shopId : undefined,
    });
    if (identifierConflict) {
      void rsAlert(identifierConflict, 'Duplicate Email / Username');
      return;
    }

    let userToSave: AppUserAccount = normalizedUser;
    if (plainPassword && normalizedUser.email && normalizedUser.email.includes('@')) {
      const authSync = await provisionFirebaseAuthUser({
        email: normalizedUser.email,
        password: plainPassword,
        displayName: normalizedUser.name,
      });
      if (authSync.uid) {
        userToSave = { ...normalizedUser, firebaseUid: authSync.uid };
      } else if (authSync.providerDisabled) {
        try {
          if (!sessionStorage.getItem('fb_email_provider_warned')) {
            sessionStorage.setItem('fb_email_provider_warned', '1');
            void rsAlert(
              language === 'bn'
                ? 'অ্যাকাউন্ট অ্যাপে সেভ হয়েছে! তবে Firebase Console → Authentication → Sign-in method → Email/Password চালু (Enable) না থাকায় এখনো Firebase Auth-এ যুক্ত হয়নি। Console থেকে Email/Password Enable করলে অটো যুক্ত হবে।'
                : 'Account saved in app! To also mirror this account into Firebase Authentication, enable Email/Password provider in Firebase Console → Authentication → Sign-in method.',
              language === 'bn' ? 'Firebase Auth সেটআপ নোট' : 'Firebase Auth Notice'
            );
          }
        } catch {
          // ignore
        }
      }
    }

    const prevUser = appUsers.find((u) => u.id === userToSave.id);
    setAppUsers((prev) => {
      const exists = prev.some((u) => u.id === userToSave.id);
      const next = dedupeById<AppUserAccount>(
        exists ? prev.map((u) => (u.id === userToSave.id ? userToSave : u)) : [userToSave, ...prev]
      );
      saveStoredAppUsers(next);
      return next;
    });

    try {
      await syncSaveAppUser(userToSave);
      const parentShop = shops.find((s) => s.id === userToSave.shopId);
      const effectiveAccessStatus: 'active' | 'inactive' =
        parentShop && parentShop.status !== 'active'
          ? 'inactive'
          : userToSave.status === 'active'
          ? 'active'
          : 'inactive';
      if (userToSave.email) {
        await syncUserAccessEntry({
          email: userToSave.email,
          shopId: userToSave.shopId,
          roleType: userToSave.roleType === 'shop_admin' ? 'shop_admin' : 'shop_staff',
          status: effectiveAccessStatus,
        });
      }
      if (
        prevUser?.email &&
        prevUser.email.trim().toLowerCase() !== userToSave.email &&
        !shops.some((s) => (s.ownerEmail || '').trim().toLowerCase() === prevUser.email.trim().toLowerCase())
      ) {
        await deleteUserAccessEntry(prevUser.email);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Save AppUser Error]', err);
    }
  };

  const handleDeleteAppUser = async (userId: string) => {
    const isSuper = authSession?.roleType === 'super_admin';
    const isShopAdmin = authSession?.roleType === 'shop_admin';
    if (!isSuper && !isShopAdmin) return;

    const target = appUsers.find((u) => u.id === userId);
    if (!isSuper) {
      if (!target || target.shopId !== authSession?.assignedShopId || target.roleType === 'shop_admin') {
        void rsAlert('Only Super Admin can delete Shop Admin accounts.', 'Super Admin Only');
        return;
      }
    }

    addDeletedAppUserId(userId);
    setAppUsers((prev) => {
      const next = prev.filter((u) => u.id !== userId);
      saveStoredAppUsers(next);
      return next;
    });

    try {
      await syncDeleteAppUser(userId);
      if (target?.email) {
        await deleteUserAccessEntry(target.email);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Delete AppUser Error]', err);
    }
  };

  // Safely reload/refresh application without losing any saved data, logs, or configurations
  const handleRefreshApp = () => {
    window.location.reload();
  };

  // Restore all data from uploaded JSON backup & sync to Firestore
  const handleRestoreData = async (
    restoredInventory: InventoryItem[],
    restoredInvoices: Invoice[],
    restoredSettings: ShopSettings,
    restoredExpenses?: ShopExpense[],
    restoredTransfers?: BalanceTransferRecord[],
    restoredPools?: BalanceTransferPools,
    restoredRepairs?: RepairJob[],
    restoredDues?: CustomerDueRecord[],
    restoredConsignments?: ConsignmentItem[],
    restoredParties?: PartySupplierRecord[],
    restoredHandoverPurchases?: OwnerHandoverPurchase[],
    restoredHandovers?: OwnerHandoverRecord[],
    restoredCashBankEntries?: CashBankEntry[],
    restoredFieldAgents?: FieldAgent[],
    restoredUsedPhones?: UsedPhonePurchase[],
    restoredAdvances?: CustomerAdvanceRecord[],
    restoredBankAccounts?: BankAccount[],
    restoredAgentHandovers?: AgentHandoverRecord[],
    restoredPurchases?: PurchaseRecord[],
    restoredCustomers?: CustomerRecord[],
    restoredCashClosings?: DailyCashClosing[],
    restoredGodowns?: Godown[],
    restoredStockTransfers?: StockTransferRecord[],
    restoredPdcCheques?: PdcChequeRecord[],
    restoredSaleOrders?: SaleOrder[],
    restoredCreditDebitNotes?: CreditDebitNote[],
    restoredPartyPayments?: PartyPaymentRecord[]
  ) => {
    clearDeletedIds();

    const nowIso = new Date().toISOString();
    const finalRestoredSettings: ShopSettings | undefined = restoredSettings
      ? {
          ...restoredSettings,
          updatedAt: nowIso,
        }
      : undefined;

    setInventory(restoredInventory);
    saveStoredInventory(restoredInventory);

    setInvoices(restoredInvoices);
    saveStoredInvoices(restoredInvoices);

    let restoredTenantForSync: ShopTenant | null = null;
    if (finalRestoredSettings) {
      lastLocalSettingsSaveRef.current = { shopId: activeShopId, ts: Date.now() };
      settingsRef.current = finalRestoredSettings;
      if (
        finalRestoredSettings.language &&
        (finalRestoredSettings.language === 'en' || finalRestoredSettings.language === 'bn')
      ) {
        setLanguage(finalRestoredSettings.language);
        saveStoredLanguage(finalRestoredSettings.language);
      }
      setSettings(finalRestoredSettings);
      saveStoredSettings(finalRestoredSettings);

      const currentShopTenant = shops.find((s) => s.id === activeShopId);
      if (currentShopTenant) {
        restoredTenantForSync = {
          ...currentShopTenant,
          shopName: finalRestoredSettings.shopName || currentShopTenant.shopName,
          phone: finalRestoredSettings.phone ?? currentShopTenant.phone,
          address: finalRestoredSettings.address ?? currentShopTenant.address,
          country: finalRestoredSettings.country ?? currentShopTenant.country,
          crNumber: finalRestoredSettings.crNumber ?? currentShopTenant.crNumber,
          tinNumber: finalRestoredSettings.tinNumber ?? currentShopTenant.tinNumber,
          vatAccountNumber: finalRestoredSettings.vatAccountNumber ?? currentShopTenant.vatAccountNumber,
          currency: finalRestoredSettings.currency || currentShopTenant.currency,
          updatedAt: nowIso,
        };
        setShops((prev) => {
          const nextShops = prev.map((s) => (s.id === activeShopId ? restoredTenantForSync! : s));
          saveStoredShopTenants(nextShops);
          return nextShops;
        });
      }
    }

    if (restoredExpenses) {
      setExpenses(restoredExpenses);
      saveStoredExpenses(restoredExpenses);
    }

    if (restoredTransfers) {
      setBalanceTransfers(restoredTransfers);
      saveStoredBalanceTransfers(restoredTransfers);
    }

    if (restoredPools) {
      setBalancePools(restoredPools);
      saveStoredBalancePools(restoredPools);
    }

    if (restoredRepairs) {
      setRepairs(restoredRepairs);
      saveStoredRepairs(restoredRepairs);
    }

    if (restoredDues) {
      setCustomerDues(restoredDues);
      saveStoredCustomerDues(restoredDues);
    }

    if (restoredPurchases !== undefined) {
      setPurchases(restoredPurchases);
      saveStoredPurchases(restoredPurchases);
    }

    if (restoredCustomers !== undefined) {
      customersRef.current = restoredCustomers;
      setCustomers(restoredCustomers);
      saveStoredCustomers(restoredCustomers);
    }

    if (restoredCashClosings !== undefined) {
      setCashClosings(restoredCashClosings);
      saveStoredCashClosings(restoredCashClosings);
    }

    if (restoredGodowns !== undefined) {
      setGodowns(restoredGodowns);
      saveStoredGodowns(restoredGodowns);
    }

    if (restoredStockTransfers !== undefined) {
      setStockTransfers(restoredStockTransfers);
      saveStoredStockTransfers(restoredStockTransfers);
    }

    if (restoredPdcCheques !== undefined) {
      setPdcCheques(restoredPdcCheques);
      saveStoredPdcCheques(restoredPdcCheques);
    }

    if (restoredSaleOrders !== undefined) {
      setSaleOrders(restoredSaleOrders);
      saveStoredSaleOrders(restoredSaleOrders);
    }

    if (restoredCreditDebitNotes !== undefined) {
      setCreditDebitNotes(restoredCreditDebitNotes);
      saveStoredCreditDebitNotes(restoredCreditDebitNotes);
    }

    if (restoredPartyPayments !== undefined) {
      setPartyPayments(restoredPartyPayments);
      saveStoredPartyPayments(restoredPartyPayments);
    }

    if (restoredConsignments !== undefined) {
      setConsignments(restoredConsignments);
      saveStoredConsignments(restoredConsignments);
    }

    if (restoredParties !== undefined) {
      setParties(restoredParties);
      saveStoredParties(restoredParties);
    }

    if (restoredHandoverPurchases !== undefined) {
      setOwnerHandoverPurchases(restoredHandoverPurchases);
      saveStoredOwnerHandoverPurchases(restoredHandoverPurchases);
    }

    if (restoredHandovers !== undefined) {
      setOwnerHandovers(restoredHandovers);
      saveStoredOwnerHandovers(restoredHandovers);
    }

    if (restoredCashBankEntries !== undefined) {
      setCashBankEntries(restoredCashBankEntries);
      saveStoredCashBankEntries(restoredCashBankEntries);
    }

    if (restoredFieldAgents !== undefined) {
      setFieldAgents(restoredFieldAgents);
      saveStoredFieldAgents(restoredFieldAgents);
    }

    if (restoredUsedPhones !== undefined) {
      setUsedPhones(restoredUsedPhones);
      saveStoredUsedPhones(restoredUsedPhones);
    }

    if (restoredAdvances !== undefined) {
      setCustomerAdvances(restoredAdvances);
      saveStoredCustomerAdvances(restoredAdvances);
    }

    if (restoredBankAccounts !== undefined) {
      setBankAccounts(restoredBankAccounts);
      saveStoredBankAccounts(restoredBankAccounts);
    }

    if (restoredAgentHandovers !== undefined) {
      setAgentHandovers(restoredAgentHandovers);
      saveStoredAgentHandovers(restoredAgentHandovers);
    }

    // Atomically sync full restored state to Cloud Firestore
    try {
      await syncFullRestore({
        inventory: restoredInventory,
        invoices: restoredInvoices,
        settings: finalRestoredSettings || restoredSettings,
        expenses: restoredExpenses,
        balanceTransfers: restoredTransfers,
        balancePools: restoredPools,
        repairs: restoredRepairs,
        customerDues: restoredDues,
        purchases: restoredPurchases,
        customers: restoredCustomers,
        cashClosings: restoredCashClosings,
        consignments: restoredConsignments,
        parties: restoredParties,
        ownerHandoverPurchases: restoredHandoverPurchases,
        ownerHandovers: restoredHandovers,
        cashBankEntries: restoredCashBankEntries,
        fieldAgents: restoredFieldAgents,
        usedPhones: restoredUsedPhones,
        customerAdvances: restoredAdvances,
        bankAccounts: restoredBankAccounts,
        agentHandovers: restoredAgentHandovers,
        godowns: restoredGodowns,
        stockTransfers: restoredStockTransfers,
        pdcCheques: restoredPdcCheques,
        saleOrders: restoredSaleOrders,
        creditDebitNotes: restoredCreditDebitNotes,
        partyPayments: restoredPartyPayments,
      });
      if (finalRestoredSettings) {
        await syncPublicShopBranding(
          activeShopId,
          finalRestoredSettings.shopName,
          finalRestoredSettings.logoUrl
        );
      }
      if (restoredTenantForSync) {
        await syncSaveShopTenant(restoredTenantForSync);
      }
      setIsCloudSynced(true);
      setLastSyncTime(new Date());
    } catch (err) {
      console.error('[Firebase Restore Sync Error]', err);
      if (finalRestoredSettings) {
        void syncSaveSettings(finalRestoredSettings).catch(() => {});
      }
    }
  };

  // Public customer-facing VAT Tax Invoice verification route (?v=...) — zero login required
  if (publicVerifyData) {
    const canUseLocalShopLogoFallback =
      Boolean(authSession) &&
      settingsLoadedShopIdRef.current === activeShopId &&
      (!publicVerifyShopId || publicVerifyShopId === activeShopId) &&
      (activeShopId === DEFAULT_MAIN_SHOP_ID || (settings.logoUrl || '').trim() !== '/logo.jpg');
    const verifiedLogoUrl =
      publicVerifyBranding !== null
        ? publicVerifyBranding.logoUrl || ''
        : canUseLocalShopLogoFallback
        ? settings.logoUrl || ''
        : '';

    return (
      <>
        <PublicVatInvoiceVerifyView
          data={publicVerifyData}
          logoUrl={verifiedLogoUrl}
          shopNameOverride={publicVerifyBranding?.shopName}
          onExitToApp={() => {
            try {
              window.history.replaceState({}, '', window.location.pathname);
            } catch {
              // ignore
            }
            setPublicVerifyData(null);
          }}
        />
        <DesktopContextMenu language={language} />
      </>
    );
  }

  const renderUpdateBanner = (floatingOnAuth: boolean = false) => {
    if (!webUpdateAvailable && !showDesktopBanner) return null;
    const isDesktopDownloaded = !webUpdateAvailable && desktopUpdateState.status === 'downloaded';
    const isDesktopDownloading = !webUpdateAvailable && desktopUpdateState.status === 'downloading';
    const isDesktopAvailable = !webUpdateAvailable && desktopUpdateState.status === 'available';
    const isBanglaBanner = !floatingOnAuth && language === 'bn';

    return (
      <div
        role="status"
        aria-live="polite"
        className={`${
          floatingOnAuth
            ? 'fixed top-0 left-0 right-0 z-[9998]'
            : 'sticky top-0 z-[55]'
        } w-full bg-gradient-to-r from-emerald-600 via-teal-600 to-blue-700 text-white px-3 sm:px-5 py-2 shadow-lg border-b border-emerald-300/40 flex flex-wrap items-center justify-between gap-2 no-print`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {isDesktopDownloaded || isDesktopDownloading || isDesktopAvailable ? (
            <Download className="w-4 h-4 shrink-0 text-amber-200 animate-bounce" />
          ) : (
            <RefreshCw className={`w-4 h-4 shrink-0 text-emerald-100 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
          )}
          <div className="text-xs sm:text-sm font-bold leading-snug truncate">
            {webUpdateAvailable ? (
              isBanglaBanner ? (
                <>
                  নতুন অ্যাপ আপডেট এসেছে{latestBuildInfo?.version ? ` (v${latestBuildInfo.version})` : ''} —{' '}
                  <span className="font-normal text-emerald-50">
                    নতুন ফিচার পেতে এখনই Update করুন (কোনো রি-বিল্ড লাগবে না)
                  </span>
                </>
              ) : (
                <>
                  New App Update Available{latestBuildInfo?.version ? ` (v${latestBuildInfo.version})` : ''} —{' '}
                  <span className="font-normal text-emerald-50">
                    Click Update Now to load the latest features immediately.
                  </span>
                </>
              )
            ) : isDesktopDownloading ? (
              isBanglaBanner
                ? `ডেস্কটপ (.exe) আপডেট ডাউনলোড হচ্ছে (${desktopUpdateState.percent || 0}%)...`
                : `Downloading Desktop App update (${desktopUpdateState.percent || 0}%)...`
            ) : isDesktopDownloaded ? (
              isBanglaBanner
                ? `নতুন ডেস্কটপ অ্যাপ (${desktopUpdateState.version || 'Latest'}) ডাউনলোড সম্পন্ন — রিস্টার্ট করে ইনস্টল করুন।`
                : `Desktop App update (${desktopUpdateState.version || 'Latest'}) ready — restart to install.`
            ) : isBanglaBanner ? (
              `নতুন PC ডেস্কটপ অ্যাপ (${desktopUpdateState.version || 'Latest'}) এসেছে — এক ক্লিকে অটো আপডেট করুন।`
            ) : (
              `New PC App update (v${desktopUpdateState.version || 'Latest'}) available — 1-click auto update ready.`
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {webUpdateAvailable && (
            <button
              type="button"
              disabled={isApplyingUpdate}
              onClick={() => void applyWebUpdate()}
              className="px-3 py-1 rounded-lg bg-white text-emerald-800 hover:bg-emerald-50 font-black text-xs shadow-sm transition cursor-pointer disabled:opacity-60 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
              {isApplyingUpdate
                ? isBanglaBanner
                  ? 'আপডেট হচ্ছে...'
                  : 'Updating...'
                : isBanglaBanner
                ? 'এখনই আপডেট করুন'
                : 'Update Now'}
            </button>
          )}
          {(isDesktopDownloaded || isDesktopAvailable) && (
            <button
              type="button"
              onClick={() => void installDesktopUpdate()}
              className="px-3 py-1 rounded-lg bg-amber-300 text-slate-950 hover:bg-amber-200 font-black text-xs shadow-sm transition cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {isDesktopAvailable
                ? isBanglaBanner
                  ? 'অটো আপডেট ও রিস্টার্ট'
                  : 'Update & Restart'
                : isBanglaBanner
                ? 'রিস্টার্ট ও ইনস্টল'
                : 'Restart & Install'}
            </button>
          )}
          <button
            type="button"
            onClick={dismissUpdateBanner}
            className="p-1 rounded-lg hover:bg-white/20 text-white cursor-pointer"
            aria-label="Dismiss update notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  };

  // Security gate: require credentials before showing dashboard and records
  if (!isAuthenticated || !authSession) {
    return (
      <>
        {renderUpdateBanner(true)}
        <LoginOverlay
          settings={settings}
          shops={shops}
          users={appUsers}
          externalError={authLockNotice}
          onDismissExternalError={() => setAuthLockNotice(null)}
          onBootstrapDirectory={(boot) => {
            if (boot.shops && boot.shops.length > 0) {
              setShops((prev) => {
                const merged = dedupeById<ShopTenant>([...prev, ...boot.shops!]);
                merged.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
                saveStoredShopTenants(merged);
                return merged;
              });
            }
            if (boot.users && boot.users.length > 0) {
              setAppUsers((prev) => {
                const merged = dedupeById<AppUserAccount>([...prev, ...boot.users!]);
                saveStoredAppUsers(merged);
                return merged;
              });
            }
          }}
          onAuthenticated={handleAuthenticated}
        />
        <DesktopContextMenu language={language} />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100/70 text-slate-900 flex flex-col font-sans selection:bg-blue-600 selection:text-white w-full max-w-full overflow-x-hidden">
      {renderUpdateBanner(false)}
      {/* Global Top-of-Screen WhatsApp Status Banner (Green = Success, Red = Failed) */}
      {waGlobalBanner && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed top-3 left-1/2 -translate-x-1/2 z-[9999] max-w-[92vw] sm:max-w-lg px-4 py-2.5 rounded-xl shadow-2xl border-2 flex items-center gap-2.5 text-white transition-all no-print ${
            waGlobalBanner.ok
              ? 'bg-emerald-600 border-emerald-300'
              : 'bg-rose-600 border-rose-300'
          }`}
        >
          {waGlobalBanner.ok ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-white" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 text-white" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs sm:text-sm font-black tracking-wide text-white leading-tight">
              {waGlobalBanner.title}
            </div>
            {waGlobalBanner.detail && (
              <div className="text-[11px] font-medium text-white/95 truncate max-w-[340px]">
                {waGlobalBanner.detail}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setWaGlobalBanner(null)}
            className="p-1 rounded-lg hover:bg-white/20 text-white cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Background Shell: Hidden during print when an invoice modal is open to avoid duplicate items */}
      <div className={`flex-1 flex flex-col w-full max-w-full overflow-x-hidden ${activeInvoice ? 'no-print' : ''}`}>
        {/* Blue Header with Shop Branding, Left Sidebar (BAM SITE), and Global Search */}
        <Navbar
          currentTab={currentTab}
          setCurrentTab={handleSelectTab}
          isPosOpen={isPosOpen}
          isPosMinimized={isPosMinimized}
          settings={settings}
          session={authSession}
          activeShop={activeShop}
          shops={shops}
          onSwitchShop={handleSwitchShop}
          actionPermissions={actionPermissions}
          inventory={inventory}
          invoices={invoices}
          repairs={repairs}
          customers={customers}
          parties={parties}
          purchases={purchases}
          usedPhones={usedPhones}
          consignments={consignments}
          customerDues={customerDues}
          balanceTransfers={balanceTransfers}
          fieldAgents={fieldAgents}
          expenses={expenses}
          ownerHandoverPurchases={ownerHandoverPurchases}
          cashBankEntries={cashBankEntries}
          godowns={godowns}
          stockTransfers={stockTransfers}
          saleOrders={saleOrders}
          creditDebitNotes={creditDebitNotes}
          partyPayments={partyPayments}
          isCloudSynced={isCloudSynced}
          lastSyncTime={lastSyncTime}
          isOnline={isOnline}
          pendingSyncCount={offlineSnapshot.pendingCount}
          isFlushingQueue={offlineSnapshot.isFlushing}
          syncMode={syncMode}
          onChangeSyncMode={handleChangeSyncMode}
          onManualSyncNow={handleManualSyncNow}
          onPushMissingLocalToCloud={handlePushMissingLocalToCloud}
          language={language}
          onToggleLanguage={handleToggleLanguage}
          onSetLanguage={handleSetLanguage}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebar={handleToggleSidebar}
          isMobileView={isMobileView}
          viewModePreference={viewModePreference}
          onSetViewModePreference={handleSetViewModePreference}
          isMobileDrawerOpen={isMobileDrawerOpen}
          onSetMobileDrawerOpen={setIsMobileDrawerOpen}
          onOpenAddStock={() => {
            if (!canAccessTab(authSession, 'inventory')) return;
            setCurrentTab('inventory');
            setIsAddStockOpen(true);
          }}
          onOpenNewSale={() => {
            if (!canAccessTab(authSession, 'pos')) return;
            setIsNewSaleOpen(true);
          }}
          onOpenBarcodeGenerator={() => {
            if (!canAccessTab(authSession, 'barcode')) return;
            setIsBarcodeGeneratorOpen(true);
          }}
          onOpenImeiLookup={(imei) => setLookupImei(imei || '')}
          onViewInvoice={(inv) => {
            if (!canAccessTab(authSession, 'invoices') && !canAccessTab(authSession, 'pos')) return;
            setActiveInvoice(inv);
            setActiveInvoiceInitialEdit(false);
            setActiveInvoiceAutoWhatsApp(false);
          }}
          onOpenItemHistory={(id) => {
            if (!canAccessTab(authSession, 'itemhistory')) return;
            handleOpenItemHistory(id);
          }}
          onOpenBackupRestore={() => {
            if (!actionPermissions.canManageBackup) return;
            setIsBackupModalOpen(true);
          }}
          onLockApp={handleLockApp}
          onRefreshApp={handleRefreshApp}
        />

        {/* Main Container - Padded on desktop for Left Sidebar layout ("BAM SITE"), full-width on mobile */}
        <main
          className={`flex-1 w-full max-w-full overflow-x-hidden mx-auto transition-all duration-300 ${
            isMobileView
              ? 'px-2 pt-2 pb-24 max-w-full'
              : isSidebarCollapsed
              ? 'px-2 sm:px-6 lg:px-8 pt-3 sm:pt-5 max-w-[1650px] lg:pl-20 xl:pl-22 pb-10'
              : 'px-2 sm:px-6 lg:px-8 pt-3 sm:pt-5 max-w-[1550px] lg:pl-60 xl:pl-64 pb-10'
          }`}
        >
          {/* Super Admin Active Workspace Switcher Bar */}
          {authSession.roleType === 'super_admin' && currentTab !== 'superadmin' && (
            <div className="mb-4 bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 text-white rounded-2xl px-4 py-2.5 shadow-md border border-blue-800/60 flex flex-wrap items-center justify-between gap-2.5 no-print">
              <div className="flex items-center gap-2 text-xs font-bold flex-wrap">
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-[10px]">
                  SUPER ADMIN
                </span>
                <Store className="w-4 h-4 text-blue-300" />
                <span>
                  {language === 'bn' ? 'বর্তমান দোকান:' : 'Active Shop:'}{' '}
                  <strong className="text-amber-300">
                    S{activeShop.slotNumber} — {activeShop.shopName}
                  </strong>
                </span>
                {isShopLicenseExpired(activeShop, licenseTick) ? (
                  <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white font-black text-[10px]">
                    {language === 'bn' ? 'লাইসেন্স মেয়াদ শেষ!' : 'LICENCE EXPIRED'}
                  </span>
                ) : (
                  (() => {
                    const rem = getShopRemainingDays(activeShop, licenseTick);
                    return rem !== null ? (
                      <span className="px-2 py-0.5 rounded-full bg-indigo-500/40 border border-indigo-400/50 text-indigo-100 font-bold text-[10px]">
                        {language === 'bn' ? `${rem} দিন বাকি` : `${rem}d Left`}
                      </span>
                    ) : null;
                  })()
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={activeShop.id}
                  onChange={(e) => handleSwitchShop(e.target.value)}
                  className="bg-blue-900/90 text-white border border-blue-700 rounded-xl px-2.5 py-1 text-xs font-bold focus:outline-none cursor-pointer"
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      Shop {s.slotNumber}: {s.shopName}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleSelectTab('staffroles')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                >
                  <UserCog className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'স্টাফ ও রোল' : 'Staff & Roles'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTab('superadmin')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black cursor-pointer"
                >
                  <Store className="w-3.5 h-3.5" />
                  <span>
                    {language === 'bn'
                      ? `← Quick BILL-2 কন্ট্রোল প্যানেল (${shops.length}/${MAX_SHOPS})`
                      : `← Quick BILL-2 Console (${shops.length}/${MAX_SHOPS})`}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Shop Admin Near-Expiry Reminder Banner (7 days or less remaining) */}
          {authSession.roleType === 'shop_admin' &&
            (() => {
              const rem = getShopRemainingDays(activeShop, licenseTick);
              if (rem === null || rem > 7) return null;
              return (
                <div className="mb-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-2xl px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-2 no-print">
                  <span>
                    {language === 'bn'
                      ? `সতর্কতা: আপনার দোকানের লাইসেন্স আর মাত্র ${rem} দিন পর শেষ হবে (${new Date(activeShop.licenseExpiresAt || '').toLocaleDateString()})। মেয়াদ শেষ হলে রিনিউ করার জন্য Super Admin-এর সাথে যোগাযোগ করুন — কোনো ডেটা ডিলিট হবে না।`
                      : `Notice: Your shop license expires in ${rem} day(s) (${new Date(activeShop.licenseExpiresAt || '').toLocaleDateString()}). Please contact Super Admin to renew — all data stays safe.`}
                  </span>
                </div>
              );
            })()}

          <div key={`view-${activeShopId}-${currentTab}`} className="qb-view-enter">
          {currentTab === 'superadmin' && authSession.roleType === 'super_admin' && (
            <SuperAdminShopsView
              session={authSession}
              shops={shops}
              users={appUsers}
              activeShopId={activeShopId}
              language={language}
              onSaveShop={handleSaveShopTenant}
              onDeleteShop={handleDeleteShopTenant}
              onPromoteToPrimary={handlePromoteShopToPrimary}
              onSaveUser={handleSaveAppUser}
              onSwitchShop={handleSwitchShop}
              globalPublicVerifyUrl={globalPublicVerifyUrl}
              onSaveGlobalPublicVerifyUrl={handleSaveGlobalPublicVerifyUrl}
            />
          )}

          {currentTab === 'staffroles' &&
            (authSession.roleType === 'super_admin' || authSession.roleType === 'shop_admin') && (
              <StaffRolesManagementView
                key={`staffroles-${activeShopId}`}
                session={authSession}
                activeShop={activeShop}
                shops={shops}
                users={appUsers}
                language={language}
                onSaveUser={handleSaveAppUser}
                onDeleteUser={handleDeleteAppUser}
              />
            )}

          {currentTab === 'home' && canAccessTab(authSession, 'home') && (
            <HomeView
              key={`home-${activeShopId}`}
              settings={settings}
              language={language}
              session={authSession}
              activeShop={activeShop}
              onNavigate={(tab) => handleSelectTab(tab)}
              onNewSale={() => {
                if (canAccessTab(authSession, 'pos')) setIsNewSaleOpen(true);
              }}
              invoicesCount={invoices.length}
              inventoryCount={inventory.length}
              isMobileView={isMobileView}
            />
          )}

          {currentTab === 'dashboard' && (
            <Dashboard
              key={`dashboard-${activeShopId}`}
              inventory={inventory}
              invoices={invoices}
              settings={settings}
              balanceTransfers={balanceTransfers}
              balancePools={balancePools}
              expenses={expenses}
              customerDues={customerDues}
              purchases={purchases}
              consignments={consignments}
              creditDebitNotes={creditDebitNotes}
              language={language}
              onNavigate={(tab) => handleSelectTab(tab)}
              onViewInvoice={(inv) => setActiveInvoice(inv)}
              onNewSale={() => setIsNewSaleOpen(true)}
              onRestockItem={(item) => {
                setCurrentTab('inventory');
              }}
              onOpenAddStock={() => {
                setCurrentTab('inventory');
                setIsAddStockOpen(true);
              }}
              onRefreshApp={handleRefreshApp}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'purchases' && (
            <PurchasesView
              key={`purchases-${activeShopId}`}
              purchases={purchases}
              inventory={inventory}
              parties={parties}
              godowns={godowns}
              stockTransfers={stockTransfers}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSavePurchase={handleSavePurchase}
              onDeletePurchase={handleDeletePurchase}
              onUpdatePurchaseDue={handleUpdatePurchaseDue}
              onSaveProduct={handleSaveInventoryItem}
              onRecordStockTransfers={handleRecordPurchaseSplitTransfers}
              onOpenGodownsTab={() => handleSelectTab('godowns')}
              onNavigateToBarcodeStudio={handleNavigateToBarcodeStudio}
              onOpenImeiLookup={(imei) => setLookupImei(imei || '')}
              onClose={() => setCurrentTab('dashboard')}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'parties' && (
            <PartiesCustomersView
              key={`parties-${activeShopId}`}
              customers={customers}
              parties={parties}
              invoices={invoices}
              purchases={purchases}
              inventory={inventory}
              customerDues={customerDues}
              customerAdvances={customerAdvances}
              consignments={consignments}
              settings={settings}
              language={language}
              onSaveCustomer={handleSaveCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onSaveParty={handleSaveParty}
              onDeleteParty={handleDeleteParty}
              onReceiveAdvance={handleReceiveAdvance}
              onDeleteAdvance={handleDeleteCustomerAdvance}
              onViewInvoice={(inv) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(false);
                setActiveInvoiceAutoWhatsApp(false);
              }}
              onViewCustomerInvoices={(searchText) => {
                setInvoicesInitialSearch(searchText);
                handleSelectTab('invoices');
              }}
              onNavigateToPos={() => {
                handleSelectTab('pos');
              }}
              onNavigateToPurchases={() => {
                setCurrentTab('purchases');
              }}
              onNavigateToDueBook={() => {
                setCurrentTab('duebook');
              }}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'tradein' && (
            <UsedPhoneBuyView
              key={`tradein-${activeShopId}`}
              usedPhones={usedPhones}
              inventory={inventory}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSaveUsedPhone={handleSaveUsedPhone}
              onDeleteUsedPhone={handleDeleteUsedPhone}
              onOpenImeiLookup={(imei) => setLookupImei(imei || '')}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'consignment' && (
            <ConsignmentView
              key={`consignment-${activeShopId}`}
              consignments={consignments}
              inventory={inventory}
              parties={parties}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSaveConsignment={handleSaveConsignment}
              onDeleteConsignment={handleDeleteConsignment}
              onSaveParty={handleSaveParty}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'cashregister' && (
            <CashRegisterView
              key={`cashregister-${activeShopId}`}
              invoices={invoices}
              expenses={expenses}
              balanceTransfers={balanceTransfers}
              repairs={repairs}
              customerDues={customerDues}
              customerAdvances={customerAdvances}
              purchases={purchases}
              usedPhones={usedPhones}
              consignments={consignments}
              ownerHandoverPurchases={ownerHandoverPurchases}
              cashBankEntries={cashBankEntries}
              agentHandovers={agentHandovers}
              cashClosings={cashClosings}
              partyPayments={partyPayments}
              creditDebitNotes={creditDebitNotes}
              settings={settings}
              language={language}
              onSaveClosing={handleSaveCashClosing}
              onDeleteClosing={handleDeleteCashClosing}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'cashandbank' && (
            <CashAndBankView
              key={`cashandbank-${activeShopId}`}
              invoices={invoices}
              balanceTransfers={balanceTransfers}
              repairs={repairs}
              customerDues={customerDues}
              customerAdvances={customerAdvances}
              expenses={expenses}
              purchases={purchases}
              usedPhones={usedPhones}
              consignments={consignments}
              ownerHandoverPurchases={ownerHandoverPurchases}
              ownerHandovers={ownerHandovers}
              cashBankEntries={cashBankEntries}
              bankAccounts={bankAccounts}
              agentHandovers={agentHandovers}
              pdcCheques={pdcCheques}
              partyPayments={partyPayments}
              creditDebitNotes={creditDebitNotes}
              customers={customers}
              parties={parties}
              settings={settings}
              language={language}
              onSaveEntry={handleSaveCashBankEntry}
              onDeleteEntry={handleDeleteCashBankEntry}
              onSaveBankAccount={handleSaveBankAccount}
              onDeleteBankAccount={handleDeleteBankAccount}
              onSavePdcCheque={handleSavePdcCheque}
              onDeletePdcCheque={handleDeletePdcCheque}
              onClearPdcCheque={handleClearPdcCheque}
              onSettlePendingPayments={handleSettlePendingPayments}
              onUpdateSettings={handleSaveSettings}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canManageSettings={actionPermissions.canManageSettings}
            />
          )}

          {currentTab === 'handover' && (
            <OwnerHandoverView
              key={`handover-${activeShopId}`}
              invoices={invoices}
              balanceTransfers={balanceTransfers}
              consignments={consignments}
              handoverPurchases={ownerHandoverPurchases}
              handovers={ownerHandovers}
              settings={settings}
              language={language}
              onSaveHandoverPurchase={handleSaveHandoverPurchase}
              onDeleteHandoverPurchase={handleDeleteHandoverPurchase}
              onSaveHandover={handleSaveHandover}
              onDeleteHandover={handleDeleteHandover}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'agents' && (
            <FieldSaleAgentsView
              key={`agents-${activeShopId}`}
              fieldAgents={fieldAgents}
              invoices={invoices}
              agentHandovers={agentHandovers}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSaveAgent={handleSaveFieldAgent}
              onDeleteAgent={handleDeleteFieldAgent}
              onSaveAgentHandover={handleSaveAgentHandover}
              onDeleteAgentHandover={handleDeleteAgentHandover}
              onAssignInvoiceAgent={handleAssignInvoiceAgent}
              onViewInvoice={(inv) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(false);
                setActiveInvoiceAutoWhatsApp(false);
              }}
              onStartNewSaleForAgent={(agentId) => {
                setPreselectedSaleAgentId(agentId);
                setIsNewSaleOpen(true);
              }}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'messaging' && (
            <CustomerMessagingView
              key={`messaging-${activeShopId}`}
              invoices={invoices}
              customerDues={customerDues}
              repairs={repairs}
              usedPhones={usedPhones}
              settings={settings}
              language={language}
            />
          )}

          {currentTab === 'inventory' && (
            <Inventory
              key={`inventory-${activeShopId}`}
              inventory={inventory}
              godowns={godowns}
              settings={settings}
              onSaveItem={handleSaveInventoryItem}
              onBulkImportItems={handleBulkImportInventory}
              onDeleteItem={handleDeleteInventoryItem}
              onRestock={handleRestockInventory}
              onExecuteStockTransfer={handleExecuteStockTransfer}
              onOpenGodownsTab={() => handleSelectTab('godowns')}
              initialAddModalOpen={isAddStockOpen}
              onCloseAddModal={() => setIsAddStockOpen(false)}
              onOpenImeiLookup={(imei) => setLookupImei(imei || '')}
              onOpenBarcodeGenerator={() => setIsBarcodeGeneratorOpen(true)}
              onOpenItemHistory={(item) => handleOpenItemHistory(item)}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canEditPrices={actionPermissions.canEditPrices}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'godowns' && (
            <GodownView
              key={`godowns-${activeShopId}`}
              inventory={inventory}
              godowns={godowns}
              stockTransfers={stockTransfers}
              settings={settings}
              language={language}
              currentUserName={authSession?.displayName}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canEditStock={actionPermissions.canEditPrices}
              canViewProfitCost={actionPermissions.canViewProfitCost}
              onSaveGodown={handleSaveGodown}
              onDeleteGodown={handleDeleteGodown}
              onExecuteStockTransfer={handleExecuteStockTransfer}
              onDeleteStockTransfer={handleDeleteStockTransfer}
              onNavigateTab={(tab) => handleSelectTab(tab)}
            />
          )}

          {currentTab === 'itemhistory' && (
            <ItemHistoryView
              key={`itemhistory-${activeShopId}`}
              inventory={inventory}
              purchases={purchases}
              invoices={invoices}
              consignments={consignments}
              usedPhones={usedPhones}
              settings={settings}
              initialSelectedProductId={selectedHistoryProductId}
              onClearInitialSelection={() => setSelectedHistoryProductId(null)}
              onSaveInventoryItem={handleSaveInventoryItem}
              onViewInvoice={(inv) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(false);
                setActiveInvoiceAutoWhatsApp(false);
              }}
              canEditPrices={actionPermissions.canEditPrices}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'barcode' && (
            <BarcodeGeneratorPage
              key={`barcode-${activeShopId}`}
              inventory={inventory}
              settings={settings}
              purchases={purchases}
              language={language}
              initialPurchaseId={barcodeInitialPurchaseId}
              initialBatchItems={barcodeInitialBatchItems}
            />
          )}

          {currentTab === 'warranty' && (
            <WarrantyLookupView
              key={`warranty-${activeShopId}`}
              inventory={inventory}
              invoices={invoices}
              settings={settings}
              language={language}
              onViewInvoice={(inv) => setActiveInvoice(inv)}
              onUpdateInvoice={handleUpdateInvoice}
              currentUserName={authSession?.name || authSession?.email || 'Admin'}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              onCreateRepairJob={(prefill) => {
                setCurrentTab('repairs');
              }}
            />
          )}

          {currentTab === 'invoices' && (
            <InvoicesList
              key={`invoices-${activeShopId}`}
              invoices={invoices}
              inventory={inventory}
              customers={customers}
              creditDebitNotes={creditDebitNotes}
              settings={settings}
              language={language}
              initialSearchQuery={invoicesInitialSearch}
              onClearInitialSearch={() => setInvoicesInitialSearch('')}
              onViewInvoice={(inv, startInEdit, autoWhatsApp) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(!!startInEdit);
                setActiveInvoiceAutoWhatsApp(!!autoWhatsApp);
              }}
              onEditInvoice={(inv) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(true);
                setActiveInvoiceAutoWhatsApp(false);
              }}
              onDeleteInvoice={handleDeleteInvoice}
              onReturnCancelRefundInvoice={handleReturnCancelRefundInvoice}
              onNewSale={() => setIsNewSaleOpen(true)}
              onNavigateToCreditNotes={() => handleSelectTab('creditnotes')}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'transfers' && (
            <BalanceTransferView
              key={`transfers-${activeShopId}`}
              records={balanceTransfers}
              pools={balancePools}
              bankAccounts={bankAccounts}
              settings={settings}
              onSaveRecord={handleSaveBalanceTransfer}
              onDeleteRecord={handleDeleteBalanceTransfer}
              onSavePools={handleSaveBalancePools}
              onUpdatePools={handleSaveBalancePools}
              onSaveCashBankEntry={handleSaveCashBankEntry}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'expenses' && (
            <ExpensesView
              key={`expenses-${activeShopId}`}
              expenses={expenses}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSaveExpense={handleSaveExpense}
              onDeleteExpense={handleDeleteExpense}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'repairs' && (
            <RepairsView
              key={`repairs-${activeShopId}`}
              repairs={repairs}
              invoices={invoices}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSaveRepair={handleSaveRepair}
              onDeleteRepair={handleDeleteRepair}
              onCompleteRepairToInvoice={handleCompleteRepairToInvoice}
              onViewInvoice={(inv) => setActiveInvoice(inv)}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'duebook' && (
            <DueBookView
              key={`duebook-${activeShopId}`}
              invoices={invoices}
              balanceTransfers={balanceTransfers}
              repairs={repairs}
              customerDues={customerDues}
              purchases={purchases}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              onSaveCustomerDue={handleSaveCustomerDue}
              onDeleteCustomerDue={handleDeleteCustomerDue}
              onUpdateInvoiceDue={handleUpdateInvoiceDue}
              onUpdateTransferDue={handleUpdateTransferDue}
              onUpdateRepairDue={handleUpdateRepairDue}
              onUpdatePurchaseDue={handleUpdatePurchaseDue}
              canDeleteRecords={actionPermissions.canDeleteRecords}
            />
          )}

          {currentTab === 'reports' && (
            <Reports
              key={`reports-${activeShopId}`}
              invoices={invoices}
              settings={settings}
              expenses={expenses}
              balanceTransfers={balanceTransfers}
              consignments={consignments}
              inventory={inventory}
              godowns={godowns}
              purchases={purchases}
              usedPhones={usedPhones}
              repairs={repairs}
              balancePools={balancePools}
              customerDues={customerDues}
              customerAdvances={customerAdvances}
              customers={customers}
              parties={parties}
              ownerHandoverPurchases={ownerHandoverPurchases}
              ownerHandovers={ownerHandovers}
              cashBankEntries={cashBankEntries}
              bankAccounts={bankAccounts}
              agentHandovers={agentHandovers}
              pdcCheques={pdcCheques}
              partyPayments={partyPayments}
              creditDebitNotes={creditDebitNotes}
              language={language}
              onNavigateToVatReport={() => setCurrentTab('vatreport')}
              canViewProfitCost={actionPermissions.canViewProfitCost}
            />
          )}

          {currentTab === 'vatreport' && (
            <VatAuditReportView
              key={`vatreport-${activeShopId}`}
              invoices={invoices}
              purchases={purchases}
              expenses={expenses}
              creditDebitNotes={creditDebitNotes}
              parties={parties}
              customers={customers}
              settings={settings}
              language={language}
              onViewInvoice={(inv) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(false);
                setActiveInvoiceAutoWhatsApp(false);
              }}
              onNavigateToSettings={() => setCurrentTab('settings')}
            />
          )}

          {(currentTab === 'saleorders' ||
            currentTab === 'creditnotes' ||
            currentTab === 'debitnotes' ||
            currentTab === 'paymentin' ||
            currentTab === 'paymentout') && (
            <OrdersNotesPaymentsView
              key={`${currentTab}-${activeShopId}`}
              activeTab={currentTab}
              onNavigateTab={handleSelectTab}
              saleOrders={saleOrders}
              creditDebitNotes={creditDebitNotes}
              partyPayments={partyPayments}
              inventory={inventory}
              godowns={godowns}
              invoices={invoices}
              purchases={purchases}
              customers={customers}
              parties={parties}
              customerDues={customerDues}
              bankAccounts={bankAccounts}
              settings={settings}
              language={language}
              currentUserName={authSession.name}
              canDeleteRecords={actionPermissions.canDeleteRecords}
              canViewProfitCost={actionPermissions.canViewProfitCost}
              onSaveSaleOrder={handleSaveSaleOrder}
              onDeleteSaleOrder={handleDeleteSaleOrder}
              onConvertSaleOrderToSale={handleConvertSaleOrderToSale}
              onSaveCreditDebitNote={handleSaveCreditDebitNote}
              onDeleteCreditDebitNote={handleDeleteCreditDebitNote}
              onSavePartyPayment={handleSavePartyPayment}
              onDeletePartyPayment={handleDeletePartyPayment}
              onViewInvoice={(inv) => {
                setActiveInvoice(inv);
                setActiveInvoiceInitialEdit(false);
                setActiveInvoiceAutoWhatsApp(false);
              }}
            />
          )}

          {currentTab === 'settings' && (
            <ShopSettingsView
              key={`settings-${activeShopId}`}
              settings={settings}
              onSaveSettings={handleSaveSettings}
              isCloudSynced={isCloudSynced}
              language={language}
              onSetLanguage={handleSetLanguage}
              canManageSettings={actionPermissions.canManageSettings}
              activeShopId={activeShopId}
              globalPublicVerifyUrl={globalPublicVerifyUrl}
              isSuperAdmin={authSession.roleType === 'super_admin'}
            />
          )}
          </div>
        </main>

        {/* Persistent Footer with Official Shop Branding and Real-Time Cloud Sync */}
        <footer
          className={`bg-white border-t border-slate-200 py-3 text-xs text-slate-500 no-print mt-auto transition-all duration-300 ${
            isMobileView ? 'pl-0 pb-20' : isSidebarCollapsed ? 'lg:pl-16' : 'lg:pl-56'
          }`}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-800">{settings.shopName || activeShop.shopName}</span>
              {settings.crNumber && (
                <>
                  <span>•</span>
                  <span>{getShopCountryLabels(settings).regShort}: <strong className="text-slate-700">{settings.crNumber}</strong></span>
                </>
              )}
              {settings.phone && (
                <>
                  <span>•</span>
                  <span>Helpline: <strong className="text-blue-700">{settings.phone}</strong></span>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div
                className={`flex items-center gap-1.5 font-semibold px-2.5 py-1 rounded-full border ${
                  !isOnline
                    ? 'text-amber-800 bg-amber-50 border-amber-200'
                    : offlineSnapshot.pendingCount > 0 || offlineSnapshot.isFlushing
                    ? 'text-indigo-800 bg-indigo-50 border-indigo-200'
                    : syncMode === 'economy'
                    ? 'text-sky-800 bg-sky-50 border-sky-200'
                    : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    !isOnline
                      ? 'bg-amber-500'
                      : offlineSnapshot.pendingCount > 0 || offlineSnapshot.isFlushing
                      ? 'bg-indigo-500 animate-ping'
                      : syncMode === 'economy'
                      ? 'bg-sky-500'
                      : 'bg-emerald-500 animate-pulse'
                  }`}
                />
                <span>
                  {!isOnline
                    ? `Offline Saved (IndexedDB${
                        offlineSnapshot.pendingCount > 0 ? ` • ${offlineSnapshot.pendingCount} Queued` : ''
                      })`
                    : offlineSnapshot.pendingCount > 0
                    ? `Syncing ${offlineSnapshot.pendingCount} Offline Change(s)...`
                    : syncMode === 'economy'
                    ? 'Low-Read Economy Mode (IndexedDB + Cloud)'
                    : 'Real-Time Cloud Synced (IndexedDB + Firestore)'}
                </span>
              </div>
              {actionPermissions.canManageBackup && (
                <>
                  <span>•</span>
                  <button
                    onClick={() => setIsBackupModalOpen(true)}
                    className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                    title="Export or Restore Shop Backup (JSON)"
                  >
                    <Database className="w-3.5 h-3.5 text-blue-600" /> Backup &amp; Restore
                  </button>
                </>
              )}
              {canAccessTab(authSession, 'settings') && (
                <>
                  <span>•</span>
                  <button
                    onClick={() => handleSelectTab('settings')}
                    className="text-slate-600 hover:text-slate-900 font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                    title="Manage Shop Settings, Logo &amp; Warranty Policy"
                  >
                    <span>⚙️ Shop Settings &amp; Branding</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </footer>
      </div>

      {/* Backup & Restore Data Modal */}
      <BackupRestoreModal
        key={`backup-${activeShopId}`}
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
        inventory={inventory}
        invoices={invoices}
        settings={settings}
        activeShop={activeShop}
        expenses={expenses}
        balanceTransfers={balanceTransfers}
        balancePools={balancePools}
        repairs={repairs}
        customerDues={customerDues}
        consignments={consignments}
        parties={parties}
        ownerHandoverPurchases={ownerHandoverPurchases}
        ownerHandovers={ownerHandovers}
        cashBankEntries={cashBankEntries}
        fieldAgents={fieldAgents}
        usedPhones={usedPhones}
        customerAdvances={customerAdvances}
        bankAccounts={bankAccounts}
        agentHandovers={agentHandovers}
        purchases={purchases}
        customers={customers}
        cashClosings={cashClosings}
        godowns={godowns}
        stockTransfers={stockTransfers}
        pdcCheques={pdcCheques}
        saleOrders={saleOrders}
        creditDebitNotes={creditDebitNotes}
        partyPayments={partyPayments}
        onRestore={handleRestoreData}
      />

      {/* New Sale Popup Modal (Sale Entry Popup) */}
      <NewSaleModal
        key={`new-sale-${activeShopId}`}
        isOpen={isNewSaleOpen}
        onClose={() => {
          setIsNewSaleOpen(false);
          setPreselectedSaleAgentId('');
        }}
        inventory={inventory}
        godowns={godowns}
        invoices={invoices}
        customers={customers}
        fieldAgents={fieldAgents}
        bankAccounts={bankAccounts}
        initialAgentId={preselectedSaleAgentId}
        onUpdateCustomer={handleSaveCustomer}
        settings={settings}
        language={language}
        onPullStockFromGodown={handlePullStockFromGodown}
        onCompleteSale={(invoice, updatedInv, options) => {
          handleCompleteSale(invoice, updatedInv, options);
          setIsNewSaleOpen(false);
          setPreselectedSaleAgentId('');
        }}
        onOpenAddStock={() => {
          setIsNewSaleOpen(false);
          setPreselectedSaleAgentId('');
          setCurrentTab('inventory');
          setIsAddStockOpen(true);
        }}
      />

      {/* Barcode Generator & Label Sticker Printing Modal */}
      <BarcodeGeneratorModal
        key={`barcode-modal-${activeShopId}`}
        isOpen={isBarcodeGeneratorOpen}
        onClose={() => setIsBarcodeGeneratorOpen(false)}
        inventory={inventory}
        settings={settings}
        language={language}
      />

      {/* Advanced Invoice Maker & WhatsApp Integration Modal */}
      {activeInvoice && (
        <InvoiceMaker
          key={`invoice-maker-${activeShopId}-${activeInvoice.id}`}
          invoice={activeInvoice}
          settings={settings}
          fieldAgents={fieldAgents}
          bankAccounts={bankAccounts}
          language={language}
          initialEditMode={activeInvoiceInitialEdit}
          autoSendWhatsApp={activeInvoiceAutoWhatsApp}
          onClose={() => {
            setActiveInvoice(null);
            setActiveInvoiceInitialEdit(false);
            setActiveInvoiceAutoWhatsApp(false);
          }}
          onUpdateInvoice={handleUpdateInvoice}
          onDeleteInvoice={actionPermissions.canDeleteRecords ? handleDeleteInvoice : undefined}
          onReturnCancelRefundInvoice={handleReturnCancelRefundInvoice}
        />
      )}

      {/* Global IMEI / Serial Lookup Modal */}
      {lookupImei !== null && (
        <GlobalImeiSearchModal
          key={`imei-lookup-${activeShopId}`}
          initialImei={lookupImei}
          inventory={inventory}
          invoices={invoices}
          purchases={purchases}
          repairs={repairs}
          usedPhones={usedPhones}
          consignments={consignments}
          settings={settings}
          onClose={() => setLookupImei(null)}
          onViewInvoice={(inv) => {
            setLookupImei(null);
            setActiveInvoice(inv);
          }}
        />
      )}

      {/* Persistent Full-Feature Sales POS Window (Preserves open tabs & cart when minimized across all sections) */}
      {isPosOpen && (
        <POS
          key={`pos-${activeShopId}`}
          activeShopId={activeShopId}
          inventory={inventory}
          godowns={godowns}
          invoices={invoices}
          customers={customers}
          fieldAgents={fieldAgents}
          bankAccounts={bankAccounts}
          onUpdateCustomer={handleSaveCustomer}
          settings={settings}
          onCompleteSale={handleCompleteSale}
          onPullStockFromGodown={handlePullStockFromGodown}
          onOpenAddStock={() => {
            setCurrentTab('inventory');
            setIsAddStockOpen(true);
          }}
          onClose={() => {
            setIsPosOpen(false);
            setIsPosMinimized(false);
          }}
          isExternalMinimized={isPosMinimized}
          onToggleMinimize={(minimized) => setIsPosMinimized(minimized)}
          onViewInvoice={(inv) => {
            setActiveInvoice(inv);
            setActiveInvoiceInitialEdit(false);
            setActiveInvoiceAutoWhatsApp(false);
          }}
          language={language}
        />
      )}

      {/* Pinned Mobile Phone Bottom Navigation Bar - hidden when viewing/printing invoices or fullscreen modals */}
      {isMobileView && !activeInvoice && (
        <MobileBottomNav
          currentTab={currentTab}
          setCurrentTab={handleSelectTab}
          session={authSession}
          onOpenMobileMenu={() => setIsMobileDrawerOpen((prev) => !prev)}
          isMobileDrawerOpen={isMobileDrawerOpen}
          onOpenNewSale={() => {
            if (!canAccessTab(authSession, 'pos')) return;
            setIsPosOpen(true);
            setIsPosMinimized(false);
          }}
          lowStockCount={inventory.filter((i) => (i.stockQuantity ?? i.quantity ?? 0) <= (i.lowStockThreshold || 2)).length}
          language={language}
        />
      )}

      {/* Global RS-Studio Custom Modal System */}
      <RSDialogContainer language={language} />

      {/* Native-like Right-Click Menu (Cut / Copy / Paste / Select All only) inside installed app */}
      <DesktopContextMenu language={language} />
    </div>
  );
}
