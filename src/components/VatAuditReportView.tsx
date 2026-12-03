import React, { useState, useMemo } from 'react';
import {
  Percent,
  Calendar,
  Filter,
  Download,
  Printer,
  Search,
  CheckCircle2,
  AlertCircle,
  Building2,
  ArrowUpRight,
  ArrowDownLeft,
  DollarSign,
  FileText,
  ShoppingBag,
  Clock,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldCheck,
  TrendingUp,
  X,
  ExternalLink,
  Settings,
  Scale,
  Minus,
  HelpCircle,
  Check,
  FileSpreadsheet,
} from 'lucide-react';
import {
  CreditDebitNote,
  CustomerRecord,
  Invoice,
  PartySupplierRecord,
  PurchaseRecord,
  ShopExpense,
  ShopSettings,
} from '../types';
import { Language } from '../utils/i18n';
import { formatCurrency, formatDateTime, getCurrencyDecimals, getShopCountryLabels, sanitizePdfText } from '../utils/helpers';
import { extractLocalDateString, formatLocalDateIso } from '../utils/calculations';
import { rsAlert } from './RSDialog';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportWorkbookToExcel } from '../utils/excelExport';

interface VatAuditReportViewProps {
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  expenses?: ShopExpense[];
  parties?: PartySupplierRecord[];
  customers?: CustomerRecord[];
  creditDebitNotes?: CreditDebitNote[];
  settings: ShopSettings;
  language?: Language;
  onViewInvoice?: (invoice: Invoice) => void;
  onNavigateToSettings?: () => void;
}

export type VatPeriodFilter =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'q1'
  | 'q2'
  | 'q3'
  | 'q4'
  | 'custom';

export interface UnifiedVatAuditRow {
  id: string;
  refNo: string;
  type: 'sale' | 'purchase' | 'expense_vat' | 'credit_note' | 'debit_note';
  date: string;
  partyName: string;
  partyPhone?: string;
  partyVatTrn?: string;
  paymentMethod: string;
  paymentStatus: string;
  auditStatusBadge?: 'Returned' | 'Refunded' | 'Partial Return' | 'Partial Refund';
  returnedOrRefundedAmount?: number;
  originalGrossTotal?: number;
  statusNote?: string;
  taxableBase: number;
  vatRatePercent: number;
  vatAmount: number;
  grossTotal: number;
  itemCount: number;
  rawInvoice?: Invoice;
  rawPurchase?: PurchaseRecord;
  rawExpense?: ShopExpense;
  rawNote?: CreditDebitNote;
}

export const VatAuditReportView: React.FC<VatAuditReportViewProps> = ({
  invoices = [],
  purchases = [],
  expenses = [],
  parties = [],
  customers = [],
  creditDebitNotes = [],
  settings,
  language = 'en',
  onViewInvoice,
  onNavigateToSettings,
}) => {
  const isBn = language === 'bn';
  const countryLabels = getShopCountryLabels(settings);
  const isBD = countryLabels.isBD;
  const currencySymbol = settings.currency || countryLabels.defaultCurrency;
  const decimals = getCurrencyDecimals(currencySymbol);
  const isVatEnabled = Boolean(settings.enableVat);
  const defaultRate = typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : countryLabels.defaultVatRate;
  const vatTrn = settings.vatAccountNumber || (isBD ? 'Not Set' : '200004097700002');
  const crNo = settings.crNumber || (isBD ? 'Not Set' : '40977-09');

  // Filters State
  const [periodFilter, setPeriodFilter] = useState<VatPeriodFilter>('this_month');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sales' | 'purchases'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTransaction, setSelectedTransaction] = useState<UnifiedVatAuditRow | null>(null);
  const [showNbrReturnBreakdown, setShowNbrReturnBreakdown] = useState(false);

  // Custom date bounds (YYYY-MM-DD)
  const currentYear = new Date().getFullYear();
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateIso(d);
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => {
    return formatLocalDateIso(new Date());
  });

  // Calculate Date Bounds based on periodFilter
  const { startDate, endDate, periodLabelBn, periodLabelEn } = useMemo(() => {
    const now = new Date();
    const todayStr = formatLocalDateIso(now);

    if (periodFilter === 'today') {
      return {
        startDate: todayStr,
        endDate: todayStr,
        periodLabelBn: 'আজকের ভ্যাট অডিট',
        periodLabelEn: "Today's VAT Audit",
      };
    }

    if (periodFilter === 'yesterday') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = formatLocalDateIso(y);
      return {
        startDate: yStr,
        endDate: yStr,
        periodLabelBn: 'গতকালের ভ্যাট অডিট',
        periodLabelEn: "Yesterday's VAT Audit",
      };
    }

    if (periodFilter === 'this_week') {
      const d = new Date();
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday
      const monday = new Date(d.setDate(diff));
      return {
        startDate: formatLocalDateIso(monday),
        endDate: todayStr,
        periodLabelBn: 'এই সপ্তাহের ভ্যাট অডিট',
        periodLabelEn: 'This Week VAT Audit',
      };
    }

    if (periodFilter === 'this_month') {
      const start = formatLocalDateIso(new Date(now.getFullYear(), now.getMonth(), 1));
      return {
        startDate: start,
        endDate: todayStr,
        periodLabelBn: 'এই মাসের ভ্যাট অডিট (বর্তমান মাস)',
        periodLabelEn: 'This Month VAT Audit',
      };
    }

    if (periodFilter === 'last_month') {
      const start = formatLocalDateIso(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      const end = formatLocalDateIso(new Date(now.getFullYear(), now.getMonth(), 0));
      return {
        startDate: start,
        endDate: end,
        periodLabelBn: 'গত মাসের ভ্যাট অডিট',
        periodLabelEn: 'Last Month VAT Audit',
      };
    }

    // Bahrain NBR Quarters
    if (periodFilter === 'q1') {
      return {
        startDate: `${currentYear}-01-01`,
        endDate: `${currentYear}-03-31`,
        periodLabelBn: `১ম ত্রৈমাসিক (Q1: ১ জানু - ৩১ মার্চ ${currentYear})`,
        periodLabelEn: `Quarter 1 (Q1: Jan 1 - Mar 31, ${currentYear})`,
      };
    }

    if (periodFilter === 'q2') {
      return {
        startDate: `${currentYear}-04-01`,
        endDate: `${currentYear}-06-30`,
        periodLabelBn: `২য় ত্রৈমাসিক (Q2: ১ এপ্রিল - ৩০ জুন ${currentYear})`,
        periodLabelEn: `Quarter 2 (Q2: Apr 1 - Jun 30, ${currentYear})`,
      };
    }

    if (periodFilter === 'q3') {
      return {
        startDate: `${currentYear}-07-01`,
        endDate: `${currentYear}-09-30`,
        periodLabelBn: `৩য় ত্রৈমাসিক (Q3: ১ জুলাই - ৩০ সেপ্টে ${currentYear})`,
        periodLabelEn: `Quarter 3 (Q3: Jul 1 - Sep 30, ${currentYear})`,
      };
    }

    if (periodFilter === 'q4') {
      return {
        startDate: `${currentYear}-10-01`,
        endDate: `${currentYear}-12-31`,
        periodLabelBn: `৪র্থ ত্রৈমাসিক (Q4: ১ অক্টো - ৩১ ডিসে ${currentYear})`,
        periodLabelEn: `Quarter 4 (Q4: Oct 1 - Dec 31, ${currentYear})`,
      };
    }

    // Custom
    return {
      startDate: customStartDate,
      endDate: customEndDate,
      periodLabelBn: `কাস্টম সময়কাল (${customStartDate} থেকে ${customEndDate})`,
      periodLabelEn: `Custom Period (${customStartDate} to ${customEndDate})`,
    };
  }, [periodFilter, customStartDate, customEndDate, currentYear]);

  // Customer & Supplier VAT TRN Lookup Helpers
  const customerTrnLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const byPhone = new Map<string, string>();
    const byName = new Map<string, string>();
    customers.forEach((c) => {
      const trn = (c.vatTrn || '').trim();
      if (!trn) return;
      if (c.id) byId.set(c.id, trn);
      const pDigits = (c.phone || '').replace(/\D/g, '');
      if (pDigits.length >= 6) byPhone.set(pDigits.slice(-8), trn);
      const nKey = (c.name || '').trim().toLowerCase();
      if (nKey) byName.set(nKey, trn);
    });
    return { byId, byPhone, byName };
  }, [customers]);

  const supplierTrnLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const byPhone = new Map<string, string>();
    const byName = new Map<string, string>();
    parties.forEach((p) => {
      const trn = (p.vatTrn || '').trim();
      if (!trn) return;
      if (p.id) byId.set(p.id, trn);
      const pDigits = (p.phone || '').replace(/\D/g, '');
      if (pDigits.length >= 6) byPhone.set(pDigits.slice(-8), trn);
      const nKey = (p.name || '').trim().toLowerCase();
      if (nKey) byName.set(nKey, trn);
    });
    purchases.forEach((pur) => {
      const trn = (pur.supplierVatTrn || '').trim();
      if (!trn) return;
      const pDigits = (pur.supplierPhone || '').replace(/\D/g, '');
      if (pDigits.length >= 6 && !byPhone.has(pDigits.slice(-8))) byPhone.set(pDigits.slice(-8), trn);
      const nKey = (pur.supplierName || '').trim().toLowerCase();
      if (nKey && !byName.has(nKey)) byName.set(nKey, trn);
    });
    return { byId, byPhone, byName };
  }, [parties, purchases]);

  const resolvePartyTrn = (
    role: 'customer' | 'supplier',
    explicitTrn?: string,
    id?: string,
    phone?: string,
    name?: string
  ): string | undefined => {
    if (explicitTrn && explicitTrn.trim()) return explicitTrn.trim();
    const mapSet = role === 'customer' ? customerTrnLookup : supplierTrnLookup;
    if (id && mapSet.byId.has(id)) return mapSet.byId.get(id);
    const pDigits = (phone || '').replace(/\D/g, '');
    if (pDigits.length >= 6 && mapSet.byPhone.has(pDigits.slice(-8))) {
      return mapSet.byPhone.get(pDigits.slice(-8));
    }
    const nKey = (name || '').trim().toLowerCase();
    if (nKey && mapSet.byName.has(nKey)) return mapSet.byName.get(nKey);
    return undefined;
  };

  // Transform Invoices into Unified Audit Rows (keep Returned & Refunded invoices visible with Return/Refund badge)
  const salesAuditRows: UnifiedVatAuditRow[] = useMemo(() => {
    const rows: UnifiedVatAuditRow[] = [];
    invoices.forEach((inv) => {
      if (inv.invoiceStatus === 'Cancelled') {
        return;
      }
      const origGross = Number(inv.originalTotal ?? inv.total) || 0;
      let taxAmt = Number(inv.tax) || 0;
      let gross = Number(inv.total) || 0;
      let auditStatusBadge: UnifiedVatAuditRow['auditStatusBadge'] | undefined;
      let returnedOrRefundedAmount = 0;
      let statusNote = inv.returnReason || undefined;

      if (inv.invoiceStatus === 'Returned') {
        returnedOrRefundedAmount = origGross || Math.max(0, Number(inv.refundAmount) || 0);
        gross = 0;
        taxAmt = 0;
        auditStatusBadge = 'Returned';
        statusNote = inv.returnReason || 'Return / Refund';
      } else if (inv.invoiceStatus === 'Refunded') {
        const refund = Math.max(
          0,
          typeof inv.financialRefundAmount === 'number'
            ? inv.financialRefundAmount
            : Number(inv.refundAmount) || 0
        );
        returnedOrRefundedAmount = refund;
        if (refund >= gross - 0.001) {
          gross = 0;
          taxAmt = 0;
          auditStatusBadge = 'Refunded';
        } else {
          const remainRatio = gross > 0 ? Math.max(0, (gross - refund) / gross) : 0;
          gross = +(gross - refund).toFixed(3);
          taxAmt = +(taxAmt * remainRatio).toFixed(3);
          auditStatusBadge = 'Partial Refund';
        }
        statusNote = inv.returnReason || 'Refunded';
      } else if (inv.invoiceStatus === 'Partially Returned') {
        returnedOrRefundedAmount = Math.max(0, origGross - gross, Number(inv.refundAmount) || 0);
        auditStatusBadge = 'Partial Return';
        statusNote = inv.returnReason || 'Partial Return';
      }

      const base = Math.max(0, +(gross - taxAmt).toFixed(3));
      const rate = taxAmt > 0 && base > 0 ? +((taxAmt / base) * 100).toFixed(1) : 0;

      rows.push({
        id: inv.id,
        refNo: inv.id,
        type: 'sale',
        date: inv.date || new Date().toISOString(),
        partyName: inv.customerName || 'Walk-in Customer',
        partyPhone: inv.customerPhone,
        partyVatTrn: resolvePartyTrn('customer', inv.customerVatTrn, undefined, inv.customerPhone, inv.customerName),
        paymentMethod: inv.paymentMethod || 'Cash',
        paymentStatus: auditStatusBadge || inv.paymentStatus || 'Paid',
        auditStatusBadge,
        returnedOrRefundedAmount: returnedOrRefundedAmount > 0 ? +returnedOrRefundedAmount.toFixed(3) : undefined,
        originalGrossTotal: auditStatusBadge ? +origGross.toFixed(3) : undefined,
        statusNote,
        taxableBase: base,
        vatRatePercent: rate,
        vatAmount: taxAmt,
        grossTotal: gross,
        itemCount: inv.items?.length || 1,
        rawInvoice: inv,
      });
    });
    return rows;
  }, [invoices, defaultRate, customerTrnLookup]);

  // Transform Purchases into Unified Audit Rows
  const purchaseAuditRows: UnifiedVatAuditRow[] = useMemo(() => {
    return purchases.map((pur) => {
      let totalItemTax = 0;
      if (pur.items && pur.items.length > 0) {
        pur.items.forEach((it) => {
          if (typeof it.taxAmount === 'number' && !isNaN(it.taxAmount)) {
            totalItemTax += Math.max(0, it.taxAmount);
            return;
          }
          const itemTaxRaw = Number(it.tax) || 0;
          if (itemTaxRaw > 0) {
            if (itemTaxRaw <= 100) {
              const lineTotal = Number(it.totalCost) || 0;
              if (lineTotal > 0) {
                totalItemTax += +((lineTotal * itemTaxRaw) / (100 + itemTaxRaw)).toFixed(3);
              } else {
                totalItemTax += +((it.buyPrice * it.quantity * itemTaxRaw) / 100).toFixed(3);
              }
            } else {
              totalItemTax += itemTaxRaw;
            }
          }
        });
      }
      totalItemTax = +totalItemTax.toFixed(3);

      const gross = Number(pur.totalAmount) || 0;
      const base = Math.max(0, +(gross - totalItemTax).toFixed(3));
      const rate = totalItemTax > 0 && base > 0 ? +((totalItemTax / base) * 100).toFixed(1) : 0;

      return {
        id: pur.id,
        refNo: pur.billNumber || pur.supplierInvoiceNo || pur.id,
        type: 'purchase',
        date: pur.date || pur.createdAt || new Date().toISOString(),
        partyName: pur.supplierName || 'General Supplier',
        partyPhone: pur.supplierPhone,
        partyVatTrn: resolvePartyTrn('supplier', pur.supplierVatTrn, undefined, pur.supplierPhone, pur.supplierName),
        paymentMethod: pur.paymentMethod || 'Cash',
        paymentStatus: pur.paymentStatus || 'Paid',
        taxableBase: base,
        vatRatePercent: rate,
        vatAmount: totalItemTax,
        grossTotal: gross,
        itemCount: pur.items?.length || 1,
        rawPurchase: pur,
      };
    });
  }, [purchases, defaultRate, supplierTrnLookup]);

  // Transform Recoverable Input VAT Shop Expenses (Rent, Telecom, Courier, Utilities with Tax Bill)
  const expenseAuditRows: UnifiedVatAuditRow[] = useMemo(() => {
    return expenses
      .filter((e) => e && (Number(e.vatAmount) || 0) > 0)
      .map((e) => {
        const vatAmt = +Math.max(0, Number(e.vatAmount) || 0).toFixed(3);
        const gross = +Math.max(0, Number(e.amount) || 0).toFixed(3);
        const base = +(
          typeof e.taxableAmount === 'number' && !isNaN(e.taxableAmount)
            ? Math.max(0, e.taxableAmount)
            : Math.max(0, gross - vatAmt)
        ).toFixed(3);
        const rate =
          typeof e.vatRatePercent === 'number' && !isNaN(e.vatRatePercent)
            ? e.vatRatePercent
            : vatAmt > 0 && base > 0
            ? +((vatAmt / base) * 100).toFixed(1)
            : defaultRate;
        const vendorName = (e.supplierName || e.title || 'Operating Expense').trim();
        return {
          id: e.id,
          refNo: (e.receiptRef || '').trim() || e.id,
          type: 'expense_vat',
          date: e.date || e.createdAt || new Date().toISOString(),
          partyName: vendorName,
          partyVatTrn: resolvePartyTrn('supplier', e.supplierVatTrn, undefined, undefined, vendorName),
          paymentMethod: e.paymentMethod || 'Cash',
          paymentStatus: 'Input VAT Expense',
          statusNote: e.category ? `${e.category} · ${e.title}` : e.title,
          taxableBase: base,
          vatRatePercent: rate,
          vatAmount: vatAmt,
          grossTotal: gross,
          itemCount: 1,
          rawExpense: e,
        };
      });
  }, [expenses, defaultRate, supplierTrnLookup]);

  // Transform Active Credit & Debit Notes into Unified Audit Rows
  const noteAuditRows: UnifiedVatAuditRow[] = useMemo(() => {
    return creditDebitNotes
      .filter((n) => n && n.status !== 'cancelled')
      .map((n) => {
        const isCredit = n.noteType === 'credit';
        const base = +Math.max(0, Number(n.taxableAmount) || 0).toFixed(3);
        const vatAmt = +Math.max(0, Number(n.vatAmount) || 0).toFixed(3);
        const gross = +Math.max(0, Number(n.totalAmount) || base + vatAmt).toFixed(3);
        const rate = vatAmt > 0 && base > 0 ? +((vatAmt / base) * 100).toFixed(1) : Number(n.vatRatePercent) || 0;
        return {
          id: n.id,
          refNo: n.noteNumber || n.id,
          type: isCredit ? 'credit_note' : 'debit_note',
          date: n.date || n.createdAt || new Date().toISOString(),
          partyName: n.partyName,
          partyPhone: n.partyPhone,
          partyVatTrn: resolvePartyTrn(
            isCredit ? 'customer' : 'supplier',
            undefined,
            n.partyId,
            n.partyPhone,
            n.partyName
          ),
          paymentMethod:
            n.settlementMode === 'bank'
              ? 'Bank Transfer'
              : n.settlementMode === 'cash'
              ? 'Cash'
              : 'Due Adjust',
          paymentStatus: isCredit ? 'Credit Note' : 'Debit Note',
          statusNote: n.reason || (n.referenceId ? `Ref: ${n.referenceId}` : undefined),
          taxableBase: base,
          vatRatePercent: rate,
          vatAmount: vatAmt,
          grossTotal: gross,
          itemCount: 1,
          rawNote: n,
        };
      });
  }, [creditDebitNotes, customerTrnLookup, supplierTrnLookup]);

  const getSignedVatImpact = (r: UnifiedVatAuditRow): number => {
    if (r.type === 'sale') return r.vatAmount;
    if (r.type === 'credit_note') return -r.vatAmount;
    if (r.type === 'purchase' || r.type === 'expense_vat') return -r.vatAmount;
    return r.vatAmount; // debit_note reduces input VAT credit -> +net payable
  };

  // Combined & Filtered Audit Rows
  const filteredRows = useMemo(() => {
    let combined: UnifiedVatAuditRow[] = [];
    if (typeFilter === 'all') {
      combined = [...salesAuditRows, ...purchaseAuditRows, ...expenseAuditRows, ...noteAuditRows];
    } else if (typeFilter === 'sales') {
      combined = [...salesAuditRows, ...noteAuditRows.filter((n) => n.type === 'credit_note')];
    } else {
      combined = [...purchaseAuditRows, ...expenseAuditRows, ...noteAuditRows.filter((n) => n.type === 'debit_note')];
    }

    // Filter by date range
    combined = combined.filter((r) => {
      const rowDate = extractLocalDateString(r.date) || r.date.slice(0, 10);
      return rowDate >= startDate && rowDate <= endDate;
    });

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      combined = combined.filter(
        (r) =>
          r.refNo.toLowerCase().includes(q) ||
          r.partyName.toLowerCase().includes(q) ||
          (r.partyPhone && r.partyPhone.toLowerCase().includes(q)) ||
          (r.partyVatTrn && r.partyVatTrn.toLowerCase().includes(q)) ||
          (r.auditStatusBadge && r.auditStatusBadge.toLowerCase().includes(q))
      );
    }

    // Sort descending by date
    return combined.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [salesAuditRows, purchaseAuditRows, expenseAuditRows, noteAuditRows, typeFilter, startDate, endDate, searchQuery]);

  // Financial Metrics Summary (Only within selected date range)
  const metrics = useMemo(() => {
    const inPeriod = (r: UnifiedVatAuditRow) => {
      const d = extractLocalDateString(r.date) || r.date.slice(0, 10);
      return d >= startDate && d <= endDate;
    };

    const periodSales = salesAuditRows.filter(inPeriod);
    const periodPurchases = purchaseAuditRows.filter(inPeriod);
    const periodExpenses = expenseAuditRows.filter(inPeriod);
    const periodNotes = noteAuditRows.filter(inPeriod);

    const periodCreditNotes = periodNotes.filter((n) => n.type === 'credit_note');
    const periodDebitNotes = periodNotes.filter((n) => n.type === 'debit_note');

    const standardSales = periodSales.filter((r) => r.vatAmount > 0);
    const zeroRatedSales = periodSales.filter((r) => r.vatAmount <= 0);
    const standardPurchases = periodPurchases.filter((r) => r.vatAmount > 0);
    const zeroRatedPurchases = periodPurchases.filter((r) => r.vatAmount <= 0);

    const standardRatedTaxableSales = standardSales.reduce((acc, r) => acc + r.taxableBase, 0);
    const salesOutputVat = periodSales.reduce((acc, r) => acc + r.vatAmount, 0);
    const zeroRatedOrNonVatSales = zeroRatedSales.reduce((acc, r) => acc + r.taxableBase, 0);
    const creditNoteBaseAdjustment = periodCreditNotes.reduce((acc, r) => acc + r.taxableBase, 0);
    const creditNoteVatAdjustment = periodCreditNotes.reduce((acc, r) => acc + r.vatAmount, 0);

    const totalOutputVat = salesOutputVat - creditNoteVatAdjustment;
    const totalTaxableSales = Math.max(
      0,
      standardRatedTaxableSales + zeroRatedOrNonVatSales - creditNoteBaseAdjustment
    );
    const totalGrossSales = Math.max(
      0,
      periodSales.reduce((acc, r) => acc + r.grossTotal, 0) -
        periodCreditNotes.reduce((acc, r) => acc + r.grossTotal, 0)
    );

    const standardRatedTaxablePurchases = standardPurchases.reduce((acc, r) => acc + r.taxableBase, 0);
    const zeroRatedOrNonVatPurchases = zeroRatedPurchases.reduce((acc, r) => acc + r.taxableBase, 0);
    const purchasesInputVat = periodPurchases.reduce((acc, r) => acc + r.vatAmount, 0);
    const recoverableExpensesBase = periodExpenses.reduce((acc, r) => acc + r.taxableBase, 0);
    const recoverableExpensesVat = periodExpenses.reduce((acc, r) => acc + r.vatAmount, 0);
    const debitNoteBaseAdjustment = periodDebitNotes.reduce((acc, r) => acc + r.taxableBase, 0);
    const debitNoteVatAdjustment = periodDebitNotes.reduce((acc, r) => acc + r.vatAmount, 0);

    const totalInputVat = purchasesInputVat + recoverableExpensesVat - debitNoteVatAdjustment;
    const totalTaxablePurchases = Math.max(
      0,
      standardRatedTaxablePurchases + recoverableExpensesBase - debitNoteBaseAdjustment
    );
    const totalGrossPurchases = Math.max(
      0,
      periodPurchases.reduce((acc, r) => acc + r.grossTotal, 0) +
        periodExpenses.reduce((acc, r) => acc + r.grossTotal, 0) -
        periodDebitNotes.reduce((acc, r) => acc + r.grossTotal, 0)
    );

    // Net VAT Payable = Output VAT - Input VAT
    const netVatPayable = +(totalOutputVat - totalInputVat).toFixed(3);
    const vatRefundableCredit = netVatPayable < 0 ? +Math.abs(netVatPayable).toFixed(3) : 0;
    const returnRefundCount = periodSales.filter((r) => Boolean(r.auditStatusBadge)).length;

    return {
      standardRatedTaxableSales: +standardRatedTaxableSales.toFixed(3),
      standardRatedSalesCount: standardSales.length,
      zeroRatedOrNonVatSales: +zeroRatedOrNonVatSales.toFixed(3),
      zeroRatedSalesCount: zeroRatedSales.length,
      salesOutputVat: +salesOutputVat.toFixed(3),
      creditNoteBaseAdjustment: +creditNoteBaseAdjustment.toFixed(3),
      creditNoteVatAdjustment: +creditNoteVatAdjustment.toFixed(3),
      creditNoteCount: periodCreditNotes.length,
      totalOutputVat: +totalOutputVat.toFixed(3),
      totalTaxableSales: +totalTaxableSales.toFixed(3),
      totalGrossSales: +totalGrossSales.toFixed(3),
      salesCount: periodSales.length,
      returnRefundCount,

      standardRatedTaxablePurchases: +standardRatedTaxablePurchases.toFixed(3),
      standardRatedPurchasesCount: standardPurchases.length,
      zeroRatedOrNonVatPurchases: +zeroRatedOrNonVatPurchases.toFixed(3),
      zeroRatedPurchasesCount: zeroRatedPurchases.length,
      purchasesInputVat: +purchasesInputVat.toFixed(3),
      recoverableExpensesBase: +recoverableExpensesBase.toFixed(3),
      recoverableExpensesVat: +recoverableExpensesVat.toFixed(3),
      expensesCount: periodExpenses.length,
      debitNoteBaseAdjustment: +debitNoteBaseAdjustment.toFixed(3),
      debitNoteVatAdjustment: +debitNoteVatAdjustment.toFixed(3),
      debitNoteCount: periodDebitNotes.length,
      totalInputVat: +totalInputVat.toFixed(3),
      totalTaxablePurchases: +totalTaxablePurchases.toFixed(3),
      totalGrossPurchases: +totalGrossPurchases.toFixed(3),
      purchasesCount: periodPurchases.length + periodExpenses.length,
      notesCount: periodNotes.length,

      netVatPayable,
      vatRefundableCredit,
      totalTransactionCount:
        periodSales.length + periodPurchases.length + periodExpenses.length + periodNotes.length,
    };
  }, [salesAuditRows, purchaseAuditRows, expenseAuditRows, noteAuditRows, startDate, endDate]);

  const formatRowTypeLabel = (r: UnifiedVatAuditRow): string => {
    if (r.type === 'sale') {
      return r.auditStatusBadge ? `Sale (${r.auditStatusBadge})` : 'Sale (Output VAT)';
    }
    if (r.type === 'purchase') return 'Purchase (Input VAT)';
    if (r.type === 'expense_vat') return 'Expense (Input VAT)';
    if (r.type === 'credit_note') return 'Credit Note (-Output VAT)';
    return 'Debit Note (-Input VAT)';
  };

  // Export to CSV
  const handleExportCsv = () => {
    const headers = [
      'Ref / Tax Invoice No',
      'Transaction Type',
      'Date & Time',
      'Party (Customer / Supplier)',
      'Counterparty VAT TRN',
      'Phone',
      'Payment Mode',
      'Payment Status',
      `Taxable Base (${currencySymbol})`,
      'VAT Rate (%)',
      `VAT Amount (${currencySymbol})`,
      `Gross Total (${currencySymbol})`,
    ];

    const rows = filteredRows.map((r) => [
      `"${r.refNo}"`,
      formatRowTypeLabel(r),
      `"${formatDateTime(r.date)}"`,
      `"${r.partyName.replace(/"/g, '""')}"`,
      `"${r.partyVatTrn || ''}"`,
      `"${r.partyPhone || ''}"`,
      r.paymentMethod,
      r.paymentStatus,
      r.taxableBase.toFixed(decimals),
      `${r.vatRatePercent}%`,
      getSignedVatImpact(r).toFixed(decimals),
      r.grossTotal.toFixed(decimals),
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `${isBD ? 'BD' : 'Bahrain'}-NBR-VAT-Audit-${startDate}-to-${endDate}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportExcel = () => {
    exportWorkbookToExcel({
      filename: `${isBD ? 'BD' : 'Bahrain'}-NBR-VAT-Audit-${startDate}-to-${endDate}`,
      sheets: [
        {
          name: 'NBR VAT Return Summary',
          title: `${settings.shopName || 'SHOP'} - ${countryLabels.taxAuthorityShort} VAT Return & Audit Summary`,
          subtitle: `${countryLabels.regShort}: ${crNo} | ${countryLabels.taxShort}: ${vatTrn} | Period: ${startDate} to ${endDate}`,
          headers: ['Return Section / Line Item', `Taxable Base (${currencySymbol})`, `VAT Amount (${currencySymbol})`],
          rows: [
            ['Standard-Rated Domestic Sales', Number(metrics.standardRatedTaxableSales.toFixed(decimals)), Number(metrics.salesOutputVat.toFixed(decimals))],
            ['Zero-Rated / Non-VAT Sales', Number(metrics.zeroRatedOrNonVatSales.toFixed(decimals)), 0],
            ['Less: Sales Credit Notes / Adjustments', Number((-metrics.creditNoteBaseAdjustment).toFixed(decimals)), Number((-metrics.creditNoteVatAdjustment).toFixed(decimals))],
            ['TOTAL OUTPUT VAT DUE', Number(metrics.totalTaxableSales.toFixed(decimals)), Number(metrics.totalOutputVat.toFixed(decimals))],
            ['Standard-Rated Supplier Purchases (Stock)', Number(metrics.standardRatedTaxablePurchases.toFixed(decimals)), Number(metrics.purchasesInputVat.toFixed(decimals))],
            ['Recoverable Operating Expenses (Tax Bills)', Number(metrics.recoverableExpensesBase.toFixed(decimals)), Number(metrics.recoverableExpensesVat.toFixed(decimals))],
            ['Zero-Rated / Non-VAT Purchases', Number(metrics.zeroRatedOrNonVatPurchases.toFixed(decimals)), 0],
            ['Less: Purchase Debit Notes / Adjustments', Number((-metrics.debitNoteBaseAdjustment).toFixed(decimals)), Number((-metrics.debitNoteVatAdjustment).toFixed(decimals))],
            ['TOTAL RECOVERABLE INPUT VAT', Number(metrics.totalTaxablePurchases.toFixed(decimals)), Number(metrics.totalInputVat.toFixed(decimals))],
            [
              metrics.netVatPayable >= 0
                ? `NET VAT PAYABLE TO ${countryLabels.taxAuthorityShort}`
                : 'NET VAT REFUNDABLE / CARRY-FORWARD CREDIT',
              '',
              Number(metrics.netVatPayable.toFixed(decimals)),
            ],
            ['Gross Sales Turnover (Incl. VAT)', Number(metrics.totalGrossSales.toFixed(decimals)), ''],
            ['Return / Refund Invoices Count', metrics.returnRefundCount, ''],
            ['Total Audit Entries Exported', filteredRows.length, ''],
          ],
        },
        {
          name: 'VAT Transactions',
          headers: [
            'SL',
            'Ref / Bill No',
            'Type',
            'Date & Time',
            'Party (Customer / Supplier)',
            'Counterparty VAT TRN',
            'Phone',
            'Payment Mode',
            'Payment Status',
            `Taxable Base (${currencySymbol})`,
            'VAT Rate (%)',
            `VAT Impact (${currencySymbol})`,
            `Gross Total (${currencySymbol})`,
          ],
          rows: filteredRows.map((r, i) => [
            i + 1,
            r.refNo,
            formatRowTypeLabel(r),
            formatDateTime(r.date),
            r.partyName,
            r.partyVatTrn || '',
            r.partyPhone || '',
            r.paymentMethod,
            r.paymentStatus,
            Number(r.taxableBase.toFixed(decimals)),
            `${r.vatRatePercent}%`,
            Number(getSignedVatImpact(r).toFixed(decimals)),
            Number(r.grossTotal.toFixed(decimals)),
          ]),
          summaryRows: [[
            '',
            'TOTALS',
            `${filteredRows.length} entries`,
            '',
            '',
            '',
            '',
            '',
            '',
            Number(filteredRows.reduce((acc, r) => acc + (r.type === 'credit_note' ? -r.taxableBase : r.taxableBase), 0).toFixed(decimals)),
            isVatEnabled ? `${defaultRate}%` : '0%',
            Number(filteredRows.reduce((acc, r) => acc + getSignedVatImpact(r), 0).toFixed(decimals)),
            Number(filteredRows.reduce((acc, r) => acc + (r.type === 'credit_note' ? -r.grossTotal : r.grossTotal), 0).toFixed(decimals)),
          ]],
        },
      ],
    });
  };

  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Export to official PDF Statement
  const handleDownloadPdf = async () => {
    setIsGeneratingPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();

      // Top Navy Header Bar
      doc.setFillColor(15, 23, 42); // slate-900
      doc.rect(0, 0, pageWidth, 28, 'F');

      // Decorative Emerald Stripe
      doc.setFillColor(16, 185, 129); // emerald-500
      doc.rect(0, 0, pageWidth, 2.5, 'F');

      // Shop Name & Title
      const cleanShopName = sanitizePdfText(settings.shopName || 'BULBUL PHONES AND ELECTRONICS') || 'BULBUL PHONES AND ELECTRONICS';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(255, 255, 255);
      doc.text(cleanShopName, 14, 11);

      // Business & NBR Registration details
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225); // slate-300
      doc.text(
        `${countryLabels.regShort}: ${sanitizePdfText(crNo)}  |  ${countryLabels.taxShort}: ${sanitizePdfText(vatTrn)}${settings.tinNumber ? `  |  e-TIN: ${sanitizePdfText(settings.tinNumber)}` : ''}  |  Tel: ${sanitizePdfText(settings.phone || '')}  |  ${countryLabels.countryNameEn}`,
        14,
        17
      );
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(52, 211, 153); // emerald-400
      doc.text(
        isBD
          ? 'OFFICIAL BANGLADESH NBR (MUSHAK) VAT AUDIT & TAX RETURN STATEMENT'
          : 'OFFICIAL BAHRAIN NBR VAT AUDIT & TAX RETURN STATEMENT',
        14,
        23
      );

      // Period & Timestamps
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      doc.text(`Period: ${sanitizePdfText(startDate)} to ${sanitizePdfText(endDate)}`, pageWidth - 14, 11, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184); // slate-400
      doc.text(`Generated: ${sanitizePdfText(new Date().toLocaleString())}`, pageWidth - 14, 17, { align: 'right' });
      doc.text(`Status: ${isVatEnabled ? `VAT Active (${defaultRate}%)` : 'VAT OFF'}`, pageWidth - 14, 23, { align: 'right' });

      // KPI Summary Cards
      const startY = 32;
      const cardWidth = (pageWidth - 28 - 9) / 4;
      const cardHeight = 16;

      // Card 1: Output VAT
      doc.setFillColor(240, 253, 244);
      doc.setDrawColor(187, 247, 208);
      doc.roundedRect(14, startY, cardWidth, cardHeight, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(22, 101, 52);
      doc.text('1. OUTPUT VAT (SALES)', 17, startY + 5);
      doc.setFontSize(10);
      doc.setTextColor(5, 150, 105);
      doc.text(`+${metrics.totalOutputVat.toFixed(decimals)} ${currencySymbol}`, 17, startY + 10.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`${metrics.salesCount} sales invoices (${metrics.standardRatedSalesCount} VAT)`, 17, startY + 14);

      // Card 2: Input VAT
      const c2X = 14 + cardWidth + 3;
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(191, 219, 254);
      doc.roundedRect(c2X, startY, cardWidth, cardHeight, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(30, 64, 175);
      doc.text('2. INPUT VAT (PURCHASES & EXP)', c2X + 3, startY + 5);
      doc.setFontSize(10);
      doc.setTextColor(37, 99, 235);
      doc.text(`-${metrics.totalInputVat.toFixed(decimals)} ${currencySymbol}`, c2X + 3, startY + 10.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`${metrics.purchasesCount} input bills & expenses`, c2X + 3, startY + 14);

      // Card 3: Net VAT
      const c3X = c2X + cardWidth + 3;
      const isPayable = metrics.netVatPayable >= 0;
      doc.setFillColor(isPayable ? 254 : 240, isPayable ? 242 : 253, isPayable ? 242 : 244);
      doc.setDrawColor(isPayable ? 254 : 187, isPayable ? 202 : 247, isPayable ? 202 : 208);
      doc.roundedRect(c3X, startY, cardWidth, cardHeight, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(isPayable ? 153 : 22, isPayable ? 27 : 101, isPayable ? 27 : 52);
      doc.text(isPayable ? `3. NET VAT PAYABLE TO ${countryLabels.taxAuthorityShort}` : '3. NET VAT CREDIT / REFUNDABLE', c3X + 3, startY + 5);
      doc.setFontSize(10);
      doc.setTextColor(isPayable ? 185 : 5, isPayable ? 28 : 150, isPayable ? 28 : 105);
      doc.text(`${metrics.netVatPayable.toFixed(decimals)} ${currencySymbol}`, c3X + 3, startY + 10.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Output VAT - Input VAT', c3X + 3, startY + 14);

      // Card 4: Total Turnover
      const c4X = c3X + cardWidth + 3;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(c4X, startY, cardWidth, cardHeight, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(51, 65, 85);
      doc.text('4. GROSS SALES TURNOVER', c4X + 3, startY + 5);
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(`${metrics.totalGrossSales.toFixed(decimals)} ${currencySymbol}`, c4X + 3, startY + 10.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Total ${filteredRows.length} audit entries`, c4X + 3, startY + 14);

      // Official NBR VAT Return Summary Table (Auditor Filing Box Breakdown)
      const returnSummaryRows: (string | number)[][] = [
        [
          `Standard-Rated Domestic Sales (${isVatEnabled ? defaultRate : 0}%)`,
          metrics.standardRatedSalesCount,
          metrics.standardRatedTaxableSales.toFixed(decimals),
          `+${metrics.salesOutputVat.toFixed(decimals)}`,
        ],
        [
          'Zero-Rated / Non-VAT Sales (0%)',
          metrics.zeroRatedSalesCount,
          metrics.zeroRatedOrNonVatSales.toFixed(decimals),
          (0).toFixed(decimals),
        ],
        [
          'Sales Credit Notes & Adjustments',
          metrics.creditNoteCount,
          metrics.creditNoteBaseAdjustment > 0 ? `-${metrics.creditNoteBaseAdjustment.toFixed(decimals)}` : (0).toFixed(decimals),
          metrics.creditNoteVatAdjustment > 0 ? `-${metrics.creditNoteVatAdjustment.toFixed(decimals)}` : (0).toFixed(decimals),
        ],
        [
          'Standard-Rated Stock Purchases (Input VAT)',
          metrics.standardRatedPurchasesCount,
          metrics.standardRatedTaxablePurchases.toFixed(decimals),
          `-${metrics.purchasesInputVat.toFixed(decimals)}`,
        ],
        [
          'Recoverable Operating Expenses (Tax Bills)',
          metrics.expensesCount,
          metrics.recoverableExpensesBase.toFixed(decimals),
          `-${metrics.recoverableExpensesVat.toFixed(decimals)}`,
        ],
        [
          'Zero-Rated / Non-VAT Purchases',
          metrics.zeroRatedPurchasesCount,
          metrics.zeroRatedOrNonVatPurchases.toFixed(decimals),
          (0).toFixed(decimals),
        ],
        [
          'Purchase Debit Notes & Adjustments',
          metrics.debitNoteCount,
          metrics.debitNoteBaseAdjustment > 0 ? `-${metrics.debitNoteBaseAdjustment.toFixed(decimals)}` : (0).toFixed(decimals),
          metrics.debitNoteVatAdjustment > 0 ? `+${metrics.debitNoteVatAdjustment.toFixed(decimals)}` : (0).toFixed(decimals),
        ],
      ];

      autoTable(doc, {
        startY: 51,
        head: [[
          `${countryLabels.taxAuthorityShort} VAT Return Filing Breakdown`,
          'Count',
          `Taxable Base (${currencySymbol})`,
          `Net VAT Impact (${currencySymbol})`,
        ]],
        body: returnSummaryRows,
        foot: [[
          isPayable
            ? `NET VAT PAYABLE TO ${countryLabels.taxAuthorityShort} (Output VAT - Input VAT)`
            : 'NET VAT REFUNDABLE / CARRY-FORWARD CREDIT',
          String(metrics.totalTransactionCount),
          `Sales: ${metrics.totalTaxableSales.toFixed(decimals)} | Input: ${metrics.totalTaxablePurchases.toFixed(decimals)}`,
          `${metrics.netVatPayable >= 0 ? '' : '-'}${Math.abs(metrics.netVatPayable).toFixed(decimals)} ${currencySymbol}`,
        ]],
        theme: 'grid',
        styles: {
          fontSize: 7.5,
          cellPadding: 1.7,
          textColor: [30, 41, 59],
        },
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5,
        },
        footStyles: {
          fillColor: isPayable ? [254, 242, 242] : [240, 253, 244],
          textColor: isPayable ? [153, 27, 27] : [22, 101, 52],
          fontStyle: 'bold',
          fontSize: 8,
        },
        columnStyles: {
          0: { cellWidth: 'auto', fontStyle: 'bold' },
          1: { cellWidth: 18, halign: 'center' },
          2: { cellWidth: 54, halign: 'right' },
          3: { cellWidth: 42, halign: 'right', fontStyle: 'bold' },
        },
        margin: { top: 51, right: 14, bottom: 20, left: 14 },
      });

      const registerStartY = ((doc as any).lastAutoTable?.finalY || 110) + 5;

      // AutoTable: Itemized VAT Audit Register
      const tableRows = filteredRows.map((r, i) => {
        const signedVat = getSignedVatImpact(r);
        const typeText =
          r.type === 'sale'
            ? r.auditStatusBadge
              ? `Sale (${r.auditStatusBadge})`
              : 'Sale (Output)'
            : r.type === 'purchase'
            ? 'Purchase (Input)'
            : r.type === 'expense_vat'
            ? 'Expense (Input)'
            : r.type === 'credit_note'
            ? 'Credit Note'
            : 'Debit Note';
        return [
          String(i + 1),
          sanitizePdfText(r.refNo),
          typeText,
          sanitizePdfText(formatDateTime(r.date)),
          sanitizePdfText(r.partyName) + (r.partyPhone ? ` (${sanitizePdfText(r.partyPhone)})` : ''),
          sanitizePdfText(r.partyVatTrn || '-'),
          sanitizePdfText(r.paymentMethod),
          r.taxableBase.toFixed(decimals),
          `${r.vatRatePercent}%`,
          `${signedVat >= 0 ? '+' : '-'}${Math.abs(signedVat).toFixed(decimals)}`,
          r.grossTotal.toFixed(decimals),
        ];
      });

      const footRow = [
        '',
        'TOTALS',
        '',
        '',
        '',
        '',
        '',
        filteredRows.reduce((acc, r) => acc + (r.type === 'credit_note' ? -r.taxableBase : r.taxableBase), 0).toFixed(decimals),
        isVatEnabled ? `${defaultRate}%` : '0%',
        filteredRows.reduce((acc, r) => acc + getSignedVatImpact(r), 0).toFixed(decimals),
        filteredRows.reduce((acc, r) => acc + (r.type === 'credit_note' ? -r.grossTotal : r.grossTotal), 0).toFixed(decimals),
      ];

      autoTable(doc, {
        startY: registerStartY,
        head: [[
          '#',
          'Ref / Bill No',
          'Type',
          'Date & Time',
          'Party Name (Customer / Supplier)',
          'Party VAT TRN',
          'Payment',
          `Taxable (${currencySymbol})`,
          'Rate',
          `VAT Amt (${currencySymbol})`,
          `Gross (${currencySymbol})`,
        ]],
        body: tableRows.length > 0 ? tableRows : [['-', 'No VAT transactions recorded in selected period', '-', '-', '-', '-', '-', '0.000', isVatEnabled ? `${defaultRate}%` : '0%', '0.000', '0.000']],
        foot: tableRows.length > 0 ? [footRow] : undefined,
        theme: 'striped',
        styles: {
          fontSize: 7.2,
          cellPadding: 1.7,
          textColor: [30, 41, 59],
        },
        headStyles: {
          fillColor: [30, 41, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.2,
        },
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 7.5,
        },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 24 },
          2: { cellWidth: 23 },
          3: { cellWidth: 29 },
          4: { cellWidth: 'auto' },
          5: { cellWidth: 28 },
          6: { cellWidth: 18, halign: 'center' },
          7: { cellWidth: 21, halign: 'right' },
          8: { cellWidth: 12, halign: 'center' },
          9: { cellWidth: 21, halign: 'right', fontStyle: 'bold' },
          10: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 9) {
            const raw = String(data.cell.raw || '');
            if (raw.startsWith('+')) {
              data.cell.styles.textColor = [5, 150, 105];
            } else if (raw.startsWith('-')) {
              data.cell.styles.textColor = [37, 99, 235];
            }
          }
        },
        margin: { top: 20, right: 14, bottom: 22, left: 14 },
      });

      // Auditor & Authorized Signatory Declaration Block at bottom of final page
      let sigY = ((doc as any).lastAutoTable?.finalY || registerStartY + 20) + 10;
      if (sigY + 26 > pageHeight - 14) {
        doc.addPage();
        sigY = 20;
      }
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(14, sigY, pageWidth - 28, 22, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(15, 23, 42);
      doc.text('DECLARATION & AUDITOR VERIFICATION SIGN-OFF', 18, sigY + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Prepared for ${countryLabels.taxAuthorityShort} VAT Return Filing & Audit Verification. Currency: ${currencySymbol}. Entity: ${cleanShopName} (${countryLabels.taxShort}: ${sanitizePdfText(vatTrn)}).`,
        18,
        sigY + 10.5
      );
      doc.setDrawColor(148, 163, 184);
      doc.line(18, sigY + 18, 92, sigY + 18);
      doc.line(110, sigY + 18, 184, sigY + 18);
      doc.line(202, sigY + 18, pageWidth - 18, sigY + 18);
      doc.setFontSize(6.8);
      doc.text('Prepared By (Accountant)', 18, sigY + 21);
      doc.text('Reviewed By (Tax Auditor)', 110, sigY + 21);
      doc.text('Authorized Signatory & Company Stamp', 202, sigY + 21);

      // Page numbers & Footer on each page
      const pageCount = (doc as any).internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `${countryLabels.countryNameEn} NBR VAT Audit Statement | ${cleanShopName} | ${countryLabels.regShort}: ${sanitizePdfText(crNo)} | ${countryLabels.taxShort}: ${sanitizePdfText(vatTrn)}`,
          14,
          pageHeight - 6
        );
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 6, { align: 'right' });
      }

      // Download PDF
      doc.save(`${isBD ? 'BD' : 'Bahrain'}-NBR-VAT-Audit-${startDate}-to-${endDate}.pdf`);
      await rsAlert(
        isBn
          ? 'ভ্যাট অডিট PDF ফাইলটি সফলভাবে ডাউনলোড হয়েছে!'
          : 'VAT audit PDF statement has been downloaded successfully!',
        'RS-Studio'
      );
    } catch (err) {
      console.error('[PDF Generation Error]', err);
      await rsAlert(
        isBn
          ? 'PDF ফাইলে কোনো সমস্যা হয়েছে, অনুগ্রহ করে পুনরায় চেষ্টা করুন।'
          : 'An error occurred while generating the PDF, please try again.',
        'RS-Studio'
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Print Statement Handler
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 pb-16">
      {/* =====================================================================
          1. HEADER & VAT STATUS COMPLIANCE BANNER
          ===================================================================== */}
      <div className="bg-gradient-to-r from-emerald-950 via-slate-900 to-teal-950 text-white rounded-2xl p-5 shadow-sm border border-emerald-900/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-600 flex items-center justify-center text-white shadow-md shadow-emerald-600/30 shrink-0">
            <Percent className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-black tracking-tight text-white">
                {isBn
                  ? isBD
                    ? 'বাংলাদেশ ভ্যাট (মূসক) ও NBR অডিট রিপোর্ট'
                    : 'বাহরাইন ভ্যাট ও NBR ট্যাক্স অডিট রিপোর্ট'
                  : isBD
                  ? 'Bangladesh VAT (Mushak) & NBR Tax Audit'
                  : 'Kingdom of Bahrain VAT & NBR Tax Audit'}
              </h1>
              <span className="text-[10px] bg-red-600/30 text-red-200 font-bold px-2 py-0.5 rounded-full border border-red-500/30 flex items-center gap-1">
                <span>{countryLabels.flag}</span>
                <span>{isBD ? 'BD NBR / Mushak' : 'NBR'}</span>
              </span>
              {isVatEnabled ? (
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2.5 py-0.5 rounded-full border border-emerald-400/30 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {isBn ? `ভ্যাট চালু (${defaultRate}% সক্রিয়)` : `VAT Active (${defaultRate}%)`}
                </span>
              ) : (
                <span className="text-[10px] bg-amber-500/20 text-amber-300 font-bold px-2.5 py-0.5 rounded-full border border-amber-400/30">
                  {isBn ? 'ভ্যাট নিষ্ক্রিয় (OFF)' : 'VAT Disabled (OFF)'}
                </span>
              )}
            </div>
            <p className="text-xs text-emerald-200 mt-0.5">
              {isBn
                ? `${countryLabels.regShort}: ${crNo} • ${countryLabels.taxShort}: ${vatTrn}${settings.tinNumber ? ` • e-TIN: ${settings.tinNumber}` : ''} • অটো-সিঙ্কড অডিট রেজিস্টার (বিক্রয়, ক্রয় ও রিটার্ন/রিফান্ড)।`
                : `${countryLabels.regShort}: ${crNo} • ${countryLabels.taxShort}: ${vatTrn}${settings.tinNumber ? ` • e-TIN: ${settings.tinNumber}` : ''} • Tamper-safe live register synced with Invoices, Purchases, Credit/Debit Notes & Returns/Refunds.`}
            </p>
          </div>
        </div>

        {/* Action Buttons (Clean Audit Data button intentionally disabled for NBR compliance) */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={handleExportExcel}
            className="flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-1.5 border border-emerald-600 whitespace-nowrap"
            title={isBn ? 'Excel (.xlsx) ভ্যাট অডিট ডাউনলোড করুন' : 'Download Excel (.xlsx) VAT Audit'}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{isBn ? 'Excel (.xlsx)' : 'Export Excel'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-1.5 border border-slate-700"
            title={isBn ? 'এক্সেল বা স্প্রেডশিটের জন্য CSV ডাউনলোড করুন' : 'Export audit data to CSV'}
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isBn ? 'CSV এক্সপোর্ট' : 'Export CSV'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={isGeneratingPdf}
            className="flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl bg-red-700 hover:bg-red-600 active:bg-red-800 disabled:opacity-60 text-white text-xs font-bold shadow-md shadow-red-700/20 cursor-pointer transition-all flex items-center justify-center gap-1.5 border border-red-600"
            title={isBn ? 'অফিসিয়াল ভ্যাট অডিট PDF ফাইল ডাউনলোড করুন' : 'Download official VAT Audit PDF report'}
          >
            <FileText className="w-3.5 h-3.5 text-white" />
            <span>{isGeneratingPdf ? (isBn ? 'তৈরি হচ্ছে...' : 'Generating...') : (isBn ? 'PDF ডাউনলোড' : 'Download PDF')}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex-1 sm:flex-initial px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/25 cursor-pointer transition-all flex items-center justify-center gap-1.5"
            title={isBn ? 'স্টেটমেন্ট প্রিন্ট করুন' : 'Print Statement'}
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{isBn ? 'প্রিন্ট রিপোর্ট' : 'Print Statement'}</span>
          </button>
        </div>
      </div>

      {/* Warning banner if VAT is OFF */}
      {!isVatEnabled && (
        <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-amber-900 shadow-xs no-print animate-in fade-in">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <span className="font-bold">
                {isBn
                  ? 'ভ্যাট হিসাব বর্তমানে বন্ধ রয়েছে (VAT is Disabled):'
                  : 'VAT calculation is currently OFF:'}
              </span>{' '}
              {isBn
                ? 'নতুন বিক্রয় ও ইনভয়েসে স্বয়ংক্রিয় ভ্যাট যোগ করার জন্য সেটিংস থেকে "ভ্যাট চালু" করুন।'
                : 'To count VAT automatically on sales invoices, turn ON VAT in Shop Settings.'}
            </div>
          </div>
          {onNavigateToSettings && (
            <button
              type="button"
              onClick={onNavigateToSettings}
              className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer transition-colors shrink-0 flex items-center gap-1 shadow-xs"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{isBn ? 'ভ্যাট চালু করতে সেটিংসে যান' : 'Go to VAT Settings'}</span>
            </button>
          )}
        </div>
      )}

      {/* =====================================================================
          2. NBR VAT INPUT/OUTPUT SUMMARY & RETURN STATEMENT
             (Direct Answer: Customer Output VAT minus Supplier & Expense Input VAT)
          ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 no-print space-y-4">
        {/* Banner Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-start sm:items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-extrabold text-slate-900">
                  {isBn
                    ? isBD
                      ? 'বাংলাদেশ মূসক: ইনপুট ভ্যাট রেয়াত ও সমন্বয় বিবরণী'
                      : 'বাহরাইন NBR ভ্যাট: আউটপুট ও ইনপুট ভ্যাট সমন্বয় বিবরণী'
                    : isBD
                    ? 'Bangladesh NBR VAT (Mushak) Input Tax Credit & Net Calculation'
                    : 'Bahrain NBR VAT Input Tax Credit & Net Return Summary'}
                </h2>
                <span className="text-[10px] bg-emerald-50 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-200">
                  {isBD
                    ? isBn ? 'মূসক ৯.১ • NBR রিটার্ন সামারি' : 'Mushak 9.1 • NBR Filing Ready'
                    : isBn ? 'NBR রিটার্ন অডিট রেডি' : 'NBR VAT Filing Ready'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isBn
                  ? 'গ্রাহক থেকে নেওয়া ভ্যাট থেকে সরবরাহকারী এবং ভ্যাটযুক্ত খরচে প্রদত্ত ভ্যাট বিয়োগ (মাইনাস) হয়ে নিট প্রদেয় হিসাব হয়।'
                  : 'VAT collected on sales minus recoverable VAT paid on supplier purchases and tax-billed operating expenses equals net VAT due.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowNbrReturnBreakdown((prev) => !prev)}
            className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 hover:text-slate-900 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 self-start sm:self-auto border border-slate-200"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span>{isBn ? (showNbrReturnBreakdown ? 'NBR রিটার্ন বক্স লুকান' : 'অফিসিয়াল NBR রিটার্ন বক্স দেখুন') : (showNbrReturnBreakdown ? 'Hide NBR Boxes' : 'View NBR Return Summary')}</span>
            {showNbrReturnBreakdown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* 3-Step Interactive Mathematical Deduction Equation Bar */}
        <div className="grid grid-cols-1 md:grid-cols-11 gap-3 items-center">
          {/* Step 1: Output VAT (Collected from Customers) */}
          <div className="md:col-span-3 bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200/90 rounded-xl p-3.5 shadow-2xs">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-bold text-emerald-950 flex items-center gap-1">
                <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-black">1</span>
                <span>{isBn ? 'কাস্টমার থেকে আদায়' : 'From Customers'}</span>
              </span>
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/80 px-1.5 py-0.5 rounded">
                Output VAT
              </span>
            </div>
            <div className="text-xl font-black font-mono text-emerald-800 tracking-tight">
              +{metrics.totalOutputVat.toFixed(decimals)}{' '}
              <span className="text-xs font-bold text-emerald-700">{currencySymbol}</span>
            </div>
            <p className="text-[10px] text-emerald-800/80 mt-1">
              {isBn ? `${metrics.salesCount}টি বিক্রয়ে সংগৃহীত কর` : `${metrics.salesCount} sales invoices (${metrics.zeroRatedSalesCount} 0% VAT)`}
            </p>
          </div>

          {/* Minus Operator */}
          <div className="md:col-span-1 flex flex-col items-center justify-center text-center">
            <div className="w-8 h-8 rounded-full bg-rose-100 text-rose-700 flex items-center justify-center font-black text-lg border border-rose-200 shadow-2xs">
              <Minus className="w-4 h-4 stroke-[3]" />
            </div>
            <span className="text-[10px] font-black text-rose-700 uppercase mt-0.5">
              {isBn ? 'বিয়োগ' : 'Minus'}
            </span>
          </div>

          {/* Step 2: Input VAT (Paid to Suppliers & Tax-Billed Expenses) */}
          <div className="md:col-span-3 bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200/90 rounded-xl p-3.5 shadow-2xs">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-bold text-blue-950 flex items-center gap-1">
                <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-black">2</span>
                <span>{isBn ? 'সাপ্লায়ার ও খরচে প্রদত্ত' : 'Purchases & Expenses'}</span>
              </span>
              <span className="text-[10px] font-bold text-blue-800 bg-blue-100/80 px-1.5 py-0.5 rounded">
                Input Tax Credit
              </span>
            </div>
            <div className="text-xl font-black font-mono text-blue-800 tracking-tight">
              -{metrics.totalInputVat.toFixed(decimals)}{' '}
              <span className="text-xs font-bold text-blue-700">{currencySymbol}</span>
            </div>
            <p className="text-[10px] text-blue-800/80 mt-1">
              {isBn
                ? `${metrics.standardRatedPurchasesCount + metrics.zeroRatedPurchasesCount}টি ক্রয় ও ${metrics.expensesCount}টি খরচ`
                : `${metrics.standardRatedPurchasesCount + metrics.zeroRatedPurchasesCount} purchases + ${metrics.expensesCount} expenses`}
            </p>
          </div>

          {/* Equals Operator */}
          <div className="md:col-span-1 flex flex-col items-center justify-center text-center">
            <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-800 flex items-center justify-center font-black text-sm border border-slate-300 shadow-2xs">
              =
            </div>
            <span className="text-[10px] font-black text-slate-600 uppercase mt-0.5">
              {isBn ? 'সমান' : 'Equals'}
            </span>
          </div>

          {/* Step 3: Net VAT Payable to NBR */}
          <div className={`md:col-span-3 rounded-xl p-3.5 border shadow-2xs ${
            metrics.netVatPayable >= 0
              ? 'bg-gradient-to-br from-emerald-100/70 to-teal-100/60 border-emerald-300'
              : 'bg-gradient-to-br from-purple-100/70 to-indigo-100/60 border-purple-300'
          }`}>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="font-black text-slate-900 flex items-center gap-1">
                <span className={`w-5 h-5 rounded-full text-white flex items-center justify-center text-[10px] font-black ${
                  metrics.netVatPayable >= 0 ? 'bg-emerald-700' : 'bg-purple-700'
                }`}>3</span>
                <span>{isBn ? 'NBR-কে আসল প্রদেয়' : 'Net to NBR'}</span>
              </span>
              <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${
                metrics.netVatPayable >= 0 ? 'bg-emerald-700 text-white' : 'bg-purple-700 text-white'
              }`}>
                {metrics.netVatPayable >= 0 ? (isBn ? 'প্রদেয় ট্যাক্স' : 'Payable') : (isBn ? 'রিফান্ড ক্রেডিট' : 'Tax Credit')}
              </span>
            </div>
            <div className={`text-xl font-black font-mono tracking-tight ${
              metrics.netVatPayable >= 0 ? 'text-emerald-950' : 'text-purple-950'
            }`}>
              {metrics.netVatPayable >= 0 ? '' : '-'}
              {Math.abs(metrics.netVatPayable).toFixed(decimals)}{' '}
              <span className="text-xs font-bold">{currencySymbol}</span>
            </div>
            <p className="text-[10px] text-slate-700 mt-1 font-semibold">
              {metrics.netVatPayable >= 0
                ? (isBn ? 'রিটার্ন দাখিলের সময় পরিশোধযোগ্য' : 'Due for payment with tax return')
                : (isBn ? 'পরবর্তী রিটার্নে ক্রেডিট/রিফান্ড সমন্বয়' : 'Refundable / carry-forward credit')}
            </p>
          </div>
        </div>

        {/* Clear Operational Summary Box (No Statutory Citations) */}
        <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl text-xs text-amber-950 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="leading-relaxed text-[11.5px]">
            <span className="font-extrabold text-amber-900">
              {isBn
                ? 'অডিট ও রিটার্ন সমন্বয় সারসংক্ষেপ:'
                : 'NBR Audit & Return Calculation Summary:'}
            </span>{' '}
            {isBn ? (
              <>
                কাস্টমার থেকে নেওয়া মোট আউটপুট ভ্যাট থেকে স্টক ক্রয় ও ভ্যাটযুক্ত দোকান খরচের (যেমন ভাড়া, ইন্টারনেট, কুরিয়ার বিল) ইনপুট ভ্যাট <strong>বিয়োগ</strong> করে শুধুমাত্র অবশিষ্ট নিট ভ্যাট {countryLabels.taxAuthorityShort}-এ জমা দিতে হয়। ইনপুট ভ্যাট বেশি হলে তা ক্রেডিট বা রিফান্ড হিসেবে সংরক্ষিত থাকে।
              </>
            ) : (
              <>
                Total Output VAT collected on sales (net of Credit Notes) minus Recoverable Input VAT paid on supplier stock purchases and tax-billed operating expenses (net of Debit Notes) equals the Net VAT Payable to the {countryLabels.taxAuthorityShort}. Excess Input VAT carries forward as refundable credit.
              </>
            )}
          </div>
        </div>

        {/* =====================================================================
            NBR OFFICIAL VAT RETURN BREAKDOWN STATEMENT
            ===================================================================== */}
        {showNbrReturnBreakdown && (
          <div className="mt-3 p-4 bg-slate-900 text-white rounded-xl space-y-3.5 border border-slate-800 animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <span className="text-sm">{countryLabels.flag}</span>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  {isBn
                    ? isBD
                      ? 'অফিসিয়াল মূসক-৯.১ (NBR) ভ্যাট রিটার্ন বিবরণী'
                      : 'অফিসিয়াল NBR ভ্যাট রিটার্ন বিবরণী'
                    : isBD
                    ? 'Bangladesh NBR Mushak-9.1 VAT Return Statement'
                    : 'Kingdom of Bahrain NBR VAT Return Statement'}
                </span>
              </div>
              <span className="text-[10px] text-slate-400 font-mono">
                {startDate} → {endDate}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Section 1: Sales / Outward Supplies */}
              <div className="bg-slate-800/80 rounded-lg p-3 space-y-2 border border-slate-700">
                <div className="text-[11px] font-bold text-emerald-400 uppercase tracking-wide flex items-center justify-between">
                  <span>1. Sales / Outward Supplies (المبيعات)</span>
                  <span className="text-[10px] text-slate-400">{metrics.salesCount} invoices</span>
                </div>
                <div className="space-y-1.5 font-mono text-[11px]">
                  <div className="flex justify-between py-1 border-b border-slate-700/60">
                    <span className="text-slate-300">Standard Domestic Sales ({isVatEnabled ? defaultRate : 0}%):</span>
                    <span className="text-white font-bold">{metrics.standardRatedTaxableSales.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-700/60">
                    <span className="text-slate-300">Zero-Rated / Non-VAT Sales (0%):</span>
                    <span className="text-slate-200 font-bold">{metrics.zeroRatedOrNonVatSales.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-700/60">
                    <span className="text-slate-300">Less: Credit Notes ({metrics.creditNoteCount}):</span>
                    <span className="text-amber-300 font-bold">-{metrics.creditNoteVatAdjustment.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-700/60 text-emerald-300 font-bold">
                    <span>Net Output Tax Due:</span>
                    <span>+{metrics.totalOutputVat.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 text-slate-400 text-[10px]">
                    <span>Total Gross Sales Turnover:</span>
                    <span>{metrics.totalGrossSales.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                </div>
              </div>

              {/* Section 2: Purchases & Recoverable Expenses */}
              <div className="bg-slate-800/80 rounded-lg p-3 space-y-2 border border-slate-700">
                <div className="text-[11px] font-bold text-blue-400 uppercase tracking-wide flex items-center justify-between">
                  <span>2. Purchases &amp; Expenses (المشتريات والمصروفات)</span>
                  <span className="text-[10px] text-slate-400">{metrics.purchasesCount} entries</span>
                </div>
                <div className="space-y-1.5 font-mono text-[11px]">
                  <div className="flex justify-between py-1 border-b border-slate-700/60">
                    <span className="text-slate-300">Standard Stock Purchases ({metrics.standardRatedPurchasesCount}):</span>
                    <span className="text-white font-bold">{metrics.standardRatedTaxablePurchases.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-700/60">
                    <span className="text-slate-300">Recoverable Expenses ({metrics.expensesCount}):</span>
                    <span className="text-cyan-300 font-bold">{metrics.recoverableExpensesBase.toFixed(decimals)} {currencySymbol} (VAT: -{metrics.recoverableExpensesVat.toFixed(decimals)})</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-700/60">
                    <span className="text-slate-300">Zero-Rated Purchases / Debit Notes:</span>
                    <span className="text-slate-200 font-bold">{metrics.zeroRatedOrNonVatPurchases.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-700/60 text-blue-300 font-bold">
                    <span>Net Recoverable Input Tax:</span>
                    <span>-{metrics.totalInputVat.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                  <div className="flex justify-between py-1 text-slate-400 text-[10px]">
                    <span>Total Purchases &amp; Taxed Expenses Cost:</span>
                    <span>{metrics.totalGrossPurchases.toFixed(decimals)} {currencySymbol}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 3: Net Tax Calculation */}
            <div className="bg-gradient-to-r from-slate-800 to-slate-850 rounded-lg p-3 border border-slate-700 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs font-mono">
              <div className="space-y-0.5">
                <div className="text-[11px] font-bold text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Total Net Output VAT: +{metrics.totalOutputVat.toFixed(decimals)} {currencySymbol}</span>
                </div>
                <div className="text-[11px] font-bold text-slate-300 flex items-center gap-1.5">
                  <Minus className="w-3.5 h-3.5 text-rose-400" />
                  <span>Total Recoverable Input VAT: -{metrics.totalInputVat.toFixed(decimals)} {currencySymbol}</span>
                </div>
              </div>

              <div className="text-right bg-slate-950 px-4 py-2 rounded-lg border border-slate-700 w-full sm:w-auto">
                <span className="text-[10px] text-slate-400 uppercase tracking-wide block">
                  {metrics.netVatPayable >= 0 ? `Net VAT Due to ${countryLabels.taxAuthorityShort}` : 'Net VAT Refundable / Credit'}
                </span>
                <span className={`text-base font-black ${metrics.netVatPayable >= 0 ? 'text-emerald-400' : 'text-purple-400'}`}>
                  {metrics.netVatPayable >= 0 ? '+' : ''}{metrics.netVatPayable.toFixed(decimals)} {currencySymbol}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          3. KEY FINANCIAL METRICS SUMMARY CARDS
          ===================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        {/* Card 1: Output VAT (Collected on Sales) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-emerald-300 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-600">
              {isBn ? 'মোট আউটপুট ভ্যাট (বিক্রয়ে আদায়)' : 'Output VAT (Collected)'}
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-emerald-700 tracking-tight">
            +{metrics.totalOutputVat.toFixed(decimals)} <span className="text-xs font-normal text-slate-500">{currencySymbol}</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
            <span>{metrics.salesCount} {isBn ? 'টি বিক্রয় চালান' : 'Sales Invoices'}</span>
            <span className="font-mono text-slate-700 font-bold">
              {metrics.totalTaxableSales.toFixed(decimals)} {currencySymbol} {isBn ? 'বিক্রয়' : 'Sales'}
            </span>
          </div>
        </div>

        {/* Card 2: Input VAT (Paid on Purchases) */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-blue-300 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-600">
              {isBn ? 'মোট ইনপুট ভ্যাট (ক্রয়ে প্রদত্ত)' : 'Input VAT (Paid to Suppliers)'}
            </span>
            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-800 flex items-center justify-center">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-blue-700 tracking-tight">
            -{metrics.totalInputVat.toFixed(decimals)} <span className="text-xs font-normal text-slate-500">{currencySymbol}</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
            <span>{metrics.purchasesCount} {isBn ? 'টি ক্রয় বিল' : 'Purchase Bills'}</span>
            <span className="font-mono text-slate-700 font-bold">
              {metrics.totalTaxablePurchases.toFixed(decimals)} {currencySymbol} {isBn ? 'ক্রয়' : 'Cost'}
            </span>
          </div>
        </div>

        {/* Card 3: Net VAT Payable to NBR */}
        <div
          className={`rounded-2xl border p-4 shadow-xs transition-all ${
            metrics.netVatPayable >= 0
              ? 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-300'
              : 'bg-gradient-to-br from-blue-50 to-indigo-50 border-blue-300'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-900">
              {isBn ? 'NBR-কে নেট প্রদেয় ভ্যাট' : 'Net VAT Payable to NBR'}
            </span>
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                metrics.netVatPayable >= 0
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'bg-blue-600 text-white shadow-2xs'
              }`}
            >
              {metrics.netVatPayable >= 0
                ? (isBn ? 'প্রদেয় ট্যাক্স' : 'Due to Tax Office')
                : (isBn ? 'ভ্যাট ক্রেডিট' : 'Tax Credit')}
            </span>
          </div>
          <div
            className={`text-2xl font-black font-mono tracking-tight ${
              metrics.netVatPayable >= 0 ? 'text-emerald-900' : 'text-blue-900'
            }`}
          >
            {metrics.netVatPayable >= 0 ? '' : '-'}
            {Math.abs(metrics.netVatPayable).toFixed(decimals)}{' '}
            <span className="text-xs font-normal text-slate-600">{currencySymbol}</span>
          </div>
          <div className="text-[11px] text-slate-600 mt-2 pt-2 border-t border-slate-200/80">
            {metrics.netVatPayable >= 0
              ? (isBn ? '= আউটপুট ভ্যাট বিয়োগ ইনপুট ভ্যাট' : '= Output VAT minus Input VAT')
              : (isBn ? 'পরবর্তী কোয়ার্টারে ক্রেডিট হিসেবে সমন্বয় হবে' : 'Carried forward as VAT credit')}
          </div>
        </div>

        {/* Card 4: Total Taxable Turnover */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs hover:border-purple-300 transition-all">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-600">
              {isBn ? 'মোট করযোগ্য টার্নওভার' : 'Taxable Sales Turnover'}
            </span>
            <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-800 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black font-mono text-purple-950 tracking-tight">
            {metrics.totalTaxableSales.toFixed(decimals)} <span className="text-xs font-normal text-slate-500">{currencySymbol}</span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100">
            <span>{isBn ? 'সর্বমোট আদায়' : 'Gross Sales'}</span>
            <span className="font-mono text-slate-800 font-bold">
              {metrics.totalGrossSales.toFixed(decimals)} {currencySymbol}
            </span>
          </div>
        </div>
      </div>

      {/* =====================================================================
          3. PERIOD FILTER CHIPS & CONTROLS
          ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3.5 no-print">
        {/* Quick Period Buttons */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-slate-700 mr-1 flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5 text-blue-600" />
            <span>{isBn ? 'অডিট সময়কাল:' : 'Audit Period:'}</span>
          </span>

          {[
            { id: 'today', labelBn: 'আজ', labelEn: 'Today' },
            { id: 'yesterday', labelBn: 'গতকাল', labelEn: 'Yesterday' },
            { id: 'this_week', labelBn: 'এই সপ্তাহ', labelEn: 'This Week' },
            { id: 'this_month', labelBn: 'এই মাস', labelEn: 'This Month' },
            { id: 'last_month', labelBn: 'গত মাস', labelEn: 'Last Month' },
            { id: 'q1', labelBn: 'Q1 (জানু-মার্চ)', labelEn: 'Q1 (Jan-Mar)' },
            { id: 'q2', labelBn: 'Q2 (এপ্রিল-জুন)', labelEn: 'Q2 (Apr-Jun)' },
            { id: 'q3', labelBn: 'Q3 (জুলাই-সেপ্টে)', labelEn: 'Q3 (Jul-Sep)' },
            { id: 'q4', labelBn: 'Q4 (অক্টো-ডিসে)', labelEn: 'Q4 (Oct-Dec)' },
            { id: 'custom', labelBn: 'কাস্টম রেঞ্জ', labelEn: 'Custom' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriodFilter(item.id as VatPeriodFilter)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                periodFilter === item.id
                  ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {isBn ? item.labelBn : item.labelEn}
            </button>
          ))}
        </div>

        {/* Custom Date Pickers (Active when custom selected) */}
        {periodFilter === 'custom' && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap items-center gap-3 text-xs animate-in fade-in">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">{isBn ? 'শুরুর তারিখ:' : 'From:'}</span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-slate-800 font-bold focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700">{isBn ? 'শেষের তারিখ:' : 'To:'}</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono text-slate-800 font-bold focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        )}

        {/* Search & Transaction Type Controls */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1 border-t border-slate-100">
          {/* Type Toggle: All vs Sales vs Purchases */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                typeFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'সব লেনদেন' : 'All'} ({metrics.totalTransactionCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('sales')}
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                typeFilter === 'sales'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'শুধু বিক্রয় (Output)' : 'Sales Only'} ({metrics.salesCount})
            </button>
            <button
              type="button"
              onClick={() => setTypeFilter('purchases')}
              className={`flex-1 sm:flex-initial px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                typeFilter === 'purchases'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'শুধু ক্রয় (Input)' : 'Purchases Only'} ({metrics.purchasesCount})
            </button>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? 'চালান নং, কাস্টমার বা ফোন দিয়ে খুঁজুন...' : 'Search invoice #, party, phone...'}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-blue-500"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          </div>
        </div>
      </div>

      {/* =====================================================================
          4. PRINTABLE OFFICIAL BAHRAIN NBR STATEMENT (Shown on Print)
          ===================================================================== */}
      <div className="hidden print:block bg-white text-slate-900 p-6 space-y-4 font-sans text-xs">
        {/* Letterhead */}
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-3">
          <div className="flex items-center gap-3">
            <img
              src={settings.logoUrl || '/logo.jpg'}
              alt={settings.shopName}
              className="w-14 h-14 rounded-lg object-cover border border-slate-900 p-0.5"
            />
            <div>
              <h1 className="text-xl font-black uppercase text-slate-950">{settings.shopName}</h1>
              <div className="text-[11px] font-bold mt-0.5 space-x-2">
                <span>{countryLabels.regShort.toUpperCase()}: {crNo}</span>
                <span>•</span>
                <span className="text-emerald-900">{countryLabels.taxShort}: {vatTrn}</span>
              </div>
              <p className="text-[10px] text-slate-600 mt-0.5">{settings.address}</p>
              <p className="text-[10px] text-slate-600 font-mono">TEL: {settings.phone}</p>
            </div>
          </div>
          <div className="text-right">
            <div className="inline-block px-3 py-1 bg-slate-900 text-white font-extrabold uppercase rounded text-[10px] mb-1">
              {isBD ? 'NBR MUSHAK VAT AUDIT STATEMENT' : 'NBR VAT AUDIT STATEMENT • كشف ضريبة القيمة المضافة'}
            </div>
            <p className="text-[10px] font-bold text-slate-700">Period: {startDate} to {endDate}</p>
            <p className="text-[9.5px] text-slate-500">Generated: {formatDateTime(new Date().toISOString())}</p>
          </div>
        </div>

        {/* Summary Table for NBR Filing */}
        <div className="grid grid-cols-3 gap-3 border border-slate-300 rounded p-3 bg-slate-50 text-center font-mono">
          <div>
            <span className="text-[9.5px] text-slate-500 uppercase block">1. Total Output VAT (Sales)</span>
            <span className="text-sm font-black text-emerald-900">+{metrics.totalOutputVat.toFixed(decimals)} {currencySymbol}</span>
          </div>
          <div>
            <span className="text-[9.5px] text-slate-500 uppercase block">2. Total Input VAT (Purchases Deducted)</span>
            <span className="text-sm font-black text-blue-900">-{metrics.totalInputVat.toFixed(decimals)} {currencySymbol}</span>
          </div>
          <div className="border-l border-slate-300 pl-2">
            <span className="text-[9.5px] text-slate-500 uppercase block">3. Net VAT Payable to NBR</span>
            <span className="text-base font-black text-slate-950">{metrics.netVatPayable >= 0 ? '' : '-'}{Math.abs(metrics.netVatPayable).toFixed(decimals)} {currencySymbol}</span>
          </div>
        </div>

        <div className="text-[9.5px] text-slate-600 bg-slate-100 p-2 rounded border border-slate-200">
          {isBD ? (
            <>
              <strong>Bangladesh NBR Return Statement:</strong> Net VAT Due equals Total Output Tax collected on sales (net of Credit Notes) minus Recoverable Input Tax paid on supplier purchases and tax-billed expenses (net of Debit Notes).
            </>
          ) : (
            <>
              <strong>Bahrain NBR Return Statement:</strong> Net VAT Due equals Total Output Tax collected on sales (net of Credit Notes) minus Recoverable Input Tax paid on supplier purchases and tax-billed expenses (net of Debit Notes).
            </>
          )}
        </div>
      </div>

      {/* =====================================================================
          5. INTERACTIVE AUDIT TRANSACTION REGISTER TABLE
          ===================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Table Header Bar */}
        <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
              {isBn ? 'ভ্যাট অডিট লেনদেন রেজিস্টার' : 'VAT Audit Transaction Register'}
            </h3>
            <span className="text-[11px] bg-slate-200/70 text-slate-700 font-bold px-2 py-0.5 rounded-full">
              {filteredRows.length} {isBn ? 'টি এন্ট্রি' : 'Entries'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-500 font-medium mr-2 hidden sm:inline">
              {isBn ? periodLabelBn : periodLabelEn}
            </span>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold cursor-pointer transition-colors flex items-center gap-1 shadow-2xs"
              title={isBn ? 'অফিসিয়াল PDF স্টেটমেন্ট ডাউনলোড' : 'Download official PDF'}
            >
              <FileText className="w-3.5 h-3.5 text-red-600" />
              <span>{isGeneratingPdf ? '...' : (isBn ? 'PDF ডাউনলোড' : 'Download PDF')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold cursor-pointer transition-colors flex items-center gap-1 shadow-2xs whitespace-nowrap"
              title={isBn ? 'Excel (.xlsx) ফাইল ডাউনলোড' : 'Download Excel (.xlsx) file'}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer transition-colors flex items-center gap-1 shadow-2xs"
              title={isBn ? 'এক্সেল CSV ফাইল ডাউনলোড' : 'Download CSV file'}
            >
              <Download className="w-3.5 h-3.5 text-slate-600" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Responsive Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs divide-y divide-slate-200">
            <thead className="bg-slate-100/70 text-[10.5px] font-bold text-slate-700 uppercase tracking-wider">
              <tr>
                <th className="p-3 w-10 text-center">#</th>
                <th className="p-3 w-32">Ref / Invoice No</th>
                <th className="p-3 w-28">Type</th>
                <th className="p-3 w-36">Date &amp; Time</th>
                <th className="p-3">Party (Customer / Supplier)</th>
                <th className="p-3 w-24 text-center">Payment</th>
                <th className="p-3 w-28 text-right">Taxable Base ({currencySymbol})</th>
                <th className="p-3 w-20 text-center">Rate</th>
                <th className="p-3 w-28 text-right">VAT Amount ({currencySymbol})</th>
                <th className="p-3 w-28 text-right">Gross Total ({currencySymbol})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-12 text-center text-slate-400">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-3 border border-emerald-200/60 shadow-xs">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                    </div>
                    <p className="font-bold text-slate-800 text-sm">
                      {isBn ? 'ভ্যাট অডিট সম্পূর্ণ ক্লিন ও ফ্রেশ রয়েছে (০ টি রেকর্ড)' : 'VAT Audit is clean and ready (0 records)'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      {isBn
                        ? `এখন থেকে আপনি নিজে বিক্রয় (POS) থেকে যে সেল করবেন এবং ক্রয় (Purchases) এ যে বিল যোগ করবেন, শুধুমাত্র সেটাই ${countryLabels.taxAuthorityShort} ভ্যাট অডিটে প্রদর্শিত হবে।`
                        : `Only new sales made via POS or purchase bills added via Purchases will appear in this ${countryLabels.taxAuthorityShort} VAT audit register.`}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredRows.map((row, idx) => (
                  <tr
                    key={`${row.type}-${row.id}-${idx}`}
                    onClick={() => {
                      if (row.rawInvoice && onViewInvoice) {
                        onViewInvoice(row.rawInvoice);
                      } else {
                        setSelectedTransaction(row);
                      }
                    }}
                    className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                  >
                    {/* Index */}
                    <td className="p-3 text-center text-slate-400 font-mono text-[11px]">
                      {idx + 1}
                    </td>

                    {/* Ref No */}
                    <td className="p-3 font-mono font-bold text-blue-900">
                      <div className="flex items-center gap-1">
                        <span>{row.refNo}</span>
                        {row.rawInvoice && (
                          <ExternalLink className="w-3 h-3 text-blue-500 opacity-60 shrink-0" />
                        )}
                      </div>
                    </td>

                    {/* Type Badge */}
                    <td className="p-3">
                      {row.type === 'sale' ? (
                        <div className="flex flex-col gap-1">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1 w-max">
                            <ArrowUpRight className="w-3 h-3" />
                            <span>Sales (Output)</span>
                          </span>
                          {row.auditStatusBadge && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-300 w-max">
                              {isBn ? `রিটার্ন / রিফান্ড (${row.auditStatusBadge})` : `Return / Refund · ${row.auditStatusBadge}`}
                            </span>
                          )}
                        </div>
                      ) : row.type === 'purchase' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200 flex items-center gap-1 w-max">
                          <ArrowDownLeft className="w-3 h-3" />
                          <span>Purchase (Input)</span>
                        </span>
                      ) : row.type === 'expense_vat' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-100 text-cyan-800 border border-cyan-200 flex items-center gap-1 w-max">
                          <ArrowDownLeft className="w-3 h-3" />
                          <span>Expense (Input)</span>
                        </span>
                      ) : row.type === 'credit_note' ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1 w-max">
                          <ArrowDownLeft className="w-3 h-3" />
                          <span>{isBn ? 'ক্রেডিট নোট (-VAT)' : 'Credit Note (-Output)'}</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-300 flex items-center gap-1 w-max">
                          <ArrowUpRight className="w-3 h-3" />
                          <span>{isBn ? 'ডেবিট নোট (-Input)' : 'Debit Note (-Input)'}</span>
                        </span>
                      )}
                    </td>

                    {/* Date */}
                    <td className="p-3 text-slate-500 font-mono text-[11px]">
                      {formatDateTime(row.date)}
                    </td>

                    {/* Party */}
                    <td className="p-3">
                      <div className="font-bold text-slate-900">{row.partyName}</div>
                      {(row.partyPhone || row.partyVatTrn) && (
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5 flex flex-wrap items-center gap-2">
                          {row.partyPhone && <span>{row.partyPhone}</span>}
                          {row.partyVatTrn && (
                            <span className="text-emerald-700 font-semibold">TRN: {row.partyVatTrn}</span>
                          )}
                        </div>
                      )}
                      {row.auditStatusBadge && (
                        <div className="text-[10px] text-rose-700 font-semibold mt-0.5">
                          {isBn ? 'রিফান্ড/রিটার্ন:' : 'Returned/Refunded:'}{' '}
                          {formatCurrency(row.returnedOrRefundedAmount || 0, currencySymbol)}
                          {row.statusNote ? ` · ${row.statusNote}` : ''}
                        </div>
                      )}
                      {!row.auditStatusBadge && row.statusNote && (
                        <div className="text-[10px] text-slate-500 mt-0.5">{row.statusNote}</div>
                      )}
                    </td>

                    {/* Payment */}
                    <td className="p-3 text-center">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10.5px] font-semibold">
                        {row.paymentMethod}
                      </span>
                    </td>

                    {/* Taxable Base */}
                    <td className="p-3 text-right font-mono text-slate-700">
                      {row.type === 'credit_note' ? `-${row.taxableBase.toFixed(decimals)}` : row.taxableBase.toFixed(decimals)}
                    </td>

                    {/* VAT Rate */}
                    <td className="p-3 text-center font-mono font-bold text-slate-800">
                      {row.vatRatePercent}%
                    </td>

                    {/* VAT Amount */}
                    <td className="p-3 text-right font-mono font-bold">
                      {(() => {
                        const signed = getSignedVatImpact(row);
                        if (Math.abs(signed) <= 0.0001) {
                          return <span className="text-slate-400">{(0).toFixed(decimals)}</span>;
                        }
                        if (row.type === 'credit_note') {
                          return <span className="text-amber-700 font-black">-{row.vatAmount.toFixed(decimals)}</span>;
                        }
                        if (row.type === 'debit_note') {
                          return <span className="text-purple-700 font-black">+{row.vatAmount.toFixed(decimals)}</span>;
                        }
                        return (
                          <span className={row.type === 'sale' ? 'text-emerald-700 font-black' : 'text-blue-700 font-black'}>
                            {row.type === 'sale' ? '+' : '-'}{row.vatAmount.toFixed(decimals)}
                          </span>
                        );
                      })()}
                    </td>

                    {/* Gross Total */}
                    <td className="p-3 text-right font-mono font-extrabold text-slate-900">
                      {row.type === 'credit_note' ? `-${row.grossTotal.toFixed(decimals)}` : row.grossTotal.toFixed(decimals)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {/* Table Footer Totals */}
            {filteredRows.length > 0 && (
              <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300 text-slate-900 font-mono">
                <tr>
                  <td colSpan={6} className="p-3 text-right uppercase tracking-wider font-sans text-xs">
                    {isBn ? 'নির্বাচিত ফিল্টারের মোট হিসাব:' : 'Filtered Period Totals:'}
                  </td>
                  <td className="p-3 text-right text-xs">
                    {filteredRows.reduce((acc, r) => acc + (r.type === 'credit_note' ? -r.taxableBase : r.taxableBase), 0).toFixed(decimals)}
                  </td>
                  <td className="p-3 text-center text-[10px] text-slate-500 font-sans">
                    NBR {isVatEnabled ? `${defaultRate}%` : '0%'}
                  </td>
                  <td className="p-3 text-right text-xs font-black text-emerald-800">
                    {filteredRows.reduce((acc, r) => acc + getSignedVatImpact(r), 0).toFixed(decimals)}
                  </td>
                  <td className="p-3 text-right text-xs font-black">
                    {filteredRows.reduce((acc, r) => acc + (r.type === 'credit_note' ? -r.grossTotal : r.grossTotal), 0).toFixed(decimals)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* =====================================================================
          6. MODAL: TRANSACTION DETAIL POPUP (For purchase or non-invoice)
          ===================================================================== */}
      {selectedTransaction && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Percent className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-black text-slate-900">
                  {isBn ? 'ভ্যাট লেনদেন বিবরণ' : 'VAT Transaction Details'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTransaction(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Reference No:</span>
                <span className="font-mono font-bold text-blue-900">{selectedTransaction.refNo}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Transaction Type:</span>
                <span className="font-bold uppercase">
                  {formatRowTypeLabel(selectedTransaction)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Party Name:</span>
                <span className="font-bold text-slate-900">{selectedTransaction.partyName}</span>
              </div>
              {selectedTransaction.partyVatTrn && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Counterparty VAT TRN:</span>
                  <span className="font-mono font-bold text-emerald-700">{selectedTransaction.partyVatTrn}</span>
                </div>
              )}
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Date &amp; Time:</span>
                <span className="font-mono text-slate-700">{formatDateTime(selectedTransaction.date)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Taxable Base Amount:</span>
                <span className="font-mono font-bold text-slate-800">
                  {selectedTransaction.taxableBase.toFixed(decimals)} {currencySymbol}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">VAT Rate:</span>
                <span className="font-mono font-bold">{selectedTransaction.vatRatePercent}%</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">VAT Amount:</span>
                <span className="font-mono font-black text-emerald-700">
                  {selectedTransaction.vatAmount.toFixed(decimals)} {currencySymbol}
                </span>
              </div>
              <div className="flex justify-between py-1.5 font-bold text-sm bg-slate-50 rounded-lg px-2">
                <span className="text-slate-900">Gross Total:</span>
                <span className="font-mono font-black text-slate-900">
                  {selectedTransaction.grossTotal.toFixed(decimals)} {currencySymbol}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedTransaction(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
