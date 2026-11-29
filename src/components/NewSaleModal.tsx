import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  ShoppingCart,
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
  Sparkles,
  AlertCircle,
  Tag,
  ShieldCheck,
  Volume2,
  VolumeX,
  Zap,
  Check,
  Camera,
  Wrench,
  Maximize2,
  Minimize2,
  Eye,
  EyeOff,
  Package,
  MessageSquare,
  Warehouse,
  ArrowRight,
  Printer,
  Calendar,
} from 'lucide-react';
import { BankAccount, FieldAgent, Godown, InventoryItem, Invoice, PaymentMethod, SaleItem, ShopSettings, CustomerRecord } from '../types';
import {
  buildRecordPaymentFields,
  computeCardFeeAmount,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  isCardPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector, BenefitPayConfirmModal } from './BenefitPayAlertModal';
import { formatCurrency, getNextInvoiceSequenceNumber, sanitizeItemWarranty } from '../utils/helpers';
import {
  deductCartItemsFromInventory,
  dedupeById,
  generateUniqueInvoiceId,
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
import { getActiveStorageShopId, getStoredInvoices } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import { getDeviceId } from '../utils/offlineDb';
import { playBarcodeBeep, playErrorBeep } from '../utils/audio';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';
import { Language } from '../utils/i18n';
import { dispatchWhatsAppInvoice, isMobileDevice } from '../utils/whatsappDispatch';
import { isDesktopApp } from '../utils/thermalReceiptPrinter';
import { printBillBySettingsSmart } from '../utils/silentPrintBridge';
import { sendInvoiceViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import { formatLocalDateIso, isConsignmentInventoryItem } from '../utils/calculations';
import { rsAlert, rsConfirm, rsPrompt } from './RSDialog';

interface NewSaleModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  godowns?: Godown[];
  invoices?: Invoice[];
  customers?: CustomerRecord[];
  fieldAgents?: FieldAgent[];
  bankAccounts?: BankAccount[];
  initialAgentId?: string;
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
  language?: Language;
}

interface CartItem extends SaleItem {
  availableImeis: string[];
}

export const NewSaleModal: React.FC<NewSaleModalProps> = ({
  isOpen,
  onClose,
  inventory,
  godowns = [],
  invoices,
  customers = [],
  fieldAgents = [],
  bankAccounts = [],
  initialAgentId = '',
  settings,
  onCompleteSale,
  onPullStockFromGodown,
  onUpdateCustomer,
  onOpenAddStock,
  language = 'en',
}) => {
  const isBn = language === 'bn';

  // Compute next available invoice sequence synchronized with SALE POS and all stored sales
  const currentInvoices = invoices && invoices.length > 0 ? invoices : getStoredInvoices();
  const nextInvoiceSeq = useMemo(() => {
    return getNextInvoiceSequenceNumber(currentInvoices, settings);
  }, [currentInvoices, settings, isOpen]);

  const [productSearch, setProductSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showItems, setShowItems] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string>(initialAgentId || '');

  const resetAndClose = () => {
    setIsMinimized(false);
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      if (initialAgentId) {
        setSelectedAgentId(initialAgentId);
      }
    } else {
      setShowItems(false);
      setIsMinimized(false);
      setSelectedAgentId('');
      setGodownPrompt(null);
      setCardSettlementDate(formatLocalDateIso(new Date()));
    }
  }, [isOpen, initialAgentId]);

  // Fast Barcode Scanner State
  const [barcodeInput, setBarcodeInput] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scannerNotification, setScannerNotification] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
    subMessage?: string;
  } | null>(null);
  const [isCameraScannerOpen, setIsCameraScannerOpen] = useState(false);
  const [cameraScanTarget, setCameraScanTarget] = useState<'cart_scan' | 'catalog_search'>('cart_scan');
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  // Godown Fulfillment Prompt state
  const [godownPrompt, setGodownPrompt] = useState<{
    product: InventoryItem;
    targetImei?: string;
    reason: 'main_zero' | 'main_exhausted';
  } | null>(null);
  const [pullQtyByGodown, setPullQtyByGodown] = useState<Record<string, number>>({});
  const [isPullingGodown, setIsPullingGodown] = useState(false);

  // Customer Details
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [paymentMode, setPaymentMode] = useState<'cash' | 'card' | 'due' | 'partial' | 'digital'>('cash');
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');
  const [cardSettlementDate, setCardSettlementDate] = useState<string>(() => formatLocalDateIso(new Date()));
  const [benefitPayConfirm, setBenefitPayConfirm] = useState<{
    amount: number;
    initialBankId?: string;
    mode: 'checkout' | 'whatsapp' | 'print';
  } | null>(null);
  const [cashTendered, setCashTendered] = useState<string>('');
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [orderNotes, setOrderNotes] = useState('');

  // Cart
  const [cart, setCart] = useState<CartItem[]>([]);
  const isCheckingOutRef = useRef(false);

  // Custom Service / Repair State
  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceWarranty, setServiceWarranty] = useState('');

  const SERVICE_PRESETS = [
    'Software Flash / OS Repair',
    'FRP Bypass / Pattern Unlock',
    'Display / Glass Replacement',
    'Charging Port / Pin Repair',
    'Battery Replacement',
    'Speaker / Mic Repair',
    'Water Damage Servicing',
    'Camera Replacement / Cleaning',
    'Data Recovery & Transfer',
    'Device Optimization & Diagnostics',
  ];

  const categories = [
    'All',
    'Smartphones',
    'Feature Phones',
    'Tablets',
    'Audio & Wearables',
    'Accessories',
    'Repairs & Parts',
    'Other',
  ];

  // Auto-focus barcode scanner input when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 200);
    }
  }, [isOpen]);

  // Audio effect triggers
  const triggerBeep = (isSuccess: boolean = true) => {
    if (!soundEnabled) return;
    if (isSuccess) {
      playBarcodeBeep();
    } else {
      playErrorBeep();
    }
  };

  const showNotification = (
    type: 'success' | 'error' | 'warning',
    message: string,
    subMessage?: string
  ) => {
    setScannerNotification({ type, message, subMessage });
    setTimeout(() => {
      setScannerNotification(null);
    }, 3500);
  };

  // Robust multi-word search matcher (e.g., "nyork ca644", "power bank", "samsung a14")
  const matchItemWithQuery = (item: InventoryItem, query: string): boolean => {
    if (!query) return true;
    const cleanQ = query.trim().toLowerCase();
    if (!cleanQ) return true;

    // Exact barcode / ID / IMEI match
    if (item.barcode && (item.barcode.toLowerCase() === cleanQ || item.barcode.toLowerCase().startsWith(cleanQ))) {
      return true;
    }
    if (item.id.toLowerCase() === cleanQ || item.id.toLowerCase().startsWith(cleanQ)) {
      return true;
    }
    if (item.imeiList?.some((imei) => imei.toLowerCase().includes(cleanQ))) {
      return true;
    }

    // Split search into words: all tokens must be present in the item
    const tokens = cleanQ.split(/\s+/).filter(Boolean);
    const fullText = `${item.name} ${item.brand || ''} ${item.category || ''} ${item.barcode || ''} ${item.id} ${(item.imeiList || []).join(' ')}`.toLowerCase();
    return tokens.every((token) => fullText.includes(token));
  };

  // Filter products by search and category
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const bc = barcodeInput.trim().toLowerCase();
    // Active text query from either search bar or scanner text input
    const activeText = q || (bc && isNaN(Number(bc)) ? bc : '');

    return inventory.filter((item) => {
      const matchesSearch = matchItemWithQuery(item, activeText);
      // When a user explicitly searches text, show across all categories; otherwise filter by selectedCategory
      const matchesCat = activeText ? true : (selectedCategory === 'All' || item.category === selectedCategory);
      return matchesSearch && matchesCat;
    });
  }, [inventory, productSearch, barcodeInput, selectedCategory]);

  // Fast Barcode / IMEI Scanner Submission
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;

    processScannedCode(code);
    setBarcodeInput('');
    setTimeout(() => barcodeInputRef.current?.focus(), 50);
  };

  const processScannedCode = (code: string) => {
    let matchedItem: InventoryItem | undefined;
    let matchedImei: string | undefined;

    const cleanCode = code.trim().toLowerCase().replace(/\s+/g, '');

    // 1. Try barcode match
    matchedItem = inventory.find((item) => {
      if (!item.barcode) return false;
      const cleanItemBc = item.barcode.trim().toLowerCase().replace(/\s+/g, '');
      return (
        cleanItemBc === cleanCode ||
        cleanItemBc.replace(/^0+/, '') === cleanCode.replace(/^0+/, '')
      );
    });

    // 2. Try IMEI match
    if (!matchedItem) {
      matchedItem = inventory.find((item) =>
        (item.imeiList || []).some((imei) => imei.toLowerCase() === code.toLowerCase())
      );
      if (matchedItem) {
        matchedImei =
          (matchedItem.imeiList || []).find((i) => i.toLowerCase() === code.toLowerCase()) || code;
      }
    }

    // 3. Try ID match
    if (!matchedItem) {
      matchedItem = inventory.find((item) => item.id.toLowerCase() === code.toLowerCase());
    }

    // 4. Try Item Name / Multi-token Match (when user types item name into scanner input)
    if (!matchedItem) {
      matchedItem = inventory.find((item) => matchItemWithQuery(item, code));
    }

    if (!matchedItem) {
      triggerBeep(false);
      showNotification(
        'error',
        `No Product Found for: "${code}"`,
        'Check inventory stock or verify the item name/barcode.'
      );
      return;
    }

    const added = addItemToCart(matchedItem, matchedImei);
    if (added) {
      triggerBeep(true);
      showNotification(
        'success',
        `Added: ${matchedItem.name}`,
        matchedImei ? `Tracked IMEI: ${matchedImei}` : `Price: ${formatCurrency(matchedItem.sellPrice, settings.currency)}`
      );
    }
  };

  const handleCameraScanSuccess = (decodedText: string) => {
    setIsCameraScannerOpen(false);
    if (cameraScanTarget === 'catalog_search') {
      setProductSearch(decodedText);
    } else {
      processScannedCode(decodedText);
    }
  };

  // Add Item to Cart (location-aware: Main Showroom first, prompts for Godown if Main empty/exhausted)
  const addItemToCart = (
    product: InventoryItem,
    specificImei?: string,
    forcedLocationId?: string
  ): boolean => {
    if (product.stockQuantity <= 0) {
      triggerBeep(false);
      showNotification(
        'warning',
        `Out of Stock: ${product.name}`,
        'Current inventory stock is 0 units.'
      );
      return false;
    }

    if (specificImei && cart.some((c) => c.imeis.includes(specificImei))) {
      triggerBeep(false);
      showNotification(
        'warning',
        `IMEI ${specificImei} Already Added`,
        'This specific unit is already in the cart.'
      );
      return false;
    }

    let targetLocationId = forcedLocationId || MAIN_SHOWROOM_ID;
    if (!forcedLocationId) {
      if (specificImei) {
        const normImei = specificImei.trim().toLowerCase();
        for (const [gid, gImeis] of Object.entries(product.godownImeis || {})) {
          if (Array.isArray(gImeis) && gImeis.some((im) => im.trim().toLowerCase() === normImei)) {
            targetLocationId = gid;
            break;
          }
        }
      } else {
        const mainAvail = getItemMainShowroomQty(product);
        const cartMainQty = cart
          .filter(
            (c) =>
              c.productId === product.id &&
              (c.stockSourceLocation || MAIN_SHOWROOM_ID) === MAIN_SHOWROOM_ID
          )
          .reduce((sum, c) => sum + c.quantity, 0);

        if (mainAvail - cartMainQty <= 0) {
          const breakdown = getItemStockBreakdown(product, godowns, false).filter(
            (loc) => loc.locationId !== MAIN_SHOWROOM_ID && loc.quantity > 0
          );
          const godownsWithRemaining = breakdown.filter((loc) => {
            const inCart = cart
              .filter(
                (c) =>
                  c.productId === product.id &&
                  (c.stockSourceLocation || MAIN_SHOWROOM_ID) === loc.locationId
              )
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
              product,
              targetImei: specificImei,
              reason: mainAvail <= 0 ? 'main_zero' : 'main_exhausted',
            });
            return false;
          }
        }
      }
    }

    const locQty = getItemLocationQty(product, targetLocationId);
    const locImeis = getItemLocationImeis(product, targetLocationId);
    const locLabel = getLocationLabel(targetLocationId, godowns);

    const existing = cart.find(
      (item) =>
        item.productId === product.id &&
        (item.stockSourceLocation || MAIN_SHOWROOM_ID) === targetLocationId
    );

    if (existing) {
      if (existing.quantity >= locQty) {
        triggerBeep(false);
        showNotification(
          'warning',
          `Max Stock Reached (${locLabel})`,
          `Only ${locQty} unit(s) available in ${locLabel}.`
        );
        return false;
      }

      const newQty = existing.quantity + 1;
      let nextImei = specificImei;
      if (!nextImei && locImeis.length > 0) {
        const unassigned = locImeis.filter((im) => !existing.imeis.includes(im));
        if (unassigned.length > 0) {
          nextImei = unassigned[0];
        }
      }

      const updatedImeis = nextImei ? [...existing.imeis, nextImei] : existing.imeis;
      const newTotal = newQty * existing.sellPrice;
      const fifo = calculateFifoSaleAllocation(product, newQty, existing.sellPrice);

      setCart((prev) =>
        prev.map((item) =>
          item.productId === product.id &&
          (item.stockSourceLocation || MAIN_SHOWROOM_ID) === targetLocationId
            ? {
                ...item,
                quantity: newQty,
                imeis: updatedImeis,
                availableImeis: locImeis,
                buyPrice: fifo.unitBuyPrice,
                lineTotal: newTotal,
                profit: fifo.totalProfit,
              }
            : item
        )
      );
      return true;
    }

    if (locQty <= 0) {
      triggerBeep(false);
      showNotification(
        'warning',
        `0 pcs in ${locLabel}`,
        `No units remaining in ${locLabel}.`
      );
      return false;
    }

    let initialImeis: string[] = [];
    if (specificImei) {
      initialImeis = [specificImei];
    } else if (locImeis.length > 0) {
      initialImeis = [locImeis[0]];
    }

    const activeBatches = getActiveCostBatches(product);
    const activeSell = activeBatches[0]?.sellPrice ?? product.sellPrice;
    const fifo = calculateFifoSaleAllocation(product, 1, activeSell);
    const lineTotal = activeSell;
    const profit = fifo.totalProfit;
    const isCsg = isConsignmentInventoryItem(product);

    const newItem: CartItem = {
      productId: product.id,
      productName: product.name,
      category: product.category,
      brand: product.brand,
      buyPrice: fifo.unitBuyPrice,
      sellPrice: activeSell,
      quantity: 1,
      imeis: initialImeis,
      warranty: sanitizeItemWarranty(product.description),
      lineTotal,
      profit,
      stockSourceLocation: targetLocationId,
      stockSourceName: locLabel,
      ...(isCsg ? { isConsignment: true } : {}),
      ...(product.consignmentId ? { consignmentId: product.consignmentId } : {}),
      ...(product.consignorName ? { consignorName: product.consignorName } : {}),
      availableImeis: locImeis,
    };

    setCart((prev) => [...prev, newItem]);
    return true;
  };

  // Add Service / Repair Item to Cart
  const handleAddServiceToCart = (e: React.FormEvent) => {
    e.preventDefault();
    const priceNum = parseFloat(servicePrice);
    if (!serviceName.trim() || isNaN(priceNum) || priceNum <= 0) return;

    const serviceId = `srv-${Date.now()}`;
    const newServiceItem: CartItem = {
      productId: serviceId,
      productName: `[Service] ${serviceName.trim()}`,
      category: 'Repairs & Parts',
      brand: 'Shop Service',
      buyPrice: 0,
      sellPrice: priceNum,
      quantity: 1,
      imeis: [],
      warranty: sanitizeItemWarranty(serviceWarranty),
      lineTotal: priceNum,
      profit: priceNum,
      stockSourceLocation: MAIN_SHOWROOM_ID,
      stockSourceName: MAIN_SHOWROOM_LABEL,
      availableImeis: [],
      isService: true,
    };

    setCart((prev) => [...prev, newServiceItem]);
    triggerBeep(true);
    showNotification(
      'success',
      `Service Added: ${serviceName}`,
      `Charge: ${formatCurrency(priceNum, settings.currency)}`
    );

    setServiceName('');
    setServicePrice('');
    setIsServiceModalOpen(false);
  };

  // Change Quantity in Cart (scoped by productId + stockSourceLocation)
  const updateQuantity = (productId: string, stockSourceLocation: string, delta: number) => {
    const locId = stockSourceLocation || MAIN_SHOWROOM_ID;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId === productId && (item.stockSourceLocation || MAIN_SHOWROOM_ID) === locId) {
            const product = item.isService ? undefined : inventory.find((p) => p.id === productId);
            const locMax = product ? getItemLocationQty(product, locId) : item.quantity;
            const locImeis = product ? getItemLocationImeis(product, locId) : [];
            const locLabel = item.stockSourceName || getLocationLabel(locId, godowns);
            const newQty = item.quantity + delta;

            if (newQty <= 0) return null;
            if (product && newQty > locMax) {
              triggerBeep(false);
              showNotification(
                'warning',
                `Exceeds Stock Limit (${locLabel})`,
                `Only ${locMax} unit(s) available in ${locLabel}.`
              );
              return item;
            }

            let updatedImeis = [...item.imeis];
            if (delta > 0 && product && locImeis.length > 0) {
              const unassigned = locImeis.filter((im) => !item.imeis.includes(im));
              if (unassigned.length > 0) {
                updatedImeis.push(unassigned[0]);
              }
            } else if (delta < 0 && updatedImeis.length > newQty) {
              updatedImeis.pop();
            }

            const newTotal = newQty * item.sellPrice;
            const fifo = item.isService || !product
              ? null
              : calculateFifoSaleAllocation(product, newQty, item.sellPrice);

            return {
              ...item,
              quantity: newQty,
              imeis: updatedImeis,
              availableImeis: locImeis.length > 0 ? locImeis : item.availableImeis,
              buyPrice: fifo ? fifo.unitBuyPrice : item.buyPrice,
              lineTotal: newTotal,
              profit: fifo ? fifo.totalProfit : newTotal - newQty * item.buyPrice,
            };
          }
          return item;
        })
        .filter((item): item is CartItem => item !== null)
    );
  };

  // Change Custom Sell Price in Cart
  const updateItemPrice = (productId: string, stockSourceLocation: string, newPrice: number) => {
    if (isNaN(newPrice) || newPrice < 0) return;
    const locId = stockSourceLocation || MAIN_SHOWROOM_ID;
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId === productId && (item.stockSourceLocation || MAIN_SHOWROOM_ID) === locId) {
          const lineTotal = item.quantity * newPrice;
          const product = item.isService ? null : inventory.find((p) => p.id === productId);
          const fifo = product ? calculateFifoSaleAllocation(product, item.quantity, newPrice) : null;
          const profit = fifo ? fifo.totalProfit : lineTotal - item.quantity * item.buyPrice;
          return {
            ...item,
            sellPrice: newPrice,
            buyPrice: fifo ? fifo.unitBuyPrice : item.buyPrice,
            lineTotal,
            profit,
          };
        }
        return item;
      })
    );
  };

  // Change Warranty for a Cart Item
  const updateItemWarranty = (productId: string, stockSourceLocation: string, newWarranty: string) => {
    const locId = stockSourceLocation || MAIN_SHOWROOM_ID;
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId === productId && (item.stockSourceLocation || MAIN_SHOWROOM_ID) === locId) {
          return { ...item, warranty: newWarranty };
        }
        return item;
      })
    );
  };

  // Change Specific IMEI for a Cart Item
  const handleImeiChange = (productId: string, stockSourceLocation: string, imeiIndex: number, newImei: string) => {
    const locId = stockSourceLocation || MAIN_SHOWROOM_ID;
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId === productId && (item.stockSourceLocation || MAIN_SHOWROOM_ID) === locId) {
          const updatedImeis = [...item.imeis];
          updatedImeis[imeiIndex] = newImei;
          return { ...item, imeis: updatedImeis };
        }
        return item;
      })
    );
  };

  // Remove Item
  const removeFromCart = (productId: string, stockSourceLocation: string) => {
    const locId = stockSourceLocation || MAIN_SHOWROOM_ID;
    setCart((prev) =>
      prev.filter((item) => !(item.productId === productId && (item.stockSourceLocation || MAIN_SHOWROOM_ID) === locId))
    );
  };

  // VAT and Tax Settings Configuration
  const isVatEnabled = Boolean(settings.enableVat);
  const vatRate = isVatEnabled && typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : 10;
  const isVatExclusive = settings.vatPricingMode === 'exclusive';

  // Cart Calculations
  const subtotal = useMemo(() => cart.reduce((sum, item) => sum + item.lineTotal, 0), [cart]);

  const computedVat = useMemo(() => {
    if (!isVatEnabled || vatRate <= 0) return 0;
    const netBase = Math.max(0, subtotal - (discountAmount || 0));
    if (isVatExclusive) {
      return +((netBase * vatRate) / 100).toFixed(3);
    } else {
      return +(netBase - netBase / (1 + vatRate / 100)).toFixed(3);
    }
  }, [isVatEnabled, vatRate, isVatExclusive, subtotal, discountAmount]);

  const grandTotal = useMemo(() => {
    const netBase = Math.max(0, subtotal - (discountAmount || 0));
    if (isVatEnabled && isVatExclusive) {
      return +(netBase + computedVat).toFixed(3);
    }
    return +netBase.toFixed(3);
  }, [subtotal, discountAmount, isVatEnabled, isVatExclusive, computedVat]);

  const totalProfit = useMemo(() => {
    const rawProfit = cart.reduce((sum, item) => sum + item.profit, 0);
    return rawProfit - (discountAmount || 0);
  }, [cart, discountAmount]);

  // Handle Payment Mode switches
  const handleSelectPaymentMode = (mode: 'cash' | 'card' | 'due' | 'partial' | 'digital') => {
    setPaymentMode(mode);
    if (mode === 'cash') {
      setPaymentMethod('Cash');
      setPaidAmount(grandTotal > 0 ? grandTotal.toString() : '');
    } else if (mode === 'card') {
      setPaymentMethod('Card');
      setPaidAmount(grandTotal > 0 ? grandTotal.toString() : '');
    } else if (mode === 'due') {
      setPaidAmount('0');
    } else if (mode === 'partial') {
      // Default to 50% paid
      const half = +(grandTotal / 2).toFixed(3);
      setPaidAmount(half > 0 ? half.toString() : '');
    } else if (mode === 'digital') {
      setPaymentMethod('BenefitPay');
      setPaidAmount(grandTotal > 0 ? grandTotal.toString() : '');
    }
  };

  // Advance payment toggle state
  const [useAdvancePayment, setUseAdvancePayment] = useState(false);

  // Match customer to check advance balance
  const matchedCustomer = useMemo(() => {
    if (!customers || customers.length === 0) return null;
    const phoneClean = customerPhone.replace(/\D/g, '');
    const nameClean = customerName.toLowerCase().trim();

    if (phoneClean && phoneClean.length >= 6) {
      const byPhone = customers.find((c) => c.phone && phonesMatch(c.phone, customerPhone));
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
  }, [customers, customerPhone, customerName]);

  const customerAdvanceAvailable =
    matchedCustomer && matchedCustomer.advanceBalance && matchedCustomer.advanceBalance > 0
      ? matchedCustomer.advanceBalance
      : 0;

  const advanceToApply = useMemo(() => {
    if (!useAdvancePayment || customerAdvanceAvailable <= 0) return 0;
    return Math.min(customerAdvanceAvailable, grandTotal);
  }, [useAdvancePayment, customerAdvanceAvailable, grandTotal]);

  const effectivePaid = useMemo(() => {
    if (paymentMode === 'due') return useAdvancePayment ? advanceToApply : 0;
    if (paidAmount === '') {
      if (paymentMode === 'partial') return useAdvancePayment ? advanceToApply : 0;
      return grandTotal;
    }
    const entered = Math.max(0, parseFloat(paidAmount) || 0);
    return useAdvancePayment ? +(entered + advanceToApply).toFixed(3) : entered;
  }, [paymentMode, paidAmount, grandTotal, useAdvancePayment, advanceToApply]);

  const clampedPaid = +Math.min(grandTotal, Math.max(0, effectivePaid)).toFixed(3);
  const dueAmount = Math.max(0, +(grandTotal - clampedPaid).toFixed(3));
  
  // Calculate change when customer hands cash
  const tenderNumber = parseFloat(cashTendered) || 0;
  const targetRequired = paymentMode === 'cash' ? (useAdvancePayment ? Math.max(0, +(grandTotal - advanceToApply).toFixed(3)) : grandTotal) : effectivePaid;
  const changeAmount = tenderNumber > targetRequired ? +(tenderNumber - targetRequired).toFixed(3) : 0;

  const paymentStatus: 'Paid' | 'Partial' | 'Due' =
    paymentMode === 'due' && !useAdvancePayment
      ? 'Due'
      : effectivePaid <= 0.0001
      ? 'Due'
      : effectivePaid >= grandTotal - 0.0001
      ? 'Paid'
      : 'Partial';

  // Checkout / Sale Complete
  const handleCheckout = (confirmedBenefitBankId?: string, silentPrintAndWa: boolean = false) => {
    if (isCheckingOutRef.current || cart.length === 0) return;

    const previewFinalMethod: PaymentMethod =
      useAdvancePayment && advanceToApply >= grandTotal
        ? 'Customer Advance'
        : paymentMethod;
    const previewNonAdvancePaid = Math.max(0, +(clampedPaid - (useAdvancePayment ? advanceToApply : 0)).toFixed(3));
    if (
      confirmedBenefitBankId === undefined &&
      isBenefitPayPaymentMethod(previewFinalMethod) &&
      previewNonAdvancePaid > 0.0001
    ) {
      setBenefitPayConfirm({
        amount: previewNonAdvancePaid,
        initialBankId:
          selectedBankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        mode: silentPrintAndWa ? 'print' : 'checkout',
      });
      return;
    }

    isCheckingOutRef.current = true;
    try {
      const storedInvs = getStoredInvoices();
      const invId = generateUniqueInvoiceId(
        dedupeById([...currentInvoices, ...storedInvs]),
        settings
      );

      // Deduct used advance from customer balance if applicable
      if (useAdvancePayment && advanceToApply > 0 && matchedCustomer && onUpdateCustomer) {
        const remainingAdvance = Math.max(0, +(customerAdvanceAvailable - advanceToApply).toFixed(3));
        onUpdateCustomer({
          ...matchedCustomer,
          advanceBalance: remainingAdvance,
        });
      }

      const finalMethod: PaymentMethod =
        useAdvancePayment && advanceToApply >= grandTotal
          ? 'Customer Advance'
          : paymentMethod;

      const advanceNote = useAdvancePayment && advanceToApply > 0
        ? `[Paid from Customer Advance: ${formatCurrency(advanceToApply, settings.currency)}]`
        : '';
      const baseNotes = orderNotes.trim() ? orderNotes.trim() : (dueAmount > 0 ? `Due: ${formatCurrency(dueAmount, settings.currency)}` : '');
      const combinedNotes = [baseNotes, advanceNote].filter(Boolean).join(' | ');

      const selectedAgent = selectedAgentId
        ? fieldAgents.find((a) => a.id === selectedAgentId)
        : undefined;

      const nowIso = new Date().toISOString();
      const nonAdvancePaid = Math.max(0, +(clampedPaid - (useAdvancePayment ? advanceToApply : 0)).toFixed(3));
      const isCardPaidSale = isCardPaymentMethod(finalMethod) && nonAdvancePaid > 0.0001;
      const cardFeeAmt = isCardPaidSale
        ? computeCardFeeAmount(nonAdvancePaid, settings.enableCardFee, settings.cardFeePercent)
        : 0;
      const settlementFields = buildRecordPaymentFields({
        paymentMethod: finalMethod,
        paidAmount: nonAdvancePaid,
        bankAccounts,
        selectedBankId: confirmedBenefitBankId ?? selectedBankAccountId,
        dateIso: nowIso,
        cardSettlementDate: isCardPaidSale ? cardSettlementDate : undefined,
        cardFeeAmount: cardFeeAmt,
      });

      const invoice: Invoice = {
        id: invId,
        customerName: customerName.trim() ? customerName.trim() : (paymentStatus === 'Due' || paymentStatus === 'Partial' ? 'Due Customer' : 'Walk-in Customer'),
        customerPhone: customerPhone.trim() ? customerPhone.trim() : '',
        date: nowIso,
        deviceId: getDeviceId(),
        createdAt: nowIso,
        updatedAt: nowIso,
        items: cart.map((c) => ({
          productId: c.productId,
          productName: c.productName,
          category: c.category,
          buyPrice: c.buyPrice,
          sellPrice: c.sellPrice,
          quantity: c.quantity,
          imeis: c.imeis || [],
          warranty: sanitizeItemWarranty(c.warranty),
          lineTotal: c.lineTotal,
          profit: c.profit,
          isService: c.isService || false,
          stockSourceLocation: c.stockSourceLocation || MAIN_SHOWROOM_ID,
          stockSourceName: c.stockSourceName || MAIN_SHOWROOM_LABEL,
          ...(c.isConsignment ? { isConsignment: true } : {}),
          ...(c.consignmentId ? { consignmentId: c.consignmentId } : {}),
          ...(c.consignorName ? { consignorName: c.consignorName } : {}),
        })),
        subtotal,
        discount: discountAmount,
        tax: isVatEnabled ? computedVat : 0,
        vatPricingMode: isVatEnabled ? (isVatExclusive ? 'exclusive' : 'inclusive') : 'none',
        vatRatePercent: isVatEnabled ? vatRate : 0,
        total: grandTotal,
        totalProfit,
        paymentMethod: finalMethod,
        paymentStatus,
        paidAmount: clampedPaid,
        ...settlementFields,
        ...(isCardPaidSale
          ? {
              cardSettlementDate,
              ...(cardFeeAmt > 0
                ? {
                    cardFeePercent: Number(settings.cardFeePercent) || 0,
                    cardFeeAmount: cardFeeAmt,
                  }
                : {}),
            }
          : {}),
        advanceUsed: useAdvancePayment && advanceToApply > 0 ? advanceToApply : undefined,
        termsAndConditions: (settings.warrantyPolicy || settings.defaultTerms || '').trim(),
        notes: combinedNotes,
        ...(selectedAgent ? { agentId: selectedAgent.id, agentName: selectedAgent.name } : {}),
      };

      // Update Inventory: Deduct stock across all matching cart lines and record sold IMEIs
      const updatedInventory = deductCartItemsFromInventory(
        inventory,
        cart,
        invId,
        customerPhone.trim()
      );

      const usePcAutoPrint =
        silentPrintAndWa && !isMobileDevice() && settings.ctrlPAutoPrintAndWhatsApp !== false;

      onCompleteSale(invoice, updatedInventory, {
        skipInvoiceMaker: usePcAutoPrint,
      });

      if (silentPrintAndWa) {
        triggerBeep(true);
        const phoneToDispatch = invoice.customerPhone.trim();
        const activeSid = (getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
        const silentEnabled = settings.silentPrintEnabled !== false;
        void (async () => {
          const waPromise = phoneToDispatch
            ? sendInvoiceViaWhatsAppBackend({
                shopId: activeSid,
                invoice,
                settings,
                customerPhone: phoneToDispatch,
                backendUrl: settings.whatsappBackendUrl,
              })
            : Promise.resolve(null);

          // When Silent Print is OFF, ensure WhatsApp canvas + HTTP dispatch starts BEFORE window.print() blocks JS,
          // then immediately open Print Preview / Printer Selection dialog (0s delay).
          if (!silentEnabled && phoneToDispatch) {
            await Promise.race([
              waPromise,
              new Promise<void>((resolve) => setTimeout(resolve, 250)),
            ]);
          }

          const [printRes] = await Promise.all([
            printBillBySettingsSmart(invoice, settings, {
              strictNoPopup: false,
            }),
            waPromise,
          ]);
          if (!printRes.printed) {
            showNotification(
              'warning',
              isBn
                ? `ইনভয়েস ${invoice.id} সংরক্ষিত • প্রিন্ট সতর্কতা: ${printRes.error || 'প্রিন্টার পাওয়া যায়নি'}`
                : `Invoice ${invoice.id} saved • Print Warning: ${printRes.error || 'Printer unavailable'}`
            );
          } else if (printRes.fallbackFromSilentError) {
            showNotification(
              'warning',
              isBn
                ? `সাইলেন্ট প্রিন্ট ২ সেকেন্ডে সাড়া দেয়নি — প্রিন্ট প্রিভিউ / পপআপ খোলা হয়েছে।`
                : `Silent print didn't respond in 2s — opened Print Preview / dialog.`
            );
          }
        })();
      }

      // Reset and Close
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setDiscountAmount(0);
      setPaidAmount('');
      setCashTendered('');
      setOrderNotes('');
      setUseAdvancePayment(false);
      setSelectedBankAccountId('');
      setCardSettlementDate(formatLocalDateIso(new Date()));
      setPaymentMode('cash');
      setSelectedAgentId('');
      setShowItems(false);
      setIsMinimized(false);
      onClose();
    } finally {
      setTimeout(() => {
        isCheckingOutRef.current = false;
      }, 300);
    }
  };

  useEffect(() => {
    if (!isOpen || isMinimized) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyP' || (e.key || '').toLowerCase() === 'p')) {
        e.preventDefault();
        e.stopPropagation();
        if (cart.length === 0) {
          triggerBeep(false);
          showNotification(
            'warning',
            isBn ? 'বিল খালি! আগে পণ্য যোগ করুন।' : 'Cart is empty! Add items first.'
          );
          return;
        }
        handleCheckout(undefined, true);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  // Complete Sale & Send to WhatsApp immediately (< 15ms execution time, zero hang)
  const handleCheckoutWithWhatsApp = async (confirmedBenefitBankId?: string) => {
    if (isCheckingOutRef.current || cart.length === 0) return;

    const previewFinalMethod: PaymentMethod =
      useAdvancePayment && advanceToApply >= grandTotal
        ? 'Customer Advance'
        : paymentMethod;
    const previewNonAdvancePaid = Math.max(0, +(clampedPaid - (useAdvancePayment ? advanceToApply : 0)).toFixed(3));
    if (
      confirmedBenefitBankId === undefined &&
      isBenefitPayPaymentMethod(previewFinalMethod) &&
      previewNonAdvancePaid > 0.0001
    ) {
      setBenefitPayConfirm({
        amount: previewNonAdvancePaid,
        initialBankId:
          selectedBankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        mode: 'whatsapp',
      });
      return;
    }

    let phoneToUse = customerPhone.trim();
    if (!phoneToUse) {
      const entered = await rsPrompt({
        title: isBn ? 'WhatsApp নম্বর' : 'WhatsApp Number',
        message: isBn
          ? 'গ্রাহকের WhatsApp মোবাইল নম্বর লিখুন (যেমন: 33782356):'
          : 'Enter Customer WhatsApp Mobile Number (e.g. 33782356):',
        placeholder: '33782356',
      });
      if (entered && entered.trim()) {
        phoneToUse = entered.trim();
        setCustomerPhone(phoneToUse);
      } else {
        showNotification(
          'warning',
          isBn ? 'WhatsApp নম্বর আবশ্যক' : 'WhatsApp Number Required',
          isBn ? 'ইনভয়েস পাঠাতে গ্রাহকের মোবাইল নম্বর লিখুন।' : 'Please enter customer WhatsApp phone number.'
        );
        return;
      }
    }

    isCheckingOutRef.current = true;
    try {
      const storedInvs = getStoredInvoices();
      const invId = generateUniqueInvoiceId(
        dedupeById([...currentInvoices, ...storedInvs]),
        settings
      );

      // Deduct used advance from customer balance if applicable
      if (useAdvancePayment && advanceToApply > 0 && matchedCustomer && onUpdateCustomer) {
        const remainingAdvance = Math.max(0, +(customerAdvanceAvailable - advanceToApply).toFixed(3));
        onUpdateCustomer({
          ...matchedCustomer,
          advanceBalance: remainingAdvance,
        });
      }

      const finalMethod: PaymentMethod =
        useAdvancePayment && advanceToApply >= grandTotal
          ? 'Customer Advance'
          : paymentMethod;

      const advanceNote = useAdvancePayment && advanceToApply > 0
        ? `[Paid from Customer Advance: ${formatCurrency(advanceToApply, settings.currency)}]`
        : '';
      const baseNotes = orderNotes.trim() ? orderNotes.trim() : (dueAmount > 0 ? `Due: ${formatCurrency(dueAmount, settings.currency)}` : '');
      const combinedNotes = [baseNotes, advanceNote].filter(Boolean).join(' | ');

      const selectedAgent = selectedAgentId
        ? fieldAgents.find((a) => a.id === selectedAgentId)
        : undefined;

      const waNowIso = new Date().toISOString();
      const waNonAdvancePaid = Math.max(0, +(clampedPaid - (useAdvancePayment ? advanceToApply : 0)).toFixed(3));
      const isWaCardPaidSale = isCardPaymentMethod(finalMethod) && waNonAdvancePaid > 0.0001;
      const waCardFeeAmt = isWaCardPaidSale
        ? computeCardFeeAmount(waNonAdvancePaid, settings.enableCardFee, settings.cardFeePercent)
        : 0;
      const waSettlementFields = buildRecordPaymentFields({
        paymentMethod: finalMethod,
        paidAmount: waNonAdvancePaid,
        bankAccounts,
        selectedBankId: confirmedBenefitBankId ?? selectedBankAccountId,
        dateIso: waNowIso,
        cardSettlementDate: isWaCardPaidSale ? cardSettlementDate : undefined,
        cardFeeAmount: waCardFeeAmt,
      });

      const invoice: Invoice = {
        id: invId,
        customerName: customerName.trim() ? customerName.trim() : (paymentStatus === 'Due' || paymentStatus === 'Partial' ? 'Due Customer' : 'Walk-in Customer'),
        customerPhone: phoneToUse,
        date: waNowIso,
        deviceId: getDeviceId(),
        createdAt: waNowIso,
        updatedAt: waNowIso,
        items: cart.map((c) => ({
          productId: c.productId,
          productName: c.productName,
          category: c.category,
          buyPrice: c.buyPrice,
          sellPrice: c.sellPrice,
          quantity: c.quantity,
          imeis: c.imeis || [],
          warranty: sanitizeItemWarranty(c.warranty),
          lineTotal: c.lineTotal,
          profit: c.profit,
          isService: c.isService || false,
          stockSourceLocation: c.stockSourceLocation || MAIN_SHOWROOM_ID,
          stockSourceName: c.stockSourceName || MAIN_SHOWROOM_LABEL,
          ...(c.isConsignment ? { isConsignment: true } : {}),
          ...(c.consignmentId ? { consignmentId: c.consignmentId } : {}),
          ...(c.consignorName ? { consignorName: c.consignorName } : {}),
        })),
        subtotal,
        discount: discountAmount,
        tax: isVatEnabled ? computedVat : 0,
        vatPricingMode: isVatEnabled ? (isVatExclusive ? 'exclusive' : 'inclusive') : 'none',
        vatRatePercent: isVatEnabled ? vatRate : 0,
        total: grandTotal,
        totalProfit,
        paymentMethod: finalMethod,
        paymentStatus,
        paidAmount: clampedPaid,
        ...waSettlementFields,
        ...(isWaCardPaidSale
          ? {
              cardSettlementDate,
              ...(waCardFeeAmt > 0
                ? {
                    cardFeePercent: Number(settings.cardFeePercent) || 0,
                    cardFeeAmount: waCardFeeAmt,
                  }
                : {}),
            }
          : {}),
        advanceUsed: useAdvancePayment && advanceToApply > 0 ? advanceToApply : undefined,
        termsAndConditions: (settings.warrantyPolicy || settings.defaultTerms || '').trim(),
        notes: combinedNotes,
        ...(selectedAgent ? { agentId: selectedAgent.id, agentName: selectedAgent.name } : {}),
      };

      // Update Inventory: Deduct stock across all matching cart lines and record sold IMEIs
      const updatedInventory = deductCartItemsFromInventory(
        inventory,
        cart,
        invId,
        phoneToUse
      );

      // 1. Immediately complete the sale
      onCompleteSale(invoice, updatedInventory);

      // 2. Instantly dispatch WhatsApp with 2x PNG in clipboard (< 15ms, zero hang)
      dispatchWhatsAppInvoice(invoice, settings, phoneToUse, 'desktop');

      // Reset and Close
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setDiscountAmount(0);
      setPaidAmount('');
      setCashTendered('');
      setOrderNotes('');
      setUseAdvancePayment(false);
      setSelectedBankAccountId('');
      setCardSettlementDate(formatLocalDateIso(new Date()));
      setPaymentMode('cash');
      setSelectedAgentId('');
      setShowItems(false);
      setIsMinimized(false);
      onClose();
    } finally {
      setTimeout(() => {
        isCheckingOutRef.current = false;
      }, 300);
    }
  };

  if (!isOpen) return null;

  // Render floating minimized dock when minimized
  if (isMinimized) {
    return (
      <div className="fixed bottom-20 right-3 sm:right-6 z-60 animate-in slide-in-from-bottom-4 duration-200 no-print select-none">
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white border-2 border-emerald-400 rounded-2xl shadow-2xl p-2.5 sm:p-3 flex items-center gap-3 backdrop-blur-md">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white shrink-0 shadow-md">
            <ShoppingCart className="w-5 h-5" />
          </div>

          <div className="cursor-pointer" onClick={() => setIsMinimized(false)}>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-xs text-white">
                {isBn ? 'চলমান বিক্রয় (ছোট করা)' : 'New Sale (Minimized)'}
              </span>
              <span className="text-[10px] bg-emerald-500/30 text-emerald-300 font-bold px-1.5 py-0.2 rounded-full border border-emerald-400/40 font-mono">
                {cart.length} items
              </span>
            </div>
            <div className="text-[11px] text-slate-300 font-mono">
              Total: <strong className="text-emerald-400 font-bold">{formatCurrency(grandTotal, settings.currency)}</strong>
            </div>
          </div>

          <div className="flex items-center gap-1.5 pl-2 border-l border-slate-700">
            <button
              type="button"
              onClick={() => setIsMinimized(false)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs flex items-center gap-1 shadow-xs cursor-pointer transition-all"
              title={isBn ? 'বিক্রয় উইন্ডো বড় করুন' : 'Restore / Open Sale'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'খুলুন' : 'Open'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                if (cart.length > 0) {
                  if (await rsConfirm(isBn ? 'চলমান বিক্রয় বাতিল করবেন?' : 'Discard this active sale?', undefined, true)) {
                    resetAndClose();
                  }
                } else {
                  resetAndClose();
                }
              }}
              className="p-1.5 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white transition-colors cursor-pointer"
              title={isBn ? 'বিক্রয় বন্ধ করুন' : 'Close Sale'}
            >
              <X className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-1.5 sm:p-4 overflow-y-auto overflow-x-hidden"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)',
      }}
    >
      <div
        className={`bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200 transition-all w-full max-w-full ${
          isFullscreen ? 'w-full h-[98vh] max-w-none' : 'max-w-7xl max-h-[94vh]'
        }`}
      >
        {/* Modal Top Header with Anti-Overflow & Minimize Support */}
        <div className="px-3 sm:px-6 py-2.5 sm:py-3.5 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0 gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white shadow-md shadow-emerald-600/30 shrink-0">
              <ShoppingCart className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h3 className="text-xs sm:text-base font-black text-white truncate">
                  {isBn ? 'নতুন বিক্রয় (POS)' : 'New Sale (POS)'}
                </h3>
                <span className="text-[10px] sm:text-[11px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-full">
                  #INV-{new Date().getFullYear()}-{String(nextInvoiceSeq).padStart(4, '0')}
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-slate-300 truncate hidden xs:block sm:block">
                Scan barcode/IMEI or click items to build customer invoice
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* MINIMIZE BUTTON */}
            <button
              type="button"
              onClick={() => setIsMinimized(true)}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/10 hover:bg-amber-500 hover:text-slate-950 text-slate-200 flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95"
              title={isBn ? 'মিনিমাইজ (ছোট করুন)' : 'Minimize'}
            >
              <Minus className="w-4 h-4 stroke-[2.5]" />
            </button>

            {/* FULLSCREEN BUTTON */}
            <button
              type="button"
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            {/* CLOSE BUTTON (X) - Always visible, red background, high contrast */}
            <button
              type="button"
              onClick={resetAndClose}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-all cursor-pointer shadow-md active:scale-95 ml-0.5"
              title={isBn ? 'বন্ধ করুন (X)' : 'Close (X)'}
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Modal Content Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50/50">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Column (7 cols): Scanner & Catalog */}
            <div className="lg:col-span-7 space-y-4">
              {/* FAST SCANNER BAR */}
              <div className="bg-gradient-to-r from-slate-900 to-blue-950 text-white rounded-2xl p-4 shadow-md border border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Barcode className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold uppercase tracking-wider text-white">
                      Fast Barcode &amp; IMEI Gun Scanner
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSoundEnabled(!soundEnabled)}
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer text-xs"
                      title={soundEnabled ? 'Mute Beep' : 'Unmute Beep'}
                    >
                      {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCameraScanTarget('cart_scan');
                        setIsCameraScannerOpen(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3" />
                      <span>Camera</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleBarcodeSubmit} className="relative">
                  <input
                    ref={barcodeInputRef}
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBarcodeInput(val);
                      if (val.trim().length > 0 && isNaN(Number(val.trim()))) {
                        setShowItems(true);
                      }
                    }}
                    placeholder="Scan product barcode or 15-digit IMEI (or type item name & press Enter)..."
                    className="w-full text-xs font-mono font-bold bg-slate-950 text-white placeholder-slate-400 rounded-xl pl-9 pr-20 py-2.5 border border-slate-700 focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-emerald-400"
                  />
                  <Zap className="w-4 h-4 text-emerald-400 absolute left-3 top-3 pointer-events-none" />
                  <button
                    type="submit"
                    className="absolute right-1.5 top-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    Add
                  </button>

                  {/* Autocomplete Dropdown under Scanner Input when typing text */}
                  {barcodeInput.trim().length > 1 && isNaN(Number(barcodeInput.trim())) && filteredProducts.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1.5 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 max-h-56 overflow-y-auto divide-y divide-slate-800 text-white">
                      <div className="p-1.5 bg-slate-950 text-[10.5px] font-bold text-emerald-400 flex justify-between items-center px-3">
                        <span>MATCHING PRODUCTS ({filteredProducts.length})</span>
                        <span className="text-[9.5px] text-slate-400">Click to add to cart</span>
                      </div>
                      {filteredProducts.slice(0, 6).map((item) => (
                        <div
                          key={item.id}
                          onClick={() => {
                            if (item.stockQuantity > 0) {
                              addItemToCart(item);
                              triggerBeep(true);
                              setBarcodeInput('');
                            }
                          }}
                          className="p-2 px-3 hover:bg-slate-800 cursor-pointer flex items-center justify-between text-xs transition-colors"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-bold text-white truncate">{item.name}</div>
                            <div className="text-[10.5px] text-slate-400">
                              {item.brand || item.category} {item.barcode ? `• ${item.barcode}` : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono font-bold text-emerald-400">
                              {formatCurrency(item.sellPrice, settings.currency)}
                            </div>
                            <span className="text-[10px] text-slate-400">Stock: {item.stockQuantity}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </form>

                {scannerNotification && (
                  <div
                    className={`p-2.5 rounded-xl text-xs flex items-center justify-between gap-2 animate-in fade-in duration-150 ${
                      scannerNotification.type === 'success'
                        ? 'bg-emerald-950/90 border border-emerald-500 text-emerald-200'
                        : scannerNotification.type === 'error'
                        ? 'bg-rose-950/90 border border-rose-500 text-rose-200'
                        : 'bg-amber-950/90 border border-amber-500 text-amber-200'
                    }`}
                  >
                    <div>
                      <div className="font-bold">{scannerNotification.message}</div>
                      {scannerNotification.subMessage && (
                        <div className="text-[10.5px] opacity-80">{scannerNotification.subMessage}</div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* PRODUCT CATALOG & SEARCH */}
              <div className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm border border-slate-200 space-y-3 w-full max-w-full overflow-hidden">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 w-full">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={productSearch}
                      onChange={(e) => {
                        const val = e.target.value;
                        setProductSearch(val);
                        if (val.trim().length > 0) {
                          setShowItems(true);
                        }
                      }}
                      onFocus={() => {
                        if (productSearch.trim().length > 0) {
                          setShowItems(true);
                        }
                      }}
                      placeholder="Search phone name, brand, or IMEI..."
                      className="w-full text-xs bg-slate-50 text-slate-900 rounded-xl pl-8 pr-8 py-2 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                    />
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                    {productSearch && (
                      <button
                        type="button"
                        onClick={() => setProductSearch('')}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                        title="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Instant Search Suggestions Dropdown below Search Bar */}
                    {productSearch.trim().length > 0 && filteredProducts.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-xl shadow-2xl border border-blue-200 z-50 max-h-60 overflow-y-auto divide-y divide-slate-100">
                        <div className="p-1.5 bg-blue-50 text-[10.5px] font-bold text-blue-700 flex justify-between items-center px-2.5">
                          <span>{isBn ? `পণ্য পাওয়া গেছে (${filteredProducts.length}টি)` : `MATCHING ITEMS (${filteredProducts.length})`}</span>
                          <span className="text-[9.5px] text-blue-500">{isBn ? 'কার্টে যোগ করতে চাপ দিন' : 'Click to add'}</span>
                        </div>
                        {filteredProducts.slice(0, 8).map((prod) => {
                          const inStock = prod.stockQuantity > 0;
                          const mainQty = getItemMainShowroomQty(prod);
                          const gdwQty = getItemGodownTotal(prod);
                          return (
                            <div
                              key={prod.id}
                              onClick={() => {
                                if (inStock) {
                                  const added = addItemToCart(prod);
                                  if (added) triggerBeep(true);
                                }
                              }}
                              className={`p-2 px-3 flex items-center justify-between text-xs transition-colors ${
                                inStock ? 'hover:bg-blue-50/80 cursor-pointer' : 'opacity-40 cursor-not-allowed bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0 pr-2">
                                <div className="font-bold text-slate-900 truncate">{prod.name}</div>
                                <div className="text-[10.5px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                                  <span className="text-purple-700 font-semibold">{prod.brand || prod.category}</span>
                                  {prod.barcode && <span>• {prod.barcode}</span>}
                                  {gdwQty > 0 && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono font-bold text-[9.5px]">
                                      <Warehouse className="w-2.5 h-2.5" />
                                      <span className={mainQty === 0 ? 'text-amber-700' : ''}>M:{mainQty}</span>
                                      <span>/ G:{gdwQty}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="text-right shrink-0 flex items-center gap-2">
                                <div>
                                  <div className="font-bold text-blue-700 font-mono">
                                    {formatCurrency(prod.sellPrice, settings.currency)}
                                  </div>
                                  <div className="text-[9.5px] text-slate-400 font-mono">
                                    Stock: <strong className={inStock ? 'text-emerald-600' : 'text-rose-600'}>{prod.stockQuantity}</strong>
                                  </div>
                                </div>
                                {inStock && (
                                  <span className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold rounded-lg shadow-2xs">
                                    + Add
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2 py-1.5 text-slate-700 cursor-pointer flex-1 sm:flex-initial"
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => setIsServiceModalOpen(true)}
                      className="px-2.5 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shadow-2xs"
                    >
                      <Wrench className="w-3.5 h-3.5 text-orange-600" />
                      <span>+ Service</span>
                    </button>

                    {/* Show / Hide Items Toggle Button */}
                    <button
                      type="button"
                      onClick={() => {
                        const isCurrentlyActive = showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())));
                        if (isCurrentlyActive) {
                          setShowItems(false);
                          setProductSearch('');
                        } else {
                          setShowItems(true);
                        }
                      }}
                      className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shadow-xs active:scale-95 ${
                        (showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim()))))
                          ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                          : 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-500/20'
                      }`}
                      title={(showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())))) ? 'Hide Item Cards' : 'Show Item Cards'}
                    >
                      {(showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())))) ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{(showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())))) ? (isBn ? 'লুকান' : 'Hide') : (isBn ? 'দেখান' : 'Show')}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                          (showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())))) ? 'bg-slate-700 text-slate-200' : 'bg-blue-700 text-white'
                        }`}
                      >
                        {filteredProducts.length}
                      </span>
                    </button>
                  </div>
                </div>

                {/* If searching, show match feedback */}
                {(productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())))) && (
                  <div className="p-2 bg-blue-50/90 border border-blue-200 rounded-xl text-xs text-blue-900 flex items-center justify-between">
                    <span className="font-semibold truncate">
                      {isBn
                        ? `"${productSearch || barcodeInput}" অনুসন্ধানে ${filteredProducts.length}টি পণ্য পাওয়া গেছে:`
                        : `Showing ${filteredProducts.length} matching products for "${productSearch || barcodeInput}":`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setProductSearch('');
                        setBarcodeInput('');
                      }}
                      className="text-[11px] text-blue-700 hover:text-blue-900 hover:underline font-bold shrink-0 ml-2 cursor-pointer"
                    >
                      {isBn ? 'মুছুন' : 'Clear'}
                    </button>
                  </div>
                )}

                {/* Catalog Grid or Hidden Default State */}
                {(showItems || productSearch.trim().length > 0 || (barcodeInput.trim().length > 0 && isNaN(Number(barcodeInput.trim())))) ? (
                  filteredProducts.length === 0 ? (
                    <div className="py-10 px-4 text-center rounded-xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center">
                      <Package className="w-8 h-8 text-slate-400 mb-2" />
                      <div className="text-xs font-bold text-slate-700">
                        {isBn ? 'কোনো পণ্য পাওয়া যায়নি' : 'No products found'}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {isBn
                          ? `"${productSearch || barcodeInput}" এর সাথে মিলে এমন কোনো পণ্য তালিকায় নেই।`
                          : `No items matched "${productSearch || barcodeInput}". Try searching by another model or barcode.`}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 max-h-[46vh] overflow-y-auto pr-1">
                      {filteredProducts.map((prod) => {
                        const inStock = prod.stockQuantity > 0;
                        const mainQty = getItemMainShowroomQty(prod);
                        const gdwQty = getItemGodownTotal(prod);
                        return (
                          <div
                            key={prod.id}
                            onClick={() => {
                              if (inStock) {
                                const added = addItemToCart(prod);
                                if (added) triggerBeep(true);
                              }
                            }}
                            className={`p-2.5 sm:p-3 rounded-xl border transition-all text-left flex flex-col justify-between ${
                              inStock
                                ? 'bg-white hover:bg-blue-50/70 border-slate-200 hover:border-blue-300 shadow-2xs hover:shadow-xs cursor-pointer group'
                                : 'bg-slate-50 border-slate-200 opacity-50 cursor-not-allowed'
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between text-[10px] text-slate-500 font-semibold mb-1 gap-1">
                                <span className="truncate">{prod.brand || prod.category}</span>
                                <span
                                  className={`px-1.5 py-0.2 rounded font-mono font-bold shrink-0 ${
                                    inStock
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {prod.stockQuantity} pcs
                                </span>
                              </div>
                              <h4 className="text-xs font-bold text-slate-900 line-clamp-2 group-hover:text-blue-700">
                                {prod.name}
                              </h4>
                              {gdwQty > 0 && (
                                <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono font-bold text-[9.5px]">
                                  <Warehouse className="w-2.5 h-2.5" />
                                  <span className={mainQty === 0 ? 'text-amber-700' : ''}>Main:{mainQty}</span>
                                  <span>•</span>
                                  <span>GDW:{gdwQty}</span>
                                </div>
                              )}
                            </div>

                            <div className="mt-2 pt-1 border-t border-slate-100 flex items-center justify-between">
                              <span className="text-xs font-extrabold text-blue-700 font-mono">
                                {formatCurrency(prod.sellPrice, settings.currency)}
                              </span>
                              <span className="text-[10px] text-blue-600 font-bold bg-blue-50 px-1.5 py-0.5 rounded">
                                + Cart
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  /* Clean Hidden Default State with Show Button */
                  <div className="py-7 px-4 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 text-center flex flex-col items-center justify-center space-y-2.5">
                    <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center shadow-xs">
                      <Package className="w-5 h-5" />
                    </div>
                    <div className="max-w-md">
                      <div className="text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5">
                        <span>
                          {isBn ? 'পণ্য তালিকা ডিফল্টভাবে লুকানো আছে' : 'Catalog Items are Hidden by Default'}
                        </span>
                        <span className="text-[10px] bg-slate-200 text-slate-700 font-mono font-bold px-1.5 py-0.2 rounded">
                          {filteredProducts.length} items
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {isBn
                          ? 'সার্চ বারে পণ্যের নাম লিখুন, বারকোড স্ক্যান করুন অথবা তালিকা দেখতে Show বাটনে চাপ দিন।'
                          : 'Items are hidden to keep checkout fast and clean. Type in search bar or click Show to view items.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowItems(true)}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs font-bold flex items-center gap-2 shadow-sm shadow-blue-600/30 cursor-pointer transition-all"
                    >
                      <Eye className="w-4 h-4" />
                      <span>
                        {isBn
                          ? `পণ্যগুলো দেখুন (${filteredProducts.length}টি আইটেম)`
                          : `Show Items (${filteredProducts.length})`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column (5 cols): Cart & Payment Details */}
            <div className="lg:col-span-5 space-y-4 flex flex-col justify-between">
              {/* Cart Container */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3 flex-1 flex flex-col">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <h3 className="font-bold text-sm text-slate-900">Cart Items</h3>
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 text-xs font-bold">
                      {cart.length}
                    </span>
                  </div>
                  {cart.length > 0 && (
                    <button
                      onClick={() => setCart([])}
                      className="text-xs text-rose-600 hover:text-rose-800 font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* Cart Items List */}
                <div className="flex-1 overflow-y-auto max-h-[30vh] space-y-2 pr-1">
                  {cart.length === 0 ? (
                    <div className="py-8 text-center text-slate-400 space-y-2">
                      <ShoppingCart className="w-8 h-8 mx-auto text-slate-300" />
                      <p className="text-xs">Cart is empty. Scan or select items from catalog.</p>
                    </div>
                  ) : (
                    cart.map((item) => {
                      const itemLoc = item.stockSourceLocation || MAIN_SHOWROOM_ID;
                      const isFromGodown = itemLoc !== MAIN_SHOWROOM_ID;
                      const locName = item.stockSourceName || getLocationLabel(itemLoc, godowns);
                      return (
                      <div
                        key={`${item.productId}::${itemLoc}`}
                        className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h5 className="font-bold text-slate-900 truncate">{item.productName}</h5>
                              {!item.isService && (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[9.5px] font-bold border ${
                                    isFromGodown
                                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  }`}
                                >
                                  <Warehouse className="w-2.5 h-2.5" />
                                  <span>{locName}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {formatCurrency(item.sellPrice, settings.currency)} each
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-extrabold text-slate-900 font-mono">
                              {formatCurrency(item.lineTotal, settings.currency)}
                            </span>
                            <button
                              onClick={() => removeFromCart(item.productId, itemLoc)}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Qty controller & Price adjust */}
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60">
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => updateQuantity(item.productId, itemLoc, -1)}
                              className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center text-slate-700 cursor-pointer"
                            >
                              <Minus className="w-2.5 h-2.5" />
                            </button>
                            <span className="w-6 text-center font-bold text-xs">{item.quantity}</span>
                            <button
                              onClick={() => updateQuantity(item.productId, itemLoc, 1)}
                              className="w-5 h-5 rounded bg-white border border-slate-300 flex items-center justify-center text-slate-700 cursor-pointer"
                            >
                              <Plus className="w-2.5 h-2.5" />
                            </button>
                          </div>

                          {/* Editable sell price */}
                          <div className="flex items-center gap-1 text-[11px]">
                            <span className="text-slate-400">Unit:</span>
                            <input
                              type="number"
                              step="0.001"
                              value={item.sellPrice}
                              onChange={(e) => updateItemPrice(item.productId, itemLoc, parseFloat(e.target.value) || 0)}
                              className="w-16 px-1.5 py-0.5 rounded border border-slate-300 font-mono text-right font-bold"
                            />
                          </div>
                        </div>

                        {/* IMEI assignment if tracked */}
                        {item.imeis && item.imeis.length > 0 && (
                          <div className="pt-1 space-y-1">
                            {item.imeis.map((imei, idx) => (
                              <div key={idx} className="flex items-center gap-1 text-[10px]">
                                <span className="text-slate-400 font-mono">IMEI #{idx + 1}:</span>
                                {item.availableImeis && item.availableImeis.length > 0 ? (
                                  <select
                                    value={imei}
                                    onChange={(e) => handleImeiChange(item.productId, itemLoc, idx, e.target.value)}
                                    className="flex-1 bg-white border border-slate-200 rounded px-1.5 py-0.5 font-mono text-[10px] text-blue-700 font-bold"
                                  >
                                    <option value={imei}>{imei}</option>
                                    {item.availableImeis
                                      .filter((im) => !item.imeis.includes(im) || im === imei)
                                      .map((im) => (
                                        <option key={im} value={im}>
                                          {im}
                                        </option>
                                      ))}
                                  </select>
                                ) : (
                                  <input
                                    type="text"
                                    value={imei}
                                    onChange={(e) => handleImeiChange(item.productId, itemLoc, idx, e.target.value)}
                                    className="flex-1 bg-white border border-slate-200 rounded px-1.5 py-0.5 font-mono text-[10px] text-blue-700 font-bold"
                                  />
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Warranty under item (Main Sale Warranty) */}
                        <div className="pt-1.5 border-t border-slate-200/70 space-y-1 bg-amber-50/50 p-1.5 rounded-lg border border-amber-200/60">
                          <div className="flex items-center gap-1.5 text-[10.5px]">
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span className="font-bold text-amber-900 shrink-0">{isBn ? 'ওয়ারেন্টি:' : 'Warranty:'}</span>
                            <input
                              type="text"
                              value={item.warranty || ''}
                              onChange={(e) => updateItemWarranty(item.productId, itemLoc, e.target.value)}
                              placeholder="Leave blank for no warranty, or enter e.g. 6 Months Warranty"
                              className="flex-1 bg-white border border-amber-300 rounded px-2 py-0.5 text-[11px] text-slate-900 font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {['1 Year Official', '6 Months Service', '3 Months', '30 Days Replacement', '7 Days Checking', 'No Warranty'].map((wPreset) => {
                              const isClear = wPreset === 'No Warranty';
                              const isActive = isClear ? !sanitizeItemWarranty(item.warranty) : item.warranty === wPreset;
                              return (
                                <button
                                  key={wPreset}
                                  type="button"
                                  onClick={() => updateItemWarranty(item.productId, itemLoc, isClear ? '' : wPreset)}
                                  className={`text-[9px] px-1.5 py-0.2 rounded border transition-colors cursor-pointer ${
                                    isActive
                                      ? 'bg-amber-600 text-white border-amber-600 font-bold'
                                      : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100/80 font-medium'
                                  }`}
                                >
                                  {wPreset}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )})
                  )}
                </div>

                {/* Customer Info Form */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5 flex items-center justify-between">
                        <span>{isBn ? 'গ্রাহকের নাম' : 'Customer Name'}</span>
                        {(paymentMode === 'due' || paymentMode === 'partial') && (
                          <span className="text-[9.5px] text-rose-600 font-bold">
                            {isBn ? '*বাকির জন্য আবশ্যক' : '*Required for Due'}
                          </span>
                        )}
                      </label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Mohammad Ali"
                        className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 focus:bg-white focus:ring-2 focus:ring-blue-500 font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5 flex items-center justify-between">
                        <span>{isBn ? 'WhatsApp / মোবাইল' : 'WhatsApp / Mobile'}</span>
                        <span className="text-[9.5px] text-emerald-600 font-medium">
                          {isBn ? 'ইনভয়েস পাঠাতে' : 'For WhatsApp'}
                        </span>
                      </label>
                      <input
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="e.g. 33123456"
                        className="w-full text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 focus:bg-white focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>

                  {/* Customer Advance Banner if available with option to use Advance or Cash */}
                  {customerAdvanceAvailable > 0 && (
                    <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-2.5 flex items-center justify-between text-xs animate-in fade-in">
                      <div>
                        <div className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                          <span>Customer Advance Available</span>
                        </div>
                        <div className="text-[11px] text-emerald-700 font-mono font-bold">
                          Balance: {formatCurrency(customerAdvanceAvailable, settings.currency)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = !useAdvancePayment;
                            setUseAdvancePayment(next);
                            if (next) {
                              const rem = Math.max(0, +(grandTotal - customerAdvanceAvailable).toFixed(3));
                              setPaidAmount(rem > 0 ? rem.toString() : '0');
                            } else {
                              setPaidAmount(grandTotal > 0 ? grandTotal.toString() : '');
                            }
                          }}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer shadow-xs ${
                            useAdvancePayment
                              ? 'bg-emerald-600 text-white border border-emerald-700 ring-2 ring-emerald-300'
                              : 'bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-100'
                          }`}
                        >
                          {useAdvancePayment ? `✓ Using BHD ${advanceToApply.toFixed(3)}` : '+ Use Advance'}
                        </button>
                        {useAdvancePayment && (
                          <button
                            type="button"
                            onClick={() => {
                              setUseAdvancePayment(false);
                              setPaidAmount(grandTotal > 0 ? grandTotal.toString() : '');
                            }}
                            className="px-2 py-1.5 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                            title="Pay with cash instead without using advance"
                          >
                            Pay Cash
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Payment Methods: Cash, Due, Card, Partial, Digital */}
                  <div className="space-y-2 bg-slate-50/80 p-2.5 rounded-2xl border border-slate-200">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-extrabold text-slate-800 uppercase tracking-wide">
                        {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                        {paymentMode === 'cash'
                          ? isBn ? '💵 নগদ' : '💵 Cash'
                          : paymentMode === 'card'
                          ? isBn ? '💳 কার্ড' : '💳 Card'
                          : paymentMode === 'due'
                          ? isBn ? '📝 সম্পূর্ণ বাকি' : '📝 Full Due'
                          : paymentMode === 'partial'
                          ? isBn ? '⚡ আংশিক জমা' : '⚡ Partial'
                          : isBn ? '📱 বেনিফিট পে' : '📱 BenefitPay'}
                      </span>
                    </div>

                    {/* Quick Mode Buttons */}
                    <div className="grid grid-cols-5 gap-1">
                      <button
                        type="button"
                        onClick={() => handleSelectPaymentMode('cash')}
                        className={`py-2 px-1 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 border ${
                          paymentMode === 'cash'
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm shadow-emerald-600/30 ring-2 ring-emerald-300'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>{isBn ? 'নগদ ক্যাশ' : 'Cash'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectPaymentMode('digital')}
                        className={`py-2 px-1 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 border ${
                          paymentMode === 'digital'
                            ? 'bg-red-600 text-white border-red-600 shadow-sm shadow-red-600/30 ring-2 ring-red-300'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        <span>BenefitPay</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectPaymentMode('card')}
                        className={`py-2 px-1 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 border ${
                          paymentMode === 'card'
                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-600/30 ring-2 ring-blue-300'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>{isBn ? 'কার্ড' : 'Card'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectPaymentMode('due')}
                        className={`py-2 px-1 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 border ${
                          paymentMode === 'due'
                            ? 'bg-rose-600 text-white border-rose-600 shadow-sm shadow-rose-600/30 ring-2 ring-rose-300'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        <span>{isBn ? 'বাকি' : 'Due'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSelectPaymentMode('partial')}
                        className={`py-2 px-1 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 border ${
                          paymentMode === 'partial'
                            ? 'bg-amber-600 text-white border-amber-600 shadow-sm shadow-amber-600/30 ring-2 ring-amber-300'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>{isBn ? 'আংশিক' : 'Partial'}</span>
                      </button>
                    </div>

                    {/* Mode Specific Inputs */}
                    {paymentMode === 'cash' && (
                      <div className="space-y-2 pt-1 border-t border-slate-200/80">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                              {isBn ? 'গ্রহণকৃত টাকা' : 'Tendered / Received'}
                            </label>
                            <input
                              type="number"
                              step="0.001"
                              value={cashTendered}
                              onChange={(e) => setCashTendered(e.target.value)}
                              placeholder={grandTotal > 0 ? grandTotal.toFixed(3) : '0.000'}
                              className="w-full text-xs font-mono font-bold bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-right text-emerald-700"
                            />
                          </div>

                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                              {isBn ? 'ফেরত টাকা' : 'Return Change'}
                            </label>
                            <div className="w-full text-xs font-mono font-extrabold bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-2.5 py-1.5 text-right">
                              {formatCurrency(changeAmount, settings.currency)}
                            </div>
                          </div>
                        </div>

                        {/* Quick Cash Tender Pills */}
                        {grandTotal > 0 && (
                          <div className="flex flex-wrap items-center gap-1 text-[10px]">
                            <span className="text-slate-400 font-medium">Quick:</span>
                            <button
                              type="button"
                              onClick={() => setCashTendered(grandTotal.toFixed(3))}
                              className="px-2 py-0.5 rounded-md bg-white border border-slate-300 hover:bg-slate-100 font-mono text-slate-700 cursor-pointer"
                            >
                              Exact ({grandTotal.toFixed(3)})
                            </button>
                            {[1, 5, 10, 20, 50].map((addVal) => (
                              <button
                                key={addVal}
                                type="button"
                                onClick={() => setCashTendered((Math.ceil(grandTotal / addVal) * addVal || addVal).toFixed(3))}
                                className="px-2 py-0.5 rounded-md bg-white border border-slate-300 hover:bg-slate-100 font-mono text-slate-700 cursor-pointer"
                              >
                                {addVal} {settings.currency}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {paymentMode === 'digital' && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-1.5 text-xs">
                        <div className="p-2 rounded-xl bg-red-50 border border-red-200 text-red-900 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Smartphone className="w-4 h-4 text-red-600" />
                            <span className="font-bold text-[11px]">{isBn ? 'বেনিফিট পে (BenefitPay QR / ফাওরি+)' : 'BenefitPay QR / Instant Transfer'}</span>
                          </div>
                          <span className="font-mono font-extrabold text-red-700">
                            {formatCurrency(grandTotal, settings.currency)}
                          </span>
                        </div>
                        <BankRoutingSelector
                          paymentMethod="BenefitPay"
                          bankAccounts={bankAccounts}
                          selectedBankId={selectedBankAccountId}
                          onSelectBankId={setSelectedBankAccountId}
                          language={language}
                          compact
                        />
                      </div>
                    )}

                    {paymentMode === 'card' && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
                          <div className="flex items-center gap-1.5">
                            <CreditCard className="w-4 h-4 text-blue-600" />
                            <select
                              value={paymentMethod === 'Bank Transfer' ? 'Bank Transfer' : 'Card'}
                              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                              className="text-[11px] font-bold bg-white border border-blue-300 rounded-lg px-2 py-1 text-blue-900 cursor-pointer"
                            >
                              <option value="Card">{isBn ? 'কার্ড / POS টার্মিনাল' : 'Card / POS Terminal'}</option>
                              <option value="Bank Transfer">{isBn ? 'ব্যাংক ট্রান্সফার (Fawri/IBAN)' : 'Bank Transfer (Fawri/IBAN)'}</option>
                            </select>
                          </div>
                          <span className="font-mono font-extrabold text-blue-700">
                            {formatCurrency(grandTotal, settings.currency)}
                          </span>
                        </div>
                        <BankRoutingSelector
                          paymentMethod={paymentMethod === 'Bank Transfer' ? 'Bank Transfer' : 'Card'}
                          bankAccounts={bankAccounts}
                          selectedBankId={selectedBankAccountId}
                          onSelectBankId={setSelectedBankAccountId}
                          language={language}
                          compact
                        />
                        {isCardPaymentMethod(paymentMethod === 'Bank Transfer' ? 'Bank Transfer' : 'Card') && (
                          <div className="p-2.5 rounded-xl bg-blue-50/80 border border-blue-200 space-y-2 text-[11px]">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <label className="font-bold text-blue-900 flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-blue-600" />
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
                                      onClick={() => setCardSettlementDate(iso)}
                                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                                        cardSettlementDate === iso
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
                              value={cardSettlementDate}
                              onChange={(e) => setCardSettlementDate(e.target.value || formatLocalDateIso(new Date()))}
                              className="w-full text-xs font-mono font-bold bg-white border border-blue-200 rounded-lg px-2.5 py-1 text-slate-800"
                            />
                            {settings.enableCardFee && Number(settings.cardFeePercent) > 0 && (() => {
                              const paidNow = Math.max(0, +(clampedPaid - (useAdvancePayment ? advanceToApply : 0)).toFixed(3));
                              const fee = computeCardFeeAmount(paidNow, settings.enableCardFee, settings.cardFeePercent);
                              const net = Math.max(0, +(paidNow - fee).toFixed(3));
                              return (
                                <div className="pt-1 border-t border-blue-200/70 space-y-0.5 text-[10.5px]">
                                  <div className="flex items-center justify-between text-rose-700 font-bold">
                                    <span>{isBn ? `কার্ড ফি (-${Number(settings.cardFeePercent)}%):` : `Card Fee (-${Number(settings.cardFeePercent)}%):`}</span>
                                    <span className="font-mono">-{formatCurrency(fee, settings.currency)}</span>
                                  </div>
                                  <div className="flex items-center justify-between text-blue-900 font-extrabold">
                                    <span>{isBn ? 'নেট সেলস / ব্যাংক জমা:' : 'Net Sale / Bank Deposit:'}</span>
                                    <span className="font-mono">{formatCurrency(net, settings.currency)}</span>
                                  </div>
                                  <div className="text-[9.5px] text-slate-500">
                                    {isBn
                                      ? 'কাস্টমার বিলে আজকের তারিখ ও পূর্ণ টাকা থাকবে; মেইন কস্ট ও লাভ অপরিবর্তিত থাকবে।'
                                      : 'Customer bill keeps today’s date & full total; Cost & Profit stay unchanged.'}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}

                    {paymentMode === 'due' && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-1.5">
                        <div className="p-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1">
                          <div className="flex items-center gap-1.5 font-bold text-xs text-rose-800">
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span>{isBn ? 'সম্পূর্ণ বাকি বিক্রয়' : 'Full Due Sale'}</span>
                          </div>
                          <p className="text-[10.5px] text-rose-700 leading-snug">
                            {isBn ? (
                              <>এই বিক্রয়ের <strong>{formatCurrency(grandTotal, settings.currency)}</strong> সরাসরি <strong>বাকির খাতায়</strong> কাস্টমারের নামে রেকর্ড হবে।</>
                            ) : (
                              <>This sale total of <strong>{formatCurrency(grandTotal, settings.currency)}</strong> will be recorded into <strong>Customer Due Book</strong>.</>
                            )}
                          </p>
                        </div>
                      </div>
                    )}

                    {paymentMode === 'partial' && (
                      <div className="pt-1 border-t border-slate-200/80 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                              {isBn ? 'জমা টাকা' : 'Paid Amount'}
                            </label>
                            <input
                              type="number"
                              step="0.001"
                              value={paidAmount}
                              onChange={(e) => setPaidAmount(e.target.value)}
                              placeholder="0.000"
                              className="w-full text-xs font-mono font-bold bg-white border border-amber-300 rounded-xl px-2.5 py-1.5 text-right text-amber-700"
                            />
                          </div>

                          <div>
                            <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                              {isBn ? 'পেমেন্ট মাধ্যম' : 'Paid Via'}
                            </label>
                            <select
                              value={paymentMethod}
                              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                              className="w-full text-xs font-semibold bg-white border border-slate-300 rounded-xl px-2 py-1.5"
                            >
                              <option value="Cash">{isBn ? 'নগদ ক্যাশ' : 'Cash'}</option>
                              <option value="BenefitPay">{isBn ? 'বেনিফিট পে (BenefitPay)' : 'BenefitPay'}</option>
                              <option value="Card">{isBn ? 'কার্ড (ডেবিট/ক্রেডিট)' : 'Card (Debit / Credit)'}</option>
                              <option value="Bank Transfer">{isBn ? 'ব্যাংক ট্রান্সফার (Fawri / IBAN)' : 'Bank Transfer (Fawri / IBAN)'}</option>
                              <option value="Online">{isBn ? 'অনলাইন পেমেন্ট' : 'Online Payment'}</option>
                            </select>
                          </div>
                        </div>

                        {/* Quick Partial Percentage Buttons */}
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="text-slate-500 font-medium">Quick Split:</span>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => setPaidAmount((+(grandTotal * 0.25).toFixed(3)).toString())}
                              className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100 font-mono text-[10px]"
                            >
                              25%
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaidAmount((+(grandTotal * 0.5).toFixed(3)).toString())}
                              className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100 font-mono text-[10px] font-bold text-blue-700"
                            >
                              50%
                            </button>
                            <button
                              type="button"
                              onClick={() => setPaidAmount((+(grandTotal * 0.75).toFixed(3)).toString())}
                              className="px-2 py-0.5 rounded bg-white border border-slate-300 hover:bg-slate-100 font-mono text-[10px]"
                            >
                              75%
                            </button>
                          </div>
                        </div>

                        {dueAmount > 0 && (
                          <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-center justify-between">
                            <span>{isBn ? 'বাকির খাতায় যুক্ত হবে:' : 'Due Remaining (Booked to Due):'}</span>
                            <span className="font-mono font-extrabold text-rose-700">
                              {formatCurrency(dueAmount, settings.currency)}
                            </span>
                          </div>
                        )}

                        {isBankLinkedPaymentMethod(paymentMethod) && (
                          <BankRoutingSelector
                            paymentMethod={paymentMethod}
                            bankAccounts={bankAccounts}
                            selectedBankId={selectedBankAccountId}
                            onSelectBankId={setSelectedBankAccountId}
                            language={language}
                            compact
                          />
                        )}
                        {isCardPaymentMethod(paymentMethod) && (
                          <div className="p-2 rounded-xl bg-blue-50/80 border border-blue-200 space-y-1.5 text-[10.5px]">
                            <div className="flex items-center justify-between gap-1.5 flex-wrap">
                              <label className="font-bold text-blue-900 flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-blue-600" />
                                <span>{isBn ? 'কার্ড জমার তারিখ:' : 'Card Deposit Date:'}</span>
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
                                      onClick={() => setCardSettlementDate(iso)}
                                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border cursor-pointer ${
                                        cardSettlementDate === iso
                                          ? 'bg-blue-600 text-white border-blue-600'
                                          : 'bg-white text-slate-700 border-slate-200'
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
                              value={cardSettlementDate}
                              onChange={(e) => setCardSettlementDate(e.target.value || formatLocalDateIso(new Date()))}
                              className="w-full text-[11px] font-mono font-bold bg-white border border-blue-200 rounded-lg px-2 py-1 text-slate-800"
                            />
                            {settings.enableCardFee && Number(settings.cardFeePercent) > 0 && (() => {
                              const paidNow = Math.max(0, +(clampedPaid - (useAdvancePayment ? advanceToApply : 0)).toFixed(3));
                              const fee = computeCardFeeAmount(paidNow, settings.enableCardFee, settings.cardFeePercent);
                              const net = Math.max(0, +(paidNow - fee).toFixed(3));
                              return (
                                <div className="pt-1 border-t border-blue-200/70 flex items-center justify-between font-mono">
                                  <span className="text-rose-700 font-bold">
                                    Fee (-{Number(settings.cardFeePercent)}%): -{formatCurrency(fee, settings.currency)}
                                  </span>
                                  <span className="text-blue-900 font-extrabold">
                                    Net: {formatCurrency(net, settings.currency)}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Discount & Order Note Row */}
                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/80">
                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                          {isBn ? `ছাড় / ডিসকাউন্ট (${settings.currency})` : `Discount (${settings.currency})`}
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          value={discountAmount || ''}
                          onChange={(e) => setDiscountAmount(parseFloat(e.target.value) || 0)}
                          placeholder="0.000"
                          className="w-full text-xs font-mono bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-right font-bold text-rose-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                          {isBn ? 'অর্ডার নোট (ঐচ্ছিক)' : 'Note / Memo (Optional)'}
                        </label>
                        <input
                          type="text"
                          value={orderNotes}
                          onChange={(e) => setOrderNotes(e.target.value)}
                          placeholder={isBn ? 'বিশেষ শর্ত বা নোট...' : 'Special terms, bill note...'}
                          className="w-full text-xs bg-white border border-slate-300 rounded-xl px-2.5 py-1.5"
                        />
                      </div>
                    </div>

                    {fieldAgents.length > 0 && (
                      <div className="pt-1 border-t border-slate-200/80">
                        <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                          {isBn ? 'ফিল্ড সেলস এজেন্ট / স্টাফ (ঐচ্ছিক)' : 'Field Sale Agent / Staff (Optional)'}
                        </label>
                        <select
                          value={selectedAgentId}
                          onChange={(e) => setSelectedAgentId(e.target.value)}
                          className="w-full text-xs font-semibold bg-white border border-slate-300 rounded-xl px-2.5 py-1.5"
                        >
                          <option value="">{isBn ? 'সরাসরি দোকান (কোনো এজেন্ট নয়)' : 'Direct Shop Sale (No Agent)'}</option>
                          {fieldAgents
                            .filter((a) => a.status === 'active' || a.id === selectedAgentId)
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}{a.areaOrRoute ? ` (${a.areaOrRoute})` : ''}
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Totals Summary */}
                  <div className="p-3 rounded-2xl bg-gradient-to-br from-slate-900 to-blue-950 text-white space-y-1.5 text-xs shadow-md">
                    <div className="flex justify-between text-slate-300">
                      <span>{isBn ? 'মোট মূল্য:' : 'Subtotal:'}</span>
                      <span className="font-mono">{formatCurrency(subtotal, settings.currency)}</span>
                    </div>
                    {discountAmount > 0 && (
                      <div className="flex justify-between text-rose-300">
                        <span>{isBn ? 'ছাড়:' : 'Discount:'}</span>
                        <span className="font-mono">-{formatCurrency(discountAmount, settings.currency)}</span>
                      </div>
                    )}
                    {isVatEnabled && computedVat > 0 && (
                      <div className="flex justify-between text-emerald-300">
                        <span>
                          {isBn
                            ? `ভ্যাট (${vatRate}% ${isVatExclusive ? 'অতিরিক্ত' : 'অন্তর্ভুক্ত'}):`
                            : `VAT (${vatRate}% ${isVatExclusive ? 'Excl.' : 'Incl.'}):`}
                        </span>
                        <span className="font-mono">
                          {isVatExclusive ? '+' : ''}
                          {formatCurrency(computedVat, settings.currency)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-black pt-1 border-t border-slate-800 text-white">
                      <span>{isBn ? 'সর্বমোট প্রদেয়:' : 'Total Net Payable:'}</span>
                      <span className="font-mono text-emerald-400">
                        {formatCurrency(grandTotal, settings.currency)}
                      </span>
                    </div>

                    <div className="flex justify-between text-[11px] text-slate-300 pt-0.5">
                      <span>{isBn ? 'জমা টাকা:' : 'Paid Amount:'}</span>
                      <span className="font-mono font-bold text-white">
                        {formatCurrency(effectivePaid, settings.currency)}
                      </span>
                    </div>

                    {dueAmount > 0 && (
                      <div className="flex justify-between text-rose-300 pt-0.5 text-xs font-extrabold border-t border-rose-900/50">
                        <span>{isBn ? 'বাকি থাকবে:' : 'Due Remaining:'}</span>
                        <span className="font-mono text-rose-400">
                          {formatCurrency(dueAmount, settings.currency)}
                        </span>
                      </div>
                    )}

                    {changeAmount > 0 && (
                      <div className="flex justify-between text-emerald-300 pt-0.5 text-xs font-bold">
                        <span>{isBn ? 'ফেরত দিতে হবে:' : 'Change to Return:'}</span>
                        <span className="font-mono text-emerald-400">
                          {formatCurrency(changeAmount, settings.currency)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Checkout Buttons: WhatsApp Instant & Regular Checkout */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={cart.length === 0}
                      onClick={() => void handleCheckoutWithWhatsApp()}
                      className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.99] disabled:opacity-50 text-white font-black text-sm shadow-lg shadow-emerald-600/30 transition-all cursor-pointer flex items-center justify-center gap-2"
                      title={isBn ? 'ইনভয়েস ছবি ক্লিপবোর্ডে কপি করে তৎক্ষণাৎ WhatsApp ওপেন হবে' : 'Copies invoice photo to clipboard & opens WhatsApp immediately'}
                    >
                      <MessageSquare className="w-5 h-5 text-white" />
                      <span>{isBn ? 'বিক্রয় সম্পন্ন ও WhatsApp এ পাঠান' : 'Complete Sale & Send WhatsApp'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={cart.length === 0}
                      onClick={() => handleCheckout(undefined, true)}
                      className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50 shadow-md shadow-blue-600/25"
                      title={isBn ? 'সাইলেন্ট থার্মাল প্রিন্ট + ব্যাকগ্রাউন্ড WhatsApp [Ctrl+P]' : 'Silent Thermal Print + Auto Background WhatsApp [Ctrl+P]'}
                    >
                      <Printer className="w-4 h-4 text-white" />
                      <span>{isBn ? 'সেভ ও প্রিন্ট + WhatsApp [Ctrl+P]' : 'Save & Print + WhatsApp [Ctrl+P]'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={cart.length === 0}
                      onClick={() => handleCheckout()}
                      className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                      <span>{isBn ? 'বিক্রয় সম্পন্ন করুন (ইনভয়েস ভিউ / প্রিন্ট)' : 'Complete Sale & View / Print'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Service Modal */}
      {isServiceModalOpen && (
        <div className="fixed inset-0 z-60 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h4 className="font-bold text-sm text-slate-900">Add Service / Repair Charge</h4>
              <button
                onClick={() => setIsServiceModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddServiceToCart} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Service Name</label>
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  placeholder="e.g. Display Replacement"
                  className="w-full text-xs border border-slate-300 rounded-xl p-2.5"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Service Charge ({settings.currency})
                </label>
                <input
                  type="number"
                  step="0.001"
                  value={servicePrice}
                  onChange={(e) => setServicePrice(e.target.value)}
                  placeholder="e.g. 15.000"
                  className="w-full text-xs font-mono border border-slate-300 rounded-xl p-2.5 font-bold"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsServiceModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold shadow-md cursor-pointer"
                >
                  Add to Cart
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Godown Fulfillment Prompt Modal */}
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
                  : 'Select a Godown below to sell directly OR transfer stock from Godown into Main Showroom and add to cart:'}
              </p>

              {getItemStockBreakdown(godownPrompt.product, godowns, false)
                .filter((loc) => loc.locationId !== MAIN_SHOWROOM_ID && loc.quantity > 0)
                .map((loc) => {
                  const inCart = cart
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
                            const ok = addItemToCart(prod, imeiForLoc, loc.locationId);
                            if (ok) {
                              triggerBeep(true);
                              showNotification(
                                'success',
                                `Added from ${loc.locationName}: ${prod.name}`,
                                `${formatCurrency(prod.sellPrice, settings.currency)}`
                              );
                            }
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
                                    const ok = addItemToCart(updated, undefined, MAIN_SHOWROOM_ID);
                                    if (ok) {
                                      triggerBeep(true);
                                      showNotification(
                                        'success',
                                        `Transferred ${pullQty} pcs to Main & Added`,
                                        updated.name
                                      );
                                    }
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

      {/* Live Mobile Camera Barcode & IMEI Scanner Modal */}
      <CameraBarcodeScannerModal
        isOpen={isCameraScannerOpen}
        onClose={() => setIsCameraScannerOpen(false)}
        onScanSuccess={handleCameraScanSuccess}
        language={language}
        title={
          cameraScanTarget === 'catalog_search'
            ? (isBn ? 'ক্যাটালগ খুঁজতে ক্যামেরা স্ক্যান' : 'Camera Scan to Search Catalog')
            : (isBn ? 'মোবাইল ক্যামেরা বারকোড ও IMEI স্ক্যানার' : 'POS Camera Barcode & IMEI Scanner')
        }
        subtitle={
          cameraScanTarget === 'catalog_search'
            ? (isBn ? 'পণ্যের বারকোড বা ১৫-ডিজিটের IMEI স্ক্যান করে খুঁজুন' : 'Align barcode or 15-digit IMEI to search product catalog')
            : (isBn ? 'পণ্যের বারকোড বা ১৫-ডিজিটের IMEI ক্যামেরার সামনে ধরুন' : 'Point at product box barcode or 15-digit IMEI to auto-add to cart')
        }
        autoCloseOnSuccess={cameraScanTarget === 'catalog_search'}
      />

      <BenefitPayConfirmModal
        isOpen={Boolean(benefitPayConfirm)}
        amount={benefitPayConfirm?.amount || 0}
        currency={settings.currency || 'BHD'}
        bankAccounts={bankAccounts}
        initialBankId={benefitPayConfirm?.initialBankId}
        contextLabel={isBn ? 'বিক্রয় BenefitPay ব্যাংক জমা' : 'New Sale BenefitPay Deposit'}
        language={language}
        onCancel={() => setBenefitPayConfirm(null)}
        onConfirm={(chosenBankId) => {
          const pending = benefitPayConfirm;
          setBenefitPayConfirm(null);
          setSelectedBankAccountId(chosenBankId);
          if (!pending) return;
          if (pending.mode === 'whatsapp') {
            void handleCheckoutWithWhatsApp(chosenBankId);
          } else if (pending.mode === 'print') {
            handleCheckout(chosenBankId, true);
          } else {
            handleCheckout(chosenBankId);
          }
        }}
      />
    </div>
  );
};
