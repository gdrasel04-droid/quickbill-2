import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Package,
  PlusCircle,
  Search,
  Tag,
  Barcode,
  Edit2,
  Trash2,
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  RefreshCw,
  X,
  Sparkles,
  Printer,
  Camera,
  History,
  Lock,
  MoreVertical,
  Warehouse,
  ArrowLeftRight,
  FileSpreadsheet,
} from 'lucide-react';
import { Godown, InventoryItem, InventoryAdjustmentLog, ShopSettings } from '../types';
import { formatCurrency, formatDate, sanitizeItemWarranty } from '../utils/helpers';
import {
  findDuplicateInventoryProduct,
  generateCollisionFreeId,
  generateUniqueBarcodeCode,
  getShopFirstNameCodePrefix,
  validateCandidateImeis,
} from '../utils/dedupe';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  applyLocationStockAddition,
  getItemGodownTotal,
  getItemLocationImeis,
  getItemLocationQty,
  getItemMainShowroomQty,
  getItemStockBreakdown,
  getLocationLabel,
  normalizeItemLocationData,
} from '../utils/godowns';
import { BarcodeView } from './BarcodeView';
import { BarcodeStickerModal, BarcodeStickerItem } from './BarcodeStickerModal';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';
import { InventoryImportModal } from './InventoryImportModal';
import { rsAlert, rsConfirm } from './RSDialog';

interface InventoryProps {
  inventory: InventoryItem[];
  godowns?: Godown[];
  settings: ShopSettings;
  onSaveItem: (item: InventoryItem) => void;
  onBulkImportItems?: (items: InventoryItem[]) => Promise<void> | void;
  onDeleteItem: (id: string) => void;
  onRestock: (
    id: string,
    additionalQty: number,
    newImeis: string[],
    locationSplit?: {
      locationMode: 'main' | 'godown' | 'split';
      godownId?: string;
      godownQty?: number;
    }
  ) => void;
  onExecuteStockTransfer?: (params: {
    productId: string;
    fromLocationId: string;
    toLocationId: string;
    quantity: number;
    imeis?: string[];
    notes?: string;
  }) => Promise<boolean> | boolean;
  onOpenGodownsTab?: () => void;
  initialAddModalOpen?: boolean;
  onCloseAddModal?: () => void;
  onOpenImeiLookup: (imei?: string) => void;
  onOpenBarcodeGenerator?: () => void;
  onOpenItemHistory?: (item?: InventoryItem) => void;
  canDeleteRecords?: boolean;
  canEditPrices?: boolean;
  canViewProfitCost?: boolean;
}

export const Inventory: React.FC<InventoryProps> = ({
  inventory,
  godowns = [],
  settings,
  onSaveItem,
  onBulkImportItems,
  onDeleteItem,
  onRestock,
  onExecuteStockTransfer,
  onOpenGodownsTab,
  initialAddModalOpen = false,
  onCloseAddModal,
  onOpenImeiLookup,
  onOpenBarcodeGenerator,
  onOpenItemHistory,
  canDeleteRecords = true,
  canEditPrices = true,
  canViewProfitCost = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [stockFilter, setStockFilter] = useState<'all' | 'in-stock' | 'low-stock' | 'out-of-stock'>('all');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(initialAddModalOpen);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [viewingImeiItem, setViewingImeiItem] = useState<InventoryItem | null>(null);
  const [restockingItem, setRestockingItem] = useState<InventoryItem | null>(null);
  const [openActionMenu, setOpenActionMenu] = useState<{
    item: InventoryItem;
    top: number;
    right: number;
  } | null>(null);

  useEffect(() => {
    if (!openActionMenu) return;

    const handlePointerDownOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-inventory-3dot-menu]') ||
        target.closest('[data-inventory-3dot-trigger]')
      ) {
        return;
      }
      setOpenActionMenu(null);
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenActionMenu(null);
    };

    const handleScrollClose = () => {
      setOpenActionMenu(null);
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
  }, [openActionMenu]);

  const handleToggleActionMenu = (
    e: React.MouseEvent<HTMLButtonElement>,
    item: InventoryItem
  ) => {
    e.stopPropagation();
    if (openActionMenu && openActionMenu.item.id === item.id) {
      setOpenActionMenu(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const visibleItemCount = (canEditPrices ? 3 : 0) + (canDeleteRecords ? 1 : 0);
    const estimatedHeight = visibleItemCount * 38 + 42;
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12
        ? Math.max(8, rect.top - estimatedHeight - 6)
        : Math.min(window.innerHeight - estimatedHeight - 8, rect.bottom + 6);
    const right = Math.max(10, window.innerWidth - rect.right);
    setOpenActionMenu({ item, top, right });
  };

  useEffect(() => {
    if (initialAddModalOpen) {
      handleOpenAdd();
    }
  }, [initialAddModalOpen]);

  // Sticker Print Modal State
  const [stickerModal, setStickerModal] = useState<{
    isOpen: boolean;
    items: BarcodeStickerItem[];
    title?: string;
    defaultCopies?: number;
  }>({
    isOpen: false,
    items: [],
    defaultCopies: 1,
  });

  // Camera Barcode/IMEI Scanner target
  const [cameraScanTarget, setCameraScanTarget] = useState<'inventory_search' | 'add_imei' | 'restock_imei' | null>(null);

  const handleCameraScanDetected = (scannedCode: string) => {
    const code = scannedCode.trim();
    if (!code) return;

    if (cameraScanTarget === 'inventory_search') {
      setSearchQuery(code);
      setCameraScanTarget(null);
    } else if (cameraScanTarget === 'add_imei') {
      setFormData((prev) => {
        const existing = prev.imeiText.trim();
        const updated = existing ? `${existing}\n${code}` : code;
        const count = parseImeis(updated).length;
        return {
          ...prev,
          imeiText: updated,
          stockQuantity: Math.max(prev.stockQuantity, count),
        };
      });
      setCameraScanTarget(null);
    } else if (cameraScanTarget === 'restock_imei') {
      setRestockImeiText((prev) => {
        const existing = prev.trim();
        return existing ? `${existing}\n${code}` : code;
      });
      setCameraScanTarget(null);
    }
  };

  // Form state for Add/Edit
  const [formData, setFormData] = useState<{
    id?: string;
    name: string;
    category: InventoryItem['category'];
    brand: string;
    buyPrice: number;
    sellPrice: number;
    stockQuantity: number;
    description: string;
    barcode?: string;
    imeiText: string;
  }>({
    name: '',
    category: 'Other',
    brand: '',
    buyPrice: 0,
    sellPrice: 0,
    stockQuantity: 1,
    description: '',
    barcode: '',
    imeiText: '',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const isSubmittingRef = useRef(false);

  const activeGodowns = useMemo(() => godowns.filter((g) => g.status === 'active'), [godowns]);
  const [addLocationMode, setAddLocationMode] = useState<'main' | 'godown' | 'split'>('main');
  const [addGodownId, setAddGodownId] = useState<string>('');
  const [addGodownQty, setAddGodownQty] = useState<number>(0);

  // Quick Stock Transfer Modal State (from 3-dot menu)
  const [transferItem, setTransferItem] = useState<InventoryItem | null>(null);
  const [qFromLoc, setQFromLoc] = useState<string>(MAIN_SHOWROOM_ID);
  const [qToLoc, setQToLoc] = useState<string>('');
  const [qQty, setQQty] = useState<number>(1);
  const [qSelectedImeis, setQSelectedImeis] = useState<string[]>([]);
  const [qNotes, setQNotes] = useState<string>('');
  const [qTransferring, setQTransferring] = useState<boolean>(false);

  // Autocomplete suggestions state & refs for Add/Edit Form
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);
  const [showBrandSuggestions, setShowBrandSuggestions] = useState(false);
  const nameInputContainerRef = useRef<HTMLDivElement>(null);
  const brandInputContainerRef = useRef<HTMLDivElement>(null);

  // Close suggestion dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        nameInputContainerRef.current &&
        !nameInputContainerRef.current.contains(event.target as Node)
      ) {
        setShowNameSuggestions(false);
      }
      if (
        brandInputContainerRef.current &&
        !brandInputContainerRef.current.contains(event.target as Node)
      ) {
        setShowBrandSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Extract unique products from inventory / database with past pricing and specs for fast auto-fill
  const productSuggestions = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        brand: string;
        category: InventoryItem['category'];
        buyPrice: number;
        sellPrice: number;
        description: string;
        count: number;
      }
    >();

    inventory.forEach((item) => {
      const trimmedName = item.name?.trim();
      if (!trimmedName) return;
      const key = trimmedName.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name: trimmedName,
          brand: item.brand?.trim() || '',
          category: item.category,
          buyPrice: item.buyPrice || 0,
          sellPrice: item.sellPrice || 0,
          description: item.description || '',
          count: 1,
        });
      } else {
        const existing = map.get(key)!;
        existing.count += 1;
        if (!existing.brand && item.brand) existing.brand = item.brand.trim();
        if (item.buyPrice > 0) existing.buyPrice = item.buyPrice;
        if (item.sellPrice > 0) existing.sellPrice = item.sellPrice;
        if (item.description) existing.description = item.description;
      }
    });

    return Array.from(map.values());
  }, [inventory]);

  // Filtered product suggestions based on user search keyword / prefix
  const filteredProductSuggestions = useMemo(() => {
    const query = formData.name.trim().toLowerCase();
    if (!query) return [];
    return productSuggestions
      .filter((p) => p.name.toLowerCase().includes(query))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(query);
        const bStarts = b.name.toLowerCase().startsWith(query);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        return b.count - a.count;
      })
      .slice(0, 10);
  }, [productSuggestions, formData.name]);

  // Extract unique brands from inventory and combine with standard phone/accessory brands
  const brandSuggestions = useMemo(() => {
    const map = new Map<string, { brand: string; count: number }>();

    inventory.forEach((item) => {
      const b = item.brand?.trim();
      if (!b) return;
      const key = b.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { brand: b, count: 1 });
      } else {
        map.get(key)!.count += 1;
      }
    });

    // Standard phone & tech accessory brands for instant suggestions
    const standardBrands = [
      'Apple',
      'Samsung',
      'Xiaomi',
      'Realme',
      'Vivo',
      'Oppo',
      'OnePlus',
      'Infinix',
      'Tecno',
      'Huawei',
      'Honor',
      'Google',
      'Nokia',
      'Motorola',
      'Sony',
      'Anker',
      'JBL',
      'Remax',
      'Baseus',
      'Oraimo',
      'Hoco',
      'LDNIO',
      'Joyroom',
    ];

    standardBrands.forEach((b) => {
      const key = b.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { brand: b, count: 0 });
      }
    });

    return Array.from(map.values());
  }, [inventory]);

  // Filtered brand suggestions
  const filteredBrandSuggestions = useMemo(() => {
    const query = formData.brand.trim().toLowerCase();
    if (!query) {
      return brandSuggestions
        .slice()
        .sort((a, b) => b.count - a.count)
        .slice(0, 10);
    }
    return brandSuggestions
      .filter((b) => b.brand.toLowerCase().includes(query))
      .sort((a, b) => {
        const aStarts = a.brand.toLowerCase().startsWith(query);
        const bStarts = b.brand.toLowerCase().startsWith(query);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        return b.count - a.count;
      })
      .slice(0, 10);
  }, [brandSuggestions, formData.brand]);

  // Auto-fill form from selected product suggestion
  const handleSelectProductSuggestion = (prod: {
    name: string;
    brand: string;
    category: InventoryItem['category'];
    buyPrice: number;
    sellPrice: number;
    description: string;
  }) => {
    setFormData((prev) => ({
      ...prev,
      name: prod.name,
      brand: prod.brand || prev.brand,
      category: prod.category || prev.category,
      buyPrice: prod.buyPrice > 0 ? prod.buyPrice : prev.buyPrice,
      sellPrice: prod.sellPrice > 0 ? prod.sellPrice : prev.sellPrice,
      description: prev.description,
    }));
    setShowNameSuggestions(false);
    setFormErrors((prev) => {
      const updated = { ...prev };
      delete updated.name;
      if (prod.buyPrice > 0) delete updated.buyPrice;
      if (prod.sellPrice > 0) delete updated.sellPrice;
      return updated;
    });
  };

  // Select brand from suggestions
  const handleSelectBrandSuggestion = (brandName: string) => {
    setFormData((prev) => ({
      ...prev,
      brand: brandName,
    }));
    setShowBrandSuggestions(false);
  };

  // Restock form state
  const [restockQty, setRestockQty] = useState<number>(1);
  const [restockImeiText, setRestockImeiText] = useState<string>('');
  const [restockError, setRestockError] = useState<string>('');
  const [restockLocationMode, setRestockLocationMode] = useState<'main' | 'godown' | 'split'>('main');
  const [restockGodownId, setRestockGodownId] = useState<string>('');
  const [restockGodownQty, setRestockGodownQty] = useState<number>(0);

  useEffect(() => {
    setRestockError('');
    setRestockLocationMode('main');
    setRestockGodownId(activeGodowns[0]?.id || godowns[0]?.id || '');
    setRestockGodownQty(0);
  }, [restockingItem?.id, activeGodowns, godowns]);

  const categories = [
    'All',
    'Smartphones',
    'Feature Phones',
    'Tablets',
    'Accessories',
    'Audio & Wearables',
    'Repairs & Parts',
    'Other',
  ];

  // Open add modal
  const handleOpenAdd = () => {
    setEditingItem(null);
    const autoBarcode = generateUniqueBarcodeCode(inventory, undefined, settings?.shopName);
    setFormData({
      name: '',
      category: 'Other',
      brand: '',
      buyPrice: 0,
      sellPrice: 0,
      stockQuantity: 1,
      description: '',
      barcode: autoBarcode,
      imeiText: '',
    });
    setFormErrors({});
    setAddLocationMode('main');
    setAddGodownId(activeGodowns[0]?.id || godowns[0]?.id || '');
    setAddGodownQty(0);
    setShowNameSuggestions(false);
    setShowBrandSuggestions(false);
    setIsAddModalOpen(true);
  };

  // Open edit modal
  const handleOpenEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setFormData({
      id: item.id,
      name: item.name,
      category: item.category,
      brand: item.brand,
      buyPrice: item.buyPrice,
      sellPrice: item.sellPrice,
      stockQuantity: item.stockQuantity,
      description: sanitizeItemWarranty(item.description),
      barcode: item.barcode || generateUniqueBarcodeCode(inventory, undefined, settings?.shopName),
      imeiText: (item.imeiList || []).join('\n'),
    });
    setFormErrors({});
    setAddLocationMode('main');
    setShowNameSuggestions(false);
    setShowBrandSuggestions(false);
    setIsAddModalOpen(true);
  };

  const handleOpenQuickTransfer = (item: InventoryItem) => {
    const mainQ = getItemMainShowroomQty(item);
    const breakdown = getItemStockBreakdown(item, godowns, false);
    const defaultFrom =
      mainQ > 0
        ? MAIN_SHOWROOM_ID
        : breakdown.find((b) => b.quantity > 0)?.locationId || MAIN_SHOWROOM_ID;
    const candidateDest =
      defaultFrom === MAIN_SHOWROOM_ID
        ? activeGodowns[0]?.id || godowns[0]?.id || ''
        : MAIN_SHOWROOM_ID;
    setTransferItem(item);
    setQFromLoc(defaultFrom);
    setQToLoc(candidateDest);
    setQQty(1);
    setQSelectedImeis([]);
    setQNotes('');
  };

  const handleQuickTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferItem || !onExecuteStockTransfer || qTransferring) return;
    if (!qToLoc || qFromLoc === qToLoc) {
      await rsAlert('Please choose a different source and destination location.', 'Invalid Location');
      return;
    }
    const maxAvail = getItemLocationQty(transferItem, qFromLoc);
    if (qQty <= 0 || qQty > maxAvail) {
      await rsAlert(`Available quantity at source is ${maxAvail} pcs.`, 'Insufficient Source Stock');
      return;
    }
    setQTransferring(true);
    try {
      const ok = await onExecuteStockTransfer({
        productId: transferItem.id,
        fromLocationId: qFromLoc,
        toLocationId: qToLoc,
        quantity: qQty,
        imeis: qSelectedImeis.length > 0 ? qSelectedImeis : undefined,
        notes: qNotes.trim() || undefined,
      });
      if (ok) {
        setTransferItem(null);
      }
    } finally {
      setQTransferring(false);
    }
  };

  // Print Barcode Stickers from Add/Edit Modal
  const handlePrintFormStickers = () => {
    const imeis = parseImeis(formData.imeiText);
    const availableStock = Math.max(1, Number(formData.stockQuantity) || 1);
    const shopCodePrefix = getShopFirstNameCodePrefix(settings?.shopName);
    const codes =
      imeis.length > 0
        ? imeis
        : [formData.barcode || `${shopCodePrefix}-${Math.floor(100000 + Math.random() * 900000)}`];

    const initialCopies = imeis.length > 0 ? 1 : availableStock;

    const items: BarcodeStickerItem[] = codes.map((code) => ({
      code,
      productName: formData.name.trim() || 'New Mobile Item',
      brand: formData.brand.trim() || undefined,
      sellPrice: Number(formData.sellPrice) || 0,
      warranty: sanitizeItemWarranty(formData.description) || undefined,
      labelType:
        code.startsWith('35') || code.startsWith('86') || /^\d{15}$/.test(code) ? 'IMEI' : 'S/N',
    }));

    setStickerModal({
      isOpen: true,
      items,
      defaultCopies: initialCopies,
      title: `Adhesive Stickers: ${formData.name.trim() || 'Stock Item'} (${availableStock} pcs in Stock)`,
    });
  };

  // Print Barcode Stickers for existing inventory item (defaults copies to available stock pcs)
  const handlePrintItemStickers = (item: InventoryItem, specificImei?: string) => {
    const availableStock = Math.max(1, Number(item.stockQuantity) || 1);
    let codes: string[] = [];
    let initialCopies = 1;

    if (specificImei) {
      codes = [specificImei];
      initialCopies = 1;
    } else if (item.imeiList && item.imeiList.length > 0) {
      codes = item.imeiList;
      initialCopies = item.imeiList.length >= availableStock ? 1 : availableStock;
    } else {
      codes = [item.barcode || item.id];
      // When item has a barcode or ID and 3 pcs stock, auto-populate 3 barcode copies!
      initialCopies = availableStock;
    }

    const items: BarcodeStickerItem[] = codes.map((code) => ({
      code,
      productName: item.name,
      brand: item.brand,
      sellPrice: Number(item.sellPrice) || 0,
      warranty: sanitizeItemWarranty(item.description) || undefined,
      labelType:
        code.startsWith('35') || code.startsWith('86') || /^\d{15}$/.test(code) ? 'IMEI' : 'S/N',
    }));

    setStickerModal({
      isOpen: true,
      items,
      defaultCopies: initialCopies,
      title: `Box Stickers: ${item.name} (${availableStock} pcs in Stock)`,
    });
  };

  // Helper to parse IMEIs from textarea
  const parseImeis = (text: string): string[] => {
    return text
      .split(/[\n,;\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  };

  // Quick generator for sample IMEIs (guaranteed non-duplicate across current & existing inventory)
  const handleGenerateSampleImeis = () => {
    const qty = Number(formData.stockQuantity) || 1;
    const currentImeis = parseImeis(formData.imeiText);
    const usedSet = new Set<string>(currentImeis.map((i) => i.toLowerCase()));
    inventory.forEach((item) => {
      (item.imeiList || []).forEach((im) => usedSet.add(im.toLowerCase()));
      (item.soldImeiList || []).forEach((s) => usedSet.add(s.imei.toLowerCase()));
    });
    const needed = Math.max(0, qty - currentImeis.length);
    const newGenerated: string[] = [];

    const prefix =
      formData.category === 'Smartphones'
        ? '35'
        : formData.category === 'Feature Phones'
        ? '86'
        : 'SN';

    for (let i = 0; i < needed; i++) {
      let candidate = '';
      const shopCodePrefix = getShopFirstNameCodePrefix(settings?.shopName);
      for (let attempt = 0; attempt < 200; attempt++) {
        if (prefix === 'SN') {
          const rand = Math.floor(100000 + Math.random() * 900000);
          candidate = `SN-${shopCodePrefix}-${rand}`;
        } else {
          let num = prefix;
          while (num.length < 15) {
            num += Math.floor(Math.random() * 10).toString();
          }
          candidate = num;
        }
        if (!usedSet.has(candidate.toLowerCase())) {
          usedSet.add(candidate.toLowerCase());
          break;
        }
      }
      if (candidate) newGenerated.push(candidate);
    }

    const combined = [...currentImeis, ...newGenerated];
    setFormData((prev) => ({ ...prev, imeiText: combined.join('\n') }));
    setFormErrors((prev) => {
      const next = { ...prev };
      delete next.imeis;
      return next;
    });
  };

  // Save Add/Edit
  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;

    const errors: Record<string, string> = {};
    const trimmedName = formData.name.trim();
    const resolvedBrand = formData.brand.trim() || 'Generic';

    if (!trimmedName) errors.name = 'Product Name is required';
    if (formData.buyPrice <= 0) errors.buyPrice = 'Buy Price must be greater than 0';
    if (formData.sellPrice <= 0) errors.sellPrice = 'Sell Price must be greater than 0';
    if (formData.sellPrice < formData.buyPrice) {
      errors.sellPrice = 'Sell Price is lower than Buy Price (negative profit)';
    }
    if (formData.stockQuantity < 0) errors.stockQuantity = 'Stock Quantity cannot be negative';

    if (!editingItem && Number(formData.stockQuantity) > 0 && addLocationMode !== 'main') {
      const targetGId = addGodownId || activeGodowns[0]?.id || godowns[0]?.id || '';
      if (!targetGId) {
        errors.location = 'No Godown exists yet. Create a Godown in "Godown & Transfers" first or keep stock in Main Showroom.';
      } else if (addLocationMode === 'split') {
        const gQty = Math.round(Number(addGodownQty) || 0);
        if (gQty <= 0 || gQty >= Number(formData.stockQuantity)) {
          errors.location = `Split Godown quantity must be between 1 and ${Math.max(1, Number(formData.stockQuantity) - 1)}.`;
        }
      }
    }

    // Check duplicate product (name + brand) on creation & duplicate barcode on add/edit
    if (trimmedName) {
      const { duplicateByNameBrand, duplicateByBarcode } = findDuplicateInventoryProduct(
        trimmedName,
        resolvedBrand,
        formData.barcode,
        inventory,
        editingItem?.id
      );
      if (!editingItem && duplicateByNameBrand) {
        errors.name = `Product "${duplicateByNameBrand.name}" (${duplicateByNameBrand.brand}) already exists in stock (${duplicateByNameBrand.stockQuantity} pcs). Use Restock (+) or Edit on the existing product instead of creating a duplicate.`;
      }
      if (duplicateByBarcode) {
        errors.name = errors.name || `Barcode "${formData.barcode}" is already assigned to "${duplicateByBarcode.name}".`;
      }
    }

    // Validate IMEIs for intra-batch duplicates and conflicts against other items / sold history
    const rawImeis = parseImeis(formData.imeiText);
    const imeiValidation = validateCandidateImeis(rawImeis, inventory, {
      excludeItemId: editingItem?.id,
      checkSameItemStock: false,
    });
    if (imeiValidation.duplicatesInInput.length > 0) {
      errors.imeis = `Duplicate IMEI/Serial entered multiple times: ${imeiValidation.duplicatesInInput.slice(0, 3).join(', ')}`;
    } else if (imeiValidation.conflictsInStock.length > 0) {
      const first = imeiValidation.conflictsInStock[0];
      errors.imeis = `IMEI "${first.imei}" already exists in stock under "${first.itemName}". Duplicate IMEIs are not allowed.`;
    } else if (imeiValidation.conflictsInSold.length > 0) {
      const first = imeiValidation.conflictsInSold[0];
      errors.imeis = `IMEI "${first.imei}" was already sold on Invoice ${first.invoiceId || 'N/A'} (${first.itemName}).`;
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    isSubmittingRef.current = true;
    try {
      const imeis = imeiValidation.uniqueImeis;
      const nowIso = new Date().toISOString();
      const nextBuy = Number(formData.buyPrice);
      const nextSell = Number(formData.sellPrice);
      const nextStock = Number(formData.stockQuantity);

      let nextHistory: InventoryAdjustmentLog[] = editingItem?.adjustmentHistory ? [...editingItem.adjustmentHistory] : [];
      if (editingItem) {
        const priceChanged =
          Math.abs((Number(editingItem.buyPrice) || 0) - nextBuy) > 0.0001 ||
          Math.abs((Number(editingItem.sellPrice) || 0) - nextSell) > 0.0001;
        const qtyChanged = (Number(editingItem.stockQuantity) || 0) !== nextStock;
        if (priceChanged || qtyChanged) {
          nextHistory = [
            {
              id: `ADJ-EDIT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
              date: nowIso,
              type: priceChanged ? 'price_adjustment' : 'stock_adjustment',
              previousBuyPrice: Number(editingItem.buyPrice) || 0,
              newBuyPrice: nextBuy,
              previousSellPrice: Number(editingItem.sellPrice) || 0,
              newSellPrice: nextSell,
              previousStockQty: Number(editingItem.stockQuantity) || 0,
              newStockQty: nextStock,
              reason: priceChanged && qtyChanged
                ? 'Edited price & stock via Inventory'
                : priceChanged
                ? 'Edited buy/sell price via Inventory'
                : 'Edited stock quantity via Inventory',
              adjustedBy: 'Inventory Edit',
            },
            ...nextHistory,
          ];
        }
      }

      const resolvedId = editingItem
        ? editingItem.id
        : generateCollisionFreeId('prod', inventory.map((i) => i.id));
      const resolvedBarcode =
        formData.barcode?.trim() ||
        (editingItem ? editingItem.barcode : generateUniqueBarcodeCode(inventory, undefined, settings?.shopName));

      const baseNewItem: InventoryItem = {
        id: resolvedId,
        name: trimmedName,
        category: formData.category,
        brand: resolvedBrand,
        buyPrice: nextBuy,
        sellPrice: nextSell,
        stockQuantity: nextStock,
        description: sanitizeItemWarranty(formData.description),
        barcode: resolvedBarcode,
        imeiList: imeis,
        soldImeiList: editingItem ? editingItem.soldImeiList || [] : [],
        adjustmentHistory: nextHistory,
        ...(editingItem?.costBatches ? { costBatches: editingItem.costBatches } : {}),
        ...(editingItem?.godownStocks ? { godownStocks: editingItem.godownStocks } : {}),
        ...(editingItem?.godownImeis ? { godownImeis: editingItem.godownImeis } : {}),
        ...(editingItem?.isConsignment ? { isConsignment: true } : {}),
        ...(editingItem?.consignmentId ? { consignmentId: editingItem.consignmentId } : {}),
        ...(editingItem?.consignorName ? { consignorName: editingItem.consignorName } : {}),
        createdAt: editingItem ? editingItem.createdAt : nowIso,
        updatedAt: nowIso,
      };

      const targetGId = addGodownId || activeGodowns[0]?.id || godowns[0]?.id || '';
      const resolvedGQty =
        !editingItem && nextStock > 0 && addLocationMode === 'godown'
          ? nextStock
          : !editingItem && nextStock > 0 && addLocationMode === 'split'
          ? Math.min(nextStock, Math.max(0, Math.round(Number(addGodownQty) || 0)))
          : 0;

      const finalNewItem =
        !editingItem && resolvedGQty > 0 && targetGId
          ? applyLocationStockAddition(baseNewItem, {
              addedQty: nextStock,
              godownId: targetGId,
              godownQty: resolvedGQty,
              addedImeis: imeis,
            })
          : normalizeItemLocationData(baseNewItem);

      onSaveItem(finalNewItem);
      setIsAddModalOpen(false);
      if (onCloseAddModal) onCloseAddModal();
    } finally {
      isSubmittingRef.current = false;
    }
  };

  // Handle Restock Submit (with duplicate IMEI check & Main/Godown split)
  const handleSaveRestock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockingItem) return;

    const addQty = Math.round(Number(restockQty) || 0);
    if (addQty <= 0) return;

    const resolvedGId = restockGodownId || activeGodowns[0]?.id || godowns[0]?.id || '';
    let resolvedGQty = 0;
    if (restockLocationMode !== 'main') {
      if (!resolvedGId) {
        setRestockError('Please create a Godown first or keep restock in Main Showroom.');
        return;
      }
      if (restockLocationMode === 'godown') {
        resolvedGQty = addQty;
      } else {
        resolvedGQty = Math.round(Number(restockGodownQty) || 0);
        if (resolvedGQty <= 0 || resolvedGQty >= addQty) {
          setRestockError(`Split Godown quantity must be between 1 and ${Math.max(1, addQty - 1)}.`);
          return;
        }
      }
    }

    const rawImeis = parseImeis(restockImeiText);
    const check = validateCandidateImeis(rawImeis, inventory, { checkSameItemStock: true });
    if (check.duplicatesInInput.length > 0) {
      setRestockError(`Duplicate IMEI(s) entered twice: ${check.duplicatesInInput.join(', ')}`);
      return;
    }
    if (check.conflictsInStock.length > 0) {
      const first = check.conflictsInStock[0];
      setRestockError(`IMEI "${first.imei}" already exists in stock (${first.itemName}).`);
      return;
    }
    if (check.conflictsInSold.length > 0) {
      const first = check.conflictsInSold[0];
      setRestockError(`IMEI "${first.imei}" was already sold on Invoice ${first.invoiceId || 'N/A'}.`);
      return;
    }

    onRestock(
      restockingItem.id,
      addQty,
      check.uniqueImeis,
      restockLocationMode !== 'main' && resolvedGId
        ? {
            locationMode: restockLocationMode,
            godownId: resolvedGId,
            godownQty: resolvedGQty,
          }
        : undefined
    );
    setRestockingItem(null);
    setRestockQty(1);
    setRestockImeiText('');
    setRestockError('');
  };

  // Filtered inventory
  const filteredInventory = useMemo(() => {
    return inventory.filter((item) => {
      // Search query (matches name, brand, category, or any in-stock / sold IMEI)
      const q = searchQuery.toLowerCase().trim();
      let matchesSearch = true;
      if (q) {
        const nameMatch = item.name.toLowerCase().includes(q) || item.brand.toLowerCase().includes(q);
        const imeiStockMatch = (item.imeiList || []).some((imei) => imei.toLowerCase().includes(q));
        const imeiSoldMatch = item.soldImeiList?.some((s) => s.imei.toLowerCase().includes(q));
        matchesSearch = nameMatch || imeiStockMatch || Boolean(imeiSoldMatch);
      }

      // Category filter
      const matchesCat = selectedCategory === 'All' || item.category === selectedCategory;

      // Stock status filter
      let matchesStock = true;
      if (stockFilter === 'in-stock') matchesStock = item.stockQuantity > 0;
      else if (stockFilter === 'low-stock') matchesStock = item.stockQuantity > 0 && item.stockQuantity <= 3;
      else if (stockFilter === 'out-of-stock') matchesStock = item.stockQuantity === 0;

      return matchesSearch && matchesCat && matchesStock;
    });
  }, [inventory, searchQuery, selectedCategory, stockFilter]);

  const currentEnteredImeiCount = parseImeis(formData.imeiText).length;

  return (
    <div className="space-y-6 pb-16">
      {/* Header & Title */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 border border-blue-100">
              <Package className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                Inventory & Stock Management
              </h2>
              <p className="text-xs text-slate-500">
                Track phone models, purchase costs, selling prices, warranty terms, and unique IMEI/serial numbers.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenGodownsTab && (
              <button
                type="button"
                onClick={onOpenGodownsTab}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold shadow-xs transition-all cursor-pointer"
                title="Manage Godowns / Warehouses & Transfer Stock"
              >
                <Warehouse className="w-4 h-4 text-indigo-600" />
                Godowns ({activeGodowns.length})
              </button>
            )}
            {onOpenItemHistory && (
              <button
                onClick={() => onOpenItemHistory()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer"
                title="Search any item history, returns, price blend & PDF report"
              >
                <History className="w-4 h-4 text-amber-300" />
                Item History &amp; Price
              </button>
            )}
            {onOpenBarcodeGenerator && (
              <button
                onClick={onOpenBarcodeGenerator}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold shadow-md shadow-amber-600/20 transition-all cursor-pointer"
                title="Barcode Generator & Stickers"
              >
                <Barcode className="w-4 h-4" />
                Barcode Generator
              </button>
            )}
            {canEditPrices && onBulkImportItems && (
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
                title="Import Items from CSV or Excel (Vyapar / Spreadsheet)"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Import CSV / Excel
              </button>
            )}
            {canEditPrices && (
              <button
                onClick={handleOpenAdd}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 transition-all cursor-pointer"
              >
                <PlusCircle className="w-4 h-4" />
                Add Item / Purchase Stock
              </button>
            )}
          </div>
        </div>

        {/* Search & Filters Bar */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-col md:flex-row items-center gap-3 justify-between">
          {/* Fast Search input with Camera Scanner */}
          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative w-full md:w-96">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by Product Name or IMEI / Serial..."
                className="w-full text-xs bg-slate-50 text-slate-900 placeholder-slate-400 rounded-xl pl-9 pr-4 py-2.5 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white transition-all"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCameraScanTarget('inventory_search')}
              className="px-3 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              title="Scan Barcode or IMEI with Device Camera"
            >
              <Camera className="w-4 h-4 text-blue-600" />
              <span className="hidden sm:inline">Camera Scan</span>
            </button>
          </div>

          {/* Category & Status Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  Category: {c}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                onClick={() => setStockFilter('all')}
                className={`text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  stockFilter === 'all' ? 'bg-white text-blue-900 shadow-xs font-bold' : 'text-slate-600'
                }`}
              >
                All ({inventory.length})
              </button>
              <button
                onClick={() => setStockFilter('in-stock')}
                className={`text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  stockFilter === 'in-stock' ? 'bg-white text-emerald-800 shadow-xs font-bold' : 'text-slate-600'
                }`}
              >
                In Stock
              </button>
              <button
                onClick={() => setStockFilter('low-stock')}
                className={`text-xs px-2.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  stockFilter === 'low-stock' ? 'bg-white text-amber-800 shadow-xs font-bold' : 'text-slate-600'
                }`}
              >
                Low (≤3)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {filteredInventory.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-14 h-14 rounded-full bg-blue-50 text-blue-500 flex items-center justify-center mx-auto mb-3">
              <Package className="w-7 h-7" />
            </div>
            <h3 className="text-base font-bold text-slate-800">No items match your criteria</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
              Try adjusting your search terms or add a new phone item to the shop inventory.
            </p>
            {canEditPrices && (
              <button
                onClick={handleOpenAdd}
                className="mt-4 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-500 transition-colors cursor-pointer"
              >
                + Add Item / Stock
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="px-5 py-3.5">Product Name & Category</th>
                  {canViewProfitCost && <th className="px-4 py-3.5">Buy Price</th>}
                  <th className="px-4 py-3.5">Sell Price</th>
                  {canViewProfitCost && <th className="px-4 py-3.5">Est. Profit</th>}
                  <th className="px-4 py-3.5">In Stock</th>
                  <th className="px-4 py-3.5">Tracked IMEIs</th>
                  <th className="px-4 py-3.5">Warranty / Description</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInventory.map((item) => {
                  const profitMargin = item.sellPrice - item.buyPrice;
                  const profitPercent = item.buyPrice > 0 ? ((profitMargin / item.buyPrice) * 100).toFixed(0) : 0;
                  const hasImeis = (item.imeiList || []).length > 0;
                  const soldCount = item.soldImeiList?.length || 0;

                  return (
                    <tr key={item.id} className="hover:bg-blue-50/30 transition-colors">
                      {/* Name & Brand */}
                      <td className="px-5 py-4">
                        <div className="font-bold text-slate-900 text-sm">{item.name}</div>
                        <div className="flex items-center gap-2 text-slate-500 mt-1">
                          <span className="font-medium text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-[11px] border border-blue-200/50">
                            {item.category}
                          </span>
                          <span>•</span>
                          <span className="text-[11px]">{item.brand}</span>
                        </div>
                      </td>

                      {/* Buy Price */}
                      {canViewProfitCost && (
                        <td className="px-4 py-4 font-mono font-medium text-slate-600">
                          {formatCurrency(item.buyPrice, settings.currency)}
                        </td>
                      )}

                      {/* Sell Price */}
                      <td className="px-4 py-4 font-mono font-bold text-slate-900">
                        {formatCurrency(item.sellPrice, settings.currency)}
                      </td>

                      {/* Estimated Profit */}
                      {canViewProfitCost && (
                        <td className="px-4 py-4">
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 text-xs">
                            +{formatCurrency(profitMargin, settings.currency)}
                            <span className="text-[10px] text-emerald-600">({profitPercent}%)</span>
                          </span>
                        </td>
                      )}

                      {/* Stock Quantity + Main Showroom / Godown Breakdown */}
                      <td className="px-4 py-4">
                        {item.stockQuantity === 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 font-bold border border-rose-200 text-[11px]">
                            Out of Stock
                          </span>
                        ) : item.stockQuantity <= 3 ? (
                          <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 font-bold border border-amber-200 text-[11px] flex items-center gap-1 w-fit font-mono tabular-nums">
                            <AlertCircle className="w-3 h-3" />
                            {item.stockQuantity} Left
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 font-bold border border-emerald-200 text-[11px] w-fit inline-block font-mono tabular-nums">
                            {item.stockQuantity} in Stock
                          </span>
                        )}
                        {getItemGodownTotal(item) > 0 && (() => {
                          const mainQty = getItemMainShowroomQty(item);
                          const breakdown = getItemStockBreakdown(item, godowns, false).filter((b) => !b.isMain && b.quantity > 0);
                          return (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border font-mono tabular-nums ${
                                  mainQty === 0
                                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                                    : 'bg-sky-50 text-sky-800 border-sky-200'
                                }`}
                              >
                                Main: {mainQty}
                              </span>
                              {breakdown.map((g) => (
                                <span
                                  key={g.locationId}
                                  className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono tabular-nums"
                                >
                                  {g.locationName}: {g.quantity}
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </td>

                      {/* Tracked IMEIs Badge */}
                      <td className="px-4 py-4">
                        <button
                          onClick={() => setViewingImeiItem(item)}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 transition-colors cursor-pointer border border-slate-200 font-medium"
                          title="Click to view all IMEI / Serial numbers"
                        >
                          <Barcode className="w-3.5 h-3.5 text-blue-600" />
                          <span>{(item.imeiList || []).length} Active</span>
                          {soldCount > 0 && (
                            <span className="text-[10px] text-slate-400">({soldCount} sold)</span>
                          )}
                        </button>
                      </td>

                      {/* Warranty (Optional) */}
                      <td className="px-4 py-4 max-w-xs">
                        {sanitizeItemWarranty(item.description) ? (
                          <div className="flex items-start gap-1.5 text-slate-700">
                            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <p className="line-clamp-2 text-[11px] text-slate-600 leading-snug">
                              {sanitizeItemWarranty(item.description)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">No Warranty</span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {onOpenItemHistory && (
                            <button
                              type="button"
                              onClick={() => onOpenItemHistory(item)}
                              className="p-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 transition-colors cursor-pointer"
                              title="View Full Item History, Price Adjustment & PDF"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handlePrintItemStickers(item)}
                            className="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition-colors cursor-pointer"
                            title="Print Box Barcode Stickers"
                          >
                            <Barcode className="w-3.5 h-3.5" />
                          </button>
                          {(canEditPrices || canDeleteRecords) && (
                            <button
                              type="button"
                              data-inventory-3dot-trigger
                              onClick={(e) => handleToggleActionMenu(e, item)}
                              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                openActionMenu?.item.id === item.id
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
                              }`}
                              title="More Actions (Restock / Edit / Delete)"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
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

      {/* ADD / EDIT ITEM MODAL */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-blue-900 to-blue-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-blue-700 text-blue-200">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold">
                    {editingItem ? 'Edit Product & Warranty' : 'Add New Item / Purchase Stock'}
                  </h3>
                  <p className="text-xs text-blue-200">
                    Bul Bul Phone Inventory System with IMEI Tracking
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  setIsAddModalOpen(false);
                  if (onCloseAddModal) onCloseAddModal();
                }}
                className="text-blue-300 hover:text-white transition-colors cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveForm} className="p-6 overflow-y-auto space-y-4 text-xs">
              {/* Product Name with Live Autocomplete Suggestions */}
              <div ref={nameInputContainerRef} className="relative">
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">
                    Product Name <span className="text-rose-600">*</span>
                  </label>
                  {productSuggestions.length > 0 && (
                    <span className="text-[10px] text-blue-600 font-semibold flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-500" />
                      Live Suggestions Active
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => {
                      setFormData({ ...formData, name: e.target.value });
                      setShowNameSuggestions(true);
                    }}
                    onFocus={() => {
                      if (formData.name.trim().length > 0) {
                        setShowNameSuggestions(true);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setShowNameSuggestions(false);
                      }
                    }}
                    placeholder="e.g. iPhone 15 Pro Max 256GB Natural Titanium"
                    className={`w-full px-3 py-2.5 rounded-xl border text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      formErrors.name ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                    }`}
                  />
                  {formData.name && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormData({ ...formData, name: '' });
                        setShowNameSuggestions(false);
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                      title="Clear Product Name"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {formErrors.name && <p className="text-[11px] text-rose-600 mt-1">{formErrors.name}</p>}

                {/* Autocomplete Dropdown for Product Name */}
                {showNameSuggestions && filteredProductSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-2xl border border-blue-200 z-50 max-h-60 overflow-y-auto divide-y divide-slate-100 animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-3 py-1.5 bg-gradient-to-r from-blue-50 to-indigo-50 text-[10px] font-bold text-blue-900 flex items-center justify-between border-b border-blue-100">
                      <span className="flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-blue-600" />
                        Previous Products ({filteredProductSuggestions.length} found)
                      </span>
                      <span className="text-[10px] text-blue-700 bg-white px-1.5 py-0.5 rounded border border-blue-200 font-semibold shadow-2xs">
                        Click to Auto-Fill
                      </span>
                    </div>
                    {filteredProductSuggestions.map((prod, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectProductSuggestion(prod);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-blue-50 transition-colors flex items-center justify-between gap-3 group cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-900 group-hover:text-blue-700 truncate text-xs">
                            {prod.name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                            {prod.brand && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-semibold">
                                {prod.brand}
                              </span>
                            )}
                            <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 font-semibold">
                              {prod.category}
                            </span>
                            {prod.count > 1 && (
                              <span className="text-[10px] text-slate-400">
                                ({prod.count} items)
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          {prod.sellPrice > 0 && (
                            <div className="font-mono font-bold text-slate-900 text-xs">
                              {formatCurrency(prod.sellPrice, settings.currency)}
                            </div>
                          )}
                          {canViewProfitCost && prod.buyPrice > 0 && (
                            <div className="font-mono text-[10px] text-slate-500">
                              Cost: {formatCurrency(prod.buyPrice, settings.currency)}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Category & Brand with Autocomplete */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Category <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        category: e.target.value as InventoryItem['category'],
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer font-medium"
                  >
                    <option value="Other">Other</option>
                    <option value="Smartphones">Smartphones</option>
                    <option value="Feature Phones">Feature Phones</option>
                    <option value="Tablets">Tablets</option>
                    <option value="Audio & Wearables">Audio & Wearables</option>
                    <option value="Accessories">Accessories</option>
                    <option value="Repairs & Parts">Repairs & Parts</option>
                  </select>
                </div>

                <div ref={brandInputContainerRef} className="relative">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700">Brand / Manufacturer</label>
                    <span className="text-[10px] text-slate-400">Auto-suggest</span>
                  </div>
                  <div className="relative">
                    <input
                      type="text"
                      value={formData.brand}
                      onChange={(e) => {
                        setFormData({ ...formData, brand: e.target.value });
                        setShowBrandSuggestions(true);
                      }}
                      onFocus={() => setShowBrandSuggestions(true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setShowBrandSuggestions(false);
                        }
                      }}
                      placeholder="e.g. Apple, Samsung, Xiaomi, Anker"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                    />
                    {formData.brand && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormData({ ...formData, brand: '' });
                          setShowBrandSuggestions(false);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                        title="Clear Brand"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Autocomplete Dropdown for Brand */}
                  {showBrandSuggestions && filteredBrandSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-xl shadow-2xl border border-slate-200 z-50 max-h-52 overflow-y-auto divide-y divide-slate-100 animate-in fade-in zoom-in-95 duration-100">
                      <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold text-slate-500 uppercase tracking-wider flex items-center justify-between border-b border-slate-100">
                        <span className="flex items-center gap-1">
                          <Tag className="w-3 h-3 text-blue-600" />
                          Suggested Brands ({filteredBrandSuggestions.length})
                        </span>
                        <span className="text-blue-600 font-normal">Click to select</span>
                      </div>
                      {filteredBrandSuggestions.map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectBrandSuggestion(item.brand);
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-blue-50 transition-colors flex items-center justify-between text-xs group cursor-pointer"
                        >
                          <span className="font-semibold text-slate-800 group-hover:text-blue-700">
                            {item.brand}
                          </span>
                          {item.count > 0 ? (
                            <span className="text-[10px] text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded font-semibold border border-blue-100">
                              {item.count} in stock
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-400">Popular</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Pricing & Initial Stock */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Buy Price (BHD) <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-slate-500 font-bold font-mono text-xs">BHD</span>
                    <input
                      type="number"
                      step="0.001"
                      value={formData.buyPrice || ''}
                      onChange={(e) => setFormData({ ...formData, buyPrice: parseFloat(e.target.value) || 0 })}
                      placeholder="0.000"
                      className="w-full pl-12 pr-3 py-2 rounded-xl border border-slate-300 text-slate-900 font-mono font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  {formErrors.buyPrice && (
                    <p className="text-[11px] text-rose-600 mt-1">{formErrors.buyPrice}</p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Sell Price (BHD) <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-slate-500 font-bold font-mono text-xs">BHD</span>
                    <input
                      type="number"
                      step="0.001"
                      value={formData.sellPrice || ''}
                      onChange={(e) => setFormData({ ...formData, sellPrice: parseFloat(e.target.value) || 0 })}
                      placeholder="0.000"
                      className="w-full pl-12 pr-3 py-2 rounded-xl border border-slate-300 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  {formErrors.sellPrice && (
                    <p className="text-[11px] text-rose-600 mt-1">{formErrors.sellPrice}</p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Stock Quantity <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formData.stockQuantity}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        stockQuantity: parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {formErrors.stockQuantity && (
                    <p className="text-[11px] text-rose-600 mt-1">{formErrors.stockQuantity}</p>
                  )}
                </div>
              </div>

              {/* Storage Location Split (Main Showroom vs Godown) on New Item */}
              {!editingItem && Number(formData.stockQuantity) > 0 && (
                <div className="bg-indigo-50/70 p-3.5 rounded-xl border border-indigo-200 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                      <Warehouse className="w-4 h-4 text-indigo-600" />
                      <span>Storage Location Allocation (Main Showroom vs Godown)</span>
                    </div>
                    {activeGodowns.length === 0 && onOpenGodownsTab && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddModalOpen(false);
                          onOpenGodownsTab();
                        }}
                        className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                      >
                        + Create Godown First
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddLocationMode('main');
                        setAddGodownQty(0);
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                        addLocationMode === 'main'
                          ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50'
                      }`}
                    >
                      All in Main Showroom ({formData.stockQuantity})
                    </button>
                    <button
                      type="button"
                      disabled={activeGodowns.length === 0}
                      onClick={() => {
                        setAddLocationMode('godown');
                        if (!addGodownId && activeGodowns[0]) setAddGodownId(activeGodowns[0].id);
                        setAddGodownQty(Number(formData.stockQuantity) || 0);
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border cursor-pointer transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                        addLocationMode === 'godown'
                          ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50'
                      }`}
                    >
                      All in Godown ({formData.stockQuantity})
                    </button>
                    <button
                      type="button"
                      disabled={activeGodowns.length === 0 || Number(formData.stockQuantity) < 2}
                      onClick={() => {
                        setAddLocationMode('split');
                        if (!addGodownId && activeGodowns[0]) setAddGodownId(activeGodowns[0].id);
                        const half = Math.max(1, Math.floor(Number(formData.stockQuantity) / 2));
                        setAddGodownQty(half);
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border cursor-pointer transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                        addLocationMode === 'split'
                          ? 'bg-indigo-700 text-white border-indigo-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50'
                      }`}
                    >
                      Split Main + Godown
                    </button>
                  </div>

                  {addLocationMode !== 'main' && activeGodowns.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                      <div>
                        <label className="block font-bold text-indigo-900 mb-1 text-[11px]">
                          Destination Godown
                        </label>
                        <select
                          value={addGodownId}
                          onChange={(e) => setAddGodownId(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-indigo-300 bg-white text-slate-900 font-semibold cursor-pointer"
                        >
                          {activeGodowns.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {addLocationMode === 'split' ? (
                        <div>
                          <label className="block font-bold text-indigo-900 mb-1 text-[11px]">
                            Godown Qty (Main gets{' '}
                            <span className="font-mono">
                              {Math.max(0, Number(formData.stockQuantity) - (Number(addGodownQty) || 0))}
                            </span>
                            )
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(1, Number(formData.stockQuantity) - 1)}
                            value={addGodownQty || ''}
                            onChange={(e) =>
                              setAddGodownQty(Math.max(0, parseInt(e.target.value, 10) || 0))
                            }
                            className="w-full px-3 py-2 rounded-lg border border-indigo-300 bg-white text-slate-900 font-mono font-bold"
                          />
                        </div>
                      ) : (
                        <div className="flex items-end">
                          <div className="w-full px-3 py-2 rounded-lg bg-white border border-indigo-200 text-indigo-900 font-semibold text-[11px]">
                            Main Showroom: <strong>0</strong> • Godown:{' '}
                            <strong className="font-mono">{formData.stockQuantity}</strong> pcs
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {formErrors.location && (
                    <p className="text-[11px] font-semibold text-rose-600">{formErrors.location}</p>
                  )}
                </div>
              )}

              {editingItem && getItemGodownTotal(editingItem) > 0 && (
                <div className="bg-indigo-50/70 p-3 rounded-xl border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <Warehouse className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="font-bold text-indigo-950">Current Split:</span>
                    <span className="px-2 py-0.5 rounded bg-white border border-indigo-200 font-mono font-bold text-sky-800">
                      Main: {getItemMainShowroomQty(editingItem)}
                    </span>
                    {getItemStockBreakdown(editingItem, godowns, false)
                      .filter((b) => !b.isMain && b.quantity > 0)
                      .map((b) => (
                        <span
                          key={b.locationId}
                          className="px-2 py-0.5 rounded bg-white border border-indigo-200 font-mono font-bold text-indigo-800"
                        >
                          {b.locationName}: {b.quantity}
                        </span>
                      ))}
                  </div>
                  {onExecuteStockTransfer && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddModalOpen(false);
                        handleOpenQuickTransfer(editingItem);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                    >
                      Transfer Stock
                    </button>
                  )}
                </div>
              )}

              {/* Optional Warranty Field */}
              <div className="bg-blue-50/60 p-3 rounded-xl border border-blue-100">
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-blue-950">
                    Warranty Terms (Optional)
                  </label>
                  <span className="text-[10px] text-blue-600 font-semibold">
                    Printed on invoice only if entered
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Leave blank for no warranty, or enter e.g. 6 Months Shop Warranty + 7 Days Replacement Guarantee."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {/* Quick Presets for Warranty */}
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-[10px] font-semibold text-slate-500">Presets:</span>
                  {[
                    '6 Months Bul Bul Phone Shop Warranty + 7 Days Replacement.',
                    '1 Year Official Brand Warranty with invoice.',
                    '3 Months Motherboard & Screen Warranty.',
                    '18 Months Replacement Warranty.',
                    'Original Tested with 7 Days Check Warranty.',
                  ].map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setFormData({ ...formData, description: preset })}
                      className="text-[10px] bg-white hover:bg-blue-100 text-blue-800 px-2 py-0.5 rounded border border-blue-200 transition-colors cursor-pointer"
                    >
                      {preset.split('+')[0].trim()}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, description: '' })}
                    className={`text-[10px] px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                      !formData.description.trim()
                        ? 'bg-slate-700 text-white border-slate-700 font-bold'
                        : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    No Warranty (Blank)
                  </button>
                </div>
              </div>

              {/* CRITICAL FEATURE: IMEI / Serial Number Tracking Input */}
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-blue-600" />
                    <label className="font-bold text-slate-900">
                      IMEI / Serial Number Tracking Input Field
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                        currentEnteredImeiCount === formData.stockQuantity
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {currentEnteredImeiCount} / {formData.stockQuantity} Entered
                    </span>
                    <button
                      type="button"
                      onClick={() => setCameraScanTarget('add_imei')}
                      className="text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded border border-emerald-200 transition-colors cursor-pointer flex items-center gap-1 shadow-xs"
                      title="Scan IMEI using mobile/laptop camera"
                    >
                      <Camera className="w-3 h-3 text-emerald-600" /> Camera Scan IMEI
                    </button>
                    <button
                      type="button"
                      onClick={handleGenerateSampleImeis}
                      className="text-[10px] font-semibold text-blue-700 bg-blue-100 hover:bg-blue-200 px-2 py-0.5 rounded transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3 text-amber-500" /> Auto-Fill IMEIs
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 mb-2">
                  Enter each phone's unique 15-digit IMEI or item serial number (separated by new line or comma). Each individual IMEI will be tracked and deducted automatically upon sale.
                </p>
                <textarea
                  rows={4}
                  value={formData.imeiText}
                  onChange={(e) => {
                    setFormData({ ...formData, imeiText: e.target.value });
                    if (formErrors.imeis) {
                      setFormErrors((prev) => {
                        const next = { ...prev };
                        delete next.imeis;
                        return next;
                      });
                    }
                  }}
                  placeholder={`356984110294821\n356984110294822\n356984110294823`}
                  className={`w-full font-mono text-xs px-3 py-2 rounded-lg border bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    formErrors.imeis ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                  }`}
                />
                {formErrors.imeis && (
                  <p className="text-[11px] font-semibold text-rose-600 mt-1.5 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{formErrors.imeis}</span>
                  </p>
                )}
              </div>

              {/* AUTOMATED BARCODE GENERATION & BOX STICKER PREVIEW SECTION */}
              {(() => {
                const enteredImeis = parseImeis(formData.imeiText);
                const previewCode =
                  enteredImeis.length > 0
                    ? enteredImeis[0]
                    : formData.barcode || `${getShopFirstNameCodePrefix(settings?.shopName)}-${Date.now().toString().slice(-6)}`;
                const totalCodes = enteredImeis.length > 0 ? enteredImeis.length : 1;

                return (
                  <div className="bg-gradient-to-br from-blue-50/80 via-slate-50 to-indigo-50/50 p-4 rounded-xl border border-blue-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-lg bg-blue-600 text-white shadow-xs">
                          <Barcode className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-slate-900 text-xs">
                              Automated Barcode Generation
                            </h4>
                            <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-1.5 py-0.5 rounded">
                              Auto-Sync
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Auto-generates unique scannable barcode based on IMEI / Serial number
                          </p>
                        </div>
                      </div>

                      {/* Prominent Print Barcode Sticker Button */}
                      <button
                        type="button"
                        onClick={handlePrintFormStickers}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-md shadow-blue-600/20 cursor-pointer transition-all hover:shadow"
                        title="Print adhesive barcode stickers for product boxes"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print Barcode Sticker{totalCodes > 1 ? `s (${totalCodes})` : ''}
                      </button>
                    </div>

                    {/* Manual Barcode Input + Once-Only Auto Button */}
                    <div className="bg-white/90 p-2.5 rounded-xl border border-blue-100 flex flex-col sm:flex-row sm:items-center gap-2">
                      <label className="text-[11px] font-bold text-slate-700 shrink-0">
                        Item Barcode (Manual / Scan):
                      </label>
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={formData.barcode || ''}
                          onChange={(e) => setFormData({ ...formData, barcode: e.target.value })}
                          placeholder="Scan or type barcode manually"
                          className="flex-1 text-xs font-mono font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <button
                          type="button"
                          disabled={Boolean(formData.barcode && formData.barcode.trim())}
                          onClick={() => {
                            if (formData.barcode && formData.barcode.trim()) return;
                            setFormData({
                              ...formData,
                              barcode: generateUniqueBarcodeCode(inventory, undefined, settings?.shopName),
                            });
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border flex items-center gap-1 shrink-0 transition-colors ${
                            formData.barcode && formData.barcode.trim()
                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                              : 'bg-blue-600 hover:bg-blue-700 text-white border-blue-700 cursor-pointer'
                          }`}
                          title={
                            formData.barcode && formData.barcode.trim()
                              ? 'Barcode already set — auto-generate runs only once (edit manually in the box if needed)'
                              : 'Generate unique barcode once'
                          }
                        >
                          {formData.barcode && formData.barcode.trim() ? (
                            <>
                              <Lock className="w-3 h-3" />
                              <span>Set</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3 h-3" />
                              <span>Auto</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Live Barcode Sticker Preview Card */}
                    <div className="bg-white rounded-xl p-3 border border-slate-200 shadow-xs max-w-sm mx-auto sm:mx-0">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-1 mb-1.5">
                        <div className="flex items-center gap-1">
                          <Smartphone className="w-3 h-3 text-blue-600" />
                          <span className="font-extrabold text-[10px] uppercase tracking-wider text-blue-950">
                            {settings.shopName}
                          </span>
                        </div>
                        <span className="text-[9px] font-mono text-slate-400 font-bold">
                          {settings.phone}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-1 mb-1">
                        <div>
                          <p className="font-bold text-[11px] text-slate-900 line-clamp-1">
                            {formData.name.trim() || 'New Mobile Product'}
                          </p>
                          {formData.brand.trim() && (
                            <span className="text-[9px] font-semibold text-slate-400 uppercase">
                              {formData.brand.trim()}
                            </span>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="text-[9px] text-slate-400 block -mb-0.5">Sell Price</span>
                          <span className="font-mono font-black text-xs text-blue-900">
                            {formatCurrency(Number(formData.sellPrice) || 0, settings.currency)}
                          </span>
                        </div>
                      </div>

                      {/* SVG Barcode rendered with jsbarcode */}
                      <div className="py-1 flex items-center justify-center bg-white">
                        <BarcodeView
                          value={previewCode}
                          height={34}
                          width={1.4}
                          fontSize={10}
                          displayValue={false}
                        />
                      </div>

                      <div className="text-center bg-slate-50 py-0.5 px-2 rounded border border-slate-100 mt-1">
                        <span className="font-mono text-[10px] font-extrabold text-slate-800 tracking-wider">
                          <span className="text-blue-600">
                            {previewCode.startsWith('35') || previewCode.startsWith('86') || /^\d{15}$/.test(previewCode)
                              ? 'IMEI:'
                              : 'BARCODE:'}
                          </span>{' '}
                          {previewCode}
                        </span>
                      </div>

                      {formData.description.trim() && (
                        <div className="mt-1 text-[9px] text-emerald-700 font-medium flex items-center gap-0.5 line-clamp-1">
                          <ShieldCheck className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{formData.description.trim()}</span>
                        </div>
                      )}
                    </div>

                    {enteredImeis.length > 1 && (
                      <p className="text-[11px] text-slate-600">
                        ✨ <span className="font-bold">{enteredImeis.length} unique barcodes</span> generated for each entered phone. Clicking <strong className="text-blue-600">Print Barcode Sticker</strong> will print all labels formatted for mobile packaging boxes.
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddModalOpen(false);
                    if (onCloseAddModal) onCloseAddModal();
                  }}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold shadow-md shadow-blue-600/20 cursor-pointer transition-all"
                >
                  {editingItem ? 'Update Item' : 'Save & Add Stock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW IMEIs MODAL */}
      {viewingImeiItem && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Barcode className="w-5 h-5 text-blue-400" />
                <div>
                  <h3 className="font-bold text-sm">IMEI / Serial Numbers Tracker</h3>
                  <p className="text-[11px] text-slate-400 truncate max-w-xs">{viewingImeiItem.name}</p>
                </div>
              </div>
              <button
                onClick={() => setViewingImeiItem(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* In-Stock IMEIs */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                    Available in Stock ({viewingImeiItem.imeiList.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {viewingImeiItem.imeiList.length > 0 && (
                      <button
                        onClick={() => handlePrintItemStickers(viewingImeiItem)}
                        className="text-[11px] bg-blue-600 hover:bg-blue-500 text-white font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                        title="Print adhesive barcode stickers for all in-stock units"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print All Stickers
                      </button>
                    )}
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(viewingImeiItem.imeiList.join('\n'));
                        void rsAlert('Copied active IMEIs to clipboard!', 'Copied');
                      }}
                      className="text-[10px] text-blue-600 hover:underline flex items-center gap-1 cursor-pointer font-medium"
                    >
                      <Copy className="w-3 h-3" /> Copy All
                    </button>
                  </div>
                </div>

                {viewingImeiItem.imeiList.length === 0 ? (
                  <p className="text-slate-400 italic p-3 bg-slate-50 rounded-lg text-center">
                    No active IMEIs tracked for this item (or item is out of stock).
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {viewingImeiItem.imeiList.map((imei, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs"
                      >
                        <span className="font-bold text-slate-800">{imei}</span>
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handlePrintItemStickers(viewingImeiItem, imei)}
                            className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="Print sticker for this IMEI"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-semibold font-sans">
                            In Stock
                          </span>
                          <button
                            onClick={() => onOpenImeiLookup(imei)}
                            className="text-blue-600 hover:text-blue-800 text-[10px] font-sans font-semibold cursor-pointer"
                          >
                            Lookup
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Sold IMEIs History */}
              {viewingImeiItem.soldImeiList && viewingImeiItem.soldImeiList.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5 mb-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                    Sold IMEIs History ({viewingImeiItem.soldImeiList.length})
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {viewingImeiItem.soldImeiList.map((sold, idx) => (
                      <div
                        key={idx}
                        className="p-2 rounded-lg bg-amber-50/50 border border-amber-200/60 flex items-center justify-between font-mono text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-800">{sold.imei}</div>
                          <div className="text-[10px] font-sans text-slate-500">
                            Inv: {sold.invoiceId} • {formatDate(sold.soldDate)}
                          </div>
                        </div>
                        <span className="text-[10px] font-sans font-semibold px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                          Sold
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="p-3 bg-slate-50 border-t border-slate-200 text-right">
              <button
                onClick={() => setViewingImeiItem(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 font-semibold text-slate-800 text-xs cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESTOCK MODAL */}
      {restockingItem && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-blue-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-blue-300" />
                <h3 className="font-bold text-sm">Restock Inventory</h3>
              </div>
              <button
                onClick={() => setRestockingItem(null)}
                className="text-blue-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRestock} className="p-5 space-y-4 text-xs">
              <div>
                <p className="font-bold text-slate-900 text-sm">{restockingItem.name}</p>
                <p className="text-slate-500 mt-0.5">Current Stock: {restockingItem.stockQuantity} units</p>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Additional Quantity to Add</label>
                <input
                  type="number"
                  min="1"
                  value={restockQty}
                  onChange={(e) => setRestockQty(parseInt(e.target.value, 10) || 1)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 font-bold focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Restock Storage Location Split */}
              <div className="bg-indigo-50/70 p-3 rounded-xl border border-indigo-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-indigo-950 flex items-center gap-1.5 text-[11px]">
                    <Warehouse className="w-3.5 h-3.5 text-indigo-600" />
                    Destination Location
                  </span>
                  {activeGodowns.length === 0 && onOpenGodownsTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setRestockingItem(null);
                        onOpenGodownsTab();
                      }}
                      className="text-[10px] font-bold text-indigo-700 hover:underline cursor-pointer"
                    >
                      + Create Godown
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRestockLocationMode('main');
                      setRestockGodownQty(0);
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[10.5px] font-bold border cursor-pointer ${
                      restockLocationMode === 'main'
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    Main ({restockQty})
                  </button>
                  <button
                    type="button"
                    disabled={activeGodowns.length === 0}
                    onClick={() => {
                      setRestockLocationMode('godown');
                      if (!restockGodownId && activeGodowns[0]) setRestockGodownId(activeGodowns[0].id);
                      setRestockGodownQty(restockQty);
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[10.5px] font-bold border cursor-pointer disabled:opacity-45 ${
                      restockLocationMode === 'godown'
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    Godown ({restockQty})
                  </button>
                  <button
                    type="button"
                    disabled={activeGodowns.length === 0 || restockQty < 2}
                    onClick={() => {
                      setRestockLocationMode('split');
                      if (!restockGodownId && activeGodowns[0]) setRestockGodownId(activeGodowns[0].id);
                      setRestockGodownQty(Math.max(1, Math.floor(restockQty / 2)));
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[10.5px] font-bold border cursor-pointer disabled:opacity-45 ${
                      restockLocationMode === 'split'
                        ? 'bg-indigo-700 text-white border-indigo-700'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    Split
                  </button>
                </div>

                {restockLocationMode !== 'main' && activeGodowns.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <select
                      value={restockGodownId}
                      onChange={(e) => setRestockGodownId(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white text-slate-900 font-semibold cursor-pointer"
                    >
                      {activeGodowns.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    {restockLocationMode === 'split' && (
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, restockQty - 1)}
                        value={restockGodownQty || ''}
                        onChange={(e) =>
                          setRestockGodownQty(Math.max(0, parseInt(e.target.value, 10) || 0))
                        }
                        placeholder="Godown pcs"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 bg-white text-slate-900 font-mono font-bold"
                      />
                    )}
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-slate-700">
                    New IMEIs / Serial Numbers (Optional or one per line)
                  </label>
                  <button
                    type="button"
                    onClick={() => setCameraScanTarget('restock_imei')}
                    className="text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded border border-emerald-200 transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <Camera className="w-3 h-3 text-emerald-600" /> Scan IMEI via Camera
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={restockImeiText}
                  onChange={(e) => {
                    setRestockImeiText(e.target.value);
                    if (restockError) setRestockError('');
                  }}
                  placeholder="Paste new IMEIs here or scan using camera..."
                  className={`w-full font-mono text-xs px-3 py-2 rounded-xl border ${
                    restockError ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                  }`}
                />
                {restockError && (
                  <p className="text-[11px] font-semibold text-rose-600 mt-1.5 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{restockError}</span>
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRestockingItem(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer"
                >
                  Add to Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK TRANSFER MODAL (Main Showroom <-> Godown) */}
      {transferItem && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 bg-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-indigo-300" />
                <div>
                  <h3 className="font-bold text-sm">Transfer Stock Between Showroom & Godown</h3>
                  <p className="text-[11px] text-indigo-200 truncate max-w-xs">{transferItem.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTransferItem(null)}
                className="text-indigo-200 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {activeGodowns.length === 0 ? (
              <div className="p-6 text-center space-y-3 text-xs">
                <Warehouse className="w-10 h-10 text-indigo-500 mx-auto" />
                <p className="font-bold text-slate-800 text-sm">No Active Godowns Found</p>
                <p className="text-slate-500">
                  Create one or more Godowns (Warehouses) first to split or transfer stock between Main Showroom and Godowns.
                </p>
                <div className="flex justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setTransferItem(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                  {onOpenGodownsTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setTransferItem(null);
                        onOpenGodownsTab();
                      }}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                    >
                      Open Godown & Transfers
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleQuickTransferSubmit} className="p-5 space-y-4 text-xs">
                <div className="flex flex-wrap gap-1.5 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  {getItemStockBreakdown(transferItem, godowns, true).map((loc) => (
                    <span
                      key={loc.locationId}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border font-mono tabular-nums ${
                        loc.quantity > 0
                          ? loc.isMain
                            ? 'bg-sky-50 text-sky-900 border-sky-200'
                            : 'bg-indigo-50 text-indigo-900 border-indigo-200'
                          : 'bg-white text-slate-400 border-slate-200'
                      }`}
                    >
                      {loc.locationName}: {loc.quantity}
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">From Location</label>
                    <select
                      value={qFromLoc}
                      onChange={(e) => {
                        const nextFrom = e.target.value;
                        setQFromLoc(nextFrom);
                        setQSelectedImeis([]);
                        if (qToLoc === nextFrom) {
                          setQToLoc(nextFrom === MAIN_SHOWROOM_ID ? (activeGodowns[0]?.id || '') : MAIN_SHOWROOM_ID);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold bg-white cursor-pointer"
                    >
                      <option value={MAIN_SHOWROOM_ID}>
                        {MAIN_SHOWROOM_LABEL} ({getItemLocationQty(transferItem, MAIN_SHOWROOM_ID)} pcs)
                      </option>
                      {godowns.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({getItemLocationQty(transferItem, g.id)} pcs)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">To Location</label>
                    <select
                      value={qToLoc}
                      onChange={(e) => setQToLoc(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold bg-white cursor-pointer"
                    >
                      {qFromLoc !== MAIN_SHOWROOM_ID && (
                        <option value={MAIN_SHOWROOM_ID}>{MAIN_SHOWROOM_LABEL}</option>
                      )}
                      {activeGodowns
                        .filter((g) => g.id !== qFromLoc)
                        .map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Quantity to Transfer (Max: {getItemLocationQty(transferItem, qFromLoc)})
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, getItemLocationQty(transferItem, qFromLoc))}
                      value={qQty}
                      onChange={(e) => setQQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Notes (Optional)</label>
                    <input
                      type="text"
                      value={qNotes}
                      onChange={(e) => setQNotes(e.target.value)}
                      placeholder="e.g. Shift to Main Showroom"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    />
                  </div>
                </div>

                {(() => {
                  const sourceImeis = getItemLocationImeis(transferItem, qFromLoc);
                  if (sourceImeis.length === 0) return null;
                  return (
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          Optional IMEI Selection ({qSelectedImeis.length}/{qQty})
                        </span>
                        <span className="text-[10px] text-slate-500">
                          Leave blank to auto-pick from source
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                        {sourceImeis.map((im) => {
                          const picked = qSelectedImeis.includes(im);
                          return (
                            <button
                              key={im}
                              type="button"
                              onClick={() => {
                                setQSelectedImeis((prev) =>
                                  picked
                                    ? prev.filter((x) => x !== im)
                                    : prev.length < qQty
                                    ? [...prev, im]
                                    : [...prev.slice(1), im]
                                );
                              }}
                              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border cursor-pointer ${
                                picked
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50'
                              }`}
                            >
                              {im}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                  {onOpenGodownsTab && (
                    <button
                      type="button"
                      onClick={() => {
                        setTransferItem(null);
                        onOpenGodownsTab();
                      }}
                      className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                    >
                      Full Godown Console →
                    </button>
                  )}
                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      onClick={() => setTransferItem(null)}
                      className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={qTransferring || getItemLocationQty(transferItem, qFromLoc) <= 0}
                      className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                    >
                      {qTransferring
                        ? 'Transferring...'
                        : `Transfer to ${getLocationLabel(qToLoc, godowns)}`}
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ADHESIVE BARCODE STICKER PRINTING MODAL */}
      <BarcodeStickerModal
        isOpen={stickerModal.isOpen}
        onClose={() => setStickerModal({ isOpen: false, items: [], defaultCopies: 1 })}
        settings={settings}
        items={stickerModal.items}
        defaultTitle={stickerModal.title}
        defaultCopies={stickerModal.defaultCopies}
      />

      {/* CAMERA BARCODE & IMEI SCANNER MODAL */}
      {cameraScanTarget !== null && (
        <CameraBarcodeScannerModal
          isOpen={true}
          onClose={() => setCameraScanTarget(null)}
          onScanSuccess={handleCameraScanDetected}
          title={
            cameraScanTarget === 'inventory_search'
              ? 'Scan Product Barcode or IMEI to Search'
              : cameraScanTarget === 'add_imei'
              ? 'Scan Phone IMEI to Add to Stock'
              : 'Scan Restock IMEI'
          }
        />
      )}

      {/* Floating 3-Dot Row Action Dropdown Menu */}
      {openActionMenu && (
        <div
          data-inventory-3dot-menu
          style={{ top: `${openActionMenu.top}px`, right: `${openActionMenu.right}px` }}
          className="fixed z-[75] w-52 bg-white rounded-xl shadow-2xl border border-slate-200 py-1.5 animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="px-3 py-1 border-b border-slate-100 mb-1 flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-500 truncate">
              {openActionMenu.item.name}
            </span>
          </div>

          {canEditPrices && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = openActionMenu.item;
                  setOpenActionMenu(null);
                  setRestockingItem(target);
                  setRestockQty(1);
                  setRestockImeiText('');
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Restock Stock</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = openActionMenu.item;
                  setOpenActionMenu(null);
                  handleOpenQuickTransfer(target);
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-indigo-700 hover:bg-indigo-50 flex items-center gap-2.5 cursor-pointer transition-colors"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>Transfer / Godown</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = openActionMenu.item;
                  setOpenActionMenu(null);
                  handleOpenEdit(target);
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer transition-colors"
              >
                <Edit2 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                <span>Edit Item</span>
              </button>
            </>
          )}

          {canDeleteRecords && (
            <>
              {canEditPrices && <div className="my-1 border-t border-slate-100" />}
              <button
                type="button"
                onClick={async () => {
                  const target = openActionMenu.item;
                  setOpenActionMenu(null);
                  const ok = await rsConfirm(
                    `Are you sure you want to delete "${target.name}" from inventory?`,
                    'Delete Inventory Item',
                    true
                  );
                  if (ok) {
                    onDeleteItem(target.id);
                  }
                }}
                className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                <span>Delete Item</span>
              </button>
            </>
          )}
        </div>
      )}
      <InventoryImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        inventory={inventory}
        godowns={godowns}
        settings={settings}
        onConfirmImport={async (itemsToUpsert) => {
          if (onBulkImportItems) {
            await onBulkImportItems(itemsToUpsert);
          }
        }}
      />
    </div>
  );
};
