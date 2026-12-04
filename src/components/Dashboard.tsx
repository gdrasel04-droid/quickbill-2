import React, { useState, useMemo, useEffect } from 'react';
import {
  TrendingUp,
  DollarSign,
  Package,
  Layers,
  Calendar,
  AlertTriangle,
  ArrowUpRight,
  ShoppingCart,
  FileText,
  Clock,
  Sparkles,
  Smartphone,
  ChevronRight,
  Filter,
  Download,
  Upload,
  Database,
  ShieldCheck,
  CheckCircle2,
  HardDrive,
  X,
  Send,
  Coins,
  Repeat,
  Wrench,
  BookOpen,
  Receipt,
  ArrowDownRight,
  RotateCw,
  MessageSquare,
  Scale,
  BarChart2,
  BarChart3,
  Users,
} from 'lucide-react';
import { AnalyticsCharts } from './AnalyticsCharts';
import {
  AppTab,
  BalanceTransferPools,
  BalanceTransferRecord,
  ConsignmentItem,
  InventoryItem,
  Invoice,
  ShopExpense,
  ShopSettings,
  CustomerDueRecord,
  PurchaseRecord,
  CreditDebitNote,
} from '../types';
import { Language, getTranslation } from '../utils/i18n';
import { formatCurrency, formatDateTime } from '../utils/helpers';
import { downloadBackupFile } from '../utils/backup';
import {
  calculateInvoiceProfit,
  calculateBalanceTransferCost,
  calculateBalanceTransferProfit,
  calculateInvoiceFinancials,
  calculateTransferFinancials,
  extractLocalDateString,
  getInvoiceAccountingDate,
  isDateInPeriod,
  isConsignmentInventoryItem,
  isConsignmentSaleItem,
  getConsignmentTotals,
  getUninvoicedConsignmentProfit,
} from '../utils/calculations';
import { rsAlert } from './RSDialog';

// Helper to format Date into local YYYY-MM-DD string
const getLocalIsoDate = (d: Date = new Date()): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

interface DashboardProps {
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
  balanceTransfers?: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  expenses?: ShopExpense[];
  customerDues?: CustomerDueRecord[];
  purchases?: PurchaseRecord[];
  consignments?: ConsignmentItem[];
  creditDebitNotes?: CreditDebitNote[];
  language?: Language;
  onNavigate: (tab: AppTab) => void;
  onViewInvoice: (invoice: Invoice) => void;
  onNewSale?: () => void;
  onRestockItem: (item: InventoryItem) => void;
  onOpenAddStock: () => void;
  onOpenBackupRestore?: () => void;
  onRefreshApp?: () => void;
  canViewProfitCost?: boolean;
  canManageBackup?: boolean;
}

export const Dashboard: React.FC<DashboardProps> = ({
  inventory,
  invoices,
  settings,
  balanceTransfers = [],
  balancePools,
  expenses = [],
  customerDues = [],
  purchases = [],
  consignments = [],
  creditDebitNotes = [],
  language = 'en',
  onNavigate,
  onViewInvoice,
  onRestockItem,
  onOpenAddStock,
  onOpenBackupRestore,
  onRefreshApp,
  canViewProfitCost = true,
  canManageBackup = true,
}) => {
  const handleRefresh = () => {
    if (onRefreshApp) {
      onRefreshApp();
    } else {
      window.location.reload();
    }
  };
  // Export notice state
  const [quickExportNotice, setQuickExportNotice] = useState<{
    fileName: string;
    fileSizeKB: number;
  } | null>(null);

  // Live system date tracker (reflects device's local clock in real-time)
  const [currentSystemDate, setCurrentSystemDate] = useState<Date>(() => new Date());

  // Derive today's local ISO date (e.g. '2026-09-10')
  const todayIso = useMemo(() => getLocalIsoDate(currentSystemDate), [currentSystemDate]);
  const currentMonth = useMemo(() => (currentSystemDate.getMonth() + 1).toString(), [currentSystemDate]);
  const currentYear = useMemo(() => currentSystemDate.getFullYear().toString(), [currentSystemDate]);

  // Filter mode: Defaults to 'date' (Today) so current day sales are displayed instantly on app launch
  const [filterMode, setFilterMode] = useState<'date' | 'month' | 'year' | 'all'>('date');
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalIsoDate(new Date()));
  const [selectedMonth, setSelectedMonth] = useState<string>(() => (new Date().getMonth() + 1).toString());
  const [selectedYear, setSelectedYear] = useState<string>(() => new Date().getFullYear().toString());

  // Recent activity switcher
  const [recentTab, setRecentTab] = useState<'invoices' | 'transfers'>('invoices');

  // Stylish visual charts display toggle on Dashboard
  const [showVisualCharts, setShowVisualCharts] = useState<boolean>(true);

  // Automatically detects when a new day starts (midnight transition or device wake-up)
  useEffect(() => {
    const handleDateRoll = () => {
      const now = new Date();
      const freshTodayIso = getLocalIsoDate(now);

      setCurrentSystemDate((prevDate) => {
        const prevIso = getLocalIsoDate(prevDate);
        if (freshTodayIso !== prevIso) {
          // Date has rolled over to a new day!
          // If the user was viewing Today, automatically update the filter to the new day
          setSelectedDate((curSelected) => (curSelected === prevIso ? freshTodayIso : curSelected));
          setSelectedMonth((curMonth) =>
            curMonth === (prevDate.getMonth() + 1).toString() ? (now.getMonth() + 1).toString() : curMonth
          );
          setSelectedYear((curYear) =>
            curYear === prevDate.getFullYear().toString() ? now.getFullYear().toString() : curYear
          );
          return now;
        }
        return prevDate;
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleDateRoll();
      }
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleDateRoll);
    // Periodic check every 30 seconds
    const interval = setInterval(handleDateRoll, 30000);

    return () => {
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleDateRoll);
      clearInterval(interval);
    };
  }, []);

  const months = [
    { value: 'all', label: 'All Months' },
    { value: '1', label: 'January' },
    { value: '2', label: 'February' },
    { value: '3', label: 'March' },
    { value: '4', label: 'April' },
    { value: '5', label: 'May' },
    { value: '6', label: 'June' },
    { value: '7', label: 'July' },
    { value: '8', label: 'August' },
    { value: '9', label: 'September' },
    { value: '10', label: 'October' },
    { value: '11', label: 'November' },
    { value: '12', label: 'December' },
  ];

  // Available years from invoice data & current year
  const availableYears = useMemo(() => {
    const years = new Set<string>();
    years.add(currentYear);
    years.add((parseInt(currentYear, 10) - 1).toString());
    invoices.forEach((inv) => {
      try {
        const y = extractLocalDateString(getInvoiceAccountingDate(inv)).slice(0, 4);
        if (y && /^\d{4}$/.test(y)) years.add(y);
      } catch {
        // ignore
      }
    });
    return ['all', ...Array.from(years).sort().reverse()];
  }, [invoices, currentYear]);

  // Filter active invoices based on selected filter mode (excluding cancelled/returned/fully refunded)
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') return false;
      if (inv.invoiceStatus === 'Refunded') {
        const fin = calculateInvoiceFinancials(inv);
        if (fin.totalSale <= 0 && fin.grossProfit <= 0) return false;
      }
      return isDateInPeriod(getInvoiceAccountingDate(inv), filterMode, selectedDate, selectedMonth, selectedYear);
    });
  }, [invoices, filterMode, selectedDate, selectedMonth, selectedYear]);

  // Filter balance transfers (bKash, BD Recharge, Local Recharge) based on period
  const filteredTransfers = useMemo(() => {
    return (balanceTransfers || []).filter((t) => {
      if (t.status === 'Returned' || t.status === 'Cancelled') return false;
      return isDateInPeriod(t.date, filterMode, selectedDate, selectedMonth, selectedYear);
    });
  }, [balanceTransfers, filterMode, selectedDate, selectedMonth, selectedYear]);

  // Filter manual / un-invoiced consignment sales for the selected period (zero duplicate counting with invoices)
  const filteredManualConsignments = useMemo(() => {
    return (consignments || [])
      .map((c) => ({
        item: c,
        manualProfit: getUninvoicedConsignmentProfit(c, invoices),
      }))
      .filter(({ item, manualProfit }) => {
        if (manualProfit <= 0) return false;
        const saleDate = item.soldDate || item.updatedAt || item.date;
        return isDateInPeriod(saleDate, filterMode, selectedDate, selectedMonth, selectedYear);
      });
  }, [consignments, invoices, filterMode, selectedDate, selectedMonth, selectedYear]);

  // Filter active Credit Notes (noteType === 'credit' & status !== 'cancelled') for the selected period
  const filteredCreditNotes = useMemo(() => {
    return (creditDebitNotes || []).filter((note) => {
      if (note.noteType !== 'credit' || note.status === 'cancelled') return false;
      return isDateInPeriod(note.date || note.createdAt, filterMode, selectedDate, selectedMonth, selectedYear);
    });
  }, [creditDebitNotes, filterMode, selectedDate, selectedMonth, selectedYear]);

  // Total Sales & Profit calculated dynamically from filtered invoices, balance transfers, and un-invoiced consignments
  const {
    totalSales,
    totalCost,
    totalProfit,
    invoiceSales,
    invoiceCost,
    invoiceProfit,
    transferSales,
    transferCost,
    transferProfit,
    bkashSales,
    bkashCost,
    bkashProfit,
    bdRechargeSales,
    bdRechargeCost,
    bdRechargeProfit,
    localRechargeSales,
    localRechargeCost,
    localRechargeProfit,
    totalOrders,
    averageOrderValue,
    creditNotesTotal,
    creditNotesBase,
    creditNotesCount,
    totalCardFees,
  } = useMemo(() => {
    let invSales = 0;
    let invCost = 0;
    let invProfit = 0;
    let invCardFees = 0;

    filteredInvoices.forEach((inv) => {
      const f = calculateInvoiceFinancials(inv);
      invSales += f.realizedSale;
      invCost += f.realizedCost;
      invProfit += f.realizedProfit;
      invCardFees += f.cardFeeAmount;
    });

    // Deduct active Credit Notes from Daily / Period POS Sales (-total) & Profit (-ex-VAT taxable base)
    let creditTotal = 0;
    let creditBase = 0;
    filteredCreditNotes.forEach((note) => {
      const total = Math.max(0, Number(note.totalAmount) || 0);
      const vat = Math.max(0, Number(note.vatAmount) || 0);
      const base = Math.max(
        0,
        typeof note.taxableAmount === 'number' && !isNaN(note.taxableAmount)
          ? note.taxableAmount
          : +(total - vat).toFixed(3)
      );
      creditTotal += total;
      creditBase += base;
    });
    creditTotal = +creditTotal.toFixed(3);
    creditBase = +creditBase.toFixed(3);

    // Un-invoiced consignment sales: add ONLY consignment profit to Total Sale and Total Profit (Cost = 0)
    let manualCsgProfit = 0;
    filteredManualConsignments.forEach(({ manualProfit }) => {
      manualCsgProfit += manualProfit;
    });

    let trSales = 0;
    let trCost = 0;
    let trProfit = 0;
    let bSales = 0;
    let bCost = 0;
    let bProfit = 0;
    let bdSales = 0;
    let bdCost = 0;
    let bdProfit = 0;
    let locSales = 0;
    let locCost = 0;
    let locProfit = 0;

    filteredTransfers.forEach((t) => {
      const f = calculateTransferFinancials(t);
      trSales += f.realizedSale;
      trCost += f.realizedCost;
      trProfit += f.realizedProfit;

      if (t.type === 'bkash') {
        bSales += f.realizedSale;
        bCost += f.realizedCost;
        bProfit += f.realizedProfit;
      } else if (t.type === 'bd_recharge') {
        bdSales += f.realizedSale;
        bdCost += f.realizedCost;
        bdProfit += f.realizedProfit;
      } else if (t.type === 'local_recharge') {
        locSales += f.realizedSale;
        locCost += f.realizedCost;
        locProfit += f.realizedProfit;
      }
    });

    const netInvSales = +(invSales + manualCsgProfit - creditTotal).toFixed(3);
    const netInvProfit = +(invProfit + manualCsgProfit - creditBase).toFixed(3);

    // 1. Total Sale: POS item sales (after Credit Notes), custom services, and transfers
    const combinedSales = +(netInvSales + trSales).toFixed(3);
    // 2. Total Cost: POS item purchase costs (excluding consignment supplier cost) and transfer costs
    const combinedCost = +(invCost + trCost).toFixed(3);
    // 3. Gross Profit: Sales minus Costs (after Credit Note base deduction)
    const combinedProfit = +(netInvProfit + trProfit).toFixed(3);
    const combinedCount = filteredInvoices.length + filteredManualConsignments.length + filteredTransfers.length;

    return {
      totalSales: combinedSales,
      totalCost: combinedCost,
      totalProfit: combinedProfit,
      invoiceSales: netInvSales,
      invoiceCost: +invCost.toFixed(3),
      invoiceProfit: netInvProfit,
      transferSales: +trSales.toFixed(3),
      transferCost: +trCost.toFixed(3),
      transferProfit: +trProfit.toFixed(3),
      bkashSales: +bSales.toFixed(3),
      bkashCost: +bCost.toFixed(3),
      bkashProfit: +bProfit.toFixed(3),
      bdRechargeSales: +bdSales.toFixed(3),
      bdRechargeCost: +bdCost.toFixed(3),
      bdRechargeProfit: +bdProfit.toFixed(3),
      localRechargeSales: +locSales.toFixed(3),
      localRechargeCost: +locCost.toFixed(3),
      localRechargeProfit: +locProfit.toFixed(3),
      totalOrders: combinedCount,
      averageOrderValue: combinedCount > 0 ? +(combinedSales / combinedCount).toFixed(3) : 0,
      creditNotesTotal: creditTotal,
      creditNotesBase: creditBase,
      creditNotesCount: filteredCreditNotes.length,
      totalCardFees: +invCardFees.toFixed(3),
    };
  }, [filteredInvoices, filteredManualConsignments, filteredTransfers, filteredCreditNotes]);

  // Shop expenses for the filtered period
  const filteredExpenses = useMemo(() => {
    return (expenses || []).filter((e) => {
      return isDateInPeriod(e.date, filterMode, selectedDate, selectedMonth, selectedYear);
    });
  }, [expenses, filterMode, selectedDate, selectedMonth, selectedYear]);

  const totalPeriodExpenses = useMemo(() => {
    return +filteredExpenses.reduce((sum, e) => sum + (e.amount || 0), 0).toFixed(3);
  }, [filteredExpenses]);

  // Real active customer unpaid dues aggregated across POS invoices, Balance Transfers, and manual Due Book entries
  const totalCustomerUnpaidDue = useMemo(() => {
    const manualDue = (customerDues || [])
      .filter((d) => d.status !== 'Cleared' && (Number(d.dueAmount) || 0) > 0.001)
      .reduce((sum, d) => sum + (Number(d.dueAmount) || 0), 0);

    const invoiceDue = (invoices || [])
      .filter(
        (inv) =>
          inv.invoiceStatus !== 'Cancelled' &&
          inv.invoiceStatus !== 'Returned' &&
          inv.invoiceStatus !== 'Refunded'
      )
      .reduce((sum, inv) => {
        const paid =
          inv.paymentStatus === 'Due'
            ? 0
            : inv.paidAmount ?? (inv.paymentStatus === 'Paid' ? inv.total : 0);
        const due = Math.max(0, +(inv.total - paid).toFixed(3));
        return due > 0.001 ? sum + due : sum;
      }, 0);

    const transferDue = (balanceTransfers || [])
      .filter((tr) => tr.status !== 'Returned' && tr.status !== 'Cancelled')
      .reduce((sum, tr) => {
        const charge =
          typeof tr.amountBhd === 'number' && !isNaN(tr.amountBhd)
            ? tr.amountBhd
            : tr.customerChargeBhd ?? tr.sendAmountBhd ?? 0;
        const paid =
          tr.paymentStatus === 'Due'
            ? 0
            : tr.paidAmount ?? (tr.paymentStatus === 'Paid' ? charge : 0);
        const due = Math.max(0, +(charge - paid).toFixed(3));
        return due > 0.001 ? sum + due : sum;
      }, 0);

    return +(manualDue + invoiceDue + transferDue).toFixed(3);
  }, [customerDues, invoices, balanceTransfers]);

  // Real active supplier unpaid purchase dues + pending consignment payouts
  const totalSupplierUnpaidDue = useMemo(() => {
    const purchaseDue = (purchases || [])
      .filter((p) => p.paymentStatus !== 'Paid')
      .reduce((sum, p) => sum + (Number(p.dueAmount) || 0), 0);
    const consignmentDue = (consignments || []).reduce(
      (sum, c) => sum + getConsignmentTotals(c).pendingPayable,
      0
    );
    return +(purchaseDue + consignmentDue).toFixed(3);
  }, [purchases, consignments]);

  // Dynamic period financial metrics (Pure Real Net: Gross Profit minus Period Operating Expenses)
  const financialMetrics = useMemo(() => {
    const grossProfit = totalProfit;
    const currentExp = totalPeriodExpenses;
    const periodNet = +(grossProfit - currentExp).toFixed(3);

    return {
      grossProfit,
      expenses: currentExp,
      dayNet: periodNet,
      priorDeficit: 0,
      clearedFromPrior: 0,
      carriedDeficit: 0,
      rollingBalance: periodNet,
      isNegative: periodNet < 0,
      hasPriorDeficit: false,
    };
  }, [totalProfit, totalPeriodExpenses]);

  // Total Stock metrics from inventory (excludes consignment goods from shop purchase investment value)
  const { totalStockUnits, totalStockValue, lowStockItems, totalModels } = useMemo(() => {
    let units = 0;
    let value = 0;
    const low: InventoryItem[] = [];

    inventory.forEach((item) => {
      units += item.stockQuantity;
      if (!isConsignmentInventoryItem(item)) {
        value += item.stockQuantity * item.buyPrice;
      }
      if (item.stockQuantity <= 3) {
        low.push(item);
      }
    });

    return {
      totalStockUnits: units,
      totalStockValue: value,
      lowStockItems: low,
      totalModels: inventory.length,
    };
  }, [inventory]);

  // Category breakdown for filtered period (incorporating balance transfers & consignment profit-only rule)
  const categorySales = useMemo(() => {
    const map: Record<string, { count: number; total: number }> = {};
    filteredInvoices.forEach((inv) => {
      const fin = calculateInvoiceFinancials(inv);
      inv.items.forEach((item) => {
        const cat = item.category || 'Other';
        if (!map[cat]) map[cat] = { count: 0, total: 0 };
        map[cat].count += item.quantity;
        if (isConsignmentSaleItem(item)) {
          const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
          const itemProfit =
            typeof item.profit === 'number' && !isNaN(item.profit)
              ? Math.max(0, item.profit)
              : Math.max(0, (item.lineTotal || item.sellPrice * qty) - (item.buyPrice || 0) * qty);
          map[cat].total += +(itemProfit * fin.paymentRatio).toFixed(3);
        } else {
          map[cat].total += +(item.lineTotal * fin.paymentRatio).toFixed(3);
        }
      });
    });

    filteredManualConsignments.forEach(({ item, manualProfit }) => {
      const cat = item.category || 'Other';
      if (!map[cat]) map[cat] = { count: 0, total: 0 };
      map[cat].count += 1;
      map[cat].total += manualProfit;
    });

    if (bkashSales > 0) {
      map['bKash Transfer'] = {
        count: filteredTransfers.filter((t) => t.type === 'bkash').length,
        total: bkashSales,
      };
    }
    if (bdRechargeSales > 0) {
      map['BD Mobile Recharge'] = {
        count: filteredTransfers.filter((t) => t.type === 'bd_recharge').length,
        total: bdRechargeSales,
      };
    }
    if (localRechargeSales > 0) {
      map['Local Mobile Recharge'] = {
        count: filteredTransfers.filter((t) => t.type === 'local_recharge').length,
        total: localRechargeSales,
      };
    }

    return Object.entries(map).sort((a, b) => b[1].total - a[1].total);
  }, [filteredInvoices, filteredManualConsignments, filteredTransfers, bkashSales, bdRechargeSales, localRechargeSales]);

  // Preset filter helper
  const setQuickDate = (dateStr: string) => {
    setFilterMode('date');
    setSelectedDate(dateStr);
  };

  const setQuickMonth = (month: string, year: string) => {
    setFilterMode('month');
    setSelectedMonth(month);
    setSelectedYear(year);
  };

  const setQuickYear = (year: string) => {
    setFilterMode('year');
    setSelectedYear(year);
  };

  const setQuickAll = () => {
    setFilterMode('all');
  };

  const getFilterLabel = () => {
    if (filterMode === 'date') {
      const isToday = selectedDate === todayIso;
      const d = new Date(`${selectedDate}T00:00:00`);
      const formatted = isNaN(d.getTime())
        ? selectedDate
        : d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
      return isToday ? `Today (${formatted})` : `Date: ${formatted}`;
    }
    if (filterMode === 'year') {
      return selectedYear === 'all' ? 'All Years' : `Year ${selectedYear}`;
    }
    if (filterMode === 'all') {
      return 'All Time History';
    }
    const m = months.find((x) => x.value === selectedMonth)?.label || 'All';
    const y = selectedYear === 'all' ? 'All Years' : selectedYear;
    if (selectedMonth === 'all' && selectedYear === 'all') return 'All Time';
    if (selectedMonth === 'all') return `Full Year ${selectedYear}`;
    return `${m} ${y}`;
  };

  // Dynamic button labels calculated from live system date
  const todayButtonLabel = useMemo(() => {
    const formatted = currentSystemDate.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
    return `Today (${formatted})`;
  }, [currentSystemDate]);

  const thisMonthButtonLabel = useMemo(() => {
    const formatted = currentSystemDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
    return `This Month (${formatted})`;
  }, [currentSystemDate]);

  const prevMonthInfo = useMemo(() => {
    const d = new Date(currentSystemDate);
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return {
      month: (d.getMonth() + 1).toString(),
      year: d.getFullYear().toString(),
      label: d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
    };
  }, [currentSystemDate]);

  const fullYearButtonLabel = useMemo(() => {
    return `Full Year ${currentYear}`;
  }, [currentYear]);

  const handleQuickExport = () => {
    try {
      const { fileName, fileSizeKB } = downloadBackupFile(inventory, invoices, settings);
      setQuickExportNotice({ fileName, fileSizeKB });
      setTimeout(() => {
        setQuickExportNotice(null);
      }, 7000);
    } catch (err: any) {
      void rsAlert(`Export failed: ${err?.message || 'Unknown error'}`, 'Export Error');
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Official Shop Header Banner */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-blue-950 text-white rounded-2xl p-4 sm:p-5 shadow-sm border border-blue-900/60 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <img
            src={settings.logoUrl || '/quick-bill-logo.png'}
            alt={`${settings.shopName || 'Shop'} Official Logo`}
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-amber-400 shadow-lg bg-white shrink-0"
            referrerPolicy="no-referrer"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-black text-white tracking-tight">
                {settings.shopName}
              </h1>
              <span className="text-[10px] bg-amber-400/20 text-amber-300 font-extrabold px-2 py-0.5 rounded-full border border-amber-400/30">
                CR: {settings.crNumber || '94103-1'}
              </span>
            </div>
            <p className="text-xs text-blue-200 mt-1 max-w-2xl leading-relaxed">
              {settings.address}
            </p>
            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-slate-300 font-medium">
              <span className="text-amber-300 font-bold">📞 {settings.phone}</span>
              <span>•</span>
              <span className="text-slate-300">✉️ {settings.email}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto justify-end">
          <button
            onClick={() => onNavigate('consignment')}
            className="px-3.5 py-1.5 rounded-xl bg-purple-900/80 hover:bg-purple-800 text-purple-100 hover:text-white text-xs font-semibold flex items-center gap-1.5 border border-purple-600/50 shadow-xs cursor-pointer transition-colors"
            title="Consignment Party Stock & Return"
          >
            <span>🤝 {language === 'bn' ? 'কনসাইনমেন্ট ও আমানত খাতা' : 'Consignment & Stock on Return'}</span>
          </button>
          <button
            onClick={() => onNavigate('settings')}
            className="px-3.5 py-1.5 rounded-xl bg-blue-800/80 hover:bg-blue-700 text-blue-100 hover:text-white text-xs font-semibold flex items-center gap-1.5 border border-blue-600/50 shadow-xs cursor-pointer transition-colors"
            title="Edit shop logo, warranty terms and shop details"
          >
            <span>⚙️ Settings &amp; Branding</span>
          </button>
          <div className="px-3 py-1.5 rounded-xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-300 text-xs font-semibold flex items-center gap-2 shadow-inner">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Cross-Device Cloud Synced</span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          TOP ACTION COMMAND STRIP (Placed at top for instant 1-tap operation)
          ========================================================================= */}
      <div className="bg-slate-900/95 backdrop-blur-md text-white p-3.5 sm:p-4 rounded-2xl border border-slate-800 shadow-md">
        <div className="flex items-center justify-between mb-3 px-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
              {language === 'bn' ? 'কুইক অ্যাকশন হাব (Quick Operations)' : 'Quick Action Command Hub'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowVisualCharts((prev) => !prev)}
            className="px-2.5 py-1 rounded-lg bg-blue-600/30 hover:bg-blue-600/50 text-blue-300 hover:text-white border border-blue-500/40 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-xs"
          >
            <BarChart2 className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {showVisualCharts
                ? language === 'bn' ? 'চার্ট হাইড করুন' : 'Hide Charts'
                : language === 'bn' ? '📊 চার্ট ড্যাশবোর্ড দেখুন' : '📊 View Visual Charts'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12 gap-2 text-left">
          {/* 1. POS Sale */}
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="p-2.5 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 hover:from-blue-500 hover:to-indigo-600 text-white shadow-md shadow-blue-700/25 border border-blue-400/40 transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-white/20 text-white group-hover:scale-110 transition-transform">
                <ShoppingCart className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-white/25 text-white">POS</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'পণ্য বিক্রয়' : 'Sales (POS)'}</div>
            <div className="text-[10px] text-blue-200 truncate">{language === 'bn' ? 'ক্যাশিয়ার বিল' : 'New Checkout'}</div>
          </button>

          {/* 2. Add Stock */}
          <button
            type="button"
            onClick={onOpenAddStock}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 group-hover:scale-110 transition-transform">
                <Package className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300">+Stock</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? '+ স্টক যোগ' : '+ Add Stock'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'নতুন পণ্য ও IMEI' : 'Items & IMEI'}</div>
          </button>

          {/* 3. Purchases & Suppliers */}
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-purple-500/20 text-purple-400 group-hover:scale-110 transition-transform">
                <Layers className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-purple-500/20 text-purple-300">Buy</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'ক্রয় হিসাব' : 'Purchases'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'সাপ্লায়ার বিল' : 'Supplier Bills'}</div>
          </button>

          {/* 3.1 Parties & Customers */}
          <button
            type="button"
            onClick={() => onNavigate('parties')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-cyan-500/30 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-400 group-hover:scale-110 transition-transform">
                <Users className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300">CRM</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'কাস্টমার ও পার্টি' : 'Parties & Cust'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'আলাদা খাতা' : 'Directory'}</div>
          </button>

          {/* 4. Warranty Lookup */}
          <button
            type="button"
            onClick={() => onNavigate('warranty')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-400 group-hover:scale-110 transition-transform">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-cyan-500/20 text-cyan-300">Check</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'ওয়ারেন্টি চেক' : 'Warranty'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'IMEI ও মেমো' : 'Days & Status'}</div>
          </button>

          {/* 5. Repairs & Servicing */}
          <button
            type="button"
            onClick={() => onNavigate('repairs')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400 group-hover:scale-110 transition-transform">
                <Wrench className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300">Repair</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'সার্ভিসিং' : 'Repairs'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'টোকেন ও ডেলিভারি' : 'Job Tokens'}</div>
          </button>

          {/* 6. Customer Due Book */}
          <button
            type="button"
            onClick={() => onNavigate('duebook')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-rose-500/20 text-rose-400 group-hover:scale-110 transition-transform">
                <BookOpen className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-rose-500/20 text-rose-300">Due</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'বাকির খাতা' : 'Due Book'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'গ্রাহক বকেয়া' : 'Credit Ledger'}</div>
          </button>

          {/* 7. New & Used Phone Buy (IMEI) */}
          <button
            type="button"
            onClick={() => onNavigate('tradein')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 group-hover:scale-110 transition-transform">
                <Smartphone className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300">IMEI</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'নতুন ও পুরাতন ফোন' : 'New & Used Phone'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'IMEI ও ক্রয় খাতা' : 'Buy & Track IMEI'}</div>
          </button>

          {/* 8. Cash Register / Z-Report */}
          <button
            type="button"
            onClick={() => onNavigate('cashregister')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-teal-500/20 text-teal-400 group-hover:scale-110 transition-transform">
                <Coins className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-teal-500/20 text-teal-300">Cash</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'ক্যাশ রেজিস্টার' : 'Cash Drawer'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'দিন সমাপনী Z-বিল' : 'Daily Z-Report'}</div>
          </button>

          {/* 9. Messaging Hub */}
          <button
            type="button"
            onClick={() => onNavigate('messaging')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400 group-hover:scale-110 transition-transform">
                <MessageSquare className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300">WA</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'গ্রাহক মেসেজিং' : 'Messaging'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'হোয়াটসঅ্যাপ নোটিস' : 'WhatsApp Hub'}</div>
          </button>

          {/* 10. Invoices List */}
          <button
            type="button"
            onClick={() => onNavigate('invoices')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-slate-600/30 text-slate-300 group-hover:scale-110 transition-transform">
                <FileText className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-slate-700 text-slate-300">List</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'ইনভয়েস' : 'Invoices'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'সব রসিদ খাতা' : 'Receipts'}</div>
          </button>

          {/* 11. VAT Audit (NBR) */}
          <button
            type="button"
            onClick={() => onNavigate('vatreport')}
            className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700/90 text-white border border-slate-700 shadow-xs transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-red-500/20 text-red-400 group-hover:scale-110 transition-transform">
                <Scale className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-red-500/20 text-red-300">NBR</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'ভ্যাট অডিট' : 'VAT Audit'}</div>
            <div className="text-[10px] text-slate-400 truncate">{language === 'bn' ? 'NBR রিটার্ন হিসাব' : 'Bahrain NBR'}</div>
          </button>

          {/* 12. Reports & Analytics */}
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="p-2.5 rounded-xl bg-gradient-to-br from-indigo-700 to-purple-800 hover:from-indigo-600 hover:to-purple-700 text-white shadow-md shadow-indigo-800/25 border border-indigo-400/40 transition-all cursor-pointer group active:scale-95"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="p-1.5 rounded-lg bg-white/20 text-white group-hover:scale-110 transition-transform">
                <BarChart3 className="w-3.5 h-3.5" />
              </div>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full bg-white/25 text-white">Chart</span>
            </div>
            <div className="text-xs font-bold leading-tight truncate">{language === 'bn' ? 'রিপোর্ট ও চার্ট' : 'Reports'}</div>
            <div className="text-[10px] text-indigo-200 truncate">{language === 'bn' ? 'গ্রাফিক্যাল গ্রোথ' : 'Analytics'}</div>
          </button>
        </div>
      </div>

      {/* Top Filter Bar - Robust Date, Month, and Year Filter System */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-blue-950">
              <div className="p-2 rounded-xl bg-blue-50 text-blue-600 border border-blue-100">
                <Calendar className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                  Business Overview & Metrics
                </h2>
                <p className="text-xs text-slate-500">
                  Showing statistics for:{' '}
                  <span className="font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/60">
                    {getFilterLabel()}
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* Filter Type & Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Filter Mode Selector */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setFilterMode('date')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  filterMode === 'date'
                    ? 'bg-white text-blue-900 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daily (Date)
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('month')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  filterMode === 'month'
                    ? 'bg-white text-blue-900 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Month &amp; Year
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('year')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                  filterMode === 'year'
                    ? 'bg-white text-blue-900 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Full Year
              </button>
            </div>

            {/* Dynamic Inputs Based on Selected Filter Mode */}
            {filterMode === 'date' && (
              <div className="flex items-center gap-2 bg-blue-50/70 p-1.5 px-3 rounded-xl border border-blue-200 text-xs">
                <span className="font-semibold text-blue-900">Select Day:</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-white text-slate-800 text-xs font-semibold rounded-lg px-2.5 py-1 border border-blue-200 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                />
                {selectedDate !== todayIso && (
                  <button
                    type="button"
                    onClick={() => setQuickDate(todayIso)}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer ml-1"
                  >
                    Go to Today
                  </button>
                )}
              </div>
            )}

            {filterMode === 'month' && (
              <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-xl border border-slate-200 text-xs">
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-white text-slate-800 text-xs font-semibold rounded-lg px-2.5 py-1.5 border border-slate-200 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {months.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="bg-white text-slate-800 text-xs font-semibold rounded-lg px-2.5 py-1.5 border border-slate-200 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y === 'all' ? 'All Years' : y}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {filterMode === 'year' && (
              <div className="flex items-center gap-2 bg-slate-50 p-1 px-2.5 rounded-xl border border-slate-200 text-xs">
                <span className="font-semibold text-slate-600">Select Year:</span>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="bg-white text-slate-800 text-xs font-semibold rounded-lg px-2.5 py-1.5 border border-slate-200 shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  {availableYears.filter((y) => y !== 'all').map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Quick Filter Preset Buttons */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-400 text-[11px] font-medium mr-1">Quick Filters:</span>
          
          {/* Dynamic Today Filter */}
          <button
            type="button"
            onClick={() => setQuickDate(todayIso)}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              filterMode === 'date' && selectedDate === todayIso
                ? 'bg-blue-600 text-white shadow-xs font-bold ring-2 ring-blue-400/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
            title="Filter sales by live current system date"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                filterMode === 'date' && selectedDate === todayIso ? 'bg-emerald-300 animate-pulse' : 'bg-slate-400'
              }`}
            />
            <span>{todayButtonLabel}</span>
          </button>

          {/* Dynamic This Month Filter */}
          <button
            type="button"
            onClick={() => setQuickMonth(currentMonth, currentYear)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              filterMode === 'month' && selectedMonth === currentMonth && selectedYear === currentYear
                ? 'bg-blue-600 text-white shadow-xs font-bold ring-2 ring-blue-400/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {thisMonthButtonLabel}
          </button>

          {/* Dynamic Last Month Filter */}
          <button
            type="button"
            onClick={() => setQuickMonth(prevMonthInfo.month, prevMonthInfo.year)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              filterMode === 'month' && selectedMonth === prevMonthInfo.month && selectedYear === prevMonthInfo.year
                ? 'bg-blue-600 text-white shadow-xs font-bold ring-2 ring-blue-400/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {prevMonthInfo.label}
          </button>

          {/* Dynamic Full Year Filter */}
          <button
            type="button"
            onClick={() => setQuickYear(currentYear)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              filterMode === 'year' && selectedYear === currentYear
                ? 'bg-blue-600 text-white shadow-xs font-bold ring-2 ring-blue-400/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {fullYearButtonLabel}
          </button>

          {/* All Time Filter */}
          <button
            type="button"
            onClick={setQuickAll}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              filterMode === 'all'
                ? 'bg-blue-600 text-white shadow-xs font-bold ring-2 ring-blue-400/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            All Time
          </button>

          {/* Safe Application Refresh Button */}
          <button
            type="button"
            onClick={handleRefresh}
            className="sm:ml-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-900 border border-blue-200 transition-all cursor-pointer shadow-xs active:scale-95"
            title="Safely refresh application and reload all records without losing data"
          >
            <RotateCw className="w-3.5 h-3.5 text-blue-600" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Prominent 4-Card Summary Grid (Platform Dashboard Style with 3 Sub-Metrics) */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewProfitCost ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
        {/* CARD 1: Total Sale */}
        <div className="bg-gradient-to-br from-blue-900 via-blue-950 to-indigo-950 text-white rounded-2xl p-4 sm:p-5 shadow-md shadow-blue-950/30 border border-blue-700/80 relative overflow-hidden flex flex-col justify-between">
          <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 w-28 h-28 bg-blue-400/10 rounded-full blur-2xl pointer-events-none" />
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-blue-600/50 rounded-xl border border-blue-400/40 text-blue-200">
                  <DollarSign className="w-5 h-5 text-cyan-300" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-blue-200 uppercase tracking-wider">
                    {language === 'bn' ? '১. সর্বমোট বিক্রয়' : '1. Total Turnover'}
                  </p>
                  <span className="text-[10px] text-blue-300">
                    {totalOrders} {language === 'bn' ? 'টি লেনদেন' : 'Transactions'}
                  </span>
                </div>
              </div>
                  <div className="text-xl sm:text-2xl font-black text-white font-mono tracking-tight">
                {totalSales < 0
                  ? `-${formatCurrency(Math.abs(totalSales), settings.currency)}`
                  : formatCurrency(totalSales, settings.currency)}
              </div>
            </div>

            {/* 3-Column Sub-Metrics Grid (Matching Screenshot) */}
            <div className="mt-4 pt-3 border-t border-blue-700/60 grid grid-cols-3 gap-1 text-center font-mono">
              <div className="border-r border-blue-700/60 pr-1">
                <div className="text-xs font-bold text-white truncate">
                  {invoiceSales < 0
                    ? `-${formatCurrency(Math.abs(invoiceSales), settings.currency)}`
                    : formatCurrency(invoiceSales, settings.currency)}
                </div>
                <div className="text-[9.5px] text-blue-300 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'POS সেলস' : 'POS Sales'}
                </div>
              </div>
              <div className="border-r border-blue-700/60 px-1">
                <div className="text-xs font-bold text-cyan-300 truncate">
                  {formatCurrency(transferSales, settings.currency)}
                </div>
                <div className="text-[9.5px] text-blue-300 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'রিচার্জ/বিকাশ' : 'Transfers'}
                </div>
              </div>
              <div className="pl-1">
                {creditNotesCount > 0 ? (
                  <>
                    <div className="text-xs font-bold text-rose-300 truncate">
                      -{formatCurrency(creditNotesTotal, settings.currency)}
                    </div>
                    <div className="text-[9.5px] text-rose-300 uppercase truncate mt-0.5">
                      CREDIT ({creditNotesCount})
                    </div>
                  </>
                ) : totalCardFees > 0 ? (
                  <>
                    <div className="text-xs font-bold text-rose-300 truncate">
                      -{formatCurrency(totalCardFees, settings.currency)}
                    </div>
                    <div className="text-[9.5px] text-amber-200 uppercase truncate mt-0.5">
                      {language === 'bn' ? 'কার্ড ফি' : 'Card Fees'}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs font-bold text-amber-300 truncate">
                      {totalOrders}
                    </div>
                    <div className="text-[9.5px] text-blue-300 uppercase truncate mt-0.5">
                      {language === 'bn' ? 'মোট মেমো' : 'Orders'}
                    </div>
                  </>
                )}
              </div>
            </div>
            {creditNotesCount > 0 && totalCardFees > 0 && (
              <div className="mt-2 pt-1.5 border-t border-blue-800/50 flex items-center justify-between text-[10px] font-mono text-amber-200">
                <span className="font-sans uppercase">{language === 'bn' ? 'কার্ড ফি বাদ:' : 'Card Fees Deducted:'}</span>
                <span>-{formatCurrency(totalCardFees, settings.currency)}</span>
              </div>
            )}
          </div>
        </div>

        {/* CARD 2: Total Cost */}
        {canViewProfitCost && (
        <>
        <div className="bg-gradient-to-br from-slate-900 via-slate-950 to-blue-950 text-white rounded-2xl p-4 sm:p-5 shadow-md shadow-slate-950/30 border border-slate-700/80 relative overflow-hidden flex flex-col justify-between">
          <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 w-28 h-28 bg-amber-400/5 rounded-full blur-2xl pointer-events-none" />
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-amber-500/20 rounded-xl border border-amber-500/30 text-amber-300">
                  <Coins className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                    {language === 'bn' ? '২. পণ্য ক্রয় খরচ' : '2. Total Cost'}
                  </p>
                  <span className="text-[10px] text-slate-400">
                    {language === 'bn' ? 'কেনা খরচ ও পুল' : 'Daily Product Cost'}
                  </span>
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-black text-amber-300 font-mono tracking-tight">
                {formatCurrency(totalCost, settings.currency)}
              </div>
            </div>

            {/* 3-Column Sub-Metrics Grid */}
            <div className="mt-4 pt-3 border-t border-slate-800 grid grid-cols-3 gap-1 text-center font-mono">
              <div className="border-r border-slate-800 pr-1">
                <div className="text-xs font-bold text-slate-200 truncate">
                  {formatCurrency(invoiceCost, settings.currency)}
                </div>
                <div className="text-[9.5px] text-slate-400 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'স্টক খরচ' : 'Stock Cost'}
                </div>
              </div>
              <div className="border-r border-slate-800 px-1">
                <div className="text-xs font-bold text-amber-200 truncate">
                  {formatCurrency(transferCost, settings.currency)}
                </div>
                <div className="text-[9.5px] text-slate-400 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'পুল খরচ' : 'Pool Cost'}
                </div>
              </div>
              <div className="pl-1">
                <div className="text-xs font-bold text-rose-300 truncate">
                  {totalSales > 0 ? ((totalCost / totalSales) * 100).toFixed(1) : 0}%
                </div>
                <div className="text-[9.5px] text-slate-400 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'কস্ট রেশিও' : 'Cost Rate'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* CARD 3: Net Profit */}
        <div
          className={`rounded-2xl p-4 sm:p-5 shadow-md relative overflow-hidden flex flex-col justify-between transition-all border ${
            financialMetrics.dayNet < 0
              ? 'bg-gradient-to-br from-rose-950 via-slate-900 to-rose-900 text-white border-rose-700/80'
              : 'bg-gradient-to-br from-emerald-950 via-slate-950 to-teal-950 text-white border-emerald-600/80'
          }`}
        >
          <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 w-28 h-28 bg-emerald-400/10 rounded-full blur-2xl pointer-events-none" />
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className={`p-2.5 rounded-xl border ${financialMetrics.dayNet < 0 ? 'bg-rose-500/20 border-rose-500/30 text-rose-300' : 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'}`}>
                  {financialMetrics.dayNet < 0 ? <ArrowDownRight className="w-5 h-5 text-rose-400" /> : <TrendingUp className="w-5 h-5 text-emerald-400" />}
                </div>
                <div>
                  <p className="text-[11px] font-bold text-emerald-200 uppercase tracking-wider">
                    {language === 'bn' ? '৩. নেট লাভ' : '3. Net Profit'}
                  </p>
                  <span className="text-[10px] text-emerald-300">
                    {language === 'bn' ? 'দোকান খরচ বাদে' : 'After Expenses'}
                  </span>
                </div>
              </div>
              <div className={`text-xl sm:text-2xl font-black font-mono tracking-tight ${financialMetrics.dayNet < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                {financialMetrics.dayNet < 0 ? `-${formatCurrency(Math.abs(financialMetrics.dayNet), settings.currency)}` : `+${formatCurrency(financialMetrics.dayNet, settings.currency)}`}
              </div>
            </div>

            {/* 3-Column Sub-Metrics Grid */}
            <div className="mt-4 pt-3 border-t border-emerald-800/60 grid grid-cols-3 gap-1 text-center font-mono">
              <div className="border-r border-emerald-800/60 pr-1">
                <div className={`text-xs font-bold truncate ${financialMetrics.grossProfit < 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
                  {financialMetrics.grossProfit < 0
                    ? `-${formatCurrency(Math.abs(financialMetrics.grossProfit), settings.currency)}`
                    : `+${formatCurrency(financialMetrics.grossProfit, settings.currency)}`}
                </div>
                <div className="text-[9.5px] text-emerald-300/80 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'গ্রস মার্জিন' : 'Gross Margin'}
                </div>
              </div>
              <div className="border-r border-emerald-800/60 px-1">
                <div className="text-xs font-bold text-rose-300 truncate">
                  -{formatCurrency(financialMetrics.expenses, settings.currency)}
                </div>
                <div className="text-[9.5px] text-rose-300/80 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'দোকান খরচ' : 'Expenses'}
                </div>
              </div>
              <div className="pl-1">
                <div className="text-xs font-bold text-cyan-300 truncate">
                  {totalSales > 0 ? ((financialMetrics.dayNet / totalSales) * 100).toFixed(1) : 0}%
                </div>
                <div className="text-[9.5px] text-emerald-300/80 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'নেট মার্জিন' : 'Net Margin'}
                </div>
              </div>
            </div>
          </div>
        </div>
        </>
        )}

        {/* CARD 4: Stock Value & Assets */}
        <div className="bg-gradient-to-br from-indigo-950 via-slate-900 to-blue-950 text-white rounded-2xl p-4 sm:p-5 shadow-md shadow-indigo-950/30 border border-indigo-700/80 relative overflow-hidden flex flex-col justify-between">
          <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 w-28 h-28 bg-indigo-400/10 rounded-full blur-2xl pointer-events-none" />
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-indigo-500/20 rounded-xl border border-indigo-500/30 text-indigo-300">
                  <Package className="w-5 h-5 text-indigo-400" />
                </div>
                <div>
                  <p className="text-[11px] font-bold text-indigo-200 uppercase tracking-wider">
                    {language === 'bn' ? '৪. স্টক ও মালামাল' : '4. Stock & Assets'}
                  </p>
                  <span className="text-[10px] text-indigo-300">
                    {totalModels} {language === 'bn' ? 'মডেল আইটেম' : 'Active Models'}
                  </span>
                </div>
              </div>
              <div className="text-xl sm:text-2xl font-black text-indigo-300 font-mono tracking-tight">
                {totalStockUnits} <span className="text-xs font-semibold text-slate-300">{language === 'bn' ? 'পিস' : 'Units'}</span>
              </div>
            </div>

            {/* 3-Column Sub-Metrics Grid */}
            <div className="mt-4 pt-3 border-t border-indigo-800/60 grid grid-cols-3 gap-1 text-center font-mono">
              <div className="border-r border-indigo-800/60 pr-1">
                <div className="text-xs font-bold text-white truncate">
                  {formatCurrency(totalStockValue, settings.currency)}
                </div>
                <div className="text-[9.5px] text-indigo-300 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'স্টক মূল্য' : 'Stock Value'}
                </div>
              </div>
              <div className="border-r border-indigo-800/60 px-1">
                <div className="text-xs font-bold text-indigo-200 truncate">
                  {totalModels}
                </div>
                <div className="text-[9.5px] text-indigo-300 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'মডেল সংখ্যা' : 'Models'}
                </div>
              </div>
              <div className="pl-1">
                <div className={`text-xs font-bold truncate ${lowStockItems.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {lowStockItems.length}
                </div>
                <div className="text-[9.5px] text-indigo-300 uppercase truncate mt-0.5">
                  {language === 'bn' ? 'লো স্টক' : 'Low Stock'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Notice if period operating expenses exceed gross profits */}
      {canViewProfitCost && financialMetrics.dayNet < 0 && (
        <div className="mt-[-4px]">
          <div className="p-3 rounded-xl bg-rose-950/90 border border-rose-500/50 text-xs text-rose-200 leading-snug flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              Period operating expenses exceed gross profits by{' '}
              <strong>-{formatCurrency(Math.abs(financialMetrics.dayNet), settings.currency)}</strong>.
            </span>
          </div>
        </div>
      )}

      {/* Operating Expense & Real Due Transparency Bar */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-amber-50 text-amber-700 rounded-xl border border-amber-200 shrink-0">
            <Receipt className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-bold text-slate-900 text-sm">Operating Expenses & Profit Accounting</h4>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                {getFilterLabel()}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Operating expenses deducted from gross profit for true shop net earnings
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs flex-wrap">
          <div className="bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200 text-right">
            <span className="text-[11px] text-slate-500 block">Period Expenses:</span>
            <strong className="text-rose-600 font-mono text-sm">
              -{formatCurrency(financialMetrics.expenses, settings.currency)}
            </strong>
          </div>

          {totalCardFees > 0 && (
            <div className="bg-blue-50 px-3.5 py-2 rounded-xl border border-blue-200 text-right">
              <span className="text-[11px] text-blue-700 block font-semibold">
                {language === 'bn' ? 'কার্ড ফি (বিক্রয় হতে বাদ):' : 'Card Fees (from Sales):'}
              </span>
              <strong className="text-rose-600 font-mono text-sm block">
                -{formatCurrency(totalCardFees, settings.currency)}
              </strong>
              <span className="text-[9.5px] text-slate-500 block">
                {language === 'bn' ? 'কস্ট ও লাভ অপরিবর্তিত' : 'Cost & Profit unchanged'}
              </span>
            </div>
          )}

          <div className="bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-200 text-right">
            <span className="text-[11px] text-slate-500 block">Active Customer Due (Khata):</span>
            <strong className={`font-mono text-sm ${totalCustomerUnpaidDue > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
              {formatCurrency(totalCustomerUnpaidDue, settings.currency)}
            </strong>
          </div>

          {totalSupplierUnpaidDue > 0 && (
            <div className="bg-rose-50 px-3.5 py-2 rounded-xl border border-rose-200 text-right">
              <span className="text-[11px] text-rose-700 block font-semibold">Supplier Due:</span>
              <strong className="text-rose-700 font-mono text-sm">
                -{formatCurrency(totalSupplierUnpaidDue, settings.currency)}
              </strong>
            </div>
          )}

          <button
            onClick={() => onNavigate('expenses')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors cursor-pointer shadow-xs"
          >
            <span>Expenses Khata</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Balance Transfers (bKash & Recharge) Performance Widget */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-4 sm:p-5 border border-indigo-800/40 shadow-sm flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-indigo-600/30 rounded-xl border border-indigo-500/40 text-indigo-300 shrink-0">
            <Repeat className="w-6 h-6 text-indigo-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="font-bold text-white text-sm">bKash & BD Mobile Recharge Overview</h4>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                {getFilterLabel()}
              </span>
            </div>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              Live capital pool balances, pool deductions & instant profit calculation
            </p>
          </div>
        </div>

        <div className={`grid grid-cols-2 ${canViewProfitCost ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2 sm:gap-3 bg-white/5 p-3 rounded-xl border border-white/10 text-xs`}>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-medium">BD Remittance Pool</div>
            <div className="text-sm font-bold text-emerald-400">
              {formatCurrency(balancePools?.bdRemittanceBalance ?? 0, settings.currency)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-medium">Local Recharge Pool</div>
            <div className="text-sm font-bold text-blue-400">
              {formatCurrency(balancePools?.localRechargeBalance ?? 0, settings.currency)}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-medium">Pool Deductions (Sales)</div>
            <div className="text-sm font-bold text-white">
              {formatCurrency(transferCost, settings.currency)}
            </div>
          </div>
          {canViewProfitCost && (
            <div>
              <div className="text-[10px] text-slate-400 uppercase font-medium">Transfer Profit</div>
              <div className="text-sm font-bold text-emerald-400">
                +{formatCurrency(transferProfit, settings.currency)}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => onNavigate('transfers')}
          className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-all shadow-sm cursor-pointer"
        >
          <Send className="w-4 h-4" /> Manage Transfers
        </button>
      </div>

      {/* =========================================================================
          VISUAL ANALYTICS & CHARTS PANEL (Modeled after Platform O&M Dashboard)
          ========================================================================= */}
      {canViewProfitCost && showVisualCharts && (
        <AnalyticsCharts
          invoices={invoices}
          balanceTransfers={balanceTransfers}
          expenses={expenses}
          consignments={consignments}
          creditDebitNotes={creditDebitNotes}
          settings={settings}
          language={language}
          titlePrefix={language === 'bn' ? 'দোকানের' : 'Shop'}
        />
      )}

      {/* Shop Data Backup & Restore Card */}
      {canManageBackup && (
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white rounded-2xl p-4 sm:p-5 shadow-sm border border-slate-800 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/30 shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-white tracking-wide">
                  Backup & Restore Shop Data
                </h3>
                <span className="text-[10.5px] bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 font-semibold px-2 py-0.5 rounded-full flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3 text-emerald-400" /> 100% Offline Safe
                </span>
                <span className="text-[10.5px] bg-blue-500/20 text-blue-300 border border-blue-400/30 font-semibold px-2 py-0.5 rounded-full">
                  JSON Format
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Download a complete backup of all products ({inventory.length} models, {totalStockUnits} units), {invoices.length} invoices, and shop settings, or restore from a previous file.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleQuickExport}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shadow-blue-600/30 transition-all cursor-pointer hover:shadow"
              title="Download backup file to your computer"
            >
              <Download className="w-4 h-4" />
              <span>Export Backup</span>
            </button>

            <button
              type="button"
              onClick={onOpenBackupRestore}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 hover:text-white border border-slate-700 font-bold text-xs transition-all cursor-pointer"
              title="Open Backup & Restore tool to upload or restore file"
            >
              <Upload className="w-4 h-4 text-emerald-400" />
              <span>Import Backup</span>
            </button>
          </div>
        </div>

        {/* Quick Export Feedback Toast */}
        {quickExportNotice && (
          <div className="p-3 rounded-xl bg-emerald-950/80 border border-emerald-700/60 text-emerald-200 text-xs flex items-center justify-between gap-3 transition-all animate-in fade-in">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <span className="font-bold">Backup Downloaded: </span>
                <span className="font-mono text-emerald-300 font-medium">{quickExportNotice.fileName}</span>
                <span className="text-emerald-400/80 ml-2">({quickExportNotice.fileSizeKB} KB)</span>
              </div>
            </div>
            <button
              onClick={() => setQuickExportNotice(null)}
              className="text-emerald-400 hover:text-white cursor-pointer p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
      )}

      {/* Two Column Layout: Low Stock Alerts + Recent Invoices */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Recent Transactions in Filtered Period */}
        <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">
                  Recent Activity ({getFilterLabel()})
                </h3>
              </div>

              {/* View Switcher: Invoices vs Transfers */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
                <button
                  type="button"
                  onClick={() => setRecentTab('invoices')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                    recentTab === 'invoices'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  POS Sales ({filteredInvoices.length}
                  {filteredCreditNotes.length > 0 ? ` · -${filteredCreditNotes.length} CREDIT` : ''})
                </button>
                <button
                  type="button"
                  onClick={() => setRecentTab('transfers')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition-all cursor-pointer ${
                    recentTab === 'transfers'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  bKash & Recharge ({filteredTransfers.length})
                </button>
              </div>
            </div>

            {recentTab === 'invoices' ? (
              <button
                onClick={() => onNavigate('invoices')}
                className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors cursor-pointer"
              >
                View All Invoices →
              </button>
            ) : (
              <button
                onClick={() => onNavigate('transfers')}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
              >
                View All Transfers →
              </button>
            )}
          </div>

          {recentTab === 'invoices' ? (
            filteredInvoices.length === 0 && filteredCreditNotes.length === 0 ? (
              <div className="p-8 text-center">
                <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-500 flex items-center justify-center mx-auto mb-3">
                  <FileText className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-800">No POS sales recorded for this period</p>
                <p className="text-xs text-slate-500 mt-1">
                  Try selecting another date/month or create a new checkout sale with the POS system.
                </p>
                <button
                  onClick={() => onNavigate('pos')}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" /> Start POS Sale
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-4 py-3">Invoice #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Items Sold</th>
                      <th className="px-4 py-3">Total Amount</th>
                      {canViewProfitCost && <th className="px-4 py-3">Profit</th>}
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInvoices.slice(0, 5).map((inv) => {
                      const fin = calculateInvoiceFinancials(inv);
                      const calculatedProfit = fin.realizedProfit;
                      const saleDay = extractLocalDateString(inv.date);
                      const hasDifferentCardDate = Boolean(inv.cardSettlementDate && inv.cardSettlementDate !== saleDay);
                      return (
                        <tr key={inv.id} className="hover:bg-blue-50/40 transition-colors">
                          <td className="px-4 py-3">
                            <span className="font-mono font-bold text-blue-700">{inv.id}</span>
                            <div className="text-[10px] text-slate-400">{formatDateTime(inv.date)}</div>
                            {hasDifferentCardDate && (
                              <span className="inline-block mt-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                                {language === 'bn' ? `কার্ড জমা: ${inv.cardSettlementDate}` : `Card Deposit: ${inv.cardSettlementDate}`}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{inv.customerName || 'Walk-in'}</div>
                            <div className="text-[11px] text-slate-500">{inv.customerPhone || 'No Phone'}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="text-slate-700 font-medium truncate max-w-xs flex flex-wrap items-center gap-1">
                              {inv.items.map((i, idx) => (
                                <span key={idx} className="inline-flex items-center gap-1">
                                  <span>{i.productName}</span>
                                  {i.isService ? (
                                    <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 inline-flex items-center gap-0.5">
                                      <Wrench className="w-2.5 h-2.5 text-emerald-700" />
                                      <span>Service</span>
                                    </span>
                                  ) : null}
                                  {idx < inv.items.length - 1 && <span className="text-slate-400">,</span>}
                                </span>
                              ))}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {inv.items.reduce((acc, x) => acc + x.quantity, 0)} item(s)
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-bold text-slate-900 font-mono">
                              {formatCurrency(fin.totalSale, settings.currency)}
                            </span>
                            {fin.cardFeeAmount > 0 && (
                              <div className="text-[9.5px] text-rose-600 font-mono font-semibold">
                                {language === 'bn' ? 'বিল:' : 'Bill:'} {formatCurrency(fin.grossInvoiceTotal, settings.currency)} · {language === 'bn' ? 'ফি:' : 'Fee:'} -{formatCurrency(fin.cardFeeAmount, settings.currency)}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-500 font-medium">
                              {inv.paymentMethod}
                            </div>
                          </td>
                          {canViewProfitCost && (
                            <td className="px-4 py-3">
                              <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                +{formatCurrency(calculatedProfit, settings.currency)}
                              </span>
                            </td>
                          )}
                          <td className="px-4 py-3 text-right">
                            <button
                              onClick={() => onViewInvoice(inv)}
                              className="px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-semibold text-xs transition-colors cursor-pointer border border-blue-200"
                            >
                              Invoice / WhatsApp
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredCreditNotes.length > 0 && (
                      <>
                        <tr className="bg-rose-50/90 border-t-2 border-rose-200">
                          <td
                            colSpan={canViewProfitCost ? 6 : 5}
                            className="px-4 py-1.5 text-[10px] font-black uppercase tracking-wider text-rose-800"
                          >
                            CREDIT NOTES — DEDUCTED FROM PERIOD TOTAL (-)
                          </td>
                        </tr>
                        {filteredCreditNotes.slice(0, 5).map((note) => {
                          const total = Math.max(0, Number(note.totalAmount) || 0);
                          const vat = Math.max(0, Number(note.vatAmount) || 0);
                          const base = Math.max(
                            0,
                            typeof note.taxableAmount === 'number' && !isNaN(note.taxableAmount)
                              ? note.taxableAmount
                              : +(total - vat).toFixed(3)
                          );
                          return (
                            <tr key={note.id} className="bg-rose-50/40 hover:bg-rose-50/80 transition-colors">
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black uppercase tracking-wider">
                                    CREDIT
                                  </span>
                                  <span className="font-mono font-bold text-rose-700">{note.noteNumber || note.id}</span>
                                </div>
                                <div className="text-[10px] text-slate-400">{formatDateTime(note.date || note.createdAt)}</div>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-slate-900">{note.partyName || 'Walk-in Customer'}</div>
                                <div className="text-[11px] text-slate-500">
                                  {note.referenceInvoiceNumber ? `Ref: ${note.referenceInvoiceNumber}` : note.partyPhone || 'Credit Bill'}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="text-rose-800 font-medium truncate max-w-xs">
                                  {note.reason || 'Credit Note Adjustment'}
                                </div>
                                <div className="text-[10px] text-slate-500">
                                  Deducted from total
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <span className="font-bold text-rose-700 font-mono">
                                  -{formatCurrency(total, settings.currency)}
                                </span>
                                <div className="text-[10px] text-rose-600 font-medium">
                                  {note.settlementMode === 'bank'
                                    ? 'Bank Refund'
                                    : note.settlementMode === 'adjust_due'
                                    ? 'Due Adjusted'
                                    : 'Cash Refund'}
                                </div>
                              </td>
                              {canViewProfitCost && (
                                <td className="px-4 py-2.5">
                                  <span className="font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded border border-rose-200 font-mono">
                                    -{formatCurrency(base, settings.currency)}
                                  </span>
                                </td>
                              )}
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  onClick={() => onNavigate('creditnotes')}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-100 text-rose-800 hover:bg-rose-200 font-semibold text-xs transition-colors cursor-pointer border border-rose-200"
                                >
                                  View Credit
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </>
                    )}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            filteredTransfers.length === 0 ? (
              <div className="p-8 text-center">
                <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto mb-3">
                  <Send className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-slate-800">No transfers recorded for this period</p>
                <p className="text-xs text-slate-500 mt-1">
                  Send bKash, BD Mobile Recharge, or local SIM top-ups to see live logs here.
                </p>
                <button
                  onClick={() => onNavigate('transfers')}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm cursor-pointer"
                >
                  <Send className="w-4 h-4" /> Open Transfers
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="px-4 py-3">Transfer ID & Date</th>
                      <th className="px-4 py-3">Type & Target</th>
                      <th className="px-4 py-3">Customer Info</th>
                      {canViewProfitCost && <th className="px-4 py-3">Pool Deduction (Cost)</th>}
                      <th className="px-4 py-3">Selling Price</th>
                      {canViewProfitCost && <th className="px-4 py-3">Profit</th>}
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransfers.slice(0, 5).map((t) => {
                      const cost = calculateBalanceTransferCost(t);
                      const profit = calculateBalanceTransferProfit(t);
                      const sell = t.amountBhd ?? t.sendAmountBhd ?? +(cost + profit).toFixed(3);
                      return (
                        <tr key={t.id} className="hover:bg-indigo-50/30 transition-colors">
                          <td className="px-4 py-3">
                            <span className="font-mono font-bold text-indigo-700">{t.id}</span>
                            <div className="text-[10px] text-slate-400">{formatDateTime(t.date)}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-800">
                              {t.type === 'bkash' ? 'bKash Send' : t.type === 'bd_recharge' ? 'BD Mobile Recharge' : 'Local SIM Top-up'}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">{t.receiverNumber || t.accountNumber || 'N/A'}</div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{t.customerName || 'Walk-in'}</div>
                            <div className="text-[11px] text-slate-500">{t.customerPhone || 'N/A'}</div>
                          </td>
                          {canViewProfitCost && (
                            <td className="px-4 py-3">
                              <span className="font-bold text-slate-700">
                                {formatCurrency(cost, settings.currency)}
                              </span>
                              <div className="text-[10px] text-slate-400">Pool Cost</div>
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <span className="font-bold text-slate-900">
                              {formatCurrency(sell, settings.currency)}
                            </span>
                            <div className="text-[10px] text-slate-400">{t.paymentStatus || 'Paid'}</div>
                          </td>
                          {canViewProfitCost && (
                            <td className="px-4 py-3">
                              <span className="font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                +{formatCurrency(profit, settings.currency)}
                              </span>
                            </td>
                          )}
                          <td className="px-4 py-3 text-right">
                            <button
                              onClick={() => onNavigate('transfers')}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 font-semibold text-xs transition-colors cursor-pointer border border-indigo-200"
                            >
                              Transfers View
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>

        {/* Right 1 Col: Low Stock Alerts & Category Mix */}
        <div className="space-y-6">
          {/* Low Stock Alerts */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <h3 className="font-bold text-slate-900 text-sm">Low Stock Alerts</h3>
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 font-bold border border-amber-200">
                {lowStockItems.length} items
              </span>
            </div>

            {lowStockItems.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">All inventory items are adequately stocked.</p>
            ) : (
              <div className="space-y-2.5">
                {lowStockItems.slice(0, 4).map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="text-xs font-bold text-slate-800 truncate">{item.name}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <span className="font-semibold text-rose-600 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                          {item.stockQuantity} in stock
                        </span>
                        <span>•</span>
                        <span>{item.category}</span>
                      </div>
                    </div>
                    <button
                      onClick={() => onRestockItem(item)}
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors cursor-pointer shrink-0 shadow-sm"
                    >
                      + Restock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sales Breakdown by Category */}
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-900 text-sm">Category Performance</h3>
              </div>
              <span className="text-xs text-slate-400">{getFilterLabel()}</span>
            </div>

            {categorySales.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">No sales recorded for this period.</p>
            ) : (
              <div className="space-y-3">
                {categorySales.map(([cat, data]) => {
                  const percent = totalSales > 0 ? (data.total / totalSales) * 100 : 0;
                  return (
                    <div key={cat} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">{cat}</span>
                        <span className="text-slate-600 font-mono">
                          {formatCurrency(data.total, settings.currency)} ({percent.toFixed(0)}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-blue-600 rounded-full transition-all duration-500"
                          style={{ width: `${Math.min(100, percent)}%` }}
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
