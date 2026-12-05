import React, { useState, useMemo } from 'react';
import {
  BarChart3,
  Calendar,
  TrendingUp,
  DollarSign,
  Package,
  Layers,
  ArrowUpRight,
  Printer,
  ChevronRight,
  Sparkles,
  Smartphone,
  ShieldCheck,
  Clock,
  Barcode,
  Phone,
  User,
  CreditCard,
  Receipt,
  Send,
  MinusCircle,
  TrendingDown,
  Wrench,
  Zap,
  ShoppingBag,
  Filter,
  CheckCircle2,
  FileSpreadsheet,
  Percent,
  LineChart,
  Download,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AgentHandoverRecord,
  BalanceTransferPools,
  BalanceTransferRecord,
  BankAccount,
  CashBankEntry,
  ConsignmentItem,
  CreditDebitNote,
  CustomerAdvanceRecord,
  CustomerDueRecord,
  CustomerRecord,
  Godown,
  InventoryItem,
  Invoice,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  PartyPaymentRecord,
  PartySupplierRecord,
  PdcChequeRecord,
  PurchaseRecord,
  RepairJob,
  ShopExpense,
  ShopSettings,
  UsedPhonePurchase,
} from '../types';
import { formatCurrency, formatDateTime, sanitizePdfText } from '../utils/helpers';
import { Language } from '../utils/i18n';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { AnalyticsCharts } from './AnalyticsCharts';
import { AccountingAuditReportsPanel } from './AccountingAuditReportsPanel';
import {
  calculateInvoiceProfit,
  calculateBalanceTransferCost,
  calculateBalanceTransferProfit,
  calculateInvoiceFinancials,
  calculateTransferFinancials,
  isConsignmentSaleItem,
  getConsignmentTotals,
  getUninvoicedConsignmentProfit,
  extractLocalDateString,
  formatLocalDateIso,
  getInvoiceAccountingDate,
} from '../utils/calculations';

interface ReportsProps {
  invoices: Invoice[];
  settings: ShopSettings;
  expenses?: ShopExpense[];
  balanceTransfers?: BalanceTransferRecord[];
  consignments?: ConsignmentItem[];
  inventory?: InventoryItem[];
  godowns?: Godown[];
  purchases?: PurchaseRecord[];
  usedPhones?: UsedPhonePurchase[];
  repairs?: RepairJob[];
  balancePools?: BalanceTransferPools;
  customerDues?: CustomerDueRecord[];
  customerAdvances?: CustomerAdvanceRecord[];
  customers?: CustomerRecord[];
  parties?: PartySupplierRecord[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  ownerHandovers?: OwnerHandoverRecord[];
  cashBankEntries?: CashBankEntry[];
  bankAccounts?: BankAccount[];
  agentHandovers?: AgentHandoverRecord[];
  pdcCheques?: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
  language?: Language;
  onNavigateToVatReport?: () => void;
  canViewProfitCost?: boolean;
}

export type StrictReportCategoryKey =
  | 'all'
  | 'pos_sale'
  | 'custom_service'
  | 'bkash'
  | 'bd_recharge'
  | 'local_recharge';

export interface ReportCategoryDef {
  key: StrictReportCategoryKey;
  label: string;
  badgeLabel: string;
  badgeClass: string;
  description: string;
}

export const REPORT_CATEGORIES: ReportCategoryDef[] = [
  {
    key: 'all',
    label: 'All Sales',
    badgeLabel: 'All Categories',
    badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
    description: 'Displays everything combined across retail sales, repairs, and remittances',
  },
  {
    key: 'pos_sale',
    label: 'POS Sale',
    badgeLabel: 'POS Sale',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-300',
    description: 'Retail inventory sales of smartphones, accessories, and parts',
  },
  {
    key: 'custom_service',
    label: 'Custom Service & Repair',
    badgeLabel: 'Custom Service & Repair',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
    description: 'Custom repair labor, software flashing & unlocking (100% Direct Profit)',
  },
  {
    key: 'bkash',
    label: 'bKash Transfer',
    badgeLabel: 'bKash Transfer',
    badgeClass: 'bg-pink-100 text-pink-800 border-pink-300',
    description: 'Bangladesh bKash cash-out, remittances & agent transfers',
  },
  {
    key: 'bd_recharge',
    label: 'BD Mobile Recharge',
    badgeLabel: 'BD Mobile Recharge',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300',
    description: 'Bangladesh telecom mobile recharges (GP, Robi, Banglalink, Airtel, Teletalk)',
  },
  {
    key: 'local_recharge',
    label: 'Local Mobile Recharge',
    badgeLabel: 'Local Mobile Recharge',
    badgeClass: 'bg-cyan-100 text-cyan-800 border-cyan-300',
    description: 'Bahrain domestic operator top-ups (STC, Batelco, Zain)',
  },
];

export interface UnifiedTransactionItem {
  id: string;
  displayId: string;
  date: string;
  categoryKey: StrictReportCategoryKey;
  categoryLabel: string;
  customerName: string;
  customerPhone: string;
  title: string;
  itemsList: Array<{
    name: string;
    qty: number;
    price: number;
    cost: number;
    total: number;
    profit: number;
    isService?: boolean;
    imeis?: string[];
  }>;
  imeis: string[];
  salesAmount: number;
  costAmount: number;
  profitAmount: number;
  profitPercentage: number;
  paymentMethod: string;
  isService: boolean;
  isCreditNote?: boolean;
  notes?: string;
  rawInvoice?: Invoice;
  rawTransfer?: BalanceTransferRecord;
  rawCreditNote?: CreditDebitNote;
}

const isServiceItem = (it: {
  isService?: boolean;
  buyPrice?: number;
  category?: string;
  productId?: string;
}): boolean => {
  return Boolean(
    it.isService ||
    it.buyPrice === 0 ||
    it.category === 'Repairs & Parts' ||
    it.productId?.startsWith('service_') ||
    it.productId?.startsWith('REP-JOB-')
  );
};

const getIsoDateString = (d: Date): string => formatLocalDateIso(d);

export const Reports: React.FC<ReportsProps> = ({
  invoices = [],
  settings,
  expenses = [],
  balanceTransfers = [],
  consignments = [],
  inventory = [],
  godowns = [],
  purchases = [],
  usedPhones = [],
  repairs = [],
  balancePools,
  customerDues = [],
  customerAdvances = [],
  customers = [],
  parties = [],
  ownerHandoverPurchases = [],
  ownerHandovers = [],
  cashBankEntries = [],
  bankAccounts = [],
  agentHandovers = [],
  pdcCheques = [],
  partyPayments = [],
  creditDebitNotes = [],
  language = 'en',
  onNavigateToVatReport,
  canViewProfitCost = true,
}) => {
  const isBn = language === 'bn';
  const [mainSection, setMainSection] = useState<'analytics' | 'accounting'>('analytics');
  const [reportViewMode, setReportViewMode] = useState<'both' | 'charts' | 'ledger'>('both');
  const [activeReportTab, setActiveReportTab] = useState<'daily' | 'range' | 'monthly' | 'yearly'>('daily');

  // Strict Category Filter State: strictly one of the requested options
  const [selectedCategory, setSelectedCategory] = useState<StrictReportCategoryKey>('all');

  // Date selection states
  const todayIso = useMemo(() => getIsoDateString(new Date()), []);
  const yesterdayIso = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return getIsoDateString(d);
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const activeDates = invoices
      .filter((inv) => inv.invoiceStatus !== 'Cancelled' && inv.invoiceStatus !== 'Returned')
      .map((inv) => extractLocalDateString(getInvoiceAccountingDate(inv)))
      .filter((d): d is string => Boolean(d))
      .sort((a, b) => b.localeCompare(a));
    return activeDates[0] || todayIso;
  });

  // Custom Date Range State (defaults to past 7 days up to today)
  const [rangeStartDate, setRangeStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return getIsoDateString(d);
  });
  const [rangeEndDate, setRangeEndDate] = useState<string>(() => todayIso);

  const currentDate = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(currentDate.getMonth() + 1); // 1-12
  const [selectedYear, setSelectedYear] = useState<number>(currentDate.getFullYear());

  const months = useMemo(
    () => [
      { value: 1, name: 'January' },
      { value: 2, name: 'February' },
      { value: 3, name: 'March' },
      { value: 4, name: 'April' },
      { value: 5, name: 'May' },
      { value: 6, name: 'June' },
      { value: 7, name: 'July' },
      { value: 8, name: 'August' },
      { value: 9, name: 'September' },
      { value: 10, name: 'October' },
      { value: 11, name: 'November' },
      { value: 12, name: 'December' },
    ],
    []
  );

  const availableYears = useMemo(() => {
    const set = new Set<number>([currentDate.getFullYear()]);
    invoices.forEach((inv) => {
      try {
        const y = parseInt(extractLocalDateString(getInvoiceAccountingDate(inv)).slice(0, 4), 10);
        if (!isNaN(y)) set.add(y);
      } catch {
        // ignore
      }
    });
    balanceTransfers.forEach((t) => {
      try {
        const y = new Date(t.date).getFullYear();
        if (!isNaN(y)) set.add(y);
      } catch {
        // ignore
      }
    });
    creditDebitNotes.forEach((n) => {
      try {
        const y = new Date(n.date || n.createdAt).getFullYear();
        if (!isNaN(y)) set.add(y);
      } catch {
        // ignore
      }
    });
    return Array.from(set).sort((a, b) => b - a);
  }, [invoices, balanceTransfers, creditDebitNotes]);

  // Helper function to build unified transactions with 100% service profit, consignment profit-only, and Credit Note deductions
  const buildUnifiedTransactions = (
    invList: Invoice[],
    transList: BalanceTransferRecord[],
    consignmentList: ConsignmentItem[] = [],
    creditNoteList: CreditDebitNote[] = []
  ): UnifiedTransactionItem[] => {
    const items: UnifiedTransactionItem[] = [];

    invList.forEach((inv) => {
      if (inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') return;
      const fin = calculateInvoiceFinancials(inv);
      if (inv.invoiceStatus === 'Refunded' && fin.totalSale <= 0 && fin.grossProfit <= 0 && fin.totalCost <= 0) {
        return;
      }
      const invItems = inv.items || [];
      const serviceItems = invItems.filter((it) => !isConsignmentSaleItem(it) && isServiceItem(it));
      const posItems = invItems.filter((it) => isConsignmentSaleItem(it) || !isServiceItem(it));

      // 1. Custom Service & Repair items -> 100% Profit for pure labor OR (Bill - Parts Cost) when spare parts cost > 0
      if (serviceItems.length > 0) {
        const sSales = fin.serviceSales;
        const sCost = fin.serviceCost;
        const sProfit = fin.serviceProfit;
        const pct = sSales > 0 ? +((sProfit / sSales) * 100).toFixed(1) : 100;

        items.push({
          id: `${inv.id}_service`,
          displayId: inv.id,
          date: getInvoiceAccountingDate(inv) || inv.date,
          categoryKey: 'custom_service',
          categoryLabel: 'Custom Service & Repair',
          customerName: inv.customerName || 'Walk-in Customer',
          customerPhone: inv.customerPhone || 'N/A',
          title: serviceItems.map((it) => `${it.quantity > 1 ? it.quantity + 'x ' : ''}${it.productName}`).join(', '),
          itemsList: serviceItems.map((it) => {
            const qty = it.quantity || 1;
            const unitCost = Number(it.buyPrice) || 0;
            const itemTot = typeof it.lineTotal === 'number' ? it.lineTotal : (it.sellPrice || 0) * qty;
            const itemCostTot = +(unitCost * qty).toFixed(3);
            const itemProf = Math.max(0, +(itemTot - itemCostTot).toFixed(3));
            return {
              name: it.productName,
              qty,
              price: it.sellPrice || 0,
              cost: unitCost,
              total: itemTot,
              profit: itemProf,
              isService: true,
              imeis: it.imeis,
            };
          }),
          imeis: [],
          salesAmount: sSales,
          costAmount: sCost,
          profitAmount: sProfit,
          profitPercentage: pct,
          paymentMethod: inv.paymentMethod || 'Cash',
          isService: true,
          notes:
            serviceItems[0]?.warranty ||
            (sCost > 0 ? 'Repair & Service Job (Bill minus Spare Parts Cost)' : 'Service Labor / Repair (100% Profit)'),
          rawInvoice: inv,
        });
      }

      // 2. Physical POS Sale items
      if (posItems.length > 0) {
        const posSales = fin.posSales;
        const posCost = fin.posCost;
        const posProfit = fin.posProfit;
        const marginPct = posSales > 0 ? +((posProfit / posSales) * 100).toFixed(1) : 0;

        items.push({
          id: `${inv.id}_pos`,
          displayId: inv.id,
          date: getInvoiceAccountingDate(inv) || inv.date,
          categoryKey: 'pos_sale',
          categoryLabel: 'POS Sale',
          customerName: inv.customerName || 'Walk-in Customer',
          customerPhone: inv.customerPhone || 'N/A',
          title: posItems.map((it) => `${it.quantity > 1 ? it.quantity + 'x ' : ''}${it.productName}`).join(', '),
          itemsList: posItems.map((it) => {
            const qty = it.quantity || 1;
            const rawTotal = typeof it.lineTotal === 'number' ? it.lineTotal : (it.sellPrice || 0) * qty;
            if (isConsignmentSaleItem(it)) {
              const csgProfit =
                typeof it.profit === 'number' && !isNaN(it.profit)
                  ? Math.max(0, it.profit)
                  : Math.max(0, rawTotal - (it.buyPrice || 0) * qty);
              return {
                name: `${it.productName} (Profit Only)`,
                qty,
                price: qty > 0 ? +(csgProfit / qty).toFixed(3) : csgProfit,
                cost: 0,
                total: csgProfit,
                profit: csgProfit,
                isService: false,
                imeis: it.imeis,
              };
            }
            return {
              name: it.productName,
              qty,
              price: it.sellPrice || 0,
              cost: it.buyPrice || 0,
              total: rawTotal,
              profit: Math.max(0, ((it.sellPrice || 0) - (it.buyPrice || 0)) * qty),
              isService: false,
              imeis: it.imeis,
            };
          }),
          imeis: posItems.flatMap((it) => it.imeis || []),
          salesAmount: posSales,
          costAmount: posCost,
          profitAmount: posProfit,
          profitPercentage: marginPct,
          paymentMethod: inv.paymentMethod || 'Cash',
          isService: false,
          notes: inv.notes,
          rawInvoice: inv,
        });
      }
    });

    // 2b. Manual / Un-invoiced Consignment Sales (adds Profit Only; zero duplicate counting with invoices)
    consignmentList.forEach((c) => {
      const manualProfit = getUninvoicedConsignmentProfit(c, invoices);
      if (manualProfit <= 0) return;
      const totals = getConsignmentTotals(c);
      const saleDate = c.soldDate || c.updatedAt || c.date;
      items.push({
        id: `${c.id}_consignment`,
        displayId: c.voucherNo || c.id,
        date: saleDate,
        categoryKey: 'pos_sale',
        categoryLabel: 'POS Sale (Consignment)',
        customerName: c.soldToCustomerName || 'Walk-in Customer',
        customerPhone: c.soldToCustomerPhone || 'N/A',
        title: `${c.brand} ${c.model} [Consignment Commission]`,
        itemsList: [
          {
            name: `${c.brand} ${c.model} (Commission / Profit Only)`,
            qty: totals.soldQty || 1,
            price: manualProfit,
            cost: 0,
            total: manualProfit,
            profit: manualProfit,
            isService: false,
            imeis: c.imei1 ? [c.imei1] : [],
          },
        ],
        imeis: c.imei1 ? [c.imei1] : [],
        salesAmount: manualProfit,
        costAmount: 0,
        profitAmount: manualProfit,
        profitPercentage: 100,
        paymentMethod: 'Cash',
        isService: false,
        notes: `Supplier: ${c.consignorName} (Payable Cost: ${formatCurrency(totals.soldPayoutTotal, settings.currency)})`,
      });
    });

    // 3. Balance Transfers: Local Recharge vs bKash vs BD Recharge
    transList.forEach((t) => {
      if (t.status === 'Returned' || t.status === 'Cancelled') return;

      const fin = calculateTransferFinancials(t);
      const salesCost = fin.realizedSale;
      const profit = fin.realizedProfit;
      const cost = fin.realizedCost;
      const marginPct = salesCost > 0 ? +((profit / salesCost) * 100).toFixed(1) : 0;

      const transferCustomer = t.customerName || 'Walk-in Customer';
      const transferPhone = t.customerPhone || t.receiverNumber || 'N/A';
      const paymentStatusDisplay = t.paymentStatus ? `Status: ${t.paymentStatus}` : 'Cash';

      if (t.type === 'local_recharge') {
        items.push({
          id: t.id,
          displayId: t.id.slice(-8).toUpperCase(),
          date: t.date,
          categoryKey: 'local_recharge',
          categoryLabel: 'Local Mobile Recharge',
          customerName: transferCustomer,
          customerPhone: transferPhone,
          title: `${t.operator || 'Mobile'} Recharge (${formatCurrency(t.amountBhd || 0, settings.currency)})`,
          itemsList: [],
          imeis: [],
          salesAmount: salesCost,
          costAmount: cost,
          profitAmount: profit,
          profitPercentage: marginPct,
          paymentMethod: paymentStatusDisplay,
          isService: false,
          notes: `Operator: ${t.operator || 'Telecom'} • Receiver: ${t.receiverNumber || 'N/A'}`,
          rawTransfer: t,
        });
      } else if (t.type === 'bkash') {
        const rateDisplay = t.sellingRatePer1000Bdt || t.ratePer1000Bdt || 0;
        items.push({
          id: t.id,
          displayId: t.id.slice(-8).toUpperCase(),
          date: t.date,
          categoryKey: 'bkash',
          categoryLabel: 'bKash Transfer',
          customerName: transferCustomer,
          customerPhone: transferPhone,
          title: `bKash Remittance: ${(t.amountBdt || 0).toLocaleString()} BDT`,
          itemsList: [],
          imeis: [],
          salesAmount: salesCost,
          costAmount: cost,
          profitAmount: profit,
          profitPercentage: marginPct,
          paymentMethod: paymentStatusDisplay,
          isService: false,
          notes: `Sent to ${t.receiverNumber || 'N/A'}${rateDisplay ? ` • Rate: ${rateDisplay} BHD/1000 BDT` : ''}`,
          rawTransfer: t,
        });
      } else {
        const rateDisplay = t.sellingRatePer1000Bdt || t.ratePer1000Bdt || 0;
        items.push({
          id: t.id,
          displayId: t.id.slice(-8).toUpperCase(),
          date: t.date,
          categoryKey: 'bd_recharge',
          categoryLabel: 'BD Mobile Recharge',
          customerName: transferCustomer,
          customerPhone: transferPhone,
          title: `BD Recharge: ${(t.amountBdt || 0).toLocaleString()} BDT`,
          itemsList: [],
          imeis: [],
          salesAmount: salesCost,
          costAmount: cost,
          profitAmount: profit,
          profitPercentage: marginPct,
          paymentMethod: paymentStatusDisplay,
          isService: false,
          notes: `Sent to ${t.receiverNumber || 'N/A'}${rateDisplay ? ` • Rate: ${rateDisplay} BHD/1000 BDT` : ''}`,
          rawTransfer: t,
        });
      }
    });

    // 4. Active Credit Notes (shown below invoices as CREDIT bills & deducted from totals)
    creditNoteList.forEach((note) => {
      if (!note || note.noteType !== 'credit' || note.status === 'cancelled') return;
      const total = +(Math.max(0, Number(note.totalAmount) || 0)).toFixed(3);
      const vat = +(Math.max(0, Number(note.vatAmount) || 0)).toFixed(3);
      const base = +(
        Math.max(
          0,
          typeof note.taxableAmount === 'number' && !isNaN(note.taxableAmount)
            ? note.taxableAmount
            : total - vat
        )
      ).toFixed(3);
      const settlementLabel =
        note.settlementMode === 'cash'
          ? 'Cash Refund (Credit)'
          : note.settlementMode === 'bank'
          ? `${note.bankName || 'Bank'} Refund (Credit)`
          : 'Due Adjusted (Credit)';

      items.push({
        id: `cn_${note.id}`,
        displayId: note.noteNumber || note.id,
        date: note.date || note.createdAt,
        categoryKey: 'pos_sale',
        categoryLabel: 'CREDIT',
        customerName: note.partyName || 'Customer',
        customerPhone: note.partyPhone || 'N/A',
        title: `CREDIT: ${note.reason || 'Credit Note'}${note.referenceBillNo ? ` (Ref #${note.referenceBillNo})` : ''}`,
        itemsList: [],
        imeis: [],
        salesAmount: -total,
        costAmount: 0,
        profitAmount: -base,
        profitPercentage: 0,
        paymentMethod: settlementLabel,
        isService: false,
        isCreditNote: true,
        notes:
          note.notes ||
          (vat > 0
            ? `Base: -${base.toFixed(3)} • VAT: -${vat.toFixed(3)}`
            : 'Deducted from Daily / Period Sales & Profit'),
        rawCreditNote: note,
      });
    });

    // Sort regular transactions descending first, keeping CREDIT bills directly below them
    return items.sort((a, b) => {
      if (Boolean(a.isCreditNote) !== Boolean(b.isCreditNote)) {
        return a.isCreditNote ? 1 : -1;
      }
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });
  };

  // -------------------------------------------------------------
  // DAILY DATA COMPUTATIONS
  // -------------------------------------------------------------
  const dailyData = useMemo(() => {
    const dayInvoices = invoices.filter((inv) => extractLocalDateString(getInvoiceAccountingDate(inv)) === selectedDate);

    const dayTransfers = balanceTransfers.filter((t) => extractLocalDateString(t.date) === selectedDate);

    const dayExpenses = expenses.filter((e) => extractLocalDateString(e.date) === selectedDate);
    const totalExpenses = dayExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    const dayConsignments = consignments.filter(
      (c) => extractLocalDateString(c.soldDate || c.updatedAt || c.date) === selectedDate
    );

    const dayCreditNotes = (creditDebitNotes || []).filter(
      (n) =>
        n &&
        n.noteType === 'credit' &&
        n.status !== 'cancelled' &&
        extractLocalDateString(n.date || n.createdAt) === selectedDate
    );

    const allTransactions = buildUnifiedTransactions(
      dayInvoices,
      dayTransfers,
      dayConsignments,
      dayCreditNotes
    );

    // Compute category breakdown across all categories
    const categoryTotals: Record<StrictReportCategoryKey, { sales: number; profit: number; count: number }> = {
      all: { sales: 0, profit: 0, count: 0 },
      pos_sale: { sales: 0, profit: 0, count: 0 },
      custom_service: { sales: 0, profit: 0, count: 0 },
      bkash: { sales: 0, profit: 0, count: 0 },
      bd_recharge: { sales: 0, profit: 0, count: 0 },
      local_recharge: { sales: 0, profit: 0, count: 0 },
    };

    allTransactions.forEach((tx) => {
      categoryTotals.all.sales += tx.salesAmount;
      categoryTotals.all.profit += tx.profitAmount;
      categoryTotals.all.count += 1;

      if (categoryTotals[tx.categoryKey]) {
        categoryTotals[tx.categoryKey].sales += tx.salesAmount;
        categoryTotals[tx.categoryKey].profit += tx.profitAmount;
        categoryTotals[tx.categoryKey].count += 1;
      }
    });

    // Filter by selectedCategory
    const displayedTransactions =
      selectedCategory === 'all'
        ? allTransactions
        : allTransactions.filter((tx) => tx.categoryKey === selectedCategory);

    const activeSales =
      selectedCategory === 'all'
        ? categoryTotals.all.sales
        : categoryTotals[selectedCategory].sales;

    const activeProfit =
      selectedCategory === 'all'
        ? categoryTotals.all.profit
        : categoryTotals[selectedCategory].profit;

    // Operating Net Profit = Gross Profit - Expenses (Expenses only deducted in 'all' view or as separate operational deduction)
    const netProfitAfterExpenses = +(categoryTotals.all.profit - totalExpenses).toFixed(3);

    return {
      allTransactions,
      displayedTransactions,
      categoryTotals,
      totalSales: activeSales,
      totalProfit: activeProfit,
      grandCombinedSales: categoryTotals.all.sales,
      grandCombinedProfit: categoryTotals.all.profit,
      totalExpenses,
      dayExpenses,
      netProfitAfterExpenses,
      dayInvoices,
      dayTransfers,
      dayCreditNotes,
    };
  }, [invoices, balanceTransfers, expenses, consignments, creditDebitNotes, selectedDate, selectedCategory]);

  // -------------------------------------------------------------
  // DATE RANGE DATA COMPUTATIONS
  // -------------------------------------------------------------
  const rangeData = useMemo(() => {
    const start = rangeStartDate || '2000-01-01';
    const end = rangeEndDate || '2099-12-31';

    const rangeInvoices = invoices.filter((inv) => {
      const d = extractLocalDateString(getInvoiceAccountingDate(inv));
      return Boolean(d && d >= start && d <= end);
    });

    const rangeTransfers = balanceTransfers.filter((t) => {
      const d = extractLocalDateString(t.date);
      return Boolean(d && d >= start && d <= end);
    });

    const rangeExpenses = expenses.filter((e) => {
      const d = extractLocalDateString(e.date);
      return Boolean(d && d >= start && d <= end);
    });
    const totalExpenses = rangeExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    const rangeConsignments = consignments.filter((c) => {
      const d = extractLocalDateString(c.soldDate || c.updatedAt || c.date);
      return Boolean(d && d >= start && d <= end);
    });

    const rangeCreditNotes = (creditDebitNotes || []).filter((n) => {
      if (!n || n.noteType !== 'credit' || n.status === 'cancelled') return false;
      const d = extractLocalDateString(n.date || n.createdAt);
      return Boolean(d && d >= start && d <= end);
    });

    const allTransactions = buildUnifiedTransactions(
      rangeInvoices,
      rangeTransfers,
      rangeConsignments,
      rangeCreditNotes
    );

    const categoryTotals: Record<StrictReportCategoryKey, { sales: number; profit: number; count: number }> = {
      all: { sales: 0, profit: 0, count: 0 },
      pos_sale: { sales: 0, profit: 0, count: 0 },
      custom_service: { sales: 0, profit: 0, count: 0 },
      bkash: { sales: 0, profit: 0, count: 0 },
      bd_recharge: { sales: 0, profit: 0, count: 0 },
      local_recharge: { sales: 0, profit: 0, count: 0 },
    };

    allTransactions.forEach((tx) => {
      categoryTotals.all.sales += tx.salesAmount;
      categoryTotals.all.profit += tx.profitAmount;
      categoryTotals.all.count += 1;

      if (categoryTotals[tx.categoryKey]) {
        categoryTotals[tx.categoryKey].sales += tx.salesAmount;
        categoryTotals[tx.categoryKey].profit += tx.profitAmount;
        categoryTotals[tx.categoryKey].count += 1;
      }
    });

    const displayedTransactions =
      selectedCategory === 'all'
        ? allTransactions
        : allTransactions.filter((tx) => tx.categoryKey === selectedCategory);

    const activeSales =
      selectedCategory === 'all'
        ? categoryTotals.all.sales
        : categoryTotals[selectedCategory].sales;

    const activeProfit =
      selectedCategory === 'all'
        ? categoryTotals.all.profit
        : categoryTotals[selectedCategory].profit;

    const netProfitAfterExpenses = +(categoryTotals.all.profit - totalExpenses).toFixed(3);

    return {
      allTransactions,
      displayedTransactions,
      categoryTotals,
      totalSales: activeSales,
      totalProfit: activeProfit,
      grandCombinedSales: categoryTotals.all.sales,
      grandCombinedProfit: categoryTotals.all.profit,
      totalExpenses,
      rangeExpenses,
      netProfitAfterExpenses,
      rangeInvoices,
      rangeTransfers,
    };
  }, [invoices, balanceTransfers, expenses, consignments, creditDebitNotes, rangeStartDate, rangeEndDate, selectedCategory]);

  // -------------------------------------------------------------
  // MONTHLY DATA COMPUTATIONS
  // -------------------------------------------------------------
  const monthlyData = useMemo(() => {
    const monthPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

    const monthInvoices = invoices.filter((inv) => {
      const d = extractLocalDateString(getInvoiceAccountingDate(inv));
      return Boolean(d && d.slice(0, 7) === monthPrefix);
    });

    const monthTransfers = balanceTransfers.filter((t) => {
      const d = extractLocalDateString(t.date);
      return Boolean(d && d.slice(0, 7) === monthPrefix);
    });

    const monthExpenses = expenses.filter((e) => {
      const d = extractLocalDateString(e.date);
      return Boolean(d && d.slice(0, 7) === monthPrefix);
    });
    const totalExpenses = monthExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    const monthConsignments = consignments.filter((c) => {
      const d = extractLocalDateString(c.soldDate || c.updatedAt || c.date);
      return Boolean(d && d.slice(0, 7) === monthPrefix);
    });

    const monthCreditNotes = (creditDebitNotes || []).filter((n) => {
      if (!n || n.noteType !== 'credit' || n.status === 'cancelled') return false;
      const d = extractLocalDateString(n.date || n.createdAt);
      return Boolean(d && d.slice(0, 7) === monthPrefix);
    });

    const allTransactions = buildUnifiedTransactions(
      monthInvoices,
      monthTransfers,
      monthConsignments,
      monthCreditNotes
    );

    const categoryTotals: Record<StrictReportCategoryKey, { sales: number; profit: number; count: number }> = {
      all: { sales: 0, profit: 0, count: 0 },
      pos_sale: { sales: 0, profit: 0, count: 0 },
      custom_service: { sales: 0, profit: 0, count: 0 },
      bkash: { sales: 0, profit: 0, count: 0 },
      bd_recharge: { sales: 0, profit: 0, count: 0 },
      local_recharge: { sales: 0, profit: 0, count: 0 },
    };

    allTransactions.forEach((tx) => {
      categoryTotals.all.sales += tx.salesAmount;
      categoryTotals.all.profit += tx.profitAmount;
      categoryTotals.all.count += 1;

      if (categoryTotals[tx.categoryKey]) {
        categoryTotals[tx.categoryKey].sales += tx.salesAmount;
        categoryTotals[tx.categoryKey].profit += tx.profitAmount;
        categoryTotals[tx.categoryKey].count += 1;
      }
    });

    const displayedTransactions =
      selectedCategory === 'all'
        ? allTransactions
        : allTransactions.filter((tx) => tx.categoryKey === selectedCategory);

    const activeSales =
      selectedCategory === 'all'
        ? categoryTotals.all.sales
        : categoryTotals[selectedCategory].sales;

    const activeProfit =
      selectedCategory === 'all'
        ? categoryTotals.all.profit
        : categoryTotals[selectedCategory].profit;

    const netProfitAfterExpenses = +(categoryTotals.all.profit - totalExpenses).toFixed(3);

    return {
      allTransactions,
      displayedTransactions,
      categoryTotals,
      totalSales: activeSales,
      totalProfit: activeProfit,
      grandCombinedSales: categoryTotals.all.sales,
      grandCombinedProfit: categoryTotals.all.profit,
      totalExpenses,
      monthExpenses,
      netProfitAfterExpenses,
    };
  }, [invoices, balanceTransfers, expenses, consignments, creditDebitNotes, selectedMonth, selectedYear, selectedCategory]);

  // -------------------------------------------------------------
  // YEARLY DATA COMPUTATIONS
  // -------------------------------------------------------------
  const yearlyData = useMemo(() => {
    const yearStr = String(selectedYear);

    const yearInvoices = invoices.filter((inv) => {
      const d = extractLocalDateString(getInvoiceAccountingDate(inv));
      return Boolean(d && d.slice(0, 4) === yearStr);
    });

    const yearTransfers = balanceTransfers.filter((t) => {
      const d = extractLocalDateString(t.date);
      return Boolean(d && d.slice(0, 4) === yearStr);
    });

    const yearExpenses = expenses.filter((e) => {
      const d = extractLocalDateString(e.date);
      return Boolean(d && d.slice(0, 4) === yearStr);
    });
    const totalExpenses = yearExpenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    const yearConsignments = consignments.filter((c) => {
      const d = extractLocalDateString(c.soldDate || c.updatedAt || c.date);
      return Boolean(d && d.slice(0, 4) === yearStr);
    });

    const yearCreditNotes = (creditDebitNotes || []).filter((n) => {
      if (!n || n.noteType !== 'credit' || n.status === 'cancelled') return false;
      const d = extractLocalDateString(n.date || n.createdAt);
      return Boolean(d && d.slice(0, 4) === yearStr);
    });

    const allTransactions = buildUnifiedTransactions(
      yearInvoices,
      yearTransfers,
      yearConsignments,
      yearCreditNotes
    );

    const categoryTotals: Record<StrictReportCategoryKey, { sales: number; profit: number; count: number }> = {
      all: { sales: 0, profit: 0, count: 0 },
      pos_sale: { sales: 0, profit: 0, count: 0 },
      custom_service: { sales: 0, profit: 0, count: 0 },
      bkash: { sales: 0, profit: 0, count: 0 },
      bd_recharge: { sales: 0, profit: 0, count: 0 },
      local_recharge: { sales: 0, profit: 0, count: 0 },
    };

    allTransactions.forEach((tx) => {
      categoryTotals.all.sales += tx.salesAmount;
      categoryTotals.all.profit += tx.profitAmount;
      categoryTotals.all.count += 1;

      if (categoryTotals[tx.categoryKey]) {
        categoryTotals[tx.categoryKey].sales += tx.salesAmount;
        categoryTotals[tx.categoryKey].profit += tx.profitAmount;
        categoryTotals[tx.categoryKey].count += 1;
      }
    });

    const displayedTransactions =
      selectedCategory === 'all'
        ? allTransactions
        : allTransactions.filter((tx) => tx.categoryKey === selectedCategory);

    // Month-by-month progress table respecting the selectedCategory
    const monthRows = months.map((m) => {
      const mPrefix = `${selectedYear}-${String(m.value).padStart(2, '0')}`;
      const mInvs = yearInvoices.filter((inv) => extractLocalDateString(getInvoiceAccountingDate(inv))?.slice(0, 7) === mPrefix);
      const mTrans = yearTransfers.filter((t) => extractLocalDateString(t.date)?.slice(0, 7) === mPrefix);
      const mCsg = yearConsignments.filter(
        (c) => extractLocalDateString(c.soldDate || c.updatedAt || c.date)?.slice(0, 7) === mPrefix
      );
      const mCn = yearCreditNotes.filter(
        (n) => extractLocalDateString(n.date || n.createdAt)?.slice(0, 7) === mPrefix
      );
      const mExp = yearExpenses.filter((e) => extractLocalDateString(e.date)?.slice(0, 7) === mPrefix);
      const mExpTotal = mExp.reduce((sum, e) => sum + (e.amount || 0), 0);

      const mAllTx = buildUnifiedTransactions(mInvs, mTrans, mCsg, mCn);
      const mFilteredTx =
        selectedCategory === 'all'
          ? mAllTx
          : mAllTx.filter((tx) => tx.categoryKey === selectedCategory);

      const mSales = mFilteredTx.reduce((sum, tx) => sum + tx.salesAmount, 0);
      const mProfit = mFilteredTx.reduce((sum, tx) => sum + tx.profitAmount, 0);
      const mNet = +(mProfit - (selectedCategory === 'all' ? mExpTotal : 0)).toFixed(3);

      return {
        monthNumber: m.value,
        monthName: m.name,
        turnover: mSales,
        profit: mProfit,
        expenses: mExpTotal,
        netProfit: mNet,
        count: mFilteredTx.length,
      };
    });

    const activeSales =
      selectedCategory === 'all'
        ? categoryTotals.all.sales
        : categoryTotals[selectedCategory].sales;

    const activeProfit =
      selectedCategory === 'all'
        ? categoryTotals.all.profit
        : categoryTotals[selectedCategory].profit;

    const maxMonthTurnover = Math.max(...monthRows.map((m) => m.turnover), 1);
    const netProfitAfterExpenses = +(categoryTotals.all.profit - totalExpenses).toFixed(3);

    return {
      allTransactions,
      displayedTransactions,
      categoryTotals,
      totalSales: activeSales,
      totalProfit: activeProfit,
      grandCombinedSales: categoryTotals.all.sales,
      grandCombinedProfit: categoryTotals.all.profit,
      totalExpenses,
      yearExpenses,
      netProfitAfterExpenses,
      monthRows,
      maxMonthTurnover,
    };
  }, [invoices, balanceTransfers, expenses, consignments, creditDebitNotes, selectedYear, selectedCategory, months]);

  const handlePrintReport = () => {
    window.print();
  };

  const getActiveReportBundle = () => {
    const cur = settings.currency || 'BHD';
    if (activeReportTab === 'daily') {
      return {
        cur,
        periodLabel: `Daily (${selectedDate})`,
        fileTag: `daily-${selectedDate}`,
        data: dailyData,
        expensesList: dailyData.dayExpenses,
      };
    }
    if (activeReportTab === 'range') {
      return {
        cur,
        periodLabel: `Range (${rangeStartDate} to ${rangeEndDate})`,
        fileTag: `range-${rangeStartDate}-to-${rangeEndDate}`,
        data: rangeData,
        expensesList: rangeData.rangeExpenses,
      };
    }
    if (activeReportTab === 'monthly') {
      return {
        cur,
        periodLabel: `Monthly (${selectedMonthName} ${selectedYear})`,
        fileTag: `monthly-${selectedYear}-${String(selectedMonth).padStart(2, '0')}`,
        data: monthlyData,
        expensesList: monthlyData.monthExpenses,
      };
    }
    return {
      cur,
      periodLabel: `Yearly (${selectedYear})`,
      fileTag: `yearly-${selectedYear}`,
      data: yearlyData,
      expensesList: yearlyData.yearExpenses,
    };
  };

  const handleDownloadReportPdf = () => {
    const { cur, periodLabel, fileTag, data } = getActiveReportBundle();
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sanitizePdfText(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase(), 14, 11);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Financial Profit & Sales Report — ${periodLabel} | Filter: ${activeCategoryDef.label}`, 14, 18);
    doc.text(`Generated: ${new Date().toLocaleDateString()}`, pageWidth - 14, 18, { align: 'right' });

    const summaryHead = ['Metric', `Value (${cur})`];
    const summaryRows: (string | number)[][] = [
      ['Transactions Count', data.displayedTransactions.length],
      [`Filtered Sales (${activeCategoryDef.label})`, data.totalSales.toFixed(3)],
      [`Combined All-Category Sales`, data.grandCombinedSales.toFixed(3)],
      ...(canViewProfitCost
        ? [
            [`Filtered Gross Profit`, data.totalProfit.toFixed(3)],
            [`Total Shop Expenses`, data.totalExpenses.toFixed(3)],
            [`Net Operating Profit`, data.netProfitAfterExpenses.toFixed(3)],
          ]
        : []),
    ];

    autoTable(doc, {
      startY: 31,
      head: [summaryHead],
      body: summaryRows,
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: 'bold' },
      tableWidth: 120,
    });

    const tableY = ((doc as any).lastAutoTable?.finalY || 72) + 6;
    autoTable(doc, {
      startY: tableY,
      head: [[
        '#',
        'Ref ID',
        'Date & Time',
        'Category',
        'Customer / Party',
        'Details',
        'Payment',
        `Sales (${cur})`,
        ...(canViewProfitCost ? [`Cost (${cur})`, `Profit (${cur})`] : []),
      ]],
      body: data.displayedTransactions.map((tx, idx) => [
        idx + 1,
        sanitizePdfText(tx.displayId),
        sanitizePdfText(formatDateTime(tx.date)),
        sanitizePdfText(tx.categoryLabel),
        sanitizePdfText(`${tx.customerName}${tx.customerPhone && tx.customerPhone !== 'N/A' ? ` (${tx.customerPhone})` : ''}`),
        sanitizePdfText(tx.title),
        sanitizePdfText(tx.paymentMethod),
        tx.salesAmount.toFixed(3),
        ...(canViewProfitCost ? [tx.costAmount.toFixed(3), tx.profitAmount.toFixed(3)] : []),
      ]),
      styles: { fontSize: 7.5, cellPadding: 2 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
    });

    doc.save(`financial_report_${fileTag}.pdf`);
  };

  const handleDownloadReportExcel = () => {
    const { cur, periodLabel, fileTag, data, expensesList } = getActiveReportBundle();
    const catRows = REPORT_CATEGORIES.map((c) => {
      const stats = data.categoryTotals[c.key];
      return [
        c.label,
        stats.count,
        Number(stats.sales.toFixed(3)),
        ...(canViewProfitCost ? [Number(stats.profit.toFixed(3))] : []),
      ];
    });

    exportWorkbookToExcel({
      filename: `financial_report_${fileTag}`,
      sheets: [
        {
          name: 'Summary & Categories',
          title: `${settings.shopName || 'Quick Line Phone Accessories'} - Financial Profit & Sales Report`,
          subtitle: `Period: ${periodLabel} | Category Filter: ${activeCategoryDef.label}`,
          headers: ['Category', 'Tx Count', `Total Sales (${cur})`, ...(canViewProfitCost ? [`Gross Profit (${cur})`] : [])],
          rows: catRows,
          summaryRows: [
            ['Total Operating Expenses', expensesList.length, '', ...(canViewProfitCost ? [Number(data.totalExpenses.toFixed(3))] : [])],
            ['Net Profit After Expenses', '', Number(data.grandCombinedSales.toFixed(3)), ...(canViewProfitCost ? [Number(data.netProfitAfterExpenses.toFixed(3))] : [])],
          ],
        },
        {
          name: 'Transactions',
          headers: [
            '#',
            'Ref ID',
            'Date & Time',
            'Category',
            'Customer',
            'Phone',
            'Title / Items',
            'IMEIs',
            'Payment Method',
            `Sales (${cur})`,
            ...(canViewProfitCost ? [`Cost (${cur})`, `Profit (${cur})`, 'Margin %'] : []),
            'Notes',
          ],
          rows: data.displayedTransactions.map((tx, idx) => [
            idx + 1,
            tx.displayId,
            formatDateTime(tx.date),
            tx.categoryLabel,
            tx.customerName,
            tx.customerPhone,
            tx.title,
            tx.imeis.join(', '),
            tx.paymentMethod,
            Number(tx.salesAmount.toFixed(3)),
            ...(canViewProfitCost
              ? [Number(tx.costAmount.toFixed(3)), Number(tx.profitAmount.toFixed(3)), `${tx.profitPercentage.toFixed(1)}%`]
              : []),
            tx.notes || '',
          ]),
        },
        ...(activeReportTab === 'yearly'
          ? [
              {
                name: 'Monthly Breakdown',
                headers: ['Month', 'Tx Count', `Turnover (${cur})`, ...(canViewProfitCost ? [`Gross Profit (${cur})`, `Expenses (${cur})`, `Net Profit (${cur})`] : [])],
                rows: yearlyData.monthRows.map((m) => [
                  m.monthName,
                  m.count,
                  Number(m.turnover.toFixed(3)),
                  ...(canViewProfitCost ? [Number(m.profit.toFixed(3)), Number(m.expenses.toFixed(3)), Number(m.netProfit.toFixed(3))] : []),
                ]),
              },
            ]
          : []),
        {
          name: 'Expenses',
          headers: ['Date', 'Title', 'Category', 'Paid Via', `Amount (${cur})`, 'Notes'],
          rows: expensesList.map((e) => [
            e.date,
            e.title,
            e.category,
            `${e.paymentMethod || 'Cash'}${e.bankName ? ` (${e.bankName})` : ''}`,
            Number((e.amount || 0).toFixed(3)),
            e.notes || '',
          ]),
        },
      ],
    });
  };

  const selectedMonthName = months.find((m) => m.value === selectedMonth)?.name || '';

  const activeCategoryDef = REPORT_CATEGORIES.find((c) => c.key === selectedCategory) || REPORT_CATEGORIES[0];

  return (
    <div className="space-y-6 pb-16">
      {/* Printable Report Letterhead (Active during Print / Save as PDF) */}
      <div className="print-only hidden p-4 mb-4 border-b-2 border-slate-900 bg-white text-slate-900">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Logo"
              className="w-14 h-14 object-contain rounded-lg border border-slate-300"
              onError={(e) => {
                (e.target as any).style.display = 'none';
              }}
            />
            <div>
              <h1 className="text-xl font-black uppercase tracking-tight text-slate-900">
                {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
              </h1>
              <p className="text-xs font-bold text-blue-900">
                CR NUMBER: {settings.crNumber || '94103-1'}
              </p>
              <p className="text-[10px] text-slate-600">
                {settings.address ||
                  'Sitra Wadiyan BLOCK:608-ROAD:821-Building:A720, Kingdom of Bahrain'}
              </p>
              <p className="text-[10px] text-slate-600">
                Phone / WhatsApp: {settings.phone || '34392298'} | Email: {settings.email || 'quicklinephone@gmail.com'}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="inline-block px-3 py-1 bg-slate-900 text-white font-bold text-xs uppercase rounded">
              Financial Summary Report
            </div>
            <p className="text-[11px] font-bold text-slate-800 mt-2">
              Category: {activeCategoryDef.label}
            </p>
            <p className="text-[10px] text-slate-500">
              Generated: {formatDateTime(new Date().toISOString())}
            </p>
          </div>
        </div>
      </div>

      {/* Top-Level Section Switcher: Sales & Profit Analytics vs Accounting & Audit Reports */}
      <div className="bg-white rounded-2xl p-3 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setMainSection('analytics')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              mainSection === 'analytics'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-4 h-4 text-blue-600" />
            <span>{isBn ? 'বিক্রি ও লাভ রিপোর্ট (Sales & Profit)' : 'Sales & Profit Analytics'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMainSection('accounting')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              mainSection === 'accounting'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>
              {isBn
                ? 'অ্যাকাউন্টিং ও অডিট রিপোর্ট (P&L · ব্যালেন্স শিট · ট্রায়াল ব্যালেন্স · ডে-বুক)'
                : 'Accounting & Audit Reports (P&L · Balance Sheet · Trial Balance · Day Book · Ledger · Stock)'}
            </span>
          </button>
        </div>

        {onNavigateToVatReport && (
          <button
            type="button"
            onClick={onNavigateToVatReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold transition-all cursor-pointer self-start sm:self-auto"
          >
            <Percent className="w-4 h-4 text-emerald-600" />
            <span>Bahrain VAT &amp; NBR Audit</span>
          </button>
        )}
      </div>

      {mainSection === 'accounting' ? (
        <AccountingAuditReportsPanel
          settings={settings}
          language={language}
          canViewProfitCost={canViewProfitCost}
          invoices={invoices}
          inventory={inventory}
          godowns={godowns}
          purchases={purchases}
          usedPhones={usedPhones}
          repairs={repairs}
          balanceTransfers={balanceTransfers}
          balancePools={balancePools}
          consignments={consignments}
          expenses={expenses}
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
        />
      ) : (
      <>
      {/* Header & Controls */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200 no-print">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 border border-blue-100">
              <BarChart3 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                Category-Wise Financial Reports
              </h2>
              <p className="text-xs text-slate-500">
                Accurate filtered reporting with 100% service profit logic & seamless multi-period views
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* View Mode Switcher */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs shadow-2xs">
              <button
                type="button"
                onClick={() => setReportViewMode('both')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  reportViewMode === 'both'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isBn ? '📊 চার্ট + লেজার' : '📊 Full Suite'}
              </button>
              {canViewProfitCost && (
                <button
                  type="button"
                  onClick={() => setReportViewMode('charts')}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                    reportViewMode === 'charts'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {isBn ? '📈 ভিজ্যুয়াল চার্ট' : '📈 Visual Charts'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setReportViewMode('ledger')}
                className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                  reportViewMode === 'ledger'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {isBn ? '📋 ক্যাটাগরি লেজার' : '📋 Category Ledger'}
              </button>
            </div>

            {onNavigateToVatReport && (
              <button
                type="button"
                onClick={onNavigateToVatReport}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold transition-all cursor-pointer shadow-2xs"
              >
                <Percent className="w-4 h-4 text-emerald-600" />
                <span>Bahrain VAT &amp; NBR Audit</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadReportPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-colors cursor-pointer border border-rose-200 shadow-xs whitespace-nowrap shrink-0"
              title="Download Financial Report as PDF"
            >
              <Download className="w-4 h-4" />
              <span>{isBn ? 'PDF ডাউনলোড' : 'Download PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadReportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-colors cursor-pointer border border-emerald-200 shadow-xs whitespace-nowrap shrink-0"
              title="Download Financial Report as Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isBn ? 'Excel (.xlsx)' : 'Download Excel (.xlsx)'}</span>
            </button>
            <button
              onClick={handlePrintReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-colors cursor-pointer border border-slate-200 shadow-xs whitespace-nowrap shrink-0"
              title="Print Financial Report"
            >
              <Printer className="w-4 h-4 text-blue-600" />
              <span>Download PDF / Print</span>
            </button>
          </div>
        </div>

        {/* Filters Bar: Period Switcher, Date Range, and Strict Category Dropdown */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
          {/* Period Mode Selector (Daily, Range, Monthly, Yearly) */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs self-start">
            <button
              type="button"
              onClick={() => setActiveReportTab('daily')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                activeReportTab === 'daily'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily View
            </button>
            <button
              type="button"
              onClick={() => setActiveReportTab('range')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                activeReportTab === 'range'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Date Range
            </button>
            <button
              type="button"
              onClick={() => setActiveReportTab('monthly')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                activeReportTab === 'monthly'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Monthly View
            </button>
            <button
              type="button"
              onClick={() => setActiveReportTab('yearly')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                activeReportTab === 'yearly'
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Yearly View
            </button>
          </div>

          {/* Date Range & Category Controls */}
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {/* Daily Date Selector */}
            {activeReportTab === 'daily' && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5">
                  <Calendar className="w-4 h-4 text-slate-500" />
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="bg-transparent text-slate-800 font-bold focus:outline-none cursor-pointer text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayIso)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    selectedDate === todayIso
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(yesterdayIso)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                    selectedDate === yesterdayIso
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Yesterday
                </button>
              </div>
            )}

            {/* Custom Date Range Pickers */}
            {activeReportTab === 'range' && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5">
                  <span className="text-[11px] font-bold text-slate-500">From:</span>
                  <input
                    type="date"
                    value={rangeStartDate}
                    onChange={(e) => setRangeStartDate(e.target.value)}
                    className="bg-transparent text-slate-800 font-bold focus:outline-none cursor-pointer text-xs"
                  />
                </div>
                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5">
                  <span className="text-[11px] font-bold text-slate-500">To:</span>
                  <input
                    type="date"
                    value={rangeEndDate}
                    onChange={(e) => setRangeEndDate(e.target.value)}
                    className="bg-transparent text-slate-800 font-bold focus:outline-none cursor-pointer text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 7);
                    setRangeStartDate(getIsoDateString(d));
                    setRangeEndDate(todayIso);
                  }}
                  className="px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const d = new Date();
                    d.setDate(d.getDate() - 30);
                    setRangeStartDate(getIsoDateString(d));
                    setRangeEndDate(todayIso);
                  }}
                  className="px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  Last 30 Days
                </button>
              </div>
            )}

            {/* Monthly Selectors */}
            {activeReportTab === 'monthly' && (
              <div className="flex items-center gap-2">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(parseInt(e.target.value, 10))}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 font-bold cursor-pointer"
                >
                  {months.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.name}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 font-bold cursor-pointer"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Yearly Selector */}
            {activeReportTab === 'yearly' && (
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">Year:</span>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(parseInt(e.target.value, 10))}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-800 font-bold cursor-pointer"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Strict Category Filter Dropdown */}
            <div className="flex items-center gap-1.5 border-t sm:border-t-0 sm:border-l border-slate-200 sm:pl-3 pt-2 sm:pt-0">
              <span className="font-bold text-slate-700 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-blue-600" />
                Category:
              </span>
              <select
                id="reportCategoryFilter"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value as StrictReportCategoryKey)}
                className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-extrabold text-xs cursor-pointer focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-xs"
              >
                {REPORT_CATEGORIES.map((cat) => (
                  <option key={cat.key} value={cat.key}>
                    {cat.label}
                  </option>
                ))}
              </select>
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-[11px] text-blue-600 hover:text-blue-800 font-bold underline cursor-pointer shrink-0"
                  title="Reset to All"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================= */}
      {/* VISUAL ANALYTICS & CHARTS (Modeled after Platform O&M)       */}
      {/* ============================================================= */}
      {canViewProfitCost && (reportViewMode === 'both' || reportViewMode === 'charts') && (
        <div className="no-print">
          <AnalyticsCharts
            invoices={invoices}
            balanceTransfers={balanceTransfers}
            expenses={expenses}
            consignments={consignments}
            creditDebitNotes={creditDebitNotes}
            settings={settings}
            language={language}
            titlePrefix={isBn ? 'রিপোর্ট ও অ্যানালিটিক্স' : 'Financial Reports'}
          />
        </div>
      )}

      {/* ============================================================= */}
      {/* DETAILED CATEGORIZED REPORT LEDGER                           */}
      {/* ============================================================= */}
      {(reportViewMode === 'both' || reportViewMode === 'ledger' || !canViewProfitCost) && (
        <>
          {/* 1. DAILY REPORT VIEW */}
          {activeReportTab === 'daily' && (
        <div className="space-y-6">
          {/* Summary Banner */}
          {selectedCategory === 'all' ? (
            /* Grand Summary when ALL is selected */
            <div className="space-y-4">
              <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewProfitCost ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                    Combined Total Sales
                  </span>
                  <div className="text-2xl sm:text-3xl font-black text-blue-900 mt-1 font-mono">
                    {formatCurrency(dailyData.grandCombinedSales, settings.currency)}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {dailyData.allTransactions.length} total transactions on {selectedDate}
                  </p>
                </div>

                {canViewProfitCost && (
                  <div className="bg-gradient-to-br from-emerald-800 to-emerald-950 text-white p-5 rounded-2xl border border-emerald-700 shadow-sm relative overflow-hidden">
                    <span className="text-xs text-emerald-200 font-semibold uppercase tracking-wider block">
                      Combined Gross Profit
                    </span>
                    <div className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">
                      {dailyData.grandCombinedProfit < 0
                        ? `-${formatCurrency(Math.abs(dailyData.grandCombinedProfit), settings.currency)}`
                        : `+${formatCurrency(dailyData.grandCombinedProfit, settings.currency)}`}
                    </div>
                    <div className="text-[10px] text-emerald-200/90 mt-1 flex items-center gap-1 font-semibold">
                      <CheckCircle2 className="w-3 h-3 text-emerald-300" />
                      <span>Includes 100% Service & Remittance profit</span>
                    </div>
                  </div>
                )}

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                  <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                    Shop Expenses
                  </span>
                  <div className="text-2xl sm:text-3xl font-black text-rose-700 mt-1 font-mono">
                    -{formatCurrency(dailyData.totalExpenses, settings.currency)}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {dailyData.dayExpenses.length} expense record{dailyData.dayExpenses.length === 1 ? '' : 's'}
                  </p>
                </div>

                {canViewProfitCost && (
                  <div
                    className={`p-5 rounded-2xl border shadow-sm ${
                      dailyData.netProfitAfterExpenses >= 0
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider block">
                        Net Operating Balance
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          dailyData.netProfitAfterExpenses >= 0
                            ? 'bg-emerald-200 text-emerald-800'
                            : 'bg-rose-200 text-rose-800'
                        }`}
                      >
                        {dailyData.netProfitAfterExpenses >= 0 ? 'Surplus' : 'Deficit'}
                      </span>
                    </div>
                    <div className="text-2xl sm:text-3xl font-black mt-1 font-mono">
                      {dailyData.netProfitAfterExpenses >= 0 ? '+' : ''}
                      {formatCurrency(dailyData.netProfitAfterExpenses, settings.currency)}
                    </div>
                    <p className="text-[11px] opacity-80 mt-1">Profit after deducting shop expenses</p>
                  </div>
                )}
              </div>

              {/* Category Contributions Breakdown Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('pos_sale')}
                  className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 text-left transition-all cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center gap-1.5 text-blue-700 font-bold text-xs">
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>POS Sale</span>
                  </div>
                  <div className="text-base font-black text-slate-900 mt-1 font-mono">
                    {formatCurrency(dailyData.categoryTotals.pos_sale.sales, settings.currency)}
                  </div>
                  {canViewProfitCost && (
                    <div className={`text-[11px] font-semibold mt-0.5 font-mono ${dailyData.categoryTotals.pos_sale.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      Profit:{' '}
                      {dailyData.categoryTotals.pos_sale.profit < 0
                        ? `-${formatCurrency(Math.abs(dailyData.categoryTotals.pos_sale.profit), settings.currency)}`
                        : `+${formatCurrency(dailyData.categoryTotals.pos_sale.profit, settings.currency)}`}
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedCategory('custom_service')}
                  className="bg-emerald-50/50 p-3.5 rounded-xl border border-emerald-200 hover:border-emerald-400 text-left transition-all cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center gap-1.5 text-emerald-800 font-bold text-xs">
                    <Wrench className="w-3.5 h-3.5" />
                    <span>Custom Service</span>
                  </div>
                  <div className="text-base font-black text-slate-900 mt-1 font-mono">
                    {formatCurrency(dailyData.categoryTotals.custom_service.sales, settings.currency)}
                  </div>
                  {canViewProfitCost && (
                    <div className="text-[11px] text-emerald-700 font-extrabold mt-0.5 font-mono">
                      Profit: +{formatCurrency(dailyData.categoryTotals.custom_service.profit, settings.currency)} (100%)
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedCategory('bkash')}
                  className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-pink-400 text-left transition-all cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center gap-1.5 text-pink-700 font-bold text-xs">
                    <Send className="w-3.5 h-3.5" />
                    <span>bKash Transfer</span>
                  </div>
                  <div className="text-base font-black text-slate-900 mt-1 font-mono">
                    {formatCurrency(dailyData.categoryTotals.bkash.sales, settings.currency)}
                  </div>
                  {canViewProfitCost && (
                    <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono">
                      Profit: +{formatCurrency(dailyData.categoryTotals.bkash.profit, settings.currency)}
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedCategory('bd_recharge')}
                  className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-indigo-400 text-left transition-all cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center gap-1.5 text-indigo-700 font-bold text-xs">
                    <Send className="w-3.5 h-3.5" />
                    <span>BD Recharge</span>
                  </div>
                  <div className="text-base font-black text-slate-900 mt-1 font-mono">
                    {formatCurrency(dailyData.categoryTotals.bd_recharge.sales, settings.currency)}
                  </div>
                  {canViewProfitCost && (
                    <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono">
                      Profit: +{formatCurrency(dailyData.categoryTotals.bd_recharge.profit, settings.currency)}
                    </div>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedCategory('local_recharge')}
                  className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-cyan-400 text-left transition-all cursor-pointer shadow-2xs"
                >
                  <div className="flex items-center gap-1.5 text-cyan-700 font-bold text-xs">
                    <Zap className="w-3.5 h-3.5" />
                    <span>Local Recharge</span>
                  </div>
                  <div className="text-base font-black text-slate-900 mt-1 font-mono">
                    {formatCurrency(dailyData.categoryTotals.local_recharge.sales, settings.currency)}
                  </div>
                  {canViewProfitCost && (
                    <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono">
                      Profit: +{formatCurrency(dailyData.categoryTotals.local_recharge.profit, settings.currency)}
                    </div>
                  )}
                </button>
              </div>
            </div>
          ) : (
            /* Specific Category Summary Card */
            <div className="bg-white rounded-2xl p-6 border-2 border-blue-600 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-black border ${activeCategoryDef.badgeClass}`}>
                      {activeCategoryDef.label}
                    </span>
                    <span className="text-xs text-slate-400 font-medium">Filtered Report for {selectedDate}</span>
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mt-1">
                    {activeCategoryDef.label} Performance Summary
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">{activeCategoryDef.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="self-start sm:self-auto text-xs font-bold text-blue-700 hover:text-blue-900 bg-blue-50 px-3 py-1.5 rounded-xl border border-blue-200 cursor-pointer"
                >
                  ← Show All Categories
                </button>
              </div>

              <div className={`grid grid-cols-1 ${canViewProfitCost ? 'sm:grid-cols-3' : 'sm:grid-cols-1'} gap-4 mt-5 pt-4 border-t border-slate-100`}>
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                    Category Total Sales
                  </span>
                  <div className="text-2xl font-black text-blue-900 mt-1 font-mono">
                    {formatCurrency(dailyData.totalSales, settings.currency)}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {dailyData.displayedTransactions.length} transaction{dailyData.displayedTransactions.length === 1 ? '' : 's'}
                  </p>
                </div>

                {canViewProfitCost && (
                  <div className="bg-emerald-50 p-4 rounded-xl border border-emerald-200">
                    <span className="text-xs text-emerald-800 font-semibold uppercase tracking-wider block">
                      Category Total Profit
                    </span>
                    <div className={`text-2xl font-black mt-1 font-mono ${dailyData.totalProfit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {dailyData.totalProfit < 0
                        ? `-${formatCurrency(Math.abs(dailyData.totalProfit), settings.currency)}`
                        : `+${formatCurrency(dailyData.totalProfit, settings.currency)}`}
                    </div>
                    <p className="text-[11px] text-emerald-800 font-bold mt-0.5">
                      {selectedCategory === 'custom_service'
                        ? '✓ 100% Direct Profit (Zero Cost Price)'
                        : `Profit Margin: ${
                            dailyData.totalSales > 0
                              ? ((dailyData.totalProfit / dailyData.totalSales) * 100).toFixed(1)
                              : 0
                          }%`}
                    </p>
                  </div>
                )}

                {canViewProfitCost && (
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                    <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                      Profit Margin %
                    </span>
                    <div className="text-2xl font-black text-slate-900 mt-1 font-mono">
                      {selectedCategory === 'custom_service'
                        ? '100.0%'
                        : dailyData.totalSales > 0
                        ? `${((dailyData.totalProfit / dailyData.totalSales) * 100).toFixed(1)}%`
                        : '0%'}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {selectedCategory === 'custom_service'
                        ? 'Labor & Service (No Material Cost)'
                        : 'Gross margin on sales volume'}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Daily Itemized Transactions List */}
          <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <span>Transactions on {selectedDate}</span>
                  <span className="px-2 py-0.5 rounded-full text-xs font-extrabold bg-blue-50 text-blue-700 border border-blue-200">
                    {dailyData.displayedTransactions.length}
                  </span>
                  {selectedCategory !== 'all' && (
                    <span className={`text-xs px-2 py-0.5 rounded-md font-bold border ${activeCategoryDef.badgeClass}`}>
                      {activeCategoryDef.label}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedCategory === 'all'
                    ? 'All transactions combined (POS sales, custom repairs, local recharges, and remittances)'
                    : `Showing only transactions in category: "${activeCategoryDef.label}"`}
                </p>
              </div>

              <div className="text-xs font-mono font-bold text-slate-700 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200">
                Turnover:{' '}
                <span className="text-blue-700 font-black">
                  {formatCurrency(dailyData.totalSales, settings.currency)}
                </span>
                {canViewProfitCost && (
                  <>
                    {' '}
                    • Profit:{' '}
                    <span className={`font-black ${dailyData.totalProfit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {dailyData.totalProfit < 0
                        ? `-${formatCurrency(Math.abs(dailyData.totalProfit), settings.currency)}`
                        : `+${formatCurrency(dailyData.totalProfit, settings.currency)}`}
                    </span>
                  </>
                )}
              </div>
            </div>

            {dailyData.displayedTransactions.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-slate-200 rounded-xl">
                <p className="text-sm font-semibold text-slate-500">
                  No transactions found on {selectedDate}
                  {selectedCategory !== 'all' ? ` for "${activeCategoryDef.label}"` : ''}.
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Try changing the date or switching the category filter back to &quot;All&quot;.
                </p>
                {selectedCategory !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategory('all')}
                    className="mt-3 text-xs font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                  >
                    View All Categories
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-4 py-3">ID & Time</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Customer & Contact</th>
                      <th className="px-4 py-3">Items / Service Description</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3 text-right">Sales (BHD)</th>
                      {canViewProfitCost && <th className="px-4 py-3 text-right">Net Profit</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dailyData.displayedTransactions.map((tx) => {
                      const isServiceTx = tx.categoryKey === 'custom_service';
                      const isCreditTx = Boolean(tx.isCreditNote);

                      return (
                        <tr
                          key={tx.id}
                          className={
                            isCreditTx
                              ? 'bg-rose-50/50 hover:bg-rose-50 transition-colors border-l-4 border-l-rose-500'
                              : 'hover:bg-slate-50/70 transition-colors'
                          }
                        >
                          <td className="px-4 py-3.5 align-top">
                            <div className={`font-bold font-mono ${isCreditTx ? 'text-rose-700' : 'text-blue-900'}`}>
                              {tx.displayId}
                            </div>
                            <div className="text-[11px] text-slate-400 flex items-center gap-1 mt-0.5">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {new Date(tx.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${
                                isCreditTx
                                  ? 'bg-rose-600 text-white border-rose-700'
                                  : tx.categoryKey === 'custom_service'
                                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                  : tx.categoryKey === 'pos_sale'
                                  ? 'bg-blue-100 text-blue-800 border-blue-300'
                                  : tx.categoryKey === 'local_recharge'
                                  ? 'bg-cyan-100 text-cyan-800 border-cyan-300'
                                  : 'bg-indigo-100 text-indigo-800 border-indigo-300'
                              }`}
                            >
                              {!isCreditTx && tx.categoryKey === 'custom_service' && <Wrench className="w-2.5 h-2.5 text-emerald-700" />}
                              {!isCreditTx && tx.categoryKey === 'pos_sale' && <ShoppingBag className="w-2.5 h-2.5 text-blue-700" />}
                              {!isCreditTx && tx.categoryKey === 'local_recharge' && <Zap className="w-2.5 h-2.5 text-cyan-700" />}
                              {!isCreditTx && tx.categoryKey === 'bd_recharge' && <Send className="w-2.5 h-2.5 text-indigo-700" />}
                              <span>{tx.categoryLabel}</span>
                            </span>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <div className="font-semibold text-slate-900">{tx.customerName}</div>
                            <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3 text-emerald-600" />
                              {tx.customerPhone}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-top max-w-xs">
                            <div className={`font-medium ${isCreditTx ? 'text-rose-900 font-bold' : 'text-slate-800'}`}>
                              {tx.title}
                            </div>

                            {/* Service special highlight badge */}
                            {isServiceTx && (
                              <div className="mt-1">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold">
                                  <Wrench className="w-2.5 h-2.5 text-emerald-700" />
                                  <span>Service Labor • 100% Profit (Zero Cost)</span>
                                </span>
                              </div>
                            )}

                            {/* Tracked IMEIs if present */}
                            {tx.imeis && tx.imeis.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {tx.imeis.map((im) => (
                                  <span
                                    key={im}
                                    className="px-1.5 py-0.2 bg-blue-50 text-blue-800 rounded text-[10px] font-mono border border-blue-200"
                                  >
                                    IMEI: {im}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Secondary Notes */}
                            {tx.notes && !isServiceTx && (
                              <div className="text-[10px] text-slate-400 mt-0.5 italic">{tx.notes}</div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <span className={`px-2 py-0.5 rounded-full font-medium text-[11px] ${isCreditTx ? 'bg-rose-100 text-rose-800 font-bold' : 'bg-slate-100 text-slate-700'}`}>
                              {tx.paymentMethod}
                            </span>
                          </td>

                          <td className={`px-4 py-3.5 align-top text-right font-mono font-bold ${isCreditTx ? 'text-rose-700' : 'text-slate-900'}`}>
                            {tx.salesAmount < 0
                              ? `-${formatCurrency(Math.abs(tx.salesAmount), settings.currency)}`
                              : formatCurrency(tx.salesAmount, settings.currency)}
                          </td>

                          {canViewProfitCost && (
                            <td className="px-4 py-3.5 align-top text-right font-mono">
                              <div className={`font-black ${tx.profitAmount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                {tx.profitAmount < 0
                                  ? `-${formatCurrency(Math.abs(tx.profitAmount), settings.currency)}`
                                  : `+${formatCurrency(tx.profitAmount, settings.currency)}`}
                              </div>
                              <div className="text-[10px] text-slate-400 font-sans font-semibold">
                                {isCreditTx ? (
                                  <span className="text-rose-600 font-bold">Credit Deducted</span>
                                ) : isServiceTx ? (
                                  <span className="text-emerald-700 font-bold">100% Profit</span>
                                ) : (
                                  `${tx.profitPercentage}% margin`
                                )}
                              </div>
                            </td>
                          )}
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

      {/* ============================================================= */}
      {/* 2. DATE RANGE REPORT VIEW */}
      {/* ============================================================= */}
      {activeReportTab === 'range' && (
        <div className="space-y-6">
          {/* Summary Cards */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewProfitCost ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                {selectedCategory === 'all' ? 'Range Total Turnover' : `${activeCategoryDef.label} Turnover`}
              </span>
              <div className="text-2xl sm:text-3xl font-black text-blue-900 mt-1 font-mono">
                {formatCurrency(rangeData.totalSales, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                {rangeData.displayedTransactions.length} transaction{rangeData.displayedTransactions.length === 1 ? '' : 's'} ({rangeStartDate} to {rangeEndDate})
              </p>
            </div>

            {canViewProfitCost && (
              <div className="bg-gradient-to-br from-emerald-800 to-emerald-950 text-white p-5 rounded-2xl border border-emerald-700 shadow-sm relative overflow-hidden">
                <span className="text-xs text-emerald-200 font-semibold uppercase tracking-wider block">
                  {selectedCategory === 'all' ? 'Range Gross Profit' : `${activeCategoryDef.label} Profit`}
                </span>
                <div className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">
                  {rangeData.totalProfit < 0
                    ? `-${formatCurrency(Math.abs(rangeData.totalProfit), settings.currency)}`
                    : `+${formatCurrency(rangeData.totalProfit, settings.currency)}`}
                </div>
                <p className="text-[11px] text-emerald-200/90 mt-1">
                  {rangeData.totalSales > 0
                    ? `${((rangeData.totalProfit / rangeData.totalSales) * 100).toFixed(1)}% Gross Margin`
                    : '0% Margin'}
                </p>
              </div>
            )}

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                Shop Operating Expenses
              </span>
              <div className="text-2xl sm:text-3xl font-black text-rose-700 mt-1 font-mono">
                -{formatCurrency(rangeData.totalExpenses, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                {rangeData.rangeExpenses.length} expense record{rangeData.rangeExpenses.length === 1 ? '' : 's'} in date range
              </p>
            </div>

            {canViewProfitCost && (
              <div
                className={`p-5 rounded-2xl border shadow-sm ${
                  rangeData.netProfitAfterExpenses >= 0
                    ? 'bg-blue-900 text-white border-blue-800'
                    : 'bg-rose-900 text-white border-rose-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider block">
                    Net Operating Profit
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      rangeData.netProfitAfterExpenses >= 0
                        ? 'bg-emerald-200 text-emerald-800'
                        : 'bg-rose-200 text-rose-800'
                    }`}
                  >
                    {rangeData.netProfitAfterExpenses >= 0 ? 'Surplus' : 'Deficit'}
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black mt-1 font-mono">
                  {rangeData.netProfitAfterExpenses >= 0 ? '+' : ''}
                  {formatCurrency(rangeData.netProfitAfterExpenses, settings.currency)}
                </div>
                <p className="text-[11px] opacity-80 mt-1">Gross profit minus recorded shop expenses</p>
              </div>
            )}
          </div>

          {/* Category Breakdown Buttons (when All is selected) */}
          {selectedCategory === 'all' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <button
                type="button"
                onClick={() => setSelectedCategory('pos_sale')}
                className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-blue-400 text-left transition-all cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-1.5 text-blue-700 font-bold text-xs">
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>POS Sale</span>
                </div>
                <div className="text-base font-black text-slate-900 mt-1 font-mono">
                  {formatCurrency(rangeData.categoryTotals.pos_sale.sales, settings.currency)}
                </div>
                {canViewProfitCost && (
                  <div className={`text-[11px] font-semibold mt-0.5 font-mono ${rangeData.categoryTotals.pos_sale.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    Profit:{' '}
                    {rangeData.categoryTotals.pos_sale.profit < 0
                      ? `-${formatCurrency(Math.abs(rangeData.categoryTotals.pos_sale.profit), settings.currency)}`
                      : `+${formatCurrency(rangeData.categoryTotals.pos_sale.profit, settings.currency)}`}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategory('custom_service')}
                className="bg-emerald-50/50 p-3.5 rounded-xl border border-emerald-200 hover:border-emerald-400 text-left transition-all cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-1.5 text-emerald-800 font-bold text-xs">
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Custom Service</span>
                </div>
                <div className="text-base font-black text-slate-900 mt-1 font-mono">
                  {formatCurrency(rangeData.categoryTotals.custom_service.sales, settings.currency)}
                </div>
                {canViewProfitCost && (
                  <div className="text-[11px] text-emerald-700 font-extrabold mt-0.5 font-mono">
                    Profit: +{formatCurrency(rangeData.categoryTotals.custom_service.profit, settings.currency)} (100%)
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategory('bkash')}
                className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-pink-400 text-left transition-all cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-1.5 text-pink-700 font-bold text-xs">
                  <Send className="w-3.5 h-3.5" />
                  <span>bKash Transfer</span>
                </div>
                <div className="text-base font-black text-slate-900 mt-1 font-mono">
                  {formatCurrency(rangeData.categoryTotals.bkash.sales, settings.currency)}
                </div>
                {canViewProfitCost && (
                  <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono">
                    Profit: +{formatCurrency(rangeData.categoryTotals.bkash.profit, settings.currency)}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategory('bd_recharge')}
                className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-indigo-400 text-left transition-all cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-1.5 text-indigo-700 font-bold text-xs">
                  <Send className="w-3.5 h-3.5" />
                  <span>BD Recharge</span>
                </div>
                <div className="text-base font-black text-slate-900 mt-1 font-mono">
                  {formatCurrency(rangeData.categoryTotals.bd_recharge.sales, settings.currency)}
                </div>
                {canViewProfitCost && (
                  <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono">
                    Profit: +{formatCurrency(rangeData.categoryTotals.bd_recharge.profit, settings.currency)}
                  </div>
                )}
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategory('local_recharge')}
                className="bg-white p-3.5 rounded-xl border border-slate-200 hover:border-cyan-400 text-left transition-all cursor-pointer shadow-2xs"
              >
                <div className="flex items-center gap-1.5 text-cyan-700 font-bold text-xs">
                  <Zap className="w-3.5 h-3.5" />
                  <span>Local Recharge</span>
                </div>
                <div className="text-base font-black text-slate-900 mt-1 font-mono">
                  {formatCurrency(rangeData.categoryTotals.local_recharge.sales, settings.currency)}
                </div>
                {canViewProfitCost && (
                  <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 font-mono">
                    Profit: +{formatCurrency(rangeData.categoryTotals.local_recharge.profit, settings.currency)}
                  </div>
                )}
              </button>
            </div>
          )}

          {/* Transactions Table for Date Range */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                Transactions ({rangeStartDate} to {rangeEndDate}) • {rangeData.displayedTransactions.length} Records
              </h4>
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
                >
                  Show All Categories
                </button>
              )}
            </div>

            {rangeData.displayedTransactions.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Calendar className="w-10 h-10 mx-auto mb-2 opacity-40" />
                <p className="font-medium text-sm">No transactions found between {rangeStartDate} and {rangeEndDate}.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Date & Time</th>
                      <th className="px-4 py-3">Category</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Details / Items</th>
                      <th className="px-4 py-3">Payment</th>
                      <th className="px-4 py-3 text-right">Sales Amount</th>
                      {canViewProfitCost && <th className="px-4 py-3 text-right">Profit Amount</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rangeData.displayedTransactions.map((tx) => {
                      const isServiceTx = tx.categoryKey === 'custom_service';
                      const isCreditTx = Boolean(tx.isCreditNote);
                      const catDef = REPORT_CATEGORIES.find((c) => c.key === tx.categoryKey);

                      return (
                        <tr
                          key={tx.id}
                          className={
                            isCreditTx
                              ? 'bg-rose-50/50 hover:bg-rose-50 transition-colors border-l-4 border-l-rose-500'
                              : 'hover:bg-slate-50/80 transition-colors'
                          }
                        >
                          <td className="px-4 py-3.5 align-top font-mono text-slate-600">
                            {formatDateTime(tx.date)}
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <span
                              className={`px-2 py-0.5 rounded-full font-bold text-[10px] border whitespace-nowrap ${
                                isCreditTx
                                  ? 'bg-rose-600 text-white border-rose-700'
                                  : catDef?.badgeClass || 'bg-slate-100 text-slate-800 border-slate-300'
                              }`}
                            >
                              {isCreditTx ? 'CREDIT' : catDef?.badgeLabel || tx.categoryLabel}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <div className="font-semibold text-slate-900">{tx.customerName}</div>
                            <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3 text-emerald-600" />
                              {tx.customerPhone}
                            </div>
                          </td>

                          <td className="px-4 py-3.5 align-top max-w-xs">
                            <div className={`font-medium ${isCreditTx ? 'text-rose-900 font-bold' : 'text-slate-800'}`}>
                              {tx.title}
                            </div>
                            {isServiceTx && (
                              <div className="mt-1">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-bold">
                                  <Wrench className="w-2.5 h-2.5 text-emerald-700" />
                                  <span>Service Labor • 100% Profit (Zero Cost)</span>
                                </span>
                              </div>
                            )}
                            {tx.imeis && tx.imeis.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {tx.imeis.map((im) => (
                                  <span
                                    key={im}
                                    className="px-1.5 py-0.2 bg-blue-50 text-blue-800 rounded text-[10px] font-mono border border-blue-200"
                                  >
                                    IMEI: {im}
                                  </span>
                                ))}
                              </div>
                            )}
                            {tx.notes && !isServiceTx && (
                              <div className="text-[10px] text-slate-400 mt-0.5 italic">{tx.notes}</div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-top">
                            <span className={`px-2 py-0.5 rounded-full font-medium text-[11px] ${isCreditTx ? 'bg-rose-100 text-rose-800 font-bold' : 'bg-slate-100 text-slate-700'}`}>
                              {tx.paymentMethod}
                            </span>
                          </td>

                          <td className={`px-4 py-3.5 align-top text-right font-mono font-bold ${isCreditTx ? 'text-rose-700' : 'text-slate-900'}`}>
                            {tx.salesAmount < 0
                              ? `-${formatCurrency(Math.abs(tx.salesAmount), settings.currency)}`
                              : formatCurrency(tx.salesAmount, settings.currency)}
                          </td>

                          {canViewProfitCost && (
                            <td className="px-4 py-3.5 align-top text-right font-mono">
                              <div className={`font-black ${tx.profitAmount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                {tx.profitAmount < 0
                                  ? `-${formatCurrency(Math.abs(tx.profitAmount), settings.currency)}`
                                  : `+${formatCurrency(tx.profitAmount, settings.currency)}`}
                              </div>
                              <div className="text-[10px] text-slate-400 font-sans font-semibold">
                                {isCreditTx ? (
                                  <span className="text-rose-600 font-bold">Credit Deducted</span>
                                ) : isServiceTx ? (
                                  <span className="text-emerald-700 font-bold">100% Profit</span>
                                ) : (
                                  `${tx.profitPercentage}% margin`
                                )}
                              </div>
                            </td>
                          )}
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

      {/* ============================================================= */}
      {/* 3. MONTHLY REPORT VIEW */}
      {/* ============================================================= */}
      {activeReportTab === 'monthly' && (
        <div className="space-y-6">
          {/* Monthly KPI Cards */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewProfitCost ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                {selectedCategory === 'all' ? 'Monthly Total Turnover' : `${activeCategoryDef.label} Turnover`}
              </span>
              <div className="text-2xl sm:text-3xl font-black text-blue-900 mt-1 font-mono">
                {formatCurrency(monthlyData.totalSales, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                {monthlyData.displayedTransactions.length} transaction{monthlyData.displayedTransactions.length === 1 ? '' : 's'} in {selectedMonthName}
              </p>
            </div>

            {canViewProfitCost && (
              <div className="bg-gradient-to-br from-emerald-800 to-emerald-950 text-white p-5 rounded-2xl border border-emerald-700 shadow-sm relative overflow-hidden">
                <span className="text-xs text-emerald-200 font-semibold uppercase tracking-wider block">
                  {selectedCategory === 'all' ? 'Monthly Gross Profit' : `${activeCategoryDef.label} Profit`}
                </span>
                <div className="text-2xl sm:text-3xl font-black text-white mt-1 font-mono">
                  {monthlyData.totalProfit < 0
                    ? `-${formatCurrency(Math.abs(monthlyData.totalProfit), settings.currency)}`
                    : `+${formatCurrency(monthlyData.totalProfit, settings.currency)}`}
                </div>
                <div className="text-[10px] text-emerald-200/90 mt-1 font-semibold flex items-center gap-1">
                  {selectedCategory === 'custom_service' ? (
                    <span>✓ 100% Direct Profit on all Service Labor</span>
                  ) : (
                    <span>
                      Gross Margin:{' '}
                      {monthlyData.totalSales > 0
                        ? ((monthlyData.totalProfit / monthlyData.totalSales) * 100).toFixed(1)
                        : 0}
                      %
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                Monthly Expenses
              </span>
              <div className="text-2xl sm:text-3xl font-black text-rose-700 mt-1 font-mono">
                -{formatCurrency(monthlyData.totalExpenses, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                {monthlyData.monthExpenses.length} expense record{monthlyData.monthExpenses.length === 1 ? '' : 's'} in {selectedMonthName}
              </p>
            </div>

            {canViewProfitCost && (
              <div
                className={`p-5 rounded-2xl border shadow-sm ${
                  monthlyData.netProfitAfterExpenses >= 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider block">
                    Net Operating Profit
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      monthlyData.netProfitAfterExpenses >= 0
                        ? 'bg-emerald-200 text-emerald-800'
                        : 'bg-rose-200 text-rose-800'
                    }`}
                  >
                    {monthlyData.netProfitAfterExpenses >= 0 ? 'Surplus' : 'Deficit'}
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black mt-1 font-mono">
                  {monthlyData.netProfitAfterExpenses >= 0 ? '+' : ''}
                  {formatCurrency(monthlyData.netProfitAfterExpenses, settings.currency)}
                </div>
                <p className="text-[11px] opacity-80 mt-1">Combined monthly profit minus expenses</p>
              </div>
            )}
          </div>

          {/* Monthly Category Breakdown Cards */}
          <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Monthly Performance by Category ({selectedMonthName} {selectedYear})
                </h3>
              </div>
              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-xs text-blue-600 font-bold hover:underline cursor-pointer"
                >
                  Reset Filter to All
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              {REPORT_CATEGORIES.filter((c) => c.key !== 'all').map((cat) => {
                const data = monthlyData.categoryTotals[cat.key];
                const isSelected = selectedCategory === cat.key;
                const isService = cat.key === 'custom_service';

                return (
                  <div
                    key={cat.key}
                    onClick={() => setSelectedCategory(cat.key)}
                    className={`p-4 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/50 ring-2 ring-blue-500/20 shadow-xs'
                        : 'border-slate-200 bg-slate-50 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{cat.label}</span>
                      <span className="text-[10px] font-semibold text-slate-500">{data.count} tx</span>
                    </div>

                    <div className="mt-2 font-mono">
                      <div className="text-lg font-black text-slate-900">
                        {formatCurrency(data.sales, settings.currency)}
                      </div>
                      {canViewProfitCost && (
                        <div className={`text-xs font-bold mt-0.5 ${data.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          Profit:{' '}
                          {data.profit < 0
                            ? `-${formatCurrency(Math.abs(data.profit), settings.currency)}`
                            : `+${formatCurrency(data.profit, settings.currency)}`}
                          {isService && ' (100%)'}
                        </div>
                      )}
                    </div>

                    <p className="text-[10px] text-slate-400 mt-2 line-clamp-1">{cat.description}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Monthly Transactions List */}
          <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  Monthly Transactions ({monthlyData.displayedTransactions.length})
                  {selectedCategory !== 'all' && (
                    <span className="ml-1.5 text-blue-700 font-semibold">[{activeCategoryDef.label}]</span>
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  Itemized log for {selectedMonthName} {selectedYear}
                  {selectedCategory !== 'all' ? ` • Filtered by ${activeCategoryDef.label}` : ''}
                </p>
              </div>
              <div className="text-xs font-mono font-bold text-slate-700">
                Turnover:{' '}
                <span className="text-blue-700">{formatCurrency(monthlyData.totalSales, settings.currency)}</span>
              </div>
            </div>

            {monthlyData.displayedTransactions.length === 0 ? (
              <p className="text-xs text-slate-400 py-8 text-center italic">
                No transactions found for {selectedMonthName} {selectedYear}
                {selectedCategory !== 'all' ? ` in category "${activeCategoryDef.label}"` : ''}.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-[550px] overflow-y-auto pr-1 text-xs">
                {monthlyData.displayedTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className={`p-3.5 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      tx.isCreditNote
                        ? 'bg-rose-50/60 border-rose-300 border-l-4 border-l-rose-500'
                        : 'bg-slate-50 border-slate-200 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-bold font-mono ${tx.isCreditNote ? 'text-rose-700' : 'text-blue-900'}`}>
                          {tx.displayId}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${
                            tx.isCreditNote
                              ? 'bg-rose-600 text-white border-rose-700'
                              : tx.categoryKey === 'custom_service'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-slate-200 text-slate-800 border-slate-300'
                          }`}
                        >
                          {tx.categoryLabel}
                        </span>
                        <span className="text-[11px] text-slate-400">{formatDateTime(tx.date)}</span>
                      </div>
                      <div className={`font-semibold mt-1 ${tx.isCreditNote ? 'text-rose-900' : 'text-slate-800'}`}>
                        {tx.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Customer: {tx.customerName} ({tx.customerPhone})
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`font-mono font-black text-sm ${tx.salesAmount < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                        {tx.salesAmount < 0
                          ? `-${formatCurrency(Math.abs(tx.salesAmount), settings.currency)}`
                          : formatCurrency(tx.salesAmount, settings.currency)}
                      </div>
                      {canViewProfitCost && (
                        <div className={`text-[11px] font-bold mt-0.5 font-mono ${tx.profitAmount < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          Profit:{' '}
                          {tx.profitAmount < 0
                            ? `-${formatCurrency(Math.abs(tx.profitAmount), settings.currency)}`
                            : `+${formatCurrency(tx.profitAmount, settings.currency)}`}
                          {tx.categoryKey === 'custom_service' && !tx.isCreditNote && ' (100%)'}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================= */}
      {/* 3. YEARLY REPORT VIEW */}
      {/* ============================================================= */}
      {activeReportTab === 'yearly' && (
        <div className="space-y-6">
          {/* Yearly Annual KPI Cards */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewProfitCost ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
            <div className="bg-gradient-to-br from-blue-900 to-blue-800 text-white p-5 rounded-2xl shadow-md border border-blue-700">
              <span className="text-xs text-blue-200 font-semibold uppercase tracking-wider block">
                {selectedCategory === 'all' ? 'Annual Total Sales Turnover' : `${activeCategoryDef.label} Turnover`}
              </span>
              <div className="text-3xl font-extrabold text-white mt-1 font-mono tracking-tight">
                {formatCurrency(yearlyData.totalSales, settings.currency)}
              </div>
              <p className="text-[11px] text-blue-200 mt-1">
                {yearlyData.displayedTransactions.length} transactions in {selectedYear}
              </p>
            </div>

            {canViewProfitCost && (
              <div className="bg-gradient-to-br from-emerald-800 to-emerald-950 text-white p-5 rounded-2xl shadow-md border border-emerald-700">
                <span className="text-xs text-emerald-200 font-semibold uppercase tracking-wider block">
                  {selectedCategory === 'all' ? 'Annual Real Gross Profit' : `${activeCategoryDef.label} Profit`}
                </span>
                <div className="text-3xl font-extrabold text-white mt-1 font-mono tracking-tight">
                  {yearlyData.totalProfit < 0
                    ? `-${formatCurrency(Math.abs(yearlyData.totalProfit), settings.currency)}`
                    : `+${formatCurrency(yearlyData.totalProfit, settings.currency)}`}
                </div>
                <p className="text-[11px] text-emerald-200 mt-1">
                  {selectedCategory === 'custom_service'
                    ? '✓ 100% Service Profit on all labor'
                    : 'Reflects unified profit across all sales'}
                </p>
              </div>
            )}

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
              <span className="text-xs text-slate-500 font-semibold uppercase tracking-wider block">
                Annual Shop Expenses
              </span>
              <div className="text-2xl sm:text-3xl font-black text-rose-700 mt-1 font-mono">
                -{formatCurrency(yearlyData.totalExpenses, settings.currency)}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">Deducted from operating profit</p>
            </div>

            {canViewProfitCost && (
              <div
                className={`p-5 rounded-2xl border shadow-sm ${
                  yearlyData.netProfitAfterExpenses >= 0
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider block">
                    Annual Net Balance
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      yearlyData.netProfitAfterExpenses >= 0
                        ? 'bg-emerald-200 text-emerald-800'
                        : 'bg-rose-200 text-rose-800'
                    }`}
                  >
                    {yearlyData.netProfitAfterExpenses >= 0 ? 'Surplus' : 'Deficit'}
                  </span>
                </div>
                <div className="text-2xl sm:text-3xl font-black mt-1 font-mono">
                  {yearlyData.netProfitAfterExpenses >= 0 ? '+' : ''}
                  {formatCurrency(yearlyData.netProfitAfterExpenses, settings.currency)}
                </div>
                <p className="text-[11px] opacity-80 mt-1">Annual operating net profit</p>
              </div>
            )}
          </div>

          {/* Month-by-Month Financial Performance Table */}
          <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-base">
                  Month-by-Month Performance ({selectedYear})
                  {selectedCategory !== 'all' && (
                    <span className="ml-2 text-blue-700 font-semibold text-sm">[{activeCategoryDef.label}]</span>
                  )}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedCategory === 'all'
                    ? 'Review monthly turnover, operating expenses, and combined net profit'
                    : `Turnover and profit metrics filtered strictly for "${activeCategoryDef.label}"`}
                </p>
              </div>

              {selectedCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className="text-xs text-blue-600 font-bold hover:underline cursor-pointer"
                >
                  Show All Categories
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold uppercase text-[11px] border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-3">Month</th>
                    <th className="px-4 py-3 text-right">Turnover</th>
                    {canViewProfitCost && <th className="px-4 py-3 text-right">Gross Profit</th>}
                    {selectedCategory === 'all' && (
                      <th className="px-4 py-3 text-right">Expenses</th>
                    )}
                    {canViewProfitCost && <th className="px-4 py-3 text-right">Net Margin</th>}
                    <th className="px-4 py-3">Ratio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {yearlyData.monthRows.map((m) => {
                    const percentOfMax = (m.turnover / yearlyData.maxMonthTurnover) * 100;

                    return (
                      <tr key={m.monthNumber} className="hover:bg-slate-50/60 font-sans">
                        <td className="px-4 py-3.5 font-bold text-slate-900">{m.monthName}</td>

                        <td className="px-4 py-3.5 font-mono font-bold text-blue-900 text-right">
                          {formatCurrency(m.turnover, settings.currency)}
                        </td>

                        {canViewProfitCost && (
                          <td className={`px-4 py-3.5 font-mono font-bold text-right ${m.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {m.profit < 0
                              ? `-${formatCurrency(Math.abs(m.profit), settings.currency)}`
                              : `+${formatCurrency(m.profit, settings.currency)}`}
                            {selectedCategory === 'custom_service' && m.turnover > 0 && (
                              <span className="text-[10px] text-emerald-600 block font-normal">100% Profit</span>
                            )}
                          </td>
                        )}

                        {selectedCategory === 'all' && (
                          <td className="px-4 py-3.5 font-mono text-rose-700 text-right">
                            {m.expenses > 0 ? `-${formatCurrency(m.expenses, settings.currency)}` : '-'}
                          </td>
                        )}

                        {canViewProfitCost && (
                          <td
                            className={`px-4 py-3.5 font-mono font-bold text-right ${
                              m.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {m.netProfit >= 0 ? '+' : ''}
                            {formatCurrency(m.netProfit, settings.currency)}
                          </td>
                        )}

                        <td className="px-4 py-3.5 w-36">
                          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 rounded-full"
                              style={{ width: `${percentOfMax}%` }}
                            ></div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
        </>
      )}
      </>
      )}
    </div>
  );
};
