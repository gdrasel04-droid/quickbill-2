import React, { useState, useMemo, useRef } from 'react';
import {
  BookOpen,
  DollarSign,
  Search,
  PlusCircle,
  Phone,
  MessageCircle,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Calendar,
  User,
  ArrowUpRight,
  Filter,
  X,
  CreditCard,
  History,
  FileText,
  Wrench,
  Send,
  Sparkles,
  Truck,
  Zap,
} from 'lucide-react';
import {
  BankAccount,
  CustomerDueRecord,
  Invoice,
  BalanceTransferRecord,
  RepairJob,
  ShopSettings,
  PaymentMethod,
  PurchaseRecord,
} from '../types';
import { formatCurrency, formatDate } from '../utils/helpers';
import { generateCollisionFreeId } from '../utils/dedupe';
import {
  PaymentSettlementMetadata,
  buildRecordPaymentFields,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector, BenefitPayConfirmModal } from './BenefitPayAlertModal';
import { Language } from '../utils/i18n';
import { rsAlert, rsConfirm } from './RSDialog';
import { sendDueViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import { getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';

interface DueBookViewProps {
  invoices: Invoice[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  purchases?: PurchaseRecord[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  onSaveCustomerDue: (due: CustomerDueRecord) => void;
  onDeleteCustomerDue: (dueId: string) => void;
  onUpdateInvoiceDue?: (
    invoiceId: string,
    collectedAmount: number,
    paymentMethod?: PaymentMethod,
    settlementMeta?: PaymentSettlementMetadata
  ) => void;
  onUpdateTransferDue?: (
    transferId: string,
    collectedAmount: number,
    paymentMethod?: PaymentMethod,
    settlementMeta?: PaymentSettlementMetadata
  ) => void;
  onUpdateRepairDue?: (
    repairId: string,
    collectedAmount: number,
    paymentMethod?: PaymentMethod,
    settlementMeta?: PaymentSettlementMetadata
  ) => void;
  onUpdatePurchaseDue?: (
    purchaseId: string,
    collectedAmount: number,
    paymentMethod?: PaymentMethod,
    settlementMeta?: PaymentSettlementMetadata
  ) => void;
  language?: Language;
  canDeleteRecords?: boolean;
}

interface UnifiedDueEntry {
  id: string;
  sourceType: 'invoice' | 'transfer' | 'repair' | 'manual' | 'purchase';
  sourceReferenceId?: string;
  customerName: string;
  customerPhone: string;
  date: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  description: string;
  rawInvoice?: Invoice;
  rawTransfer?: BalanceTransferRecord;
  rawRepair?: RepairJob;
  rawDue?: CustomerDueRecord;
  rawPurchase?: PurchaseRecord;
}

export const DueBookView: React.FC<DueBookViewProps> = ({
  invoices,
  balanceTransfers,
  repairs,
  customerDues,
  purchases = [],
  bankAccounts = [],
  settings,
  onSaveCustomerDue,
  onDeleteCustomerDue,
  onUpdateInvoiceDue,
  onUpdateTransferDue,
  onUpdateRepairDue,
  onUpdatePurchaseDue,
  language = 'en',
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'invoice' | 'transfer' | 'repair' | 'manual' | 'purchase'>('all');
  const [isCollectModalOpen, setIsCollectModalOpen] = useState(false);
  const [isAddDueModalOpen, setIsAddDueModalOpen] = useState(false);
  const isSubmittingRef = useRef(false);
  const [selectedEntryForCollection, setSelectedEntryForCollection] = useState<UnifiedDueEntry | null>(null);
  const [collectedReceipt, setCollectedReceipt] = useState<{
    entry: UnifiedDueEntry;
    amount: number;
    method: PaymentMethod;
    date: string;
    receiptId: string;
    remainingDue: number;
  } | null>(null);

  // Collection Form State
  const [collectAmount, setCollectAmount] = useState<number>(0);
  const [collectMethod, setCollectMethod] = useState<PaymentMethod>('Cash');
  const [collectBankId, setCollectBankId] = useState<string>('');
  const [collectNote, setCollectNote] = useState<string>('');
  const [pendingBenefitConfirm, setPendingBenefitConfirm] = useState<{
    amount: number;
    initialBankId?: string;
  } | null>(null);

  // Add Manual Due Form State
  const [newDueForm, setNewDueForm] = useState<{
    customerName: string;
    customerPhone: string;
    description: string;
    totalAmount: number;
    paidAmount: number;
    notes: string;
  }>({
    customerName: '',
    customerPhone: '',
    description: '',
    totalAmount: 0,
    paidAmount: 0,
    notes: '',
  });

  // Aggregate Unified Due Entries across all shop modules
  const unifiedDues = useMemo<UnifiedDueEntry[]>(() => {
    const list: UnifiedDueEntry[] = [];

    // 1. Invoices with pending balance
    invoices.forEach((inv) => {
      if (
        inv.invoiceStatus === 'Cancelled' ||
        inv.invoiceStatus === 'Returned' ||
        inv.invoiceStatus === 'Refunded'
      ) {
        return;
      }
      const paid =
        inv.paymentStatus === 'Due'
          ? 0
          : inv.paidAmount ?? (inv.paymentStatus === 'Paid' ? inv.total : 0);
      const due = Math.max(0, +(inv.total - paid).toFixed(3));
      if (due > 0.001) {
        list.push({
          id: `DUE-INV-${inv.id}`,
          sourceType: 'invoice',
          sourceReferenceId: inv.id,
          customerName: inv.customerName || 'Walk-in Customer',
          customerPhone: inv.customerPhone || '',
          date: inv.date,
          totalAmount: inv.total,
          paidAmount: paid,
          dueAmount: due,
          description: `POS Sale Invoice (${inv.items.length} items)`,
          rawInvoice: inv,
        });
      }
    });

    // 2. Balance Transfers with due / partial payment
    balanceTransfers.forEach((tr) => {
      if (tr.status === 'Returned' || tr.status === 'Cancelled') return;
      const charge =
        typeof tr.amountBhd === 'number' && !isNaN(tr.amountBhd)
          ? tr.amountBhd
          : tr.customerChargeBhd ?? tr.sendAmountBhd ?? 0;
      const paid =
        tr.paymentStatus === 'Due'
          ? 0
          : tr.paidAmount ?? (tr.paymentStatus === 'Paid' ? charge : 0);
      const due = Math.max(0, +(charge - paid).toFixed(3));
      if (due > 0.001) {
        const typeLabel =
          tr.type === 'bkash'
            ? 'bKash Transfer'
            : tr.type === 'bd_recharge'
            ? 'BD Recharge'
            : 'Local Mobile Recharge';
        list.push({
          id: `DUE-TR-${tr.id}`,
          sourceType: 'transfer',
          sourceReferenceId: tr.id,
          customerName: tr.customerName || 'Transfer Customer',
          customerPhone: tr.customerPhone || '',
          date: tr.date,
          totalAmount: charge,
          paidAmount: paid,
          dueAmount: due,
          description: `${typeLabel} (${tr.receiverNumber || tr.amountBdt ? `${tr.amountBdt} BDT` : ''})`,
          rawTransfer: tr,
        });
      }
    });

    // 3. Repair Jobs with due balance (skip jobs already converted to an invoice to prevent duplicate debt)
    repairs.forEach((rep) => {
      if (rep.status !== 'Cancelled' && !rep.invoiceId && rep.dueAmount > 0.001) {
        list.push({
          id: `DUE-REP-${rep.id}`,
          sourceType: 'repair',
          sourceReferenceId: rep.id,
          customerName: rep.customerName,
          customerPhone: rep.customerPhone || '',
          date: rep.receivedDate,
          totalAmount: rep.estimatedCost,
          paidAmount: rep.advancePaid,
          dueAmount: rep.dueAmount,
          description: `Servicing: ${rep.deviceModel} (${rep.problemDescription.slice(0, 30)})`,
          rawRepair: rep,
        });
      }
    });

    // 4. Manually Recorded Customer Dues
    customerDues.forEach((cd) => {
      if (cd.status !== 'Cleared' && cd.dueAmount > 0.001) {
        list.push({
          id: cd.id,
          sourceType: 'manual',
          sourceReferenceId: cd.sourceReferenceId,
          customerName: cd.customerName,
          customerPhone: cd.customerPhone,
          date: cd.date,
          totalAmount: cd.totalAmount,
          paidAmount: cd.paidAmount,
          dueAmount: cd.dueAmount,
          description: cd.description || 'Manual Credit / Baki Entry',
          rawDue: cd,
        });
      }
    });

    // 5. Purchases with Supplier Due
    if (purchases && purchases.length > 0) {
      purchases.forEach((p) => {
        const due = Math.max(
          0,
          p.dueAmount !== undefined
            ? p.dueAmount
            : p.paymentStatus === 'Due'
            ? p.totalAmount
            : p.paymentStatus === 'Partial'
            ? +(p.totalAmount - (p.paidAmount || 0)).toFixed(3)
            : 0
        );

        if (due > 0.001) {
          list.push({
            id: `DUE-PUR-${p.id}`,
            sourceType: 'purchase',
            sourceReferenceId: p.id,
            customerName: isBn ? `${p.supplierName} (সাপ্লায়ার)` : `${p.supplierName} (Supplier)`,
            customerPhone: p.supplierPhone || '',
            date: p.date,
            totalAmount: p.totalAmount,
            paidAmount: p.paymentStatus === 'Due' ? 0 : p.paidAmount || 0,
            dueAmount: due,
            description: isBn
              ? `সাপ্লায়ার ক্রয় বাকি (Bill: ${p.billNumber || p.supplierInvoiceNo || p.id})`
              : `Supplier Purchase Due (Bill: ${p.billNumber || p.supplierInvoiceNo || p.id})`,
            rawPurchase: p,
          });
        }
      });
    }

    // Sort descending by due amount
    return list.sort((a, b) => b.dueAmount - a.dueAmount);
  }, [invoices, balanceTransfers, repairs, customerDues, purchases]);

  // Overall Statistics
  const stats = useMemo(() => {
    let totalDue = 0;
    let totalPaid = 0;
    const uniqueCustomers = new Set<string>();

    unifiedDues.forEach((entry) => {
      totalDue += entry.dueAmount;
      totalPaid += entry.paidAmount;
      if (entry.customerPhone) {
        uniqueCustomers.add(entry.customerPhone);
      } else if (entry.customerName) {
        uniqueCustomers.add(entry.customerName.toLowerCase());
      }
    });

    return {
      totalDue: +totalDue.toFixed(3),
      totalPaid: +totalPaid.toFixed(3),
      customerCount: uniqueCustomers.size,
      totalEntries: unifiedDues.length,
    };
  }, [unifiedDues]);

  // Filtered entries
  const filteredEntries = useMemo(() => {
    return unifiedDues.filter((entry) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        entry.customerName.toLowerCase().includes(q) ||
        entry.customerPhone.includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q);

      const matchesSource = sourceFilter === 'all' || entry.sourceType === sourceFilter;

      return matchesSearch && matchesSource;
    });
  }, [unifiedDues, searchQuery, sourceFilter]);

  // Open Collect Modal
  const handleOpenCollectModal = (entry: UnifiedDueEntry) => {
    setSelectedEntryForCollection(entry);
    setCollectAmount(entry.dueAmount);
    setCollectMethod('Cash');
    setCollectBankId('');
    setCollectNote('');
    setIsCollectModalOpen(true);
  };

  // Finalize Due Collection
  const executeDueCollection = (confirmedBankId?: string) => {
    if (isSubmittingRef.current) return;
    if (!selectedEntryForCollection || collectAmount <= 0) return;

    isSubmittingRef.current = true;
    try {
      const entry = selectedEntryForCollection;
      const amount = Math.min(collectAmount, entry.dueAmount);
      const remaining = Math.max(0, +(entry.dueAmount - amount).toFixed(3));
      const nowIso = new Date().toISOString();
      const settlementMeta = buildRecordPaymentFields({
        paymentMethod: collectMethod,
        paidAmount: amount,
        bankAccounts,
        selectedBankId: confirmedBankId ?? collectBankId,
        dateIso: nowIso,
      });

      // Handle updates based on source type
      if (entry.sourceType === 'invoice' && onUpdateInvoiceDue && entry.sourceReferenceId) {
        onUpdateInvoiceDue(entry.sourceReferenceId, amount, collectMethod, settlementMeta);
      } else if (entry.sourceType === 'transfer' && onUpdateTransferDue && entry.sourceReferenceId) {
        onUpdateTransferDue(entry.sourceReferenceId, amount, collectMethod, settlementMeta);
      } else if (entry.sourceType === 'repair' && onUpdateRepairDue && entry.sourceReferenceId) {
        onUpdateRepairDue(entry.sourceReferenceId, amount, collectMethod, settlementMeta);
      } else if (entry.sourceType === 'purchase' && onUpdatePurchaseDue && entry.sourceReferenceId) {
        onUpdatePurchaseDue(entry.sourceReferenceId, amount, collectMethod, settlementMeta);
      } else if (entry.sourceType === 'manual' && entry.rawDue) {
        const updatedDue: CustomerDueRecord = {
          ...entry.rawDue,
          paidAmount: +(entry.rawDue.paidAmount + amount).toFixed(3),
          dueAmount: remaining,
          status: remaining <= 0.001 ? 'Cleared' : 'Partial',
          payments: [
            ...(entry.rawDue.payments || []),
            {
              id: generateCollisionFreeId(
                'PAY',
                (entry.rawDue.payments || []).map((p) => p.id)
              ),
              date: nowIso,
              amount: amount,
              paymentMethod: collectMethod,
              ...settlementMeta,
              notes: collectNote.trim() || undefined,
            },
          ],
          updatedAt: nowIso,
        };
        onSaveCustomerDue(updatedDue);
      }

      // Set printable voucher
      const receiptData = {
        entry,
        amount,
        method: collectMethod,
        date: nowIso,
        receiptId: `RCP-${Math.floor(100000 + Math.random() * 900000)}`,
        remainingDue: remaining,
      };
      setCollectedReceipt(receiptData);
      setIsCollectModalOpen(false);
    } finally {
      setTimeout(() => {
        isSubmittingRef.current = false;
      }, 300);
    }
  };

  // Submit Due Collection
  const handleSubmitCollection = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!selectedEntryForCollection || collectAmount <= 0) return;

    const amount = Math.min(collectAmount, selectedEntryForCollection.dueAmount);
    if (
      selectedEntryForCollection.sourceType !== 'purchase' &&
      isBenefitPayPaymentMethod(collectMethod) &&
      amount > 0.0001
    ) {
      setPendingBenefitConfirm({
        amount,
        initialBankId:
          collectBankId || resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
      });
      return;
    }

    executeDueCollection();
  };

  // Add Manual Due
  const handleSaveManualDue = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!newDueForm.customerName.trim()) {
      void rsAlert('Please enter customer name', 'Missing Customer Name');
      return;
    }
    const tot = +newDueForm.totalAmount || 0;
    const paid = +newDueForm.paidAmount || 0;
    const due = Math.max(0, +(tot - paid).toFixed(3));

    if (tot <= 0) {
      void rsAlert('Total amount must be greater than 0', 'Invalid Amount');
      return;
    }

    isSubmittingRef.current = true;
    try {
      const newRecord: CustomerDueRecord = {
        id: generateCollisionFreeId(
          'DUE-MAN',
          customerDues.map((d) => d.id)
        ),
        customerName: newDueForm.customerName.trim(),
        customerPhone: newDueForm.customerPhone.trim(),
        sourceType: 'manual',
        description: newDueForm.description.trim() || 'Direct Shop Credit',
        totalAmount: tot,
        paidAmount: paid,
        dueAmount: due,
        date: new Date().toISOString(),
        status: due <= 0 ? 'Cleared' : paid > 0 ? 'Partial' : 'Unpaid',
        notes: newDueForm.notes.trim() || undefined,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      onSaveCustomerDue(newRecord);
      setNewDueForm({
        customerName: '',
        customerPhone: '',
        description: '',
        totalAmount: 0,
        paidAmount: 0,
        notes: '',
      });
      setIsAddDueModalOpen(false);
    } finally {
      setTimeout(() => {
        isSubmittingRef.current = false;
      }, 300);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header & Metrics */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-rose-100 text-rose-700">
                <BookOpen className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  {isBn ? 'বাকির খাতা ও বকেয়া হিসাব' : 'Customer Due Book'}
                </h1>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'বিক্রয়, মোবাইল রিচার্জ, বিকাশ লেনদেন ও সার্ভিসের সমস্ত বকেয়া হিসাব পরিচালনা করুন।'
                    : 'Track all unpaid customer dues across sales, mobile recharges, bKash transfers & repairs.'}
                </p>
              </div>
            </div>
          </div>
          <button
            onClick={() => setIsAddDueModalOpen(true)}
            className="inline-flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white px-5 py-2.5 rounded-xl font-semibold text-sm transition-all shadow-sm hover:shadow-md cursor-pointer self-start md:self-auto"
          >
            <PlusCircle className="w-4 h-4" />
            {isBn ? '+ নতুন বাকি লিখুন' : '+ Add Manual Due'}
          </button>
        </div>

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="p-4 rounded-xl bg-rose-50/80 border border-rose-200">
            <div className="text-xs font-semibold text-rose-800 uppercase tracking-wider">
              {isBn ? 'সর্বমোট বকেয়া' : 'Total Shop Due'}
            </div>
            <div className="text-2xl font-bold text-rose-950 mt-1">
              {formatCurrency(stats.totalDue, settings.currency)}
            </div>
            <div className="text-[11px] text-rose-600 mt-0.5">
              {isBn ? 'সকল কাস্টমার লেজার মিলিয়ে' : 'Across all customer ledgers'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-blue-50/80 border border-blue-200">
            <div className="text-xs font-semibold text-blue-800 uppercase tracking-wider">
              {isBn ? 'দেনাদার সংখ্যা' : 'Debtor Customers'}
            </div>
            <div className="text-2xl font-bold text-blue-950 mt-1">{stats.customerCount}</div>
            <div className="text-[11px] text-blue-600 mt-0.5">
              {isBn ? 'বকেয়া থাকা কাস্টমার' : 'Unique customers with pending dues'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200">
            <div className="text-xs font-semibold text-amber-800 uppercase tracking-wider">
              {isBn ? 'বকেয়া এন্ট্রি' : 'Pending Entries'}
            </div>
            <div className="text-2xl font-bold text-amber-950 mt-1">{stats.totalEntries}</div>
            <div className="text-[11px] text-amber-600 mt-0.5">
              {isBn ? 'ইনভয়েস, ব্যালেন্স ও সার্ভিস' : 'Invoices, transfers & repairs'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200">
            <div className="text-xs font-semibold text-emerald-800 uppercase tracking-wider">
              {isBn ? 'আদায়কৃত' : 'Collected So Far'}
            </div>
            <div className="text-2xl font-bold text-emerald-950 mt-1">
              {formatCurrency(stats.totalPaid, settings.currency)}
            </div>
            <div className="text-[11px] text-emerald-600 mt-0.5">
              {isBn ? 'আংশিক ও অগ্রিম পরিশোধ' : 'Partial & advance payments'}
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? 'কাস্টমারের নাম, মোবাইল নম্বর বা বিবরণ লিখে খুঁজুন...' : 'Search debtor name, mobile number, or description...'}
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Filter className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as any)}
              className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-500 cursor-pointer"
            >
              <option value="all">{isBn ? 'সব উৎস' : 'All Sources'}</option>
              <option value="invoice">{isBn ? 'পোস বিল' : 'Invoices'}</option>
              <option value="transfer">{isBn ? 'রিচার্জ ও বিকাশ' : 'Balance & bKash'}</option>
              <option value="repair">{isBn ? 'সার্ভিসিং বিল' : 'Repairs'}</option>
              <option value="purchase">{isBn ? 'সাপ্লায়ার বাকি' : 'Supplier Due'}</option>
              <option value="manual">{isBn ? 'সরাসরি বাকি' : 'Manual Credit'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Due List Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {filteredEntries.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="w-16 h-16 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'কোনো বকেয়া পাওয়া যায়নি!' : 'All Customer Dues are Clear!'}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
              {isBn ? 'বর্তমান ফিল্টারে কোনো বাকি পাওনা নেই।' : 'No outstanding customer balances found matching your current filter. Great job!'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">{isBn ? 'কাস্টমার ও ফোন' : 'Customer & Phone'}</th>
                  <th className="py-3 px-4">{isBn ? 'উৎস ও বিবরণ' : 'Source & Details'}</th>
                  <th className="py-3 px-4">{isBn ? 'তারিখ' : 'Date'}</th>
                  <th className="py-3 px-4">{isBn ? 'মোট মূল্য' : 'Total Amount'}</th>
                  <th className="py-3 px-4">{isBn ? 'পরিশোধিত' : 'Paid'}</th>
                  <th className="py-3 px-4">{isBn ? 'বকেয়া' : 'Outstanding Due'}</th>
                  <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => {
                  const cleanPhone = entry.customerPhone.replace(/[^0-9]/g, '');
                  const waReminderMsg = encodeURIComponent(
                    isBn
                      ? `আসসালামু আলাইকুম ${entry.customerName}, ${settings.shopName} থেকে বলছি। আপনার দোকানে সর্বমোট বকেয়া পাওনা ${entry.dueAmount} ${settings.currency}। অনুগ্রহ করে সুবিধাজনক সময়ে এসে পরিশোধ করার অনুরোধ রইল। ধন্যবাদ!`
                      : `Hello ${entry.customerName}, this is ${settings.shopName}. Your outstanding due balance with us is ${entry.dueAmount} ${settings.currency}. Please settle it at your earliest convenience. Thank you!`
                  );

                  return (
                    <tr key={entry.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* Customer */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 text-sm">{entry.customerName}</div>
                        {entry.customerPhone && (
                          <div className="flex items-center gap-2 mt-0.5">
                            <a
                              href={`tel:${entry.customerPhone}`}
                              className="text-[11px] text-slate-600 hover:text-blue-600 flex items-center gap-1 font-mono"
                            >
                              <Phone className="w-3 h-3 text-emerald-600" />
                              {entry.customerPhone}
                            </a>
                            {cleanPhone && (
                              <a
                                href={`https://wa.me/${cleanPhone}?text=${waReminderMsg}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-emerald-600 hover:text-emerald-700 p-0.5"
                                title="Send WhatsApp Due Reminder"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Source */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          {entry.sourceType === 'invoice' && (
                            <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold flex items-center gap-1">
                              <FileText className="w-3 h-3" /> POS Invoice
                            </span>
                          )}
                          {entry.sourceType === 'transfer' && (
                            <span className="px-2 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px] font-bold flex items-center gap-1">
                              <Send className="w-3 h-3" /> Recharge / bKash
                            </span>
                          )}
                          {entry.sourceType === 'repair' && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold flex items-center gap-1">
                              <Wrench className="w-3 h-3" /> Servicing
                            </span>
                          )}
                          {entry.sourceType === 'purchase' && (
                            <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold flex items-center gap-1">
                              <Truck className="w-3 h-3" /> Supplier Due
                            </span>
                          )}
                          {entry.sourceType === 'manual' && (
                            <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold">
                              Direct Credit
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1 max-w-xs truncate">
                          {entry.description}
                        </div>
                      </td>

                      {/* Date */}
                      <td className="py-3.5 px-4 text-slate-500 font-mono">
                        {formatDate(entry.date)}
                      </td>

                      {/* Total Amount */}
                      <td className="py-3.5 px-4 font-mono text-slate-700">
                        {formatCurrency(entry.totalAmount, settings.currency)}
                      </td>

                      {/* Paid */}
                      <td className="py-3.5 px-4 font-mono text-emerald-600">
                        {formatCurrency(entry.paidAmount, settings.currency)}
                      </td>

                      {/* Due */}
                      <td className="py-3.5 px-4">
                        <span className="font-mono font-bold text-sm text-rose-600 bg-rose-50 px-2.5 py-1 rounded-lg border border-rose-200">
                          {formatCurrency(entry.dueAmount, settings.currency)}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenCollectModal(entry)}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold flex items-center gap-1 shadow-xs transition cursor-pointer"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            {isBn ? 'আদায়' : 'Collect'}
                          </button>

                          {cleanPhone && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const matchedInv =
                                    entry.sourceType === 'invoice'
                                      ? invoices.find((inv) => inv.id === entry.id) || null
                                      : null;
                                  const activeSid =
                                    (getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() ||
                                    DEFAULT_MAIN_SHOP_ID;
                                  void sendDueViaWhatsAppBackend({
                                    shopId: activeSid,
                                    customerName: entry.customerName,
                                    customerPhone: entry.customerPhone,
                                    totalDue: entry.dueAmount,
                                    entries: [
                                      {
                                        id: entry.id,
                                        date: entry.date,
                                        description: entry.description,
                                        totalAmount: entry.totalAmount,
                                        paidAmount: entry.paidAmount,
                                        dueAmount: entry.dueAmount,
                                        statusLabel: entry.sourceType.toUpperCase(),
                                      },
                                    ],
                                    settings,
                                    caption: decodeURIComponent(waReminderMsg),
                                    invoiceForPng: matchedInv,
                                  });
                                }}
                                className="px-2 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 shadow-xs transition cursor-pointer"
                                title={
                                  isBn
                                    ? 'Due PNG ছবিসহ সরাসরি ব্যাকএন্ডে WhatsApp পাঠান'
                                    : 'Send Due PNG directly via Backend WhatsApp'
                                }
                              >
                                <Zap className="w-3 h-3" />
                                <span>Fast Sent</span>
                              </button>
                              <a
                                href={`https://wa.me/${cleanPhone}?text=${waReminderMsg}`}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg transition"
                                title="Send WhatsApp Due Reminder (Browser Link)"
                              >
                                <MessageCircle className="w-4 h-4" />
                              </a>
                            </>
                          )}

                          {canDeleteRecords && entry.sourceType === 'manual' && (
                            <button
                              onClick={async () => {
                                const confirmed = await rsConfirm(
                                  'Delete this manual due record?',
                                  'Delete Manual Due',
                                  true
                                );
                                if (confirmed) {
                                  onDeleteCustomerDue(entry.id);
                                }
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Delete Manual Due"
                            >
                              <X className="w-4 h-4" />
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

      {/* Collect Due Payment Modal */}
      {isCollectModalOpen && selectedEntryForCollection && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-gradient-to-r from-emerald-700 to-teal-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <DollarSign className="w-5 h-5" />
                <h3 className="font-bold text-sm">
                  {isBn ? 'বাকি টাকা জমা গ্রহণ' : 'Collect Due Payment'}
                </h3>
              </div>
              <button
                onClick={() => setIsCollectModalOpen(false)}
                className="text-emerald-100 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCollection} className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-bold text-slate-800">{selectedEntryForCollection.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Current Due:</span>
                  <span className="font-mono font-bold text-rose-600">
                    {formatCurrency(selectedEntryForCollection.dueAmount, settings.currency)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Collection Amount ({settings.currency}) <span className="text-rose-600">*</span>
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  max={selectedEntryForCollection.dueAmount}
                  value={collectAmount || ''}
                  onChange={(e) => setCollectAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono font-bold text-base"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                  <span>Remaining after payment:</span>
                  <span className="font-mono font-bold text-rose-600">
                    {formatCurrency(
                      Math.max(0, selectedEntryForCollection.dueAmount - (collectAmount || 0)),
                      settings.currency
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={collectMethod}
                  onChange={(e) => setCollectMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                >
                  <option value="Cash">{isBn ? 'নগদ ক্যাশ' : 'Cash'}</option>
                  <option value="BenefitPay">{isBn ? 'বেনিফিট পে (BenefitPay)' : 'BenefitPay'}</option>
                  <option value="Card">{isBn ? 'কার্ড (ডেবিট/ক্রেডিট)' : 'Card (Debit/Credit)'}</option>
                  <option value="Bank Transfer">{isBn ? 'ব্যাংক ট্রান্সফার (Fawri/IBAN)' : 'Bank Transfer (Fawri/IBAN)'}</option>
                  <option value="Online">{isBn ? 'অনলাইন পেমেন্ট' : 'Online Payment'}</option>
                </select>
              </div>

              {selectedEntryForCollection.sourceType !== 'purchase' &&
                isBankLinkedPaymentMethod(collectMethod) && (
                  <BankRoutingSelector
                    paymentMethod={collectMethod}
                    bankAccounts={bankAccounts}
                    selectedBankId={collectBankId}
                    onSelectBankId={setCollectBankId}
                    language={language}
                    compact
                  />
                )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Note (Optional)</label>
                <input
                  type="text"
                  value={collectNote}
                  onChange={(e) => setCollectNote(e.target.value)}
                  placeholder="e.g. Paid in shop by cash"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCollectModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition cursor-pointer shadow-sm"
                >
                  Save &amp; Generate Voucher
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Manual Due Modal */}
      {isAddDueModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-gradient-to-r from-rose-700 to-rose-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5" />
                <h3 className="font-bold text-sm">
                  {isBn ? 'নতুন বাকি হিসাব লিখুন' : 'Add Manual Due Entry'}
                </h3>
              </div>
              <button
                onClick={() => setIsAddDueModalOpen(false)}
                className="text-rose-100 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManualDue} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Customer Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newDueForm.customerName}
                  onChange={(e) => setNewDueForm({ ...newDueForm, customerName: e.target.value })}
                  placeholder="e.g. Md. Jahangir Alam"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Customer Mobile Number</label>
                <input
                  type="text"
                  value={newDueForm.customerPhone}
                  onChange={(e) => setNewDueForm({ ...newDueForm, customerPhone: e.target.value })}
                  placeholder="e.g. +973 36123456"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Item / Reason Description</label>
                <input
                  type="text"
                  value={newDueForm.description}
                  onChange={(e) => setNewDueForm({ ...newDueForm, description: e.target.value })}
                  placeholder="e.g. 2x Glass Protector + Fast Charger"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Total Amount ({settings.currency}) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={newDueForm.totalAmount || ''}
                    onChange={(e) => setNewDueForm({ ...newDueForm, totalAmount: parseFloat(e.target.value) || 0 })}
                    placeholder="0.000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500 font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Paid Amount ({settings.currency})</label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={newDueForm.paidAmount || ''}
                    onChange={(e) => setNewDueForm({ ...newDueForm, paidAmount: parseFloat(e.target.value) || 0 })}
                    placeholder="0.000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-rose-500 font-mono"
                  />
                </div>
              </div>

              <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 flex items-center justify-between">
                <span className="font-semibold text-rose-800">Remaining Due Balance:</span>
                <span className="font-mono font-bold text-base text-rose-700">
                  {formatCurrency(
                    Math.max(0, (newDueForm.totalAmount || 0) - (newDueForm.paidAmount || 0)),
                    settings.currency
                  )}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddDueModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold transition cursor-pointer shadow-sm"
                >
                  Save Due Entry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Money Receipt / Voucher Modal */}
      {collectedReceipt && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-sm w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between no-print">
              <span className="font-bold text-xs">Payment Receipt Voucher</span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Receipt
                </button>
                <button
                  onClick={() => setCollectedReceipt(null)}
                  className="p-1 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 bg-white text-slate-900 space-y-4 print:p-0">
              <div className="text-center border-b pb-3 border-slate-200">
                <h2 className="text-base font-bold uppercase tracking-wide">{settings.shopName}</h2>
                <p className="text-[10px] text-slate-500">{settings.address}</p>
                <p className="text-[10px] text-slate-500 font-mono">Tel: {settings.phone}</p>
                <div className="mt-2 inline-block bg-emerald-50 text-emerald-900 border border-emerald-200 font-bold px-3 py-1 rounded text-xs">
                  {isBn ? 'বাকি আদায় রসিদ' : 'MONEY RECEIPT'}
                </div>
              </div>

              <div className="grid grid-cols-2 text-xs gap-2 py-1 border-b border-slate-100">
                <div>
                  <span className="text-slate-500 text-[10px] block">RECEIPT NO</span>
                  <span className="font-mono font-bold text-slate-800">{collectedReceipt.receiptId}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 text-[10px] block">DATE</span>
                  <span className="font-mono">{formatDate(collectedReceipt.date)}</span>
                </div>
              </div>

              <div className="space-y-1.5 text-xs py-1 border-b border-slate-100">
                <div className="flex justify-between">
                  <span className="text-slate-500">Received From:</span>
                  <span className="font-bold">{collectedReceipt.entry.customerName}</span>
                </div>
                {collectedReceipt.entry.customerPhone && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">Contact:</span>
                    <span className="font-mono">{collectedReceipt.entry.customerPhone}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Account For:</span>
                  <span className="text-slate-800">{collectedReceipt.entry.description}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Payment Mode:</span>
                  <span className="font-semibold text-emerald-700">{collectedReceipt.method}</span>
                </div>
              </div>

              <div className="space-y-1 text-xs py-2 border-b border-slate-200">
                <div className="flex justify-between text-base font-bold text-emerald-700">
                  <span>Amount Paid:</span>
                  <span className="font-mono">{formatCurrency(collectedReceipt.amount, settings.currency)}</span>
                </div>
                <div className="flex justify-between text-rose-700 pt-1 border-t border-dashed border-slate-200">
                  <span>Remaining Due:</span>
                  <span className="font-mono font-bold">
                    {formatCurrency(collectedReceipt.remainingDue, settings.currency)}
                  </span>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-between text-[10px] text-slate-400">
                <span>Customer Signature</span>
                <span>Authorized Cashier</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <BenefitPayConfirmModal
        isOpen={Boolean(pendingBenefitConfirm)}
        amount={pendingBenefitConfirm?.amount || 0}
        currency={settings.currency || 'BHD'}
        bankAccounts={bankAccounts}
        initialBankId={pendingBenefitConfirm?.initialBankId}
        contextLabel={isBn ? 'বাকি আদায় BenefitPay জমা' : 'Due Collection BenefitPay Deposit'}
        language={language}
        onCancel={() => setPendingBenefitConfirm(null)}
        onConfirm={(chosenBankId) => {
          setPendingBenefitConfirm(null);
          setCollectBankId(chosenBankId);
          executeDueCollection(chosenBankId);
        }}
      />
    </div>
  );
};
