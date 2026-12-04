import React, { useState, useMemo } from 'react';
import {
  Receipt,
  Plus,
  Trash2,
  Edit2,
  Calendar,
  Filter,
  Search,
  Tag,
  AlertCircle,
  TrendingDown,
  ShieldAlert,
  CheckCircle,
  DollarSign,
  PieChart,
  X,
  Download,
  FileSpreadsheet,
  Landmark,
  Banknote,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BankAccount, ExpenseCategory, PaymentMethod, ShopExpense, ShopSettings } from '../types';
import { formatCurrency, sanitizePdfText } from '../utils/helpers';
import { extractLocalDateString, formatLocalDateIso, isBankPaymentMethod } from '../utils/calculations';
import { generateCollisionFreeId, normalizeTextKey } from '../utils/dedupe';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { Language } from '../utils/i18n';
import { rsAlert } from './RSDialog';

interface ExpensesViewProps {
  expenses: ShopExpense[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  language?: Language;
  onSaveExpense: (expense: ShopExpense) => Promise<void>;
  onDeleteExpense: (expenseId: string) => Promise<void>;
  canDeleteRecords?: boolean;
}

export const CATEGORIES: ExpenseCategory[] = [
  'Rent',
  'Electricity & Utilities',
  'Staff Salary',
  'Food & Tea',
  'Transport',
  'Shop Maintenance',
  'Internet & Phone',
  'Other',
];

const PRESET_EXPENSES: { title: string; category: ExpenseCategory }[] = [
  { title: 'Shop Monthly Rent', category: 'Rent' },
  { title: 'Electricity & Water Bill (EWA)', category: 'Electricity & Utilities' },
  { title: 'Staff Monthly Salary', category: 'Staff Salary' },
  { title: 'Staff Daily Food & Tea', category: 'Food & Tea' },
  { title: 'Customer Delivery & Transport', category: 'Transport' },
  { title: 'Shop WiFi & High-speed Internet', category: 'Internet & Phone' },
  { title: 'Bulbs, Ac & Maintenance', category: 'Shop Maintenance' },
  { title: 'Shop Cleaning & Paper Supplies', category: 'Other' },
];

export const getCategoryLabel = (cat: ExpenseCategory, isBn: boolean): string => {
  if (!isBn) return cat;
  switch (cat) {
    case 'Rent': return 'দোকান ভাড়া';
    case 'Electricity & Utilities': return 'বিদ্যুৎ ও পানি বিল';
    case 'Staff Salary': return 'কর্মচারীর বেতন';
    case 'Food & Tea': return 'খাবার ও চা-নাস্তা';
    case 'Transport': return 'যাতায়াত ও পরিবহন';
    case 'Shop Maintenance': return 'দোকান মেরামত ও রক্ষণাবেক্ষণ';
    case 'Internet & Phone': return 'ইন্টারনেট ও ফোন বিল';
    case 'Other': return 'অন্যান্য খরচ';
    default: return cat;
  }
};

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  expenses,
  bankAccounts = [],
  settings,
  language = 'en',
  onSaveExpense,
  onDeleteExpense,
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ShopExpense | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((b) => b && b.status !== 'inactive'),
    [bankAccounts]
  );
  const defaultBankAccount = useMemo(
    () => activeBankAccounts.find((b) => b.isDefault) || activeBankAccounts[0],
    [activeBankAccounts]
  );

  // Filter States
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [dateFilter, setDateFilter] = useState<'today' | 'month' | 'year' | 'all'>('month');
  const [searchQuery, setSearchQuery] = useState('');

  // Form State
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('Food & Tea');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(formatLocalDateIso(new Date()));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [bankAccountId, setBankAccountId] = useState<string>('');
  const [notes, setNotes] = useState('');
  const [hasInputVat, setHasInputVat] = useState(false);
  const [vatRatePercent, setVatRatePercent] = useState<string>(String(settings.defaultVatRate ?? 10));
  const [vatSupplierName, setVatSupplierName] = useState('');
  const [vatSupplierTrn, setVatSupplierTrn] = useState('');
  const [vatReceiptRef, setVatReceiptRef] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetForm = () => {
    setTitle('');
    setCategory('Food & Tea');
    setAmount('');
    setDate(formatLocalDateIso(new Date()));
    setPaymentMethod('Cash');
    setBankAccountId(defaultBankAccount?.id || '');
    setNotes('');
    setHasInputVat(false);
    setVatRatePercent(String(settings.defaultVatRate ?? 10));
    setVatSupplierName('');
    setVatSupplierTrn('');
    setVatReceiptRef('');
    setEditingExpense(null);
    setIsAddModalOpen(false);
  };

  const handleOpenEdit = (exp: ShopExpense) => {
    setEditingExpense(exp);
    setTitle(exp.title);
    setCategory(exp.category);
    setAmount(exp.amount.toString());
    setDate(exp.date.split('T')[0]);
    setPaymentMethod(exp.paymentMethod || 'Cash');
    setBankAccountId(exp.bankAccountId || defaultBankAccount?.id || '');
    setNotes(exp.notes || '');
    const hasVat = (Number(exp.vatAmount) || 0) > 0;
    setHasInputVat(hasVat);
    setVatRatePercent(String(exp.vatRatePercent ?? settings.defaultVatRate ?? 10));
    setVatSupplierName(exp.supplierName || '');
    setVatSupplierTrn(exp.supplierVatTrn || '');
    setVatReceiptRef(exp.receiptRef || '');
    setIsAddModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const amtNum = parseFloat(amount);
    if (!title.trim()) {
      await rsAlert(isBn ? 'অনুগ্রহ করে খরচের নাম লিখুন।' : 'Please enter an expense title.', 'Expense Validation');
      return;
    }
    if (isNaN(amtNum) || amtNum <= 0) {
      await rsAlert(isBn ? 'সঠিক খরচের পরিমাণ লিখুন।' : 'Please enter a valid expense amount.', 'Expense Validation');
      return;
    }

    // Prevent accidental duplicate identical expense on the same date & category
    const normTitle = normalizeTextKey(title);
    const targetDay = (date || '').slice(0, 10);
    const duplicate = expenses.find(
      (ex) =>
        ex.id !== editingExpense?.id &&
        normalizeTextKey(ex.title) === normTitle &&
        ex.category === category &&
        Math.abs(Number(ex.amount) - amtNum) < 0.001 &&
        (ex.date || '').slice(0, 10) === targetDay
    );
    if (duplicate) {
      await rsAlert(
        isBn
          ? `একই তারিখে (${targetDay}) "${duplicate.title}" (${formatCurrency(duplicate.amount, settings.currency)}) ইতোমধ্যে সংরক্ষিত আছে!`
          : `Duplicate blocked: "${duplicate.title}" (${formatCurrency(duplicate.amount, settings.currency)}) is already recorded for ${targetDay}.`,
        'Duplicate Expense Prevented'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const useBank = isBankPaymentMethod(paymentMethod);
      const selectedBank = useBank
        ? activeBankAccounts.find((b) => b.id === bankAccountId) || defaultBankAccount
        : undefined;
      const parsedRate = Math.max(0, Math.min(100, parseFloat(vatRatePercent) || 0));
      const computedVatAmt =
        hasInputVat && parsedRate > 0
          ? +((amtNum * parsedRate) / (100 + parsedRate)).toFixed(3)
          : 0;
      const computedTaxableAmt = hasInputVat ? +Math.max(0, amtNum - computedVatAmt).toFixed(3) : undefined;
      const expenseToSave: ShopExpense = {
        id: editingExpense
          ? editingExpense.id
          : generateCollisionFreeId(
              'EXP',
              expenses.map((ex) => ex.id)
            ),
        title: title.trim(),
        category,
        amount: amtNum,
        date: new Date(date).toISOString(),
        paymentMethod,
        bankAccountId: useBank && selectedBank ? selectedBank.id : undefined,
        bankName: useBank && selectedBank ? selectedBank.bankName : undefined,
        ...(hasInputVat && computedVatAmt > 0
          ? {
              taxableAmount: computedTaxableAmt,
              vatRatePercent: parsedRate,
              vatAmount: computedVatAmt,
              ...(vatSupplierName.trim() ? { supplierName: vatSupplierName.trim() } : {}),
              ...(vatSupplierTrn.trim() ? { supplierVatTrn: vatSupplierTrn.trim() } : {}),
              ...(vatReceiptRef.trim() ? { receiptRef: vatReceiptRef.trim() } : {}),
            }
          : {}),
        notes: notes.trim() || undefined,
        createdAt: editingExpense ? editingExpense.createdAt : new Date().toISOString(),
      };

      await onSaveExpense(expenseToSave);
      resetForm();
    } catch (err) {
      await rsAlert('Failed to save expense: ' + (err as Error).message, 'Error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDeleteRecords) {
      await rsAlert(
        isBn ? 'খরচ মুছে ফেলার অনুমতি আপনার নেই।' : 'You do not have permission to delete expenses.',
        'Access Restricted'
      );
      return;
    }
    try {
      await onDeleteExpense(id);
      setDeleteConfirmId(null);
    } catch (err) {
      await rsAlert('Failed to delete expense: ' + (err as Error).message, 'Error');
    }
  };

  // Filtered Expenses
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      // Category filter
      if (selectedCategory !== 'All' && exp.category !== selectedCategory) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = exp.title.toLowerCase().includes(q);
        const matchesNotes = exp.notes?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesNotes) return false;
      }

      // Date filter
      const expDate = extractLocalDateString(exp.date);
      const todayStr = formatLocalDateIso(new Date());
      const monthStr = todayStr.slice(0, 7);
      const yearStr = todayStr.slice(0, 4);

      if (dateFilter === 'today' && expDate !== todayStr) return false;
      if (dateFilter === 'month' && !expDate.startsWith(monthStr)) return false;
      if (dateFilter === 'year' && !expDate.startsWith(yearStr)) return false;

      return true;
    });
  }, [expenses, selectedCategory, searchQuery, dateFilter]);

  // Aggregate Metrics
  const metrics = useMemo(() => {
    let todayTotal = 0;
    let monthTotal = 0;
    let allTotal = 0;
    const categoryTotals: Record<string, number> = {};

    const todayStr = formatLocalDateIso(new Date());
    const monthStr = todayStr.slice(0, 7);

    expenses.forEach((exp) => {
      const expDate = extractLocalDateString(exp.date);
      allTotal += exp.amount;

      if (expDate === todayStr) {
        todayTotal += exp.amount;
      }
      if (expDate.startsWith(monthStr)) {
        monthTotal += exp.amount;
      }

      categoryTotals[exp.category] = (categoryTotals[exp.category] || 0) + exp.amount;
    });

    // Top Category
    let topCat = 'None';
    let topCatAmount = 0;
    Object.entries(categoryTotals).forEach(([cat, amt]) => {
      if (amt > topCatAmount) {
        topCat = cat;
        topCatAmount = amt;
      }
    });

    const filteredTotal = filteredExpenses.reduce((acc, exp) => acc + exp.amount, 0);

    return {
      todayTotal,
      monthTotal,
      allTotal,
      topCat,
      topCatAmount,
      filteredTotal,
    };
  }, [expenses, filteredExpenses]);

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const cur = settings.currency || 'BHD';
    const todayIso = formatLocalDateIso(new Date());

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sanitizePdfText(settings.shopName || 'Quick Line Phone Accessories').toUpperCase(), 14, 11);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Operating Expenses Report (${dateFilter.toUpperCase()} | ${selectedCategory})`, 14, 18);
    doc.text(`Date: ${todayIso}`, pageWidth - 14, 18, { align: 'right' });

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `Entries: ${filteredExpenses.length}   |   Filtered Total: ${metrics.filteredTotal.toFixed(3)} ${cur}   |   This Month: ${metrics.monthTotal.toFixed(3)} ${cur}`,
      14,
      34
    );

    autoTable(doc, {
      startY: 39,
      head: [['Date', 'Title & Notes', 'Category', 'Paid Via', `Amount (${cur})`]],
      body: filteredExpenses.map((e) => [
        extractLocalDateString(e.date),
        sanitizePdfText(`${e.title}${e.notes ? ` - ${e.notes}` : ''}`),
        sanitizePdfText(e.category),
        sanitizePdfText(`${e.paymentMethod || 'Cash'}${e.bankName ? ` (${e.bankName})` : ''}`),
        `-${Number(e.amount || 0).toFixed(3)}`,
      ]),
      foot: [['', 'TOTAL', `${filteredExpenses.length} entries`, '', `-${metrics.filteredTotal.toFixed(3)}`]],
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255] },
      footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: { 4: { halign: 'right', fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });

    doc.save(`Operating-Expenses-${todayIso}.pdf`);
  };

  const handleExportExcel = () => {
    const cur = settings.currency || 'BHD';
    const todayIso = formatLocalDateIso(new Date());
    const catMap: Record<string, { count: number; total: number }> = {};
    filteredExpenses.forEach((e) => {
      if (!catMap[e.category]) catMap[e.category] = { count: 0, total: 0 };
      catMap[e.category].count += 1;
      catMap[e.category].total += Number(e.amount) || 0;
    });

    exportWorkbookToExcel(`Operating-Expenses-${todayIso}`, [
      {
        name: 'Expenses Log',
        headers: [
          'Expense ID',
          'Date',
          'Title',
          'Category',
          'Payment Method',
          'Bank Account',
          `Net Cost (${cur})`,
          `Input VAT (${cur})`,
          `Total Paid (${cur})`,
          'Vendor / Supplier',
          'Supplier VAT TRN',
          'Bill Ref',
          'Notes',
        ],
        rows: filteredExpenses.map((e) => [
          e.id,
          extractLocalDateString(e.date),
          e.title,
          e.category,
          e.paymentMethod || 'Cash',
          e.bankName || '',
          +(e.vatAmount ? Math.max(0, Number(e.amount || 0) - Number(e.vatAmount || 0)) : Number(e.amount || 0)).toFixed(3),
          +Number(e.vatAmount || 0).toFixed(3),
          +Number(e.amount || 0).toFixed(3),
          e.supplierName || '',
          e.supplierVatTrn || '',
          e.receiptRef || '',
          e.notes || '',
        ]),
      },
      {
        name: 'Category Summary',
        headers: ['Category', 'Entries', `Total (${cur})`],
        rows: Object.entries(catMap).map(([cat, v]) => [cat, v.count, +v.total.toFixed(3)]),
      },
    ]);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Rule Notification Banner */}
      <div className="bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-amber-950">
              {isBn ? 'দোকান পরিচালনা খরচ ও নিট লাভ নিয়ম' : 'Operating Expense & Net Profit Rule'}
            </div>
            <div className="text-amber-800 text-[11px] mt-0.5">
              {isBn
                ? 'দোকানের যাবতীয় খরচ সরাসরি মোট লাভ থেকে কর্তন করা হয় (নিট লাভ = বিক্রয় ও ট্রান্সফার লাভ - মোট খরচ)। ইনভেন্টরি ক্যাপিটাল এবং ব্যালেন্স পুল ১০০% সুরক্ষিত।'
                : 'Shop expenses are deducted strictly from Total Profit (Net Profit = Sales & Transfer Profit - Total Expenses). Inventory stock capital and balance pools are 100% protected.'}
            </div>
          </div>
        </div>
        <button
          onClick={() => {
            resetForm();
            setIsAddModalOpen(true);
          }}
          className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-md shadow-amber-600/30 flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{isBn ? 'নতুন খরচ যোগ করুন' : 'Record New Expense'}</span>
        </button>
      </div>

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Today's Expenses */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{isBn ? 'আজকের খরচ' : "Today's Expenses"}</span>
            <div className="text-2xl font-black text-rose-600 mt-1 font-mono">
              {formatCurrency(metrics.todayTotal, settings.currency)}
            </div>
            <span className="text-[11px] text-slate-400">{isBn ? 'আজকের লাভ থেকে কর্তন' : 'Deducted from daily profit'}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <TrendingDown className="w-5 h-5" />
          </div>
        </div>

        {/* This Month's Expenses */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{isBn ? 'চলতি মাস' : 'This Month'}</span>
            <div className="text-2xl font-black text-slate-900 mt-1 font-mono">
              {formatCurrency(metrics.monthTotal, settings.currency)}
            </div>
            <span className="text-[11px] text-slate-400">{isBn ? 'মাসিক পরিচালনা ব্যয়' : 'Operating overhead'}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
            <Calendar className="w-5 h-5" />
          </div>
        </div>

        {/* Top Expense Category */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{isBn ? 'শীর্ষ খরচের খাত' : 'Top Category'}</span>
            <div className="text-lg font-bold text-slate-900 mt-1 truncate max-w-[140px]">
              {getCategoryLabel(metrics.topCat as ExpenseCategory, isBn)}
            </div>
            <span className="text-[11px] text-slate-500 font-mono">
              {formatCurrency(metrics.topCatAmount, settings.currency)}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <PieChart className="w-5 h-5" />
          </div>
        </div>

        {/* Filtered Period Total */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
              {dateFilter === 'today'
                ? (isBn ? 'নির্বাচিত: আজ' : 'Selected: Today')
                : dateFilter === 'month'
                ? (isBn ? 'নির্বাচিত: চলতি মাস' : 'Selected: This Month')
                : dateFilter === 'year'
                ? (isBn ? 'নির্বাচিত: চলতি বছর' : 'Selected: This Year')
                : (isBn ? 'সর্বমোট রেকর্ডকৃত' : 'All Recorded')}
            </span>
            <div className="text-2xl font-black text-rose-700 mt-1 font-mono">
              {formatCurrency(metrics.filteredTotal, settings.currency)}
            </div>
            <span className="text-[11px] text-slate-400">{filteredExpenses.length} {isBn ? 'টি খরচ এন্ট্রি' : 'entries'}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <Receipt className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Control Bar: Categories & Date Filters */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? 'খরচের বিবরণ বা নোট দিয়ে খুঁজুন...' : 'Search expenses by title or note...'}
              className="w-full text-xs pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
          </div>

          {/* Date Filter Tabs */}
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl text-xs">
            <button
              onClick={() => setDateFilter('today')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                dateFilter === 'today' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'আজ' : 'Today'}
            </button>
            <button
              onClick={() => setDateFilter('month')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                dateFilter === 'month' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'চলতি মাস' : 'This Month'}
            </button>
            <button
              onClick={() => setDateFilter('year')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                dateFilter === 'year' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'চলতি বছর' : 'This Year'}
            </button>
            <button
              onClick={() => setDateFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                dateFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'সব' : 'All Time'}
            </button>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
          <button
            onClick={() => setSelectedCategory('All')}
            className={`px-3 py-1.5 rounded-lg whitespace-nowrap font-bold transition-colors cursor-pointer ${
              selectedCategory === 'All'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {isBn ? 'সকল ক্যাটাগরি' : 'All Categories'}
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg whitespace-nowrap font-medium transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-amber-600 text-white font-bold shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {getCategoryLabel(cat, isBn)}
            </button>
          ))}
        </div>
      </div>

      {/* Expenses List Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-amber-600" />
            <h3 className="font-bold text-slate-900 text-sm">{isBn ? 'দোকানের খরচের তালিকা' : 'Operating Expenses Log'}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono tabular-nums font-bold text-rose-600 mr-1">
              {isBn ? 'মোট খরচ:' : 'Total:'} -{formatCurrency(metrics.filteredTotal, settings.currency)}
            </span>
            <button
              type="button"
              onClick={handleExportPdf}
              className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isBn ? 'PDF ডাউনলোড' : 'Download PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{isBn ? 'Excel (.xlsx)' : 'Download Excel'}</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">{isBn ? 'তারিখ' : 'Date'}</th>
                <th className="py-3 px-4">{isBn ? 'বিবরণ ও নোট' : 'Title & Details'}</th>
                <th className="py-3 px-4">{isBn ? 'ক্যাটাগরি' : 'Category'}</th>
                <th className="py-3 px-4">{isBn ? 'পেমেন্ট মাধ্যম' : 'Paid Via'}</th>
                <th className="py-3 px-4 text-right">{isBn ? `পরিমাণ (${settings.currency})` : `Amount (${settings.currency})`}</th>
                <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Receipt className="w-8 h-8 mx-auto mb-2 text-slate-300 opacity-60" />
                    <p className="font-medium">{isBn ? 'এই সময়ের জন্য কোনো খরচ পাওয়া যায়নি' : 'No expenses found for this period'}</p>
                    <button
                      onClick={() => {
                        resetForm();
                        setIsAddModalOpen(true);
                      }}
                      className="mt-2 text-amber-600 font-bold hover:underline cursor-pointer"
                    >
                      {isBn ? '+ প্রথম খরচ এন্ট্রি করুন' : '+ Add the first expense'}
                    </button>
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const paidViaBank = isBankPaymentMethod(exp.paymentMethod || 'Cash');
                  return (
                    <tr key={exp.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-4 font-mono whitespace-nowrap text-slate-600">
                        {new Date(exp.date).toLocaleDateString()}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{exp.title}</div>
                        {(Number(exp.vatAmount) || 0) > 0 && (
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold font-mono">
                              Input VAT ({exp.vatRatePercent ?? 10}%): {formatCurrency(Number(exp.vatAmount), settings.currency)}
                            </span>
                            {exp.supplierName && <span className="text-slate-500">{exp.supplierName}</span>}
                            {exp.supplierVatTrn && <span className="text-slate-500 font-mono">TRN: {exp.supplierVatTrn}</span>}
                          </div>
                        )}
                        {exp.notes && (
                          <div className="text-[11px] text-slate-500 mt-0.5">{exp.notes}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          {getCategoryLabel(exp.category, isBn)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          paidViaBank
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {paidViaBank ? <Landmark className="w-3 h-3" /> : <Banknote className="w-3 h-3" />}
                          <span>{exp.paymentMethod || 'Cash'}</span>
                        </span>
                        {paidViaBank && exp.bankName && (
                          <div className="text-[10px] text-slate-500 mt-0.5">{exp.bankName}</div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-rose-600 text-sm whitespace-nowrap">
                        -{formatCurrency(exp.amount, settings.currency)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(exp)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title={isBn ? 'খরচ এডিট করুন' : 'Edit expense'}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(exp.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title={isBn ? 'খরচ মুছে ফেলুন' : 'Delete expense'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Expense Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Receipt className="w-4 h-4 text-amber-600" />
                <span>
                  {editingExpense
                    ? (isBn ? 'খরচ এডিট করুন' : 'Edit Shop Expense')
                    : (isBn ? 'নতুন খরচ এন্ট্রি' : 'Record Operating Expense')}
                </span>
              </h3>
              <button onClick={resetForm} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Quick Presets */}
            {!editingExpense && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                  {isBn ? 'কমন খরচ দ্রুত সিলেক্ট:' : 'Quick Presets:'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(isBn
                    ? [
                        { title: 'দোকান ভাড়া', category: 'Rent' as ExpenseCategory },
                        { title: 'বিদ্যুৎ ও পানি বিল', category: 'Electricity & Utilities' as ExpenseCategory },
                        { title: 'কর্মচারীর বেতন', category: 'Staff Salary' as ExpenseCategory },
                        { title: 'চা-নাস্তা ও খাবার', category: 'Food & Tea' as ExpenseCategory },
                        { title: 'যাতায়াত ও ডেলিভারি', category: 'Transport' as ExpenseCategory },
                        { title: 'ইন্টারনেট ও ওয়াইফাই', category: 'Internet & Phone' as ExpenseCategory },
                      ]
                    : PRESET_EXPENSES
                  ).map((preset, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setTitle(preset.title);
                        setCategory(preset.category);
                      }}
                      className="px-2 py-1 rounded-lg text-[11px] bg-slate-100 hover:bg-amber-50 hover:text-amber-800 text-slate-700 transition-colors cursor-pointer border border-slate-200"
                    >
                      {preset.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'খরচের বিবরণ বা নাম' : 'Expense Title / Description'}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isBn ? 'যেমন: বিদ্যুৎ বিল, স্টাফ বেতন, নাস্তা...' : 'e.g. Electricity Bill, Staff Salary, Tea & Food...'}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isBn ? 'ক্যাটাগরি' : 'Category'}</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {getCategoryLabel(cat, isBn)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? `টাকার পরিমাণ (${settings.currency})` : `Amount (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.000"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isBn ? 'খরচের তারিখ' : 'Expense Date'}</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">{isBn ? 'পেমেন্ট মাধ্যম (Cash / Bank)' : 'Payment Channel'}</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => {
                      const nextMethod = e.target.value as PaymentMethod;
                      setPaymentMethod(nextMethod);
                      if (isBankPaymentMethod(nextMethod) && !bankAccountId && defaultBankAccount) {
                        setBankAccountId(defaultBankAccount.id);
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value="Cash">{isBn ? 'Cash (ক্যাশ ড্রয়ার)' : 'Cash (Shop Drawer)'}</option>
                    <option value="BenefitPay">BenefitPay (Bank)</option>
                    <option value="Card">Card / POS Machine (Bank)</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Online">Online Banking</option>
                  </select>
                </div>
              </div>

              {isBankPaymentMethod(paymentMethod) && activeBankAccounts.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'কোন ব্যাংক অ্যাকাউন্ট থেকে খরচ হয়েছে?' : 'Paid From Bank Account'}
                  </label>
                  <select
                    value={bankAccountId || defaultBankAccount?.id || ''}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full px-3 py-2 bg-blue-50/70 border border-blue-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer font-semibold text-blue-950"
                  >
                    {activeBankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName}{b.accountNumber ? ` (${b.accountNumber})` : ''}{b.isDefault ? ' [Default]' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(settings.enableVat || hasInputVat) && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2.5">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="font-bold text-emerald-950 text-[11px]">
                      {isBn
                        ? 'এই খরচের বিলে রিকভারেবল ইনপুট ভ্যাট (VAT) আছে?'
                        : 'Tax Bill Includes Recoverable Input VAT?'}
                    </span>
                    <input
                      type="checkbox"
                      checked={hasInputVat}
                      onChange={(e) => setHasInputVat(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                    />
                  </label>
                  {hasInputVat && (
                    <div className="space-y-2 pt-1 border-t border-emerald-200/80">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 mb-0.5">
                            {isBn ? 'ভ্যাট হার (%)' : 'VAT Rate (%)'}
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            max="100"
                            value={vatRatePercent}
                            onChange={(e) => setVatRatePercent(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-emerald-200 rounded-lg font-mono text-[11px]"
                          />
                        </div>
                        <div className="bg-white border border-emerald-200 rounded-lg px-2.5 py-1.5 flex flex-col justify-center">
                          <span className="text-[10px] text-slate-500">
                            {isBn ? 'কর্তনযোগ্য ভ্যাট' : 'Recoverable VAT'}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-emerald-700">
                            {(() => {
                              const a = parseFloat(amount) || 0;
                              const r = Math.max(0, parseFloat(vatRatePercent) || 0);
                              const v = a > 0 && r > 0 ? +((a * r) / (100 + r)).toFixed(3) : 0;
                              return formatCurrency(v, settings.currency);
                            })()}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={vatSupplierName}
                          onChange={(e) => setVatSupplierName(e.target.value)}
                          placeholder={isBn ? 'ভেন্ডর নাম (যেমন: EWA, Batelco)' : 'Vendor Name (e.g. EWA, Batelco)'}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px]"
                        />
                        <input
                          type="text"
                          value={vatSupplierTrn}
                          onChange={(e) => setVatSupplierTrn(e.target.value.replace(/[^0-9]/g, ''))}
                          maxLength={15}
                          placeholder={isBn ? 'ভেন্ডর ১৫-ডিজিট VAT TRN' : 'Vendor 15-Digit VAT TRN'}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-[11px]"
                        />
                      </div>
                      <input
                        type="text"
                        value={vatReceiptRef}
                        onChange={(e) => setVatReceiptRef(e.target.value)}
                        placeholder={isBn ? 'ট্যাক্স ইনভয়েস / রসিদ নং' : 'Tax Invoice / Bill Reference No.'}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-mono text-[11px]"
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-600 mb-1">{isBn ? 'নোট / রসিদ রেফারেন্স (ঐচ্ছিক)' : 'Notes / Receipt Ref (Optional)'}</label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={isBn ? 'ঐচ্ছিক মেমো বা রেফারেন্স...' : 'Optional memo or invoice reference...'}
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
                />
              </div>

              <div className="pt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !title.trim() || !amount}
                  className="flex-1 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold shadow-md shadow-amber-600/30 cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting
                    ? (isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...')
                    : editingExpense
                    ? (isBn ? 'আপডেট করুন' : 'Update Expense')
                    : (isBn ? 'সংরক্ষণ করুন' : 'Save Expense')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">{isBn ? 'খরচ মুছে ফেলুন' : 'Delete Expense'}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isBn ? 'আপনি কি নিশ্চিতভাবে এই খরচের হিসাবটি মুছে ফেলতে চান?' : 'Are you sure you want to delete this expense record?'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(deleteConfirmId)}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/30 cursor-pointer"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
