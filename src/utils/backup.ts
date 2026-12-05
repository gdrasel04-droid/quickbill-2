import {
  InventoryItem,
  Invoice,
  ShopSettings,
  ShopBackupData,
  ShopExpense,
  BalanceTransferRecord,
  BalanceTransferPools,
  RepairJob,
  CustomerDueRecord,
  ConsignmentItem,
  PartySupplierRecord,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  CashBankEntry,
  BankAccount,
  FieldAgent,
  AgentHandoverRecord,
  UsedPhonePurchase,
  CustomerAdvanceRecord,
  PurchaseRecord,
  CustomerRecord,
  DailyCashClosing,
  Godown,
  StockTransferRecord,
  PdcChequeRecord,
  SaleOrder,
  CreditDebitNote,
  PartyPaymentRecord,
} from '../types';
import { DEFAULT_SHOP_SETTINGS } from '../data/initialData';
import {
  DEFAULT_BALANCE_POOLS,
  getActiveStorageShopId,
  getDefaultBaseSettingsForCurrentShop,
  getStoredCustomLogo,
} from './storage';
import { DEFAULT_MAIN_SHOP_ID } from './rbac';
import { sanitizeItemWarranty } from './helpers';

/**
 * Downloads all shop data (inventory, invoices, settings, categories, expenses, transfers, pools, repairs, customer dues, purchases, customers, cash closings, consignments, parties, used phones, advances, bank accounts, agent handovers) as a formatted JSON file.
 */
export const downloadBackupFile = (
  inventory: InventoryItem[],
  invoices: Invoice[],
  settings: ShopSettings,
  expenses?: ShopExpense[],
  balanceTransfers?: BalanceTransferRecord[],
  balancePools?: BalanceTransferPools,
  repairs?: RepairJob[],
  customerDues?: CustomerDueRecord[],
  consignments?: ConsignmentItem[],
  parties?: PartySupplierRecord[],
  ownerHandoverPurchases?: OwnerHandoverPurchase[],
  ownerHandovers?: OwnerHandoverRecord[],
  cashBankEntries?: CashBankEntry[],
  fieldAgents?: FieldAgent[],
  usedPhones?: UsedPhonePurchase[],
  customerAdvances?: CustomerAdvanceRecord[],
  bankAccounts?: BankAccount[],
  agentHandovers?: AgentHandoverRecord[],
  purchases?: PurchaseRecord[],
  customers?: CustomerRecord[],
  cashClosings?: DailyCashClosing[],
  godowns?: Godown[],
  stockTransfers?: StockTransferRecord[],
  pdcCheques?: PdcChequeRecord[],
  saleOrders?: SaleOrder[],
  creditDebitNotes?: CreditDebitNote[],
  partyPayments?: PartyPaymentRecord[]
): { fileName: string; fileSizeKB: number } => {
  const totalUnits = inventory.reduce((sum, item) => sum + (item.stockQuantity || 0), 0);
  const totalSales = invoices.reduce((sum, inv) => sum + (inv.total || 0), 0);
  const totalProfit = invoices.reduce((sum, inv) => sum + (inv.totalProfit || 0), 0);
  const totalExpenses = (expenses || []).reduce((sum, exp) => sum + (exp.amount || 0), 0);

  // Extract all active categories from inventory and invoices
  const standardCategories = [
    'Smartphones',
    'Feature Phones',
    'Tablets',
    'Accessories',
    'Repairs & Parts',
    'Audio & Wearables',
    'Other',
  ];
  const itemCategories = inventory.map((i) => i.category).filter(Boolean);
  const invoiceCategories = invoices.flatMap((inv) => (inv.items || []).map((it) => it.category)).filter(Boolean);
  const allCategories = Array.from(new Set([...standardCategories, ...itemCategories, ...invoiceCategories]));

  // Ensure active custom logo & payment QR are preserved in settings (strictly scoped to active shop)
  const customLogo = getStoredCustomLogo();
  const baseDefaults = getDefaultBaseSettingsForCurrentShop();
  const rawSettingsLogo = typeof settings.logoUrl === 'string' ? settings.logoUrl.trim() : '';
  const resolvedLogoUrl =
    rawSettingsLogo && rawSettingsLogo !== '/quick-bill-logo.png'
      ? rawSettingsLogo
      : customLogo || rawSettingsLogo || baseDefaults.logoUrl;
  const resolvedWarrantyPolicy =
    typeof settings.warrantyPolicy === 'string'
      ? settings.warrantyPolicy
      : typeof settings.defaultTerms === 'string'
      ? settings.defaultTerms
      : '';
  const exportSettings: ShopSettings = {
    ...baseDefaults,
    ...settings,
    shopName: (settings.shopName || baseDefaults.shopName || '').trim(),
    address: (settings.address ?? baseDefaults.address ?? '').trim(),
    phone: (settings.phone ?? baseDefaults.phone ?? '').trim(),
    logoUrl: resolvedLogoUrl,
    logoSizePx: typeof settings.logoSizePx === 'number' ? settings.logoSizePx : 48,
    paymentQrUrl: settings.paymentQrUrl || '',
    paymentQrSizePx: typeof settings.paymentQrSizePx === 'number' ? settings.paymentQrSizePx : 64,
    paymentQrLabel: settings.paymentQrLabel || 'Scan To Pay',
    warrantyPolicy: resolvedWarrantyPolicy,
    defaultTerms: resolvedWarrantyPolicy,
    invoiceFooterNote:
      typeof settings.invoiceFooterNote === 'string'
        ? settings.invoiceFooterNote
        : baseDefaults.invoiceFooterNote || '',
  };

  const backupPayload: ShopBackupData & {
    categories: string[];
    shopProfile?: {
      shopName: string;
      address: string;
      phone: string;
      logoUrl: string;
      currency: string;
    };
  } = {
    version: 2,
    appName: 'Quick BILL-2 POS Management System',
    exportedAt: new Date().toISOString(),
    shopProfile: {
      shopName: exportSettings.shopName,
      address: exportSettings.address,
      phone: exportSettings.phone,
      logoUrl: exportSettings.logoUrl || '',
      currency: exportSettings.currency,
    },
    settings: exportSettings,
    categories: allCategories,
    inventory: inventory.map((item) => ({
      ...item,
      imeiList: Array.isArray(item.imeiList) ? item.imeiList : [],
      soldImeiList: Array.isArray(item.soldImeiList) ? item.soldImeiList : [],
    })),
    invoices: invoices.map((inv) => ({
      ...inv,
      items: Array.isArray(inv.items)
        ? inv.items.map((it) => ({
            ...it,
            isService: Boolean(it.isService),
          }))
        : [],
    })),
    expenses: expenses || [],
    balanceTransfers: balanceTransfers || [],
    balancePools: balancePools || DEFAULT_BALANCE_POOLS,
    repairs: repairs || [],
    customerDues: customerDues || [],
    consignments: consignments || [],
    parties: parties || [],
    ...(usedPhones ? { usedPhones } : {}),
    ...(customerAdvances ? { customerAdvances } : {}),
    ...(purchases ? { purchases } : {}),
    ...(customers ? { customers } : {}),
    ...(cashClosings ? { cashClosings } : {}),
    ...(ownerHandoverPurchases ? { ownerHandoverPurchases } : {}),
    ...(ownerHandovers ? { ownerHandovers } : {}),
    ...(cashBankEntries ? { cashBankEntries } : {}),
    ...(bankAccounts ? { bankAccounts } : {}),
    ...(fieldAgents ? { fieldAgents } : {}),
    ...(agentHandovers ? { agentHandovers } : {}),
    ...(godowns ? { godowns } : {}),
    ...(stockTransfers ? { stockTransfers } : {}),
    ...(pdcCheques ? { pdcCheques } : {}),
    ...(saleOrders ? { saleOrders } : {}),
    ...(creditDebitNotes ? { creditDebitNotes } : {}),
    ...(partyPayments ? { partyPayments } : {}),
    stats: {
      totalInventoryItems: inventory.length,
      totalUnitsInStock: totalUnits,
      totalInvoices: invoices.length,
      totalSales,
      totalProfit,
      totalExpenses,
      netProfit: totalProfit - totalExpenses,
    },
  };

  const jsonString = JSON.stringify(backupPayload, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const todayStr = new Date().toISOString().slice(0, 10);
  const fileName = `Quick-Bill-2-backup-${todayStr}.json`;

  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  const fileSizeKB = Math.round((blob.size / 1024) * 10) / 10;
  return { fileName, fileSizeKB };
};

export interface BackupValidationResult {
  isValid: boolean;
  errorMessage?: string;
  backup?: ShopBackupData & { categories?: string[] };
  summary?: {
    inventoryCount: number;
    unitsCount: number;
    invoicesCount: number;
    expensesCount: number;
    transfersCount: number;
    repairsCount?: number;
    duesCount?: number;
    consignmentsCount?: number;
    partiesCount?: number;
    usedPhonesCount?: number;
    advancesCount?: number;
    purchasesCount?: number;
    customersCount?: number;
    cashClosingsCount?: number;
    shopName: string;
    shopAddress?: string;
    shopPhone?: string;
    logoUrl?: string;
    currency: string;
    hasCustomLogo: boolean;
    exportedAt?: string;
  };
}

/**
 * Validates and extracts shop data from an imported JSON string.
 */
export const parseAndValidateBackup = (jsonString: string): BackupValidationResult => {
  if (!jsonString || !jsonString.trim()) {
    return {
      isValid: false,
      errorMessage: 'The uploaded file is empty.',
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(jsonString);
  } catch (err: any) {
    return {
      isValid: false,
      errorMessage: `Invalid JSON format: ${err?.message || 'Unable to parse file.'}`,
    };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return {
      isValid: false,
      errorMessage: 'Invalid backup structure. The JSON root must be an object.',
    };
  }

  // Determine if it's our standard ShopBackupData structure or a raw array
  let rawInventory: any[] = [];
  let rawInvoices: any[] = [];
  let rawSettings: any = undefined;

  if (Array.isArray(parsed.inventory)) {
    rawInventory = parsed.inventory;
  } else if (Array.isArray(parsed) && parsed.length > 0 && ('buyPrice' in parsed[0] || 'stockQuantity' in parsed[0])) {
    // Direct inventory array export
    rawInventory = parsed;
  }

  if (Array.isArray(parsed.invoices)) {
    rawInvoices = parsed.invoices;
  }

  if (parsed.settings && typeof parsed.settings === 'object') {
    rawSettings = parsed.settings;
  }

  const rawExpenses = Array.isArray(parsed.expenses) ? parsed.expenses : [];
  const rawTransfers = Array.isArray(parsed.balanceTransfers) ? parsed.balanceTransfers : [];
  const rawRepairs = Array.isArray(parsed.repairs) ? parsed.repairs : [];
  const rawDues = Array.isArray(parsed.customerDues) ? parsed.customerDues : [];
  const hasConsignmentsKey = Array.isArray(parsed.consignments);
  const rawConsignments = hasConsignmentsKey ? parsed.consignments : [];
  const hasPartiesKey = Array.isArray(parsed.parties);
  const rawParties = hasPartiesKey ? parsed.parties : [];
  const hasHandoverPurchasesKey = Array.isArray(parsed.ownerHandoverPurchases);
  const rawHandoverPurchases = hasHandoverPurchasesKey ? parsed.ownerHandoverPurchases : [];
  const hasHandoversKey = Array.isArray(parsed.ownerHandovers);
  const rawHandovers = hasHandoversKey ? parsed.ownerHandovers : [];
  const hasCashBankEntriesKey = Array.isArray(parsed.cashBankEntries);
  const rawCashBankEntries = hasCashBankEntriesKey ? parsed.cashBankEntries : [];
  const hasBankAccountsKey = Array.isArray(parsed.bankAccounts);
  const rawBankAccounts = hasBankAccountsKey ? parsed.bankAccounts : [];
  const hasFieldAgentsKey = Array.isArray(parsed.fieldAgents);
  const rawFieldAgents = hasFieldAgentsKey ? parsed.fieldAgents : [];
  const hasAgentHandoversKey = Array.isArray(parsed.agentHandovers);
  const rawAgentHandovers = hasAgentHandoversKey ? parsed.agentHandovers : [];
  const hasUsedPhonesKey = Array.isArray(parsed.usedPhones);
  const rawUsedPhones = hasUsedPhonesKey ? parsed.usedPhones : [];
  const hasCustomerAdvancesKey = Array.isArray(parsed.customerAdvances);
  const rawCustomerAdvances = hasCustomerAdvancesKey ? parsed.customerAdvances : [];
  const hasPurchasesKey = Array.isArray(parsed.purchases);
  const rawPurchases = hasPurchasesKey ? parsed.purchases : [];
  const hasCustomersKey = Array.isArray(parsed.customers);
  const rawCustomers = hasCustomersKey ? parsed.customers : [];
  const hasCashClosingsKey = Array.isArray(parsed.cashClosings);
  const rawCashClosings = hasCashClosingsKey ? parsed.cashClosings : [];
  const hasGodownsKey = Array.isArray(parsed.godowns);
  const rawGodowns = hasGodownsKey ? parsed.godowns : [];
  const hasStockTransfersKey = Array.isArray(parsed.stockTransfers);
  const rawStockTransfers = hasStockTransfersKey ? parsed.stockTransfers : [];
  const hasPdcChequesKey = Array.isArray(parsed.pdcCheques);
  const rawPdcCheques = hasPdcChequesKey ? parsed.pdcCheques : [];
  const hasSaleOrdersKey = Array.isArray(parsed.saleOrders);
  const rawSaleOrders = hasSaleOrdersKey ? parsed.saleOrders : [];
  const hasCreditDebitNotesKey = Array.isArray(parsed.creditDebitNotes);
  const rawCreditDebitNotes = hasCreditDebitNotesKey ? parsed.creditDebitNotes : [];
  const hasPartyPaymentsKey = Array.isArray(parsed.partyPayments);
  const rawPartyPayments = hasPartyPaymentsKey ? parsed.partyPayments : [];

  // Check if at least one data entity is present
  const hasInventory = rawInventory.length > 0;
  const hasInvoices = rawInvoices.length > 0;
  const hasSettings = Boolean(
    rawSettings &&
      (rawSettings.shopName || rawSettings.phone || rawSettings.address || rawSettings.logoUrl)
  );
  const hasExpenses = rawExpenses.length > 0;
  const hasTransfers = rawTransfers.length > 0;
  const hasRepairs = rawRepairs.length > 0;
  const hasDues = rawDues.length > 0;
  const hasConsignments = rawConsignments.length > 0;
  const hasParties = rawParties.length > 0;
  const hasUsedPhones = rawUsedPhones.length > 0;
  const hasCustomerAdvances = rawCustomerAdvances.length > 0;
  const hasPurchases = rawPurchases.length > 0;
  const hasCustomers = rawCustomers.length > 0;
  const hasCashClosings = rawCashClosings.length > 0;
  const isAppBackup = Boolean(parsed.appName && parsed.version);

  if (
    !hasInventory &&
    !hasInvoices &&
    !hasSettings &&
    !hasExpenses &&
    !hasTransfers &&
    !hasRepairs &&
    !hasDues &&
    !hasConsignments &&
    !hasParties &&
    !hasUsedPhones &&
    !hasCustomerAdvances &&
    !hasPurchases &&
    !hasCustomers &&
    !hasCashClosings &&
    !isAppBackup
  ) {
    return {
      isValid: false,
      errorMessage:
        'No valid shop data found in the uploaded file. The file must contain inventory, invoices, expenses, transfers, repairs, dues, consignments, or shop settings.',
    };
  }

  // Sanitize inventory items
  const sanitizedInventory: InventoryItem[] = rawInventory.map((item: any, idx: number) => ({
    id: String(item.id || `item-${Date.now()}-${idx}`),
    name: String(item.name || 'Product'),
    category: item.category || 'Smartphones',
    brand: String(item.brand || 'Generic'),
    buyPrice: Number(item.buyPrice) || 0,
    sellPrice: Number(item.sellPrice) || 0,
    stockQuantity: Number(item.stockQuantity) || 0,
    description: sanitizeItemWarranty(item.description),
    barcode: item.barcode ? String(item.barcode) : undefined,
    imeiList: Array.isArray(item.imeiList) ? item.imeiList.map(String) : [],
    soldImeiList: Array.isArray(item.soldImeiList) ? item.soldImeiList : [],
    ...(item.isConsignment !== undefined ? { isConsignment: Boolean(item.isConsignment) } : {}),
    ...(item.consignmentId ? { consignmentId: String(item.consignmentId) } : {}),
    ...(item.consignorName ? { consignorName: String(item.consignorName) } : {}),
    ...(Array.isArray(item.costBatches) ? { costBatches: item.costBatches } : {}),
    ...(Array.isArray(item.adjustmentHistory) ? { adjustmentHistory: item.adjustmentHistory } : {}),
    ...(item.godownStocks && typeof item.godownStocks === 'object' ? { godownStocks: item.godownStocks } : {}),
    ...(item.godownImeis && typeof item.godownImeis === 'object' ? { godownImeis: item.godownImeis } : {}),
    createdAt: item.createdAt || new Date().toISOString(),
    updatedAt: item.updatedAt || new Date().toISOString(),
  }));

  // Sanitize invoices
  const sanitizedInvoices: Invoice[] = rawInvoices.map((inv: any, idx: number) => {
    const total = Number(inv.total) || 0;
    const paymentStatus = inv.paymentStatus || 'Paid';
    // Correctly handle paidAmount including 0 for Due invoices
    const paidAmount =
      typeof inv.paidAmount === 'number'
        ? inv.paidAmount
        : paymentStatus === 'Due'
        ? 0
        : total;

    return {
      id: String(inv.id || `INV-RESTORED-${idx + 1}`),
      customerName: String(inv.customerName || 'Customer'),
      customerPhone: String(inv.customerPhone || ''),
      date: inv.date || new Date().toISOString(),
      items: Array.isArray(inv.items)
        ? inv.items.map((it: any) => ({
            productId: String(it.productId || ''),
            productName: String(it.productName || 'Product'),
            category: String(it.category || 'Mobile'),
            brand: it.brand ? String(it.brand) : undefined,
            description: it.description ? String(it.description) : undefined,
            buyPrice: Number(it.buyPrice) || 0,
            sellPrice: Number(it.sellPrice) || 0,
            quantity: Number(it.quantity) || 1,
            imeis: Array.isArray(it.imeis) ? it.imeis.map(String) : [],
            warranty: sanitizeItemWarranty(it.warranty),
            lineTotal: Number(it.lineTotal) || 0,
            profit: Number(it.profit) || 0,
            isService: Boolean(it.isService),
            ...(it.isConsignment !== undefined ? { isConsignment: Boolean(it.isConsignment) } : {}),
            ...(it.consignmentId ? { consignmentId: String(it.consignmentId) } : {}),
            ...(it.consignorName ? { consignorName: String(it.consignorName) } : {}),
            ...(it.stockSourceLocation ? { stockSourceLocation: String(it.stockSourceLocation) } : {}),
            ...(it.stockSourceName ? { stockSourceName: String(it.stockSourceName) } : {}),
          }))
        : [],
      subtotal: Number(inv.subtotal) || 0,
      discount: Number(inv.discount) || 0,
      tax: Number(inv.tax) || 0,
      total,
      totalProfit: typeof inv.totalProfit === 'number' ? inv.totalProfit : 0,
      paymentMethod: inv.paymentMethod || 'Cash',
      paymentStatus,
      paidAmount,
      termsAndConditions: String(inv.termsAndConditions || ''),
      notes: inv.notes ? String(inv.notes) : undefined,
      ...(inv.agentId ? { agentId: String(inv.agentId) } : {}),
      ...(inv.agentName ? { agentName: String(inv.agentName) } : {}),
      ...(typeof inv.agentCommission === 'number' ? { agentCommission: inv.agentCommission } : {}),
      ...(inv.vatPricingMode ? { vatPricingMode: inv.vatPricingMode } : {}),
      ...(typeof inv.vatRatePercent === 'number' ? { vatRatePercent: inv.vatRatePercent } : {}),
      ...(typeof inv.advanceUsed === 'number' ? { advanceUsed: inv.advanceUsed } : {}),
      ...(Array.isArray(inv.paymentHistory) ? { paymentHistory: inv.paymentHistory } : {}),
      ...(inv.invoiceStatus ? { invoiceStatus: inv.invoiceStatus } : {}),
      ...(typeof inv.originalTotal === 'number' ? { originalTotal: inv.originalTotal } : {}),
      ...(typeof inv.originalPaidAmount === 'number' ? { originalPaidAmount: inv.originalPaidAmount } : {}),
      ...(Array.isArray(inv.returnedItems) ? { returnedItems: inv.returnedItems } : {}),
      ...(typeof inv.refundAmount === 'number' ? { refundAmount: inv.refundAmount } : {}),
      ...(typeof inv.financialRefundAmount === 'number' ? { financialRefundAmount: inv.financialRefundAmount } : {}),
      ...(inv.refundMethod ? { refundMethod: inv.refundMethod } : {}),
      ...(inv.refundBankAccountId ? { refundBankAccountId: String(inv.refundBankAccountId) } : {}),
      ...(inv.refundDate ? { refundDate: String(inv.refundDate) } : {}),
      ...(inv.returnedAt ? { returnedAt: String(inv.returnedAt) } : {}),
      ...(inv.returnReason ? { returnReason: String(inv.returnReason) } : {}),
      ...(inv.bankAccountId ? { bankAccountId: String(inv.bankAccountId) } : {}),
      ...(inv.bankName ? { bankName: String(inv.bankName) } : {}),
      ...(inv.settlementStatus ? { settlementStatus: inv.settlementStatus } : {}),
      ...(inv.settledDate ? { settledDate: String(inv.settledDate) } : {}),
      ...(inv.settledBankAccountId ? { settledBankAccountId: String(inv.settledBankAccountId) } : {}),
      ...(inv.settledBankName ? { settledBankName: String(inv.settledBankName) } : {}),
      ...(typeof inv.settlementFee === 'number' ? { settlementFee: inv.settlementFee } : {}),
      ...(inv.settlementExpenseId ? { settlementExpenseId: String(inv.settlementExpenseId) } : {}),
      ...(inv.settlementRef ? { settlementRef: String(inv.settlementRef) } : {}),
      ...(typeof inv.cardFeePercent === 'number' ? { cardFeePercent: inv.cardFeePercent } : {}),
      ...(typeof inv.cardFeeAmount === 'number' ? { cardFeeAmount: inv.cardFeeAmount } : {}),
      ...(inv.cardSettlementDate ? { cardSettlementDate: String(inv.cardSettlementDate) } : {}),
      ...(inv.deviceId ? { deviceId: String(inv.deviceId) } : {}),
      ...(inv.createdAt ? { createdAt: String(inv.createdAt) } : {}),
      ...(inv.updatedAt ? { updatedAt: String(inv.updatedAt) } : {}),
    };
  });

  // Sanitize expenses
  const sanitizedExpenses: ShopExpense[] = rawExpenses.map((exp: any, idx: number) => ({
    id: String(exp.id || `exp-${Date.now()}-${idx}`),
    title: String(exp.title || 'Expense'),
    category: String(exp.category || 'General') as ShopExpense['category'],
    amount: Number(exp.amount) || 0,
    date: exp.date || new Date().toISOString(),
    ...(exp.paymentMethod ? { paymentMethod: exp.paymentMethod } : {}),
    ...(exp.bankAccountId ? { bankAccountId: String(exp.bankAccountId) } : {}),
    ...(exp.bankName ? { bankName: String(exp.bankName) } : {}),
    notes: exp.notes ? String(exp.notes) : undefined,
    createdAt: exp.createdAt || new Date().toISOString(),
  }));

  // Sanitize balance transfers
  const sanitizedBalanceTransfers: BalanceTransferRecord[] = rawTransfers.map((rec: any, idx: number) => ({
    id: String(rec.id || `bt-${Date.now()}-${idx}`),
    type: rec.type || 'Local Recharge',
    amountBhd: Number(rec.amountBhd) || 0,
    profit: Number(rec.profit) || 0,
    costBhd: typeof rec.costBhd === 'number' ? rec.costBhd : Math.max(0, Number(rec.amountBhd || 0) - Number(rec.profit || 0)),
    amountBdt: rec.amountBdt ? Number(rec.amountBdt) : undefined,
    ratePer1000Bdt: rec.ratePer1000Bdt ? Number(rec.ratePer1000Bdt) : undefined,
    costRatePer1000Bdt: rec.costRatePer1000Bdt ? Number(rec.costRatePer1000Bdt) : undefined,
    sellingRatePer1000Bdt: rec.sellingRatePer1000Bdt ? Number(rec.sellingRatePer1000Bdt) : undefined,
    customerChargeBhd: rec.customerChargeBhd ? Number(rec.customerChargeBhd) : undefined,
    customerName: String(rec.customerName || ''),
    customerPhone: String(rec.customerPhone || ''),
    receiverNumber: rec.receiverNumber ? String(rec.receiverNumber) : undefined,
    operator: rec.operator ? String(rec.operator) : undefined,
    paymentStatus: rec.paymentStatus || 'Paid',
    paidAmount: typeof rec.paidAmount === 'number' ? rec.paidAmount : (rec.paymentStatus === 'Due' ? 0 : Number(rec.amountBhd) || 0),
    dueAmount: typeof rec.dueAmount === 'number' ? rec.dueAmount : 0,
    status: rec.status || 'Completed',
    date: rec.date || new Date().toISOString(),
    notes: rec.notes ? String(rec.notes) : undefined,
    createdAt: rec.createdAt || new Date().toISOString(),
    senderName: rec.senderName ? String(rec.senderName) : undefined,
    senderPhone: rec.senderPhone ? String(rec.senderPhone) : undefined,
    paymentMethod: rec.paymentMethod || 'Cash',
    exchangeRate: typeof rec.exchangeRate === 'number' ? rec.exchangeRate : undefined,
    ...(Array.isArray(rec.paymentHistory) ? { paymentHistory: rec.paymentHistory } : {}),
    ...(rec.bankAccountId ? { bankAccountId: String(rec.bankAccountId) } : {}),
    ...(rec.bankName ? { bankName: String(rec.bankName) } : {}),
    ...(rec.settlementStatus ? { settlementStatus: rec.settlementStatus } : {}),
    ...(rec.settledDate ? { settledDate: String(rec.settledDate) } : {}),
    ...(rec.settledBankAccountId ? { settledBankAccountId: String(rec.settledBankAccountId) } : {}),
    ...(rec.settledBankName ? { settledBankName: String(rec.settledBankName) } : {}),
    ...(typeof rec.settlementFee === 'number' ? { settlementFee: rec.settlementFee } : {}),
    ...(rec.settlementExpenseId ? { settlementExpenseId: String(rec.settlementExpenseId) } : {}),
    ...(rec.settlementRef ? { settlementRef: String(rec.settlementRef) } : {}),
    ...(rec.updatedAt ? { updatedAt: String(rec.updatedAt) } : {}),
  }));

  const sanitizedRepairs: RepairJob[] = rawRepairs.map((r: any, idx: number) => ({
    id: String(r.id || `REP-${Date.now()}-${idx}`),
    customerName: String(r.customerName || 'Customer'),
    customerPhone: String(r.customerPhone || ''),
    deviceModel: String(r.deviceModel || 'Mobile Device'),
    imeiOrSerial: r.imeiOrSerial ? String(r.imeiOrSerial) : undefined,
    problemDescription: String(r.problemDescription || 'Repair Service'),
    securityLockNote: r.securityLockNote ? String(r.securityLockNote) : undefined,
    faultCategory: r.faultCategory ? String(r.faultCategory) : undefined,
    estimatedCost: Number(r.estimatedCost) || 0,
    partsCost: typeof r.partsCost === 'number' ? r.partsCost : (Number(r.actualCost) || 0),
    serviceCharge: typeof r.serviceCharge === 'number'
      ? r.serviceCharge
      : Math.max(0, +((Number(r.estimatedCost) || 0) - (Number(r.partsCost ?? r.actualCost) || 0)).toFixed(3)),
    actualCost: Number(r.partsCost ?? r.actualCost) || 0,
    advancePaid: Number(r.advancePaid) || 0,
    dueAmount: Number(r.dueAmount) || 0,
    paymentMethod: r.paymentMethod ? String(r.paymentMethod) as RepairJob['paymentMethod'] : undefined,
    ...(Array.isArray(r.paymentHistory) ? { paymentHistory: r.paymentHistory } : {}),
    ...(r.bankAccountId ? { bankAccountId: String(r.bankAccountId) } : {}),
    ...(r.bankName ? { bankName: String(r.bankName) } : {}),
    ...(r.settlementStatus ? { settlementStatus: r.settlementStatus } : {}),
    ...(r.settledDate ? { settledDate: String(r.settledDate) } : {}),
    ...(r.settledBankAccountId ? { settledBankAccountId: String(r.settledBankAccountId) } : {}),
    ...(r.settledBankName ? { settledBankName: String(r.settledBankName) } : {}),
    ...(typeof r.settlementFee === 'number' ? { settlementFee: r.settlementFee } : {}),
    ...(r.settlementExpenseId ? { settlementExpenseId: String(r.settlementExpenseId) } : {}),
    ...(r.settlementRef ? { settlementRef: String(r.settlementRef) } : {}),
    status: r.status || 'Received',
    technicianName: r.technicianName ? String(r.technicianName) : undefined,
    receivedDate: r.receivedDate || new Date().toISOString(),
    deliveryDate: r.deliveryDate ? String(r.deliveryDate) : undefined,
    completedAt: r.completedAt ? String(r.completedAt) : undefined,
    invoiceId: r.invoiceId ? String(r.invoiceId) : undefined,
    notes: r.notes ? String(r.notes) : undefined,
    createdAt: r.createdAt || new Date().toISOString(),
    updatedAt: r.updatedAt || new Date().toISOString(),
  }));

  const sanitizedCustomerDues: CustomerDueRecord[] = rawDues.map((d: any, idx: number) => ({
    id: String(d.id || `DUE-${Date.now()}-${idx}`),
    customerName: String(d.customerName || 'Customer'),
    customerPhone: String(d.customerPhone || ''),
    sourceType: d.sourceType || 'manual',
    sourceReferenceId: d.sourceReferenceId ? String(d.sourceReferenceId) : undefined,
    description: String(d.description || 'Customer Due'),
    totalAmount: Number(d.totalAmount) || 0,
    paidAmount: Number(d.paidAmount) || 0,
    dueAmount: Number(d.dueAmount) || 0,
    date: d.date || new Date().toISOString(),
    status: d.status || 'Unpaid',
    payments: Array.isArray(d.payments) ? d.payments : undefined,
    ...(d.bankAccountId ? { bankAccountId: String(d.bankAccountId) } : {}),
    ...(d.bankName ? { bankName: String(d.bankName) } : {}),
    ...(d.settlementStatus ? { settlementStatus: d.settlementStatus } : {}),
    ...(d.settledDate ? { settledDate: String(d.settledDate) } : {}),
    ...(d.settledBankAccountId ? { settledBankAccountId: String(d.settledBankAccountId) } : {}),
    ...(d.settledBankName ? { settledBankName: String(d.settledBankName) } : {}),
    ...(typeof d.settlementFee === 'number' ? { settlementFee: d.settlementFee } : {}),
    ...(d.settlementExpenseId ? { settlementExpenseId: String(d.settlementExpenseId) } : {}),
    ...(d.settlementRef ? { settlementRef: String(d.settlementRef) } : {}),
    createdAt: d.createdAt || new Date().toISOString(),
    updatedAt: d.updatedAt || new Date().toISOString(),
  }));

  // Sanitize balance pools
  const sanitizedBalancePools: BalanceTransferPools =
    parsed.balancePools && typeof parsed.balancePools.localRechargeBalance === 'number'
      ? {
          ...DEFAULT_BALANCE_POOLS,
          ...parsed.balancePools,
          bdCostRate: typeof parsed.balancePools.bdCostRate === 'number' ? parsed.balancePools.bdCostRate : 3.05,
          bdSellingRate: typeof parsed.balancePools.bdSellingRate === 'number' ? parsed.balancePools.bdSellingRate : 3.2,
          bdExchangeRate: typeof parsed.balancePools.bdExchangeRate === 'number' ? parsed.balancePools.bdExchangeRate : 3.2,
        }
      : DEFAULT_BALANCE_POOLS;

  // Sanitize settings, retaining complete shop branding (logo, name, address, phone, CR/VAT, warranty policy)
  const restoreBaseDefaults = getDefaultBaseSettingsForCurrentShop();
  const rawRestoredLogo =
    rawSettings && typeof rawSettings.logoUrl === 'string'
      ? rawSettings.logoUrl.trim()
      : parsed.shopProfile && typeof parsed.shopProfile.logoUrl === 'string'
      ? parsed.shopProfile.logoUrl.trim()
      : '';
  const restoredWarrantyPolicy =
    rawSettings && typeof rawSettings.warrantyPolicy === 'string'
      ? rawSettings.warrantyPolicy
      : rawSettings && typeof rawSettings.defaultTerms === 'string'
      ? rawSettings.defaultTerms
      : restoreBaseDefaults.warrantyPolicy;
  const finalSettings: ShopSettings = rawSettings
    ? {
        ...restoreBaseDefaults,
        ...rawSettings,
        shopName:
          typeof rawSettings.shopName === 'string' && rawSettings.shopName.trim()
            ? rawSettings.shopName.trim()
            : typeof parsed.shopProfile?.shopName === 'string' && parsed.shopProfile.shopName.trim()
            ? parsed.shopProfile.shopName.trim()
            : restoreBaseDefaults.shopName,
        address:
          typeof rawSettings.address === 'string'
            ? rawSettings.address
            : typeof parsed.shopProfile?.address === 'string'
            ? parsed.shopProfile.address
            : restoreBaseDefaults.address,
        phone:
          typeof rawSettings.phone === 'string'
            ? rawSettings.phone
            : typeof parsed.shopProfile?.phone === 'string'
            ? parsed.shopProfile.phone
            : restoreBaseDefaults.phone,
        logoUrl: rawRestoredLogo || restoreBaseDefaults.logoUrl,
        warrantyPolicy: restoredWarrantyPolicy,
        defaultTerms: restoredWarrantyPolicy,
        crNumber: rawSettings.crNumber ?? restoreBaseDefaults.crNumber,
        invoiceFooterNote:
          typeof rawSettings.invoiceFooterNote === 'string'
            ? rawSettings.invoiceFooterNote
            : restoreBaseDefaults.invoiceFooterNote,
      }
    : restoreBaseDefaults;

  const totalUnits = sanitizedInventory.reduce((acc, curr) => acc + (curr.stockQuantity || 0), 0);

  const sanitizedConsignments: ConsignmentItem[] | undefined = hasConsignmentsKey
    ? rawConsignments.map((c: any, idx: number) => ({
        ...c,
        id: String(c.id || `CSG-${Date.now()}-${idx}`),
        voucherNo: String(c.voucherNo || c.id || `CSG-${idx + 1}`),
        date: c.date || new Date().toISOString(),
        consignorName: String(c.consignorName || 'Supplier'),
        consignorPhone: String(c.consignorPhone || ''),
        category: c.category || 'Smartphones',
        brand: String(c.brand || 'Generic'),
        model: String(c.model || 'Consignment Item'),
        quantity: typeof c.quantity === 'number' && c.quantity > 0 ? Math.floor(c.quantity) : 1,
        imei1: String(c.imei1 || ''),
        condition: c.condition || 'Brand New',
        securityLockStatus: c.securityLockStatus || 'N/A',
        agreedPayoutPrice: Number(c.agreedPayoutPrice) || 0,
        targetSellingPrice: Number(c.targetSellingPrice) || 0,
        commissionType: c.commissionType || 'markup',
        commissionValue: Number(c.commissionValue) || 0,
        advancePaidToConsignor: Number(c.advancePaidToConsignor) || 0,
        status: c.status || 'in_stock',
        createdAt: c.createdAt || new Date().toISOString(),
      }))
    : undefined;

  const sanitizedParties: PartySupplierRecord[] | undefined = hasPartiesKey
    ? rawParties.map((p: any, idx: number) => ({
        ...p,
        id: String(p.id || `SUP-${Date.now()}-${idx}`),
        name: String(p.name || 'Supplier'),
        phone: String(p.phone || ''),
        createdAt: p.createdAt || new Date().toISOString(),
      }))
    : undefined;

  const sanitizedHandoverPurchases: OwnerHandoverPurchase[] | undefined = hasHandoverPurchasesKey
    ? rawHandoverPurchases.map((p: any, idx: number) => ({
        id: String(p.id || `OHP-${Date.now()}-${idx}`),
        supplierName: String(p.supplierName || 'Supplier'),
        amount: Number(p.amount) || 0,
        date: String(p.date || new Date().toISOString().slice(0, 10)),
        ...(p.paymentSource === 'cash' || p.paymentSource === 'bank' ? { paymentSource: p.paymentSource } : {}),
        ...(p.note ? { note: String(p.note) } : {}),
        createdAt: p.createdAt || new Date().toISOString(),
        ...(p.updatedAt ? { updatedAt: p.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedHandovers: OwnerHandoverRecord[] | undefined = hasHandoversKey
    ? rawHandovers.map((h: any, idx: number) => ({
        id: String(h.id || `OHO-${Date.now()}-${idx}`),
        fromDate: String(h.fromDate || ''),
        toDate: String(h.toDate || ''),
        handoverDate: String(h.handoverDate || new Date().toISOString().slice(0, 10)),
        totalSale: Number(h.totalSale) || 0,
        totalProfit: Number(h.totalProfit) || 0,
        handoverPurchasesTotal: Number(h.handoverPurchasesTotal) || 0,
        netHandoverAmount: Number(h.netHandoverAmount) || 0,
        ...(typeof h.cashSale === 'number' ? { cashSale: h.cashSale } : {}),
        ...(typeof h.bankSale === 'number' ? { bankSale: h.bankSale } : {}),
        ...(typeof h.benefitPaySale === 'number' ? { benefitPaySale: h.benefitPaySale } : {}),
        ...(typeof h.cardSale === 'number' ? { cardSale: h.cardSale } : {}),
        ...(typeof h.bankTransferSale === 'number' ? { bankTransferSale: h.bankTransferSale } : {}),
        ...(typeof h.cashPurchasesTotal === 'number' ? { cashPurchasesTotal: h.cashPurchasesTotal } : {}),
        ...(typeof h.bankPurchasesTotal === 'number' ? { bankPurchasesTotal: h.bankPurchasesTotal } : {}),
        ...(typeof h.cashToBankTransfer === 'number' ? { cashToBankTransfer: h.cashToBankTransfer } : {}),
        ...(typeof h.netCashHandover === 'number' ? { netCashHandover: h.netCashHandover } : {}),
        ...(typeof h.netBankHandover === 'number' ? { netBankHandover: h.netBankHandover } : {}),
        purchaseCount: Number(h.purchaseCount) || 0,
        invoiceCount: Number(h.invoiceCount) || 0,
        ...(typeof h.transferCount === 'number' ? { transferCount: h.transferCount } : {}),
        ...(Array.isArray(h.purchaseIds) ? { purchaseIds: h.purchaseIds.map(String) } : {}),
        ...(h.ownerName ? { ownerName: String(h.ownerName) } : {}),
        ...(h.note ? { note: String(h.note) } : {}),
        createdAt: h.createdAt || new Date().toISOString(),
      }))
    : undefined;

  const validCbTypes = ['cash_to_bank', 'bank_to_cash', 'bank_to_bank', 'cash_in', 'cash_out', 'bank_in', 'bank_out'];
  const sanitizedCashBankEntries: CashBankEntry[] | undefined = hasCashBankEntriesKey
    ? rawCashBankEntries.map((cb: any, idx: number) => ({
        id: String(cb.id || `CB-${Date.now()}-${idx}`),
        date: String(cb.date || new Date().toISOString().slice(0, 10)),
        entryType: validCbTypes.includes(cb.entryType) ? cb.entryType : 'cash_in',
        amount: Math.max(0, Number(cb.amount) || 0),
        ...(cb.bankChannel ? { bankChannel: String(cb.bankChannel) as any } : {}),
        ...(cb.bankAccountId ? { bankAccountId: String(cb.bankAccountId) } : {}),
        ...(cb.bankName ? { bankName: String(cb.bankName) } : {}),
        ...(cb.toBankAccountId ? { toBankAccountId: String(cb.toBankAccountId) } : {}),
        ...(cb.toBankName ? { toBankName: String(cb.toBankName) } : {}),
        ...(cb.referenceNo ? { referenceNo: String(cb.referenceNo) } : {}),
        ...(cb.note ? { note: String(cb.note) } : {}),
        createdAt: cb.createdAt || new Date().toISOString(),
        ...(cb.updatedAt ? { updatedAt: cb.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedBankAccounts: BankAccount[] | undefined = hasBankAccountsKey
    ? rawBankAccounts.map((b: any, idx: number) => ({
        id: String(b.id || `BNK-${Date.now()}-${idx}`),
        bankName: String(b.bankName || 'Bank'),
        accountName: String(b.accountName || b.bankName || 'Account'),
        ...(b.accountNumber ? { accountNumber: String(b.accountNumber) } : {}),
        ...(b.iban ? { iban: String(b.iban) } : {}),
        ...(b.channelTag ? { channelTag: b.channelTag } : {}),
        openingBalance: Number(b.openingBalance) || 0,
        isDefault: Boolean(b.isDefault),
        status: b.status === 'inactive' ? 'inactive' : 'active',
        ...(b.notes ? { notes: String(b.notes) } : {}),
        createdAt: b.createdAt || new Date().toISOString(),
        ...(b.updatedAt ? { updatedAt: b.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedFieldAgents: FieldAgent[] | undefined = hasFieldAgentsKey
    ? rawFieldAgents.map((a: any, idx: number) => ({
        id: String(a.id || `AGT-${Date.now()}-${idx}`),
        name: String(a.name || 'Sales Agent'),
        ...(a.phone ? { phone: String(a.phone) } : {}),
        ...(a.email ? { email: String(a.email) } : {}),
        ...(a.cprOrId ? { cprOrId: String(a.cprOrId) } : {}),
        ...(a.roleTitle ? { roleTitle: String(a.roleTitle) } : {}),
        ...(a.areaOrRoute ? { areaOrRoute: String(a.areaOrRoute) } : {}),
        salaryEnabled: Boolean(a.salaryEnabled),
        baseSalary: Math.max(0, Number(a.baseSalary) || 0),
        commissionEnabled: Boolean(a.commissionEnabled),
        commissionType:
          a.commissionType === 'percentage' ||
          a.commissionType === 'fixed_per_sale' ||
          a.commissionType === 'profit_percentage' ||
          a.commissionType === 'profit_target'
            ? a.commissionType
            : 'none',
        commissionRate: Math.max(0, Number(a.commissionRate) || 0),
        ...(typeof a.commissionTargetAmount === 'number' && a.commissionTargetAmount >= 0
          ? { commissionTargetAmount: Math.max(0, Number(a.commissionTargetAmount) || 0) }
          : {}),
        status: a.status === 'inactive' ? 'inactive' : 'active',
        joinedDate: String(a.joinedDate || new Date().toISOString().slice(0, 10)),
        ...(a.notes ? { notes: String(a.notes) } : {}),
        createdAt: a.createdAt || new Date().toISOString(),
        ...(a.updatedAt ? { updatedAt: a.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedAgentHandovers: AgentHandoverRecord[] | undefined = hasAgentHandoversKey
    ? rawAgentHandovers.map((h: any, idx: number) => ({
        id: String(h.id || `AHO-${Date.now()}-${idx}`),
        agentId: String(h.agentId || ''),
        agentName: String(h.agentName || 'Agent'),
        date: String(h.date || new Date().toISOString().slice(0, 10)),
        amount: Math.max(0, Number(h.amount) || 0),
        destination: h.destination === 'bank' ? 'bank' : 'cash_drawer',
        ...(h.bankAccountId ? { bankAccountId: String(h.bankAccountId) } : {}),
        ...(h.bankName ? { bankName: String(h.bankName) } : {}),
        ...(h.referenceNo ? { referenceNo: String(h.referenceNo) } : {}),
        ...(h.note ? { note: String(h.note) } : {}),
        ...(h.recordedBy ? { recordedBy: String(h.recordedBy) } : {}),
        createdAt: h.createdAt || new Date().toISOString(),
        ...(h.updatedAt ? { updatedAt: h.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedUsedPhones: UsedPhonePurchase[] | undefined = hasUsedPhonesKey
    ? rawUsedPhones.map((u: any, idx: number) => ({
        id: String(u.id || `UPH-${Date.now()}-${idx}`),
        ...(u.phoneCondition === 'new' || u.phoneCondition === 'used' ? { phoneCondition: u.phoneCondition } : {}),
        ...(u.purchaseSource ? { purchaseSource: String(u.purchaseSource) } : {}),
        ...(u.sealedBox !== undefined ? { sealedBox: Boolean(u.sealedBox) } : {}),
        ...(u.warranty ? { warranty: String(u.warranty) } : {}),
        date: u.date || new Date().toISOString(),
        sellerName: String(u.sellerName || 'Seller'),
        sellerPhone: String(u.sellerPhone || ''),
        sellerNidOrPassport: String(u.sellerNidOrPassport || ''),
        ...(u.sellerAddress ? { sellerAddress: String(u.sellerAddress) } : {}),
        brand: String(u.brand || 'Apple'),
        model: String(u.model || 'Phone'),
        ...(u.color ? { color: String(u.color) } : {}),
        ...(u.storage ? { storage: String(u.storage) } : {}),
        imei1: String(u.imei1 || ''),
        ...(u.imei2 ? { imei2: String(u.imei2) } : {}),
        condition: {
          displayOriginal: u.condition?.displayOriginal ?? true,
          touchWorking: u.condition?.touchWorking ?? true,
          ...(typeof u.condition?.batteryHealthPercent === 'number'
            ? { batteryHealthPercent: u.condition.batteryHealthPercent }
            : {}),
          faceOrFingerprintWorking: u.condition?.faceOrFingerprintWorking ?? true,
          cameraWorking: u.condition?.cameraWorking ?? true,
          icloudOrGoogleSignedOut: u.condition?.icloudOrGoogleSignedOut ?? true,
          boxIncluded: u.condition?.boxIncluded ?? true,
          chargerIncluded: u.condition?.chargerIncluded ?? false,
          originalMemoIncluded: u.condition?.originalMemoIncluded ?? false,
          ...(u.condition?.physicalConditionNotes
            ? { physicalConditionNotes: String(u.condition.physicalConditionNotes) }
            : {}),
        },
        buyPrice: Number(u.buyPrice) || 0,
        ...(typeof u.expectedSellPrice === 'number' ? { expectedSellPrice: u.expectedSellPrice } : {}),
        paymentMethod: u.paymentMethod || 'Cash',
        paymentStatus: u.paymentStatus || 'Paid',
        paidAmount:
          typeof u.paidAmount === 'number'
            ? u.paidAmount
            : u.paymentStatus === 'Due'
            ? 0
            : Number(u.buyPrice) || 0,
        ...(u.bankAccountId ? { bankAccountId: String(u.bankAccountId) } : {}),
        ...(u.bankName ? { bankName: String(u.bankName) } : {}),
        ...(u.notes ? { notes: String(u.notes) } : {}),
        addedToInventory: Boolean(u.addedToInventory),
        ...(u.inventoryProductId ? { inventoryProductId: String(u.inventoryProductId) } : {}),
        ...(u.sellerPhotoOrIdUrl ? { sellerPhotoOrIdUrl: String(u.sellerPhotoOrIdUrl) } : {}),
        createdAt: u.createdAt || new Date().toISOString(),
        ...(u.updatedAt ? { updatedAt: u.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedCustomerAdvances: CustomerAdvanceRecord[] | undefined = hasCustomerAdvancesKey
    ? rawCustomerAdvances.map((a: any, idx: number) => ({
        id: String(a.id || `ADV-${Date.now()}-${idx}`),
        ...(a.customerId ? { customerId: String(a.customerId) } : {}),
        customerName: String(a.customerName || 'Customer'),
        customerPhone: String(a.customerPhone || ''),
        amount: Math.max(0, Number(a.amount) || 0),
        paymentMethod: a.paymentMethod || 'Cash',
        ...(a.bankAccountId ? { bankAccountId: String(a.bankAccountId) } : {}),
        ...(a.bankName ? { bankName: String(a.bankName) } : {}),
        ...(a.settlementStatus ? { settlementStatus: a.settlementStatus } : {}),
        ...(a.settledDate ? { settledDate: String(a.settledDate) } : {}),
        ...(a.settledBankAccountId ? { settledBankAccountId: String(a.settledBankAccountId) } : {}),
        ...(a.settledBankName ? { settledBankName: String(a.settledBankName) } : {}),
        ...(typeof a.settlementFee === 'number' ? { settlementFee: a.settlementFee } : {}),
        ...(a.settlementExpenseId ? { settlementExpenseId: String(a.settlementExpenseId) } : {}),
        ...(a.settlementRef ? { settlementRef: String(a.settlementRef) } : {}),
        date: a.date || new Date().toISOString(),
        ...(a.notes ? { notes: String(a.notes) } : {}),
        ...(a.receiptNo ? { receiptNo: String(a.receiptNo) } : {}),
        createdAt: a.createdAt || new Date().toISOString(),
        ...(a.updatedAt ? { updatedAt: String(a.updatedAt) } : {}),
      }))
    : undefined;

  const sanitizedPurchases: PurchaseRecord[] | undefined = hasPurchasesKey
    ? rawPurchases.map((p: any, idx: number) => ({
        ...p,
        id: String(p.id || `PUR-${Date.now()}-${idx}`),
        supplierName: String(p.supplierName || 'General Supplier'),
        date: p.date || new Date().toISOString(),
        items: Array.isArray(p.items) ? p.items : [],
        subtotal: Number(p.subtotal) || 0,
        extraCost: Number(p.extraCost) || 0,
        totalAmount: Number(p.totalAmount) || 0,
        paymentStatus: p.paymentStatus || 'Paid',
        paidAmount: Number(p.paidAmount) || 0,
        dueAmount: Number(p.dueAmount) || 0,
        paymentMethod: p.paymentMethod || 'Cash',
        createdAt: p.createdAt || new Date().toISOString(),
      }))
    : undefined;

  const sanitizedCustomers: CustomerRecord[] | undefined = hasCustomersKey
    ? rawCustomers.map((c: any, idx: number) => ({
        ...c,
        id: String(c.id || `CUST-${Date.now()}-${idx}`),
        name: String(c.name || 'Customer'),
        phone: String(c.phone || ''),
        createdAt: c.createdAt || new Date().toISOString(),
      }))
    : undefined;

  const sanitizedCashClosings: DailyCashClosing[] | undefined = hasCashClosingsKey
    ? rawCashClosings.map((cc: any, idx: number) => ({
        ...cc,
        id: String(cc.id || `CC-${Date.now()}-${idx}`),
        date: String(cc.date || new Date().toISOString().slice(0, 10)),
        openingBalance: Number(cc.openingBalance) || 0,
        expectedCash: Number(cc.expectedCash) || 0,
        actualCashCounted: Number(cc.actualCashCounted) || 0,
        difference: Number(cc.difference) || 0,
        closedAt: cc.closedAt || new Date().toISOString(),
      }))
    : undefined;

  const sanitizedGodowns: Godown[] | undefined = hasGodownsKey
    ? rawGodowns.map((g: any, idx: number) => ({
        id: String(g.id || `GDW-${Date.now()}-${idx}`),
        name: String(g.name || 'Godown'),
        ...(g.code ? { code: String(g.code) } : {}),
        ...(g.location ? { location: String(g.location) } : {}),
        ...(g.managerName ? { managerName: String(g.managerName) } : {}),
        ...(g.phone ? { phone: String(g.phone) } : {}),
        status: g.status === 'inactive' ? 'inactive' : 'active',
        ...(g.isDefault !== undefined ? { isDefault: Boolean(g.isDefault) } : {}),
        ...(g.notes ? { notes: String(g.notes) } : {}),
        createdAt: g.createdAt || new Date().toISOString(),
        ...(g.updatedAt ? { updatedAt: g.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedStockTransfers: StockTransferRecord[] | undefined = hasStockTransfersKey
    ? rawStockTransfers.map((t: any, idx: number) => ({
        id: String(t.id || `TRF-${Date.now()}-${idx}`),
        date: String(t.date || new Date().toISOString()),
        productId: String(t.productId || ''),
        productName: String(t.productName || 'Product'),
        ...(t.brand ? { brand: String(t.brand) } : {}),
        ...(t.category ? { category: String(t.category) } : {}),
        fromLocationId: String(t.fromLocationId || 'main'),
        fromLocationName: String(t.fromLocationName || 'Main Showroom'),
        toLocationId: String(t.toLocationId || 'main'),
        toLocationName: String(t.toLocationName || 'Godown'),
        quantity: Math.max(1, Number(t.quantity) || 1),
        ...(Array.isArray(t.imeis) ? { imeis: t.imeis.map(String) } : {}),
        transferType: t.transferType || 'main_to_godown',
        ...(t.referenceId ? { referenceId: String(t.referenceId) } : {}),
        ...(t.transferredBy ? { transferredBy: String(t.transferredBy) } : {}),
        ...(t.notes ? { notes: String(t.notes) } : {}),
        createdAt: t.createdAt || new Date().toISOString(),
        ...(t.updatedAt ? { updatedAt: t.updatedAt } : {}),
      }))
    : undefined;

  const sanitizedPdcCheques: PdcChequeRecord[] | undefined = hasPdcChequesKey
    ? rawPdcCheques.map((c: any, idx: number) => ({
        id: String(c.id || `PDC-${Date.now()}-${idx}`),
        direction: c.direction === 'issued' ? 'issued' : 'received',
        chequeNumber: String(c.chequeNumber || ''),
        bankName: String(c.bankName || 'Bank'),
        partyType: c.partyType === 'supplier' ? 'supplier' : c.partyType === 'other' ? 'other' : 'customer',
        ...(c.partyId ? { partyId: String(c.partyId) } : {}),
        partyName: String(c.partyName || 'Party'),
        ...(c.partyPhone ? { partyPhone: String(c.partyPhone) } : {}),
        amount: Math.max(0, Number(c.amount) || 0),
        issueDate: String(c.issueDate || new Date().toISOString().slice(0, 10)),
        dueDate: String(c.dueDate || new Date().toISOString().slice(0, 10)),
        status:
          c.status === 'cleared' || c.status === 'bounced' || c.status === 'cancelled'
            ? c.status
            : 'pending',
        ...(c.targetBankAccountId ? { targetBankAccountId: String(c.targetBankAccountId) } : {}),
        ...(c.targetBankName ? { targetBankName: String(c.targetBankName) } : {}),
        ...(c.clearedDate ? { clearedDate: String(c.clearedDate) } : {}),
        ...(c.referenceType ? { referenceType: c.referenceType } : {}),
        ...(c.referenceId ? { referenceId: String(c.referenceId) } : {}),
        ...(c.notes ? { notes: String(c.notes) } : {}),
        createdAt: c.createdAt || new Date().toISOString(),
        ...(c.updatedAt ? { updatedAt: c.updatedAt } : {}),
      }))
    : undefined;

  const backupData: ShopBackupData & { categories?: string[] } = {
    version: parsed.version || 2,
    appName: parsed.appName || 'Bul Bul Phone Management System',
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    settings: finalSettings,
    categories: Array.isArray(parsed.categories) ? parsed.categories : undefined,
    inventory: sanitizedInventory,
    invoices: sanitizedInvoices,
    expenses: sanitizedExpenses,
    balanceTransfers: sanitizedBalanceTransfers,
    balancePools: sanitizedBalancePools,
    repairs: sanitizedRepairs,
    customerDues: sanitizedCustomerDues,
    ...(sanitizedConsignments !== undefined ? { consignments: sanitizedConsignments } : {}),
    ...(sanitizedParties !== undefined ? { parties: sanitizedParties } : {}),
    ...(sanitizedPurchases !== undefined ? { purchases: sanitizedPurchases } : {}),
    ...(sanitizedCustomers !== undefined ? { customers: sanitizedCustomers } : {}),
    ...(sanitizedCashClosings !== undefined ? { cashClosings: sanitizedCashClosings } : {}),
    ...(sanitizedHandoverPurchases !== undefined ? { ownerHandoverPurchases: sanitizedHandoverPurchases } : {}),
    ...(sanitizedHandovers !== undefined ? { ownerHandovers: sanitizedHandovers } : {}),
    ...(sanitizedCashBankEntries !== undefined ? { cashBankEntries: sanitizedCashBankEntries } : {}),
    ...(sanitizedBankAccounts !== undefined ? { bankAccounts: sanitizedBankAccounts } : {}),
    ...(sanitizedFieldAgents !== undefined ? { fieldAgents: sanitizedFieldAgents } : {}),
    ...(sanitizedAgentHandovers !== undefined ? { agentHandovers: sanitizedAgentHandovers } : {}),
    ...(sanitizedUsedPhones !== undefined ? { usedPhones: sanitizedUsedPhones } : {}),
    ...(sanitizedCustomerAdvances !== undefined ? { customerAdvances: sanitizedCustomerAdvances } : {}),
    ...(sanitizedGodowns !== undefined ? { godowns: sanitizedGodowns } : {}),
    ...(sanitizedStockTransfers !== undefined ? { stockTransfers: sanitizedStockTransfers } : {}),
    ...(sanitizedPdcCheques !== undefined ? { pdcCheques: sanitizedPdcCheques } : {}),
    ...(hasSaleOrdersKey ? { saleOrders: rawSaleOrders as SaleOrder[] } : {}),
    ...(hasCreditDebitNotesKey ? { creditDebitNotes: rawCreditDebitNotes as CreditDebitNote[] } : {}),
    ...(hasPartyPaymentsKey ? { partyPayments: rawPartyPayments as PartyPaymentRecord[] } : {}),
  };

  return {
    isValid: true,
    backup: backupData,
    summary: {
      inventoryCount: sanitizedInventory.length,
      unitsCount: totalUnits,
      invoicesCount: sanitizedInvoices.length,
      expensesCount: sanitizedExpenses.length,
      transfersCount: sanitizedBalanceTransfers.length,
      repairsCount: sanitizedRepairs.length,
      duesCount: sanitizedCustomerDues.length,
      ...(sanitizedConsignments !== undefined ? { consignmentsCount: sanitizedConsignments.length } : {}),
      ...(sanitizedParties !== undefined ? { partiesCount: sanitizedParties.length } : {}),
      ...(sanitizedUsedPhones !== undefined ? { usedPhonesCount: sanitizedUsedPhones.length } : {}),
      ...(sanitizedCustomerAdvances !== undefined ? { advancesCount: sanitizedCustomerAdvances.length } : {}),
      ...(sanitizedPurchases !== undefined ? { purchasesCount: sanitizedPurchases.length } : {}),
      ...(sanitizedCustomers !== undefined ? { customersCount: sanitizedCustomers.length } : {}),
      ...(sanitizedCashClosings !== undefined ? { cashClosingsCount: sanitizedCashClosings.length } : {}),
      shopName: finalSettings.shopName,
      shopAddress: finalSettings.address || '',
      shopPhone: finalSettings.phone || '',
      logoUrl: finalSettings.logoUrl || '',
      currency: finalSettings.currency,
      hasCustomLogo: Boolean(
        finalSettings.logoUrl &&
          finalSettings.logoUrl !== '/logo.jpg' &&
          finalSettings.logoUrl !== '/quick-bill-logo.png'
      ),
      exportedAt: parsed.exportedAt,
    },
  };
};
