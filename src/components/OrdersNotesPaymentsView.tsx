import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRightCircle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardList,
  Edit3,
  FileCheck2,
  FileMinus2,
  FilePlus2,
  FileSpreadsheet,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AppTab,
  BankAccount,
  CreditDebitNote,
  CustomerDueRecord,
  CustomerRecord,
  Godown,
  InventoryItem,
  Invoice,
  PartyPaymentRecord,
  PartySupplierRecord,
  PaymentMethod,
  PurchaseRecord,
  SaleOrder,
  SaleOrderItem,
  ShopSettings,
} from '../types';
import { Language } from '../utils/i18n';
import { formatCurrency, getShopCountryLabels, sanitizeItemWarranty, sanitizePdfText } from '../utils/helpers';
import {
  calculateInvoiceFinancials,
  extractLocalDateString,
  formatLocalDateIso,
} from '../utils/calculations';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  getItemLocationImeis,
  getItemLocationQty,
  getItemStockBreakdown,
  getLocationLabel,
} from '../utils/godowns';
import {
  buildRecordPaymentFields,
  formatBankAccountLabel,
  getActiveBankAccounts,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  isPendingSettlementPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { calculateFifoSaleAllocation } from '../utils/fifoBatches';
import { generateNextSequentialId } from '../utils/dedupe';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { rsAlert, rsConfirm } from './RSDialog';
import { getDeviceId } from '../utils/firebase';

export type OrdersNotesTabId =
  | 'saleorders'
  | 'creditnotes'
  | 'debitnotes'
  | 'paymentin'
  | 'paymentout';

export interface SaleOrderConvertPaymentPayload {
  paymentMethod: PaymentMethod;
  paidAmount: number;
  bankAccountId?: string;
  notes?: string;
}

interface OrdersNotesPaymentsViewProps {
  activeTab: OrdersNotesTabId;
  onNavigateTab: (tab: AppTab) => void;
  saleOrders: SaleOrder[];
  creditDebitNotes: CreditDebitNote[];
  partyPayments: PartyPaymentRecord[];
  inventory: InventoryItem[];
  godowns: Godown[];
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  customerDues: CustomerDueRecord[];
  bankAccounts: BankAccount[];
  settings: ShopSettings;
  language: Language;
  currentUserName?: string;
  canDeleteRecords?: boolean;
  canViewProfitCost?: boolean;
  onSaveSaleOrder: (order: SaleOrder) => Promise<void> | void;
  onDeleteSaleOrder: (orderId: string) => Promise<void> | void;
  onConvertSaleOrderToSale: (
    order: SaleOrder,
    payment: SaleOrderConvertPaymentPayload
  ) => Promise<Invoice | null>;
  onSaveCreditDebitNote: (note: CreditDebitNote) => Promise<void> | void;
  onDeleteCreditDebitNote: (noteId: string) => Promise<void> | void;
  onSavePartyPayment: (payment: PartyPaymentRecord) => Promise<void> | void;
  onDeletePartyPayment: (paymentId: string) => Promise<void> | void;
  onViewInvoice: (invoice: Invoice) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'BenefitPay',
  'Card',
  'Bank Transfer',
  'Online',
];

export const OrdersNotesPaymentsView: React.FC<OrdersNotesPaymentsViewProps> = ({
  activeTab,
  onNavigateTab,
  saleOrders = [],
  creditDebitNotes = [],
  partyPayments = [],
  inventory = [],
  godowns = [],
  invoices = [],
  purchases = [],
  customers = [],
  parties = [],
  customerDues = [],
  bankAccounts = [],
  settings,
  language = 'en',
  currentUserName = 'Admin',
  canDeleteRecords = true,
  onSaveSaleOrder,
  onDeleteSaleOrder,
  onConvertSaleOrderToSale,
  onSaveCreditDebitNote,
  onDeleteCreditDebitNote,
  onSavePartyPayment,
  onDeletePartyPayment,
  onViewInvoice,
}) => {
  const isBn = language === 'bn';
  const currency = settings.currency || 'BHD';
  const activeBanks = useMemo(() => getActiveBankAccounts(bankAccounts), [bankAccounts]);
  const isVatEnabled = Boolean(settings.enableVat);
  const defaultVatRate = typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : 10;
  const defaultVatMode =
    settings.vatPricingMode === 'exclusive' || settings.vatPricingMode === 'inclusive'
      ? settings.vatPricingMode
      : isVatEnabled
      ? 'inclusive'
      : 'none';

  // Common Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<
    'all' | 'pending' | 'confirmed' | 'converted' | 'cancelled'
  >('all');
  const [noteStatusFilter, setNoteStatusFilter] = useState<'all' | 'active' | 'cancelled'>('all');

  // ==================== SALE ORDER MODAL STATE ====================
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [orderDate, setOrderDate] = useState(() => formatLocalDateIso());
  const [orderExpectedDate, setOrderExpectedDate] = useState('');
  const [orderCustomerId, setOrderCustomerId] = useState('');
  const [orderCustomerName, setOrderCustomerName] = useState('');
  const [orderCustomerPhone, setOrderCustomerPhone] = useState('');
  const [orderCustomerAddress, setOrderCustomerAddress] = useState('');
  const [orderStatus, setOrderStatus] = useState<'pending' | 'confirmed'>('pending');
  const [orderDiscount, setOrderDiscount] = useState('0');
  const [orderVatMode, setOrderVatMode] = useState<'inclusive' | 'exclusive' | 'none'>(defaultVatMode);
  const [orderVatRate, setOrderVatRate] = useState(String(defaultVatRate));
  const [orderNotes, setOrderNotes] = useState('');
  const [orderItems, setOrderItems] = useState<SaleOrderItem[]>([]);
  const [orderProductSearch, setOrderProductSearch] = useState('');
  const [customItemName, setCustomItemName] = useState('');
  const [customItemQty, setCustomItemQty] = useState('1');
  const [customItemPrice, setCustomItemPrice] = useState('');

  // Convert Sale Order -> Invoice Modal State
  const [convertOrderTarget, setConvertOrderTarget] = useState<SaleOrder | null>(null);
  const [convertPaymentMode, setConvertPaymentMode] = useState<'paid' | 'partial' | 'due'>('paid');
  const [convertPaymentMethod, setConvertPaymentMethod] = useState<PaymentMethod>('Cash');
  const [convertPaidAmount, setConvertPaidAmount] = useState('');
  const [convertBankAccountId, setConvertBankAccountId] = useState('');
  const [convertNotes, setConvertNotes] = useState('');
  const [isConvertingOrder, setIsConvertingOrder] = useState(false);

  // ==================== CREDIT / DEBIT NOTE MODAL STATE ====================
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [noteDate, setNoteDate] = useState(() => formatLocalDateIso());
  const [notePartyId, setNotePartyId] = useState('');
  const [notePartyName, setNotePartyName] = useState('');
  const [notePartyPhone, setNotePartyPhone] = useState('');
  const [noteRefDocId, setNoteRefDocId] = useState('');
  const [noteReason, setNoteReason] = useState('');
  const [noteTaxableAmount, setNoteTaxableAmount] = useState('');
  const [noteVatRate, setNoteVatRate] = useState(() =>
    isVatEnabled ? String(defaultVatRate) : '0'
  );
  const [noteSettlementMode, setNoteSettlementMode] = useState<'adjust_due' | 'cash' | 'bank'>(
    'adjust_due'
  );
  const [noteBankAccountId, setNoteBankAccountId] = useState('');
  const [noteRemarks, setNoteRemarks] = useState('');

  // ==================== PAYMENT IN / OUT MODAL STATE ====================
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [payDate, setPayDate] = useState(() => formatLocalDateIso());
  const [payPartyId, setPayPartyId] = useState('');
  const [payPartyName, setPayPartyName] = useState('');
  const [payPartyPhone, setPayPartyPhone] = useState('');
  const [payRefType, setPayRefType] = useState<
    'on_account' | 'invoice' | 'purchase' | 'customer_due'
  >('on_account');
  const [payRefId, setPayRefId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Cash');
  const [payBankAccountId, setPayBankAccountId] = useState('');
  const [payRefNo, setPayRefNo] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  // Reset search when switching sub-tabs
  const handleSwitchSubTab = (tab: OrdersNotesTabId) => {
    setSearchQuery('');
    onNavigateTab(tab);
  };

  // ==================== FILTERED DATASETS ====================
  const filteredSaleOrders = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return saleOrders
      .filter((o) => {
        if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
        if (!q) return true;
        return (
          (o.orderNumber || o.id).toLowerCase().includes(q) ||
          (o.customerName || '').toLowerCase().includes(q) ||
          (o.customerPhone || '').toLowerCase().includes(q) ||
          (o.convertedInvoiceId || '').toLowerCase().includes(q) ||
          (o.items || []).some((it) => (it.productName || '').toLowerCase().includes(q))
        );
      })
      .sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
  }, [saleOrders, orderStatusFilter, searchQuery]);

  const currentNoteType: 'credit' | 'debit' = activeTab === 'debitnotes' ? 'debit' : 'credit';

  const filteredNotes = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return creditDebitNotes
      .filter((n) => {
        if (n.noteType !== currentNoteType) return false;
        if (noteStatusFilter !== 'all' && n.status !== noteStatusFilter) return false;
        if (!q) return true;
        return (
          (n.noteNumber || n.id).toLowerCase().includes(q) ||
          (n.partyName || '').toLowerCase().includes(q) ||
          (n.partyPhone || '').toLowerCase().includes(q) ||
          (n.referenceId || n.referenceBillNo || '').toLowerCase().includes(q) ||
          (n.reason || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
  }, [creditDebitNotes, currentNoteType, noteStatusFilter, searchQuery]);

  const currentPayDir: 'in' | 'out' = activeTab === 'paymentout' ? 'out' : 'in';

  const filteredPayments = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return partyPayments
      .filter((p) => {
        if (p.direction !== currentPayDir) return false;
        if (!q) return true;
        return (
          (p.voucherNumber || p.receiptNumber || p.id).toLowerCase().includes(q) ||
          (p.partyName || '').toLowerCase().includes(q) ||
          (p.partyPhone || '').toLowerCase().includes(q) ||
          (p.referenceId || '').toLowerCase().includes(q) ||
          (p.paymentMethod || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
  }, [partyPayments, currentPayDir, searchQuery]);

  // ==================== SALE ORDER CALCULATIONS ====================
  const orderTotals = useMemo(() => {
    const subtotal = +orderItems
      .reduce((s, it) => s + Math.max(0, Number(it.lineTotal) || 0), 0)
      .toFixed(3);
    const discount = Math.min(subtotal, Math.max(0, Number(orderDiscount) || 0));
    const afterDiscount = Math.max(0, +(subtotal - discount).toFixed(3));
    const rate = orderVatMode === 'none' ? 0 : Math.max(0, Number(orderVatRate) || 0);
    let tax = 0;
    let total = afterDiscount;
    if (orderVatMode === 'exclusive' && rate > 0) {
      tax = +(afterDiscount * (rate / 100)).toFixed(3);
      total = +(afterDiscount + tax).toFixed(3);
    } else if (orderVatMode === 'inclusive' && rate > 0) {
      tax = +(afterDiscount - afterDiscount / (1 + rate / 100)).toFixed(3);
      total = afterDiscount;
    }
    return { subtotal, discount, tax, total, rate };
  }, [orderItems, orderDiscount, orderVatMode, orderVatRate]);

  const matchingInventoryForOrder = useMemo(() => {
    const q = orderProductSearch.toLowerCase().trim();
    const list = inventory.filter((it) => {
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.brand || '').toLowerCase().includes(q) ||
        (it.barcode || '').toLowerCase().includes(q) ||
        (it.imeiList || []).some((im) => im.toLowerCase().includes(q))
      );
    });
    return list.slice(0, 12);
  }, [inventory, orderProductSearch]);

  const openNewSaleOrderModal = (existing?: SaleOrder) => {
    if (existing) {
      setEditingOrderId(existing.id);
      setOrderDate(extractLocalDateString(existing.date) || formatLocalDateIso());
      setOrderExpectedDate(existing.expectedDeliveryDate || '');
      setOrderCustomerId(existing.customerId || '');
      setOrderCustomerName(existing.customerName || '');
      setOrderCustomerPhone(existing.customerPhone || '');
      setOrderCustomerAddress(existing.customerAddress || '');
      setOrderStatus(existing.status === 'confirmed' ? 'confirmed' : 'pending');
      setOrderDiscount(String(existing.discount || 0));
      setOrderVatMode(existing.vatPricingMode || defaultVatMode);
      setOrderVatRate(
        String(
          typeof existing.vatRatePercent === 'number'
            ? existing.vatRatePercent
            : defaultVatRate
        )
      );
      setOrderNotes(existing.notes || '');
      setOrderItems(
        (existing.items || []).map((it) => ({
          ...it,
          imeis: it.imeis ? [...it.imeis] : [],
        }))
      );
    } else {
      setEditingOrderId(null);
      setOrderDate(formatLocalDateIso());
      setOrderExpectedDate('');
      setOrderCustomerId('');
      setOrderCustomerName('');
      setOrderCustomerPhone('');
      setOrderCustomerAddress('');
      setOrderStatus('pending');
      setOrderDiscount('0');
      setOrderVatMode(defaultVatMode);
      setOrderVatRate(String(isVatEnabled ? defaultVatRate : 0));
      setOrderNotes('');
      setOrderItems([]);
    }
    setOrderProductSearch('');
    setCustomItemName('');
    setCustomItemQty('1');
    setCustomItemPrice('');
    setIsOrderModalOpen(true);
  };

  const handleAddProductToOrder = (prod: InventoryItem) => {
    const breakdown = getItemStockBreakdown(prod, godowns, false);
    const preferredLoc =
      breakdown.find((b) => b.quantity > 0)?.locationId || MAIN_SHOWROOM_ID;
    const preferredLocName = getLocationLabel(preferredLoc, godowns);
    const fifo = calculateFifoSaleAllocation(prod, 1, prod.sellPrice);

    setOrderItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) =>
          !it.isService &&
          it.productId === prod.id &&
          (it.stockSourceLocation || MAIN_SHOWROOM_ID) === preferredLoc
      );
      if (existingIdx >= 0) {
        return prev.map((it, idx) => {
          if (idx !== existingIdx) return it;
          const nextQty = (Number(it.quantity) || 1) + 1;
          return {
            ...it,
            quantity: nextQty,
            lineTotal: +(nextQty * it.sellPrice).toFixed(3),
          };
        });
      }
      return [
        ...prev,
        {
          productId: prod.id,
          productName: prod.name,
          category: prod.category,
          brand: prod.brand,
          buyPrice: fifo.unitBuyPrice || Number(prod.buyPrice) || 0,
          sellPrice: Number(prod.sellPrice) || 0,
          quantity: 1,
          imeis: [],
          warranty: sanitizeItemWarranty(prod.description),
          lineTotal: +(Number(prod.sellPrice) || 0).toFixed(3),
          isService: false,
          stockSourceLocation: preferredLoc,
          stockSourceName: preferredLocName,
          ...(prod.isConsignment ? { isConsignment: true } : {}),
          ...(prod.consignmentId ? { consignmentId: prod.consignmentId } : {}),
          ...(prod.consignorName ? { consignorName: prod.consignorName } : {}),
        },
      ];
    });
  };

  const handleAddCustomItemToOrder = () => {
    const name = customItemName.trim();
    const qty = Math.max(1, Math.round(Number(customItemQty) || 1));
    const price = Math.max(0, Number(customItemPrice) || 0);
    if (!name) return;
    setOrderItems((prev) => [
      ...prev,
      {
        productId: `custom-so-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        productName: name,
        category: 'Service',
        buyPrice: 0,
        sellPrice: price,
        quantity: qty,
        imeis: [],
        lineTotal: +(qty * price).toFixed(3),
        isService: true,
        stockSourceLocation: MAIN_SHOWROOM_ID,
        stockSourceName: MAIN_SHOWROOM_LABEL,
      },
    ]);
    setCustomItemName('');
    setCustomItemQty('1');
    setCustomItemPrice('');
  };

  const handleSaveOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingOrder) return;
    if (!orderCustomerName.trim()) {
      await rsAlert(
        isBn ? 'কাস্টমারের নাম লিখুন।' : 'Please enter Customer Name.',
        isBn ? 'তথ্য প্রয়োজন' : 'Missing Customer'
      );
      return;
    }
    if (orderItems.length === 0) {
      await rsAlert(
        isBn ? 'কমপক্ষে একটি আইটেম যোগ করুন।' : 'Please add at least one product or service item.',
        isBn ? 'আইটেম খালি' : 'Empty Order'
      );
      return;
    }

    setIsSavingOrder(true);
    try {
      const nowIso = new Date().toISOString();
      const existing = editingOrderId ? saleOrders.find((o) => o.id === editingOrderId) : undefined;
      const generatedId =
        existing?.id ||
        generateNextSequentialId(
          'SO',
          saleOrders.map((o) => o.id)
        );

      const record: SaleOrder = {
        id: generatedId,
        orderNumber: existing?.orderNumber || generatedId,
        date: orderDate || nowIso.slice(0, 10),
        ...(orderExpectedDate ? { expectedDeliveryDate: orderExpectedDate } : {}),
        ...(orderCustomerId ? { customerId: orderCustomerId } : {}),
        customerName: orderCustomerName.trim(),
        customerPhone: orderCustomerPhone.trim(),
        ...(orderCustomerAddress.trim()
          ? { customerAddress: orderCustomerAddress.trim() }
          : {}),
        items: orderItems.map((it) => ({
          ...it,
          lineTotal: +(Math.max(0, it.quantity * it.sellPrice)).toFixed(3),
        })),
        subtotal: orderTotals.subtotal,
        discount: orderTotals.discount,
        tax: orderTotals.tax,
        vatPricingMode: orderVatMode,
        vatRatePercent: orderTotals.rate,
        total: orderTotals.total,
        status: existing?.status === 'converted' ? 'converted' : orderStatus,
        ...(orderNotes.trim() ? { notes: orderNotes.trim() } : {}),
        ...(existing?.convertedInvoiceId ? { convertedInvoiceId: existing.convertedInvoiceId } : {}),
        ...(existing?.convertedAt ? { convertedAt: existing.convertedAt } : {}),
        createdBy: existing?.createdBy || currentUserName,
        deviceId: existing?.deviceId || getDeviceId(),
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await onSaveSaleOrder(record);
      setIsOrderModalOpen(false);
    } finally {
      setIsSavingOrder(false);
    }
  };

  // ==================== CONVERT SALE ORDER TO INVOICE ====================
  const convertStockIssues = useMemo(() => {
    if (!convertOrderTarget) return [];
    const issues: string[] = [];
    const neededByProdLoc = new Map<string, { name: string; locName: string; qty: number; prodId: string; locId: string }>();

    for (const line of convertOrderTarget.items || []) {
      if (line.isService || !line.productId || line.productId.startsWith('custom-')) continue;
      const locId = line.stockSourceLocation || MAIN_SHOWROOM_ID;
      const key = `${line.productId}::${locId}`;
      const prev = neededByProdLoc.get(key) || {
        name: line.productName,
        locName: getLocationLabel(locId, godowns, line.stockSourceName),
        qty: 0,
        prodId: line.productId,
        locId,
      };
      prev.qty += Math.max(0, Number(line.quantity) || 0);
      neededByProdLoc.set(key, prev);
    }

    neededByProdLoc.forEach((entry) => {
      const prod = inventory.find((p) => p.id === entry.prodId);
      if (!prod) {
        issues.push(`${entry.name}: ${isBn ? 'ইনভেন্টরিতে নেই' : 'Product missing in inventory'}`);
        return;
      }
      const avail = getItemLocationQty(prod, entry.locId);
      if (avail < entry.qty) {
        issues.push(
          `${entry.name} (${entry.locName}): ${isBn ? 'প্রয়োজন' : 'Need'} ${entry.qty}, ${isBn ? 'আছে' : 'Available'} ${avail}`
        );
      }
    });
    return issues;
  }, [convertOrderTarget, inventory, godowns, isBn]);

  const openConvertOrderModal = (order: SaleOrder) => {
    if (order.status === 'converted' || order.convertedInvoiceId) {
      const linked = invoices.find((i) => i.id === order.convertedInvoiceId);
      if (linked) onViewInvoice(linked);
      return;
    }
    setConvertOrderTarget(order);
    setConvertPaymentMode('paid');
    setConvertPaymentMethod('Cash');
    setConvertPaidAmount(order.total.toFixed(3));
    const prefBank = resolvePreferredBankForPayment(activeBanks, 'Cash');
    setConvertBankAccountId(prefBank?.id || '');
    setConvertNotes(order.notes || '');
  };

  const handleConfirmConvertOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertOrderTarget || isConvertingOrder) return;
    if (convertStockIssues.length > 0) {
      await rsAlert(
        `${isBn ? 'অর্ডারটি ইনভয়েসে রূপান্তরের আগে পর্যাপ্ত স্টক নিশ্চিত করুন:' : 'Insufficient stock at selected locations:'}\n\n${convertStockIssues.join('\n')}`,
        isBn ? 'স্টক ঘাটতি' : 'Insufficient Stock'
      );
      return;
    }

    const total = Math.max(0, Number(convertOrderTarget.total) || 0);
    const paidAmount =
      convertPaymentMode === 'due'
        ? 0
        : convertPaymentMode === 'paid'
        ? total
        : Math.min(total, Math.max(0, Number(convertPaidAmount) || 0));

    if (
      isBankLinkedPaymentMethod(convertPaymentMethod) &&
      paidAmount > 0 &&
      activeBanks.length > 0 &&
      !convertBankAccountId
    ) {
      await rsAlert(
        isBn ? 'অনুগ্রহ করে ব্যাংক অ্যাকাউন্ট নির্বাচন করুন।' : 'Please select a Bank Account for digital/bank payment.',
        isBn ? 'ব্যাংক নির্বাচন করুন' : 'Select Bank Account'
      );
      return;
    }

    setIsConvertingOrder(true);
    try {
      const createdInv = await onConvertSaleOrderToSale(convertOrderTarget, {
        paymentMethod: convertPaymentMethod,
        paidAmount,
        bankAccountId: isBankLinkedPaymentMethod(convertPaymentMethod)
          ? convertBankAccountId
          : undefined,
        notes: convertNotes.trim() || undefined,
      });
      if (createdInv) {
        setConvertOrderTarget(null);
      }
    } finally {
      setIsConvertingOrder(false);
    }
  };

  // ==================== CREDIT / DEBIT NOTE HANDLERS ====================
  const noteComputedVat = useMemo(() => {
    const taxable = Math.max(0, Number(noteTaxableAmount) || 0);
    const rate = Math.max(0, Number(noteVatRate) || 0);
    const vatAmount = +((taxable * rate) / 100).toFixed(3);
    const totalAmount = +(taxable + vatAmount).toFixed(3);
    return { taxable, rate, vatAmount, totalAmount };
  }, [noteTaxableAmount, noteVatRate]);

  const openNewNoteModal = () => {
    setNoteDate(formatLocalDateIso());
    setNotePartyId('');
    setNotePartyName('');
    setNotePartyPhone('');
    setNoteRefDocId('');
    setNoteReason('');
    setNoteTaxableAmount('');
    setNoteVatRate(isVatEnabled ? String(defaultVatRate) : '0');
    setNoteSettlementMode('adjust_due');
    const prefBank = resolvePreferredBankForPayment(activeBanks, 'Bank Transfer');
    setNoteBankAccountId(prefBank?.id || '');
    setNoteRemarks('');
    setIsNoteModalOpen(true);
  };

  const handleSaveNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingNote) return;
    if (!notePartyName.trim()) {
      await rsAlert(
        isBn ? 'পার্টি / কাস্টমারের নাম লিখুন।' : 'Please enter Party Name.',
        isBn ? 'তথ্য প্রয়োজন' : 'Missing Party'
      );
      return;
    }
    if (noteComputedVat.totalAmount <= 0) {
      await rsAlert(
        isBn ? 'ট্যাক্সযোগ্য পরিমাণ ০-এর বেশি হতে হবে।' : 'Amount must be greater than 0.',
        isBn ? 'অবৈধ পরিমাণ' : 'Invalid Amount'
      );
      return;
    }
    setIsSavingNote(true);
    try {
      const prefix = currentNoteType === 'credit' ? 'CN' : 'DN';
      const existingOfType = creditDebitNotes.filter((n) => n.noteType === currentNoteType);
      const noteId = generateNextSequentialId(
        prefix,
        existingOfType.map((n) => n.id)
      );
      const chosenBank =
        noteSettlementMode === 'bank'
          ? activeBanks.find((b) => b.id === noteBankAccountId) || activeBanks[0]
          : undefined;
      const nowIso = new Date().toISOString();

      const refInvoice =
        currentNoteType === 'credit' && noteRefDocId
          ? invoices.find((i) => i.id === noteRefDocId)
          : undefined;
      const refPurchase =
        currentNoteType === 'debit' && noteRefDocId
          ? purchases.find((p) => p.id === noteRefDocId)
          : undefined;

      const note: CreditDebitNote = {
        id: noteId,
        noteNumber: noteId,
        noteType: currentNoteType,
        date: noteDate || nowIso.slice(0, 10),
        partyType: currentNoteType === 'credit' ? 'customer' : 'supplier',
        ...(notePartyId ? { partyId: notePartyId } : {}),
        partyName: notePartyName.trim(),
        ...(notePartyPhone.trim() ? { partyPhone: notePartyPhone.trim() } : {}),
        referenceType: refInvoice ? 'invoice' : refPurchase ? 'purchase' : 'manual',
        ...(noteRefDocId ? { referenceId: noteRefDocId } : {}),
        ...(refInvoice ? { referenceInvoiceId: refInvoice.id, referenceBillNo: refInvoice.id } : {}),
        ...(refPurchase
          ? {
              referencePurchaseId: refPurchase.id,
              referenceBillNo: refPurchase.supplierInvoiceNo || refPurchase.billNumber || refPurchase.id,
            }
          : {}),
        reason:
          noteReason.trim() ||
          (currentNoteType === 'credit' ? 'Sales Credit Note / Return' : 'Supplier Debit Note / Return'),
        taxableAmount: noteComputedVat.taxable,
        vatRatePercent: noteComputedVat.rate,
        vatAmount: noteComputedVat.vatAmount,
        totalAmount: noteComputedVat.totalAmount,
        settlementMode: noteSettlementMode,
        ...(noteSettlementMode === 'cash' ? { paymentMethod: 'Cash' as PaymentMethod } : {}),
        ...(noteSettlementMode === 'bank'
          ? {
              paymentMethod: 'Bank Transfer' as PaymentMethod,
              bankAccountId: chosenBank?.id,
              bankName: chosenBank ? formatBankAccountLabel(chosenBank) : 'Bank Account',
            }
          : {}),
        status: 'active',
        ...(noteRemarks.trim() ? { notes: noteRemarks.trim() } : {}),
        createdBy: currentUserName,
        deviceId: getDeviceId(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await onSaveCreditDebitNote(note);
      setIsNoteModalOpen(false);
    } finally {
      setIsSavingNote(false);
    }
  };

  // ==================== PAYMENT IN / OUT HANDLERS ====================
  const outstandingInvoicesForIn = useMemo(() => {
    return invoices
      .map((inv) => {
        if (!inv || inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') return null;
        const fin = calculateInvoiceFinancials(inv);
        if (fin.dueAmount <= 0.001) return null;
        return { inv, dueAmount: fin.dueAmount };
      })
      .filter((x): x is { inv: Invoice; dueAmount: number } => Boolean(x));
  }, [invoices]);

  const outstandingManualDuesForIn = useMemo(() => {
    return customerDues.filter(
      (d) => d && d.sourceType === 'manual' && (Number(d.dueAmount) || 0) > 0.001
    );
  }, [customerDues]);

  const outstandingPurchasesForOut = useMemo(() => {
    return purchases.filter((p) => p && (Number(p.dueAmount) || 0) > 0.001);
  }, [purchases]);

  const openNewPaymentModal = () => {
    setPayDate(formatLocalDateIso());
    setPayPartyId('');
    setPayPartyName('');
    setPayPartyPhone('');
    setPayRefType('on_account');
    setPayRefId('');
    setPayAmount('');
    setPayMethod('Cash');
    const prefBank = resolvePreferredBankForPayment(activeBanks, 'Cash');
    setPayBankAccountId(prefBank?.id || '');
    setPayRefNo('');
    setPayNotes('');
    setIsPaymentModalOpen(true);
  };

  const handleSavePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingPayment) return;
    const cleanAmt = +Math.max(0, Number(payAmount) || 0).toFixed(3);
    if (!payPartyName.trim()) {
      await rsAlert(
        isBn ? 'পার্টি / কাস্টমারের নাম লিখুন।' : 'Please enter Party Name.',
        isBn ? 'তথ্য প্রয়োজন' : 'Missing Party'
      );
      return;
    }
    if (cleanAmt <= 0) {
      await rsAlert(
        isBn ? 'সঠিক পরিমাণ লিখুন।' : 'Please enter a valid positive payment amount.',
        isBn ? 'অবৈধ পরিমাণ' : 'Invalid Amount'
      );
      return;
    }
    if (isBankLinkedPaymentMethod(payMethod) && activeBanks.length > 0 && !payBankAccountId) {
      await rsAlert(
        isBn ? 'অনুগ্রহ করে ব্যাংক অ্যাকাউন্ট নির্বাচন করুন।' : 'Please select a Bank Account.',
        isBn ? 'ব্যাংক নির্বাচন' : 'Select Bank'
      );
      return;
    }

    setIsSavingPayment(true);
    try {
      const prefix = currentPayDir === 'in' ? 'PIN' : 'POUT';
      const existingOfDir = partyPayments.filter((p) => p.direction === currentPayDir);
      const voucherId = generateNextSequentialId(
        prefix,
        existingOfDir.map((p) => p.id)
      );
      const nowIso = new Date().toISOString();
      const chosenBank = activeBanks.find((b) => b.id === payBankAccountId);

      const settlementFields: Partial<PartyPaymentRecord> =
        currentPayDir === 'in'
          ? buildRecordPaymentFields({
              paymentMethod: payMethod,
              paidAmount: cleanAmt,
              bankAccounts: activeBanks,
              selectedBankId: payBankAccountId,
              dateIso: payDate || nowIso.slice(0, 10),
            })
          : isBankLinkedPaymentMethod(payMethod)
          ? {
              bankAccountId: chosenBank?.id,
              bankName: chosenBank ? formatBankAccountLabel(chosenBank) : 'Bank Account',
              settlementStatus: 'settled',
              settledDate: payDate || nowIso.slice(0, 10),
              settledBankAccountId: chosenBank?.id,
              settledBankName: chosenBank ? formatBankAccountLabel(chosenBank) : 'Bank Account',
            }
          : {};

      let referenceLabel: string | undefined;
      if (payRefType === 'invoice' && payRefId) {
        referenceLabel = `Invoice ${payRefId}`;
      } else if (payRefType === 'purchase' && payRefId) {
        const p = purchases.find((x) => x.id === payRefId);
        referenceLabel = `Purchase ${p?.supplierInvoiceNo || p?.billNumber || payRefId}`;
      } else if (payRefType === 'customer_due' && payRefId) {
        referenceLabel = `Due ${payRefId}`;
      }

      const record: PartyPaymentRecord = {
        id: voucherId,
        voucherNumber: voucherId,
        receiptNumber: voucherId,
        direction: currentPayDir,
        date: payDate || nowIso.slice(0, 10),
        partyType: currentPayDir === 'in' ? 'customer' : 'supplier',
        ...(payPartyId ? { partyId: payPartyId } : {}),
        partyName: payPartyName.trim(),
        ...(payPartyPhone.trim() ? { partyPhone: payPartyPhone.trim() } : {}),
        referenceType: payRefId ? payRefType : 'on_account',
        ...(payRefId ? { referenceId: payRefId } : {}),
        ...(referenceLabel ? { referenceLabel } : {}),
        appliedToTarget: Boolean(payRefId && payRefType !== 'on_account'),
        amount: cleanAmt,
        paymentMethod: payMethod,
        ...settlementFields,
        ...(payRefNo.trim() ? { referenceNo: payRefNo.trim() } : {}),
        ...(payNotes.trim() ? { notes: payNotes.trim() } : {}),
        createdBy: currentUserName,
        deviceId: getDeviceId(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await onSavePartyPayment(record);
      setIsPaymentModalOpen(false);
    } finally {
      setIsSavingPayment(false);
    }
  };

  // ==================== PDF & EXCEL EXPORTS ====================
  const exportSaleOrderPdf = (order: SaleOrder) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFontSize(16);
    doc.text(sanitizePdfText(settings.shopName || 'Shop'), 14, 16);
    doc.setFontSize(10);
    doc.text(sanitizePdfText(`SALE ORDER / QUOTATION: ${order.orderNumber || order.id}`), 14, 23);
    doc.text(sanitizePdfText(`Date: ${extractLocalDateString(order.date)} | Status: ${order.status.toUpperCase()}`), 14, 29);
    doc.text(
      sanitizePdfText(`Customer: ${order.customerName}${order.customerPhone ? ` (${order.customerPhone})` : ''}`),
      14,
      35
    );
    if (order.convertedInvoiceId) {
      doc.text(sanitizePdfText(`Converted Invoice: ${order.convertedInvoiceId}`), 14, 41);
    }

    autoTable(doc, {
      startY: order.convertedInvoiceId ? 46 : 42,
      head: [['#', 'Item / Description', 'Source', 'Qty', 'Rate', 'Total']],
      body: (order.items || []).map((it, i) => [
        String(i + 1),
        sanitizePdfText(it.productName),
        sanitizePdfText(it.stockSourceName || MAIN_SHOWROOM_LABEL),
        String(it.quantity),
        formatCurrency(it.sellPrice, currency),
        formatCurrency(it.lineTotal, currency),
      ]),
      styles: { fontSize: 9 },
      headStyles: { fillColor: [30, 58, 138] },
    });

    const finalY = ((doc as any).lastAutoTable?.finalY || 90) + 8;
    doc.setFontSize(10);
    doc.text(`Subtotal: ${formatCurrency(order.subtotal, currency)}`, 14, finalY);
    doc.text(`Discount: ${formatCurrency(order.discount, currency)}`, 14, finalY + 6);
    doc.text(`VAT (${order.vatRatePercent || 0}%): ${formatCurrency(order.tax, currency)}`, 14, finalY + 12);
    doc.setFontSize(12);
    doc.text(`Grand Total: ${formatCurrency(order.total, currency)}`, 14, finalY + 19);

    doc.save(`${order.orderNumber || order.id}.pdf`);
  };

  const exportVoucherPdf = (title: string, lines: Array<[string, string]>, filename: string) => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    doc.setFontSize(16);
    doc.text(sanitizePdfText(settings.shopName || 'Shop'), 14, 16);
    doc.setFontSize(12);
    doc.text(sanitizePdfText(title), 14, 24);
    autoTable(doc, {
      startY: 30,
      head: [['Field', 'Details']],
      body: lines.map(([k, v]) => [sanitizePdfText(k), sanitizePdfText(v)]),
      styles: { fontSize: 10 },
      headStyles: { fillColor: [15, 23, 42] },
    });
    doc.save(filename);
  };

  const handleExportCurrentExcel = () => {
    const shopLabel = settings.shopName || 'Quick Bill POS';
    if (activeTab === 'saleorders') {
      exportWorkbookToExcel({
        filename: `Sale_Orders_${formatLocalDateIso()}.xlsx`,
        sheets: [
          {
            name: 'Sale Orders',
            title: `${shopLabel} - Sale Orders`,
            headers: [
              'Order No',
              'Date',
              'Expected Delivery',
              'Customer',
              'Phone',
              'Items',
              'Subtotal',
              'Discount',
              'VAT',
              'Total',
              'Status',
              'Converted Invoice',
            ],
            rows: filteredSaleOrders.map((o) => [
              o.orderNumber || o.id,
              extractLocalDateString(o.date),
              o.expectedDeliveryDate || '',
              o.customerName,
              o.customerPhone,
              (o.items || []).map((i) => `${i.quantity}x ${i.productName}`).join('; '),
              o.subtotal,
              o.discount,
              o.tax,
              o.total,
              o.status,
              o.convertedInvoiceId || '',
            ]),
          },
        ],
      });
    } else if (activeTab === 'creditnotes' || activeTab === 'debitnotes') {
      const label = currentNoteType === 'credit' ? 'Credit Notes' : 'Debit Notes';
      exportWorkbookToExcel({
        filename: `${label.replace(/\s+/g, '_')}_${formatLocalDateIso()}.xlsx`,
        sheets: [
          {
            name: label,
            title: `${shopLabel} - ${label}`,
            headers: [
              'Note No',
              'Type',
              'Date',
              'Party',
              'Phone',
              'Reference',
              'Reason',
              'Taxable Amount',
              'VAT %',
              'VAT Amount',
              'Total Amount',
              'Settlement',
              'Status',
            ],
            rows: filteredNotes.map((n) => [
              n.noteNumber || n.id,
              n.noteType.toUpperCase(),
              extractLocalDateString(n.date),
              n.partyName,
              n.partyPhone || '',
              n.referenceBillNo || n.referenceId || '',
              n.reason,
              n.taxableAmount,
              n.vatRatePercent,
              n.vatAmount,
              n.totalAmount,
              n.settlementMode,
              n.status,
            ]),
          },
        ],
      });
    } else {
      const label = currentPayDir === 'in' ? 'Payment In' : 'Payment Out';
      exportWorkbookToExcel({
        filename: `${label.replace(/\s+/g, '_')}_${formatLocalDateIso()}.xlsx`,
        sheets: [
          {
            name: label,
            title: `${shopLabel} - ${label}`,
            headers: [
              'Voucher No',
              'Direction',
              'Date',
              'Party',
              'Phone',
              'Reference',
              'Amount',
              'Method',
              'Bank',
              'Settlement',
              'Notes',
            ],
            rows: filteredPayments.map((p) => [
              p.voucherNumber || p.receiptNumber || p.id,
              p.direction === 'in' ? 'Payment In' : 'Payment Out',
              extractLocalDateString(p.date),
              p.partyName,
              p.partyPhone || '',
              p.referenceLabel || p.referenceId || 'On Account',
              p.amount,
              p.paymentMethod,
              p.settledBankName || p.bankName || '',
              p.settlementStatus || 'settled',
              p.notes || '',
            ]),
          },
        ],
      });
    }
  };

  const SUB_TABS: Array<{
    id: OrdersNotesTabId;
    en: string;
    bn: string;
    icon: React.ReactNode;
    accent: string;
  }> = [
    {
      id: 'saleorders',
      en: 'Sale Order',
      bn: 'সেল অর্ডার',
      icon: <ClipboardList className="w-4 h-4" />,
      accent: 'from-blue-600 to-indigo-600',
    },
    {
      id: 'creditnotes',
      en: 'Credit Note',
      bn: 'ক্রেডিট নোট',
      icon: <FileMinus2 className="w-4 h-4" />,
      accent: 'from-amber-600 to-orange-600',
    },
    {
      id: 'debitnotes',
      en: 'Debit Note',
      bn: 'ডেবিট নোট',
      icon: <FilePlus2 className="w-4 h-4" />,
      accent: 'from-purple-600 to-fuchsia-600',
    },
    {
      id: 'paymentin',
      en: 'Payment In',
      bn: 'পেমেন্ট ইন (রসিদ)',
      icon: <ArrowDownLeft className="w-4 h-4" />,
      accent: 'from-emerald-600 to-teal-600',
    },
    {
      id: 'paymentout',
      en: 'Payment Out',
      bn: 'পেমেন্ট আউট (পরিশোধ)',
      icon: <ArrowUpRight className="w-4 h-4" />,
      accent: 'from-rose-600 to-red-600',
    },
  ];

  // KPI Summaries
  const orderKpis = useMemo(() => {
    const active = saleOrders.filter((o) => o.status === 'pending' || o.status === 'confirmed');
    const converted = saleOrders.filter((o) => o.status === 'converted');
    return {
      activeCount: active.length,
      activeValue: active.reduce((s, o) => s + (Number(o.total) || 0), 0),
      convertedCount: converted.length,
      convertedValue: converted.reduce((s, o) => s + (Number(o.total) || 0), 0),
      cancelledCount: saleOrders.filter((o) => o.status === 'cancelled').length,
    };
  }, [saleOrders]);

  const noteKpis = useMemo(() => {
    const active = filteredNotes.filter((n) => n.status !== 'cancelled');
    return {
      count: active.length,
      taxable: active.reduce((s, n) => s + (Number(n.taxableAmount) || 0), 0),
      vat: active.reduce((s, n) => s + (Number(n.vatAmount) || 0), 0),
      total: active.reduce((s, n) => s + (Number(n.totalAmount) || 0), 0),
    };
  }, [filteredNotes]);

  const payKpis = useMemo(() => {
    let cash = 0;
    let bank = 0;
    let pending = 0;
    for (const p of filteredPayments) {
      const amt = Number(p.amount) || 0;
      if (isBankLinkedPaymentMethod(p.paymentMethod)) {
        if (p.settlementStatus === 'pending') pending += amt;
        else bank += amt;
      } else {
        cash += amt;
      }
    }
    return {
      count: filteredPayments.length,
      total: cash + bank + pending,
      cash,
      bank,
      pending,
    };
  }, [filteredPayments]);

  const selectedPayPreferredBank = useMemo(
    () => resolvePreferredBankForPayment(activeBanks, payMethod, payBankAccountId),
    [activeBanks, payMethod, payBankAccountId]
  );

  const selectedConvertPreferredBank = useMemo(
    () => resolvePreferredBankForPayment(activeBanks, convertPaymentMethod, convertBankAccountId),
    [activeBanks, convertPaymentMethod, convertBankAccountId]
  );

  return (
    <div className="space-y-5">
      {/* Top Header & Sub-Navigation Switcher */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
              <FileCheck2 className="w-6 h-6 text-indigo-600 shrink-0" />
              <span>
                {isBn
                  ? 'অর্ডার, ক্রেডিট/ডেবিট নোট ও পেমেন্ট ভাউচার'
                  : 'Sale Orders, Credit/Debit Notes & Party Payments'}
              </span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
              {isBn
                ? 'সেল অর্ডার তৈরি করে এক ক্লিকে ইনভয়েসে রূপান্তর করুন, এবং ক্রেডিট/ডেবিট নোট ও পেমেন্ট ইন/আউট রিয়েল-টাইম ভ্যাট ও ক্যাশ-ব্যাংক লেজারে যুক্ত রাখুন।'
                : `Manage Sale Orders (with 1-click Convert to Sale Invoice), ${getShopCountryLabels(settings).isBD ? 'BD NBR (Mushak)' : 'Bahrain'} VAT Credit/Debit Notes, and Payment In / Out vouchers synced live across Invoices, Stock, VAT Audit & Cash/Bank.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCurrentExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              <span>{isBn ? 'এক্সেল এক্সপোর্ট' : 'Export Excel'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeTab === 'saleorders') openNewSaleOrderModal();
                else if (activeTab === 'creditnotes' || activeTab === 'debitnotes')
                  openNewNoteModal();
                else openNewPaymentModal();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-black shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>
                {activeTab === 'saleorders'
                  ? isBn
                    ? 'নতুন সেল অর্ডার'
                    : 'New Sale Order'
                  : activeTab === 'creditnotes'
                  ? isBn
                    ? 'নতুন ক্রেডিট নোট'
                    : 'New Credit Note'
                  : activeTab === 'debitnotes'
                  ? isBn
                    ? 'নতুন ডেবিট নোট'
                    : 'New Debit Note'
                  : activeTab === 'paymentin'
                  ? isBn
                    ? 'নতুন পেমেন্ট ইন'
                    : 'New Payment In'
                  : isBn
                  ? 'নতুন পেমেন্ট আউট'
                  : 'New Payment Out'}
              </span>
            </button>
          </div>
        </div>

        {/* 5 Module Tabs */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
          {SUB_TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSwitchSubTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                  active
                    ? `bg-gradient-to-r ${t.accent} text-white border-transparent shadow-sm`
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                {t.icon}
                <span>{isBn ? t.bn : t.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== KPI SUMMARY CARDS ==================== */}
      {activeTab === 'saleorders' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'পেন্ডিং / কনফার্মড অর্ডার' : 'Open Sale Orders'}
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-black text-indigo-700 tabular-nums">
                {orderKpis.activeCount}
              </span>
              <span className="text-sm font-black text-slate-800 tabular-nums">
                {formatCurrency(orderKpis.activeValue, currency)}
              </span>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              {isBn ? 'ইনভয়েসে রূপান্তরিত (Converted)' : 'Converted to Sales'}
            </div>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl font-black text-emerald-700 tabular-nums">
                {orderKpis.convertedCount}
              </span>
              <span className="text-sm font-black text-emerald-800 tabular-nums">
                {formatCurrency(orderKpis.convertedValue, currency)}
              </span>
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'বাতিল অর্ডার' : 'Cancelled Orders'}
            </div>
            <div className="mt-1 text-2xl font-black text-slate-600 tabular-nums">
              {orderKpis.cancelledCount}
            </div>
          </div>
        </div>
      )}

      {(activeTab === 'creditnotes' || activeTab === 'debitnotes') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'মোট সক্রিয় নোট' : 'Active Notes'}
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 tabular-nums">{noteKpis.count}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'ট্যাক্সযোগ্য মূল্য' : 'Taxable Base'}
            </div>
            <div className="mt-1 text-xl font-black text-slate-900 tabular-nums">
              {formatCurrency(noteKpis.taxable, currency)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
              {currentNoteType === 'credit'
                ? isBn
                  ? 'আউটপুট ভ্যাট সমন্বয় (-)'
                  : 'Output VAT Reduced'
                : isBn
                ? 'ইনপুট ভ্যাট সমন্বয় (-)'
                : 'Input VAT Reduced'}
            </div>
            <div className="mt-1 text-xl font-black text-amber-700 tabular-nums">
              {formatCurrency(noteKpis.vat, currency)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'মোট পরিমাণ' : 'Gross Total'}
            </div>
            <div className="mt-1 text-xl font-black text-indigo-700 tabular-nums">
              {formatCurrency(noteKpis.total, currency)}
            </div>
          </div>
        </div>
      )}

      {(activeTab === 'paymentin' || activeTab === 'paymentout') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'মোট ভাউচার' : 'Total Vouchers'}
            </div>
            <div className="mt-1 text-2xl font-black text-slate-900 tabular-nums">{payKpis.count}</div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {currentPayDir === 'in'
                ? isBn
                  ? 'মোট প্রাপ্তি (Payment In)'
                  : 'Total Received'
                : isBn
                ? 'মোট পরিশোধ (Payment Out)'
                : 'Total Paid Out'}
            </div>
            <div
              className={`mt-1 text-xl font-black tabular-nums ${
                currentPayDir === 'in' ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {formatCurrency(payKpis.total, currency)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'ক্যাশ / নগদ' : 'Cash Drawer'}
            </div>
            <div className="mt-1 text-xl font-black text-slate-800 tabular-nums">
              {formatCurrency(payKpis.cash, currency)}
            </div>
          </div>
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {isBn ? 'ব্যাংক ও পেন্ডিং কার্ড' : 'Bank & BenefitPay'}
            </div>
            <div className="mt-1 text-xl font-black text-blue-700 tabular-nums">
              {formatCurrency(payKpis.bank, currency)}
              {payKpis.pending > 0 && (
                <span className="block text-[11px] font-bold text-amber-600">
                  +{formatCurrency(payKpis.pending, currency)} {isBn ? 'পেন্ডিং' : 'Pending'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SEARCH & FILTER BAR ==================== */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isBn
                ? 'ভাউচার নং, কাস্টমার / পার্টি, ফোন বা রেফারেন্স দিয়ে খুঁজুন...'
                : 'Search by voucher #, customer/supplier, phone, reference, or item...'
            }
            className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {activeTab === 'saleorders' && (
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'pending', 'confirmed', 'converted', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setOrderStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize cursor-pointer border ${
                  orderStatusFilter === st
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        )}

        {(activeTab === 'creditnotes' || activeTab === 'debitnotes') && (
          <div className="flex gap-1.5">
            {(['all', 'active', 'cancelled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setNoteStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize cursor-pointer border ${
                  noteStatusFilter === st
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ==================== TAB 1: SALE ORDERS TABLE ==================== */}
      {activeTab === 'saleorders' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {filteredSaleOrders.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <ClipboardList className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-bold text-slate-700">
                {isBn ? 'কোনো সেল অর্ডার পাওয়া যায়নি' : 'No Sale Orders Found'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {isBn
                  ? '"নতুন সেল অর্ডার" বাটনে ক্লিক করে অর্ডার তৈরি করুন এবং পরে এক ক্লিকে ইনভয়েসে রূপান্তর করুন।'
                  : 'Create a Sale Order first, then click "Convert to Sale" when ready to deduct stock and generate an official Invoice.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">{isBn ? 'অর্ডার ও তারিখ' : 'Order & Date'}</th>
                    <th className="py-3 px-4">{isBn ? 'কাস্টমার' : 'Customer'}</th>
                    <th className="py-3 px-4">{isBn ? 'আইটেমসমূহ' : 'Items'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'মোট বিল' : 'Total'}</th>
                    <th className="py-3 px-4 text-center">{isBn ? 'স্ট্যাটাস' : 'Status'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredSaleOrders.map((order) => {
                    const isConverted = order.status === 'converted' || Boolean(order.convertedInvoiceId);
                    const isCancelled = order.status === 'cancelled';
                    const linkedInv = order.convertedInvoiceId
                      ? invoices.find((inv) => inv.id === order.convertedInvoiceId)
                      : undefined;

                    return (
                      <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 align-top">
                          <div className="font-black text-slate-900 font-mono">
                            {order.orderNumber || order.id}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {extractLocalDateString(order.date)}
                          </div>
                          {order.expectedDeliveryDate && (
                            <div className="text-[10px] text-indigo-600 font-semibold">
                              {isBn ? 'ডেলিভারি:' : 'Due:'} {order.expectedDeliveryDate}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top">
                          <div className="font-bold text-slate-900">{order.customerName}</div>
                          {order.customerPhone && (
                            <div className="text-[11px] text-slate-500">{order.customerPhone}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top max-w-xs">
                          <div className="space-y-0.5">
                            {(order.items || []).slice(0, 3).map((it, idx) => (
                              <div key={idx} className="text-slate-700 truncate">
                                <span className="font-bold">{it.quantity}x</span> {it.productName}
                                <span className="text-[10px] text-slate-400 ml-1">
                                  ({it.stockSourceName || MAIN_SHOWROOM_LABEL})
                                </span>
                              </div>
                            ))}
                            {(order.items || []).length > 3 && (
                              <div className="text-[10px] text-blue-600 font-bold">
                                +{order.items.length - 3} more
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-top text-right tabular-nums">
                          <div className="font-black text-slate-900">
                            {formatCurrency(order.total, currency)}
                          </div>
                          {order.tax > 0 && (
                            <div className="text-[10px] text-slate-400">
                              VAT: {formatCurrency(order.tax, currency)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-center">
                          {isConverted ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (linkedInv) onViewInvoice(linkedInv);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-black cursor-pointer hover:bg-emerald-200"
                              title={isBn ? 'ইনভয়েস দেখুন' : 'Open Linked Invoice'}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{order.convertedInvoiceId || 'CONVERTED'}</span>
                            </button>
                          ) : (
                            <span
                              className={`inline-flex px-2.5 py-1 rounded-full text-[11px] font-black uppercase ${
                                isCancelled
                                  ? 'bg-rose-100 text-rose-700'
                                  : order.status === 'confirmed'
                                  ? 'bg-blue-100 text-blue-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {order.status}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 align-top text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {!isConverted && !isCancelled && (
                              <button
                                type="button"
                                onClick={() => openConvertOrderModal(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shadow-xs cursor-pointer"
                              >
                                <ArrowRightCircle className="w-3.5 h-3.5" />
                                <span>{isBn ? 'ইনভয়েসে রূপান্তর' : 'Convert to Sale'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => exportSaleOrderPdf(order)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              title="PDF"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {!isConverted && (
                              <button
                                type="button"
                                onClick={() => openNewSaleOrderModal(order)}
                                className="p-1.5 rounded-lg border border-slate-200 text-blue-600 hover:bg-blue-50 cursor-pointer"
                                title="Edit"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!isConverted && !isCancelled && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await rsConfirm(
                                    isBn
                                      ? `অর্ডার ${order.orderNumber || order.id} বাতিল করবেন?`
                                      : `Mark Sale Order ${order.orderNumber || order.id} as cancelled?`,
                                    isBn ? 'অর্ডার বাতিল' : 'Cancel Order'
                                  );
                                  if (ok) {
                                    await onSaveSaleOrder({
                                      ...order,
                                      status: 'cancelled',
                                      updatedAt: new Date().toISOString(),
                                    });
                                  }
                                }}
                                className="p-1.5 rounded-lg border border-slate-200 text-amber-600 hover:bg-amber-50 cursor-pointer"
                                title={isBn ? 'বাতিল করুন' : 'Cancel Order'}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteRecords && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await rsConfirm(
                                    isBn
                                      ? `অর্ডার ${order.orderNumber || order.id} স্থায়ীভাবে ডিলিট করবেন?`
                                      : `Delete Sale Order ${order.orderNumber || order.id}?`,
                                    isBn ? 'ডিলিট নিশ্চিত করুন' : 'Confirm Delete'
                                  );
                                  if (ok) await onDeleteSaleOrder(order.id);
                                }}
                                className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title="Delete"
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
          )}
        </div>
      )}

      {/* ==================== TAB 2 & 3: CREDIT & DEBIT NOTES TABLE ==================== */}
      {(activeTab === 'creditnotes' || activeTab === 'debitnotes') && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {filteredNotes.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              {currentNoteType === 'credit' ? (
                <FileMinus2 className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              ) : (
                <FilePlus2 className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              )}
              <p className="text-sm font-bold text-slate-700">
                {currentNoteType === 'credit'
                  ? isBn
                    ? 'কোনো ক্রেডিট নোট নেই'
                    : 'No Credit Notes Recorded'
                  : isBn
                  ? 'কোনো ডেবিট নোট নেই'
                  : 'No Debit Notes Recorded'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {isBn
                  ? `নোট তৈরি করলে এটি ${getShopCountryLabels(settings).isBD ? 'BD ভ্যাট ও অডিট' : 'Bahrain VAT & Audit'}, পার্টি লেজার ও ক্যাশ/ব্যাংক হিসেবে স্বয়ংক্রিয়ভাবে যুক্ত হবে।`
                  : `Active Credit & Debit Notes automatically reflect in ${getShopCountryLabels(settings).isBD ? 'BD NBR (Mushak)' : 'Bahrain VAT & NBR Audit'}, Party Ledgers, P&L, and Cash & Bank.`}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">{isBn ? 'নোট নং ও তারিখ' : 'Note # & Date'}</th>
                    <th className="py-3 px-4">{isBn ? 'পার্টি ও রেফারেন্স' : 'Party & Ref'}</th>
                    <th className="py-3 px-4">{isBn ? 'কারণ ও সমন্বয়' : 'Reason & Settlement'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'ট্যাক্সযোগ্য / ভ্যাট' : 'Taxable / VAT'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'মোট' : 'Total'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredNotes.map((note) => (
                    <tr key={note.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-black text-slate-900 font-mono">
                          {note.noteNumber || note.id}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {extractLocalDateString(note.date)}
                        </div>
                        <span
                          className={`mt-1 inline-flex px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                            note.status === 'cancelled'
                              ? 'bg-slate-200 text-slate-600'
                              : note.noteType === 'credit'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-purple-100 text-purple-800'
                          }`}
                        >
                          {note.status === 'cancelled'
                            ? 'CANCELLED'
                            : note.noteType === 'credit'
                            ? 'CREDIT NOTE'
                            : 'DEBIT NOTE'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{note.partyName}</div>
                        {note.partyPhone && (
                          <div className="text-[11px] text-slate-500">{note.partyPhone}</div>
                        )}
                        {(note.referenceBillNo || note.referenceId) && (
                          <div className="text-[10px] text-indigo-600 font-bold">
                            Ref: {note.referenceBillNo || note.referenceId}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{note.reason}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {note.settlementMode === 'adjust_due'
                            ? isBn
                              ? 'বাকি হিসাব সমন্বয় (Ledger Adjust)'
                              : 'Adjust Party Ledger / Due'
                            : note.settlementMode === 'bank'
                            ? `Bank: ${note.bankName || 'Bank Account'}`
                            : isBn
                            ? 'ক্যাশ ড্রয়ার'
                            : 'Cash Drawer'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        <div className="font-semibold text-slate-700">
                          {formatCurrency(note.taxableAmount, currency)}
                        </div>
                        <div className="text-[11px] text-amber-700 font-bold">
                          VAT ({note.vatRatePercent}%): {formatCurrency(note.vatAmount, currency)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-black text-slate-900 tabular-nums">
                        {formatCurrency(note.totalAmount, currency)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              exportVoucherPdf(
                                `${note.noteType === 'credit' ? 'CREDIT NOTE' : 'DEBIT NOTE'} — ${
                                  note.noteNumber || note.id
                                }`,
                                [
                                  ['Date', extractLocalDateString(note.date)],
                                  ['Party', `${note.partyName} ${note.partyPhone || ''}`.trim()],
                                  ['Reference', note.referenceBillNo || note.referenceId || 'Manual'],
                                  ['Reason', note.reason],
                                  ['Taxable Base', formatCurrency(note.taxableAmount, currency)],
                                  [
                                    `VAT (${note.vatRatePercent}%)`,
                                    formatCurrency(note.vatAmount, currency),
                                  ],
                                  ['Total Amount', formatCurrency(note.totalAmount, currency)],
                                  ['Settlement', note.settlementMode],
                                ],
                                `${note.noteNumber || note.id}.pdf`
                              )
                            }
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="PDF"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await onSaveCreditDebitNote({
                                ...note,
                                status: note.status === 'cancelled' ? 'active' : 'cancelled',
                                updatedAt: new Date().toISOString(),
                              });
                            }}
                            className="px-2 py-1 rounded-lg border border-slate-200 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            {note.status === 'cancelled'
                              ? isBn
                                ? 'সক্রিয় করুন'
                                : 'Activate'
                              : isBn
                              ? 'বাতিল'
                              : 'Cancel'}
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await rsConfirm(
                                  isBn
                                    ? `${note.noteNumber || note.id} ডিলিট করবেন?`
                                    : `Delete ${note.noteNumber || note.id}?`,
                                  isBn ? 'ডিলিট নিশ্চিত করুন' : 'Confirm Delete'
                                );
                                if (ok) await onDeleteCreditDebitNote(note.id);
                              }}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete"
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

      {/* ==================== TAB 4 & 5: PAYMENT IN & PAYMENT OUT TABLE ==================== */}
      {(activeTab === 'paymentin' || activeTab === 'paymentout') && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {filteredPayments.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              {currentPayDir === 'in' ? (
                <ArrowDownLeft className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              ) : (
                <ArrowUpRight className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              )}
              <p className="text-sm font-bold text-slate-700">
                {currentPayDir === 'in'
                  ? isBn
                    ? 'কোনো পেমেন্ট ইন রসিদ নেই'
                    : 'No Payment In Vouchers'
                  : isBn
                  ? 'কোনো পেমেন্ট আউট ভাউচার নেই'
                  : 'No Payment Out Vouchers'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {isBn
                  ? 'ইনভয়েস/বাকি অথবা পার্টি অ্যাকাউন্টের বিপরীতে পেমেন্ট রসিদ যোগ করুন — ক্যাশ ও ব্যাংক, ডে-বুক এবং পার্টি লেজারে সাথে সাথে আপডেট হবে।'
                  : 'Record Payment In from customers or Payment Out to suppliers — balances update across Due Invoices/Purchases, Cash & Bank, Day Book, and Party Ledger.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">{isBn ? 'ভাউচার ও তারিখ' : 'Voucher & Date'}</th>
                    <th className="py-3 px-4">{isBn ? 'পার্টি' : 'Party'}</th>
                    <th className="py-3 px-4">{isBn ? 'লিঙ্ক / রেফারেন্স' : 'Linked Reference'}</th>
                    <th className="py-3 px-4">{isBn ? 'পদ্ধতি ও ব্যাংক' : 'Method & Channel'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPayments.map((pp) => (
                    <tr key={pp.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-black text-slate-900 font-mono">
                          {pp.voucherNumber || pp.receiptNumber || pp.id}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {extractLocalDateString(pp.date)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900">{pp.partyName}</div>
                        {pp.partyPhone && (
                          <div className="text-[11px] text-slate-500">{pp.partyPhone}</div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">
                          {pp.referenceLabel || pp.referenceId || (isBn ? 'অন অ্যাকাউন্ট' : 'On Account')}
                        </div>
                        {pp.notes && <div className="text-[11px] text-slate-500">{pp.notes}</div>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-800">{pp.paymentMethod}</div>
                        {(pp.settledBankName || pp.bankName) && (
                          <div className="text-[11px] text-blue-700 font-semibold">
                            {pp.settledBankName || pp.bankName}
                          </div>
                        )}
                        {pp.settlementStatus === 'pending' && (
                          <span className="inline-flex mt-0.5 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                            {isBn ? 'সেটেলমেন্ট পেন্ডিং' : 'PENDING SETTLEMENT'}
                          </span>
                        )}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-black tabular-nums ${
                          pp.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {formatCurrency(pp.amount, currency)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              exportVoucherPdf(
                                `${pp.direction === 'in' ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER'} — ${
                                  pp.voucherNumber || pp.receiptNumber || pp.id
                                }`,
                                [
                                  ['Date', extractLocalDateString(pp.date)],
                                  ['Party', `${pp.partyName} ${pp.partyPhone || ''}`.trim()],
                                  [
                                    'Reference',
                                    pp.referenceLabel || pp.referenceId || 'On Account',
                                  ],
                                  ['Method', pp.paymentMethod],
                                  ['Bank', pp.settledBankName || pp.bankName || 'Cash Drawer'],
                                  ['Amount', formatCurrency(pp.amount, currency)],
                                  ['Notes', pp.notes || '-'],
                                ],
                                `${pp.voucherNumber || pp.id}.pdf`
                              )
                            }
                            className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                            title="PDF"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await rsConfirm(
                                  isBn
                                    ? `ভাউচার ${pp.voucherNumber || pp.id} ডিলিট করবেন? লিঙ্ক করা বিল বাকি পুনরায় রিভার্স হবে।`
                                    : `Delete voucher ${pp.voucherNumber || pp.id}? Linked due payments will be reversed automatically.`,
                                  isBn ? 'ডিলিট নিশ্চিত করুন' : 'Confirm Delete'
                                );
                                if (ok) await onDeletePartyPayment(pp.id);
                              }}
                              className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete"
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

      {/* ==================== MODAL 1: CREATE / EDIT SALE ORDER ==================== */}
      {isOrderModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-5 h-5 text-blue-300" />
                <h2 className="font-black text-base">
                  {editingOrderId
                    ? isBn
                      ? `সেল অর্ডার এডিট (${editingOrderId})`
                      : `Edit Sale Order (${editingOrderId})`
                    : isBn
                    ? 'নতুন সেল অর্ডার তৈরি করুন'
                    : 'Create New Sale Order'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsOrderModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveOrderSubmit} className="p-5 overflow-y-auto space-y-4">
              {/* Customer & Order Meta */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'কাস্টমার নির্বাচন করুন (ঐচ্ছিক)' : 'Select Saved Customer'}
                  </label>
                  <select
                    value={orderCustomerId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setOrderCustomerId(id);
                      const c = customers.find((x) => x.id === id);
                      if (c) {
                        setOrderCustomerName(c.name);
                        setOrderCustomerPhone(c.phone || '');
                        setOrderCustomerAddress(c.address || '');
                      }
                    }}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">{isBn ? '-- নতুন / ম্যানুয়াল কাস্টমার --' : '-- Walk-in / Custom Customer --'}</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.phone ? `(${c.phone})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'কাস্টমারের নাম *' : 'Customer Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={orderCustomerName}
                    onChange={(e) => setOrderCustomerName(e.target.value)}
                    placeholder="Customer Name"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'মোবাইল নম্বর' : 'Phone Number'}
                  </label>
                  <input
                    type="text"
                    value={orderCustomerPhone}
                    onChange={(e) => setOrderCustomerPhone(e.target.value)}
                    placeholder="+973..."
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'অর্ডার তারিখ' : 'Order Date'}
                  </label>
                  <input
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ডেলিভারি তারিখ' : 'Expected Delivery'}
                  </label>
                  <input
                    type="date"
                    value={orderExpectedDate}
                    onChange={(e) => setOrderExpectedDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'স্ট্যাটাস' : 'Order Status'}
                  </label>
                  <select
                    value={orderStatus}
                    onChange={(e) => setOrderStatus(e.target.value as 'pending' | 'confirmed')}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="pending">{isBn ? 'পেন্ডিং (Pending)' : 'Pending'}</option>
                    <option value="confirmed">{isBn ? 'কনফার্মড (Confirmed)' : 'Confirmed'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ঠিকানা' : 'Address'}
                  </label>
                  <input
                    type="text"
                    value={orderCustomerAddress}
                    onChange={(e) => setOrderCustomerAddress(e.target.value)}
                    placeholder="Bahrain"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              {/* Inventory Picker + Custom Line */}
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 space-y-2.5">
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={orderProductSearch}
                      onChange={(e) => setOrderProductSearch(e.target.value)}
                      placeholder={
                        isBn
                          ? 'ইনভেন্টরি প্রোডাক্ট খুঁজুন (নাম, ব্র্যান্ড, বারকোড, IMEI)...'
                          : 'Search inventory product to add (Name, Brand, Barcode, IMEI)...'
                      }
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                </div>

                {orderProductSearch.trim() && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                    {matchingInventoryForOrder.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddProductToOrder(p)}
                        className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 hover:border-blue-400 text-left text-xs cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-bold text-slate-900 truncate">{p.name}</div>
                          <div className="text-[10px] text-slate-500">
                            {isBn ? 'মোট স্টক:' : 'Stock:'} {p.stockQuantity} |{' '}
                            {formatCurrency(p.sellPrice, currency)}
                          </div>
                        </div>
                        <span className="px-2 py-1 rounded-md bg-blue-50 text-blue-700 font-black text-[10px] shrink-0">
                          + Add
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Quick Custom Item */}
                <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center pt-2 border-t border-slate-200">
                  <input
                    type="text"
                    value={customItemName}
                    onChange={(e) => setCustomItemName(e.target.value)}
                    placeholder={isBn ? 'কাস্টম আইটেম / সার্ভিস...' : 'Custom item / service description...'}
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                  <input
                    type="number"
                    min="1"
                    value={customItemQty}
                    onChange={(e) => setCustomItemQty(e.target.value)}
                    placeholder="Qty"
                    className="w-16 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={customItemPrice}
                    onChange={(e) => setCustomItemPrice(e.target.value)}
                    placeholder="Price"
                    className="w-24 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomItemToOrder}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    + {isBn ? 'কাস্টম যোগ' : 'Add Custom'}
                  </button>
                </div>
              </div>

              {/* Order Line Items Table */}
              {orderItems.length > 0 && (
                <div className="border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-3">{isBn ? 'আইটেম' : 'Item'}</th>
                        <th className="py-2 px-3">{isBn ? 'লোকেশন (Main/Godown)' : 'Stock Source'}</th>
                        <th className="py-2 px-3 w-20">{isBn ? 'পরিমাণ' : 'Qty'}</th>
                        <th className="py-2 px-3 w-28">{isBn ? 'বিক্রয় দর' : 'Unit Price'}</th>
                        <th className="py-2 px-3 text-right">{isBn ? 'মোট' : 'Line Total'}</th>
                        <th className="py-2 px-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {orderItems.map((it, idx) => {
                        const prod = inventory.find((p) => p.id === it.productId);
                        const breakdown = prod
                          ? getItemStockBreakdown(prod, godowns, false)
                          : [
                              {
                                locationId: MAIN_SHOWROOM_ID,
                                locationName: MAIN_SHOWROOM_LABEL,
                                quantity: 0,
                                imeis: [],
                              },
                            ];
                        const locImeis = prod
                          ? getItemLocationImeis(prod, it.stockSourceLocation || MAIN_SHOWROOM_ID)
                          : [];

                        return (
                          <tr key={`${it.productId}-${idx}`}>
                            <td className="py-2 px-3">
                              <div className="font-bold text-slate-900">{it.productName}</div>
                              {locImeis.length > 0 && (
                                <select
                                  value=""
                                  onChange={(e) => {
                                    const im = e.target.value;
                                    if (!im) return;
                                    setOrderItems((prev) =>
                                      prev.map((row, rIdx) => {
                                        if (rIdx !== idx) return row;
                                        const curImeis = row.imeis || [];
                                        if (curImeis.includes(im)) return row;
                                        const nextImeis = [...curImeis, im];
                                        const nextQty = Math.max(row.quantity, nextImeis.length);
                                        return {
                                          ...row,
                                          imeis: nextImeis,
                                          quantity: nextQty,
                                          lineTotal: +(nextQty * row.sellPrice).toFixed(3),
                                        };
                                      })
                                    );
                                  }}
                                  className="mt-1 px-2 py-0.5 text-[10px] rounded border border-slate-200 bg-slate-50"
                                >
                                  <option value="">
                                    {isBn ? '+ IMEI যুক্ত করুন' : '+ Tag IMEI (Optional)'}
                                  </option>
                                  {locImeis
                                    .filter((im) => !(it.imeis || []).includes(im))
                                    .map((im) => (
                                      <option key={im} value={im}>
                                        {im}
                                      </option>
                                    ))}
                                </select>
                              )}
                              {(it.imeis || []).length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {(it.imeis || []).map((im) => (
                                    <span
                                      key={im}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 text-[10px] font-mono"
                                    >
                                      {im}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOrderItems((prev) =>
                                            prev.map((row, rIdx) =>
                                              rIdx === idx
                                                ? {
                                                    ...row,
                                                    imeis: (row.imeis || []).filter((x) => x !== im),
                                                  }
                                                : row
                                            )
                                          )
                                        }
                                        className="text-rose-500 cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              {!it.isService && prod ? (
                                <select
                                  value={it.stockSourceLocation || MAIN_SHOWROOM_ID}
                                  onChange={(e) => {
                                    const locId = e.target.value;
                                    const locName = getLocationLabel(locId, godowns);
                                    setOrderItems((prev) =>
                                      prev.map((row, rIdx) =>
                                        rIdx === idx
                                          ? {
                                              ...row,
                                              stockSourceLocation: locId,
                                              stockSourceName: locName,
                                              imeis: [],
                                            }
                                          : row
                                      )
                                    );
                                  }}
                                  className="px-2 py-1 text-[11px] rounded-lg border border-slate-200 bg-white"
                                >
                                  {breakdown.map((b) => (
                                    <option key={b.locationId} value={b.locationId}>
                                      {b.locationName} ({b.quantity})
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-[11px] text-slate-400">Service</span>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="number"
                                min="1"
                                value={it.quantity}
                                onChange={(e) => {
                                  const q = Math.max(1, Math.round(Number(e.target.value) || 1));
                                  setOrderItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx
                                        ? {
                                            ...row,
                                            quantity: q,
                                            lineTotal: +(q * row.sellPrice).toFixed(3),
                                          }
                                        : row
                                    )
                                  );
                                }}
                                className="w-16 px-2 py-1 rounded-lg border border-slate-200"
                              />
                            </td>
                            <td className="py-2 px-3">
                              <input
                                type="number"
                                step="0.001"
                                min="0"
                                value={it.sellPrice}
                                onChange={(e) => {
                                  const p = Math.max(0, Number(e.target.value) || 0);
                                  setOrderItems((prev) =>
                                    prev.map((row, rIdx) =>
                                      rIdx === idx
                                        ? {
                                            ...row,
                                            sellPrice: p,
                                            lineTotal: +(row.quantity * p).toFixed(3),
                                          }
                                        : row
                                    )
                                  );
                                }}
                                className="w-24 px-2 py-1 rounded-lg border border-slate-200"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-black tabular-nums">
                              {formatCurrency(it.lineTotal, currency)}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setOrderItems((prev) => prev.filter((_, rIdx) => rIdx !== idx))
                                }
                                className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Totals, VAT & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        {isBn ? 'ডিসকাউন্ট' : 'Discount'}
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        value={orderDiscount}
                        onChange={(e) => setOrderDiscount(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        {isBn ? 'ভ্যাট মোড' : 'VAT Mode'}
                      </label>
                      <select
                        value={orderVatMode}
                        onChange={(e) =>
                          setOrderVatMode(e.target.value as 'inclusive' | 'exclusive' | 'none')
                        }
                        className="w-full px-2 py-1.5 text-xs rounded-xl border border-slate-200 bg-white"
                      >
                        <option value="inclusive">Inclusive</option>
                        <option value="exclusive">Exclusive</option>
                        <option value="none">No VAT</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        VAT %
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min="0"
                        disabled={orderVatMode === 'none'}
                        value={orderVatRate}
                        onChange={(e) => setOrderVatRate(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 disabled:bg-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      {isBn ? 'নোট / শর্তাবলি' : 'Order Notes'}
                    </label>
                    <input
                      type="text"
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Delivery instructions or order notes..."
                      className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200"
                    />
                  </div>
                </div>

                <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{isBn ? 'সাবটোটাল:' : 'Subtotal:'}</span>
                    <span className="font-bold tabular-nums">
                      {formatCurrency(orderTotals.subtotal, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{isBn ? 'ডিসকাউন্ট:' : 'Discount:'}</span>
                    <span className="font-bold text-rose-600 tabular-nums">
                      -{formatCurrency(orderTotals.discount, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      VAT ({orderTotals.rate}% {orderVatMode}):
                    </span>
                    <span className="font-bold text-amber-700 tabular-nums">
                      {formatCurrency(orderTotals.tax, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-black text-slate-900">
                    <span>{isBn ? 'সর্বমোট:' : 'Grand Total:'}</span>
                    <span className="tabular-nums">{formatCurrency(orderTotals.total, currency)}</span>
                  </div>
                  <p className="text-[10px] text-slate-500 pt-1">
                    {isBn
                      ? 'বিঃদ্রঃ সেল অর্ডার সেভ করলে স্টক বা টোটাল সেল কমে-বাড়ে না — "Convert to Sale" করলে ইনভয়েস ও সেল এন্ট্রি তৈরি হবে।'
                      : 'Note: Saving a Sale Order does NOT deduct stock or count as a Sale until you click "Convert to Sale".'}
                  </p>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsOrderModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  {isBn ? 'বন্ধ করুন' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingOrder}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-black cursor-pointer"
                >
                  {isSavingOrder ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'সেল অর্ডার সেভ করুন' : 'Save Sale Order')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL 2: CONVERT SALE ORDER -> OFFICIAL INVOICE ==================== */}
      {convertOrderTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowRightCircle className="w-5 h-5" />
                <div>
                  <h2 className="font-black text-sm sm:text-base">
                    {isBn ? 'সেল অর্ডার থেকে ইনভয়েস তৈরি' : 'Convert Sale Order to Official Sale'}
                  </h2>
                  <p className="text-[11px] text-emerald-100">
                    {convertOrderTarget.orderNumber || convertOrderTarget.id} ·{' '}
                    {convertOrderTarget.customerName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConvertOrderTarget(null)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmConvertOrder} className="p-5 space-y-4 text-xs">
              <div className="bg-slate-50 rounded-xl border border-slate-200 p-3 flex items-center justify-between">
                <div>
                  <div className="text-slate-500 font-bold">
                    {isBn ? 'মোট বিল পরিমাণ' : 'Invoice Total'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {convertOrderTarget.items?.length || 0} item(s) · VAT{' '}
                    {formatCurrency(convertOrderTarget.tax, currency)}
                  </div>
                </div>
                <div className="text-xl font-black text-slate-900 tabular-nums">
                  {formatCurrency(convertOrderTarget.total, currency)}
                </div>
              </div>

              {convertStockIssues.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-800 space-y-1">
                  <div className="font-black flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{isBn ? 'স্টক ঘাটতি পাওয়া গেছে' : 'Stock Availability Warning'}</span>
                  </div>
                  {convertStockIssues.map((iss, i) => (
                    <div key={i} className="text-[11px]">
                      • {iss}
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">
                  {isBn ? 'পেমেন্ট অবস্থা' : 'Payment Status'}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['paid', 'partial', 'due'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setConvertPaymentMode(mode);
                        if (mode === 'paid') setConvertPaidAmount(convertOrderTarget.total.toFixed(3));
                        else if (mode === 'due') setConvertPaidAmount('0');
                        else setConvertPaidAmount('');
                      }}
                      className={`py-2 rounded-xl font-black uppercase border cursor-pointer ${
                        convertPaymentMode === mode
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {convertPaymentMode !== 'due' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn ? 'পেমেন্ট মেথড' : 'Payment Method'}
                    </label>
                    <select
                      value={convertPaymentMethod}
                      onChange={(e) => {
                        const pm = e.target.value as PaymentMethod;
                        setConvertPaymentMethod(pm);
                        const pref = resolvePreferredBankForPayment(activeBanks, pm);
                        if (pref) setConvertBankAccountId(pref.id);
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn ? 'জমা পরিমাণ' : 'Paid Amount'}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      max={convertOrderTarget.total}
                      disabled={convertPaymentMode === 'paid'}
                      value={convertPaidAmount}
                      onChange={(e) => setConvertPaidAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 disabled:bg-slate-100"
                    />
                  </div>
                </div>
              )}

              {convertPaymentMode !== 'due' && isBankLinkedPaymentMethod(convertPaymentMethod) && (
                <div className="space-y-2">
                  <label className="block font-bold text-slate-700">
                    {isBn ? 'ব্যাংক অ্যাকাউন্ট নির্বাচন করুন' : 'Receiving Bank Account'}
                  </label>
                  <select
                    value={convertBankAccountId}
                    onChange={(e) => setConvertBankAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {activeBanks.length === 0 ? (
                      <option value="">General Bank</option>
                    ) : (
                      activeBanks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {formatBankAccountLabel(b)}
                        </option>
                      ))
                    )}
                  </select>
                  {isBenefitPayPaymentMethod(convertPaymentMethod) && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-2.5 text-[11px] font-bold">
                      {isBn
                        ? `BenefitPay কনফার্মেশন: পেমেন্ট সরাসরি "${
                            selectedConvertPreferredBank
                              ? formatBankAccountLabel(selectedConvertPreferredBank)
                              : 'BenefitPay Bank'
                          }" অ্যাকাউন্টে জমা হবে।`
                        : `BenefitPay Routing: Amount deposits immediately into "${
                            selectedConvertPreferredBank
                              ? formatBankAccountLabel(selectedConvertPreferredBank)
                              : 'BenefitPay Bank'
                          }".`}
                    </div>
                  )}
                  {isPendingSettlementPaymentMethod(convertPaymentMethod) && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-2.5 text-[11px] font-bold">
                      {isBn
                        ? 'কার্ড / ব্যাংক ট্রান্সফার পেমেন্ট Cash & Bank-এ সেটেল না করা পর্যন্ত পেন্ডিং তালিকায় থাকবে।'
                        : 'Card / Bank Transfer receipts remain Pending until settled inside Cash & Bank.'}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'ইনভয়েস নোট' : 'Invoice Notes'}
                </label>
                <input
                  type="text"
                  value={convertNotes}
                  onChange={(e) => setConvertNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertOrderTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isConvertingOrder || convertStockIssues.length > 0}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black cursor-pointer"
                >
                  {isConvertingOrder
                    ? isBn
                      ? 'রূপান্তর হচ্ছে...'
                      : 'Converting...'
                    : isBn
                    ? 'ইনভয়েস জেনারেট করুন'
                    : 'Confirm & Generate Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL 3: NEW CREDIT / DEBIT NOTE ==================== */}
      {isNoteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <h2 className="font-black text-base">
                {currentNoteType === 'credit'
                  ? isBn
                    ? 'নতুন ক্রেডিট নোট (Customer Sales Credit)'
                    : 'New Credit Note (Sales / Output VAT Credit)'
                  : isBn
                  ? 'নতুন ডেবিট নোট (Supplier Purchase Debit)'
                  : 'New Debit Note (Purchase / Input VAT Debit)'}
              </h2>
              <button
                type="button"
                onClick={() => setIsNoteModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveNoteSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'তারিখ' : 'Date'}
                  </label>
                  <input
                    type="date"
                    value={noteDate}
                    onChange={(e) => setNoteDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {currentNoteType === 'credit'
                      ? isBn
                        ? 'লিংকড ইনভয়েস (ঐচ্ছিক)'
                        : 'Linked Invoice (Optional)'
                      : isBn
                      ? 'লিংকড পার্চেজ বিল (ঐচ্ছিক)'
                      : 'Linked Purchase (Optional)'}
                  </label>
                  <select
                    value={noteRefDocId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setNoteRefDocId(id);
                      if (currentNoteType === 'credit') {
                        const inv = invoices.find((i) => i.id === id);
                        if (inv) {
                          setNotePartyName(inv.customerName);
                          setNotePartyPhone(inv.customerPhone || '');
                          if (typeof inv.vatRatePercent === 'number') {
                            setNoteVatRate(String(inv.vatRatePercent));
                          }
                        }
                      } else {
                        const pur = purchases.find((p) => p.id === id);
                        if (pur) {
                          setNotePartyName(pur.supplierName);
                          setNotePartyPhone(pur.supplierPhone || '');
                        }
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">-- Optional Reference --</option>
                    {currentNoteType === 'credit'
                      ? invoices
                          .filter((i) => i.invoiceStatus !== 'Cancelled')
                          .slice(0, 80)
                          .map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.id} · {inv.customerName} ({formatCurrency(inv.total, currency)})
                            </option>
                          ))
                      : purchases.slice(0, 80).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.supplierInvoiceNo || p.id} · {p.supplierName} (
                            {formatCurrency(p.totalAmount, currency)})
                          </option>
                        ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {currentNoteType === 'credit'
                      ? isBn
                        ? 'কাস্টমার নির্বাচন'
                        : 'Select Customer'
                      : isBn
                      ? 'সাপ্লায়ার নির্বাচন'
                      : 'Select Supplier'}
                  </label>
                  <select
                    value={notePartyId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setNotePartyId(id);
                      if (currentNoteType === 'credit') {
                        const c = customers.find((x) => x.id === id);
                        if (c) {
                          setNotePartyName(c.name);
                          setNotePartyPhone(c.phone || '');
                        }
                      } else {
                        const s = parties.find((x) => x.id === id);
                        if (s) {
                          setNotePartyName(s.name);
                          setNotePartyPhone(s.phone || '');
                        }
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">-- Manual / Custom --</option>
                    {(currentNoteType === 'credit' ? customers : parties).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পার্টির নাম *' : 'Party Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={notePartyName}
                    onChange={(e) => setNotePartyName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ট্যাক্সযোগ্য টাকা *' : 'Taxable Amount *'}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    required
                    value={noteTaxableAmount}
                    onChange={(e) => setNoteTaxableAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">VAT %</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={noteVatRate}
                    onChange={(e) => setNoteVatRate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'মোট (+ভ্যাট)' : 'Total (+VAT)'}
                  </label>
                  <div className="px-3 py-2 rounded-xl bg-slate-100 font-black text-slate-900 tabular-nums">
                    {formatCurrency(noteComputedVat.totalAmount, currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'সমন্বয় পদ্ধতি' : 'Settlement Mode'}
                  </label>
                  <select
                    value={noteSettlementMode}
                    onChange={(e) =>
                      setNoteSettlementMode(e.target.value as 'adjust_due' | 'cash' | 'bank')
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="adjust_due">
                      {isBn ? 'বাকি হিসাব সমন্বয় (Adjust Due)' : 'Adjust Party Ledger / Due'}
                    </option>
                    <option value="cash">
                      {isBn ? 'নগদ ক্যাশ (Cash Drawer)' : 'Cash Refund / Settlement'}
                    </option>
                    <option value="bank">
                      {isBn ? 'ব্যাংক ট্রান্সফার (Bank)' : 'Bank Account Settlement'}
                    </option>
                  </select>
                </div>

                {noteSettlementMode === 'bank' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn ? 'ব্যাংক অ্যাকাউন্ট' : 'Bank Account'}
                    </label>
                    <select
                      value={noteBankAccountId}
                      onChange={(e) => setNoteBankAccountId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      {activeBanks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {formatBankAccountLabel(b)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'কারণ / বিবরণ *' : 'Reason / Particulars *'}
                </label>
                <input
                  type="text"
                  required
                  value={noteReason}
                  onChange={(e) => setNoteReason(e.target.value)}
                  placeholder={
                    currentNoteType === 'credit'
                      ? 'Sales return, discount post-billing, or price adjustment'
                      : 'Purchase return to supplier or rate difference'
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNoteModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingNote}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-black cursor-pointer"
                >
                  {isSavingNote ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'সেভ করুন' : 'Save Note')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== MODAL 4: NEW PAYMENT IN / PAYMENT OUT ==================== */}
      {isPaymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div
              className={`px-5 py-4 text-white flex items-center justify-between ${
                currentPayDir === 'in' ? 'bg-emerald-700' : 'bg-rose-700'
              }`}
            >
              <h2 className="font-black text-base">
                {currentPayDir === 'in'
                  ? isBn
                    ? 'নতুন পেমেন্ট ইন (Customer Receipt)'
                    : 'Record Payment In (Customer Receipt)'
                  : isBn
                  ? 'নতুন পেমেন্ট আউট (Supplier Payment)'
                  : 'Record Payment Out (Supplier Payment)'}
              </h2>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePaymentSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'তারিখ' : 'Date'}
                  </label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {currentPayDir === 'in'
                      ? isBn
                        ? 'কাস্টমার বাছাই'
                        : 'Select Customer'
                      : isBn
                      ? 'সাপ্লায়ার বাছাই'
                      : 'Select Supplier'}
                  </label>
                  <select
                    value={payPartyId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setPayPartyId(id);
                      if (currentPayDir === 'in') {
                        const c = customers.find((x) => x.id === id);
                        if (c) {
                          setPayPartyName(c.name);
                          setPayPartyPhone(c.phone || '');
                        }
                      } else {
                        const s = parties.find((x) => x.id === id);
                        if (s) {
                          setPayPartyName(s.name);
                          setPayPartyPhone(s.phone || '');
                        }
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">-- Custom / Walk-in --</option>
                    {(currentPayDir === 'in' ? customers : parties).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পার্টির নাম *' : 'Party Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={payPartyName}
                    onChange={(e) => setPayPartyName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ফোন' : 'Phone'}
                  </label>
                  <input
                    type="text"
                    value={payPartyPhone}
                    onChange={(e) => setPayPartyPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              {/* Link Against Specific Bill or On Account */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পেমেন্ট টাইপ' : 'Apply Payment To'}
                  </label>
                  <select
                    value={payRefType}
                    onChange={(e) => {
                      setPayRefType(e.target.value as any);
                      setPayRefId('');
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="on_account">
                      {isBn ? 'অন অ্যাকাউন্ট (সাধারণ জমা/পরিশোধ)' : 'On Account (General Ledger)'}
                    </option>
                    {currentPayDir === 'in' ? (
                      <>
                        <option value="invoice">
                          {isBn ? 'বাকি ইনভয়েসের বিপরীতে' : 'Against Outstanding Invoice'}
                        </option>
                        <option value="customer_due">
                          {isBn ? 'বাকির খাতা এন্ট্রির বিপরীতে' : 'Against Manual Due Record'}
                        </option>
                      </>
                    ) : (
                      <option value="purchase">
                        {isBn ? 'পার্চেজ বিলের বিপরীতে' : 'Against Outstanding Purchase Bill'}
                      </option>
                    )}
                  </select>
                </div>

                {payRefType !== 'on_account' && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn ? 'বিল নির্বাচন করুন' : 'Select Outstanding Bill'}
                    </label>
                    <select
                      value={payRefId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setPayRefId(id);
                        if (payRefType === 'invoice') {
                          const match = outstandingInvoicesForIn.find((x) => x.inv.id === id);
                          if (match) {
                            setPayPartyName(match.inv.customerName);
                            setPayPartyPhone(match.inv.customerPhone || '');
                            setPayAmount(match.dueAmount.toFixed(3));
                          }
                        } else if (payRefType === 'customer_due') {
                          const d = outstandingManualDuesForIn.find((x) => x.id === id);
                          if (d) {
                            setPayPartyName(d.customerName);
                            setPayPartyPhone(d.customerPhone || '');
                            setPayAmount((Number(d.dueAmount) || 0).toFixed(3));
                          }
                        } else if (payRefType === 'purchase') {
                          const p = outstandingPurchasesForOut.find((x) => x.id === id);
                          if (p) {
                            setPayPartyName(p.supplierName);
                            setPayPartyPhone(p.supplierPhone || '');
                            setPayAmount((Number(p.dueAmount) || 0).toFixed(3));
                          }
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                    >
                      <option value="">-- Choose Bill --</option>
                      {payRefType === 'invoice' &&
                        outstandingInvoicesForIn.map(({ inv, dueAmount }) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.id} · {inv.customerName} (Due: {formatCurrency(dueAmount, currency)})
                          </option>
                        ))}
                      {payRefType === 'customer_due' &&
                        outstandingManualDuesForIn.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.id} · {d.customerName} (Due:{' '}
                            {formatCurrency(Number(d.dueAmount) || 0, currency)})
                          </option>
                        ))}
                      {payRefType === 'purchase' &&
                        outstandingPurchasesForOut.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.supplierInvoiceNo || p.id} · {p.supplierName} (Due:{' '}
                            {formatCurrency(Number(p.dueAmount) || 0, currency)})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পরিমাণ *' : 'Amount *'}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পেমেন্ট মেথড' : 'Payment Method'}
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => {
                      const pm = e.target.value as PaymentMethod;
                      setPayMethod(pm);
                      const pref = resolvePreferredBankForPayment(activeBanks, pm);
                      if (pref) setPayBankAccountId(pref.id);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isBankLinkedPaymentMethod(payMethod) && (
                <div className="space-y-2">
                  <label className="block font-bold text-slate-700">
                    {isBn ? 'ব্যাংক অ্যাকাউন্ট' : 'Bank Account'}
                  </label>
                  <select
                    value={payBankAccountId}
                    onChange={(e) => setPayBankAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {activeBanks.length === 0 ? (
                      <option value="">General Bank</option>
                    ) : (
                      activeBanks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {formatBankAccountLabel(b)}
                        </option>
                      ))
                    )}
                  </select>
                  {currentPayDir === 'in' && isBenefitPayPaymentMethod(payMethod) && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl p-2.5 text-[11px] font-bold">
                      {isBn
                        ? `BenefitPay কনফার্মেশন: জমা টাকা "${
                            selectedPayPreferredBank
                              ? formatBankAccountLabel(selectedPayPreferredBank)
                              : 'BenefitPay Bank'
                          }"-এ যোগ হবে।`
                        : `BenefitPay Routing: Receipt deposits directly into "${
                            selectedPayPreferredBank
                              ? formatBankAccountLabel(selectedPayPreferredBank)
                              : 'BenefitPay Bank'
                          }".`}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ট্রানজেকশন রেফারেন্স' : 'Reference / Tx No.'}
                  </label>
                  <input
                    type="text"
                    value={payRefNo}
                    onChange={(e) => setPayRefNo(e.target.value)}
                    placeholder="Optional ref #"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'নোট' : 'Notes'}
                  </label>
                  <input
                    type="text"
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Optional memo..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-700 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingPayment}
                  className={`px-5 py-2 rounded-xl text-white font-black disabled:opacity-60 cursor-pointer ${
                    currentPayDir === 'in'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {isSavingPayment ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'ভাউচার সেভ করুন' : 'Save Voucher')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
