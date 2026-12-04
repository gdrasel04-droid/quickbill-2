import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  MessageSquare,
  Printer,
  Share2,
  SlidersHorizontal,
  Square,
  X,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CreditDebitNote, CustomerRecord, InventoryItem, Invoice, ShopSettings } from '../types';
import {
  formatCurrency,
  formatDateTime,
  getShopCountryLabels,
  openWhatsAppLink,
  sanitizePdfText,
} from '../utils/helpers';
import { calculateInvoiceFinancials, extractLocalDateString, getInvoiceAccountingDate } from '../utils/calculations';
import { canNativeSharePdfFile, triggerBlobDownload } from '../utils/invoicePdfShare';
import { preloadLogoImage } from '../utils/whatsappDispatch';
import { Language } from '../utils/i18n';
import { scopedKey } from '../utils/storage';

export type DetailedPdfFieldKey =
  | 'invoiceNumber'
  | 'date'
  | 'time'
  | 'customerName'
  | 'customerPhone'
  | 'customerAddress'
  | 'staffSalesman'
  | 'itemName'
  | 'itemCodeSku'
  | 'barcode'
  | 'imei'
  | 'description'
  | 'returnRefundStatus'
  | 'quantity'
  | 'purchaseCostPrice'
  | 'salePriceUnitPrice'
  | 'discount'
  | 'vat'
  | 'lineTotal'
  | 'invoiceTotal'
  | 'paid'
  | 'due'
  | 'paymentMethod'
  | 'cogs'
  | 'profit'
  | 'creditNotes'
  | 'debitNotes';

interface FieldDefinition {
  key: DetailedPdfFieldKey;
  label: string;
  labelBn: string;
  group: 'header' | 'item' | 'financial' | 'notes';
  requiresCostPermission?: boolean;
}

const ALL_FIELD_DEFINITIONS: FieldDefinition[] = [
  // 1. Invoice & Customer Information
  { key: 'invoiceNumber', label: 'Invoice Number', labelBn: 'ইনভয়েস নম্বর', group: 'header' },
  { key: 'date', label: 'Date', labelBn: 'তারিখ', group: 'header' },
  { key: 'time', label: 'Time', labelBn: 'সময়', group: 'header' },
  { key: 'customerName', label: 'Customer Name', labelBn: 'কাস্টমারের নাম', group: 'header' },
  { key: 'customerPhone', label: 'Customer Phone', labelBn: 'কাস্টমার ফোন', group: 'header' },
  { key: 'customerAddress', label: 'Customer Address', labelBn: 'কাস্টমার ঠিকানা', group: 'header' },
  { key: 'staffSalesman', label: 'Staff / Salesman', labelBn: 'স্টাফ / সেলসম্যান', group: 'header' },

  // 2. Line Item & Product Details
  { key: 'itemName', label: 'Item Name', labelBn: 'পণ্যের নাম', group: 'item' },
  { key: 'itemCodeSku', label: 'Item Code/SKU', labelBn: 'আইটেম কোড / SKU', group: 'item' },
  { key: 'barcode', label: 'Barcode', labelBn: 'বারকোড', group: 'item' },
  { key: 'imei', label: 'IMEI', labelBn: 'IMEI / সিরিয়াল', group: 'item' },
  { key: 'description', label: 'Description', labelBn: 'বিবরণ ও ওয়ারেন্টি', group: 'item' },
  { key: 'returnRefundStatus', label: 'Return / Refund Status', labelBn: 'রিটার্ন / রিফান্ড স্ট্যাটাস', group: 'item' },
  { key: 'quantity', label: 'Quantity', labelBn: 'পরিমাণ (Qty)', group: 'item' },
  {
    key: 'purchaseCostPrice',
    label: 'Purchase/Cost Price',
    labelBn: 'ক্রয় মূল্য (Cost)',
    group: 'item',
    requiresCostPermission: true,
  },
  { key: 'salePriceUnitPrice', label: 'Sale Price/Unit Price', labelBn: 'বিক্রয় মূল্য (Unit)', group: 'item' },

  // 3. Financials, Payment & Profitability
  { key: 'discount', label: 'Discount', labelBn: 'ডিসকাউন্ট', group: 'financial' },
  { key: 'vat', label: 'VAT', labelBn: 'ভ্যাট (VAT)', group: 'financial' },
  { key: 'lineTotal', label: 'Line Total', labelBn: 'লাইন মোট', group: 'financial' },
  { key: 'invoiceTotal', label: 'Invoice Total', labelBn: 'ইনভয়েস মোট', group: 'financial' },
  { key: 'paid', label: 'Paid', labelBn: 'পরিশোধিত (Paid)', group: 'financial' },
  { key: 'due', label: 'Due', labelBn: 'বাকি (Due)', group: 'financial' },
  { key: 'paymentMethod', label: 'Payment Method', labelBn: 'পেমেন্ট মেথড', group: 'financial' },
  {
    key: 'cogs',
    label: 'COGS',
    labelBn: 'পণ্যের খরচ (COGS)',
    group: 'financial',
    requiresCostPermission: true,
  },
  {
    key: 'profit',
    label: 'Profit',
    labelBn: 'লাভ (Profit)',
    group: 'financial',
    requiresCostPermission: true,
  },

  // 4. Credit & Debit Notes
  { key: 'creditNotes', label: 'Credit Note (-)', labelBn: 'ক্রেডিট নোট (Credit -)', group: 'notes' },
  { key: 'debitNotes', label: 'Debit Note (+)', labelBn: 'ডেবিট নোট (Debit +)', group: 'notes' },
];

const STORAGE_KEY_PREFIX = 'pos_detailed_invoice_pdf_fields_v2';

interface DetailedInvoicesPdfModalProps {
  invoices: Invoice[];
  creditNotes?: CreditDebitNote[];
  debitNotes?: CreditDebitNote[];
  inventory?: InventoryItem[];
  customers?: CustomerRecord[];
  settings: ShopSettings;
  periodLabel: string;
  startDate?: string;
  endDate?: string;
  canViewProfitCost?: boolean;
  language?: Language;
  onClose: () => void;
  onExportExcel?: (options?: { includeCreditNotes?: boolean; includeDebitNotes?: boolean }) => void;
}

interface EnrichedLineItem {
  sl: number;
  itemName: string;
  itemCodeSku: string;
  barcode: string;
  imei: string;
  description: string;
  returnRefundStatus: string;
  quantity: number;
  costPrice: number;
  unitPrice: number;
  discountShare: number;
  vatShare: number;
  lineTotal: number;
  cogs: number;
  profit: number;
}

interface EnrichedInvoiceEntry {
  index: number;
  invoice: Invoice;
  invoiceNumber: string;
  dateStr: string;
  timeStr: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  staffSalesman: string;
  paymentMethod: string;
  statusLabel: string;
  discount: number;
  vat: number;
  cogs: number;
  profit: number;
  invoiceTotal: number;
  paid: number;
  due: number;
  lines: EnrichedLineItem[];
}

const formatTimeShort = (isoOrDate: string): string => {
  if (!isoOrDate) return '-';
  const parsed = new Date(isoOrDate);
  if (isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

const formatAmountPlain = (val: number): string => {
  const num = Number(val) || 0;
  return num.toFixed(3);
};

const getShortCurrencyLabel = (currency?: string): string => {
  const c = (currency || 'BHD').trim().toUpperCase();
  if (c === 'BHD') return 'BD';
  return c;
};

const normalizePhoneTail = (phone?: string): string =>
  (phone || '').replace(/\D/g, '').slice(-8);

export const DetailedInvoicesPdfModal: React.FC<DetailedInvoicesPdfModalProps> = ({
  invoices,
  creditNotes = [],
  debitNotes = [],
  inventory = [],
  customers = [],
  settings,
  periodLabel,
  startDate,
  endDate,
  canViewProfitCost = true,
  language = 'en',
  onClose,
  onExportExcel,
}) => {
  const isBn = language === 'bn';
  const cur = settings.currency || 'BHD';
  const shortCur = getShortCurrencyLabel(cur);

  const availableFields = useMemo(
    () =>
      ALL_FIELD_DEFINITIONS.filter(
        (f) => canViewProfitCost || !f.requiresCostPermission
      ),
    [canViewProfitCost]
  );

  const storageKey = scopedKey(
    `${STORAGE_KEY_PREFIX}_${(settings.shopName || 'shop')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .toLowerCase()}`
  );

  const [selectedFields, setSelectedFields] = useState<Set<DetailedPdfFieldKey>>(() => {
    const allowedKeys = new Set(availableFields.map((f) => f.key));
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((k): k is DetailedPdfFieldKey =>
            allowedKeys.has(k as DetailedPdfFieldKey)
          );
          if (filtered.length > 0) return new Set(filtered);
        }
      }
    } catch {
      // Ignore storage read errors
    }
    return new Set(availableFields.map((f) => f.key));
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(Array.from(selectedFields)));
    } catch {
      // Ignore storage write errors
    }
  }, [selectedFields, storageKey]);

  const [activeTab, setActiveTab] = useState<'fields' | 'preview'>('fields');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(null), 4500);
  };

  // Lookup maps for Inventory SKU/Barcode/Description and Customer Address
  const inventoryById = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    inventory.forEach((it) => {
      if (it?.id) map.set(it.id, it);
    });
    return map;
  }, [inventory]);

  const inventoryByName = useMemo(() => {
    const map = new Map<string, InventoryItem>();
    inventory.forEach((it) => {
      if (it?.name) map.set(it.name.trim().toLowerCase(), it);
    });
    return map;
  }, [inventory]);

  const customerByPhone = useMemo(() => {
    const map = new Map<string, CustomerRecord>();
    customers.forEach((c) => {
      const tail = normalizePhoneTail(c.phone);
      if (tail) map.set(tail, c);
    });
    return map;
  }, [customers]);

  const customerByName = useMemo(() => {
    const map = new Map<string, CustomerRecord>();
    customers.forEach((c) => {
      if (c.name) map.set(c.name.trim().toLowerCase(), c);
    });
    return map;
  }, [customers]);

  const activeCreditNotes = useMemo(
    () =>
      (creditNotes || [])
        .filter((n) => n && n.noteType === 'credit' && n.status !== 'cancelled')
        .sort(
          (a, b) =>
            new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
        ),
    [creditNotes]
  );

  const activeDebitNotes = useMemo(
    () =>
      (debitNotes || [])
        .filter((n) => n && n.noteType === 'debit' && n.status !== 'cancelled')
        .sort(
          (a, b) =>
            new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
        ),
    [debitNotes]
  );

  const includeCreditNotes = selectedFields.has('creditNotes');
  const includeDebitNotes = selectedFields.has('debitNotes');

  // Enrich all invoices & compute accurate KPI metrics (respecting Credit/Debit checkboxes)
  const { enrichedInvoices, summaryTotals, rangeFileTag, docRef } = useMemo(() => {
    const sorted = [...invoices].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    let totalSales = 0;
    let totalCogs = 0;
    let totalProfit = 0;
    let totalPaid = 0;
    let totalDue = 0;
    let totalItemsCount = 0;

    const enriched: EnrichedInvoiceEntry[] = sorted.map((inv, idx) => {
      const fin = calculateInvoiceFinancials(inv);
      totalSales += fin.totalSale;
      totalCogs += fin.totalCost;
      totalProfit += fin.grossProfit;
      totalPaid += fin.paidAmount;
      totalDue += fin.dueAmount;

      const phoneTail = normalizePhoneTail(inv.customerPhone);
      const matchedCustomer =
        (phoneTail ? customerByPhone.get(phoneTail) : undefined) ||
        (inv.customerName
          ? customerByName.get(inv.customerName.trim().toLowerCase())
          : undefined);

      const actualDate = extractLocalDateString(inv.date) || (inv.date || '').slice(0, 10) || '-';
      const acctDate = extractLocalDateString(getInvoiceAccountingDate(inv)) || actualDate;
      const invDate = inv.cardSettlementDate && acctDate !== actualDate ? `${actualDate} (Card: ${acctDate})` : actualDate;
      const invTime = formatTimeShort(inv.date);
      const rawStatus =
        inv.invoiceStatus && inv.invoiceStatus !== 'Active'
          ? inv.invoiceStatus
          : inv.paymentStatus || 'Paid';

      const invSubtotal =
        Number(inv.subtotal) > 0
          ? Number(inv.subtotal)
          : (inv.items || []).reduce((s, it) => s + (Number(it.lineTotal) || 0), 0);

      const items = inv.items || [];
      const lines: EnrichedLineItem[] = items.map((it, itemIdx) => {
        const invMatch =
          (it.productId ? inventoryById.get(it.productId) : undefined) ||
          (it.productName ? inventoryByName.get(it.productName.trim().toLowerCase()) : undefined);

        const qty = Math.max(1, Number(it.quantity) || 1);
        totalItemsCount +=
          inv.invoiceStatus !== 'Cancelled' && inv.invoiceStatus !== 'Returned' ? qty : 0;

        const costPrice = it.isService ? 0 : Math.max(0, Number(it.buyPrice) || 0);
        const unitPrice = Math.max(0, Number(it.sellPrice) || 0);
        const lineTotal =
          typeof it.lineTotal === 'number' && !isNaN(it.lineTotal)
            ? +it.lineTotal.toFixed(3)
            : +(unitPrice * qty).toFixed(3);
        const cogs = it.isService ? 0 : +(costPrice * qty).toFixed(3);

        const shareRatio = invSubtotal > 0 ? lineTotal / invSubtotal : items.length > 0 ? 1 / items.length : 0;
        const discountShare = +((Number(inv.discount) || 0) * shareRatio).toFixed(3);
        const vatShare = +((Number(inv.tax) || 0) * shareRatio).toFixed(3);

        const baseProfit =
          typeof it.profit === 'number' && !isNaN(it.profit)
            ? it.profit
            : Math.max(0, lineTotal - cogs);
        const profit = +Math.max(0, baseProfit - discountShare).toFixed(3);

        const sku =
          it.productId && !it.productId.startsWith('custom-')
            ? it.productId
            : invMatch?.id || '-';
        const barcode = invMatch?.barcode || (it.imeis && it.imeis[0]) || '-';
        const imei = (it.imeis || []).filter(Boolean).join(', ') || '-';

        const descParts: string[] = [];
        if (it.description && it.description.trim()) {
          descParts.push(it.description.trim());
        } else if (it.category && it.category.trim()) {
          descParts.push(it.category.trim().toLowerCase());
        }
        const warrantyText = (it.warranty || invMatch?.description || '').trim();
        if (warrantyText) {
          descParts.push(`Warranty: ${warrantyText}`);
        }

        let returnRefundStatus = '—';
        if (inv.invoiceStatus && inv.invoiceStatus !== 'Active') {
          const returnedEntry = (inv.returnedItems || []).find(
            (r) => r.productId === it.productId || r.productName === it.productName
          );
          if (returnedEntry) {
            returnRefundStatus = `${inv.invoiceStatus} (${returnedEntry.quantity})`;
          } else {
            returnRefundStatus = inv.invoiceStatus;
          }
        }

        return {
          sl: itemIdx + 1,
          itemName: it.productName || 'Item',
          itemCodeSku: sku,
          barcode,
          imei,
          description: descParts.join(' · ') || '-',
          returnRefundStatus,
          quantity: qty,
          costPrice,
          unitPrice,
          discountShare,
          vatShare,
          lineTotal,
          cogs,
          profit,
        };
      });

      const refundSuffix =
        (Number(inv.refundAmount) || 0) > 0 && rawStatus !== 'Active'
          ? ` (Refund: ${formatAmountPlain(inv.refundAmount || 0)} ${shortCur})`
          : '';

      return {
        index: idx + 1,
        invoice: inv,
        invoiceNumber: inv.id,
        dateStr: invDate,
        timeStr: invTime,
        customerName: inv.customerName || 'Walk-in Customer',
        customerPhone: inv.customerPhone || 'N/A',
        customerAddress: matchedCustomer?.address?.trim() || 'Bahrain',
        staffSalesman: inv.agentName?.trim() || 'Not Assigned',
        paymentMethod: `${inv.paymentMethod || 'Cash'}${refundSuffix}`,
        statusLabel: rawStatus,
        discount: +(Number(inv.discount) || 0).toFixed(3),
        vat: +(Number(inv.tax) || 0).toFixed(3),
        cogs: +fin.totalCost.toFixed(3),
        profit: +fin.grossProfit.toFixed(3),
        invoiceTotal: +fin.totalSale.toFixed(3),
        paid: +fin.paidAmount.toFixed(3),
        due: +fin.dueAmount.toFixed(3),
        lines,
      };
    });

    // Deduct active Credit Notes from period totals ONLY when Credit Note checkbox is marked
    let creditTotal = 0;
    let creditProfitDeduction = 0;
    let creditPaidDeduction = 0;
    let creditDueDeduction = 0;
    if (includeCreditNotes) {
      activeCreditNotes.forEach((n) => {
        const tot = Math.max(0, Number(n.totalAmount) || 0);
        const vat = Math.max(0, Number(n.vatAmount) || 0);
        const base = Math.max(
          0,
          typeof n.taxableAmount === 'number' && !isNaN(n.taxableAmount)
            ? n.taxableAmount
            : tot - vat
        );
        creditTotal += tot;
        creditProfitDeduction += base;
        if (n.settlementMode === 'cash' || n.settlementMode === 'bank') {
          creditPaidDeduction += tot;
        } else {
          creditDueDeduction += tot;
        }
      });
    }

    const debitTotal = includeDebitNotes
      ? activeDebitNotes.reduce((sum, n) => sum + Math.max(0, Number(n.totalAmount) || 0), 0)
      : 0;

    totalSales = +(totalSales - creditTotal).toFixed(3);
    totalProfit = +(totalProfit - creditProfitDeduction).toFixed(3);
    totalPaid = +(totalPaid - creditPaidDeduction).toFixed(3);
    totalDue = +Math.max(0, totalDue - creditDueDeduction).toFixed(3);

    const todayIso = extractLocalDateString(new Date().toISOString());
    const minDate =
      startDate ||
      (enriched.length > 0 ? enriched[enriched.length - 1].dateStr : todayIso);
    const maxDate =
      endDate ||
      (enriched.length > 0 ? enriched[0].dateStr : todayIso);
    const fileTag = `Invoice_Details_${minDate}_to_${maxDate}.pdf`;
    const refNo = `INV-REP-${todayIso.replace(/-/g, '')}`;

    const marginPercent =
      totalSales > 0 ? +((totalProfit / totalSales) * 100).toFixed(1) : 0;

    return {
      enrichedInvoices: enriched,
      summaryTotals: {
        invoiceCount: enriched.length,
        creditCount: includeCreditNotes ? activeCreditNotes.length : 0,
        creditTotal: +creditTotal.toFixed(3),
        debitCount: includeDebitNotes ? activeDebitNotes.length : 0,
        debitTotal: +debitTotal.toFixed(3),
        totalItemsCount,
        totalSales: +totalSales.toFixed(3),
        totalCogs: +totalCogs.toFixed(3),
        totalProfit: +totalProfit.toFixed(3),
        marginPercent,
        totalPaid: +totalPaid.toFixed(3),
        totalDue: +totalDue.toFixed(3),
      },
      rangeFileTag: fileTag,
      docRef: refNo,
    };
  }, [
    invoices,
    activeCreditNotes,
    activeDebitNotes,
    includeCreditNotes,
    includeDebitNotes,
    inventoryById,
    inventoryByName,
    customerByPhone,
    customerByName,
    startDate,
    endDate,
    shortCur,
  ]);

  const isFieldChecked = (key: DetailedPdfFieldKey): boolean => selectedFields.has(key);

  const toggleField = (key: DetailedPdfFieldKey) => {
    setSelectedFields((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size <= 1) return prev; // Keep at least 1 field selected
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelectedFields(new Set(availableFields.map((f) => f.key)));
  };

  const handleClearAll = () => {
    setSelectedFields(new Set<DetailedPdfFieldKey>(['invoiceNumber', 'itemName', 'invoiceTotal']));
  };

  const headerFields = useMemo(
    () => availableFields.filter((f) => f.group === 'header'),
    [availableFields]
  );
  const itemFields = useMemo(
    () => availableFields.filter((f) => f.group === 'item'),
    [availableFields]
  );
  const financialFields = useMemo(
    () => availableFields.filter((f) => f.group === 'financial'),
    [availableFields]
  );
  const notesFields = useMemo(
    () => availableFields.filter((f) => f.group === 'notes'),
    [availableFields]
  );

  // Visible Table Columns (in exact order of Screenshot 1)
  const visibleTableColumns = useMemo(() => {
    const cols: Array<{
      key: DetailedPdfFieldKey;
      header: string;
      align: 'left' | 'right' | 'center';
    }> = [];

    if (isFieldChecked('itemName')) cols.push({ key: 'itemName', header: 'ITEM NAME', align: 'left' });
    if (isFieldChecked('itemCodeSku')) cols.push({ key: 'itemCodeSku', header: 'CODE / SKU', align: 'left' });
    if (isFieldChecked('barcode')) cols.push({ key: 'barcode', header: 'BARCODE', align: 'left' });
    if (isFieldChecked('imei')) cols.push({ key: 'imei', header: 'IMEI', align: 'left' });
    if (isFieldChecked('description')) cols.push({ key: 'description', header: 'DESCRIPTION', align: 'left' });
    if (isFieldChecked('returnRefundStatus')) cols.push({ key: 'returnRefundStatus', header: 'RETURN / REFUND', align: 'center' });
    if (isFieldChecked('quantity')) cols.push({ key: 'quantity', header: 'QTY', align: 'center' });
    if (canViewProfitCost && isFieldChecked('purchaseCostPrice')) {
      cols.push({ key: 'purchaseCostPrice', header: 'COST PRICE', align: 'right' });
    }
    if (isFieldChecked('salePriceUnitPrice')) cols.push({ key: 'salePriceUnitPrice', header: 'UNIT PRICE', align: 'right' });
    if (isFieldChecked('discount')) cols.push({ key: 'discount', header: 'DISC.', align: 'right' });
    if (isFieldChecked('vat')) cols.push({ key: 'vat', header: 'VAT', align: 'right' });
    if (isFieldChecked('lineTotal')) cols.push({ key: 'lineTotal', header: 'LINE TOTAL', align: 'right' });
    if (canViewProfitCost && isFieldChecked('cogs')) {
      cols.push({ key: 'cogs', header: 'COGS', align: 'right' });
    }
    if (canViewProfitCost && isFieldChecked('profit')) {
      cols.push({ key: 'profit', header: 'PROFIT', align: 'right' });
    }

    return cols;
  }, [selectedFields, canViewProfitCost]);

  const buildInvoiceHeaderLine = (entry: EnrichedInvoiceEntry): string => {
    const parts: string[] = [];
    if (isFieldChecked('invoiceNumber')) {
      parts.push(`#${entry.index} • ${entry.invoiceNumber}`);
    } else {
      parts.push(`#${entry.index}`);
    }
    if (isFieldChecked('date')) parts.push(`Date: ${entry.dateStr}`);
    if (isFieldChecked('time')) parts.push(`Time: ${entry.timeStr}`);
    if (isFieldChecked('customerName')) parts.push(`Customer: ${entry.customerName}`);
    if (isFieldChecked('customerPhone')) parts.push(`Phone: ${entry.customerPhone}`);
    if (isFieldChecked('customerAddress')) parts.push(`Address: ${entry.customerAddress}`);
    if (isFieldChecked('staffSalesman')) parts.push(`Staff / Salesman: ${entry.staffSalesman}`);
    if (isFieldChecked('paymentMethod')) {
      parts.push(`Pay: ${entry.paymentMethod.toUpperCase()}`);
    }
    return parts.join('   |   ');
  };

  const buildInvoiceFooterLine = (entry: EnrichedInvoiceEntry): string => {
    const parts: string[] = [];
    if (isFieldChecked('discount')) parts.push(`Discount: ${formatAmountPlain(entry.discount)} ${shortCur}`);
    if (isFieldChecked('vat')) parts.push(`VAT: ${formatAmountPlain(entry.vat)} ${shortCur}`);
    if (canViewProfitCost && isFieldChecked('cogs')) {
      parts.push(`COGS: ${formatAmountPlain(entry.cogs)} ${shortCur}`);
    }
    if (canViewProfitCost && isFieldChecked('profit')) {
      parts.push(`Profit: ${formatAmountPlain(entry.profit)} ${shortCur}`);
    }
    if (isFieldChecked('invoiceTotal')) parts.push(`Invoice Total: ${formatAmountPlain(entry.invoiceTotal)} ${shortCur}`);
    if (isFieldChecked('paid')) parts.push(`Paid: ${formatAmountPlain(entry.paid)} ${shortCur}`);
    if (isFieldChecked('due')) parts.push(`Due: ${formatAmountPlain(entry.due)} ${shortCur}`);
    return parts.join('   •   ');
  };

  const getCellTextForPdf = (line: EnrichedLineItem, colKey: DetailedPdfFieldKey): string => {
    switch (colKey) {
      case 'itemName':
        return sanitizePdfText(line.itemName);
      case 'itemCodeSku':
        return sanitizePdfText(line.itemCodeSku);
      case 'barcode':
        return sanitizePdfText(line.barcode);
      case 'imei':
        return sanitizePdfText(line.imei);
      case 'description':
        return sanitizePdfText(line.description);
      case 'returnRefundStatus':
        return line.returnRefundStatus === '—' ? '-' : sanitizePdfText(line.returnRefundStatus);
      case 'quantity':
        return String(line.quantity);
      case 'purchaseCostPrice':
        return formatAmountPlain(line.costPrice);
      case 'salePriceUnitPrice':
        return formatAmountPlain(line.unitPrice);
      case 'discount':
        return formatAmountPlain(line.discountShare);
      case 'vat':
        return formatAmountPlain(line.vatShare);
      case 'lineTotal':
        return formatAmountPlain(line.lineTotal);
      case 'cogs':
        return formatAmountPlain(line.cogs);
      case 'profit':
        return formatAmountPlain(line.profit);
      default:
        return '-';
    }
  };

  const buildDetailedPdfDocument = async (): Promise<{ blob: Blob; filename: string; doc: jsPDF }> => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
    const pageW = doc.internal.pageSize.getWidth(); // 297mm
    const pageH = doc.internal.pageSize.getHeight(); // 210mm
    const margin = 8;
    const contentW = pageW - margin * 2;

    // Preload shop logo safely
    let logoDataUrl: string | null = null;
    try {
      const img = await preloadLogoImage(settings.logoUrl || '/logo.png');
      if (img) {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth || 120;
        c.height = img.naturalHeight || 120;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          logoDataUrl = c.toDataURL('image/png');
        }
      }
    } catch {
      logoDataUrl = null;
    }

    // 1. Top Header (compact vertical footprint, crisp readable typography)
    let headerTextX = margin;
    if (logoDataUrl) {
      try {
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(margin, 7.5, 11.5, 11.5, 2, 2, 'S');
        doc.addImage(logoDataUrl, 'PNG', margin + 0.6, 8.1, 10.3, 10.3);
        headerTextX = margin + 14;
      } catch {
        headerTextX = margin;
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase(), headerTextX, 11.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text('Retail POS Sales & Invoices Accounting Ledger', headerTextX, 15.8);

    const countryLabels = getShopCountryLabels(settings);
    const addrParts: string[] = [];
    if (settings.address) addrParts.push(sanitizePdfText(settings.address));
    if (settings.phone) addrParts.push(`Tel: ${sanitizePdfText(settings.phone)}`);
    if (settings.email) addrParts.push(sanitizePdfText(settings.email));
    doc.setFontSize(7.3);
    doc.text(addrParts.join(' · ') || countryLabels.defaultAddress, margin, 21.8, { maxWidth: 205 });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(30, 41, 59);
    const regLine = `${countryLabels.regShort}: ${sanitizePdfText(settings.crNumber || (countryLabels.isBD ? 'N/A' : '94103-1'))}   •   ${countryLabels.taxShort}: ${sanitizePdfText(
      settings.vatAccountNumber || 'N/A'
    )}`;
    doc.text(regLine, margin, 25.8);

    // Right badge + meta
    const badgeW = 62;
    const badgeX = pageW - margin - badgeW;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(badgeX, 7.5, badgeW, 6.4, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.text('SALES INVOICES REPORT', badgeX + badgeW / 2, 11.8, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(71, 85, 105);
    doc.text(`Doc Ref: ${docRef}`, pageW - margin, 17.2, { align: 'right' });
    doc.text(`Generated: ${sanitizePdfText(formatDateTime(new Date().toISOString()))}`, pageW - margin, 21.0, {
      align: 'right',
    });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(29, 78, 216);
    doc.text(`Period: ${sanitizePdfText(periodLabel)}`, pageW - margin, 25.2, { align: 'right' });

    // Divider line
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.45);
    doc.line(margin, 28.0, pageW - margin, 28.0);

    // 2. KPI Summary Box
    const kpiBoxY = 30.0;
    const kpiBoxH = 15.2;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(margin, kpiBoxY, contentW, kpiBoxH, 2.2, 2.2, 'FD');

    const kpiCards: Array<{
      title: string;
      value: string;
      sub: string;
      valColor?: [number, number, number];
    }> = [
      {
        title: 'TOTAL INVOICES',
        value: String(summaryTotals.invoiceCount),
        sub: [
          `${summaryTotals.totalItemsCount} items`,
          summaryTotals.creditCount > 0 ? `${summaryTotals.creditCount} Credit` : '',
          summaryTotals.debitCount > 0 ? `${summaryTotals.debitCount} Debit` : '',
        ]
          .filter(Boolean)
          .join(' • '),
      },
      {
        title: 'TOTAL SALES',
        value: `${formatAmountPlain(summaryTotals.totalSales)} ${shortCur}`,
        sub:
          summaryTotals.creditCount > 0
            ? `After -${formatAmountPlain(summaryTotals.creditTotal)} Credit`
            : 'Revenue',
      },
      ...(canViewProfitCost
        ? [
            {
              title: 'TOTAL COGS',
              value: `${formatAmountPlain(summaryTotals.totalCogs)} ${shortCur}`,
              sub: 'Product cost',
            },
            {
              title: 'GROSS PROFIT',
              value: `${formatAmountPlain(summaryTotals.totalProfit)} ${shortCur}`,
              sub: `${summaryTotals.marginPercent}% margin`,
              valColor: [5, 150, 105] as [number, number, number],
            },
          ]
        : []),
      {
        title: 'TOTAL PAID',
        value: `${formatAmountPlain(summaryTotals.totalPaid)} ${shortCur}`,
        sub: 'Collected',
      },
      {
        title: 'TOTAL DUE',
        value: `${formatAmountPlain(summaryTotals.totalDue)} ${shortCur}`,
        sub: 'Outstanding',
        valColor: summaryTotals.totalDue > 0 ? ([190, 18, 60] as [number, number, number]) : undefined,
      },
    ];

    const colW = contentW / kpiCards.length;
    kpiCards.forEach((card, i) => {
      const cx = margin + colW * i + colW / 2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.6);
      doc.setTextColor(100, 116, 139);
      doc.text(card.title, cx, kpiBoxY + 4.3, { align: 'center' });

      doc.setFontSize(10.0);
      doc.setTextColor(...(card.valColor || [15, 23, 42]));
      doc.text(card.value, cx, kpiBoxY + 9.6, { align: 'center' });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(card.sub, cx, kpiBoxY + 13.5, { align: 'center' });
    });

    // 3. Per-Invoice Detailed Ledger Blocks (sized cleanly to fit ~6-7 standard invoices on Page 1 with crisp readable fonts)
    let cursorY = kpiBoxY + kpiBoxH + 2.8;
    const cols = visibleTableColumns;
    const totalColSpan = 1 + Math.max(1, cols.length);

    const hasPrintableCreditNotes = includeCreditNotes && activeCreditNotes.length > 0;
    const hasPrintableDebitNotes = includeDebitNotes && activeDebitNotes.length > 0;

    if (enrichedInvoices.length === 0 && !hasPrintableCreditNotes && !hasPrintableDebitNotes) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10);
      doc.setTextColor(100, 116, 139);
      doc.text('No invoices match the current filter / date period.', pageW / 2, cursorY + 12, {
        align: 'center',
      });
    } else {
      for (const entry of enrichedInvoices) {
        if (cursorY > pageH - 27) {
          doc.addPage();
          cursorY = 8.5;
        }

        const headerText = sanitizePdfText(buildInvoiceHeaderLine(entry));
        const footerText = sanitizePdfText(buildInvoiceFooterLine(entry));

        const subHeadRow: any[] = [
          { content: '#', styles: { halign: 'center' } },
          ...cols.map((c) => ({
            content: c.header,
            styles: { halign: c.align },
          })),
        ];
        if (cols.length === 0) {
          subHeadRow.push({ content: 'DETAILS', styles: { halign: 'left' } });
        }

        const bodyRows: any[][] =
          entry.lines.length > 0
            ? entry.lines.map((line) => {
                const row: any[] = [{ content: String(line.sl), styles: { halign: 'center' } }];
                if (cols.length === 0) {
                  row.push({ content: sanitizePdfText(line.itemName), styles: { halign: 'left' } });
                } else {
                  cols.forEach((c) => {
                    const text = getCellTextForPdf(line, c.key);
                    const cellStyle: Record<string, any> = { halign: c.align };
                    if (c.key === 'itemName' || c.key === 'lineTotal') {
                      cellStyle.fontStyle = 'bold';
                      cellStyle.textColor = [15, 23, 42];
                    }
                    if (c.key === 'profit') {
                      cellStyle.fontStyle = 'bold';
                      cellStyle.textColor = [5, 150, 105];
                    }
                    row.push({ content: text, styles: cellStyle });
                  });
                }
                return row;
              })
            : [
                [
                  { content: '1', styles: { halign: 'center' } },
                  { content: 'No line items', colSpan: Math.max(1, cols.length), styles: { halign: 'left' } },
                ],
              ];

        const headRows: any[][] = [
          [
            {
              content: headerText,
              colSpan: totalColSpan,
              styles: {
                fillColor: [241, 245, 249],
                textColor: [15, 23, 42],
                fontStyle: 'bold',
                fontSize: 7.2,
                cellPadding: { top: 1.05, bottom: 1.05, left: 1.8, right: 1.8 },
                halign: 'left',
              },
            },
          ],
          subHeadRow.map((cell) => ({
            ...cell,
            styles: {
              ...cell.styles,
              fillColor: [248, 250, 252],
              textColor: [71, 85, 105],
              fontStyle: 'bold',
              fontSize: 6.4,
              cellPadding: { top: 0.85, bottom: 0.85, left: 1.2, right: 1.2 },
            },
          })),
        ];

        const footRows: any[][] = footerText
          ? [
              [
                {
                  content: footerText,
                  colSpan: totalColSpan,
                  styles: {
                    fillColor: [248, 250, 252],
                    textColor: [15, 23, 42],
                    fontStyle: 'bold',
                    fontSize: 7.0,
                    cellPadding: { top: 0.95, bottom: 0.95, left: 1.8, right: 1.8 },
                    halign: 'left',
                  },
                },
              ],
            ]
          : [];

        autoTable(doc, {
          startY: cursorY,
          margin: { top: 8.5, bottom: 9.5, left: margin, right: margin },
          head: headRows,
          body: bodyRows,
          foot: footRows,
          theme: 'grid',
          styles: {
            fontSize: 7.0,
            cellPadding: { top: 0.95, bottom: 0.95, left: 1.2, right: 1.2 },
            lineColor: [203, 213, 225],
            lineWidth: 0.2,
            textColor: [30, 41, 59],
            overflow: 'linebreak',
          },
          showFoot: 'lastPage',
          pageBreak: 'auto',
          rowPageBreak: 'avoid',
        });

        cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 15) + 2.1;
      }

      if (hasPrintableCreditNotes) {
        if (cursorY > pageH - 27) {
          doc.addPage();
          cursorY = 8.5;
        }

        autoTable(doc, {
          startY: cursorY,
          margin: { left: margin, right: margin },
          head: [
            [
              {
                content: `CREDIT NOTES — DEDUCTED FROM PERIOD TOTAL (${activeCreditNotes.length})`,
                colSpan: 7,
                styles: {
                  fillColor: [255, 228, 230],
                  textColor: [159, 18, 57],
                  fontStyle: 'bold',
                  fontSize: 7.8,
                  halign: 'left',
                },
              },
            ],
            [
              { content: 'TYPE', styles: { halign: 'center' } },
              { content: 'CREDIT #', styles: { halign: 'left' } },
              { content: 'DATE', styles: { halign: 'left' } },
              { content: 'CUSTOMER / PARTY', styles: { halign: 'left' } },
              { content: 'REASON / REF BILL', styles: { halign: 'left' } },
              { content: 'SETTLEMENT', styles: { halign: 'left' } },
              { content: `DEDUCT (${shortCur})`, styles: { halign: 'right' } },
            ],
          ],
          body: activeCreditNotes.map((note) => [
            { content: 'CREDIT', styles: { halign: 'center', fontStyle: 'bold', textColor: [190, 18, 60] } },
            sanitizePdfText(note.noteNumber || note.id),
            sanitizePdfText(extractLocalDateString(note.date || note.createdAt) || '-'),
            sanitizePdfText(`${note.partyName || 'Customer'}${note.partyPhone ? ` (${note.partyPhone})` : ''}`),
            sanitizePdfText(`${note.reason || 'Credit Note'}${note.referenceBillNo ? ` [Ref: ${note.referenceBillNo}]` : ''}`),
            sanitizePdfText(
              note.settlementMode === 'cash'
                ? 'Cash Refund'
                : note.settlementMode === 'bank'
                ? note.bankName || 'Bank Refund'
                : 'Due Adjusted'
            ),
            {
              content: `-${formatAmountPlain(Number(note.totalAmount) || 0)}`,
              styles: { halign: 'right', fontStyle: 'bold', textColor: [190, 18, 60] },
            },
          ]),
          theme: 'grid',
          styles: {
            fontSize: 7,
            cellPadding: { top: 2, bottom: 2, left: 2, right: 2 },
            lineColor: [253, 164, 175],
            lineWidth: 0.25,
          },
          headStyles: {
            fillColor: [255, 241, 242],
            textColor: [136, 19, 55],
            fontStyle: 'bold',
            fontSize: 6.8,
          },
        });

        cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 15) + 2.5;
      }

      if (hasPrintableDebitNotes) {
        if (cursorY > pageH - 27) {
          doc.addPage();
          cursorY = 8.5;
        }

        autoTable(doc, {
          startY: cursorY,
          margin: { top: 8.5, bottom: 9.5, left: margin, right: margin },
          head: [
            [
              {
                content: `DEBIT NOTES — SUPPLIER / PURCHASE ADJUSTMENTS (${activeDebitNotes.length})`,
                colSpan: 7,
                styles: {
                  fillColor: [254, 243, 199],
                  textColor: [146, 64, 14],
                  fontStyle: 'bold',
                  fontSize: 7.6,
                  halign: 'left',
                },
              },
            ],
            [
              { content: 'TYPE', styles: { halign: 'center' } },
              { content: 'DEBIT #', styles: { halign: 'left' } },
              { content: 'DATE', styles: { halign: 'left' } },
              { content: 'SUPPLIER / PARTY', styles: { halign: 'left' } },
              { content: 'REASON / REF BILL', styles: { halign: 'left' } },
              { content: 'SETTLEMENT', styles: { halign: 'left' } },
              { content: `AMOUNT (${shortCur})`, styles: { halign: 'right' } },
            ],
          ],
          body: activeDebitNotes.map((note) => [
            { content: 'DEBIT', styles: { halign: 'center', fontStyle: 'bold', textColor: [180, 83, 9] } },
            sanitizePdfText(note.noteNumber || note.id),
            sanitizePdfText(extractLocalDateString(note.date || note.createdAt) || '-'),
            sanitizePdfText(`${note.partyName || 'Supplier'}${note.partyPhone ? ` (${note.partyPhone})` : ''}`),
            sanitizePdfText(`${note.reason || 'Debit Note'}${note.referenceBillNo ? ` [Ref: ${note.referenceBillNo}]` : ''}`),
            sanitizePdfText(
              note.settlementMode === 'cash'
                ? 'Cash Received'
                : note.settlementMode === 'bank'
                ? note.bankName || 'Bank Received'
                : 'Supplier Due Adjusted'
            ),
            {
              content: `+${formatAmountPlain(Number(note.totalAmount) || 0)}`,
              styles: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] },
            },
          ]),
          theme: 'grid',
          styles: {
            fontSize: 7,
            cellPadding: { top: 1.3, bottom: 1.3, left: 1.6, right: 1.6 },
            lineColor: [252, 211, 77],
            lineWidth: 0.25,
          },
          headStyles: {
            fillColor: [255, 251, 235],
            textColor: [146, 64, 14],
            fontStyle: 'bold',
            fontSize: 6.8,
          },
        });
      }
    }

    // 4. Page Footers
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${sanitizePdfText(settings.shopName || 'Shop')} · Detailed Sales Invoices Report (${periodLabel})`,
        margin,
        pageH - 4.8
      );
      doc.text(`Page ${i} of ${pageCount}`, pageW - margin, pageH - 4.8, { align: 'right' });
    }

    const blob = doc.output('blob');
    return { blob, filename: rangeFileTag, doc };
  };

  const handleDownloadDetailedPdf = async () => {
    setIsGeneratingPdf(true);
    try {
      const { blob, filename } = await buildDetailedPdfDocument();
      triggerBlobDownload(blob, filename);
      showNotice(
        isBn
          ? `বিস্তারিত ইনভয়েস PDF ডাউনলোড হয়েছে (${filename})।`
          : `Detailed Invoices PDF downloaded (${filename}).`
      );
    } catch (err) {
      console.error('[DetailedInvoicesPdfModal PDF Error]:', err);
      showNotice(
        isBn
          ? 'PDF তৈরি করতে সমস্যা হয়েছে।'
          : 'Could not generate detailed PDF. Please try again.'
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handlePrintA4 = () => {
    window.print();
  };

  const handleSharePdf = async () => {
    setIsGeneratingPdf(true);
    try {
      const { blob, filename } = await buildDetailedPdfDocument();
      const file = new File([blob], filename, { type: 'application/pdf' });
      const summaryText = `${settings.shopName || 'Shop'} - Sales Invoices Report (${periodLabel})\nInvoices: ${summaryTotals.invoiceCount} (${summaryTotals.totalItemsCount} items)\nTotal Sales: ${formatCurrency(summaryTotals.totalSales, cur)}\nTotal Paid: ${formatCurrency(summaryTotals.totalPaid, cur)}\nTotal Due: ${formatCurrency(summaryTotals.totalDue, cur)}`;

      if (canNativeSharePdfFile(file)) {
        try {
          await navigator.share({
            files: [file],
            title: `${settings.shopName || 'Shop'} - ${filename}`,
            text: summaryText,
          });
          showNotice(isBn ? 'PDF সফলভাবে শেয়ার করা হয়েছে।' : 'Detailed PDF shared successfully.');
          return;
        } catch (err: any) {
          if (err?.name === 'AbortError') return;
        }
      }
      triggerBlobDownload(blob, filename);
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(summaryText).catch(() => {});
      }
      showNotice(
        isBn
          ? `PDF ডাউনলোড হয়েছে (${filename}) এবং সারসংক্ষেপ কপি হয়েছে।`
          : `PDF downloaded (${filename}) & summary copied for sharing.`
      );
    } catch (err) {
      console.error('[DetailedInvoicesPdfModal Share Error]:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleWhatsAppShare = async () => {
    setIsGeneratingPdf(true);
    try {
      const { blob, filename } = await buildDetailedPdfDocument();
      triggerBlobDownload(blob, filename);

      const lines = [
        `*${(settings.shopName || 'Quick Line Phone Accessories').trim()}*`,
        `📊 *Sales Invoices Detailed Report*`,
        `📅 Period: ${periodLabel}`,
        `🧾 Total Invoices: ${summaryTotals.invoiceCount} (${summaryTotals.totalItemsCount} items)`,
        `💰 Total Sales: ${formatCurrency(summaryTotals.totalSales, cur)}`,
        ...(canViewProfitCost
          ? [`📈 Gross Profit: ${formatCurrency(summaryTotals.totalProfit, cur)} (${summaryTotals.marginPercent}%)`]
          : []),
        `✅ Total Paid: ${formatCurrency(summaryTotals.totalPaid, cur)}`,
        `⏳ Total Due: ${formatCurrency(summaryTotals.totalDue, cur)}`,
        ``,
        `📎 Attached File: ${filename} (downloaded to your device — attach in chat).`,
      ].join('\n');

      const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(lines)}`;
      openWhatsAppLink(waUrl);
      showNotice(
        isBn
          ? `PDF ডাউনলোড হয়েছে (${filename}) ও WhatsApp খোলা হয়েছে — চ্যাটে ফাইলটি যুক্ত করুন।`
          : `PDF downloaded (${filename}) and WhatsApp opened — attach the downloaded PDF in chat.`
      );
    } catch (err) {
      console.error('[DetailedInvoicesPdfModal WhatsApp Error]:', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const renderFieldCard = (field: FieldDefinition) => {
    const checked = isFieldChecked(field.key);
    const noteCount =
      field.key === 'creditNotes'
        ? activeCreditNotes.length
        : field.key === 'debitNotes'
        ? activeDebitNotes.length
        : null;

    return (
      <button
        key={field.key}
        type="button"
        onClick={() => toggleField(field.key)}
        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
          checked
            ? field.key === 'creditNotes'
              ? 'bg-rose-50/70 border-rose-300 text-slate-900 shadow-2xs'
              : field.key === 'debitNotes'
              ? 'bg-amber-50/70 border-amber-300 text-slate-900 shadow-2xs'
              : 'bg-blue-50/70 border-blue-300 text-slate-900 shadow-2xs'
            : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          {checked ? (
            <CheckSquare
              className={`w-4 h-4 shrink-0 ${
                field.key === 'creditNotes'
                  ? 'text-rose-600'
                  : field.key === 'debitNotes'
                  ? 'text-amber-600'
                  : 'text-blue-600'
              }`}
            />
          ) : (
            <Square className="w-4 h-4 text-slate-300 shrink-0" />
          )}
          <span className="text-xs font-semibold truncate">
            {isBn ? field.labelBn : field.label}
          </span>
        </span>
        {noteCount !== null && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
              field.key === 'creditNotes'
                ? 'bg-rose-100 text-rose-700'
                : 'bg-amber-100 text-amber-800'
            }`}
          >
            {noteCount}
          </span>
        )}
      </button>
    );
  };

  return (
    <>
      <div
        className="no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in"
        onClick={onClose}
      >
      <div
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="no-print px-5 pt-4 pb-3 border-b border-slate-200 bg-white space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-100 text-blue-600 shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                    {isBn ? 'বিস্তারিত ইনভয়েস PDF ডাউনলোড' : 'Download Detailed Invoices PDF'}
                  </h3>
                  <span className="text-xs font-semibold text-blue-700">
                    · {selectedFields.size} of {availableFields.length} Fields Selected
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  Period: <span className="font-semibold text-slate-700">{periodLabel}</span> ·{' '}
                  <span className="font-semibold text-slate-700">
                    {summaryTotals.invoiceCount} Invoice(s)
                  </span>{' '}
                  · File: <span className="font-mono text-blue-700">{rangeFileTag}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Toolbar Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* View Tabs */}
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setActiveTab('fields')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'fields'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isBn ? 'PDF ফিল্ড নির্বাচন' : 'Select PDF Fields'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'preview'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{isBn ? 'A4 রিপোর্ট প্রিভিউ' : 'A4 Report Preview'}</span>
              </button>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={handleDownloadDetailedPdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {isGeneratingPdf
                    ? isBn
                      ? 'তৈরি হচ্ছে...'
                      : 'Generating PDF...'
                    : isBn
                    ? 'বিস্তারিত PDF ডাউনলোড'
                    : 'Download Detailed PDF'}
                </span>
              </button>

              {onExportExcel && (
                <button
                  type="button"
                  onClick={() => onExportExcel({ includeCreditNotes, includeDebitNotes })}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-all cursor-pointer"
                  title="Download Excel (.xlsx)"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel (.xlsx)</span>
                </button>
              )}

              <button
                type="button"
                onClick={handlePrintA4}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{isBn ? 'প্রিন্ট A4' : 'Print A4'}</span>
              </button>

              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={handleSharePdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold transition-all cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{isBn ? 'শেয়ার' : 'Share'}</span>
              </button>

              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={handleWhatsAppShare}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-all cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </button>
            </div>
          </div>

          {statusNotice && (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              {statusNotice}
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50/70 p-4 sm:p-5 space-y-4">
          {activeTab === 'fields' ? (
            <>
              {/* Selected Period Summary Card */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                      SELECTED PERIOD SUMMARY ({periodLabel.toUpperCase()})
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Only invoices within the active date range & filter are included in this report.
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-blue-700 font-semibold">
                    File: {rangeFileTag}
                  </div>
                </div>

                <div
                  className={`grid grid-cols-2 sm:grid-cols-3 ${
                    canViewProfitCost ? 'lg:grid-cols-6' : 'lg:grid-cols-4'
                  } gap-2.5`}
                >
                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      TOTAL INVOICES
                    </div>
                    <div className="text-base font-black text-slate-900 mt-0.5 tabular-nums">
                      {summaryTotals.invoiceCount}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {summaryTotals.totalItemsCount} items
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/40 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
                      TOTAL SALES
                    </div>
                    <div className="text-base font-black text-blue-900 mt-0.5 font-mono tabular-nums">
                      {formatAmountPlain(summaryTotals.totalSales)} {shortCur}
                    </div>
                    <div className="text-[10px] text-blue-600">Revenue</div>
                  </div>

                  {canViewProfitCost && (
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 text-center">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        TOTAL COGS
                      </div>
                      <div className="text-base font-black text-slate-900 mt-0.5 font-mono tabular-nums">
                        {formatAmountPlain(summaryTotals.totalCogs)} {shortCur}
                      </div>
                      <div className="text-[10px] text-slate-400">Product cost</div>
                    </div>
                  )}

                  {canViewProfitCost && (
                    <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 text-center">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                        GROSS PROFIT
                      </div>
                      <div className="text-base font-black text-emerald-700 mt-0.5 font-mono tabular-nums">
                        {formatAmountPlain(summaryTotals.totalProfit)} {shortCur}
                      </div>
                      <div className="text-[10px] text-emerald-600">
                        {summaryTotals.marginPercent}% margin
                      </div>
                    </div>
                  )}

                  <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      TOTAL PAID
                    </div>
                    <div className="text-base font-black text-slate-900 mt-0.5 font-mono tabular-nums">
                      {formatAmountPlain(summaryTotals.totalPaid)} {shortCur}
                    </div>
                    <div className="text-[10px] text-slate-400">Collected</div>
                  </div>

                  <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 text-center">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                      TOTAL DUE
                    </div>
                    <div
                      className={`text-base font-black mt-0.5 font-mono tabular-nums ${
                        summaryTotals.totalDue > 0 ? 'text-rose-700' : 'text-slate-900'
                      }`}
                    >
                      {formatAmountPlain(summaryTotals.totalDue)} {shortCur}
                    </div>
                    <div className="text-[10px] text-amber-700">Outstanding</div>
                  </div>
                </div>
              </div>

              {/* Field Checklist Selection Card */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900">
                      {isBn
                        ? 'PDF-এ কোন কোন তথ্য দেখাতে চান নির্বাচন করুন'
                        : 'Choose Invoice Details to Appear in the PDF'}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Only checked fields will appear in the generated A4 PDF. Your selection is automatically remembered for your next download.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Select All</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Clear All</span>
                    </button>
                  </div>
                </div>

                {/* Group 1 */}
                <div className="space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    1. INVOICE &amp; CUSTOMER INFORMATION
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {headerFields.map(renderFieldCard)}
                  </div>
                </div>

                {/* Group 2 */}
                <div className="space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    2. LINE ITEM &amp; PRODUCT DETAILS
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {itemFields.map(renderFieldCard)}
                  </div>
                </div>

                {/* Group 3 */}
                <div className="space-y-2">
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    3. FINANCIALS, PAYMENT &amp; PROFITABILITY
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {financialFields.map(renderFieldCard)}
                  </div>
                </div>

                {/* Group 4 */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      4. CREDIT &amp; DEBIT NOTES ({isBn ? 'মার্ক করলে PDF-এ দেখাবে' : 'CHECK TO INCLUDE IN PDF'})
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {notesFields.map(renderFieldCard)}
                  </div>
                </div>

                {/* Bottom Action Strip */}
                <div className="pt-4 border-t border-slate-100 space-y-2.5">
                  <div className="text-xs text-slate-500">
                    <span className="font-bold text-slate-900">{selectedFields.size}</span> of{' '}
                    <span className="font-bold text-slate-900">{availableFields.length}</span> fields
                    selected · Saved automatically for future downloads
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab('preview')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold transition-all cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview A4 Report</span>
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={handleDownloadDetailedPdf}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Detailed PDF ({rangeFileTag})</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* A4 Report Live Preview (matches Screenshot 1 layout) */
            <div className="bg-white rounded-xl border border-slate-300 shadow-sm p-5 sm:p-7 text-slate-900 max-w-[1060px] mx-auto space-y-4">
              {/* Top Brand & Report Header */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-900 pb-3.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <img
                      src={settings.logoUrl || '/logo.png'}
                      alt="Shop Logo"
                      className="w-11 h-11 rounded-xl object-contain border border-slate-200 bg-white shrink-0"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                    <div>
                      <h2 className="text-lg font-black text-slate-900 uppercase tracking-tight leading-tight">
                        {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
                      </h2>
                      <p className="text-xs text-slate-500 font-medium">
                        Retail POS Sales &amp; Invoices Accounting Ledger
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-600 pt-1">
                    {[
                      settings.address || getShopCountryLabels(settings).defaultAddress,
                      settings.phone ? `Tel: ${settings.phone}` : '',
                      settings.email || '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="text-[11px] font-bold text-slate-800">
                    {getShopCountryLabels(settings).regShort}: {settings.crNumber || (getShopCountryLabels(settings).isBD ? 'N/A' : '94103-1')} &nbsp;•&nbsp; {getShopCountryLabels(settings).taxShort}:{' '}
                    {settings.vatAccountNumber || 'N/A'}
                  </p>
                </div>

                <div className="sm:text-right space-y-1 shrink-0">
                  <div className="inline-block px-5 py-1.5 rounded-md bg-slate-900 text-white text-[11px] font-extrabold uppercase tracking-wider">
                    SALES INVOICES REPORT
                  </div>
                  <div className="text-[11px] text-slate-500">Doc Ref: {docRef}</div>
                  <div className="text-[11px] text-slate-500">
                    Generated: {formatDateTime(new Date().toISOString())}
                  </div>
                  <div className="text-xs font-extrabold text-blue-700">
                    Period: {periodLabel}
                  </div>
                </div>
              </div>

              {/* 6-Column Summary Strip */}
              <div
                className={`rounded-xl border border-slate-300 bg-slate-50/70 p-3 grid grid-cols-2 sm:grid-cols-3 ${
                  canViewProfitCost ? 'lg:grid-cols-6' : 'lg:grid-cols-4'
                } gap-3 text-center`}
              >
                <div>
                  <div className="text-[9.5px] font-bold uppercase text-slate-500">TOTAL INVOICES</div>
                  <div className="text-sm font-black text-slate-900 mt-0.5 tabular-nums">
                    {summaryTotals.invoiceCount}
                  </div>
                  <div className="text-[10px] text-slate-400">{summaryTotals.totalItemsCount} items</div>
                </div>
                <div>
                  <div className="text-[9.5px] font-bold uppercase text-slate-500">TOTAL SALES</div>
                  <div className="text-sm font-black text-slate-900 mt-0.5 font-mono tabular-nums">
                    {formatAmountPlain(summaryTotals.totalSales)} {shortCur}
                  </div>
                  <div className="text-[10px] text-slate-400">Revenue</div>
                </div>
                {canViewProfitCost && (
                  <>
                    <div>
                      <div className="text-[9.5px] font-bold uppercase text-slate-500">TOTAL COGS</div>
                      <div className="text-sm font-black text-slate-900 mt-0.5 font-mono tabular-nums">
                        {formatAmountPlain(summaryTotals.totalCogs)} {shortCur}
                      </div>
                      <div className="text-[10px] text-slate-400">Product cost</div>
                    </div>
                    <div>
                      <div className="text-[9.5px] font-bold uppercase text-slate-500">GROSS PROFIT</div>
                      <div className="text-sm font-black text-emerald-700 mt-0.5 font-mono tabular-nums">
                        {formatAmountPlain(summaryTotals.totalProfit)} {shortCur}
                      </div>
                      <div className="text-[10px] text-slate-400">{summaryTotals.marginPercent}% margin</div>
                    </div>
                  </>
                )}
                <div>
                  <div className="text-[9.5px] font-bold uppercase text-slate-500">TOTAL PAID</div>
                  <div className="text-sm font-black text-slate-900 mt-0.5 font-mono tabular-nums">
                    {formatAmountPlain(summaryTotals.totalPaid)} {shortCur}
                  </div>
                  <div className="text-[10px] text-slate-400">Collected</div>
                </div>
                <div>
                  <div className="text-[9.5px] font-bold uppercase text-slate-500">TOTAL DUE</div>
                  <div
                    className={`text-sm font-black mt-0.5 font-mono tabular-nums ${
                      summaryTotals.totalDue > 0 ? 'text-rose-700' : 'text-slate-900'
                    }`}
                  >
                    {formatAmountPlain(summaryTotals.totalDue)} {shortCur}
                  </div>
                  <div className="text-[10px] text-slate-400">Outstanding</div>
                </div>
              </div>

              {/* Per-Invoice Ledger Blocks */}
              {enrichedInvoices.length === 0 &&
              !(includeCreditNotes && activeCreditNotes.length > 0) &&
              !(includeDebitNotes && activeDebitNotes.length > 0) ? (
                <div className="py-12 text-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-xl">
                  No invoices found for the selected filter / date range.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {enrichedInvoices.map((entry) => {
                    const headerText = buildInvoiceHeaderLine(entry);
                    const footerText = buildInvoiceFooterLine(entry);
                    return (
                      <div
                        key={entry.invoice.id}
                        className="border border-slate-300 rounded-lg overflow-hidden bg-white break-inside-avoid"
                      >
                        <div className="bg-slate-100/90 border-b border-slate-300 px-3 py-2 text-[11px] font-bold text-slate-900 leading-relaxed">
                          {headerText}
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-[10.5px]">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200 text-[9.5px] font-bold uppercase text-slate-500">
                                <th className="py-1.5 px-2 text-center w-8">#</th>
                                {visibleTableColumns.map((col) => (
                                  <th
                                    key={col.key}
                                    className={`py-1.5 px-2 whitespace-nowrap ${
                                      col.align === 'right'
                                        ? 'text-right'
                                        : col.align === 'center'
                                        ? 'text-center'
                                        : 'text-left'
                                    }`}
                                  >
                                    {col.header}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {entry.lines.map((line) => (
                                <tr key={`${entry.invoice.id}-${line.sl}`} className="hover:bg-slate-50/50">
                                  <td className="py-1.5 px-2 text-center text-slate-500 font-mono">
                                    {line.sl}
                                  </td>
                                  {visibleTableColumns.map((col) => (
                                    <td
                                      key={col.key}
                                      className={`py-1.5 px-2 ${
                                        col.align === 'right'
                                          ? 'text-right font-mono tabular-nums'
                                          : col.align === 'center'
                                          ? 'text-center font-mono'
                                          : 'text-left'
                                      } ${
                                        col.key === 'itemName' || col.key === 'lineTotal'
                                          ? 'font-bold text-slate-900'
                                          : col.key === 'profit'
                                          ? 'font-bold text-emerald-700'
                                          : 'text-slate-700'
                                      }`}
                                    >
                                      {getCellTextForPdf(line, col.key)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {footerText && (
                          <div className="bg-slate-50 border-t border-slate-200 px-3 py-1.5 text-[10.5px] font-bold text-slate-900 font-mono tabular-nums">
                            {footerText}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {includeCreditNotes && activeCreditNotes.length > 0 && (
                    <div className="border border-rose-300 rounded-lg overflow-hidden bg-rose-50/40 break-inside-avoid">
                      <div className="bg-rose-100/90 border-b border-rose-300 px-3 py-2 text-[11px] font-extrabold text-rose-900 uppercase tracking-wide">
                        CREDIT NOTES — DEDUCTED FROM TOTAL ({activeCreditNotes.length}) · -{formatAmountPlain(summaryTotals.creditTotal)} {shortCur}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[10.5px]">
                          <thead>
                            <tr className="bg-rose-50 border-b border-rose-200 text-[9.5px] font-bold uppercase text-rose-800">
                              <th className="py-1.5 px-2">TYPE</th>
                              <th className="py-1.5 px-2">CREDIT #</th>
                              <th className="py-1.5 px-2">DATE</th>
                              <th className="py-1.5 px-2">CUSTOMER / PARTY</th>
                              <th className="py-1.5 px-2">REASON / REF</th>
                              <th className="py-1.5 px-2">SETTLEMENT</th>
                              <th className="py-1.5 px-2 text-right">DEDUCT ({shortCur})</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-rose-100 bg-white">
                            {activeCreditNotes.map((note) => (
                              <tr key={note.id}>
                                <td className="py-1.5 px-2 font-black text-rose-700">CREDIT</td>
                                <td className="py-1.5 px-2 font-mono font-bold text-slate-900">{note.noteNumber || note.id}</td>
                                <td className="py-1.5 px-2 font-mono text-slate-600">{extractLocalDateString(note.date || note.createdAt) || '-'}</td>
                                <td className="py-1.5 px-2 text-slate-800 font-semibold">{note.partyName || 'Customer'}</td>
                                <td className="py-1.5 px-2 text-slate-700">
                                  {note.reason || 'Credit Note'}
                                  {note.referenceBillNo ? ` (Ref: ${note.referenceBillNo})` : ''}
                                </td>
                                <td className="py-1.5 px-2 text-slate-600">
                                  {note.settlementMode === 'cash'
                                    ? 'Cash Refund'
                                    : note.settlementMode === 'bank'
                                    ? note.bankName || 'Bank Refund'
                                    : 'Due Adjusted'}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-rose-700">
                                  -{formatAmountPlain(Number(note.totalAmount) || 0)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {includeDebitNotes && activeDebitNotes.length > 0 && (
                    <div className="border border-amber-300 rounded-lg overflow-hidden bg-amber-50/40 break-inside-avoid">
                      <div className="bg-amber-100/90 border-b border-amber-300 px-3 py-2 text-[11px] font-extrabold text-amber-900 uppercase tracking-wide">
                        DEBIT NOTES — SUPPLIER / PURCHASE ADJUSTMENTS ({activeDebitNotes.length}) · +{formatAmountPlain(summaryTotals.debitTotal)} {shortCur}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[10.5px]">
                          <thead>
                            <tr className="bg-amber-50 border-b border-amber-200 text-[9.5px] font-bold uppercase text-amber-900">
                              <th className="py-1.5 px-2">TYPE</th>
                              <th className="py-1.5 px-2">DEBIT #</th>
                              <th className="py-1.5 px-2">DATE</th>
                              <th className="py-1.5 px-2">SUPPLIER / PARTY</th>
                              <th className="py-1.5 px-2">REASON / REF</th>
                              <th className="py-1.5 px-2">SETTLEMENT</th>
                              <th className="py-1.5 px-2 text-right">AMOUNT ({shortCur})</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-amber-100 bg-white">
                            {activeDebitNotes.map((note) => (
                              <tr key={note.id}>
                                <td className="py-1.5 px-2 font-black text-amber-700">DEBIT</td>
                                <td className="py-1.5 px-2 font-mono font-bold text-slate-900">{note.noteNumber || note.id}</td>
                                <td className="py-1.5 px-2 font-mono text-slate-600">{extractLocalDateString(note.date || note.createdAt) || '-'}</td>
                                <td className="py-1.5 px-2 text-slate-800 font-semibold">{note.partyName || 'Supplier'}</td>
                                <td className="py-1.5 px-2 text-slate-700">
                                  {note.reason || 'Debit Note'}
                                  {note.referenceBillNo ? ` (Ref: ${note.referenceBillNo})` : ''}
                                </td>
                                <td className="py-1.5 px-2 text-slate-600">
                                  {note.settlementMode === 'cash'
                                    ? 'Cash Received'
                                    : note.settlementMode === 'bank'
                                    ? note.bankName || 'Bank Received'
                                    : 'Supplier Due Adjusted'}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-amber-700">
                                  +{formatAmountPlain(Number(note.totalAmount) || 0)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>

      {/* Dedicated Full-Width Printable Detailed A4 Report */}
      <div className="print-only hidden p-3 text-slate-900 bg-white space-y-3">
        <div className="flex items-start justify-between border-b-2 border-slate-900 pb-2.5">
          <div>
            <div className="flex items-center gap-2.5">
              <img
                src={settings.logoUrl || '/logo.png'}
                alt="Shop Logo"
                className="w-10 h-10 rounded-lg object-contain border border-slate-200"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
              />
              <div>
                <h2 className="text-base font-black uppercase text-slate-900">
                  {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
                </h2>
                <p className="text-[10px] text-slate-500">
                  Retail POS Sales &amp; Invoices Accounting Ledger
                </p>
              </div>
            </div>
            <p className="text-[9.5px] text-slate-600 mt-1">
              {[settings.address || getShopCountryLabels(settings).defaultAddress, settings.phone ? `Tel: ${settings.phone}` : '', settings.email || '']
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p className="text-[9.5px] font-bold text-slate-800">
              {getShopCountryLabels(settings).regShort}: {settings.crNumber || (getShopCountryLabels(settings).isBD ? 'N/A' : '94103-1')} • {getShopCountryLabels(settings).taxShort}: {settings.vatAccountNumber || 'N/A'}
            </p>
          </div>
          <div className="text-right space-y-0.5">
            <div className="inline-block px-4 py-1 rounded bg-slate-900 text-white text-[10px] font-extrabold uppercase">
              SALES INVOICES REPORT
            </div>
            <div className="text-[9.5px] text-slate-500">Doc Ref: {docRef}</div>
            <div className="text-[9.5px] text-slate-500">
              Generated: {formatDateTime(new Date().toISOString())}
            </div>
            <div className="text-[10.5px] font-bold text-blue-700">Period: {periodLabel}</div>
          </div>
        </div>

        <div
          className={`rounded-lg border border-slate-300 bg-slate-50 p-2 grid ${
            canViewProfitCost ? 'grid-cols-6' : 'grid-cols-4'
          } gap-2 text-center`}
        >
          <div>
            <div className="text-[8px] font-bold uppercase text-slate-500">TOTAL INVOICES</div>
            <div className="text-xs font-black">{summaryTotals.invoiceCount}</div>
          </div>
          <div>
            <div className="text-[8px] font-bold uppercase text-slate-500">TOTAL SALES</div>
            <div className="text-xs font-black font-mono">
              {formatAmountPlain(summaryTotals.totalSales)} {shortCur}
            </div>
          </div>
          {canViewProfitCost && (
            <>
              <div>
                <div className="text-[8px] font-bold uppercase text-slate-500">TOTAL COGS</div>
                <div className="text-xs font-black font-mono">
                  {formatAmountPlain(summaryTotals.totalCogs)} {shortCur}
                </div>
              </div>
              <div>
                <div className="text-[8px] font-bold uppercase text-slate-500">GROSS PROFIT</div>
                <div className="text-xs font-black font-mono text-emerald-700">
                  {formatAmountPlain(summaryTotals.totalProfit)} {shortCur}
                </div>
              </div>
            </>
          )}
          <div>
            <div className="text-[8px] font-bold uppercase text-slate-500">TOTAL PAID</div>
            <div className="text-xs font-black font-mono">
              {formatAmountPlain(summaryTotals.totalPaid)} {shortCur}
            </div>
          </div>
          <div>
            <div className="text-[8px] font-bold uppercase text-slate-500">TOTAL DUE</div>
            <div className="text-xs font-black font-mono">
              {formatAmountPlain(summaryTotals.totalDue)} {shortCur}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          {enrichedInvoices.map((entry) => {
            const headerText = buildInvoiceHeaderLine(entry);
            const footerText = buildInvoiceFooterLine(entry);
            return (
              <div
                key={`print-${entry.invoice.id}`}
                className="border border-slate-300 rounded overflow-hidden break-inside-avoid"
              >
                <div className="bg-slate-100 border-b border-slate-300 px-2.5 py-1 text-[9.5px] font-bold text-slate-900">
                  {headerText}
                </div>
                <table className="w-full text-left border-collapse text-[9px]">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[8px] font-bold uppercase text-slate-500">
                      <th className="py-1 px-1.5 text-center">#</th>
                      {visibleTableColumns.map((col) => (
                        <th
                          key={col.key}
                          className={`py-1 px-1.5 ${
                            col.align === 'right'
                              ? 'text-right'
                              : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                          }`}
                        >
                          {col.header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entry.lines.map((line) => (
                      <tr key={`print-row-${entry.invoice.id}-${line.sl}`}>
                        <td className="py-1 px-1.5 text-center font-mono">{line.sl}</td>
                        {visibleTableColumns.map((col) => (
                          <td
                            key={col.key}
                            className={`py-1 px-1.5 ${
                              col.align === 'right'
                                ? 'text-right font-mono'
                                : col.align === 'center'
                                ? 'text-center font-mono'
                                : 'text-left'
                            }`}
                          >
                            {getCellTextForPdf(line, col.key)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {footerText && (
                  <div className="bg-slate-50 border-t border-slate-200 px-2.5 py-1 text-[9px] font-bold font-mono text-slate-900">
                    {footerText}
                  </div>
                )}
              </div>
            );
          })}

          {includeCreditNotes && activeCreditNotes.length > 0 && (
            <div className="border border-rose-400 rounded overflow-hidden break-inside-avoid">
              <div className="bg-rose-100 border-b border-rose-300 px-2.5 py-1 text-[9.5px] font-black text-rose-900 uppercase">
                CREDIT NOTES — DEDUCTED FROM TOTAL ({activeCreditNotes.length}) · -{formatAmountPlain(summaryTotals.creditTotal)} {shortCur}
              </div>
              <table className="w-full text-left border-collapse text-[9px]">
                <thead>
                  <tr className="bg-rose-50 border-b border-rose-200 text-[8px] font-bold uppercase text-rose-800">
                    <th className="py-1 px-1.5">TYPE</th>
                    <th className="py-1 px-1.5">CREDIT #</th>
                    <th className="py-1 px-1.5">DATE</th>
                    <th className="py-1 px-1.5">PARTY</th>
                    <th className="py-1 px-1.5">REASON</th>
                    <th className="py-1 px-1.5 text-right">DEDUCT ({shortCur})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rose-100">
                  {activeCreditNotes.map((note) => (
                    <tr key={`print-cn-${note.id}`}>
                      <td className="py-1 px-1.5 font-black text-rose-700">CREDIT</td>
                      <td className="py-1 px-1.5 font-mono font-bold">{note.noteNumber || note.id}</td>
                      <td className="py-1 px-1.5 font-mono">{extractLocalDateString(note.date || note.createdAt) || '-'}</td>
                      <td className="py-1 px-1.5">{note.partyName || 'Customer'}</td>
                      <td className="py-1 px-1.5">{note.reason || 'Credit Note'}</td>
                      <td className="py-1 px-1.5 text-right font-mono font-black text-rose-700">
                        -{formatAmountPlain(Number(note.totalAmount) || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {includeDebitNotes && activeDebitNotes.length > 0 && (
            <div className="border border-amber-400 rounded overflow-hidden break-inside-avoid">
              <div className="bg-amber-100 border-b border-amber-300 px-2.5 py-1 text-[9.5px] font-black text-amber-900 uppercase">
                DEBIT NOTES — SUPPLIER / PURCHASE ADJUSTMENTS ({activeDebitNotes.length}) · +{formatAmountPlain(summaryTotals.debitTotal)} {shortCur}
              </div>
              <table className="w-full text-left border-collapse text-[9px]">
                <thead>
                  <tr className="bg-amber-50 border-b border-amber-200 text-[8px] font-bold uppercase text-amber-900">
                    <th className="py-1 px-1.5">TYPE</th>
                    <th className="py-1 px-1.5">DEBIT #</th>
                    <th className="py-1 px-1.5">DATE</th>
                    <th className="py-1 px-1.5">SUPPLIER</th>
                    <th className="py-1 px-1.5">REASON</th>
                    <th className="py-1 px-1.5 text-right">AMOUNT ({shortCur})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-100">
                  {activeDebitNotes.map((note) => (
                    <tr key={`print-dn-${note.id}`}>
                      <td className="py-1 px-1.5 font-black text-amber-700">DEBIT</td>
                      <td className="py-1 px-1.5 font-mono font-bold">{note.noteNumber || note.id}</td>
                      <td className="py-1 px-1.5 font-mono">{extractLocalDateString(note.date || note.createdAt) || '-'}</td>
                      <td className="py-1 px-1.5">{note.partyName || 'Supplier'}</td>
                      <td className="py-1 px-1.5">{note.reason || 'Debit Note'}</td>
                      <td className="py-1 px-1.5 text-right font-mono font-black text-amber-700">
                        +{formatAmountPlain(Number(note.totalAmount) || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
};
