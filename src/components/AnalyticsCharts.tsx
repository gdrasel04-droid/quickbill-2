import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  DollarSign,
  Calendar,
  ArrowUpRight,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  ChevronRight,
  Activity,
  Percent,
  Receipt,
  Layers,
  ShoppingBag,
  Send,
  Wrench,
  Clock,
  Eye,
  X,
} from 'lucide-react';
import { Invoice, BalanceTransferRecord, ConsignmentItem, ShopExpense, ShopSettings, CreditDebitNote } from '../types';
import { formatCurrency } from '../utils/helpers';
import { Language } from '../utils/i18n';
import {
  calculateInvoiceFinancials,
  calculateTransferFinancials,
  isConsignmentSaleItem,
  getUninvoicedConsignmentProfit,
  extractLocalDateString,
  formatLocalDateIso,
  getInvoiceAccountingDate,
} from '../utils/calculations';

interface AnalyticsChartsProps {
  invoices: Invoice[];
  balanceTransfers?: BalanceTransferRecord[];
  expenses?: ShopExpense[];
  consignments?: ConsignmentItem[];
  creditDebitNotes?: CreditDebitNote[];
  settings: ShopSettings;
  language?: Language;
  titlePrefix?: string;
  className?: string;
}

export const AnalyticsCharts: React.FC<AnalyticsChartsProps> = ({
  invoices = [],
  balanceTransfers = [],
  expenses = [],
  consignments = [],
  creditDebitNotes = [],
  settings,
  language = 'en',
  titlePrefix,
  className = '',
}) => {
  const isBn = language === 'bn';

  // Period filter: 7d, 30d, month, year, all
  const [selectedPeriod, setSelectedPeriod] = useState<'7d' | '30d' | 'month' | 'year' | 'all'>('30d');
  // Daily charts switch toggle: ON = Sales wave, OFF = Profit wave
  const [dailyChartsToggle, setDailyChartsToggle] = useState<boolean>(true);
  // Hovered item for tooltip in spline wave
  const [hoveredPoint, setHoveredPoint] = useState<{ label: string; sales: number; profit: number } | null>(null);
  // Orbit Gauge / Milestones details modal
  const [showDetailsModal, setShowDetailsModal] = useState<boolean>(false);
  const [activeMilestoneKey, setActiveMilestoneKey] = useState<'paid' | 'margin' | 'cash' | 'net' | null>(null);

  // -------------------------------------------------------------------------
  // 1. FILTER REAL DATA BY PERIOD (Strictly Real - Local Timezone Safe)
  // -------------------------------------------------------------------------
  const { filteredInvoices, filteredTransfers, filteredExpenses, filteredManualConsignments, filteredCreditNotes, dateRangeLabel } = useMemo(() => {
    const now = new Date();
    const nowIso = formatLocalDateIso(now);

    let startIso = '2000-01-01';
    let label = isBn ? 'সর্বমোট রেকর্ড' : 'All Time Data';

    if (selectedPeriod === '7d') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      startIso = formatLocalDateIso(d);
      label = isBn ? 'বিগত ৭ দিনের প্রকৃত ডেটা' : 'Past 7 Days Real Data';
    } else if (selectedPeriod === '30d') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      startIso = formatLocalDateIso(d);
      label = isBn ? 'বিগত ৩০ দিনের প্রকৃত ডেটা' : 'Past 30 Days Real Data';
    } else if (selectedPeriod === 'month') {
      startIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      label = isBn ? 'চলতি মাসের প্রকৃত হিসাব' : 'This Month Real Data';
    } else if (selectedPeriod === 'year') {
      startIso = `${now.getFullYear()}-01-01`;
      label = isBn ? 'চলতি বছরের সার্বিক হিসাব' : 'This Year Real Data';
    } else {
      label = isBn ? 'দোকানের সর্বমোট রেকর্ড' : 'Complete All-Time Records';
    }

    const invs = invoices.filter((i) => {
      if (i.invoiceStatus === 'Cancelled' || i.invoiceStatus === 'Returned') return false;
      const fin = calculateInvoiceFinancials(i);
      if (i.invoiceStatus === 'Refunded' && fin.totalSale <= 0 && fin.grossProfit <= 0) return false;
      const d = extractLocalDateString(getInvoiceAccountingDate(i));
      return Boolean(d && d >= startIso && d <= nowIso);
    });

    const transfers = balanceTransfers.filter((t) => {
      if (t.status === 'Returned' || t.status === 'Cancelled') return false;
      const d = extractLocalDateString(t.date);
      return Boolean(d && d >= startIso && d <= nowIso);
    });

    const exps = expenses.filter((e) => {
      const d = extractLocalDateString(e.date);
      return Boolean(d && d >= startIso && d <= nowIso);
    });

    const manualCsg = consignments
      .map((c) => ({
        item: c,
        manualProfit: getUninvoicedConsignmentProfit(c, invoices),
        saleDate: extractLocalDateString(c.soldDate || c.updatedAt || c.date) || '',
      }))
      .filter(({ manualProfit, saleDate }) => manualProfit > 0 && saleDate >= startIso && saleDate <= nowIso);

    const creditNotes = (creditDebitNotes || []).filter((n) => {
      if (n.noteType !== 'credit' || n.status === 'cancelled') return false;
      const d = extractLocalDateString(n.date || n.createdAt);
      return Boolean(d && d >= startIso && d <= nowIso);
    });

    return {
      filteredInvoices: invs,
      filteredTransfers: transfers,
      filteredExpenses: exps,
      filteredManualConsignments: manualCsg,
      filteredCreditNotes: creditNotes,
      dateRangeLabel: label,
    };
  }, [invoices, balanceTransfers, expenses, consignments, creditDebitNotes, selectedPeriod, isBn]);

  // -------------------------------------------------------------------------
  // 2. REAL FINANCIAL AGGREGATIONS
  // -------------------------------------------------------------------------
  const realFinancials = useMemo(() => {
    let invoiceSales = 0;
    let invoiceCost = 0;
    let invoiceProfit = 0;
    let paidInvoicesCount = 0;
    let cashSalesTotal = 0;

    filteredInvoices.forEach((inv) => {
      const f = calculateInvoiceFinancials(inv);
      invoiceSales += f.realizedSale;
      invoiceCost += f.realizedCost;
      invoiceProfit += f.realizedProfit;
      if (inv.paymentStatus === 'Paid') paidInvoicesCount += 1;
      if (inv.paymentMethod === 'Cash') cashSalesTotal += f.realizedSale;
    });

    let manualCsgProfit = 0;
    filteredManualConsignments.forEach(({ manualProfit }) => {
      manualCsgProfit += manualProfit;
      paidInvoicesCount += 1;
      cashSalesTotal += manualProfit;
    });

    let transferSales = 0;
    let transferCost = 0;
    let transferProfit = 0;
    filteredTransfers.forEach((bt) => {
      const f = calculateTransferFinancials(bt);
      transferSales += f.realizedSale;
      transferCost += f.realizedCost;
      transferProfit += f.realizedProfit;
      if (bt.paymentStatus === 'Paid') paidInvoicesCount += 1;
    });

    let totalExpenses = 0;
    filteredExpenses.forEach((e) => {
      totalExpenses += e.amount || 0;
    });

    let creditTotal = 0;
    let creditBase = 0;
    filteredCreditNotes.forEach((n) => {
      const total = Math.max(0, Number(n.totalAmount) || 0);
      const vat = Math.max(0, Number(n.vatAmount) || 0);
      const base = Math.max(
        0,
        typeof n.taxableAmount === 'number' && !isNaN(n.taxableAmount)
          ? n.taxableAmount
          : +(total - vat).toFixed(3)
      );
      creditTotal += total;
      creditBase += base;
    });

    const netInvSales = +(invoiceSales + manualCsgProfit - creditTotal).toFixed(3);
    const totalSales = +(netInvSales + transferSales).toFixed(3);
    const grossProfit = +(invoiceProfit + manualCsgProfit + transferProfit - creditBase).toFixed(3);
    const totalCost = +(invoiceCost + transferCost).toFixed(3);
    const netProfit = +(grossProfit - totalExpenses).toFixed(3);

    const totalOrders = filteredInvoices.length + filteredManualConsignments.length + filteredTransfers.length;
    const paidRate = totalOrders > 0 ? +((paidInvoicesCount / totalOrders) * 100).toFixed(1) : 0;
    const grossMargin = totalSales > 0 ? +((grossProfit / totalSales) * 100).toFixed(1) : 0;
    const netMargin = totalSales > 0 ? +((netProfit / totalSales) * 100).toFixed(1) : 0;
    const cashShare = totalSales > 0 ? +((cashSalesTotal / totalSales) * 100).toFixed(1) : 0;
    const costRate = totalSales > 0 ? +((totalCost / totalSales) * 100).toFixed(1) : 0;

    return {
      totalSales,
      invoiceSales: netInvSales,
      transferSales,
      totalCost,
      grossProfit,
      totalExpenses,
      netProfit,
      totalOrders,
      paidRate,
      grossMargin,
      netMargin,
      cashShare,
      costRate,
    };
  }, [filteredInvoices, filteredManualConsignments, filteredTransfers, filteredExpenses, filteredCreditNotes]);

  // -------------------------------------------------------------------------
  // 3. REAL CATEGORY BREAKDOWN
  // -------------------------------------------------------------------------
  const realCategoryList = useMemo(() => {
    const map: Record<string, { sales: number; qty: number }> = {};

    filteredInvoices.forEach((inv) => {
      const f = calculateInvoiceFinancials(inv);
      (inv.items || []).forEach((item) => {
        const cat = item.category || 'Retail Sales';
        if (!map[cat]) map[cat] = { sales: 0, qty: 0 };
        const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
        const lineTotal = typeof item.lineTotal === 'number' ? item.lineTotal : (item.sellPrice || 0) * qty;
        const itemContribution = isConsignmentSaleItem(item)
          ? (typeof item.profit === 'number' && !isNaN(item.profit)
              ? Math.max(0, item.profit)
              : Math.max(0, lineTotal - (item.buyPrice || 0) * qty)) * f.paymentRatio
          : lineTotal * f.paymentRatio;
        map[cat].sales += itemContribution;
        map[cat].qty += qty;
      });
    });

    filteredManualConsignments.forEach(({ item, manualProfit }) => {
      const cat = item.category || 'Retail Sales';
      if (!map[cat]) map[cat] = { sales: 0, qty: 0 };
      map[cat].sales += manualProfit;
      map[cat].qty += 1;
    });

    // Add Balance Transfers as categories
    let bKashSales = 0;
    let bdRechargeSales = 0;
    let localRechargeSales = 0;
    let bKashQty = 0;
    let bdRechargeQty = 0;
    let localRechargeQty = 0;

    filteredTransfers.forEach((bt) => {
      if (bt.type === 'bkash') {
        bKashSales += bt.amountBhd || 0;
        bKashQty += 1;
      } else if (bt.type === 'bd_recharge') {
        bdRechargeSales += bt.amountBhd || 0;
        bdRechargeQty += 1;
      } else if (bt.type === 'local_recharge') {
        localRechargeSales += bt.amountBhd || 0;
        localRechargeQty += 1;
      }
    });

    if (bKashSales > 0) map['bKash Remittance'] = { sales: bKashSales, qty: bKashQty };
    if (bdRechargeSales > 0) map['BD Recharge'] = { sales: bdRechargeSales, qty: bdRechargeQty };
    if (localRechargeSales > 0) map['Local Recharge'] = { sales: localRechargeSales, qty: localRechargeQty };

    const totalSales = realFinancials.totalSales;
    const entries = Object.entries(map).map(([name, data]) => ({
      name,
      sales: +data.sales.toFixed(3),
      qty: data.qty,
      percent: totalSales > 0 ? +((data.sales / totalSales) * 100).toFixed(1) : 0,
    }));

    entries.sort((a, b) => b.sales - a.sales);
    return entries;
  }, [filteredInvoices, filteredManualConsignments, filteredTransfers, realFinancials.totalSales]);

  // -------------------------------------------------------------------------
  // 4. REAL TOP 8 PRODUCTS
  // -------------------------------------------------------------------------
  const realTopProducts = useMemo(() => {
    const map: Record<string, { name: string; sales: number; qty: number; category: string }> = {};

    filteredInvoices.forEach((inv) => {
      const f = calculateInvoiceFinancials(inv);
      (inv.items || []).forEach((item) => {
        const key = (item.productName || 'Direct Sale Item').trim();
        if (!map[key]) {
          map[key] = {
            name: key,
            sales: 0,
            qty: 0,
            category: item.category || 'Retail',
          };
        }
        const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
        const lineTotal = typeof item.lineTotal === 'number' ? item.lineTotal : (item.sellPrice || 0) * qty;
        const itemContribution = isConsignmentSaleItem(item)
          ? (typeof item.profit === 'number' && !isNaN(item.profit)
              ? Math.max(0, item.profit)
              : Math.max(0, lineTotal - (item.buyPrice || 0) * qty)) * f.paymentRatio
          : lineTotal * f.paymentRatio;
        map[key].sales += itemContribution;
        map[key].qty += qty;
      });
    });

    filteredManualConsignments.forEach(({ item, manualProfit }) => {
      const key = `${item.brand} ${item.model} [Consignment]`.trim();
      if (!map[key]) {
        map[key] = {
          name: key,
          sales: 0,
          qty: 0,
          category: item.category || 'Retail',
        };
      }
      map[key].sales += manualProfit;
      map[key].qty += 1;
    });

    const totalSales = realFinancials.totalSales;
    const list = Object.values(map).map((p) => ({
      ...p,
      sales: +p.sales.toFixed(3),
      percent: totalSales > 0 ? +((p.sales / totalSales) * 100).toFixed(1) : 0,
    }));

    list.sort((a, b) => b.sales - a.sales);
    return list.slice(0, 8);
  }, [filteredInvoices, filteredManualConsignments, realFinancials.totalSales]);

  // -------------------------------------------------------------------------
  // 5. REAL TIMELINE POINTS (Matches Active Period: 7d, 30d, Month, Year, All)
  // -------------------------------------------------------------------------
  const timelinePoints = useMemo(() => {
    const points: {
      dateIso: string;
      label: string;
      shortDay: string;
      sales: number;
      profit: number;
      cost: number;
      expenses: number;
      count: number;
    }[] = [];

    const now = new Date();
    const isMonthlyBuckets = selectedPeriod === 'year' || selectedPeriod === 'all';

    if (isMonthlyBuckets) {
      const monthKeys: { key: string; label: string; shortDay: string }[] = [];
      if (selectedPeriod === 'year') {
        const yr = now.getFullYear();
        for (let m = 0; m < 12; m++) {
          const dt = new Date(yr, m, 1);
          monthKeys.push({
            key: `${yr}-${String(m + 1).padStart(2, '0')}`,
            label: dt.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', { month: 'short', year: 'numeric' }),
            shortDay: dt.toLocaleDateString('en-US', { month: 'short' }),
          });
        }
      } else {
        // Last 12 months ending current local month
        for (let i = 11; i >= 0; i--) {
          const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
          monthKeys.push({
            key: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`,
            label: dt.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', { month: 'short', year: '2-digit' }),
            shortDay: dt.toLocaleDateString('en-US', { month: 'short' }),
          });
        }
      }

      monthKeys.forEach(({ key, label, shortDay }) => {
        let bucketSales = 0;
        let bucketProfit = 0;
        let bucketCost = 0;
        let bucketExpenses = 0;
        let bucketCount = 0;

        filteredInvoices.forEach((inv) => {
          const d = extractLocalDateString(getInvoiceAccountingDate(inv));
          if (d && d.slice(0, 7) === key) {
            const f = calculateInvoiceFinancials(inv);
            bucketSales += f.realizedSale;
            bucketProfit += f.realizedProfit;
            bucketCost += f.realizedCost;
            bucketCount += 1;
          }
        });

        filteredManualConsignments.forEach(({ manualProfit, saleDate }) => {
          if (saleDate.slice(0, 7) === key) {
            bucketSales += manualProfit;
            bucketProfit += manualProfit;
            bucketCount += 1;
          }
        });

        filteredTransfers.forEach((bt) => {
          const d = extractLocalDateString(bt.date);
          if (d && d.slice(0, 7) === key) {
            const f = calculateTransferFinancials(bt);
            bucketSales += f.realizedSale;
            bucketProfit += f.realizedProfit;
            bucketCost += f.realizedCost;
            bucketCount += 1;
          }
        });

        filteredExpenses.forEach((e) => {
          const d = extractLocalDateString(e.date);
          if (d && d.slice(0, 7) === key) {
            bucketExpenses += e.amount || 0;
          }
        });

        filteredCreditNotes.forEach((n) => {
          const d = extractLocalDateString(n.date || n.createdAt);
          if (d && d.slice(0, 7) === key) {
            const total = Math.max(0, Number(n.totalAmount) || 0);
            const vat = Math.max(0, Number(n.vatAmount) || 0);
            const base = Math.max(
              0,
              typeof n.taxableAmount === 'number' && !isNaN(n.taxableAmount)
                ? n.taxableAmount
                : +(total - vat).toFixed(3)
            );
            bucketSales -= total;
            bucketProfit -= base;
          }
        });

        points.push({
          dateIso: key,
          label,
          shortDay,
          sales: +bucketSales.toFixed(3),
          profit: +bucketProfit.toFixed(3),
          cost: +bucketCost.toFixed(3),
          expenses: +bucketExpenses.toFixed(3),
          count: bucketCount,
        });
      });

      return points;
    }

    // Daily buckets for '7d', '30d', and 'month'
    const daysCount =
      selectedPeriod === '7d' ? 7 : selectedPeriod === '30d' ? 30 : Math.max(1, now.getDate());

    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const iso = formatLocalDateIso(d);
      const shortDay =
        selectedPeriod === '7d'
          ? d.toLocaleDateString('en-US', { weekday: 'short' })
          : String(d.getDate());
      const label = d.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
        month: 'short',
        day: 'numeric',
      });

      let daySales = 0;
      let dayProfit = 0;
      let dayCost = 0;
      let dayExpenses = 0;
      let dayCount = 0;

      filteredInvoices.forEach((inv) => {
        if (extractLocalDateString(getInvoiceAccountingDate(inv)) === iso) {
          const f = calculateInvoiceFinancials(inv);
          daySales += f.realizedSale;
          dayProfit += f.realizedProfit;
          dayCost += f.realizedCost;
          dayCount += 1;
        }
      });

      filteredManualConsignments.forEach(({ manualProfit, saleDate }) => {
        if (saleDate === iso) {
          daySales += manualProfit;
          dayProfit += manualProfit;
          dayCount += 1;
        }
      });

      filteredTransfers.forEach((bt) => {
        if (extractLocalDateString(bt.date) === iso) {
          const f = calculateTransferFinancials(bt);
          daySales += f.realizedSale;
          dayProfit += f.realizedProfit;
          dayCost += f.realizedCost;
          dayCount += 1;
        }
      });

      filteredExpenses.forEach((e) => {
        if (extractLocalDateString(e.date) === iso) {
          dayExpenses += e.amount || 0;
        }
      });

      filteredCreditNotes.forEach((n) => {
        if (extractLocalDateString(n.date || n.createdAt) === iso) {
          const total = Math.max(0, Number(n.totalAmount) || 0);
          const vat = Math.max(0, Number(n.vatAmount) || 0);
          const base = Math.max(
            0,
            typeof n.taxableAmount === 'number' && !isNaN(n.taxableAmount)
              ? n.taxableAmount
              : +(total - vat).toFixed(3)
          );
          daySales -= total;
          dayProfit -= base;
        }
      });

      points.push({
        dateIso: iso,
        label,
        shortDay,
        sales: +daySales.toFixed(3),
        profit: +dayProfit.toFixed(3),
        cost: +dayCost.toFixed(3),
        expenses: +dayExpenses.toFixed(3),
        count: dayCount,
      });
    }

    return points;
  }, [filteredInvoices, filteredManualConsignments, filteredTransfers, filteredExpenses, filteredCreditNotes, selectedPeriod, isBn]);

  // Max value for spline wave chart scaling
  const maxWaveMetric = useMemo(() => {
    const vals = timelinePoints.map((p) => (dailyChartsToggle ? p.sales : Math.max(0, p.profit)));
    const maxVal = Math.max(...vals, 0);
    return maxVal > 0 ? maxVal * 1.2 : 0;
  }, [timelinePoints, dailyChartsToggle]);

  const maxTimelineSales = useMemo(() => {
    return Math.max(...timelinePoints.map((p) => p.sales), 0);
  }, [timelinePoints]);

  // Peak day/month in timeline
  const peakPoint = useMemo(() => {
    if (timelinePoints.length === 0) return null;
    let peak = timelinePoints[0];
    timelinePoints.forEach((p) => {
      const val = dailyChartsToggle ? p.sales : p.profit;
      const peakVal = dailyChartsToggle ? peak.sales : peak.profit;
      if (val > peakVal) peak = p;
    });
    const peakVal = dailyChartsToggle ? peak.sales : peak.profit;
    return peakVal > 0 ? peak : null;
  }, [timelinePoints, dailyChartsToggle]);

  // Helper to build clamped cubic spline SVG path so curves never dip under baseline
  const buildSmoothCurve = (
    values: number[],
    width: number,
    height: number,
    padX: number,
    padY: number,
    maxScale: number
  ) => {
    const n = values.length;
    const baseY = height - padY;
    if (n === 0) return { linePath: '', areaPath: '', coords: [] as { x: number; y: number }[] };

    const effectiveMax = maxScale > 0 ? maxScale : 1;
    const getX = (idx: number) => padX + (idx / Math.max(n - 1, 1)) * (width - padX * 2);
    const getY = (val: number) =>
      maxScale > 0 ? Math.max(padY * 0.5, baseY - (Math.max(0, val) / effectiveMax) * (baseY - padY)) : baseY;

    const coords = values.map((v, idx) => ({ x: getX(idx), y: getY(v) }));

    if (coords.length === 1) {
      const c = coords[0];
      return {
        linePath: `M ${padX} ${c.y} L ${width - padX} ${c.y}`,
        areaPath: `M ${padX} ${c.y} L ${width - padX} ${c.y} L ${width - padX} ${baseY} L ${padX} ${baseY} Z`,
        coords,
      };
    }

    let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i === 0 ? i : i - 1];
      const p1 = coords[i];
      const p2 = coords[i + 1];
      const p3 = coords[i + 2] || p2;

      const cp1x = p1.x + (p2.x - p0.x) / 6;
      const cp1y = Math.min(baseY, Math.max(padY * 0.4, p1.y + (p2.y - p0.y) / 6));
      const cp2x = p2.x - (p3.x - p1.x) / 6;
      const cp2y = Math.min(baseY, Math.max(padY * 0.4, p2.y - (p3.y - p1.y) / 6));

      linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
    }

    const first = coords[0];
    const last = coords[coords.length - 1];
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${baseY.toFixed(1)} L ${first.x.toFixed(1)} ${baseY.toFixed(1)} Z`;

    return { linePath, areaPath, coords };
  };

  // Build SVG cubic spline path for Card 3 timeline wave
  const waveSplineSvg = useMemo(() => {
    const vals = timelinePoints.map((p) => (dailyChartsToggle ? p.sales : Math.max(0, p.profit)));
    const curve = buildSmoothCurve(vals, 640, 180, 40, 25, maxWaveMetric);
    return {
      linePath: curve.linePath,
      areaPath: curve.areaPath,
      coordinates: curve.coords.map((c, idx) => ({
        x: c.x,
        y: c.y,
        point: timelinePoints[idx],
      })),
    };
  }, [timelinePoints, maxWaveMetric, dailyChartsToggle]);

  // Harmonic Flow SVG curves (Card 6): real Turnover, Profit, Cost trajectories
  const harmonicFlowSvg = useMemo(() => {
    const recent = timelinePoints.slice(-14);
    const sharedMax = Math.max(
      ...recent.flatMap((p) => [p.sales, Math.max(0, p.profit), p.cost]),
      0
    );
    const salesCurve = buildSmoothCurve(
      recent.map((p) => p.sales),
      300,
      120,
      12,
      18,
      sharedMax > 0 ? sharedMax * 1.1 : 0
    );
    const profitCurve = buildSmoothCurve(
      recent.map((p) => Math.max(0, p.profit)),
      300,
      120,
      12,
      18,
      sharedMax > 0 ? sharedMax * 1.1 : 0
    );
    const costCurve = buildSmoothCurve(
      recent.map((p) => p.cost),
      300,
      120,
      12,
      18,
      sharedMax > 0 ? sharedMax * 1.1 : 0
    );
    return {
      hasData: sharedMax > 0,
      salesPath: salesCurve.linePath,
      profitPath: profitCurve.linePath,
      costPath: costCurve.linePath,
    };
  }, [timelinePoints]);

  // Dual Pulse SVG curves (Card 7): real Expenses vs Sales trajectories
  const dualPulseSvg = useMemo(() => {
    const recent = timelinePoints.slice(-14);
    const sharedMax = Math.max(...recent.flatMap((p) => [p.sales, p.expenses]), 0);
    const expCurve = buildSmoothCurve(
      recent.map((p) => p.expenses),
      360,
      80,
      14,
      10,
      sharedMax > 0 ? sharedMax * 1.1 : 0
    );
    const revCurve = buildSmoothCurve(
      recent.map((p) => p.sales),
      360,
      80,
      14,
      10,
      sharedMax > 0 ? sharedMax * 1.1 : 0
    );
    return {
      hasData: sharedMax > 0,
      expPath: expCurve.linePath,
      revPath: revCurve.linePath,
    };
  }, [timelinePoints]);

  // Growth Steps SVG cumulative path (Card 9): real cumulative sales over timeline
  const growthStepsSvg = useMemo(() => {
    const width = 300;
    const height = 100;
    const padX = 14;
    const baseY = 82;
    const topY = 14;

    if (timelinePoints.length === 0) {
      return {
        hasData: false,
        linePath: `M ${padX} ${baseY} L ${width - padX} ${baseY}`,
        areaPath: '',
        endX: width - padX,
        endY: baseY,
      };
    }

    let running = 0;
    const cumulative = timelinePoints.map((p) => {
      running += p.sales;
      return running;
    });
    const maxCum = Math.max(...cumulative, 0);

    if (maxCum <= 0) {
      return {
        hasData: false,
        linePath: `M ${padX} ${baseY} L ${width - padX} ${baseY}`,
        areaPath: '',
        endX: width - padX,
        endY: baseY,
      };
    }

    const n = cumulative.length;
    const pts = cumulative.map((val, idx) => {
      const x = padX + (idx / Math.max(n - 1, 1)) * (width - padX * 2);
      const y = baseY - (val / maxCum) * (baseY - topY);
      return { x, y };
    });

    const linePath = pts
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
      .join(' ');
    const last = pts[pts.length - 1];
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${baseY} L ${pts[0].x.toFixed(1)} ${baseY} Z`;

    return {
      hasData: true,
      linePath,
      areaPath,
      endX: last.x,
      endY: last.y,
    };
  }, [timelinePoints]);

  // Max value for capsule bar chart scaling
  const maxCapsuleSales = useMemo(() => {
    if (realCategoryList.length === 0) return 0;
    return Math.max(...realCategoryList.map((c) => c.sales), 0);
  }, [realCategoryList]);

  // Helper for Card Header Month | Year Interactive Switcher
  const renderCardPeriodToggle = () => (
    <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-[10.5px]">
      <button
        type="button"
        onClick={() => setSelectedPeriod('month')}
        className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
          selectedPeriod === 'month'
            ? 'bg-blue-600 text-white font-bold shadow-2xs'
            : 'text-slate-500 hover:text-slate-800 font-medium'
        }`}
      >
        {isBn ? 'মাস' : 'Month'}
      </button>
      <button
        type="button"
        onClick={() => setSelectedPeriod('year')}
        className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
          selectedPeriod === 'year'
            ? 'bg-blue-600 text-white font-bold shadow-2xs'
            : 'text-slate-500 hover:text-slate-800 font-medium'
        }`}
      >
        {isBn ? 'বছর' : 'Year'}
      </button>
    </div>
  );

  // Activity Speed dynamic ruler scale (Card 2)
  const speedScaleMax = useMemo(() => {
    return Math.max(100, Math.ceil(realFinancials.totalOrders / 50) * 50);
  }, [realFinancials.totalOrders]);
  const speedTicks = useMemo(() => {
    const step = speedScaleMax / 10;
    return Array.from({ length: 11 }, (_, i) => Math.round(i * step));
  }, [speedScaleMax]);
  const speedPercent = Math.min(100, Math.max(0, (realFinancials.totalOrders / speedScaleMax) * 100));

  return (
    <div className={`space-y-6 ${className}`}>
      {/* =========================================================================
          TOP COMMAND STRIP: Clean Modern Bright Style & Filter Controls
          ========================================================================= */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-600 to-cyan-500 flex items-center justify-center text-white shadow-md shadow-blue-500/25">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-black text-slate-800 tracking-tight">
                {titlePrefix ? `${titlePrefix} ` : ''}
                {isBn ? 'ভিজ্যুয়াল আর্থিক ও বিক্রয় বিশ্লেষণ' : 'Visual Sales & Revenue Analysis'}
              </h3>
              <span className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200/80">
                {dateRangeLabel}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isBn
                ? 'শতভাগ সত্য ও রিয়েল ডাটাবেজ হিসাব — কোনো ডেমো বা কাল্পনিক সংখ্যা নেই'
                : '100% Real Live Computed Database Records — Zero Mock Figures'}
            </p>
          </div>
        </div>

        {/* Real Live Metrics Strip & Period Switcher */}
        <div className="flex flex-wrap items-center gap-2 self-stretch md:self-auto justify-end">
          {/* Period Selector Tabs */}
          <div className="flex items-center bg-slate-100/80 p-1 rounded-2xl border border-slate-200/80 text-xs shadow-2xs">
            <button
              type="button"
              onClick={() => setSelectedPeriod('7d')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                selectedPeriod === '7d'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? '৭ দিন' : '7 Days'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedPeriod('30d')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                selectedPeriod === '30d'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? '৩০ দিন' : '30 Days'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedPeriod('month')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                selectedPeriod === 'month'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'চলতি মাস' : 'Month'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedPeriod('year')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                selectedPeriod === 'year'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'বছর' : 'Year'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedPeriod('all')}
              className={`px-3 py-1.5 rounded-xl font-bold transition-all cursor-pointer ${
                selectedPeriod === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'সব রেকর্ড' : 'All Time'}
            </button>
          </div>
        </div>
      </div>

      {/* =========================================================================
          ROW 1: TRIO CARDS (Matching Top Row of User Image)
          1. Capsule Fluid Bar Chart with Summary Table
          2. Transaction Speedometer & Volume Scale Slider
          3. Top Spline Curve Area Wave with Hover Tooltip
          ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* CARD 1: Capsule Level Indicator Fluid Bars */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Categories</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            {/* Real Items Mini Summary Table (Matching Screenshot Table Header) */}
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <thead>
                  <tr className="text-slate-400 font-semibold border-b border-slate-100">
                    <th className="pb-1.5 font-medium">Direction</th>
                    <th className="pb-1.5 text-center font-medium">Qty</th>
                    <th className="pb-1.5 text-right font-medium">Sales</th>
                    <th className="pb-1.5 text-right font-medium">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {realCategoryList.slice(0, 3).map((cat, idx) => (
                    <tr key={idx} className="text-slate-700">
                      <td className="py-1 font-semibold truncate max-w-[90px]">{cat.name}</td>
                      <td className="py-1 text-center font-mono text-slate-500">{cat.qty}</td>
                      <td className="py-1 text-right font-mono font-bold text-blue-600">
                        {formatCurrency(cat.sales, settings.currency)}
                      </td>
                      <td className="py-1 text-right font-mono text-emerald-600 font-bold">{cat.percent}%</td>
                    </tr>
                  ))}
                  {realCategoryList.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-2 text-center text-slate-400 text-xs italic">
                        No transactions recorded in this period
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Capsule Vertical Fluid Bar Tanks */}
            <div className="mt-6 pt-2 flex items-end justify-between gap-1.5 h-36">
              {(realCategoryList.length > 0 ? realCategoryList.slice(0, 10) : [
                { name: 'POS', sales: 0, percent: 0 },
                { name: 'Service', sales: 0, percent: 0 },
                { name: 'bKash', sales: 0, percent: 0 },
                { name: 'BD', sales: 0, percent: 0 },
                { name: 'Local', sales: 0, percent: 0 },
              ]).map((cat, idx) => {
                const fillPercent =
                  cat.sales > 0 && maxCapsuleSales > 0
                    ? Math.min(100, Math.max(8, (cat.sales / maxCapsuleSales) * 100))
                    : 0;
                return (
                  <div key={idx} className="flex-1 flex flex-col items-center group relative h-full">
                    {/* Tooltip on hover */}
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-8 bg-slate-900 text-white text-[10px] py-0.5 px-2 rounded-lg pointer-events-none whitespace-nowrap z-20 shadow-md">
                      {cat.name}: {formatCurrency(cat.sales, settings.currency)} ({cat.percent}%)
                    </div>

                    {/* Capsule Pill Bar with tick dashes */}
                    <div className="w-full max-w-[24px] h-full rounded-full border-2 border-slate-200/90 p-[2px] bg-slate-50 relative flex flex-col justify-end overflow-hidden">
                      {/* Left and Right tick notches on the capsule */}
                      <div className="absolute inset-y-1.5 left-0.5 w-[3px] flex flex-col justify-between py-1 z-10 pointer-events-none opacity-40">
                        {[...Array(6)].map((_, t) => (
                          <div key={t} className="w-full h-[1.5px] bg-slate-400 rounded-full" />
                        ))}
                      </div>
                      <div className="absolute inset-y-1.5 right-0.5 w-[3px] flex flex-col justify-between py-1 z-10 pointer-events-none opacity-40">
                        {[...Array(6)].map((_, t) => (
                          <div key={t} className="w-full h-[1.5px] bg-slate-400 rounded-full" />
                        ))}
                      </div>

                      {/* Fluid fill inside capsule */}
                      {fillPercent > 0 && (
                        <div
                          className="w-full rounded-full bg-gradient-to-t from-blue-700 via-blue-500 to-cyan-400 transition-all duration-700"
                          style={{ height: `${fillPercent}%` }}
                        />
                      )}
                    </div>

                    {/* Mini category label */}
                    <span className="text-[9.5px] font-bold text-slate-400 mt-1 truncate max-w-[44px]" title={cat.name}>
                      {cat.name.split(' ')[0]}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Real Category Tanks</span>
            <span className="font-mono font-bold text-blue-600">
              {formatCurrency(realFinancials.totalSales, settings.currency)}
            </span>
          </div>
        </div>

        {/* CARD 2: Transaction Velocity Speedometer & Ruler Slider */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Activity Speed</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            <p className="text-xs text-slate-500 mt-3">
              Live customer transaction velocity & order completion frequency index
            </p>

            {/* Ruler Scale with Dynamic Indicator Bubble */}
            <div className="mt-8 px-2">
              {/* Upper Ruler Tick Numbers */}
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-2">
                {speedTicks.map((num, idx) => {
                  const step = speedScaleMax / 10;
                  const isNearest = Math.abs(realFinancials.totalOrders - num) <= step / 2;
                  return (
                    <span key={idx} className={isNearest ? 'font-bold text-blue-600' : ''}>
                      {num}
                    </span>
                  );
                })}
              </div>

              {/* Tick Lines */}
              <div className="flex items-end justify-between px-1 h-6 relative">
                {speedTicks.map((num, idx) => {
                  const step = speedScaleMax / 10;
                  const isCurrent = Math.abs(realFinancials.totalOrders - num) <= step / 2;
                  return (
                    <div key={idx} className="flex flex-col items-center">
                      <div
                        className={`w-0.5 ${
                          isCurrent ? 'h-6 bg-blue-600' : 'h-3.5 bg-slate-300'
                        } rounded-full`}
                      />
                    </div>
                  );
                })}

                {/* Floating Blue Indicator Bubble (Dynamically positioned) */}
                <div
                  className="absolute -top-3 -translate-x-1/2 min-w-8 h-8 px-1.5 rounded-full bg-blue-600 text-white text-xs font-black flex items-center justify-center shadow-lg shadow-blue-500/40 ring-4 ring-blue-100 transition-all duration-700"
                  style={{ left: `${speedPercent}%` }}
                >
                  {realFinancials.totalOrders}
                </div>
              </div>

              {/* Lower Gradient Progress Bar */}
              <div className="mt-8 relative h-7 rounded-xl bg-slate-100 overflow-hidden p-1 flex items-center">
                {realFinancials.totalOrders > 0 ? (
                  <div
                    className="h-full rounded-lg bg-gradient-to-r from-cyan-400 via-blue-500 to-blue-600 flex items-center justify-center text-white text-[10px] font-bold shadow-xs transition-all duration-700"
                    style={{
                      width: `${Math.min(100, Math.max(22, speedPercent))}%`,
                    }}
                  >
                    <span className="truncate px-2">{realFinancials.totalOrders} Transactions</span>
                  </div>
                ) : (
                  <div className="w-full text-center text-[10.5px] font-bold text-slate-500">
                    0 Transactions
                  </div>
                )}
              </div>
            </div>

            {/* 3 Real Metric Badges */}
            <div className="mt-7 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="bg-blue-50/70 p-2.5 rounded-2xl border border-blue-100">
                <div className="text-[10px] text-slate-500 uppercase font-medium">Orders</div>
                <div className="text-sm font-black text-blue-700 font-mono mt-0.5">
                  {realFinancials.totalOrders}
                </div>
              </div>
              <div className="bg-emerald-50/70 p-2.5 rounded-2xl border border-emerald-100">
                <div className="text-[10px] text-slate-500 uppercase font-medium">Paid Rate</div>
                <div className="text-sm font-black text-emerald-700 font-mono mt-0.5">
                  {realFinancials.paidRate}%
                </div>
              </div>
              <div className="bg-purple-50/70 p-2.5 rounded-2xl border border-purple-100">
                <div className="text-[10px] text-slate-500 uppercase font-medium">Avg Order</div>
                <div className="text-xs font-black text-purple-700 font-mono mt-1 truncate">
                  {realFinancials.totalOrders > 0
                    ? formatCurrency(realFinancials.totalSales / realFinancials.totalOrders, settings.currency)
                    : formatCurrency(0, settings.currency)}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Cash Sales Share</span>
            <span className="font-mono font-bold text-slate-700">{realFinancials.cashShare}%</span>
          </div>
        </div>

        {/* CARD 3: Spline Curved Area Wave with Peak Callout (Top Right in Screenshot) */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Revenue Curve</span>
              </div>

              {/* Right Toggle & Mode Label */}
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 text-xs text-slate-600">
                  <span className="text-[11px] font-semibold">
                    {dailyChartsToggle ? 'Sales Curve' : 'Profit Curve'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDailyChartsToggle(!dailyChartsToggle)}
                    aria-label="Toggle Sales vs Profit Curve"
                    className={`w-8 h-4.5 rounded-full transition-colors relative cursor-pointer ${
                      dailyChartsToggle ? 'bg-blue-600' : 'bg-emerald-500'
                    }`}
                  >
                    <div
                      className={`w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                        dailyChartsToggle ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>

            {/* Floating Top Metric Pill */}
            <div className="mt-3 flex items-center justify-between flex-wrap gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-800 text-xs font-bold shadow-2xs">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  {realFinancials.grossProfit >= 0 ? '+' : ''}
                  {formatCurrency(realFinancials.grossProfit, settings.currency)} profit
                </span>
                <span className="text-slate-400 font-normal">|</span>
                <span className="text-blue-700">
                  {formatCurrency(realFinancials.totalSales, settings.currency)} sales
                </span>
              </div>

              {hoveredPoint && (
                <div className="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                  {hoveredPoint.label}:{' '}
                  {formatCurrency(dailyChartsToggle ? hoveredPoint.sales : hoveredPoint.profit, settings.currency)}
                </div>
              )}
            </div>

            {/* Spline Wave SVG Canvas */}
            <div className="mt-4 relative h-44 w-full">
              <svg viewBox="0 0 640 180" className="w-full h-full overflow-visible">
                <defs>
                  <linearGradient id="splineCyanGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={dailyChartsToggle ? '#06b6d4' : '#10b981'} stopOpacity="0.38" />
                    <stop offset="70%" stopColor={dailyChartsToggle ? '#3b82f6' : '#059669'} stopOpacity="0.10" />
                    <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {/* Horizontal reference grid lines */}
                <line x1="40" y1="30" x2="600" y2="30" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="40" y1="80" x2="600" y2="80" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="40" y1="130" x2="600" y2="130" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                <line x1="40" y1="155" x2="600" y2="155" stroke="#cbd5e1" strokeWidth="1.2" />

                {/* Shaded Area Fill */}
                {waveSplineSvg.areaPath && (
                  <path d={waveSplineSvg.areaPath} fill="url(#splineCyanGrad)" />
                )}

                {/* Spline Curve Stroke */}
                {waveSplineSvg.linePath && (
                  <path
                    d={waveSplineSvg.linePath}
                    fill="none"
                    stroke={dailyChartsToggle ? '#0284c7' : '#059669'}
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Data Node Dots */}
                {waveSplineSvg.coordinates.map((c, idx) => {
                  const isPeak = peakPoint && c.point.dateIso === peakPoint.dateIso;
                  return (
                    <g
                      key={idx}
                      className="cursor-pointer"
                      onMouseEnter={() =>
                        setHoveredPoint({
                          label: c.point.label,
                          sales: c.point.sales,
                          profit: c.point.profit,
                        })
                      }
                      onMouseLeave={() => setHoveredPoint(null)}
                    >
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={isPeak ? 5.5 : 3.2}
                        fill="#ffffff"
                        stroke={isPeak ? '#ef4444' : dailyChartsToggle ? '#0284c7' : '#059669'}
                        strokeWidth="2.2"
                      />
                      {isPeak && (
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r={9}
                          fill="none"
                          stroke="#ef4444"
                          strokeWidth="1.5"
                          opacity="0.5"
                        />
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Sparse non-overlapping X-Axis Labels */}
              <div className="flex justify-between px-6 -mt-2 text-[10px] font-mono text-slate-400">
                {(() => {
                  const stride = Math.max(1, Math.ceil(timelinePoints.length / 8));
                  return timelinePoints
                    .filter((_, idx) => idx % stride === 0 || idx === timelinePoints.length - 1)
                    .map((p, idx) => (
                      <span key={idx} className="truncate max-w-[44px] text-center">
                        {p.shortDay}
                      </span>
                    ));
                })()}
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>
              Peak {selectedPeriod === 'year' || selectedPeriod === 'all' ? 'Month' : 'Day'}:{' '}
              {peakPoint ? peakPoint.label : 'N/A'}
            </span>
            <span className="font-mono font-bold text-emerald-600">
              +{formatCurrency(
                peakPoint ? (dailyChartsToggle ? peakPoint.sales : peakPoint.profit) : 0,
                settings.currency
              )}
            </span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          ROW 2: TRIO CARDS (Matching Middle Row of User Image)
          4. Pinpoint Lollipop Node Bar Chart (Blue & Green stems)
          5. Radial Orbit Circular Gauge with Details Panel
          6. Multi-Wave Harmonic Flow Ribbon
          ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* CARD 4: Pinpoint Lollipop Stem Bar Chart */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Lollipop Stems</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            <p className="text-xs text-slate-500 mt-2.5">
              Alternating royal blue and emerald green stems with real period sales nodes
            </p>

            {/* Lollipop Stems Grid */}
            <div className="mt-6 flex items-end justify-between gap-2 h-44 px-2 border-b border-slate-200 pb-2">
              {(timelinePoints.length > 0 ? timelinePoints.slice(-8) : []).map((pt, idx) => {
                const isGreen = idx % 2 === 1;
                const heightPercent =
                  pt.sales > 0 && maxTimelineSales > 0
                    ? Math.min(100, Math.max(10, (pt.sales / maxTimelineSales) * 100))
                    : 0;
                return (
                  <div key={idx} className="flex-1 flex flex-col items-center group relative h-full justify-end">
                    {/* Hover Tooltip */}
                    <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute -top-8 bg-slate-900 text-white text-[10px] py-0.5 px-2 rounded-lg pointer-events-none whitespace-nowrap z-20 shadow-md">
                      {pt.label}: {formatCurrency(pt.sales, settings.currency)}
                    </div>

                    {/* Concentric Circle Node on Top */}
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center shadow-sm transition-transform group-hover:scale-125 z-10 ${
                        heightPercent > 0 ? '-mb-1' : 'mb-0.5'
                      } ${
                        isGreen
                          ? 'border-2 border-emerald-500 bg-white'
                          : 'border-2 border-blue-600 bg-white'
                      }`}
                    >
                      <div
                        className={`w-2.5 h-2.5 rounded-full ${
                          isGreen ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                      />
                    </div>

                    {/* Vertical Stem Rod (Only draws height when sales > 0) */}
                    {heightPercent > 0 && (
                      <div
                        className={`w-1.5 rounded-full transition-all duration-700 ${
                          isGreen ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ height: `${heightPercent}%` }}
                      />
                    )}

                    {/* X Label */}
                    <span className="text-[9.5px] font-mono text-slate-400 mt-1.5 truncate max-w-full">
                      {pt.shortDay}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Stem Sales Range</span>
            <span className="font-mono font-bold text-slate-800">
              0 — {formatCurrency(maxTimelineSales, settings.currency)}
            </span>
          </div>
        </div>

        {/* CARD 5: Radial Orbit Circular Gauge with Details Grid */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Orbit Gauge</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            {/* Split Content: Left Radial Gauge + Right Details Grid */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              {/* Left Circular Gauge */}
              <div className="relative w-36 h-36 mx-auto flex items-center justify-center">
                <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                  {/* Outer Dotted Orbit Track */}
                  <circle
                    cx="50"
                    cy="50"
                    r="44"
                    fill="none"
                    stroke="#e2e8f0"
                    strokeWidth="1.5"
                    strokeDasharray="2 3"
                  />
                  {/* Inner Track */}
                  <circle
                    cx="50"
                    cy="50"
                    r="36"
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth="6"
                  />
                  {/* Active Profit Margin Arc (Zero-accurate) */}
                  <circle
                    cx="50"
                    cy="50"
                    r="36"
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth="6.5"
                    strokeDasharray="226"
                    strokeDashoffset={226 - (226 * Math.min(100, Math.max(0, realFinancials.grossMargin))) / 100}
                    strokeOpacity={realFinancials.grossMargin > 0 ? 1 : 0}
                    strokeLinecap="round"
                    className="transition-all duration-1000"
                  />
                  {/* Green sub-arc for Net Margin */}
                  <circle
                    cx="50"
                    cy="50"
                    r="28"
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="4"
                    strokeDasharray="175"
                    strokeDashoffset={175 - (175 * Math.min(100, Math.max(0, realFinancials.netMargin))) / 100}
                    strokeOpacity={realFinancials.netMargin > 0 ? 1 : 0}
                    strokeLinecap="round"
                    className="transition-all duration-1000"
                  />
                </svg>

                {/* Center Callout */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-xl font-black text-slate-800 font-mono">
                    {realFinancials.grossMargin}%
                  </span>
                  <span className="text-[9.5px] uppercase font-bold text-slate-400">
                    Gross Margin
                  </span>
                </div>
              </div>

              {/* Right Details Grid with Explicit Ratio Labels */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1 mb-1">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  <span>Details</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div className="bg-blue-50/80 px-2 py-1 rounded-xl border border-blue-200/60 text-center">
                    <div className="text-[8.5px] font-bold uppercase text-blue-500 tracking-wide">Gross</div>
                    <div className="font-mono font-bold text-blue-700 text-xs">
                      {realFinancials.grossMargin >= 0 ? '+' : ''}{realFinancials.grossMargin}%
                    </div>
                  </div>
                  <div className="bg-emerald-50/80 px-2 py-1 rounded-xl border border-emerald-200/60 text-center">
                    <div className="text-[8.5px] font-bold uppercase text-emerald-500 tracking-wide">Net</div>
                    <div className="font-mono font-bold text-emerald-700 text-xs">
                      {realFinancials.netMargin >= 0 ? '+' : ''}{realFinancials.netMargin}%
                    </div>
                  </div>
                  <div className="bg-purple-50/80 px-2 py-1 rounded-xl border border-purple-200/60 text-center">
                    <div className="text-[8.5px] font-bold uppercase text-purple-500 tracking-wide">Paid</div>
                    <div className="font-mono font-bold text-purple-700 text-xs">
                      {realFinancials.paidRate}%
                    </div>
                  </div>
                  <div className="bg-cyan-50/80 px-2 py-1 rounded-xl border border-cyan-200/60 text-center">
                    <div className="text-[8.5px] font-bold uppercase text-cyan-600 tracking-wide">Cash</div>
                    <div className="font-mono font-bold text-cyan-700 text-xs">
                      {realFinancials.cashShare}%
                    </div>
                  </div>
                  <div className="bg-amber-50/80 px-2 py-1 rounded-xl border border-amber-200/60 text-center">
                    <div className="text-[8.5px] font-bold uppercase text-amber-600 tracking-wide">COGS</div>
                    <div className="font-mono font-bold text-amber-700 text-xs">
                      {realFinancials.costRate}%
                    </div>
                  </div>
                  <div className="bg-rose-50/80 px-2 py-1 rounded-xl border border-rose-200/60 text-center">
                    <div className="text-[8.5px] font-bold uppercase text-rose-500 tracking-wide">Expense</div>
                    <div className="font-mono font-bold text-rose-700 text-xs">
                      {realFinancials.totalSales > 0 ? ((realFinancials.totalExpenses / realFinancials.totalSales) * 100).toFixed(1) : 0}%
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMilestoneKey(null);
                      setShowDetailsModal(true);
                    }}
                    className="w-full py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer text-center"
                  >
                    View Details
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Operating Net Margin</span>
            <span className={`font-mono font-bold ${realFinancials.netMargin >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {realFinancials.netMargin >= 0 ? '+' : ''}{realFinancials.netMargin}%
            </span>
          </div>
        </div>

        {/* CARD 6: Multi-Series Trend Flow (Turnover, Profit, Cost) */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Harmonic Flow</span>
              </div>
              <button
                type="button"
                onClick={() => setDailyChartsToggle(!dailyChartsToggle)}
                className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <span className="text-[10.5px] font-medium">Live curves</span>
                <div className={`w-2 h-2 rounded-full ${harmonicFlowSvg.hasData ? 'bg-emerald-500' : 'bg-slate-300'}`} />
              </button>
            </div>

            <p className="text-xs text-slate-500 mt-2.5">
              Real database trajectories comparing Turnover, Gross Profit &amp; Cost
            </p>

            {/* Real Computed Multi-Curve SVG + Non-overlapping Legend */}
            <div className="mt-4 flex items-center gap-3">
              <div className="flex-1 relative h-36">
                <svg viewBox="0 0 300 120" className="w-full h-full overflow-visible">
                  <line x1="12" y1="102" x2="288" y2="102" stroke="#e2e8f0" strokeWidth="1" />
                  <line x1="12" y1="60" x2="288" y2="60" stroke="#f1f5f9" strokeWidth="1" strokeDasharray="3 3" />
                  {harmonicFlowSvg.salesPath && (
                    <path
                      d={harmonicFlowSvg.salesPath}
                      fill="none"
                      stroke="#ec4899"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      opacity={harmonicFlowSvg.hasData ? 0.9 : 0.4}
                    />
                  )}
                  {harmonicFlowSvg.profitPath && (
                    <path
                      d={harmonicFlowSvg.profitPath}
                      fill="none"
                      stroke="#06b6d4"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      opacity={harmonicFlowSvg.hasData ? 0.9 : 0.4}
                    />
                  )}
                  {harmonicFlowSvg.costPath && (
                    <path
                      d={harmonicFlowSvg.costPath}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth="2"
                      strokeDasharray="4 4"
                      strokeLinecap="round"
                      opacity={harmonicFlowSvg.hasData ? 0.8 : 0.35}
                    />
                  )}
                </svg>
              </div>

              {/* Right Legend Indicators with Real Figures */}
              <div className="shrink-0 space-y-2 text-[10px] font-mono">
                <div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-pink-500" />
                    <span className="text-slate-500">01 Turnover</span>
                  </div>
                  <div className="pl-3.5 font-bold text-slate-700">
                    {formatCurrency(realFinancials.totalSales, settings.currency)}
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full bg-cyan-500" />
                    <span className="text-slate-500">02 Profit</span>
                  </div>
                  <div className="pl-3.5 font-bold text-emerald-700">
                    {formatCurrency(realFinancials.grossProfit, settings.currency)}
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <div className="w-2 h-2 rounded-full border-2 border-blue-500" />
                    <span className="text-slate-500">03 Cost</span>
                  </div>
                  <div className="pl-3.5 font-bold text-blue-700">
                    {formatCurrency(realFinancials.totalCost, settings.currency)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Harmonic Turnover</span>
            <span className="font-mono font-bold text-blue-600">
              {formatCurrency(realFinancials.totalSales, settings.currency)}
            </span>
          </div>
        </div>
      </div>

      {/* =========================================================================
          ROW 3: BOTTOM TRIO CARDS (Matching Bottom Row of User Image)
          7. Dual-Line Pulse Wave (Red vs Blue with real timestamps)
          8. 4 Radial Milestone Progress Rings (01, 02, 03, 04)
          9. Stepped Slope Growth Area Chart
          ========================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* CARD 7: Dual-Line Pulse Wave */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Dual Pulse</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            {/* Real Expenses vs Revenue Curves */}
            <div className="mt-6 relative h-36 w-full flex flex-col justify-between">
              {/* Red Expenses Badge */}
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-rose-50 text-rose-600 border border-rose-200">
                  Exp: {formatCurrency(realFinancials.totalExpenses, settings.currency)}
                </span>
                <span className="text-[10px] text-slate-400 font-medium">
                  {filteredExpenses.length} exp / {realFinancials.totalOrders} ord
                </span>
              </div>

              {/* Wave SVG */}
              <svg viewBox="0 0 360 80" className="w-full h-20 overflow-visible">
                <line x1="14" y1="70" x2="346" y2="70" stroke="#e2e8f0" strokeWidth="1" />
                {dualPulseSvg.expPath && (
                  <path
                    d={dualPulseSvg.expPath}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={dualPulseSvg.hasData ? 0.9 : 0.45}
                  />
                )}
                {dualPulseSvg.revPath && (
                  <path
                    d={dualPulseSvg.revPath}
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={dualPulseSvg.hasData ? 0.9 : 0.45}
                  />
                )}
              </svg>

              {/* Blue Revenue Badge */}
              <div className="flex items-center justify-end">
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-200">
                  Rev: {formatCurrency(realFinancials.totalSales, settings.currency)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Net Balance Offset</span>
            <span
              className={`font-mono font-bold ${
                realFinancials.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {realFinancials.netProfit >= 0 ? '+' : ''}
              {formatCurrency(realFinancials.netProfit, settings.currency)}
            </span>
          </div>
        </div>

        {/* CARD 8: 4 Radial Milestone Progress Rings (01, 02, 03, 04) */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Milestones</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            {/* 4 Rings Grid (01, 02, 03, 04) */}
            <div className="mt-5 grid grid-cols-2 gap-4">
              {/* Ring 01: Paid Rate */}
              <div className="flex items-center gap-3">
                <div className="relative w-14 h-14 shrink-0">
                  <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                    <circle cx="18" cy="18" r="14" fill="none" stroke="#f1f5f9" strokeWidth="3" />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#2563eb"
                      strokeWidth="3.2"
                      strokeDasharray="88"
                      strokeDashoffset={88 - (88 * Math.min(100, Math.max(0, realFinancials.paidRate))) / 100}
                      strokeOpacity={realFinancials.paidRate > 0 ? 1 : 0}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-slate-800 font-mono">
                    {realFinancials.paidRate}%
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-black text-blue-600">01</span>
                    <span className="text-[10px] font-bold text-slate-600 truncate">Paid Rate</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                    {realFinancials.totalOrders} orders
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMilestoneKey('paid');
                      setShowDetailsModal(true);
                    }}
                    title="View Paid Rate Details"
                    className="w-5 h-5 rounded-md bg-blue-50 text-blue-600 hover:bg-blue-100 flex items-center justify-center mt-1 cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Ring 02: Gross Margin */}
              <div className="flex items-center gap-3">
                <div className="relative w-14 h-14 shrink-0">
                  <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                    <circle cx="18" cy="18" r="14" fill="none" stroke="#f1f5f9" strokeWidth="3" />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#06b6d4"
                      strokeWidth="3.2"
                      strokeDasharray="88"
                      strokeDashoffset={88 - (88 * Math.min(100, Math.max(0, realFinancials.grossMargin))) / 100}
                      strokeOpacity={realFinancials.grossMargin > 0 ? 1 : 0}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-slate-800 font-mono">
                    {realFinancials.grossMargin}%
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-black text-cyan-600">02</span>
                    <span className="text-[10px] font-bold text-slate-600 truncate">Margin</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                    {formatCurrency(realFinancials.grossProfit, settings.currency)}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMilestoneKey('margin');
                      setShowDetailsModal(true);
                    }}
                    title="View Gross Margin Details"
                    className="w-5 h-5 rounded-md bg-cyan-50 text-cyan-600 hover:bg-cyan-100 flex items-center justify-center mt-1 cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Ring 03: Cash Share */}
              <div className="flex items-center gap-3">
                <div className="relative w-14 h-14 shrink-0">
                  <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                    <circle cx="18" cy="18" r="14" fill="none" stroke="#f1f5f9" strokeWidth="3" />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="3.2"
                      strokeDasharray="88"
                      strokeDashoffset={88 - (88 * Math.min(100, Math.max(0, realFinancials.cashShare))) / 100}
                      strokeOpacity={realFinancials.cashShare > 0 ? 1 : 0}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-slate-800 font-mono">
                    {realFinancials.cashShare}%
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-black text-emerald-600">03</span>
                    <span className="text-[10px] font-bold text-slate-600 truncate">Cash</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                    {realFinancials.cashShare}% share
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMilestoneKey('cash');
                      setShowDetailsModal(true);
                    }}
                    title="View Cash Share Details"
                    className="w-5 h-5 rounded-md bg-emerald-50 text-emerald-600 hover:bg-emerald-100 flex items-center justify-center mt-1 cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Ring 04: Net Retention */}
              <div className="flex items-center gap-3">
                <div className="relative w-14 h-14 shrink-0">
                  <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                    <circle cx="18" cy="18" r="14" fill="none" stroke="#f1f5f9" strokeWidth="3" />
                    <circle
                      cx="18"
                      cy="18"
                      r="14"
                      fill="none"
                      stroke="#8b5cf6"
                      strokeWidth="3.2"
                      strokeDasharray="88"
                      strokeDashoffset={88 - (88 * Math.min(100, Math.max(0, realFinancials.netMargin))) / 100}
                      strokeOpacity={realFinancials.netMargin > 0 ? 1 : 0}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black text-slate-800 font-mono">
                    {realFinancials.netMargin}%
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-black text-purple-600">04</span>
                    <span className="text-[10px] font-bold text-slate-600 truncate">Net Rate</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                    {formatCurrency(realFinancials.netProfit, settings.currency)}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMilestoneKey('net');
                      setShowDetailsModal(true);
                    }}
                    title="View Net Margin Details"
                    className="w-5 h-5 rounded-md bg-purple-50 text-purple-600 hover:bg-purple-100 flex items-center justify-center mt-1 cursor-pointer"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Milestones Real Target</span>
            <span className="font-mono font-bold text-blue-600">
              {realFinancials.totalOrders > 0 ? 'Active Live' : 'Standby'}
            </span>
          </div>
        </div>

        {/* CARD 9: Cumulative Growth Area Chart (Real Running Total) */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 border border-blue-100 shadow-sm flex flex-col justify-between">
          <div>
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-800 tracking-tight">Analysis</span>
                <span className="text-[11px] font-bold text-slate-400">/ Growth Steps</span>
              </div>
              {renderCardPeriodToggle()}
            </div>

            {/* Real Cumulative Sales Area Chart */}
            <div className="mt-5 relative h-36 w-full">
              <svg viewBox="0 0 300 100" className="w-full h-full overflow-visible">
                <defs>
                  <linearGradient id="stepGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
                  </linearGradient>
                </defs>

                <line x1="14" y1="82" x2="286" y2="82" stroke="#e2e8f0" strokeWidth="1" />

                {growthStepsSvg.areaPath && (
                  <path d={growthStepsSvg.areaPath} fill="url(#stepGrad)" />
                )}

                <path
                  d={growthStepsSvg.linePath}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={growthStepsSvg.hasData ? 1 : 0.45}
                />

                <circle
                  cx={growthStepsSvg.endX}
                  cy={growthStepsSvg.endY}
                  r="4"
                  fill="#ffffff"
                  stroke="#2563eb"
                  strokeWidth="2"
                />
                {growthStepsSvg.hasData && (
                  <line
                    x1={growthStepsSvg.endX}
                    y1={growthStepsSvg.endY}
                    x2={growthStepsSvg.endX}
                    y2="82"
                    stroke="#cbd5e1"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                )}
              </svg>

              {/* Peak Margin Badge */}
              <div className="absolute right-4 top-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                <TrendingUp className="w-3 h-3 text-emerald-600" />
                <span>{realFinancials.grossMargin >= 0 ? '+' : ''}{realFinancials.grossMargin}% Margin</span>
              </div>
            </div>
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Cumulative Sales</span>
            <span className="font-mono font-bold text-blue-600">
              {formatCurrency(realFinancials.totalSales, settings.currency)}
            </span>
          </div>
        </div>
      </div>

      {/* DETAILS BREAKDOWN MODAL (Opened from Orbit Gauge "View Details" or Milestone arrows) */}
      {showDetailsModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowDetailsModal(false)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto shadow-2xl border border-slate-200 p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-black text-slate-900">
                    {isBn ? 'বিস্তারিত আর্থিক বিশ্লেষণ' : 'Financial Analysis Breakdown'}
                  </span>
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    {dateRangeLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeMilestoneKey === 'paid'
                    ? 'Paid Invoice & Order Completion Focus'
                    : activeMilestoneKey === 'margin'
                    ? 'Gross Profit & Margin Focus'
                    : activeMilestoneKey === 'cash'
                    ? 'Cash Collection Share Focus'
                    : activeMilestoneKey === 'net'
                    ? 'Operating Net Profit Focus'
                    : 'Complete Live Sales, Cost, Expense & Product Breakdown'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDetailsModal(false)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-blue-50 border border-blue-100">
                <div className="text-slate-500 font-semibold">Total Sales</div>
                <div className="text-base font-black text-blue-700 font-mono mt-1">
                  {formatCurrency(realFinancials.totalSales, settings.currency)}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-100">
                <div className="text-slate-500 font-semibold">COGS Cost</div>
                <div className="text-base font-black text-amber-700 font-mono mt-1">
                  {formatCurrency(realFinancials.totalCost, settings.currency)}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-100">
                <div className="text-slate-500 font-semibold">Gross Profit</div>
                <div className="text-base font-black text-emerald-700 font-mono mt-1">
                  {formatCurrency(realFinancials.grossProfit, settings.currency)}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-rose-50 border border-rose-100">
                <div className="text-slate-500 font-semibold">Shop Expenses</div>
                <div className="text-base font-black text-rose-700 font-mono mt-1">
                  -{formatCurrency(realFinancials.totalExpenses, settings.currency)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">POS &amp; Services</span>
                <span className="font-mono font-bold text-slate-800 text-sm">
                  {formatCurrency(realFinancials.invoiceSales, settings.currency)}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-slate-500 block">Remittance &amp; Recharge</span>
                <span className="font-mono font-bold text-slate-800 text-sm">
                  {formatCurrency(realFinancials.transferSales, settings.currency)}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 col-span-2 sm:col-span-1">
                <span className="text-slate-500 block">Operating Net Profit</span>
                <span className={`font-mono font-black text-sm ${realFinancials.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {realFinancials.netProfit >= 0 ? '+' : ''}
                  {formatCurrency(realFinancials.netProfit, settings.currency)} ({realFinancials.netMargin}%)
                </span>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 mb-2">
                Top Categories &amp; Products ({realTopProducts.length})
              </h4>
              {realTopProducts.length === 0 ? (
                <div className="p-4 rounded-2xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
                  No product sales recorded in this period
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                  {realTopProducts.map((p, idx) => (
                    <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between text-xs bg-white">
                      <div className="min-w-0 pr-3">
                        <div className="font-bold text-slate-800 truncate">{p.name}</div>
                        <div className="text-[10.5px] text-slate-400">
                          {p.category} • Qty: {p.qty}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono">
                        <div className="font-bold text-blue-700">
                          {formatCurrency(p.sales, settings.currency)}
                        </div>
                        <div className="text-[10px] text-emerald-600 font-semibold">{p.percent}%</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
