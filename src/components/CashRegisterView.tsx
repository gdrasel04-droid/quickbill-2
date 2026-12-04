import React, { useState, useMemo } from 'react';
import {
  Coins,
  Calendar,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Printer,
  Share2,
  Save,
  Clock,
  History,
  DollarSign,
  ShieldCheck,
  Calculator,
  User,
  Edit,
  Trash2,
  Search,
  Filter,
  Download,
  Eye,
  X,
  Copy,
  Check,
  Plus,
  RefreshCw,
  FileText,
  FileSpreadsheet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DailyCashClosing,
  Invoice,
  ShopExpense,
  BalanceTransferRecord,
  RepairJob,
  CustomerDueRecord,
  CustomerAdvanceRecord,
  PurchaseRecord,
  UsedPhonePurchase,
  ConsignmentItem,
  OwnerHandoverPurchase,
  CashBankEntry,
  AgentHandoverRecord,
  ShopSettings,
  CashDenominationCount,
  PartyPaymentRecord,
  CreditDebitNote,
} from '../types';
import { formatCurrency, formatDate, openWhatsAppLink, sanitizePdfText } from '../utils/helpers';
import { extractLocalDateString, formatLocalDateIso, isBankPaymentMethod } from '../utils/calculations';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { Language } from '../utils/i18n';
import { rsAlert } from './RSDialog';

interface CashRegisterViewProps {
  invoices: Invoice[];
  expenses: ShopExpense[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  customerAdvances?: CustomerAdvanceRecord[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments?: ConsignmentItem[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  cashBankEntries?: CashBankEntry[];
  agentHandovers?: AgentHandoverRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
  cashClosings: DailyCashClosing[];
  settings: ShopSettings;
  language?: Language;
  onSaveClosing: (closing: DailyCashClosing) => void;
  onDeleteClosing?: (closingId: string) => void;
  canDeleteRecords?: boolean;
}

export const CashRegisterView: React.FC<CashRegisterViewProps> = ({
  invoices,
  expenses,
  balanceTransfers,
  repairs,
  customerDues,
  customerAdvances = [],
  purchases,
  usedPhones,
  consignments = [],
  ownerHandoverPurchases = [],
  cashBankEntries = [],
  agentHandovers = [],
  partyPayments = [],
  creditDebitNotes = [],
  cashClosings,
  settings,
  language = 'en',
  onSaveClosing,
  onDeleteClosing,
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const todayStr = formatLocalDateIso(new Date());

  // Active form state for closing
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [openingCash, setOpeningCash] = useState<number>(() => {
    const existing = cashClosings.find((c) => c.date === todayStr);
    return existing ? existing.openingCash : 0;
  });

  const [cashierName, setCashierName] = useState<string>('Counter Cashier');
  const [closingNotes, setClosingNotes] = useState<string>('');

  // Manual Cash Adjustments for the day (e.g. Owner added extra float or took out cash)
  const [manualCashIn, setManualCashIn] = useState<number>(0);
  const [manualCashInReason, setManualCashInReason] = useState<string>('');
  const [manualCashOut, setManualCashOut] = useState<number>(0);
  const [manualCashOutReason, setManualCashOutReason] = useState<string>('');
  const [showManualDrawerBox, setShowManualDrawerBox] = useState<boolean>(false);

  // Physical Note Denominations (Standard Bahraini Dinar / Currency)
  const [denominations, setDenominations] = useState<CashDenominationCount>({
    note20: 0,
    note10: 0,
    note5: 0,
    note1: 0,
    noteHalf: 0,
    coins: 0,
  });

  const [manualCountedCash, setManualCountedCash] = useState<number | ''>('');
  const [useDenominationCounter, setUseDenominationCounter] = useState<boolean>(true);

  // Modals & Active actions
  const [activePrintClosing, setActivePrintClosing] = useState<DailyCashClosing | null>(null);
  const [viewingClosingBill, setViewingClosingBill] = useState<DailyCashClosing | null>(null);
  const [editingClosing, setEditingClosing] = useState<DailyCashClosing | null>(null);
  const [deletingClosing, setDeletingClosing] = useState<DailyCashClosing | null>(null);
  const [copiedBillId, setCopiedBillId] = useState<string | null>(null);

  // Past Closings filters
  const [historySearch, setHistorySearch] = useState<string>('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'all' | 'Balanced' | 'Excess' | 'Shortage'>('all');

  // Calculate live inflows and outflows for the selected date
  const summary = useMemo(() => {
    const toLocalDateKey = (raw?: string): string => extractLocalDateString(raw);

    // 1. Inflow: Counter POS Invoices paid in Cash (skip agent-assigned invoices; agent cash enters Drawer via Agent Handovers)
    let posCashTotal = 0;
    let posCount = 0;
    invoices.forEach((inv) => {
      if (!inv || inv.agentId) return;
      const invDate = toLocalDateKey(inv.date);
      const historyLogs = inv.paymentHistory || [];
      const historyTotal = historyLogs.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const origTotal = Number(inv.originalTotal ?? inv.total) || 0;
      const origPaid =
        inv.originalPaidAmount !== undefined
          ? Number(inv.originalPaidAmount) || 0
          : inv.paymentStatus === 'Paid'
          ? (Number(inv.paidAmount) || 0) > 0
            ? Number(inv.paidAmount) || 0
            : origTotal
          : Number(inv.paidAmount) || 0;
      const initialCollected = Math.max(0, origPaid - (Number(inv.advanceUsed) || 0) - historyTotal);
      let matchedToday = false;
      if (invDate === selectedDate && !isBankPaymentMethod(inv.paymentMethod || 'Cash')) {
        posCashTotal += initialCollected;
        if (initialCollected > 0 || (inv.paymentMethod || 'Cash') === 'Cash') {
          matchedToday = true;
        }
      }
      historyLogs.forEach((log) => {
        if ((log as any).viaPdcId || (log as any).viaPartyPaymentId) return;
        if (toLocalDateKey(log.date) === selectedDate) {
          const m = log.paymentMethod || 'Cash';
          if (m !== 'Customer Advance' && !isBankPaymentMethod(m)) {
            posCashTotal += Number(log.amount) || 0;
            matchedToday = true;
          }
        }
      });
      if (matchedToday) posCount++;
    });

    // 1b. Outflow: Invoice cash refunds issued on selectedDate
    const invoiceCashRefundsTotal = invoices.reduce((sum, inv) => {
      const rAmt = Number(inv.refundAmount) || 0;
      if (rAmt <= 0) return sum;
      const rMethod = (inv.refundMethod || inv.paymentMethod || 'Cash').trim();
      if (rMethod === 'Customer Advance' || isBankPaymentMethod(rMethod)) return sum;
      const rDate = toLocalDateKey(inv.refundDate || inv.returnedAt || inv.date);
      return rDate === selectedDate ? sum + rAmt : sum;
    }, 0) + creditDebitNotes.reduce((sum, note) => {
      if (!note || note.status === 'cancelled' || note.noteType !== 'credit' || note.settlementMode !== 'cash') return sum;
      return toLocalDateKey(note.date || note.createdAt) === selectedDate ? sum + (Number(note.totalAmount) || 0) : sum;
    }, 0);

    // 2. Inflow: Due collections logged on selectedDate (CustomerDueRecord)
    let dueCashTotal = 0;
    customerDues.forEach((due) => {
      due.payments?.forEach((p) => {
        if ((p as any).viaPdcId || (p as any).viaPartyPaymentId) return;
        const pDate = toLocalDateKey(p.date);
        const m = p.paymentMethod || 'Cash';
        if (pDate === selectedDate && m !== 'Customer Advance' && !isBankPaymentMethod(m)) {
          dueCashTotal += Number(p.amount) || 0;
        }
      });
    });
    partyPayments.forEach((pp) => {
      if (!pp || pp.direction !== 'in' || isBankPaymentMethod(pp.paymentMethod || 'Cash')) return;
      if (toLocalDateKey(pp.date || pp.createdAt) === selectedDate) {
        dueCashTotal += Number(pp.amount) || 0;
      }
    });
    creditDebitNotes.forEach((note) => {
      if (!note || note.status === 'cancelled' || note.noteType !== 'debit' || note.settlementMode !== 'cash') return;
      if (toLocalDateKey(note.date || note.createdAt) === selectedDate) {
        dueCashTotal += Number(note.totalAmount) || 0;
      }
    });

    // 3. Inflow: Repairs cash advance/collected on selectedDate (un-invoiced Cash advances + dated paymentHistory logs)
    let repairsCashTotal = 0;
    let repairsCount = 0;
    repairs.forEach((r) => {
      if (!r || r.status === 'Cancelled' || r.invoiceId) return;
      const rDate = toLocalDateKey(r.receivedDate || r.createdAt);
      const historyLogs = r.paymentHistory || [];
      const historyTotal = historyLogs.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const initialAdvance = Math.max(0, (Number(r.advancePaid) || 0) - historyTotal);
      let matched = false;
      if (rDate === selectedDate && !isBankPaymentMethod(r.paymentMethod || 'Cash') && initialAdvance > 0) {
        repairsCashTotal += initialAdvance;
        matched = true;
      }
      historyLogs.forEach((log) => {
        if ((log as any).viaPdcId || (log as any).viaPartyPaymentId) return;
        if (toLocalDateKey(log.date) === selectedDate && !isBankPaymentMethod(log.paymentMethod || 'Cash')) {
          repairsCashTotal += Number(log.amount) || 0;
          matched = true;
        }
      });
      if (matched) repairsCount++;
    });

    // 4. Inflow: Balance transfer / recharge cash collected on selectedDate (initial + dated paymentHistory logs, excluding Due)
    let transfersCashTotal = 0;
    let transfersCount = 0;
    balanceTransfers.forEach((bt) => {
      if (!bt || bt.status === 'Cancelled' || bt.status === 'Returned') return;
      const btDate = toLocalDateKey(bt.date);
      const historyLogs = bt.paymentHistory || [];
      const historyTotal = historyLogs.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const basePaid =
        bt.paymentStatus === 'Due'
          ? 0
          : bt.paymentStatus === 'Paid'
          ? (Number(bt.paidAmount) || 0) > 0
            ? Number(bt.paidAmount) || 0
            : Number(bt.customerChargeBhd || bt.amountBhd) || 0
          : Number(bt.paidAmount) || 0;
      const initialCash = Math.max(0, basePaid - historyTotal);
      let matched = false;
      if (btDate === selectedDate && !isBankPaymentMethod(bt.paymentMethod || 'Cash') && initialCash > 0) {
        transfersCashTotal += initialCash;
        matched = true;
      }
      historyLogs.forEach((log) => {
        if ((log as any).viaPdcId || (log as any).viaPartyPaymentId) return;
        if (toLocalDateKey(log.date) === selectedDate && !isBankPaymentMethod(log.paymentMethod || 'Cash')) {
          transfersCashTotal += Number(log.amount) || 0;
          matched = true;
        }
      });
      if (matched) transfersCount++;
    });

    // 5. Outflow: Shop Expenses paid in cash today
    const dayExpenses = expenses.filter((e) => {
      const eDate = toLocalDateKey(e.date);
      return eDate === selectedDate && !isBankPaymentMethod(e.paymentMethod || 'Cash');
    });
    const expensesCashTotal = dayExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    // 6. Outflow: Used Phones bought in cash today (do not count Due/unpaid portion)
    const dayUsedPhones = usedPhones.filter((u) => {
      const uDate = toLocalDateKey(u.date);
      return (
        uDate === selectedDate &&
        !isBankPaymentMethod(u.paymentMethod || 'Cash') &&
        u.paymentStatus !== 'Due'
      );
    });
    const usedPhonesCashTotal = dayUsedPhones.reduce((sum, u) => {
      if (u.paymentStatus === 'Paid') {
        return sum + ((Number(u.paidAmount) || 0) > 0 ? Number(u.paidAmount) || 0 : Number(u.buyPrice) || 0);
      }
      return sum + (Number(u.paidAmount) || 0);
    }, 0);

    // 7. Outflow: Purchases paid in cash on selectedDate (initial + dated paymentHistory logs)
    let purchasesCashTotal = 0;
    let purchasesCount = 0;
    purchases.forEach((pur) => {
      if (!pur) return;
      const pDate = toLocalDateKey(pur.date);
      const historyLogs = pur.paymentHistory || [];
      const historyTotal = historyLogs.reduce((s, p) => s + (Number(p.amount) || 0), 0);
      const initialPaid = Math.max(0, (Number(pur.paidAmount) || 0) - historyTotal);
      let matched = false;
      if (pDate === selectedDate && !isBankPaymentMethod(pur.paymentMethod || 'Cash') && initialPaid > 0) {
        purchasesCashTotal += initialPaid;
        matched = true;
      }
      historyLogs.forEach((log) => {
        if ((log as any).viaPdcId || (log as any).viaPartyPaymentId) return;
        if (toLocalDateKey(log.date) === selectedDate && !isBankPaymentMethod(log.paymentMethod || 'Cash')) {
          purchasesCashTotal += Number(log.amount) || 0;
          matched = true;
        }
      });
      if (matched) purchasesCount++;
    });
    partyPayments.forEach((pp) => {
      if (!pp || pp.direction !== 'out' || isBankPaymentMethod(pp.paymentMethod || 'Cash')) return;
      if (toLocalDateKey(pp.date || pp.createdAt) === selectedDate) {
        purchasesCashTotal += Number(pp.amount) || 0;
        purchasesCount++;
      }
    });

    // 8. Outflow: Consignment cash advances & settlements paid on selectedDate
    let consignmentCashOut = 0;
    let consignmentCount = 0;
    consignments.forEach((c) => {
      if (!c) return;
      let matched = false;
      const advAmt = Number(c.advancePaidToConsignor) || 0;
      if (advAmt > 0 && !isBankPaymentMethod(c.advancePaymentMethod || 'Cash')) {
        if (toLocalDateKey(c.date || c.createdAt) === selectedDate) {
          consignmentCashOut += advAmt;
          matched = true;
        }
      }
      const setAmt = Number(c.settledAmount) || 0;
      if (setAmt > 0 && !isBankPaymentMethod(c.settlementPaymentMethod || 'Cash')) {
        if (toLocalDateKey(c.settlementDate || c.updatedAt) === selectedDate) {
          consignmentCashOut += setAmt;
          matched = true;
        }
      }
      if (matched) consignmentCount++;
    });

    // 9. Inflow: Customer Cash Advances received today (skip internal 'Customer Advance' refund credits)
    const customerAdvancesCashIn = customerAdvances.reduce((sum, adv) => {
      if (!adv) return sum;
      const pm = adv.paymentMethod || 'Cash';
      if (pm === 'Customer Advance' || adv.id.startsWith('ADV-REF-') || isBankPaymentMethod(pm)) {
        return sum;
      }
      return toLocalDateKey(adv.date || adv.createdAt) === selectedDate ? sum + (Number(adv.amount) || 0) : sum;
    }, 0);

    // 10. Inflow: Field Agent Handovers deposited to Shop Cash Drawer today
    const agentHandoverCashIn = agentHandovers.reduce((sum, h) => {
      if (!h || (h.destination || 'cash_drawer') !== 'cash_drawer') return sum;
      return toLocalDateKey(h.date || h.createdAt) === selectedDate ? sum + (Number(h.amount) || 0) : sum;
    }, 0);

    // 11. Ledger Cash Adjustments & Bank <-> Cash Transfers today
    let bankToCashIn = 0;
    let cashToBankOut = 0;
    cashBankEntries.forEach((e) => {
      if (!e || toLocalDateKey(e.date || e.createdAt) !== selectedDate) return;
      const amt = Number(e.amount) || 0;
      if (e.entryType === 'cash_in' || e.entryType === 'bank_to_cash') bankToCashIn += amt;
      if (e.entryType === 'cash_out' || e.entryType === 'cash_to_bank') cashToBankOut += amt;
    });

    // 12. Outflow: Owner Handover Counter Purchases paid in Cash today
    const handoverPurchasesCashOut = ownerHandoverPurchases.reduce((sum, p) => {
      if (!p || p.paymentSource === 'bank') return sum;
      return toLocalDateKey(p.date || p.createdAt) === selectedDate ? sum + (Number(p.amount) || 0) : sum;
    }, 0);

    // Totals including all cash drawer inflows & outflows
    const totalCashIn =
      posCashTotal +
      dueCashTotal +
      repairsCashTotal +
      transfersCashTotal +
      customerAdvancesCashIn +
      agentHandoverCashIn +
      bankToCashIn +
      (Number(manualCashIn) || 0);
    const totalCashOut =
      expensesCashTotal +
      usedPhonesCashTotal +
      purchasesCashTotal +
      invoiceCashRefundsTotal +
      consignmentCashOut +
      handoverPurchasesCashOut +
      cashToBankOut +
      (Number(manualCashOut) || 0);
    const expectedCashInDrawer = openingCash + totalCashIn - totalCashOut;

    return {
      posCashTotal,
      posCount,
      dueCashTotal,
      repairsCashTotal,
      repairsCount,
      transfersCashTotal,
      transfersCount,
      customerAdvancesCashIn,
      agentHandoverCashIn,
      bankToCashIn,
      expensesCashTotal,
      expensesCount: dayExpenses.length,
      usedPhonesCashTotal,
      usedPhonesCount: dayUsedPhones.length,
      purchasesCashTotal,
      purchasesCount,
      invoiceCashRefundsTotal,
      consignmentCashOut,
      consignmentCount,
      handoverPurchasesCashOut,
      cashToBankOut,
      manualCashIn: Number(manualCashIn) || 0,
      manualCashOut: Number(manualCashOut) || 0,
      totalCashIn,
      totalCashOut,
      expectedCashInDrawer,
    };
  }, [
    selectedDate,
    openingCash,
    invoices,
    customerDues,
    customerAdvances,
    repairs,
    balanceTransfers,
    expenses,
    usedPhones,
    purchases,
    consignments,
    ownerHandoverPurchases,
    cashBankEntries,
    agentHandovers,
    partyPayments,
    creditDebitNotes,
    manualCashIn,
    manualCashOut,
  ]);

  // Denominations Total
  const denominationsTotal = useMemo(() => {
    const n20 = (Number(denominations.note20) || 0) * 20;
    const n10 = (Number(denominations.note10) || 0) * 10;
    const n5 = (Number(denominations.note5) || 0) * 5;
    const n1 = (Number(denominations.note1) || 0) * 1;
    const nHalf = (Number(denominations.noteHalf) || 0) * 0.5;
    const c = Number(denominations.coins) || 0;
    return n20 + n10 + n5 + n1 + nHalf + c;
  }, [denominations]);

  const countedCash = useDenominationCounter
    ? denominationsTotal
    : manualCountedCash === ''
    ? summary.expectedCashInDrawer
    : Number(manualCountedCash);

  const variance = countedCash - summary.expectedCashInDrawer;
  const isBalanced = Math.abs(variance) < 0.005;
  const status: 'Balanced' | 'Excess' | 'Shortage' = isBalanced
    ? 'Balanced'
    : variance > 0
    ? 'Excess'
    : 'Shortage';

  // Construct current day's closing record object
  const getCurrentDayClosingRecord = (): DailyCashClosing => {
    const combinedNotes = [
      closingNotes.trim(),
      manualCashInReason ? (isBn ? `[ক্যাশ জমা: ${manualCashInReason}]` : `[Cash In: ${manualCashInReason}]`) : '',
      manualCashOutReason ? (isBn ? `[ক্যাশ উত্তোলন: ${manualCashOutReason}]` : `[Cash Out: ${manualCashOutReason}]`) : '',
    ]
      .filter(Boolean)
      .join(' | ');

    return {
      id: `DCR-${selectedDate}`,
      date: selectedDate,
      closedAt: new Date().toISOString(),
      closedBy: cashierName || 'Counter Cashier',
      openingCash: Number(openingCash) || 0,
      posSalesCash: summary.posCashTotal,
      dueCollectedCash: summary.dueCashTotal,
      repairsCash: summary.repairsCashTotal,
      transfersCashIn: summary.transfersCashTotal,
      customerAdvancesCash: summary.customerAdvancesCashIn,
      agentHandoverCashIn: summary.agentHandoverCashIn,
      bankToCashIn: summary.bankToCashIn,
      manualCashIn: summary.manualCashIn,
      expensesCash: summary.expensesCashTotal,
      usedPhoneBuyCash: summary.usedPhonesCashTotal,
      purchasesCash: summary.purchasesCashTotal,
      invoiceCashRefunds: summary.invoiceCashRefundsTotal,
      consignmentCashOut: summary.consignmentCashOut,
      handoverPurchasesCashOut: summary.handoverPurchasesCashOut,
      cashToBankOut: summary.cashToBankOut,
      manualCashOut: summary.manualCashOut,
      expectedCash: summary.expectedCashInDrawer,
      actualCashCounted: countedCash,
      difference: variance,
      status,
      denominations: useDenominationCounter ? denominations : undefined,
      notes: combinedNotes,
    };
  };

  const handleSaveDayClosing = () => {
    const record = getCurrentDayClosingRecord();
    onSaveClosing(record);
    void rsAlert(
      isBn
        ? `${selectedDate} তারিখের দিন সমাপনী ক্যাশ হিসাব সফলভাবে সংরক্ষিত হয়েছে!`
        : `Cash closing for ${selectedDate} saved successfully!`,
      isBn ? 'ক্যাশ সমাপনী সংরক্ষিত' : 'Day Closing Saved'
    );
  };

  // Helper to format MAIN BILL TEXT for WhatsApp or Clipboard
  const generateMainBillText = (c: DailyCashClosing): string => {
    const totalIn =
      (c.posSalesCash || 0) +
      (c.dueCollectedCash || 0) +
      (c.repairsCash || 0) +
      (c.transfersCashIn || 0) +
      (c.customerAdvancesCash || 0) +
      (c.agentHandoverCashIn || 0) +
      (c.bankToCashIn || 0) +
      (c.manualCashIn || 0);

    const totalOut =
      (c.expensesCash || 0) +
      (c.usedPhoneBuyCash || 0) +
      (c.purchasesCash || 0) +
      (c.invoiceCashRefunds || 0) +
      (c.consignmentCashOut || 0) +
      (c.handoverPurchasesCashOut || 0) +
      (c.cashToBankOut || 0) +
      (c.manualCashOut || 0);

    const statusLabel =
      c.status === 'Balanced'
        ? (isBn ? '✅ সঠিক ও মিল আছে' : '✅ Balanced')
        : c.status === 'Excess'
        ? (isBn ? `📈 অতিরিক্ত ক্যাশ (+${formatCurrency(c.difference, settings.currency)})` : `📈 Excess (+${formatCurrency(c.difference, settings.currency)})`)
        : (isBn ? `📉 ক্যাশ ঘাটতি (${formatCurrency(c.difference, settings.currency)})` : `📉 Shortage (${formatCurrency(c.difference, settings.currency)})`);

    let denomText = '';
    if (c.denominations) {
      const d = c.denominations;
      denomText =
        (isBn ? `\n💵 *নোট গণনা:*\n` : `\n💵 *Denominations:*\n`) +
        `${isBn ? '২০x' : '20x'}${d.note20 || 0} | ${isBn ? '১০x' : '10x'}${d.note10 || 0} | ${isBn ? '৫x' : '5x'}${d.note5 || 0} | ${isBn ? '১x' : '1x'}${d.note1 || 0} | ${isBn ? '০.৫x' : '0.5x'}${d.noteHalf || 0} | ${isBn ? 'কয়েন' : 'Coins'}:${d.coins || 0}\n`;
    }

    if (isBn) {
      return (
        `🏪 *${settings.shopName} - দৈনিক ক্যাশ সমাপনী হিসাব*\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `🧾 ভাউচার নং: ${c.id}\n` +
        `📅 তারিখ: ${formatDate(c.date)} | সময়: ${c.closedAt ? new Date(c.closedAt).toLocaleTimeString() : 'N/A'}\n` +
        `👤 ক্যাশিয়ার: ${c.closedBy}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `💰 *সকালের প্রারম্ভিক ক্যাশ:* ${formatCurrency(c.openingCash, settings.currency)}\n\n` +
        `📥 *মোট নগদ আগমন (+):*\n` +
        `• বিক্রয় ক্যাশ: ${formatCurrency(c.posSalesCash, settings.currency)}\n` +
        `• বকেয়া আদায়: ${formatCurrency(c.dueCollectedCash, settings.currency)}\n` +
        `• মেরামত ও সার্ভিসিং: ${formatCurrency(c.repairsCash, settings.currency)}\n` +
        `• ব্যালেন্স ট্রান্সফার / রিচার্জ: ${formatCurrency(c.transfersCashIn, settings.currency)}\n` +
        (c.customerAdvancesCash ? `• কাস্টমার অ্যাডভান্স ক্যাশ: ${formatCurrency(c.customerAdvancesCash, settings.currency)}\n` : '') +
        (c.agentHandoverCashIn ? `• এজেন্ট ক্যাশ হ্যান্ডওভার: ${formatCurrency(c.agentHandoverCashIn, settings.currency)}\n` : '') +
        (c.bankToCashIn ? `• ব্যাংক থেকে ড্রয়ারে জমা: ${formatCurrency(c.bankToCashIn, settings.currency)}\n` : '') +
        (c.manualCashIn ? `• ড্রয়ারে ক্যাশ জমা: ${formatCurrency(c.manualCashIn, settings.currency)}\n` : '') +
        `*সর্বমোট আগমন:* ${formatCurrency(totalIn, settings.currency)}\n\n` +
        `📤 *মোট নগদ খরচ (-):*\n` +
        `• দোকান খরচ: ${formatCurrency(c.expensesCash, settings.currency)}\n` +
        `• পুরাতন ফোন ক্রয়: ${formatCurrency(c.usedPhoneBuyCash, settings.currency)}\n` +
        `• সাপ্লায়ার পণ্য ক্রয়: ${formatCurrency(c.purchasesCash, settings.currency)}\n` +
        (c.invoiceCashRefunds ? `• কাস্টমার রিফান্ড ক্যাশ: ${formatCurrency(c.invoiceCashRefunds, settings.currency)}\n` : '') +
        (c.consignmentCashOut ? `• কনসাইনমেন্ট প্রদান: ${formatCurrency(c.consignmentCashOut, settings.currency)}\n` : '') +
        (c.handoverPurchasesCashOut ? `• হ্যান্ডওভার ক্রয় ক্যাশ: ${formatCurrency(c.handoverPurchasesCashOut, settings.currency)}\n` : '') +
        (c.cashToBankOut ? `• ড্রয়ার থেকে ব্যাংকে জমা: ${formatCurrency(c.cashToBankOut, settings.currency)}\n` : '') +
        (c.manualCashOut ? `• ড্রয়ার থেকে উত্তোলন: ${formatCurrency(c.manualCashOut, settings.currency)}\n` : '') +
        `*সর্বমোট খরচ:* ${formatCurrency(totalOut, settings.currency)}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `💵 *হিসাবমতে ড্রয়ার ক্যাশ:* ${formatCurrency(c.expectedCash, settings.currency)}\n` +
        `🪙 *গণনাকৃত ড্রয়ার ক্যাশ:* ${formatCurrency(c.actualCashCounted, settings.currency)}\n` +
        `📊 *পার্থক্য:* ${statusLabel}\n` +
        denomText +
        (c.notes ? `\n📝 মন্তব্য: ${c.notes}\n` : '') +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `📍 ${settings.address} | 📞 ${settings.phone}\n` +
        `*** সমাপনী দৈনিক ক্যাশ ভাউচার ***`
      );
    }

    return (
      `🏪 *${settings.shopName} - Daily Cash Closing Z-Report*\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `🧾 Voucher No: ${c.id}\n` +
      `📅 Date: ${formatDate(c.date)} | Time: ${c.closedAt ? new Date(c.closedAt).toLocaleTimeString() : 'N/A'}\n` +
      `👤 Cashier: ${c.closedBy}\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `💰 *Opening Float:* ${formatCurrency(c.openingCash, settings.currency)}\n\n` +
      `📥 *Cash Inflows (+):*\n` +
      `• POS Cash Sales: ${formatCurrency(c.posSalesCash, settings.currency)}\n` +
      `• Due Collections: ${formatCurrency(c.dueCollectedCash, settings.currency)}\n` +
      `• Repairs & Services: ${formatCurrency(c.repairsCash, settings.currency)}\n` +
      `• Balance Transfers: ${formatCurrency(c.transfersCashIn, settings.currency)}\n` +
      (c.customerAdvancesCash ? `• Customer Advances: ${formatCurrency(c.customerAdvancesCash, settings.currency)}\n` : '') +
      (c.agentHandoverCashIn ? `• Agent Handovers: ${formatCurrency(c.agentHandoverCashIn, settings.currency)}\n` : '') +
      (c.bankToCashIn ? `• Bank to Cash Drawer: ${formatCurrency(c.bankToCashIn, settings.currency)}\n` : '') +
      (c.manualCashIn ? `• Manual Cash In: ${formatCurrency(c.manualCashIn, settings.currency)}\n` : '') +
      `*Total Inflow:* ${formatCurrency(totalIn, settings.currency)}\n\n` +
      `📤 *Cash Outflows (-):*\n` +
      `• Shop Expenses: ${formatCurrency(c.expensesCash, settings.currency)}\n` +
      `• Used Phone Purchases: ${formatCurrency(c.usedPhoneBuyCash, settings.currency)}\n` +
      `• Supplier Stock Purchases: ${formatCurrency(c.purchasesCash, settings.currency)}\n` +
      (c.invoiceCashRefunds ? `• Invoice Cash Refunds: ${formatCurrency(c.invoiceCashRefunds, settings.currency)}\n` : '') +
      (c.consignmentCashOut ? `• Consignment Payouts: ${formatCurrency(c.consignmentCashOut, settings.currency)}\n` : '') +
      (c.handoverPurchasesCashOut ? `• Handover Purchases: ${formatCurrency(c.handoverPurchasesCashOut, settings.currency)}\n` : '') +
      (c.cashToBankOut ? `• Cash Deposit to Bank: ${formatCurrency(c.cashToBankOut, settings.currency)}\n` : '') +
      (c.manualCashOut ? `• Manual Cash Out: ${formatCurrency(c.manualCashOut, settings.currency)}\n` : '') +
      `*Total Outflow:* ${formatCurrency(totalOut, settings.currency)}\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `💵 *Expected Cash:* ${formatCurrency(c.expectedCash, settings.currency)}\n` +
      `🪙 *Counted Cash:* ${formatCurrency(c.actualCashCounted, settings.currency)}\n` +
      `📊 *Variance:* ${statusLabel}\n` +
      denomText +
      (c.notes ? `\n📝 Notes: ${c.notes}\n` : '') +
      `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `📍 ${settings.address} | 📞 ${settings.phone}\n` +
      `*** System Generated Daily Cash Voucher ***`
    );
  };

  // WhatsApp Sender for ANY closing (Current day or Past Closing)
  const handleSendWhatsAppForClosing = (c: DailyCashClosing) => {
    const text = generateMainBillText(c);

    // Auto copy to clipboard for convenience
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }

    const cleanPhone = settings.phone.replace(/[^0-9]/g, '');
    const url = cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;

    openWhatsAppLink(url);
  };

  // Copy Bill Text with visual feedback
  const handleCopyBillText = (c: DailyCashClosing) => {
    const text = generateMainBillText(c);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text);
      setCopiedBillId(c.id);
      setTimeout(() => setCopiedBillId(null), 2500);
    }
  };

  // Print Bill trigger
  const handlePrintClosing = (c: DailyCashClosing) => {
    setActivePrintClosing(c);
    setTimeout(() => {
      window.print();
    }, 150);
  };

  // Filtered Past Closings
  const filteredClosings = useMemo(() => {
    return cashClosings.filter((c) => {
      const matchSearch =
        !historySearch ||
        c.date.includes(historySearch) ||
        c.id.toLowerCase().includes(historySearch.toLowerCase()) ||
        c.closedBy.toLowerCase().includes(historySearch.toLowerCase()) ||
        (c.notes && c.notes.toLowerCase().includes(historySearch.toLowerCase()));

      const matchStatus =
        historyStatusFilter === 'all' || c.status === historyStatusFilter;

      return matchSearch && matchStatus;
    });
  }, [cashClosings, historySearch, historyStatusFilter]);

  // Export Past Closings to CSV
  const handleExportCSV = () => {
    if (cashClosings.length === 0) return;

    const headers = [
      'Closing ID',
      'Date',
      'Closed At',
      'Cashier',
      'Opening Cash',
      'POS Sales',
      'Due Collected',
      'Repairs Cash',
      'Transfers Cash In',
      'Manual In',
      'Expenses',
      'Used Phones Buy',
      'Purchases',
      'Manual Out',
      'Expected Cash',
      'Actual Counted',
      'Difference',
      'Status',
      'Notes',
    ];

    const rows = cashClosings.map((c) => [
      c.id,
      c.date,
      c.closedAt,
      `"${c.closedBy.replace(/"/g, '""')}"`,
      c.openingCash,
      c.posSalesCash,
      c.dueCollectedCash,
      c.repairsCash,
      c.transfersCashIn,
      c.manualCashIn || 0,
      c.expensesCash,
      c.usedPhoneBuyCash,
      c.purchasesCash,
      c.manualCashOut || 0,
      c.expectedCash,
      c.actualCashCounted,
      c.difference,
      c.status,
      `"${(c.notes || '').replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,\uFEFF' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `daily_cash_closings_${todayStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPdf = (singleClosing?: DailyCashClosing) => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const cur = settings.currency || 'BHD';
    const targetList = singleClosing ? [singleClosing] : filteredClosings;
    const label = singleClosing ? singleClosing.date : todayStr;

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sanitizePdfText(settings.shopName || 'Quick Line Phone Accessories').toUpperCase(), 14, 11);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(
      singleClosing
        ? `Daily Cash Register Z-Closing Voucher (${singleClosing.id} | ${singleClosing.date})`
        : `Daily Cash Register Z-Closings History (${targetList.length} records)`,
      14,
      18
    );
    doc.text(`Generated: ${todayStr}`, pageWidth - 14, 18, { align: 'right' });

    autoTable(doc, {
      startY: 32,
      head: [[
        'Date',
        'Voucher ID',
        'Cashier',
        `Opening (${cur})`,
        `POS Cash`,
        `Dues/Rep/BT`,
        `Handover/Adv`,
        `Total Out`,
        `Expected (${cur})`,
        `Counted (${cur})`,
        `Diff`,
        'Status',
      ]],
      body: targetList.map((c) => {
        const otherIn = (c.dueCollectedCash || 0) + (c.repairsCash || 0) + (c.transfersCashIn || 0);
        const handoverIn = (c.agentHandoverCashIn || 0) + (c.customerAdvancesCash || 0) + (c.bankToCashIn || 0) + (c.manualCashIn || 0);
        const totOut =
          (c.expensesCash || 0) +
          (c.usedPhoneBuyCash || 0) +
          (c.purchasesCash || 0) +
          (c.invoiceCashRefunds || 0) +
          (c.consignmentCashOut || 0) +
          (c.handoverPurchasesCashOut || 0) +
          (c.cashToBankOut || 0) +
          (c.manualCashOut || 0);
        return [
          c.date,
          sanitizePdfText(c.id),
          sanitizePdfText(c.closedBy),
          (c.openingCash || 0).toFixed(3),
          (c.posSalesCash || 0).toFixed(3),
          otherIn.toFixed(3),
          handoverIn.toFixed(3),
          totOut.toFixed(3),
          (c.expectedCash || 0).toFixed(3),
          (c.actualCashCounted || 0).toFixed(3),
          (c.difference || 0).toFixed(3),
          c.status,
        ];
      }),
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255] },
      margin: { left: 14, right: 14 },
    });

    doc.save(`Cash-Register-Z-Closing-${label}.pdf`);
  };

  const handleExportExcel = (singleClosing?: DailyCashClosing) => {
    const cur = settings.currency || 'BHD';
    const targetList = singleClosing ? [singleClosing] : filteredClosings;
    const label = singleClosing ? singleClosing.date : todayStr;
    exportWorkbookToExcel(`Cash-Register-Z-Closing-${label}`, [
      {
        name: 'Z-Closings',
        headers: [
          'Closing ID',
          'Date',
          'Cashier',
          `Opening (${cur})`,
          `POS Counter Cash (${cur})`,
          `Due Cash (${cur})`,
          `Repairs Cash (${cur})`,
          `Balance Transfer Cash (${cur})`,
          `Customer Advances Cash (${cur})`,
          `Agent Handover Cash (${cur})`,
          `Bank-to-Cash / Ledger In (${cur})`,
          `Manual Cash In (${cur})`,
          `Expenses Cash (${cur})`,
          `Used Phones Cash (${cur})`,
          `Purchases Cash (${cur})`,
          `Invoice Refunds Cash (${cur})`,
          `Consignment Cash (${cur})`,
          `Counter Buy Cash (${cur})`,
          `Cash-to-Bank / Ledger Out (${cur})`,
          `Manual Cash Out (${cur})`,
          `Expected Drawer Cash (${cur})`,
          `Actual Counted Cash (${cur})`,
          `Variance (${cur})`,
          'Status',
          'Notes',
        ],
        rows: targetList.map((c) => [
          c.id,
          c.date,
          c.closedBy,
          +(c.openingCash || 0).toFixed(3),
          +(c.posSalesCash || 0).toFixed(3),
          +(c.dueCollectedCash || 0).toFixed(3),
          +(c.repairsCash || 0).toFixed(3),
          +(c.transfersCashIn || 0).toFixed(3),
          +(c.customerAdvancesCash || 0).toFixed(3),
          +(c.agentHandoverCashIn || 0).toFixed(3),
          +(c.bankToCashIn || 0).toFixed(3),
          +(c.manualCashIn || 0).toFixed(3),
          +(c.expensesCash || 0).toFixed(3),
          +(c.usedPhoneBuyCash || 0).toFixed(3),
          +(c.purchasesCash || 0).toFixed(3),
          +(c.invoiceCashRefunds || 0).toFixed(3),
          +(c.consignmentCashOut || 0).toFixed(3),
          +(c.handoverPurchasesCashOut || 0).toFixed(3),
          +(c.cashToBankOut || 0).toFixed(3),
          +(c.manualCashOut || 0).toFixed(3),
          +(c.expectedCash || 0).toFixed(3),
          +(c.actualCashCounted || 0).toFixed(3),
          +(c.difference || 0).toFixed(3),
          c.status,
          c.notes || '',
        ]),
      },
    ]);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Print styles override to ensure only the MAIN BILL prints cleanly */}
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #main-closing-print-voucher, #main-closing-print-voucher * {
            visibility: visible !important;
          }
          #main-closing-print-voucher {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            display: block !important;
          }
        }
      `}</style>

      {/* Top Banner */}
      <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-teal-950 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-emerald-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex items-center gap-1">
                <Coins className="w-3.5 h-3.5" /> Shift & Cash Drawer Control
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-500/20 text-teal-300 border border-teal-400/30">
                Daily Z-Closing Bill
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Coins className="w-7 h-7 text-emerald-400" />
              {isBn ? 'দৈনিক ক্যাশ ড্রয়ার ও সমাপনী হিসাব' : 'Daily Cash Register & Z-Closing'}
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-xl">
              {isBn
                ? 'কাউন্টারের প্রারম্ভিক ক্যাশ, আজকের মোট নগদ বিক্রি, খরচ ও বাকি আদায় মিলিয়ে দিন সমাপনী মূল বিল সংরক্ষণ, এডিট, প্রিন্ট ও হোয়াটসঅ্যাপ করুন।'
                : 'Manage opening float, live cash sales, due collections, repair cash, physical counting, and view/print/WhatsApp complete historical Z-bills.'}
            </p>
          </div>

          {/* Date Selector & Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 bg-white/10 px-3 py-1.5 rounded-xl border border-white/20">
              <Calendar className="w-4 h-4 text-emerald-300" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-transparent text-sm font-semibold text-white focus:outline-none cursor-pointer"
              />
            </div>

            <button
              onClick={() => {
                const rec = getCurrentDayClosingRecord();
                handleSendWhatsAppForClosing(rec);
              }}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              title={isBn ? "আজকের মূল বিল WhatsApp-এ পাঠান" : "Send Today's Closing Bill via WhatsApp"}
            >
              <Share2 className="w-4 h-4" />
              {isBn ? 'হোয়াটসঅ্যাপে মূল বিল' : 'WhatsApp Main Bill'}
            </button>

            <button
              onClick={() => {
                const rec = getCurrentDayClosingRecord();
                handlePrintClosing(rec);
              }}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-md border border-slate-700 transition-all cursor-pointer"
              title={isBn ? "আজকের মূল বিল প্রিন্ট করুন" : "Print Today's Closing Bill"}
            >
              <Printer className="w-4 h-4" />
              {isBn ? 'মূল বিল প্রিন্ট' : 'Print Main Bill'}
            </button>

            <button
              onClick={() => {
                const rec = getCurrentDayClosingRecord();
                setViewingClosingBill(rec);
              }}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              title={isBn ? "আজকের বিল ভিউ দেখুন" : "View Closing Bill Preview"}
            >
              <Eye className="w-4 h-4" />
              {isBn ? 'মূল বিল প্রিভিউ' : 'Preview Bill'}
            </button>

            <button
              type="button"
              onClick={() => handleExportPdf(getCurrentDayClosingRecord())}
              className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 border border-white/20 transition-all cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              PDF
            </button>

            <button
              type="button"
              onClick={() => handleExportExcel(getCurrentDayClosingRecord())}
              className="px-3 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel
            </button>
          </div>
        </div>

        {/* Quick Highlights Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-800">
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'সকালের প্রারম্ভিক ক্যাশ' : 'Opening Cash'}</div>
            <div className="text-lg font-bold text-white mt-0.5">{formatCurrency(openingCash, settings.currency)}</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'মোট নগদ আগমন (+)' : 'Total Cash In (+)'}</div>
            <div className="text-lg font-bold text-emerald-400 mt-0.5">{formatCurrency(summary.totalCashIn, settings.currency)}</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'মোট নগদ ব্যয় (-)' : 'Total Cash Out (-)'}</div>
            <div className="text-lg font-bold text-rose-400 mt-0.5">{formatCurrency(summary.totalCashOut, settings.currency)}</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'হিসাবমতে ড্রয়ার ক্যাশ' : 'Expected Drawer Cash'}</div>
            <div className="text-lg font-bold text-amber-300 mt-0.5">{formatCurrency(summary.expectedCashInDrawer, settings.currency)}</div>
          </div>
        </div>
      </div>

      {/* Main Grid: Left Side Live Calculations, Right Side Physical Cash Counting */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Cash Flow Details (7 cols) */}
        <div className="lg:col-span-7 space-y-5">
          {/* Opening Cash Input Card */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-600" />
              {isBn ? '১. সকালের প্রারম্ভিক ড্রয়ার ক্যাশ' : '1. Opening Drawer Balance'}
            </h3>
            <div className="flex items-center gap-3">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                  {settings.currency}
                </span>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={openingCash}
                  onChange={(e) => setOpeningCash(Number(e.target.value) || 0)}
                  placeholder="0.000"
                  className="w-full pl-12 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-base font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:bg-white focus:outline-none"
                />
              </div>
              <span className="text-xs text-slate-500 max-w-xs">
                {isBn ? 'দোকান খোলার সময় ড্রয়ারে যত টাকা রাখা হয়েছিল।' : 'Cash float kept in drawer at start of day.'}
              </span>
            </div>
          </div>

          {/* Cash Inflow Breakdown */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <ArrowDownRight className="w-4 h-4 text-emerald-600" />
                {isBn ? '২. আজকের নগদ আগমন (+)' : '2. Cash Inflow Today (+)'}
              </h3>
              <span className="text-sm font-bold text-emerald-600">
                +{formatCurrency(summary.totalCashIn, settings.currency)}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'পণ্য বিক্রয়' : 'POS Cash Sales'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? `${summary.posCount} টি নগদ বিক্রয় চালান` : `${summary.posCount} cash sales invoices`}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.posCashTotal, settings.currency)}</div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'বাকির খাতা নগদ আদায়' : 'Due Collections'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? 'বাকি পরিশোধ থেকে প্রাপ্ত নগদ' : 'Cash collected from customer dues'}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.dueCashTotal, settings.currency)}</div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'সার্ভিসিং ও মেরামত নগদ' : 'Repair Jobs Cash'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? `${summary.repairsCount} টি সার্ভিসিং জব নগদ` : `${summary.repairsCount} cash repair jobs`}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.repairsCashTotal, settings.currency)}</div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'ব্যালেন্স ও রিচার্জ ক্যাশ ইন' : 'Balance Transfers'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? `${summary.transfersCount} টি লেনদেন` : `${summary.transfersCount} transactions`}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.transfersCashTotal, settings.currency)}</div>
              </div>

              {summary.customerAdvancesCashIn > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-teal-50/70 border border-teal-100 rounded-xl">
                  <div>
                    <div className="font-semibold text-teal-900">{isBn ? 'কাস্টমার অগ্রিম জমা (Cash)' : 'Customer Advances (Cash)'}</div>
                    <div className="text-[11px] text-teal-700">{isBn ? 'আজ প্রাপ্ত অগ্রিম নগদ' : 'Advance deposits received today'}</div>
                  </div>
                  <div className="font-bold text-teal-800">+{formatCurrency(summary.customerAdvancesCashIn, settings.currency)}</div>
                </div>
              )}

              {summary.agentHandoverCashIn > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-indigo-50/70 border border-indigo-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-indigo-900">{isBn ? 'ফিল্ড এজেন্ট হ্যান্ডওভার (ড্রয়ার)' : 'Agent Cash Handovers (Drawer)'}</div>
                    <div className="text-[11px] text-indigo-700">{isBn ? 'এজেন্টদের কাছ থেকে ড্রয়ারে জমা' : 'Field agent cash deposited to drawer'}</div>
                  </div>
                  <div className="font-bold text-indigo-800">+{formatCurrency(summary.agentHandoverCashIn, settings.currency)}</div>
                </div>
              )}

              {summary.bankToCashIn > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-blue-900">{isBn ? 'ব্যাংক থেকে ড্রয়ার / ক্যাশ-ইন' : 'Bank-to-Cash / Ledger Cash In'}</div>
                    <div className="text-[11px] text-blue-700">{isBn ? 'ক্যাশ ও ব্যাংক লেজার জমা' : 'Manual cash-in or bank withdrawals to drawer'}</div>
                  </div>
                  <div className="font-bold text-blue-800">+{formatCurrency(summary.bankToCashIn, settings.currency)}</div>
                </div>
              )}

              {summary.manualCashIn > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-emerald-50/60 border border-emerald-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-emerald-900">{isBn ? 'ড্রয়ারে ম্যানুয়াল ক্যাশ জমা' : 'Manual Cash In'}</div>
                    <div className="text-[11px] text-emerald-600">
                      {manualCashInReason || (isBn ? 'অতিরিক্ত নগদ জমা' : 'Extra cash deposit to drawer')}
                    </div>
                  </div>
                  <div className="font-bold text-emerald-800">{formatCurrency(summary.manualCashIn, settings.currency)}</div>
                </div>
              )}
            </div>
          </div>

          {/* Cash Outflow Breakdown */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <ArrowUpRight className="w-4 h-4 text-rose-600" />
                {isBn ? '৩. আজকের নগদ ব্যয় (-)' : '3. Cash Outflow Today (-)'}
              </h3>
              <span className="text-sm font-bold text-rose-600">
                -{formatCurrency(summary.totalCashOut, settings.currency)}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'দোকানের খরচ' : 'Shop Expenses'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? `${summary.expensesCount} টি খরচ এন্ট্রি` : `${summary.expensesCount} expense entries`}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.expensesCashTotal, settings.currency)}</div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'পুরাতন ফোন ক্রয় বাবদ নগদ ব্যয়' : 'Used Phone Purchases'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? `${summary.usedPhonesCount} টি পুরাতন ফোন নগদ কেনা` : `${summary.usedPhonesCount} used phone cash purchases`}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.usedPhonesCashTotal, settings.currency)}</div>
              </div>

              <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                <div>
                  <div className="font-semibold text-slate-800">{isBn ? 'সাপ্লায়ার স্টক ক্রয় নগদ প্রদান' : 'Supplier Stock Purchases'}</div>
                  <div className="text-[11px] text-slate-400">
                    {isBn ? `${summary.purchasesCount} টি কেনাকাটা নগদ পরিশোধ` : `${summary.purchasesCount} cash purchase bills`}
                  </div>
                </div>
                <div className="font-bold text-slate-900">{formatCurrency(summary.purchasesCashTotal, settings.currency)}</div>
              </div>

              {summary.invoiceCashRefundsTotal > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-amber-50/70 border border-amber-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-amber-900">{isBn ? 'কাস্টমার রিটার্ন/রিফান্ড ক্যাশ' : 'Invoice Cash Refunds'}</div>
                    <div className="text-[11px] text-amber-700">
                      {isBn ? 'ইনভয়েস রিটার্ন নগদ ফেরত' : 'Cash refunded to customers'}
                    </div>
                  </div>
                  <div className="font-bold text-amber-800">-{formatCurrency(summary.invoiceCashRefundsTotal, settings.currency)}</div>
                </div>
              )}

              {summary.consignmentCashOut > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl">
                  <div>
                    <div className="font-semibold text-slate-800">{isBn ? 'কনসাইনমেন্ট নগদ প্রদান' : 'Consignment Cash Payouts'}</div>
                    <div className="text-[11px] text-slate-400">
                      {isBn ? `${summary.consignmentCount} টি কনসাইনমেন্ট পেমেন্ট` : `${summary.consignmentCount} consignment cash payouts`}
                    </div>
                  </div>
                  <div className="font-bold text-slate-900">{formatCurrency(summary.consignmentCashOut, settings.currency)}</div>
                </div>
              )}

              {summary.handoverPurchasesCashOut > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-amber-50/60 border border-amber-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-amber-900">{isBn ? 'কাউন্টার ও হ্যান্ডওভার ক্রয় (Cash)' : 'Handover Counter Purchases (Cash)'}</div>
                    <div className="text-[11px] text-amber-700">{isBn ? 'কাউন্টার থেকে নগদ পণ্য ক্রয়' : 'Direct cash purchases from drawer'}</div>
                  </div>
                  <div className="font-bold text-amber-800">-{formatCurrency(summary.handoverPurchasesCashOut, settings.currency)}</div>
                </div>
              )}

              {summary.cashToBankOut > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-blue-50/70 border border-blue-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-blue-900">{isBn ? 'ব্যাংকে ক্যাশ জমা / ক্যাশ-আউট' : 'Cash-to-Bank Deposit / Ledger Out'}</div>
                    <div className="text-[11px] text-blue-700">{isBn ? 'ড্রয়ার থেকে ব্যাংকে জমা বা উত্তোলন' : 'Cash deposited to bank or ledger cash-out'}</div>
                  </div>
                  <div className="font-bold text-blue-800">-{formatCurrency(summary.cashToBankOut, settings.currency)}</div>
                </div>
              )}

              {summary.manualCashOut > 0 && (
                <div className="flex items-center justify-between p-2.5 bg-rose-50/60 border border-rose-200 rounded-xl">
                  <div>
                    <div className="font-semibold text-rose-900">{isBn ? 'ড্রয়ার থেকে ম্যানুয়াল উত্তোলন' : 'Manual Cash Out'}</div>
                    <div className="text-[11px] text-rose-600">
                      {manualCashOutReason || (isBn ? 'মালিকের উত্তোলন / ব্যাংক জমা' : 'Owner withdrawal / bank deposit')}
                    </div>
                  </div>
                  <div className="font-bold text-rose-800">-{formatCurrency(summary.manualCashOut, settings.currency)}</div>
                </div>
              )}
            </div>
          </div>

          {/* Quick Drawer Adjustment Box (Cash In / Out) */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
            <button
              onClick={() => setShowManualDrawerBox(!showManualDrawerBox)}
              className="w-full flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                {isBn ? 'ড্রয়ারে অতিরিক্ত নগদ জমা বা ব্যক্তিগত উত্তোলন' : 'Manual Drawer Adjustments'}
              </span>
              <span className="text-[11px] text-indigo-600 font-medium">
                {showManualDrawerBox ? (isBn ? 'সংকোচন করুন ▲' : 'Collapse ▲') : (isBn ? 'খুলুন ▼' : 'Expand ▼')}
              </span>
            </button>

            {showManualDrawerBox && (
              <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-2">
                  <span className="font-bold text-emerald-900 block">
                    {isBn ? 'ড্রয়ারে অতিরিক্ত নগদ জমা (+):' : 'Additional Cash In to Drawer (+):'}
                  </span>
                  <input
                    type="number"
                    step="0.001"
                    min={0}
                    value={manualCashIn || ''}
                    onChange={(e) => setManualCashIn(Number(e.target.value) || 0)}
                    placeholder="0.000"
                    className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg font-bold text-slate-900"
                  />
                  <input
                    type="text"
                    value={manualCashInReason}
                    onChange={(e) => setManualCashInReason(e.target.value)}
                    placeholder={isBn ? 'জমার কারণ (e.g. মালিকের এক্সট্রা ক্যাশ)' : 'Reason (e.g. Owner cash float)'}
                    className="w-full px-2.5 py-1 bg-white border border-emerald-200 rounded-lg text-[11px]"
                  />
                </div>

                <div className="p-3 bg-rose-50/60 border border-rose-200 rounded-xl space-y-2">
                  <span className="font-bold text-rose-900 block">
                    {isBn ? 'ড্রয়ার থেকে নগদ উত্তোলন (-):' : 'Cash Withdrawal from Drawer (-):'}
                  </span>
                  <input
                    type="number"
                    step="0.001"
                    min={0}
                    value={manualCashOut || ''}
                    onChange={(e) => setManualCashOut(Number(e.target.value) || 0)}
                    placeholder="0.000"
                    className="w-full px-2.5 py-1.5 bg-white border border-rose-300 rounded-lg font-bold text-slate-900"
                  />
                  <input
                    type="text"
                    value={manualCashOutReason}
                    onChange={(e) => setManualCashOutReason(e.target.value)}
                    placeholder={isBn ? 'উত্তোলনের কারণ (e.g. ব্যাংক জমা / ব্যক্তিগত)' : 'Reason (e.g. Bank deposit / personal)'}
                    className="w-full px-2.5 py-1 bg-white border border-rose-200 rounded-lg text-[11px]"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Physical Counting & Reconciliation (5 cols) */}
        <div className="lg:col-span-5 space-y-5">
          {/* Note Counting Box */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <Calculator className="w-4 h-4 text-indigo-600" />
                {isBn ? '৪. ড্রয়ারে গোনা নগদ টাকা' : '4. Physical Cash Counted'}
              </h3>

              <div className="flex items-center gap-1.5 text-xs">
                <button
                  onClick={() => setUseDenominationCounter(true)}
                  className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                    useDenominationCounter ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {isBn ? 'নোট গণক' : 'Notes Counter'}
                </button>
                <button
                  onClick={() => setUseDenominationCounter(false)}
                  className={`px-2 py-1 rounded-md font-medium cursor-pointer ${
                    !useDenominationCounter ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {isBn ? 'সরাসরি' : 'Direct Total'}
                </button>
              </div>
            </div>

            {useDenominationCounter ? (
              <div className="space-y-2 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                    <span className="font-semibold text-slate-700">{isBn ? '২০ নোট:' : '20 Note:'}</span>
                    <input
                      type="number"
                      min={0}
                      value={denominations.note20 || ''}
                      onChange={(e) => setDenominations({ ...denominations, note20: Number(e.target.value) || 0 })}
                      placeholder="0"
                      className="w-16 px-2 py-1 border border-slate-200 rounded text-center font-bold"
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                    <span className="font-semibold text-slate-700">{isBn ? '১০ নোট:' : '10 Note:'}</span>
                    <input
                      type="number"
                      min={0}
                      value={denominations.note10 || ''}
                      onChange={(e) => setDenominations({ ...denominations, note10: Number(e.target.value) || 0 })}
                      placeholder="0"
                      className="w-16 px-2 py-1 border border-slate-200 rounded text-center font-bold"
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                    <span className="font-semibold text-slate-700">{isBn ? '৫ নোট:' : '5 Note:'}</span>
                    <input
                      type="number"
                      min={0}
                      value={denominations.note5 || ''}
                      onChange={(e) => setDenominations({ ...denominations, note5: Number(e.target.value) || 0 })}
                      placeholder="0"
                      className="w-16 px-2 py-1 border border-slate-200 rounded text-center font-bold"
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                    <span className="font-semibold text-slate-700">{isBn ? '১ নোট:' : '1 Note:'}</span>
                    <input
                      type="number"
                      min={0}
                      value={denominations.note1 || ''}
                      onChange={(e) => setDenominations({ ...denominations, note1: Number(e.target.value) || 0 })}
                      placeholder="0"
                      className="w-16 px-2 py-1 border border-slate-200 rounded text-center font-bold"
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                    <span className="font-semibold text-slate-700">{isBn ? '০.৫ নোট:' : '0.5 Note:'}</span>
                    <input
                      type="number"
                      min={0}
                      value={denominations.noteHalf || ''}
                      onChange={(e) => setDenominations({ ...denominations, noteHalf: Number(e.target.value) || 0 })}
                      placeholder="0"
                      className="w-16 px-2 py-1 border border-slate-200 rounded text-center font-bold"
                    />
                  </div>
                  <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg">
                    <span className="font-semibold text-slate-700">{isBn ? 'কয়েন/খুচরা:' : 'Coins / Small:'}</span>
                    <input
                      type="number"
                      step="0.05"
                      min={0}
                      value={denominations.coins || ''}
                      onChange={(e) => setDenominations({ ...denominations, coins: Number(e.target.value) || 0 })}
                      placeholder="0"
                      className="w-16 px-2 py-1 border border-slate-200 rounded text-center font-bold"
                    />
                  </div>
                </div>

                <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl flex items-center justify-between">
                  <span className="font-bold text-indigo-900">{isBn ? 'নোট গণনার সর্বমোট:' : 'Total Notes Counted:'}</span>
                  <span className="font-extrabold text-base text-indigo-700">
                    {formatCurrency(denominationsTotal, settings.currency)}
                  </span>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? `ড্রয়ারে বাস্তবে গুনে পাওয়া সর্বমোট ক্যাশ (${settings.currency}):` : `Actual Cash Counted in Drawer (${settings.currency}):`}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={manualCountedCash}
                  onChange={(e) => setManualCountedCash(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder={formatCurrency(summary.expectedCashInDrawer, settings.currency)}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-lg font-bold text-slate-900 focus:ring-2 focus:ring-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
            )}

            {/* Reconciliation Variance Card */}
            <div
              className={`p-4 rounded-xl border ${
                status === 'Balanced'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : status === 'Excess'
                  ? 'bg-blue-50 border-blue-300 text-blue-900'
                  : 'bg-rose-50 border-rose-300 text-rose-900'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                  {status === 'Balanced' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : status === 'Excess' ? (
                    <AlertCircle className="w-4 h-4 text-blue-600" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600" />
                  )}
                  {status === 'Balanced'
                    ? isBn
                      ? 'হিসাব নিখুঁত ও ব্যালেন্সড'
                      : 'Perfect Balanced'
                    : status === 'Excess'
                    ? isBn
                      ? 'ক্যাশ উদ্বৃত্ত'
                      : 'Cash Surplus'
                    : isBn
                    ? 'ক্যাশ ঘাটতি'
                    : 'Cash Shortage'}
                </span>
                <span className="font-extrabold text-base">
                  {variance > 0 ? `+` : ''}
                  {formatCurrency(variance, settings.currency)}
                </span>
              </div>
              <div className="text-[11px] opacity-80 mt-1">
                {status === 'Balanced'
                  ? isBn
                    ? 'ড্রয়ারের বাস্তবিক নগদ টাকা এবং সিস্টেমের হিসাব ১০০% মিলেছে।'
                    : 'Actual cash in drawer matches system balance 100%.'
                  : status === 'Excess'
                  ? isBn
                    ? 'সিস্টেমের চেয়ে বেশি নগদ টাকা ড্রয়ারে রয়েছে।'
                    : 'Actual cash in drawer exceeds system balance.'
                  : isBn
                  ? 'সিস্টেমের হিসাবের চেয়ে ড্রয়ারে নগদ টাকা কম পাওয়া গেছে।'
                  : 'Actual cash in drawer is less than system balance.'}
              </div>
            </div>

            {/* Cashier and Closing Notes */}
            <div className="space-y-3 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'দায়িত্বরত ক্যাশিয়ারের নাম:' : 'Cashier Name:'}
                </label>
                <div className="relative">
                  <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={cashierName}
                    onChange={(e) => setCashierName(e.target.value)}
                    placeholder="e.g. Counter Cashier / Rasel"
                    className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'সমাপনী মন্তব্য (ঐচ্ছিক):' : 'Closing Notes (Optional):'}
                </label>
                <input
                  type="text"
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder={isBn ? "e.g. অল ওকে, সন্ধ্যায় মালিককে ড্রয়ার হ্যান্ডওভার" : "e.g. All balanced, drawer handed over"}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              {/* Save Day Closing Button */}
              <button
                onClick={handleSaveDayClosing}
                className="w-full py-3 bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-emerald-700/20 active:scale-98 transition-all cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isBn ? 'আজকের দিন সমাপনী সংরক্ষণ করুন' : 'Finalize & Save Day Closing'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* History of Past Day Closings (Past Closings History) */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <History className="w-5 h-5 text-indigo-600" />
              {isBn ? 'পূর্ববর্তী দিন সমাপনী হিস্ট্রি' : 'Past Closings History'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isBn
                ? 'পূর্বে সংরক্ষিত সকল দিনের মূল ক্যাশ সমাপনী বিল দেখা, এডিট, ডিলিট, প্রিন্ট ও হোয়াটসঅ্যাপে পাঠানোর পূর্ণ সুবিধা।'
                : 'Full management of past daily closing records: Edit, Delete, View, Print, and WhatsApp exact main bills.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {filteredClosings.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleExportPdf()}
                  className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {isBn ? 'PDF' : 'Download PDF'}
                </button>
                <button
                  type="button"
                  onClick={() => handleExportExcel()}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  {isBn ? 'Excel (.xlsx)' : 'Download Excel'}
                </button>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  title={isBn ? "CSV ফাইলে ডাউনলোড" : "Export to CSV"}
                >
                  <Download className="w-3.5 h-3.5" />
                  {isBn ? 'CSV' : 'CSV'}
                </button>
              </>
            )}
            <span className="text-xs font-bold px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-lg">
              {cashClosings.length} {isBn ? 'টি রেকর্ড' : 'records'}
            </span>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
          <div className="sm:col-span-8 relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder={isBn ? 'তারিখ, ক্যাশিয়ারের নাম বা ভাউচার আইডি দিয়ে খুঁজুন...' : 'Search by date, cashier or ID...'}
              className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>

          <div className="sm:col-span-4 flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value as any)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700 focus:ring-2 focus:ring-indigo-500 focus:outline-none cursor-pointer"
            >
              <option value="all">{isBn ? 'সকল স্থিতি' : 'All Status'}</option>
              <option value="Balanced">{isBn ? 'ব্যালেন্সড' : 'Balanced'}</option>
              <option value="Excess">{isBn ? 'উদ্বৃত্ত' : 'Surplus'}</option>
              <option value="Shortage">{isBn ? 'ঘাটতি' : 'Shortage'}</option>
            </select>
          </div>
        </div>

        {/* Past Closings Table */}
        {filteredClosings.length > 0 ? (
          <>
            {/* Desktop / Tablet Table View (hidden on small mobile screens) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-3 font-semibold">{isBn ? 'তারিখ ও আইডি' : 'Date & ID'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'ক্যাশিয়ার' : 'Cashier'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'প্রারম্ভিক' : 'Opening'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'মোট আগমন' : 'Total In'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'মোট ব্যয়' : 'Total Out'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'হিসাবমতে' : 'Expected'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'বাস্তবে গোনা' : 'Counted'}</th>
                    <th className="py-2.5 px-2 font-semibold">{isBn ? 'পার্থক্য' : 'Diff'}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{isBn ? 'অ্যাকশন (মূল বিল)' : 'Actions (Bill)'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredClosings.map((c) => {
                    const totalIn =
                      (c.posSalesCash || 0) +
                      (c.dueCollectedCash || 0) +
                      (c.repairsCash || 0) +
                      (c.transfersCashIn || 0) +
                      (c.customerAdvancesCash || 0) +
                      (c.agentHandoverCashIn || 0) +
                      (c.bankToCashIn || 0) +
                      (c.manualCashIn || 0);

                    const totalOut =
                      (c.expensesCash || 0) +
                      (c.usedPhoneBuyCash || 0) +
                      (c.purchasesCash || 0) +
                      (c.invoiceCashRefunds || 0) +
                      (c.consignmentCashOut || 0) +
                      (c.handoverPurchasesCashOut || 0) +
                      (c.cashToBankOut || 0) +
                      (c.manualCashOut || 0);

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          <div className="font-bold">{formatDate(c.date)}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{c.id}</div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-700">
                          <div className="font-medium">{c.closedBy}</div>
                          {c.closedAt && (
                            <div className="text-[10px] text-slate-400">
                              {new Date(c.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-slate-700 font-medium">
                          {formatCurrency(c.openingCash, settings.currency)}
                        </td>
                        <td className="py-2.5 px-2 text-emerald-600 font-bold">
                          +{formatCurrency(totalIn, settings.currency)}
                        </td>
                        <td className="py-2.5 px-2 text-rose-600 font-bold">
                          -{formatCurrency(totalOut, settings.currency)}
                        </td>
                        <td className="py-2.5 px-2 font-bold text-slate-800">
                          {formatCurrency(c.expectedCash, settings.currency)}
                        </td>
                        <td className="py-2.5 px-2 font-extrabold text-indigo-700">
                          {formatCurrency(c.actualCashCounted, settings.currency)}
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              c.status === 'Balanced'
                                ? 'bg-emerald-100 text-emerald-800'
                                : c.status === 'Excess'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {isBn
                              ? c.status === 'Balanced'
                                ? 'সঠিক'
                                : c.status === 'Excess'
                                ? `উদ্বৃত্ত (+${formatCurrency(c.difference, settings.currency)})`
                                : `ঘাটতি (${formatCurrency(c.difference, settings.currency)})`
                              : c.status === 'Balanced'
                              ? 'Balanced'
                              : c.status === 'Excess'
                              ? `Excess (+${formatCurrency(c.difference, settings.currency)})`
                              : `Shortage (${formatCurrency(c.difference, settings.currency)})`}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {/* 1. View Main Bill Modal Button */}
                            <button
                              onClick={() => setViewingClosingBill(c)}
                              className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                              title={isBn ? "মূল ক্যাশ সমাপনী বিল দেখুন" : "View Closing Bill"}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>

                            {/* 2. Print Main Bill Button */}
                            <button
                              onClick={() => handlePrintClosing(c)}
                              className="p-1.5 text-slate-600 hover:text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                              title={isBn ? "মূল বিল প্রিন্ট করুন" : "Print Closing Bill"}
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>

                            {/* 3. WhatsApp Main Bill Button */}
                            <button
                              onClick={() => handleSendWhatsAppForClosing(c)}
                              className="p-1.5 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-100/70 rounded-lg transition-colors cursor-pointer"
                              title={isBn ? "মূল বিল WhatsApp-এ পাঠান" : "Send Bill via WhatsApp"}
                            >
                              <Share2 className="w-3.5 h-3.5" />
                            </button>

                            {/* 4. Copy Main Bill Text Button */}
                            <button
                              onClick={() => handleCopyBillText(c)}
                              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                              title={isBn ? "মূল বিল টেক্সট কপি করুন" : "Copy Bill Text"}
                            >
                              {copiedBillId === c.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {/* 5. EDIT Past Closing Button */}
                            <button
                              onClick={() => setEditingClosing({ ...c })}
                              className="p-1.5 text-blue-600 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                              title={isBn ? "এই দিন সমাপনী এডিট করুন" : "Edit This Day Closing"}
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>

                            {/* 6. DELETE Past Closing Button */}
                            {canDeleteRecords && onDeleteClosing && (
                              <button
                                onClick={() => setDeletingClosing(c)}
                                className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title={isBn ? "এই দিন সমাপনী ডিলিট করুন" : "Delete This Day Closing"}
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

            {/* Mobile Native Card View (visible only on mobile screens < 1024px) */}
            <div className="block lg:hidden divide-y divide-slate-100 space-y-3">
              {filteredClosings.map((c) => {
                const totalIn =
                  (c.posSalesCash || 0) +
                  (c.dueCollectedCash || 0) +
                  (c.repairsCash || 0) +
                  (c.transfersCashIn || 0) +
                  (c.customerAdvancesCash || 0) +
                  (c.agentHandoverCashIn || 0) +
                  (c.bankToCashIn || 0) +
                  (c.manualCashIn || 0);

                const totalOut =
                  (c.expensesCash || 0) +
                  (c.usedPhoneBuyCash || 0) +
                  (c.purchasesCash || 0) +
                  (c.invoiceCashRefunds || 0) +
                  (c.consignmentCashOut || 0) +
                  (c.handoverPurchasesCashOut || 0) +
                  (c.cashToBankOut || 0) +
                  (c.manualCashOut || 0);

                return (
                  <div key={c.id} className="pt-3 first:pt-0 space-y-2.5">
                    {/* Header: Date, ID, Status Badge */}
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-900 text-sm">{formatDate(c.date)}</span>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">{c.id}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c.status === 'Balanced'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : c.status === 'Excess'
                            ? 'bg-blue-100 text-blue-800 border border-blue-200'
                            : 'bg-rose-100 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {isBn
                          ? c.status === 'Balanced'
                            ? 'সঠিক ব্যালেন্স'
                            : c.status === 'Excess'
                            ? `উদ্বৃত্ত (+${formatCurrency(c.difference, settings.currency)})`
                            : `ঘাটতি (${formatCurrency(c.difference, settings.currency)})`
                          : c.status === 'Balanced'
                          ? 'Balanced'
                          : c.status === 'Excess'
                          ? `Excess (+${formatCurrency(c.difference, settings.currency)})`
                          : `Shortage (${formatCurrency(c.difference, settings.currency)})`}
                      </span>
                    </div>

                    {/* Cashier and Timing */}
                    <div className="flex items-center justify-between text-xs bg-slate-50 p-2 rounded-xl">
                      <div className="flex items-center gap-1.5 text-slate-700">
                        <User className="w-3.5 h-3.5 text-indigo-500" />
                        <span className="font-semibold">{c.closedBy || 'Cashier'}</span>
                      </div>
                      {c.closedAt && (
                        <div className="text-[11px] text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3 text-slate-400" />
                          <span>{new Date(c.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                      )}
                    </div>

                    {/* Financial Summary Grid */}
                    <div className="grid grid-cols-2 gap-2 text-xs bg-indigo-50/40 p-2.5 rounded-xl border border-indigo-100/70">
                      <div>
                        <span className="text-[10px] text-slate-500 block">{isBn ? 'প্রারম্ভিক ক্যাশ:' : 'Opening Cash:'}</span>
                        <span className="font-bold text-slate-800 font-mono">
                          {formatCurrency(c.openingCash, settings.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-emerald-600 block">{isBn ? 'মোট নগদ আগমন (+):' : 'Total Inflow (+):'}</span>
                        <span className="font-bold text-emerald-600 font-mono">
                          +{formatCurrency(totalIn, settings.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-rose-600 block">{isBn ? 'মোট খরচ/পেমেন্ট (-):' : 'Total Outflow (-):'}</span>
                        <span className="font-bold text-rose-600 font-mono">
                          -{formatCurrency(totalOut, settings.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-indigo-700 font-bold block">{isBn ? 'বাস্তবে ড্রয়ারে গোনা:' : 'Actual Counted:'}</span>
                        <span className="font-extrabold text-indigo-800 font-mono text-sm">
                          {formatCurrency(c.actualCashCounted, settings.currency)}
                        </span>
                      </div>
                    </div>

                    {/* Mobile 6-Action Buttons Grid */}
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewingClosingBill(c)}
                        className="flex items-center justify-center gap-1 py-1.5 px-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title={isBn ? "মূল বিল দেখুন" : "View Closing Bill"}
                      >
                        <Eye className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{isBn ? 'বিল দেখুন' : 'View Bill'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePrintClosing(c)}
                        className="flex items-center justify-center gap-1 py-1.5 px-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title={isBn ? "মূল বিল প্রিন্ট করুন" : "Print Closing Bill"}
                      >
                        <Printer className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendWhatsAppForClosing(c)}
                        className="flex items-center justify-center gap-1 py-1.5 px-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title={isBn ? "হোয়াটসঅ্যাপে পাঠান" : "Send via WhatsApp"}
                      >
                        <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>WhatsApp</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyBillText(c)}
                        className="flex items-center justify-center gap-1 py-1.5 px-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title={isBn ? "বিল টেক্সট কপি করুন" : "Copy Bill Text"}
                      >
                        {copiedBillId === c.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-600" />
                        )}
                        <span>{copiedBillId === c.id ? (isBn ? 'কপি হয়েছে' : 'Copied!') : (isBn ? 'কপি বিল' : 'Copy Bill')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingClosing({ ...c })}
                        className="flex items-center justify-center gap-1 py-1.5 px-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                        title={isBn ? "এডিট করুন" : "Edit"}
                      >
                        <Edit className="w-3.5 h-3.5 text-blue-600" />
                        <span>{isBn ? 'এডিট' : 'Edit'}</span>
                      </button>
                      {canDeleteRecords && onDeleteClosing && (
                        <button
                          type="button"
                          onClick={() => setDeletingClosing(c)}
                          className="flex items-center justify-center gap-1 py-1.5 px-1 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                          title={isBn ? "ডিলিট করুন" : "Delete"}
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          <span>{isBn ? 'ডিলিট' : 'Delete'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200">
            <Coins className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-600">
              {isBn ? 'কোনো পূর্ববর্তী দিন সমাপনী পাওয়া যায়নি' : 'No previous daily closings recorded'}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {isBn ? 'উপরের ফর্ম থেকে দিন সমাপনী সম্পন্ন করে সংরক্ষণ করুন।' : 'Complete and save day closing from the form above.'}
            </p>
          </div>
        )}
      </div>

      {/* ============================================================== */}
      {/* MODAL 1: VIEW MAIN BILL PREVIEW MODAL */}
      {/* ============================================================== */}
      {viewingClosingBill && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[80] flex items-center justify-center p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden my-6">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-emerald-400" />
                <h3 className="font-bold text-sm">
                  {isBn ? 'মূল ক্যাশ সমাপনী ভাউচার / বিল প্রিভিউ' : 'Main Cash Closing Bill Preview'}
                </h3>
              </div>
              <button
                onClick={() => setViewingClosingBill(null)}
                className="p-1 hover:bg-white/20 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Simulated Receipt Preview */}
            <div className="p-6 bg-slate-50 max-h-[70vh] overflow-y-auto font-mono text-xs text-slate-900">
              <div className="bg-white p-5 border border-slate-200 rounded-xl shadow-sm space-y-3">
                <div className="text-center border-b-2 border-dashed border-slate-800 pb-3">
                  <h2 className="text-base font-black uppercase text-slate-900">{settings.shopName}</h2>
                  <p className="text-[10px] text-slate-600">{settings.address}</p>
                  <p className="text-[10px] text-slate-600">{isBn ? 'মোবাইল:' : 'Phone:'} {settings.phone}</p>
                  <div className="font-black uppercase tracking-wider text-xs mt-1.5 text-indigo-700">
                    *** DAILY CASH Z-REPORT BILL ***
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    {isBn ? 'ভাউচার:' : 'Voucher:'} {viewingClosingBill.id} | {isBn ? 'তারিখ:' : 'Date:'} {formatDate(viewingClosingBill.date)}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {isBn ? 'দায়িত্বরত ক্যাশিয়ার:' : 'Cashier on Duty:'} {viewingClosingBill.closedBy}
                  </div>
                </div>

                <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
                  <div className="flex justify-between font-bold">
                    <span>{isBn ? 'প্রারম্ভিক ক্যাশ:' : 'Opening Cash Float:'}</span>
                    <span>{formatCurrency(viewingClosingBill.openingCash, settings.currency)}</span>
                  </div>
                </div>

                <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
                  <div className="font-bold underline text-[10px] text-emerald-700">{isBn ? 'নগদ আগমন (+):' : 'Cash Inflows (+):'}</div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• POS নগদ বিক্রয়:' : '• POS Cash Sales:'}</span>
                    <span>{formatCurrency(viewingClosingBill.posSalesCash, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• বকেয়া আদায়:' : '• Due Collected:'}</span>
                    <span>{formatCurrency(viewingClosingBill.dueCollectedCash, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• মেরামত ও সার্ভিসিং:' : '• Repair Jobs:'}</span>
                    <span>{formatCurrency(viewingClosingBill.repairsCash, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• ব্যালেন্স ট্রান্সফার/রিচার্জ:' : '• Topup / Recharge:'}</span>
                    <span>{formatCurrency(viewingClosingBill.transfersCashIn, settings.currency)}</span>
                  </div>
                  {viewingClosingBill.manualCashIn ? (
                    <div className="flex justify-between text-emerald-700">
                      <span>{isBn ? '• অতিরিক্ত জমা:' : '• Manual Cash In:'}</span>
                      <span>+{formatCurrency(viewingClosingBill.manualCashIn, settings.currency)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between font-bold text-emerald-800 pt-1 border-t border-slate-100">
                    <span>{isBn ? 'সর্বমোট আগমন:' : 'Total Inflow:'}</span>
                    <span>
                      +{formatCurrency(
                        (viewingClosingBill.posSalesCash || 0) +
                          (viewingClosingBill.dueCollectedCash || 0) +
                          (viewingClosingBill.repairsCash || 0) +
                          (viewingClosingBill.transfersCashIn || 0) +
                          (viewingClosingBill.manualCashIn || 0),
                        settings.currency
                      )}
                    </span>
                  </div>
                </div>

                <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
                  <div className="font-bold underline text-[10px] text-rose-700">{isBn ? 'নগদ ব্যয় (-):' : 'Cash Outflows (-):'}</div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• দোকান খরচ:' : '• Expenses:'}</span>
                    <span>{formatCurrency(viewingClosingBill.expensesCash, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• পুরাতন ফোন ক্রয়:' : '• Used Phone Buy:'}</span>
                    <span>{formatCurrency(viewingClosingBill.usedPhoneBuyCash, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{isBn ? '• সাপ্লায়ার ক্রয়:' : '• Supplier Purchases:'}</span>
                    <span>{formatCurrency(viewingClosingBill.purchasesCash, settings.currency)}</span>
                  </div>
                  {viewingClosingBill.invoiceCashRefunds ? (
                    <div className="flex justify-between text-amber-700">
                      <span>{isBn ? '• কাস্টমার রিফান্ড ক্যাশ:' : '• Invoice Cash Refunds:'}</span>
                      <span>-{formatCurrency(viewingClosingBill.invoiceCashRefunds, settings.currency)}</span>
                    </div>
                  ) : null}
                  {viewingClosingBill.consignmentCashOut ? (
                    <div className="flex justify-between text-rose-700">
                      <span>{isBn ? '• কনসাইনমেন্ট প্রদান:' : '• Consignment Payouts:'}</span>
                      <span>-{formatCurrency(viewingClosingBill.consignmentCashOut, settings.currency)}</span>
                    </div>
                  ) : null}
                  {viewingClosingBill.manualCashOut ? (
                    <div className="flex justify-between text-rose-700">
                      <span>{isBn ? '• উত্তোলন:' : '• Manual Cash Out:'}</span>
                      <span>-{formatCurrency(viewingClosingBill.manualCashOut, settings.currency)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between font-bold text-rose-800 pt-1 border-t border-slate-100">
                    <span>{isBn ? 'সর্বমোট ব্যয়:' : 'Total Outflow:'}</span>
                    <span>
                      -{formatCurrency(
                        (viewingClosingBill.expensesCash || 0) +
                          (viewingClosingBill.usedPhoneBuyCash || 0) +
                          (viewingClosingBill.purchasesCash || 0) +
                          (viewingClosingBill.invoiceCashRefunds || 0) +
                          (viewingClosingBill.consignmentCashOut || 0) +
                          (viewingClosingBill.manualCashOut || 0),
                        settings.currency
                      )}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 border-b-2 border-dashed border-slate-800 pb-3">
                  <div className="flex justify-between font-bold text-sm">
                    <span>{isBn ? 'সিস্টেম হিসাবমতে ক্যাশ:' : 'System Expected Cash:'}</span>
                    <span>{formatCurrency(viewingClosingBill.expectedCash, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm text-indigo-700">
                    <span>{isBn ? 'বাস্তবে গোনা ক্যাশ:' : 'Actual Counted Cash:'}</span>
                    <span>{formatCurrency(viewingClosingBill.actualCashCounted, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>{isBn ? 'পার্থক্য:' : 'Difference:'}</span>
                    <span
                      className={
                        viewingClosingBill.status === 'Balanced'
                          ? 'text-emerald-700'
                          : viewingClosingBill.status === 'Excess'
                          ? 'text-blue-700'
                          : 'text-rose-700'
                      }
                    >
                      {formatCurrency(viewingClosingBill.difference, settings.currency)} (
                      {viewingClosingBill.status})
                    </span>
                  </div>
                </div>

                {viewingClosingBill.denominations && (
                  <div className="text-[10px] space-y-0.5 border-b border-dashed border-slate-300 pb-2 text-slate-600">
                    <div className="font-bold underline text-slate-800">{isBn ? 'নোট গণনা বিবরণ:' : 'Denominations Breakdown:'}</div>
                    <div className="grid grid-cols-3 gap-1">
                      <span>{isBn ? '২০x' : '20x'}{viewingClosingBill.denominations.note20 || 0}</span>
                      <span>{isBn ? '১০x' : '10x'}{viewingClosingBill.denominations.note10 || 0}</span>
                      <span>{isBn ? '৫x' : '5x'}{viewingClosingBill.denominations.note5 || 0}</span>
                      <span>{isBn ? '১x' : '1x'}{viewingClosingBill.denominations.note1 || 0}</span>
                      <span>{isBn ? '০.৫x' : '0.5x'}{viewingClosingBill.denominations.noteHalf || 0}</span>
                      <span>{isBn ? 'কয়েন:' : 'Coins:'} {viewingClosingBill.denominations.coins || 0}</span>
                    </div>
                  </div>
                )}

                {viewingClosingBill.notes && (
                  <div className="text-[10px] text-slate-600 italic">
                    {isBn ? 'মন্তব্য:' : 'Notes:'} {viewingClosingBill.notes}
                  </div>
                )}

                <div className="pt-2 text-[10px] text-slate-500 text-center">
                  <div>{isBn ? 'ক্যাশিয়ার স্বাক্ষর: _________________' : 'Cashier Signature: _________________'}</div>
                  <div className="mt-2">{isBn ? 'ম্যানেজার / মালিক স্বাক্ষর: _________________' : 'Manager / Owner Signature: _________________'}</div>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="p-4 bg-white border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
              <button
                onClick={() => handleCopyBillText(viewingClosingBill)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                {copiedBillId === viewingClosingBill.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    {isBn ? 'কপি হয়েছে!' : 'Copied!'}
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    {isBn ? 'বিল টেক্সট কপি' : 'Copy Bill Text'}
                  </>
                )}
              </button>

              <button
                onClick={() => handleSendWhatsAppForClosing(viewingClosingBill)}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Share2 className="w-3.5 h-3.5" />
                {isBn ? 'WhatsApp-এ পাঠান' : 'Send via WhatsApp'}
              </button>

              <button
                onClick={() => handlePrintClosing(viewingClosingBill)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-md"
              >
                <Printer className="w-3.5 h-3.5" />
                {isBn ? 'প্রিন্ট করুন' : 'Print'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 2: EDIT PAST DAY CLOSING RECORD */}
      {/* ============================================================== */}
      {editingClosing && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[80] flex items-center justify-center p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-6">
            <div className="p-4 bg-gradient-to-r from-blue-700 to-indigo-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit className="w-4 h-4 text-blue-200" />
                <div>
                  <h3 className="font-bold text-sm">
                    {isBn ? 'দিন সমাপনী এডিট করুন' : 'Edit Past Day Closing'}
                  </h3>
                  <div className="text-[10px] text-blue-200">{isBn ? 'আইডি:' : 'ID:'} {editingClosing.id}</div>
                </div>
              </div>
              <button
                onClick={() => setEditingClosing(null)}
                className="p-1 hover:bg-white/20 rounded-lg text-blue-200 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
              {/* Header Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">{isBn ? 'তারিখ:' : 'Date:'}</label>
                  <input
                    type="date"
                    value={editingClosing.date}
                    onChange={(e) => setEditingClosing({ ...editingClosing, date: e.target.value })}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">{isBn ? 'ক্যাশিয়ার:' : 'Cashier (Closed By):'}</label>
                  <input
                    type="text"
                    value={editingClosing.closedBy}
                    onChange={(e) => setEditingClosing({ ...editingClosing, closedBy: e.target.value })}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-bold"
                  />
                </div>
              </div>

              {/* Opening Cash */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <label className="block text-slate-700 font-semibold mb-1">
                  {isBn ? `প্রারম্ভিক ক্যাশ (${settings.currency}):` : `Opening Cash Float (${settings.currency}):`}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  value={editingClosing.openingCash}
                    onChange={(e) => {
                      const newOp = Number(e.target.value) || 0;
                      const totIn =
                        (editingClosing.posSalesCash || 0) +
                        (editingClosing.dueCollectedCash || 0) +
                        (editingClosing.repairsCash || 0) +
                        (editingClosing.transfersCashIn || 0) +
                        (editingClosing.customerAdvancesCash || 0) +
                        (editingClosing.agentHandoverCashIn || 0) +
                        (editingClosing.bankToCashIn || 0) +
                        (editingClosing.manualCashIn || 0);
                      const totOut =
                        (editingClosing.expensesCash || 0) +
                        (editingClosing.usedPhoneBuyCash || 0) +
                        (editingClosing.purchasesCash || 0) +
                        (editingClosing.invoiceCashRefunds || 0) +
                        (editingClosing.consignmentCashOut || 0) +
                        (editingClosing.handoverPurchasesCashOut || 0) +
                        (editingClosing.cashToBankOut || 0) +
                        (editingClosing.manualCashOut || 0);
                      const newExp = newOp + totIn - totOut;
                      const newDiff = (editingClosing.actualCashCounted || 0) - newExp;
                      const newSt = Math.abs(newDiff) < 0.005 ? 'Balanced' : newDiff > 0 ? 'Excess' : 'Shortage';

                      setEditingClosing({
                        ...editingClosing,
                        openingCash: newOp,
                        expectedCash: newExp,
                        difference: newDiff,
                        status: newSt,
                      });
                    }}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg font-bold text-base"
                  />
                </div>

                {/* Inflows Section */}
                <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-200 space-y-2">
                  <span className="font-bold text-emerald-900 block">{isBn ? 'নগদ আগমন (+):' : 'Cash Inflows (+):'}</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'POS নগদ বিক্রয়:' : 'POS Cash Sales:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.posSalesCash}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            val +
                            (editingClosing.dueCollectedCash || 0) +
                            (editingClosing.repairsCash || 0) +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            (editingClosing.purchasesCash || 0) +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            posSalesCash: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-emerald-300 rounded"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'বকেয়া আদায়:' : 'Due Collected:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.dueCollectedCash}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            val +
                            (editingClosing.repairsCash || 0) +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            (editingClosing.purchasesCash || 0) +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            dueCollectedCash: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-emerald-300 rounded"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'সার্ভিসিং ও মেরামত:' : 'Repairs & Services:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.repairsCash}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            (editingClosing.dueCollectedCash || 0) +
                            val +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            (editingClosing.purchasesCash || 0) +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            repairsCash: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-emerald-300 rounded"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'ব্যালেন্স/রিচার্জ ক্যাশ:' : 'Balance/Recharge Cash:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.transfersCashIn}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            (editingClosing.dueCollectedCash || 0) +
                            (editingClosing.repairsCash || 0) +
                            val +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            (editingClosing.purchasesCash || 0) +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            transfersCashIn: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-emerald-300 rounded"
                      />
                    </div>
                  </div>
                </div>

                {/* Outflows Section */}
                <div className="p-3 bg-rose-50/50 rounded-xl border border-rose-200 space-y-2">
                  <span className="font-bold text-rose-900 block">{isBn ? 'নগদ ব্যয় (-):' : 'Cash Outflows (-):'}</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'দোকান খরচ:' : 'Shop Expenses:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.expensesCash}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            (editingClosing.dueCollectedCash || 0) +
                            (editingClosing.repairsCash || 0) +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            val +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            (editingClosing.purchasesCash || 0) +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            expensesCash: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-rose-300 rounded"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'পুরাতন ফোন ক্রয়:' : 'Used Phone Buy:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.usedPhoneBuyCash}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            (editingClosing.dueCollectedCash || 0) +
                            (editingClosing.repairsCash || 0) +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            val +
                            (editingClosing.purchasesCash || 0) +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            usedPhoneBuyCash: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-rose-300 rounded"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'সাপ্লায়ার স্টক ক্রয়:' : 'Supplier Purchases:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.purchasesCash}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            (editingClosing.dueCollectedCash || 0) +
                            (editingClosing.repairsCash || 0) +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            val +
                            (editingClosing.invoiceCashRefunds || 0) +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            purchasesCash: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-rose-300 rounded"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'ইনভয়েস রিফান্ড ক্যাশ:' : 'Invoice Cash Refunds:'}</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={editingClosing.invoiceCashRefunds || 0}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          const totIn =
                            (editingClosing.posSalesCash || 0) +
                            (editingClosing.dueCollectedCash || 0) +
                            (editingClosing.repairsCash || 0) +
                            (editingClosing.transfersCashIn || 0) +
                            (editingClosing.customerAdvancesCash || 0) +
                            (editingClosing.agentHandoverCashIn || 0) +
                            (editingClosing.bankToCashIn || 0) +
                            (editingClosing.manualCashIn || 0);
                          const totOut =
                            (editingClosing.expensesCash || 0) +
                            (editingClosing.usedPhoneBuyCash || 0) +
                            (editingClosing.purchasesCash || 0) +
                            val +
                            (editingClosing.consignmentCashOut || 0) +
                            (editingClosing.handoverPurchasesCashOut || 0) +
                            (editingClosing.cashToBankOut || 0) +
                            (editingClosing.manualCashOut || 0);
                          const exp = (editingClosing.openingCash || 0) + totIn - totOut;
                          const diff = (editingClosing.actualCashCounted || 0) - exp;
                          const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                          setEditingClosing({
                            ...editingClosing,
                            invoiceCashRefunds: val,
                            expectedCash: exp,
                            difference: diff,
                            status: st,
                          });
                        }}
                        className="w-full px-2 py-1 bg-white border border-rose-300 rounded"
                      />
                    </div>
                  </div>
                </div>

              {/* Actual Counted Cash & Variance */}
              <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-200 space-y-2">
                <span className="font-bold text-indigo-900 block">{isBn ? 'বাস্তবে গোনা ক্যাশ ও ব্যালেন্স:' : 'Actual Counted Cash & Balance:'}</span>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'বাস্তবে গোনা ক্যাশ:' : 'Actual Counted Cash:'}</label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      value={editingClosing.actualCashCounted}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 0;
                        const diff = val - (editingClosing.expectedCash || 0);
                        const st = Math.abs(diff) < 0.005 ? 'Balanced' : diff > 0 ? 'Excess' : 'Shortage';
                        setEditingClosing({
                          ...editingClosing,
                          actualCashCounted: val,
                          difference: diff,
                          status: st,
                        });
                      }}
                      className="w-full px-3 py-1.5 bg-white border border-indigo-300 rounded-lg font-bold text-sm text-indigo-900"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] text-slate-600 block mb-0.5">{isBn ? 'হিসাবমতে ড্রয়ার ক্যাশ:' : 'System Expected Drawer Cash:'}</label>
                    <div className="px-3 py-2 bg-slate-100 rounded-lg font-bold text-slate-800">
                      {formatCurrency(editingClosing.expectedCash, settings.currency)}
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between font-bold">
                  <span>{isBn ? 'পার্থক্য:' : 'Difference:'}</span>
                  <span
                    className={
                      editingClosing.status === 'Balanced'
                        ? 'text-emerald-700'
                        : editingClosing.status === 'Excess'
                        ? 'text-blue-700'
                        : 'text-rose-700'
                    }
                  >
                    {formatCurrency(editingClosing.difference, settings.currency)} ({editingClosing.status})
                  </span>
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-slate-700 font-semibold mb-1">{isBn ? 'মন্তব্য:' : 'Notes:'}</label>
                <input
                  type="text"
                  value={editingClosing.notes || ''}
                  onChange={(e) => setEditingClosing({ ...editingClosing, notes: e.target.value })}
                  placeholder={isBn ? 'মন্তব্য বা অ্যাডজাস্টমেন্ট নোট...' : 'Closing notes...'}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            {/* Edit Modal Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                onClick={() => setEditingClosing(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>

              <button
                onClick={() => {
                  onSaveClosing(editingClosing);
                  setEditingClosing(null);
                }}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {isBn ? 'আপডেট সংরক্ষণ করুন' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL 3: DELETE CONFIRMATION MODAL */}
      {/* ============================================================== */}
      {deletingClosing && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[80] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">
                {isBn ? 'দিন সমাপনী মুছে ফেলতে চান?' : 'Delete Day Closing Record?'}
              </h3>
              <p className="text-xs text-slate-500">
                {isBn ? (
                  <>
                    আপনি কি নিশ্চিতভাবে <b>{formatDate(deletingClosing.date)}</b> তারিখের সমাপনী রেকর্ডটি
                    (গোনা ক্যাশ: {formatCurrency(deletingClosing.actualCashCounted, settings.currency)}) ডিলিট
                    করতে চান?
                  </>
                ) : (
                  <>
                    Are you sure you want to delete the closing record for <b>{formatDate(deletingClosing.date)}</b>
                    {' '}(Counted Cash: {formatCurrency(deletingClosing.actualCashCounted, settings.currency)})?
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                onClick={() => setDeletingClosing(null)}
                className="w-1/2 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>

              <button
                onClick={() => {
                  if (onDeleteClosing) {
                    onDeleteClosing(deletingClosing.id);
                  }
                  setDeletingClosing(null);
                }}
                className="w-1/2 py-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-bold shadow-md shadow-rose-600/20 cursor-pointer"
              >
                {isBn ? 'হ্যাঁ, মুছুন' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* PRINTABLE DAILY Z-SLIP (Visible strictly during window.print()) */}
      {/* ============================================================== */}
      {activePrintClosing && (
        <div
          id="main-closing-print-voucher"
          className="print-only hidden p-6 max-w-sm mx-auto text-slate-900 bg-white font-mono text-xs"
        >
          <div className="text-center border-b-2 border-dashed border-slate-900 pb-3 mb-3">
            <h1 className="text-base font-black uppercase">{settings.shopName}</h1>
            <p className="text-[10px]">{settings.address} | {settings.phone}</p>
            <div className="font-bold uppercase tracking-wider text-[11px] mt-1">
              *** DAILY Z-CLOSING REPORT ***
            </div>
            <div className="text-[10px] text-slate-600 mt-0.5">
              {isBn ? 'তারিখ:' : 'Date:'} {formatDate(activePrintClosing.date)} | {isBn ? 'সময়:' : 'Time:'}{' '}
              {activePrintClosing.closedAt ? new Date(activePrintClosing.closedAt).toLocaleTimeString() : ''}
            </div>
            <div className="text-[10px] text-slate-600">
              {isBn ? 'ক্যাশিয়ার:' : 'Cashier:'} {activePrintClosing.closedBy}
            </div>
          </div>

          <div className="space-y-1.5 border-b border-dashed border-slate-400 pb-2 mb-2">
            <div className="flex justify-between font-bold">
              <span>{isBn ? 'সকালের ক্যাশ:' : 'Opening Float:'}</span>
              <span>{formatCurrency(activePrintClosing.openingCash, settings.currency)}</span>
            </div>
          </div>

          <div className="space-y-1 border-b border-dashed border-slate-400 pb-2 mb-2">
            <div className="font-bold underline text-[10px]">{isBn ? 'নগদ আগমন (+):' : 'Cash Inflows (+):'}</div>
            <div className="flex justify-between">
              <span>{isBn ? '• POS নগদ বিক্রয়:' : '• POS Cash Sales:'}</span>
              <span>{formatCurrency(activePrintClosing.posSalesCash, settings.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span>{isBn ? '• বকেয়া আদায়:' : '• Due Collected:'}</span>
              <span>{formatCurrency(activePrintClosing.dueCollectedCash, settings.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span>{isBn ? '• সার্ভিসিং মেরামত:' : '• Repair Jobs:'}</span>
              <span>{formatCurrency(activePrintClosing.repairsCash, settings.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span>{isBn ? '• ব্যালেন্স/রিচার্জ:' : '• Transfers / Recharge:'}</span>
              <span>{formatCurrency(activePrintClosing.transfersCashIn, settings.currency)}</span>
            </div>
            {activePrintClosing.customerAdvancesCash ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• কাস্টমার অ্যাডভান্স:' : '• Customer Advances:'}</span>
                <span>+{formatCurrency(activePrintClosing.customerAdvancesCash, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.agentHandoverCashIn ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• এজেন্ট হ্যান্ডওভার:' : '• Agent Handovers:'}</span>
                <span>+{formatCurrency(activePrintClosing.agentHandoverCashIn, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.bankToCashIn ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• ব্যাংক থেকে ক্যাশ:' : '• Bank to Cash Drawer:'}</span>
                <span>+{formatCurrency(activePrintClosing.bankToCashIn, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.manualCashIn ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• ম্যানুয়াল জমা:' : '• Manual Cash In:'}</span>
                <span>+{formatCurrency(activePrintClosing.manualCashIn, settings.currency)}</span>
              </div>
            ) : null}
            <div className="flex justify-between font-bold pt-1 border-t border-slate-200">
              <span>{isBn ? 'সর্বমোট আগমন:' : 'Total Cash Inflow:'}</span>
              <span>
                +{formatCurrency(
                  (activePrintClosing.posSalesCash || 0) +
                    (activePrintClosing.dueCollectedCash || 0) +
                    (activePrintClosing.repairsCash || 0) +
                    (activePrintClosing.transfersCashIn || 0) +
                    (activePrintClosing.customerAdvancesCash || 0) +
                    (activePrintClosing.agentHandoverCashIn || 0) +
                    (activePrintClosing.bankToCashIn || 0) +
                    (activePrintClosing.manualCashIn || 0),
                  settings.currency
                )}
              </span>
            </div>
          </div>

          <div className="space-y-1 border-b border-dashed border-slate-400 pb-2 mb-2">
            <div className="font-bold underline text-[10px]">{isBn ? 'নগদ ব্যয় (-):' : 'Cash Outflows (-):'}</div>
            <div className="flex justify-between">
              <span>{isBn ? '• দোকান খরচ:' : '• Shop Expenses:'}</span>
              <span>{formatCurrency(activePrintClosing.expensesCash, settings.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span>{isBn ? '• পুরাতন ফোন ক্রয়:' : '• Used Phone Buy:'}</span>
              <span>{formatCurrency(activePrintClosing.usedPhoneBuyCash, settings.currency)}</span>
            </div>
            <div className="flex justify-between">
              <span>{isBn ? '• সাপ্লায়ার ক্রয়:' : '• Supplier Purchases:'}</span>
              <span>{formatCurrency(activePrintClosing.purchasesCash, settings.currency)}</span>
            </div>
            {activePrintClosing.invoiceCashRefunds ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• কাস্টমার রিফান্ড ক্যাশ:' : '• Invoice Cash Refunds:'}</span>
                <span>-{formatCurrency(activePrintClosing.invoiceCashRefunds, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.consignmentCashOut ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• কনসাইনমেন্ট প্রদান:' : '• Consignment Payouts:'}</span>
                <span>-{formatCurrency(activePrintClosing.consignmentCashOut, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.handoverPurchasesCashOut ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• হ্যান্ডওভার ক্রয়:' : '• Handover Purchases:'}</span>
                <span>-{formatCurrency(activePrintClosing.handoverPurchasesCashOut, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.cashToBankOut ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• ব্যাংকে ক্যাশ জমা:' : '• Cash Deposit to Bank:'}</span>
                <span>-{formatCurrency(activePrintClosing.cashToBankOut, settings.currency)}</span>
              </div>
            ) : null}
            {activePrintClosing.manualCashOut ? (
              <div className="flex justify-between font-semibold">
                <span>{isBn ? '• ম্যানুয়াল উত্তোলন:' : '• Manual Cash Out:'}</span>
                <span>-{formatCurrency(activePrintClosing.manualCashOut, settings.currency)}</span>
              </div>
            ) : null}
            <div className="flex justify-between font-bold pt-1 border-t border-slate-200">
              <span>{isBn ? 'সর্বমোট ব্যয়:' : 'Total Cash Outflow:'}</span>
              <span>
                -{formatCurrency(
                  (activePrintClosing.expensesCash || 0) +
                    (activePrintClosing.usedPhoneBuyCash || 0) +
                    (activePrintClosing.purchasesCash || 0) +
                    (activePrintClosing.invoiceCashRefunds || 0) +
                    (activePrintClosing.consignmentCashOut || 0) +
                    (activePrintClosing.handoverPurchasesCashOut || 0) +
                    (activePrintClosing.cashToBankOut || 0) +
                    (activePrintClosing.manualCashOut || 0),
                  settings.currency
                )}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 border-b-2 border-dashed border-slate-900 pb-3 mb-3">
            <div className="flex justify-between font-bold text-sm">
              <span>{isBn ? 'হিসাবমতে ক্যাশ:' : 'System Expected Cash:'}</span>
              <span>{formatCurrency(activePrintClosing.expectedCash, settings.currency)}</span>
            </div>
            <div className="flex justify-between font-bold text-sm">
              <span>{isBn ? 'বাস্তবে গোনা ক্যাশ:' : 'Actual Counted Cash:'}</span>
              <span>{formatCurrency(activePrintClosing.actualCashCounted, settings.currency)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>{isBn ? 'পার্থক্য:' : 'Difference:'}</span>
              <span>
                {formatCurrency(activePrintClosing.difference, settings.currency)} ({activePrintClosing.status})
              </span>
            </div>
          </div>

          {activePrintClosing.denominations && (
            <div className="text-[10px] space-y-0.5 border-b border-dashed border-slate-400 pb-2 mb-2">
              <div className="font-bold underline">{isBn ? 'নোট গণনা:' : 'Denominations:'}</div>
              <div>
                {isBn ? '২০x' : '20x'}{activePrintClosing.denominations.note20 || 0} | {isBn ? '১০x' : '10x'}
                {activePrintClosing.denominations.note10 || 0} | {isBn ? '৫x' : '5x'}
                {activePrintClosing.denominations.note5 || 0} | {isBn ? '১x' : '1x'}
                {activePrintClosing.denominations.note1 || 0} | {isBn ? '০.৫x' : '0.5x'}
                {activePrintClosing.denominations.noteHalf || 0} | {isBn ? 'কয়েন:' : 'Coins:'}{' '}
                {activePrintClosing.denominations.coins || 0}
              </div>
            </div>
          )}

          {activePrintClosing.notes && (
            <div className="text-[10px] italic mb-3">{isBn ? 'মন্তব্য:' : 'Notes:'} {activePrintClosing.notes}</div>
          )}

          <div className="text-center pt-3 border-t border-slate-400 text-[10px]">
            <div>{isBn ? 'ক্যাশিয়ার স্বাক্ষর: _________________' : 'Cashier Signature: _________________'}</div>
            <div className="mt-3">{isBn ? 'মালিক / ম্যানেজার স্বাক্ষর: _________________' : 'Owner / Manager Signature: _________________'}</div>
          </div>
        </div>
      )}
    </div>
  );
};
