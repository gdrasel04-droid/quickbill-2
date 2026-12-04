import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  CheckCircle,
  Barcode,
  Smartphone,
  User,
  Phone,
  CreditCard,
  Banknote,
  Receipt,
  AlertCircle,
  Volume2,
  VolumeX,
  Zap,
  Check,
  X,
  Camera,
  Calendar,
  Clock,
  Settings as SettingsIcon,
  HelpCircle,
  RefreshCw,
  Maximize2,
  Minimize2,
  FileText,
  ChevronRight,
  Printer,
  ChevronDown,
  Sparkles,
  Info,
  Percent,
  DollarSign,
  Package,
  MessageSquare,
  Copy,
  Download,
  Share2,
  ArrowRight,
  Edit,
  Users,
  Save,
  Warehouse,
} from 'lucide-react';
import html2canvas from 'html2canvas';
import { BankAccount, FieldAgent, Godown, InventoryItem, Invoice, PaymentMethod, SaleItem, ShopSettings, CustomerRecord } from '../types';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import {
  buildRecordPaymentFields,
  computeCardFeeAmount,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  isCardPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector, BenefitPayConfirmModal } from './BenefitPayAlertModal';
import { rsAlert, rsConfirm, rsPrompt } from './RSDialog';
import {
  formatCurrency,
  formatDate,
  generateWhatsAppInvoiceText,
  formatWhatsAppPhoneNumber,
  openWhatsAppLink,
  getNextInvoiceSequenceNumber,
  sanitizeItemWarranty,
} from '../utils/helpers';
import {
  deductCartItemsFromInventory,
  generateCollisionFreeId,
  generateUniqueInvoiceId,
  getCustomerMergeKey,
  isGenericWalkInCustomer,
  matchesCustomerOrPartySearch,
  phonesMatch,
} from '../utils/dedupe';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  getItemGodownTotal,
  getItemLocationImeis,
  getItemLocationQty,
  getItemMainShowroomQty,
  getItemStockBreakdown,
  getLocationLabel,
} from '../utils/godowns';
import { calculateFifoSaleAllocation, getActiveCostBatches } from '../utils/fifoBatches';
import { playBarcodeBeep, playErrorBeep } from '../utils/audio';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';
import { Language } from '../utils/i18n';
import { isDesktopApp } from '../utils/thermalReceiptPrinter';
import { printBillBySettingsSmart } from '../utils/silentPrintBridge';
import { sendInvoiceViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import {
  dispatchWhatsAppInvoice,
  createInstantInvoiceCanvas,
  canvasToBlob,
  isMobileDevice,
} from '../utils/whatsappDispatch';
import { formatLocalDateIso, isConsignmentInventoryItem } from '../utils/calculations';
import { VatQrCodeView } from './VatQrCodeView';
import { shouldShowVatQr } from '../utils/vatQrGenerator';
import { getActiveStorageShopId, getStoredInvoices, scopedKey } from '../utils/storage';
import { getDeviceId } from '../utils/offlineDb';

export interface POSProps {
  activeShopId?: string;
  inventory: InventoryItem[];
  godowns?: Godown[];
  invoices?: Invoice[];
  customers?: CustomerRecord[];
  fieldAgents?: FieldAgent[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  onCompleteSale: (
    invoice: Invoice,
    updatedInventory: InventoryItem[],
    options?: { skipInvoiceMaker?: boolean }
  ) => void;
  onPullStockFromGodown?: (params: {
    productId: string;
    fromGodownId: string;
    quantity: number;
    imeis?: string[];
  }) => Promise<InventoryItem | null> | InventoryItem | null;
  onUpdateCustomer?: (customer: CustomerRecord) => void;
  onOpenAddStock: () => void;
  onClose?: () => void;
  onViewInvoice?: (invoice: Invoice) => void;
  language?: Language;
  isExternalMinimized?: boolean;
  onToggleMinimize?: (minimized: boolean) => void;
}

export interface POSCartItem extends SaleItem {
  availableImeis: string[];
  itemCode: string;
  unit: string;
  discount: number;
  taxApplied: number;
  batchNo: string;
}

interface BillTab {
  uid: string; // Stable internal identifier
  id: string; // e.g. '#1001'
  tabNumber: number; // e.g. 1001
  cart: POSCartItem[];
  customerName: string;
  customerPhone: string;
  customerCpr?: string;
  salesman: string;
  agentId?: string;
  paymentMode: PaymentMethod;
  bankAccountId?: string;
  cardSettlementDate?: string;
  amountReceived: string;
  billDiscount: number;
  additionalCharges: number;
  remarks: string;
  dateStr: string;
  timeStr: string;
  selectedRowIndex: number | null;
  useAdvance?: boolean;
}

const DEFAULT_SALESMEN = ['Admin'];
const UNIT_OPTIONS = ['Pcs', 'Box', 'Set', 'Unit', 'Pack'];

const createFreshBillTab = (uid: string, seqNum: number): BillTab => {
  const now = new Date();
  const dateFormatted = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  const timeFormatted = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

  return {
    uid,
    id: `#${seqNum}`,
    tabNumber: seqNum,
    cart: [],
    customerName: '',
    customerPhone: '',
    customerCpr: '',
    salesman: 'Admin',
    agentId: '',
    paymentMode: 'Cash',
    cardSettlementDate: formatLocalDateIso(now),
    amountReceived: '',
    billDiscount: 0,
    additionalCharges: 0,
    remarks: '',
    dateStr: dateFormatted,
    timeStr: timeFormatted,
    selectedRowIndex: null,
    useAdvance: false,
  };
};

const resequenceTabsWithBase = (tabList: BillTab[], startSeq: number): BillTab[] => {
  return tabList.map((t, idx) => {
    const seq = startSeq + idx;
    return {
      ...t,
      tabNumber: seq,
      id: `#${seq}`,
    };
  });
};

export const POS: React.FC<POSProps> = ({
  activeShopId,
  inventory,
  godowns = [],
  invoices = [],
  customers = [],
  fieldAgents = [],
  bankAccounts = [],
  settings,
  onCompleteSale,
  onPullStockFromGodown,
  onUpdateCustomer,
  onOpenAddStock,
  onClose,
  onViewInvoice,
  language = 'en',
  isExternalMinimized,
  onToggleMinimize,
}) => {
  const effectiveShopId = (activeShopId || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const isBn = language === 'bn';
  const currencySymbol = 'د.ب'; // Bahraini Dinar symbol as shown in photo

  // Window state: floating vs maximized vs minimized
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [internalMinimized, setInternalMinimized] = useState(false);
  const isCheckingOutRef = useRef(false);
  const [benefitPayConfirm, setBenefitPayConfirm] = useState<{
    amount: number;
    initialBankId?: string;
    action: { kind: 'complete_bill'; openPrintModal: boolean } | { kind: 'whatsapp'; saveSale: boolean };
  } | null>(null);

  const isMinimized = isExternalMinimized !== undefined ? isExternalMinimized : internalMinimized;

  const handleSetMinimized = (val: boolean) => {
    setInternalMinimized(val);
    if (onToggleMinimize) onToggleMinimize(val);
  };

  // Compute next available invoice sequence (starts strictly from 1 onwards: 1, 2, 3...)
  const nextInvoiceSeq = useMemo(() => {
    return getNextInvoiceSequenceNumber(invoices, settings);
  }, [invoices, settings]);

  // Multi-Bill Tabs state
  const [tabs, setTabs] = useState<BillTab[]>(() => {
    const startSeq = getNextInvoiceSequenceNumber(invoices, settings);
    return [createFreshBillTab('bill-1', startSeq)];
  });
  const [activeTabUid, setActiveTabUid] = useState<string>('bill-1');

  // Keep tabs in sync if nextInvoiceSeq changes in database
  useEffect(() => {
    setTabs((prev) => {
      if (prev.length > 0 && prev[0].tabNumber !== nextInvoiceSeq) {
        return resequenceTabsWithBase(prev, nextInvoiceSeq);
      }
      return prev;
    });
  }, [nextInvoiceSeq]);

  // Currently active bill tab
  const activeBill = useMemo(() => {
    return tabs.find((t) => t.uid === activeTabUid) || tabs[0];
  }, [tabs, activeTabUid]);

  // Update active bill helper
  const updateActiveBill = (updater: (prev: BillTab) => BillTab) => {
    setTabs((prev) => prev.map((t) => (t.uid === activeBill.uid ? updater(t) : t)));
  };

  // Ensure tabs always stay in strictly sorted serial order (1001, 1002, 1003...)
  const sortedTabs = useMemo(() => {
    return [...tabs].sort((a, b) => a.tabNumber - b.tabNumber);
  }, [tabs]);

  // Search input & catalog autocomplete
  const [searchInput, setSearchInput] = useState('');
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Audio & scanner notifications
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scannerNotification, setScannerNotification] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
    subMessage?: string;
  } | null>(null);

  // Camera Barcode Scanner
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);

  // Godown Fulfillment Prompt when Main Showroom stock is 0 or exhausted while Godown stock remains
  const [godownPrompt, setGodownPrompt] = useState<{
    product: InventoryItem;
    targetImei?: string;
    isImeiScan?: boolean;
    reason: 'main_zero' | 'main_exhausted';
  } | null>(null);
  const [pullQtyByGodown, setPullQtyByGodown] = useState<Record<string, number>>({});
  const [isPullingGodown, setIsPullingGodown] = useState(false);

  // Sub-Modals for F2 - F12 function keys
  const [isBreakupModalOpen, setIsBreakupModalOpen] = useState(false);
  const [isQtyModalOpen, setIsQtyModalOpen] = useState(false);
  const [qtyModalValue, setQtyModalValue] = useState<number>(1);
  const [isItemDiscountModalOpen, setIsItemDiscountModalOpen] = useState(false);
  const [itemDiscountValue, setItemDiscountValue] = useState<string>('0.000');
  const [isBillDiscountModalOpen, setIsBillDiscountModalOpen] = useState(false);
  const [billDiscountValue, setBillDiscountValue] = useState<string>('0.000');
  const [isAddlChargesModalOpen, setIsAddlChargesModalOpen] = useState(false);
  const [addlChargesValue, setAddlChargesValue] = useState<string>('0.000');
  const [isRemarksModalOpen, setIsRemarksModalOpen] = useState(false);
  const [remarksValue, setRemarksValue] = useState<string>('');
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false);
  const customerNameInputRef = useRef<HTMLInputElement | null>(null);

  interface CustomerEntry {
    id: string;
    name: string;
    phone: string;
    cpr?: string;
    email?: string;
    address?: string;
    notes?: string;
  }

  const [customCustomers, setCustomCustomers] = useState<CustomerEntry[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('pos_custom_customers'));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [deletedCustomerKeys, setDeletedCustomerKeys] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('pos_deleted_customers'));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const saveCustomCustomers = (list: CustomerEntry[]) => {
    setCustomCustomers(list);
    try {
      localStorage.setItem(scopedKey('pos_custom_customers'), JSON.stringify(list));
    } catch (e) {
      console.error(e);
    }
  };

  const saveDeletedCustomerKeys = (keys: string[]) => {
    setDeletedCustomerKeys(keys);
    try {
      localStorage.setItem(scopedKey('pos_deleted_customers'), JSON.stringify(keys));
    } catch (e) {
      console.error(e);
    }
  };

  // Aggregated Customer List (Cloud Customers + Invoices + Custom Customers - Deleted)
  const customerSuggestions = useMemo(() => {
    const map = new Map<string, CustomerEntry>();

    (customers || []).forEach((c) => {
      const name = c.name?.trim();
      const phone = c.phone?.trim() || '';
      if (!isGenericWalkInCustomer(name, phone)) {
        const key = getCustomerMergeKey(name, phone);
        if (key && !deletedCustomerKeys.includes(key)) {
          map.set(key, {
            id: c.id,
            name: name || phone,
            phone,
            cpr: c.cprOrCr,
            email: c.email,
            address: c.address,
            notes: c.notes,
          });
        }
      }
    });

    (invoices || []).forEach((inv) => {
      const name = inv.customerName?.trim();
      const phone = inv.customerPhone?.trim() || '';
      if (!isGenericWalkInCustomer(name, phone)) {
        const key = getCustomerMergeKey(name, phone);
        if (key && !deletedCustomerKeys.includes(key) && !map.has(key)) {
          map.set(key, {
            id: `inv-cust-${key}`,
            name: name || phone,
            phone,
          });
        }
      }
    });

    customCustomers.forEach((c) => {
      const key = getCustomerMergeKey(c.name, c.phone);
      if (key && !deletedCustomerKeys.includes(key) && !map.has(key)) {
        map.set(key, c);
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, invoices, customCustomers, deletedCustomerKeys]);

  const [customerModalView, setCustomerModalView] = useState<'list' | 'form'>('list');
  const [customerFormMode, setCustomerFormMode] = useState<'add' | 'edit'>('add');
  const [customerSearchQuery, setCustomerSearchQuery] = useState('');
  const [customerForm, setCustomerForm] = useState<CustomerEntry>({
    id: '',
    name: '',
    phone: '',
    cpr: '',
    email: '',
    address: '',
    notes: '',
  });
  const [originalCustomerKey, setOriginalCustomerKey] = useState('');

  const handleOpenAddCustomer = () => {
    setCustomerFormMode('add');
    setCustomerForm({
      id: `cust-${Date.now()}`,
      name: activeBill.customerName && activeBill.customerName !== 'Walk-in Customer' ? activeBill.customerName : '',
      phone: activeBill.customerPhone || '',
      cpr: activeBill.customerCpr || '',
      email: '',
      address: '',
      notes: '',
    });
    setOriginalCustomerKey('');
    setCustomerModalView('form');
  };

  const handleOpenEditCustomer = (cust: CustomerEntry, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setCustomerFormMode('edit');
    setCustomerForm({
      id: cust.id || `cust-${Date.now()}`,
      name: cust.name,
      phone: cust.phone || '',
      cpr: cust.cpr || '',
      email: cust.email || '',
      address: cust.address || '',
      notes: cust.notes || '',
    });
    setOriginalCustomerKey((cust.phone || cust.name).toLowerCase().trim());
    setCustomerModalView('form');
  };

  const handleDeleteCustomer = async (cust: CustomerEntry, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const confirmed = await rsConfirm(
      isBn
        ? `আপনি কি নিশ্চিত যে "${cust.name}" কাস্টমারকে তালিকা থেকে মুছে ফেলতে চান?`
        : `Are you sure you want to delete customer "${cust.name}" from directory?`,
      isBn ? 'RS-Studio • কাস্টমার ডিলিট' : 'RS-Studio • Delete Customer',
      true
    );
    if (!confirmed) return;

    const key = (cust.phone || cust.name).toLowerCase().trim();
    const updatedDeleted = Array.from(new Set([...deletedCustomerKeys, key]));
    saveDeletedCustomerKeys(updatedDeleted);

    const updatedCustom = customCustomers.filter((c) => {
      const cKey = (c.phone || c.name).toLowerCase().trim();
      return cKey !== key;
    });
    saveCustomCustomers(updatedCustom);

    if (
      (activeBill.customerPhone || '').toLowerCase().trim() === key ||
      (activeBill.customerName || '').toLowerCase().trim() === key
    ) {
      updateActiveBill((prev) => ({
        ...prev,
        customerName: '',
        customerPhone: '',
        customerCpr: '',
      }));
    }
  };

  const handleSelectCustomer = (cust: CustomerEntry) => {
    updateActiveBill((prev) => ({
      ...prev,
      customerName: cust.name,
      customerPhone: cust.phone || '',
      customerCpr: cust.cpr || '',
    }));
    setIsCustomerModalOpen(false);
  };

  const handleSaveCustomerForm = () => {
    const trimmedName = customerForm.name.trim();
    if (!trimmedName) {
      rsAlert(isBn ? 'অনুগ্রহ করে কাস্টমারের নাম লিখুন।' : 'Please enter customer name.', 'RS-Studio');
      return;
    }

    const trimmedPhone = customerForm.phone.trim();
    const key = (trimmedPhone || trimmedName).toLowerCase();

    // Un-delete if previously deleted
    if (deletedCustomerKeys.includes(key)) {
      saveDeletedCustomerKeys(deletedCustomerKeys.filter((k) => k !== key));
    }

    if (customerFormMode === 'edit' && originalCustomerKey) {
      if (originalCustomerKey !== key) {
        saveDeletedCustomerKeys([...deletedCustomerKeys, originalCustomerKey]);
      }
      const existingIdx = customCustomers.findIndex((c) => {
        const cKey = (c.phone || c.name).toLowerCase().trim();
        return cKey === originalCustomerKey;
      });
      let updated: CustomerEntry[];
      if (existingIdx >= 0) {
        updated = [...customCustomers];
        updated[existingIdx] = { ...customerForm, name: trimmedName, phone: trimmedPhone };
      } else {
        updated = [...customCustomers, { ...customerForm, name: trimmedName, phone: trimmedPhone }];
      }
      saveCustomCustomers(updated);
    } else {
      const updated = [
        ...customCustomers.filter((c) => {
          const cKey = (c.phone || c.name).toLowerCase().trim();
          return cKey !== key;
        }),
        { ...customerForm, id: `cust-${Date.now()}`, name: trimmedName, phone: trimmedPhone },
      ];
      saveCustomCustomers(updated);
    }

    // Sync to central Customers & Wholesale Parties directory (cloud + shop-scoped)
    if (onUpdateCustomer && !isGenericWalkInCustomer(trimmedName, trimmedPhone)) {
      const existingCloud = (customers || []).find(
        (c) =>
          (trimmedPhone.replace(/\D/g, '').length >= 6 && phonesMatch(c.phone, trimmedPhone)) ||
          (customerForm.id && c.id === customerForm.id)
      );
      const nowIso = new Date().toISOString();
      onUpdateCustomer({
        ...(existingCloud || {}),
        id:
          existingCloud?.id ||
          (customerFormMode === 'edit' && customerForm.id && !customerForm.id.startsWith('inv-cust-')
            ? customerForm.id
            : generateCollisionFreeId(
                'CUST',
                (customers || []).map((c) => c.id)
              )),
        name: trimmedName,
        phone: trimmedPhone,
        cprOrCr: (customerForm.cpr || '').trim() || existingCloud?.cprOrCr,
        email: (customerForm.email || '').trim() || existingCloud?.email,
        address: (customerForm.address || '').trim() || existingCloud?.address,
        notes: (customerForm.notes || '').trim() || existingCloud?.notes,
        customerType: existingCloud?.customerType || 'Retail',
        createdAt: existingCloud?.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }

    // Auto-select for current active bill
    updateActiveBill((prev) => ({
      ...prev,
      customerName: trimmedName,
      customerPhone: trimmedPhone,
      customerCpr: customerForm.cpr || '',
    }));

    setIsCustomerModalOpen(false);
  };

  useEffect(() => {
    if (isCustomerModalOpen) {
      setCustomerModalView('list');
      setCustomerSearchQuery('');
    }
  }, [isCustomerModalOpen]);

  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [isOtherPaymentsModalOpen, setIsOtherPaymentsModalOpen] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [waTargetPhone, setWaTargetPhone] = useState('');
  const [waCustomerName, setWaCustomerName] = useState('');
  const [waSaveSaleFirst, setWaSaveSaleFirst] = useState(true);
  const [isGeneratingSlipPhoto, setIsGeneratingSlipPhoto] = useState(false);
  const invoiceSlipRef = useRef<HTMLDivElement | null>(null);

  // Completed invoice preview for printing / WhatsApp
  const [completedInvoice, setCompletedInvoice] = useState<Invoice | null>(null);

  // Filter available inventory based on search query with multi-word token matching
  const searchResults = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    return inventory
      .filter((item) => {
        // Exact barcode/ID/IMEI
        if (item.barcode && (item.barcode.toLowerCase() === q || item.barcode.toLowerCase().startsWith(q))) return true;
        if (item.id.toLowerCase() === q || item.id.toLowerCase().startsWith(q)) return true;
        if (item.imeiList?.some((im) => im.toLowerCase().includes(q))) return true;

        // Multi-word matching across name, brand, category, barcode, id
        const fullText = `${item.name} ${item.brand || ''} ${item.category} ${item.barcode || ''} ${item.id} ${(item.imeiList || []).join(' ')}`.toLowerCase();
        return tokens.every((t) => fullText.includes(t));
      })
      .slice(0, 15);
  }, [inventory, searchInput]);

  // VAT and Tax Settings Configuration
  const isVatEnabled = Boolean(settings.enableVat);
  const vatRate = isVatEnabled && typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : 10;
  const isVatExclusive = settings.vatPricingMode === 'exclusive';

  // Helper to compute tax for an item
  const computeItemTax = (sellPrice: number, discount: number, quantity: number) => {
    if (!isVatEnabled || vatRate <= 0) return 0;
    const net = Math.max(0, sellPrice - discount) * quantity;
    if (isVatExclusive) {
      return +((net * vatRate) / 100).toFixed(3);
    } else {
      // Inclusive: Tax amount is extracted
      return +(net - net / (1 + vatRate / 100)).toFixed(3);
    }
  };

  // Helper to compute line total for an item (before bill-level discount & exclusive VAT)
  const computeItemLineTotal = (sellPrice: number, discount: number, quantity: number, _tax?: number) => {
    const net = Math.max(0, sellPrice - discount) * quantity;
    return +net.toFixed(3);
  };

  // Helper to safely update cart row quantity with location-scoped stock limit, IMEI trim/assign, and FIFO profit recalculation
  const updateCartRowQuantity = (rowIndex: number, rawTargetQty: number) => {
    const targetRow = activeBill.cart[rowIndex];
    if (!targetRow) return;
    let clampedQty = Math.max(1, Math.floor(rawTargetQty) || 1);
    const invProd = targetRow.isService ? null : inventory.find((p) => p.id === targetRow.productId);
    const locId = targetRow.stockSourceLocation || MAIN_SHOWROOM_ID;
    const locLabel = targetRow.stockSourceName || getLocationLabel(locId, godowns);
    const locMax = invProd ? getItemLocationQty(invProd, locId) : 0;
    const locImeis = invProd ? getItemLocationImeis(invProd, locId) : [];

    if (invProd && clampedQty > locMax) {
      if (soundEnabled) playErrorBeep();
      const godownRem = getItemGodownTotal(invProd);
      setScannerNotification({
        type: 'warning',
        message: `${invProd.name}: Only ${locMax} pcs in ${locLabel}`,
        subMessage:
          locId === MAIN_SHOWROOM_ID && godownRem > 0
            ? `${godownRem} pcs remaining in Godown — search item to add from Godown.`
            : `Available in ${locLabel}: ${locMax} unit(s).`,
      });
      clampedQty = Math.max(1, locMax);
    }

    updateActiveBill((prev) => ({
      ...prev,
      cart: prev.cart.map((it, idx) => {
        if (idx !== rowIndex) return it;
        const unitNet = Math.max(0, it.sellPrice - it.discount);
        const tax = computeItemTax(it.sellPrice, it.discount, clampedQty);
        const lineTotal = computeItemLineTotal(it.sellPrice, it.discount, clampedQty, tax);
        const fifo = invProd
          ? calculateFifoSaleAllocation(invProd, clampedQty, unitNet)
          : null;

        let nextImeis = [...(it.imeis || [])];
        if (nextImeis.length > clampedQty) {
          nextImeis = nextImeis.slice(0, clampedQty);
        } else if (nextImeis.length < clampedQty && locImeis.length > 0) {
          const needed = clampedQty - nextImeis.length;
          const unassigned = locImeis.filter((im) => !nextImeis.includes(im));
          if (unassigned.length > 0) {
            nextImeis = [...nextImeis, ...unassigned.slice(0, needed)];
          }
        }

        return {
          ...it,
          quantity: clampedQty,
          imeis: nextImeis,
          availableImeis: locImeis.length > 0 ? locImeis : it.availableImeis,
          taxApplied: tax,
          lineTotal,
          buyPrice: fifo ? fifo.unitBuyPrice : it.buyPrice,
          profit: fifo ? fifo.totalProfit : +(unitNet - it.buyPrice).toFixed(3) * clampedQty,
        };
      }),
    }));
  };

  const grossSubtotal = useMemo(() => {
    return +activeBill.cart
      .reduce((acc, it) => acc + Math.max(0, it.sellPrice - it.discount) * it.quantity, 0)
      .toFixed(3);
  }, [activeBill.cart]);

  // Current bill financial calculations (bill-level discount + additional charges affect taxable base)
  const totalTax = useMemo(() => {
    if (!isVatEnabled || vatRate <= 0) return 0;
    const netBase = Math.max(0, grossSubtotal + (activeBill.additionalCharges || 0) - (activeBill.billDiscount || 0));
    if (isVatExclusive) {
      return +((netBase * vatRate) / 100).toFixed(3);
    }
    return +(netBase - netBase / (1 + vatRate / 100)).toFixed(3);
  }, [grossSubtotal, activeBill.additionalCharges, activeBill.billDiscount, isVatEnabled, vatRate, isVatExclusive]);

  const totalItemCount = useMemo(() => {
    return activeBill.cart.length;
  }, [activeBill.cart]);

  const totalQuantityCount = useMemo(() => {
    return activeBill.cart.reduce((acc, it) => acc + it.quantity, 0);
  }, [activeBill.cart]);

  const grandTotal = useMemo(() => {
    const net = Math.max(0, grossSubtotal + (activeBill.additionalCharges || 0) - (activeBill.billDiscount || 0));
    const extraTax = isVatEnabled && isVatExclusive ? totalTax : 0;
    return +Math.max(0, net + extraTax).toFixed(3);
  }, [grossSubtotal, activeBill.billDiscount, activeBill.additionalCharges, isVatEnabled, isVatExclusive, totalTax]);

  // Matched customer for active tab to check advance balance
  const matchedCustomer = useMemo(() => {
    if (!customers || customers.length === 0) return null;
    const phoneClean = (activeBill.customerPhone || '').replace(/\D/g, '');
    const nameClean = (activeBill.customerName || '').toLowerCase().trim();

    if (phoneClean && phoneClean.length >= 6) {
      const byPhone = customers.find((c) => c.phone && phonesMatch(c.phone, activeBill.customerPhone));
      if (byPhone) return byPhone;
    } else if (phoneClean && phoneClean.length >= 4) {
      const byPhone = customers.find(
        (c) => c.phone && c.phone.replace(/\D/g, '').includes(phoneClean)
      );
      if (byPhone) return byPhone;
    }

    if (nameClean && nameClean.length >= 2 && nameClean !== 'walk-in customer') {
      const byName = customers.find(
        (c) => c.name && c.name.toLowerCase().trim() === nameClean
      );
      if (byName) return byName;
    }

    return null;
  }, [customers, activeBill.customerPhone, activeBill.customerName]);

  const customerAdvanceAvailable =
    matchedCustomer && matchedCustomer.advanceBalance && matchedCustomer.advanceBalance > 0
      ? matchedCustomer.advanceBalance
      : 0;

  const advanceToApply = useMemo(() => {
    if (!activeBill.useAdvance || customerAdvanceAvailable <= 0) return 0;
    return Math.min(customerAdvanceAvailable, grandTotal);
  }, [activeBill.useAdvance, customerAdvanceAvailable, grandTotal]);

  const netPayableAfterAdvance = Math.max(0, +(grandTotal - advanceToApply).toFixed(3));
  const amountReceivedNum = parseFloat(activeBill.amountReceived) || 0;
  const changeToReturn = useMemo(() => {
    if (!activeBill.amountReceived || amountReceivedNum <= netPayableAfterAdvance) {
      return 0;
    }
    return +(amountReceivedNum - netPayableAfterAdvance).toFixed(3);
  }, [amountReceivedNum, netPayableAfterAdvance, activeBill.amountReceived]);

  // Fast Barcode & IMEI Scan Handler (with Main Showroom vs Godown Fulfillment Prompt)
  const handleBarcodeOrItemAdd = (
    scannedRaw: string,
    targetProduct?: InventoryItem,
    forcedLocationId?: string,
    forcedImei?: string
  ) => {
    const code = scannedRaw.trim();
    if (!code && !targetProduct) return;

    let matchedItem = targetProduct;
    let isImeiScan = Boolean(forcedImei);
    let targetImei = forcedImei || '';

    if (!matchedItem && code) {
      // 1. Check if matches active IMEI
      matchedItem = inventory.find((item) =>
        item.imeiList?.some((imei) => imei.toLowerCase() === code.toLowerCase())
      );

      if (matchedItem) {
        isImeiScan = true;
        targetImei =
          matchedItem.imeiList.find((i) => i.toLowerCase() === code.toLowerCase()) || code;
      } else {
        // 2. Check if IMEI was already sold
        const soldMatch = inventory.find((item) =>
          item.soldImeiList?.some((s) => s.imei.toLowerCase() === code.toLowerCase())
        );
        if (soldMatch) {
          if (soundEnabled) playErrorBeep();
          setScannerNotification({
            type: 'error',
            message: `IMEI ${code} is already SOLD!`,
            subMessage: `Product: ${soldMatch.name}. Not available in stock.`,
          });
          setSearchInput('');
          return;
        }

        // 3. Check barcode (exact, trimmed, or zero-padded match)
        const cleanCode = code.trim().toLowerCase().replace(/\s+/g, '');
        matchedItem = inventory.find((item) => {
          if (!item.barcode) return false;
          const cleanItemBc = item.barcode.trim().toLowerCase().replace(/\s+/g, '');
          return (
            cleanItemBc === cleanCode ||
            cleanItemBc.replace(/^0+/, '') === cleanCode.replace(/^0+/, '')
          );
        });

        // 4. Check ID
        if (!matchedItem) {
          matchedItem = inventory.find((item) => item.id.toLowerCase() === code.toLowerCase());
        }

        // 5. Check Product Name / Multi-token search match
        if (!matchedItem) {
          const q = code.trim().toLowerCase();
          const tokens = q.split(/\s+/).filter(Boolean);
          matchedItem = inventory.find((item) => {
            const fullText = `${item.name} ${item.brand || ''} ${item.category}`.toLowerCase();
            return tokens.length > 0 && tokens.every((t) => fullText.includes(t));
          });
        }
      }
    }

    if (!matchedItem) {
      if (soundEnabled) playErrorBeep();
      setScannerNotification({
        type: 'error',
        message: `Product or Barcode "${code}" Not Found`,
        subMessage: 'No matching item code or IMEI in inventory.',
      });
      setSearchInput('');
      return;
    }

    if (matchedItem.stockQuantity <= 0) {
      if (soundEnabled) playErrorBeep();
      setScannerNotification({
        type: 'error',
        message: `"${matchedItem.name}" is OUT OF STOCK!`,
        subMessage: '0 units remaining in inventory.',
      });
      setSearchInput('');
      return;
    }

    // Check if IMEI already scanned in this bill
    if (isImeiScan && targetImei) {
      const alreadyInCart = activeBill.cart.some((c) => c.imeis.includes(targetImei));
      if (alreadyInCart) {
        if (soundEnabled) playErrorBeep();
        setScannerNotification({
          type: 'warning',
          message: `IMEI ${targetImei} Already Added`,
          subMessage: 'Cannot add the exact same serial number twice in one bill.',
        });
        setSearchInput('');
        return;
      }
    }

    // Resolve target fulfillment location (Main Showroom vs Godown)
    let targetLocationId = forcedLocationId || MAIN_SHOWROOM_ID;
    if (!forcedLocationId) {
      if (isImeiScan && targetImei) {
        const normImei = targetImei.trim().toLowerCase();
        for (const [gid, gImeis] of Object.entries(matchedItem.godownImeis || {})) {
          if (Array.isArray(gImeis) && gImeis.some((im) => im.trim().toLowerCase() === normImei)) {
            targetLocationId = gid;
            break;
          }
        }
      } else {
        const mainAvail = getItemMainShowroomQty(matchedItem);
        const cartMainQty = activeBill.cart
          .filter((c) => c.productId === matchedItem!.id && (c.stockSourceLocation || MAIN_SHOWROOM_ID) === MAIN_SHOWROOM_ID)
          .reduce((sum, c) => sum + c.quantity, 0);

        if (mainAvail - cartMainQty <= 0) {
          const breakdown = getItemStockBreakdown(matchedItem, godowns, false).filter(
            (loc) => loc.locationId !== MAIN_SHOWROOM_ID && loc.quantity > 0
          );
          const godownsWithRemaining = breakdown.filter((loc) => {
            const inCart = activeBill.cart
              .filter((c) => c.productId === matchedItem!.id && (c.stockSourceLocation || MAIN_SHOWROOM_ID) === loc.locationId)
              .reduce((sum, c) => sum + c.quantity, 0);
            return loc.quantity - inCart > 0;
          });

          if (godownsWithRemaining.length > 0) {
            const defaults: Record<string, number> = {};
            godownsWithRemaining.forEach((g) => {
              defaults[g.locationId] = 1;
            });
            setPullQtyByGodown(defaults);
            setGodownPrompt({
              product: matchedItem,
              targetImei: targetImei || undefined,
              isImeiScan,
              reason: mainAvail <= 0 ? 'main_zero' : 'main_exhausted',
            });
            setSearchInput('');
            setIsSearchDropdownOpen(false);
            return;
          }
        }
      }
    }

    const locQty = getItemLocationQty(matchedItem, targetLocationId);
    const locImeis = getItemLocationImeis(matchedItem, targetLocationId);
    const locLabel = getLocationLabel(targetLocationId, godowns);

    // Check existing item in active bill cart scoped by BOTH productId and location
    const existingIndex = activeBill.cart.findIndex(
      (c) =>
        c.productId === matchedItem!.id &&
        (c.stockSourceLocation || MAIN_SHOWROOM_ID) === targetLocationId
    );

    if (existingIndex >= 0) {
      const existing = activeBill.cart[existingIndex];
      if (existing.quantity >= locQty) {
        if (soundEnabled) playErrorBeep();
        setScannerNotification({
          type: 'warning',
          message: `Stock Limit Reached (${locLabel})`,
          subMessage: `Only ${locQty} unit(s) available in ${locLabel} for ${matchedItem.name}.`,
        });
        setSearchInput('');
        return;
      }

      const newQty = existing.quantity + 1;
      let nextImei = targetImei;
      if (!nextImei && locImeis.length > 0) {
        const unassigned = locImeis.filter((im) => !existing.imeis.includes(im));
        if (unassigned.length > 0) nextImei = unassigned[0];
      }

      const updatedImeis = nextImei ? [...existing.imeis, nextImei] : existing.imeis;

      updateActiveBill((prev) => {
        const updatedCart = prev.cart.map((item, idx) => {
          if (idx !== existingIndex) return item;
          const tax = computeItemTax(item.sellPrice, item.discount, newQty);
          const lineTotal = computeItemLineTotal(item.sellPrice, item.discount, newQty, tax);
          const fifo = item.isService
            ? null
            : calculateFifoSaleAllocation(matchedItem, newQty, item.sellPrice - item.discount);
          return {
            ...item,
            quantity: newQty,
            imeis: updatedImeis,
            availableImeis: locImeis,
            taxApplied: tax,
            lineTotal,
            buyPrice: fifo ? fifo.unitBuyPrice : item.buyPrice,
            profit: fifo ? fifo.totalProfit : (item.sellPrice - item.discount - item.buyPrice) * newQty,
          };
        });
        return {
          ...prev,
          cart: updatedCart,
          selectedRowIndex: existingIndex,
        };
      });
    } else {
      if (locQty <= 0) {
        if (soundEnabled) playErrorBeep();
        setScannerNotification({
          type: 'warning',
          message: `0 pcs in ${locLabel}`,
          subMessage: `No remaining stock of ${matchedItem.name} in ${locLabel}.`,
        });
        setSearchInput('');
        return;
      }

      // New cart entry
      let initialImeis: string[] = [];
      if (targetImei) {
        initialImeis = [targetImei];
      } else if (locImeis.length > 0) {
        initialImeis = [locImeis[0]];
      }

      const activeBatches = getActiveCostBatches(matchedItem);
      const activeSellPrice = activeBatches[0]?.sellPrice ?? matchedItem.sellPrice;
      const fifo = calculateFifoSaleAllocation(matchedItem, 1, activeSellPrice);

      const generatedCode =
        matchedItem.barcode || matchedItem.id.replace('PROD-', '').slice(-6).toUpperCase();
      const generatedBatch =
        initialImeis.length > 0
          ? initialImeis[0]
          : activeBatches.length > 1
          ? `FIFO-B1/${activeBatches.length}`
          : `BT-${new Date().getFullYear().toString().slice(-2)}${String(matchedItem.stockQuantity).padStart(2, '0')}`;

      const initialTax = computeItemTax(activeSellPrice, 0, 1);
      const initialLineTotal = computeItemLineTotal(activeSellPrice, 0, 1, initialTax);

      const isCsg = isConsignmentInventoryItem(matchedItem);
      const newCartItem: POSCartItem = {
        productId: matchedItem.id,
        productName: matchedItem.name,
        category: matchedItem.category,
        buyPrice: fifo.unitBuyPrice,
        sellPrice: activeSellPrice,
        quantity: 1,
        imeis: initialImeis,
        warranty: sanitizeItemWarranty(matchedItem.description),
        lineTotal: initialLineTotal,
        profit: fifo.totalProfit,
        isConsignment: isCsg || undefined,
        consignmentId: matchedItem.consignmentId,
        consignorName: matchedItem.consignorName,
        stockSourceLocation: targetLocationId,
        stockSourceName: locLabel,
        availableImeis: locImeis,
        itemCode: generatedCode,
        unit: 'Pcs',
        discount: 0,
        taxApplied: initialTax,
        batchNo: generatedBatch,
      };

      updateActiveBill((prev) => ({
        ...prev,
        cart: [...prev.cart, newCartItem],
        selectedRowIndex: prev.cart.length,
      }));
    }

    if (soundEnabled) playBarcodeBeep();
    setScannerNotification({
      type: 'success',
      message: `Added: ${matchedItem.name}`,
      subMessage: `${targetLocationId !== MAIN_SHOWROOM_ID ? `[${locLabel}] • ` : ''}${isImeiScan ? `IMEI: ${targetImei} • ` : ''}Price: ${formatCurrency(matchedItem.sellPrice, settings.currency)}`,
    });

    setSearchInput('');
    setIsSearchDropdownOpen(false);
    searchInputRef.current?.focus();
  };

  // Keyboard shortcut listener (capture phase so Ctrl+P / Bangla layout always triggers reliably)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isMinimized) return;

      const target = e.target as HTMLElement;
      const isInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      const keyLower = (e.key || '').toLowerCase();
      const hasCtrl = e.ctrlKey || e.metaKey;

      // F1: Focus & activate the Scan / Search Item bar
      if (e.key === 'F1' || e.code === 'F1') {
        e.preventDefault();
        e.stopPropagation();
        setIsQtyModalOpen(false);
        setIsItemDiscountModalOpen(false);
        setIsAddlChargesModalOpen(false);
        setIsBillDiscountModalOpen(false);
        setIsRemarksModalOpen(false);
        setIsCustomerModalOpen(false);
        setIsBreakupModalOpen(false);
        setIsOtherPaymentsModalOpen(false);
        setIsShortcutsModalOpen(false);
        setIsSettingsModalOpen(false);
        setIsHelpModalOpen(false);
        setIsCompanyModalOpen(false);
        if (searchInput.trim()) {
          setIsSearchDropdownOpen(true);
        }
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }

      // F2: Change Quantity
      if (e.key === 'F2') {
        e.preventDefault();
        if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
          setQtyModalValue(activeBill.cart[activeBill.selectedRowIndex].quantity);
          setIsQtyModalOpen(true);
        } else if (activeBill.cart.length > 0) {
          setQtyModalValue(activeBill.cart[0].quantity);
          updateActiveBill((prev) => ({ ...prev, selectedRowIndex: 0 }));
          setIsQtyModalOpen(true);
        }
        return;
      }

      // F3: Item Discount
      if (e.key === 'F3') {
        e.preventDefault();
        if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
          setItemDiscountValue(activeBill.cart[activeBill.selectedRowIndex].discount.toFixed(3));
          setIsItemDiscountModalOpen(true);
        } else if (activeBill.cart.length > 0) {
          setItemDiscountValue(activeBill.cart[0].discount.toFixed(3));
          updateActiveBill((prev) => ({ ...prev, selectedRowIndex: 0 }));
          setIsItemDiscountModalOpen(true);
        }
        return;
      }

      // F4: Remove Item
      if (e.key === 'F4') {
        e.preventDefault();
        if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
          const removedName = activeBill.cart[activeBill.selectedRowIndex].productName;
          updateActiveBill((prev) => ({
            ...prev,
            cart: prev.cart.filter((_, idx) => idx !== prev.selectedRowIndex),
            selectedRowIndex: prev.cart.length > 1 ? Math.max(0, (prev.selectedRowIndex || 0) - 1) : null,
          }));
          setScannerNotification({
            type: 'warning',
            message: `Removed: ${removedName}`,
          });
        }
        return;
      }

      // F6: Change Unit
      if (e.key === 'F6') {
        e.preventDefault();
        if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
          updateActiveBill((prev) => {
            const currentItem = prev.cart[prev.selectedRowIndex!];
            const currentIdx = UNIT_OPTIONS.indexOf(currentItem.unit);
            const nextUnit = UNIT_OPTIONS[(currentIdx + 1) % UNIT_OPTIONS.length];
            return {
              ...prev,
              cart: prev.cart.map((it, idx) => (idx === prev.selectedRowIndex ? { ...it, unit: nextUnit } : it)),
            };
          });
        }
        return;
      }

      // F8: Additional Charges
      if (e.key === 'F8') {
        e.preventDefault();
        setAddlChargesValue(activeBill.additionalCharges.toFixed(3));
        setIsAddlChargesModalOpen(true);
        return;
      }

      // F9: Bill Discount
      if (e.key === 'F9') {
        e.preventDefault();
        setBillDiscountValue(activeBill.billDiscount.toFixed(3));
        setIsBillDiscountModalOpen(true);
        return;
      }

      // F10: Loyalty Points
      if (e.key === 'F10') {
        e.preventDefault();
        void rsAlert(
          isBn
            ? `লয়ালটি পয়েন্টস:\nগ্রাহক: ${activeBill.customerName || 'সাধারণ ক্রেতা'}\nবর্তমান পয়েন্ট: 120 পয়েন্ট (মূল্য: ${formatCurrency(1.2, settings.currency)})`
            : `Loyalty Points:\nCustomer: ${activeBill.customerName || 'Walk-in Customer'}\nAvailable Balance: 120 Points (Value: ${formatCurrency(1.2, settings.currency)})`,
          isBn ? 'লয়ালটি পয়েন্টস' : 'Loyalty Points'
        );
        return;
      }

      // F11: Focus Customer Search
      if (e.key === 'F11') {
        e.preventDefault();
        setIsCustomerModalOpen(true);
        return;
      }

      // F12: Remarks
      if (e.key === 'F12') {
        e.preventDefault();
        setRemarksValue(activeBill.remarks);
        setIsRemarksModalOpen(true);
        return;
      }

      // Ctrl + P: Save & Print Bill (+ parallel background WhatsApp if customer phone exists)
      if (hasCtrl && (e.code === 'KeyP' || keyLower === 'p')) {
        e.preventDefault();
        e.stopPropagation();
        if (completedInvoice) {
          void dispatchPcPrintAndWhatsApp(completedInvoice);
          return;
        }
        handleSaveAndPrintBill();
        return;
      }

      // Ctrl + N: Save Invoice & Go to Next Bill
      if (hasCtrl && (e.code === 'KeyN' || keyLower === 'n')) {
        e.preventDefault();
        e.stopPropagation();
        handleSaveAndNextBill();
        return;
      }

      // Ctrl + T: New Bill Tab
      if (hasCtrl && (e.code === 'KeyT' || keyLower === 't')) {
        e.preventDefault();
        e.stopPropagation();
        handleAddNewBillTab();
        return;
      }

      // Ctrl + W: Close Active Bill Tab
      if (hasCtrl && (e.code === 'KeyW' || keyLower === 'w')) {
        e.preventDefault();
        e.stopPropagation();
        handleCloseBillTab(activeBill.uid);
        return;
      }

      // Ctrl + F: Full Breakup
      if (hasCtrl && (e.code === 'KeyF' || keyLower === 'f')) {
        e.preventDefault();
        e.stopPropagation();
        setIsBreakupModalOpen(true);
        return;
      }

      // Ctrl + D: Quick Add Customer
      if (hasCtrl && (e.code === 'KeyD' || keyLower === 'd')) {
        e.preventDefault();
        e.stopPropagation();
        setIsCustomerModalOpen(true);
        return;
      }

      // Ctrl + M: Other / Credit Payments
      if (hasCtrl && (e.code === 'KeyM' || keyLower === 'm')) {
        e.preventDefault();
        e.stopPropagation();
        setIsOtherPaymentsModalOpen(true);
        return;
      }

      // Escape: Close topmost modal or search
      if (e.key === 'Escape' && !isInput) {
        if (isSearchDropdownOpen) {
          setIsSearchDropdownOpen(false);
          return;
        }
        if (isBreakupModalOpen) {
          setIsBreakupModalOpen(false);
          return;
        }
        if (isShortcutsModalOpen) {
          setIsShortcutsModalOpen(false);
          return;
        }
        if (isQtyModalOpen) {
          setIsQtyModalOpen(false);
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  });

  // Clear scanner notification timer
  useEffect(() => {
    if (scannerNotification) {
      const timer = setTimeout(() => setScannerNotification(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [scannerNotification]);

  // Tab operations: strictly sequential serial invoice numbers (1001, 1002, 1003...)
  const handleAddNewBillTab = () => {
    const nextSeq = nextInvoiceSeq + tabs.length;
    const newUid = `bill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newTab = createFreshBillTab(newUid, nextSeq);

    setTabs((prev) => [...prev, newTab]);
    setActiveTabUid(newTab.uid);
  };

  const handleCloseBillTab = (uidToClose: string) => {
    if (tabs.length === 1) {
      // Don't delete last tab, just reset its cart and customer data
      updateActiveBill((prev) => ({
        ...prev,
        cart: [],
        customerName: '',
        customerPhone: '',
        customerCpr: '',
        amountReceived: '',
        billDiscount: 0,
        additionalCharges: 0,
        remarks: '',
        selectedRowIndex: null,
      }));
      return;
    }

    const remaining = tabs.filter((t) => t.uid !== uidToClose);
    const resequenced = resequenceTabsWithBase(remaining, nextInvoiceSeq);
    setTabs(resequenced);
    if (activeBill.uid === uidToClose) {
      setActiveTabUid(resequenced[resequenced.length - 1].uid);
    }
  };

  const dispatchPcPrintAndWhatsApp = async (targetInvoice: Invoice) => {
    const phoneToDispatch = (targetInvoice.customerPhone || '').trim();
    const noPopup = isDesktopApp();

    if (!phoneToDispatch) {
      const printRes = await printBillBySettingsSmart(targetInvoice, settings, {
        strictNoPopup: noPopup,
      });
      if (!printRes.printed) {
        setScannerNotification({
          type: 'warning',
          message: isBn
            ? `ইনভয়েস ${targetInvoice.id} সংরক্ষিত হয়েছে (প্রিন্টার সতর্কতা)`
            : `Invoice ${targetInvoice.id} Saved (Printer Warning)`,
          subMessage: printRes.error || (isBn ? 'থার্মাল প্রিন্টার সংযুক্ত নয়।' : 'Silent printer unavailable.'),
        });
        return;
      }
      const printTag =
        printRes.mode === 'electron-silent'
          ? isBn
            ? 'সাইলেন্ট প্রিন্ট সম্পন্ন'
            : 'Silent printed'
          : isBn
          ? 'প্রিন্ট সম্পন্ন'
          : 'Receipt printed';
      setScannerNotification({
        type: 'success',
        message: isBn
          ? `ইনভয়েস ${targetInvoice.id} প্রিন্ট হয়েছে!`
          : `Invoice ${targetInvoice.id} Printed!`,
        subMessage: isBn
          ? `${printTag} • কাস্টমার নম্বর না থাকায় শুধু প্রিন্ট হয়েছে।`
          : `${printTag} • No phone entered — printed only.`,
      });
      return;
    }

    setScannerNotification({
      type: 'success',
      message: isBn
        ? `${targetInvoice.id} প্রিন্ট ও WhatsApp পাঠানো হচ্ছে...`
        : `${targetInvoice.id} Printing & Sending WhatsApp...`,
      subMessage: phoneToDispatch,
    });

    const [printRes, waRes] = await Promise.all([
      printBillBySettingsSmart(targetInvoice, settings, {
        strictNoPopup: noPopup,
      }),
      sendInvoiceViaWhatsAppBackend({
        shopId: effectiveShopId,
        invoice: targetInvoice,
        settings,
        customerPhone: phoneToDispatch,
        backendUrl: settings.whatsappBackendUrl,
      }),
    ]);

    const printTag = !printRes.printed
      ? isBn
        ? `প্রিন্ট সতর্কতা: ${printRes.error || 'প্রিন্টার পাওয়া যায়নি'}`
        : `Print Warning: ${printRes.error || 'Printer unavailable'}`
      : printRes.mode === 'electron-silent'
      ? isBn
        ? 'সাইলেন্ট প্রিন্ট সম্পন্ন'
        : 'Silent printed'
      : isBn
      ? 'প্রিন্ট ট্রিগার হয়েছে'
      : 'Receipt printed';

    if (waRes.success) {
      setScannerNotification({
        type: printRes.printed ? 'success' : 'warning',
        message: printRes.printed
          ? isBn
            ? `${targetInvoice.id} প্রিন্ট ও WhatsApp পাঠানো সম্পন্ন!`
            : `${targetInvoice.id} Printed & Sent to WhatsApp!`
          : isBn
          ? `${targetInvoice.id} WhatsApp সম্পন্ন (প্রিন্টার সতর্কতা)`
          : `${targetInvoice.id} WhatsApp Sent (Print Warning)`,
        subMessage: `${printTag} • ${phoneToDispatch}`,
      });
    } else if (waRes.notConnected) {
      setScannerNotification({
        type: 'warning',
        message: isBn
          ? `${targetInvoice.id} সংরক্ষিত (WhatsApp QR সংযুক্ত নয়)`
          : `${targetInvoice.id} Saved (WhatsApp QR Not Connected)`,
        subMessage: `${printTag} • ${
          isBn
            ? 'Settings → WhatsApp এ গিয়ে QR স্ক্যান করুন।'
            : 'Scan QR in Shop Settings → WhatsApp.'
        }`,
      });
    } else {
      setScannerNotification({
        type: 'warning',
        message: isBn
          ? `${targetInvoice.id} সংরক্ষিত (WhatsApp ব্যর্থ)`
          : `${targetInvoice.id} Saved (WhatsApp Failed)`,
        subMessage: `${printTag} • ${waRes.error || 'Could not send background WhatsApp message.'}`,
      });
    }
  };

  // Unified Sale Checkout Handler (used by Ctrl+P and Ctrl+N)
  const completeCurrentBill = (openPrintModal: boolean = true, confirmedBenefitBankId?: string) => {
    if (isCheckingOutRef.current) return false;

    if (activeBill.cart.length === 0) {
      if (!openPrintModal) {
        // User pressed Ctrl+N or clicked Next Bill with empty cart:
        // Direct jump to next bill without any blocking alert or modal!
        handleAddNewBillTab();
        setCompletedInvoice(null);
        setScannerNotification({
          type: 'success',
          message: isBn ? 'পরবর্তী বিলে যাওয়া হয়েছে' : 'Advanced to Next Bill',
          subMessage: isBn ? 'নতুন কাস্টমার বিল প্রস্তুত।' : 'Ready for next customer.',
        });
        setTimeout(() => searchInputRef.current?.focus(), 80);
        return true;
      }
      if (soundEnabled) playErrorBeep();
      rsAlert(isBn ? 'বিলটি খালি! অনুগ্রহ করে পণ্য যুক্ত করুন।' : 'Bill is empty! Please scan or search products first.', isBn ? 'RS-Studio • পিওএস' : 'RS-Studio • POS');
      return false;
    }

    const previewCashReceived =
      activeBill.amountReceived === ''
        ? activeBill.paymentMode === 'Credit / Due'
          ? 0
          : activeBill.useAdvance
          ? Math.max(0, +(grandTotal - advanceToApply).toFixed(3))
          : grandTotal
        : parseFloat(activeBill.amountReceived) || 0;
    const previewFinalMethod: PaymentMethod =
      activeBill.useAdvance && advanceToApply >= grandTotal
        ? 'Customer Advance'
        : activeBill.paymentMode;
    const previewNetCashPaid = Math.max(0, +Math.min(grandTotal - (activeBill.useAdvance ? advanceToApply : 0), previewCashReceived).toFixed(3));
    if (
      confirmedBenefitBankId === undefined &&
      isBenefitPayPaymentMethod(previewFinalMethod) &&
      previewNetCashPaid > 0.0001
    ) {
      setBenefitPayConfirm({
        amount: previewNetCashPaid,
        initialBankId:
          activeBill.bankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        action: { kind: 'complete_bill', openPrintModal },
      });
      return false;
    }

    isCheckingOutRef.current = true;
    try {
      // Whichever bill is completed, it always receives the next collision-free sequential number in line!
      const finalSeq = nextInvoiceSeq;
      const combinedInvoices = [...invoices, ...getStoredInvoices()];
      const invId = generateUniqueInvoiceId(combinedInvoices, settings);
      const parsedSuffix = parseInt(invId.match(/(\d+)$/)?.[1] || '', 10);
      const resolvedNextSeq = !isNaN(parsedSuffix) ? parsedSuffix + 1 : finalSeq + 1;

      // Deduct advance from customer if used
      if (activeBill.useAdvance && advanceToApply > 0 && matchedCustomer && onUpdateCustomer) {
        const remainingAdvance = Math.max(0, +(customerAdvanceAvailable - advanceToApply).toFixed(3));
        onUpdateCustomer({
          ...matchedCustomer,
          advanceBalance: remainingAdvance,
        });
      }

      const cashReceived =
        activeBill.amountReceived === ''
          ? activeBill.paymentMode === 'Credit / Due'
            ? 0
            : activeBill.useAdvance
            ? Math.max(0, +(grandTotal - advanceToApply).toFixed(3))
            : grandTotal
          : parseFloat(activeBill.amountReceived) || 0;

      const totalPaid = activeBill.useAdvance ? +(cashReceived + advanceToApply).toFixed(3) : cashReceived;
      const clampedPaid = +Math.min(grandTotal, Math.max(0, totalPaid)).toFixed(3);

      const paymentStatus =
        totalPaid >= grandTotal - 0.0001 ? 'Paid' : totalPaid > 0.0001 ? 'Partial' : 'Due';

      const finalMethod: PaymentMethod =
        activeBill.useAdvance && advanceToApply >= grandTotal
          ? 'Customer Advance'
          : activeBill.paymentMode;

      const selectedAgent = activeBill.agentId
        ? fieldAgents.find((a) => a.id === activeBill.agentId)
        : undefined;

      const advanceNote = activeBill.useAdvance && advanceToApply > 0
        ? `[Paid from Customer Advance: ${formatCurrency(advanceToApply, settings.currency)}]`
        : '';
      const baseNotes = activeBill.remarks.trim()
        ? activeBill.remarks.trim()
        : selectedAgent
        ? `Agent: ${selectedAgent.name}`
        : `Salesman: Admin`;
      const combinedNotes = [baseNotes, advanceNote].filter(Boolean).join(' | ');

      const addlCharges = +Math.max(0, Number(activeBill.additionalCharges) || 0).toFixed(3);
      const finalItems: SaleItem[] = activeBill.cart.map((c) => ({
        productId: c.productId,
        productName: c.productName,
        category: c.category,
        buyPrice: c.buyPrice,
        sellPrice: +(Math.max(0, c.sellPrice - (c.discount || 0))).toFixed(3),
        quantity: c.quantity,
        imeis: c.imeis || [],
        lineTotal: c.lineTotal,
        profit: +(c.profit ?? (c.sellPrice - (c.discount || 0) - c.buyPrice) * c.quantity).toFixed(3),
        warranty: sanitizeItemWarranty(c.warranty),
        isService: c.isService || false,
        stockSourceLocation: c.stockSourceLocation || MAIN_SHOWROOM_ID,
        stockSourceName: c.stockSourceName || MAIN_SHOWROOM_LABEL,
        ...(c.isConsignment ? { isConsignment: true } : {}),
        ...(c.consignmentId ? { consignmentId: c.consignmentId } : {}),
        ...(c.consignorName ? { consignorName: c.consignorName } : {}),
      }));
      if (addlCharges > 0) {
        finalItems.push({
          productId: 'custom-charge',
          productName: 'Additional Charges / Service Fee',
          category: 'Services',
          buyPrice: 0,
          sellPrice: addlCharges,
          quantity: 1,
          imeis: [],
          warranty: '',
          lineTotal: addlCharges,
          profit: addlCharges,
          isService: true,
        });
      }

      const invoiceSubtotal = +(grossSubtotal + addlCharges).toFixed(3);
      const billDiscountOnly = +Math.max(0, Number(activeBill.billDiscount) || 0).toFixed(3);

      const nowIso = new Date().toISOString();
      const nonAdvancePaid = Math.max(0, +(clampedPaid - (activeBill.useAdvance ? advanceToApply : 0)).toFixed(3));
      const isCardPaidSale = isCardPaymentMethod(finalMethod) && nonAdvancePaid > 0.0001;
      const effectiveCardDate = (activeBill.cardSettlementDate || '').trim() || formatLocalDateIso(new Date());
      const cardFeeAmt = isCardPaidSale
        ? computeCardFeeAmount(nonAdvancePaid, settings.enableCardFee, settings.cardFeePercent)
        : 0;
      const settlementFields = buildRecordPaymentFields({
        paymentMethod: finalMethod,
        paidAmount: nonAdvancePaid,
        bankAccounts,
        selectedBankId: confirmedBenefitBankId ?? activeBill.bankAccountId,
        dateIso: nowIso,
        cardSettlementDate: isCardPaidSale ? effectiveCardDate : undefined,
        cardFeeAmount: cardFeeAmt,
      });

      const invoice: Invoice = {
        id: invId,
        customerName: activeBill.customerName.trim() || 'Walk-in Customer',
        customerPhone: activeBill.customerPhone.trim() || '',
        date: nowIso,
        deviceId: getDeviceId(),
        createdAt: nowIso,
        updatedAt: nowIso,
        items: finalItems,
        subtotal: invoiceSubtotal,
        discount: billDiscountOnly,
        tax: isVatEnabled ? totalTax : 0,
        vatPricingMode: isVatEnabled ? (isVatExclusive ? 'exclusive' : 'inclusive') : 'none',
        vatRatePercent: isVatEnabled ? vatRate : 0,
        total: grandTotal,
        totalProfit: Math.max(0, +(activeBill.cart.reduce((a, b) => a + (b.profit || 0), 0) + addlCharges - billDiscountOnly).toFixed(3)),
        paymentMethod: finalMethod,
        paymentStatus,
        paidAmount: clampedPaid,
        ...settlementFields,
        ...(isCardPaidSale
          ? {
              cardSettlementDate: effectiveCardDate,
              ...(cardFeeAmt > 0
                ? {
                    cardFeePercent: Number(settings.cardFeePercent) || 0,
                    cardFeeAmount: cardFeeAmt,
                  }
                : {}),
            }
          : {}),
        advanceUsed: activeBill.useAdvance && advanceToApply > 0 ? advanceToApply : undefined,
        termsAndConditions: (settings.warrantyPolicy || settings.defaultTerms || '').trim(),
        notes: combinedNotes,
        ...(selectedAgent ? { agentId: selectedAgent.id, agentName: selectedAgent.name } : {}),
      };

      // Deduct stock across all matching cart rows in inventory cleanly
      const updatedInventory = deductCartItemsFromInventory(
        inventory,
        activeBill.cart,
        invId,
        activeBill.customerPhone.trim()
      );

      const isPcClient = !isMobileDevice();
      const usePcAutoPrintAndSend =
        openPrintModal && isPcClient && settings.ctrlPAutoPrintAndWhatsApp !== false;

      // Never auto-popup InvoiceMaker from App.tsx when POS saves a sale
      onCompleteSale(invoice, updatedInventory, { skipInvoiceMaker: true });

      if (openPrintModal) {
        if (usePcAutoPrintAndSend) {
          // Zero popup modal on PC Ctrl+P: Print immediately & send backend WhatsApp in parallel
          setCompletedInvoice(null);
          if (soundEnabled) playBarcodeBeep();
          void dispatchPcPrintAndWhatsApp(invoice);
        } else {
          setCompletedInvoice(invoice);
        }
      } else {
        // Direct Next Bill: Strictly NO print modal, NO PDF preview modal!
        setCompletedInvoice(null);
        if (soundEnabled) playBarcodeBeep();
        setScannerNotification({
          type: 'success',
          message: isBn ? `ইনভয়েস #${invId} সংরক্ষিত হয়েছে!` : `Invoice ${invId} Saved!`,
          subMessage: isBn ? 'পরবর্তী বিল প্রস্তুত। স্ক্যান বা আইটেম যোগ করুন।' : 'Advanced to next bill. Ready for next customer.',
        });
      }

      // Close completed tab and immediately re-sequence remaining tabs starting from next sequential number
      const nextSeq = resolvedNextSeq;
      const remaining = tabs.filter((t) => t.uid !== activeBill.uid);

      if (remaining.length === 0) {
        const freshTab = createFreshBillTab(`bill-${Date.now()}`, nextSeq);
        setTabs([freshTab]);
        setActiveTabUid(freshTab.uid);
      } else {
        const resequenced = resequenceTabsWithBase(remaining, nextSeq);
        setTabs(resequenced);
        setActiveTabUid(resequenced[0].uid);
      }

      // Automatically focus search input for the next customer
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 80);

      return true;
    } finally {
      setTimeout(() => {
        isCheckingOutRef.current = false;
      }, 300);
    }
  };

  // Save & Print Bill Checkout Handler [Ctrl+P]
  const handleSaveAndPrintBill = () => {
    completeCurrentBill(true);
  };

  // Save & Next Bill Checkout Handler [Ctrl+N]
  const handleSaveAndNextBill = () => {
    completeCurrentBill(false);
  };

  // Send to WhatsApp Checkout Handler
  const handleSendWhatsAppInvoice = async () => {
    if (activeBill.cart.length === 0) {
      if (soundEnabled) playErrorBeep();
      void rsAlert(
        isBn ? 'বিলটি খালি! অনুগ্রহ করে পণ্য যুক্ত করুন।' : 'Bill is empty! Please scan or search products first.',
        isBn ? 'বিল খালি' : 'Empty Bill'
      );
      return;
    }

    const existingPhone = (activeBill.customerPhone || '').trim();
    if (existingPhone) {
      // Customer phone is already set! Auto-copy PNG and launch WhatsApp directly
      setWaTargetPhone(existingPhone);
      setWaCustomerName(activeBill.customerName || 'Walk-in Customer');
      await executeSendWhatsApp(true);
    } else {
      // Open dialog so user can enter customer phone number
      setWaTargetPhone('');
      setWaCustomerName(activeBill.customerName || 'Walk-in Customer');
      setIsWhatsAppModalOpen(true);
    }
  };

  // Helper: Capture Invoice Slip to Canvas
  const captureInvoiceSlipCanvas = async (): Promise<HTMLCanvasElement | null> => {
    if (!invoiceSlipRef.current) return null;
    try {
      const canvas = await html2canvas(invoiceSlipRef.current, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        logging: false,
      });
      return canvas;
    } catch (err) {
      console.warn('html2canvas slip capture error:', err);
      return null;
    }
  };

  // Copy Slip Photo to Clipboard
  const handleCopySlipPhotoOnly = async () => {
    setIsGeneratingSlipPhoto(true);
    try {
      const canvas = await captureInvoiceSlipCanvas();
      if (!canvas) {
        void rsAlert(
          isBn ? 'ইনভয়েস ছবি তৈরি করা যায়নি।' : 'Could not generate invoice photo.',
          isBn ? 'ছবি তৈরি ব্যর্থ' : 'Photo Error'
        );
        return;
      }

      canvas.toBlob(async (blob) => {
        if (!blob) return;
        try {
          await navigator.clipboard.write([
            new ClipboardItem({ 'image/png': blob }),
          ]);
          setScannerNotification({
            type: 'success',
            message: 'Invoice Photo Copied!',
            subMessage: 'Press Ctrl+V in WhatsApp chat to paste',
          });
        } catch {
          const link = document.createElement('a');
          link.download = `Invoice-${activeBill.id}-photo.png`;
          link.href = canvas.toDataURL('image/png');
          link.click();
          setScannerNotification({
            type: 'success',
            message: 'Invoice Photo Downloaded!',
            subMessage: 'Attach downloaded image in WhatsApp',
          });
        }
      }, 'image/png');
    } finally {
      setIsGeneratingSlipPhoto(false);
    }
  };

  // Download Slip Photo Only
  const handleDownloadSlipPhotoOnly = async () => {
    setIsGeneratingSlipPhoto(true);
    try {
      const canvas = await captureInvoiceSlipCanvas();
      if (!canvas) return;
      const link = document.createElement('a');
      link.download = `Invoice-${activeBill.id}-photo.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      setScannerNotification({
        type: 'success',
        message: 'Invoice Photo Downloaded!',
        subMessage: 'Saved to your device',
      });
    } finally {
      setIsGeneratingSlipPhoto(false);
    }
  };

  // Execute WhatsApp Invoice Dispatch (Photo + Message)
  const executeSendWhatsApp = async (saveSale: boolean, confirmedBenefitBankId?: string) => {
    if (isCheckingOutRef.current) return;
    const rawPhone = waTargetPhone.trim() || activeBill.customerPhone.trim();
    if (!rawPhone) {
      void rsAlert(
        isBn
          ? 'অনুগ্রহ করে কাস্টমারের WhatsApp মোবাইল নম্বর লিখুন।'
          : 'Please enter customer WhatsApp mobile number.',
        isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'
      );
      return;
    }

    const previewCashReceived =
      activeBill.amountReceived === ''
        ? activeBill.paymentMode === 'Credit / Due'
          ? 0
          : activeBill.useAdvance
          ? Math.max(0, +(grandTotal - advanceToApply).toFixed(3))
          : grandTotal
        : parseFloat(activeBill.amountReceived) || 0;
    const previewFinalMethod: PaymentMethod =
      activeBill.useAdvance && advanceToApply >= grandTotal
        ? 'Customer Advance'
        : activeBill.paymentMode;
    const previewNetCashPaid = Math.max(0, +Math.min(grandTotal - (activeBill.useAdvance ? advanceToApply : 0), previewCashReceived).toFixed(3));
    if (
      saveSale &&
      confirmedBenefitBankId === undefined &&
      isBenefitPayPaymentMethod(previewFinalMethod) &&
      previewNetCashPaid > 0.0001
    ) {
      setBenefitPayConfirm({
        amount: previewNetCashPaid,
        initialBankId:
          activeBill.bankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        action: { kind: 'whatsapp', saveSale },
      });
      return;
    }

    isCheckingOutRef.current = true;
    setIsGeneratingSlipPhoto(true);

    try {
      const finalCustomerName = waCustomerName.trim() || activeBill.customerName.trim() || 'Walk-in Customer';
      const finalSeq = nextInvoiceSeq;
      const combinedInvoices = [...invoices, ...getStoredInvoices()];
      const finalInvId = saveSale
        ? generateUniqueInvoiceId(combinedInvoices, settings)
        : `INV-${new Date().getFullYear()}-${String(finalSeq).padStart(4, '0')}`;
      const parsedSuffix = parseInt(finalInvId.match(/(\d+)$/)?.[1] || '', 10);
      const resolvedNextSeq = !isNaN(parsedSuffix) ? parsedSuffix + 1 : finalSeq + 1;

      const cashReceived =
        activeBill.amountReceived === ''
          ? activeBill.paymentMode === 'Credit / Due'
            ? 0
            : activeBill.useAdvance
            ? Math.max(0, +(grandTotal - advanceToApply).toFixed(3))
            : grandTotal
          : parseFloat(activeBill.amountReceived) || 0;

      const totalPaid = activeBill.useAdvance ? +(cashReceived + advanceToApply).toFixed(3) : cashReceived;
      const clampedPaid = +Math.min(grandTotal, Math.max(0, totalPaid)).toFixed(3);

      const paymentStatus =
        totalPaid >= grandTotal - 0.0001 ? 'Paid' : totalPaid > 0.0001 ? 'Partial' : 'Due';

      const finalMethod: PaymentMethod =
        activeBill.useAdvance && advanceToApply >= grandTotal
          ? 'Customer Advance'
          : activeBill.paymentMode;

      const selectedAgent = activeBill.agentId
        ? fieldAgents.find((a) => a.id === activeBill.agentId)
        : undefined;

      const advanceNote = activeBill.useAdvance && advanceToApply > 0
        ? `[Paid from Customer Advance: ${formatCurrency(advanceToApply, settings.currency)}]`
        : '';
      const baseNotes = activeBill.remarks.trim()
        ? activeBill.remarks.trim()
        : selectedAgent
        ? `Agent: ${selectedAgent.name}`
        : `Salesman: Admin`;
      const combinedNotes = [baseNotes, advanceNote].filter(Boolean).join(' | ');

      const waAddlCharges = +Math.max(0, Number(activeBill.additionalCharges) || 0).toFixed(3);
      const waFinalItems: SaleItem[] = activeBill.cart.map((c) => ({
        productId: c.productId,
        productName: c.productName,
        category: c.category,
        buyPrice: c.buyPrice,
        sellPrice: +(Math.max(0, c.sellPrice - (c.discount || 0))).toFixed(3),
        quantity: c.quantity,
        imeis: c.imeis || [],
        warranty: sanitizeItemWarranty(c.warranty),
        lineTotal: c.lineTotal,
        profit: +(c.profit ?? (c.sellPrice - (c.discount || 0) - c.buyPrice) * c.quantity).toFixed(3),
        isService: c.isService || false,
        stockSourceLocation: c.stockSourceLocation || MAIN_SHOWROOM_ID,
        stockSourceName: c.stockSourceName || MAIN_SHOWROOM_LABEL,
        ...(c.isConsignment ? { isConsignment: true } : {}),
        ...(c.consignmentId ? { consignmentId: c.consignmentId } : {}),
        ...(c.consignorName ? { consignorName: c.consignorName } : {}),
      }));
      if (waAddlCharges > 0) {
        waFinalItems.push({
          productId: 'custom-charge',
          productName: 'Additional Charges / Service Fee',
          category: 'Services',
          buyPrice: 0,
          sellPrice: waAddlCharges,
          quantity: 1,
          imeis: [],
          warranty: '',
          lineTotal: waAddlCharges,
          profit: waAddlCharges,
          isService: true,
        });
      }
      const waSubtotal = +(grossSubtotal + waAddlCharges).toFixed(3);
      const waBillDiscount = +Math.max(0, Number(activeBill.billDiscount) || 0).toFixed(3);

      const waNowIso = new Date().toISOString();
      const waNonAdvancePaid = Math.max(0, +(clampedPaid - (activeBill.useAdvance ? advanceToApply : 0)).toFixed(3));
      const isWaCardPaidSale = isCardPaymentMethod(finalMethod) && waNonAdvancePaid > 0.0001;
      const waEffectiveCardDate = (activeBill.cardSettlementDate || '').trim() || formatLocalDateIso(new Date());
      const waCardFeeAmt = isWaCardPaidSale
        ? computeCardFeeAmount(waNonAdvancePaid, settings.enableCardFee, settings.cardFeePercent)
        : 0;
      const waSettlementFields = buildRecordPaymentFields({
        paymentMethod: finalMethod,
        paidAmount: waNonAdvancePaid,
        bankAccounts,
        selectedBankId: confirmedBenefitBankId ?? activeBill.bankAccountId,
        dateIso: waNowIso,
        cardSettlementDate: isWaCardPaidSale ? waEffectiveCardDate : undefined,
        cardFeeAmount: waCardFeeAmt,
      });

      const finalInvoiceObj: Invoice = {
        id: finalInvId,
        customerName: finalCustomerName,
        customerPhone: rawPhone,
        date: waNowIso,
        deviceId: getDeviceId(),
        createdAt: waNowIso,
        updatedAt: waNowIso,
        items: waFinalItems,
        subtotal: waSubtotal,
        discount: waBillDiscount,
        tax: isVatEnabled ? totalTax : 0,
        vatPricingMode: isVatEnabled ? (isVatExclusive ? 'exclusive' : 'inclusive') : 'none',
        vatRatePercent: isVatEnabled ? vatRate : 0,
        total: grandTotal,
        totalProfit: Math.max(0, +(activeBill.cart.reduce((a, b) => a + (b.profit || 0), 0) + waAddlCharges - waBillDiscount).toFixed(3)),
        paymentMethod: finalMethod,
        paymentStatus,
        paidAmount: clampedPaid,
        ...waSettlementFields,
        ...(isWaCardPaidSale
          ? {
              cardSettlementDate: waEffectiveCardDate,
              ...(waCardFeeAmt > 0
                ? {
                    cardFeePercent: Number(settings.cardFeePercent) || 0,
                    cardFeeAmount: waCardFeeAmt,
                  }
                : {}),
            }
          : {}),
        advanceUsed: activeBill.useAdvance && advanceToApply > 0 ? advanceToApply : undefined,
        termsAndConditions: (settings.warrantyPolicy || settings.defaultTerms || '').trim(),
        notes: combinedNotes,
        ...(selectedAgent ? { agentId: selectedAgent.id, agentName: selectedAgent.name } : {}),
      };

      // 1. Instantly dispatch via high-performance WhatsApp Dispatcher (< 15ms)
      const dispatchRes = await dispatchWhatsAppInvoice(finalInvoiceObj, settings, rawPhone, 'desktop');

      // 2. Save sale if toggle is enabled
      if (saveSale) {
        // Deduct advance from customer ONLY when sale is actually saved
        if (activeBill.useAdvance && advanceToApply > 0 && matchedCustomer && onUpdateCustomer) {
          const remainingAdvance = Math.max(0, +(customerAdvanceAvailable - advanceToApply).toFixed(3));
          onUpdateCustomer({
            ...matchedCustomer,
            advanceBalance: remainingAdvance,
          });
        }

        const updatedInventory = deductCartItemsFromInventory(
          inventory,
          activeBill.cart,
          finalInvId,
          rawPhone
        );

        onCompleteSale(finalInvoiceObj, updatedInventory);

        // Close completed tab and immediately re-sequence remaining tabs starting from next sequential number
        const nextSeq = resolvedNextSeq;
        const remaining = tabs.filter((t) => t.uid !== activeBill.uid);
        if (remaining.length === 0) {
          const freshTab = createFreshBillTab(`bill-${Date.now()}`, nextSeq);
          setTabs([freshTab]);
          setActiveTabUid(freshTab.uid);
        } else {
          const resequenced = resequenceTabsWithBase(remaining, nextSeq);
          setTabs(resequenced);
          setActiveTabUid(resequenced[0].uid);
        }
      } else {
        updateActiveBill((prev) => ({
          ...prev,
          customerPhone: rawPhone,
          customerName: finalCustomerName,
        }));
      }

      setIsWhatsAppModalOpen(false);
      if (soundEnabled) playBarcodeBeep();
      setScannerNotification({
        type: 'success',
        message: 'WhatsApp Invoice Dispatched!',
        subMessage: dispatchRes.copiedToClipboard
          ? (dispatchRes.isMobile
              ? `Sent to ${rawPhone}. Long-press in WhatsApp to paste photo!`
              : `Sent to ${rawPhone}. Press Ctrl+V in chat to paste photo!`)
          : `Sent to ${rawPhone}. WhatsApp opened!`,
      });
    } finally {
      setIsGeneratingSlipPhoto(false);
      setTimeout(() => {
        isCheckingOutRef.current = false;
      }, 300);
    }
  };

  const handleClosePOS = async () => {
    const hasItems = activeBill.cart.length > 0 || tabs.some((t) => t.cart.length > 0);
    if (hasItems) {
      const confirmed = await rsConfirm(
        isBn
          ? 'পিওএস কার্টে পণ্য রয়েছে। আপনি কি নিশ্চিত যে পিওএস সম্পূর্ণ বন্ধ করতে চান? (অসম্পূর্ণ ড্রাফট মুছে যাবে)'
          : 'You have active items in your POS cart. Are you sure you want to close POS completely? (Unsaved cart will be cleared)',
        isBn ? 'পিওএস বন্ধ নিশ্চিতকরণ' : 'Close POS Confirmation',
        true
      );
      if (!confirmed) return;
    }
    if (onClose) onClose();
  };

  // If minimized, display floating dock icon
  if (isMinimized) {
    return (
      <div className="fixed bottom-4 right-4 z-50 bg-slate-900/95 backdrop-blur-md text-white rounded-2xl shadow-2xl border border-slate-700/80 p-3 sm:p-3.5 flex items-center gap-3 animate-in fade-in slide-in-from-bottom duration-200 select-none">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shrink-0 shadow-md">
          <Barcode className="w-5 h-5" />
        </div>
        <div>
          <div className="text-xs font-bold text-white flex items-center gap-2">
            <span>Sales POS ({activeBill.id})</span>
            <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.2 rounded font-mono font-bold">
              {tabs.length > 1 ? `${tabs.length} Bills` : 'Active'}
            </span>
          </div>
          <div className="text-[11px] text-slate-300 font-mono">
            Total: {grandTotal.toFixed(3)} {currencySymbol} ({totalItemCount} items)
          </div>
        </div>
        <div className="flex items-center gap-1.5 ml-2">
          <button
            type="button"
            onClick={() => handleSetMinimized(false)}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-black text-xs rounded-xl cursor-pointer shadow-xs transition-colors flex items-center gap-1.5"
            title={isBn ? 'পিওএস উইন্ডো খুলুন' : 'Restore POS Window'}
          >
            <span>{isBn ? 'রিস্টোর' : 'Restore'}</span>
          </button>
          <button
            type="button"
            onClick={handleClosePOS}
            className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-400 hover:text-rose-400 transition-colors cursor-pointer"
            title={isBn ? 'পিওএস বন্ধ করুন (X)' : 'Close POS completely (X)'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-1 sm:p-2.5 select-none overflow-hidden overflow-x-hidden font-sans"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 10px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 10px)',
      }}
    >
      {/* Prominent Floating Status Banner for Print + WhatsApp & Scan Alerts */}
      {scannerNotification && (
        <div
          className={`fixed bottom-5 right-5 z-[110] max-w-sm rounded-xl px-4 py-3 shadow-2xl border-2 text-xs flex items-start gap-2.5 animate-in fade-in slide-in-from-bottom-3 ${
            scannerNotification.type === 'success'
              ? 'bg-emerald-950/95 text-white border-emerald-400'
              : scannerNotification.type === 'error'
              ? 'bg-rose-950/95 text-white border-rose-400'
              : 'bg-amber-950/95 text-white border-amber-400'
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="font-black text-[12.5px] leading-snug">{scannerNotification.message}</div>
            {scannerNotification.subMessage && (
              <div className="text-[11px] opacity-90 mt-0.5 break-words">{scannerNotification.subMessage}</div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setScannerNotification(null)}
            className="p-0.5 rounded hover:bg-white/15 shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {/* WINDOW CONTAINER - Exactly Styled after User's Photo */}
      <div
        className={`bg-white shadow-2xl flex flex-col border border-slate-300 transition-all duration-150 overflow-hidden ${
          isWindowMaximized
            ? 'w-full h-full rounded-none'
            : 'w-full h-full max-w-[1780px] max-h-[98vh] rounded-xl sm:rounded-2xl'
        }`}
      >
        {/* =====================================================================
            1. TOP WINDOW BAR (Logo, Menu, Support Hotline, Window Controls)
            ===================================================================== */}
        <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 sm:py-1.5 flex items-center justify-between text-xs text-slate-700 shrink-0">
          {/* Left: Flame Icon + Menu Links */}
          <div className="flex items-center gap-3">
            {/* Flame/Company Icon */}
            <div className="w-5 h-5 rounded-md bg-gradient-to-tr from-amber-500 via-rose-500 to-red-600 text-white flex items-center justify-center shadow-xs">
              <Zap className="w-3.5 h-3.5 fill-white" />
            </div>

            {/* Menu Links */}
            <div className="hidden sm:flex items-center gap-2.5 text-[11.5px] font-medium text-slate-600">
              <button
                type="button"
                onClick={() => setIsCompanyModalOpen(true)}
                className="hover:text-blue-700 cursor-pointer"
              >
                Company
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setIsHelpModalOpen(true)}
                className="hover:text-blue-700 cursor-pointer"
              >
                Help
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() =>
                  void rsAlert(
                    `POS System Version 2.4.0\nRetail POS Edition\nReady for Barcode Guns & Thermal Printers`,
                    'POS System Info'
                  )
                }
                className="hover:text-blue-700 cursor-pointer"
              >
                Versions
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setIsShortcutsModalOpen(true)}
                className="hover:text-blue-700 font-semibold cursor-pointer text-indigo-700"
              >
                Shortcuts
              </button>
              <button
                type="button"
                onClick={() => {
                  if (soundEnabled) playBarcodeBeep();
                  setScannerNotification({
                    type: 'success',
                    message: 'POS Terminal Refreshed',
                  });
                }}
                className="text-slate-500 hover:text-slate-800 p-0.5 cursor-pointer ml-1"
                title="Refresh POS"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Center: Call / Chat Support */}
          <div className="flex items-center gap-2 text-[11px] text-slate-700">
            <span className="hidden sm:inline font-medium text-slate-500">Call / Chat Support:</span>
            <a
              href={`https://wa.me/${formatWhatsAppPhoneNumber(settings.phone || '34392298')}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 font-bold text-blue-700 hover:text-blue-900 bg-blue-50/90 hover:bg-blue-100 px-2 py-0.5 rounded border border-blue-200 transition-colors shadow-2xs"
              title={`Call or WhatsApp: ${settings.phone || '34392298'}`}
            >
              <Phone className="w-3.5 h-3.5 text-emerald-600 fill-emerald-600" />
              <span>{settings.phone || '34392298'}</span>
            </a>
            <span className="text-slate-300 hidden md:inline">|</span>
            <a
              href={`https://wa.me/${formatWhatsAppPhoneNumber(settings.phone || '34392298')}`}
              target="_blank"
              rel="noreferrer"
              className="hidden md:flex text-emerald-700 hover:text-emerald-900 bg-emerald-50/90 hover:bg-emerald-100 px-2.5 py-0.5 rounded border border-emerald-200 items-center gap-1.5 text-[11px] font-bold transition-colors shadow-2xs"
              title={`Shop Support WhatsApp: ${settings.phone || '34392298'}`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>Shop Hotline: {settings.phone || '34392298'}</span>
            </a>
          </div>

          {/* Right: Window Controls */}
          <div className="flex items-center gap-1">
            {/* Sound Toggle */}
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-200 cursor-pointer"
              title={soundEnabled ? 'Beep Sound ON' : 'Muted'}
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>

            {/* Settings */}
            <button
              type="button"
              onClick={() => setIsSettingsModalOpen(true)}
              className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-200 cursor-pointer"
              title="POS Settings"
            >
              <SettingsIcon className="w-3.5 h-3.5" />
            </button>

            {/* Minimize (—) */}
            <button
              type="button"
              onClick={() => handleSetMinimized(true)}
              className="w-8 h-8 sm:w-7 sm:h-7 min-w-[32px] min-h-[32px] rounded-lg bg-amber-100/90 hover:bg-amber-200 text-amber-950 font-black text-sm flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95"
              title={isBn ? 'মিনিমাইজ করুন (—)' : 'Minimize Window (—)'}
            >
              —
            </button>

            {/* Maximize / Restore */}
            <button
              type="button"
              onClick={() => setIsWindowMaximized(!isWindowMaximized)}
              className="w-8 h-8 sm:w-7 sm:h-7 min-w-[32px] min-h-[32px] rounded-lg bg-slate-200/80 hover:bg-slate-300 text-slate-700 flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95"
              title={isWindowMaximized ? 'Restore Window' : 'Maximize'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            {/* Close (X) */}
            <button
              type="button"
              onClick={handleClosePOS}
              className="w-8 h-8 sm:w-7 sm:h-7 min-w-[32px] min-h-[32px] rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold flex items-center justify-center transition-all cursor-pointer shadow-2xs active:scale-95"
              title={isBn ? 'পিওএস বন্ধ করুন (X)' : 'Close POS [Esc]'}
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* =====================================================================
            2. TABS BAR: Multi-Bill Tabs (#6346, + New Bill [Ctrl+T])
            ===================================================================== */}
        <div className="bg-slate-100 border-b border-slate-200 px-3 pt-2 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {sortedTabs.map((tab) => {
              const isActive = tab.uid === activeBill.uid;
              return (
                <div
                  key={tab.uid}
                  onClick={() => setActiveTabUid(tab.uid)}
                  className={`px-3 py-1.5 rounded-t-lg text-xs font-bold flex items-center gap-2 cursor-pointer transition-colors border-t-2 ${
                    isActive
                      ? 'bg-white text-slate-900 border-t-blue-600 border-x border-slate-200 shadow-2xs'
                      : 'bg-slate-200/80 hover:bg-slate-200 text-slate-600 border-t-transparent'
                  }`}
                >
                  <span>{tab.id}</span>
                  <span className="text-[10px] text-slate-400 font-normal">Ctrl+W</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCloseBillTab(tab.uid);
                    }}
                    className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-slate-100 cursor-pointer"
                    title="Close Bill"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            {/* + New Bill [Ctrl+T] */}
            <button
              type="button"
              onClick={handleAddNewBillTab}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-blue-700 hover:bg-white/80 cursor-pointer flex items-center gap-1 border border-dashed border-slate-300 transition-colors"
              title="New Bill Tab [Ctrl+T]"
            >
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span>+ New Bill [Ctrl+T]</span>
            </button>
          </div>

          {/* Quick Notification Toast */}
          {scannerNotification && (
            <div
              className={`text-xs px-2.5 py-1 rounded-md font-medium border flex items-center gap-1.5 animate-in fade-in ${
                scannerNotification.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : scannerNotification.type === 'error'
                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              <span className="font-bold">{scannerNotification.message}</span>
              {scannerNotification.subMessage && (
                <span className="text-[10.5px] opacity-80">({scannerNotification.subMessage})</span>
              )}
            </div>
          )}
        </div>

        {/* =====================================================================
            3. MAIN BODY SPLIT: Left (Billing Grid) & Right (Sidebar Controls)
            ===================================================================== */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-y-auto lg:overflow-hidden bg-slate-50">
          {/* -----------------------------------------------------------------
              LEFT COLUMN (9 cols): Search + Spreadsheet Table + 8 Function Keys
              ----------------------------------------------------------------- */}
          <div className="lg:col-span-9 flex flex-col min-h-0 bg-white border-r border-slate-200">
            {/* Search Input Bar */}
            <div className="p-2 border-b border-slate-200 bg-white relative">
              <div className="relative">
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchInput}
                  onChange={(e) => {
                    setSearchInput(e.target.value);
                    setIsSearchDropdownOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (searchResults.length > 0) {
                        handleBarcodeOrItemAdd('', searchResults[0]);
                      } else {
                        handleBarcodeOrItemAdd(searchInput);
                      }
                    }
                  }}
                  onFocus={() => {
                    if (searchInput.trim()) setIsSearchDropdownOpen(true);
                  }}
                  placeholder="Scan or search by item code, model no or item name"
                  className="w-full pl-3 pr-28 sm:pr-24 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-medium placeholder-slate-400"
                />

                <div className="absolute right-2 top-2 flex items-center gap-1.5">
                  <kbd
                    onClick={() => {
                      searchInputRef.current?.focus();
                      searchInputRef.current?.select();
                    }}
                    className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[10px] font-bold cursor-pointer"
                    title="Press F1 to focus Scan / Search bar"
                  >
                    F1
                  </kbd>

                  {/* Cart items count indicator on mobile */}
                  {activeBill.cart.length > 0 && (
                    <span className="lg:hidden text-[10.5px] font-bold text-blue-700 bg-blue-100 px-1.5 py-0.5 rounded font-mono">
                      {totalQuantityCount} Qty
                    </span>
                  )}

                  {/* Camera Scanner Trigger */}
                  <button
                    type="button"
                    onClick={() => setIsCameraScannerOpen(true)}
                    className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-blue-600 cursor-pointer"
                    title="Camera Scanner"
                  >
                    <Camera className="w-4 h-4" />
                  </button>

                  {/* Search Icon */}
                  <button
                    type="button"
                    onClick={() => {
                      if (searchResults.length > 0) {
                        handleBarcodeOrItemAdd('', searchResults[0]);
                      } else {
                        handleBarcodeOrItemAdd(searchInput);
                      }
                    }}
                    className="p-1 text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Autocomplete Dropdown */}
              {isSearchDropdownOpen && searchResults.length > 0 && (
                <div className="absolute left-2 right-2 top-full mt-1 bg-white rounded-xl shadow-2xl border border-slate-200 z-50 max-h-72 overflow-y-auto divide-y divide-slate-100">
                  <div className="p-1.5 bg-slate-50 text-[10.5px] font-bold text-slate-500 flex justify-between">
                    <span>MATCHING PRODUCTS ({searchResults.length})</span>
                    <span>Click or Press Enter to Add</span>
                  </div>
                  {searchResults.map((item) => {
                    const mainQty = getItemMainShowroomQty(item);
                    const gdwQty = getItemGodownTotal(item);
                    return (
                      <div
                        key={item.id}
                        onClick={() => handleBarcodeOrItemAdd('', item)}
                        className="p-2.5 hover:bg-blue-50/80 cursor-pointer flex items-center justify-between text-xs transition-colors"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="font-bold text-slate-900 truncate">{item.name}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-purple-700">Code: {item.barcode || item.id}</span>
                            <span>•</span>
                            <span className="text-slate-600">{item.category}</span>
                            {item.imeiList?.length > 0 && (
                              <span className="text-emerald-700 font-semibold">• {item.imeiList.length} IMEIs</span>
                            )}
                            {gdwQty > 0 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono font-bold text-[10px]">
                                <Warehouse className="w-2.5 h-2.5" />
                                <span className={mainQty === 0 ? 'text-amber-700' : ''}>Main: {mainQty}</span>
                                <span>•</span>
                                <span>GDW: {gdwQty}</span>
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-blue-700 font-mono">
                            {formatCurrency(item.sellPrice, settings.currency)}
                          </div>
                          <div className="text-[10.5px] text-slate-400 font-mono">
                            Stock: <strong className={item.stockQuantity > 0 ? 'text-slate-700' : 'text-rose-600'}>{item.stockQuantity}</strong>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* SPREADSHEET BILLING TABLE */}
            <div className="flex-1 min-h-[260px] sm:min-h-[300px] lg:min-h-0 max-h-[460px] lg:max-h-none overflow-y-auto overflow-x-auto bg-white border-b border-slate-200">
              <table className="w-full min-w-[700px] lg:min-w-full text-left text-xs border-collapse">
                {/* Table Header */}
                <thead className="bg-slate-100 text-slate-600 font-bold border-b border-slate-200 sticky top-0 z-10 text-[11px] select-none">
                  <tr>
                    <th className="p-2.5 w-10 text-center border-r border-slate-200">#</th>
                    <th className="p-2.5 w-32 border-r border-slate-200">ITEM CODE</th>
                    <th className="p-2.5 border-r border-slate-200">ITEM NAME</th>
                    <th className="p-2.5 w-20 text-center border-r border-slate-200">QTY</th>
                    <th className="p-2.5 w-16 text-center border-r border-slate-200">UNIT</th>
                    <th className="p-2.5 w-32 text-right border-r border-slate-200">
                      PRICE/UNIT ({currencySymbol})
                      <div className="text-[9.5px] font-normal text-slate-400">Without Tax</div>
                    </th>
                    <th className="p-2.5 w-24 text-right border-r border-slate-200">DISCOUNT ({currencySymbol})</th>
                    <th className="p-2.5 w-24 text-right border-r border-slate-200">TAX APPLIED ({currencySymbol})</th>
                    <th className="p-2.5 w-28 text-center border-r border-slate-200">BATCH NO.</th>
                    <th className="p-2.5 w-32 text-right">TOTAL ({currencySymbol})</th>
                  </tr>
                </thead>

                {/* Table Body */}
                <tbody className="divide-y divide-slate-200 text-slate-700 font-medium">
                  {activeBill.cart.length === 0 ? (
                    // Empty rows placeholder for spreadsheet look (like the photo)
                    <>
                      {Array.from({ length: 14 }).map((_, idx) => (
                        <tr key={idx} className={`h-8 hover:bg-slate-50/50 ${idx >= 6 ? 'hidden lg:table-row' : ''}`}>
                          <td className="p-2 text-center text-slate-300 text-[10.5px] border-r border-slate-100">
                            {idx === 0 ? '1' : ''}
                          </td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2 border-r border-slate-100 text-slate-400 font-medium text-xs">
                            {idx === 0 && 'Click search above or scan barcode to add items...'}
                          </td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2 border-r border-slate-100"></td>
                          <td className="p-2"></td>
                        </tr>
                      ))}
                    </>
                  ) : (
                    activeBill.cart.map((item, index) => {
                      const isSelected = activeBill.selectedRowIndex === index;
                      const itemTotal = item.lineTotal;

                      const isFromGodown = Boolean(item.stockSourceLocation && item.stockSourceLocation !== MAIN_SHOWROOM_ID);
                      const sourceName = item.stockSourceName || getLocationLabel(item.stockSourceLocation, godowns);

                      return (
                        <tr
                          key={`${item.productId}-${item.stockSourceLocation || MAIN_SHOWROOM_ID}-${index}`}
                          onClick={() => updateActiveBill((prev) => ({ ...prev, selectedRowIndex: index }))}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-50/90 border-y-2 border-blue-400 font-semibold'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          {/* Row Index */}
                          <td className="p-2 sm:p-2.5 text-center border-r border-slate-200 text-slate-400 font-mono text-[11px]">
                            {index + 1}
                          </td>

                          {/* Item Code */}
                          <td className="p-2 sm:p-2.5 border-r border-slate-200 font-mono text-[11.5px] text-purple-700 font-bold">
                            {item.itemCode}
                          </td>

                          {/* Item Name + Source Location Badge + Optional Warranty */}
                          <td className="p-2 sm:p-2.5 border-r border-slate-200">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900 leading-tight text-xs sm:text-sm">{item.productName}</span>
                              {!item.isService && (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9.5px] font-bold border ${
                                    isFromGodown
                                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  }`}
                                >
                                  <Warehouse className="w-2.5 h-2.5" />
                                  <span>{sourceName}</span>
                                </span>
                              )}
                            </div>
                            {item.imeis && item.imeis.length > 0 && (
                              <div className="text-[10px] text-indigo-700 font-mono mt-0.5 font-semibold">
                                IMEI: {item.imeis.join(', ')}
                              </div>
                            )}
                            <div
                              className="mt-1 flex items-center gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                                {isBn ? 'ওয়ারেন্টি:' : 'Warranty:'}
                              </span>
                              <input
                                type="text"
                                value={item.warranty || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  updateActiveBill((prev) => ({
                                    ...prev,
                                    cart: prev.cart.map((it, idx) =>
                                      idx === index ? { ...it, warranty: val } : it
                                    ),
                                  }));
                                }}
                                placeholder={isBn ? 'ঐচ্ছিক (খালি = প্রিন্ট হবে না)' : 'Optional (blank = none)'}
                                className="flex-1 min-w-[110px] text-[10.5px] px-1.5 py-0.5 bg-white border border-slate-200 focus:border-blue-400 rounded text-emerald-800 font-medium outline-none"
                              />
                            </div>
                          </td>

                          {/* Qty with touch buttons */}
                          <td className="p-2 sm:p-2.5 text-center border-r border-slate-200">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateCartRowQuantity(index, Math.max(1, item.quantity - 1));
                                }}
                                className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-bold sm:hidden cursor-pointer"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="1"
                                value={item.quantity}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => {
                                  updateCartRowQuantity(index, parseInt(e.target.value) || 1);
                                }}
                                className="w-10 sm:w-12 text-center font-bold text-slate-900 bg-white border border-slate-300 rounded py-0.5 text-xs"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateCartRowQuantity(index, item.quantity + 1);
                                }}
                                className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-bold sm:hidden cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </td>

                          {/* Unit */}
                          <td className="p-2 sm:p-2.5 text-center border-r border-slate-200 text-slate-600 text-[11px]">
                            {item.unit}
                          </td>

                          {/* Price/Unit */}
                          <td className="p-2 sm:p-2.5 text-right border-r border-slate-200 font-mono font-bold text-slate-800">
                            {item.sellPrice.toFixed(3)}
                          </td>

                          {/* Discount */}
                          <td className="p-2 sm:p-2.5 text-right border-r border-slate-200 font-mono text-slate-600">
                            {item.discount > 0 ? (
                              <span className="text-amber-700 font-bold">-{item.discount.toFixed(3)}</span>
                            ) : (
                              '0.000'
                            )}
                          </td>

                          {/* Tax Applied */}
                          <td className="p-2 sm:p-2.5 text-right border-r border-slate-200 font-mono text-slate-500">
                            {item.taxApplied.toFixed(3)}
                          </td>

                          {/* Batch No */}
                          <td className="p-2 sm:p-2.5 text-center border-r border-slate-200 font-mono text-[11px] text-slate-600">
                            {item.batchNo}
                          </td>

                          {/* Total & Quick Remove */}
                          <td className="p-2 sm:p-2.5 text-right font-mono font-black text-blue-900">
                            <div className="flex items-center justify-end gap-1.5">
                              <span>{itemTotal.toFixed(3)}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const removed = item.productName;
                                  updateActiveBill((prev) => ({
                                    ...prev,
                                    cart: prev.cart.filter((_, idx) => idx !== index),
                                    selectedRowIndex: prev.cart.length > 1 ? Math.max(0, (prev.selectedRowIndex || 0) - 1) : null,
                                  }));
                                  setScannerNotification({
                                    type: 'warning',
                                    message: `Removed: ${removed}`,
                                  });
                                }}
                                className="p-1 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                                title="Remove item"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* 8 BOTTOM FUNCTION KEYS BAR - Light Blue Buttons (Exact Match to Photo) */}
            <div className="p-1.5 sm:p-2.5 bg-slate-100 border-t border-slate-200 shrink-0">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
                {/* Row 1 */}
                <button
                  type="button"
                  onClick={() => {
                    if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
                      setQtyModalValue(activeBill.cart[activeBill.selectedRowIndex].quantity);
                      setIsQtyModalOpen(true);
                    } else if (activeBill.cart.length > 0) {
                      setQtyModalValue(activeBill.cart[0].quantity);
                      updateActiveBill((prev) => ({ ...prev, selectedRowIndex: 0 }));
                      setIsQtyModalOpen(true);
                    } else {
                      void rsAlert('Please select or add an item first.', 'Select Item');
                    }
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Change Quantity [F2]</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
                      setItemDiscountValue(activeBill.cart[activeBill.selectedRowIndex].discount.toFixed(3));
                      setIsItemDiscountModalOpen(true);
                    } else if (activeBill.cart.length > 0) {
                      setItemDiscountValue(activeBill.cart[0].discount.toFixed(3));
                      updateActiveBill((prev) => ({ ...prev, selectedRowIndex: 0 }));
                      setIsItemDiscountModalOpen(true);
                    } else {
                      void rsAlert('Please select an item first.', 'Select Item');
                    }
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Item Discount [F3]</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
                      const removed = activeBill.cart[activeBill.selectedRowIndex].productName;
                      updateActiveBill((prev) => ({
                        ...prev,
                        cart: prev.cart.filter((_, idx) => idx !== prev.selectedRowIndex),
                        selectedRowIndex: prev.cart.length > 1 ? Math.max(0, (prev.selectedRowIndex || 0) - 1) : null,
                      }));
                      setScannerNotification({
                        type: 'warning',
                        message: `Removed: ${removed}`,
                      });
                    } else {
                      void rsAlert('Please select an item to remove.', 'Select Item');
                    }
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Remove Item [F4]</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]) {
                      updateActiveBill((prev) => {
                        const current = prev.cart[prev.selectedRowIndex!];
                        const idx = UNIT_OPTIONS.indexOf(current.unit);
                        const next = UNIT_OPTIONS[(idx + 1) % UNIT_OPTIONS.length];
                        return {
                          ...prev,
                          cart: prev.cart.map((it, i) => (i === prev.selectedRowIndex ? { ...it, unit: next } : it)),
                        };
                      });
                    } else {
                      void rsAlert('Please select an item first.', 'Select Item');
                    }
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Change Unit [F6]</span>
                </button>

                {/* Row 2 */}
                <button
                  type="button"
                  onClick={() => {
                    setAddlChargesValue(activeBill.additionalCharges.toFixed(3));
                    setIsAddlChargesModalOpen(true);
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Additional Charges [F8]</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setBillDiscountValue(activeBill.billDiscount.toFixed(3));
                    setIsBillDiscountModalOpen(true);
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Bill Discount [F9]</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void rsAlert(
                      isBn
                        ? `লয়ালটি পয়েন্টস:\nগ্রাহক: ${activeBill.customerName || 'সাধারণ ক্রেতা'}\nপয়েন্ট জমা: 120 পয়েন্ট`
                        : `Loyalty Points:\nCustomer: ${activeBill.customerName || 'Walk-in Customer'}\nAvailable Balance: 120 Points`,
                      isBn ? 'লয়ালটি পয়েন্টস' : 'Loyalty Points'
                    );
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Loyalty Points [F10]</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRemarksValue(activeBill.remarks);
                    setIsRemarksModalOpen(true);
                  }}
                  className="py-1.5 sm:py-2.5 px-1.5 sm:px-2 rounded-lg bg-blue-100/80 hover:bg-blue-200/90 active:bg-blue-300 text-blue-900 border border-blue-200/90 font-bold text-[11px] sm:text-xs text-center transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                >
                  <span>Remarks [F12]</span>
                </button>
              </div>
            </div>
          </div>

          {/* -----------------------------------------------------------------
              RIGHT COLUMN (3 cols): Date, Customer, Total Card, Salesman, Payment
              ----------------------------------------------------------------- */}
          <div className="lg:col-span-3 bg-white p-3.5 flex flex-col justify-between space-y-3 overflow-y-auto">
            <div className="space-y-3">
              {/* Date & Time Row */}
              <div className="grid grid-cols-2 gap-2">
                {/* Date */}
                <div className="flex items-center justify-between border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700">
                  <input
                    type="text"
                    value={activeBill.dateStr}
                    onChange={(e) => updateActiveBill((prev) => ({ ...prev, dateStr: e.target.value }))}
                    className="w-full bg-transparent font-medium focus:outline-hidden"
                  />
                  <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                </div>

                {/* Time */}
                <div className="flex items-center justify-between border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs text-slate-700">
                  <input
                    type="text"
                    value={activeBill.timeStr}
                    onChange={(e) => updateActiveBill((prev) => ({ ...prev, timeStr: e.target.value }))}
                    className="w-full bg-transparent font-medium focus:outline-hidden"
                  />
                  <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                </div>
              </div>

              {/* Customer Search & Quick Add [Ctrl+D / F11] */}
              <div className="space-y-1.5">
                <div className="relative">
                  <div
                    onClick={() => setIsCustomerModalOpen(true)}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 bg-white text-xs text-slate-500 hover:border-blue-400 cursor-pointer flex items-center justify-between shadow-2xs group"
                  >
                    <span className={activeBill.customerName ? 'font-bold text-slate-900' : 'text-slate-600'}>
                      {activeBill.customerName
                        ? `${activeBill.customerName} (${activeBill.customerPhone || 'No Phone'})`
                        : 'Search for customer by name, phone [Ctrl+D / F11]'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-mono font-bold group-hover:bg-blue-600 group-hover:text-white transition-colors">
                        Ctrl+D
                      </span>
                      <ChevronDown className="w-4 h-4 text-blue-600 shrink-0" />
                    </div>
                  </div>
                </div>

                {/* Inline Customer WhatsApp Phone Quick Input (Auto-used on Ctrl+P) */}
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="tel"
                    value={activeBill.customerPhone}
                    onChange={(e) =>
                      updateActiveBill((prev) => ({
                        ...prev,
                        customerPhone: e.target.value,
                      }))
                    }
                    placeholder={
                      isBn
                        ? 'কাস্টমার WhatsApp নম্বর (Ctrl+P তে অটো যাবে)...'
                        : 'Customer WhatsApp Phone (auto-sends on Ctrl+P)...'
                    }
                    className="w-full text-xs font-mono font-bold pl-8 pr-3 py-1.5 bg-emerald-50/50 border border-emerald-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500 text-slate-900 placeholder:font-sans placeholder:font-medium placeholder:text-slate-400"
                  />
                </div>
              </div>

              {/* Field Sale Agent / Staff Attribution */}
              {fieldAgents.length > 0 && (
                <div className="flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white text-xs">
                  <span className="text-[11px] font-bold text-slate-500 shrink-0">
                    {isBn ? 'ফিল্ড এজেন্ট:' : 'Field Agent:'}
                  </span>
                  <select
                    value={activeBill.agentId || ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const found = fieldAgents.find((a) => a.id === nextId);
                      updateActiveBill((prev) => ({
                        ...prev,
                        agentId: nextId,
                        salesman: found ? found.name : 'Admin',
                      }));
                    }}
                    className="flex-1 bg-transparent font-semibold text-slate-800 text-right focus:outline-hidden cursor-pointer"
                  >
                    <option value="">{isBn ? 'সরাসরি দোকান (কোনো এজেন্ট নয়)' : 'Direct Shop (No Agent)'}</option>
                    {fieldAgents
                      .filter((a) => a.status === 'active' || a.id === activeBill.agentId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}{a.areaOrRoute ? ` (${a.areaOrRoute})` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              {/* Customer Advance Available Notification & Toggle */}
              {customerAdvanceAvailable > 0 && (
                <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-2.5 flex items-center justify-between text-xs animate-in fade-in">
                  <div>
                    <div className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                      <span>Customer Advance Available</span>
                    </div>
                    <div className="text-[11px] text-emerald-700 font-mono font-bold">
                      Balance: {customerAdvanceAvailable.toFixed(3)} {currencySymbol}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const nextUse = !activeBill.useAdvance;
                        updateActiveBill((prev) => ({
                          ...prev,
                          useAdvance: nextUse,
                          amountReceived: nextUse
                            ? (grandTotal > customerAdvanceAvailable
                                ? (grandTotal - customerAdvanceAvailable).toFixed(3)
                                : '0')
                            : grandTotal.toFixed(3),
                        }));
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-black transition-all cursor-pointer shadow-xs ${
                        activeBill.useAdvance
                          ? 'bg-emerald-600 text-white border border-emerald-700 ring-2 ring-emerald-300'
                          : 'bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-100'
                      }`}
                    >
                      {activeBill.useAdvance ? `✓ Using ${advanceToApply.toFixed(3)}` : '+ Use Advance'}
                    </button>
                    {activeBill.useAdvance && (
                      <button
                        type="button"
                        onClick={() => {
                          updateActiveBill((prev) => ({
                            ...prev,
                            useAdvance: false,
                            amountReceived: grandTotal.toFixed(3),
                          }));
                        }}
                        className="px-2 py-1.5 rounded-lg text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                        title="Switch to pay by Cash/Other without using Advance"
                      >
                        Pay Cash
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* BLUE TOTAL SUMMARY CARD - Exact Match to Photo */}
              <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                      Total {grandTotal.toFixed(3)} {currencySymbol}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                      <span>Items: {totalItemCount}, Qty: {totalQuantityCount}</span>
                      {isVatEnabled && (
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded font-mono">
                          {isVatExclusive ? `+VAT: ${totalTax.toFixed(3)}` : `VAT (${vatRate}%): ${totalTax.toFixed(3)}`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Full Breakup [Ctrl+F] */}
                <button
                  type="button"
                  onClick={() => setIsBreakupModalOpen(true)}
                  className="text-[11.5px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-0.5 cursor-pointer text-right"
                >
                  <span>
                    Full Breakup <br />
                    <span className="font-mono text-[10px] text-blue-500">[Ctrl+F]</span>
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 mt-0.5" />
                </button>
              </div>

              {/* Salesman Name: Admin Only */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Salesman Name</label>
                <div className="w-full text-xs font-bold px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-slate-800">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-xs"></span>
                    <span className="font-black text-slate-900">Admin</span>
                  </div>
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-mono font-bold">
                    Primary
                  </span>
                </div>
              </div>

              {/* Payment Mode & Amount Received */}
              <div className="grid grid-cols-2 gap-2">
                {/* Payment Mode */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Payment Mode</label>
                  <div className="relative">
                    <select
                      value={activeBill.paymentMode}
                      onChange={(e) =>
                        updateActiveBill((prev) => ({ ...prev, paymentMode: e.target.value as PaymentMethod }))
                      }
                      className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer appearance-none text-slate-800"
                    >
                      <option value="Cash">Cash</option>
                      <option value="BenefitPay">BenefitPay</option>
                      <option value="Card">Card</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Online">Online</option>
                      <option value="Credit / Due">Credit / Due</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-blue-600 absolute right-3 top-2.5 pointer-events-none" />
                  </div>
                </div>

                {/* Amount Received */}
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Amount Received</label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.001"
                      value={activeBill.amountReceived}
                      onChange={(e) => updateActiveBill((prev) => ({ ...prev, amountReceived: e.target.value }))}
                      placeholder={netPayableAfterAdvance.toFixed(3)}
                      className="w-full text-xs font-black font-mono pl-7 pr-2.5 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 text-slate-900"
                    />
                    <span className="absolute left-2 top-2 text-[11px] font-bold text-slate-400">
                      {currencySymbol}
                    </span>
                  </div>
                </div>
              </div>

              {isBankLinkedPaymentMethod(activeBill.paymentMode) && (
                <BankRoutingSelector
                  paymentMethod={activeBill.paymentMode}
                  bankAccounts={bankAccounts}
                  selectedBankId={activeBill.bankAccountId || ''}
                  onSelectBankId={(bankId) =>
                    updateActiveBill((prev) => ({ ...prev, bankAccountId: bankId }))
                  }
                  language={language}
                  compact
                />
              )}
              {isCardPaymentMethod(activeBill.paymentMode) && (() => {
                const selectedCardDate = (activeBill.cardSettlementDate || '').trim() || formatLocalDateIso(new Date());
                const rawRecv =
                  activeBill.amountReceived === ''
                    ? netPayableAfterAdvance
                    : Math.max(0, parseFloat(activeBill.amountReceived) || 0);
                const paidNonAdvance = Math.min(netPayableAfterAdvance, rawRecv);
                const cardFeePreview = computeCardFeeAmount(paidNonAdvance, settings.enableCardFee, settings.cardFeePercent);
                const cardNetPreview = Math.max(0, +(paidNonAdvance - cardFeePreview).toFixed(3));
                return (
                  <div className="p-2.5 rounded-xl bg-blue-50/90 border border-blue-200 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-1.5 flex-wrap">
                      <label className="font-bold text-blue-900 flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-blue-600" />
                        <span>{isBn ? 'কার্ড ব্যাংক জমার তারিখ:' : 'Card Deposit Date:'}</span>
                      </label>
                      <div className="flex items-center gap-1">
                        {[
                          { offset: 0, label: isBn ? 'আজ' : 'Today' },
                          { offset: 1, label: isBn ? '+১' : '+1d' },
                          { offset: 2, label: isBn ? '+২' : '+2d' },
                        ].map(({ offset, label }) => {
                          const d = new Date();
                          d.setDate(d.getDate() + offset);
                          const iso = formatLocalDateIso(d);
                          return (
                            <button
                              key={offset}
                              type="button"
                              onClick={() => updateActiveBill((prev) => ({ ...prev, cardSettlementDate: iso }))}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                                selectedCardDate === iso
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-100'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <input
                      type="date"
                      value={selectedCardDate}
                      onChange={(e) =>
                        updateActiveBill((prev) => ({
                          ...prev,
                          cardSettlementDate: e.target.value || formatLocalDateIso(new Date()),
                        }))
                      }
                      className="w-full text-xs font-mono font-bold bg-white border border-blue-200 rounded-lg px-2 py-1 text-slate-800"
                    />
                    {settings.enableCardFee && Number(settings.cardFeePercent) > 0 && paidNonAdvance > 0.0001 && (
                      <div className="pt-1 border-t border-blue-200/80 space-y-0.5 text-[10.5px] font-mono">
                        <div className="flex items-center justify-between text-rose-700 font-bold">
                          <span className="font-sans">
                            {isBn ? `কার্ড ফি (-${Number(settings.cardFeePercent)}%):` : `Card Fee (-${Number(settings.cardFeePercent)}%):`}
                          </span>
                          <span>-{formatCurrency(cardFeePreview, settings.currency)}</span>
                        </div>
                        <div className="flex items-center justify-between text-blue-900 font-extrabold">
                          <span className="font-sans">{isBn ? 'নেট ব্যাংক জমা:' : 'Net Bank / Sales:'}</span>
                          <span>{formatCurrency(cardNetPreview, settings.currency)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Bottom Section: Change to Return + Action Buttons */}
            <div className="space-y-2.5 pt-3 border-t border-slate-200">
              {/* Change to Return */}
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <span className="font-bold text-slate-700">Change to Return:</span>
                <span
                  className={`font-mono font-black text-sm sm:text-base ${
                    changeToReturn > 0 ? 'text-emerald-700' : 'text-slate-900'
                  }`}
                >
                  {changeToReturn.toFixed(3)} {currencySymbol}
                </span>
              </div>

              {/* ACTION BUTTON 1: Save & Next Bill [Ctrl+N] - Fast Checkout */}
              <button
                type="button"
                onClick={handleSaveAndNextBill}
                className="w-full py-2.5 sm:py-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 active:scale-98 text-white font-black text-xs sm:text-sm border border-indigo-700 shadow-md shadow-indigo-600/25 cursor-pointer transition-all flex items-center justify-center gap-1.5"
                title={isBn ? 'ইনভয়েস সেভ করে সরাসরি পরবর্তী বিলে যান [Ctrl+N]' : 'Save invoice and advance directly to next bill [Ctrl+N]'}
              >
                <ArrowRight className="w-4 h-4 text-white shrink-0" />
                <span>{isBn ? 'সেভ ও পরবর্তী বিল [Ctrl+N]' : 'Save & Next Bill [Ctrl+N]'}</span>
              </button>

              {/* ACTION BUTTON 2: Save & Print Bill [Ctrl+P] - Mint Green Button */}
              <button
                type="button"
                onClick={handleSaveAndPrintBill}
                className="w-full py-2 sm:py-2.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 active:scale-98 text-emerald-950 font-black text-xs sm:text-sm border border-emerald-300 shadow-2xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
                title={isBn ? 'বিল সেভ করে রসিদ প্রিন্ট করুন [Ctrl+P]' : 'Save bill & print thermal receipt [Ctrl+P]'}
              >
                <Printer className="w-4 h-4 text-emerald-900 shrink-0" />
                <span>{isBn ? 'সেভ ও রসিদ প্রিন্ট [Ctrl+P]' : 'Save & Print Bill [Ctrl+P]'}</span>
              </button>

              {/* ACTION BUTTON 2: Other/Credit Payments [Ctrl+M] - Light Blue Button */}
              <button
                type="button"
                onClick={() => setIsOtherPaymentsModalOpen(true)}
                className="w-full py-2 sm:py-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 active:scale-98 text-blue-900 font-bold text-xs border border-blue-200 shadow-2xs cursor-pointer transition-all flex items-center justify-center gap-1"
              >
                <span>Other/Credit Payments [Ctrl+M]</span>
              </button>

              {/* ACTION BUTTON 3: Send to WhatsApp - WhatsApp Emerald Button */}
              <button
                type="button"
                onClick={handleSendWhatsAppInvoice}
                className="w-full py-2.5 sm:py-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-black text-xs sm:text-sm border border-emerald-700 shadow-md shadow-emerald-600/25 cursor-pointer transition-all flex items-center justify-center gap-2"
                title="Send invoice photo and message to customer WhatsApp"
              >
                <Phone className="w-4 h-4 fill-white shrink-0" />
                <span>Send to WhatsApp</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          SUB-MODAL 1: FULL BREAKUP MODAL [Ctrl+F]
          ===================================================================== */}
      {isBreakupModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-blue-50 text-blue-600">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">Bill Financial Breakup</h3>
                  <p className="text-xs text-slate-500">Invoice summary details for Bill {activeBill.id}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsBreakupModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Gross Item Subtotal:</span>
                <span className="font-mono font-bold text-slate-800">{grossSubtotal.toFixed(3)} {currencySymbol}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Items / Units:</span>
                <span className="font-bold text-slate-700">{totalItemCount} Items ({totalQuantityCount} Pcs)</span>
              </div>
              <div className="flex justify-between text-amber-700">
                <span>Bill Discount [F9]:</span>
                <span className="font-mono font-bold">-{(activeBill.billDiscount || 0).toFixed(3)} {currencySymbol}</span>
              </div>
              <div className="flex justify-between text-blue-700">
                <span>Additional Charges [F8]:</span>
                <span className="font-mono font-bold">+{(activeBill.additionalCharges || 0).toFixed(3)} {currencySymbol}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>{isVatEnabled ? `VAT / Tax Applied (${vatRate}%):` : 'VAT / Tax Applied:'}</span>
                <span className="font-mono font-bold text-emerald-800">
                  {isVatEnabled
                    ? isVatExclusive
                      ? `+${totalTax.toFixed(3)} ${currencySymbol}`
                      : `(Incl.) ${totalTax.toFixed(3)} ${currencySymbol}`
                    : `0.000 ${currencySymbol}`}
                </span>
              </div>
              <div className="border-t border-slate-200 pt-2 flex justify-between items-center text-sm font-black text-slate-900">
                <span>Net Payable Total:</span>
                <span className="text-blue-900 font-mono text-base">{grandTotal.toFixed(3)} {currencySymbol}</span>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsBreakupModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Close Breakup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 2: CHANGE QUANTITY [F2]
          ===================================================================== */}
      {isQtyModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Change Item Quantity [F2]</h3>
            <p className="text-xs text-slate-500">
              {activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]
                ? activeBill.cart[activeBill.selectedRowIndex].productName
                : 'Select an item'}
            </p>

            <div className="flex items-center justify-center gap-3 py-2">
              <button
                type="button"
                onClick={() => setQtyModalValue((q) => Math.max(1, q - 1))}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-lg cursor-pointer"
              >
                -
              </button>
              <input
                type="number"
                min="1"
                value={qtyModalValue}
                onChange={(e) => setQtyModalValue(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-24 text-center font-black text-xl py-2 border border-slate-300 rounded-xl"
              />
              <button
                type="button"
                onClick={() => setQtyModalValue((q) => q + 1)}
                className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-lg cursor-pointer"
              >
                +
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsQtyModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeBill.selectedRowIndex !== null) {
                    updateCartRowQuantity(activeBill.selectedRowIndex, qtyModalValue);
                  }
                  setIsQtyModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer"
              >
                Update Quantity
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 3: ITEM DISCOUNT [F3]
          ===================================================================== */}
      {isItemDiscountModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Item Discount [F3]</h3>
            <p className="text-xs text-slate-500">
              Discount per unit for{' '}
              {activeBill.selectedRowIndex !== null && activeBill.cart[activeBill.selectedRowIndex]?.productName}
            </p>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Discount Amount ({currencySymbol})</label>
              <input
                type="number"
                step="0.001"
                value={itemDiscountValue}
                onChange={(e) => setItemDiscountValue(e.target.value)}
                placeholder="0.000"
                className="w-full text-sm font-mono font-bold px-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsItemDiscountModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const disc = parseFloat(itemDiscountValue) || 0;
                  if (activeBill.selectedRowIndex !== null) {
                    updateActiveBill((prev) => ({
                      ...prev,
                      cart: prev.cart.map((it, idx) => {
                        if (idx !== prev.selectedRowIndex) return it;
                        const tax = computeItemTax(it.sellPrice, disc, it.quantity);
                        const lineTotal = computeItemLineTotal(it.sellPrice, disc, it.quantity, tax);
                        const invProd = it.isService ? null : inventory.find((p) => p.id === it.productId);
                        const fifo = invProd
                          ? calculateFifoSaleAllocation(invProd, it.quantity, it.sellPrice - disc)
                          : null;
                        return {
                          ...it,
                          discount: disc,
                          taxApplied: tax,
                          lineTotal,
                          buyPrice: fifo ? fifo.unitBuyPrice : it.buyPrice,
                          profit: fifo ? fifo.totalProfit : (it.sellPrice - disc - it.buyPrice) * it.quantity,
                        };
                      }),
                    }));
                  }
                  setIsItemDiscountModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer"
              >
                Apply Discount
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 4: BILL DISCOUNT [F9]
          ===================================================================== */}
      {isBillDiscountModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Overall Bill Discount [F9]</h3>
            <p className="text-xs text-slate-500">Deduct discount from the entire invoice total</p>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Discount Amount ({currencySymbol})
              </label>
              <input
                type="number"
                step="0.001"
                value={billDiscountValue}
                onChange={(e) => setBillDiscountValue(e.target.value)}
                placeholder="0.000"
                className="w-full text-sm font-mono font-bold px-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsBillDiscountModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const val = parseFloat(billDiscountValue) || 0;
                  updateActiveBill((prev) => ({ ...prev, billDiscount: val }));
                  setIsBillDiscountModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer"
              >
                Save Discount
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 5: ADDITIONAL CHARGES [F8]
          ===================================================================== */}
      {isAddlChargesModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Additional Charges [F8]</h3>
            <p className="text-xs text-slate-500">Shipping, delivery, or custom labor fee</p>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Fee Amount ({currencySymbol})</label>
              <input
                type="number"
                step="0.001"
                value={addlChargesValue}
                onChange={(e) => setAddlChargesValue(e.target.value)}
                placeholder="0.000"
                className="w-full text-sm font-mono font-bold px-3 py-2 border border-slate-300 rounded-xl"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddlChargesModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const val = parseFloat(addlChargesValue) || 0;
                  updateActiveBill((prev) => ({ ...prev, additionalCharges: val }));
                  setIsAddlChargesModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer"
              >
                Save Charges
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 6: REMARKS [F12]
          ===================================================================== */}
      {isRemarksModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">Invoice Remarks [F12]</h3>
            <p className="text-xs text-slate-500">Notes to print at the bottom of the bill receipt</p>

            <div>
              <textarea
                rows={3}
                value={remarksValue}
                onChange={(e) => setRemarksValue(e.target.value)}
                placeholder="e.g. 7 days checking warranty. No refund on accessories."
                className="w-full text-xs p-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsRemarksModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  updateActiveBill((prev) => ({ ...prev, remarks: remarksValue }));
                  setIsRemarksModalOpen(false);
                }}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer"
              >
                Save Remarks
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 7: RS-STUDIO CUSTOMER DIRECTORY & MANAGER [Ctrl+D / F11]
          ===================================================================== */}
      {isCustomerModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden transform animate-in zoom-in-95">
            {/* Header with RS-Studio branding */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-indigo-900/60">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-xs">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black tracking-wide text-white uppercase">
                      RS-Studio
                    </span>
                    <span className="text-[10px] bg-blue-500/30 text-blue-200 font-bold px-1.5 py-0.2 rounded border border-blue-400/30">
                      CUSTOMER
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 font-medium">
                    {customerModalView === 'form'
                      ? customerFormMode === 'add'
                        ? (isBn ? 'নতুন কাস্টমার নিবন্ধন' : 'Register New Customer')
                        : (isBn ? 'কাস্টমার প্রোফাইল এডিট' : 'Edit Customer Profile')
                      : (isBn ? 'কাস্টমার ডিরেক্টরি ও বিল নির্বাচন [Ctrl+D]' : 'Customer Directory & Select [Ctrl+D]')}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsCustomerModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            {customerModalView === 'list' ? (
              <div className="p-4 sm:p-5 space-y-3.5">
                {/* Search Bar & Actions */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      autoFocus
                      value={customerSearchQuery}
                      onChange={(e) => setCustomerSearchQuery(e.target.value)}
                      placeholder={isBn ? 'নাম বা ফোন নম্বর দিয়ে খুঁজুন...' : 'Search by name or phone...'}
                      className="w-full text-xs font-semibold rounded-xl border border-slate-300 pl-8 pr-3 py-2 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500 text-slate-900"
                    />
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  </div>
                  <button
                    type="button"
                    onClick={handleOpenAddCustomer}
                    className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isBn ? '+ নতুন কাস্টমার' : '+ Add New'}</span>
                  </button>
                </div>

                {/* Customer List Container */}
                <div className="max-h-64 overflow-y-auto space-y-1.5 divide-y divide-slate-100 pr-0.5">
                  {customerSuggestions
                    .filter((c) =>
                      matchesCustomerOrPartySearch(customerSearchQuery, c.phone, [
                        c.name,
                        c.cpr,
                        c.address,
                      ])
                    )
                    .map((cust, idx) => (
                      <div
                        key={cust.id || idx}
                        className="pt-1.5 first:pt-0 flex items-center justify-between p-2 rounded-xl hover:bg-slate-50 transition-colors group"
                      >
                        <div
                          onClick={() => handleSelectCustomer(cust)}
                          className="flex-1 cursor-pointer pr-2"
                        >
                          <div className="font-bold text-xs text-slate-900 group-hover:text-blue-700 transition-colors flex items-center gap-1.5">
                            <span>{cust.name}</span>
                            {activeBill.customerPhone === cust.phone && activeBill.customerName === cust.name && (
                              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.2 rounded-full">
                                {isBn ? 'বর্তমানে নির্বাচিত' : 'Active'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono flex items-center gap-2 mt-0.5">
                            <span>{cust.phone || (isBn ? 'ফোন নেই' : 'No phone')}</span>
                            {cust.cpr && <span>• CPR: {cust.cpr}</span>}
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleSelectCustomer(cust)}
                            className="px-2.5 py-1 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                          >
                            {isBn ? 'বাছাই' : 'Select'}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleOpenEditCustomer(cust, e)}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title={isBn ? 'কাস্টমার তথ্য এডিট করুন' : 'Edit Customer'}
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteCustomer(cust, e)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title={isBn ? 'কাস্টমার মুছে ফেলুন' : 'Delete Customer'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}

                  {customerSuggestions.length === 0 && (
                    <div className="p-6 text-center text-xs text-slate-400">
                      <p>{isBn ? 'কোনো কাস্টমার পাওয়া যায়নি।' : 'No customers in directory yet.'}</p>
                      <button
                        type="button"
                        onClick={handleOpenAddCustomer}
                        className="mt-2 text-xs text-blue-600 font-bold hover:underline"
                      >
                        {isBn ? 'নতুন কাস্টমার যোগ করুন' : 'Add First Customer Now'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Footer Controls */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      updateActiveBill((prev) => ({
                        ...prev,
                        customerName: '',
                        customerPhone: '',
                        customerCpr: '',
                      }));
                      setIsCustomerModalOpen(false);
                    }}
                    className="text-rose-600 hover:underline font-bold cursor-pointer"
                  >
                    {isBn ? 'সাধারণ কাস্টমার (Walk-in / রিসেট)' : 'Reset to Walk-in Customer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCustomerModalOpen(false)}
                    className="px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    {isBn ? 'বন্ধ করুন' : 'Close'}
                  </button>
                </div>
              </div>
            ) : (
              /* Add / Edit Customer Form */
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSaveCustomerForm();
                }}
                className="p-5 space-y-3.5"
              >
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'কাস্টমারের নাম' : 'Customer Name'} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={customerForm.name}
                    onChange={(e) => setCustomerForm({ ...customerForm, name: e.target.value })}
                    placeholder="e.g. Mohammad Ali"
                    className="w-full text-xs font-bold px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? 'ফোন / হোয়াটসঅ্যাপ' : 'Phone / WhatsApp'} <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={customerForm.phone}
                      onChange={(e) => setCustomerForm({ ...customerForm, phone: e.target.value })}
                      placeholder="+973 3xxxxxxx"
                      className="w-full text-xs font-mono font-semibold px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? 'সিপিআর / জাতীয় আইডি (ঐচ্ছিক)' : 'CPR / National ID (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={customerForm.cpr || ''}
                      onChange={(e) => setCustomerForm({ ...customerForm, cpr: e.target.value })}
                      placeholder="e.g. 980123456"
                      className="w-full text-xs font-mono font-semibold px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ঠিকানা (ঐচ্ছিক)' : 'Address (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={customerForm.address || ''}
                    onChange={(e) => setCustomerForm({ ...customerForm, address: e.target.value })}
                    placeholder="e.g. Manama, Bahrain"
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'নোট / মন্তব্যে' : 'Notes / Remarks'}
                  </label>
                  <input
                    type="text"
                    value={customerForm.notes || ''}
                    onChange={(e) => setCustomerForm({ ...customerForm, notes: e.target.value })}
                    placeholder="e.g. Regular customer, VIP discount"
                    className="w-full text-xs px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                  />
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setCustomerModalView('list')}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                  >
                    {isBn ? 'তালিকায় ফিরে যান' : 'Back to Directory'}
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer shadow-md shadow-blue-600/25 flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isBn ? 'কাস্টমার সংরক্ষণ করুন' : 'Save Customer'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 8: OTHER / CREDIT PAYMENTS [Ctrl+M]
          ===================================================================== */}
      {isOtherPaymentsModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">Other / Credit Payments [Ctrl+M]</h3>
              <button
                type="button"
                onClick={() => setIsOtherPaymentsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-xs text-amber-900">
                <strong>Credit / Due Billing:</strong> If this invoice is sold on partial payment or full credit, select
                "Credit / Due" and enter the initial deposit paid.
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Select Payment Scheme</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(['Cash', 'BenefitPay', 'Card', 'Bank Transfer', 'Online', 'Credit / Due'] as PaymentMethod[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateActiveBill((prev) => ({ ...prev, paymentMode: mode }))}
                      className={`p-2.5 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                        activeBill.paymentMode === mode
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Deposit Paid Now ({currencySymbol})</label>
                <input
                  type="number"
                  step="0.001"
                  value={activeBill.amountReceived}
                  onChange={(e) => updateActiveBill((prev) => ({ ...prev, amountReceived: e.target.value }))}
                  placeholder={`Full amount: ${grandTotal.toFixed(3)}`}
                  className="w-full text-xs font-mono font-bold px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              {isBankLinkedPaymentMethod(activeBill.paymentMode) && (
                <BankRoutingSelector
                  paymentMethod={activeBill.paymentMode}
                  bankAccounts={bankAccounts}
                  selectedBankId={activeBill.bankAccountId || ''}
                  onSelectBankId={(bankId) =>
                    updateActiveBill((prev) => ({ ...prev, bankAccountId: bankId }))
                  }
                  language={language}
                />
              )}
              {isCardPaymentMethod(activeBill.paymentMode) && (() => {
                const selectedCardDate = (activeBill.cardSettlementDate || '').trim() || formatLocalDateIso(new Date());
                const rawRecv =
                  activeBill.amountReceived === ''
                    ? netPayableAfterAdvance
                    : Math.max(0, parseFloat(activeBill.amountReceived) || 0);
                const paidNonAdvance = Math.min(netPayableAfterAdvance, rawRecv);
                const cardFeePreview = computeCardFeeAmount(paidNonAdvance, settings.enableCardFee, settings.cardFeePercent);
                const cardNetPreview = Math.max(0, +(paidNonAdvance - cardFeePreview).toFixed(3));
                return (
                  <div className="p-3 rounded-xl bg-blue-50/90 border border-blue-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="font-bold text-blue-900 flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-blue-600" />
                        <span>{isBn ? 'কার্ড ব্যাংক জমার তারিখ:' : 'Card Bank Deposit Date:'}</span>
                      </label>
                      <div className="flex items-center gap-1">
                        {[
                          { offset: 0, label: isBn ? 'আজ' : 'Today' },
                          { offset: 1, label: isBn ? '+১ দিন' : '+1 Day' },
                          { offset: 2, label: isBn ? '+২ দিন' : '+2 Days' },
                        ].map(({ offset, label }) => {
                          const d = new Date();
                          d.setDate(d.getDate() + offset);
                          const iso = formatLocalDateIso(d);
                          return (
                            <button
                              key={offset}
                              type="button"
                              onClick={() => updateActiveBill((prev) => ({ ...prev, cardSettlementDate: iso }))}
                              className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border cursor-pointer ${
                                selectedCardDate === iso
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-100'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <input
                      type="date"
                      value={selectedCardDate}
                      onChange={(e) =>
                        updateActiveBill((prev) => ({
                          ...prev,
                          cardSettlementDate: e.target.value || formatLocalDateIso(new Date()),
                        }))
                      }
                      className="w-full text-xs font-mono font-bold bg-white border border-blue-200 rounded-lg px-2.5 py-1.5 text-slate-800"
                    />
                    {settings.enableCardFee && Number(settings.cardFeePercent) > 0 && paidNonAdvance > 0.0001 && (
                      <div className="pt-1.5 border-t border-blue-200/80 space-y-0.5 text-[11px] font-mono">
                        <div className="flex items-center justify-between text-rose-700 font-bold">
                          <span className="font-sans">
                            {isBn ? `কার্ড ফি (-${Number(settings.cardFeePercent)}%):` : `Card Fee (-${Number(settings.cardFeePercent)}%):`}
                          </span>
                          <span>-{formatCurrency(cardFeePreview, settings.currency)}</span>
                        </div>
                        <div className="flex items-center justify-between text-blue-900 font-extrabold">
                          <span className="font-sans">{isBn ? 'নেট সেলস / ব্যাংক জমা:' : 'Net Sale / Bank Deposit:'}</span>
                          <span>{formatCurrency(cardNetPreview, settings.currency)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsOtherPaymentsModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer"
              >
                Save Payment Terms
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 9: SHORTCUTS REFERENCE CHEAT SHEET
          ===================================================================== */}
      {isShortcutsModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black text-slate-900">POS Keyboard Shortcuts</h3>
              <button
                type="button"
                onClick={() => setIsShortcutsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <span className="font-bold text-blue-900">Scan / Search Item Bar</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-blue-300 font-mono font-bold text-blue-900">F1</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Change Quantity</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F2</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Item Discount</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F3</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Remove Item</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F4</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Change Unit</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F6</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Addl. Charges</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F8</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Bill Discount</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F9</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Loyalty Points</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F10</kbd>
              </div>
              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <span className="font-bold text-blue-900">Quick Add Customer</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-blue-300 font-mono font-bold text-blue-900">Ctrl+D</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Customer Details</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F11</kbd>
              </div>
              <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-700">Remarks / Notes</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono font-bold">F12</kbd>
              </div>
              <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-between">
                <span className="font-bold text-indigo-900">{isBn ? 'সেভ ও পরবর্তী বিল' : 'Save & Next Bill'}</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-indigo-300 font-mono font-bold text-indigo-900">
                  Ctrl+N
                </kbd>
              </div>
              <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                <span className="font-bold text-emerald-900">Save &amp; Print Bill</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-emerald-300 font-mono font-bold text-emerald-900">
                  Ctrl+P
                </kbd>
              </div>
              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <span className="font-bold text-blue-900">New Bill Tab</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-blue-300 font-mono font-bold text-blue-900">
                  Ctrl+T
                </kbd>
              </div>
              <div className="p-2 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-between">
                <span className="font-bold text-blue-900">Close Bill Tab</span>
                <kbd className="px-2 py-0.5 rounded bg-white border border-blue-300 font-mono font-bold text-blue-900">
                  Ctrl+W
                </kbd>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsShortcutsModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 10: COMPANY INFO MODAL
          ===================================================================== */}
      {isCompanyModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-3">
            <h3 className="text-base font-black text-slate-900">Company &amp; Store Information</h3>
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
              <div className="font-bold text-blue-900">{settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}</div>
              <div className="text-amber-800 font-bold">CR: {settings.crNumber || '94103-1'}</div>
              <div className="text-slate-600">{settings.address || 'Sitra Wadiyan BLOCK:608-ROAD:821-Building:A720, Bahrain'}</div>
              <div className="text-slate-600 font-mono">Phone: {settings.phone || '34392298'}</div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsCompanyModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 11: HELP & USER GUIDE MODAL
          ===================================================================== */}
      {isHelpModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-3">
            <h3 className="text-base font-black text-slate-900">POS Operations Help</h3>
            <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
              <p>
                <strong>1. Scanning Barcodes:</strong> Place cursor in the search bar and point your handheld barcode
                gun or type the 15-digit IMEI. The product will auto-add to the active bill table.
              </p>
              <p>
                <strong>2. Multi-Bill Tabs:</strong> Click <code>+ New Bill [Ctrl+T]</code> to open another bill for a
                parallel customer without losing current cart data.
              </p>
              <p>
                <strong>3. Quick Changes:</strong> Click any row and press <code>[F2]</code> for quantity,{' '}
                <code>[F3]</code> for discount, or <code>[F4]</code> to remove.
              </p>
              <p>
                <strong>4. Instant Checkout &amp; Printing:</strong> Press <code>Ctrl+N</code> to save the sale and immediately proceed to the next bill, or press <code>Ctrl+P</code> to save and preview/print the thermal receipt.
              </p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsHelpModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 12: POS SETTINGS MODAL
          ===================================================================== */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <h3 className="text-base font-black text-slate-900">POS Terminal Settings</h3>
            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-bold text-slate-700">Scanner Audio Beep</span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                  className="rounded text-blue-600 h-4 w-4"
                />
              </label>
              <label className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="font-bold text-slate-700">Auto Fullscreen Mode</span>
                <input
                  type="checkbox"
                  checked={isWindowMaximized}
                  onChange={(e) => setIsWindowMaximized(e.target.checked)}
                  className="rounded text-blue-600 h-4 w-4"
                />
              </label>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 13: SALE COMPLETED PRINT & RECEIPT MODAL
          ===================================================================== */}
      {completedInvoice && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
                <CheckCircle className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-black text-slate-900">Sale Successfully Completed!</h3>
              <p className="text-xs text-slate-500">
                Invoice <strong className="text-slate-800">{completedInvoice.id}</strong> saved &amp; inventory updated.
              </p>
            </div>

            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
              <div className="flex justify-between">
                <span>Customer:</span>
                <span className="font-bold text-slate-800">{completedInvoice.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span>Total Amount:</span>
                <span className="font-black text-blue-900 font-mono">
                  {formatCurrency(completedInvoice.total, settings.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Payment Method:</span>
                <span className="font-semibold text-emerald-700">{completedInvoice.paymentMethod}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2">
              <button
                type="button"
                onClick={async () => {
                  let phone = completedInvoice.customerPhone?.trim() || '';
                  if (!phone) {
                    phone =
                      (await rsPrompt({
                        title: isBn ? 'WhatsApp নম্বর' : 'WhatsApp Number',
                        message: isBn ? 'গ্রাহকের WhatsApp মোবাইল নম্বর লিখুন:' : 'Enter customer WhatsApp mobile number:',
                        placeholder: '34392298',
                      })) || '';
                  }
                  if (phone.trim()) {
                    await dispatchWhatsAppInvoice(completedInvoice, settings, phone.trim(), 'desktop');
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-md shadow-emerald-600/30 cursor-pointer"
                title="Send WhatsApp with Invoice Photo (Ctrl+V ready)"
              >
                <Phone className="w-3.5 h-3.5 fill-white" />
                <span>WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const res = await printBillBySettingsSmart(completedInvoice, settings, {
                    formatOverride: 'thermal-80',
                    strictNoPopup: isDesktopApp(),
                  });
                  if (!res.printed) {
                    setScannerNotification({
                      type: 'warning',
                      message: isBn ? 'থার্মাল প্রিন্ট সতর্কতা' : 'Thermal Print Warning',
                      subMessage: res.error || (isBn ? 'প্রিন্টার পাওয়া যায়নি।' : 'Printer unavailable.'),
                    });
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-md shadow-emerald-700/30 cursor-pointer"
                title="Print 80mm Roll Thermal Receipt fitted to paper"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>80mm</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  const res = await printBillBySettingsSmart(completedInvoice, settings, {
                    formatOverride: 'thermal-58',
                    strictNoPopup: isDesktopApp(),
                  });
                  if (!res.printed) {
                    setScannerNotification({
                      type: 'warning',
                      message: isBn ? 'থার্মাল প্রিন্ট সতর্কতা' : 'Thermal Print Warning',
                      subMessage: res.error || (isBn ? 'প্রিন্টার পাওয়া যায়নি।' : 'Printer unavailable.'),
                    });
                  }
                }}
                className="py-2.5 px-2 rounded-xl bg-teal-700 hover:bg-teal-600 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-md shadow-teal-700/30 cursor-pointer"
                title="Print 58mm Mini Roll Thermal Receipt"
              >
                <Receipt className="w-3.5 h-3.5" />
                <span>58mm</span>
              </button>

              {onViewInvoice && (
                <button
                  type="button"
                  onClick={() => {
                    onViewInvoice(completedInvoice);
                    setCompletedInvoice(null);
                  }}
                  className="py-2.5 px-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs flex items-center justify-center gap-1 shadow-md shadow-blue-600/30 cursor-pointer"
                  title="View & Print A4 Invoice (Color or B&W) or send via WhatsApp"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{isBn ? 'A4 ইনভয়েস' : 'A4 Invoice'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setCompletedInvoice(null)}
                className="py-2.5 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs cursor-pointer text-center"
              >
                {isBn ? 'পরবর্তী বিল' : 'Next Bill'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-MODAL 14: SEND TO WHATSAPP MODAL (PHOTO + MESSAGE)
          ===================================================================== */}
      {isWhatsAppModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-xl w-full p-4 sm:p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[95vh] flex flex-col animate-in fade-in zoom-in-95">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500 text-white shadow-xs">
                  <Phone className="w-5 h-5 fill-white" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                    <span>{isBn ? 'গ্রাহকের WhatsApp-এ ইনভয়েস পাঠান' : 'Send Invoice to Customer WhatsApp'}</span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isBn
                      ? 'ইনভয়েস ফটো ও বিস্তারিত মেসেজ সহ কাস্টমারের নম্বরে পাঠানো হবে'
                      : 'Send itemized bill message and attached invoice photo directly to customer'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsWhatsAppModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Inputs + Slip Preview */}
            <div className="space-y-3.5 overflow-y-auto pr-1 flex-1 text-xs">
              {/* Customer Phone Input */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'কাস্টমারের WhatsApp মোবাইল নম্বর *' : 'Customer WhatsApp Mobile Number *'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={waTargetPhone}
                    onChange={(e) => setWaTargetPhone(e.target.value)}
                    placeholder="e.g. 34392298 or +973 3xxxxxxx"
                    autoFocus
                    className="w-full text-xs font-mono font-bold pl-8 pr-3 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900"
                  />
                  <Phone className="w-4 h-4 text-emerald-600 absolute left-2.5 top-2.5" />
                </div>
                {waTargetPhone.trim() && (
                  <div className="text-[11px] text-emerald-700 font-medium mt-1 flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                    <span>
                      WhatsApp Target: <strong>+{formatWhatsAppPhoneNumber(waTargetPhone)}</strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Customer Name Input */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'কাস্টমারের নাম' : 'Customer Name'}
                  </label>
                  <input
                    type="text"
                    value={waCustomerName}
                    onChange={(e) => setWaCustomerName(e.target.value)}
                    placeholder="e.g. Mohammad Ali"
                    className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ইনভয়েস সেভ অপশন' : 'Database & Inventory'}
                  </label>
                  <label className="flex items-center gap-2 p-2 border border-slate-200 rounded-xl bg-slate-50 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={waSaveSaleFirst}
                      onChange={(e) => setWaSaveSaleFirst(e.target.checked)}
                      className="rounded text-emerald-600 h-4 w-4"
                    />
                    <span className="font-bold text-slate-800 text-[11px]">
                      {isBn ? 'বিক্রয় সেভ ও স্টক মাইনাস করুন' : 'Save sale & deduct stock'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Notice Banner */}
              <div className="bg-emerald-50 border border-emerald-200 p-2.5 rounded-xl text-[11px] text-emerald-900 flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <strong>{isBn ? 'ফটো এটাচমেন্ট সুবিধা:' : 'Photo Attachment Feature:'}</strong>{' '}
                  {isBn
                    ? 'বাটনে চাপলে ইনভয়েস ছবিটি স্বয়ংক্রিয়ভাবে ক্লিপবোর্ডে কপি হবে এবং ডাউনলোড হবে। WhatsApp চ্যাটে গিয়ে কেবল Ctrl + V প্রেস করলেই ছবিটি মেসেজের সাথে চলে যাবে।'
                    : 'Clicking Send will auto-copy the crisp invoice slip photo to clipboard and open WhatsApp. Simply press Ctrl+V in your WhatsApp chat to attach the photo!'}
                </div>
              </div>

              {/* Visual Invoice Slip Preview (captured via html2canvas) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    {isBn ? 'ইনভয়েস ফটো স্লিপ প্রিভিউ' : 'Invoice Slip Photo Preview'}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleCopySlipPhotoOnly}
                      disabled={isGeneratingSlipPhoto}
                      className="px-2 py-1 text-[10.5px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer flex items-center gap-1"
                      title="Copy photo to clipboard"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Copy Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadSlipPhotoOnly}
                      disabled={isGeneratingSlipPhoto}
                      className="px-2 py-1 text-[10.5px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer flex items-center gap-1"
                      title="Download image file"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download</span>
                    </button>
                  </div>
                </div>

                {/* THE ACTUAL SLIP ELEMENT FOR HTML2CANVAS */}
                <div className="border border-slate-300 rounded-xl p-3 bg-white shadow-xs max-h-56 overflow-y-auto">
                  <div
                    ref={invoiceSlipRef}
                    className="bg-white p-4 text-slate-900 font-sans max-w-[380px] mx-auto border border-dashed border-slate-300 rounded-lg text-left"
                    style={{ minWidth: '340px' }}
                  >
                    {/* Slip Header */}
                    <div className="text-center pb-2 border-b border-slate-300">
                      <h4 className="text-sm font-black tracking-tight text-slate-900 uppercase">
                        {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
                      </h4>
                      <p className="text-[10px] text-slate-600 font-medium">
                        CR NO: {settings.crNumber || '94103-1'}
                        {isVatEnabled && settings.vatAccountNumber ? ` • VAT TRN: ${settings.vatAccountNumber}` : ''}
                      </p>
                      <p className="text-[10px] text-slate-600">{settings.address || 'Sitra Wadiyan BLOCK:608-ROAD:821-Building:A720, Bahrain'}</p>
                      <p className="text-[10px] text-slate-800 font-bold font-mono">
                        Tel / WhatsApp: {settings.phone || '34392298'}
                      </p>
                    </div>

                    {/* Bill Info */}
                    <div className="py-2 border-b border-slate-200 text-[10.5px] space-y-0.5">
                      <div className="flex justify-between font-mono font-bold">
                        <span>Invoice: INV-{new Date().getFullYear()}-{activeBill.tabNumber}</span>
                        <span>{activeBill.dateStr} {activeBill.timeStr}</span>
                      </div>
                      <div className="flex justify-between text-slate-700">
                        <span>Customer: <strong>{waCustomerName || activeBill.customerName || 'Walk-in Customer'}</strong></span>
                        <span className="font-mono">{waTargetPhone || activeBill.customerPhone || 'N/A'}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Salesman: <strong>{fieldAgents.find((a) => a.id === activeBill.agentId)?.name || 'Admin'}</strong></span>
                        <span>Payment: <strong>{activeBill.paymentMode}</strong></span>
                      </div>
                    </div>

                    {/* Items Table */}
                    <div className="py-2 border-b border-slate-300">
                      <table className="w-full text-[10.5px]">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500 font-bold">
                            <th className="text-left pb-1">Item Description</th>
                            <th className="text-center pb-1">Qty</th>
                            <th className="text-right pb-1">Price</th>
                            <th className="text-right pb-1">Total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeBill.cart.map((item, idx) => (
                            <tr key={idx} className="py-1">
                              <td className="py-1 pr-1">
                                <div className="font-bold text-slate-900">{item.productName}</div>
                                {item.imeis && item.imeis.length > 0 && (
                                  <div className="text-[9px] text-slate-500 font-mono">
                                    IMEI: {item.imeis.join(', ')}
                                  </div>
                                )}
                                {sanitizeItemWarranty(item.warranty) && (
                                  <div className="text-[9px] text-emerald-700 italic">
                                    Warranty: {sanitizeItemWarranty(item.warranty)}
                                  </div>
                                )}
                              </td>
                              <td className="text-center py-1 font-mono">{item.quantity}</td>
                              <td className="text-right py-1 font-mono font-semibold">
                                {item.sellPrice.toFixed(3)}
                              </td>
                              <td className="text-right py-1 font-mono font-bold">
                                {((item.sellPrice - item.discount) * item.quantity).toFixed(3)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Financial Summary */}
                    <div className="py-2 border-b border-slate-300 text-[10.5px] space-y-0.5">
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal:</span>
                        <span className="font-mono font-bold">{grossSubtotal.toFixed(3)} {currencySymbol}</span>
                      </div>
                      {activeBill.billDiscount > 0 && (
                        <div className="flex justify-between text-amber-700">
                          <span>Discount:</span>
                          <span className="font-mono font-bold">-{activeBill.billDiscount.toFixed(3)} {currencySymbol}</span>
                        </div>
                      )}
                      {activeBill.additionalCharges > 0 && (
                        <div className="flex justify-between text-blue-700">
                          <span>Addl Charges:</span>
                          <span className="font-mono font-bold">+{activeBill.additionalCharges.toFixed(3)} {currencySymbol}</span>
                        </div>
                      )}
                      {isVatEnabled && totalTax > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>VAT ({vatRate}% {isVatExclusive ? 'Excl.' : 'Incl.'}):</span>
                          <span className="font-mono font-bold">
                            {isVatExclusive ? '+' : ''}{totalTax.toFixed(3)} {currencySymbol}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-xs font-black text-slate-900 pt-1 border-t border-slate-200">
                        <span>Grand Total:</span>
                        <span className="font-mono text-sm">{grandTotal.toFixed(3)} {currencySymbol}</span>
                      </div>
                      <div className="flex justify-between text-emerald-800 text-[10px] font-bold">
                        <span>Amount Paid:</span>
                        <span className="font-mono">
                          {(activeBill.amountReceived ? parseFloat(activeBill.amountReceived) : grandTotal).toFixed(3)} {currencySymbol}
                        </span>
                      </div>
                    </div>

                    {/* Footer barcode, VAT QR & terms */}
                    <div className="pt-2 text-center text-[9px] text-slate-500 space-y-1">
                      <div className="font-mono font-bold text-slate-800 tracking-widest text-[11px]">
                        ||||| ||||||| |||| |||||||| |||||
                      </div>
                      <p>Thank you for shopping with us!</p>
                      <p>Please keep this invoice photo safely for warranty verification.</p>
                      <p className="font-bold text-slate-700">Official Support Hotline: {settings.phone || '34392298'}</p>
                      {shouldShowVatQr(settings, { tax: isVatEnabled ? totalTax : 0 }) && (
                        <div className="mt-2 pt-2 border-t border-dashed border-slate-300 flex flex-col items-center bg-white">
                          <span className="text-[8.5px] font-black text-slate-800 uppercase tracking-tight mb-1">
                            INVOICE QR • SCAN TO VERIFY
                          </span>
                          <VatQrCodeView
                            invoice={{
                              id: `INV-${new Date().getFullYear()}-${activeBill.tabNumber}`,
                              date: new Date().toISOString(),
                              customerName: waCustomerName || activeBill.customerName || 'Walk-in Customer',
                              items: activeBill.cart.map((it) => ({
                                productName: it.productName,
                                quantity: it.quantity,
                                lineTotal: +((it.sellPrice - (it.discount || 0)) * it.quantity).toFixed(3),
                              })),
                              subtotal: grossSubtotal,
                              discount: activeBill.billDiscount || 0,
                              tax: isVatEnabled ? totalTax : 0,
                              total: grandTotal,
                              paidAmount: activeBill.amountReceived
                                ? parseFloat(activeBill.amountReceived)
                                : grandTotal,
                              paymentMethod: activeBill.paymentMode,
                              paymentStatus: 'Paid',
                            }}
                            settings={settings}
                            shopId={effectiveShopId}
                            size={120}
                          />
                          {settings.vatAccountNumber ? (
                            <span className="text-[8px] font-bold text-slate-700 mt-1">
                              TRN: {settings.vatAccountNumber}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsWhatsAppModalOpen(false)}
                className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>

              <button
                type="button"
                onClick={() => executeSendWhatsApp(waSaveSaleFirst)}
                disabled={isGeneratingSlipPhoto}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white font-black text-xs sm:text-sm flex items-center gap-2 shadow-md shadow-emerald-600/30 cursor-pointer disabled:opacity-50 transition-all"
              >
                <Phone className="w-4 h-4 fill-white shrink-0" />
                <span>
                  {isGeneratingSlipPhoto
                    ? isBn
                      ? 'ছবি প্রস্তুত হচ্ছে...'
                      : 'Preparing Photo & Dispatching...'
                    : isBn
                    ? 'WhatsApp এ পাঠান (ফটো + মেসেজ)'
                    : 'Send via WhatsApp (Photo + Text)'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GODOWN FULFILLMENT PROMPT MODAL (when Main Showroom is empty / exhausted while Godown has remaining stock) */}
      {godownPrompt && (
        <div className="fixed inset-0 z-70 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-indigo-200 overflow-hidden">
            <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-indigo-700 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                  <Warehouse className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black leading-tight">
                    {godownPrompt.reason === 'main_zero'
                      ? isBn
                        ? 'মেইন শোরুমে স্টক শেষ — গোডাউনে স্টক আছে!'
                        : 'Out of Stock in Main Showroom — Available in Godown!'
                      : isBn
                      ? 'মেইন শোরুমের অবশিষ্ট স্টক বিলে যুক্ত হয়েছে'
                      : 'Main Showroom Limit Reached — More in Godown'}
                  </h3>
                  <p className="text-[11px] text-amber-100 truncate max-w-[340px]">
                    {godownPrompt.product.name} • Total: {godownPrompt.product.stockQuantity} pcs (Main: {getItemMainShowroomQty(godownPrompt.product)})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGodownPrompt(null)}
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 max-h-[65vh] overflow-y-auto">
              <p className="text-xs text-slate-600 font-medium">
                {isBn
                  ? 'সরাসরি গোডাউন থেকে সেল করুন অথবা গোডাউন থেকে মেইন শোরুমে স্টক এনে সেল করুন:'
                  : 'Choose a Godown below to sell directly OR pull stock from Godown into Main Showroom and add to this bill:'}
              </p>

              {getItemStockBreakdown(godownPrompt.product, godowns, false)
                .filter((loc) => loc.locationId !== MAIN_SHOWROOM_ID && loc.quantity > 0)
                .map((loc) => {
                  const inCart = activeBill.cart
                    .filter(
                      (c) =>
                        c.productId === godownPrompt.product.id &&
                        (c.stockSourceLocation || MAIN_SHOWROOM_ID) === loc.locationId
                    )
                    .reduce((s, c) => s + c.quantity, 0);
                  const remainingToAdd = Math.max(0, loc.quantity - inCart);
                  const pullQty = Math.min(loc.quantity, Math.max(1, pullQtyByGodown[loc.locationId] || 1));

                  return (
                    <div
                      key={loc.locationId}
                      className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Warehouse className="w-4 h-4 text-indigo-600 shrink-0" />
                          <span className="font-bold text-sm text-slate-900 truncate">{loc.locationName}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono text-xs">
                          <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 font-bold">
                            {remainingToAdd} pcs left
                          </span>
                          {inCart > 0 && (
                            <span className="text-[10.5px] text-slate-500 font-semibold">
                              ({inCart} in cart)
                            </span>
                          )}
                        </div>
                      </div>

                      {loc.imeis.length > 0 && (
                        <div className="text-[10.5px] text-slate-600 font-mono bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 truncate">
                          IMEIs: {loc.imeis.slice(0, 4).join(', ')}
                          {loc.imeis.length > 4 ? ` (+${loc.imeis.length - 4} more)` : ''}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={remainingToAdd <= 0 || isPullingGodown}
                          onClick={() => {
                            const prod = godownPrompt.product;
                            const imeiForLoc =
                              godownPrompt.targetImei &&
                              loc.imeis.some((im) => im.toLowerCase() === godownPrompt.targetImei!.toLowerCase())
                                ? godownPrompt.targetImei
                                : undefined;
                            setGodownPrompt(null);
                            handleBarcodeOrItemAdd('', prod, loc.locationId, imeiForLoc);
                          }}
                          className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>{isBn ? `সরাসরি ${loc.locationName} থেকে সেল` : `Sell from ${loc.locationName}`}</span>
                        </button>

                        {onPullStockFromGodown && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              max={loc.quantity}
                              value={pullQty}
                              onChange={(e) => {
                                const v = Math.min(loc.quantity, Math.max(1, parseInt(e.target.value, 10) || 1));
                                setPullQtyByGodown((prev) => ({ ...prev, [loc.locationId]: v }));
                              }}
                              className="w-14 px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-center font-mono font-bold text-xs"
                              title="Quantity to move from Godown to Main Showroom"
                            />
                            <button
                              type="button"
                              disabled={isPullingGodown || loc.quantity <= 0}
                              onClick={async () => {
                                setIsPullingGodown(true);
                                try {
                                  const updated = await onPullStockFromGodown({
                                    productId: godownPrompt.product.id,
                                    fromGodownId: loc.locationId,
                                    quantity: pullQty,
                                  });
                                  if (updated) {
                                    setGodownPrompt(null);
                                    handleBarcodeOrItemAdd('', updated, MAIN_SHOWROOM_ID);
                                  }
                                } finally {
                                  setIsPullingGodown(false);
                                }
                              }}
                              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shadow-xs whitespace-nowrap"
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                              <span>{isBn ? `মেইনে এনে সেল (${pullQty})` : `Transfer to Main & Add (${pullQty})`}</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setGodownPrompt(null)}
                className="px-4 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CAMERA BARCODE SCANNER MODAL */}
      <CameraBarcodeScannerModal
        isOpen={isCameraScannerOpen}
        onClose={() => setIsCameraScannerOpen(false)}
        onScanSuccess={(code) => {
          handleBarcodeOrItemAdd(code);
        }}
        language={language}
        title={isBn ? 'মোবাইল ক্যামেরা বারকোড ও IMEI স্ক্যানার' : 'POS Camera Barcode & IMEI Scanner'}
        subtitle={isBn ? 'পণ্যের বারকোড বা ১৫-ডিজিটের IMEI ক্যামেরার সামনে ধরুন' : 'Align product box barcode or 15-digit IMEI with camera to auto-add to bill'}
        autoCloseOnSuccess={false}
      />

      <BenefitPayConfirmModal
        isOpen={Boolean(benefitPayConfirm)}
        amount={benefitPayConfirm?.amount || 0}
        currency={settings.currency || 'BHD'}
        bankAccounts={bankAccounts}
        initialBankId={benefitPayConfirm?.initialBankId}
        contextLabel={isBn ? 'POS ইনভয়েস BenefitPay জমা' : 'POS Sale BenefitPay Deposit'}
        language={language}
        onCancel={() => setBenefitPayConfirm(null)}
        onConfirm={(chosenBankId) => {
          const pending = benefitPayConfirm;
          setBenefitPayConfirm(null);
          if (!pending) return;
          updateActiveBill((prev) => ({ ...prev, bankAccountId: chosenBankId }));
          if (pending.action.kind === 'complete_bill') {
            completeCurrentBill(pending.action.openPrintModal, chosenBankId);
          } else {
            void executeSendWhatsApp(pending.action.saveSale, chosenBankId);
          }
        }}
      />
    </div>
  );
};
