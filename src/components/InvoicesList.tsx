import React, { useState, useMemo } from 'react';
import {
  FileText,
  Search,
  MessageSquare,
  Printer,
  Calendar,
  User,
  Phone,
  ArrowUpRight,
  ExternalLink,
  DollarSign,
  PlusCircle,
  Trash2,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Package,
  Wrench,
  Edit3,
  X,
  Copy,
  Check,
  Download,
  TrendingUp,
  MoreVertical,
  Ban,
  Wallet,
  RefreshCw,
  Share2,
  FileSpreadsheet,
  Zap,
  Eye,
} from 'lucide-react';
import {
  formatCurrency,
  formatDateTime,
  formatDate,
  generateWhatsAppInvoiceUrl,
  generateWhatsAppInvoiceText,
  openWhatsAppLink,
} from '../utils/helpers';
import { calculateInvoiceFinancials, extractLocalDateString, getInvoiceAccountingDate } from '../utils/calculations';
import { dispatchWhatsAppInvoice } from '../utils/whatsappDispatch';
import { sendInvoiceViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import { isDesktopApp } from '../utils/thermalReceiptPrinter';
import { getSilentPrintBridgeInfo, printBillBySettingsSmart } from '../utils/silentPrintBridge';
import { getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import { rsPrompt } from './RSDialog';
import { matchesCustomerOrPartySearch } from '../utils/dedupe';
import { Language } from '../utils/i18n';
import { InvoiceReturnModal } from './InvoiceReturnModal';
import { InvoiceShareModal } from './InvoiceShareModal';
import { DetailedInvoicesPdfModal } from './DetailedInvoicesPdfModal';
import {
  GeneratedInvoicePdf,
  generateInvoicePdf,
  shareInvoicePdf,
  triggerBlobDownload,
} from '../utils/invoicePdfShare';
import { exportWorkbookToExcel } from '../utils/excelExport';
import {
  CreditDebitNote,
  CustomerRecord,
  InventoryItem,
  Invoice,
  InvoiceReturnCancelRefundPayload,
  ShopSettings,
} from '../types';

interface InvoicesListProps {
  invoices: Invoice[];
  creditDebitNotes?: CreditDebitNote[];
  inventory?: InventoryItem[];
  customers?: CustomerRecord[];
  settings: ShopSettings;
  onViewInvoice: (invoice: Invoice, startInEditMode?: boolean, autoWhatsApp?: boolean) => void;
  onEditInvoice?: (invoice: Invoice) => void;
  onDeleteInvoice: (invoiceId: string) => void;
  onReturnCancelRefundInvoice?: (payload: InvoiceReturnCancelRefundPayload) => void | Promise<void>;
  onNewSale: () => void;
  onNavigateToCreditNotes?: () => void;
  initialSearchQuery?: string;
  onClearInitialSearch?: () => void;
  language?: Language;
  canDeleteRecords?: boolean;
  canViewProfitCost?: boolean;
}

export const InvoicesList: React.FC<InvoicesListProps> = ({
  invoices,
  creditDebitNotes = [],
  inventory = [],
  customers = [],
  settings,
  onViewInvoice,
  onEditInvoice,
  onDeleteInvoice,
  onReturnCancelRefundInvoice,
  onNewSale,
  onNavigateToCreditNotes,
  initialSearchQuery,
  onClearInitialSearch,
  language = 'en',
  canDeleteRecords = true,
  canViewProfitCost = true,
}) => {
  const isBn = language === 'bn';
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');
  const [statusFilter, setStatusFilter] = useState<
    | 'All'
    | 'Paid'
    | 'Partial'
    | 'Due'
    | 'Returned'
    | 'Partially Returned'
    | 'Cancelled'
    | 'Refunded'
    | 'Credit Note'
  >('All');
  const [methodFilter, setMethodFilter] = useState<string>('All');
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  const [invoiceToReturn, setInvoiceToReturn] = useState<Invoice | null>(null);
  const [returnModalActionTab, setReturnModalActionTab] = useState<'return' | 'cancel' | 'refund'>('return');
  const [openMenu, setOpenMenu] = useState<{
    invoice: Invoice;
    top: number;
    right: number;
  } | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const [shareModalData, setShareModalData] = useState<{
    invoice: Invoice;
    pdf: GeneratedInvoicePdf;
  } | null>(null);
  const [isSharingInvoiceId, setIsSharingInvoiceId] = useState<string | null>(null);
  const [isDownloadingPdfId, setIsDownloadingPdfId] = useState<string | null>(null);
  const [fastSendingInvoiceId, setFastSendingInvoiceId] = useState<string | null>(null);
  const [printingInvoiceId, setPrintingInvoiceId] = useState<string | null>(null);
  const [printWarning, setPrintWarning] = useState<string | null>(null);
  const [isDetailedPdfModalOpen, setIsDetailedPdfModalOpen] = useState<boolean>(false);

  const handleShareInvoicePdf = async (target: Invoice) => {
    setOpenMenu(null);
    setIsSharingInvoiceId(target.id);
    try {
      const result = await shareInvoicePdf(target, settings);
      if (!result.sharedNatively) {
        triggerBlobDownload(result.pdf.blob, result.pdf.filename);
        setShareModalData({ invoice: target, pdf: result.pdf });
      } else if (!result.cancelled) {
        setNotification(
          isBn
            ? `ইনভয়েস #${target.id} এর PDF সফলভাবে শেয়ার করা হয়েছে।`
            : `Invoice #${target.id} PDF shared successfully.`
        );
        setTimeout(() => setNotification(null), 5000);
      }
    } catch (err) {
      console.error('[InvoicesList Share PDF error]:', err);
      setNotification(
        isBn
          ? 'PDF তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Could not generate invoice PDF. Please try again.'
      );
      setTimeout(() => setNotification(null), 5000);
    } finally {
      setIsSharingInvoiceId(null);
    }
  };

  const handleDownloadSingleInvoicePdf = async (target: Invoice) => {
    setOpenMenu(null);
    setIsDownloadingPdfId(target.id);
    try {
      const pdf = await generateInvoicePdf(target, settings);
      triggerBlobDownload(pdf.blob, pdf.filename);
      setNotification(
        isBn
          ? `ইনভয়েস #${target.id} PDF ডাউনলোড হয়েছে (${pdf.filename})।`
          : `Invoice #${target.id} PDF downloaded (${pdf.filename}).`
      );
      setTimeout(() => setNotification(null), 4000);
    } catch (err) {
      console.error('[InvoicesList Download Single PDF error]:', err);
      setNotification(
        isBn
          ? 'PDF ডাউনলোড করতে সমস্যা হয়েছে।'
          : 'Failed to download invoice PDF. Please try again.'
      );
      setTimeout(() => setNotification(null), 4000);
    } finally {
      setIsDownloadingPdfId(null);
    }
  };

  const handleDownloadSingleInvoiceExcel = (target: Invoice) => {
    setOpenMenu(null);
    const cur = settings.currency || 'BHD';
    const fin = calculateInvoiceFinancials(target);
    exportWorkbookToExcel({
      filename: `Invoice-${(target.id || 'INV').replace(/[^a-zA-Z0-9_-]/g, '_')}`,
      sheets: [
        {
          name: 'Invoice Summary',
          title: `${settings.shopName || 'BULBUL PHONES AND ELECTRONICS'} - Invoice #${target.id}`,
          subtitle: `Date: ${formatDateTime(target.date)} | Customer: ${target.customerName || 'Walk-in'} (${target.customerPhone || 'N/A'}) | Method: ${target.paymentMethod}`,
          headers: ['Field', 'Value'],
          rows: [
            ['Invoice #', target.id],
            ['Date', formatDateTime(target.date)],
            ['Customer Name', target.customerName || 'Walk-in Customer'],
            ['Customer Phone', target.customerPhone || 'N/A'],
            ['Payment Method', target.paymentMethod],
            ['Payment Status', target.paymentStatus],
            ['Invoice Status', target.invoiceStatus || 'Active'],
            ['Subtotal (' + cur + ')', Number((target.subtotal || 0).toFixed(3))],
            ['Discount (' + cur + ')', Number((target.discount || 0).toFixed(3))],
            ['VAT (' + cur + ')', Number((target.tax || 0).toFixed(3))],
            ['Total (' + cur + ')', Number(fin.totalSale.toFixed(3))],
            ['Paid (' + cur + ')', Number(fin.paidAmount.toFixed(3))],
            ['Due (' + cur + ')', Number(fin.dueAmount.toFixed(3))],
            ['Refund (' + cur + ')', Number((target.refundAmount || 0).toFixed(3))],
          ],
        },
        {
          name: 'Line Items',
          headers: ['SL', 'Product Name', 'Type', 'Qty', 'Unit Price (' + cur + ')', 'Line Total (' + cur + ')', 'IMEIs / Serials', 'Warranty'],
          rows: (target.items || []).map((it, idx) => [
            idx + 1,
            it.productName,
            it.isService ? 'Service' : 'Product',
            it.quantity,
            Number((it.sellPrice || 0).toFixed(3)),
            Number((it.lineTotal || 0).toFixed(3)),
            (it.imeis || []).join(', '),
            it.warranty || '-',
          ]),
        },
      ],
    });
  };

  React.useEffect(() => {
    if (!openMenu) return;

    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-invoice-3dot-menu]') || target.closest('[data-invoice-3dot-trigger]')) {
        return;
      }
      setOpenMenu(null);
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };

    const handleScrollClose = () => {
      setOpenMenu(null);
    };

    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside, { passive: true });
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('scroll', handleScrollClose, { capture: true, passive: true });

    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('scroll', handleScrollClose, { capture: true });
    };
  }, [openMenu]);

  const handleToggleThreeDotMenu = (e: React.MouseEvent<HTMLButtonElement>, inv: Invoice) => {
    e.stopPropagation();
    if (openMenu && openMenu.invoice.id === inv.id) {
      setOpenMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const isVoidedRow = inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned';
    const estimatedHeight = (onReturnCancelRefundInvoice && !isVoidedRow ? 3 : 0) * 38 + (canDeleteRecords ? 3 : 2) * 38 + 16;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12
        ? Math.max(8, rect.top - estimatedHeight - 6)
        : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6);
    const right = Math.max(10, window.innerWidth - rect.right);
    setOpenMenu({ invoice: inv, top, right });
  };

  // Date filtering state
  type DatePreset = 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const handleSelectDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const now = new Date();
    const getIso = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      const today = getIso(now);
      setStartDate(today);
      setEndDate(today);
    } else if (preset === 'yesterday') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yesterday = getIso(y);
      setStartDate(yesterday);
      setEndDate(yesterday);
    } else if (preset === 'this_week') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      const monday = new Date(now.getFullYear(), now.getMonth(), diff);
      setStartDate(getIso(monday));
      setEndDate(getIso(new Date()));
    } else if (preset === 'this_month') {
      const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      setStartDate(start);
      setEndDate(getIso(now));
    }
  };

  // Quick WhatsApp Modal State
  const [whatsAppModalInvoice, setWhatsAppModalInvoice] = useState<Invoice | null>(null);
  const [targetPhone, setTargetPhone] = useState('');
  const [whatsAppCopied, setWhatsAppCopied] = useState(false);
  const [phoneWarning, setPhoneWarning] = useState('');

  const getCreditNoteAmounts = (note: CreditDebitNote) => {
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
        ? isBn
          ? 'ক্যাশ রিফান্ড'
          : 'Cash Refund'
        : note.settlementMode === 'bank'
        ? note.bankName
          ? `${note.bankName} (Bank)`
          : isBn
          ? 'ব্যাংক রিফান্ড'
          : 'Bank Refund'
        : isBn
        ? 'বাকি সমন্বয় (Due Adj.)'
        : 'Due Adjusted';
    return { total, vat, base, settlementLabel };
  };

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'Credit Note') return [];
    return invoices.filter((inv) => {
      // Date range filtering (uses Card deposit date for Card sales when scheduled)
      if (startDate || endDate) {
        const invDate = extractLocalDateString(getInvoiceAccountingDate(inv));
        if (startDate && invDate < startDate) return false;
        if (endDate && invDate > endDate) return false;
      }

      const q = searchQuery.toLowerCase().trim();
      const matchesCustomerOrId =
        !q ||
        matchesCustomerOrPartySearch(searchQuery, inv.customerPhone, [
          inv.id,
          inv.customerName,
          inv.notes,
        ]);
      const matchesItems =
        Boolean(q) &&
        inv.items.some(
          (it) =>
            (it.productName || '').toLowerCase().includes(q) ||
            (it.imeis || []).some((im) => im.toLowerCase().includes(q))
        );
      const matchesSearch = !q || matchesCustomerOrId || matchesItems;

      const matchesStatus =
        statusFilter === 'All'
          ? true
          : statusFilter === 'Returned' ||
            statusFilter === 'Partially Returned' ||
            statusFilter === 'Cancelled' ||
            statusFilter === 'Refunded'
          ? inv.invoiceStatus === statusFilter
          : inv.paymentStatus === statusFilter &&
            inv.invoiceStatus !== 'Cancelled' &&
            inv.invoiceStatus !== 'Returned';
      const matchesMethod = methodFilter === 'All' || inv.paymentMethod === methodFilter;

      return matchesSearch && matchesStatus && matchesMethod;
    });
  }, [invoices, searchQuery, statusFilter, methodFilter, startDate, endDate]);

  const filteredCreditNotes = useMemo(() => {
    if (statusFilter !== 'All' && statusFilter !== 'Credit Note') return [];
    return (creditDebitNotes || [])
      .filter((note) => {
        if (!note || note.noteType !== 'credit' || note.status === 'cancelled') return false;

        if (startDate || endDate) {
          const noteDate = extractLocalDateString(note.date || note.createdAt);
          if (startDate && noteDate < startDate) return false;
          if (endDate && noteDate > endDate) return false;
        }

        if (methodFilter !== 'All') {
          if (methodFilter === 'Cash' && note.settlementMode !== 'cash') return false;
          if (methodFilter !== 'Cash' && note.settlementMode !== 'bank') return false;
        }

        const q = searchQuery.toLowerCase().trim();
        if (!q) return true;
        return matchesCustomerOrPartySearch(searchQuery, note.partyPhone, [
          note.noteNumber || note.id,
          note.partyName,
          note.referenceBillNo,
          note.reason,
          note.notes,
          'credit',
        ]);
      })
      .sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
  }, [creditDebitNotes, searchQuery, statusFilter, methodFilter, startDate, endDate]);

  const filteredDebitNotes = useMemo(() => {
    if (statusFilter !== 'All') return [];
    return (creditDebitNotes || [])
      .filter((note) => {
        if (!note || note.noteType !== 'debit' || note.status === 'cancelled') return false;

        if (startDate || endDate) {
          const noteDate = extractLocalDateString(note.date || note.createdAt);
          if (startDate && noteDate < startDate) return false;
          if (endDate && noteDate > endDate) return false;
        }

        if (methodFilter !== 'All') {
          if (methodFilter === 'Cash' && note.settlementMode !== 'cash') return false;
          if (methodFilter !== 'Cash' && note.settlementMode !== 'bank') return false;
        }

        const q = searchQuery.toLowerCase().trim();
        if (!q) return true;
        return matchesCustomerOrPartySearch(searchQuery, note.partyPhone, [
          note.noteNumber || note.id,
          note.partyName,
          note.referenceBillNo,
          note.reason,
          note.notes,
          'debit',
        ]);
      })
      .sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
  }, [creditDebitNotes, searchQuery, statusFilter, methodFilter, startDate, endDate]);

  React.useEffect(() => {
    if (initialSearchQuery && initialSearchQuery.trim()) {
      setSearchQuery(initialSearchQuery);
      if (onClearInitialSearch) onClearInitialSearch();
    }
  }, [initialSearchQuery, onClearInitialSearch]);

  // Aggregate totals for the selected period (respecting Cancelled / Returned / Refunded & deducting Credit Notes)
  const periodTotals = useMemo(() => {
    let grossSales = 0;
    let grossPaid = 0;
    let grossDue = 0;
    let grossProfit = 0;
    let totalCardFees = 0;
    let totalPcs = 0;

    for (const inv of filteredInvoices) {
      const fin = calculateInvoiceFinancials(inv);
      grossSales += fin.totalSale;
      grossPaid += fin.paidAmount;
      grossDue += fin.dueAmount;
      grossProfit += fin.grossProfit;
      totalCardFees += fin.cardFeeAmount;
      if (inv.invoiceStatus !== 'Cancelled' && inv.invoiceStatus !== 'Returned') {
        totalPcs += (inv.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      }
    }

    let creditTotal = 0;
    let creditProfitDeduction = 0;
    let creditPaidDeduction = 0;
    let creditDueDeduction = 0;

    for (const note of filteredCreditNotes) {
      const { total, base } = getCreditNoteAmounts(note);
      creditTotal += total;
      creditProfitDeduction += base;
      if (note.settlementMode === 'cash' || note.settlementMode === 'bank') {
        creditPaidDeduction += total;
      } else {
        creditDueDeduction += total;
      }
    }

    const totalSales = +(grossSales - creditTotal).toFixed(3);
    const totalPaid = +(grossPaid - creditPaidDeduction).toFixed(3);
    const totalDue = +Math.max(0, grossDue - creditDueDeduction).toFixed(3);
    const totalProfit = +(grossProfit - creditProfitDeduction).toFixed(3);

    return {
      count: filteredInvoices.length,
      creditCount: filteredCreditNotes.length,
      grossSales: +grossSales.toFixed(3),
      totalCardFees: +totalCardFees.toFixed(3),
      creditTotal: +creditTotal.toFixed(3),
      creditProfitDeduction: +creditProfitDeduction.toFixed(3),
      creditPaidDeduction: +creditPaidDeduction.toFixed(3),
      creditDueDeduction: +creditDueDeduction.toFixed(3),
      totalSales,
      totalPaid,
      totalDue,
      totalProfit,
      totalPcs,
    };
  }, [filteredInvoices, filteredCreditNotes]);

  const handlePrintInvoicesReport = () => {
    window.print();
  };

  const activePeriodLabel = useMemo(() => {
    const todayIso = extractLocalDateString(new Date().toISOString());
    if (datePreset === 'today') return `Today (${todayIso})`;
    if (datePreset === 'yesterday') return `Yesterday (${startDate || todayIso})`;
    if (datePreset === 'this_week') return `This Week (${startDate} to ${endDate})`;
    if (datePreset === 'this_month') return `This Month (${startDate} to ${endDate})`;
    if (datePreset === 'custom' && (startDate || endDate)) {
      return `${startDate || '...'} to ${endDate || '...'}`;
    }
    return 'All Dates';
  }, [datePreset, startDate, endDate]);

  const handleDownloadInvoicesListPdf = () => {
    setIsDetailedPdfModalOpen(true);
  };

  const handleDownloadInvoicesExcel = (options?: {
    includeCreditNotes?: boolean;
    includeDebitNotes?: boolean;
  }) => {
    const includeCreditNotes = options?.includeCreditNotes ?? true;
    const includeDebitNotes = options?.includeDebitNotes ?? false;
    const cur = settings.currency || 'BHD';
    const todayIso = extractLocalDateString(new Date().toISOString());
    const periodLabel =
      datePreset === 'all'
        ? 'All Dates'
        : startDate && endDate
        ? `${startDate} to ${endDate}`
        : datePreset.replace('_', ' ');
    const headers = [
      'SL',
      'Invoice #',
      'Date',
      'Card Deposit Date',
      'Customer Name',
      'Customer Phone',
      'Items Summary',
      'IMEIs / Serials',
      'Qty (Pcs)',
      'Payment Method',
      'Payment Status',
      'Invoice Status',
      `Subtotal (${cur})`,
      `Discount (${cur})`,
      `VAT (${cur})`,
      `Card Fee (${cur})`,
      `Net Total (${cur})`,
      `Paid (${cur})`,
      `Due (${cur})`,
      `Refund (${cur})`,
      ...(canViewProfitCost ? [`Net Profit (${cur})`] : []),
    ];
    let grossSales = 0;
    let grossPaid = 0;
    let grossDue = 0;
    let grossProfit = 0;
    let grossCardFees = 0;
    const rows = filteredInvoices.map((inv, idx) => {
      const fin = calculateInvoiceFinancials(inv);
      grossSales += fin.totalSale;
      grossPaid += fin.paidAmount;
      grossDue += fin.dueAmount;
      grossProfit += fin.grossProfit;
      grossCardFees += fin.cardFeeAmount;
      const qty = (inv.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      const imeis = (inv.items || []).flatMap((it) => it.imeis || []).join(', ');
      return [
        idx + 1,
        inv.id,
        formatDateTime(inv.date),
        inv.cardSettlementDate || '',
        inv.customerName || 'Walk-in Customer',
        inv.customerPhone || '',
        inv.items.map((it) => `${it.productName} (x${it.quantity})`).join(', '),
        imeis,
        qty,
        inv.paymentMethod,
        inv.paymentStatus,
        inv.invoiceStatus || 'Active',
        Number((inv.subtotal || 0).toFixed(3)),
        Number((inv.discount || 0).toFixed(3)),
        Number((inv.tax || 0).toFixed(3)),
        Number(fin.cardFeeAmount.toFixed(3)),
        Number(fin.totalSale.toFixed(3)),
        Number(fin.paidAmount.toFixed(3)),
        Number(fin.dueAmount.toFixed(3)),
        Number((inv.refundAmount || 0).toFixed(3)),
        ...(canViewProfitCost ? [Number(fin.grossProfit.toFixed(3))] : []),
      ];
    });

    const creditRows = includeCreditNotes
      ? filteredCreditNotes.map((note, idx) => {
          const { total, vat, base, settlementLabel } = getCreditNoteAmounts(note);
          const paidDed = note.settlementMode === 'cash' || note.settlementMode === 'bank' ? -total : 0;
          const dueDed = note.settlementMode === 'adjust_due' ? -total : 0;
          return [
            filteredInvoices.length + idx + 1,
            note.noteNumber || note.id,
            formatDateTime(note.date || note.createdAt),
            '',
            note.partyName || 'Customer',
            note.partyPhone || '',
            `CREDIT NOTE: ${note.reason || 'Return / Adjustment'}${note.referenceBillNo ? ` (Ref: ${note.referenceBillNo})` : ''}`,
            '',
            0,
            settlementLabel,
            'CREDIT',
            'Credit Note',
            Number((-base).toFixed(3)),
            0,
            Number((-vat).toFixed(3)),
            0,
            Number((-total).toFixed(3)),
            Number(paidDed.toFixed(3)),
            Number(dueDed.toFixed(3)),
            0,
            ...(canViewProfitCost ? [Number((-base).toFixed(3))] : []),
          ];
        })
      : [];

    const debitNoteRows = includeDebitNotes
      ? filteredDebitNotes.map((note, idx) => {
          const { total, vat, base, settlementLabel } = getCreditNoteAmounts(note);
          return [
            idx + 1,
            note.noteNumber || note.id,
            formatDateTime(note.date || note.createdAt),
            note.partyName || 'Supplier',
            note.partyPhone || '',
            note.reason || 'Supplier Debit Note',
            note.referenceBillNo || '',
            settlementLabel,
            Number(base.toFixed(3)),
            Number(vat.toFixed(3)),
            Number(total.toFixed(3)),
          ];
        })
      : [];

    const excelTotalSales = includeCreditNotes ? periodTotals.totalSales : Number(grossSales.toFixed(3));
    const excelTotalPaid = includeCreditNotes ? periodTotals.totalPaid : Number(grossPaid.toFixed(3));
    const excelTotalDue = includeCreditNotes ? periodTotals.totalDue : Number(grossDue.toFixed(3));
    const excelTotalProfit = includeCreditNotes ? periodTotals.totalProfit : Number(grossProfit.toFixed(3));

    const lineItemRows: (string | number)[][] = [];
    for (const inv of filteredInvoices) {
      for (const it of inv.items || []) {
        lineItemRows.push([
          inv.id,
          formatDateTime(inv.date),
          inv.customerName || 'Walk-in',
          inv.customerPhone || '',
          it.productName,
          it.isService ? 'Service' : 'Product',
          it.quantity,
          Number((it.sellPrice || 0).toFixed(3)),
          Number((it.lineTotal || 0).toFixed(3)),
          (it.imeis || []).join(', '),
          it.warranty || '',
          inv.invoiceStatus || 'Active',
        ]);
      }
    }

    exportWorkbookToExcel({
      filename: `sales_invoices_${todayIso}`,
      sheets: [
        {
          name: 'Invoices Report',
          title: `${settings.shopName || 'BULBUL PHONES AND ELECTRONICS'} - Sales Invoices Report`,
          subtitle: `Period: ${periodLabel} | Status: ${statusFilter} | Method: ${methodFilter}`,
          headers,
          rows: [...rows, ...creditRows],
          summaryRows: [[
            '',
            'TOTAL',
            `${periodTotals.count} Invoices${includeCreditNotes && periodTotals.creditCount > 0 ? ` (-${periodTotals.creditCount} Credit)` : ''}`,
            '',
            '',
            '',
            '',
            '',
            periodTotals.totalPcs,
            '',
            '',
            '',
            '',
            '',
            '',
            Number(grossCardFees.toFixed(3)),
            excelTotalSales,
            excelTotalPaid,
            excelTotalDue,
            '',
            ...(canViewProfitCost ? [excelTotalProfit] : []),
          ]],
        },
        {
          name: 'Sold Items Detail',
          headers: ['Invoice #', 'Date', 'Customer', 'Phone', 'Item Name', 'Type', 'Qty', `Unit Price (${cur})`, `Line Total (${cur})`, 'IMEIs', 'Warranty', 'Status'],
          rows: lineItemRows,
        },
        ...(includeDebitNotes && debitNoteRows.length > 0
          ? [
              {
                name: 'Debit Notes',
                title: `${settings.shopName || 'BULBUL PHONES AND ELECTRONICS'} - Supplier Debit Notes`,
                headers: ['SL', 'Debit #', 'Date', 'Supplier / Party', 'Phone', 'Reason', 'Ref Bill', 'Settlement', `Taxable (${cur})`, `VAT (${cur})`, `Total (${cur})`],
                rows: debitNoteRows,
              },
            ]
          : []),
      ],
    });
  };

  const handleDirectWhatsApp = (inv: Invoice) => {
    setWhatsAppModalInvoice(inv);
    setTargetPhone(inv.customerPhone || '');
    setWhatsAppCopied(false);
    setPhoneWarning('');
  };

  const handleFastSendBackend = async (inv: Invoice) => {
    let target = (inv.customerPhone || '').trim();
    if (!target) {
      const entered = await rsPrompt({
        title: isBn ? 'Fast Sent (WhatsApp)' : 'Fast Sent (WhatsApp)',
        message: isBn
          ? `ইনভয়েস #${inv.id} ব্যাকএন্ড WhatsApp-এ পাঠাতে কাস্টমারের নম্বর দিন:`
          : `Enter Customer WhatsApp phone to Fast Sent Invoice #${inv.id}:`,
        defaultValue: '',
        placeholder: '+97333001122',
      });
      if (!entered || !entered.trim()) return;
      target = entered.trim();
    }
    const activeSid = (getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    setFastSendingInvoiceId(inv.id);
    try {
      await sendInvoiceViaWhatsAppBackend({
        shopId: activeSid,
        invoice: inv,
        settings,
        customerPhone: target,
        backendUrl: settings.whatsappBackendUrl,
      });
    } finally {
      setFastSendingInvoiceId((curr) => (curr === inv.id ? null : curr));
    }
  };

  const handleQuickSilentPrint = async (inv: Invoice) => {
    setPrintingInvoiceId(inv.id);
    setPrintWarning(null);
    try {
      const res = await printBillBySettingsSmart(inv, settings, {
        strictNoPopup: false,
      });
      if (res.printed && res.mode === 'electron-silent') {
        setNotification(
          isBn
            ? `✓ ইনভয়েস #${inv.id} সাইলেন্ট প্রিন্ট সম্পন্ন (${res.printerUsed || 'Printer'})`
            : `✓ Invoice #${inv.id} silent printed (${res.printerUsed || 'Printer'})`
        );
        setTimeout(() => setNotification(null), 4000);
      } else if (res.printed && res.fallbackFromSilentError) {
        setPrintWarning(
          isBn
            ? `সাইলেন্ট প্রিন্ট ২ সেকেন্ডে সাড়া না দেওয়ায় প্রিন্ট প্রিভিউ খোলা হয়েছে (#${inv.id})।`
            : `Silent print didn't respond in 2s (#${inv.id}) — opened Print dialog.`
        );
        setTimeout(() => setPrintWarning(null), 5000);
      } else if (!res.printed) {
        setPrintWarning(
          isBn
            ? `প্রিন্টার সতর্কতা (#${inv.id}): ${res.error || 'প্রিন্ট ব্যর্থ'}`
            : `Print Warning (#${inv.id}): ${res.error || 'Print failed'}`
        );
        setTimeout(() => setPrintWarning(null), 6000);
      }
    } finally {
      setPrintingInvoiceId((curr) => (curr === inv.id ? null : curr));
    }
  };

  const handleSendFromModal = async (mode: 'web' | 'desktop') => {
    if (!whatsAppModalInvoice) return;
    if (!targetPhone.trim()) {
      setPhoneWarning(isBn ? 'Customer phone number is required' : 'Customer phone number is required');
      return;
    }
    const inv = whatsAppModalInvoice;
    const phone = targetPhone.trim();
    setWhatsAppModalInvoice(null);

    // Instantly copy A4 invoice photo to clipboard and open WhatsApp
    await dispatchWhatsAppInvoice(inv, settings, phone, mode);
    setNotification(
      `Invoice #${inv.id} dispatched to WhatsApp! A4 Invoice photo copied to clipboard. Press Ctrl + V in chat to attach.`
    );
    setTimeout(() => setNotification(null), 6000);
  };

  const handleCopySummaryText = () => {
    if (!whatsAppModalInvoice) return;
    const text = generateWhatsAppInvoiceText(whatsAppModalInvoice, settings);
    navigator.clipboard.writeText(text).then(() => {
      setWhatsAppCopied(true);
      setTimeout(() => setWhatsAppCopied(false), 3000);
    });
  };

  const handleConfirmDelete = () => {
    if (!invoiceToDelete) return;
    const invId = invoiceToDelete.id;
    const itemsCount = invoiceToDelete.items.reduce((sum, it) => sum + it.quantity, 0);
    onDeleteInvoice(invId);
    setInvoiceToDelete(null);
    setNotification(
      `Invoice #${invId} deleted successfully. ${itemsCount} item(s) restored back into inventory stock, and sales/profit totals updated.`
    );
    setTimeout(() => setNotification(null), 5000);
  };

  return (
    <div className="space-y-6 pb-16">
      <div className="no-print space-y-6">
        {/* Toast Notification */}
      {notification && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-3 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{notification}</span>
          </div>
          <button
            onClick={() => setNotification(null)}
            className="text-emerald-600 hover:text-emerald-800 text-xs font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Print Warning Banner */}
      {printWarning && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 flex items-center justify-between gap-3 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2 text-xs font-bold">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>{printWarning}</span>
          </div>
          <button
            onClick={() => setPrintWarning(null)}
            className="text-amber-700 hover:text-amber-900 text-xs font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Header */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 border border-blue-100">
              <FileText className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                Sales Invoices & WhatsApp Manager
              </h2>
              <p className="text-xs text-slate-500">
                View completed sales invoices, dispatch WhatsApp summaries to customers, download print copies, or delete & restore stock.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadInvoicesListPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition-all cursor-pointer border border-rose-200 shadow-xs whitespace-nowrap shrink-0"
              title="Download Invoices Report PDF directly"
            >
              <Download className="w-4 h-4" />
              <span>{isBn ? 'PDF ডাউনলোড' : 'Download PDF'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleDownloadInvoicesExcel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold transition-all cursor-pointer border border-emerald-200 shadow-xs whitespace-nowrap shrink-0"
              title="Download Invoices Report & Sold Items as Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isBn ? 'Excel ডাউনলোড' : 'Download Excel (.xlsx)'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintInvoicesReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all cursor-pointer border border-slate-200 shadow-xs whitespace-nowrap shrink-0"
              title="Download or Print Invoices Report as PDF"
            >
              <Printer className="w-4 h-4 text-blue-600" />
              <span>Download PDF / Print</span>
            </button>

            <button
              onClick={onNewSale}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              New POS Sale
            </button>
          </div>
        </div>

        {/* Date Filter Presets & Controls */}
        <div className="mt-5 pt-4 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Quick Date Presets */}
            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              <span className="text-[10px] font-bold text-slate-400 px-2 uppercase tracking-wider flex items-center gap-1">
                <Calendar className="w-3 h-3" />
                Date:
              </span>
              <button
                type="button"
                onClick={() => handleSelectDatePreset('all')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  datePreset === 'all'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Dates
              </button>
              <button
                type="button"
                onClick={() => handleSelectDatePreset('today')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  datePreset === 'today'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => handleSelectDatePreset('yesterday')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  datePreset === 'yesterday'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => handleSelectDatePreset('this_week')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  datePreset === 'this_week'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                This Week
              </button>
              <button
                type="button"
                onClick={() => handleSelectDatePreset('this_month')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  datePreset === 'this_month'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => setDatePreset('custom')}
                className={`px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                  datePreset === 'custom'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Custom Range
              </button>
            </div>

            {/* Custom Date Inputs */}
            {datePreset === 'custom' && (
              <div className="flex items-center gap-2 bg-blue-50/60 p-1.5 rounded-xl border border-blue-200 text-xs">
                <span className="text-[11px] font-bold text-blue-900">From:</span>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="bg-white border border-blue-300 rounded-lg px-2 py-1 text-xs font-mono text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <span className="text-[11px] font-bold text-blue-900">To:</span>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="bg-white border border-blue-300 rounded-lg px-2 py-1 text-xs font-mono text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            )}
          </div>

          {/* Search, Status & Method Dropdowns */}
          <div className="flex flex-col md:flex-row items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="relative w-full md:w-96">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer name, mobile (+973/digits), Invoice #, or IMEI..."
                className="w-full text-xs bg-slate-50 text-slate-900 placeholder-slate-400 rounded-xl pl-9 pr-8 py-2.5 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full md:w-auto text-xs">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 font-semibold cursor-pointer"
              >
                <option value="All">Status: All</option>
                <option value="Paid">Paid</option>
                <option value="Partial">Partial</option>
                <option value="Due">Due</option>
                <option value="Returned">Returned</option>
                <option value="Partially Returned">Partially Returned</option>
                <option value="Cancelled">Cancelled</option>
                <option value="Refunded">Refunded</option>
                <option value="Credit Note">Credit Note (CREDIT)</option>
              </select>

              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 font-semibold cursor-pointer"
              >
                <option value="All">Method: All</option>
                <option value="Cash">Cash</option>
                <option value="BenefitPay">BenefitPay</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Online">Online</option>
              </select>
            </div>
          </div>
        </div>

        {/* Selected Period Summary Totals Strip */}
        <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Total Invoices
            </div>
            <div className="text-lg font-black text-slate-900 mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>{periodTotals.count}</span>
              <span className="text-xs font-semibold text-slate-500">({periodTotals.totalPcs} pcs)</span>
              {periodTotals.creditCount > 0 && (
                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                  {periodTotals.creditCount} Credit
                </span>
              )}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {datePreset === 'all'
                ? 'All Time'
                : startDate && endDate
                ? `${startDate} ~ ${endDate}`
                : datePreset.replace('_', ' ')}
            </div>
          </div>

          <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
              Total Sales Amount
            </div>
            <div className={`text-lg font-black mt-0.5 font-mono ${periodTotals.totalSales < 0 ? 'text-rose-700' : 'text-blue-900'}`}>
              {formatCurrency(periodTotals.totalSales, settings.currency)}
            </div>
            {periodTotals.creditCount > 0 && (
              <div className="text-[10px] text-rose-700 font-bold mt-0.5 font-mono">
                Credit Deducted: -{formatCurrency(periodTotals.creditTotal, settings.currency)}
              </div>
            )}
            {periodTotals.totalCardFees > 0 && (
              <div className="text-[10px] text-amber-700 font-bold mt-0.5 font-mono">
                {isBn ? 'কার্ড ফি বাদ:' : 'Card Fees:'} -{formatCurrency(periodTotals.totalCardFees, settings.currency)}
              </div>
            )}
            {periodTotals.creditCount === 0 && periodTotals.totalCardFees === 0 && (
              <div className="text-[10px] text-blue-600 font-medium mt-0.5">
                Gross billed revenue
              </div>
            )}
          </div>

          <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Paid Received
            </div>
            <div className={`text-lg font-black mt-0.5 font-mono ${periodTotals.totalPaid < 0 ? 'text-rose-700' : 'text-emerald-900'}`}>
              {formatCurrency(periodTotals.totalPaid, settings.currency)}
            </div>
            {periodTotals.creditPaidDeduction > 0 ? (
              <div className="text-[10px] text-rose-700 font-bold mt-0.5 font-mono">
                Cash/Bank Refund: -{formatCurrency(periodTotals.creditPaidDeduction, settings.currency)}
              </div>
            ) : (
              <div className="text-[10px] text-emerald-600 font-medium mt-0.5">
                Total cash & digital in
              </div>
            )}
          </div>

          <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-200">
            <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">
              Remaining Due
            </div>
            <div className="text-lg font-black text-rose-900 mt-0.5 font-mono">
              {formatCurrency(periodTotals.totalDue, settings.currency)}
            </div>
            {periodTotals.creditDueDeduction > 0 ? (
              <div className="text-[10px] text-rose-700 font-bold mt-0.5 font-mono">
                Due Adjusted: -{formatCurrency(periodTotals.creditDueDeduction, settings.currency)}
              </div>
            ) : (
              <div className="text-[10px] text-rose-600 font-medium mt-0.5">
                Pending customer balance
              </div>
            )}
          </div>

          {canViewProfitCost && (
            <div className="bg-violet-50/70 p-3 rounded-xl border border-violet-200 col-span-2 sm:col-span-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-violet-700">
                Total Net Profit
              </div>
              <div className={`text-lg font-black mt-0.5 font-mono ${periodTotals.totalProfit < 0 ? 'text-rose-700' : 'text-violet-900'}`}>
                {formatCurrency(periodTotals.totalProfit, settings.currency)}
              </div>
              {periodTotals.creditProfitDeduction > 0 ? (
                <div className="text-[10px] text-rose-700 font-bold mt-0.5 font-mono">
                  Credit Deducted: -{formatCurrency(periodTotals.creditProfitDeduction, settings.currency)}
                </div>
              ) : (
                <div className="text-[10px] text-violet-600 font-medium mt-0.5">
                  Calculated net earnings
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {filteredInvoices.length === 0 && filteredCreditNotes.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-500 flex items-center justify-center mx-auto mb-3">
              <FileText className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800">No invoices match your search</p>
            <p className="text-xs text-slate-500 mt-1">Try changing your search keywords or create a new sale.</p>
          </div>
        ) : (
          <>
            {/* Desktop / Tablet Table View (hidden on small mobile screens) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-5 py-3.5">Invoice # & Date</th>
                    <th className="px-4 py-3.5">Customer Name & Phone</th>
                    <th className="px-4 py-3.5">Items & IMEIs</th>
                    <th className="px-4 py-3.5">Total Amount</th>
                    {canViewProfitCost && <th className="px-4 py-3.5">Net Profit</th>}
                    <th className="px-4 py-3.5">Payment</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredInvoices.map((inv) => {
                    const isVoided =
                      inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned';
                    const hasAdjustmentStatus =
                      inv.invoiceStatus && inv.invoiceStatus !== 'Active';
                    const fin = calculateInvoiceFinancials(inv);
                    return (
                    <tr
                      key={inv.id}
                      className={`hover:bg-blue-50/40 transition-colors ${
                        isVoided ? 'bg-rose-50/20 opacity-85' : ''
                      }`}
                    >
                      <td className="px-5 py-4">
                        <div className="font-mono font-bold text-blue-700 text-sm flex items-center gap-1.5 flex-wrap">
                          <span>{inv.id}</span>
                          {hasAdjustmentStatus && (
                            <span
                              className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full border ${
                                inv.invoiceStatus === 'Cancelled' ||
                                inv.invoiceStatus === 'Returned'
                                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                                  : 'bg-amber-100 text-amber-800 border-amber-300'
                              }`}
                            >
                              {inv.invoiceStatus}
                            </span>
                          )}
                          {inv.warrantyClaims && inv.warrantyClaims.length > 0 && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-300"
                              title={`Warranty changed ${inv.warrantyClaims.length} time(s)`}
                            >
                              <RefreshCw className="w-2.5 h-2.5" />
                              {isBn ? `${inv.warrantyClaims.length}x পরিবর্তন` : `Replaced ${inv.warrantyClaims.length}x`}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{formatDateTime(inv.date)}</div>
                        {inv.cardSettlementDate && inv.cardSettlementDate !== extractLocalDateString(inv.date) && (
                          <div className="inline-block mt-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                            {isBn ? `কার্ড জমা: ${inv.cardSettlementDate}` : `Card Date: ${inv.cardSettlementDate}`}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-4">
                        <div className="font-bold text-slate-900">{inv.customerName || 'Walk-in'}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {inv.customerPhone || 'No Phone'}
                        </div>
                      </td>

                      <td className="px-4 py-4 max-w-xs">
                        <div className="text-slate-800 font-medium truncate flex flex-wrap items-center gap-1.5">
                          {inv.items.map((i, idx) => (
                            <span key={idx} className="inline-flex items-center gap-1">
                              <span>{i.productName}</span>
                              {i.isService ? (
                                <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 inline-flex items-center gap-0.5">
                                  <Wrench className="w-2.5 h-2.5 text-emerald-700" />
                                  <span>Service</span>
                                </span>
                              ) : null}
                              {idx < inv.items.length - 1 && <span className="text-slate-400">,</span>}
                            </span>
                          ))}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {inv.items.reduce((a, b) => a + b.quantity, 0)} item(s) •{' '}
                          {inv.items.flatMap((i) => i.imeis).length > 0 ? (
                            <span className="font-mono text-blue-600">
                              IMEI: {inv.items.flatMap((i) => i.imeis).join(', ')}
                            </span>
                          ) : (
                            'No IMEI tracked'
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-4">
                        <div
                          className={`font-bold font-mono text-sm ${
                            isVoided ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {formatCurrency(isVoided ? inv.total : fin.totalSale, settings.currency)}
                        </div>
                        {fin.cardFeeAmount > 0 && (
                          <div className="text-[10px] text-rose-600 font-mono font-bold">
                            {isBn ? 'বিল:' : 'Bill:'} {formatCurrency(fin.grossInvoiceTotal, settings.currency)} · {isBn ? 'ফি:' : 'Fee:'} -{formatCurrency(fin.cardFeeAmount, settings.currency)}
                          </div>
                        )}
                        {(Number(inv.refundAmount) || 0) > 0 && (
                          <div className="text-[10px] text-rose-700 font-mono font-bold">
                            Refund: -{formatCurrency(inv.refundAmount || 0, settings.currency)}
                          </div>
                        )}
                        {inv.discount > 0 && (
                          <div className="text-[10px] text-amber-700 font-mono">
                            Disc: -{formatCurrency(inv.discount, settings.currency)}
                          </div>
                        )}
                      </td>

                      {canViewProfitCost && (
                        <td className="px-4 py-4">
                          <span
                            className={`font-bold px-2 py-0.5 rounded border ${
                              isVoided
                                ? 'text-slate-500 bg-slate-100 border-slate-200'
                                : 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            }`}
                          >
                            +{formatCurrency(fin.grossProfit, settings.currency)}
                          </span>
                        </td>
                      )}

                      <td className="px-4 py-4">
                        <span className="font-semibold text-slate-800 block">{inv.paymentMethod}</span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.2 rounded mt-0.5 inline-block ${
                            isVoided
                              ? 'bg-rose-100 text-rose-800'
                              : inv.paymentStatus === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {isVoided ? inv.invoiceStatus : inv.paymentStatus}
                        </span>
                      </td>

                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={fastSendingInvoiceId === inv.id}
                            onClick={() => void handleFastSendBackend(inv)}
                            className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 disabled:opacity-60 text-white border border-teal-500 transition-all shadow-xs cursor-pointer inline-flex items-center gap-1 text-xs font-black"
                            title={
                              isBn
                                ? 'সরাসরি ব্যাকএন্ডে PNG ইনভয়েস ও WhatsApp মেসেজ পাঠান'
                                : 'Send PNG Invoice directly via Backend WhatsApp'
                            }
                          >
                            <Zap className={`w-3.5 h-3.5 ${fastSendingInvoiceId === inv.id ? 'animate-pulse' : ''}`} />
                            <span>{fastSendingInvoiceId === inv.id ? '...' : 'Fast Sent'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDirectWhatsApp(inv)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer inline-flex items-center gap-1 text-xs font-bold"
                            title={isBn ? 'হোয়াটসঅ্যাপে ইনভয়েস পাঠান' : 'Send WhatsApp Invoice'}
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </button>
                          <button
                            type="button"
                            disabled={printingInvoiceId === inv.id}
                            onClick={() => void handleQuickSilentPrint(inv)}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-60 font-bold transition-all shadow-xs cursor-pointer inline-flex items-center gap-1 text-xs"
                            title={
                              settings.silentPrintEnabled !== false && (isDesktopApp() || getSilentPrintBridgeInfo().hasSilentBridge)
                                ? isBn
                                  ? 'পপআপ ছাড়াই সরাসরি সাইলেন্ট প্রিন্ট করুন'
                                  : 'Direct silent print (no popup)'
                                : isBn
                                ? 'প্রিন্ট / PDF দেখুন'
                                : 'Print or download PDF invoice'
                            }
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>{printingInvoiceId === inv.id ? '...' : isBn ? 'প্রিন্ট' : 'Print'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewInvoice(inv, false)}
                            className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
                            title={isBn ? 'ইনভয়েস প্রিভিউ / PDF / এডিট দেখুন' : 'View / Edit / PDF Invoice'}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            data-invoice-3dot-trigger
                            onClick={(e) => handleToggleThreeDotMenu(e, inv)}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              openMenu?.invoice.id === inv.id
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
                            }`}
                            title={isBn ? 'আরও অপশন (Return / Refund / Cancel / Edit / Delete)' : 'More Actions (Return / Refund / Cancel / Edit / Delete)'}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                  })}

                  {filteredCreditNotes.length > 0 && (
                    <>
                      <tr className="bg-rose-100/80 border-t-2 border-rose-300">
                        <td
                          colSpan={canViewProfitCost ? 7 : 6}
                          className="px-5 py-2 text-[11px] font-black uppercase tracking-wider text-rose-900"
                        >
                          {isBn
                            ? `CREDIT (ক্রেডিট নোট) — দৈনিক/মোট হিসাব থেকে বিয়োগ (-): ${filteredCreditNotes.length} টি বিল (-${formatCurrency(periodTotals.creditTotal, settings.currency)})`
                            : `CREDIT NOTES — DEDUCTED FROM DAILY / PERIOD TOTAL (-): ${filteredCreditNotes.length} Bill(s) (-${formatCurrency(periodTotals.creditTotal, settings.currency)})`}
                        </td>
                      </tr>
                      {filteredCreditNotes.map((note) => {
                        const { total, vat, base, settlementLabel } = getCreditNoteAmounts(note);
                        return (
                          <tr
                            key={`cn-row-${note.id}`}
                            className="bg-rose-50/50 hover:bg-rose-50 transition-colors border-l-4 border-l-rose-500"
                          >
                            <td className="px-5 py-4">
                              <div className="font-mono font-bold text-rose-700 text-sm flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-rose-600 text-white tracking-wider shadow-2xs">
                                  CREDIT
                                </span>
                                <span>{note.noteNumber || note.id}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {formatDateTime(note.date || note.createdAt)}
                              </div>
                              {note.referenceBillNo && (
                                <div className="text-[10px] font-mono text-rose-700 font-semibold mt-0.5">
                                  Ref Invoice: #{note.referenceBillNo}
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-4">
                              <div className="font-bold text-slate-900">
                                {note.partyName || 'Customer'}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono mt-0.5 flex items-center gap-1">
                                <Phone className="w-3 h-3 text-slate-400" />
                                {note.partyPhone || 'No Phone'}
                              </div>
                            </td>

                            <td className="px-4 py-4 max-w-xs">
                              <div className="text-rose-900 font-bold">
                                {note.reason || (isBn ? 'ক্রেডিট নোট / রিটার্ন সমন্বয়' : 'Credit Note Adjustment')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                                Base: -{formatCurrency(base, settings.currency)}
                                {vat > 0 ? ` • VAT: -${formatCurrency(vat, settings.currency)}` : ''}
                              </div>
                              {note.notes && (
                                <div className="text-[10px] text-slate-500 italic mt-0.5 truncate">
                                  {note.notes}
                                </div>
                              )}
                            </td>

                            <td className="px-4 py-4">
                              <div className="font-black font-mono text-sm text-rose-700">
                                -{formatCurrency(total, settings.currency)}
                              </div>
                              <div className="text-[10px] text-rose-600 font-bold uppercase">
                                {isBn ? 'মোট থেকে বিয়োগ (-)' : 'Deducted from total'}
                              </div>
                            </td>

                            {canViewProfitCost && (
                              <td className="px-4 py-4">
                                <span className="font-bold px-2 py-0.5 rounded border text-rose-700 bg-rose-100/80 border-rose-300 font-mono">
                                  -{formatCurrency(base, settings.currency)}
                                </span>
                              </td>
                            )}

                            <td className="px-4 py-4">
                              <span className="font-semibold text-slate-800 block">
                                {settlementLabel}
                              </span>
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded mt-0.5 inline-block bg-rose-100 text-rose-800 border border-rose-200">
                                CREDIT
                              </span>
                            </td>

                            <td className="px-5 py-4 text-right">
                              {onNavigateToCreditNotes ? (
                                <button
                                  type="button"
                                  onClick={onNavigateToCreditNotes}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-xs cursor-pointer inline-flex items-center gap-1"
                                >
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                  <span>{isBn ? 'ক্রেডিট নোট' : 'View Credit Note'}</span>
                                </button>
                              ) : (
                                <span className="text-[11px] font-bold text-rose-700">
                                  Credit Applied
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </>
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Native Card View (visible only on mobile screens < 768px) */}
            <div className="block md:hidden divide-y divide-slate-100">
              {filteredInvoices.map((inv) => {
                const isVoided =
                  inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned';
                const hasAdjustmentStatus = inv.invoiceStatus && inv.invoiceStatus !== 'Active';
                const fin = calculateInvoiceFinancials(inv);
                return (
                <div key={inv.id} className="p-3.5 space-y-2.5 hover:bg-slate-50 transition-colors">
                  {/* Top Bar: Invoice ID, Date, Status */}
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-black text-blue-700 text-sm">{inv.id}</span>
                        {hasAdjustmentStatus && (
                          <span
                            className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full border ${
                              isVoided
                                ? 'bg-rose-100 text-rose-800 border-rose-300'
                                : 'bg-amber-100 text-amber-800 border-amber-300'
                            }`}
                          >
                            {inv.invoiceStatus}
                          </span>
                        )}
                        {inv.warrantyClaims && inv.warrantyClaims.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-300">
                            <RefreshCw className="w-2.5 h-2.5" />
                            {isBn ? `${inv.warrantyClaims.length}x পরিবর্তন` : `Replaced ${inv.warrantyClaims.length}x`}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{formatDateTime(inv.date)}</div>
                      {inv.cardSettlementDate && inv.cardSettlementDate !== extractLocalDateString(inv.date) && (
                        <div className="inline-block mt-0.5 text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                          {isBn ? `কার্ড জমা: ${inv.cardSettlementDate}` : `Card Date: ${inv.cardSettlementDate}`}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          isVoided
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : inv.paymentStatus === 'Paid'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {isVoided ? inv.invoiceStatus : inv.paymentStatus}
                      </span>
                      <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                        {inv.paymentMethod}
                      </span>
                    </div>
                  </div>

                  {/* Customer Information */}
                  <div className="flex items-center justify-between text-xs bg-slate-50 p-2 rounded-xl">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-[11px]">
                        {(inv.customerName || 'W').charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="font-bold text-slate-800">{inv.customerName || 'Walk-in Customer'}</div>
                        {inv.customerPhone && (
                          <div className="text-[11px] text-slate-500 font-mono">{inv.customerPhone}</div>
                        )}
                      </div>
                    </div>
                    {inv.customerPhone && (
                      <a
                        href={`tel:${inv.customerPhone}`}
                        className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px] flex items-center gap-1"
                      >
                        <Phone className="w-3 h-3" />
                        <span>{isBn ? 'কল' : 'Call'}</span>
                      </a>
                    )}
                  </div>

                  {/* Items Preview */}
                  <div className="text-xs text-slate-700 space-y-1">
                    <div className="text-[11px] text-slate-500 font-medium">
                      {isBn ? `পণ্য (${inv.items.reduce((a, b) => a + b.quantity, 0)} টি):` : `Items (${inv.items.reduce((a, b) => a + b.quantity, 0)}):`}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {inv.items.map((item, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 text-[11px] bg-slate-100 text-slate-800 px-2 py-0.5 rounded font-medium"
                        >
                          <span>{item.productName}</span>
                          <span className="text-slate-400">×{item.quantity}</span>
                          {item.imeis && item.imeis.length > 0 && (
                            <span className="text-[9px] font-mono text-blue-600 bg-blue-50 px-1 rounded">
                              {item.imeis.join(', ')}
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Price & Profit Row */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                    <div>
                      <div className="text-[10px] text-slate-400 font-medium">{isBn ? 'মোট বিল:' : 'Net Sale:'}</div>
                      <div
                        className={`font-mono font-black text-base ${
                          isVoided ? 'line-through text-slate-400' : 'text-slate-900'
                        }`}
                      >
                        {formatCurrency(isVoided ? inv.total : fin.totalSale, settings.currency)}
                      </div>
                      {fin.cardFeeAmount > 0 && (
                        <div className="text-[9.5px] text-rose-600 font-mono font-bold">
                          {isBn ? 'বিল:' : 'Bill:'} {formatCurrency(fin.grossInvoiceTotal, settings.currency)} · {isBn ? 'কার্ড ফি:' : 'Card Fee:'} -{formatCurrency(fin.cardFeeAmount, settings.currency)}
                        </div>
                      )}
                      {(Number(inv.refundAmount) || 0) > 0 && (
                        <div className="text-[10px] text-rose-700 font-mono font-bold">
                          Refund: -{formatCurrency(inv.refundAmount || 0, settings.currency)}
                        </div>
                      )}
                      {inv.discount > 0 && (
                        <div className="text-[9.5px] text-amber-700 font-mono">
                          {isBn ? 'ছাড়: -' : 'Discount: -'}{formatCurrency(inv.discount, settings.currency)}
                        </div>
                      )}
                    </div>
                    {canViewProfitCost && (
                      <div className="text-right">
                        <div className="text-[10px] text-slate-400 font-medium">{isBn ? 'নিট লাভ:' : 'Net Profit:'}</div>
                        <div className="font-bold text-emerald-700 text-xs font-mono">
                          +{formatCurrency(fin.grossProfit, settings.currency)}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Mobile Action Buttons: Fast Sent, WhatsApp, Print & 3-Dot Menu */}
                  <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                    <button
                      type="button"
                      disabled={fastSendingInvoiceId === inv.id}
                      onClick={() => void handleFastSendBackend(inv)}
                      className="flex-1 flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-black text-xs shadow-xs transition-colors cursor-pointer"
                      title={isBn ? 'সরাসরি ব্যাকএন্ড WhatsApp-এ পাঠান' : 'Send directly via Backend WhatsApp'}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>{fastSendingInvoiceId === inv.id ? '...' : 'Fast Sent'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDirectWhatsApp(inv)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                      title={isBn ? 'হোয়াটসঅ্যাপে ইনভয়েস পাঠান' : 'Send invoice via WhatsApp'}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </button>
                    <button
                      type="button"
                      disabled={printingInvoiceId === inv.id}
                      onClick={() => void handleQuickSilentPrint(inv)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer"
                      title={isBn ? 'সরাসরি সাইলেন্ট প্রিন্ট' : 'Direct silent print'}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{printingInvoiceId === inv.id ? '...' : isBn ? 'প্রিন্ট' : 'Print'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewInvoice(inv, false)}
                      className="p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer shrink-0"
                      title={isBn ? 'প্রিভিউ দেখুন' : 'View / PDF'}
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      data-invoice-3dot-trigger
                      onClick={(e) => handleToggleThreeDotMenu(e, inv)}
                      className={`p-2 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                        openMenu?.invoice.id === inv.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border-slate-200'
                      }`}
                      title={isBn ? 'আরও অপশন' : 'More Actions'}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
              })}

              {filteredCreditNotes.length > 0 && (
                <div className="bg-rose-50/40 divide-y divide-rose-200 border-t-2 border-rose-300">
                  <div className="px-3.5 py-2 bg-rose-100/90 text-[11px] font-black uppercase text-rose-900 flex items-center justify-between">
                    <span>
                      {isBn
                        ? `CREDIT (${filteredCreditNotes.length} টি বিল)`
                        : `CREDIT NOTES (${filteredCreditNotes.length})`}
                    </span>
                    <span className="font-mono text-rose-700">
                      -{formatCurrency(periodTotals.creditTotal, settings.currency)}
                    </span>
                  </div>
                  {filteredCreditNotes.map((note) => {
                    const { total, base, settlementLabel } = getCreditNoteAmounts(note);
                    return (
                      <div
                        key={`cn-card-${note.id}`}
                        className="p-3.5 space-y-2 border-l-4 border-l-rose-500 bg-rose-50/60"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-rose-600 text-white">
                                CREDIT
                              </span>
                              <span className="font-mono font-black text-rose-800 text-sm">
                                {note.noteNumber || note.id}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {formatDateTime(note.date || note.createdAt)}
                            </div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-200">
                            {settlementLabel}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs bg-white/80 p-2 rounded-xl border border-rose-200/70">
                          <div>
                            <div className="font-bold text-slate-800">
                              {note.partyName || 'Customer'}
                            </div>
                            {note.partyPhone && (
                              <div className="text-[11px] text-slate-500 font-mono">
                                {note.partyPhone}
                              </div>
                            )}
                          </div>
                          {note.referenceBillNo && (
                            <span className="text-[10px] font-mono text-rose-700 font-bold">
                              Ref #{note.referenceBillNo}
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-rose-900 font-semibold">
                          {note.reason || 'Credit Note Adjustment'}
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-rose-200">
                          <div>
                            <div className="text-[10px] text-rose-700 font-bold">
                              {isBn ? 'মোট থেকে বিয়োগ (-):' : 'Credit Deducted:'}
                            </div>
                            <div className="font-mono font-black text-base text-rose-700">
                              -{formatCurrency(total, settings.currency)}
                            </div>
                          </div>
                          {canViewProfitCost && (
                            <div className="text-right">
                              <div className="text-[10px] text-slate-500 font-medium">
                                {isBn ? 'লাভ সমন্বয়:' : 'Profit Impact:'}
                              </div>
                              <div className="font-bold text-rose-700 text-xs font-mono">
                                -{formatCurrency(base, settings.currency)}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Delete Invoice Confirmation Modal */}
      {invoiceToDelete && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 animate-in zoom-in-95">
            <div className="flex items-start gap-3">
              <div className="p-3 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Delete Invoice #{invoiceToDelete.id}?
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Customer: <strong>{invoiceToDelete.customerName || 'Walk-in'}</strong> ({invoiceToDelete.customerPhone || 'No Phone'}) • Total:{' '}
                  <strong className="text-slate-900 font-mono">
                    {formatCurrency(invoiceToDelete.total, settings.currency)}
                  </strong>
                </p>
              </div>
            </div>

            {/* Inventory Restoration Warning */}
            <div className="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-amber-800">
                <RotateCcw className="w-4 h-4 text-amber-700" />
                Automatic Inventory & Stock Restoration:
              </div>
              <p className="text-[11px] leading-relaxed text-amber-800">
                Deleting this invoice will cancel the transaction, deduct{' '}
                <strong>{formatCurrency(invoiceToDelete.total, settings.currency)}</strong> from total sales and{' '}
                <strong>+{formatCurrency(invoiceToDelete.totalProfit, settings.currency)}</strong> from net profit, and automatically restore the following items back into your inventory:
              </p>

              <div className="space-y-1.5 bg-white/70 p-2.5 rounded-lg border border-amber-200/60 mt-2">
                {invoiceToDelete.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between items-start text-[11px]">
                    <div>
                      <span className="font-bold text-slate-900">
                        +{it.quantity}x {it.productName}
                      </span>
                      {it.imeis && it.imeis.length > 0 && (
                        <div className="text-[10px] text-blue-700 font-mono">
                          IMEI: {it.imeis.join(', ')} (will be made available in stock)
                        </div>
                      )}
                    </div>
                    <span className="font-mono text-slate-700 font-semibold">
                      +{formatCurrency(it.lineTotal, settings.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setInvoiceToDelete(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md shadow-rose-600/20 cursor-pointer transition-all flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Yes, Delete & Restore Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating 3-Dot Action Dropdown Menu */}
      {openMenu && (
        <div
          data-invoice-3dot-menu
          style={{ top: `${openMenu.top}px`, right: `${openMenu.right}px` }}
          className="fixed z-[75] w-48 bg-white rounded-xl shadow-2xl border border-slate-200 py-1.5 animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="px-3 py-1 border-b border-slate-100 mb-1 flex items-center justify-between">
            <span className="text-[10px] font-mono font-bold text-slate-400 truncate">
              #{openMenu.invoice.id}
            </span>
          </div>

          {onReturnCancelRefundInvoice &&
            openMenu.invoice.invoiceStatus !== 'Cancelled' &&
            openMenu.invoice.invoiceStatus !== 'Returned' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const target = openMenu.invoice;
                    setOpenMenu(null);
                    setReturnModalActionTab('return');
                    setInvoiceToReturn(target);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>{isBn ? 'রিটার্ন (Return)' : 'Return'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = openMenu.invoice;
                    setOpenMenu(null);
                    setReturnModalActionTab('refund');
                    setInvoiceToReturn(target);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-amber-700 hover:bg-amber-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                >
                  <Wallet className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{isBn ? 'রিফান্ড (Refund)' : 'Refund'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = openMenu.invoice;
                    setOpenMenu(null);
                    setReturnModalActionTab('cancel');
                    setInvoiceToReturn(target);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer transition-colors"
                >
                  <Ban className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  <span>{isBn ? 'ক্যান্সেল (Cancel)' : 'Cancel'}</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
              </>
            )}

          <button
            type="button"
            disabled={isDownloadingPdfId === openMenu.invoice.id}
            onClick={() => handleDownloadSingleInvoicePdf(openMenu.invoice)}
            className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span>
              {isDownloadingPdfId === openMenu.invoice.id
                ? isBn
                  ? 'PDF তৈরি হচ্ছে...'
                  : 'Preparing PDF...'
                : isBn
                ? 'PDF ডাউনলোড'
                : 'Download PDF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleDownloadSingleInvoiceExcel(openMenu.invoice)}
            className="w-full px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-50 flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{isBn ? 'Excel (.xlsx) ডাউনলোড' : 'Download Excel (.xlsx)'}</span>
          </button>

          <button
            type="button"
            disabled={isSharingInvoiceId === openMenu.invoice.id}
            onClick={() => handleShareInvoicePdf(openMenu.invoice)}
            className="w-full px-3 py-2 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <Share2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span>
              {isSharingInvoiceId === openMenu.invoice.id
                ? isBn
                  ? 'PDF তৈরি হচ্ছে...'
                  : 'Preparing PDF...'
                : isBn
                ? 'শেয়ার (Share PDF)'
                : 'Share (PDF)'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              const target = openMenu.invoice;
              setOpenMenu(null);
              if (onEditInvoice) onEditInvoice(target);
              else onViewInvoice(target, true);
            }}
            className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-800 flex items-center gap-2.5 cursor-pointer transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>{isBn ? 'এডিট (Edit)' : 'Edit'}</span>
          </button>

          {canDeleteRecords && (
            <button
              type="button"
              onClick={() => {
                const target = openMenu.invoice;
                setOpenMenu(null);
                setInvoiceToDelete(target);
              }}
              className="w-full px-3 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600 shrink-0" />
              <span>{isBn ? 'ডিলিট (Delete)' : 'Delete'}</span>
            </button>
          )}
        </div>
      )}

      {shareModalData && (
        <InvoiceShareModal
          invoice={shareModalData.invoice}
          settings={settings}
          pdf={shareModalData.pdf}
          onClose={() => setShareModalData(null)}
          language={language}
        />
      )}

      {/* Return / Cancel / Refund Invoice Modal */}
      {invoiceToReturn && onReturnCancelRefundInvoice && (
        <InvoiceReturnModal
          key={`${invoiceToReturn.id}-${returnModalActionTab}`}
          invoice={invoiceToReturn}
          currency={settings.currency}
          language={language}
          initialActionType={returnModalActionTab}
          onClose={() => setInvoiceToReturn(null)}
          onConfirm={async (payload) => {
            await onReturnCancelRefundInvoice(payload);
            setNotification(
              isBn
                ? `ইনভয়েস #${payload.invoiceId} সফলভাবে ${payload.actionType === 'cancel' ? 'ক্যান্সেল' : payload.actionType === 'refund' ? 'রিফান্ড' : 'রিটার্ন'} করা হয়েছে এবং স্টক ও হিসাব আপডেট হয়েছে।`
                : `Invoice #${payload.invoiceId} ${payload.actionType} processed successfully. Inventory & financial reports updated.`
            );
            setTimeout(() => setNotification(null), 6000);
          }}
        />
      )}

      {/* Quick WhatsApp Dispatch Modal */}
      {whatsAppModalInvoice && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    {isBn ? 'WhatsApp এ ইনভয়েস পাঠান' : 'Send Invoice via WhatsApp'}
                  </h4>
                  <p className="text-xs text-slate-500">
                    {isBn ? 'ইনভয়েস' : 'Invoice'} #{whatsAppModalInvoice.id} • {formatCurrency(whatsAppModalInvoice.total, settings.currency)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWhatsAppModalInvoice(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                  <span>{isBn ? 'গ্রাহকের WhatsApp মোবাইল নম্বর:' : 'Customer WhatsApp Mobile Number:'}</span>
                  <span className="text-[10px] text-slate-400">Bahrain (+973) / BD (+880)</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={targetPhone}
                    onChange={(e) => {
                      setTargetPhone(e.target.value);
                      if (phoneWarning) setPhoneWarning('');
                    }}
                    placeholder={isBn ? 'যেমন: 33782356 বা +973 33782356' : 'e.g. 33782356 or +973 33782356'}
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all text-slate-900"
                  />
                </div>
                {phoneWarning && (
                  <p className="text-[11px] text-rose-600 font-semibold mt-1">
                    {phoneWarning}
                  </p>
                )}
              </div>

              <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-xl p-3 text-[11px] text-emerald-900">
                <div className="font-bold flex items-center gap-1.5 mb-1">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{isBn ? 'গ্রাহক:' : 'Customer:'} {whatsAppModalInvoice.customerName || 'Walk-in Customer'}</span>
                </div>
                <p className="text-[11px] text-emerald-800">
                  {isBn
                    ? 'নিচের যেকোনো বাটনে ক্লিক করলে সরাসরি WhatsApp ওপেন হবে এবং ইনভয়েসের তথ্য চ্যাটে চলে যাবে।'
                    : 'Click any button below to open WhatsApp and send invoice details directly into chat.'}
                </p>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSendFromModal('desktop')}
                  className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                  title={isBn ? 'ওয়েব ব্রাউজার ছাড়া সরাসরি পিসিতে থাকা WhatsApp অ্যাপ ওপেন হবে' : 'Opens PC Desktop WhatsApp application directly without web browser'}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>{isBn ? '🖥️ সরাসরি PC WhatsApp এ পাঠান (ওয়েব ছাড়া পিসি অ্যাপ)' : '🖥️ Send via PC Desktop WhatsApp (Direct App)'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSendFromModal('web')}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
                  title={isBn ? 'ব্রাউজারে WhatsApp Web ওপেন করুন' : 'Open WhatsApp Web in browser'}
                >
                  <ExternalLink className="w-4 h-4 text-emerald-600" />
                  <span>{isBn ? '🌐 WhatsApp Web এ পাঠান (ওয়েব ব্রাউজার)' : '🌐 Send via WhatsApp Web (Browser)'}</span>
                </button>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopySummaryText}
                    className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                  >
                    {whatsAppCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700 font-bold">{isBn ? 'কপি হয়েছে!' : 'Copied!'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isBn ? 'টেক্সট কপি করুন' : 'Copy Text'}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onViewInvoice(whatsAppModalInvoice, false, false);
                      setWhatsAppModalInvoice(null);
                    }}
                    className="py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isBn ? 'পূর্ণাঙ্গ ইনভয়েস দেখুন' : 'View Full Invoice'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Printable Invoices Report Document (Hidden on screen, suppressed while Detailed PDF Modal is open) */}
      {!isDetailedPdfModalOpen && (
      <div className="print-only hidden p-4 text-slate-900 bg-white">
        {/* Printable Header */}
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3 mb-4">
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
              <h1 className="text-xl font-black text-slate-900 uppercase tracking-tight">
                {settings.shopName || 'BULBUL PHONES AND ELECTRONICS'}
              </h1>
              <p className="text-xs font-bold text-blue-900">
                CR NUMBER: {settings.crNumber || '40977-09'}
              </p>
              <p className="text-[10px] text-slate-600">
                {settings.address ||
                  'SHOP 1979A, AIN ABDAN ROAD 846, Block 608 WADIYAN _ SITRA, KINGDOM OF BAHRAIN'}
              </p>
              <p className="text-[10px] text-slate-600">
                Phone / WhatsApp: {settings.phone || '+973 33782356'} | Email: {settings.email || 'bulbulphones@gmail.com'}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="inline-block px-3 py-1 bg-slate-900 text-white font-bold text-xs uppercase rounded">
              Sales Invoices Report
            </div>
            <p className="text-[11px] font-bold text-slate-800 mt-2">
              Period:{' '}
              {datePreset === 'all'
                ? 'All Dates'
                : startDate && endDate
                ? `${startDate} to ${endDate}`
                : datePreset.replace('_', ' ')}
            </p>
            <p className="text-[10px] text-slate-500">
              Generated: {formatDateTime(new Date().toISOString())}
            </p>
          </div>
        </div>

        {/* Printable Summary KPIs */}
        <div className="grid grid-cols-5 gap-2 mb-4 text-center">
          <div className="p-2 border border-slate-300 rounded bg-slate-50">
            <div className="text-[9px] font-bold uppercase text-slate-500">Invoices</div>
            <div className="text-sm font-black text-slate-900">{periodTotals.count}</div>
          </div>
          <div className="p-2 border border-blue-300 rounded bg-blue-50">
            <div className="text-[9px] font-bold uppercase text-blue-700">Total Sales</div>
            <div className="text-sm font-black text-blue-900 font-mono">
              {formatCurrency(periodTotals.totalSales, settings.currency)}
            </div>
          </div>
          <div className="p-2 border border-emerald-300 rounded bg-emerald-50">
            <div className="text-[9px] font-bold uppercase text-emerald-700">Paid Received</div>
            <div className="text-sm font-black text-emerald-900 font-mono">
              {formatCurrency(periodTotals.totalPaid, settings.currency)}
            </div>
          </div>
          <div className="p-2 border border-rose-300 rounded bg-rose-50">
            <div className="text-[9px] font-bold uppercase text-rose-700">Remaining Due</div>
            <div className="text-sm font-black text-rose-900 font-mono">
              {formatCurrency(periodTotals.totalDue, settings.currency)}
            </div>
          </div>
          <div className="p-2 border border-violet-300 rounded bg-violet-50">
            <div className="text-[9px] font-bold uppercase text-violet-700">Net Profit</div>
            <div className="text-sm font-black text-violet-900 font-mono">
              {formatCurrency(periodTotals.totalProfit, settings.currency)}
            </div>
          </div>
        </div>

        {/* Detailed Table */}
        <table className="w-full text-left text-[10px] border border-slate-300">
          <thead className="bg-slate-100 font-bold border-b border-slate-300">
            <tr>
              <th className="p-1.5 border-r border-slate-300">SL</th>
              <th className="p-1.5 border-r border-slate-300">Invoice #</th>
              <th className="p-1.5 border-r border-slate-300">Date</th>
              <th className="p-1.5 border-r border-slate-300">Customer</th>
              <th className="p-1.5 border-r border-slate-300">Items Sold</th>
              <th className="p-1.5 border-r border-slate-300">Method</th>
              <th className="p-1.5 border-r border-slate-300">Status</th>
              <th className="p-1.5 border-r border-slate-300 text-right">Total</th>
              <th className="p-1.5 border-r border-slate-300 text-right">Paid</th>
              <th className="p-1.5 text-right">Due</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 font-mono">
            {filteredInvoices.map((inv, idx) => {
              const due = Math.max(0, inv.total - (inv.paidAmount || 0));
              return (
                <tr key={inv.id} className="odd:bg-white even:bg-slate-50">
                  <td className="p-1.5 border-r border-slate-200">{idx + 1}</td>
                  <td className="p-1.5 border-r border-slate-200 font-bold text-blue-900">
                    {inv.id}
                  </td>
                  <td className="p-1.5 border-r border-slate-200">{formatDate(inv.date)}</td>
                  <td className="p-1.5 border-r border-slate-200 font-sans">
                    <strong>{inv.customerName || 'Walk-in'}</strong>
                    {inv.customerPhone ? (
                      <span className="block text-[8.5px] text-slate-500 font-mono">
                        {inv.customerPhone}
                      </span>
                    ) : null}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 font-sans">
                    {inv.items.map((it) => `${it.productName} (x${it.quantity})`).join(', ')}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 font-sans">{inv.paymentMethod}</td>
                  <td className="p-1.5 border-r border-slate-200 font-sans font-bold">
                    {inv.paymentStatus}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 text-right font-bold">
                    {formatCurrency(inv.total, settings.currency)}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 text-right text-emerald-700">
                    {formatCurrency(inv.paidAmount || 0, settings.currency)}
                  </td>
                  <td className="p-1.5 text-right text-rose-700 font-bold">
                    {due > 0 ? formatCurrency(due, settings.currency) : '-'}
                  </td>
                </tr>
              );
            })}

            {filteredCreditNotes.map((note, idx) => {
              const { total, settlementLabel } = getCreditNoteAmounts(note);
              return (
                <tr key={`print-cn-${note.id}`} className="bg-rose-50 text-rose-900">
                  <td className="p-1.5 border-r border-slate-200">{filteredInvoices.length + idx + 1}</td>
                  <td className="p-1.5 border-r border-slate-200 font-bold text-rose-700">
                    [CREDIT] {note.noteNumber || note.id}
                  </td>
                  <td className="p-1.5 border-r border-slate-200">
                    {formatDate(note.date || note.createdAt)}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 font-sans">
                    <strong>{note.partyName || 'Customer'}</strong>
                    {note.partyPhone ? (
                      <span className="block text-[8.5px] text-slate-500 font-mono">
                        {note.partyPhone}
                      </span>
                    ) : null}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 font-sans font-bold">
                    CREDIT: {note.reason || 'Adjustment'}
                    {note.referenceBillNo ? ` (Ref: ${note.referenceBillNo})` : ''}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 font-sans">{settlementLabel}</td>
                  <td className="p-1.5 border-r border-slate-200 font-sans font-black text-rose-700">
                    CREDIT (-)
                  </td>
                  <td className="p-1.5 border-r border-slate-200 text-right font-black text-rose-700">
                    -{formatCurrency(total, settings.currency)}
                  </td>
                  <td className="p-1.5 border-r border-slate-200 text-right text-rose-700">
                    {note.settlementMode === 'cash' || note.settlementMode === 'bank'
                      ? `-${formatCurrency(total, settings.currency)}`
                      : '-'}
                  </td>
                  <td className="p-1.5 text-right text-rose-700 font-bold">
                    {note.settlementMode === 'adjust_due'
                      ? `-${formatCurrency(total, settings.currency)}`
                      : '-'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Signatures */}
        <div className="flex items-center justify-between pt-8 mt-6 border-t border-slate-300 text-[10px]">
          <div>
            <div className="w-40 border-b border-slate-400 mb-1"></div>
            <span>Prepared By (Admin)</span>
          </div>
          <div className="text-right">
            <div className="w-48 border-b border-slate-400 mb-1 ml-auto"></div>
            <span>Authorized Signature &amp; Seal</span>
          </div>
        </div>
      </div>
      )}

      {/* Detailed Field-Configurable Invoices PDF Modal */}
      {isDetailedPdfModalOpen && (
        <DetailedInvoicesPdfModal
          invoices={filteredInvoices}
          creditNotes={filteredCreditNotes}
          debitNotes={filteredDebitNotes}
          inventory={inventory}
          customers={customers}
          settings={settings}
          periodLabel={activePeriodLabel}
          startDate={startDate || undefined}
          endDate={endDate || undefined}
          canViewProfitCost={canViewProfitCost}
          language={language}
          onClose={() => setIsDetailedPdfModalOpen(false)}
          onExportExcel={handleDownloadInvoicesExcel}
        />
      )}
    </div>
  );
};

