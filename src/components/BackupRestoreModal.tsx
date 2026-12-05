import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Upload,
  Database,
  ShieldCheck,
  FileJson,
  CheckCircle2,
  AlertCircle,
  X,
  Smartphone,
  FileText,
  DollarSign,
  Layers,
  ArrowRight,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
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
  FieldAgent,
  UsedPhonePurchase,
  CustomerAdvanceRecord,
  BankAccount,
  AgentHandoverRecord,
  PurchaseRecord,
  CustomerRecord,
  DailyCashClosing,
  Godown,
  StockTransferRecord,
  PdcChequeRecord,
  SaleOrder,
  CreditDebitNote,
  PartyPaymentRecord,
  ShopTenant,
} from '../types';
import { downloadBackupFile, parseAndValidateBackup, BackupValidationResult } from '../utils/backup';
import { formatCurrency, formatDateTime } from '../utils/helpers';
import { useBodyScrollLock } from '../utils/scrollLock';
import { rsAlert, rsConfirm } from './RSDialog';

interface BackupRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
  activeShop?: ShopTenant | null;
  expenses?: ShopExpense[];
  balanceTransfers?: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  repairs?: RepairJob[];
  customerDues?: CustomerDueRecord[];
  consignments?: ConsignmentItem[];
  parties?: PartySupplierRecord[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  ownerHandovers?: OwnerHandoverRecord[];
  cashBankEntries?: CashBankEntry[];
  fieldAgents?: FieldAgent[];
  usedPhones?: UsedPhonePurchase[];
  customerAdvances?: CustomerAdvanceRecord[];
  bankAccounts?: BankAccount[];
  agentHandovers?: AgentHandoverRecord[];
  purchases?: PurchaseRecord[];
  customers?: CustomerRecord[];
  cashClosings?: DailyCashClosing[];
  godowns?: Godown[];
  stockTransfers?: StockTransferRecord[];
  pdcCheques?: PdcChequeRecord[];
  saleOrders?: SaleOrder[];
  creditDebitNotes?: CreditDebitNote[];
  partyPayments?: PartyPaymentRecord[];
  onRestore: (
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
  ) => void;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  onClose,
  inventory,
  invoices,
  settings,
  activeShop = null,
  expenses = [],
  balanceTransfers = [],
  balancePools,
  repairs = [],
  customerDues = [],
  consignments = [],
  parties = [],
  ownerHandoverPurchases = [],
  ownerHandovers = [],
  cashBankEntries = [],
  fieldAgents = [],
  usedPhones = [],
  customerAdvances = [],
  bankAccounts = [],
  agentHandovers = [],
  purchases = [],
  customers = [],
  cashClosings = [],
  godowns = [],
  stockTransfers = [],
  pdcCheques = [],
  saleOrders = [],
  creditDebitNotes = [],
  partyPayments = [],
  onRestore,
}) => {
  const [activeTab, setActiveTab] = useState<'export' | 'import'>('export');

  // Export feedback state
  const [exportNotice, setExportNotice] = useState<{
    fileName: string;
    fileSizeKB: number;
    time: string;
  } | null>(null);

  // Import states
  const [dragActive, setDragActive] = useState(false);
  const [importFileName, setImportFileName] = useState<string>('');
  const [validationResult, setValidationResult] = useState<BackupValidationResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  // Calculate live snapshot stats & complete shop profile for export
  const totalUnits = inventory.reduce((sum, item) => sum + (item.stockQuantity || 0), 0);
  const totalSales = invoices.reduce((sum, inv) => sum + (inv.total || 0), 0);
  const effectiveExportSettings: ShopSettings = {
    ...settings,
    shopName: (settings.shopName || activeShop?.shopName || '').trim(),
    address: (settings.address || activeShop?.address || '').trim(),
    phone: (settings.phone || activeShop?.phone || '').trim(),
    crNumber: settings.crNumber || activeShop?.crNumber || '',
    tinNumber: settings.tinNumber || activeShop?.tinNumber || '',
    vatAccountNumber: settings.vatAccountNumber || activeShop?.vatAccountNumber || '',
    currency: settings.currency || activeShop?.currency || 'BHD',
  };

  // Handle Export
  const handleExport = () => {
    try {
      const { fileName, fileSizeKB } = downloadBackupFile(
        inventory,
        invoices,
        effectiveExportSettings,
        expenses,
        balanceTransfers,
        balancePools,
        repairs,
        customerDues,
        consignments,
        parties,
        ownerHandoverPurchases,
        ownerHandovers,
        cashBankEntries,
        fieldAgents,
        usedPhones,
        customerAdvances,
        bankAccounts,
        agentHandovers,
        purchases,
        customers,
        cashClosings,
        godowns,
        stockTransfers,
        pdcCheques,
        saleOrders,
        creditDebitNotes,
        partyPayments
      );
      setExportNotice({
        fileName,
        fileSizeKB,
        time: new Date().toLocaleTimeString(),
      });
      setRestoreSuccess(null);
    } catch (e: any) {
      void rsAlert(`Export failed: ${e?.message || 'Unknown error'}`, 'Backup Export Error');
    }
  };

  // Process selected or dropped file
  const handleFileProcess = (file: File) => {
    if (!file) return;

    setImportFileName(file.name);
    setRestoreSuccess(null);
    setIsProcessing(true);

    const reader = new FileReader();
    reader.onload = (e) => {
      setIsProcessing(false);
      const content = e.target?.result as string;
      const result = parseAndValidateBackup(content);
      setValidationResult(result);
    };
    reader.onerror = () => {
      setIsProcessing(false);
      setValidationResult({
        isValid: false,
        errorMessage: 'Failed to read file from disk. Please try again.',
      });
    };
    reader.readAsText(file);
  };

  // Drag and Drop handlers
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileProcess(e.dataTransfer.files[0]);
    }
  };

  const handleManualFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileProcess(e.target.files[0]);
    }
  };

  // Execute restore action
  const handleExecuteRestore = async () => {
    if (!validationResult || !validationResult.isValid || !validationResult.backup) {
      return;
    }

    const { inventory: newInventory, invoices: newInvoices, settings: newSettings } =
      validationResult.backup;

    const confirmed = await rsConfirm(
      `Are you sure you want to restore data from "${importFileName}"?\n\n` +
        `• ${newInventory.length} Inventory Items (${validationResult.summary?.unitsCount || 0} units)\n` +
        `• ${newInvoices.length} Invoices & Sales Records\n` +
        `• Shop Settings for ${newSettings.shopName}\n\n` +
        `This will update your current database to match this backup.`,
      'Restore Backup',
      true
    );

    if (!confirmed) return;

    onRestore(
      newInventory,
      newInvoices,
      newSettings,
      validationResult.backup.expenses,
      validationResult.backup.balanceTransfers,
      validationResult.backup.balancePools,
      validationResult.backup.repairs,
      validationResult.backup.customerDues,
      validationResult.backup.consignments,
      validationResult.backup.parties,
      validationResult.backup.ownerHandoverPurchases,
      validationResult.backup.ownerHandovers,
      validationResult.backup.cashBankEntries,
      validationResult.backup.fieldAgents,
      validationResult.backup.usedPhones,
      validationResult.backup.customerAdvances,
      validationResult.backup.bankAccounts,
      validationResult.backup.agentHandovers,
      validationResult.backup.purchases,
      validationResult.backup.customers,
      validationResult.backup.cashClosings,
      validationResult.backup.godowns,
      validationResult.backup.stockTransfers,
      validationResult.backup.pdcCheques,
      validationResult.backup.saleOrders,
      validationResult.backup.creditDebitNotes,
      validationResult.backup.partyPayments
    );
    setRestoreSuccess(
      `Successfully restored ${newInventory.length} items, ${newInvoices.length} invoices, and financial records from backup!`
    );
    setValidationResult(null);
    setImportFileName('');
  };

  const modalContent = (
    <div className="fixed inset-0 z-[95] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto overscroll-contain no-print">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-600/30">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight text-white flex items-center gap-2">
                Backup & Restore Shop Data
              </h2>
              <p className="text-xs text-slate-400">
                Safeguard inventory, IMEIs, sales history & settings into portable JSON files
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex border-b border-slate-200 bg-slate-50 px-6 pt-3 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className={`pb-3 px-4 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
              activeTab === 'export'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-xl'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Download className="w-4 h-4 text-blue-600" />
            Export Backup
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`pb-3 px-4 font-bold text-xs sm:text-sm flex items-center gap-2 border-b-2 transition-all cursor-pointer ${
              activeTab === 'import'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-xl'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Upload className="w-4 h-4 text-emerald-600" />
            Import / Restore Backup
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Global Success Banner */}
          {restoreSuccess && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-bold text-sm text-emerald-900">Restore Complete!</h4>
                <p className="text-xs text-emerald-800 mt-0.5">{restoreSuccess}</p>
              </div>
            </div>
          )}

          {/* TAB 1: EXPORT BACKUP */}
          {activeTab === 'export' && (
            <div className="space-y-5">
              {/* Snapshot Summary Cards */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Current Database Snapshot
                </h3>

                {/* Shop Branding Included Preview */}
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center gap-3">
                  <img
                    src={effectiveExportSettings.logoUrl || '/quick-bill-logo.png'}
                    alt={effectiveExportSettings.shopName || 'Shop Logo'}
                    className="w-11 h-11 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-extrabold text-slate-900 truncate">
                      {effectiveExportSettings.shopName || 'Shop'}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {effectiveExportSettings.address || 'No address set'}
                    </div>
                    {effectiveExportSettings.phone && (
                      <div className="text-[10.5px] text-slate-400 font-mono truncate">
                        {effectiveExportSettings.phone}
                      </div>
                    )}
                  </div>
                  <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    Logo &amp; Info Included
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                      <Smartphone className="w-3.5 h-3.5 text-blue-600" />
                      <span>Products</span>
                    </div>
                    <div className="text-lg font-extrabold text-slate-900">
                      {inventory.length}
                      <span className="text-xs text-slate-400 font-normal ml-1">({totalUnits} units)</span>
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                      <FileText className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Invoices</span>
                    </div>
                    <div className="text-lg font-extrabold text-slate-900">{invoices.length}</div>
                  </div>

                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
                      <DollarSign className="w-3.5 h-3.5 text-blue-600" />
                      <span>Total Sales</span>
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 font-mono truncate">
                      {formatCurrency(totalSales, settings.currency)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Export Card */}
              <div className="p-5 rounded-2xl bg-gradient-to-br from-blue-50/70 via-white to-indigo-50/50 border border-blue-200 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-sm">
                    <Download className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">
                      Download Complete Shop Backup (.json)
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Saves your complete inventory catalog, active and sold IMEIs, sales invoices, customer
                      history, and shop settings into a lightweight, portable file on your computer.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                  <span className="bg-white border border-slate-200 px-2 py-1 rounded-md font-medium flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3 text-emerald-600" /> 100% Private & Offline
                  </span>
                  <span className="bg-white border border-slate-200 px-2 py-1 rounded-md font-medium flex items-center gap-1">
                    <HardDrive className="w-3 h-3 text-blue-600" /> Small File Size (~15-50 KB)
                  </span>
                  <span className="bg-white border border-slate-200 px-2 py-1 rounded-md font-medium flex items-center gap-1">
                    <FileJson className="w-3 h-3 text-amber-600" /> Standard JSON Format
                  </span>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                  <button
                    type="button"
                    onClick={handleExport}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow-md shadow-blue-600/30 transition-all cursor-pointer hover:shadow"
                  >
                    <Download className="w-4 h-4" />
                    Export Backup
                  </button>

                  <span className="text-xs text-slate-500">
                    Safe to store on USB drive, cloud storage, or external disk.
                  </span>
                </div>
              </div>

              {/* Export Download Feedback */}
              {exportNotice && (
                <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-blue-950">Backup Downloaded Successfully!</div>
                    <div className="text-blue-800 font-mono text-[11.5px]">{exportNotice.fileName}</div>
                    <div className="text-blue-600 text-[11px]">
                      File size: {exportNotice.fileSizeKB} KB • Exported at {exportNotice.time}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: IMPORT BACKUP */}
          {activeTab === 'import' && (
            <div className="space-y-5">
              <div className="text-xs text-slate-600 leading-relaxed">
                Upload a previously exported Bul Bul Phone backup JSON file to restore your inventory,
                invoices, and shop settings if you switched computers or cleared browser history.
              </div>

              {/* Hidden File Input */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleManualFileChange}
                className="hidden"
              />

              {/* Drag & Drop Zone + Click Selection */}
              <div
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onDragOver={handleDrag}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer ${
                  dragActive
                    ? 'border-blue-600 bg-blue-50/70 scale-[0.99]'
                    : 'border-slate-300 hover:border-blue-400 bg-slate-50/50 hover:bg-slate-50'
                }`}
              >
                <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-100/80 flex items-center justify-center text-blue-700 mb-3 shadow-xs">
                  <Upload className="w-6 h-6" />
                </div>
                <h4 className="font-bold text-sm text-slate-800 mb-1">
                  Drag & Drop backup JSON file here
                </h4>
                <p className="text-xs text-slate-500 mb-3">or click to browse from your computer</p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-semibold shadow-xs cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-blue-600" />
                  Select .json File
                </button>
              </div>

              {/* Validation Error Banner */}
              {validationResult && !validationResult.isValid && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-xs uppercase tracking-wider text-rose-800">
                      Backup File Invalid
                    </h4>
                    <p className="text-xs text-rose-700 mt-1">{validationResult.errorMessage}</p>
                    <p className="text-[11px] text-rose-600 mt-1">
                      Your existing shop data remains completely safe and untouched.
                    </p>
                  </div>
                </div>
              )}

              {/* Validation Success & Preview Card */}
              {validationResult && validationResult.isValid && validationResult.summary && (
                <div className="p-5 rounded-2xl bg-emerald-50/60 border border-emerald-200 space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-emerald-600 text-white">
                        <CheckCircle2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="font-bold text-slate-900 text-sm">Backup Verified & Ready</h4>
                        <p className="text-[11px] text-slate-500 font-mono truncate max-w-xs">
                          {importFileName}
                        </p>
                      </div>
                    </div>
                    {validationResult.summary.exportedAt && (
                      <span className="text-[10px] bg-white border border-slate-200 px-2 py-0.5 rounded-full text-slate-600">
                        {formatDateTime(validationResult.summary.exportedAt)}
                      </span>
                    )}
                  </div>

                  {/* Shop Identity Preview (Logo, Name, Address) */}
                  <div className="bg-white p-3 rounded-xl border border-emerald-200/80 flex items-center gap-3">
                    <img
                      src={validationResult.summary.logoUrl || '/quick-bill-logo.png'}
                      alt={validationResult.summary.shopName}
                      className="w-11 h-11 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
                      referrerPolicy="no-referrer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-extrabold text-blue-950 text-xs truncate">
                        {validationResult.summary.shopName}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {validationResult.summary.shopAddress || 'No address in backup'}
                      </div>
                      {validationResult.summary.shopPhone && (
                        <div className="text-[10.5px] text-slate-400 font-mono truncate">
                          {validationResult.summary.shopPhone}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Summary Metric Badges */}
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">Products</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {validationResult.summary.inventoryCount}
                      </span>
                      <span className="text-[10px] text-slate-400 block">
                        ({validationResult.summary.unitsCount} pcs)
                      </span>
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">Sales Invoices</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {validationResult.summary.invoicesCount}
                      </span>
                      <span className="text-[10px] text-slate-400 block">Records</span>
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-slate-200">
                      <span className="text-slate-500 block text-[10px]">Shop Currency</span>
                      <span className="font-bold text-blue-900 text-xs truncate block">
                        {validationResult.summary.currency}
                      </span>
                      <span className="text-[10px] text-emerald-700 block font-semibold">
                        {validationResult.summary.hasCustomLogo ? 'Custom Logo' : 'Standard Logo'}
                      </span>
                    </div>
                  </div>

                  {/* Confirmation & Restore Button */}
                  <div className="pt-2 border-t border-emerald-200/60 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="text-[11px] text-slate-600">
                      ⚠️ Restoring will replace current inventory and invoices with this backup.
                    </div>

                    <button
                      type="button"
                      onClick={handleExecuteRestore}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md shadow-emerald-600/30 transition-all cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Restore All Data Now
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <div>Your data never leaves your computer or browser.</div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
