import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Download,
  Edit3,
  FileText,
  Landmark,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
  AlertTriangle,
  CheckCircle2,
  Receipt,
  Banknote,
  Building2,
  FileSpreadsheet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportWorkbookToExcel } from '../utils/excelExport';
import {
  BalanceTransferRecord,
  ConsignmentItem,
  Invoice,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  ShopSettings,
} from '../types';
import { Language } from '../utils/i18n';
import { formatCurrency, formatDateTime, sanitizePdfText } from '../utils/helpers';
import { generateCollisionFreeId } from '../utils/dedupe';
import {
  calculateOwnerHandoverPeriodSummary,
  extractLocalDateString,
  formatIsoLocalDate,
} from '../utils/calculations';
import { rsAlert, rsConfirm } from './RSDialog';

async function loadLogoAsDataUrl(logoUrl?: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const src = logoUrl && logoUrl.trim() ? logoUrl.trim() : '/logo.jpg';

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timeoutId = window.setTimeout(() => {
        resolve(src.startsWith('data:image/png') || src.startsWith('data:image/jpeg') ? src : null);
      }, 2000);
      img.onload = () => {
        window.clearTimeout(timeoutId);
        try {
          const canvas = document.createElement('canvas');
          const size = 240;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(src.startsWith('data:image/') ? src : null);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, size, size);
          const scale = Math.min(size / (img.naturalWidth || size), size / (img.naturalHeight || size));
          const w = (img.naturalWidth || size) * scale;
          const h = (img.naturalHeight || size) * scale;
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(src.startsWith('data:image/') ? src : null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(src.startsWith('data:image/') ? src : null);
      };
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

interface OwnerHandoverViewProps {
  invoices: Invoice[];
  balanceTransfers?: BalanceTransferRecord[];
  consignments?: ConsignmentItem[];
  handoverPurchases: OwnerHandoverPurchase[];
  handovers: OwnerHandoverRecord[];
  settings: ShopSettings;
  language?: Language;
  onSaveHandoverPurchase: (purchase: OwnerHandoverPurchase) => Promise<void> | void;
  onDeleteHandoverPurchase: (id: string) => Promise<void> | void;
  onSaveHandover: (record: OwnerHandoverRecord) => Promise<void> | void;
  onDeleteHandover: (id: string) => Promise<void> | void;
  canDeleteRecords?: boolean;
}

const addDaysToIso = (isoDate: string, days: number): string => {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return formatIsoLocalDate(new Date());
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + days);
  return formatIsoLocalDate(d);
};

const countDaysInclusive = (fromDate: string, toDate: string): number => {
  if (!fromDate || !toDate) return 0;
  const [y1, m1, d1] = fromDate.split('-').map(Number);
  const [y2, m2, d2] = toDate.split('-').map(Number);
  if ([y1, m1, d1, y2, m2, d2].some(isNaN)) return 0;
  const start = new Date(y1, m1 - 1, d1).getTime();
  const end = new Date(y2, m2 - 1, d2).getTime();
  const diff = Math.round((end - start) / 86400000);
  return diff >= 0 ? diff + 1 : 0;
};

export const OwnerHandoverView: React.FC<OwnerHandoverViewProps> = ({
  invoices = [],
  balanceTransfers = [],
  consignments = [],
  handoverPurchases = [],
  handovers = [],
  settings,
  language = 'en',
  onSaveHandoverPurchase,
  onDeleteHandoverPurchase,
  onSaveHandover,
  onDeleteHandover,
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const currency = settings.currency || 'BHD';
  const todayIso = useMemo(() => formatIsoLocalDate(new Date()), []);

  // Latest saved handover (by toDate desc)
  const latestHandover = useMemo(() => {
    if (!handovers.length) return null;
    return [...handovers].sort((a, b) => {
      if (a.toDate !== b.toDate) return b.toDate.localeCompare(a.toDate);
      return (
        new Date(b.createdAt || b.handoverDate).getTime() -
        new Date(a.createdAt || a.handoverDate).getTime()
      );
    })[0];
  }, [handovers]);

  // Initial date range: day after last handover -> today, or last 7 days
  const [fromDate, setFromDate] = useState<string>(() => {
    if (latestHandover?.toDate) {
      const nextDay = addDaysToIso(latestHandover.toDate, 1);
      return nextDay <= formatIsoLocalDate(new Date()) ? nextDay : latestHandover.toDate;
    }
    return addDaysToIso(formatIsoLocalDate(new Date()), -6);
  });
  const [toDate, setToDate] = useState<string>(() => formatIsoLocalDate(new Date()));

  const [activeSubTab, setActiveSubTab] = useState<'settlement' | 'history'>('settlement');
  const [purchaseScope, setPurchaseScope] = useState<'period' | 'all'>('period');
  const [purchaseChannelFilter, setPurchaseChannelFilter] = useState<'all' | 'cash' | 'bank'>('all');
  const [purchaseSearch, setPurchaseSearch] = useState('');

  // Purchase Entry Modal state
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<OwnerHandoverPurchase | null>(null);
  const [formSupplierName, setFormSupplierName] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState<string>(() => formatIsoLocalDate(new Date()));
  const [formPaymentSource, setFormPaymentSource] = useState<'cash' | 'bank'>('cash');
  const [formNote, setFormNote] = useState('');
  const [isSavingPurchase, setIsSavingPurchase] = useState(false);

  // Settlement Save Form state
  const [handoverDate, setHandoverDate] = useState<string>(() => formatIsoLocalDate(new Date()));
  const [ownerName, setOwnerName] = useState('');
  const [cashToBankTransferInput, setCashToBankTransferInput] = useState<string>('0');
  const [settlementNote, setSettlementNote] = useState('');
  const [isSavingHandover, setIsSavingHandover] = useState(false);

  // Detail / Receipt inspection modal & PDF export state
  const [inspectHandover, setInspectHandover] = useState<OwnerHandoverRecord | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const normalizedStart = fromDate && toDate && fromDate > toDate ? toDate : fromDate;
  const normalizedEnd = fromDate && toDate && fromDate > toDate ? fromDate : toDate;

  // Core period calculation
  const summary = useMemo(
    () =>
      calculateOwnerHandoverPeriodSummary({
        fromDate: normalizedStart,
        toDate: normalizedEnd,
        invoices,
        balanceTransfers,
        consignments,
        handoverPurchases,
      }),
    [normalizedStart, normalizedEnd, invoices, balanceTransfers, consignments, handoverPurchases]
  );

  const dayCount = useMemo(
    () => countDaysInclusive(normalizedStart, normalizedEnd),
    [normalizedStart, normalizedEnd]
  );

  // Check if active date range overlaps any already saved handover period
  const overlappingHandovers = useMemo(() => {
    if (!normalizedStart || !normalizedEnd) return [];
    return handovers.filter(
      (h) => h.fromDate && h.toDate && h.fromDate <= normalizedEnd && h.toDate >= normalizedStart
    );
  }, [handovers, normalizedStart, normalizedEnd]);

  // Known supplier names from handover purchase history for fast autocomplete
  const supplierSuggestions = useMemo(() => {
    const names = new Set<string>();
    handoverPurchases.forEach((p) => {
      if (p.supplierName?.trim()) names.add(p.supplierName.trim());
    });
    return Array.from(names).sort();
  }, [handoverPurchases]);

  const cashToBankTransfer = useMemo(() => {
    const parsed = Number(cashToBankTransferInput);
    return !isNaN(parsed) && parsed > 0 ? +parsed.toFixed(3) : 0;
  }, [cashToBankTransferInput]);

  const adjustedNetCashHandover = +(summary.netCashHandover - cashToBankTransfer).toFixed(3);
  const adjustedNetBankHandover = +(summary.netBankHandover + cashToBankTransfer).toFixed(3);

  // Visible purchase rows
  const displayedPurchases = useMemo(() => {
    const base =
      purchaseScope === 'period'
        ? summary.filteredPurchases
        : [...handoverPurchases].sort((a, b) => {
            const da = extractLocalDateString(a.date);
            const db = extractLocalDateString(b.date);
            if (da !== db) return db.localeCompare(da);
            return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
          });

    const channelFiltered =
      purchaseChannelFilter === 'all'
        ? base
        : base.filter((p) =>
            purchaseChannelFilter === 'bank' ? p.paymentSource === 'bank' : p.paymentSource !== 'bank'
          );

    const q = purchaseSearch.trim().toLowerCase();
    if (!q) return channelFiltered;
    return channelFiltered.filter(
      (p) =>
        p.supplierName.toLowerCase().includes(q) ||
        (p.note && p.note.toLowerCase().includes(q)) ||
        extractLocalDateString(p.date).includes(q)
    );
  }, [purchaseScope, purchaseChannelFilter, summary.filteredPurchases, handoverPurchases, purchaseSearch]);

  const applyPreset = (preset: 'since_last' | 'last_5' | 'last_7' | 'last_9' | 'this_month') => {
    const today = formatIsoLocalDate(new Date());
    if (preset === 'since_last') {
      if (latestHandover?.toDate) {
        const nextDay = addDaysToIso(latestHandover.toDate, 1);
        setFromDate(nextDay <= today ? nextDay : latestHandover.toDate);
      } else {
        setFromDate(addDaysToIso(today, -6));
      }
      setToDate(today);
      return;
    }
    if (preset === 'last_5') {
      setFromDate(addDaysToIso(today, -4));
      setToDate(today);
      return;
    }
    if (preset === 'last_7') {
      setFromDate(addDaysToIso(today, -6));
      setToDate(today);
      return;
    }
    if (preset === 'last_9') {
      setFromDate(addDaysToIso(today, -8));
      setToDate(today);
      return;
    }
    if (preset === 'this_month') {
      const now = new Date();
      setFromDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`);
      setToDate(today);
    }
  };

  const openAddPurchaseModal = () => {
    setEditingPurchase(null);
    setFormSupplierName('');
    setFormAmount('');
    // Default date to active toDate so entry matches selected period immediately
    setFormDate(normalizedEnd || todayIso);
    setFormPaymentSource('cash');
    setFormNote('');
    setIsPurchaseModalOpen(true);
  };

  const openEditPurchaseModal = (item: OwnerHandoverPurchase) => {
    setEditingPurchase(item);
    setFormSupplierName(item.supplierName);
    setFormAmount(String(item.amount));
    setFormDate(extractLocalDateString(item.date) || todayIso);
    setFormPaymentSource(item.paymentSource === 'bank' ? 'bank' : 'cash');
    setFormNote(item.note || '');
    setIsPurchaseModalOpen(true);
  };

  const handleSavePurchaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPurchase) return;
    const cleanSupplier = formSupplierName.trim();
    const parsedAmount = Number(formAmount);

    if (!cleanSupplier) {
      await rsAlert(
        isBn ? 'অনুগ্রহ করে সাপ্লায়ার / দোকানের নাম লিখুন।' : 'Please enter Supplier / Shop Name.',
        isBn ? 'তথ্য অসম্পূর্ণ' : 'Missing Supplier Name'
      );
      return;
    }
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      await rsAlert(
        isBn ? 'সঠিক ক্রয় পরিমাণ (Amount > 0) লিখুন।' : 'Please enter a valid purchase amount greater than 0.',
        isBn ? 'ভুল অ্যামাউন্ট' : 'Invalid Amount'
      );
      return;
    }
    if (!formDate) {
      await rsAlert(
        isBn ? 'তারিখ নির্বাচন করুন।' : 'Please select a purchase date.',
        isBn ? 'তারিখ প্রয়োজন' : 'Date Required'
      );
      return;
    }

    setIsSavingPurchase(true);
    try {
      const nowIso = new Date().toISOString();
      const record: OwnerHandoverPurchase = {
        id:
          editingPurchase?.id ||
          generateCollisionFreeId(
            'OHP',
            handoverPurchases.map((p) => p.id)
          ),
        supplierName: cleanSupplier,
        amount: +parsedAmount.toFixed(3),
        date: formDate,
        paymentSource: formPaymentSource,
        ...(formNote.trim() ? { note: formNote.trim() } : {}),
        createdAt: editingPurchase?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSaveHandoverPurchase(record);
      setIsPurchaseModalOpen(false);
    } finally {
      setIsSavingPurchase(false);
    }
  };

  const handleDeletePurchaseClick = async (item: OwnerHandoverPurchase) => {
    const ok = await rsConfirm(
      isBn
        ? `"${item.supplierName}" (${formatCurrency(item.amount, currency)} - ${extractLocalDateString(item.date)}) মুছে ফেলতে চান?`
        : `Delete handover purchase from "${item.supplierName}" (${formatCurrency(item.amount, currency)} on ${extractLocalDateString(item.date)})?`,
      isBn ? 'ক্রয় এন্ট্রি মুছুন' : 'Delete Handover Purchase',
      true
    );
    if (!ok) return;
    await onDeleteHandoverPurchase(item.id);
  };

  const handleSaveHandoverSubmit = async () => {
    if (isSavingHandover) return;
    if (!normalizedStart || !normalizedEnd) {
      await rsAlert(
        isBn ? 'সঠিক তারিখ রেঞ্জ নির্বাচন করুন।' : 'Please select a valid From and To date.',
        isBn ? 'তারিখ প্রয়োজন' : 'Date Range Required'
      );
      return;
    }

    if (overlappingHandovers.length > 0) {
      const proceed = await rsConfirm(
        isBn
          ? `সতর্কতা: এই তারিখ রেঞ্জ (${normalizedStart} থেকে ${normalizedEnd}) পূর্বের ${overlappingHandovers.length}টি হ্যান্ডওভারের সাথে মিলে গেছে। তবুও কি সংরক্ষণ করতে চান?`
          : `This period (${normalizedStart} to ${normalizedEnd}) overlaps ${overlappingHandovers.length} saved handover record(s). Save anyway?`,
        isBn ? 'পূর্বের হ্যান্ডওভারের সাথে মিল' : 'Overlapping Settlement Period',
        false
      );
      if (!proceed) return;
    } else {
      const proceed = await rsConfirm(
        isBn
          ? `${normalizedStart} থেকে ${normalizedEnd} পর্যন্ত:\nমোট বিক্রয়: ${formatCurrency(summary.periodTotalSale, currency)} (ক্যাশ: ${formatCurrency(summary.periodCashSale, currency)} | ব্যাংক: ${formatCurrency(summary.periodBankSale, currency)})\nবাদ ক্রয়: ${formatCurrency(summary.handoverPurchasesTotal, currency)}\nনিট ক্যাশ: ${formatCurrency(adjustedNetCashHandover, currency)} | নিট ব্যাংক: ${formatCurrency(adjustedNetBankHandover, currency)}\nসর্বমোট নিট হ্যান্ডওভার: ${formatCurrency(summary.netOwnerHandoverAmount, currency)}`
          : `Confirm saving Owner Handover for ${normalizedStart} to ${normalizedEnd}?\n\nTotal Sale: ${formatCurrency(summary.periodTotalSale, currency)} (Cash: ${formatCurrency(summary.periodCashSale, currency)} | Bank: ${formatCurrency(summary.periodBankSale, currency)})\nLess Handover Purchases: ${formatCurrency(summary.handoverPurchasesTotal, currency)}\nNet Cash Handover: ${formatCurrency(adjustedNetCashHandover, currency)}\nNet Bank Balance: ${formatCurrency(adjustedNetBankHandover, currency)}\nTotal Net Handover: ${formatCurrency(summary.netOwnerHandoverAmount, currency)}`,
        isBn ? 'হ্যান্ডওভার সম্পন্ন করুন' : 'Complete Owner Handover',
        false
      );
      if (!proceed) return;
    }

    setIsSavingHandover(true);
    try {
      const nowIso = new Date().toISOString();
      const record: OwnerHandoverRecord = {
        id: generateCollisionFreeId(
          'OHO',
          handovers.map((h) => h.id)
        ),
        fromDate: normalizedStart,
        toDate: normalizedEnd,
        handoverDate: handoverDate || todayIso,
        totalSale: summary.periodTotalSale,
        totalProfit: summary.periodProfit,
        handoverPurchasesTotal: summary.handoverPurchasesTotal,
        netHandoverAmount: summary.netOwnerHandoverAmount,
        cashSale: summary.periodCashSale,
        bankSale: summary.periodBankSale,
        benefitPaySale: summary.periodBenefitPaySale,
        cardSale: summary.periodCardSale,
        bankTransferSale: summary.periodBankTransferSale,
        cashPurchasesTotal: summary.cashPurchasesTotal,
        bankPurchasesTotal: summary.bankPurchasesTotal,
        cashToBankTransfer,
        netCashHandover: adjustedNetCashHandover,
        netBankHandover: adjustedNetBankHandover,
        purchaseCount: summary.purchaseCount,
        invoiceCount: summary.invoiceCount,
        transferCount: summary.transferCount,
        purchaseIds: summary.filteredPurchases.map((p) => p.id),
        ...(ownerName.trim() ? { ownerName: ownerName.trim() } : {}),
        ...(settlementNote.trim() ? { note: settlementNote.trim() } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await onSaveHandover(record);
      setSettlementNote('');
      setCashToBankTransferInput('0');
      await rsAlert(
        isBn
          ? `হ্যান্ডওভার সফলভাবে সংরক্ষিত হয়েছে! নিট ক্যাশ: ${formatCurrency(adjustedNetCashHandover, currency)} | নিট ব্যাংক: ${formatCurrency(adjustedNetBankHandover, currency)}`
          : `Owner Handover saved successfully.\nNet Cash: ${formatCurrency(adjustedNetCashHandover, currency)} | Net Bank: ${formatCurrency(adjustedNetBankHandover, currency)}`,
        isBn ? 'হ্যান্ডওভার সংরক্ষিত' : 'Handover Saved'
      );
    } finally {
      setIsSavingHandover(false);
    }
  };

  const handleDeleteHandoverClick = async (record: OwnerHandoverRecord) => {
    const ok = await rsConfirm(
      isBn
        ? `${record.fromDate} থেকে ${record.toDate} তারিখের হ্যান্ডওভার রেকর্ড (${formatCurrency(record.netHandoverAmount, currency)}) মুছে ফেলতে চান?`
        : `Delete saved handover record for ${record.fromDate} to ${record.toDate} (${formatCurrency(record.netHandoverAmount, currency)})?`,
      isBn ? 'হ্যান্ডওভার রেকর্ড মুছুন' : 'Delete Handover Record',
      true
    );
    if (!ok) return;
    await onDeleteHandover(record.id);
    if (inspectHandover?.id === record.id) {
      setInspectHandover(null);
    }
  };

  const getPurchasesForRecord = (record: OwnerHandoverRecord): OwnerHandoverPurchase[] => {
    if (Array.isArray(record.purchaseIds) && record.purchaseIds.length > 0) {
      const idSet = new Set(record.purchaseIds);
      const matched = handoverPurchases.filter((p) => idSet.has(p.id));
      if (matched.length > 0) {
        return matched.sort((a, b) => a.date.localeCompare(b.date));
      }
    }
    return handoverPurchases
      .filter((p) => {
        const d = extractLocalDateString(p.date);
        return d >= record.fromDate && d <= record.toDate;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  };

  const exportHandoverPdf = async (target?: {
    fromDate: string;
    toDate: string;
    handoverDate: string;
    totalSale: number;
    handoverPurchasesTotal: number;
    netHandoverAmount: number;
    totalProfit: number;
    invoiceCount: number;
    transferCount?: number;
    periodInvoiceSale?: number;
    periodTransferSale?: number;
    cashSale?: number;
    bankSale?: number;
    benefitPaySale?: number;
    cardSale?: number;
    bankTransferSale?: number;
    cashPurchasesTotal?: number;
    bankPurchasesTotal?: number;
    cashToBankTransfer?: number;
    netCashHandover?: number;
    netBankHandover?: number;
    purchases: OwnerHandoverPurchase[];
    ownerName?: string;
    note?: string;
    id?: string;
  }) => {
    setIsExportingPdf(true);
    try {
      const data = target || {
        fromDate: normalizedStart,
        toDate: normalizedEnd,
        handoverDate: handoverDate || todayIso,
        totalSale: summary.periodTotalSale,
        handoverPurchasesTotal: summary.handoverPurchasesTotal,
        netHandoverAmount: summary.netOwnerHandoverAmount,
        totalProfit: summary.periodProfit,
        invoiceCount: summary.invoiceCount,
        transferCount: summary.transferCount,
        periodInvoiceSale: summary.periodInvoiceSale + summary.periodConsignmentProfitSale,
        periodTransferSale: summary.periodTransferSale,
        cashSale: summary.periodCashSale,
        bankSale: summary.periodBankSale,
        benefitPaySale: summary.periodBenefitPaySale,
        cardSale: summary.periodCardSale,
        bankTransferSale: summary.periodBankTransferSale,
        cashPurchasesTotal: summary.cashPurchasesTotal,
        bankPurchasesTotal: summary.bankPurchasesTotal,
        cashToBankTransfer,
        netCashHandover: adjustedNetCashHandover,
        netBankHandover: adjustedNetBankHandover,
        purchases: summary.filteredPurchases,
        ownerName: ownerName.trim() || undefined,
        note: settlementNote.trim() || undefined,
        id: undefined,
      };

      const hasCashBankData =
        typeof data.cashSale === 'number' && typeof data.bankSale === 'number';
      const pdfCashPurchases =
        typeof data.cashPurchasesTotal === 'number'
          ? data.cashPurchasesTotal
          : +data.purchases
              .filter((p) => p.paymentSource !== 'bank')
              .reduce((s, p) => s + (Number(p.amount) || 0), 0)
              .toFixed(3);
      const pdfBankPurchases =
        typeof data.bankPurchasesTotal === 'number'
          ? data.bankPurchasesTotal
          : +data.purchases
              .filter((p) => p.paymentSource === 'bank')
              .reduce((s, p) => s + (Number(p.amount) || 0), 0)
              .toFixed(3);
      const pdfCashToBank = Number(data.cashToBankTransfer) || 0;
      const pdfCashSale = hasCashBankData ? Number(data.cashSale) : data.totalSale;
      const pdfBankSale = hasCashBankData ? Number(data.bankSale) : 0;
      const pdfNetCash =
        typeof data.netCashHandover === 'number'
          ? data.netCashHandover
          : +(pdfCashSale - pdfCashPurchases - pdfCashToBank).toFixed(3);
      const pdfNetBank =
        typeof data.netBankHandover === 'number'
          ? data.netBankHandover
          : +(pdfBankSale - pdfBankPurchases + pdfCashToBank).toFixed(3);

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 12;
      const contentWidth = pageWidth - margin * 2;
      const logoDataUrl = await loadLogoAsDataUrl(settings.logoUrl);

      // 1. Navy Top Banner Header + Gold Accent Rule
      const bannerHeight = 38;
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, bannerHeight, 'F');
      doc.setFillColor(245, 158, 11);
      doc.rect(0, bannerHeight, pageWidth, 1.1, 'F');

      // Shop Logo in crisp white rounded frame
      let infoStartX = margin;
      if (logoDataUrl) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(margin, 6, 26, 26, 2.5, 2.5, 'F');
          doc.addImage(logoDataUrl, 'PNG', margin + 1, 7, 24, 24);
          infoStartX = margin + 30;
        } catch {
          infoStartX = margin;
        }
      }

      // Shop Identity Details (Left/Center)
      const shopTitle = sanitizePdfText(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase() || 'QUICK LINE PHONE ACCESSORIES';
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.text(shopTitle.slice(0, 38), infoStartX, 12.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(203, 213, 225);
      const regParts: string[] = [];
      if (settings.crNumber) regParts.push(`CR: ${sanitizePdfText(settings.crNumber)}`);
      if (settings.enableVat && settings.vatAccountNumber) {
        regParts.push(`VAT TRN: ${sanitizePdfText(settings.vatAccountNumber)}`);
      }
      if (settings.phone) regParts.push(`Tel: ${sanitizePdfText(settings.phone)}`);
      doc.text(regParts.join('  |  ') || 'Authorized Shop Management', infoStartX, 18.5);

      const cleanAddress = sanitizePdfText(settings.address);
      if (cleanAddress) {
        const addrLines = doc.splitTextToSize(cleanAddress, pageWidth - infoStartX - 66);
        addrLines.slice(0, 2).forEach((line: string, idx: number) => {
          doc.text(line, infoStartX, 23.8 + idx * 4.2);
        });
      }
      const cleanEmail = sanitizePdfText(settings.email);
      if (cleanEmail) {
        doc.text(`Email: ${cleanEmail}`, infoStartX, 32.8);
      }

      // Statement Badge & Ref (Right)
      doc.setTextColor(251, 191, 36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.text('OWNER HANDOVER', pageWidth - margin, 12.5, { align: 'right' });

      doc.setTextColor(226, 232, 240);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text('PERIOD SETTLEMENT STATEMENT', pageWidth - margin, 17.5, { align: 'right' });

      doc.setFontSize(7.8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        `Ref: ${sanitizePdfText(data.id) || 'LIVE-PREVIEW'}`,
        pageWidth - margin,
        24.5,
        { align: 'right' }
      );
      doc.text(
        `Printed: ${sanitizePdfText(formatDateTime(new Date().toISOString()))}`,
        pageWidth - margin,
        29.5,
        { align: 'right' }
      );

      // 2. Period & Handover Metadata Card
      const metaY = bannerHeight + 6;
      const metaH = 19;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, metaY, contentWidth, metaH, 2, 2, 'FD');

      const daysInPeriod = countDaysInclusive(data.fromDate, data.toDate);
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text('SETTLEMENT PERIOD', margin + 4, metaY + 5.5);
      doc.text('HANDOVER DATE', margin + 88, metaY + 5.5);
      doc.text('RECEIVED BY (OWNER)', margin + 132, metaY + 5.5);

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(9.5);
      doc.text(
        `${data.fromDate}  to  ${data.toDate} (${daysInPeriod || 1}d)`,
        margin + 4,
        metaY + 11.2
      );
      doc.text(sanitizePdfText(extractLocalDateString(data.handoverDate) || data.handoverDate), margin + 88, metaY + 11.2);
      doc.text((sanitizePdfText(data.ownerName) || 'Shop Owner').slice(0, 24), margin + 132, metaY + 11.2);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Sales Included: ${data.invoiceCount} invoice(s)${data.transferCount ? `, ${data.transferCount} transfer(s)` : ''}  |  Deducted Bills: ${data.purchases.length}`,
        margin + 4,
        metaY + 16.2
      );

      // 3. 4-Column Executive KPI Summary Cards
      const kpiY = metaY + metaH + 5;
      const kpiGap = 3.2;
      const kpiW = (contentWidth - kpiGap * 3) / 4;
      const kpiH = 22;

      const kpiCards: Array<{
        label: string;
        value: string;
        sub: string;
        bg: [number, number, number];
        border: [number, number, number];
        labelColor: [number, number, number];
        valColor: [number, number, number];
        subColor: [number, number, number];
      }> = [
        {
          label: 'PERIOD TOTAL SALE',
          value: formatCurrency(data.totalSale, currency),
          sub: `${data.invoiceCount} sales invoice(s)`,
          bg: [255, 255, 255],
          border: [203, 213, 225],
          labelColor: [100, 116, 139],
          valColor: [15, 23, 42],
          subColor: [100, 116, 139],
        },
        {
          label: 'PURCHASES DEDUCTED',
          value: `- ${formatCurrency(data.handoverPurchasesTotal, currency)}`,
          sub: `${data.purchases.length} bill(s) from Sale`,
          bg: [255, 241, 242],
          border: [254, 205, 211],
          labelColor: [159, 18, 57],
          valColor: [190, 18, 60],
          subColor: [159, 18, 57],
        },
        {
          label: 'NET OWNER HANDOVER',
          value: formatCurrency(data.netHandoverAmount, currency),
          sub: 'Total Sale - Purchases',
          bg: [15, 23, 42],
          border: [15, 23, 42],
          labelColor: [110, 231, 183],
          valColor: data.netHandoverAmount < 0 ? [251, 113, 133] : [255, 255, 255],
          subColor: [203, 213, 225],
        },
        {
          label: 'PERIOD PROFIT (REF)',
          value: formatCurrency(data.totalProfit, currency),
          sub: 'Untouched by bills',
          bg: [236, 253, 245],
          border: [167, 243, 208],
          labelColor: [6, 95, 70],
          valColor: [4, 120, 87],
          subColor: [6, 95, 70],
        },
      ];

      kpiCards.forEach((card, idx) => {
        const cx = margin + idx * (kpiW + kpiGap);
        doc.setFillColor(...card.bg);
        doc.setDrawColor(...card.border);
        doc.setLineWidth(0.35);
        doc.roundedRect(cx, kpiY, kpiW, kpiH, 2, 2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(...card.labelColor);
        doc.text(card.label, cx + 3.2, kpiY + 5.5);

        doc.setFontSize(10.5);
        doc.setTextColor(...card.valColor);
        doc.text(card.value, cx + 3.2, kpiY + 13);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(...card.subColor);
        doc.text(card.sub, cx + 3.2, kpiY + 18.5);
      });

      // 4. Financial Settlement Breakdown Table (with Cash & Bank Split)
      const summaryRows: Array<[string, string, string]> = [];
      if (hasCashBankData) {
        const bankBreakdownParts: string[] = [];
        if ((data.benefitPaySale || 0) > 0) bankBreakdownParts.push(`BenefitPay ${formatCurrency(data.benefitPaySale || 0, currency)}`);
        if ((data.cardSale || 0) > 0) bankBreakdownParts.push(`Card ${formatCurrency(data.cardSale || 0, currency)}`);
        if ((data.bankTransferSale || 0) > 0) bankBreakdownParts.push(`Transfer ${formatCurrency(data.bankTransferSale || 0, currency)}`);
        summaryRows.push([
          'Cash Drawer Sales (+)',
          'Counter cash sales & balance transfers in period',
          formatCurrency(pdfCashSale, currency),
        ]);
        summaryRows.push([
          'Bank / Digital Sales (+)',
          bankBreakdownParts.join(' | ') || 'BenefitPay / Card / Bank Transfer sales',
          formatCurrency(pdfBankSale, currency),
        ]);
      } else if (typeof data.periodInvoiceSale === 'number' && typeof data.periodTransferSale === 'number' && data.periodTransferSale > 0) {
        summaryRows.push([
          'POS & Service Sales',
          `${data.invoiceCount} retail / service invoice(s)`,
          formatCurrency(data.periodInvoiceSale, currency),
        ]);
        summaryRows.push([
          'Balance & Remittance Sales',
          `${data.transferCount || 0} transfer transaction(s)`,
          formatCurrency(data.periodTransferSale, currency),
        ]);
      }
      summaryRows.push([
        'Period Total Sale',
        `${data.invoiceCount} invoice(s)${data.transferCount ? `, ${data.transferCount} transfer(s)` : ''}`,
        formatCurrency(data.totalSale, currency),
      ]);
      if (hasCashBankData && (pdfCashPurchases > 0 || pdfBankPurchases > 0)) {
        summaryRows.push([
          'Less: Cash Handover Purchases (-)',
          'Paid from Cash drawer & deducted from Cash',
          `- ${formatCurrency(pdfCashPurchases, currency)}`,
        ]);
        summaryRows.push([
          'Less: Bank Handover Purchases (-)',
          'Paid from Bank / BenefitPay & deducted from Bank',
          `- ${formatCurrency(pdfBankPurchases, currency)}`,
        ]);
      }
      summaryRows.push([
        'Less: Total Handover Purchases',
        `${data.purchases.length} isolated bill(s) deducted from Total Sale`,
        `- ${formatCurrency(data.handoverPurchasesTotal, currency)}`,
      ]);
      if (pdfCashToBank > 0) {
        summaryRows.push([
          'Cash Deposited to Bank (Re-allocation)',
          'Deducted from Net Cash -> Added to Net Bank',
          formatCurrency(pdfCashToBank, currency),
        ]);
      }
      let netCashRowIdx = -1;
      let netBankRowIdx = -1;
      if (hasCashBankData) {
        netCashRowIdx = summaryRows.length;
        summaryRows.push([
          'Net Cash Handover (Physical Cash)',
          'Cash Sales - Cash Purchases' + (pdfCashToBank > 0 ? ' - Bank Deposit' : ''),
          formatCurrency(pdfNetCash, currency),
        ]);
        netBankRowIdx = summaryRows.length;
        summaryRows.push([
          'Net Bank Settlement (Bank / Card)',
          'Bank Sales - Bank Purchases' + (pdfCashToBank > 0 ? ' + Cash Deposit' : ''),
          formatCurrency(pdfNetBank, currency),
        ]);
      }
      const purchaseRowIdx = hasCashBankData
        ? summaryRows.findIndex((r) => r[0] === 'Less: Total Handover Purchases')
        : summaryRows.length;
      const netRowIdx = summaryRows.length;
      summaryRows.push([
        'Grand Net Owner Handover (Cash + Bank)',
        'Final total handover (Total Sale - Handover Purchases)',
        formatCurrency(data.netHandoverAmount, currency),
      ]);
      const profitRowIdx = summaryRows.length;
      summaryRows.push([
        'Period Shop Profit (Reference Only)',
        'Not reduced by handover purchases',
        formatCurrency(data.totalProfit, currency),
      ]);

      autoTable(doc, {
        startY: kpiY + kpiH + 6,
        margin: { left: margin, right: margin },
        head: [['Settlement Line Item', 'Accounting Rule / Channel Basis', `Amount (${currency})`]],
        body: summaryRows,
        theme: 'grid',
        headStyles: {
          fillColor: [30, 41, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 8.5,
          cellPadding: 3,
        },
        styles: {
          fontSize: 8.6,
          cellPadding: 2.6,
          lineColor: [226, 232, 240],
          lineWidth: 0.25,
        },
        columnStyles: {
          0: { fontStyle: 'bold', textColor: [15, 23, 42] },
          1: { textColor: [71, 85, 105] },
          2: { halign: 'right', fontStyle: 'bold', textColor: [15, 23, 42] },
        },
        didParseCell: (hookData) => {
          if (hookData.section !== 'body') return;
          if (hookData.row.index === purchaseRowIdx) {
            hookData.cell.styles.textColor = [190, 18, 60];
          } else if (hookData.row.index === netCashRowIdx) {
            hookData.cell.styles.fillColor = [236, 253, 245];
            hookData.cell.styles.textColor = [6, 95, 70];
          } else if (hookData.row.index === netBankRowIdx) {
            hookData.cell.styles.fillColor = [239, 246, 255];
            hookData.cell.styles.textColor = [30, 64, 175];
          } else if (hookData.row.index === netRowIdx) {
            hookData.cell.styles.fillColor = [15, 23, 42];
            hookData.cell.styles.textColor =
              hookData.column.index === 2 ? [110, 231, 183] : [255, 255, 255];
            hookData.cell.styles.fontStyle = 'bold';
          } else if (hookData.row.index === profitRowIdx) {
            hookData.cell.styles.fillColor = [248, 250, 252];
            hookData.cell.styles.textColor = [4, 120, 87];
          }
        },
      });

      // 5. Deducted Handover Purchases Breakdown Table
      const afterSummaryY = ((doc as any).lastAutoTable?.finalY || 130) + 8;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `Deducted Handover Purchases Breakdown (${data.purchases.length})`,
        margin,
        afterSummaryY
      );

      if (data.purchases.length > 0) {
        autoTable(doc, {
          startY: afterSummaryY + 3.5,
          margin: { left: margin, right: margin },
          head: [['#', 'Date', 'Mode', 'Supplier / Shop Name', 'Note', `Amount (${currency})`]],
          body: data.purchases.map((p, idx) => [
            String(idx + 1),
            sanitizePdfText(extractLocalDateString(p.date)),
            p.paymentSource === 'bank' ? 'Bank' : 'Cash',
            sanitizePdfText(p.supplierName) || 'Supplier',
            sanitizePdfText(p.note) || '-',
            `- ${formatCurrency(p.amount, currency)}`,
          ]),
          foot: [
            [
              '',
              '',
              '',
              'Total Deducted Purchases',
              `Cash: ${formatCurrency(pdfCashPurchases, currency)} | Bank: ${formatCurrency(pdfBankPurchases, currency)}`,
              `- ${formatCurrency(data.handoverPurchasesTotal, currency)}`,
            ],
          ],
          theme: 'striped',
          headStyles: {
            fillColor: [30, 58, 138],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 8.5,
            cellPadding: 2.6,
          },
          footStyles: {
            fillColor: [241, 245, 249],
            textColor: [190, 18, 60],
            fontStyle: 'bold',
            fontSize: 8.5,
            cellPadding: 2.8,
          },
          styles: {
            fontSize: 8.3,
            cellPadding: 2.4,
            textColor: [30, 41, 59],
          },
          columnStyles: {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 23 },
            2: { cellWidth: 16, halign: 'center', fontStyle: 'bold' },
            5: { halign: 'right', fontStyle: 'bold', textColor: [190, 18, 60] },
          },
        });
      } else {
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(margin, afterSummaryY + 3.5, contentWidth, 12, 2, 2, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          'No handover purchases were recorded or deducted inside this selected date range.',
          margin + 4,
          afterSummaryY + 10.8
        );
      }

      // 6. Optional Settlement Note & Signature Block
      let cursorY = ((doc as any).lastAutoTable?.finalY || afterSummaryY + 18) + 8;
      const cleanNote = sanitizePdfText(data.note);
      if (cleanNote) {
        const noteLines = doc.splitTextToSize(`Note: ${cleanNote}`, contentWidth - 8);
        const noteBoxH = Math.max(12, noteLines.length * 4.5 + 6);
        if (cursorY + noteBoxH + 34 > pageHeight - 16) {
          doc.addPage();
          cursorY = 20;
        }
        doc.setFillColor(254, 252, 232);
        doc.setDrawColor(253, 224, 71);
        doc.roundedRect(margin, cursorY, contentWidth, noteBoxH, 2, 2, 'FD');
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(8.5);
        doc.setTextColor(113, 63, 18);
        noteLines.forEach((line: string, idx: number) => {
          doc.text(line, margin + 4, cursorY + 5.5 + idx * 4.5);
        });
        cursorY += noteBoxH + 8;
      }

      if (cursorY + 26 > pageHeight - 16) {
        doc.addPage();
        cursorY = 22;
      }

      const sigY = Math.max(cursorY + 10, pageHeight - 36);
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.35);
      doc.line(margin, sigY, margin + 62, sigY);
      doc.line(pageWidth - margin - 62, sigY, pageWidth - margin, sigY);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(51, 65, 85);
      doc.text('Prepared / Handed Over By (Staff)', margin, sigY + 4.5);
      doc.text(
        `Received & Verified By (${sanitizePdfText(data.ownerName) || 'Owner'})`,
        pageWidth - margin,
        sigY + 4.5,
        { align: 'right' }
      );

      // 7. Page Footers on every page
      const pageCount = doc.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.25);
        doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        const footerShop = sanitizePdfText(settings.shopName || 'Quick Line Phone Accessories') || 'Quick Line Phone Accessories';
        const footerPhone = sanitizePdfText(settings.phone);
        doc.text(
          [footerShop, footerPhone, 'Owner Handover Statement'].filter(Boolean).join('  |  '),
          margin,
          pageHeight - 7.5
        );
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 7.5, {
          align: 'right',
        });
      }

      doc.save(`owner-handover-${data.fromDate}-to-${data.toDate}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const exportHandoverExcel = (recordOverride?: OwnerHandoverRecord) => {
    const cur = currency || 'BHD';
    const data = recordOverride
      ? {
          id: recordOverride.id,
          fromDate: recordOverride.fromDate,
          toDate: recordOverride.toDate,
          cashSale: recordOverride.cashSale,
          bankSale: recordOverride.bankSale,
          totalSale: recordOverride.totalSale,
          cashPurchasesTotal: recordOverride.cashPurchasesTotal,
          bankPurchasesTotal: recordOverride.bankPurchasesTotal,
          totalPurchases: recordOverride.handoverPurchasesTotal,
          cashToBankTransfer: recordOverride.cashToBankTransfer,
          netCashHandover: recordOverride.netCashHandover,
          netBankHandover: recordOverride.netBankHandover,
          netHandover: recordOverride.netHandoverAmount,
          totalProfit: recordOverride.totalProfit,
          invoiceCount: recordOverride.invoiceCount,
          transferCount: recordOverride.transferCount,
          purchases: getPurchasesForRecord(recordOverride),
          ownerName: recordOverride.ownerName,
          note: recordOverride.note,
        }
      : {
          id: undefined as string | undefined,
          fromDate: normalizedStart,
          toDate: normalizedEnd,
          cashSale: summary.periodCashSale,
          bankSale: summary.periodBankSale,
          totalSale: summary.periodTotalSale,
          cashPurchasesTotal: summary.cashPurchasesTotal,
          bankPurchasesTotal: summary.bankPurchasesTotal,
          totalPurchases: summary.handoverPurchasesTotal,
          cashToBankTransfer,
          netCashHandover: adjustedNetCashHandover,
          netBankHandover: adjustedNetBankHandover,
          netHandover: summary.netOwnerHandoverAmount,
          totalProfit: summary.periodProfit,
          invoiceCount: summary.invoiceCount,
          transferCount: summary.transferCount,
          purchases: summary.filteredPurchases,
          ownerName: ownerName.trim() || undefined,
          note: settlementNote.trim() || undefined,
        };
    const purchasesList = data.purchases || [];
    exportWorkbookToExcel({
      filename: `owner-handover-${data.fromDate}-to-${data.toDate}`,
      sheets: [
        {
          name: 'Handover Summary',
          title: `${settings.shopName || 'Quick Line Phone Accessories'} - Owner Handover Settlement`,
          subtitle: `Period: ${data.fromDate} to ${data.toDate} | Owner: ${data.ownerName || 'Shop Owner'}`,
          headers: ['Metric', `Amount / Value (${cur})`],
          rows: [
            ['Reference ID', data.id || 'LIVE-PREVIEW'],
            ['From Date', data.fromDate],
            ['To Date', data.toDate],
            ['Invoices Count', data.invoiceCount || 0],
            ['Transfers Count', data.transferCount || 0],
            [`Cash Sale (${cur})`, Number((data.cashSale ?? data.totalSale ?? 0).toFixed(3))],
            [`Bank / Digital Sale (${cur})`, Number((data.bankSale ?? 0).toFixed(3))],
            [`Total Sale (${cur})`, Number((data.totalSale || 0).toFixed(3))],
            [`Cash Handover Purchases (${cur})`, Number((data.cashPurchasesTotal || 0).toFixed(3))],
            [`Bank Handover Purchases (${cur})`, Number((data.bankPurchasesTotal || 0).toFixed(3))],
            [`Total Handover Purchases (${cur})`, Number((data.totalPurchases || 0).toFixed(3))],
            [`Cash-to-Bank Transfer (${cur})`, Number((data.cashToBankTransfer || 0).toFixed(3))],
            [`Net Cash Handover (${cur})`, Number((data.netCashHandover ?? 0).toFixed(3))],
            [`Net Bank Handover (${cur})`, Number((data.netBankHandover ?? 0).toFixed(3))],
            [`Total Net Handover (${cur})`, Number((data.netHandover || 0).toFixed(3))],
            [`Estimated Period Profit (${cur})`, Number((data.totalProfit || 0).toFixed(3))],
            ['Notes', data.note || ''],
          ],
        },
        {
          name: 'Handover Purchases',
          headers: ['Date', 'Supplier', 'Payment Source', `Amount (${cur})`, 'Notes'],
          rows: purchasesList.map((p) => [
            extractLocalDateString(p.date) || p.date,
            p.supplierName || 'Supplier',
            p.paymentSource === 'bank' ? 'Bank' : 'Cash Drawer',
            Number((p.amount || 0).toFixed(3)),
            p.note || '',
          ]),
        },
      ],
    });
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Top Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              {isBn ? 'মালিক হ্যান্ডওভার ও হিসাব সেটেলমেন্ট' : 'Owner Handover & Period Settlement'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              {isBn
                ? 'নির্বাচিত তারিখের মোট বিক্রয় থেকে শুধুমাত্র হ্যান্ডওভার ক্রয় বাদ দিয়ে মালিকের নিট পাওনা হিসাব করুন। প্রফিট বা মূল ক্রয় প্রভাবিত হবে না।'
                : 'Calculate net owner cash handover by subtracting period handover purchases from Total Sale only. Profit and main shop purchases remain unaffected.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openAddPurchaseModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{isBn ? 'ক্রয় যোগ করুন' : 'Add Purchase'}</span>
          </button>

          <button
            type="button"
            disabled={isExportingPdf}
            onClick={() => exportHandoverPdf()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 border border-slate-300 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>
              {isExportingPdf
                ? isBn
                  ? 'তৈরি হচ্ছে...'
                  : 'Generating PDF...'
                : isBn
                ? 'পিডিএফ ডাউনলোড'
                : 'Export PDF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => exportHandoverExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{isBn ? 'Excel (.xlsx)' : 'Export Excel (.xlsx)'}</span>
          </button>
        </div>
      </div>

      {/* Period Date Selector Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 flex-1 max-w-xl">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isBn ? 'শুরুর তারিখ (From Date)' : 'From Date'}
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isBn ? 'শেষ তারিখ (To Date)' : 'To Date'}
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {latestHandover && (
              <button
                type="button"
                onClick={() => applyPreset('since_last')}
                className="px-2.5 py-1.5 text-xs font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 cursor-pointer transition-colors"
              >
                {isBn ? 'শেষ হ্যান্ডওভারের পর থেকে' : 'Since Last Handover'}
              </button>
            )}
            <button
              type="button"
              onClick={() => applyPreset('last_5')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors"
            >
              {isBn ? 'শেষ ৫ দিন' : 'Last 5 Days'}
            </button>
            <button
              type="button"
              onClick={() => applyPreset('last_7')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors"
            >
              {isBn ? 'শেষ ৭ দিন' : 'Last 7 Days'}
            </button>
            <button
              type="button"
              onClick={() => applyPreset('last_9')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors"
            >
              {isBn ? 'শেষ ৯ দিন' : 'Last 9 Days'}
            </button>
            <button
              type="button"
              onClick={() => applyPreset('this_month')}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer transition-colors"
            >
              {isBn ? 'চলতি মাস' : 'This Month'}
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              {isBn ? 'নির্বাচিত সময়কাল:' : 'Selected Period:'}{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {normalizedStart} — {normalizedEnd}
              </strong>{' '}
              ({dayCount} {dayCount === 1 ? 'day' : 'days'})
            </span>
            <span className="text-slate-300">|</span>
            <span>
              {isBn ? 'ইনভয়েস:' : 'Invoices:'}{' '}
              <strong className="font-mono tabular-nums text-slate-900">{summary.invoiceCount}</strong>
            </span>
            <span>
              {isBn ? 'ব্যালেন্স ট্রান্সফার:' : 'Transfers:'}{' '}
              <strong className="font-mono tabular-nums text-slate-900">{summary.transferCount}</strong>
            </span>
            <span>
              {isBn ? 'হ্যান্ডওভার ক্রয় বিল:' : 'Handover Bills:'}{' '}
              <strong className="font-mono tabular-nums text-slate-900">{summary.purchaseCount}</strong>
            </span>
          </div>

          {latestHandover && (
            <span className="text-slate-500">
              {isBn ? 'সর্বশেষ হ্যান্ডওভার:' : 'Last settled through:'}{' '}
              <strong className="font-mono tabular-nums text-slate-800">{latestHandover.toDate}</strong>
            </span>
          )}
        </div>

        {overlappingHandovers.length > 0 && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              {isBn
                ? `সতর্কতা: এই সময়কাল পূর্বে সংরক্ষিত ${overlappingHandovers.length}টি হ্যান্ডওভার রেকর্ডের তারিখের সাথে মিলে গেছে (${overlappingHandovers.map((h) => `${h.fromDate}..${h.toDate}`).join(', ')})।`
                : `Notice: Selected dates overlap with ${overlappingHandovers.length} previously saved handover(s): ${overlappingHandovers.map((h) => `${h.fromDate} to ${h.toDate}`).join(', ')}.`}
            </div>
          </div>
        )}
      </div>

      {/* 4 Financial Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 no-print">
        {/* Card 1: Total Sale */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
            {isBn ? 'মোট বিক্রয় (নির্বাচিত তারিখ)' : 'Total Sale (Selected Period)'}
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatCurrency(summary.periodTotalSale, currency)}
          </div>
          <div className="mt-2 text-xs text-slate-500 font-mono tabular-nums">
            POS {formatCurrency(summary.periodInvoiceSale, currency)}
            {summary.periodTransferSale > 0
              ? ` + Remit ${formatCurrency(summary.periodTransferSale, currency)}`
              : ''}
          </div>
        </div>

        {/* Card 2: Handover Purchases Deducted */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
            {isBn ? 'বাদ: হ্যান্ডওভার ক্রয় বিল' : 'Less: Handover Purchases'}
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-rose-700">
            - {formatCurrency(summary.handoverPurchasesTotal, currency)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {isBn
              ? `${summary.purchaseCount}টি বিল (মোট বিক্রয় থেকে বাদ, প্রফিট থেকে নয়)`
              : `${summary.purchaseCount} bill(s) deducted from Total Sale only`}
          </div>
        </div>

        {/* Card 3: Net Owner Handover Amount (Focal Highlight) */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 text-white">
          <div className="text-xs font-semibold text-emerald-300 uppercase tracking-wide">
            {isBn ? 'নিট মালিক হ্যান্ডওভার' : 'Net Owner Handover'}
          </div>
          <div
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              summary.netOwnerHandoverAmount < 0 ? 'text-rose-400' : 'text-white'
            }`}
          >
            {formatCurrency(summary.netOwnerHandoverAmount, currency)}
          </div>
          <div className="mt-2 text-xs text-slate-300">
            {isBn ? 'মোট বিক্রয় - হ্যান্ডওভার ক্রয়' : 'Total Sale minus Handover Purchases'}
          </div>
        </div>

        {/* Card 4: Profit Reference (Untouched) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
            {isBn ? 'মোট লাভ (শুধুমাত্র তথ্য)' : 'Period Profit (Reference)'}
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {formatCurrency(summary.periodProfit, currency)}
          </div>
          <div className="mt-2 text-xs text-slate-500">
            {isBn
              ? 'অপরিবর্তিত (হ্যান্ডওভার ক্রয় প্রফিট থেকে কাটা হয়নি)'
              : 'Untouched (handover purchases never reduce profit)'}
          </div>
        </div>
      </div>

      {/* Cash & Bank Account Breakdown Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 no-print">
        {/* Cash Account Card */}
        <div className="bg-white border border-emerald-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <Banknote className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-emerald-800 uppercase tracking-wide">
                  {isBn ? 'ক্যাশ অ্যাকাউন্ট (নগদ ড্রয়ার)' : 'Cash Account (Counter Cash)'}
                </div>
                <div className="text-[11px] text-slate-500">
                  {isBn ? 'নগদ বিক্রয় থেকে নগদ ক্রয় বাদ' : 'Cash Sales minus Cash Handover Purchases'}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-semibold text-slate-500">
                {isBn ? 'নিট ক্যাশ হ্যান্ডওভার' : 'Net Cash Handover'}
              </div>
              <div
                className={`text-xl font-bold font-mono tabular-nums ${
                  adjustedNetCashHandover < 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {formatCurrency(adjustedNetCashHandover, currency)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
            <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-slate-500">
                {isBn ? 'নগদ বিক্রয় (+)' : 'Cash Sale (+)'}
              </div>
              <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                {formatCurrency(summary.periodCashSale, currency)}
              </div>
            </div>
            <div className="bg-rose-50/70 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-rose-700">
                {isBn ? 'নগদ ক্রয় (-)' : 'Cash Bills (-)'}
              </div>
              <div className="font-mono tabular-nums font-bold text-rose-700 mt-0.5">
                - {formatCurrency(summary.cashPurchasesTotal, currency)}
              </div>
            </div>
            <div className="bg-blue-50/70 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-blue-700">
                {isBn ? 'ব্যাংকে জমা (-)' : 'To Bank (-)'}
              </div>
              <div className="font-mono tabular-nums font-bold text-blue-700 mt-0.5">
                - {formatCurrency(cashToBankTransfer, currency)}
              </div>
            </div>
          </div>
        </div>

        {/* Bank Account Card */}
        <div className="bg-white border border-blue-200 rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-blue-900 uppercase tracking-wide">
                  {isBn ? 'ব্যাংক ও কার্ড অ্যাকাউন্ট' : 'Bank Account (BenefitPay / Card)'}
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                  BenefitPay {formatCurrency(summary.periodBenefitPaySale, currency)} | Card{' '}
                  {formatCurrency(summary.periodCardSale, currency)}
                  {summary.periodBankTransferSale > 0
                    ? ` | Transfer ${formatCurrency(summary.periodBankTransferSale, currency)}`
                    : ''}
                </div>
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-semibold text-slate-500">
                {isBn ? 'নিট ব্যাংক ব্যালেন্স' : 'Net Bank Balance'}
              </div>
              <div
                className={`text-xl font-bold font-mono tabular-nums ${
                  adjustedNetBankHandover < 0 ? 'text-rose-700' : 'text-blue-700'
                }`}
              >
                {formatCurrency(adjustedNetBankHandover, currency)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
            <div className="bg-slate-50 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-slate-500">
                {isBn ? 'ব্যাংক বিক্রয় (+)' : 'Bank Sale (+)'}
              </div>
              <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                {formatCurrency(summary.periodBankSale, currency)}
              </div>
            </div>
            <div className="bg-rose-50/70 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-rose-700">
                {isBn ? 'ব্যাংক ক্রয় (-)' : 'Bank Bills (-)'}
              </div>
              <div className="font-mono tabular-nums font-bold text-rose-700 mt-0.5">
                - {formatCurrency(summary.bankPurchasesTotal, currency)}
              </div>
            </div>
            <div className="bg-emerald-50/70 rounded-lg px-2.5 py-1.5">
              <div className="text-[10px] font-semibold text-emerald-700">
                {isBn ? 'ক্যাশ জমা (+)' : 'Cash Deposit (+)'}
              </div>
              <div className="font-mono tabular-nums font-bold text-emerald-700 mt-0.5">
                + {formatCurrency(cashToBankTransfer, currency)}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 no-print">
        <button
          type="button"
          onClick={() => setActiveSubTab('settlement')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
            activeSubTab === 'settlement'
              ? 'border-blue-700 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          {isBn ? 'ক্রয় এন্ট্রি ও হ্যান্ডওভার হিসাব' : 'Purchases & Settlement'}
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('history')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
            activeSubTab === 'history'
              ? 'border-blue-700 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          {isBn ? `পূর্বের হ্যান্ডওভার (${handovers.length})` : `Handover History (${handovers.length})`}
        </button>
      </div>

      {activeSubTab === 'settlement' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start no-print">
          {/* Left 7 cols: Handover Purchases Ledger */}
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {isBn ? 'হ্যান্ডওভার ক্রয় তালিকা (সম্পূর্ণ আলাদা)' : 'Handover Purchases (Isolated Ledger)'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isBn
                    ? 'শুধুমাত্র নির্বাচিত তারিখের ভেতরের এন্ট্রিগুলো হ্যান্ডওভারে বিয়োগ হবে। মূল ক্রয় খাতায় যোগ হবে না।'
                    : 'Only entries dated inside the selected range are deducted. Never added to Main Shop Purchases.'}
                </p>
              </div>

              <button
                type="button"
                onClick={openAddPurchaseModal}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? 'নতুন ক্রয়' : 'Add Purchase'}</span>
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setPurchaseScope('period')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      purchaseScope === 'period'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isBn
                      ? `নির্বাচিত তারিখ (${summary.purchaseCount})`
                      : `Selected Range (${summary.purchaseCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPurchaseScope('all')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                      purchaseScope === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {isBn
                      ? `সব তারিখ (${handoverPurchases.length})`
                      : `All Dates (${handoverPurchases.length})`}
                  </button>
                </div>

                <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
                  {(['all', 'cash', 'bank'] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setPurchaseChannelFilter(ch)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                        purchaseChannelFilter === ch
                          ? ch === 'bank'
                            ? 'bg-blue-700 text-white'
                            : ch === 'cash'
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-800 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {ch === 'all'
                        ? isBn
                          ? 'সব'
                          : 'All'
                        : ch === 'cash'
                        ? isBn
                          ? 'ক্যাশ'
                          : 'Cash'
                        : isBn
                        ? 'ব্যাংক'
                        : 'Bank'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative flex-1 md:max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={purchaseSearch}
                  onChange={(e) => setPurchaseSearch(e.target.value)}
                  placeholder={isBn ? 'সাপ্লায়ার বা নোট খুঁজুন...' : 'Search supplier, date, or note...'}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {displayedPurchases.length === 0 ? (
              <div className="p-8 text-center">
                <Receipt className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
                <div className="text-sm font-semibold text-slate-800">
                  {purchaseScope === 'period'
                    ? isBn
                      ? 'এই তারিখ রেঞ্জে কোনো হ্যান্ডওভার ক্রয় নেই'
                      : 'No handover purchases in this date range'
                    : isBn
                    ? 'এখনও কোনো হ্যান্ডওভার ক্রয় যোগ করা হয়নি'
                    : 'No handover purchases recorded yet'}
                </div>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  {isBn
                    ? 'সাপ্লায়ারের দোকানের নাম, টাকা, তারিখ, ক্যাশ/ব্যাংক এবং নোট দিয়ে নতুন ক্রয় যোগ করুন।'
                    : 'Record supplier shop bills paid via Cash or Bank during this period so they subtract from Total Sale.'}
                </p>
                <button
                  type="button"
                  onClick={openAddPurchaseModal}
                  className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'প্রথম ক্রয় যোগ করুন' : 'Log Handover Purchase'}</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      <th className="py-2.5 px-4">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'মাধ্যম' : 'Mode'}</th>
                      <th className="py-2.5 px-4">{isBn ? 'সাপ্লায়ার / দোকান' : 'Supplier / Shop'}</th>
                      <th className="py-2.5 px-4">{isBn ? 'নোট' : 'Note'}</th>
                      <th className="py-2.5 px-4 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                      <th className="py-2.5 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {displayedPurchases.map((p) => {
                      const localD = extractLocalDateString(p.date);
                      const inActiveRange =
                        (!normalizedStart || localD >= normalizedStart) &&
                        (!normalizedEnd || localD <= normalizedEnd);
                      const isBank = p.paymentSource === 'bank';

                      return (
                        <tr
                          key={p.id}
                          className={`hover:bg-slate-50 transition-colors ${
                            !inActiveRange ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                            <div>{localD}</div>
                            {purchaseScope === 'all' && (
                              <span
                                className={`text-[10px] font-sans font-semibold ${
                                  inActiveRange ? 'text-emerald-700' : 'text-slate-400'
                                }`}
                              >
                                {inActiveRange
                                  ? isBn
                                    ? 'চলতি হিসেবে যুক্ত'
                                    : 'In Period'
                                  : isBn
                                  ? 'অন্য তারিখ'
                                  : 'Outside Period'}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                isBank
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {isBank ? (
                                <Building2 className="w-3 h-3" />
                              ) : (
                                <Banknote className="w-3 h-3" />
                              )}
                              <span>{isBank ? (isBn ? 'ব্যাংক' : 'Bank') : isBn ? 'ক্যাশ' : 'Cash'}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {p.supplierName}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[180px] truncate">
                            {p.note || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-rose-700 whitespace-nowrap">
                            - {formatCurrency(p.amount, currency)}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditPurchaseModal(p)}
                                className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer transition-colors"
                                title={isBn ? 'সম্পাদনা' : 'Edit'}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              {canDeleteRecords && (
                                <button
                                  type="button"
                                  onClick={() => handleDeletePurchaseClick(p)}
                                  className="p-1.5 rounded-md text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer transition-colors"
                                  title={isBn ? 'মুছুন' : 'Delete'}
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
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                      <td colSpan={4} className="py-2.5 px-4 text-right">
                        <span className="text-slate-500 font-normal mr-2 font-mono tabular-nums">
                          (Cash: {formatCurrency(displayedPurchases.filter((x) => x.paymentSource !== 'bank').reduce((s, x) => s + (Number(x.amount) || 0), 0), currency)} | Bank:{' '}
                          {formatCurrency(displayedPurchases.filter((x) => x.paymentSource === 'bank').reduce((s, x) => s + (Number(x.amount) || 0), 0), currency)})
                        </span>
                        {purchaseScope === 'period'
                          ? isBn
                            ? 'নির্বাচিত তারিখে মোট বাদ:'
                            : 'Period Total Deducted:'
                          : isBn
                          ? 'প্রদর্শিত তালিকার যোগফল:'
                          : 'Displayed List Total:'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-rose-700">
                        -{' '}
                        {formatCurrency(
                          displayedPurchases.reduce((s, item) => s + (Number(item.amount) || 0), 0),
                          currency
                        )}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Right 5 cols: Settlement Sheet & Complete Handover Form */}
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isBn ? 'হ্যান্ডওভার সেটেলমেন্ট শীট' : 'Settlement Summary & Complete'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                {normalizedStart} to {normalizedEnd} ({dayCount} {dayCount === 1 ? 'day' : 'days'})
              </p>
            </div>

            {/* Clean Cash & Bank Accounting Sheet */}
            <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-sm">
              <div className="flex items-center justify-between px-3.5 py-2 text-xs">
                <span className="text-slate-600 flex items-center gap-1.5">
                  <Banknote className="w-3.5 h-3.5 text-emerald-600" />
                  {isBn ? 'নগদ বিক্রয় (Cash Sales)' : 'Cash Drawer Sales'}
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatCurrency(summary.periodCashSale, currency)}
                </span>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2 text-xs">
                <span className="text-slate-600 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-blue-600" />
                  {isBn ? 'ব্যাংক / কার্ড / BenefitPay বিক্রয়' : 'Bank / BenefitPay / Card Sales'}
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {formatCurrency(summary.periodBankSale, currency)}
                </span>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50 font-semibold">
                <span className="text-slate-800">{isBn ? 'সর্বমোট বিক্রয় (Total Sale)' : 'Period Total Sale'}</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatCurrency(summary.periodTotalSale, currency)}
                </span>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2 text-xs text-rose-700">
                <span>{isBn ? 'বাদ: ক্যাশ ক্রয় বিল' : 'Less: Cash Handover Purchases'}</span>
                <span className="font-mono tabular-nums">
                  - {formatCurrency(summary.cashPurchasesTotal, currency)}
                </span>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2 text-xs text-rose-700">
                <span>{isBn ? 'বাদ: ব্যাংক ক্রয় বিল' : 'Less: Bank Handover Purchases'}</span>
                <span className="font-mono tabular-nums">
                  - {formatCurrency(summary.bankPurchasesTotal, currency)}
                </span>
              </div>

              {cashToBankTransfer > 0 && (
                <div className="flex items-center justify-between px-3.5 py-2 text-xs text-blue-700 bg-blue-50/40">
                  <span>{isBn ? 'ক্যাশ থেকে ব্যাংকে জমা (সমন্বয়)' : 'Cash Deposited to Bank'}</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {formatCurrency(cashToBankTransfer, currency)}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-2 divide-x divide-slate-200 bg-slate-50/80 text-xs">
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-emerald-800 font-semibold">
                    {isBn ? 'নিট ক্যাশ হ্যান্ডওভার' : 'Net Cash Handover'}
                  </div>
                  <div
                    className={`font-mono tabular-nums text-sm font-bold mt-0.5 ${
                      adjustedNetCashHandover < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(adjustedNetCashHandover, currency)}
                  </div>
                </div>
                <div className="px-3.5 py-2.5">
                  <div className="text-[11px] text-blue-800 font-semibold">
                    {isBn ? 'নিট ব্যাংক ব্যালেন্স' : 'Net Bank Balance'}
                  </div>
                  <div
                    className={`font-mono tabular-nums text-sm font-bold mt-0.5 ${
                      adjustedNetBankHandover < 0 ? 'text-rose-700' : 'text-blue-700'
                    }`}
                  >
                    {formatCurrency(adjustedNetBankHandover, currency)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between px-3.5 py-3 bg-slate-900 text-white font-bold">
                <span>{isBn ? 'সর্বমোট নিট হ্যান্ডওভার (ক্যাশ + ব্যাংক)' : 'Grand Net Owner Handover'}</span>
                <span
                  className={`text-base font-mono tabular-nums ${
                    summary.netOwnerHandoverAmount < 0 ? 'text-rose-400' : 'text-emerald-300'
                  }`}
                >
                  {formatCurrency(summary.netOwnerHandoverAmount, currency)}
                </span>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2 bg-emerald-50/70 text-xs text-emerald-900">
                <span>{isBn ? 'নির্বাচিত তারিখের লাভ (অপরিবর্তিত)' : 'Period Profit (Reference, untouched)'}</span>
                <span className="font-mono tabular-nums font-semibold">
                  {formatCurrency(summary.periodProfit, currency)}
                </span>
              </div>
            </div>

            {/* Save Handover Form */}
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? 'হ্যান্ডওভারের তারিখ' : 'Handover Date'}
                  </label>
                  <input
                    type="date"
                    value={handoverDate}
                    onChange={(e) => setHandoverDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? 'মালিক / গ্রহণকারীর নাম (ঐচ্ছিক)' : 'Owner / Received By (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder={isBn ? 'যেমন: মালিক' : 'e.g. Shop Owner'}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn
                    ? `ক্যাশ থেকে ব্যাংকে জমা (${currency}) (ঐচ্ছিক)`
                    : `Cash Deposited to Bank During Period (${currency}, Optional)`}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={cashToBankTransferInput}
                  onChange={(e) => setCashToBankTransferInput(e.target.value)}
                  placeholder="0.000"
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  {isBn
                    ? 'দোকানের ক্যাশ থেকে ব্যাংকে টাকা জমা দিলে সেটি লিখুন (মোট হ্যান্ডওভার একই থাকবে)।'
                    : 'Moves funds from Net Cash to Net Bank if staff deposited cash into the bank.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Settlement Note (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={settlementNote}
                  onChange={(e) => setSettlementNote(e.target.value)}
                  placeholder={isBn ? 'যেমন: ৭ দিনের ক্যাশ ও ব্যাংক হ্যান্ডওভার সম্পন্ন' : 'e.g. 7-day Cash & Bank handover settled'}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-none"
                />
              </div>

              <button
                type="button"
                disabled={isSavingHandover}
                onClick={handleSaveHandoverSubmit}
                className="w-full py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSavingHandover
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving Handover...'
                    : isBn
                    ? 'হ্যান্ডওভার সম্পন্ন ও সেভ করুন'
                    : 'Complete & Save Owner Handover'}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* History Tab */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isBn ? 'সংরক্ষিত মালিক হ্যান্ডওভার ইতিহাস' : 'Saved Owner Handover History'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isBn
                  ? 'প্রতিটি সেটেলমেন্টের তারিখ, বিক্রয়, বাদ দেওয়া ক্রয় এবং নিট টাকা দেখুন ও পিডিএফ ডাউনলোড করুন।'
                  : 'Review settled periods, itemized deducted purchases, and download PDF statements.'}
              </p>
            </div>
          </div>

          {handovers.length === 0 ? (
            <div className="p-10 text-center">
              <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
              <div className="text-sm font-semibold text-slate-800">
                {isBn ? 'এখনও কোনো হ্যান্ডওভার সেভ করা হয়নি' : 'No handover settlements saved yet'}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                {isBn
                  ? 'তারিখ নির্বাচন করে "হ্যান্ডওভার সম্পন্ন ও সেভ করুন" বাটনে ক্লিক করলে এখানে জমা হবে।'
                  : 'Complete a settlement in the Purchases & Settlement tab to build your history log.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-2.5 px-4">{isBn ? 'হ্যান্ডওভার তারিখ' : 'Handover Date'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'হিসাবের সময়কাল' : 'Period Covered'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'মোট বিক্রয়' : 'Total Sale'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'বাদ: ক্রয়' : 'Purchases (-)'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'নিট হ্যান্ডওভার' : 'Net Handover'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'লাভ (তথ্য)' : 'Profit (Ref)'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {handovers.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{extractLocalDateString(h.handoverDate)}</div>
                        {h.ownerName && (
                          <div className="font-sans text-[11px] text-slate-500">{h.ownerName}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                          {h.fromDate} — {h.toDate}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {h.invoiceCount} inv, {h.purchaseCount} purchase(s)
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                        <div>{formatCurrency(h.totalSale, currency)}</div>
                        {typeof h.cashSale === 'number' && typeof h.bankSale === 'number' && (
                          <div className="text-[10px] text-slate-500">
                            C: {formatCurrency(h.cashSale, currency)} | B: {formatCurrency(h.bankSale, currency)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                        - {formatCurrency(h.handoverPurchasesTotal, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        <div>{formatCurrency(h.netHandoverAmount, currency)}</div>
                        {typeof h.netCashHandover === 'number' && typeof h.netBankHandover === 'number' && (
                          <div className="text-[10px] font-semibold">
                            <span className="text-emerald-700">Cash {formatCurrency(h.netCashHandover, currency)}</span>
                            {' · '}
                            <span className="text-blue-700">Bank {formatCurrency(h.netBankHandover, currency)}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                        {formatCurrency(h.totalProfit, currency)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectHandover(h)}
                            className="px-2 py-1 rounded-md text-xs font-semibold text-blue-700 hover:bg-blue-50 cursor-pointer transition-colors"
                          >
                            {isBn ? 'দেখুন' : 'Details'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              exportHandoverPdf({
                                ...h,
                                purchases: getPurchasesForRecord(h),
                              })
                            }
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer transition-colors"
                            title="Download PDF"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => exportHandoverExcel(h)}
                            className="p-1.5 rounded-md text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 cursor-pointer transition-colors"
                            title="Download Excel (.xlsx)"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => handleDeleteHandoverClick(h)}
                              className="p-1.5 rounded-md text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer transition-colors"
                              title={isBn ? 'মুছুন' : 'Delete'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Handover Purchase Modal */}
      {isPurchaseModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs no-print">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingPurchase
                    ? isBn
                      ? 'হ্যান্ডওভার ক্রয় সম্পাদনা'
                      : 'Edit Handover Purchase'
                    : isBn
                    ? 'হ্যান্ডওভার ক্রয় যোগ করুন'
                    : 'Add Handover Purchase'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isBn
                    ? 'মোট বিক্রয় থেকে বাদ যাবে — মূল ক্রয় বা প্রফিট নয়।'
                    : 'Deducted from Total Sale for the selected date only.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPurchaseModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePurchaseSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'সাপ্লায়ার / দোকানের নাম *' : 'Supplier / Shop Name *'}
                </label>
                <input
                  type="text"
                  required
                  list="handover-supplier-list"
                  value={formSupplierName}
                  onChange={(e) => setFormSupplierName(e.target.value)}
                  placeholder={isBn ? 'যেমন: আল-নূর ট্রেডিং' : 'e.g. Al Noor Mobile Wholesale'}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  autoFocus
                />
                {supplierSuggestions.length > 0 && (
                  <datalist id="handover-supplier-list">
                    {supplierSuggestions.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? `পরিমাণ (${currency}) *` : `Amount (${currency}) *`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    placeholder="0.000"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? 'ক্রয়ের তারিখ *' : 'Purchase Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {isBn ? 'পেমেন্ট মাধ্যম (ক্যাশ নাকি ব্যাংক) *' : 'Paid From Account *'}
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setFormPaymentSource('cash')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      formPaymentSource === 'cash'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <Banknote className="w-4 h-4" />
                    <span>{isBn ? 'ক্যাশ (Cash)' : 'Cash Drawer'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormPaymentSource('bank')}
                    className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                      formPaymentSource === 'bank'
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    <span>{isBn ? 'ব্যাংক / BenefitPay' : 'Bank / BenefitPay'}</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder={isBn ? 'যেমন: চার্জার ও কেবল বিল' : 'Optional bill number or items note'}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsPurchaseModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingPurchase}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white cursor-pointer"
                >
                  {isSavingPurchase
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : editingPurchase
                    ? isBn
                      ? 'আপডেট করুন'
                      : 'Update Purchase'
                    : isBn
                    ? 'ক্রয় সংরক্ষণ করুন'
                    : 'Save Purchase'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect / Print Saved Handover Details Modal */}
      {inspectHandover && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between no-print">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isBn ? 'হ্যান্ডওভার বিবরণী' : 'Owner Handover Statement'}
                </h3>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  {inspectHandover.fromDate} — {inspectHandover.toDate}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportHandoverPdf({
                      ...inspectHandover,
                      purchases: getPurchasesForRecord(inspectHandover),
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInspectHandover(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="bg-slate-900 text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={settings.logoUrl || '/logo.jpg'}
                    alt="Shop Logo"
                    className="w-12 h-12 rounded-lg object-contain bg-white p-1 border border-slate-700 shrink-0"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-bold tracking-tight uppercase truncate">
                      {settings.shopName}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5 flex flex-wrap gap-x-2">
                      {settings.crNumber && <span>CR: {settings.crNumber}</span>}
                      {settings.enableVat && settings.vatAccountNumber && (
                        <span>• VAT TRN: {settings.vatAccountNumber}</span>
                      )}
                      {settings.phone && <span>• Tel: {settings.phone}</span>}
                    </div>
                    {settings.address && (
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {settings.address}
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-xs text-slate-200 font-mono tabular-nums sm:text-right shrink-0">
                  <div className="font-sans text-[11px] font-bold text-amber-400 uppercase tracking-wider mb-0.5">
                    {isBn ? 'মালিক হ্যান্ডওভার বিবরণী' : 'Owner Handover Statement'}
                  </div>
                  <div>Handover Date: {extractLocalDateString(inspectHandover.handoverDate)}</div>
                  <div>Period: {inspectHandover.fromDate} to {inspectHandover.toDate}</div>
                  {inspectHandover.ownerName && (
                    <div className="font-sans text-slate-300">Received By: {inspectHandover.ownerName}</div>
                  )}
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-sm">
                {typeof inspectHandover.cashSale === 'number' && typeof inspectHandover.bankSale === 'number' && (
                  <>
                    <div className="flex items-center justify-between px-3.5 py-2 text-xs">
                      <span className="text-slate-600">Cash Drawer Sales</span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(inspectHandover.cashSale, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between px-3.5 py-2 text-xs">
                      <span className="text-slate-600">Bank / BenefitPay / Card Sales</span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrency(inspectHandover.bankSale, currency)}
                      </span>
                    </div>
                  </>
                )}
                <div className="flex items-center justify-between px-3.5 py-2.5 bg-slate-50 font-semibold">
                  <span className="text-slate-700">Period Total Sale ({inspectHandover.invoiceCount} invoices)</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatCurrency(inspectHandover.totalSale, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2.5 text-rose-700">
                  <span>
                    Less: Handover Purchases ({inspectHandover.purchaseCount} bills
                    {typeof inspectHandover.cashPurchasesTotal === 'number' && typeof inspectHandover.bankPurchasesTotal === 'number'
                      ? ` — Cash: ${formatCurrency(inspectHandover.cashPurchasesTotal, currency)}, Bank: ${formatCurrency(inspectHandover.bankPurchasesTotal, currency)}`
                      : ''}
                    )
                  </span>
                  <span className="font-mono tabular-nums font-semibold">
                    - {formatCurrency(inspectHandover.handoverPurchasesTotal, currency)}
                  </span>
                </div>
                {(inspectHandover.cashToBankTransfer || 0) > 0 && (
                  <div className="flex items-center justify-between px-3.5 py-2 text-xs text-blue-700 bg-blue-50/40">
                    <span>Cash Deposited to Bank</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {formatCurrency(inspectHandover.cashToBankTransfer || 0, currency)}
                    </span>
                  </div>
                )}
                {typeof inspectHandover.netCashHandover === 'number' && typeof inspectHandover.netBankHandover === 'number' && (
                  <div className="grid grid-cols-2 divide-x divide-slate-200 bg-slate-50 text-xs">
                    <div className="px-3.5 py-2">
                      <div className="text-emerald-800 font-semibold">Net Cash Handover</div>
                      <div className="font-mono tabular-nums font-bold text-emerald-700 text-sm">
                        {formatCurrency(inspectHandover.netCashHandover, currency)}
                      </div>
                    </div>
                    <div className="px-3.5 py-2">
                      <div className="text-blue-800 font-semibold">Net Bank Settlement</div>
                      <div className="font-mono tabular-nums font-bold text-blue-700 text-sm">
                        {formatCurrency(inspectHandover.netBankHandover, currency)}
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between px-3.5 py-3 bg-slate-900 text-white font-bold">
                  <span>Grand Net Owner Handover Amount</span>
                  <span className="font-mono tabular-nums text-emerald-300">
                    {formatCurrency(inspectHandover.netHandoverAmount, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-3.5 py-2 bg-slate-50 text-xs text-slate-600">
                  <span>Period Profit (Reference only — untouched)</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-700">
                    {formatCurrency(inspectHandover.totalProfit, currency)}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
                  Deducted Handover Purchases
                </h4>
                {(() => {
                  const items = getPurchasesForRecord(inspectHandover);
                  if (items.length === 0) {
                    return (
                      <div className="text-xs text-slate-500 p-3 border border-slate-200 rounded-lg">
                        No handover purchases were deducted in this period.
                      </div>
                    );
                  }
                  return (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                            <th className="py-2 px-3">Date</th>
                            <th className="py-2 px-3">Mode</th>
                            <th className="py-2 px-3">Supplier / Shop</th>
                            <th className="py-2 px-3">Note</th>
                            <th className="py-2 px-3 text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {items.map((p) => (
                            <tr key={p.id}>
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-700">
                                {extractLocalDateString(p.date)}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    p.paymentSource === 'bank'
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {p.paymentSource === 'bank' ? 'Bank' : 'Cash'}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-semibold text-slate-900">{p.supplierName}</td>
                              <td className="py-2 px-3 text-slate-600">{p.note || '—'}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-rose-700">
                                - {formatCurrency(p.amount, currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}
              </div>

              {inspectHandover.note && (
                <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <strong>Note:</strong> {inspectHandover.note}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
