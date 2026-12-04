import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Truck,
  PlusCircle,
  Search,
  Calendar,
  Receipt,
  User,
  Phone,
  Package,
  Barcode,
  CheckCircle,
  AlertCircle,
  Clock,
  Printer,
  Trash2,
  Eye,
  X,
  CreditCard,
  Banknote,
  DollarSign,
  ArrowRight,
  ShieldCheck,
  FileText,
  Filter,
  Plus,
  Minus,
  Building2,
  Sparkles,
  Upload,
  Image as ImageIcon,
  ChevronDown,
  Hash,
  QrCode,
  Save,
  RotateCcw,
  RefreshCw,
  HelpCircle,
  Check,
  Percent,
  Edit,
  ClipboardList,
  Lock,
  Camera,
  Warehouse,
  Zap,
} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { rsConfirm, rsAlert, rsPrompt } from './RSDialog';
import {
  BankAccount,
  Godown,
  InventoryItem,
  InventoryAdjustmentLog,
  PartySupplierRecord,
  PurchaseRecord,
  PurchaseItem,
  ShopSettings,
  PaymentMethod,
  StockTransferRecord,
} from '../types';
import {
  formatCurrency,
  formatDateTime,
  formatWhatsAppPhoneNumber,
  getShopCountryLabels,
  optimizeImageForStorage,
  parseSafeIsoDate,
  sanitizeItemWarranty,
} from '../utils/helpers';
import {
  generateCollisionFreeId,
  generateNextSequentialId,
  getShopFirstNameCodePrefix,
  normalizeTextKey,
  validateCandidateImeis,
} from '../utils/dedupe';
import { appendNewCostBatch } from '../utils/fifoBatches';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  applyLocationStockAddition,
  generateNextStockTransferId,
  getItemLocationImeis,
  getLocationLabel,
} from '../utils/godowns';
import { formatLocalDateIso } from '../utils/calculations';
import {
  formatBankAccountLabel,
  isBankLinkedPaymentMethod,
  PaymentSettlementMetadata,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector } from './BenefitPayAlertModal';
import { scopedKey, getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import { sendPurchaseViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import { Language } from '../utils/i18n';
import { BarcodeStickerModal, BarcodeStickerItem } from './BarcodeStickerModal';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';
import { BatchPrintItem } from './BarcodeGeneratorPage';
import {
  parseSupplierBillMultiTier,
  parsePastedInvoiceDocument,
  parseBillTextWithAI,
  ParsedBillItem,
} from '../utils/billParser';

export interface PurchaseGridRow {
  id: string;
  productId?: string;
  itemName: string;
  category: string;
  brand: string;
  barcode?: string; // Product SKU or Barcode (auto or manual)
  isAutoBarcode?: boolean;
  serials: string[]; // IMEIs or Serial numbers
  description: string;
  batchNo: string;
  quantity: number;
  unit: string;
  pricePerUnit: number; // Buy price
  sellPrice: number;
  discountType: '%' | 'amount';
  discountValue: number;
  taxPercent: number;
  amount: number;
  warranty: string;
  locationMode?: 'main' | 'godown' | 'split';
  mainQty?: number;
  godownId?: string;
  godownQty?: number;
}

export interface PurchaseTabDraft {
  tabUid: string;
  tabLabel: string;
  supplierName: string;
  supplierPhone: string;
  supplierVatTrn: string;
  poNo: string;
  poDate: string;
  billNumber: string;
  billDate: string;
  billTime: string;
  paymentTerms: string;
  dueDate: string;
  currency: string;
  rows: PurchaseGridRow[];
  transportName: string;
  deliveryLocation: string;
  vehicleNumber: string;
  deliveryDate: string;
  terms: string;
  paymentType: PaymentMethod | 'Credit / Due';
  paymentStatus: 'Paid' | 'Unpaid';
  paidAmount: number;
  bankAccountId?: string;
  notes: string;
  extraDiscount: number;
  shipping: number;
  adjustment: number;
  attachedBillImage?: string;
  bulkWarrantyEnabled?: boolean;
  bulkWarrantyText?: string;
}

interface PurchasesViewProps {
  purchases: PurchaseRecord[];
  inventory: InventoryItem[];
  parties?: PartySupplierRecord[];
  godowns?: Godown[];
  stockTransfers?: StockTransferRecord[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  language: Language;
  onSavePurchase: (
    newPurchase: PurchaseRecord,
    updatedInventory?: InventoryItem[]
  ) => void;
  onDeletePurchase: (purchaseId: string) => void;
  onUpdatePurchaseDue?: (
    purchaseId: string,
    collectedAmount: number,
    paymentMethod?: PaymentMethod,
    settlementMeta?: PaymentSettlementMetadata
  ) => void;
  onSaveProduct?: (item: InventoryItem) => void;
  onRecordStockTransfers?: (records: StockTransferRecord[]) => void;
  onOpenGodownsTab?: () => void;
  onNavigateToBarcodeStudio?: (purchaseId: string, items: BatchPrintItem[]) => void;
  onOpenImeiLookup?: (imei?: string) => void;
  onClose?: () => void;
  canDeleteRecords?: boolean;
}

const CATEGORIES: InventoryItem['category'][] = [
  'Smartphones',
  'Feature Phones',
  'Tablets',
  'Accessories',
  'Audio & Wearables',
  'Repairs & Parts',
  'Other',
];

const POPULAR_BRANDS = [
  'Apple',
  'Samsung',
  'Xiaomi',
  'Realme',
  'OnePlus',
  'Honor',
  'Huawei',
  'Infinix',
  'Tecno',
  'Anker',
  'JBL',
  'Baseus',
  'Oraimo',
  'Remax',
  'Havit',
];

const UNITS = ['NONE', 'PCS', 'BOX', 'SET', 'KG', 'METER'];

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  purchases,
  inventory,
  parties = [],
  godowns = [],
  stockTransfers = [],
  bankAccounts = [],
  settings,
  language,
  onSavePurchase,
  onDeletePurchase,
  onUpdatePurchaseDue,
  onSaveProduct,
  onRecordStockTransfers,
  onOpenGodownsTab,
  onNavigateToBarcodeStudio,
  onOpenImeiLookup,
  onClose,
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const activeGodowns = useMemo(() => godowns.filter((g) => g.status === 'active'), [godowns]);
  const [defaultRowDestination, setDefaultRowDestination] = useState<string>(MAIN_SHOWROOM_ID);
  const [splitModalRowId, setSplitModalRowId] = useState<string | null>(null);
  const [splitLocMode, setSplitLocMode] = useState<'main' | 'godown' | 'split'>('main');
  const [splitLocGodownId, setSplitLocGodownId] = useState<string>('');
  const [splitLocGodownQty, setSplitLocGodownQty] = useState<number>(0);

  // Screen View Mode: 'editor' (Vyapar style full purchase invoice) vs 'history' (list of past purchases)
  const [viewMode, setViewMode] = useState<'editor' | 'history'>('editor');

  // Supplier Search & Filter in History mode
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'All' | 'Paid' | 'Partial' | 'Due'>('All');
  const [selectedVoucherPurchase, setSelectedVoucherPurchase] = useState<PurchaseRecord | null>(null);
  const [payingDuePurchase, setPayingDuePurchase] = useState<PurchaseRecord | null>(null);
  const [duePayAmount, setDuePayAmount] = useState<string>('');
  const [duePayMethod, setDuePayMethod] = useState<PaymentMethod>('Cash');
  const [duePayBankId, setDuePayBankId] = useState<string>('');

  // AI Bill Scanner states
  const [isAiScanningBill, setIsAiScanningBill] = useState(false);
  const [aiScanStatus, setAiScanStatus] = useState('');
  const [aiScanSuccessMessage, setAiScanSuccessMessage] = useState<string | null>(null);
  const [aiScanErrorMessage, setAiScanErrorMessage] = useState<string | null>(null);

  // Barcode Sticker Modal for newly purchased or existing purchase items
  const [isBarcodeStickerModalOpen, setIsBarcodeStickerModalOpen] = useState(false);
  const [barcodeStickerItems, setBarcodeStickerItems] = useState<BarcodeStickerItem[]>([]);
  const [barcodeModalTitle, setBarcodeModalTitle] = useState('Print Barcode Stickers for Purchased Items');

  // Global toggle: Auto-generate unique barcodes for new purchase rows (can be toggled or done manually)
  const [globalAutoBarcode, setGlobalAutoBarcode] = useState<boolean>(true);
  const [bulkWarrantySourceRowId, setBulkWarrantySourceRowId] = useState<string | null>(null);
  const [fastSendingPurchaseId, setFastSendingPurchaseId] = useState<string | null>(null);

  const isSavingPurchaseRef = useRef(false);

  // Auto-generate standard 12-digit numeric barcode (Code128 / EAN compatible)
  const generateUniqueBarcodeCode = (prefix: string = '24', extraUsed?: Set<string>): string => {
    const used = new Set(
      [
        ...inventory.flatMap((it) => [it.barcode || '', ...(it.imeiList || [])]),
        ...(tabs || []).flatMap((t) => t.rows.map((r) => r.barcode || '')),
        ...(extraUsed ? Array.from(extraUsed) : []),
      ]
        .filter(Boolean)
        .map((s) => s.trim().toLowerCase())
    );
    for (let i = 0; i < 200; i++) {
      const ts = Date.now().toString().slice(-6);
      const rand = Math.floor(1000 + Math.random() * 9000);
      const candidate = `${prefix}${ts}${rand}`;
      if (!used.has(candidate.toLowerCase())) {
        extraUsed?.add(candidate.toLowerCase());
        return candidate;
      }
    }
    const fallback = `${prefix}${Date.now().toString().slice(-10)}`;
    extraUsed?.add(fallback.toLowerCase());
    return fallback;
  };

  // Create empty initial row for purchase editor
  const defaultPurchaseTax = settings.enableVat
    ? (typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : 10)
    : 0;

  const createBlankRow = (index: number): PurchaseGridRow => ({
    id: `row-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    itemName: '',
    category: 'Smartphones',
    brand: '',
    barcode: '',
    isAutoBarcode: true,
    serials: [],
    description: '',
    batchNo: `BT-${new Date().getFullYear().toString().slice(-2)}${String(index).padStart(2, '0')}`,
    quantity: 1,
    unit: 'PCS',
    pricePerUnit: 0,
    sellPrice: 0,
    discountType: 'amount',
    discountValue: 0,
    taxPercent: defaultPurchaseTax,
    amount: 0,
    warranty: '',
    locationMode: 'main',
    mainQty: 1,
    godownQty: 0,
  });

  // Today's formatted dates
  const todayIso = formatLocalDateIso(new Date());
  const currentTimeStr = new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Calculate default sequential bill number (collision-free even after prior deletions)
  const defaultBillNo = useMemo(() => {
    const year = new Date().getFullYear();
    return generateNextSequentialId(`PUR-${year}-`, purchases.map((p) => p.id), 4);
  }, [purchases]);

  // Initial Purchase Tab
  const createFreshPurchaseTab = (
    tabNumber: number,
    existingTabs: PurchaseTabDraft[] = []
  ): PurchaseTabDraft => {
    const year = new Date().getFullYear();
    const existingBillNos = [
      ...purchases.map((p) => p.billNumber || p.supplierInvoiceNo || ''),
      ...existingTabs.map((t) => t.billNumber || ''),
    ];
    return {
    tabUid: `tab-${Date.now()}-${tabNumber}`,
    tabLabel: `Purchase #${tabNumber}`,
    supplierName: '',
    supplierPhone: '',
    supplierVatTrn: '',
    poNo: '',
    poDate: todayIso,
    billNumber: generateNextSequentialId(`BILL-${year}-`, existingBillNos, 4, tabNumber),
    billDate: todayIso,
    billTime: currentTimeStr,
    paymentTerms: 'Due On Receipt',
    dueDate: todayIso,
    currency: 'BHD - Bahraini Dinar',
    rows: Array.from({ length: 6 }, (_, idx) => createBlankRow(idx + 1)),
    transportName: '',
    deliveryLocation: '',
    vehicleNumber: '',
    deliveryDate: todayIso,
    terms: settings.defaultTerms || '',
    paymentType: 'Cash',
    paymentStatus: 'Paid',
    paidAmount: 0,
    notes: '',
    extraDiscount: 0,
    shipping: 0,
    adjustment: 0,
    attachedBillImage: undefined,
    bulkWarrantyEnabled: false,
    bulkWarrantyText: '',
  };
  };

  // Multi-Purchase Tabs State
  const [tabs, setTabs] = useState<PurchaseTabDraft[]>(() => [createFreshPurchaseTab(1, [])]);
  const [activeTabUid, setActiveTabUid] = useState<string>(tabs[0].tabUid);

  // Active Draft
  const activeTab = useMemo(() => {
    return tabs.find((t) => t.tabUid === activeTabUid) || tabs[0];
  }, [tabs, activeTabUid]);

  const updateActiveTab = (updater: (prev: PurchaseTabDraft) => PurchaseTabDraft) => {
    setTabs((prev) => prev.map((t) => (t.tabUid === activeTab.tabUid ? updater(t) : t)));
  };

  // Add new purchase tab
  const handleAddNewTab = () => {
    const newTab = createFreshPurchaseTab(tabs.length + 1, tabs);
    setTabs((prev) => [...prev, newTab]);
    setActiveTabUid(newTab.tabUid);
  };

  // Close tab
  const handleCloseTab = (tabUidToClose: string) => {
    if (tabs.length === 1) {
      // Just reset the single tab
      setTabs([createFreshPurchaseTab(1, [])]);
      return;
    }
    const remaining = tabs.filter((t) => t.tabUid !== tabUidToClose);
    setTabs(remaining);
    if (activeTab.tabUid === tabUidToClose) {
      setActiveTabUid(remaining[0].tabUid);
    }
  };

  // Active Row Autocomplete Dropdown State
  const [activeDropdownRowId, setActiveDropdownRowId] = useState<string | null>(null);
  const [itemSearchQuery, setItemSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const supplierDropdownContainerRef = useRef<HTMLDivElement | null>(null);

  // Quick Paste Invoice / Items Modal State
  const [showQuickPasteModal, setShowQuickPasteModal] = useState<boolean>(false);
  const [quickPasteText, setQuickPasteText] = useState<string>('');
  const [quickPastePreviewItems, setQuickPastePreviewItems] = useState<ParsedBillItem[]>([]);
  const [quickPasteMeta, setQuickPasteMeta] = useState<{
    supplierName?: string;
    supplierPhone?: string;
    billNumber?: string;
    billDate?: string;
  }>({});
  const [isQuickPasteAiLoading, setIsQuickPasteAiLoading] = useState<boolean>(false);
  const [quickPasteFeedback, setQuickPasteFeedback] = useState<string | null>(null);

  // Auto-parse live preview whenever Quick Paste text changes
  useEffect(() => {
    if (!showQuickPasteModal) return;
    if (!quickPasteText.trim()) {
      setQuickPastePreviewItems([]);
      setQuickPasteMeta({});
      return;
    }
    const doc = parsePastedInvoiceDocument(quickPasteText);
    setQuickPastePreviewItems(doc.items);
    setQuickPasteMeta({
      supplierName: doc.supplierName,
      supplierPhone: doc.supplierPhone,
      billNumber: doc.billNumber,
      billDate: doc.billDate,
    });
  }, [quickPasteText, showQuickPasteModal]);

  const handleQuickPasteFromClipboard = async () => {
    try {
      if (navigator?.clipboard?.readText) {
        const clipText = await navigator.clipboard.readText();
        if (clipText && clipText.trim()) {
          setQuickPasteText(clipText);
          setQuickPasteFeedback(
            isBn ? '✓ ক্লিপবোর্ড থেকে লেখা পেস্ট হয়েছে!' : '✓ Pasted text from clipboard!'
          );
          setTimeout(() => setQuickPasteFeedback(null), 3500);
          return;
        }
      }
    } catch {
      // Browser denied clipboard read; prompt manual paste
    }
    setQuickPasteFeedback(
      isBn
        ? 'নিচের বক্সে ট্যাপ/ক্লিক করে Paste (Ctrl+V) চাপুন।'
        : 'Tap inside the box below and press Paste (Ctrl+V).'
    );
    setTimeout(() => setQuickPasteFeedback(null), 4000);
  };

  const handleQuickPasteAiClean = async () => {
    if (!quickPasteText.trim() || isQuickPasteAiLoading) return;
    setIsQuickPasteAiLoading(true);
    setQuickPasteFeedback(
      isBn ? '✨ RS-DATABASE দিয়ে এলোমেলো লেখা সাজানো হচ্ছে...' : '✨ Organizing messy text with RS-DATABASE...'
    );
    try {
      const parsed = await parseBillTextWithAI(quickPasteText);
      if (parsed.items && parsed.items.length > 0) {
        setQuickPastePreviewItems(parsed.items);
        setQuickPasteMeta({
          supplierName: parsed.supplierName || undefined,
          supplierPhone: parsed.supplierPhone || undefined,
          billNumber: parsed.billNumber || undefined,
          billDate: parsed.billDate || undefined,
        });
        setQuickPasteFeedback(
          isBn
            ? `✓ RS-DATABASE সফলভাবে ${parsed.items.length}টি আইটেম সাজিয়েছে! নিচে মিলিয়ে নিন।`
            : `✓ RS-DATABASE cleanly extracted ${parsed.items.length} item(s)! Review below.`
        );
      } else {
        setQuickPasteFeedback(
          isBn
            ? 'কোনো পণ্য আলাদা করা যায়নি। অনুগ্রহ করে লেখাটি আরেকটু পরিষ্কার করে পেস্ট করুন।'
            : 'Could not detect items. Please ensure item names and prices are included.'
        );
      }
    } catch (err: any) {
      setQuickPasteFeedback(
        isBn
          ? `RS-DATABASE সাজাতে পারেনি (${err?.message || 'অফলাইন'}), সাধারণ প্রিভিউ দেখানো হচ্ছে।`
          : `RS-DATABASE unavailable (${err?.message || 'offline'}), using offline parser.`
      );
    } finally {
      setIsQuickPasteAiLoading(false);
    }
  };

  const handleUpdatePreviewItem = (
    idx: number,
    patch: Partial<ParsedBillItem>
  ) => {
    setQuickPastePreviewItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const next = { ...item, ...patch };
        if (patch.quantity !== undefined || patch.unitPrice !== undefined) {
          const q = Math.max(1, Number(next.quantity) || 1);
          const u = Math.max(0, Number(next.unitPrice) || 0);
          next.quantity = q;
          next.unitPrice = u;
          next.totalAmount = +(q * u).toFixed(3);
        }
        return next;
      })
    );
  };

  const handleRemovePreviewItem = (idx: number) => {
    setQuickPastePreviewItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleImportPastedItems = () => {
    const itemsToImport =
      quickPastePreviewItems.length > 0
        ? quickPastePreviewItems
        : parsePastedInvoiceDocument(quickPasteText).items;

    if (itemsToImport.length === 0) {
      void rsAlert(
        isBn
          ? 'কোনো পণ্য চিহ্নিত করা যায়নি। প্রতিটি লাইনে পণ্যের নাম ও দাম থাকলে অথবা "RS-DATABASE" চাপলে সহজেই শনাক্ত হবে।'
          : 'No items could be parsed. Include product name and price per line, or click "RS-DATABASE".'
      );
      return;
    }

    updateActiveTab((prev) => {
      let updatedRows = [...prev.rows];
      const hasFilledRows = updatedRows.some((r) => r.itemName.trim().length > 0);
      if (!hasFilledRows) {
        updatedRows = [];
      }

      itemsToImport.forEach((item, idx) => {
        const normName = normalizeTextKey(item.name);
        const matchedInv = inventory.find(
          (inv) =>
            inv.name.toLowerCase() === item.name.toLowerCase() ||
            (normName && normalizeTextKey(inv.name) === normName)
        );

        const serials = Array.isArray(item.serials) ? item.serials.filter(Boolean) : [];
        const finalQty = Math.max(1, serials.length > item.quantity ? serials.length : item.quantity);
        const rawTotal = Math.max(0, Number(item.totalAmount) || 0);
        const rawUnitCost = Math.max(0, Number(item.unitPrice) || 0);
        const unitCost =
          rawUnitCost > 0
            ? rawUnitCost
            : rawTotal > 0
            ? +(rawTotal / finalQty).toFixed(3)
            : matchedInv?.buyPrice || 0;
        const sellPrice =
          Number(item.sellPrice) > 0
            ? Number(item.sellPrice)
            : matchedInv?.sellPrice || 0;

        const bulkW = prev.bulkWarrantyEnabled ? sanitizeItemWarranty(prev.bulkWarrantyText) : '';
        const pastedAmt = rawTotal > 0 ? +rawTotal.toFixed(3) : +(finalQty * unitCost).toFixed(3);
        const pastedTaxP = 0;
        const newRow: PurchaseGridRow = {
          id: `pasted-item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
          productId: matchedInv?.id,
          itemName: matchedInv?.name || item.name,
          category: matchedInv?.category || item.category || 'Smartphones',
          brand: matchedInv?.brand || item.brand || 'General',
          barcode: matchedInv?.barcode || item.barcode || generateUniqueBarcodeCode(),
          isAutoBarcode: !matchedInv?.barcode,
          serials,
          description: '',
          batchNo: `BT-${new Date().getFullYear().toString().slice(-2)}${String(idx + 1).padStart(2, '0')}`,
          quantity: finalQty,
          unit: item.unit || 'PCS',
          pricePerUnit: unitCost,
          sellPrice,
          discountType: '%',
          discountValue: 0,
          taxPercent: pastedTaxP,
          amount: pastedAmt,
          warranty: bulkW,
          locationMode: defaultRowDestination !== MAIN_SHOWROOM_ID ? 'godown' : 'main',
          mainQty: defaultRowDestination !== MAIN_SHOWROOM_ID ? 0 : finalQty,
          godownId: defaultRowDestination !== MAIN_SHOWROOM_ID ? defaultRowDestination : undefined,
          godownQty: defaultRowDestination !== MAIN_SHOWROOM_ID ? finalQty : 0,
        };
        updatedRows.push(newRow);
      });

      return {
        ...prev,
        supplierName: prev.supplierName.trim() ? prev.supplierName : quickPasteMeta.supplierName || prev.supplierName,
        supplierPhone: prev.supplierPhone.trim() ? prev.supplierPhone : quickPasteMeta.supplierPhone || prev.supplierPhone,
        billNumber: prev.billNumber.trim() ? prev.billNumber : quickPasteMeta.billNumber || prev.billNumber,
        billDate: quickPasteMeta.billDate || prev.billDate,
        rows: updatedRows.length > 0 ? updatedRows : [createBlankRow(1)],
      };
    });

    setAiScanSuccessMessage(
      isBn
        ? `✓ Quick Paste থেকে সফলভাবে ${itemsToImport.length}টি পণ্য লোড হয়েছে!`
        : `✓ Successfully loaded ${itemsToImport.length} item(s) via Quick Paste!`
    );
    setTimeout(() => setAiScanSuccessMessage(null), 8000);
    setQuickPasteText('');
    setQuickPastePreviewItems([]);
    setQuickPasteMeta({});
    setQuickPasteFeedback(null);
    setShowQuickPasteModal(false);
  };

  // Close dropdown on outside click (both product rows and supplier dropdown)
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setActiveDropdownRowId(null);
      }
      if (
        supplierDropdownContainerRef.current &&
        !supplierDropdownContainerRef.current.contains(e.target as Node)
      ) {
        setIsSupplierDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Global Keyboard Shortcuts for Purchases: Ctrl+N (Save & Next Bill)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleSavePurchaseRecord(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Filtered inventory products for the autocomplete dropdown
  const filteredProducts = useMemo(() => {
    const q = itemSearchQuery.trim().toLowerCase();
    if (!q) return inventory.slice(0, 15);
    return inventory
      .filter((item) => {
        const nameMatch = item.name.toLowerCase().includes(q);
        const codeMatch =
          item.barcode?.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q) ||
          (item.imeiList || []).some((im) => im.toLowerCase().includes(q));
        const brandMatch = item.brand?.toLowerCase().includes(q);
        return nameMatch || codeMatch || brandMatch;
      })
      .slice(0, 20);
  }, [inventory, itemSearchQuery]);

  // Persistent Custom Suppliers & Deleted Supplier Names
  interface SupplierEntry {
    id: string;
    name: string;
    phone: string;
    vatTrn?: string;
    address?: string;
    notes?: string;
  }

  const [customSuppliers, setCustomSuppliers] = useState<SupplierEntry[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('pos_custom_suppliers'));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [deletedSupplierNames, setDeletedSupplierNames] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(scopedKey('pos_deleted_suppliers'));
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const saveCustomSuppliers = (list: SupplierEntry[]) => {
    setCustomSuppliers(list);
    try {
      localStorage.setItem(scopedKey('pos_custom_suppliers'), JSON.stringify(list));
    } catch (e) {
      console.error(e);
    }
  };

  const saveDeletedSupplierNames = (names: string[]) => {
    setDeletedSupplierNames(names);
    try {
      localStorage.setItem(scopedKey('pos_deleted_suppliers'), JSON.stringify(names));
    } catch (e) {
      console.error(e);
    }
  };

  // Existing unique suppliers extracted from previous purchases + cloud parties + custom directory (excluding deleted)
  const supplierSuggestions = useMemo(() => {
    const map = new Map<string, SupplierEntry>();

    // 1. Add cloud-synced parties directory first
    parties.forEach((p) => {
      const trimmed = p.name?.trim();
      if (trimmed && !deletedSupplierNames.includes(trimmed.toLowerCase())) {
        map.set(trimmed.toLowerCase(), {
          id: p.id || `party-${trimmed.toLowerCase()}`,
          name: trimmed,
          phone: p.phone?.trim() || '',
          vatTrn: p.vatTrn?.trim() || '',
          address: p.address?.trim() || '',
        });
      }
    });

    // 2. Add historical purchase suppliers
    purchases.forEach((p) => {
      const trimmed = p.supplierName?.trim();
      if (trimmed && !deletedSupplierNames.includes(trimmed.toLowerCase())) {
        const key = trimmed.toLowerCase();
        const existing = map.get(key);
        if (!existing) {
          map.set(key, {
            id: `pur-sup-${key}`,
            name: trimmed,
            phone: p.supplierPhone?.trim() || '',
            vatTrn: p.supplierVatTrn?.trim() || '',
          });
        } else {
          if (!existing.phone && p.supplierPhone?.trim()) {
            existing.phone = p.supplierPhone.trim();
          }
          if (!existing.vatTrn && p.supplierVatTrn?.trim()) {
            existing.vatTrn = p.supplierVatTrn.trim();
          }
        }
      }
    });

    // 3. Add custom added/edited suppliers (these override or complement)
    customSuppliers.forEach((s) => {
      const trimmed = s.name.trim();
      if (trimmed && !deletedSupplierNames.includes(trimmed.toLowerCase())) {
        const key = trimmed.toLowerCase();
        const prev = map.get(key);
        map.set(key, {
          ...prev,
          ...s,
          vatTrn: s.vatTrn?.trim() || prev?.vatTrn || '',
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [parties, purchases, customSuppliers, deletedSupplierNames]);

  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);
  const [supplierSearchText, setSupplierSearchText] = useState('');

  // Supplier Add / Edit Modal State
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [supplierModalMode, setSupplierModalMode] = useState<'add' | 'edit'>('add');
  const [supplierForm, setSupplierForm] = useState<SupplierEntry>({
    id: '',
    name: '',
    phone: '',
    vatTrn: '',
    address: '',
    notes: '',
  });
  const [originalSupplierName, setOriginalSupplierName] = useState('');

  const handleOpenAddSupplier = (initialName: string = '') => {
    setSupplierModalMode('add');
    setSupplierForm({
      id: `sup-${Date.now()}`,
      name: initialName || activeTab.supplierName || '',
      phone: activeTab.supplierPhone || '',
      vatTrn: activeTab.supplierVatTrn || '',
      address: '',
      notes: '',
    });
    setOriginalSupplierName('');
    setIsSupplierModalOpen(true);
  };

  const handleOpenEditSupplier = (supplier: SupplierEntry, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSupplierModalMode('edit');
    setSupplierForm({
      id: supplier.id || `sup-${Date.now()}`,
      name: supplier.name,
      phone: supplier.phone || '',
      vatTrn: supplier.vatTrn || '',
      address: supplier.address || '',
      notes: supplier.notes || '',
    });
    setOriginalSupplierName(supplier.name);
    setIsSupplierModalOpen(true);
  };

  const handleDeleteSupplier = async (supplier: SupplierEntry, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const confirmed = await rsConfirm(
      isBn
        ? `আপনি কি নিশ্চিত যে "${supplier.name}" সাপ্লায়ারকে তালিকা থেকে মুছে ফেলতে চান?`
        : `Are you sure you want to delete supplier "${supplier.name}" from existing suppliers?`,
      isBn ? 'RS-Studio • সাপ্লায়ার ডিলিট' : 'RS-Studio • Delete Supplier',
      true
    );
    if (!confirmed) return;

    const lowerName = supplier.name.toLowerCase().trim();
    // Add to deleted list
    const updatedDeleted = Array.from(new Set([...deletedSupplierNames, lowerName]));
    saveDeletedSupplierNames(updatedDeleted);

    // Remove from customSuppliers
    const updatedCustom = customSuppliers.filter((s) => s.name.toLowerCase().trim() !== lowerName);
    saveCustomSuppliers(updatedCustom);

    // If current active tab has this supplier, clear
    if (activeTab.supplierName.toLowerCase().trim() === lowerName) {
      updateActiveTab((prev) => ({
        ...prev,
        supplierName: '',
        supplierPhone: '',
        supplierVatTrn: '',
      }));
    }
  };

  const handleSaveSupplierForm = () => {
    const trimmedName = supplierForm.name.trim();
    if (!trimmedName) {
      rsAlert(isBn ? 'অনুগ্রহ করে সাপ্লায়ারের নাম লিখুন।' : 'Please enter supplier name.');
      return;
    }

    const trimmedPhone = supplierForm.phone.trim();
    const lowerName = trimmedName.toLowerCase();

    // Remove from deleted list if was there
    if (deletedSupplierNames.includes(lowerName)) {
      saveDeletedSupplierNames(deletedSupplierNames.filter((n) => n !== lowerName));
    }

    if (supplierModalMode === 'edit' && originalSupplierName) {
      const origLower = originalSupplierName.toLowerCase().trim();
      if (origLower !== lowerName) {
        // Mark old original name as deleted
        saveDeletedSupplierNames([...deletedSupplierNames, origLower]);
      }
      const existingIdx = customSuppliers.findIndex((s) => s.name.toLowerCase().trim() === origLower);
      let updated: SupplierEntry[];
      if (existingIdx >= 0) {
        updated = [...customSuppliers];
        updated[existingIdx] = { ...supplierForm, name: trimmedName, phone: trimmedPhone };
      } else {
        updated = [...customSuppliers, { ...supplierForm, name: trimmedName, phone: trimmedPhone }];
      }
      saveCustomSuppliers(updated);
    } else {
      // Add mode
      const updated = [
        ...customSuppliers.filter((s) => s.name.toLowerCase().trim() !== lowerName),
        { ...supplierForm, id: `sup-${Date.now()}`, name: trimmedName, phone: trimmedPhone },
      ];
      saveCustomSuppliers(updated);
    }

    // Update active purchase tab
    updateActiveTab((prev) => ({
      ...prev,
      supplierName: trimmedName,
      supplierPhone: trimmedPhone,
      supplierVatTrn: (supplierForm.vatTrn || '').trim(),
    }));

    setIsSupplierModalOpen(false);
    setIsSupplierDropdownOpen(false);
  };

  // =========================================================================
  // MODAL 1: ADD NEW ITEM TO INVENTORY (With full details)
  // User request: "item gore add item click korle pora item er dettail bosanor option thakbe"
  // =========================================================================
  const [isAddItemModalOpen, setIsAddItemModalOpen] = useState(false);
  const [targetRowIdForNewItem, setTargetRowIdForNewItem] = useState<string | null>(null);

  // Add Item Modal Form Fields
  const [newItemName, setNewItemName] = useState('');
  const [newItemCategory, setNewItemCategory] = useState<InventoryItem['category']>('Smartphones');
  const [newItemBrand, setNewItemBrand] = useState('Apple');
  const [newItemBarcode, setNewItemBarcode] = useState('');
  const [isAutoBarcode, setIsAutoBarcode] = useState<boolean>(true);
  const barcodeSvgRef = useRef<SVGSVGElement | null>(null);
  const [newItemBuyPrice, setNewItemBuyPrice] = useState<string>('');
  const [newItemSellPrice, setNewItemSellPrice] = useState<string>('');
  const [newItemStockQty, setNewItemStockQty] = useState<number>(1);
  const [newItemUnit, setNewItemUnit] = useState<string>('PCS');
  const [newItemWarranty, setNewItemWarranty] = useState<string>('');
  const [newItemImeisInput, setNewItemImeisInput] = useState<string>('');
  const [newItemBatchNo, setNewItemBatchNo] = useState<string>('');
  const [addItemError, setAddItemError] = useState('');

  // Auto-generate barcode helper (only runs once when barcode is empty; never overwrites an existing barcode)
  const handleGenerateBarcode = () => {
    if (newItemBarcode && newItemBarcode.trim().length > 0) return;
    const randomCode = generateUniqueBarcodeCode();
    setNewItemBarcode(randomCode);
  };

  // Live SVG barcode generator effect for Add Item modal
  useEffect(() => {
    if (isAddItemModalOpen && newItemBarcode && barcodeSvgRef.current) {
      try {
        JsBarcode(barcodeSvgRef.current, newItemBarcode, {
          format: 'CODE128',
          width: 1.6,
          height: 38,
          displayValue: true,
          fontSize: 12,
          margin: 4,
          background: '#ffffff',
          lineColor: '#0f172a',
        });
      } catch {
        // ignore format issues while typing custom string
      }
    }
  }, [isAddItemModalOpen, newItemBarcode, isAutoBarcode]);

  // Open "Add New Item" Modal
  const handleOpenAddItemModal = (rowId?: string) => {
    setTargetRowIdForNewItem(rowId || activeDropdownRowId);
    setActiveDropdownRowId(null);
    setNewItemName(itemSearchQuery || '');
    setNewItemCategory('Smartphones');
    setNewItemBrand('Apple');
    setIsAutoBarcode(true);
    setNewItemBarcode(generateUniqueBarcodeCode());
    setNewItemBuyPrice('');
    setNewItemSellPrice('');
    setNewItemStockQty(1);
    setNewItemUnit('PCS');
    setNewItemWarranty('');
    setNewItemImeisInput('');
    setNewItemBatchNo(`BT-${new Date().getFullYear().toString().slice(-2)}${Math.floor(100 + Math.random() * 900)}`);
    setAddItemError('');
    setIsAddItemModalOpen(true);
  };

  // Save New Item into Inventory and populate the active row
  const handleSaveNewItemDetails = () => {
    if (!newItemName.trim()) {
      setAddItemError(isBn ? 'অনুগ্রহ করে পণ্যের নাম লিখুন।' : 'Please enter item name.');
      return;
    }

    const buyPriceNum = parseFloat(newItemBuyPrice) || 0;
    const sellPriceNum = parseFloat(newItemSellPrice) || 0;
    const qtyNum = Math.max(1, newItemStockQty || 1);

    // Parse IMEIs
    const imeis = newItemImeisInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const generatedId = `PROD-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const resolvedNewWarranty =
      sanitizeItemWarranty(newItemWarranty) ||
      (activeTab.bulkWarrantyEnabled ? sanitizeItemWarranty(activeTab.bulkWarrantyText) : '');

    const newInventoryItem: InventoryItem = {
      id: generatedId,
      name: newItemName.trim(),
      category: newItemCategory,
      brand: newItemBrand.trim() || 'General',
      barcode: newItemBarcode.trim() || generatedId,
      buyPrice: buyPriceNum,
      sellPrice: sellPriceNum,
      stockQuantity: 0, // Stock will be officially increased upon saving the purchase
      description: resolvedNewWarranty,
      imeiList: [],
      soldImeiList: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // 1. Save directly into inventory
    if (onSaveProduct) {
      onSaveProduct(newInventoryItem);
    }

    // 2. Populate the target row in the purchase table
    const targetId = targetRowIdForNewItem || activeTab.rows[0].id;
    const lineTotal = buyPriceNum * qtyNum;

    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((row) =>
        row.id === targetId
          ? {
              ...row,
              productId: newInventoryItem.id,
              itemName: newInventoryItem.name,
              category: newInventoryItem.category,
              brand: newInventoryItem.brand,
              serials: imeis,
              batchNo: newItemBatchNo || `BT-${new Date().getFullYear().toString().slice(-2)}01`,
              quantity: qtyNum,
              unit: newItemUnit,
              pricePerUnit: buyPriceNum,
              sellPrice: sellPriceNum,
              warranty:
                sanitizeItemWarranty(newItemWarranty) ||
                (prev.bulkWarrantyEnabled ? sanitizeItemWarranty(prev.bulkWarrantyText) : ''),
              amount: lineTotal,
            }
          : row
      ),
    }));

    setIsAddItemModalOpen(false);
  };

  // When user selects an existing product from autocomplete (never auto-copies old warranty; respects bulk mark if active)
  const handleSelectProductIntoRow = (rowId: string, item: InventoryItem) => {
    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((row) => {
        if (row.id !== rowId) return row;
        const lineTotal = item.buyPrice * row.quantity;
        const preservedOrBulkWarranty = row.warranty.trim()
          ? row.warranty
          : prev.bulkWarrantyEnabled
          ? sanitizeItemWarranty(prev.bulkWarrantyText)
          : '';
        return {
          ...row,
          productId: item.id,
          itemName: item.name,
          category: item.category,
          brand: item.brand,
          barcode: item.barcode || row.barcode || generateUniqueBarcodeCode(),
          isAutoBarcode: !item.barcode,
          batchNo: `BT-${new Date().getFullYear().toString().slice(-2)}${String(item.stockQuantity).padStart(2, '0')}`,
          unit: 'PCS',
          pricePerUnit: item.buyPrice,
          sellPrice: item.sellPrice,
          warranty: preservedOrBulkWarranty,
          amount: lineTotal,
        };
      }),
    }));
    setActiveDropdownRowId(null);
  };

  // Row field update helper
  const updateRowField = (
    rowId: string,
    field: keyof PurchaseGridRow,
    value: any
  ) => {
    const strVal = typeof value === 'string' ? value : String(value ?? '');
    let nextBulkSourceRowId: string | null | undefined = undefined;

    updateActiveTab((prev) => {
      const prevBulkText = prev.bulkWarrantyText || '';
      const shouldMirrorRowWarrantyToAll =
        field === 'warranty' &&
        Boolean(prev.bulkWarrantyEnabled) &&
        (prevBulkText.trim() === '' || bulkWarrantySourceRowId === rowId) &&
        prev.rows.every((r) => r.id === rowId || !r.warranty.trim() || r.warranty === prevBulkText);

      if (shouldMirrorRowWarrantyToAll) {
        nextBulkSourceRowId = strVal.trim() ? rowId : null;
      } else if (field === 'warranty' && bulkWarrantySourceRowId === rowId) {
        nextBulkSourceRowId = null;
      }

      return {
        ...prev,
        ...(shouldMirrorRowWarrantyToAll ? { bulkWarrantyText: strVal } : {}),
        rows: prev.rows.map((row) => {
          if (row.id !== rowId) {
            if (shouldMirrorRowWarrantyToAll) {
              return { ...row, warranty: strVal };
            }
            return row;
          }
          let parsedVal = value;
          if (
            field === 'pricePerUnit' ||
            field === 'sellPrice' ||
            field === 'quantity' ||
            field === 'discountValue' ||
            field === 'taxPercent'
          ) {
            parsedVal = value === '' ? 0 : parseFloat(value) || 0;
          }
          const updated = { ...row, [field]: parsedVal };

          // If user typed buy price and hasn't set custom sell price yet, auto-suggest 25% profit margin
          if (field === 'pricePerUnit') {
            const numBuy = parseFloat(value) || 0;
            if ((!row.sellPrice || row.sellPrice === 0) && numBuy > 0) {
              updated.sellPrice = +(numBuy * 1.25).toFixed(3);
            }
          }

          // Auto-generate barcode once ONLY if row has no barcode (and prefer existing inventory barcode if linked)
          if (field === 'itemName' && globalAutoBarcode && (!row.barcode || row.barcode.trim() === '')) {
            if (typeof value === 'string' && value.trim().length > 0) {
              const linkedInv = row.productId ? inventory.find((i) => i.id === row.productId) : undefined;
              if (linkedInv?.barcode) {
                updated.barcode = linkedInv.barcode;
                updated.isAutoBarcode = false;
              } else {
                updated.barcode = generateUniqueBarcodeCode();
                updated.isAutoBarcode = true;
              }
            }
          }

          // If user manually edits barcode, flag isAutoBarcode = false
          if (field === 'barcode') {
            updated.isAutoBarcode = false;
          }

          // Recalculate amount
          const qty = field === 'quantity' ? Number(parsedVal) || 0 : Number(updated.quantity) || 0;
          const price = field === 'pricePerUnit' ? Number(parsedVal) || 0 : Number(updated.pricePerUnit) || 0;
          const discVal = field === 'discountValue' ? Number(parsedVal) || 0 : Number(updated.discountValue) || 0;
          const discType = field === 'discountType' ? value : updated.discountType;
          const taxP = field === 'taxPercent' ? Number(parsedVal) || 0 : Number(updated.taxPercent) || 0;

          const effectiveDiscount =
            discType === '%' ? (price * discVal) / 100 : discVal;
          const priceAfterDisc = Math.max(0, price - effectiveDiscount);
          const sub = priceAfterDisc * qty;
          const taxAmount = (sub * taxP) / 100;
          updated.amount = sub + taxAmount;

          if (field === 'quantity') {
            if (updated.locationMode === 'godown' && updated.godownId) {
              updated.godownQty = qty;
              updated.mainQty = 0;
            } else if (updated.locationMode === 'split' && updated.godownId) {
              const clampedG = Math.min(qty, Math.max(0, Number(updated.godownQty) || 0));
              updated.godownQty = clampedG;
              updated.mainQty = Math.max(0, qty - clampedG);
            } else {
              updated.mainQty = qty;
              updated.godownQty = 0;
            }
          }

          return updated;
        }),
      };
    });

    if (nextBulkSourceRowId !== undefined) {
      setBulkWarrantySourceRowId(nextBulkSourceRowId);
    }
  };

  const handleApplyDefaultDestinationToAll = (destId: string) => {
    setDefaultRowDestination(destId);
    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        const q = Math.max(1, Number(r.quantity) || 1);
        if (destId === MAIN_SHOWROOM_ID) {
          return {
            ...r,
            locationMode: 'main',
            mainQty: q,
            godownId: undefined,
            godownQty: 0,
          };
        }
        return {
          ...r,
          locationMode: 'godown',
          mainQty: 0,
          godownId: destId,
          godownQty: q,
        };
      }),
    }));
  };

  const handleOpenLocationSplitModal = (row: PurchaseGridRow) => {
    const qty = Math.max(1, Number(row.quantity) || 1);
    const defaultGId = row.godownId || activeGodowns[0]?.id || godowns[0]?.id || '';
    const mode = row.locationMode || 'main';
    setSplitModalRowId(row.id);
    setSplitLocMode(mode);
    setSplitLocGodownId(defaultGId);
    setSplitLocGodownQty(
      mode === 'godown'
        ? qty
        : mode === 'split'
        ? Math.min(qty, Math.max(0, Number(row.godownQty) || Math.floor(qty / 2)))
        : 0
    );
  };

  const handleSaveLocationSplitModal = () => {
    if (!splitModalRowId) return;
    const targetRow = activeTab.rows.find((r) => r.id === splitModalRowId);
    if (!targetRow) {
      setSplitModalRowId(null);
      return;
    }
    const totalQty = Math.max(1, Number(targetRow.quantity) || 1);
    const gId = splitLocGodownId || activeGodowns[0]?.id || godowns[0]?.id || '';

    if (splitLocMode !== 'main' && !gId) {
      void rsAlert(
        isBn ? 'আগে একটি গোডাউন তৈরি করুন।' : 'Please create a Godown first.',
        isBn ? 'গোডাউন নেই' : 'No Godown Available'
      );
      return;
    }

    let nextGodownQty = 0;
    if (splitLocMode === 'godown') {
      nextGodownQty = totalQty;
    } else if (splitLocMode === 'split') {
      nextGodownQty = Math.round(Number(splitLocGodownQty) || 0);
      if (nextGodownQty <= 0 || nextGodownQty >= totalQty) {
        void rsAlert(
          isBn
            ? `গোডাউন পরিমাণ ১ থেকে ${Math.max(1, totalQty - 1)} এর মধ্যে হতে হবে।`
            : `Split Godown quantity must be between 1 and ${Math.max(1, totalQty - 1)}.`,
          isBn ? 'ভুল পরিমাণ' : 'Invalid Split Quantity'
        );
        return;
      }
    }

    const nextMainQty = Math.max(0, totalQty - nextGodownQty);
    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((r) =>
        r.id === splitModalRowId
          ? {
              ...r,
              locationMode: splitLocMode,
              mainQty: nextMainQty,
              godownId: splitLocMode === 'main' ? undefined : gId,
              godownQty: nextGodownQty,
            }
          : r
      ),
    }));
    setSplitModalRowId(null);
  };

  // Auto-generate barcodes ONLY for rows that don't already have one (never overwrites existing barcodes)
  const handleAutoBarcodeAllRows = () => {
    const batchUsed = new Set<string>();
    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (!r.barcode || r.barcode.trim() === '') {
          const linkedInv = r.productId ? inventory.find((i) => i.id === r.productId) : undefined;
          const assignedCode = linkedInv?.barcode || generateUniqueBarcodeCode('24', batchUsed);
          batchUsed.add(assignedCode.trim().toLowerCase());
          return {
            ...r,
            barcode: assignedCode,
            isAutoBarcode: !linkedInv?.barcode,
          };
        }
        batchUsed.add(r.barcode.trim().toLowerCase());
        return r;
      }),
    }));
  };

  // Apply a specific VAT rate to all rows in the active purchase draft
  const handleApplyVatToAll = (targetTaxRate: number) => {
    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((row) => {
        const qty = Number(row.quantity) || 0;
        const price = Number(row.pricePerUnit) || 0;
        const discVal = Number(row.discountValue) || 0;
        const effectiveDiscount =
          row.discountType === '%' ? (price * discVal) / 100 : discVal;
        const priceAfterDisc = Math.max(0, price - effectiveDiscount);
        const sub = priceAfterDisc * qty;
        const taxAmount = (sub * targetTaxRate) / 100;

        return {
          ...row,
          taxPercent: targetTaxRate,
          amount: sub + taxAmount,
        };
      }),
    }));
  };

  // 1-Click Toggle VAT on/off across all rows
  const handleToggleAllTax = () => {
    if (isAllTaxActive) {
      handleApplyVatToAll(0);
    } else {
      const rate = activeVatRate > 0 ? activeVatRate : 10;
      handleApplyVatToAll(rate);
    }
  };

  // Toggle Bulk Warranty Mark (works both from top box OR from first filled row if top box was blank)
  const handleToggleBulkWarrantyMark = (checked: boolean) => {
    setBulkWarrantySourceRowId(null);
    updateActiveTab((prev) => {
      if (!checked) {
        return {
          ...prev,
          bulkWarrantyEnabled: false,
        };
      }
      const typedTop = (prev.bulkWarrantyText || '').trim();
      const firstRowWarranty =
        prev.rows.find((r) => (r.warranty || '').trim().length > 0)?.warranty.trim() || '';
      const targetWarranty = typedTop ? prev.bulkWarrantyText || '' : firstRowWarranty;

      return {
        ...prev,
        bulkWarrantyEnabled: true,
        bulkWarrantyText: targetWarranty,
        rows: prev.rows.map((r) => ({ ...r, warranty: targetWarranty })),
      };
    });
  };

  // Update the top Bulk Warranty input (if marked ON, updates rows matching previous bulk value or empty rows so custom rows stay intact)
  const handleChangeBulkWarrantyText = (nextText: string) => {
    setBulkWarrantySourceRowId(null);
    updateActiveTab((prev) => {
      const prevText = prev.bulkWarrantyText || '';
      return {
        ...prev,
        bulkWarrantyText: nextText,
        rows: prev.bulkWarrantyEnabled
          ? prev.rows.map((r) =>
              !r.warranty || r.warranty === prevText ? { ...r, warranty: nextText } : r
            )
          : prev.rows,
      };
    });
  };

  // Force-apply bulk warranty text (or Row 1's warranty if top box is blank) to every row
  const handleApplyBulkWarrantyToAllRows = () => {
    setBulkWarrantySourceRowId(null);
    updateActiveTab((prev) => {
      const typedTop = (prev.bulkWarrantyText || '').trim();
      const firstRowWarranty =
        prev.rows.find((r) => (r.warranty || '').trim().length > 0)?.warranty.trim() || '';
      const targetWarranty = typedTop ? prev.bulkWarrantyText || '' : firstRowWarranty;
      return {
        ...prev,
        bulkWarrantyEnabled: true,
        bulkWarrantyText: targetWarranty,
        rows: prev.rows.map((r) => ({ ...r, warranty: targetWarranty })),
      };
    });
  };

  // Add a new row to the table (inherits bulk warranty ONLY when marked ON)
  const handleAddRow = () => {
    updateActiveTab((prev) => {
      const newRow = createBlankRow(prev.rows.length + 1);
      if (prev.bulkWarrantyEnabled && (prev.bulkWarrantyText || '').trim()) {
        newRow.warranty = prev.bulkWarrantyText || '';
      }
      return {
        ...prev,
        rows: [...prev.rows, newRow],
      };
    });
  };

  // Delete a row
  const handleDeleteRow = (rowId: string) => {
    updateActiveTab((prev) => {
      if (prev.rows.length <= 1) {
        const freshRow = createBlankRow(1);
        if (prev.bulkWarrantyEnabled && (prev.bulkWarrantyText || '').trim()) {
          freshRow.warranty = prev.bulkWarrantyText || '';
        }
        return {
          ...prev,
          rows: [freshRow],
        };
      }
      return {
        ...prev,
        rows: prev.rows.filter((r) => r.id !== rowId),
      };
    });
  };

  // =========================================================================
  // MODAL 2: SERIAL NUMBER / IMEI SCANNER MODAL FOR ROW
  // =========================================================================
  const [editingSerialsRowId, setEditingSerialsRowId] = useState<string | null>(null);
  const [serialsModalInput, setSerialsModalInput] = useState('');
  const [isSerialCameraOpen, setIsSerialCameraOpen] = useState(false);

  const handleOpenSerialsModal = (row: PurchaseGridRow) => {
    setEditingSerialsRowId(row.id);
    setSerialsModalInput((row.serials || []).join('\n'));
  };

  const handleSaveSerialsModal = () => {
    if (!editingSerialsRowId) return;
    const parsed = serialsModalInput
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    updateActiveTab((prev) => ({
      ...prev,
      rows: prev.rows.map((r) => {
        if (r.id !== editingSerialsRowId) return r;
        const nextQty = parsed.length > 0 ? parsed.length : r.quantity;
        const price = Number(r.pricePerUnit) || 0;
        const discVal = Number(r.discountValue) || 0;
        const effectiveDiscount =
          r.discountType === '%' ? (price * discVal) / 100 : discVal;
        const sub = Math.max(0, price - effectiveDiscount) * nextQty;
        const taxP = Number(r.taxPercent) || 0;
        const nextAmt = +(sub + (sub * taxP) / 100).toFixed(3);
        return {
          ...r,
          serials: parsed,
          quantity: nextQty,
          amount: nextAmt,
        };
      }),
    }));
    setEditingSerialsRowId(null);
  };

  // Calculations for current active purchase tab
  const validRows = useMemo(() => {
    return activeTab.rows.filter(
      (r) =>
        r.itemName.trim().length > 0 &&
        (r.amount > 0 || Number(r.pricePerUnit) > 0 || Number(r.sellPrice) > 0 || (r.serials && r.serials.length > 0))
    );
  }, [activeTab.rows]);

  const totalQuantity = useMemo(() => {
    return activeTab.rows.reduce((sum, r) => sum + (r.itemName.trim() ? Number(r.quantity) || 0 : 0), 0);
  }, [activeTab.rows]);

  const grossSubtotal = useMemo(() => {
    return activeTab.rows.reduce((sum, r) => sum + (r.itemName.trim() ? Number(r.amount) || 0 : 0), 0);
  }, [activeTab.rows]);

  const grandTotal = useMemo(() => {
    const afterDisc = Math.max(0, grossSubtotal - (Number(activeTab.extraDiscount) || 0));
    return afterDisc + (Number(activeTab.shipping) || 0) + (Number(activeTab.adjustment) || 0);
  }, [grossSubtotal, activeTab.extraDiscount, activeTab.shipping, activeTab.adjustment]);

  // Active VAT rate from shop settings (defaults to 10% for Bahrain if not set, 0% if disabled)
  const activeVatRate = useMemo(() => {
    if (settings.enableVat === false) return 0;
    return typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : 10;
  }, [settings.enableVat, settings.defaultVatRate]);

  // Tax statistics across current tab rows
  const isAllTaxActive = useMemo(() => {
    const namedRows = activeTab.rows.filter((r) => r.itemName.trim().length > 0);
    if (namedRows.length === 0) return false;
    return namedRows.every((r) => Number(r.taxPercent) > 0);
  }, [activeTab.rows]);

  const isAnyTaxActive = useMemo(() => {
    return activeTab.rows.some((r) => Number(r.taxPercent) > 0);
  }, [activeTab.rows]);

  const allZeroTax = useMemo(() => {
    const namedRows = activeTab.rows.filter((r) => r.itemName.trim().length > 0);
    if (namedRows.length === 0) return true;
    return namedRows.every((r) => Number(r.taxPercent) === 0);
  }, [activeTab.rows]);

  const totalTaxAmount = useMemo(() => {
    return activeTab.rows.reduce((sum, r) => {
      if (!r.itemName.trim()) return sum;
      const qty = Number(r.quantity) || 0;
      const price = Number(r.pricePerUnit) || 0;
      const discVal = Number(r.discountValue) || 0;
      const effectiveDiscount =
        r.discountType === '%' ? (price * discVal) / 100 : discVal;
      const sub = Math.max(0, price - effectiveDiscount) * qty;
      const taxP = Number(r.taxPercent) || 0;
      return sum + (sub * taxP) / 100;
    }, 0);
  }, [activeTab.rows]);

  // Save Purchase to Database
  const handleSavePurchaseRecord = (openBarcodeModalAfterSave: boolean = false) => {
    if (isSavingPurchaseRef.current) return;

    if (!activeTab.supplierName.trim()) {
      void rsAlert(
        isBn
          ? 'অনুগ্রহ করে সাপ্লায়ারের নাম লিখুন বা নির্বাচন করুন।'
          : 'Please enter or select a supplier name.',
        isBn ? 'সাপ্লায়ার প্রয়োজন' : 'Supplier Required'
      );
      return;
    }

    if (validRows.length === 0) {
      void rsAlert(
        isBn
          ? 'অনুগ্রহ করে অন্তত একটি পণ্য ক্রয় তালিকায় যুক্ত করুন।'
          : 'Please add at least one item with valid price to the purchase table.',
        isBn ? 'আইটেম প্রয়োজন' : 'No Valid Items'
      );
      return;
    }

    // Validate IMEIs across all purchase rows against duplicates and existing inventory stock/sold history
    const allPurchaseSerials = validRows.flatMap((r) => (r.serials || []).map((s) => s.trim()).filter(Boolean));
    if (allPurchaseSerials.length > 0) {
      const imeiCheck = validateCandidateImeis(allPurchaseSerials, inventory, { checkSameItemStock: true });
      if (imeiCheck.duplicatesInInput.length > 0) {
        void rsAlert(
          isBn
            ? `ডুপ্লিকেট IMEI/সিরিয়াল পাওয়া গেছে: ${imeiCheck.duplicatesInInput.slice(0, 3).join(', ')}`
            : `Duplicate IMEI/Serial entered in this purchase: ${imeiCheck.duplicatesInInput.slice(0, 3).join(', ')}`,
          isBn ? 'ডুপ্লিকেট IMEI' : 'Duplicate IMEI'
        );
        return;
      }
      if (imeiCheck.conflictsInStock.length > 0) {
        const first = imeiCheck.conflictsInStock[0];
        void rsAlert(
          isBn
            ? `IMEI "${first.imei}" ইতিমধ্যে স্টকে আছে (${first.itemName})। ডুপ্লিকেট IMEI যোগ করা যাবে না।`
            : `IMEI "${first.imei}" already exists in stock (${first.itemName}). Duplicate IMEIs cannot be purchased again.`,
          isBn ? 'ডুপ্লিকেট IMEI' : 'Duplicate IMEI'
        );
        return;
      }
      if (imeiCheck.conflictsInSold.length > 0) {
        const first = imeiCheck.conflictsInSold[0];
        void rsAlert(
          isBn
            ? `IMEI "${first.imei}" ইতিপূর্বে বিক্রি হয়েছে (ইনভয়েস ${first.invoiceId || 'N/A'})।`
            : `IMEI "${first.imei}" was already sold on Invoice ${first.invoiceId || 'N/A'}.`,
          isBn ? 'বিক্রিত IMEI' : 'Sold IMEI Conflict'
        );
        return;
      }
    }

    isSavingPurchaseRef.current = true;
    try {
      const year = new Date().getFullYear();
      const purchaseId = generateNextSequentialId(
        `PUR-${year}-`,
        purchases.map((p) => p.id),
        4
      );
      const purchaseDate = activeTab.billDate || todayIso;

      // Build Purchase Items with exact dokandar-specified retail sale price, barcode, and Main/Godown split
      const purchaseItems: PurchaseItem[] = validRows.map((r) => {
        const buyP = Number(r.pricePerUnit) || 0;
        const rawSellP = Number(r.sellPrice);
        const sellP = !isNaN(rawSellP) && rawSellP > 0 ? rawSellP : (buyP > 0 ? +(buyP * 1.25).toFixed(3) : 0);
        const qty = Math.max(1, Number(r.quantity) || 1);
        const dedupedSerials = Array.from(
          new Set((r.serials || []).map((s) => s.trim()).filter(Boolean))
        );
        const matchedExisting = r.productId ? inventory.find((i) => i.id === r.productId) : undefined;
        const barcodeVal =
          r.isAutoBarcode && matchedExisting?.barcode
            ? matchedExisting.barcode
            : (r.barcode && r.barcode.trim()) ||
              matchedExisting?.barcode ||
              dedupedSerials[0] ||
              generateUniqueBarcodeCode();
        const discVal = Number(r.discountValue) || 0;
        const effectiveDiscount =
          r.discountType === '%' ? (buyP * discVal) / 100 : discVal;
        const netSub = Math.max(0, buyP - effectiveDiscount) * qty;
        const taxP = Number(r.taxPercent) || 0;
        const rowTaxAmt = +((netSub * taxP) / 100).toFixed(3);
        const computedRowTotal = +(netSub + rowTaxAmt).toFixed(3);

        const rowMode = r.locationMode || 'main';
        const rowGodownId = rowMode !== 'main' && r.godownId ? r.godownId : undefined;
        const rowGodownQty = rowGodownId
          ? rowMode === 'godown'
            ? qty
            : Math.min(qty, Math.max(0, Math.round(Number(r.godownQty) || 0)))
          : 0;
        const rowMainQty = Math.max(0, qty - rowGodownQty);
        const rowGodownName = rowGodownId ? getLocationLabel(rowGodownId, godowns) : undefined;

        return {
          productId: r.productId,
          productName: r.itemName.trim(),
          category: r.category || 'Smartphones',
          brand: r.brand || 'General',
          barcode: barcodeVal,
          buyPrice: buyP,
          sellPrice: sellP,
          quantity: qty,
          imeis: dedupedSerials,
          warranty: sanitizeItemWarranty(r.warranty),
          totalCost: Number(r.amount) > 0 ? +Number(r.amount).toFixed(3) : computedRowTotal,
          unit: r.unit,
          description: r.description,
          batchNo: r.batchNo,
          discount: discVal,
          discountType: r.discountType,
          tax: taxP,
          taxAmount: rowTaxAmt,
          locationMode: rowGodownQty > 0 ? (rowMainQty > 0 ? 'split' : 'godown') : 'main',
          mainQty: rowMainQty,
          ...(rowGodownId && rowGodownQty > 0
            ? { godownId: rowGodownId, godownName: rowGodownName, godownQty: rowGodownQty }
            : { godownQty: 0 }),
        };
      });

      // Update Inventory: Add new stock quantity, deduplicated IMEIs & Main/Godown location splits
      const updatedInventory = [...inventory];
      const pendingSplitTransfers: StockTransferRecord[] = [];
      const safePurchaseIsoForTransfers = parseSafeIsoDate(purchaseDate);

      purchaseItems.forEach((pItem) => {
        const targetNameKey = normalizeTextKey(pItem.productName);
        const targetBrandKey = normalizeTextKey(pItem.brand || 'General');
        const existingIdx = updatedInventory.findIndex(
          (i) =>
            (pItem.productId && i.id === pItem.productId) ||
            (normalizeTextKey(i.name) === targetNameKey &&
              (normalizeTextKey(i.brand || 'General') === targetBrandKey || !pItem.brand))
        );

        let finalAffectedItem: InventoryItem;

        if (existingIdx >= 0) {
          const item = updatedInventory[existingIdx];
          const prevStock = Number(item.stockQuantity || 0);
          const newStock = prevStock + pItem.quantity;
          const currentImeis = item.imeiList || [];
          const combinedImeis = Array.from(new Set([...currentImeis, ...(pItem.imeis || [])]));
          const prevBuy = Number(item.buyPrice) || 0;
          const newBuy = Number(pItem.buyPrice) || 0;
          const prevSell = Number(item.sellPrice) || 0;
          const newSell = Number(pItem.sellPrice) || prevSell;
          const nowIso = new Date().toISOString();

          const safePurchaseIso = parseSafeIsoDate(purchaseDate);
          const hasRateChange = prevStock > 0 && Math.abs(prevBuy - newBuy) > 0.001;
          const hasBatchesAlready = Array.isArray(item.costBatches) && item.costBatches.length > 0;

          const fifoResult = appendNewCostBatch(item, {
            qty: pItem.quantity,
            buyPrice: newBuy,
            sellPrice: newSell,
            source: 'purchase',
            date: safePurchaseIso,
            referenceId: purchaseId,
            note: `Purchase ${purchaseId} (${activeTab.supplierName.trim() || 'Supplier'})`,
            addQtyToStock: true,
          });

          const splitLabel =
            (pItem.godownQty || 0) > 0 && pItem.godownId
              ? ` [Main: ${pItem.mainQty ?? 0}, ${pItem.godownName || getLocationLabel(pItem.godownId, godowns)}: ${pItem.godownQty}]`
              : '';

          const purchaseAdjLog: InventoryAdjustmentLog = {
            id: `ADJ-PUR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
            date: safePurchaseIso,
            type: 'purchase_restock',
            previousBuyPrice: prevBuy,
            newBuyPrice: hasRateChange || hasBatchesAlready ? fifoResult.nextBuyPrice : newBuy,
            previousSellPrice: prevSell,
            newSellPrice: hasRateChange || hasBatchesAlready ? fifoResult.nextSellPrice : newSell,
            previousStockQty: prevStock,
            newStockQty: newStock,
            oldBatchQty: prevStock,
            oldBatchCost: prevBuy,
            newBatchQty: pItem.quantity,
            newBatchCost: newBuy,
            referenceId: purchaseId,
            reason:
              Math.abs(prevBuy - newBuy) > 0.001
                ? `Purchase from ${activeTab.supplierName.trim() || 'General Supplier'} (separate FIFO batch @ ${newBuy.toFixed(3)}, old ${prevBuy.toFixed(3)} kept first)${splitLabel}`
                : `Purchase restock from ${activeTab.supplierName.trim() || 'General Supplier'}${splitLabel}`,
            adjustedBy: 'Purchase Stock-In',
          };

          const matchingRow = validRows.find(
            (r) =>
              (r.productId && r.productId === item.id) ||
              normalizeTextKey(r.itemName) === normalizeTextKey(item.name)
          );
          const candidateUpdated: InventoryItem = {
            ...item,
            barcode:
              matchingRow?.isAutoBarcode && item.barcode
                ? item.barcode
                : pItem.barcode || item.barcode,
            buyPrice: hasRateChange || hasBatchesAlready ? fifoResult.nextBuyPrice : newBuy,
            sellPrice: hasRateChange || hasBatchesAlready ? fifoResult.nextSellPrice : newSell,
            stockQuantity: newStock,
            costBatches: fifoResult.nextCostBatches,
            description: sanitizeItemWarranty(pItem.warranty) || item.description || '',
            imeiList: combinedImeis,
            adjustmentHistory: [purchaseAdjLog, ...(item.adjustmentHistory || [])],
            updatedAt: nowIso,
          };

          finalAffectedItem = applyLocationStockAddition(candidateUpdated, {
            addedQty: pItem.quantity,
            godownId: pItem.godownId,
            godownQty: pItem.godownQty || 0,
            addedImeis: pItem.imeis,
          });
          updatedInventory[existingIdx] = finalAffectedItem;
        } else {
          // Create new item in inventory with collision-free ID and initial FIFO cost batch
          const newId =
            pItem.productId && !updatedInventory.some((i) => i.id === pItem.productId)
              ? pItem.productId
              : generateCollisionFreeId('PROD', updatedInventory.map((i) => i.id));
          const purDateIso = parseSafeIsoDate(purchaseDate);
          const initBuy = Number(pItem.buyPrice) || 0;
          const initSell = Number(pItem.sellPrice) || 0;
          const baseNewItem: InventoryItem = {
            id: newId,
            name: pItem.productName,
            category: pItem.category as any,
            brand: pItem.brand,
            buyPrice: initBuy,
            sellPrice: initSell,
            stockQuantity: pItem.quantity,
            costBatches: [
              {
                id: `BATCH-PUR-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
                date: purDateIso,
                buyPrice: initBuy,
                sellPrice: initSell,
                initialQty: pItem.quantity,
                remainingQty: pItem.quantity,
                source: 'purchase',
                referenceId: purchaseId,
                note: `Purchase ${purchaseId}`,
              },
            ],
            barcode:
              pItem.barcode ||
              generateUniqueBarcodeCode(
                '24',
                new Set(updatedInventory.map((it) => (it.barcode || '').trim().toLowerCase()).filter(Boolean))
              ),
            description: sanitizeItemWarranty(pItem.warranty),
            imeiList: pItem.imeis || [],
            soldImeiList: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

          finalAffectedItem = applyLocationStockAddition(baseNewItem, {
            addedQty: pItem.quantity,
            godownId: pItem.godownId,
            godownQty: pItem.godownQty || 0,
            addedImeis: pItem.imeis,
          });
          updatedInventory.unshift(finalAffectedItem);
        }

        if ((pItem.godownQty || 0) > 0 && pItem.godownId) {
          const allGIds = new Set((pItem.imeis || []).map((x) => x.trim().toLowerCase()));
          const imeiInGodown = getItemLocationImeis(finalAffectedItem, pItem.godownId).filter((im) =>
            allGIds.has(im.trim().toLowerCase())
          );
          const nextTrfId = generateNextStockTransferId([
            ...stockTransfers,
            ...pendingSplitTransfers,
          ]);
          pendingSplitTransfers.push({
            id: nextTrfId,
            date: safePurchaseIsoForTransfers,
            productId: finalAffectedItem.id,
            productName: finalAffectedItem.name,
            fromLocationId: MAIN_SHOWROOM_ID,
            fromLocationName: MAIN_SHOWROOM_LABEL,
            toLocationId: pItem.godownId,
            toLocationName: pItem.godownName || getLocationLabel(pItem.godownId, godowns),
            quantity: pItem.godownQty || 0,
            imeis: imeiInGodown.length > 0 ? imeiInGodown : undefined,
            transferType: 'purchase_split',
            notes: `Purchase ${purchaseId} (${activeTab.supplierName.trim() || 'Supplier'}) — Main: ${pItem.mainQty ?? 0} pcs, Godown: ${pItem.godownQty} pcs`,
            transferredBy: 'Purchase Stock-In',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        }
      });

      const isFullyPaid = activeTab.paymentStatus === 'Paid';
      const paidAmt = isFullyPaid
        ? grandTotal
        : Math.min(grandTotal, Math.max(0, Number(activeTab.paidAmount) || 0));
      const dueAmt = Math.max(0, +(grandTotal - paidAmt).toFixed(3));
      const computedStatus: 'Paid' | 'Partial' | 'Due' =
        dueAmt <= 0.001 ? 'Paid' : paidAmt > 0 ? 'Partial' : 'Due';

      const resolvedPaymentMethod: PaymentMethod =
        computedStatus !== 'Due' &&
        activeTab.paymentType &&
        activeTab.paymentType !== 'Credit / Due'
          ? activeTab.paymentType
          : 'Cash';
      const chosenBank =
        paidAmt > 0 && isBankLinkedPaymentMethod(resolvedPaymentMethod)
          ? resolvePreferredBankForPayment(bankAccounts, resolvedPaymentMethod, activeTab.bankAccountId)
          : undefined;

      const purchaseRecord: PurchaseRecord = {
        id: purchaseId,
        supplierName: activeTab.supplierName.trim() || 'General Supplier',
        supplierPhone: activeTab.supplierPhone.trim() || undefined,
        ...(activeTab.supplierVatTrn.trim() ? { supplierVatTrn: activeTab.supplierVatTrn.trim() } : {}),
        supplierInvoiceNo: activeTab.billNumber.trim() || undefined,
        date: parseSafeIsoDate(purchaseDate),
        items: purchaseItems,
        subtotal: grossSubtotal,
        extraCost: (Number(activeTab.shipping) || 0) + (Number(activeTab.adjustment) || 0),
        totalAmount: grandTotal,
        paymentStatus: computedStatus,
        paidAmount: paidAmt,
        dueAmount: dueAmt,
        paymentMethod: resolvedPaymentMethod,
        ...(chosenBank
          ? { bankAccountId: chosenBank.id, bankName: formatBankAccountLabel(chosenBank) }
          : {}),
        notes: activeTab.notes.trim() || undefined,
        poNo: activeTab.poNo.trim() || undefined,
        poDate: activeTab.poDate ? parseSafeIsoDate(activeTab.poDate) : undefined,
        billNumber: activeTab.billNumber.trim() || undefined,
        paymentTerms: activeTab.paymentTerms || undefined,
        dueDate: activeTab.dueDate ? parseSafeIsoDate(activeTab.dueDate) : undefined,
        transportName: activeTab.transportName.trim() || undefined,
        vehicleNumber: activeTab.vehicleNumber.trim() || undefined,
        deliveryLocation: activeTab.deliveryLocation.trim() || undefined,
        deliveryDate: activeTab.deliveryDate ? parseSafeIsoDate(activeTab.deliveryDate) : undefined,
        terms: activeTab.terms.trim() || undefined,
        shipping: Number(activeTab.shipping) || 0,
        adjustment: Number(activeTab.adjustment) || 0,
        discount: Number(activeTab.extraDiscount) || 0,
        attachedBillImage: activeTab.attachedBillImage,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      onSavePurchase(purchaseRecord, updatedInventory);
      if (pendingSplitTransfers.length > 0 && onRecordStockTransfers) {
        onRecordStockTransfers(pendingSplitTransfers);
      }

      // If user clicked "Save & Generate Barcode" -> Direct Jump to Barcode Studio with all ready barcodes
      if (openBarcodeModalAfterSave) {
      const batchItems: BatchPrintItem[] = [];
      purchaseItems.forEach((item, itemIdx) => {
        const itemSellPrice = Number(item.sellPrice) || Number(item.buyPrice) || 0;
        const itemBarcode = item.barcode || item.productId || generateUniqueBarcodeCode();
        if (item.imeis && item.imeis.length > 0) {
          // Every device with IMEI gets 1 individual barcode sticker
          item.imeis.forEach((im, imIdx) => {
            batchItems.push({
              id: `batch-${purchaseId}-${itemIdx}-imei-${imIdx}`,
              code: im,
              productName: item.productName,
              brand: item.brand,
              sellPrice: itemSellPrice,
              warranty: item.warranty,
              imei: im,
              copies: 1,
            });
          });
          // If total quantity > IMEI count, add remainder as product labels
          if (item.quantity > item.imeis.length) {
            const remainder = item.quantity - item.imeis.length;
            batchItems.push({
              id: `batch-${purchaseId}-${itemIdx}-rem`,
              code: itemBarcode,
              productName: item.productName,
              brand: item.brand,
              sellPrice: itemSellPrice,
              warranty: item.warranty,
              copies: remainder,
            });
          }
        } else {
          // Items without IMEI (accessories, chargers, cases, earphones)
          batchItems.push({
            id: `batch-${purchaseId}-${itemIdx}`,
            code: itemBarcode,
            productName: item.productName,
            brand: item.brand,
            sellPrice: itemSellPrice,
            warranty: item.warranty,
            copies: Math.max(1, item.quantity),
          });
        }
      });

      // Clear draft form once for new purchase
      updateActiveTab(() =>
        createFreshPurchaseTab(tabs.findIndex((t) => t.tabUid === activeTab.tabUid) + 1, tabs)
      );

      // Direct Jump to Barcode Studio with all items & quantities loaded
      if (onNavigateToBarcodeStudio && batchItems.length > 0) {
        onNavigateToBarcodeStudio(purchaseId, batchItems);
        return;
      }

      // Fallback modal if onNavigateToBarcodeStudio is not provided
      if (batchItems.length > 0) {
        const stickers: BarcodeStickerItem[] = batchItems.map((b) => ({
          code: b.code,
          productName: b.productName,
          brand: b.brand,
          sellPrice: b.sellPrice,
          warranty: b.warranty,
          labelType: b.imei ? 'IMEI' : 'BARCODE',
        }));
        setBarcodeStickerItems(stickers);
        setBarcodeModalTitle(`Print Barcode Stickers for ${purchaseId}`);
        setIsBarcodeStickerModalOpen(true);
      }
    } else {
      // Reset current active tab with fresh blank form
      updateActiveTab(() =>
        createFreshPurchaseTab(tabs.findIndex((t) => t.tabUid === activeTab.tabUid) + 1, tabs)
      );
    }
      void rsAlert(
        isBn
          ? dueAmt > 0
            ? `ক্রয় রেকর্ড (${purchaseId}) সংরক্ষিত হয়েছে!\nবাকি টাকা (${formatCurrency(dueAmt, settings.currency)}) সাপ্লায়ার (${activeTab.supplierName}) এর বাকি তালিকায় যুক্ত হয়েছে।`
            : `ক্রয় রেকর্ড (${purchaseId}) সফলভাবে সংরক্ষিত হয়েছে এবং স্টক আপডেট হয়েছে!`
          : dueAmt > 0
            ? `Purchase record (${purchaseId}) saved!\nRemaining due (${formatCurrency(dueAmt, settings.currency)}) recorded under Supplier Due for ${activeTab.supplierName}.`
            : `Purchase record (${purchaseId}) successfully saved & inventory stock restocked!`,
        isBn ? 'ক্রয় সংরক্ষিত' : 'Purchase Saved'
      );
    } finally {
      setTimeout(() => {
        isSavingPurchaseRef.current = false;
      }, 300);
    }
  };

  // Upload Bill / Receipt Image or PDF & AI Extract Items
  const handleBillImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsAiScanningBill(true);
    setAiScanStatus(
      isBn
        ? 'RS-DATABASE: চালান স্ক্যান ও পণ্যের বিস্তারিত (Cost, Qty, Total, Barcode) রিড করা হচ্ছে...'
        : 'RS-DATABASE: Reading invoice details, cost, quantities, totals & auto barcodes...'
    );
    setAiScanErrorMessage(null);
    setAiScanSuccessMessage(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const mimeType = isPdf ? 'application/pdf' : file.type || 'image/jpeg';

    const reader = new FileReader();
    reader.onload = async (event) => {
      const dataUrl = event.target?.result as string;
      if (!dataUrl) {
        setIsAiScanningBill(false);
        return;
      }

      // Optimize attached image before persisting to purchase draft/Firestore so storage stays minimal (<90 KB)
      let storedBillUrl = dataUrl;
      if (!isPdf) {
        try {
          const opt = await optimizeImageForStorage(file, 'document');
          if (opt.dataUrl) {
            storedBillUrl = opt.dataUrl;
          }
        } catch {
          // keep original if canvas optimization fails
        }
      }

      // Attach optimized file to draft
      updateActiveTab((prev) => ({
        ...prev,
        attachedBillImage: storedBillUrl,
      }));

      try {
        let fileBase64 = dataUrl.split(',')[1] || dataUrl;
        let effectiveMimeType = mimeType;

        // Preserve sharp price/qty digits for tall receipts & wide A4 bills while capping giant camera photos
        if (!isPdf) {
          try {
            const img = new Image();
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve();
              img.onerror = () => reject();
              img.src = dataUrl;
            });
            const maxW = 2000;
            const maxH = 3600;
            let w = img.width;
            let h = img.height;
            if (w > maxW || h > maxH || file.size > 1.8 * 1024 * 1024) {
              const scale = Math.min(1, maxW / Math.max(1, w), maxH / Math.max(1, h));
              w = Math.round(w * scale);
              h = Math.round(h * scale);
              const canvas = document.createElement('canvas');
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(img, 0, 0, w, h);
                const compressedUrl = canvas.toDataURL('image/jpeg', 0.92);
                fileBase64 = compressedUrl.split(',')[1] || compressedUrl;
                effectiveMimeType = 'image/jpeg';
              }
            }
          } catch {
            // fallback to original base64
          }
        }

        const parsed = await parseSupplierBillMultiTier(fileBase64, effectiveMimeType, (statusText) => {
          setAiScanStatus(statusText);
        });

        if (parsed) {
          updateActiveTab((prev) => {
            let updatedRows = [...prev.rows];
            // If active tab only has empty blank rows, clear them
            const hasFilledRows = updatedRows.some((r) => r.itemName.trim().length > 0);
            if (!hasFilledRows) {
              updatedRows = [];
            }

            if (Array.isArray(parsed.items) && parsed.items.length > 0) {
              parsed.items.forEach((item: any, idx: number) => {
                const matchedInv = inventory.find(
                  (inv) => inv.name.toLowerCase() === (item.name || '').toLowerCase()
                );

                const rowQty = Math.max(1, Number(item.quantity) || 1);
                const rawTotal = Math.max(0, Number(item.totalAmount) || 0);
                const rawUnitPrice = Math.max(0, Number(item.unitPrice) || 0);
                const imeis = Array.isArray(item.serials) ? item.serials.map(String).map((s: string) => s.trim()).filter(Boolean) : [];
                const finalQty = imeis.length > 0 ? Math.max(rowQty, imeis.length) : rowQty;
                const buyP =
                  rawUnitPrice > 0
                    ? rawUnitPrice
                    : rawTotal > 0
                    ? +(rawTotal / finalQty).toFixed(3)
                    : matchedInv?.buyPrice || 0;
                const lineTotal = rawTotal > 0 ? +rawTotal.toFixed(3) : +(buyP * finalQty).toFixed(3);

                // Keep printed sell price from bill or existing inventory retail price; never invent guessed markup
                const sellP =
                  Number(item.sellPrice) > 0
                    ? Number(item.sellPrice)
                    : matchedInv?.sellPrice || 0;

                // AUTO BARCODE GENERATION:
                // Every attached bill item automatically receives a unique barcode so "Save & Generate Barcode" is 100% ready
                const rowBarcode =
                  (item.barcode && String(item.barcode).trim()) ||
                  matchedInv?.barcode ||
                  generateUniqueBarcodeCode();

                const bulkW = prev.bulkWarrantyEnabled ? sanitizeItemWarranty(prev.bulkWarrantyText) : '';
                const aiTaxP = 0;
                const aiAmount = lineTotal;
                const newRow: PurchaseGridRow = {
                  id: `bill-item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
                  productId: matchedInv?.id,
                  itemName: item.name || matchedInv?.name || `Product ${idx + 1}`,
                  category: item.category || matchedInv?.category || 'Smartphones',
                  brand: item.brand || matchedInv?.brand || 'General',
                  barcode: rowBarcode,
                  isAutoBarcode: true,
                  serials: imeis,
                  description: '',
                  batchNo: `BT-${new Date().getFullYear().toString().slice(-2)}${String(idx + 1).padStart(2, '0')}`,
                  quantity: finalQty,
                  unit: item.unit || 'PCS',
                  pricePerUnit: buyP,
                  sellPrice: sellP,
                  discountType: '%',
                  discountValue: 0,
                  taxPercent: aiTaxP,
                  amount: aiAmount,
                  warranty: bulkW,
                  locationMode: defaultRowDestination !== MAIN_SHOWROOM_ID ? 'godown' : 'main',
                  mainQty: defaultRowDestination !== MAIN_SHOWROOM_ID ? 0 : finalQty,
                  godownId: defaultRowDestination !== MAIN_SHOWROOM_ID ? defaultRowDestination : undefined,
                  godownQty: defaultRowDestination !== MAIN_SHOWROOM_ID ? finalQty : 0,
                };

                updatedRows.push(newRow);
              });
            }

            return {
              ...prev,
              supplierName: parsed.supplierName || prev.supplierName,
              supplierPhone: parsed.supplierPhone || prev.supplierPhone,
              billNumber: parsed.billNumber || prev.billNumber,
              billDate: parsed.billDate || prev.billDate,
              shipping: parsed.shipping ? Number(parsed.shipping) : prev.shipping,
              adjustment: parsed.adjustment ? Number(parsed.adjustment) : prev.adjustment,
              rows: updatedRows.length > 0 ? updatedRows : [createBlankRow(1)],
            };
          });

          const itemsCount = parsed.items?.length || 0;
          if (itemsCount > 0) {
            setAiScanSuccessMessage(
              isBn
                ? `✓ RS-DATABASE: সফলভাবে ${itemsCount}টি পণ্য চালান থেকে লোড হয়েছে! ক্রয় মূল্য (Cost), পরিমাণ (Qty), মোট (Total), বিক্রয় মূল্য (Sale Price) এবং অটো বারকোড স্বয়ংক্রিয়ভাবে তৈরি হয়েছে।`
                : `✓ RS-DATABASE: Successfully scanned ${itemsCount} item(s)! Cost, Qty, Total, Sale Price & Auto Barcodes are all generated and ready.`
            );
            setTimeout(() => setAiScanSuccessMessage(null), 8000);
          } else {
            setAiScanErrorMessage(
              isBn
                ? `RS-DATABASE: চালানে কোনো পণ্য শনাক্ত হয়নি। অনুগ্রহ করে চালানের স্পষ্ট ছবি বা পিডিএফ আপলোড করুন। ফাইলটি ড্রাফটে যুক্ত রয়েছে।`
                : `RS-DATABASE: No items could be detected in the document. Please ensure the bill is clear. File attached to draft.`
            );
            setTimeout(() => setAiScanErrorMessage(null), 9000);
          }
        }
      } catch (err: any) {
        console.warn('[RS-DATABASE Info]', err);
        let errMsg = err?.message || 'Please retry';
        if (errMsg.includes('429') || errMsg.includes('quota') || errMsg.includes('RESOURCE_EXHAUSTED')) {
          errMsg = 'Daily/Minute scanning limit reached on Free Tier. Please wait 30 seconds before uploading again, or use Quick Paste.';
        }
        setAiScanErrorMessage(
          isBn
            ? `RS-DATABASE: চালান রিড করতে সমস্যা হয়েছে: ${errMsg}। তবে ফাইলটি ড্রাফটে সংযুক্ত রয়েছে।`
            : `RS-DATABASE: Could not parse invoice (${errMsg}). File attached to draft.`
        );
        setTimeout(() => setAiScanErrorMessage(null), 9000);
      } finally {
        setIsAiScanningBill(false);
        setAiScanStatus('');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Filtered purchases for history view
  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      const q = historySearchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        p.id.toLowerCase().includes(q) ||
        p.supplierName.toLowerCase().includes(q) ||
        (p.supplierInvoiceNo && p.supplierInvoiceNo.toLowerCase().includes(q)) ||
        p.items.some((it) => it.productName.toLowerCase().includes(q));

      const matchesStatus =
        historyStatusFilter === 'All' || p.paymentStatus === historyStatusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [purchases, historySearchQuery, historyStatusFilter]);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col font-sans select-none text-slate-800">
      {/* =========================================================================
          1. TOP WINDOW BAR: Company | Help | Versions | Shortcuts | Support
          Matches user screenshot header layout
          ========================================================================= */}
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center justify-between text-xs text-slate-600 shrink-0">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 font-black text-rose-600 tracking-wider">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
            <span>{getShopFirstNameCodePrefix(settings?.shopName, 'QUICK BILL')} POS</span>
          </div>

          <div className="hidden sm:flex items-center gap-3 text-slate-500 font-medium border-l border-slate-200 pl-4">
            <button
              onClick={() => {
                const cl = getShopCountryLabels(settings);
                void rsAlert(`Shop: ${settings.shopName}\n${cl.regShort}: ${settings.crNumber || (cl.isBD ? 'N/A' : '94103-1')}`);
              }}
              className="hover:text-blue-700 cursor-pointer"
            >
              Company
            </button>
            <span>|</span>
            <button
              onClick={() =>
                void rsAlert(`Support: ${settings.phone || 'N/A'}\nLocation: ${settings.address || getShopCountryLabels(settings).defaultAddress}`)
              }
              className="hover:text-blue-700 cursor-pointer"
            >
              Help
            </button>
            <span>|</span>
            <span className="text-slate-400">v2.6 Enterprise</span>
            <span>|</span>
            <button
              onClick={() => void rsAlert('Shortcuts:\nCtrl+T: New Tab\nCtrl+S: Save Purchase\nEsc: Close')}
              className="hover:text-blue-700 cursor-pointer"
            >
              Shortcuts
            </button>
            <span>|</span>
            <button
              onClick={() => window.location.reload()}
              className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
              title="Refresh"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Support Phone & Toggle History */}
        <div className="flex items-center gap-3">
          <div className="hidden md:flex items-center gap-2 text-xs">
            <span className="text-slate-500">Call / Chat Support:</span>
            <a
              href={`https://wa.me/${formatWhatsAppPhoneNumber(settings.phone || '34392298')}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 font-bold px-2 py-0.5 rounded border border-emerald-200 hover:bg-emerald-100 transition-colors"
            >
              <Phone className="w-3 h-3 text-emerald-600" />
              <span>{settings.phone || '34392298'}</span>
            </a>
            <span className="text-slate-300">|</span>
            <a
              href={`tel:${(settings.phone || '34392298').replace(/[^+\d]/g, '')}`}
              className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              Shop Hotline: {settings.phone || '34392298'}
            </a>
          </div>

          <button
            type="button"
            onClick={() => setViewMode(viewMode === 'editor' ? 'history' : 'editor')}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
              viewMode === 'history'
                ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{viewMode === 'history' ? (isBn ? 'নতুন চালানে ফিরে যান' : 'Back to Purchase Form') : (isBn ? 'চালান তালিকা' : 'Purchase History')}</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* =========================================================================
          2. VIEW MODE: HISTORY LIST (If toggled)
          ========================================================================= */}
      {viewMode === 'history' ? (
        <div className="flex-1 p-4 md:p-6 overflow-y-auto max-w-7xl w-full mx-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Truck className="w-5 h-5 text-blue-600" />
                <span>{isBn ? 'সকল ক্রয় ও চালান তালিকা' : 'All Purchase Records & Invoices'}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isBn
                  ? 'সাপ্লায়ার থেকে ক্রয়কৃত পণ্য ও ইনভয়েস ইতিহাস'
                  : 'Track past supplier invoices, restocked items, and print vouchers'}
              </p>
            </div>

            <button
              onClick={() => setViewMode('editor')}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-600/20 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isBn ? '+ নতুন চালান তৈরি করুন' : '+ New Purchase Entry'}</span>
            </button>
          </div>

          {/* Search & Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs">
            <div className="relative flex-1 min-w-[240px]">
              <input
                type="text"
                value={historySearchQuery}
                onChange={(e) => setHistorySearchQuery(e.target.value)}
                placeholder={
                  isBn
                    ? 'সাপ্লায়ার নাম, চালান নম্বর বা পণ্যের নাম দিয়ে খুঁজুন...'
                    : 'Search supplier name, bill #, or product name...'
                }
                className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            </div>

            <div className="flex items-center gap-1 text-xs">
              {(['All', 'Paid', 'Partial', 'Due'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setHistoryStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer ${
                    historyStatusFilter === st
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {filteredPurchases.length === 0 ? (
              <div className="p-12 text-center text-slate-400">
                <Truck className="w-10 h-10 mx-auto mb-2 opacity-30 text-blue-500" />
                <p className="text-sm font-bold text-slate-600">
                  {isBn ? 'কোন ক্রয় রেকর্ড পাওয়া যায়নি' : 'No Purchase Records Found'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-3 px-4"># ID</th>
                      <th className="py-3 px-4">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-3 px-4">{isBn ? 'সাপ্লায়ার' : 'Supplier'}</th>
                      <th className="py-3 px-4">{isBn ? 'আইটেম' : 'Items'}</th>
                      <th className="py-3 px-4">{isBn ? 'সর্বমোট' : 'Total Amount'}</th>
                      <th className="py-3 px-4">{isBn ? 'জমা / বাকি' : 'Paid / Due'}</th>
                      <th className="py-3 px-4">{isBn ? 'অবস্থা' : 'Status'}</th>
                      <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPurchases.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono font-bold text-blue-700">{p.id}</td>
                        <td className="py-3 px-4 text-slate-500">{formatDateTime(p.date)}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">{p.supplierName}</td>
                        <td className="py-3 px-4 text-slate-600 max-w-xs">
                          <div className="truncate">
                            {p.items.map((i) => `${i.productName} (${i.quantity})`).join(', ')}
                          </div>
                          {onOpenImeiLookup && p.items.some((i) => (i.imeis || []).length > 0) && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {p.items
                                .flatMap((i) => i.imeis || [])
                                .slice(0, 3)
                                .map((im) => (
                                  <button
                                    key={im}
                                    type="button"
                                    onClick={() => onOpenImeiLookup(im)}
                                    className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-mono text-[10px] font-bold cursor-pointer inline-flex items-center gap-0.5"
                                    title="Click to track this IMEI"
                                  >
                                    <Search className="w-2.5 h-2.5" />
                                    {im}
                                  </button>
                                ))}
                              {p.items.flatMap((i) => i.imeis || []).length > 3 && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedVoucherPurchase(p)}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 text-[10px] font-bold cursor-pointer"
                                >
                                  +{p.items.flatMap((i) => i.imeis || []).length - 3} more
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">
                          {formatCurrency(p.totalAmount, settings.currency)}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          <div className="text-emerald-700 font-semibold">
                            {isBn ? 'জমা:' : 'Paid:'} {formatCurrency(p.paidAmount || (p.paymentStatus === 'Paid' ? p.totalAmount : 0), settings.currency)}
                          </div>
                          {(p.dueAmount || 0) > 0.001 ? (
                            <div className="text-rose-700 font-black">
                              {isBn ? 'বাকি:' : 'Due:'} {formatCurrency(p.dueAmount || 0, settings.currency)}
                            </div>
                          ) : (
                            <div className="text-slate-400">{isBn ? 'বাকি: 0.000' : 'Due: 0.000'}</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              p.paymentStatus === 'Paid'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.paymentStatus === 'Partial'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {p.paymentStatus === 'Paid'
                              ? isBn
                                ? 'পরিশোধিত'
                                : 'Paid'
                              : p.paymentStatus === 'Partial'
                              ? isBn
                                ? 'আংশিক'
                                : 'Partial'
                              : isBn
                              ? 'বাকি'
                              : 'Supplier Due'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right space-x-1">
                          {onNavigateToBarcodeStudio && (
                            <button
                              onClick={() => {
                                const batchItems: BatchPrintItem[] = [];
                                p.items.forEach((item, itemIdx) => {
                                  const itemSellPrice = Number(item.sellPrice) || Number(item.buyPrice) || 0;
                                  if (item.imeis && item.imeis.length > 0) {
                                    item.imeis.forEach((im, imIdx) => {
                                      batchItems.push({
                                        id: `hist-${p.id}-${itemIdx}-imei-${imIdx}`,
                                        code: im,
                                        productName: item.productName,
                                        brand: item.brand,
                                        sellPrice: itemSellPrice,
                                        warranty: item.warranty,
                                        imei: im,
                                        copies: 1,
                                      });
                                    });
                                    if (item.quantity > item.imeis.length) {
                                      batchItems.push({
                                        id: `hist-${p.id}-${itemIdx}-rem`,
                                        code: item.productId || `${Math.floor(10000000 + Math.random() * 90000000)}`,
                                        productName: item.productName,
                                        brand: item.brand,
                                        sellPrice: itemSellPrice,
                                        warranty: item.warranty,
                                        copies: item.quantity - item.imeis.length,
                                      });
                                    }
                                  } else {
                                    batchItems.push({
                                      id: `hist-${p.id}-${itemIdx}`,
                                      code: item.productId || `${Math.floor(10000000 + Math.random() * 90000000)}`,
                                      productName: item.productName,
                                      brand: item.brand,
                                      sellPrice: itemSellPrice,
                                      warranty: item.warranty,
                                      copies: Math.max(1, item.quantity),
                                    });
                                  }
                                });
                                onNavigateToBarcodeStudio(p.id, batchItems);
                              }}
                              className="px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                              title="Print barcodes for this purchase in Barcode Studio"
                            >
                              <Barcode className="w-3 h-3 text-blue-700" />
                              <span>Barcodes</span>
                            </button>
                          )}
                          {(p.dueAmount || 0) > 0.001 && (
                            <button
                              onClick={() => {
                                setPayingDuePurchase(p);
                                setDuePayAmount(String(+(p.dueAmount || 0).toFixed(3)));
                                setDuePayMethod(
                                  p.paymentMethod && p.paymentMethod !== 'Customer Advance'
                                    ? p.paymentMethod
                                    : 'Cash'
                                );
                                setDuePayBankId(p.bankAccountId || '');
                              }}
                              className="px-2.5 py-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] cursor-pointer inline-flex items-center gap-1 border border-rose-200"
                              title="Pay supplier due"
                            >
                              <span>{isBn ? 'বাকি পরিশোধ' : 'Pay Due'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={fastSendingPurchaseId === p.id}
                            onClick={async () => {
                              let phone = (p.supplierPhone || '').trim();
                              if (!phone) {
                                const entered = await rsPrompt({
                                  title: isBn ? 'পার্টি WhatsApp নম্বর' : 'Party WhatsApp Phone',
                                  message: isBn
                                    ? 'পার্টির WhatsApp নম্বর লিখুন (উদা: +97333001122):'
                                    : 'Enter Party / Supplier WhatsApp number:',
                                  defaultValue: '',
                                  placeholder: '+97333001122',
                                });
                                if (!entered || !entered.trim()) return;
                                phone = entered.trim();
                              }
                              setFastSendingPurchaseId(p.id);
                              try {
                                await sendPurchaseViaWhatsAppBackend({
                                  shopId: getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID,
                                  purchase: p,
                                  settings,
                                  phoneOverride: phone,
                                });
                              } finally {
                                setFastSendingPurchaseId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-[11px] cursor-pointer inline-flex items-center gap-1"
                            title={isBn ? 'ব্যাকএন্ড থেকে পার্টির WhatsApp-এ ভাউচার PNG পাঠান' : 'Send Purchase Voucher PNG via Backend WhatsApp'}
                          >
                            <Zap className="w-3 h-3" />
                            <span>{fastSendingPurchaseId === p.id ? '...' : 'Fast Sent'}</span>
                          </button>
                          <button
                            onClick={() => setSelectedVoucherPurchase(p)}
                            className="px-2.5 py-1 rounded bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 font-bold text-[11px] cursor-pointer"
                          >
                            {isBn ? 'ভাউচার দেখুন' : 'View Voucher'}
                          </button>
                          {canDeleteRecords && (
                            <button
                              onClick={async () => {
                                const confirmed = await rsConfirm(
                                  isBn
                                    ? 'আপনি কি নিশ্চিত এই ক্রয় রেকর্ডটি ডিলিট করতে চান?'
                                    : 'Delete this purchase record?',
                                  'Delete Purchase',
                                  true
                                );
                                if (confirmed) {
                                  onDeletePurchase(p.id);
                                }
                              }}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* =========================================================================
            3. VIEW MODE: FULL-PAGE PURCHASE INVOICE EDITOR
            Matches Vyapar / Accounting software full page screenshot!
            ========================================================================= */
        <div className="flex-1 flex flex-col overflow-y-auto">
          {/* Tabs Bar: Purchase #1 [X] + */}
          <div className="bg-slate-200 border-b border-slate-300 px-4 pt-2 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto">
              {tabs.map((tab) => {
                const isActive = tab.tabUid === activeTab.tabUid;
                return (
                  <div
                    key={tab.tabUid}
                    onClick={() => setActiveTabUid(tab.tabUid)}
                    className={`px-4 py-2 rounded-t-lg text-xs font-bold flex items-center gap-3 cursor-pointer transition-colors border-t-2 ${
                      isActive
                        ? 'bg-white text-slate-900 border-t-blue-600 shadow-xs'
                        : 'bg-slate-300/80 hover:bg-slate-300 text-slate-600 border-t-transparent'
                    }`}
                  >
                    <span>{tab.tabLabel}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCloseTab(tab.tabUid);
                      }}
                      className="p-0.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Close Tab"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleAddNewTab}
                className="p-1.5 rounded-lg text-blue-700 hover:bg-white/80 cursor-pointer ml-1 transition-colors"
                title="Add New Purchase Tab"
              >
                <Plus className="w-4 h-4 font-bold" />
              </button>
            </div>
          </div>

          {/* Page Body Container */}
          <div className="flex-1 p-4 md:p-6 space-y-4 max-w-[1700px] w-full mx-auto">
            {/* Title & Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <h1 className="text-xl font-black text-slate-900 tracking-tight">
                  {isBn ? 'পণ্য ক্রয় চালান' : 'Purchase Invoice'}
                </h1>
                <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full border border-blue-200">
                  {isBn ? `ট্যাব #${tabs.findIndex((t) => t.tabUid === activeTab.tabUid) + 1}` : `Tab #${tabs.findIndex((t) => t.tabUid === activeTab.tabUid) + 1}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-700 to-indigo-700 hover:from-blue-800 hover:to-indigo-800 text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer flex items-center gap-2 transition-all">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <span>{isBn ? '📄 RS-DATABASE (বিল আপলোড)' : '📄 RS-DATABASE (Bill Upload)'}</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf,.pdf"
                    onChange={handleBillImageUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowQuickPasteModal(true)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 cursor-pointer flex items-center gap-1.5 transition-all"
                  title={isBn ? 'টেক্সট পেস্ট করে দ্রুত চালান আইটেম লোড করুন' : 'Quick paste invoice text or item list'}
                >
                  <ClipboardList className="w-4 h-4" />
                  <span>{isBn ? '📋 টেক্সট পেস্ট চালান' : '📋 Quick Paste Bill'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setViewMode('history')}
                  className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold border border-slate-300 cursor-pointer flex items-center gap-1.5 transition-colors shadow-xs"
                >
                  <FileText className="w-4 h-4 text-slate-500" />
                  <span>{isBn ? 'ক্রয় ইতিহাস' : 'Purchase History'}</span>
                </button>
              </div>
            </div>

            {/* RS-DATABASE Status Banner */}
            {isAiScanningBill && (
              <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-purple-800 text-white px-4 py-3 rounded-2xl flex items-center justify-between shadow-lg animate-pulse border border-white/20">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-white/20 rounded-xl">
                    <Sparkles className="w-5 h-5 text-amber-300 animate-spin" />
                  </div>
                  <div>
                    <div className="font-black text-xs sm:text-sm tracking-wide">
                      ⚡ RS-DATABASE Running
                    </div>
                    <div className="text-[11px] text-blue-100">
                      {aiScanStatus ||
                        (isBn
                          ? 'চালানের ছবি/পিডিএফ থেকে পণ্যের তালিকা, পরিমাণ ও দাম রিড করা হচ্ছে...'
                          : 'Reading items, quantities, and prices from invoice via RS-DATABASE...')}
                    </div>
                  </div>
                </div>
                <div className="text-[10px] font-black bg-white/25 px-3 py-1 rounded-full uppercase tracking-wider text-amber-200">
                  RS-DATABASE PRO
                </div>
              </div>
            )}

            {/* AI Scan Success Banner */}
            {aiScanSuccessMessage && (
              <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-3 rounded-2xl flex items-center justify-between text-xs font-bold shadow-xs">
                <div className="flex items-center gap-2.5">
                  <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{aiScanSuccessMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAiScanSuccessMessage(null)}
                  className="text-emerald-700 hover:text-emerald-950 p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* AI Scan Error Banner */}
            {aiScanErrorMessage && (
              <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-2xl flex items-center justify-between text-xs font-bold shadow-xs">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                  <span>{aiScanErrorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAiScanErrorMessage(null)}
                  className="text-amber-700 hover:text-amber-950 p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Top Form Grid: Supplier, PO, Bill Info */}
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                {/* Left: Search by Name/Phone * */}
                <div ref={supplierDropdownContainerRef} className="md:col-span-4 relative">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      {isBn ? 'সাপ্লায়ার নাম / ফোন খুঁজুন' : 'Search by Name/Phone'} <span className="text-rose-600">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleOpenAddSupplier(activeTab.supplierName)}
                      className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer transition-colors"
                      title={isBn ? 'নতুন সাপ্লায়ার যোগ করুন' : 'Add New Supplier'}
                    >
                      <Plus className="w-3 h-3" />
                      <span>{isBn ? 'নতুন সাপ্লায়ার' : 'Add Supplier'}</span>
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      value={activeTab.supplierName}
                      onChange={(e) => {
                        updateActiveTab((prev) => ({
                          ...prev,
                          supplierName: e.target.value,
                        }));
                        setIsSupplierDropdownOpen(true);
                      }}
                      onFocus={() => {
                        setIsSupplierDropdownOpen(true);
                      }}
                      placeholder={isBn ? 'সাপ্লায়ার নাম বা ফোন নম্বর লিখুন...' : 'Type supplier name or phone...'}
                      className="w-full text-xs font-semibold rounded-lg border border-slate-300 px-3 py-2 pr-8 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white"
                    />
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                  </div>

                  {/* Supplier Autocomplete Dropdown */}
                  {isSupplierDropdownOpen && (
                    <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto animate-in fade-in">
                      <div className="p-2 border-b border-slate-100 flex items-center justify-between bg-slate-50 sticky top-0 z-10">
                        <span className="text-[11px] font-bold text-slate-600 uppercase flex items-center gap-1">
                          <Truck className="w-3 h-3 text-blue-600" />
                          <span>{isBn ? 'বিদ্যমান সাপ্লায়ার' : 'Existing Suppliers'}</span>
                          <span className="text-[10px] bg-slate-200 text-slate-700 font-bold px-1.5 py-0.2 rounded-full">
                            {supplierSuggestions.length}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleOpenAddSupplier(activeTab.supplierName)}
                          className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{isBn ? '+ নতুন যোগ করুন' : '+ Add New'}</span>
                        </button>
                      </div>
                      {supplierSuggestions.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-400">
                          <p>{isBn ? 'কোনো সংরক্ষিত সাপ্লায়ার নেই।' : 'No saved suppliers yet.'}</p>
                          <button
                            type="button"
                            onClick={() => handleOpenAddSupplier(activeTab.supplierName)}
                            className="mt-1.5 text-xs text-blue-600 font-bold hover:underline"
                          >
                            {isBn ? 'নতুন সাপ্লায়ার যোগ করুন' : 'Add New Supplier Now'}
                          </button>
                        </div>
                      ) : (
                        supplierSuggestions
                          .filter((s) => s.name.toLowerCase().includes((activeTab.supplierName || '').toLowerCase()))
                          .map((s, idx) => (
                            <div
                              key={s.id || idx}
                              onClick={() => {
                                updateActiveTab((prev) => ({
                                  ...prev,
                                  supplierName: s.name,
                                  supplierPhone: s.phone,
                                  supplierVatTrn: s.vatTrn || '',
                                }));
                                setIsSupplierDropdownOpen(false);
                              }}
                              className="px-3 py-2.5 hover:bg-blue-50 cursor-pointer flex items-center justify-between text-xs border-b border-slate-100 group transition-colors"
                            >
                              <div className="flex-1 pr-2">
                                <div className="font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                                  {s.name}
                                </div>
                                <div className="text-slate-400 font-mono text-[11px] flex items-center gap-2 mt-0.5">
                                  <span>{s.phone || (isBn ? 'ফোন নম্বর নেই' : 'No phone')}</span>
                                  {s.vatTrn && <span className="text-emerald-700 font-semibold">• TRN: {s.vatTrn}</span>}
                                </div>
                              </div>

                              {/* Edit & Delete Action Buttons */}
                              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={(e) => handleOpenEditSupplier(s, e)}
                                  className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-100/70 rounded-lg transition-colors cursor-pointer"
                                  title={isBn ? 'সাপ্লায়ার তথ্য এডিট করুন' : 'Edit Supplier'}
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                {canDeleteRecords && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleDeleteSupplier(s, e)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-100/70 rounded-lg transition-colors cursor-pointer"
                                    title={isBn ? 'সাপ্লায়ার মুছে ফেলুন' : 'Delete Supplier'}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))
                      )}
                    </div>
                  )}

                  <div className="mt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="tel"
                        value={activeTab.supplierPhone}
                        onChange={(e) =>
                          updateActiveTab((prev) => ({
                            ...prev,
                            supplierPhone: e.target.value,
                          }))
                        }
                        placeholder={
                          isBn
                            ? 'পার্টির WhatsApp নম্বর (+973...)'
                            : 'Party WhatsApp Phone (+973...)'
                        }
                        className="w-full text-[11px] font-mono rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white"
                      />
                    </div>
                    <div className="relative">
                      <ShieldCheck className="w-3.5 h-3.5 text-blue-600 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={activeTab.supplierVatTrn}
                        onChange={(e) =>
                          updateActiveTab((prev) => ({
                            ...prev,
                            supplierVatTrn: e.target.value,
                          }))
                        }
                        placeholder={
                          isBn
                            ? 'সাপ্লায়ার VAT TRN (১৫ ডিজিট, ঐচ্ছিক)'
                            : 'Supplier VAT TRN (15 digits, optional)'
                        }
                        className="w-full text-[11px] font-mono rounded-lg border border-slate-300 pl-8 pr-3 py-1.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white"
                      />
                    </div>
                  </div>
                </div>

                {/* Center: PO No. & PO Date */}
                <div className="md:col-span-3 space-y-2">
                  <div>
                    <input
                      type="text"
                      value={activeTab.poNo}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          poNo: e.target.value,
                        }))
                      }
                      placeholder={isBn ? 'পিও নং' : 'PO No.'}
                      className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2 focus:ring-2 focus:ring-blue-500 font-mono"
                    />
                  </div>
                  <div className="relative">
                    <input
                      type="date"
                      value={activeTab.poDate}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          poDate: e.target.value,
                        }))
                      }
                      className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2 focus:ring-2 focus:ring-blue-500 font-mono"
                    />
                  </div>
                </div>

                {/* Right: Bill Info Grid */}
                <div className="md:col-span-5 space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-28 text-slate-500 font-medium text-right shrink-0">{isBn ? 'চালান নম্বর' : 'Bill Number'}</span>
                    <input
                      type="text"
                      value={activeTab.billNumber}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          billNumber: e.target.value,
                        }))
                      }
                      placeholder={isBn ? 'চালান নং (যেমন INV-1001)' : 'e.g. INV-1001'}
                      className="flex-1 text-xs font-mono font-bold rounded-lg border border-slate-300 px-2.5 py-1.5 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-28 text-slate-500 font-medium text-right shrink-0">{isBn ? 'চালান তারিখ' : 'Bill Date'}</span>
                    <input
                      type="date"
                      value={activeTab.billDate}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          billDate: e.target.value,
                        }))
                      }
                      className="flex-1 text-xs font-mono rounded-lg border border-slate-300 px-2.5 py-1.5 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-28 text-slate-500 font-medium text-right shrink-0">{isBn ? 'সময়' : 'Time'}</span>
                    <input
                      type="text"
                      value={activeTab.billTime}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          billTime: e.target.value,
                        }))
                      }
                      className="flex-1 text-xs font-mono rounded-lg border border-slate-300 px-2.5 py-1.5 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-28 text-slate-500 font-medium text-right shrink-0">{isBn ? 'পরিশোধের মেয়াদ' : 'Payment Terms'}</span>
                    <select
                      value={activeTab.paymentTerms}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          paymentTerms: e.target.value,
                        }))
                      }
                      className="flex-1 text-xs font-semibold rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white cursor-pointer"
                    >
                      <option value="Due On Receipt">{isBn ? 'রশিদ পাওয়ার সাথে সাথে' : 'Due On Receipt'}</option>
                      <option value="Net 15">{isBn ? '১৫ দিনের মধ্যে' : 'Net 15 Days'}</option>
                      <option value="Net 30">{isBn ? '৩০ দিনের মধ্যে' : 'Net 30 Days'}</option>
                      <option value="Cash Only">{isBn ? 'শুধুমাত্র নগদ' : 'Cash Only'}</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-28 text-slate-500 font-medium text-right shrink-0">{isBn ? 'পরিশোধের শেষ তারিখ' : 'Due Date'}</span>
                    <input
                      type="date"
                      value={activeTab.dueDate}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          dueDate: e.target.value,
                        }))
                      }
                      className="flex-1 text-xs font-mono rounded-lg border border-slate-300 px-2.5 py-1.5 focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-28 text-slate-500 font-medium text-right shrink-0">{isBn ? 'মুদ্রা' : 'Currency'}</span>
                    <select
                      value={activeTab.currency}
                      onChange={(e) =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          currency: e.target.value,
                        }))
                      }
                      className="flex-1 text-xs font-bold rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white cursor-pointer"
                    >
                      <option value="BHD - Bahraini Dinar">BHD - Bahraini Dinar (د.ب)</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Barcode & Supplier VAT Bulk Actions Bar */}
            <div className="bg-gradient-to-r from-indigo-50 via-blue-50 to-emerald-50/70 p-3 rounded-xl border border-indigo-200/80 flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
              {/* Left Side: Auto Barcode */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 font-black text-indigo-950">
                  <Barcode className="w-4 h-4 text-indigo-600" />
                  <span>{isBn ? 'বারকোড:' : 'Barcode:'}</span>
                </div>

                {/* Auto Barcode Toggle */}
                <label className="flex items-center gap-2 cursor-pointer select-none bg-white px-2.5 py-1 rounded-lg border border-indigo-200 shadow-2xs hover:bg-slate-50 transition-colors">
                  <input
                    type="checkbox"
                    checked={globalAutoBarcode}
                    onChange={(e) => setGlobalAutoBarcode(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-7 h-4 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-indigo-600 relative"></div>
                  <span className="text-[11px] font-bold text-slate-700">
                    {globalAutoBarcode
                      ? isBn
                        ? 'অটো বারকোড: চালু'
                        : 'Auto Barcode: ON'
                      : isBn
                      ? 'অটো বারকোড: বন্ধ'
                      : 'Auto Barcode: OFF'}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={handleAutoBarcodeAllRows}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[11px] shadow-xs flex items-center gap-1.5 cursor-pointer transition-all"
                  title={isBn ? 'সব ফাঁকা ঘরে ইউনিক অটো বারকোড তৈরি করুন' : 'Generate unique auto barcode for all empty rows'}
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>{isBn ? '⚡ সব অটো কোড' : '⚡ Auto Code All'}</span>
                </button>

                {/* Default Stock Destination (Main Showroom vs Godown) */}
                <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-indigo-200 shadow-2xs">
                  <Warehouse className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-700">
                    {isBn ? 'স্টক গন্তব্য:' : 'Destination:'}
                  </span>
                  <select
                    value={defaultRowDestination}
                    onChange={(e) => handleApplyDefaultDestinationToAll(e.target.value)}
                    className="text-[11px] font-bold text-indigo-900 bg-transparent outline-none cursor-pointer"
                  >
                    <option value={MAIN_SHOWROOM_ID}>
                      {isBn ? 'মেইন শোরুম (সব)' : 'Main Showroom (All)'}
                    </option>
                    {activeGodowns.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  {activeGodowns.length === 0 && onOpenGodownsTab && (
                    <button
                      type="button"
                      onClick={onOpenGodownsTab}
                      className="text-[10px] font-bold text-indigo-600 hover:underline ml-1 cursor-pointer"
                    >
                      {isBn ? '+ গোডাউন' : '+ Godown'}
                    </button>
                  )}
                </div>
              </div>

              {/* Right Side: Supplier VAT Bulk Toggle */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 font-black text-emerald-950 bg-white/80 px-2 py-1 rounded-lg border border-emerald-200/80">
                  <Percent className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{isBn ? 'সাপ্লায়ার ভ্যাট:' : 'Supplier VAT:'}</span>
                  <span className="font-mono text-emerald-700 text-[11px]">
                    {isAllTaxActive ? (
                      <span className="text-emerald-800 font-bold">{isBn ? `✓ সব চালু (${activeVatRate}%)` : `✓ Active (${activeVatRate}%)`}</span>
                    ) : allZeroTax ? (
                      <span className="text-slate-500 font-normal">{isBn ? '০% (বন্ধ)' : '0% (Off)'}</span>
                    ) : (
                      <span className="text-amber-700 font-bold">{isBn ? 'মিশ্র ভ্যাট' : 'Mixed'}</span>
                    )}
                  </span>
                </div>

                {/* 1-Click Apply Configured VAT to ALL rows */}
                <button
                  type="button"
                  onClick={() => handleApplyVatToAll(activeVatRate > 0 ? activeVatRate : 10)}
                  className={`px-3 py-1 rounded-lg font-black text-[11px] shadow-2xs flex items-center gap-1 cursor-pointer transition-all ${
                    isAllTaxActive
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300'
                  }`}
                  title={isBn ? `সব পণ্যে ${activeVatRate > 0 ? activeVatRate : 10}% ভ্যাট প্রয়োগ করুন` : `Apply ${activeVatRate > 0 ? activeVatRate : 10}% VAT to all items`}
                >
                  <Check className="w-3 h-3" />
                  <span>{isBn ? `সব সারিতে ভ্যাট অন (${activeVatRate > 0 ? activeVatRate : 10}%)` : `All Rows VAT ON (${activeVatRate > 0 ? activeVatRate : 10}%)`}</span>
                </button>

                {/* 1-Click Remove VAT from ALL rows */}
                <button
                  type="button"
                  onClick={() => handleApplyVatToAll(0)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] shadow-2xs flex items-center gap-1 cursor-pointer transition-all ${
                    allZeroTax
                      ? 'bg-slate-700 text-white shadow-xs font-black'
                      : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-300'
                  }`}
                  title={isBn ? 'সব পণ্য থেকে ভ্যাট সরিয়ে নিন (০%)' : 'Set VAT to 0% for all items'}
                >
                  <X className="w-3 h-3" />
                  <span>{isBn ? 'ভ্যাট ছাড়া (০%)' : 'No VAT (0%)'}</span>
                </button>
              </div>
            </div>

            {/* Bulk Warranty Mark System Bar (1 text + Mark checkbox = applies to all rows, with custom per-row override) */}
            <div className="bg-amber-50/75 p-3 rounded-xl border border-amber-200/90 flex flex-wrap items-center justify-between gap-2.5 text-xs shadow-2xs">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
                <div className="flex items-center gap-1.5 font-black text-amber-950 shrink-0">
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                  <span>{isBn ? 'ওয়ারেন্টি (ঐচ্ছিক):' : 'Bulk Warranty:'}</span>
                </div>

                <div className="relative flex-1 min-w-[190px] max-w-sm">
                  <input
                    type="text"
                    value={activeTab.bulkWarrantyText || ''}
                    onChange={(e) => handleChangeBulkWarrantyText(e.target.value)}
                    placeholder={
                      isBn
                        ? 'যেমন: 1 Year Official বা 6 Months (খালি = নেই)'
                        : 'Type warranty e.g. 1 Year, 6 Months (blank = none)'
                    }
                    className="w-full text-xs font-semibold px-3 py-1.5 pr-7 rounded-lg border border-amber-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                  {(activeTab.bulkWarrantyText || '').length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleChangeBulkWarrantyText('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title={isBn ? 'মুছুন' : 'Clear'}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <label
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border cursor-pointer select-none transition-all font-black text-[11px] ${
                    activeTab.bulkWarrantyEnabled
                      ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                      : 'bg-white hover:bg-amber-100/70 text-amber-900 border-amber-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(activeTab.bulkWarrantyEnabled)}
                    onChange={(e) => handleToggleBulkWarrantyMark(e.target.checked)}
                    className="w-3.5 h-3.5 accent-slate-900 rounded cursor-pointer"
                  />
                  <span>
                    {isBn
                      ? 'সব আইটেমে একই ওয়ারেন্টি মার্ক করুন'
                      : 'Mark Same Warranty for All Items'}
                  </span>
                </label>

                {activeTab.bulkWarrantyEnabled &&
                  activeTab.rows.some(
                    (r) => (r.warranty || '') !== (activeTab.bulkWarrantyText || '')
                  ) && (
                    <button
                      type="button"
                      onClick={handleApplyBulkWarrantyToAllRows}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold text-[11px] cursor-pointer transition-colors"
                      title={
                        isBn
                          ? 'কাস্টম করা সারিগুলোতেও উপরের ওয়ারেন্টি বসান'
                          : 'Re-apply top warranty to all rows (overwrites custom edits)'
                      }
                    >
                      {isBn ? 'সব সারিতে আবার বসান' : 'Apply to All Rows'}
                    </button>
                  )}
              </div>

              <div className="text-[11px] text-amber-900/90 font-semibold">
                {activeTab.bulkWarrantyEnabled
                  ? isBn
                    ? '✓ মার্ক চালু: নতুন বা সব আইটেমে বসবে (নিচে যেকোনো সারিতে আলাদা এডিটও করা যাবে)'
                    : '✓ Marked: Applies to all rows (edit any row below for custom override)'
                  : isBn
                  ? 'অটো ওয়ারেন্টি বন্ধ — নিজে যা লিখবেন বা মার্ক করবেন শুধু সেটাই বসবে'
                  : 'No auto-warranty — only manually typed or marked warranty applies'}
              </div>
            </div>

            {/* =========================================================================
                SPREADSHEET ITEMS TABLE
                Matches table in the user screenshot:
                # | ITEM | BARCODE | SERIAL NO. | DESCRIPTION | BATCH NO. | QTY | UNIT | PRICE/UNIT | SALE PRICE | DISCOUNT | TAX | AMOUNT
                ========================================================================= */}
            <div className="bg-white rounded-xl border border-slate-300 shadow-xs overflow-visible">
              <div className="overflow-x-auto min-h-[300px]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-slate-100 border-b border-slate-300 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-2.5 px-2.5 w-10 text-center border-r border-slate-200">#</th>
                      <th className="py-2.5 px-3 min-w-[260px] border-r border-slate-200">
                        {isBn ? 'আইটেম / পণ্য' : 'ITEM'}
                      </th>
                      <th className="py-2.5 px-3 min-w-[170px] w-48 border-r border-slate-200 bg-indigo-50/80">
                        <div className="flex items-center justify-between gap-1">
                          <div>
                            <div className="text-indigo-950 font-black text-xs">
                              {isBn ? 'বারকোড' : 'BARCODE'}
                            </div>
                            <div className="text-[10px] font-bold text-indigo-700">
                              {isBn ? 'অটো / ম্যানুয়াল' : 'Auto / Manual'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleAutoBarcodeAllRows}
                            className="text-[9px] font-black bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-0.5 rounded shadow-xs cursor-pointer transition-colors"
                            title={isBn ? 'সব ফাঁকা ঘরে অটো বারকোড দিন' : 'Auto generate barcode for all rows'}
                          >
                            {isBn ? '+সব অটো' : '+Auto All'}
                          </button>
                        </div>
                      </th>
                      <th className="py-2.5 px-3 w-32 border-r border-slate-200">
                        {isBn ? 'সিরিয়াল নম্বর' : 'SERIAL NO.'}
                      </th>
                      <th className="py-2.5 px-3 min-w-[195px] w-48 border-r border-slate-200 bg-amber-50/60">
                        <div className="flex items-center justify-between gap-1.5">
                          <div>
                            <div className="text-amber-950 font-black">
                              {isBn ? 'ওয়ারেন্টি (ঐচ্ছিক)' : 'WARRANTY (OPTIONAL)'}
                            </div>
                            <div className="text-[10px] font-bold text-amber-700 normal-case">
                              {activeTab.bulkWarrantyEnabled
                                ? isBn
                                  ? 'মার্ক চালু • কাস্টম এডিট ফ্রি'
                                  : 'Marked • Custom Override Ready'
                                : isBn
                                ? 'ম্যানুয়াল / কাস্টম এন্ট্রি'
                                : 'Manual / Custom Per Item'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleApplyBulkWarrantyToAllRows}
                            className={`text-[9px] font-black px-2 py-0.5 rounded shadow-2xs cursor-pointer transition-colors shrink-0 ${
                              activeTab.bulkWarrantyEnabled
                                ? 'bg-amber-600 hover:bg-amber-700 text-white'
                                : 'bg-white hover:bg-amber-100 text-amber-900 border border-amber-300'
                            }`}
                            title={
                              isBn
                                ? '১ম সারি বা ওপরের ওয়ারেন্টি সব আইটেমে বসান'
                                : 'Copy warranty across all items'
                            }
                          >
                            {isBn ? '✓ সব একই' : '✓ Same All'}
                          </button>
                        </div>
                      </th>
                      <th className="py-2.5 px-3 w-28 border-r border-slate-200">
                        {isBn ? 'ব্যাচ নম্বর' : 'BATCH NO.'}
                      </th>
                      <th className="py-2.5 px-2 w-16 text-center border-r border-slate-200">
                        {isBn ? 'পরিমাণ' : 'QTY'}
                      </th>
                      <th className="py-2.5 px-2 min-w-[140px] border-r border-slate-200 bg-indigo-50/70">
                        <div className="text-indigo-950 font-black text-[11px]">
                          {isBn ? 'গন্তব্য / গোডাউন' : 'DESTINATION / SPLIT'}
                        </div>
                        <div className="text-[9.5px] font-bold text-indigo-700 normal-case">
                          {isBn ? 'শোরুম + গোডাউন ভাগ' : 'Showroom + Godown'}
                        </div>
                      </th>
                      <th className="py-2.5 px-2 w-20 text-center border-r border-slate-200">
                        {isBn ? 'একক' : 'UNIT'}
                      </th>
                      <th className="py-2.5 px-3 min-w-[140px] w-36 border-r border-slate-200 bg-slate-50">
                        <div className="text-slate-800 font-bold">{isBn ? 'ক্রয় মূল্য' : 'PRICE/UNIT'}</div>
                        <div className="text-[10px] font-medium text-slate-500">
                          {isBn
                            ? `ক্রয় রেট (${settings.currency || 'BHD'})`
                            : `Cost Price (${settings.currency || 'BHD'})`}
                        </div>
                      </th>
                      <th className="py-2.5 px-3 min-w-[185px] w-52 border-r border-slate-200 bg-amber-100/90 shadow-xs">
                        <div className="text-amber-950 font-black text-xs sm:text-sm tracking-wide">
                          {isBn ? 'বিক্রয় মূল্য' : 'SALE PRICE'}
                        </div>
                        <div className="text-[10px] font-black text-amber-800">
                          {isBn
                            ? `বিক্রয় রেট (${settings.currency || 'BHD'}) *`
                            : `Retail Price (${settings.currency || 'BHD'}) *`}
                        </div>
                      </th>
                      <th className="py-2.5 px-2 w-24 text-center border-r border-slate-200">
                        {isBn ? 'ছাড়' : 'DISCOUNT'}
                      </th>
                      <th className="py-2 px-2 min-w-[95px] text-center border-r border-slate-200 bg-emerald-50/70">
                        <div className="flex flex-col items-center gap-1">
                          <div className="text-emerald-950 font-black text-[11px]">
                            {isBn ? 'ভ্যাট/ট্যাক্স' : 'TAX / VAT'}
                          </div>
                          <button
                            type="button"
                            onClick={handleToggleAllTax}
                            className={`text-[9px] font-black px-1.5 py-0.5 rounded shadow-2xs cursor-pointer transition-all flex items-center gap-0.5 ${
                              isAllTaxActive
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700'
                                : 'bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300'
                            }`}
                            title={isBn ? `সব সারিতে ${activeVatRate > 0 ? activeVatRate : 10}% ভ্যাট চালু বা বন্ধ করুন` : `Toggle ${activeVatRate > 0 ? activeVatRate : 10}% VAT for all rows`}
                          >
                            {isAllTaxActive ? (
                              <>
                                <Check className="w-2.5 h-2.5" />
                                <span>{isBn ? `সব অন (${activeVatRate > 0 ? activeVatRate : 10}%)` : `All ON (${activeVatRate > 0 ? activeVatRate : 10}%)`}</span>
                              </>
                            ) : (
                              <span>{isBn ? `+সব ভ্যাট (${activeVatRate > 0 ? activeVatRate : 10}%)` : `+All VAT (${activeVatRate > 0 ? activeVatRate : 10}%)`}</span>
                            )}
                          </button>
                        </div>
                      </th>
                      <th className="py-2.5 px-3 w-28 text-right border-r border-slate-200">
                        {isBn ? 'মোট' : 'AMOUNT'}
                      </th>
                      <th className="py-2.5 px-2 w-10 text-center"></th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-200">
                    {activeTab.rows.map((row, index) => {
                      const isDropdownOpen = activeDropdownRowId === row.id;

                      return (
                        <tr key={row.id} className="hover:bg-blue-50/30 transition-colors">
                          {/* Row Number */}
                          <td className="py-2 px-2 text-center font-mono font-bold text-slate-400 border-r border-slate-200">
                            {index + 1}
                          </td>

                          {/* ITEM Cell with Search & + Add Item Dropdown */}
                          <td className="py-1 px-2 relative border-r border-slate-200">
                            <input
                              type="text"
                              value={row.itemName}
                              onChange={(e) => {
                                updateRowField(row.id, 'itemName', e.target.value);
                                setItemSearchQuery(e.target.value);
                                setActiveDropdownRowId(row.id);
                              }}
                              onFocus={() => {
                                setActiveDropdownRowId(row.id);
                                setItemSearchQuery(row.itemName);
                              }}
                              placeholder={
                                isBn
                                  ? 'আইটেম খুঁজতে ক্লিক করুন বা বারকোড স্ক্যান করুন...'
                                  : 'Click search above or scan barcode to add items...'
                              }
                              className="w-full text-xs font-semibold px-2 py-1.5 rounded border border-transparent focus:border-blue-500 focus:bg-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />

                            {/* Dropdown Menu when Item Cell is Active */}
                            {isDropdownOpen && (
                              <div
                                ref={dropdownRef}
                                className="absolute z-40 left-0 top-full mt-1 w-[460px] bg-white border border-slate-300 rounded-xl shadow-2xl overflow-hidden"
                              >
                                {/* CRITICAL: + Add Item Link at the top of dropdown */}
                                <div
                                  onClick={() => handleOpenAddItemModal(row.id)}
                                  className="px-4 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs flex items-center justify-between cursor-pointer border-b border-blue-200 transition-colors"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <Plus className="w-4 h-4 text-blue-700" />
                                    <span>{isBn ? '+ নতুন পণ্য যোগ করুন (সম্পূর্ণ তথ্য)' : '+ Add Item (Full Details)'}</span>
                                  </div>
                                  <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded-full font-semibold">
                                    {isBn ? 'সম্পূর্ণ ফর্ম' : 'Full Details Form'}
                                  </span>
                                </div>

                                {/* Header row of product list: SALE PRICE | PURCHASE PRICE | STOCK */}
                                <div className="px-3 py-1.5 bg-slate-100 text-[10px] font-bold text-slate-500 grid grid-cols-12 uppercase tracking-wider border-b border-slate-200">
                                  <div className="col-span-6">{isBn ? 'পণ্য / বারকোড' : 'Product / Barcode'}</div>
                                  <div className="col-span-2 text-right">{isBn ? 'বিক্রয় মূল্য' : 'Sale Price'}</div>
                                  <div className="col-span-2 text-right">{isBn ? 'ক্রয় মূল্য' : 'Purchase'}</div>
                                  <div className="col-span-2 text-right">{isBn ? 'স্টক' : 'Stock'}</div>
                                </div>

                                {/* Filtered items list */}
                                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                                  {filteredProducts.length === 0 ? (
                                    <div className="p-4 text-center text-xs text-slate-400">
                                      {isBn ? 'কোনো পণ্য পাওয়া যায়নি।' : 'No matching inventory products found.'}
                                      <button
                                        type="button"
                                        onClick={() => handleOpenAddItemModal(row.id)}
                                        className="block mx-auto mt-2 text-blue-600 font-bold hover:underline"
                                      >
                                        {isBn
                                          ? `+ '${itemSearchQuery}' নতুন পণ্য হিসেবে যোগ করুন`
                                          : `+ Click here to add '${itemSearchQuery}' as new item`}
                                      </button>
                                    </div>
                                  ) : (
                                    filteredProducts.map((prod) => (
                                      <div
                                        key={prod.id}
                                        onClick={() => handleSelectProductIntoRow(row.id, prod)}
                                        className="px-3 py-2 hover:bg-blue-50 cursor-pointer grid grid-cols-12 items-center text-xs transition-colors"
                                      >
                                        <div className="col-span-6 pr-2">
                                          <div className="font-bold text-slate-900 truncate">{prod.name}</div>
                                          <div className="text-[10px] text-slate-400 font-mono">
                                            {prod.barcode || prod.id}
                                          </div>
                                        </div>
                                        <div className="col-span-2 text-right font-mono text-slate-700">
                                          {formatCurrency(prod.sellPrice, settings.currency)}
                                        </div>
                                        <div className="col-span-2 text-right font-mono font-bold text-emerald-700">
                                          {formatCurrency(prod.buyPrice, settings.currency)}
                                        </div>
                                        <div className="col-span-2 text-right font-mono">
                                          <span
                                            className={`font-bold ${
                                              prod.stockQuantity > 0 ? 'text-blue-700' : 'text-rose-600'
                                            }`}
                                          >
                                            {prod.stockQuantity}
                                          </span>
                                        </div>
                                      </div>
                                    ))
                                  )}
                                </div>
                              </div>
                            )}
                          </td>

                          {/* BARCODE / CODE Cell with Once-Only Auto & Full Manual Edit */}
                          <td className="py-1 px-2 border-r border-slate-200 bg-indigo-50/20">
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={row.barcode || ''}
                                onChange={(e) => {
                                  updateRowField(row.id, 'barcode', e.target.value);
                                  updateRowField(row.id, 'isAutoBarcode', false);
                                }}
                                placeholder="Scan / auto code"
                                className="w-full text-xs font-mono font-bold px-2 py-1 rounded border border-slate-300 focus:border-indigo-500 focus:bg-white bg-white/95 outline-none text-slate-800 placeholder:text-slate-300"
                                title={isBn ? 'বারকোড লিখুন অথবা স্ক্যানার দিয়ে স্ক্যান করুন' : 'Type barcode or scan with barcode gun'}
                              />
                              <button
                                type="button"
                                disabled={Boolean(row.barcode && row.barcode.trim())}
                                onClick={() => {
                                  if (row.barcode && row.barcode.trim()) return;
                                  const linkedInv = row.productId
                                    ? inventory.find((i) => i.id === row.productId)
                                    : undefined;
                                  if (linkedInv?.barcode) {
                                    updateRowField(row.id, 'barcode', linkedInv.barcode);
                                    updateRowField(row.id, 'isAutoBarcode', false);
                                    return;
                                  }
                                  const code = generateUniqueBarcodeCode();
                                  updateRowField(row.id, 'barcode', code);
                                  updateRowField(row.id, 'isAutoBarcode', true);
                                }}
                                className={`px-2 py-1 rounded text-[10px] font-black flex items-center gap-1 transition-all shrink-0 ${
                                  row.barcode && row.barcode.trim()
                                    ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                                    : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer'
                                }`}
                                title={
                                  row.barcode && row.barcode.trim()
                                    ? isBn
                                      ? 'বারকোড একবার সেট হয়ে গেছে — অটো পরিবর্তন লক করা আছে (দরকার হলে বক্সে ম্যানুয়ালি লিখুন)'
                                      : 'Barcode already set — auto-generate is locked (edit manually in box if needed)'
                                    : isBn
                                    ? 'এই আইটেমে ১টি ইউনিক অটো বারকোড তৈরি করুন'
                                    : 'Generate unique auto barcode (once)'
                                }
                              >
                                {row.barcode && row.barcode.trim() ? (
                                  <>
                                    <Lock className="w-3 h-3" />
                                    <span>{isBn ? 'সেট' : 'Set'}</span>
                                  </>
                                ) : (
                                  <>
                                    <Barcode className="w-3.5 h-3.5" />
                                    <span>{isBn ? 'অটো' : 'Auto'}</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </td>

                          {/* SERIAL NO. / IMEI */}
                          <td className="py-1 px-2 border-r border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleOpenSerialsModal(row)}
                              className="w-full text-left px-2 py-1 rounded bg-slate-100 hover:bg-blue-50 border border-slate-200 text-[11px] font-mono flex items-center justify-between cursor-pointer"
                              title="Click to scan or edit IMEIs / Serials"
                            >
                              <span className="truncate">
                                {row.serials && row.serials.length > 0
                                  ? `${row.serials.length} IMEI(s)`
                                  : 'Enter Serial'}
                              </span>
                              <Hash className="w-3 h-3 text-slate-400 shrink-0" />
                            </button>
                          </td>

                          {/* WARRANTY (OPTIONAL - Supports Bulk Mark + Per-Row Custom Override) */}
                          <td className="py-1 px-2 border-r border-slate-200">
                            <div className="relative flex items-center gap-1">
                              <input
                                type="text"
                                value={row.warranty}
                                onChange={(e) => updateRowField(row.id, 'warranty', e.target.value)}
                                onBlur={() => {
                                  if (bulkWarrantySourceRowId === row.id) {
                                    setBulkWarrantySourceRowId(null);
                                  }
                                }}
                                placeholder={isBn ? 'খালি = কোনো ওয়ারেন্টি নেই' : 'Warranty (blank = none)'}
                                className={`w-full text-xs px-2 py-1 rounded border focus:bg-white outline-none transition-colors ${
                                  activeTab.bulkWarrantyEnabled &&
                                  (row.warranty || '') !== (activeTab.bulkWarrantyText || '')
                                    ? 'border-blue-300 bg-blue-50/70 font-semibold text-blue-950 focus:border-blue-500'
                                    : 'border-transparent focus:border-blue-400'
                                }`}
                              />
                              {activeTab.bulkWarrantyEnabled &&
                                (row.warranty || '') !== (activeTab.bulkWarrantyText || '') && (
                                  <span
                                    className="text-[9px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 shrink-0"
                                    title={isBn ? 'কাস্টম ওয়ারেন্টি' : 'Custom override'}
                                  >
                                    Custom
                                  </span>
                                )}
                            </div>
                          </td>

                          {/* BATCH NO. */}
                          <td className="py-1 px-2 border-r border-slate-200">
                            <input
                              type="text"
                              value={row.batchNo}
                              onChange={(e) => updateRowField(row.id, 'batchNo', e.target.value)}
                              placeholder="Batch No."
                              className="w-full text-xs font-mono px-2 py-1 rounded border border-transparent focus:border-blue-400 focus:bg-white outline-none"
                            />
                          </td>

                          {/* QTY */}
                          <td className="py-1 px-1 border-r border-slate-200">
                            <input
                              type="number"
                              min={1}
                              value={row.quantity}
                              onChange={(e) => updateRowField(row.id, 'quantity', e.target.value)}
                              className="w-full text-center text-xs font-bold font-mono px-1 py-1 rounded border border-transparent focus:border-blue-400 focus:bg-white outline-none"
                            />
                          </td>

                          {/* DESTINATION / GODOWN SPLIT */}
                          <td className="py-1 px-1.5 border-r border-slate-200 bg-indigo-50/20">
                            {(() => {
                              const mode = row.locationMode || 'main';
                              const gLabel = row.godownId ? getLocationLabel(row.godownId, godowns) : '';
                              const mQty = row.mainQty ?? Math.max(0, (Number(row.quantity) || 0) - (Number(row.godownQty) || 0));
                              const gQty = Number(row.godownQty) || 0;
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenLocationSplitModal(row)}
                                  className={`w-full text-left px-2 py-1 rounded border text-[10.5px] font-bold flex items-center justify-between gap-1 cursor-pointer transition-colors ${
                                    mode === 'split'
                                      ? 'bg-purple-50 text-purple-900 border-purple-300 hover:bg-purple-100'
                                      : mode === 'godown'
                                      ? 'bg-indigo-50 text-indigo-900 border-indigo-300 hover:bg-indigo-100'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                  }`}
                                  title={isBn ? 'মেইন শোরুম ও গোডাউনে ভাগ করুন' : 'Click to split stock between Main Showroom and Godown'}
                                >
                                  <span className="truncate font-mono">
                                    {mode === 'split'
                                      ? `Split: M${mQty}+G${gQty}`
                                      : mode === 'godown' && gLabel
                                      ? `${gLabel} (${row.quantity})`
                                      : isBn
                                      ? `মেইন (${row.quantity})`
                                      : `Main (${row.quantity})`}
                                  </span>
                                  <Warehouse className="w-3 h-3 shrink-0 opacity-70" />
                                </button>
                              );
                            })()}
                          </td>

                          {/* UNIT Dropdown */}
                          <td className="py-1 px-1 border-r border-slate-200">
                            <select
                              value={row.unit}
                              onChange={(e) => updateRowField(row.id, 'unit', e.target.value)}
                              className="w-full text-[11px] font-semibold rounded border border-transparent focus:border-blue-400 bg-transparent py-1 cursor-pointer"
                            >
                              {UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* PRICE/UNIT (ক্রয় মূল্য) */}
                          <td className="py-2 px-2 border-r border-slate-200">
                            <input
                              type="number"
                              step="any"
                              value={row.pricePerUnit || ''}
                              onChange={(e) => updateRowField(row.id, 'pricePerUnit', e.target.value)}
                              placeholder="0.000"
                              className="w-full text-right text-xs sm:text-sm font-mono font-bold px-2.5 py-2 rounded-lg border border-slate-300 focus:border-blue-500 focus:bg-white bg-slate-50/70 outline-none text-slate-900"
                            />
                          </td>

                          {/* SALE PRICE (বিক্রয় মূল্য) - Dedicated enlarged input for dokandar retail price */}
                          <td className="py-2 px-2.5 border-r border-slate-200 bg-amber-50/50">
                            <div className="relative">
                              <input
                                type="number"
                                step="any"
                                value={row.sellPrice || ''}
                                onChange={(e) => updateRowField(row.id, 'sellPrice', e.target.value)}
                                placeholder="0.000"
                                className="w-full text-right text-sm sm:text-base font-mono font-black px-3.5 py-2 rounded-xl border-2 border-amber-400 focus:border-amber-600 focus:ring-2 focus:ring-amber-200 bg-white text-slate-950 placeholder:text-slate-300 shadow-xs outline-none transition-all"
                                title={isBn ? 'বিক্রয় মূল্য নির্ধারণ করুন' : 'Set retail sale price'}
                              />
                            </div>
                          </td>

                          {/* DISCOUNT */}
                          <td className="py-1 px-1 border-r border-slate-200">
                            <input
                              type="number"
                              step="any"
                              value={row.discountValue || ''}
                              onChange={(e) => updateRowField(row.id, 'discountValue', e.target.value)}
                              placeholder="0"
                              className="w-full text-center text-xs font-mono px-1 py-1 rounded border border-transparent focus:border-blue-400 focus:bg-white outline-none"
                            />
                          </td>

                          {/* TAX */}
                          <td className="py-1 px-1 border-r border-slate-200">
                            <select
                              value={row.taxPercent}
                              onChange={(e) => updateRowField(row.id, 'taxPercent', e.target.value)}
                              className={`w-full text-[11px] rounded border py-1 cursor-pointer font-bold transition-colors ${
                                Number(row.taxPercent) > 0
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                  : 'border-transparent bg-transparent text-slate-600 focus:border-blue-400'
                              }`}
                            >
                              <option value={0}>0%</option>
                              <option value={5}>5%</option>
                              <option value={10}>10%</option>
                              {activeVatRate !== 0 && activeVatRate !== 5 && activeVatRate !== 10 && (
                                <option value={activeVatRate}>{activeVatRate}% ({isBn ? 'দোকান' : 'Shop'})</option>
                              )}
                              {Number(row.taxPercent) !== 0 &&
                                Number(row.taxPercent) !== 5 &&
                                Number(row.taxPercent) !== 10 &&
                                Number(row.taxPercent) !== activeVatRate && (
                                  <option value={row.taxPercent}>{row.taxPercent}%</option>
                                )}
                            </select>
                          </td>

                          {/* AMOUNT */}
                          <td className="py-1 px-3 text-right font-mono font-bold text-slate-900 border-r border-slate-200">
                            {formatCurrency(row.amount, settings.currency)}
                          </td>

                          {/* Delete Row Button */}
                          <td className="py-1 px-1 text-center">
                            <button
                              type="button"
                              onClick={() => handleDeleteRow(row.id)}
                              className="p-1 rounded text-slate-300 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                              title={isBn ? 'সারি মুছুন' : 'Delete row'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Table Footer: + ADD ROW and Subtotals */}
              <div className="bg-slate-50 border-t border-slate-300 px-4 py-2.5 flex items-center justify-between">
                <button
                  type="button"
                  onClick={handleAddRow}
                  className="px-4 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-blue-400 hover:text-blue-700 text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-blue-600" />
                  <span>{isBn ? 'সারি যোগ করুন' : 'ADD ROW'}</span>
                </button>

                <div className="flex flex-wrap items-center gap-4 sm:gap-6 text-xs font-bold text-slate-700">
                  <div>
                    <span className="text-slate-400 mr-1">{isBn ? 'মোট পরিমাণ:' : 'TOTAL QTY:'}</span>
                    <span className="font-mono text-slate-900">{totalQuantity}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1">{isBn ? 'ভ্যাট/ট্যাক্স মোট:' : 'TOTAL VAT:'}</span>
                    <span className="font-mono text-emerald-700 font-bold">{formatCurrency(totalTaxAmount, settings.currency)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 mr-1">{isBn ? 'মোট মূল্য:' : 'SUBTOTAL:'}</span>
                    <span className="font-mono text-slate-900">{formatCurrency(grossSubtotal, settings.currency)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* =========================================================================
                BOTTOM FORM SECTION:
                Left: Transport, Vehicle, Delivery
                Middle: Payment Type, Description, Images
                Right: Discount, Shipping, Adjustment, Total
                ========================================================================= */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
              {/* Left Column: Logistics / Delivery */}
              <div className="md:col-span-4 space-y-2.5">
                <input
                  type="text"
                  value={activeTab.transportName}
                  onChange={(e) => updateActiveTab((prev) => ({ ...prev, transportName: e.target.value }))}
                  placeholder={isBn ? 'পরিবহন নাম' : 'Transport Name'}
                  className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  type="text"
                  value={activeTab.deliveryLocation}
                  onChange={(e) => updateActiveTab((prev) => ({ ...prev, deliveryLocation: e.target.value }))}
                  placeholder={isBn ? 'ডেলিভারি ঠিকানা' : 'Delivery location'}
                  className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  type="text"
                  value={activeTab.vehicleNumber}
                  onChange={(e) => updateActiveTab((prev) => ({ ...prev, vehicleNumber: e.target.value }))}
                  placeholder={isBn ? 'গাড়ির নম্বর' : 'Vehicle Number'}
                  className="w-full text-xs rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 w-24">{isBn ? 'ডেলিভারি তারিখ:' : 'Delivery Date:'}</span>
                  <input
                    type="date"
                    value={activeTab.deliveryDate}
                    onChange={(e) => updateActiveTab((prev) => ({ ...prev, deliveryDate: e.target.value }))}
                    className="flex-1 text-xs rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <textarea
                    rows={2}
                    value={activeTab.terms}
                    onChange={(e) => updateActiveTab((prev) => ({ ...prev, terms: e.target.value }))}
                    placeholder={isBn ? 'শর্তাবলী (ঐচ্ছিক)' : 'Terms & Conditions (Optional)'}
                    className="w-full text-xs rounded-lg border border-slate-300 p-2.5"
                  />
                </div>
              </div>

              {/* Middle Column: Paid vs Unpaid Toggle & Supplier Due & Notes */}
              <div className="md:col-span-4 space-y-3">
                {/* Paid vs Unpaid Toggle Section */}
                <div className="p-3 rounded-xl border border-slate-300 bg-slate-50/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
                      {isBn ? 'পরিশোধের অবস্থা' : 'Payment Status'}
                    </label>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        activeTab.paymentStatus === 'Paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {activeTab.paymentStatus === 'Paid' ? (isBn ? '✓ পরিশোধিত' : '✓ PAID') : (isBn ? '⚠ বাকি' : '⚠ UNPAID / DUE')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          paymentStatus: 'Paid',
                          paymentType: prev.paymentType === 'Credit / Due' ? 'Cash' : prev.paymentType,
                          paidAmount: grandTotal,
                        }))
                      }
                      className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        activeTab.paymentStatus === 'Paid'
                          ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25 ring-2 ring-emerald-500'
                          : 'bg-white text-slate-700 hover:bg-emerald-50 border border-slate-300'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      <span>{isBn ? 'পরিশোধিত' : 'Paid'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateActiveTab((prev) => ({
                          ...prev,
                          paymentStatus: 'Unpaid',
                          paymentType: 'Credit / Due',
                        }))
                      }
                      className={`py-2 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        activeTab.paymentStatus === 'Unpaid'
                          ? 'bg-rose-600 text-white shadow-md shadow-rose-600/25 ring-2 ring-rose-500'
                          : 'bg-white text-slate-700 hover:bg-rose-50 border border-slate-300'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4" />
                      <span>{isBn ? 'বাকি' : 'Unpaid (Due)'}</span>
                    </button>
                  </div>

                  {/* If Paid: Payment Method */}
                  {activeTab.paymentStatus === 'Paid' ? (
                    <div className="space-y-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          {isBn ? 'পরিশোধের মাধ্যম' : 'Payment Method'}
                        </label>
                        <select
                          value={activeTab.paymentType === 'Credit / Due' ? 'Cash' : activeTab.paymentType}
                          onChange={(e) =>
                            updateActiveTab((prev) => ({
                              ...prev,
                              paymentType: e.target.value as PaymentMethod,
                            }))
                          }
                          className="w-full text-xs font-bold rounded-lg border border-slate-300 p-2 bg-white cursor-pointer"
                        >
                          <option value="Cash">{isBn ? 'নগদ' : 'Cash'}</option>
                          <option value="BenefitPay">{isBn ? 'বেনিফিট পে (BenefitPay)' : 'BenefitPay'}</option>
                          <option value="Bank Transfer">{isBn ? 'ব্যাংক ট্রান্সফার (Fawri / IBAN)' : 'Bank Transfer (Fawri / IBAN)'}</option>
                          <option value="Card">{isBn ? 'কার্ড' : 'Card Payment'}</option>
                          <option value="Online">{isBn ? 'অনলাইন পেমেন্ট' : 'Online Payment'}</option>
                        </select>
                      </div>
                      {isBankLinkedPaymentMethod(
                        activeTab.paymentType === 'Credit / Due' ? 'Cash' : activeTab.paymentType
                      ) && (
                        <BankRoutingSelector
                          paymentMethod={activeTab.paymentType}
                          bankAccounts={bankAccounts}
                          selectedBankId={activeTab.bankAccountId || ''}
                          onSelectBankId={(bankId) =>
                            updateActiveTab((prev) => ({ ...prev, bankAccountId: bankId }))
                          }
                          language={language}
                          compact
                        />
                      )}
                    </div>
                  ) : (
                    /* If Unpaid: Partial Paid & Supplier Due Notification */
                    <div className="space-y-2 pt-1 border-t border-slate-200">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-slate-700">
                          {isBn ? 'জমা দেওয়া টাকা:' : 'Amount Paid Now:'}
                        </span>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          max={grandTotal}
                          value={activeTab.paidAmount || ''}
                          onChange={(e) =>
                            updateActiveTab((prev) => ({
                              ...prev,
                              paidAmount: parseFloat(e.target.value) || 0,
                            }))
                          }
                          placeholder="0.000"
                          className="w-28 text-right text-xs font-mono font-bold rounded-lg border border-slate-300 px-2 py-1 bg-white"
                        />
                      </div>

                      {(Number(activeTab.paidAmount) || 0) > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-600">
                              {isBn ? 'জমা মাধ্যম:' : 'Paid Via:'}
                            </span>
                            <select
                              value={activeTab.paymentType === 'Credit / Due' ? 'Cash' : activeTab.paymentType}
                              onChange={(e) =>
                                updateActiveTab((prev) => ({
                                  ...prev,
                                  paymentType: e.target.value as PaymentMethod,
                                }))
                              }
                              className="text-xs font-bold rounded-lg border border-slate-300 px-2 py-1 bg-white cursor-pointer"
                            >
                              <option value="Cash">Cash</option>
                              <option value="BenefitPay">BenefitPay</option>
                              <option value="Bank Transfer">Bank Transfer</option>
                              <option value="Card">Card</option>
                              <option value="Online">Online</option>
                            </select>
                          </div>
                          {isBankLinkedPaymentMethod(
                            activeTab.paymentType === 'Credit / Due' ? 'Cash' : activeTab.paymentType
                          ) && (
                            <BankRoutingSelector
                              paymentMethod={activeTab.paymentType}
                              bankAccounts={bankAccounts}
                              selectedBankId={activeTab.bankAccountId || ''}
                              onSelectBankId={(bankId) =>
                                updateActiveTab((prev) => ({ ...prev, bankAccountId: bankId }))
                              }
                              language={language}
                              compact
                            />
                          )}
                        </div>
                      )}

                      {/* Remaining Supplier Due Banner */}
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-black text-rose-900">
                            {isBn ? 'সাপ্লায়ার বাকি:' : 'Supplier Due Balance:'}
                          </span>
                          <span className="text-sm font-mono font-black text-rose-700">
                            {formatCurrency(
                              Math.max(0, +(grandTotal - (Number(activeTab.paidAmount) || 0)).toFixed(3)),
                              settings.currency
                            )}
                          </span>
                        </div>
                        <p className="text-[10px] text-rose-600 mt-1">
                          {isBn
                            ? '↳ এই বাকি স্বয়ংক্রিয়ভাবে সাপ্লায়ার খাতা ও বাকি খাতায় যুক্ত হবে।'
                            : '↳ This balance automatically routes to Supplier Due Ledger & Due Book.'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'নোট / অতিরিক্ত বিবরণ' : 'Add Description / Notes'}
                  </label>
                  <textarea
                    rows={2}
                    value={activeTab.notes}
                    onChange={(e) => updateActiveTab((prev) => ({ ...prev, notes: e.target.value }))}
                    placeholder={
                      isBn
                        ? 'সাপ্লায়ার রেফারেন্স বা রশিদ নোট লিখুন...'
                        : 'Enter any supplier reference, receipt memo notes, or comments...'
                    }
                    className="w-full text-xs rounded-lg border border-slate-300 p-2.5"
                  />
                </div>

                {/* Upload Image / Document */}
                <div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer border border-slate-300 transition-colors">
                    <ImageIcon className="w-4 h-4 text-slate-500" />
                    <span>
                      {activeTab.attachedBillImage
                        ? isBn
                          ? 'বিল সংযুক্ত হয়েছে ✓'
                          : 'Bill Photo Attached ✓'
                        : isBn
                        ? '+ বিল রসিদ ছবি সংযুক্ত করুন'
                        : '+ Attach Bill Receipt Photo'}
                    </span>
                    <input type="file" accept="image/*" onChange={handleBillImageUpload} className="hidden" />
                  </label>
                  {activeTab.attachedBillImage && (
                    <div className="mt-2 relative inline-block">
                      <img
                        src={activeTab.attachedBillImage}
                        alt="Bill Receipt"
                        className="w-20 h-20 object-cover rounded-lg border border-slate-300 shadow-xs"
                      />
                      <button
                        type="button"
                        onClick={() => updateActiveTab((prev) => ({ ...prev, attachedBillImage: undefined }))}
                        className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white rounded-full p-0.5 cursor-pointer"
                        title={isBn ? 'ছবি সরান' : 'Remove photo'}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right Column: Totals, Discounts, Shipping */}
              <div className="md:col-span-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 font-medium">
                    {isBn ? `ছাড় (${settings.currency}):` : `Discount (${settings.currency}):`}
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={activeTab.extraDiscount || ''}
                    onChange={(e) =>
                      updateActiveTab((prev) => ({
                        ...prev,
                        extraDiscount: parseFloat(e.target.value) || 0,
                      }))
                    }
                    placeholder="0.000"
                    className="w-32 text-right text-xs font-mono font-bold rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 font-medium">
                    {isBn ? `পরিবহন খরচ (${settings.currency}):` : `Shipping / Freight (${settings.currency}):`}
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={activeTab.shipping || ''}
                    onChange={(e) =>
                      updateActiveTab((prev) => ({
                        ...prev,
                        shipping: parseFloat(e.target.value) || 0,
                      }))
                    }
                    placeholder="0.000"
                    className="w-32 text-right text-xs font-mono font-bold rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-600 font-medium">
                    {isBn ? 'সমন্বয় (+/-):' : 'Adjustment (+/-):'}
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={activeTab.adjustment || ''}
                    onChange={(e) =>
                      updateActiveTab((prev) => ({
                        ...prev,
                        adjustment: parseFloat(e.target.value) || 0,
                      }))
                    }
                    placeholder="0.000"
                    className="w-32 text-right text-xs font-mono font-bold rounded-lg border border-slate-300 px-3 py-1.5"
                  />
                </div>

                {/* Grand Total & Settlement Summary */}
                <div className="pt-3 border-t border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between text-slate-600 font-medium">
                    <span>{isBn ? `আইটেম উপমোট:` : `Items Subtotal:`}</span>
                    <span className="font-mono font-bold text-slate-800">{formatCurrency(grossSubtotal, settings.currency)}</span>
                  </div>

                  {totalTaxAmount > 0 && (
                    <div className="flex items-center justify-between text-emerald-800 font-bold bg-emerald-50 px-2 py-1 rounded-md border border-emerald-200 text-[11px]">
                      <span className="flex items-center gap-1">
                        <Percent className="w-3 h-3 text-emerald-600" />
                        <span>{isBn ? 'অন্তর্ভুক্ত মোট ভ্যাট:' : 'Included VAT / Tax:'}</span>
                      </span>
                      <span className="font-mono font-black">+{formatCurrency(totalTaxAmount, settings.currency)}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-black text-slate-900">
                      {isBn ? `মোট (${settings.currency}):` : `Total (${settings.currency}):`}
                    </span>
                    <span className="text-xl font-black font-mono text-blue-700">
                      {formatCurrency(grandTotal, settings.currency)}
                    </span>
                  </div>

                  {activeTab.paymentStatus === 'Paid' ? (
                    <div className="flex items-center justify-between text-xs text-emerald-800 font-bold bg-emerald-50 px-2.5 py-1.5 rounded-lg border border-emerald-200">
                      <span>{isBn ? '✓ সম্পূর্ণ পরিশোধিত' : '✓ Fully Paid'}</span>
                      <span className="font-mono">{formatCurrency(grandTotal, settings.currency)}</span>
                    </div>
                  ) : (
                    <div className="space-y-1 text-xs">
                      {Number(activeTab.paidAmount) > 0 && (
                        <div className="flex items-center justify-between text-slate-600 font-medium">
                          <span>{isBn ? 'জমা:' : 'Paid:'}</span>
                          <span className="font-mono font-bold text-emerald-600">
                            {formatCurrency(activeTab.paidAmount, settings.currency)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-rose-800 font-black bg-rose-50 px-2.5 py-1.5 rounded-lg border border-rose-200">
                        <span>{isBn ? 'সাপ্লায়ার বাকি:' : 'Supplier Due:'}</span>
                        <span className="font-mono font-black text-rose-700">
                          {formatCurrency(
                            Math.max(0, +(grandTotal - (Number(activeTab.paidAmount) || 0)).toFixed(3)),
                            settings.currency
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* =========================================================================
              BOTTOM ACTION FOOTER:
              Upload Bill | Save & Generate Barcode | Save
              ========================================================================= */}
          <div className="bg-white border-t border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0 shadow-lg mt-auto">
            <div className="flex items-center gap-3">
              <label className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-slate-100 to-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold border border-indigo-200 cursor-pointer flex items-center gap-2 transition-all shadow-xs">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span>
                  {isAiScanningBill
                    ? isBn
                      ? 'RS-Scanner স্ক্যান হচ্ছে...'
                      : 'RS-Scanner Scanning...'
                    : isBn
                    ? '📄 RS-Scanner (বিল আপলোড PDF / PNG)'
                    : '📄 RS-Scanner (Upload PDF / PNG / JPG)'}
                </span>
                <input
                  type="file"
                  accept="image/*,application/pdf,.pdf"
                  onChange={handleBillImageUpload}
                  disabled={isAiScanningBill}
                  className="hidden"
                />
              </label>

              <button
                type="button"
                onClick={() => setViewMode('history')}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold border border-slate-300 cursor-pointer flex items-center gap-1.5 transition-colors"
              >
                <FileText className="w-4 h-4 text-slate-500" />
                <span>{isBn ? 'ক্রয় ইতিহাস' : 'Purchase History'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={fastSendingPurchaseId === activeTab.tabUid}
                onClick={async () => {
                  let targetPhone = activeTab.supplierPhone.trim();
                  if (!targetPhone) {
                    const entered = await rsPrompt({
                      title: isBn ? 'পার্টি WhatsApp নম্বর' : 'Party WhatsApp Phone',
                      message: isBn
                        ? 'পার্টির WhatsApp নম্বর লিখুন (উদা: +97333001122):'
                        : 'Enter Party / Supplier WhatsApp number:',
                      defaultValue: '',
                      placeholder: '+97333001122',
                    });
                    if (!entered || !entered.trim()) return;
                    targetPhone = entered.trim();
                    updateActiveTab((prev) => ({ ...prev, supplierPhone: targetPhone }));
                  }

                  const snapshotItems: PurchaseItem[] = validRows.map((r) => {
                    const buyP = Number(r.pricePerUnit) || 0;
                    const rawSellP = Number(r.sellPrice);
                    const sellP =
                      !isNaN(rawSellP) && rawSellP > 0
                        ? rawSellP
                        : buyP > 0
                        ? +(buyP * 1.25).toFixed(3)
                        : 0;
                    const qty = Math.max(1, Number(r.quantity) || 1);
                    const discVal = Number(r.discountValue) || 0;
                    const effectiveDisc =
                      r.discountType === '%' ? (buyP * discVal) / 100 : discVal;
                    const netSub = Math.max(0, buyP - effectiveDisc) * qty;
                    const taxP = Number(r.taxPercent) || 0;
                    const taxAmt = +((netSub * taxP) / 100).toFixed(3);
                    return {
                      productId: r.productId,
                      productName: r.itemName.trim(),
                      category: r.category || 'Smartphones',
                      brand: r.brand || 'General',
                      barcode: r.barcode || '',
                      buyPrice: buyP,
                      sellPrice: sellP,
                      quantity: qty,
                      imeis: Array.from(
                        new Set((r.serials || []).map((s) => s.trim()).filter(Boolean))
                      ),
                      warranty: sanitizeItemWarranty(r.warranty),
                      totalCost:
                        Number(r.amount) > 0
                          ? +Number(r.amount).toFixed(3)
                          : +(netSub + taxAmt).toFixed(3),
                    };
                  });

                  const isPaid = activeTab.paymentStatus === 'Paid';
                  const paidAmt = isPaid
                    ? grandTotal
                    : Math.min(grandTotal, Math.max(0, Number(activeTab.paidAmount) || 0));
                  const dueAmt = Math.max(0, +(grandTotal - paidAmt).toFixed(3));
                  const status: 'Paid' | 'Partial' | 'Due' =
                    dueAmt <= 0.001 ? 'Paid' : paidAmt > 0 ? 'Partial' : 'Due';

                  const draftVoucher: PurchaseRecord = {
                    id:
                      activeTab.billNumber.trim() ||
                      `PUR-${new Date().getFullYear()}-DRAFT`,
                    supplierName: activeTab.supplierName.trim() || 'General Supplier',
                    supplierPhone: targetPhone,
                    supplierInvoiceNo: activeTab.billNumber.trim() || undefined,
                    date: parseSafeIsoDate(activeTab.billDate || todayIso),
                    items: snapshotItems,
                    subtotal: grossSubtotal,
                    extraCost:
                      (Number(activeTab.shipping) || 0) + (Number(activeTab.adjustment) || 0),
                    totalAmount: grandTotal,
                    paymentStatus: status,
                    paidAmount: paidAmt,
                    dueAmount: dueAmt,
                    paymentMethod:
                      activeTab.paymentType && activeTab.paymentType !== 'Credit / Due'
                        ? activeTab.paymentType
                        : 'Cash',
                    billNumber: activeTab.billNumber.trim() || undefined,
                    createdAt: new Date().toISOString(),
                  };

                  setFastSendingPurchaseId(activeTab.tabUid);
                  try {
                    await sendPurchaseViaWhatsAppBackend({
                      shopId: getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID,
                      purchase: draftVoucher,
                      settings,
                      phoneOverride: targetPhone,
                    });
                  } finally {
                    setFastSendingPurchaseId(null);
                  }
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black shadow-md shadow-emerald-600/20 cursor-pointer flex items-center gap-1.5 transition-all"
                title={
                  isBn
                    ? 'পার্টির WhatsApp নম্বরে ব্যাকএন্ড দিয়ে ভাউচার PNG পাঠান'
                    : 'Send Purchase Voucher PNG to Party WhatsApp via Backend'
                }
              >
                <Zap className="w-4 h-4" />
                <span>
                  {fastSendingPurchaseId === activeTab.tabUid
                    ? isBn
                      ? 'পাঠানো হচ্ছে...'
                      : 'Sending...'
                    : isBn
                    ? 'WhatsApp (Fast Sent)'
                    : 'WhatsApp (Fast Sent)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSavePurchaseRecord(true)}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-50 to-blue-50 hover:from-indigo-100 hover:to-blue-100 text-blue-700 border border-blue-400 text-xs font-black shadow-xs cursor-pointer flex items-center gap-2 transition-all"
                title={isBn ? 'ক্রয় সংরক্ষণ করে বারকোড স্টুডিওতে যান' : 'Save purchase and immediately jump to Barcode Studio with all items loaded'}
              >
                <Barcode className="w-4 h-4 text-blue-700" />
                <span>{isBn ? 'সংরক্ষণ ও বারকোড তৈরি' : 'Save & Generate Barcode'}</span>
                <ArrowRight className="w-3.5 h-3.5 text-blue-700" />
              </button>

              <button
                type="button"
                onClick={() => handleSavePurchaseRecord(false)}
                className="px-7 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-98 text-white text-xs font-black shadow-md shadow-blue-600/25 cursor-pointer flex items-center gap-2 transition-all"
                title={isBn ? 'ক্রয় চালান সংরক্ষণ করে পরবর্তী বিলে যান [Ctrl+N]' : 'Save purchase & advance to next bill [Ctrl+N]'}
              >
                <Save className="w-4 h-4" />
                <span>{isBn ? 'সংরক্ষণ ও পরবর্তী বিল [Ctrl+N]' : 'Save & Next Bill [Ctrl+N]'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 1: ADD NEW ITEM TO INVENTORY (With Full Details)
          Directly addresses: "item gore add item click korle pora item er dettail bosanor option thakbe"
          ========================================================================= */}
      {isAddItemModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-5 py-4 bg-gradient-to-r from-blue-700 to-indigo-800 text-white flex items-center justify-between border-b border-blue-600">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center">
                  <Package className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-black">
                    {isBn ? 'নতুন পণ্য বিস্তারিত যুক্ত করুন' : 'Add New Item Details'}
                  </h3>
                  <p className="text-[11px] text-blue-100">
                    {isBn
                      ? 'পণ্যের নাম, ক্রয়মূল্য, বিক্রয়মূল্য, ক্যাটাগরি ও আইএমইআই লিখুন'
                      : 'Enter complete product specifications, buying/selling price & IMEIs'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAddItemModalOpen(false)}
                className="text-white/80 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {addItemError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{addItemError}</span>
                </div>
              )}

              {/* Item Name */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  {isBn ? 'পণ্যের নাম' : 'Item Name'} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder={isBn ? 'যেমন: iPhone 15 Pro Max 256GB / Samsung Galaxy A55' : 'e.g. iPhone 15 Pro Max 256GB / Samsung Galaxy A55'}
                  className="w-full text-xs font-bold rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 text-slate-900"
                />
              </div>

              {/* Category & Brand */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {isBn ? 'ক্যাটাগরি' : 'Category'} <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={newItemCategory}
                    onChange={(e) => setNewItemCategory(e.target.value as any)}
                    className="w-full text-xs font-semibold rounded-xl border border-slate-300 px-3 py-2.5 bg-white cursor-pointer"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {isBn ? 'ব্র্যান্ড' : 'Brand'} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={newItemBrand}
                    onChange={(e) => setNewItemBrand(e.target.value)}
                    placeholder={isBn ? 'যেমন: Apple, Samsung, Anker' : 'e.g. Apple, Samsung, Anker'}
                    className="w-full text-xs font-semibold rounded-xl border border-slate-300 px-3 py-2.5 focus:ring-2 focus:ring-blue-500"
                  />
                  {/* Quick Brand chips */}
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {['Apple', 'Samsung', 'Xiaomi', 'Anker', 'JBL'].map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setNewItemBrand(b)}
                        className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 font-semibold cursor-pointer"
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Barcode & Batch */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Barcode className="w-3.5 h-3.5 text-blue-600" />
                      <span>{isBn ? 'বারকোড' : 'Item Barcode'}</span>
                    </label>

                    {/* Auto-generate Barcode Toggle Switch */}
                    <label className="flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isAutoBarcode}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setIsAutoBarcode(checked);
                          if (checked && !newItemBarcode) {
                            handleGenerateBarcode();
                          }
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-8 h-4 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-blue-600 relative"></div>
                      <span className="text-[10px] font-bold text-blue-700">
                        {isBn ? 'অটো জেনারেট' : 'Auto Generate'}
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newItemBarcode}
                      onChange={(e) => {
                        setNewItemBarcode(e.target.value);
                        if (isAutoBarcode) setIsAutoBarcode(false);
                      }}
                      placeholder={isBn ? 'বারকোড স্ক্যান বা লিখুন' : 'Scan or enter barcode'}
                      className="flex-1 text-xs font-mono font-bold rounded-xl border border-slate-300 px-3 py-2 bg-white focus:ring-2 focus:ring-blue-500"
                    />

                    <button
                      type="button"
                      disabled={Boolean(newItemBarcode && newItemBarcode.trim())}
                      onClick={handleGenerateBarcode}
                      className={`px-2.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1 transition-colors shrink-0 ${
                        newItemBarcode && newItemBarcode.trim()
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200 cursor-pointer'
                      }`}
                      title={
                        newItemBarcode && newItemBarcode.trim()
                          ? isBn
                            ? 'বারকোড একবার সেট হয়ে গেছে (দরকার হলে বক্সে ম্যানুয়ালি পরিবর্তন করুন)'
                            : 'Barcode already set (auto-generate locked — edit manually if needed)'
                          : isBn
                          ? 'ইউনিক বারকোড তৈরি করুন'
                          : 'Generate unique barcode'
                      }
                    >
                      {newItemBarcode && newItemBarcode.trim() ? (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          <span className="text-[10px]">{isBn ? 'সেট' : 'Set'}</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5" />
                          <span className="text-[10px]">{isBn ? 'অটো' : 'Auto'}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Live SVG Barcode Preview */}
                  {newItemBarcode && (
                    <div className="mt-2.5 bg-white p-2 rounded-lg border border-slate-200 flex flex-col items-center justify-center">
                      <div className="text-[10px] font-bold text-slate-500 mb-1 flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        <span>{isAutoBarcode ? (isBn ? 'অটো প্রস্তুতকৃত বারকোড প্রিভিউ' : 'Auto Generated Barcode Preview') : (isBn ? 'লাইভ প্রিভিউ' : 'Live Preview')}</span>
                      </div>
                      <svg ref={barcodeSvgRef} className="max-w-full h-auto bg-white" />
                    </div>
                  )}
                </div>

                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-col justify-between">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isBn ? 'ব্যাচ নম্বর' : 'Batch No.'}
                    </label>
                    <input
                      type="text"
                      value={newItemBatchNo}
                      onChange={(e) => setNewItemBatchNo(e.target.value)}
                      placeholder={isBn ? 'যেমন: BT-2601' : 'e.g. BT-2601'}
                      className="w-full text-xs font-mono rounded-xl border border-slate-300 px-3 py-2 bg-white focus:ring-2 focus:ring-blue-500"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      {isBn ? 'লট বা ব্যাচ ট্র্যাকিংয়ের জন্য নম্বর' : 'Batch/Lot code for inventory stock tracking'}
                    </p>
                  </div>

                  <div className="p-2.5 bg-blue-50/70 border border-blue-100 rounded-lg text-[11px] text-blue-900 mt-2">
                    <span className="font-bold">{isBn ? '💡 বারকোড স্টুডিও রেডি:' : '💡 Barcode Studio Ready:'}</span>{' '}
                    <span>{isBn ? 'ক্রয় চালান সংরক্ষণ করলে সমস্ত আইটেমের বারকোড স্টিকার প্রিন্ট করা যাবে।' : 'All barcodes will automatically sync to Barcode Studio for 1-click batch printing.'}</span>
                  </div>
                </div>
              </div>

              {/* Buy Price, Sell Price, Stock Qty, Unit */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? `ক্রয় মূল্য (${settings.currency})` : `Purchase Price (${settings.currency})`} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newItemBuyPrice}
                    onChange={(e) => setNewItemBuyPrice(e.target.value)}
                    placeholder="0.000"
                    className="w-full text-xs font-mono font-bold rounded-lg border border-slate-300 px-2.5 py-1.5 text-right bg-white focus:ring-2 focus:ring-emerald-500 text-emerald-800"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? `বিক্রয় মূল্য (${settings.currency})` : `Selling Price (${settings.currency})`} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newItemSellPrice}
                    onChange={(e) => setNewItemSellPrice(e.target.value)}
                    placeholder="0.000"
                    className="w-full text-xs font-mono font-bold rounded-lg border border-slate-300 px-2.5 py-1.5 text-right bg-white focus:ring-2 focus:ring-blue-500 text-blue-800"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? 'পরিমাণ' : 'Quantity'} <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newItemStockQty}
                    onChange={(e) => setNewItemStockQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-full text-xs font-mono font-bold rounded-lg border border-slate-300 px-2.5 py-1.5 text-center bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">{isBn ? 'একক' : 'Unit'}</label>
                  <select
                    value={newItemUnit}
                    onChange={(e) => setNewItemUnit(e.target.value)}
                    className="w-full text-xs font-semibold rounded-lg border border-slate-300 px-2 py-1.5 bg-white cursor-pointer"
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Warranty Policy (Optional) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-800">
                    {isBn ? 'ওয়ারেন্টি (ঐচ্ছিক — দিলে ইনভয়েসে আসবে)' : 'Warranty (Optional — shown on invoice only if entered)'}
                  </label>
                  {newItemWarranty.trim() && (
                    <button
                      type="button"
                      onClick={() => setNewItemWarranty('')}
                      className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={newItemWarranty}
                  onChange={(e) => setNewItemWarranty(e.target.value)}
                  placeholder={isBn ? 'খালি রাখুন অথবা লিখুন (যেমন: 1 Year Official Warranty)' : 'Leave blank for no warranty, or type e.g. 1 Year Official Warranty'}
                  className="w-full text-xs rounded-xl border border-slate-300 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    '1 Year Official Warranty',
                    '6 Months Shop Warranty',
                    '3 Months Checking Warranty',
                    '1 Month Replacement Warranty',
                  ].map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setNewItemWarranty(w)}
                      className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                        newItemWarranty === w
                          ? 'bg-blue-600 text-white border-blue-600 font-bold'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setNewItemWarranty('')}
                    className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                      !newItemWarranty.trim()
                        ? 'bg-slate-700 text-white border-slate-700 font-bold'
                        : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    No Warranty (Blank)
                  </button>
                </div>
              </div>

              {/* IMEI / Serial Numbers */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Hash className="w-3.5 h-3.5 text-blue-600" />
                    <span>{isBn ? 'IMEI / সিরিয়াল নম্বর (ঐচ্ছিক)' : 'IMEI / Serial Numbers (Optional)'}</span>
                  </label>
                  <span className="text-[10px] text-slate-400">
                    {isBn ? 'স্ক্যান করুন বা প্রতি লাইনে লিখুন' : 'Scan or type line-by-line'}
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={newItemImeisInput}
                  onChange={(e) => setNewItemImeisInput(e.target.value)}
                  placeholder={
                    isBn
                      ? 'এখানে IMEI নম্বর পেস্ট বা স্ক্যান করুন (প্রতি লাইনে একটি বা কমা দিয়ে):&#10;358921098234123&#10;358921098234124'
                      : 'Paste or scan IMEIs here (one per line or comma-separated):\n358921098234123\n358921098234124'
                  }
                  className="w-full text-xs font-mono rounded-xl border border-slate-300 p-2.5"
                />
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsAddItemModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-bold text-xs cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSaveNewItemDetails}
                className="px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-600/20 cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isBn ? 'সংরক্ষণ করে টেবিলে যোগ করুন' : 'Save & Add to Purchase Table'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: SERIALS / IMEIS ENTRY MODAL
          ========================================================================= */}
      {editingSerialsRowId && (() => {
        const parsedSerials = serialsModalInput
          .split(/[\n,;]+/)
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const dupValidation = validateCandidateImeis(parsedSerials, inventory, {
          checkSameItemStock: true,
        });

        return (
          <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
              <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Hash className="w-4 h-4 text-blue-400" />
                  <h3 className="text-sm font-bold">
                    {isBn ? 'সিরিয়াল / IMEI নম্বর ব্যবস্থাপনা' : 'Manage Serial / IMEI Numbers'}
                  </h3>
                </div>
                <button
                  onClick={() => {
                    setIsSerialCameraOpen(false);
                    setEditingSerialsRowId(null);
                  }}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-slate-500">
                    {isBn
                      ? '১৫-সংখ্যার IMEI স্ক্যান বা পেস্ট করুন (প্রতি লাইনে একটি):'
                      : 'Scan or paste 15-digit IMEIs for this row (one per line):'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setIsSerialCameraOpen(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] flex items-center gap-1 shrink-0 cursor-pointer shadow-xs"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ক্যামেরা স্ক্যান' : 'Scan Camera'}</span>
                  </button>
                </div>
                <textarea
                  rows={6}
                  value={serialsModalInput}
                  onChange={(e) => setSerialsModalInput(e.target.value)}
                  placeholder="358921098234123&#10;358921098234124"
                  className="w-full font-mono text-xs p-3 rounded-xl border border-slate-300 focus:ring-2 focus:ring-blue-500"
                />
                {dupValidation.hasErrors && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] space-y-0.5">
                    <div className="font-bold flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>{isBn ? 'ডুপ্লিকেট IMEI সতর্কতা:' : 'Duplicate IMEI Warning:'}</span>
                    </div>
                    {dupValidation.duplicatesInInput.length > 0 && (
                      <div>In list: {dupValidation.duplicatesInInput.join(', ')}</div>
                    )}
                    {dupValidation.conflictsInStock.length > 0 && (
                      <div>
                        Already In Stock:{' '}
                        {dupValidation.conflictsInStock.map((d) => `${d.imei} (${d.itemName})`).join(', ')}
                      </div>
                    )}
                    {dupValidation.conflictsInSold.length > 0 && (
                      <div>
                        Previously Sold:{' '}
                        {dupValidation.conflictsInSold.map((d) => `${d.imei} (${d.itemName})`).join(', ')}
                      </div>
                    )}
                  </div>
                )}
                <div className="text-[11px] text-blue-700 font-mono font-bold">
                  {isBn ? 'মোট IMEI:' : 'Total IMEIs:'} {parsedSerials.length}
                </div>
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
                <button
                  onClick={() => {
                    setIsSerialCameraOpen(false);
                    setEditingSerialsRowId(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  onClick={handleSaveSerialsModal}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer"
                >
                  {isBn ? 'IMEI সংরক্ষণ করুন' : 'Save IMEIs'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL 3: PURCHASE VOUCHER PREVIEW
          ========================================================================= */}
      {selectedVoucherPurchase && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden my-auto">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-blue-400" />
                <h3 className="text-sm font-bold">
                  {isBn
                    ? `ক্রয় ভাউচার #${selectedVoucherPurchase.id}`
                    : `Purchase Voucher #${selectedVoucherPurchase.id}`}
                </h3>
              </div>
              <button onClick={() => setSelectedVoucherPurchase(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs font-sans">
              <div className="flex justify-between items-start pb-4 border-b border-slate-200">
                <div>
                  <h2 className="text-base font-black text-slate-900">{settings.shopName}</h2>
                  <p className="text-slate-500">{settings.address}</p>
                  <p className="text-slate-500">{isBn ? 'ফোন:' : 'Phone:'} {settings.phone}</p>
                </div>
                <div className="text-right">
                  <div className="font-mono font-bold text-blue-700 text-sm">{selectedVoucherPurchase.id}</div>
                  <div className="text-slate-500 mt-0.5">{formatDateTime(selectedVoucherPurchase.date)}</div>
                  <div className="font-bold text-emerald-700 mt-1 uppercase text-[10px]">
                    {isBn ? 'অবস্থা:' : 'Status:'} {selectedVoucherPurchase.paymentStatus}
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400 block text-[10px]">{isBn ? 'সাপ্লায়ার:' : 'SUPPLIER:'}</span>
                  <span className="font-bold text-slate-900">{selectedVoucherPurchase.supplierName}</span>
                  {selectedVoucherPurchase.supplierPhone && (
                    <div className="text-slate-500 font-mono">{selectedVoucherPurchase.supplierPhone}</div>
                  )}
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">{isBn ? 'সাপ্লায়ার ইনভয়েস নং:' : 'SUPPLIER INVOICE NO:'}</span>
                  <span className="font-mono font-bold text-slate-900">
                    {selectedVoucherPurchase.supplierInvoiceNo || (isBn ? 'নেই' : 'N/A')}
                  </span>
                </div>
              </div>

              {/* Items Table */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-3">{isBn ? 'আইটেম' : 'Item'}</th>
                      <th className="py-2 px-2 text-center">{isBn ? 'পরিমাণ' : 'Qty'}</th>
                      <th className="py-2 px-3 text-right">{isBn ? 'একক মূল্য' : 'Unit Price'}</th>
                      <th className="py-2 px-3 text-right">{isBn ? 'মোট' : 'Total'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {selectedVoucherPurchase.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 font-sans">{it.productName}</div>
                          {it.imeis && it.imeis.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {it.imeis.map((im) =>
                                onOpenImeiLookup ? (
                                  <button
                                    key={im}
                                    type="button"
                                    onClick={() => {
                                      setSelectedVoucherPurchase(null);
                                      onOpenImeiLookup(im);
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-mono font-bold cursor-pointer inline-flex items-center gap-1"
                                    title="Click to track this IMEI"
                                  >
                                    <Search className="w-2.5 h-2.5" />
                                    {im}
                                  </button>
                                ) : (
                                  <span key={im} className="text-[10px] text-blue-600 font-mono">
                                    {im}
                                  </span>
                                )
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-bold">{it.quantity}</td>
                        <td className="py-2.5 px-3 text-right">{formatCurrency(it.buyPrice, settings.currency)}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                          {formatCurrency(it.totalCost, settings.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="flex justify-end pt-2">
                <div className="w-64 space-y-1.5 font-mono text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>{isBn ? 'সাবটোটাল:' : 'Subtotal:'}</span>
                    <span>{formatCurrency(selectedVoucherPurchase.subtotal, settings.currency)}</span>
                  </div>
                  {selectedVoucherPurchase.extraCost ? (
                    <div className="flex justify-between text-slate-600">
                      <span>{isBn ? 'অতিরিক্ত / পরিবহন:' : 'Extra / Shipping:'}</span>
                      <span>{formatCurrency(selectedVoucherPurchase.extraCost, settings.currency)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between font-black text-sm text-slate-900 pt-1 border-t border-slate-200">
                    <span>{isBn ? 'সর্বমোট টাকা:' : 'Total Amount:'}</span>
                    <span className="text-blue-700">
                      {formatCurrency(selectedVoucherPurchase.totalAmount, settings.currency)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap justify-between items-center gap-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>{isBn ? 'ভাউচার প্রিন্ট করুন' : 'Print Voucher'}</span>
                </button>
                <button
                  type="button"
                  disabled={fastSendingPurchaseId === selectedVoucherPurchase.id}
                  onClick={async () => {
                    let phone = (selectedVoucherPurchase.supplierPhone || '').trim();
                    if (!phone) {
                      const entered = await rsPrompt({
                        title: isBn ? 'পার্টি WhatsApp নম্বর' : 'Party WhatsApp Phone',
                        message: isBn
                          ? 'পার্টির WhatsApp নম্বর লিখুন (উদা: +97333001122):'
                          : 'Enter Party / Supplier WhatsApp number:',
                        defaultValue: '',
                        placeholder: '+97333001122',
                      });
                      if (!entered || !entered.trim()) return;
                      phone = entered.trim();
                    }
                    setFastSendingPurchaseId(selectedVoucherPurchase.id);
                    try {
                      await sendPurchaseViaWhatsAppBackend({
                        shopId: getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID,
                        purchase: selectedVoucherPurchase,
                        settings,
                        phoneOverride: phone,
                      });
                    } finally {
                      setFastSendingPurchaseId(null);
                    }
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Zap className="w-4 h-4" />
                  <span>
                    {fastSendingPurchaseId === selectedVoucherPurchase.id
                      ? isBn
                        ? 'পাঠানো হচ্ছে...'
                        : 'Sending...'
                      : 'WhatsApp (Fast Sent)'}
                  </span>
                </button>
              </div>
              <button
                onClick={() => setSelectedVoucherPurchase(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 font-bold text-xs cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: RS-STUDIO SUPPLIER ADD / EDIT MODAL
          ========================================================================= */}
      {isSupplierModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden animate-in fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden transform animate-in zoom-in-95">
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-indigo-900/60">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-xs">
                  <Truck className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-black tracking-wide text-white uppercase">
                      RS-Studio
                    </span>
                    <span className="text-[10px] bg-blue-500/30 text-blue-200 font-bold px-1.5 py-0.2 rounded border border-blue-400/30">
                      SUPPLIER
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 font-medium">
                    {supplierModalMode === 'add'
                      ? (isBn ? 'নতুন সরবরাহকারী / সাপ্লায়ার যুক্ত করুন' : 'Add New Supplier to Directory')
                      : (isBn ? 'সাপ্লায়ার তথ্য এডিট ও আপডেট' : 'Edit Supplier Details')}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsSupplierModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSaveSupplierForm();
              }}
              className="p-5 space-y-3.5"
            >
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'সাপ্লায়ার / প্রতিষ্ঠানের নাম' : 'Supplier / Company Name'} <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={supplierForm.name}
                  onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
                  placeholder="e.g. ASHTEL W.L.L. / Apple Distributor"
                  className="w-full text-xs font-bold px-3 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ফোন / হোয়াটসঅ্যাপ' : 'Phone / WhatsApp'}
                  </label>
                    <input
                    type="text"
                    value={supplierForm.phone}
                    onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                    placeholder={getShopCountryLabels(settings).phonePlaceholder}
                    className="w-full text-xs font-mono font-semibold px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn
                      ? `${getShopCountryLabels(settings).taxShort} / ${getShopCountryLabels(settings).regShort}`
                      : `${getShopCountryLabels(settings).taxShort} / ${getShopCountryLabels(settings).regShort} No.`}
                  </label>
                  <input
                    type="text"
                    value={supplierForm.vatTrn || ''}
                    onChange={(e) => setSupplierForm({ ...supplierForm, vatTrn: e.target.value })}
                    placeholder={getShopCountryLabels(settings).taxPlaceholder}
                    className="w-full text-xs font-mono font-semibold px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'ঠিকানা / অফিস লোকেশন' : 'Address / Location'}
                </label>
                <input
                  type="text"
                  value={supplierForm.address || ''}
                  onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })}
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
                  value={supplierForm.notes || ''}
                  onChange={(e) => setSupplierForm({ ...supplierForm, notes: e.target.value })}
                  placeholder="e.g. Primary smartphone supplier"
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white"
                />
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsSupplierModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl cursor-pointer shadow-md shadow-blue-600/25 flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isBn ? 'সাপ্লায়ার সংরক্ষণ করুন' : 'Save Supplier'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 3.5: SMART QUICK PASTE BILL / INVOICE ITEMS MODAL
          ========================================================================= */}
      {showQuickPasteModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-[80] animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col p-5 sm:p-6 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {isBn ? 'স্মার্ট কুইক পেস্ট (PDF / Photo / WhatsApp / Excel)' : 'Smart Quick Paste (PDF / Photo / WhatsApp / Excel)'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isBn
                      ? 'যেকোনো PDF, ছবি (Google Lens), হোয়াটসঅ্যাপ বা এক্সেলের লেখা কপি করে পেস্ট করুন — প্রিভিউ দেখে এডিটও করতে পারবেন'
                      : 'Paste text copied from PDFs, Photos (Google Lens), WhatsApp, or Excel — review & edit live before importing'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickPasteModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3 pr-1 flex-1">
              {/* Top Action Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-700">
                  {isBn ? 'কপি করা বিলের লেখা এখানে পেস্ট করুন:' : 'Paste copied invoice text below:'}
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleQuickPasteFromClipboard}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer flex items-center gap-1"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>{isBn ? 'পেস্ট করুন' : 'Paste Clipboard'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleQuickPasteAiClean}
                    disabled={!quickPasteText.trim() || isQuickPasteAiLoading}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer flex items-center gap-1 shadow-xs"
                    title={isBn ? 'অগোছালো ছবি বা PDF লেখা ১ ক্লিকে RS-DATABASE দিয়ে সাজান' : 'Use RS-DATABASE to organize messy copied photo/PDF text'}
                  >
                    {isQuickPasteAiLoading ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    )}
                    <span>RS-DATABASE</span>
                  </button>
                  {quickPasteText.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickPasteText('');
                        setQuickPastePreviewItems([]);
                        setQuickPasteMeta({});
                        setQuickPasteFeedback(null);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[11px] font-bold cursor-pointer"
                    >
                      {isBn ? 'মুছুন' : 'Clear'}
                    </button>
                  )}
                </div>
              </div>

              <textarea
                rows={5}
                value={quickPasteText}
                onChange={(e) => setQuickPasteText(e.target.value)}
                placeholder={
                  isBn
                    ? `যেকোনো ফরম্যাটে পেস্ট করতে পারেন:\n1  iPhone 15 Pro Max 256GB   2 PCS   340.000   680.000\n   IMEI: 354829104829104, 354829104829105\nSamsung Galaxy A15 128GB, 3, 42.500\nAnker 20W Charger  x10  3.500 BD`
                    : `Works with PDF tables, Google Lens copy, Excel & WhatsApp:\n1  iPhone 15 Pro Max 256GB   2 PCS   340.000   680.000\n   IMEI: 354829104829104\nSamsung Galaxy A15 128GB, 3, 42.500`
                }
                className="w-full text-xs font-mono p-3 rounded-2xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-slate-50 focus:bg-white resize-y"
              />

              {quickPasteFeedback && (
                <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-semibold">
                  {quickPasteFeedback}
                </div>
              )}

              {/* Detected Bill Metadata Strip */}
              {(quickPasteMeta.supplierName || quickPasteMeta.billNumber || quickPasteMeta.billDate) && (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                  <span className="font-bold">{isBn ? 'শনাক্তকৃত তথ্য:' : 'Detected Header:'}</span>
                  {quickPasteMeta.supplierName && (
                    <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-semibold">
                      {isBn ? 'সাপ্লায়ার:' : 'Supplier:'} {quickPasteMeta.supplierName}
                    </span>
                  )}
                  {quickPasteMeta.billNumber && (
                    <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-semibold">
                      {isBn ? 'বিল #:' : 'Bill #:'} {quickPasteMeta.billNumber}
                    </span>
                  )}
                  {quickPasteMeta.billDate && (
                    <span className="px-2 py-0.5 rounded-md bg-white border border-emerald-200 font-semibold">
                      {isBn ? 'তারিখ:' : 'Date:'} {quickPasteMeta.billDate}
                    </span>
                  )}
                </div>
              )}

              {/* Live Editable Preview Table */}
              {quickPastePreviewItems.length > 0 ? (
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-800">
                      {isBn
                        ? `✓ ${quickPastePreviewItems.length}টি পণ্য শনাক্ত হয়েছে (প্রয়োজনে সরাসরি এডিট করুন)`
                        : `✓ ${quickPastePreviewItems.length} item(s) detected (editable preview)`}
                    </span>
                    <span className="text-xs font-bold text-emerald-700">
                      {isBn ? 'মোট:' : 'Total:'}{' '}
                      {formatCurrency(
                        quickPastePreviewItems.reduce((s, it) => s + (Number(it.totalAmount) || 0), 0),
                        settings.currency
                      )}
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="text-left px-2.5 py-2">{isBn ? 'পণ্যের নাম' : 'Item Name'}</th>
                          <th className="text-center px-2 py-2 w-16">{isBn ? 'Qty' : 'Qty'}</th>
                          <th className="text-right px-2 py-2 w-24">{isBn ? 'Cost' : 'Cost'}</th>
                          <th className="text-right px-2 py-2 w-24">{isBn ? 'Sale' : 'Sale'}</th>
                          <th className="text-right px-2.5 py-2 w-24">{isBn ? 'Total' : 'Total'}</th>
                          <th className="w-8"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {quickPastePreviewItems.map((it, idx) => (
                          <tr key={`qp-prev-${idx}`} className="hover:bg-slate-50">
                            <td className="px-2 py-1.5">
                              <input
                                type="text"
                                value={it.name}
                                onChange={(e) => handleUpdatePreviewItem(idx, { name: e.target.value })}
                                className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:border-emerald-500"
                              />
                              {it.serials && it.serials.length > 0 && (
                                <div className="mt-0.5 text-[10px] text-indigo-700 font-mono">
                                  IMEI ({it.serials.length}): {it.serials.slice(0, 2).join(', ')}
                                  {it.serials.length > 2 ? ` +${it.serials.length - 2}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="number"
                                min={1}
                                value={it.quantity}
                                onChange={(e) =>
                                  handleUpdatePreviewItem(idx, { quantity: Math.max(1, Number(e.target.value) || 1) })
                                }
                                className="w-full px-1.5 py-1 rounded-lg border border-slate-200 text-xs text-center font-bold focus:outline-none focus:border-emerald-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="number"
                                step="0.001"
                                min={0}
                                value={it.unitPrice}
                                onChange={(e) =>
                                  handleUpdatePreviewItem(idx, { unitPrice: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full px-1.5 py-1 rounded-lg border border-slate-200 text-xs text-right font-bold focus:outline-none focus:border-emerald-500"
                              />
                            </td>
                            <td className="px-1.5 py-1.5">
                              <input
                                type="number"
                                step="0.001"
                                min={0}
                                value={it.sellPrice ?? 0}
                                onChange={(e) =>
                                  handleUpdatePreviewItem(idx, { sellPrice: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-full px-1.5 py-1 rounded-lg border border-slate-200 text-xs text-right font-bold text-emerald-700 focus:outline-none focus:border-emerald-500"
                              />
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-extrabold text-slate-900 tabular-nums">
                              {(Number(it.totalAmount) || 0).toFixed(3)}
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleRemovePreviewItem(idx)}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                title={isBn ? 'বাদ দিন' : 'Remove row'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-start gap-2">
                  <span>💡</span>
                  <span>
                    {isBn
                      ? 'PDF টেবিল, WhatsApp লিস্ট বা ছবি (Google Lens) থেকে কপি করে পেস্ট করলে এখানে অটো প্রিভিউ চলে আসবে। একদম এলোমেলো লেখা হলে উপরের "RS-DATABASE" বাটনে ক্লিক করুন।'
                      : 'Paste copied PDF tables, WhatsApp lists, or Google Lens text to see a live editable preview. If text is very messy, click "RS-DATABASE" above.'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 shrink-0">
              <button
                type="button"
                onClick={() => setShowQuickPasteModal(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleImportPastedItems}
                disabled={quickPastePreviewItems.length === 0 && !quickPasteText.trim()}
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 rounded-xl cursor-pointer shadow-md shadow-emerald-600/20 flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {quickPastePreviewItems.length > 0
                    ? isBn
                      ? `${quickPastePreviewItems.length}টি আইটেম চালানে লোড করুন`
                      : `Load ${quickPastePreviewItems.length} Item(s) to Invoice`
                    : isBn
                    ? 'চালানে আইটেম লোড করুন'
                    : 'Import Items to Invoice'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PER-ROW MAIN SHOWROOM & GODOWN SPLIT MODAL */}
      {splitModalRowId && (() => {
        const targetRow = activeTab.rows.find((r) => r.id === splitModalRowId);
        if (!targetRow) return null;
        const totalRowQty = Math.max(1, Number(targetRow.quantity) || 1);
        const computedMain = Math.max(0, totalRowQty - (splitLocMode === 'godown' ? totalRowQty : splitLocMode === 'main' ? 0 : Math.min(totalRowQty, Math.max(0, Number(splitLocGodownQty) || 0))));
        return (
          <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
              <div className="px-5 py-3.5 bg-indigo-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Warehouse className="w-4 h-4 text-indigo-300" />
                  <div>
                    <h4 className="font-bold text-sm">
                      {isBn ? 'স্টক ভাগ করুন (মেইন শোরুম ↔ গোডাউন)' : 'Split Stock: Main Showroom vs Godown'}
                    </h4>
                    <p className="text-[11px] text-indigo-200 truncate max-w-xs">
                      {targetRow.itemName || 'Purchase Item'} • Qty: {totalRowQty} pcs
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSplitModalRowId(null)}
                  className="text-indigo-200 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                {activeGodowns.length === 0 ? (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-amber-900 space-y-2">
                    <p className="font-bold">
                      {isBn ? 'কোনো সক্রিয় গোডাউন নেই!' : 'No Active Godowns Created Yet'}
                    </p>
                    <p className="text-[11px]">
                      {isBn
                        ? 'আগে Godown & Transfers ট্যাবে গিয়ে একটি গোডাউন তৈরি করুন, অথবা সব স্টক মেইন শোরুমে রাখুন।'
                        : 'Create a Godown in "Godown & Transfers" first to store stock outside the Main Showroom.'}
                    </p>
                    {onOpenGodownsTab && (
                      <button
                        type="button"
                        onClick={() => {
                          setSplitModalRowId(null);
                          onOpenGodownsTab();
                        }}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
                      >
                        {isBn ? 'গোডাউন তৈরি করুন →' : 'Open Godown & Transfers →'}
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSplitLocMode('main');
                          setSplitLocGodownQty(0);
                        }}
                        className={`px-2 py-2 rounded-lg font-bold border cursor-pointer ${
                          splitLocMode === 'main'
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        {isBn ? `মেইন (${totalRowQty})` : `Main (${totalRowQty})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSplitLocMode('godown');
                          if (!splitLocGodownId && activeGodowns[0]) setSplitLocGodownId(activeGodowns[0].id);
                          setSplitLocGodownQty(totalRowQty);
                        }}
                        className={`px-2 py-2 rounded-lg font-bold border cursor-pointer ${
                          splitLocMode === 'godown'
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        {isBn ? `গোডাউন (${totalRowQty})` : `Godown (${totalRowQty})`}
                      </button>
                      <button
                        type="button"
                        disabled={totalRowQty < 2}
                        onClick={() => {
                          setSplitLocMode('split');
                          if (!splitLocGodownId && activeGodowns[0]) setSplitLocGodownId(activeGodowns[0].id);
                          setSplitLocGodownQty(Math.max(1, Math.floor(totalRowQty / 2)));
                        }}
                        className={`px-2 py-2 rounded-lg font-bold border cursor-pointer disabled:opacity-45 ${
                          splitLocMode === 'split'
                            ? 'bg-indigo-700 text-white border-indigo-700'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        {isBn ? 'ভাগ (Split)' : 'Split'}
                      </button>
                    </div>

                    {splitLocMode !== 'main' && (
                      <div className="space-y-3">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            {isBn ? 'গোডাউন নির্বাচন করুন' : 'Select Destination Godown'}
                          </label>
                          <select
                            value={splitLocGodownId}
                            onChange={(e) => setSplitLocGodownId(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white font-semibold"
                          >
                            {activeGodowns.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        {splitLocMode === 'split' && (
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block font-bold text-slate-700 mb-1">
                                {isBn ? 'মেইন শোরুম (PCS)' : 'Main Showroom (PCS)'}
                              </label>
                              <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono font-black text-sky-800">
                                {computedMain}
                              </div>
                            </div>
                            <div>
                              <label className="block font-bold text-slate-700 mb-1">
                                {isBn ? 'গোডাউনে যাবে (PCS)' : 'Godown Qty (PCS)'}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={Math.max(1, totalRowQty - 1)}
                                value={splitLocGodownQty || ''}
                                onChange={(e) =>
                                  setSplitLocGodownQty(Math.max(0, parseInt(e.target.value, 10) || 0))
                                }
                                className="w-full px-3 py-2 rounded-xl border border-indigo-300 font-mono font-bold"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}

                <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSplitModalRowId(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    {isBn ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveLocationSplitModal}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                  >
                    {isBn ? 'সংরক্ষণ করুন' : 'Apply Location'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL 3B: SUPPLIER DUE PAYMENT MODAL (with Payment Method & Bank Routing)
          ========================================================================= */}
      {payingDuePurchase && (
        <div
          className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPayingDuePurchase(null);
          }}
        >
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">
                  {isBn ? 'সাপ্লায়ার বাকি পরিশোধ' : 'Pay Supplier Due'}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {payingDuePurchase.supplierName} • #{payingDuePurchase.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingDuePurchase(null)}
                className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs">
                <span className="font-bold text-rose-900">
                  {isBn ? 'বর্তমান বাকি:' : 'Outstanding Due:'}
                </span>
                <span className="font-mono font-black text-rose-700">
                  {formatCurrency(payingDuePurchase.dueAmount || 0, settings.currency)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? `পরিশোধের পরিমাণ (${settings.currency})` : `Payment Amount (${settings.currency})`}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  max={payingDuePurchase.dueAmount || 0}
                  value={duePayAmount}
                  onChange={(e) => setDuePayAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono font-bold border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                </label>
                <select
                  value={duePayMethod}
                  onChange={(e) => setDuePayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-xs font-bold border border-slate-300 rounded-xl bg-white cursor-pointer"
                >
                  <option value="Cash">Cash</option>
                  <option value="BenefitPay">BenefitPay</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Card">Card</option>
                  <option value="Online">Online</option>
                </select>
              </div>

              {isBankLinkedPaymentMethod(duePayMethod) && (
                <BankRoutingSelector
                  paymentMethod={duePayMethod}
                  bankAccounts={bankAccounts}
                  selectedBankId={duePayBankId}
                  onSelectBankId={setDuePayBankId}
                  language={language}
                  compact
                />
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayingDuePurchase(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const maxDue = Math.max(0, Number(payingDuePurchase.dueAmount) || 0);
                    const payAmt = +Math.min(maxDue, Math.max(0, parseFloat(duePayAmount) || 0)).toFixed(3);
                    if (payAmt <= 0) return;
                    const chosenBank = isBankLinkedPaymentMethod(duePayMethod)
                      ? resolvePreferredBankForPayment(bankAccounts, duePayMethod, duePayBankId)
                      : undefined;
                    const settlementMeta: PaymentSettlementMetadata | undefined = chosenBank
                      ? {
                          bankAccountId: chosenBank.id,
                          bankName: formatBankAccountLabel(chosenBank),
                        }
                      : undefined;
                    if (onUpdatePurchaseDue) {
                      onUpdatePurchaseDue(payingDuePurchase.id, payAmt, duePayMethod, settlementMeta);
                    } else {
                      const nowIso = new Date().toISOString();
                      const curPaid = payingDuePurchase.paidAmount || 0;
                      const newPaid = +Math.min(payingDuePurchase.totalAmount, curPaid + payAmt).toFixed(3);
                      const newDue = Math.max(0, +(payingDuePurchase.totalAmount - newPaid).toFixed(3));
                      const newStatus = newDue <= 0.001 ? 'Paid' : 'Partial';
                      onSavePurchase({
                        ...payingDuePurchase,
                        paidAmount: newPaid,
                        dueAmount: newDue,
                        paymentStatus: newStatus,
                        paymentHistory: [
                          ...(payingDuePurchase.paymentHistory || []),
                          {
                            id: `PAY-PUR-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
                            date: nowIso,
                            amount: payAmt,
                            paymentMethod: duePayMethod,
                            notes: 'Supplier Due Payment',
                            ...(settlementMeta || {}),
                          },
                        ],
                        updatedAt: nowIso,
                      });
                    }
                    setPayingDuePurchase(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black cursor-pointer"
                >
                  {isBn ? 'পেমেন্ট নিশ্চিত করুন' : 'Confirm Payment'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 4: BARCODE STICKER PRINT MODAL
          ========================================================================= */}
      <BarcodeStickerModal
        isOpen={isBarcodeStickerModalOpen}
        onClose={() => setIsBarcodeStickerModalOpen(false)}
        settings={settings}
        items={barcodeStickerItems}
        defaultTitle={barcodeModalTitle}
      />

      <CameraBarcodeScannerModal
        isOpen={isSerialCameraOpen}
        onClose={() => setIsSerialCameraOpen(false)}
        onScanSuccess={(scanned) => {
          const clean = scanned.trim();
          if (!clean) return;
          setSerialsModalInput((prev) => {
            const existing = prev
              .split(/[\n,;]+/)
              .map((s) => s.trim())
              .filter(Boolean);
            if (existing.some((x) => x.toLowerCase() === clean.toLowerCase())) {
              return prev;
            }
            return existing.length > 0 ? `${existing.join('\n')}\n${clean}` : clean;
          });
        }}
        title={isBn ? 'নতুন মোবাইলের IMEI স্ক্যান করুন' : 'Scan New Mobile IMEIs'}
        subtitle={
          isBn
            ? 'একাধিক ফোনের IMEI একটার পর একটা স্ক্যান করুন — তালিকা অটো যুক্ত হবে'
            : 'Scan multiple mobile box IMEIs continuously — added automatically'
        }
        autoCloseOnSuccess={false}
        language={language}
      />
    </div>
  );
};
