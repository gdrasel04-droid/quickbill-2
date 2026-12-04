export interface InventoryAdjustmentLog {
  id: string;
  date: string; // ISO string
  type:
    | 'price_adjustment'
    | 'weighted_avg_cost'
    | 'new_cost_batch'
    | 'stock_adjustment'
    | 'purchase_restock'
    | 'manual_edit'
    | 'sales_return'
    | 'supplier_return'
    | 'godown_transfer';
  previousBuyPrice: number;
  newBuyPrice: number;
  previousSellPrice: number;
  newSellPrice: number;
  previousStockQty: number;
  newStockQty: number;
  oldBatchQty?: number;
  oldBatchCost?: number;
  newBatchQty?: number;
  newBatchCost?: number;
  reason?: string;
  referenceId?: string;
  adjustedBy?: string;
}

export interface InventoryCostBatch {
  id: string;
  date: string; // ISO string
  buyPrice: number;
  sellPrice?: number;
  initialQty: number;
  remainingQty: number;
  source: 'initial' | 'purchase' | 'adjustment' | 'return';
  referenceId?: string;
  note?: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: 'Smartphones' | 'Feature Phones' | 'Tablets' | 'Accessories' | 'Repairs & Parts' | 'Audio & Wearables' | 'Other';
  brand: string;
  buyPrice: number;
  sellPrice: number;
  stockQuantity: number;
  description: string; // Mandatory description / warranty (e.g. "6 months shop warranty")
  barcode?: string; // Product SKU or Barcode
  imeiList: string[]; // Track individual IMEIs currently in stock
  soldImeiList?: {
    imei: string;
    invoiceId: string;
    soldDate: string;
    sellPrice: number;
    customerPhone?: string;
  }[];
  costBatches?: InventoryCostBatch[]; // FIFO separate cost batches
  adjustmentHistory?: InventoryAdjustmentLog[];
  isConsignment?: boolean;
  consignmentId?: string;
  consignorName?: string;
  godownStocks?: Record<string, number>; // Map of godownId -> remaining qty in that godown
  godownImeis?: Record<string, string[]>; // Map of godownId -> IMEIs stored in that godown (subset of imeiList)
  createdAt: string;
  updatedAt: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  category: string;
  brand?: string;
  description?: string;
  buyPrice: number;
  sellPrice: number;
  quantity: number;
  imeis: string[]; // Specific IMEI(s) sold in this transaction
  warranty: string;
  lineTotal: number;
  profit: number;
  isService?: boolean; // Custom service/repair (cost = 0, 100% profit)
  isConsignment?: boolean;
  consignmentId?: string;
  consignorName?: string;
  stockSourceLocation?: string; // 'main' (Main Showroom) or godownId
  stockSourceName?: string;
}

export type PaymentMethod =
  | 'Cash'
  | 'BenefitPay'
  | 'Card'
  | 'Bank Transfer'
  | 'Online'
  | 'Credit / Due'
  | 'Customer Advance';

export type InvoiceStatus =
  | 'Active'
  | 'Returned'
  | 'Partially Returned'
  | 'Cancelled'
  | 'Refunded';

export interface ReturnedInvoiceItem {
  productId: string;
  productName: string;
  quantity: number;
  imeis?: string[];
  refundAmount: number;
  restocked: boolean;
  returnedAt: string;
  stockSourceLocation?: string;
  stockSourceName?: string;
}

export interface InvoiceReturnCancelRefundPayload {
  invoiceId: string;
  actionType: 'return' | 'cancel' | 'refund';
  restoreStock: boolean;
  refundAmount: number;
  refundMethod: PaymentMethod;
  reason?: string;
  returnedItems: Array<{
    itemIndex: number;
    productId: string;
    productName: string;
    quantity: number;
    imeis: string[];
    refundAmount: number;
    stockSourceLocation?: string;
  }>;
}

export interface WarrantyClaimRecord {
  id: string;
  itemIndex: number;
  productId?: string;
  productName: string;
  imei?: string;
  claimNumber: number; // 1 = 1st replacement/change, 2 = 2nd, etc.
  actionType: 'Replaced' | 'Warranty Exchange' | 'Repaired / Serviced';
  originalSaleDate: string; // ISO date of the original sale invoice
  replacementDate: string; // ISO date when the replacement/service occurred
  replacementImei?: string; // New replacement IMEI/Serial if swapped
  issueRemark: string; // Issue description / staff remark
  warrantyAtSale?: string;
  recordedBy?: string;
  createdAt: string;
}

export interface Invoice {
  id: string; // e.g. INV-2026-1001
  customerName: string;
  customerPhone: string;
  customerVatTrn?: string;
  date: string; // ISO string
  items: SaleItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  totalProfit: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  paidAmount: number;
  termsAndConditions: string; // Customizable terms per invoice
  notes?: string;
  advanceUsed?: number; // Customer advance balance deducted for this bill
  attachedPhotoUrl?: string; // Optional attached photo / receipt image (from Ctrl+V or upload)
  agentId?: string; // Optional Field Sale Agent / Staff ID
  agentName?: string; // Snapshot of Field Sale Agent / Staff Name
  agentCommission?: number; // Snapshot of earned commission in shop currency (optional)
  deviceId?: string; // Persistent device ID for multi-device offline reconciliation
  createdAt?: string; // ISO creation timestamp
  updatedAt?: string; // ISO last-modified timestamp
  invoiceStatus?: InvoiceStatus;
  refundAmount?: number;
  financialRefundAmount?: number;
  refundMethod?: PaymentMethod;
  refundBankAccountId?: string;
  refundDate?: string;
  returnReason?: string;
  returnedAt?: string;
  returnedItems?: ReturnedInvoiceItem[];
  originalTotal?: number;
  originalPaidAmount?: number;
  warrantyClaims?: WarrantyClaimRecord[];
  vatPricingMode?: 'inclusive' | 'exclusive' | 'none';
  vatRatePercent?: number;
  paymentHistory?: DuePaymentLog[];
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
  settlementExpenseId?: string;
  settlementRef?: string;
  cardFeePercent?: number; // Card processing fee % applied at sale time
  cardFeeAmount?: number; // Card processing fee amount deducted from net sale & bank deposit (NOT profit or cost)
  cardSettlementDate?: string; // Optional YYYY-MM-DD bank deposit date (used for Dashboard/Invoices accounting; inv.date stays actual sale date)
}

export type ExpenseCategory =
  | 'Rent'
  | 'Electricity & Utilities'
  | 'Staff Salary'
  | 'Food & Tea'
  | 'Transport'
  | 'Shop Maintenance'
  | 'Internet & Phone'
  | 'Other';

export interface ShopExpense {
  id: string; // e.g. EXP-1726000000
  title: string;
  category: ExpenseCategory;
  amount: number; // In BHD
  date: string; // YYYY-MM-DD or ISO string
  paymentMethod?: PaymentMethod; // Defaults to 'Cash'
  bankAccountId?: string;
  bankName?: string;
  taxableAmount?: number; // Net base before VAT (optional)
  vatRatePercent?: number; // e.g. 10 for standard Bahrain VAT (optional)
  vatAmount?: number; // Recoverable Input VAT paid on bill (optional)
  supplierName?: string; // Vendor/utility name for VAT audit register (optional)
  supplierVatTrn?: string; // 15-digit Supplier VAT TRN (optional)
  receiptRef?: string; // Tax Invoice / Receipt Reference No (optional)
  notes?: string;
  createdAt: string;
}

export type BalanceTransferType = 'local_recharge' | 'bkash' | 'bd_recharge';

export interface BalanceTransferRecord {
  id: string; // e.g. BT-2026-1001
  type: BalanceTransferType;
  date: string; // ISO string

  // Financial amounts in shop currency (BHD):
  amountBhd: number; // Customer charge (Selling Total)
  costBhd: number; // Balance pool deduction (Cost Total)
  profit: number; // Selling Total - Cost Total
  profitBhd?: number; // Compatibility alias
  sendAmountBhd?: number; // Compatibility alias

  // Remittance specific (bKash & BD recharge):
  amountBdt?: number; // e.g. 5000 BDT
  costRatePer1000Bdt?: number; // Cost rate e.g. 3.050 BHD per 1000 BDT (Original purchase rate)
  sellingRatePer1000Bdt?: number; // Selling rate e.g. 3.200 BHD per 1000 BDT (Customer rate)
  ratePer1000Bdt?: number; // Backward compatibility (= selling rate)
  customerChargeBhd?: number; // Amount charged to customer in BHD

  // Customer tracking & Due (Bakir Khata):
  customerName?: string;
  customerPhone?: string;
  receiverNumber?: string;
  operator?: string;
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  paidAmount?: number; // Amount collected so far in BHD
  dueAmount?: number; // Remaining balance due in BHD
  paymentHistory?: DuePaymentLog[];

  // Status for Return / Edit / Refund:
  status: 'Completed' | 'Returned' | 'Cancelled';
  returnReason?: string;
  returnedAt?: string;

  notes?: string;
  createdAt: string;
  updatedAt?: string;
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
  settlementExpenseId?: string;
  settlementRef?: string;
}

export interface BalanceTransferPools {
  localRechargeBalance: number; // e.g. BHD balance
  bdRemittanceBalance: number; // e.g. BHD remittance capital pool
  bdCostRate?: number; // Original cost rate per 1000 BDT (e.g. 3.050 BHD)
  bdSellingRate?: number; // Selling customer rate per 1000 BDT (e.g. 3.200 BHD)
  bdExchangeRate: number; // Backward compatibility active rate (= bdSellingRate)
  updatedAt: string;
}

export type ShopCountry = 'BH' | 'BD';

export interface ShopSettings {
  shopName: string;
  country?: ShopCountry; // 'BH' (Kingdom of Bahrain) | 'BD' (Bangladesh)
  phone: string;
  address: string;
  crNumber?: string; // CR Number (Bahrain) or Trade License No. (Bangladesh)
  tinNumber?: string; // Optional e-TIN / secondary Taxpayer ID (Bangladesh)
  email: string;
  currency: string;
  defaultTerms: string;
  warrantyPolicy?: string;
  logoUrl?: string; // Base64 Data URL or image path
  logoSizePx?: number; // Custom Shop Logo size in px for invoices & thermal receipts (default: 48)
  paymentQrUrl?: string; // Optional custom Payment QR image (Base64 Data URL) shown beside logo
  paymentQrSizePx?: number; // Custom Payment QR size in px for invoices & thermal receipts (default: 64)
  paymentQrLabel?: string; // Caption directly below Payment QR (default: 'Scan To Pay')
  invoiceFooterNote?: string;
  autoDownloadInvoiceOnWhatsApp?: boolean; // Default false (only copies image to clipboard for Ctrl+V attach)
  whatsAppTargetApp?: 'desktop' | 'web'; // Preferred WhatsApp app/web
  whatsappHeader?: string; // Optional custom note placed before the WhatsApp transaction message
  whatsappFooter?: string; // Optional custom note placed after the WhatsApp transaction message
  whatsappCoreTemplate?: string; // Super-Admin-editable core transaction message template
  invoiceStartNumber?: number; // Starting sequential invoice number (default: 1)
  nextInvoiceSeq?: number; // Current sequential invoice pointer
  language?: 'en' | 'bn'; // System display language (en: English, bn: বাংলা)
  enableVat?: boolean; // Enable or disable VAT/Tax across system
  defaultVatRate?: number; // Custom VAT/Tax percentage (Bahrain: 10%, Bangladesh: 15%)
  vatAccountNumber?: string; // Official VAT TRN (15 digits BH) or BIN / Mushak Reg. No. (13 digits BD)
  vatPricingMode?: 'inclusive' | 'exclusive'; // Retail VAT-inclusive vs exclusive
  vatQrFormat?: 'auto' | 'url' | 'text'; // 'auto'/'url' encodes Safari-scannable verify link for iPhone Camera; 'text' encodes offline plain text
  publicVerifyBaseUrl?: string; // Optional public HTTPS URL (e.g. https://your-shop.netlify.app) for Desktop/Offline POS QR links
  desktopThermalLeftMarginMm?: number; // Custom offset in mm for centering desktop thermal receipts (default: 0 for fit-paper)
  thermalFitMode?: 'fit-paper' | 'centered'; // 'fit-paper' (default) fills full 80mm/58mm roll with no side gap; 'centered' uses custom offset
  thermalTextDarkness?: number; // Custom thermal text & border darkness percentage (70-220, default 135)
  thermalLogoDarkness?: number; // Custom thermal shop logo darkness/contrast percentage (50-250, default 130)
  thermalLogoMonochrome?: boolean; // Convert shop logo to crisp monochrome grayscale for thermal print (default true)
  thermalLogoInvert?: boolean; // Invert light/dark on shop logo so dark-background logos print as crisp black-on-white stamps
  thermalQrDarkness?: number; // Custom thermal QR & barcode darkness/contrast percentage (70-250, default 165)
  thermalExtraEndLines?: number; // Extra blank line feeds (0-20) appended at the end of thermal receipts before auto-cut
  a4PrintColorMode?: 'color' | 'bw'; // 'color' (vivid royal blue/green) vs 'bw' (monochrome black & white)
  a4InvoiceTheme?: A4InvoiceTheme; // Selectable A4 invoice visual theme
  openingCashBalance?: number; // Starting Cash Drawer balance
  openingBankBalance?: number; // Starting Bank / BenefitPay balance
  cashBankStartDate?: string; // Optional YYYY-MM-DD cutoff date for live transaction counting
  silentPrintEnabled?: boolean; // Enable Electron silent thermal printing without print dialog popup on PC
  silentPrinterName?: string; // Optional exact Windows/OS receipt printer deviceName for Electron silent print
  barcodePrinterName?: string; // Optional exact Windows/OS barcode label printer deviceName (e.g. ZDesigner ZD220)
  ctrlPPrintFormat?: 'thermal-80' | 'thermal-58' | 'a4'; // Default print format triggered on Ctrl+P / quick print
  ctrlPAutoPrintAndWhatsApp?: boolean; // On PC Ctrl+P: silent print + auto background WhatsApp when customer phone exists
  whatsappBackendUrl?: string; // Optional custom WhatsApp QR backend URL (auto-detected inside Electron PC)
  enableCardFee?: boolean; // Enable POS Card processing fee (%) deduction on Card sales
  cardFeePercent?: number; // Custom Card fee percentage (e.g. 2, 2.35, 2.5)
  updatedAt?: string;
}

export type A4InvoiceTheme =
  | 'classic'
  | 'emerald'
  | 'modern-dark'
  | 'gold-luxury'
  | 'teal-corporate'
  | 'minimal';

export interface ShopBackupData {
  version: number;
  appName: string;
  exportedAt: string;
  settings: ShopSettings;
  inventory: InventoryItem[];
  invoices: Invoice[];
  expenses?: ShopExpense[];
  balanceTransfers?: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  repairs?: RepairJob[];
  customerDues?: CustomerDueRecord[];
  purchases?: PurchaseRecord[];
  usedPhones?: UsedPhonePurchase[];
  consignments?: ConsignmentItem[];
  cashClosings?: DailyCashClosing[];
  customers?: CustomerRecord[];
  parties?: PartySupplierRecord[];
  customerAdvances?: CustomerAdvanceRecord[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  ownerHandovers?: OwnerHandoverRecord[];
  cashBankEntries?: CashBankEntry[];
  bankAccounts?: BankAccount[];
  fieldAgents?: FieldAgent[];
  agentHandovers?: AgentHandoverRecord[];
  godowns?: Godown[];
  stockTransfers?: StockTransferRecord[];
  pdcCheques?: PdcChequeRecord[];
  saleOrders?: SaleOrder[];
  creditDebitNotes?: CreditDebitNote[];
  partyPayments?: PartyPaymentRecord[];
  stats?: {
    totalInventoryItems: number;
    totalUnitsInStock: number;
    totalInvoices: number;
    totalSales: number;
    totalProfit: number;
    totalExpenses?: number;
    netProfit?: number;
  };
}

export type RepairStatus =
  | 'Received'
  | 'Diagnosing'
  | 'Waiting for Parts'
  | 'Ready'
  | 'Delivered'
  | 'Cancelled';

export interface RepairJob {
  id: string; // e.g. REP-2026-1001
  customerName: string;
  customerPhone: string;
  deviceModel: string;
  imeiOrSerial?: string;
  problemDescription: string;
  securityLockNote?: string; // Passcode or pattern note
  faultCategory?: string;
  estimatedCost: number; // Total customer bill in shop currency (BHD)
  partsCost?: number; // Internal spare parts cost (never shown to customer)
  serviceCharge?: number; // Internal service/labor charge breakdown (never shown to customer)
  actualCost?: number; // Legacy alias kept synced with partsCost
  advancePaid: number; // in shop currency (BHD)
  dueAmount: number; // estimatedCost - advancePaid
  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  status: RepairStatus;
  technicianName?: string;
  receivedDate: string;
  deliveryDate?: string;
  completedAt?: string;
  invoiceId?: string; // Linked official Invoice ID once repair is completed & invoiced
  notes?: string;
  paymentHistory?: DuePaymentLog[];
  createdAt: string;
  updatedAt?: string;
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
  settlementExpenseId?: string;
  settlementRef?: string;
}

export interface DuePaymentLog {
  id: string;
  date: string;
  amount: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  notes?: string;
  collectedBy?: string;
  viaPdcId?: string;
  viaPartyPaymentId?: string;
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
  settlementExpenseId?: string;
  settlementRef?: string;
}

export interface CustomerDueRecord {
  id: string; // e.g. DUE-1001
  customerName: string;
  customerPhone: string;
  sourceType: 'invoice' | 'transfer' | 'repair' | 'manual';
  sourceReferenceId?: string; // ID of invoice, transfer, or repair
  description: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  date: string;
  status: 'Unpaid' | 'Partial' | 'Cleared';
  notes?: string;
  payments?: DuePaymentLog[];
  createdAt: string;
  updatedAt?: string;
}

export interface CustomerRecord {
  id: string; // e.g. CUST-1001
  name: string;
  phone: string;
  email?: string;
  address?: string;
  cprOrCr?: string; // Bahrain CPR or Commercial Registration
  vatTrn?: string; // Optional Customer / B2B VAT TRN (15 digits)
  customerType?: 'Retail' | 'Wholesale' | 'VIP' | 'Corporate';
  openingBalance?: number; // Starting due in BHD
  creditLimit?: number; // Maximum allowed due in BHD
  advanceBalance?: number; // Current available advance balance / deposit in BHD
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CustomerAdvanceRecord {
  id: string; // e.g. ADV-2026-1001
  customerId?: string;
  customerName: string;
  customerPhone: string;
  amount: number; // In BHD
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  date: string; // ISO string
  notes?: string;
  receiptNo?: string;
  createdAt: string;
  updatedAt?: string;
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
  settlementExpenseId?: string;
  settlementRef?: string;
}

export interface PartySupplierRecord {
  id: string; // e.g. SUP-1001
  name: string; // Company / Wholesaler / Party Name
  contactPerson?: string;
  phone: string;
  email?: string;
  vatTrn?: string; // Bahrain VAT Account / TRN Number
  crNumber?: string; // Supplier CR Number
  address?: string;
  category?: string; // Dealing Category (e.g. Smartphones, Accessories, Parts)
  paymentTerms?: string; // e.g. Net 30, Due on Receipt, Cash on Delivery
  openingPayable?: number; // Starting payable to party in BHD
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export type AppTab =
  | 'home'
  | 'dashboard'
  | 'pos'
  | 'inventory'
  | 'godowns'
  | 'itemhistory'
  | 'purchases'
  | 'parties'
  | 'tradein'
  | 'consignment'
  | 'barcode'
  | 'warranty'
  | 'repairs'
  | 'duebook'
  | 'transfers'
  | 'cashregister'
  | 'cashandbank'
  | 'handover'
  | 'agents'
  | 'messaging'
  | 'expenses'
  | 'invoices'
  | 'saleorders'
  | 'creditnotes'
  | 'debitnotes'
  | 'paymentin'
  | 'paymentout'
  | 'reports'
  | 'vatreport'
  | 'settings'
  | 'staffroles'
  | 'superadmin';

export interface Godown {
  id: string; // e.g. GDW-2026-1001
  name: string;
  code?: string;
  location?: string;
  managerName?: string;
  phone?: string;
  status: 'active' | 'inactive';
  isDefault?: boolean;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export type StockTransferType =
  | 'purchase_split'
  | 'main_to_godown'
  | 'godown_to_main'
  | 'godown_to_godown'
  | 'manual_adjust';

export interface StockTransferRecord {
  id: string; // e.g. TRF-2026-1001
  date: string; // ISO string
  productId: string;
  productName: string;
  brand?: string;
  category?: string;
  fromLocationId: string; // 'main' | godownId
  fromLocationName: string;
  toLocationId: string; // 'main' | godownId
  toLocationName: string;
  quantity: number;
  imeis?: string[];
  transferType: StockTransferType;
  referenceId?: string;
  transferredBy?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PurchaseItem {
  productId?: string;
  productName: string;
  category: string;
  brand: string;
  buyPrice: number;
  sellPrice: number;
  quantity: number;
  imeis: string[];
  warranty?: string;
  totalCost: number;
  unit?: string;
  description?: string;
  batchNo?: string;
  discount?: number;
  discountType?: '%' | 'amount';
  tax?: number;
  taxAmount?: number;
  barcode?: string;
  locationMode?: 'main' | 'godown' | 'split';
  mainQty?: number;
  godownId?: string;
  godownName?: string;
  godownQty?: number;
}

export interface PurchaseRecord {
  id: string; // e.g. PUR-2026-1001
  supplierName: string;
  supplierPhone?: string;
  supplierVatTrn?: string;
  supplierInvoiceNo?: string;
  date: string; // ISO string
  items: PurchaseItem[];
  subtotal: number;
  extraCost?: number; // shipping/customs/transport
  totalAmount: number;
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  paymentHistory?: DuePaymentLog[];
  notes?: string;
  poNo?: string;
  poDate?: string;
  billNumber?: string;
  paymentTerms?: string;
  dueDate?: string;
  transportName?: string;
  vehicleNumber?: string;
  deliveryLocation?: string;
  deliveryDate?: string;
  terms?: string;
  shipping?: number;
  adjustment?: number;
  discount?: number;
  attachedBillImage?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Used Phone / Trade-In (পুরাতন ফোন এক্সচেঞ্জ ও ক্রয় চুক্তি খাতা)
// -------------------------------------------------------------
export interface UsedPhoneConditionChecklist {
  displayOriginal: boolean;
  touchWorking: boolean;
  batteryHealthPercent?: number; // e.g. 87%
  faceOrFingerprintWorking: boolean;
  cameraWorking: boolean;
  icloudOrGoogleSignedOut: boolean; // Anti-theft mandatory check
  boxIncluded: boolean;
  chargerIncluded: boolean;
  originalMemoIncluded: boolean;
  physicalConditionNotes?: string;
}

export interface UsedPhonePurchase {
  id: string; // e.g. NPH-2026-1001 or UPH-2026-1001
  phoneCondition?: 'new' | 'used'; // Defaults to 'used' for backward compatibility
  purchaseSource?: string; // e.g. 'Sealed Box / Walk-in', 'Dealer / Supplier Lot', 'Telecom Plan'
  sealedBox?: boolean;
  warranty?: string; // Strictly optional user-specified warranty (no auto-warranty)
  date: string; // ISO string
  sellerName: string;
  sellerPhone: string;
  sellerNidOrPassport: string;
  sellerAddress?: string;
  brand: string;
  model: string;
  color?: string;
  storage?: string; // e.g. "128GB", "256GB"
  imei1: string;
  imei2?: string;
  condition: UsedPhoneConditionChecklist;
  buyPrice: number;
  expectedSellPrice?: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  paidAmount: number;
  notes?: string;
  addedToInventory: boolean;
  inventoryProductId?: string;
  sellerPhotoOrIdUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Daily Cash Counter & Closing (দৈনিক ক্যাশ ড্রয়ার ও সমাপনী হিসাব)
// -------------------------------------------------------------
export interface CashDenominationCount {
  note20?: number; // 20 BHD note (or 1000 BDT)
  note10?: number;
  note5?: number;
  note1?: number;
  noteHalf?: number;
  coins?: number;
}

export interface DailyCashClosing {
  id: string; // e.g. DCR-2026-10-12
  date: string; // YYYY-MM-DD
  closedAt: string; // ISO string
  closedBy: string;
  openingCash: number;
  
  // Inflows (নগদ আগমন)
  posSalesCash: number;
  dueCollectedCash: number;
  repairsCash: number;
  transfersCashIn: number;
  customerAdvancesCash?: number;
  agentHandoverCashIn?: number;
  bankToCashIn?: number;
  manualCashIn: number;
  
  // Outflows (নগদ নির্গমন)
  expensesCash: number;
  usedPhoneBuyCash: number;
  purchasesCash: number;
  invoiceCashRefunds?: number;
  consignmentCashOut?: number;
  handoverPurchasesCashOut?: number;
  cashToBankOut?: number;
  manualCashOut: number;
  
  expectedCash: number;
  actualCashCounted: number;
  difference: number; // actual - expected
  status: 'Balanced' | 'Excess' | 'Shortage';
  denominations?: CashDenominationCount;
  notes?: string;
}

// -------------------------------------------------------------
// Consignment Inventory & Party Stock (কনসাইনমেন্ট ও আমানত পণ্য)
// -------------------------------------------------------------
export type ConsignmentStatus = 'in_stock' | 'sold' | 'settled' | 'returned';
export type ConsignmentCommissionType = 'fixed' | 'percentage' | 'markup';

export interface ConsignmentItem {
  id: string; // e.g. CSG-2026-1001
  voucherNo: string; // User-friendly voucher e.g. CSG-1001
  date: string; // Received date ISO string

  // Consignor / Owner Information (পার্টি / মালিকের তথ্য)
  consignorPartyId?: string;
  consignorName: string;
  consignorPhone: string;
  consignorIdNumber?: string; // CPR / NID / QID / Passport
  consignorAddress?: string;

  // Device & Product Details
  category: 'Smartphones' | 'Feature Phones' | 'Tablets' | 'Accessories' | 'Laptops & Watch' | 'Other';
  brand: string;
  model: string; // e.g. iPhone 15 Pro Max 256GB Desert Titanium OR Anker 20W Fast Charger
  quantity?: number; // Quantity for accessories / stock items (default 1)
  imei1: string; // Primary IMEI, Serial Number, or Barcode
  imei2?: string;
  barcode?: string; // Optional SKU or Barcode
  color?: string;
  storage?: string; // e.g. 128GB, 256GB
  batteryHealth?: number; // e.g. 94%
  condition: 'Brand New' | 'Like New (99%)' | 'Used - Good' | 'Fair' | 'Faulty / Parts';
  accessoriesIncluded?: string; // e.g. Box, Charger, Original Cable, Warranty memo
  warrantyNote?: string; // e.g. 6 Months Warranty, Official Warranty, None
  securityLockStatus: 'Checked & Clean' | 'iCloud/Google Removed' | 'N/A';

  // Financial & Commission Terms (মূল্য ও কমিশনের চুক্তি)
  agreedPayoutPrice: number; // The amount owner will get upon sale (e.g. 260.000 BHD)
  targetSellingPrice: number; // Target retail price (e.g. 290.000 BHD)
  commissionType: ConsignmentCommissionType; // 'fixed' | 'percentage' | 'markup'
  commissionValue: number; // Value in BHD or %
  advancePaidToConsignor: number; // Advance paid if any (default 0)
  advancePaymentMethod?: PaymentMethod; // Payment method used for initial advance
  advanceBankAccountId?: string;
  returnDeadline?: string; // e.g. 15 or 30 days deadline to return if unsold

  // Current Status
  status: ConsignmentStatus; // 'in_stock' | 'sold' | 'settled' | 'returned'

  // Sale Details (when sold)
  soldDate?: string;
  soldPrice?: number; // Actual sale price achieved
  soldQuantity?: number; // Total units sold across POS / manual sales
  returnedQuantity?: number; // Total units returned unsold
  soldInvoiceId?: string; // Primary invoice number
  soldInvoiceIds?: string[]; // All linked POS invoice numbers (supports multi-qty partial POS sales)
  soldToCustomerName?: string;
  soldToCustomerPhone?: string;
  shopProfitEarned?: number; // Actual Sale Price - Agreed Payout Price
  netPayableToConsignor?: number; // Agreed Payout Price - Advance Paid

  // Settlement Details (when party is paid)
  settlementDate?: string;
  settledAmount?: number;
  settlementPaymentMethod?: PaymentMethod;
  settlementBankAccountId?: string;
  settlementReceiptNo?: string;
  settlementNotes?: string;

  // Return Details (if returned unsold)
  returnDate?: string;
  returnReason?: string;
  returnNotes?: string;

  // Inventory Integration
  addedToInventory?: boolean;
  inventoryItemId?: string;

  notes?: string;
  photoUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Owner Handover & Isolated Purchase Deductions
// -------------------------------------------------------------
export interface OwnerHandoverPurchase {
  id: string; // e.g. OHP-2026-1001
  supplierName: string; // Supplier / Shop name
  amount: number; // Deducted from Period Total Sale (never from Profit or Main Purchases)
  date: string; // YYYY-MM-DD
  paymentSource?: 'cash' | 'bank'; // Paid from Cash drawer or Bank / BenefitPay (defaults to 'cash')
  bankAccountId?: string;
  bankName?: string;
  note?: string; // Optional note
  createdAt: string;
  updatedAt?: string;
}

export interface OwnerHandoverRecord {
  id: string; // e.g. OHO-2026-1001
  fromDate: string; // YYYY-MM-DD (inclusive)
  toDate: string; // YYYY-MM-DD (inclusive)
  handoverDate: string; // YYYY-MM-DD or ISO timestamp when settlement occurred
  totalSale: number; // Period Total Sale
  totalProfit: number; // Reference Period Profit (untouched by handover purchases)
  handoverPurchasesTotal: number; // Sum of OwnerHandoverPurchase in [fromDate..toDate]
  netHandoverAmount: number; // totalSale - handoverPurchasesTotal
  cashSale?: number;
  bankSale?: number;
  benefitPaySale?: number;
  cardSale?: number;
  bankTransferSale?: number;
  cashPurchasesTotal?: number;
  bankPurchasesTotal?: number;
  cashToBankTransfer?: number; // Optional cash deposited into bank during period
  netCashHandover?: number; // cashSale - cashPurchasesTotal - cashToBankTransfer
  netBankHandover?: number; // bankSale - bankPurchasesTotal + cashToBankTransfer
  bankAccountId?: string;
  bankName?: string;
  purchaseCount: number; // Number of handover purchase entries deducted
  invoiceCount: number; // Number of sales invoices in period
  transferCount?: number; // Number of balance transfer transactions in period
  purchaseIds?: string[]; // IDs of deducted OwnerHandoverPurchase entries
  ownerName?: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Shop Bank Accounts Portfolio (ব্যাংক অ্যাকাউন্ট তালিকা ও ব্যালেন্স)
// -------------------------------------------------------------
export interface BankAccount {
  id: string; // e.g. BNK-2026-1001
  bankName: string; // e.g. NBB, BBK, BisB, Al Salam Bank
  accountName: string; // e.g. Main Business A/C
  accountNumber?: string;
  iban?: string;
  channelTag?: 'Bank Account' | 'BenefitPay' | 'Card Settlement' | 'Multi';
  openingBalance: number;
  isDefault?: boolean;
  status: 'active' | 'inactive';
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Shop Cash Drawer & Bank Account Ledger Entries
// -------------------------------------------------------------
export type CashBankEntryType =
  | 'cash_to_bank'
  | 'bank_to_cash'
  | 'bank_to_bank'
  | 'cash_in'
  | 'cash_out'
  | 'bank_in'
  | 'bank_out';

export interface CashBankEntry {
  id: string; // e.g. CB-2026-1001
  date: string; // YYYY-MM-DD
  entryType: CashBankEntryType;
  amount: number; // Positive amount in shop currency (BHD)
  bankChannel?: 'BenefitPay' | 'Bank Account' | 'Card Settlement';
  bankAccountId?: string; // Source bank (for bank_out/bank_to_cash/bank_to_bank) or target bank (for bank_in/cash_to_bank)
  bankName?: string;
  toBankAccountId?: string; // Target bank for bank_to_bank transfers
  toBankName?: string;
  referenceNo?: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Field Sale Agents & Staff Management (ফিল্ড সেলস এজেন্ট ও স্টাফ)
// -------------------------------------------------------------
export type AgentCommissionType =
  | 'none'
  | 'percentage'
  | 'fixed_per_sale'
  | 'profit_percentage'
  | 'profit_target';

export interface FieldAgent {
  id: string; // e.g. AGT-2026-1001
  name: string;
  phone?: string;
  email?: string;
  cprOrId?: string;
  roleTitle?: string; // e.g. Field Sale Agent, Sales Staff, Promoter
  areaOrRoute?: string; // Assigned area / zone / route
  salaryEnabled?: boolean; // Salary is completely optional
  baseSalary?: number; // Monthly base salary in shop currency (optional)
  commissionEnabled?: boolean; // Commission is completely optional
  commissionType?: AgentCommissionType; // 'none' | 'percentage' | 'fixed_per_sale' | 'profit_percentage' | 'profit_target'
  commissionRate?: number; // % of sale, % of profit, fixed per bill, or BHD reward per completed profit target
  commissionTargetAmount?: number; // Custom profit target threshold in shop currency (e.g. 10 BHD profit)
  status: 'active' | 'inactive';
  joinedDate: string; // YYYY-MM-DD
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Field Sale Agent / Staff Hand Cash Handover Records
// -------------------------------------------------------------
export interface AgentHandoverRecord {
  id: string; // e.g. AHO-2026-1001
  agentId: string;
  agentName: string;
  date: string; // YYYY-MM-DD or ISO string
  amount: number; // Cash handed over to Shop Drawer or Bank
  destination: 'cash_drawer' | 'bank';
  bankAccountId?: string;
  bankName?: string;
  referenceNo?: string;
  note?: string;
  recordedBy?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Post-Dated Cheques (PDC) Register (চেকে পেমেন্ট / পিডিসি রেজিস্টার)
// -------------------------------------------------------------
export type PdcChequeDirection = 'received' | 'issued';
export type PdcChequeStatus = 'pending' | 'cleared' | 'bounced' | 'cancelled';

export interface PdcChequeRecord {
  id: string; // e.g. PDC-2026-1001
  direction: PdcChequeDirection;
  chequeNumber: string;
  bankName: string; // Cheque drawer bank name
  partyType: 'customer' | 'supplier' | 'other';
  partyId?: string;
  partyName: string;
  partyPhone?: string;
  amount: number;
  issueDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD (Maturity / Deposit Date)
  status: PdcChequeStatus;
  targetBankAccountId?: string; // Selected shop bank account for deposit or withdrawal
  targetBankName?: string;
  clearedDate?: string; // YYYY-MM-DD
  referenceType?: 'invoice' | 'customer_due' | 'purchase' | 'manual';
  referenceId?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Sale Orders, Credit Notes, Debit Notes, Payment In & Payment Out
// -------------------------------------------------------------
export type SaleOrderStatus = 'pending' | 'confirmed' | 'converted' | 'cancelled';

export interface SaleOrderItem {
  productId: string;
  productName: string;
  category?: string;
  brand?: string;
  buyPrice: number;
  sellPrice: number;
  quantity: number;
  imeis?: string[];
  warranty?: string;
  lineTotal: number;
  isService?: boolean;
  stockSourceLocation?: string;
  stockSourceName?: string;
  isConsignment?: boolean;
  consignmentId?: string;
  consignorName?: string;
}

export interface SaleOrder {
  id: string; // e.g. SO-2026-1001
  orderNumber: string;
  date: string; // ISO string or YYYY-MM-DD
  expectedDeliveryDate?: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  items: SaleOrderItem[];
  subtotal: number;
  discount: number;
  tax: number;
  vatPricingMode?: 'inclusive' | 'exclusive' | 'none';
  vatRatePercent?: number;
  total: number;
  status: SaleOrderStatus;
  notes?: string;
  convertedInvoiceId?: string;
  convertedAt?: string;
  createdBy?: string;
  deviceId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface CreditDebitNote {
  id: string; // e.g. CN-2026-1001 or DN-2026-1001
  noteNumber: string;
  noteType: 'credit' | 'debit'; // credit = Customer sales/VAT credit, debit = Supplier purchase/VAT debit
  date: string; // ISO string or YYYY-MM-DD
  partyType: 'customer' | 'supplier';
  partyId?: string;
  partyName: string;
  partyPhone?: string;
  referenceType?: 'invoice' | 'purchase' | 'manual';
  referenceId?: string;
  referenceInvoiceId?: string;
  referencePurchaseId?: string;
  referenceBillNo?: string;
  reason: string;
  taxableAmount: number;
  vatRatePercent: number;
  vatAmount: number;
  totalAmount: number;
  settlementMode: 'adjust_due' | 'cash' | 'bank';
  paymentMethod?: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  status: 'active' | 'cancelled';
  notes?: string;
  createdBy?: string;
  deviceId?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface PartyPaymentRecord {
  id: string; // e.g. PIN-2026-1001 or POUT-2026-1001
  voucherNumber: string;
  receiptNumber?: string;
  direction: 'in' | 'out'; // 'in' = Payment In (from Customer/Party), 'out' = Payment Out (to Supplier/Party)
  date: string; // ISO string or YYYY-MM-DD
  partyType: 'customer' | 'supplier';
  partyId?: string;
  partyName: string;
  partyPhone?: string;
  referenceType?: 'invoice' | 'purchase' | 'customer_due' | 'on_account';
  referenceId?: string;
  referenceLabel?: string;
  appliedToTarget?: boolean; // true when applied directly as DuePaymentLog on invoice/purchase/customerDue
  amount: number;
  paymentMethod: PaymentMethod;
  bankAccountId?: string;
  bankName?: string;
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
  settlementExpenseId?: string;
  settlementRef?: string;
  referenceNo?: string;
  notes?: string;
  createdBy?: string;
  deviceId?: string;
  createdAt: string;
  updatedAt?: string;
}

// -------------------------------------------------------------
// Multi-Shop Isolation & Role-Based Access Control (10-Shop ERP)
// -------------------------------------------------------------
export type SystemRoleType = 'super_admin' | 'shop_admin' | 'shop_staff';

export type StaffRolePreset =
  | 'manager'
  | 'cashier'
  | 'salesman'
  | 'technician'
  | 'inventory_clerk'
  | 'accounts'
  | 'custom';

export interface StaffActionPermissions {
  canViewProfitCost: boolean;
  canDeleteRecords: boolean;
  canEditPrices: boolean;
  canManageSettings: boolean;
  canManageBackup: boolean;
}

export interface ShopTenant {
  id: string; // 'bulbul_main' for Shop 1 (preserves existing root data), 'shop-2'..'shop-10'
  slotNumber: number; // 1..10
  shopName: string;
  country?: ShopCountry; // 'BH' (Bahrain) | 'BD' (Bangladesh)
  ownerName?: string;
  ownerEmail: string;
  phone?: string;
  address?: string;
  currency?: string;
  crNumber?: string; // CR Number (Bahrain) or Trade License No. (Bangladesh)
  vatAccountNumber?: string; // VAT TRN (15 digits BH) or BIN / Mushak Reg. No. (13 digits BD)
  tinNumber?: string; // Optional e-TIN (12 digits Bangladesh)
  status: 'active' | 'suspended';
  isDefaultRootShop?: boolean;
  syncMode?: 'live' | 'economy'; // Controlled strictly by Super Admin
  maxStaffLimit?: number | null; // null or undefined = Unlimited; 0..N = Max shop_staff accounts Shop Admin may create
  licenseDays?: number | null; // null or undefined = Unlimited / Lifetime
  licenseStartDate?: string | null;
  licenseExpiresAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface AppUserAccount {
  id: string; // e.g. USR-2026-1001
  shopId: string; // Strictly bound to one shop ID
  name: string;
  email: string; // Normalized lowercase login email
  username?: string; // Optional short login username
  phone?: string;
  roleType: 'shop_admin' | 'shop_staff';
  rolePreset: StaffRolePreset;
  roleTitle?: string;
  allowedTabs: AppTab[];
  permissions: StaffActionPermissions;
  passwordHash: string; // SHA-256 salted hash
  firebaseUid?: string; // Linked Firebase Authentication UID
  status: 'active' | 'inactive';
  createdBy?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AuthSession {
  userId: string;
  name: string;
  email: string;
  roleType: SystemRoleType;
  rolePreset?: StaffRolePreset;
  roleTitle?: string;
  assignedShopId: string; // '__super__' for super_admin, else specific shopId
  activeShopId: string; // Currently open shopId
  allowedTabs: AppTab[];
  permissions: StaffActionPermissions;
  firebaseUid?: string;
  loggedInAt: string;
}

