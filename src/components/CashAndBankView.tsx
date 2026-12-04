import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  FileCheck2,
  FileSpreadsheet,
  Landmark,
  Plus,
  Search,
  Settings2,
  Star,
  Trash2,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AgentHandoverRecord,
  BalanceTransferRecord,
  BankAccount,
  CashBankEntry,
  CashBankEntryType,
  ConsignmentItem,
  CreditDebitNote,
  CustomerAdvanceRecord,
  CustomerDueRecord,
  CustomerRecord,
  Invoice,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  PartyPaymentRecord,
  PartySupplierRecord,
  PdcChequeDirection,
  PdcChequeRecord,
  PdcChequeStatus,
  PurchaseRecord,
  RepairJob,
  ShopExpense,
  ShopSettings,
  UsedPhonePurchase,
} from '../types';
import {
  PendingSettlementItem,
  calculateCashAndBankSummary,
  extractLocalDateString,
  formatIsoLocalDate,
} from '../utils/calculations';
import { resolvePreferredBankForPayment } from '../utils/paymentRouting';
import { formatCurrency, sanitizePdfText } from '../utils/helpers';
import { generateCollisionFreeId, normalizeTextKey } from '../utils/dedupe';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { Language } from '../utils/i18n';
import { rsAlert, rsConfirm } from './RSDialog';

interface CashAndBankViewProps {
  settings: ShopSettings;
  language?: Language;
  invoices: Invoice[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  expenses: ShopExpense[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments: ConsignmentItem[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  cashBankEntries: CashBankEntry[];
  bankAccounts?: BankAccount[];
  agentHandovers?: AgentHandoverRecord[];
  pdcCheques?: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
  customers?: CustomerRecord[];
  parties?: PartySupplierRecord[];
  onSaveEntry: (entry: CashBankEntry) => Promise<void> | void;
  onDeleteEntry: (entryId: string) => Promise<void> | void;
  onSaveBankAccount?: (account: BankAccount) => Promise<void> | void;
  onDeleteBankAccount?: (accountId: string) => Promise<void> | void;
  onSavePdcCheque?: (cheque: PdcChequeRecord) => Promise<void> | void;
  onDeletePdcCheque?: (chequeId: string) => Promise<void> | void;
  onClearPdcCheque?: (cheque: PdcChequeRecord, bankAccountId: string, clearedDate: string) => Promise<void> | void;
  onSettlePendingPayments?: (
    items: PendingSettlementItem[],
    bankAccountId: string,
    settledDate: string,
    processingFee: number,
    referenceNo: string
  ) => Promise<void> | void;
  onUpdateSettings: (updated: ShopSettings) => Promise<void> | void;
  canDeleteRecords?: boolean;
  canManageSettings?: boolean;
}

const ENTRY_TYPE_META: Record<
  CashBankEntryType,
  { labelEn: string; labelBn: string; direction: string }
> = {
  cash_to_bank: {
    labelEn: 'Cash Deposited to Bank',
    labelBn: 'ক্যাশ থেকে ব্যাংকে জমা',
    direction: 'Cash (-) -> Bank (+)',
  },
  bank_to_cash: {
    labelEn: 'Bank Withdrawn to Cash Drawer',
    labelBn: 'ব্যাংক থেকে ক্যাশ ড্রয়ারে তোলা',
    direction: 'Bank (-) -> Cash (+)',
  },
  bank_to_bank: {
    labelEn: 'Transfer Between Bank Accounts',
    labelBn: 'এক ব্যাংক থেকে অন্য ব্যাংকে ট্রান্সফার',
    direction: 'Bank A (-) -> Bank B (+)',
  },
  cash_in: {
    labelEn: 'Cash Added to Drawer',
    labelBn: 'ক্যাশ ড্রয়ারে টাকা যোগ',
    direction: 'Cash (+)',
  },
  cash_out: {
    labelEn: 'Cash Taken / Paid Out',
    labelBn: 'ক্যাশ ড্রয়ার থেকে খরচ / উত্তোলন',
    direction: 'Cash (-)',
  },
  bank_in: {
    labelEn: 'Bank Deposit / Adjustment (+)',
    labelBn: 'ব্যাংকে সরাসরি জমা (+)',
    direction: 'Bank (+)',
  },
  bank_out: {
    labelEn: 'Bank Payment / Withdrawal (-)',
    labelBn: 'ব্যাংক থেকে পেমেন্ট / উত্তোলন (-)',
    direction: 'Bank (-)',
  },
};

export const CashAndBankView: React.FC<CashAndBankViewProps> = ({
  settings,
  language = 'en',
  invoices,
  balanceTransfers,
  repairs,
  customerDues,
  customerAdvances,
  expenses,
  purchases,
  usedPhones,
  consignments,
  ownerHandoverPurchases,
  ownerHandovers,
  cashBankEntries,
  bankAccounts = [],
  agentHandovers = [],
  pdcCheques = [],
  partyPayments = [],
  creditDebitNotes = [],
  customers = [],
  parties = [],
  onSaveEntry,
  onDeleteEntry,
  onSaveBankAccount,
  onDeleteBankAccount,
  onSavePdcCheque,
  onDeletePdcCheque,
  onClearPdcCheque,
  onSettlePendingPayments,
  onUpdateSettings,
  canDeleteRecords = true,
  canManageSettings = true,
}) => {
  const isBn = language === 'bn';
  const currency = settings.currency || 'BHD';
  const todayIso = useMemo(() => formatIsoLocalDate(new Date()), []);

  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'settlements' | 'pdc'>('overview');
  const [includeHandovers, setIncludeHandovers] = useState<boolean>(true);
  const [ledgerFilter, setLedgerFilter] = useState<
    'all' | 'cash' | 'bank' | 'transfer' | 'manual'
  >('all');
  const [selectedBankFilter, setSelectedBankFilter] = useState<string>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'today' | 'month' | 'custom'>('all');
  const [customFromDate, setCustomFromDate] = useState<string>(() => todayIso.slice(0, 8) + '01');
  const [customToDate, setCustomToDate] = useState<string>(() => todayIso);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((b) => b.status !== 'inactive'),
    [bankAccounts]
  );
  const defaultBankAccountId = useMemo(
    () =>
      activeBankAccounts.find((b) => b.isDefault)?.id ||
      activeBankAccounts[0]?.id ||
      '',
    [activeBankAccounts]
  );

  // Entry modal state
  const [isEntryModalOpen, setIsEntryModalOpen] = useState<boolean>(false);
  const [editingEntry, setEditingEntry] = useState<CashBankEntry | null>(null);
  const [entryForm, setEntryForm] = useState<{
    date: string;
    entryType: CashBankEntryType;
    amount: string;
    bankChannel: 'BenefitPay' | 'Bank Account' | 'Card Settlement';
    bankAccountId: string;
    toBankAccountId: string;
    referenceNo: string;
    note: string;
  }>({
    date: todayIso,
    entryType: 'cash_to_bank',
    amount: '',
    bankChannel: 'Bank Account',
    bankAccountId: '',
    toBankAccountId: '',
    referenceNo: '',
    note: '',
  });

  // Bank Account CRUD modal state
  const [isBankModalOpen, setIsBankModalOpen] = useState<boolean>(false);
  const [editingBankAccount, setEditingBankAccount] = useState<BankAccount | null>(null);
  const [bankForm, setBankForm] = useState<{
    bankName: string;
    accountName: string;
    accountNumber: string;
    iban: string;
    channelTag: BankAccount['channelTag'];
    openingBalance: string;
    isDefault: boolean;
    isActive: boolean;
    notes: string;
  }>({
    bankName: '',
    accountName: '',
    accountNumber: '',
    iban: '',
    channelTag: 'Bank Account',
    openingBalance: '0',
    isDefault: false,
    isActive: true,
    notes: '',
  });
  const [isSavingBank, setIsSavingBank] = useState<boolean>(false);
  const [deleteBankTarget, setDeleteBankTarget] = useState<BankAccount | null>(null);

  // Opening balance modal state
  const [isOpeningModalOpen, setIsOpeningModalOpen] = useState<boolean>(false);
  const [openingForm, setOpeningForm] = useState<{
    openingCash: string;
    openingBank: string;
    startDate: string;
  }>({
    openingCash: String(settings.openingCashBalance ?? 0),
    openingBank: String(settings.openingBankBalance ?? 0),
    startDate: settings.cashBankStartDate || '',
  });

  const [deleteTarget, setDeleteTarget] = useState<CashBankEntry | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [isSubmittingEntry, setIsSubmittingEntry] = useState<boolean>(false);

  // Pending Card / Bank Transfer Settlement state
  const [settlementMethodFilter, setSettlementMethodFilter] = useState<'all' | 'Card' | 'Bank Transfer'>('all');
  const [settlementSearch, setSettlementSearch] = useState<string>('');
  const [selectedSettlementKeys, setSelectedSettlementKeys] = useState<string[]>([]);
  const [settlementModalItems, setSettlementModalItems] = useState<PendingSettlementItem[] | null>(null);
  const [settlementBankId, setSettlementBankId] = useState<string>('');
  const [settlementDate, setSettlementDate] = useState<string>(() => todayIso);
  const [settlementFee, setSettlementFee] = useState<string>('0');
  const [settlementRefNo, setSettlementRefNo] = useState<string>('');
  const [isSettling, setIsSettling] = useState<boolean>(false);

  // PDC Cheque Register state
  const [pdcDirectionFilter, setPdcDirectionFilter] = useState<'all' | PdcChequeDirection>('all');
  const [pdcStatusFilter, setPdcStatusFilter] = useState<'all' | PdcChequeStatus>('all');
  const [pdcSearch, setPdcSearch] = useState<string>('');
  const [isPdcModalOpen, setIsPdcModalOpen] = useState<boolean>(false);
  const [editingPdc, setEditingPdc] = useState<PdcChequeRecord | null>(null);
  const [pdcForm, setPdcForm] = useState<{
    direction: PdcChequeDirection;
    chequeNumber: string;
    bankName: string;
    partyType: 'customer' | 'supplier' | 'other';
    partyId: string;
    partyName: string;
    partyPhone: string;
    amount: string;
    issueDate: string;
    dueDate: string;
    targetBankAccountId: string;
    referenceType: 'invoice' | 'customer_due' | 'purchase' | 'manual';
    referenceId: string;
    notes: string;
  }>({
    direction: 'received',
    chequeNumber: '',
    bankName: '',
    partyType: 'customer',
    partyId: '',
    partyName: '',
    partyPhone: '',
    amount: '',
    issueDate: todayIso,
    dueDate: todayIso,
    targetBankAccountId: '',
    referenceType: 'manual',
    referenceId: '',
    notes: '',
  });
  const [isSavingPdc, setIsSavingPdc] = useState<boolean>(false);
  const [clearPdcTarget, setClearPdcTarget] = useState<PdcChequeRecord | null>(null);
  const [clearPdcBankId, setClearPdcBankId] = useState<string>('');
  const [clearPdcDate, setClearPdcDate] = useState<string>(() => todayIso);
  const [isClearingPdc, setIsClearingPdc] = useState<boolean>(false);

  // Full live account summary (starting from configured cashBankStartDate if any)
  const summary = useMemo(
    () =>
      calculateCashAndBankSummary({
        openingCashBalance: settings.openingCashBalance || 0,
        openingBankBalance: settings.openingBankBalance || 0,
        startDate: settings.cashBankStartDate || '',
        includeHandoverDeductions: includeHandovers,
        invoices,
        balanceTransfers,
        repairs,
        customerDues,
        customerAdvances,
        expenses,
        purchases,
        usedPhones,
        consignments,
        ownerHandoverPurchases,
        ownerHandovers,
        cashBankEntries,
        bankAccounts,
        agentHandovers,
        pdcCheques,
        partyPayments,
        creditDebitNotes,
      }),
    [
      settings.openingCashBalance,
      settings.openingBankBalance,
      settings.cashBankStartDate,
      includeHandovers,
      invoices,
      balanceTransfers,
      repairs,
      customerDues,
      customerAdvances,
      expenses,
      purchases,
      usedPhones,
      consignments,
      ownerHandoverPurchases,
      ownerHandovers,
      cashBankEntries,
      bankAccounts,
      agentHandovers,
      pdcCheques,
      partyPayments,
      creditDebitNotes,
    ]
  );

  const currentMonthPrefix = todayIso.slice(0, 7);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.ledgerRows.filter((row) => {
      if (ledgerFilter === 'cash' && row.cashDelta === 0) return false;
      if (ledgerFilter === 'bank' && row.bankDelta === 0 && row.channel !== 'bank_to_bank') return false;
      if (ledgerFilter === 'transfer' && row.channel !== 'transfer' && row.channel !== 'bank_to_bank') return false;
      if (ledgerFilter === 'manual' && row.source !== 'manual_entry') return false;

      if (selectedBankFilter !== 'all') {
        if (selectedBankFilter === '__unassigned__') {
          if (row.bankAccountId || row.toBankAccountId || (row.bankDelta === 0 && row.channel !== 'bank_to_bank')) {
            return false;
          }
        } else if (
          row.bankAccountId !== selectedBankFilter &&
          row.toBankAccountId !== selectedBankFilter
        ) {
          return false;
        }
      }

      if (periodFilter === 'today' && row.date !== todayIso) return false;
      if (periodFilter === 'month' && !row.date.startsWith(currentMonthPrefix)) return false;
      if (periodFilter === 'custom') {
        if (customFromDate && row.date < customFromDate) return false;
        if (customToDate && row.date > customToDate) return false;
      }

      if (q) {
        const hay = `${row.title} ${row.subtitle} ${row.channelLabel} ${row.bankName || ''} ${row.toBankName || ''} ${row.referenceId || ''} ${row.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    summary.ledgerRows,
    ledgerFilter,
    selectedBankFilter,
    periodFilter,
    todayIso,
    currentMonthPrefix,
    customFromDate,
    customToDate,
    searchQuery,
  ]);

  const filteredCashNet = useMemo(
    () => +visibleRows.reduce((s, r) => s + r.cashDelta, 0).toFixed(3),
    [visibleRows]
  );
  const filteredBankNet = useMemo(
    () => +visibleRows.reduce((s, r) => s + r.bankDelta, 0).toFixed(3),
    [visibleRows]
  );

  // Filtered Pending Settlements
  const filteredPendingSettlements = useMemo(() => {
    const q = settlementSearch.trim().toLowerCase();
    return summary.pendingSettlements.filter((item) => {
      if (settlementMethodFilter !== 'all' && item.paymentMethod !== settlementMethodFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.customerName} ${item.customerPhone || ''} ${item.recordId} ${item.subtitle} ${item.paymentMethod} ${item.preferredBankName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [summary.pendingSettlements, settlementMethodFilter, settlementSearch]);

  const openSettlementModal = (items: PendingSettlementItem[]) => {
    if (items.length === 0) return;
    if (activeBankAccounts.length === 0) {
      rsAlert(
        isBn
          ? 'সেটেল করার আগে অন্তত একটি সক্রিয় ব্যাংক অ্যাকাউন্ট (+ Add Bank Account) যোগ করুন।'
          : 'Please add at least one active Bank Account before settling pending Card/Bank payments.',
        'Bank Account Required'
      );
      return;
    }
    const firstPref =
      items[0].preferredBankAccountId &&
      activeBankAccounts.some((b) => b.id === items[0].preferredBankAccountId)
        ? items[0].preferredBankAccountId
        : resolvePreferredBankForPayment(bankAccounts, items[0].paymentMethod)?.id ||
          defaultBankAccountId;

    setSettlementModalItems(items);
    setSettlementBankId(firstPref);
    setSettlementDate(todayIso);
    setSettlementFee('0');
    setSettlementRefNo('');
  };

  const handleConfirmSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlementModalItems || settlementModalItems.length === 0 || !onSettlePendingPayments || isSettling) {
      return;
    }
    if (!settlementBankId) {
      await rsAlert(isBn ? 'টার্গেট ব্যাংক নির্বাচন করুন।' : 'Please select a target bank account.', 'Settlement');
      return;
    }
    const feeNum = Math.max(0, Number(settlementFee) || 0);
    setIsSettling(true);
    try {
      await onSettlePendingPayments(
        settlementModalItems,
        settlementBankId,
        settlementDate || todayIso,
        +feeNum.toFixed(3),
        settlementRefNo.trim()
      );
      const settledKeys = new Set(settlementModalItems.map((i) => i.key));
      setSelectedSettlementKeys((prev) => prev.filter((k) => !settledKeys.has(k)));
      setSettlementModalItems(null);
    } finally {
      setIsSettling(false);
    }
  };

  // Filtered PDC Cheques & stats
  const filteredPdcCheques = useMemo(() => {
    const q = pdcSearch.trim().toLowerCase();
    return [...pdcCheques]
      .filter((c) => {
        if (pdcDirectionFilter !== 'all' && c.direction !== pdcDirectionFilter) return false;
        if (pdcStatusFilter !== 'all' && c.status !== pdcStatusFilter) return false;
        if (q) {
          const hay = `${c.chequeNumber} ${c.partyName} ${c.partyPhone || ''} ${c.bankName} ${c.targetBankName || ''} ${c.referenceId || ''} ${c.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }, [pdcCheques, pdcDirectionFilter, pdcStatusFilter, pdcSearch]);

  const pendingPdcCount = useMemo(
    () => pdcCheques.filter((c) => c.status === 'pending').length,
    [pdcCheques]
  );

  const openNewPdcModal = (presetDirection: PdcChequeDirection = 'received') => {
    setEditingPdc(null);
    setPdcForm({
      direction: presetDirection,
      chequeNumber: '',
      bankName: '',
      partyType: presetDirection === 'received' ? 'customer' : 'supplier',
      partyId: '',
      partyName: '',
      partyPhone: '',
      amount: '',
      issueDate: todayIso,
      dueDate: todayIso,
      targetBankAccountId: defaultBankAccountId,
      referenceType: 'manual',
      referenceId: '',
      notes: '',
    });
    setIsPdcModalOpen(true);
  };

  const openEditPdcModal = (cheque: PdcChequeRecord) => {
    setEditingPdc(cheque);
    setPdcForm({
      direction: cheque.direction,
      chequeNumber: cheque.chequeNumber || '',
      bankName: cheque.bankName || '',
      partyType: cheque.partyType || (cheque.direction === 'received' ? 'customer' : 'supplier'),
      partyId: cheque.partyId || '',
      partyName: cheque.partyName || '',
      partyPhone: cheque.partyPhone || '',
      amount: String(cheque.amount ?? ''),
      issueDate: cheque.issueDate || todayIso,
      dueDate: cheque.dueDate || todayIso,
      targetBankAccountId: cheque.targetBankAccountId || defaultBankAccountId,
      referenceType: cheque.referenceType || 'manual',
      referenceId: cheque.referenceId || '',
      notes: cheque.notes || '',
    });
    setIsPdcModalOpen(true);
  };

  const handleSubmitPdc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePdcCheque || isSavingPdc) return;
    const amt = parseFloat(pdcForm.amount);
    if (!pdcForm.chequeNumber.trim() || !pdcForm.bankName.trim() || !pdcForm.partyName.trim() || isNaN(amt) || amt <= 0) {
      await rsAlert(
        isBn ? 'চেক নম্বর, ব্যাংকের নাম, পার্টির নাম এবং সঠিক পরিমাণ লিখুন।' : 'Please fill Cheque #, Drawer Bank, Party Name, and valid Amount.',
        'Cheque Validation'
      );
      return;
    }
    const targetBank = bankAccounts.find((b) => b.id === pdcForm.targetBankAccountId);
    const nowIso = new Date().toISOString();
    const record: PdcChequeRecord = {
      id:
        editingPdc?.id ||
        generateCollisionFreeId(
          'PDC',
          pdcCheques.map((p) => p.id)
        ),
      direction: pdcForm.direction,
      chequeNumber: pdcForm.chequeNumber.trim(),
      bankName: pdcForm.bankName.trim(),
      partyType: pdcForm.partyType,
      ...(pdcForm.partyId ? { partyId: pdcForm.partyId } : {}),
      partyName: pdcForm.partyName.trim(),
      ...(pdcForm.partyPhone.trim() ? { partyPhone: pdcForm.partyPhone.trim() } : {}),
      amount: +amt.toFixed(3),
      issueDate: pdcForm.issueDate || todayIso,
      dueDate: pdcForm.dueDate || todayIso,
      status: editingPdc?.status || 'pending',
      ...(targetBank
        ? {
            targetBankAccountId: targetBank.id,
            targetBankName: `${targetBank.bankName}${targetBank.accountName ? ` (${targetBank.accountName})` : ''}`,
          }
        : {}),
      ...(editingPdc?.clearedDate ? { clearedDate: editingPdc.clearedDate } : {}),
      referenceType: pdcForm.referenceType,
      ...(pdcForm.referenceId ? { referenceId: pdcForm.referenceId } : {}),
      ...(pdcForm.notes.trim() ? { notes: pdcForm.notes.trim() } : {}),
      createdAt: editingPdc?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    setIsSavingPdc(true);
    try {
      await onSavePdcCheque(record);
      setIsPdcModalOpen(false);
      setEditingPdc(null);
    } finally {
      setIsSavingPdc(false);
    }
  };

  const openClearPdcModal = (cheque: PdcChequeRecord) => {
    if (activeBankAccounts.length === 0) {
      rsAlert(
        isBn
          ? 'চেক ক্লিয়ার করার আগে একটি সক্রিয় ব্যাংক অ্যাকাউন্ট যোগ করুন।'
          : 'Please add an active Bank Account before clearing a cheque.',
        'Bank Account Required'
      );
      return;
    }
    setClearPdcTarget(cheque);
    setClearPdcBankId(
      cheque.targetBankAccountId && activeBankAccounts.some((b) => b.id === cheque.targetBankAccountId)
        ? cheque.targetBankAccountId
        : defaultBankAccountId
    );
    setClearPdcDate(todayIso);
  };

  const handleConfirmClearPdc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clearPdcTarget || !onClearPdcCheque || isClearingPdc) return;
    if (!clearPdcBankId) return;
    setIsClearingPdc(true);
    try {
      await onClearPdcCheque(clearPdcTarget, clearPdcBankId, clearPdcDate || todayIso);
      setClearPdcTarget(null);
    } finally {
      setIsClearingPdc(false);
    }
  };

  const handleUpdatePdcStatus = async (cheque: PdcChequeRecord, nextStatus: PdcChequeStatus) => {
    if (!onSavePdcCheque) return;
    const confirmed = await rsConfirm(
      `Mark Cheque #${cheque.chequeNumber} (${formatCurrency(cheque.amount, currency)}) as ${nextStatus.toUpperCase()}?`,
      'Update Cheque Status'
    );
    if (!confirmed) return;
    await onSavePdcCheque({
      ...cheque,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleExportPdcPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const clean = sanitizePdfText;
    const pw = doc.internal.pageSize.getWidth();
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pw, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(clean(`${settings.shopName || 'Quick Line Phone Accessories'} - PDC CHEQUE REGISTER`), 14, 11);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.text(
      clean(`Pending Received: ${formatCurrency(summary.pdcPendingReceivedTotal, currency)} | Pending Issued: ${formatCurrency(summary.pdcPendingIssuedTotal, currency)} | Generated: ${todayIso}`),
      14,
      18
    );

    autoTable(doc, {
      startY: 30,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.2 },
      head: [['Cheque #', 'Direction', 'Party', 'Drawer Bank', 'Issue Date', 'Due Date', 'Target Shop Bank', 'Ref Bill', `Amount (${currency})`, 'Status']],
      body: filteredPdcCheques.map((c) => [
        clean(c.chequeNumber),
        c.direction === 'received' ? 'Received (+)' : 'Issued (-)',
        clean(`${c.partyName}${c.partyPhone ? ` (${c.partyPhone})` : ''}`),
        clean(c.bankName),
        c.issueDate,
        c.dueDate,
        clean(c.targetBankName || '-'),
        clean(c.referenceId || '-'),
        c.amount.toFixed(3),
        c.status.toUpperCase(),
      ]),
    });
    doc.save(`PDC-Cheque-Register-${todayIso}.pdf`);
  };

  const handleExportPdcExcel = () => {
    exportWorkbookToExcel(`PDC-Cheque-Register-${todayIso}`, [
      {
        name: 'PDC Cheques',
        title: `${settings.shopName || 'Quick Line Phone Accessories'} - Post-Dated Cheque (PDC) Register`,
        subtitle: `Pending Received: ${formatCurrency(summary.pdcPendingReceivedTotal, currency)} | Pending Issued: ${formatCurrency(summary.pdcPendingIssuedTotal, currency)}`,
        headers: [
          'ID',
          'Cheque Number',
          'Direction',
          'Party Type',
          'Party Name',
          'Party Phone',
          'Drawer Bank',
          'Issue Date',
          'Due Date',
          'Target Shop Bank',
          'Reference Type',
          'Reference ID',
          `Amount (${currency})`,
          'Status',
          'Cleared Date',
          'Notes',
        ],
        rows: filteredPdcCheques.map((c) => [
          c.id,
          c.chequeNumber,
          c.direction === 'received' ? 'Received' : 'Issued',
          c.partyType,
          c.partyName,
          c.partyPhone || '',
          c.bankName,
          c.issueDate,
          c.dueDate,
          c.targetBankName || '',
          c.referenceType || 'manual',
          c.referenceId || '',
          +c.amount.toFixed(3),
          c.status.toUpperCase(),
          c.clearedDate || '',
          c.notes || '',
        ]),
      },
    ]);
  };

  const openNewEntryModal = (presetType: CashBankEntryType = 'cash_to_bank') => {
    const secondBank = activeBankAccounts.find((b) => b.id !== defaultBankAccountId)?.id || '';
    setEditingEntry(null);
    setEntryForm({
      date: formatIsoLocalDate(new Date()),
      entryType: presetType,
      amount: '',
      bankChannel: 'Bank Account',
      bankAccountId: defaultBankAccountId,
      toBankAccountId: secondBank,
      referenceNo: '',
      note: '',
    });
    setIsEntryModalOpen(true);
  };

  const openEditEntryModal = (entry: CashBankEntry) => {
    setEditingEntry(entry);
    setEntryForm({
      date: extractLocalDateString(entry.date) || todayIso,
      entryType: entry.entryType,
      amount: String(entry.amount ?? ''),
      bankChannel: entry.bankChannel || 'Bank Account',
      bankAccountId: entry.bankAccountId || defaultBankAccountId,
      toBankAccountId: entry.toBankAccountId || '',
      referenceNo: entry.referenceNo || '',
      note: entry.note || '',
    });
    setIsEntryModalOpen(true);
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingEntry) return;
    const parsedAmount = parseFloat(entryForm.amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) return;

    const isBankToBank = entryForm.entryType === 'bank_to_bank';
    const needsBank = entryForm.entryType !== 'cash_in' && entryForm.entryType !== 'cash_out';
    const fromBank = activeBankAccounts.find((b) => b.id === entryForm.bankAccountId) || bankAccounts.find((b) => b.id === entryForm.bankAccountId) || null;
    const toBank = activeBankAccounts.find((b) => b.id === entryForm.toBankAccountId) || bankAccounts.find((b) => b.id === entryForm.toBankAccountId) || null;

    if (isBankToBank) {
      if (!fromBank || !toBank) {
        await rsAlert(
          isBn ? 'দুইটি আলাদা ব্যাংক অ্যাকাউন্ট নির্বাচন করুন।' : 'Please select both source and destination bank accounts.',
          'Bank Transfer Validation'
        );
        return;
      }
      if (fromBank.id === toBank.id) {
        await rsAlert(
          isBn ? 'একই ব্যাংক অ্যাকাউন্টের মধ্যে ট্রান্সফার করা যাবে না।' : 'Source and destination bank accounts must be different.',
          'Bank Transfer Validation'
        );
        return;
      }
    }

    const targetDate = entryForm.date || todayIso;
    const normalizedRef = normalizeTextKey(entryForm.referenceNo);
    const normalizedNote = normalizeTextKey(entryForm.note);
    const fixedAmount = +parsedAmount.toFixed(3);

    if (normalizedRef) {
      const dupRef = cashBankEntries.find(
        (ce) => ce.id !== editingEntry?.id && normalizeTextKey(ce.referenceNo) === normalizedRef
      );
      if (dupRef) {
        await rsAlert(
          isBn
            ? `রেফারেন্স নম্বর "${entryForm.referenceNo.trim()}" দিয়ে ইতিমধ্যে এন্ট্রি রয়েছে। ডুপ্লিকেট অনুমোদিত নয়।`
            : `An entry with Reference No "${entryForm.referenceNo.trim()}" already exists. Duplicates are not allowed.`,
          'Duplicate Reference'
        );
        return;
      }
    }

    if (!editingEntry) {
      const dupEntry = cashBankEntries.find((ce) => {
        const ceDate = extractLocalDateString(ce.date) || ce.date.slice(0, 10);
        return (
          ceDate === targetDate &&
          ce.entryType === entryForm.entryType &&
          Math.abs((Number(ce.amount) || 0) - fixedAmount) < 0.001 &&
          normalizeTextKey(ce.note) === normalizedNote
        );
      });
      if (dupEntry) {
        await rsAlert(
          isBn
            ? `একই তারিখে (${targetDate}) একই ধরন ও পরিমাণ (${fixedAmount} ${currency}) ইতিমধ্যে যুক্ত করা হয়েছে।`
            : `An identical ${ENTRY_TYPE_META[entryForm.entryType].labelEn} entry for ${fixedAmount} ${currency} on ${targetDate} already exists.`,
          'Duplicate Entry Blocked'
        );
        return;
      }
    }

    setIsSubmittingEntry(true);
    try {
      const nowIso = new Date().toISOString();
      const record: CashBankEntry = {
        id:
          editingEntry?.id ||
          generateCollisionFreeId(
            'CB',
            cashBankEntries.map((ce) => ce.id)
          ),
        date: targetDate,
        entryType: entryForm.entryType,
        amount: fixedAmount,
        ...(needsBank ? { bankChannel: entryForm.bankChannel } : {}),
        ...(needsBank && fromBank
          ? {
              bankAccountId: fromBank.id,
              bankName: `${fromBank.bankName}${fromBank.accountName ? ` (${fromBank.accountName})` : ''}`,
            }
          : {}),
        ...(isBankToBank && toBank
          ? {
              toBankAccountId: toBank.id,
              toBankName: `${toBank.bankName}${toBank.accountName ? ` (${toBank.accountName})` : ''}`,
            }
          : {}),
        ...(entryForm.referenceNo.trim() ? { referenceNo: entryForm.referenceNo.trim() } : {}),
        ...(entryForm.note.trim() ? { note: entryForm.note.trim() } : {}),
        createdAt: editingEntry?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await onSaveEntry(record);
      setIsEntryModalOpen(false);
      setEditingEntry(null);
    } finally {
      setIsSubmittingEntry(false);
    }
  };

  // Bank Account CRUD Handlers
  const openNewBankModal = () => {
    setEditingBankAccount(null);
    setBankForm({
      bankName: '',
      accountName: '',
      accountNumber: '',
      iban: '',
      channelTag: 'Bank Account',
      openingBalance: '0',
      isDefault: bankAccounts.length === 0,
      isActive: true,
      notes: '',
    });
    setIsBankModalOpen(true);
  };

  const openEditBankModal = (acc: BankAccount) => {
    setEditingBankAccount(acc);
    setBankForm({
      bankName: acc.bankName || '',
      accountName: acc.accountName || '',
      accountNumber: acc.accountNumber || '',
      iban: acc.iban || '',
      channelTag: acc.channelTag || 'Bank Account',
      openingBalance: String(acc.openingBalance ?? 0),
      isDefault: Boolean(acc.isDefault),
      isActive: acc.status !== 'inactive',
      notes: acc.notes || '',
    });
    setIsBankModalOpen(true);
  };

  const handleSubmitBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveBankAccount || isSavingBank) return;
    const cleanBank = bankForm.bankName.trim();
    if (!cleanBank) {
      await rsAlert(isBn ? 'অনুগ্রহ করে ব্যাংকের নাম লিখুন।' : 'Please enter Bank Name.', 'Bank Account');
      return;
    }

    const dup = bankAccounts.find(
      (b) =>
        b.id !== editingBankAccount?.id &&
        normalizeTextKey(b.bankName) === normalizeTextKey(cleanBank) &&
        normalizeTextKey(b.accountNumber) === normalizeTextKey(bankForm.accountNumber) &&
        normalizeTextKey(b.accountName) === normalizeTextKey(bankForm.accountName)
    );
    if (dup) {
      await rsAlert(
        isBn ? 'এই ব্যাংক অ্যাকাউন্টটি ইতিমধ্যে যুক্ত আছে।' : 'This bank account already exists.',
        'Duplicate Bank Account'
      );
      return;
    }

    setIsSavingBank(true);
    try {
      const nowIso = new Date().toISOString();
      const parsedOpen = parseFloat(bankForm.openingBalance);
      const record: BankAccount = {
        id:
          editingBankAccount?.id ||
          generateCollisionFreeId(
            'BNK',
            bankAccounts.map((b) => b.id)
          ),
        bankName: cleanBank,
        accountName: bankForm.accountName.trim() || cleanBank,
        ...(bankForm.accountNumber.trim() ? { accountNumber: bankForm.accountNumber.trim() } : {}),
        ...(bankForm.iban.trim() ? { iban: bankForm.iban.trim() } : {}),
        channelTag: bankForm.channelTag,
        openingBalance: isNaN(parsedOpen) ? 0 : +parsedOpen.toFixed(3),
        isDefault: bankForm.isDefault,
        status: bankForm.isActive ? 'active' : 'inactive',
        ...(bankForm.notes.trim() ? { notes: bankForm.notes.trim() } : {}),
        createdAt: editingBankAccount?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      if (record.isDefault) {
        for (const other of bankAccounts) {
          if (other.id !== record.id && other.isDefault) {
            await onSaveBankAccount({ ...other, isDefault: false, updatedAt: nowIso });
          }
        }
      }
      await onSaveBankAccount(record);
      setIsBankModalOpen(false);
      setEditingBankAccount(null);
    } finally {
      setIsSavingBank(false);
    }
  };

  const handleConfirmDeleteBank = async () => {
    if (!deleteBankTarget || !onDeleteBankAccount) return;
    if (!canDeleteRecords) {
      setDeleteBankTarget(null);
      await rsAlert('Permission denied: You do not have permission to delete bank accounts.', 'Access Denied');
      return;
    }
    await onDeleteBankAccount(deleteBankTarget.id);
    if (selectedBankFilter === deleteBankTarget.id) setSelectedBankFilter('all');
    setDeleteBankTarget(null);
  };

  const handleOpenOpeningModal = async () => {
    if (!canManageSettings) {
      await rsAlert(
        'Permission denied: Only Shop Admin or authorized staff can change Opening Cash/Bank balances.',
        'Access Denied'
      );
      return;
    }
    setOpeningForm({
      openingCash: String(settings.openingCashBalance ?? 0),
      openingBank: String(settings.openingBankBalance ?? 0),
      startDate: settings.cashBankStartDate || '',
    });
    setIsOpeningModalOpen(true);
  };

  const handleSubmitOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) {
      await rsAlert(
        'Permission denied: You are not authorized to modify Opening Balances.',
        'Access Denied'
      );
      return;
    }
    const nextCash = parseFloat(openingForm.openingCash);
    const nextBank = parseFloat(openingForm.openingBank);
    const updated: ShopSettings = {
      ...settings,
      openingCashBalance: isNaN(nextCash) ? 0 : +nextCash.toFixed(3),
      openingBankBalance: isNaN(nextBank) ? 0 : +nextBank.toFixed(3),
      cashBankStartDate: openingForm.startDate.trim(),
      updatedAt: new Date().toISOString(),
    };
    await onUpdateSettings(updated);
    setIsOpeningModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (!canDeleteRecords) {
      setDeleteTarget(null);
      await rsAlert('Permission denied: You do not have permission to delete records.', 'Access Denied');
      return;
    }
    await onDeleteEntry(deleteTarget.id);
    setDeleteTarget(null);
  };

  const handleExportPdf = async () => {
    setIsExportingPdf(true);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const clean = sanitizePdfText;

      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageW, 38, 'F');
      doc.setFillColor(245, 158, 11);
      doc.rect(0, 38, pageW, 1.5, 'F');

      if (settings.logoUrl) {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
            img.src = settings.logoUrl!;
          });
          if (img.naturalWidth > 0) {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = 160;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(0, 0, 160, 160);
              ctx.drawImage(img, 6, 6, 148, 148);
              doc.addImage(canvas.toDataURL('image/png'), 'PNG', 12, 6, 26, 26);
            }
          }
        } catch {
          // ignore logo failure
        }
      }

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.text(clean(settings.shopName || 'QUICK LINE PHONE ACCESSORIES'), 42, 14);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      const regLine = [
        settings.crNumber ? `CR: ${clean(settings.crNumber)}` : '',
        settings.enableVat && settings.vatAccountNumber ? `VAT TRN: ${clean(settings.vatAccountNumber)}` : '',
        settings.phone ? `Tel: ${clean(settings.phone)}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      doc.text(clean(regLine), 42, 20);
      if (settings.address) {
        doc.text(clean(settings.address).slice(0, 72), 42, 25.5);
      }

      doc.setTextColor(251, 191, 36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('CASH & BANK STATEMENT', pageW - 12, 14, { align: 'right' });
      doc.setTextColor(226, 232, 240);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.text(
        clean(`Counting From: ${summary.startDate ? summary.startDate : 'All Time'}`),
        pageW - 12,
        20.5,
        { align: 'right' }
      );
      doc.text(clean(`Generated: ${todayIso}`), pageW - 12, 25.5, { align: 'right' });

      // Balance summary table
      autoTable(doc, {
        startY: 45,
        theme: 'grid',
        headStyles: {
          fillColor: [30, 58, 138],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 9,
        },
        styles: { fontSize: 9, cellPadding: 3 },
        columnStyles: {
          1: { halign: 'right', fontStyle: 'bold' },
          2: { halign: 'right', fontStyle: 'bold' },
          3: { halign: 'right', fontStyle: 'bold' },
        },
        head: [['Account Metric', 'Cash Drawer', 'Bank Account', 'Combined Total']],
        body: [
          [
            'Opening Balance',
            formatCurrency(summary.openingCash, currency),
            formatCurrency(summary.openingBank, currency),
            formatCurrency(summary.totalOpening, currency),
          ],
          [
            'Total Inflows (+)',
            `+${formatCurrency(summary.cashInflow, currency)}`,
            `+${formatCurrency(summary.bankInflow, currency)}`,
            `+${formatCurrency(summary.cashInflow + summary.bankInflow, currency)}`,
          ],
          [
            'Total Outflows (-)',
            `-${formatCurrency(summary.cashOutflow, currency)}`,
            `-${formatCurrency(summary.bankOutflow, currency)}`,
            `-${formatCurrency(summary.cashOutflow + summary.bankOutflow, currency)}`,
          ],
          [
            'CURRENT LIVE BALANCE',
            formatCurrency(summary.currentCashBalance, currency),
            formatCurrency(summary.currentBankBalance, currency),
            formatCurrency(summary.totalLiquidBalance, currency),
          ],
        ],
      });

      const afterSummaryY = ((doc as any).lastAutoTable?.finalY || 95) + 6;

      if (summary.bankAccounts.length > 0) {
        autoTable(doc, {
          startY: afterSummaryY,
          theme: 'grid',
          headStyles: {
            fillColor: [15, 23, 42],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 8.5,
          },
          styles: { fontSize: 8, cellPadding: 2.3 },
          columnStyles: {
            2: { halign: 'right' },
            3: { halign: 'right', textColor: [4, 120, 87] },
            4: { halign: 'right', textColor: [185, 28, 28] },
            5: { halign: 'right', fontStyle: 'bold' },
          },
          head: [['Bank Account', 'Channel / Acc #', 'Opening', 'Inflows (+)', 'Outflows (-)', 'Live Balance']],
          body: summary.bankAccounts.map((b) => [
            clean(`${b.account.bankName}${b.account.accountName ? ` (${b.account.accountName})` : ''}`),
            clean([b.account.channelTag, b.account.accountNumber].filter(Boolean).join(' - ') || '-'),
            formatCurrency(b.openingBalance, currency),
            `+${formatCurrency(b.inflow + b.transferIn, currency)}`,
            `-${formatCurrency(b.outflow + b.transferOut, currency)}`,
            formatCurrency(b.currentBalance, currency),
          ]),
        });
      }

      const afterBanksY = ((doc as any).lastAutoTable?.finalY || afterSummaryY) + 7;

      autoTable(doc, {
        startY: afterBanksY,
        theme: 'striped',
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8.5,
        },
        styles: { fontSize: 8, cellPadding: 2.3 },
        columnStyles: {
          0: { cellWidth: 23 },
          3: { halign: 'right' },
          4: { halign: 'right' },
        },
        head: [['Date', 'Details / Source', 'Channel / Bank', 'Cash (+/-)', 'Bank (+/-)']],
        body: visibleRows.slice(0, 120).map((r) => [
          clean(r.date),
          clean(`${r.title} (${r.subtitle})`).slice(0, 52),
          clean([r.channelLabel, r.bankName ? (r.toBankName ? `${r.bankName} -> ${r.toBankName}` : r.bankName) : ''].filter(Boolean).join(' | ')),
          r.cashDelta === 0
            ? '-'
            : `${r.cashDelta > 0 ? '+' : ''}${formatCurrency(r.cashDelta, currency)}`,
          r.channel === 'bank_to_bank' && r.displayAmount
            ? `Transfer ${formatCurrency(r.displayAmount, currency)}`
            : r.bankDelta === 0
            ? '-'
            : `${r.bankDelta > 0 ? '+' : ''}${formatCurrency(r.bankDelta, currency)}`,
        ]),
      });

      const pageCount = doc.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          clean(`${settings.shopName || 'Quick Line Phone Accessories'} - Cash & Bank Statement (Page ${i}/${pageCount})`),
          pageW / 2,
          pageH - 8,
          { align: 'center' }
        );
      }

      doc.save(`Cash-and-Bank-${todayIso}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportExcel = () => {
    exportWorkbookToExcel(`Cash-and-Bank-${todayIso}`, [
      {
        name: 'Cash & Bank Summary',
        headers: ['Metric', `Cash Drawer (${currency})`, `Bank Accounts (${currency})`, `Combined Total (${currency})`],
        rows: [
          ['Opening Balance', +summary.openingCash.toFixed(3), +summary.openingBank.toFixed(3), +summary.totalOpening.toFixed(3)],
          ['Total Inflows (+)', +summary.cashInflow.toFixed(3), +summary.bankInflow.toFixed(3), +(summary.cashInflow + summary.bankInflow).toFixed(3)],
          ['Total Outflows (-)', +summary.cashOutflow.toFixed(3), +summary.bankOutflow.toFixed(3), +(summary.cashOutflow + summary.bankOutflow).toFixed(3)],
          ['CURRENT LIVE BALANCE', +summary.currentCashBalance.toFixed(3), +summary.currentBankBalance.toFixed(3), +summary.totalLiquidBalance.toFixed(3)],
          ['Agent Hand Cash Held (Pending Handover)', +summary.totalAgentHandCashHeld.toFixed(3), 0, +summary.totalAgentHandCashHeld.toFixed(3)],
        ],
      },
      {
        name: 'Bank Accounts',
        headers: [
          'Bank Name',
          'Account Name',
          'Channel Tag',
          'Account No',
          'IBAN',
          `Opening (${currency})`,
          `Inflows (${currency})`,
          `Transfers In (${currency})`,
          `Outflows (${currency})`,
          `Transfers Out (${currency})`,
          `Live Balance (${currency})`,
          'Default',
          'Status',
        ],
        rows: [
          ...summary.bankAccounts.map((b) => [
            b.account.bankName,
            b.account.accountName || '',
            b.account.channelTag || '',
            b.account.accountNumber || '',
            b.account.iban || '',
            +b.openingBalance.toFixed(3),
            +b.inflow.toFixed(3),
            +b.transferIn.toFixed(3),
            +b.outflow.toFixed(3),
            +b.transferOut.toFixed(3),
            +b.currentBalance.toFixed(3),
            b.account.isDefault ? 'Yes' : 'No',
            b.account.status === 'inactive' ? 'Inactive' : 'Active',
          ]),
          ...(Math.abs(summary.unassignedBankBalance) > 0.0001
            ? [[
                'Unassigned / Opening Bank Reserve',
                'Legacy / Unlinked Entries',
                'General',
                '',
                '',
                +summary.unassignedBankOpening.toFixed(3),
                0,
                0,
                0,
                0,
                +summary.unassignedBankBalance.toFixed(3),
                'No',
                'System',
              ]]
            : []),
        ],
      },
      {
        name: 'Transaction Ledger',
        headers: [
          'Date',
          'Title',
          'Source',
          'Details',
          'Channel',
          'Bank / From Bank',
          'To Bank',
          `Cash Delta (${currency})`,
          `Bank Delta (${currency})`,
          `Transfer Amount (${currency})`,
        ],
        rows: visibleRows.map((r) => [
          r.date,
          r.title,
          r.source,
          r.subtitle,
          r.channelLabel,
          r.bankName || '',
          r.toBankName || '',
          +r.cashDelta.toFixed(3),
          +r.bankDelta.toFixed(3),
          +(r.displayAmount || 0).toFixed(3),
        ]),
      },
    ]);
  };

  return (
    <div className="space-y-6 pb-12 max-w-[1440px] mx-auto">
      {/* Top Action Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 text-slate-900">
            <Building2 className="w-5 h-5 text-blue-700 shrink-0" />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              {isBn ? 'ক্যাশ ড্রয়ার ও ব্যাংক হিসাব' : 'Shop Cash Drawer & Bank Accounts'}
            </h1>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 font-medium">
            <span>{isBn ? 'লাইভ দোকানের ব্যালেন্স' : 'Live Shop Balance'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {summary.startDate
                ? `${isBn ? 'হিসাব শুরু:' : 'Counting from:'} ${summary.startDate}`
                : isBn
                ? 'সময়কাল: সবসময়ের হিসাব (All Time)'
                : 'Counting from: All Time'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{currency}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canManageSettings && (
            <button
              type="button"
              onClick={handleOpenOpeningModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Settings2 className="w-4 h-4 text-slate-600" />
              <span>{isBn ? 'শুরুর ব্যালেন্স' : 'Opening Balance'}</span>
            </button>
          )}

          {onSaveBankAccount && canManageSettings && (
            <button
              type="button"
              onClick={openNewBankModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Landmark className="w-4 h-4 text-blue-700" />
              <span>{isBn ? '+ ব্যাংক অ্যাকাউন্ট যোগ' : '+ Add Bank Account'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-blue-700" />
            <span>{isExportingPdf ? 'Generating...' : isBn ? 'PDF ডাউনলোড' : 'Export PDF'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
            <span>{isBn ? 'Excel (.xlsx)' : 'Export Excel'}</span>
          </button>

          <button
            type="button"
            onClick={() => openNewEntryModal('cash_to_bank')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isBn ? 'ক্যাশ / ব্যাংক এন্ট্রি' : 'Add Entry / Transfer'}</span>
          </button>
        </div>
      </div>

      {/* Sub-Navigation Switcher + BenefitPay / Pending / PDC Alert Strip */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveSubTab('overview')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'overview'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Landmark className="w-3.5 h-3.5 text-blue-700" />
            <span>{isBn ? 'ব্যাংক ও ক্যাশ লেজার' : 'Overview & Ledger'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('settlements')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'settlements'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 text-amber-600" />
            <span>{isBn ? 'পেন্ডিং কার্ড / ব্যাংক সেটেলমেন্ট' : 'Pending Card & Bank Settlements'}</span>
            {summary.pendingSettlements.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-amber-100 text-amber-800 border border-amber-200">
                {summary.pendingSettlements.length} · {formatCurrency(summary.pendingSettlementTotal, currency)}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('pdc')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeSubTab === 'pdc'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5 text-indigo-600" />
            <span>{isBn ? 'চেক (PDC) রেজিস্টার' : 'Cheque (PDC) Register'}</span>
            {pendingPdcCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  summary.pdcDueOrOverdueCount > 0
                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                    : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                }`}
              >
                {pendingPdcCount}
                {summary.pdcDueOrOverdueCount > 0 ? ` (${summary.pdcDueOrOverdueCount} due)` : ''}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
            <Zap className="w-3.5 h-3.5 text-emerald-600" />
            {isBn
              ? 'BenefitPay = সাথে সাথে ব্যাংকে জমা'
              : 'BenefitPay = Instant Bank Deposit'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3.5 h-3.5 text-amber-600" />
            {isBn
              ? 'Card/POS ও Bank Transfer = সেটেল না করা পর্যন্ত পেন্ডিং'
              : 'Card / Bank Transfer = Pending Until Settled'}
          </span>
        </div>
      </div>

      {activeSubTab === 'overview' && (
      <>
      {/* Hero Live Balances Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Card 1: Cash Drawer */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Wallet className="w-4 h-4 text-emerald-700" />
                <span>{isBn ? 'দোকানের ক্যাশ ড্রয়ার (Cash Drawer)' : 'Shop Cash Drawer'}</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {isBn ? 'নগদ টাকা' : 'Physical Cash'}
              </span>
            </div>

            <div
              className={`mt-3 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight ${
                summary.currentCashBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {formatCurrency(summary.currentCashBalance, currency)}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
              <span>
                {isBn ? 'শুরু' : 'Open'}: {formatCurrency(summary.openingCash, currency)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700">
                + {formatCurrency(summary.cashInflow, currency)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-700">
                - {formatCurrency(summary.cashOutflow, currency)}
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
            <button
              type="button"
              onClick={() => openNewEntryModal('cash_to_bank')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>{isBn ? 'ব্যাংকে জমা দিন' : 'Deposit to Bank'}</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEntryModal('cash_in')}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isBn ? 'ক্যাশ এন্ট্রি' : 'Cash +/-'}</span>
            </button>
          </div>
        </div>

        {/* Card 2: Bank Account */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <Landmark className="w-4 h-4 text-blue-700" />
                <span>{isBn ? 'ব্যাংক ও BenefitPay ব্যালেন্স' : 'Bank & BenefitPay Balance'}</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                {isBn ? 'ডিজিটাল ও ব্যাংক' : 'Bank + Card + BenefitPay'}
              </span>
            </div>

            <div
              className={`mt-3 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight ${
                summary.currentBankBalance >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {formatCurrency(summary.currentBankBalance, currency)}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
              <span>
                {isBn ? 'শুরু' : 'Open'}: {formatCurrency(summary.openingBank, currency)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-700">
                + {formatCurrency(summary.bankInflow, currency)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-700">
                - {formatCurrency(summary.bankOutflow, currency)}
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2">
            <button
              type="button"
              onClick={() => openNewEntryModal('bank_to_cash')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'ব্যাংক থেকে ক্যাশ তুলুন' : 'Withdraw to Cash'}</span>
            </button>
            <button
              type="button"
              onClick={() => openNewEntryModal('bank_out')}
              className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isBn ? 'ব্যাংক এন্ট্রি' : 'Bank +/-'}</span>
            </button>
          </div>
        </div>

        {/* Card 3: Combined Total & Reconciliation Toggle */}
        <div className="bg-slate-900 text-white rounded-2xl border border-slate-800 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <ArrowLeftRight className="w-4 h-4 text-amber-400" />
                <span>{isBn ? 'মোট নগদ + ব্যাংক তহবিল' : 'Total Shop Funds (Cash + Bank)'}</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                {summary.ledgerRows.length} {isBn ? 'লেনদেন' : 'entries'}
              </span>
            </div>

            <div className="mt-3 text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-white">
              {formatCurrency(summary.totalLiquidBalance, currency)}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 font-mono tabular-nums">
              <span>
                {isBn ? 'ক্যাশ' : 'Cash'}: {formatCurrency(summary.currentCashBalance, currency)}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {isBn ? 'ব্যাংক' : 'Bank'}: {formatCurrency(summary.currentBankBalance, currency)}
              </span>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-300 leading-snug">
              {isBn
                ? 'Owner Handover বাদ দিয়ে হিসাব দেখান'
                : 'Deduct Owner Handover settlements'}
            </span>
            <button
              type="button"
              onClick={() => setIncludeHandovers((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                includeHandovers
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {includeHandovers ? (isBn ? 'চালু (ON)' : 'Included') : isBn ? 'বন্ধ (OFF)' : 'Excluded'}
            </button>
          </div>
        </div>
      </div>

      {/* Agent Hand Cash Held Alert Strip (when Field Agents hold cash not yet handed over) */}
      {summary.totalAgentHandCashHeld > 0.001 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div className="flex items-center gap-2.5 text-amber-950">
            <Users className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>
                {isBn
                  ? 'ফিল্ড সেলস এজেন্টের হাতে থাকা নগদ (হ্যান্ডওভার বাকি):'
                  : 'Field Agent Hand Cash Pending Handover:'}
              </strong>{' '}
              {isBn
                ? 'এই টাকা এজেন্টদের হাতে রয়েছে; হ্যান্ডওভার করলে ক্যাশ ড্রয়ার বা ব্যাংক অ্যাকাউন্টে যোগ হবে।'
                : 'Collected in cash by field agents; will enter Drawer or Bank when handed over in Field Sale Agents.'}
            </span>
          </div>
          <span className="font-mono tabular-nums font-extrabold text-sm text-amber-900 shrink-0">
            {formatCurrency(summary.totalAgentHandCashHeld, currency)}
          </span>
        </div>
      )}

      {/* Individual Bank Accounts Portfolio Section */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-blue-700" />
              <span>
                {isBn
                  ? `ব্যাংক অ্যাকাউন্টসমূহ (${summary.bankAccounts.length})`
                  : `Bank Accounts Portfolio (${summary.bankAccounts.length})`}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isBn
                ? 'কোন ব্যাংকে কত টাকা আছে দেখুন, নতুন ব্যাংক যোগ করুন বা ব্যাংক-টু-ব্যাংক ট্রান্সফার করুন'
                : 'Track live balances per bank account, assign default channels, or transfer funds between banks'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {summary.bankAccounts.length >= 2 && (
              <button
                type="button"
                onClick={() => openNewEntryModal('bank_to_bank')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-700" />
                <span>{isBn ? 'ব্যাংক ⇄ ব্যাংক' : 'Bank ⇄ Bank'}</span>
              </button>
            )}
            {onSaveBankAccount && canManageSettings && (
              <button
                type="button"
                onClick={openNewBankModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? '+ ব্যাংক অ্যাকাউন্ট' : '+ Add Bank Account'}</span>
              </button>
            )}
          </div>
        </div>

        {summary.bankAccounts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">
              {isBn
                ? 'এখনো কোনো আলাদা ব্যাংক অ্যাকাউন্ট যুক্ত করা হয়নি। একটি ব্যাংক (যেমন: NBB, BBK, BenefitPay Wallet) যোগ করুন যাতে প্রতি ব্যাংকে কত টাকা আছে আলাদাভাবে দেখা যায়।'
                : 'No individual bank accounts configured yet. Add your bank accounts (e.g. NBB, BBK, BisB, BenefitPay) to track exact balances per bank.'}
            </p>
            {onSaveBankAccount && canManageSettings && (
              <button
                type="button"
                onClick={openNewBankModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? 'প্রথম ব্যাংক অ্যাকাউন্ট যোগ করুন' : 'Add First Bank Account'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {summary.bankAccounts.map((b) => {
              const isSelectedFilter = selectedBankFilter === b.account.id;
              return (
                <div
                  key={b.account.id}
                  className={`rounded-xl border p-4 flex flex-col justify-between transition-colors ${
                    isSelectedFilter
                      ? 'border-blue-600 bg-blue-50/50'
                      : 'border-slate-200 bg-slate-50/40 hover:bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-bold text-slate-900 truncate">
                            {b.account.bankName}
                          </span>
                          {b.account.isDefault && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-600" />
                              Default
                            </span>
                          )}
                          {b.account.status === 'inactive' && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {[
                            b.account.accountName,
                            b.account.channelTag,
                            b.account.accountNumber ? `••••${b.account.accountNumber.slice(-4)}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>

                      {canManageSettings && onSaveBankAccount && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditBankModal(b.account)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                            title="Edit bank account"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && onDeleteBankAccount && (
                            <button
                              type="button"
                              onClick={() => setDeleteBankTarget(b.account)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                              title="Delete bank account"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      className={`mt-3 text-xl font-bold font-mono tabular-nums ${
                        b.currentBalance >= 0 ? 'text-blue-900' : 'text-rose-700'
                      }`}
                    >
                      {formatCurrency(b.currentBalance, currency)}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                      <span>Open: {formatCurrency(b.openingBalance, currency)}</span>
                      <span className="text-emerald-700">
                        +{formatCurrency(b.inflow + b.transferIn, currency)}
                      </span>
                      <span className="text-rose-700">
                        -{formatCurrency(b.outflow + b.transferOut, currency)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-400 truncate font-mono">
                      {b.account.iban || b.account.notes || b.account.id}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedBankFilter((prev) =>
                          prev === b.account.id ? 'all' : b.account.id
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg font-semibold cursor-pointer whitespace-nowrap ${
                        isSelectedFilter
                          ? 'bg-blue-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {isSelectedFilter
                        ? isBn
                          ? 'ফিল্টার সরান'
                          : 'Clear Filter'
                        : isBn
                        ? 'লেনদেন দেখুন'
                        : 'Filter Ledger'}
                    </button>
                  </div>
                </div>
              );
            })}

            {Math.abs(summary.unassignedBankBalance) > 0.001 && (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 flex flex-col justify-between">
                <div>
                  <div className="text-sm font-bold text-slate-800">
                    {isBn ? 'অন্যান্য / আন-অ্যাসাইন্ড ব্যাংক রিজার্ভ' : 'Unassigned / Legacy Bank Reserve'}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {isBn
                      ? 'শুরুর সাধারণ ব্যাংক ব্যালেন্স বা ব্যাংক-বিহীন এন্ট্রি'
                      : 'Settings Opening Bank + entries before a default bank was set'}
                  </div>
                  <div className="mt-3 text-xl font-bold font-mono tabular-nums text-slate-900">
                    {formatCurrency(summary.unassignedBankBalance, currency)}
                  </div>
                </div>
                <div className="mt-3 pt-2 border-t border-slate-200 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedBankFilter((prev) =>
                        prev === '__unassigned__' ? 'all' : '__unassigned__'
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      selectedBankFilter === '__unassigned__'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-700'
                    }`}
                  >
                    {selectedBankFilter === '__unassigned__' ? 'Clear Filter' : 'Filter Ledger'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Detailed Breakdown Grid: Cash Drawer vs Bank Account */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Cash Drawer Breakdown */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {isBn ? 'ক্যাশ ড্রয়ার বিস্তারিত হিসাব' : 'Cash Drawer Breakdown'}
              </h2>
              <p className="text-xs text-slate-500">
                {isBn ? 'সব নগদ জমা ও নগদ খরচ' : 'Realized counter cash inflows and drawer outflows'}
              </p>
            </div>
            <span className="text-sm font-bold font-mono tabular-nums text-emerald-700">
              {formatCurrency(summary.currentCashBalance, currency)}
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs flex-1">
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>{isBn ? 'শুরুর ক্যাশ (Opening Cash)' : 'Opening Cash Balance'}</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatCurrency(summary.openingCash, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>{isBn ? 'কাউন্টার POS নগদ বিক্রি' : 'Counter POS Sales (Cash)'}</span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.posCashIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ফিল্ড এজেন্ট ক্যাশ হ্যান্ডওভার (+)' : 'Agent Cash Handovers to Drawer (+)'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.agentHandoverCashIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ব্যালেন্স ট্রান্সফার ও রিচার্জ (Cash)' : 'Balance Transfers & Recharge (Cash)'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.transferCashIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn
                  ? 'সার্ভিসিং, বাকি আদায় ও অ্যাডভান্স (Cash)'
                  : 'Repairs, Manual Dues & Advances (Cash)'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.repairCashIn + summary.dueAndAdvanceCashIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ব্যাংক থেকে তোলা ও ম্যানুয়াল ক্যাশ জমা' : 'Withdrawn from Bank & Manual Cash In'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.bankToCashIn + summary.manualCashIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>{isBn ? 'দোকানের খরচ (Cash Expenses)' : 'Shop Expenses Paid in Cash'}</span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                - {formatCurrency(summary.expensesCashOut, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn
                  ? 'স্টক ক্রয়, পুরাতন ফোন ও কনসাইনমেন্ট (Cash)'
                  : 'Stock Purchases, Used Phones & Consignments (Cash)'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                -{' '}
                {formatCurrency(
                  summary.purchasesCashOut + summary.usedPhoneCashOut + summary.consignmentCashOut,
                  currency
                )}
              </span>
            </div>
            {includeHandovers && (
              <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
                <span>
                  {isBn
                    ? 'মালিক হ্যান্ডওভার ও হ্যান্ডওভার পারচেজ (Cash)'
                    : 'Owner Handover Purchases & Cash Settled'}
                </span>
                <span className="font-mono tabular-nums text-rose-700 font-semibold">
                  -{' '}
                  {formatCurrency(
                    summary.handoverPurchasesCashOut + summary.ownerHandoverCashOut,
                    currency
                  )}
                </span>
              </div>
            )}
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'নগদ রিফান্ড ও ক্রেডিট নোট (Cash)' : 'Cash Refunds & Credit Notes'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                - {formatCurrency(summary.refundCashOut, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ব্যাংকে জমা দেওয়া ও ম্যানুয়াল ক্যাশ খরচ' : 'Deposited to Bank & Manual Cash Out'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                - {formatCurrency(summary.cashToBankOut + summary.manualCashOut, currency)}
              </span>
            </div>
            <div className="px-5 py-3 flex items-center justify-between bg-slate-50 font-bold text-slate-900">
              <span>{isBn ? 'বর্তমান ক্যাশ ড্রয়ার ব্যালেন্স' : 'Net Cash Drawer Balance'}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(summary.currentCashBalance, currency)}
              </span>
            </div>
          </div>
        </div>

        {/* Bank Account Breakdown */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                {isBn ? 'ব্যাংক ও ডিজিটাল পেমেন্ট হিসাব' : 'Bank Account Breakdown'}
              </h2>
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'BenefitPay, কার্ড, ব্যাংক ট্রান্সফার, এজেন্ট জমা, চেক ও খরচ'
                  : 'POS bank inflows, deposits, cleared PDCs & bank outflows'}
              </p>
            </div>
            <span className="text-sm font-bold font-mono tabular-nums text-blue-700">
              {formatCurrency(summary.currentBankBalance, currency)}
            </span>
          </div>

          <div className="divide-y divide-slate-100 text-xs flex-1">
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>{isBn ? 'শুরুর ব্যাংক ব্যালেন্স (সব ব্যাংকসহ)' : 'Total Opening Bank Balance'}</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatCurrency(summary.openingBank, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>{isBn ? 'POS বিক্রি (BenefitPay / কার্ড / ব্যাংক)' : 'POS Sales (BenefitPay / Card / Bank)'}</span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.posBankIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn
                  ? 'সার্ভিসিং, ব্যালেন্স ট্রান্সফার, বাকি ও অ্যাডভান্স (Bank)'
                  : 'Repairs, Balance Transfers, Dues & Advances (Bank)'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.repairBankIn + summary.transferBankIn + summary.dueAndAdvanceBankIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'এজেন্ট জমা, ক্যাশ জমা ও ম্যানুয়াল ব্যাংক (+)' : 'Agent Handovers, Cash Deposits & Manual Bank In'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.agentHandoverBankIn + summary.cashToBankIn + summary.manualBankIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ক্লিয়ার হওয়া চেক (PDC) জমা (+)' : 'Cleared PDC Cheques Deposited'}
              </span>
              <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                + {formatCurrency(summary.pdcClearedBankIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2 bg-blue-50/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="font-medium">
                {isBn ? 'চ্যানেল ভাগ (উপরের জমার ভেতরে):' : 'Channel Mix (included in inflows above):'}
              </span>
              <span className="font-mono tabular-nums text-slate-700">
                BenefitPay: {formatCurrency(summary.benefitPayIn, currency)} · Card: {formatCurrency(summary.cardIn, currency)} · Transfer: {formatCurrency(summary.bankTransferOnlineIn, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'দোকানের খরচ (ব্যাংক / BenefitPay থেকে)' : 'Shop Expenses Paid via Bank'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                - {formatCurrency(summary.expensesBankOut, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn
                  ? 'স্টক ক্রয়, পুরাতন ফোন ও কনসাইনমেন্ট (Bank)'
                  : 'Stock Purchases, Used Phones & Consignments (Bank)'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                -{' '}
                {formatCurrency(
                  summary.purchasesBankOut + summary.usedPhoneBankOut + summary.consignmentBankOut,
                  currency
                )}
              </span>
            </div>
            {includeHandovers && (
              <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
                <span>
                  {isBn
                    ? 'মালিক হ্যান্ডওভার ও হ্যান্ডওভার পারচেজ (Bank)'
                    : 'Owner Handover Purchases & Bank Settled'}
                </span>
                <span className="font-mono tabular-nums text-rose-700 font-semibold">
                  -{' '}
                  {formatCurrency(
                    summary.handoverPurchasesBankOut + summary.ownerHandoverBankOut,
                    currency
                  )}
                </span>
              </div>
            )}
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ব্যাংক রিফান্ড, ক্রেডিট নোট ও ইস্যুড চেক (PDC)' : 'Bank Refunds, Credit Notes & Cleared PDCs'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                - {formatCurrency(summary.refundBankOut + summary.pdcClearedBankOut, currency)}
              </span>
            </div>
            <div className="px-5 py-2.5 flex items-center justify-between text-slate-600">
              <span>
                {isBn ? 'ব্যাংক থেকে ক্যাশে তোলা ও অন্যান্য ব্যাংক খরচ' : 'Withdrawn to Cash & Manual Bank Out'}
              </span>
              <span className="font-mono tabular-nums text-rose-700 font-semibold">
                - {formatCurrency(summary.bankToCashOut + summary.manualBankOut, currency)}
              </span>
            </div>
            <div className="px-5 py-3 flex items-center justify-between bg-slate-50 font-bold text-slate-900">
              <span>{isBn ? 'বর্তমান মোট ব্যাংক ব্যালেন্স' : 'Net Bank Account Balance'}</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(summary.currentBankBalance, currency)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Cash & Bank Ledger Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                {isBn ? 'ক্যাশ ও ব্যাংকের সব লেনদেন (Ledger)' : 'Cash & Bank Transaction Ledger'}
              </h2>
              <p className="text-xs text-slate-500">
                {isBn
                  ? `${visibleRows.length} টি লেনদেন · নেট ক্যাশ: ${formatCurrency(filteredCashNet, currency)} · নেট ব্যাংক: ${formatCurrency(filteredBankNet, currency)}`
                  : `${visibleRows.length} transactions · Net Cash: ${formatCurrency(filteredCashNet, currency)} · Net Bank: ${formatCurrency(filteredBankNet, currency)}`}
              </p>
            </div>

            {/* Channel Filter Tabs */}
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {(
                [
                  { id: 'all', labelEn: 'All', labelBn: 'সব' },
                  { id: 'cash', labelEn: 'Cash Drawer', labelBn: 'শুধু ক্যাশ' },
                  { id: 'bank', labelEn: 'Bank Account', labelBn: 'শুধু ব্যাংক' },
                  { id: 'transfer', labelEn: 'Cash ⇄ Bank', labelBn: 'ট্রান্সফার' },
                  { id: 'manual', labelEn: 'Manual Entries', labelBn: 'ম্যানুয়াল' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLedgerFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    ledgerFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? tab.labelBn : tab.labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Search & Period Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isBn
                    ? 'নাম, ইনভয়েস নং, ব্যাংক, BenefitPay বা নোট দিয়ে খুঁজুন...'
                    : 'Search customer, invoice no, bank account, BenefitPay, or note...'
                }
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50/50"
              />
            </div>

            {bankAccounts.length > 0 && (
              <select
                value={selectedBankFilter}
                onChange={(e) => setSelectedBankFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-semibold text-slate-700 shrink-0"
              >
                <option value="all">{isBn ? 'সকল ব্যাংক অ্যাকাউন্ট' : 'All Bank Accounts'}</option>
                {bankAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.bankName}
                    {acc.accountName ? ` (${acc.accountName})` : ''}
                  </option>
                ))}
                <option value="__unassigned__">
                  {isBn ? 'আন-অ্যাসাইন্ড ব্যাংক এন্ট্রি' : 'Unassigned Bank Entries'}
                </option>
              </select>
            )}

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
              {(
                [
                  { id: 'all', label: isBn ? 'সব তারিখ' : 'All Dates' },
                  { id: 'today', label: isBn ? 'আজ' : 'Today' },
                  { id: 'month', label: isBn ? 'এই মাস' : 'This Month' },
                  { id: 'custom', label: isBn ? 'তারিখ বাছুন' : 'Custom' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPeriodFilter(p.id)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    periodFilter === p.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {periodFilter === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs shrink-0">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <input
                  type="date"
                  value={customFromDate}
                  onChange={(e) => setCustomFromDate(e.target.value)}
                  className="px-2 py-1.5 border border-slate-200 rounded-lg font-mono text-xs"
                />
                <span className="text-slate-400">-</span>
                <input
                  type="date"
                  value={customToDate}
                  onChange={(e) => setCustomToDate(e.target.value)}
                  className="px-2 py-1.5 border border-slate-200 rounded-lg font-mono text-xs"
                />
              </div>
            )}
          </div>
        </div>

        {visibleRows.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-700">
              {isBn
                ? 'এই ফিল্টারে কোনো ক্যাশ বা ব্যাংক লেনদেন পাওয়া যায়নি।'
                : 'No Cash or Bank transactions match the current filter.'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {isBn
                ? 'POS বিক্রি, ক্রয়, খরচ বা ম্যানুয়াল ব্যাংক জমা এন্ট্রি করলে এখানে সাথে সাথে হিসাব যুক্ত হবে।'
                : 'POS sales, purchases, expenses, or manual cash/bank deposits added will appear here automatically.'}
            </p>
            <button
              type="button"
              onClick={() => openNewEntryModal('cash_to_bank')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isBn ? 'প্রথম এন্ট্রি যোগ করুন' : 'Add Cash / Bank Entry'}</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-4 whitespace-nowrap">{isBn ? 'তারিখ' : 'Date'}</th>
                  <th className="py-2.5 px-4">{isBn ? 'বিবরণ ও উৎস' : 'Details / Source'}</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">{isBn ? 'মাধ্যম / ব্যাংক' : 'Channel / Bank'}</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    {isBn ? 'ক্যাশ (+/-)' : 'Cash (+/-)'}
                  </th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">
                    {isBn ? 'ব্যাংক (+/-)' : 'Bank (+/-)'}
                  </th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">{isBn ? 'একশন' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleRows.slice(0, 250).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.date}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{row.title}</div>
                      <div className="text-[11px] text-slate-500">{row.subtitle}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 font-medium">
                      <div>{row.channelLabel}</div>
                      {row.bankName && (
                        <div className="text-[10.5px] text-blue-700 font-semibold">
                          {row.toBankName ? `${row.bankName} → ${row.toBankName}` : row.bankName}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap font-semibold">
                      {row.cashDelta === 0 ? (
                        <span className="text-slate-300">-</span>
                      ) : row.cashDelta > 0 ? (
                        <span className="text-emerald-700">
                          + {formatCurrency(row.cashDelta, currency)}
                        </span>
                      ) : (
                        <span className="text-rose-700">
                          - {formatCurrency(Math.abs(row.cashDelta), currency)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap font-semibold">
                      {row.channel === 'bank_to_bank' && row.displayAmount ? (
                        <span className="text-indigo-700">
                          ⇄ {formatCurrency(row.displayAmount, currency)}
                        </span>
                      ) : row.bankDelta === 0 ? (
                        <span className="text-slate-300">-</span>
                      ) : row.bankDelta > 0 ? (
                        <span className="text-blue-700">
                          + {formatCurrency(row.bankDelta, currency)}
                        </span>
                      ) : (
                        <span className="text-rose-700">
                          - {formatCurrency(Math.abs(row.bankDelta), currency)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {row.rawEntry ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditEntryModal(row.rawEntry!)}
                            className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 cursor-pointer"
                            title="Edit entry"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(row.rawEntry!)}
                              className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-500 hover:text-rose-700 cursor-pointer"
                              title="Delete entry"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">Auto</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </>
      )}

      {/* TAB 2: PENDING CARD / POS & BANK TRANSFER SETTLEMENTS */}
      {activeSubTab === 'settlements' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span>{isBn ? 'মোট পেন্ডিং সেটেলমেন্ট' : 'Total Pending Settlement'}</span>
                <Clock className="w-4 h-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-amber-950">
                {formatCurrency(summary.pendingSettlementTotal, currency)}
              </div>
              <div className="mt-1 text-[11px] text-amber-800">
                {summary.pendingSettlements.length} {isBn ? 'টি লেনদেন ব্যাংকে জমার অপেক্ষায়' : 'payments awaiting bank clearance'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-slate-600">
                {isBn ? 'কার্ড / POS মেশিন পেন্ডিং' : 'Pending Card / POS'}
              </div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {formatCurrency(
                  summary.pendingSettlements
                    .filter((i) => i.paymentMethod === 'Card')
                    .reduce((s, i) => s + i.amount, 0),
                  currency
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {summary.pendingSettlements.filter((i) => i.paymentMethod === 'Card').length} transactions
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-slate-600">
                {isBn ? 'ব্যাংক ট্রান্সফার পেন্ডিং' : 'Pending Bank Transfers'}
              </div>
              <div className="mt-2 text-2xl font-black font-mono tabular-nums text-slate-900">
                {formatCurrency(
                  summary.pendingSettlements
                    .filter((i) => i.paymentMethod === 'Bank Transfer')
                    .reduce((s, i) => s + i.amount, 0),
                  currency
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {summary.pendingSettlements.filter((i) => i.paymentMethod === 'Bank Transfer').length} transactions
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  {isBn
                    ? 'কার্ড (POS) ও ব্যাংক ট্রান্সফার পেন্ডিং তালিকা'
                    : 'Card / POS & Bank Transfer Pending Queue'}
                </h2>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'ব্যাংকে টাকা ঢুকলে "Settle to Bank" দিন; এতে ব্যাংক ব্যালেন্স, ডে-বুক ও ব্যাংক ফি খরচ স্বয়ংক্রিয়ভাবে আপডেট হবে।'
                    : 'Payments stay pending until settled into your selected bank account (updates Bank Balance, Day Book & Fee Expense).'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedSettlementKeys.length > 0 && onSettlePendingPayments && (
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = summary.pendingSettlements.filter((item) =>
                        selectedSettlementKeys.includes(item.key)
                      );
                      openSettlementModal(chosen);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Settle Selected ({selectedSettlementKeys.length}) ·{' '}
                      {formatCurrency(
                        summary.pendingSettlements
                          .filter((i) => selectedSettlementKeys.includes(i.key))
                          .reduce((s, i) => s + i.amount, 0),
                        currency
                      )}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={settlementSearch}
                  onChange={(e) => setSettlementSearch(e.target.value)}
                  placeholder="Search invoice, customer, phone, preferred bank..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl">
                {(['all', 'Card', 'Bank Transfer'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSettlementMethodFilter(m)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      settlementMethodFilter === m
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {m === 'all' ? 'All Pending' : m}
                  </button>
                ))}
              </div>
            </div>

            {filteredPendingSettlements.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <p className="text-sm font-bold text-slate-800">
                  {isBn
                    ? 'কোনো পেন্ডিং কার্ড বা ব্যাংক ট্রান্সফার বাকি নেই!'
                    : 'All Card & Bank Transfer payments are settled!'}
                </p>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'নতুন Card বা Bank Transfer বিক্রি হলে সেটেলমেন্টের জন্য এখানে দেখাবে।'
                    : 'New Card/POS or Bank Transfer payments will appear here until settled into a bank account.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                      <th className="py-2.5 px-3 w-10">
                        <input
                          type="checkbox"
                          checked={
                            filteredPendingSettlements.length > 0 &&
                            filteredPendingSettlements.every((i) =>
                              selectedSettlementKeys.includes(i.key)
                            )
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedSettlementKeys(
                                filteredPendingSettlements.map((i) => i.key)
                              );
                            } else {
                              setSelectedSettlementKeys([]);
                            }
                          }}
                          className="rounded border-slate-300"
                        />
                      </th>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Reference &amp; Source</th>
                      <th className="py-2.5 px-3">Customer / Party</th>
                      <th className="py-2.5 px-3">Method</th>
                      <th className="py-2.5 px-3">Preferred Bank</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPendingSettlements.map((item) => {
                      const isChecked = selectedSettlementKeys.includes(item.key);
                      return (
                        <tr key={item.key} className="hover:bg-amber-50/30">
                          <td className="py-2.5 px-3">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedSettlementKeys((prev) => [...prev, item.key]);
                                } else {
                                  setSelectedSettlementKeys((prev) =>
                                    prev.filter((k) => k !== item.key)
                                  );
                                }
                              }}
                              className="rounded border-slate-300"
                            />
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                            {item.date}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">{item.recordId}</div>
                            <div className="text-[11px] text-slate-500">{item.subtitle}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800">{item.customerName}</div>
                            {item.customerPhone && (
                              <div className="text-[11px] text-slate-500">{item.customerPhone}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold ${
                                item.paymentMethod === 'Card'
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {item.paymentMethod}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600">
                            {item.preferredBankName || (
                              <span className="text-slate-400">Any Active Bank</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800">
                            {formatCurrency(item.amount, currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {onSettlePendingPayments && (
                              <button
                                type="button"
                                onClick={() => openSettlementModal([item])}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Settle to Bank</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: CHEQUE (PDC) REGISTER */}
      {activeSubTab === 'pdc' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-slate-500">
                {isBn ? 'গ্রাহক থেকে পাওয়া পেন্ডিং চেক (+)' : 'Pending Received PDC (+)'}
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-emerald-700">
                {formatCurrency(summary.pdcPendingReceivedTotal, currency)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {pdcCheques.filter((c) => c.direction === 'received' && c.status === 'pending').length}{' '}
                cheques receivable
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-slate-500">
                {isBn ? 'সাপ্লায়ারকে দেওয়া পেন্ডিং চেক (-)' : 'Pending Issued PDC (-)'}
              </div>
              <div className="mt-2 text-2xl font-black font-mono text-rose-700">
                {formatCurrency(summary.pdcPendingIssuedTotal, currency)}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {pdcCheques.filter((c) => c.direction === 'issued' && c.status === 'pending').length}{' '}
                cheques payable
              </div>
            </div>

            <div
              className={`border rounded-2xl p-4 ${
                summary.pdcDueOrOverdueCount > 0
                  ? 'bg-rose-50 border-rose-200'
                  : 'bg-white border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>{isBn ? 'আজ / মেয়াদোত্তীর্ণ চেক' : 'Due Today / Overdue'}</span>
                {summary.pdcDueOrOverdueCount > 0 && (
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                )}
              </div>
              <div
                className={`mt-2 text-2xl font-black font-mono ${
                  summary.pdcDueOrOverdueCount > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {summary.pdcDueOrOverdueCount}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                {isBn ? 'ক্লিয়ার করার জন্য প্রস্তুত' : 'Ready for bank deposit/clearance'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-slate-500">
                {isBn ? 'ক্লিয়ার হওয়া চেক (ব্যাংক ইন/আউট)' : 'Cleared PDC Volume'}
              </div>
              <div className="mt-2 text-sm font-bold font-mono space-y-0.5">
                <div className="text-emerald-700">
                  In: +{formatCurrency(summary.pdcClearedBankIn, currency)}
                </div>
                <div className="text-rose-700">
                  Out: -{formatCurrency(summary.pdcClearedBankOut, currency)}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  {isBn ? 'পোস্ট-ডেটেড চেক (PDC) রেজিস্টার' : 'Post-Dated Cheque (PDC) Register'}
                </h2>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'চেক ক্লিয়ার করলে সরাসরি নির্বাচিত ব্যাংক ব্যালেন্স, পার্টি লেজার, বিল/ক্রয় বাকি ও ডে-বুকে আপডেট হয়।'
                    : 'Track received & issued cheques with due dates; clearing automatically updates Bank Balance, Party Ledger & Day Book.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportPdcPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-blue-700" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPdcExcel}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Excel (.xlsx)</span>
                </button>
                {onSavePdcCheque && (
                  <button
                    type="button"
                    onClick={() => openNewPdcModal('received')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{isBn ? '+ নতুন চেক (PDC) যোগ' : '+ Add Cheque (PDC)'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-col md:flex-row md:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={pdcSearch}
                  onChange={(e) => setPdcSearch(e.target.value)}
                  placeholder="Search cheque #, party name, drawer bank, ref ID..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <select
                value={pdcDirectionFilter}
                onChange={(e) => setPdcDirectionFilter(e.target.value as any)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-semibold text-slate-700"
              >
                <option value="all">All Directions</option>
                <option value="received">Received (Customer)</option>
                <option value="issued">Issued (Supplier)</option>
              </select>

              <select
                value={pdcStatusFilter}
                onChange={(e) => setPdcStatusFilter(e.target.value as any)}
                className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white font-semibold text-slate-700"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="cleared">Cleared</option>
                <option value="bounced">Bounced</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            {filteredPdcCheques.length === 0 ? (
              <div className="p-10 text-center space-y-2.5">
                <FileCheck2 className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  {isBn ? 'কোনো চেক (PDC) পাওয়া যায়নি।' : 'No PDC cheques found.'}
                </p>
                {onSavePdcCheque && (
                  <button
                    type="button"
                    onClick={() => openNewPdcModal('received')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Record First Cheque</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                      <th className="py-2.5 px-3">Cheque # / Bank</th>
                      <th className="py-2.5 px-3">Direction</th>
                      <th className="py-2.5 px-3">Party &amp; Ref</th>
                      <th className="py-2.5 px-3">Issue / Due Date</th>
                      <th className="py-2.5 px-3">Target Shop Bank</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPdcCheques.map((c) => {
                      const isDueOrOverdue = c.status === 'pending' && c.dueDate <= todayIso;
                      return (
                        <tr
                          key={c.id}
                          className={`hover:bg-slate-50/80 ${
                            isDueOrOverdue ? 'bg-amber-50/40' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3">
                            <div className="font-bold font-mono text-slate-900">
                              #{c.chequeNumber}
                            </div>
                            <div className="text-[11px] text-slate-500">{c.bankName}</div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold ${
                                c.direction === 'received'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {c.direction === 'received' ? 'Received (+)' : 'Issued (-)'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{c.partyName}</div>
                            <div className="text-[11px] text-slate-500">
                              {[c.partyPhone, c.referenceId ? `Ref: ${c.referenceId}` : '']
                                .filter(Boolean)
                                .join(' · ') || c.partyType}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            <div className="text-slate-500 text-[11px]">Iss: {c.issueDate}</div>
                            <div
                              className={`font-bold ${
                                isDueOrOverdue ? 'text-rose-700' : 'text-slate-800'
                              }`}
                            >
                              Due: {c.dueDate}
                              {isDueOrOverdue && (
                                <span className="ml-1.5 px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 text-[10px] font-sans">
                                  {c.dueDate < todayIso ? 'OVERDUE' : 'DUE TODAY'}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">
                            {c.targetBankName || <span className="text-slate-400">Default</span>}
                            {c.clearedDate && (
                              <div className="text-[10.5px] text-emerald-700 font-mono">
                                Cleared: {c.clearedDate}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {formatCurrency(c.amount, currency)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                                c.status === 'cleared'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : c.status === 'bounced'
                                  ? 'bg-rose-100 text-rose-800'
                                  : c.status === 'cancelled'
                                  ? 'bg-slate-200 text-slate-600'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {c.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {c.status === 'pending' && onClearPdcCheque && (
                                <button
                                  type="button"
                                  onClick={() => openClearPdcModal(c)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  Clear
                                </button>
                              )}
                              {c.status === 'pending' && onSavePdcCheque && (
                                <button
                                  type="button"
                                  onClick={() => handleUpdatePdcStatus(c, 'bounced')}
                                  className="px-2 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-semibold cursor-pointer"
                                >
                                  Bounce
                                </button>
                              )}
                              {onSavePdcCheque && (
                                <button
                                  type="button"
                                  onClick={() => openEditPdcModal(c)}
                                  className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-600 cursor-pointer"
                                  title="Edit PDC"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canDeleteRecords && onDeletePdcCheque && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const ok = await rsConfirm(
                                      `Delete Cheque #${c.chequeNumber}?`,
                                      'Delete PDC Cheque'
                                    );
                                    if (ok) await onDeletePdcCheque(c.id);
                                  }}
                                  className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-700 cursor-pointer"
                                  title="Delete PDC"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Cash & Bank Entry Modal */}
      {isEntryModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingEntry
                  ? isBn
                    ? 'এন্ট্রি এডিট করুন'
                    : 'Edit Cash / Bank Entry'
                  : isBn
                  ? 'নতুন ক্যাশ বা ব্যাংক এন্ট্রি'
                  : 'New Cash / Bank Entry'}
              </h3>
              <button
                type="button"
                onClick={() => setIsEntryModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEntry} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  {isBn ? 'লেনদেনের ধরন (Entry Type)' : 'Transaction Type'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(Object.keys(ENTRY_TYPE_META) as CashBankEntryType[]).map((key) => {
                    const meta = ENTRY_TYPE_META[key];
                    const selected = entryForm.entryType === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setEntryForm((prev) => ({ ...prev, entryType: key }))}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-blue-600 bg-blue-50/70 text-slate-900'
                            : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                        }`}
                      >
                        <div className="font-semibold">
                          {isBn ? meta.labelBn : meta.labelEn}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {meta.direction}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? `পরিমাণ (${currency})` : `Amount (${currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={entryForm.amount}
                    onChange={(e) => setEntryForm((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="0.000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono tabular-nums text-sm font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? 'তারিখ' : 'Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={entryForm.date}
                    onChange={(e) => setEntryForm((prev) => ({ ...prev, date: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {entryForm.entryType !== 'cash_in' && entryForm.entryType !== 'cash_out' && (
                <div className="space-y-3">
                  {activeBankAccounts.length > 0 && (
                    <div
                      className={`grid grid-cols-1 ${
                        entryForm.entryType === 'bank_to_bank' ? 'sm:grid-cols-2' : ''
                      } gap-3`}
                    >
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {entryForm.entryType === 'bank_to_bank'
                            ? isBn
                              ? 'যে ব্যাংক থেকে যাবে (From Bank) *'
                              : 'From Bank Account *'
                            : entryForm.entryType === 'bank_to_cash' || entryForm.entryType === 'bank_out'
                            ? isBn
                              ? 'যে ব্যাংক থেকে যাবে'
                              : 'Source Bank Account'
                            : isBn
                            ? 'যে ব্যাংকে জমা হবে'
                            : 'Destination Bank Account'}
                        </label>
                        <select
                          value={entryForm.bankAccountId}
                          onChange={(e) =>
                            setEntryForm((prev) => ({ ...prev, bankAccountId: e.target.value }))
                          }
                          className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        >
                          {entryForm.entryType !== 'bank_to_bank' && (
                            <option value="">
                              {isBn ? 'সাধারণ / আন-অ্যাসাইন্ড ব্যাংক' : 'General / Unassigned Bank'}
                            </option>
                          )}
                          {activeBankAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.bankName}
                              {acc.accountName ? ` (${acc.accountName})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {entryForm.entryType === 'bank_to_bank' && (
                        <div>
                          <label className="block font-semibold text-slate-700 mb-1">
                            {isBn ? 'যে ব্যাংকে যাবে (To Bank) *' : 'To Bank Account *'}
                          </label>
                          <select
                            value={entryForm.toBankAccountId}
                            onChange={(e) =>
                              setEntryForm((prev) => ({ ...prev, toBankAccountId: e.target.value }))
                            }
                            className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          >
                            <option value="">
                              {isBn ? 'ব্যাংক নির্বাচন করুন...' : 'Select destination bank...'}
                            </option>
                            {activeBankAccounts
                              .filter((acc) => acc.id !== entryForm.bankAccountId)
                              .map((acc) => (
                                <option key={acc.id} value={acc.id}>
                                  {acc.bankName}
                                  {acc.accountName ? ` (${acc.accountName})` : ''}
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {isBn ? 'ব্যাংক মাধ্যম' : 'Bank Channel'}
                      </label>
                      <select
                        value={entryForm.bankChannel}
                        onChange={(e) =>
                          setEntryForm((prev) => ({
                            ...prev,
                            bankChannel: e.target.value as any,
                          }))
                        }
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="Bank Account">Bank Account</option>
                        <option value="BenefitPay">BenefitPay</option>
                        <option value="Card Settlement">Card Settlement</option>
                      </select>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        {isBn ? 'স্লিপ / রেফারেন্স নং (ঐচ্ছিক)' : 'Reference / Slip No (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={entryForm.referenceNo}
                        onChange={(e) =>
                          setEntryForm((prev) => ({ ...prev, referenceNo: e.target.value }))
                        }
                        placeholder="e.g. DEP-1042"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isBn ? 'নোট / বিবরণ (ঐচ্ছিক)' : 'Note / Description (Optional)'}
                </label>
                <input
                  type="text"
                  value={entryForm.note}
                  onChange={(e) => setEntryForm((prev) => ({ ...prev, note: e.target.value }))}
                  placeholder={
                    isBn
                      ? 'যেমন: সকালের ক্যাশ ব্যাংকে জমা দেওয়া হলো'
                      : 'e.g. Deposited evening counter cash to NBB bank'
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsEntryModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEntry}
                  className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingEntry
                    ? isBn
                      ? 'সেভ হচ্ছে...'
                      : 'Saving...'
                    : editingEntry
                    ? isBn
                      ? 'আপডেট করুন'
                      : 'Update Entry'
                    : isBn
                    ? 'সেভ করুন'
                    : 'Save Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Opening Balance Setup Modal */}
      {isOpeningModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {isBn ? 'শুরুর ক্যাশ ও ব্যাংক ব্যালেন্স সেট করুন' : 'Opening Balance Setup'}
              </h3>
              <button
                type="button"
                onClick={() => setIsOpeningModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitOpening} className="p-5 space-y-4 text-xs">
              <p className="text-slate-500 leading-relaxed">
                {isBn
                  ? 'আজ বা নির্দিষ্ট তারিখ থেকে হিসাব শুরু করতে চাইলে ড্রয়ারে ও ব্যাংকে থাকা শুরুর টাকা বসান এবং "হিসাব শুরুর তারিখ" নির্বাচন করুন।'
                  : 'Enter your starting Cash Drawer and Bank balances. Optionally set a start date so only transactions from that date onward add to your opening balance.'}
              </p>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isBn
                    ? `শুরুর ক্যাশ ড্রয়ার ব্যালেন্স (${currency})`
                    : `Opening Cash Drawer Balance (${currency})`}
                </label>
                <input
                  type="number"
                  step="0.001"
                  value={openingForm.openingCash}
                  onChange={(e) =>
                    setOpeningForm((prev) => ({ ...prev, openingCash: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono tabular-nums text-sm font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isBn
                    ? `শুরুর ব্যাংক ব্যালেন্স (${currency})`
                    : `Opening Bank Balance (${currency})`}
                </label>
                <input
                  type="number"
                  step="0.001"
                  value={openingForm.openingBank}
                  onChange={(e) =>
                    setOpeningForm((prev) => ({ ...prev, openingBank: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono tabular-nums text-sm font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isBn
                    ? 'কোন তারিখ থেকে লাইভ হিসাব ধরবে (খালি রাখলে সবসময়)'
                    : 'Count Live Transactions From Date (Leave blank for All Time)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={openingForm.startDate}
                    onChange={(e) =>
                      setOpeningForm((prev) => ({ ...prev, startDate: e.target.value }))
                    }
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {openingForm.startDate && (
                    <button
                      type="button"
                      onClick={() => setOpeningForm((prev) => ({ ...prev, startDate: '' }))}
                      className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsOpeningModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer"
                >
                  {isBn ? 'সেভ করুন' : 'Save Balances'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Bank Account Modal */}
      {isBankModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-900 text-white">
              <div className="flex items-center gap-2">
                <Landmark className="w-4 h-4 text-amber-300" />
                <h3 className="text-sm font-bold">
                  {editingBankAccount
                    ? isBn
                      ? 'ব্যাংক অ্যাকাউন্ট এডিট করুন'
                      : 'Edit Bank Account'
                    : isBn
                    ? 'নতুন ব্যাংক অ্যাকাউন্ট যোগ করুন'
                    : 'Add Bank Account'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsBankModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitBankAccount} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? 'ব্যাংকের নাম *' : 'Bank Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={bankForm.bankName}
                    onChange={(e) => setBankForm((prev) => ({ ...prev, bankName: e.target.value }))}
                    placeholder="e.g. NBB, BBK, BisB, KFH, BenefitPay"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? 'অ্যাকাউন্ট হোল্ডার / নাম' : 'Account Name / Holder'}
                  </label>
                  <input
                    type="text"
                    value={bankForm.accountName}
                    onChange={(e) => setBankForm((prev) => ({ ...prev, accountName: e.target.value }))}
                    placeholder="e.g. Quick Line Main"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? 'অ্যাকাউন্ট নম্বর' : 'Account Number'}
                  </label>
                  <input
                    type="text"
                    value={bankForm.accountNumber}
                    onChange={(e) => setBankForm((prev) => ({ ...prev, accountNumber: e.target.value }))}
                    placeholder="Optional"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">IBAN</label>
                  <input
                    type="text"
                    value={bankForm.iban}
                    onChange={(e) => setBankForm((prev) => ({ ...prev, iban: e.target.value }))}
                    placeholder="BH..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? 'ডিফল্ট মাধ্যম ট্যাগ' : 'Channel Tag'}
                  </label>
                  <select
                    value={bankForm.channelTag}
                    onChange={(e) =>
                      setBankForm((prev) => ({ ...prev, channelTag: e.target.value as any }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="Bank Account">Bank Account</option>
                    <option value="BenefitPay">BenefitPay</option>
                    <option value="Card Settlement">Card Settlement</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {isBn ? `শুরুর ব্যালেন্স (${currency})` : `Opening Balance (${currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={bankForm.openingBalance}
                    onChange={(e) =>
                      setBankForm((prev) => ({ ...prev, openingBalance: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Notes (Optional)'}
                </label>
                <input
                  type="text"
                  value={bankForm.notes}
                  onChange={(e) => setBankForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Optional branch or terminal note..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bankForm.isDefault}
                    onChange={(e) => setBankForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  <span>
                    {isBn
                      ? 'ডিফল্ট ব্যাংক হিসেবে সেট করুন (POS কার্ড/BenefitPay অটো জমা হবে)'
                      : 'Set as Default Bank (auto-receives unassigned BenefitPay/Card/Online)'}
                  </span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bankForm.isActive}
                    onChange={(e) => setBankForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                    className="rounded border-slate-300"
                  />
                  <span>{isBn ? 'সক্রিয় (Active)' : 'Active'}</span>
                </label>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBankModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingBank}
                  className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSavingBank
                    ? 'Saving...'
                    : editingBankAccount
                    ? isBn
                      ? 'ব্যাংক আপডেট'
                      : 'Update Account'
                    : isBn
                    ? 'ব্যাংক সেভ করুন'
                    : 'Save Bank Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Bank Account Confirmation Modal */}
      {deleteBankTarget && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {isBn ? 'ব্যাংক অ্যাকাউন্ট মুছে ফেলবেন?' : 'Delete Bank Account?'}
            </h3>
            <p className="text-xs text-slate-600">
              {deleteBankTarget.bankName}
              {deleteBankTarget.accountName ? ` (${deleteBankTarget.accountName})` : ''}
            </p>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setDeleteBankTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                {isBn ? 'না' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteBank}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
              >
                {isBn ? 'হ্যাঁ, মুছুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900">
              {isBn ? 'এন্ট্রি মুছে ফেলবেন?' : 'Delete Entry?'}
            </h3>
            <p className="text-xs text-slate-600">
              {ENTRY_TYPE_META[deleteTarget.entryType][isBn ? 'labelBn' : 'labelEn']} ·{' '}
              <span className="font-mono font-bold">
                {formatCurrency(deleteTarget.amount, currency)}
              </span>{' '}
              ({deleteTarget.date})
            </p>
            <div className="flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 font-semibold cursor-pointer"
              >
                {isBn ? 'না' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
              >
                {isBn ? 'হ্যাঁ, মুছুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settle Pending Card / Bank Transfer Modal */}
      {settlementModalItems && settlementModalItems.length > 0 && (
        <div className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-900 text-white">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold">
                  Settle {settlementModalItems.length} Pending Payment
                  {settlementModalItems.length > 1 ? 's' : ''} to Bank
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSettlementModalItems(null)}
                className="p-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmSettlement} className="p-5 space-y-4 text-xs">
              {(() => {
                const grossTotal = settlementModalItems.reduce((s, i) => s + i.amount, 0);
                const feeNum = Math.max(0, Number(settlementFee) || 0);
                const netDeposit = Math.max(0, grossTotal - feeNum);
                return (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-emerald-800 font-semibold">Gross Payment Total:</span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatCurrency(grossTotal, currency)}
                      </span>
                    </div>
                    {feeNum > 0 && (
                      <div className="flex items-center justify-between text-rose-700">
                        <span className="font-semibold">Bank Processing Fee (auto-logged as Expense):</span>
                        <span className="font-mono font-bold">
                          - {formatCurrency(feeNum, currency)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1 border-t border-emerald-200 text-sm">
                      <span className="font-bold text-emerald-950">Net Bank Deposit:</span>
                      <span className="font-mono font-black text-emerald-700">
                        {formatCurrency(netDeposit, currency)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Target Bank Account *
                </label>
                <select
                  required
                  value={settlementBankId}
                  onChange={(e) => setSettlementBankId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  {activeBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.bankName}
                      {acc.accountName ? ` (${acc.accountName})` : ''} · {acc.channelTag}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Settlement Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={settlementDate}
                    onChange={(e) => setSettlementDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Bank Processing Fee ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={settlementFee}
                    onChange={(e) => setSettlementFee(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Batch / Settlement Reference (Optional)
                </label>
                <input
                  type="text"
                  value={settlementRefNo}
                  onChange={(e) => setSettlementRefNo(e.target.value)}
                  placeholder="e.g. POS-BATCH-0421"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSettlementModalItems(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSettling}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSettling ? 'Settling...' : 'Confirm Settlement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit PDC Cheque Modal */}
      {isPdcModalOpen && (
        <div className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-900 text-white">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-amber-300" />
                <h3 className="text-sm font-bold">
                  {editingPdc ? 'Edit PDC Cheque' : 'Record Post-Dated Cheque (PDC)'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPdcModalOpen(false)}
                className="p-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitPdc} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                {(['received', 'issued'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() =>
                      setPdcForm((prev) => ({
                        ...prev,
                        direction: dir,
                        partyType: dir === 'received' ? 'customer' : 'supplier',
                        partyId: '',
                        referenceId: '',
                        referenceType: 'manual',
                      }))
                    }
                    className={`p-2.5 rounded-xl border font-bold text-left cursor-pointer ${
                      pdcForm.direction === dir
                        ? 'border-blue-600 bg-blue-50 text-blue-900'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {dir === 'received'
                      ? 'Received from Customer (+)'
                      : 'Issued to Supplier (-)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Cheque Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={pdcForm.chequeNumber}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, chequeNumber: e.target.value }))
                    }
                    placeholder="e.g. 004819"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Cheque Drawer Bank Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={pdcForm.bankName}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, bankName: e.target.value }))
                    }
                    placeholder="e.g. NBB, BBK, BisB"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Quick Pick {pdcForm.direction === 'received' ? 'Customer' : 'Supplier'}
                  </label>
                  <select
                    value={pdcForm.partyId}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (pdcForm.direction === 'received') {
                        const cust = customers.find((c) => c.id === val);
                        setPdcForm((prev) => ({
                          ...prev,
                          partyId: val,
                          partyName: cust ? cust.name : prev.partyName,
                          partyPhone: cust ? cust.phone : prev.partyPhone,
                        }));
                      } else {
                        const sup = parties.find((p) => p.id === val);
                        setPdcForm((prev) => ({
                          ...prev,
                          partyId: val,
                          partyName: sup ? sup.name : prev.partyName,
                          partyPhone: sup ? sup.phone || '' : prev.partyPhone,
                        }));
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="">-- Manual / Custom Party --</option>
                    {pdcForm.direction === 'received'
                      ? customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.phone ? `(${c.phone})` : ''}
                          </option>
                        ))
                      : parties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} {p.phone ? `(${p.phone})` : ''}
                          </option>
                        ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Amount ({currency}) *
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={pdcForm.amount}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, amount: e.target.value }))
                    }
                    placeholder="0.000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Party Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={pdcForm.partyName}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, partyName: e.target.value }))
                    }
                    placeholder="Customer or Supplier Name"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Party Phone
                  </label>
                  <input
                    type="text"
                    value={pdcForm.partyPhone}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, partyPhone: e.target.value }))
                    }
                    placeholder="+973..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Issue Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={pdcForm.issueDate}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, issueDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Due / Maturity Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={pdcForm.dueDate}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, dueDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Target Shop Bank
                  </label>
                  <select
                    value={pdcForm.targetBankAccountId}
                    onChange={(e) =>
                      setPdcForm((prev) => ({ ...prev, targetBankAccountId: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="">Select Bank...</option>
                    {activeBankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.bankName} {acc.accountName ? `(${acc.accountName})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Link to Unpaid Bill / Purchase (Optional — settles bill automatically on Clear)
                </label>
                <select
                  value={pdcForm.referenceId ? `${pdcForm.referenceType}:${pdcForm.referenceId}` : ''}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) {
                      setPdcForm((prev) => ({ ...prev, referenceType: 'manual', referenceId: '' }));
                      return;
                    }
                    const [refType, refId] = v.split(':');
                    setPdcForm((prev) => ({
                      ...prev,
                      referenceType: refType as any,
                      referenceId: refId || '',
                    }));
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="">-- Standalone / General Account PDC --</option>
                  {pdcForm.direction === 'received' ? (
                    <>
                      {invoices
                        .filter(
                          (inv) =>
                            inv.invoiceStatus !== 'Cancelled' &&
                            inv.invoiceStatus !== 'Returned' &&
                            (inv.total || 0) - (inv.paidAmount ?? inv.total) > 0.001
                        )
                        .map((inv) => (
                          <option key={inv.id} value={`invoice:${inv.id}`}>
                            Invoice #{inv.id} · {inv.customerName} (Due:{' '}
                            {formatCurrency((inv.total || 0) - (inv.paidAmount ?? inv.total), currency)})
                          </option>
                        ))}
                      {customerDues
                        .filter((d) => (d.dueAmount ?? d.totalAmount - d.paidAmount) > 0.001)
                        .map((d) => (
                          <option key={d.id} value={`customer_due:${d.id}`}>
                            Due Book #{d.id} · {d.customerName} (Due:{' '}
                            {formatCurrency(d.dueAmount ?? d.totalAmount - d.paidAmount, currency)})
                          </option>
                        ))}
                    </>
                  ) : (
                    purchases
                      .filter((p) => (p.totalAmount || 0) - (p.paidAmount ?? 0) > 0.001)
                      .map((p) => (
                        <option key={p.id} value={`purchase:${p.id}`}>
                          Purchase #{p.id} · {p.supplierName || 'Supplier'} (Due:{' '}
                          {formatCurrency((p.totalAmount || 0) - (p.paidAmount ?? 0), currency)})
                        </option>
                      ))
                  )}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={pdcForm.notes}
                  onChange={(e) => setPdcForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Optional remarks..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPdcModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingPdc}
                  className="px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingPdc ? 'Saving...' : editingPdc ? 'Update Cheque' : 'Save PDC Cheque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Clear PDC Cheque Modal */}
      {clearPdcTarget && (
        <div className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-900 text-white">
              <h3 className="text-sm font-bold">
                Clear Cheque #{clearPdcTarget.chequeNumber}
              </h3>
              <button
                type="button"
                onClick={() => setClearPdcTarget(null)}
                className="p-1 rounded-lg text-emerald-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmClearPdc} className="p-5 space-y-4 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Party:</span>
                  <span className="font-bold text-slate-900">{clearPdcTarget.partyName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Impact:</span>
                  <span
                    className={`font-mono font-bold ${
                      clearPdcTarget.direction === 'received'
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {clearPdcTarget.direction === 'received' ? '+' : '-'}
                    {formatCurrency(clearPdcTarget.amount, currency)}
                  </span>
                </div>
                {clearPdcTarget.referenceId && (
                  <div className="text-[11px] text-blue-700 font-semibold pt-1">
                    Linked {clearPdcTarget.referenceType}: {clearPdcTarget.referenceId} will also be updated automatically.
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {clearPdcTarget.direction === 'received'
                    ? 'Deposit Into Shop Bank Account *'
                    : 'Withdraw From Shop Bank Account *'}
                </label>
                <select
                  required
                  value={clearPdcBankId}
                  onChange={(e) => setClearPdcBankId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  {activeBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.bankName}
                      {acc.accountName ? ` (${acc.accountName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Clearance Date *
                </label>
                <input
                  type="date"
                  required
                  value={clearPdcDate}
                  onChange={(e) => setClearPdcDate(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setClearPdcTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isClearingPdc}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isClearingPdc ? 'Clearing...' : 'Confirm Clear & Sync'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
