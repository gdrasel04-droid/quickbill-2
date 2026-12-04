import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  History,
  Download,
  Printer,
  Package,
  SlidersHorizontal,
  RotateCcw,
  Calculator,
  ArrowRight,
  CheckCircle2,
  X,
  Barcode,
  Calendar,
  AlertCircle,
  FileSpreadsheet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportWorkbookToExcel } from '../utils/excelExport';
import {
  InventoryItem,
  InventoryAdjustmentLog,
  PurchaseRecord,
  Invoice,
  ConsignmentItem,
  UsedPhonePurchase,
  ShopSettings,
} from '../types';
import { formatCurrency, formatDate, formatDateTime, sanitizePdfText } from '../utils/helpers';
import {
  appendNewCostBatch,
  deductFifoFromCostBatches,
  getActiveCostBatches,
  restoreStockToCostBatches,
} from '../utils/fifoBatches';
import { getShopFirstNameCodePrefix } from '../utils/dedupe';

interface ItemHistoryViewProps {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  invoices: Invoice[];
  consignments: ConsignmentItem[];
  usedPhones: UsedPhonePurchase[];
  settings: ShopSettings;
  initialSelectedProductId?: string | null;
  onClearInitialSelection?: () => void;
  onSaveInventoryItem: (item: InventoryItem) => Promise<void> | void;
  onViewInvoice?: (invoice: Invoice) => void;
  canEditPrices?: boolean;
  canViewProfitCost?: boolean;
}

type HistoryEventType = 'PURCHASE' | 'PRICE_ADJUST' | 'STOCK_ADJUST' | 'SALE' | 'RETURN';

interface UnifiedHistoryEvent {
  id: string;
  date: string;
  type: HistoryEventType;
  subTypeLabel: string;
  referenceNo: string;
  partyName: string;
  partyPhone?: string;
  qtyChange: number; // + for in/return-in, - for sale/return-out, 0 for price-only
  qtyDisplay: string;
  buyRate: number | null;
  sellRate: number | null;
  totalAmount: number | null;
  profitAmount: number | null;
  notes: string;
  invoiceRef?: Invoice;
  adjustmentLog?: InventoryAdjustmentLog;
}

interface CatalogEntry {
  key: string;
  name: string;
  brand: string;
  category: string;
  barcode: string;
  inventoryItem: InventoryItem | null;
  currentStock: number;
  currentBuyPrice: number;
  currentSellPrice: number;
  imeis: string[];
  purchasesCount: number;
  totalPurchasedQty: number;
  totalPurchasedCost: number;
  weightedAvgPurchaseCost: number;
  salesCount: number;
  totalSoldQty: number;
  totalSalesRevenue: number;
  totalSalesProfit: number;
  adjustmentsCount: number;
  returnsCount: number;
  totalReturnedQty: number;
  events: UnifiedHistoryEvent[];
  adjustmentLogs: InventoryAdjustmentLog[];
  lastActivityDate: string;
}

async function loadLogoAsDataUrl(logoUrl?: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const src = logoUrl && logoUrl.trim() ? logoUrl.trim() : '/logo.jpg';
  if (src.startsWith('data:image/')) return src;

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timeoutId = window.setTimeout(() => resolve(null), 1800);
      img.onload = () => {
        window.clearTimeout(timeoutId);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 160;
          canvas.height = img.naturalHeight || 160;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(null);
      };
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

function getAdjustmentLabel(type: InventoryAdjustmentLog['type']): string {
  switch (type) {
    case 'new_cost_batch':
      return 'Separate Cost Batch (FIFO)';
    case 'weighted_avg_cost':
      return 'Weighted Avg Cost Blend';
    case 'price_adjustment':
      return 'Price / Rate Adjustment';
    case 'purchase_restock':
      return 'Purchase Rate / Restock';
    case 'stock_adjustment':
      return 'Stock Qty Adjustment';
    case 'manual_edit':
      return 'Inventory Manual Edit';
    case 'sales_return':
      return 'Customer Sales Return';
    case 'supplier_return':
      return 'Supplier Purchase Return';
    case 'godown_transfer':
      return 'Godown Stock Transfer';
    default:
      return 'Adjustment';
  }
}

export const ItemHistoryView: React.FC<ItemHistoryViewProps> = ({
  inventory = [],
  purchases = [],
  invoices = [],
  consignments = [],
  usedPhones = [],
  settings,
  initialSelectedProductId,
  onClearInitialSelection,
  onSaveInventoryItem,
  onViewInvoice,
  canEditPrices = true,
  canViewProfitCost = true,
}) => {
  const cur = settings.currency || 'BHD';

  // Search & Selection State
  const [searchQuery, setSearchQuery] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'has_adjustments' | 'has_sales' | 'has_returns' | 'in_stock'>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  // Timeline Filters inside Selected Item View
  const [eventTab, setEventTab] = useState<'ALL' | HistoryEventType>('ALL');
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Price & Cost Adjustment Modal State
  const [isPriceModalOpen, setIsPriceModalOpen] = useState(false);
  const [priceAdjustMode, setPriceAdjustMode] = useState<'batch' | 'blend' | 'direct'>('batch');
  const [oldBatchQtyInput, setOldBatchQtyInput] = useState<string>('0');
  const [oldBatchCostInput, setOldBatchCostInput] = useState<string>('0');
  const [newBatchQtyInput, setNewBatchQtyInput] = useState<string>('0');
  const [newBatchCostInput, setNewBatchCostInput] = useState<string>('0');
  const [newBatchTotalCostInput, setNewBatchTotalCostInput] = useState<string>('0');
  const [newBatchTotalSellInput, setNewBatchTotalSellInput] = useState<string>('0');
  const [addNewBatchToStock, setAddNewBatchToStock] = useState<boolean>(true);
  const [directNewBuyPrice, setDirectNewBuyPrice] = useState<string>('0');
  const [directNewSellPrice, setDirectNewSellPrice] = useState<string>('0');
  const [blendNewSellPrice, setBlendNewSellPrice] = useState<string>('0');
  const [priceAdjustReason, setPriceAdjustReason] = useState<string>('Separate FIFO batch added — old batch cost preserved');

  // Stock & Return Adjustment Modal State
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [stockAdjustAction, setStockAdjustAction] = useState<'sales_return' | 'supplier_return' | 'add_stock' | 'remove_stock' | 'set_exact'>('sales_return');
  const [stockAdjustQty, setStockAdjustQty] = useState<string>('1');
  const [stockAdjustRef, setStockAdjustRef] = useState<string>('');
  const [stockAdjustReason, setStockAdjustReason] = useState<string>('');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Build Unified Catalog across Inventory, Purchases, Invoices, Consignments, Used Phones
  const catalogEntries = useMemo<CatalogEntry[]>(() => {
    const map = new Map<string, CatalogEntry>();

    const normalizeKey = (productId?: string, name?: string): string => {
      if (productId) {
        const invMatch = inventory.find((i) => i.id === productId);
        if (invMatch) return `id:${invMatch.id}`;
      }
      const cleanName = (name || '').trim().toLowerCase();
      if (cleanName) {
        const byName = inventory.find((i) => i.name.trim().toLowerCase() === cleanName);
        if (byName) return `id:${byName.id}`;
        return `name:${cleanName}`;
      }
      return productId ? `id:${productId}` : 'name:unknown';
    };

    const ensureEntry = (
      key: string,
      seed: { name: string; brand?: string; category?: string; barcode?: string; buyPrice?: number; sellPrice?: number; date?: string }
    ): CatalogEntry => {
      const existing = map.get(key);
      if (existing) return existing;
      const entry: CatalogEntry = {
        key,
        name: seed.name || 'Unnamed Item',
        brand: seed.brand || 'General',
        category: seed.category || 'Other',
        barcode: seed.barcode || '',
        inventoryItem: null,
        currentStock: 0,
        currentBuyPrice: seed.buyPrice || 0,
        currentSellPrice: seed.sellPrice || 0,
        imeis: [],
        purchasesCount: 0,
        totalPurchasedQty: 0,
        totalPurchasedCost: 0,
        weightedAvgPurchaseCost: 0,
        salesCount: 0,
        totalSoldQty: 0,
        totalSalesRevenue: 0,
        totalSalesProfit: 0,
        adjustmentsCount: 0,
        returnsCount: 0,
        totalReturnedQty: 0,
        events: [],
        adjustmentLogs: [],
        lastActivityDate: seed.date || new Date(0).toISOString(),
      };
      map.set(key, entry);
      return entry;
    };

    // 1. Seed all current Inventory items
    inventory.forEach((inv) => {
      const key = `id:${inv.id}`;
      const entry = ensureEntry(key, {
        name: inv.name,
        brand: inv.brand,
        category: inv.category,
        barcode: inv.barcode,
        buyPrice: inv.buyPrice,
        sellPrice: inv.sellPrice,
        date: inv.updatedAt || inv.createdAt,
      });
      entry.inventoryItem = inv;
      entry.currentStock = Number(inv.stockQuantity) || 0;
      entry.currentBuyPrice = Number(inv.buyPrice) || 0;
      entry.currentSellPrice = Number(inv.sellPrice) || 0;
      entry.imeis = Array.isArray(inv.imeiList) ? [...inv.imeiList] : [];
      entry.lastActivityDate = inv.updatedAt || inv.createdAt || entry.lastActivityDate;

      // Add recorded adjustment logs
      if (Array.isArray(inv.adjustmentHistory)) {
        inv.adjustmentHistory.forEach((log) => {
          entry.adjustmentLogs.push(log);
          const isReturnLog = log.type === 'sales_return' || log.type === 'supplier_return';
          const deltaQty = (Number(log.newStockQty) || 0) - (Number(log.previousStockQty) || 0);

          if (isReturnLog) {
            const retQty = Math.abs(deltaQty) || 1;
            entry.returnsCount += 1;
            entry.totalReturnedQty += retQty;
            entry.events.push({
              id: `ret-${log.id}`,
              date: log.date,
              type: 'RETURN',
              subTypeLabel: getAdjustmentLabel(log.type),
              referenceNo: log.referenceId || '-',
              partyName: log.type === 'sales_return' ? 'Customer Return' : 'Supplier Return',
              qtyChange: deltaQty,
              qtyDisplay: log.type === 'sales_return' ? `+${retQty} pcs` : `-${retQty} pcs`,
              buyRate: log.newBuyPrice,
              sellRate: log.newSellPrice,
              totalAmount: null,
              profitAmount: null,
              notes: log.reason || getAdjustmentLabel(log.type),
              adjustmentLog: log,
            });
          } else {
            const isPriceType =
              log.type === 'new_cost_batch' ||
              log.type === 'price_adjustment' ||
              log.type === 'weighted_avg_cost' ||
              log.previousBuyPrice !== log.newBuyPrice ||
              log.previousSellPrice !== log.newSellPrice;

            entry.adjustmentsCount += 1;
            const rateDetail =
              log.oldBatchQty !== undefined && log.newBatchQty !== undefined
                ? `Old: ${log.oldBatchQty}pcs × ${(log.oldBatchCost || 0).toFixed(3)} (Tot: ${(log.oldBatchQty * (log.oldBatchCost || 0)).toFixed(3)}) + New: ${log.newBatchQty}pcs × ${(log.newBatchCost || 0).toFixed(3)} (Tot: ${(log.newBatchQty * (log.newBatchCost || 0)).toFixed(3)})`
                : '';

            const displayBuyRate =
              log.type === 'new_cost_batch' && log.newBatchCost !== undefined
                ? log.newBatchCost
                : log.newBuyPrice;
            const displayBatchTotal =
              log.type === 'new_cost_batch' && log.newBatchQty !== undefined && log.newBatchCost !== undefined
                ? +(log.newBatchQty * log.newBatchCost).toFixed(3)
                : null;

            entry.events.push({
              id: `adj-${log.id}`,
              date: log.date,
              type: isPriceType ? 'PRICE_ADJUST' : 'STOCK_ADJUST',
              subTypeLabel: getAdjustmentLabel(log.type),
              referenceNo: log.referenceId || '-',
              partyName: log.adjustedBy || 'Shop Admin',
              qtyChange: deltaQty,
              qtyDisplay:
                deltaQty !== 0
                  ? `${deltaQty > 0 ? '+' : ''}${deltaQty} pcs (${log.previousStockQty}->${log.newStockQty})`
                  : log.type === 'new_cost_batch' && log.newBatchQty
                  ? `${log.newBatchQty} pcs batch`
                  : `${log.newStockQty} pcs`,
              buyRate: displayBuyRate,
              sellRate: log.newSellPrice,
              totalAmount: displayBatchTotal,
              profitAmount: null,
              notes: [
                log.previousBuyPrice !== log.newBuyPrice
                  ? `Active Cost: ${log.previousBuyPrice.toFixed(3)} -> ${log.newBuyPrice.toFixed(3)}`
                  : '',
                log.previousSellPrice !== log.newSellPrice
                  ? `Active Sell: ${log.previousSellPrice.toFixed(3)} -> ${log.newSellPrice.toFixed(3)}`
                  : '',
                rateDetail,
                log.reason || '',
              ]
                .filter(Boolean)
                .join(' | '),
              adjustmentLog: log,
            });
          }

          if (new Date(log.date).getTime() > new Date(entry.lastActivityDate).getTime()) {
            entry.lastActivityDate = log.date;
          }
        });
      }
    });

    // 2. Match Purchase Bills (Stock-In)
    purchases.forEach((pur) => {
      (pur.items || []).forEach((pItem, idx) => {
        if (!pItem.productName?.trim()) return;
        const key = normalizeKey(pItem.productId, pItem.productName);
        const entry = ensureEntry(key, {
          name: pItem.productName.trim(),
          brand: pItem.brand,
          category: pItem.category,
          barcode: pItem.barcode,
          buyPrice: pItem.buyPrice,
          sellPrice: pItem.sellPrice,
          date: pur.date,
        });
        const qty = Math.max(1, Number(pItem.quantity) || 1);
        const unitCost = Number(pItem.buyPrice) || 0;
        const lineTotal = Number(pItem.totalCost) || +(qty * unitCost).toFixed(3);

        entry.purchasesCount += 1;
        entry.totalPurchasedQty += qty;
        entry.totalPurchasedCost += lineTotal;
        entry.imeis = Array.from(new Set([...entry.imeis, ...(pItem.imeis || [])]));

        entry.events.push({
          id: `pur-${pur.id}-${idx}`,
          date: pur.date || pur.createdAt,
          type: 'PURCHASE',
          subTypeLabel: 'Supplier Purchase',
          referenceNo: pur.billNumber || pur.supplierInvoiceNo || pur.id,
          partyName: pur.supplierName || 'General Supplier',
          partyPhone: pur.supplierPhone,
          qtyChange: qty,
          qtyDisplay: `+${qty} pcs`,
          buyRate: unitCost,
          sellRate: Number(pItem.sellPrice) || null,
          totalAmount: lineTotal,
          profitAmount: null,
          notes: [
            pItem.batchNo ? `Batch: ${pItem.batchNo}` : '',
            pItem.imeis && pItem.imeis.length > 0 ? `IMEI: ${pItem.imeis.join(', ')}` : '',
            `Status: ${pur.paymentStatus}`,
          ]
            .filter(Boolean)
            .join(' • '),
        });

        const purTime = new Date(pur.date || pur.createdAt).getTime();
        if (purTime > new Date(entry.lastActivityDate).getTime()) {
          entry.lastActivityDate = pur.date || pur.createdAt;
        }
      });
    });

    // 3. Match Used Phone Purchases
    usedPhones.forEach((up) => {
      const fullName = `${up.brand} ${up.model}`.trim();
      const key = normalizeKey(up.inventoryProductId, fullName);
      const entry = ensureEntry(key, {
        name: fullName,
        brand: up.brand,
        category: 'Smartphones',
        buyPrice: up.buyPrice,
        sellPrice: up.expectedSellPrice || up.buyPrice,
        date: up.date,
      });
      entry.purchasesCount += 1;
      entry.totalPurchasedQty += 1;
      entry.totalPurchasedCost += Number(up.buyPrice) || 0;
      if (up.imei1 && !entry.imeis.includes(up.imei1)) entry.imeis.push(up.imei1);

      entry.events.push({
        id: `uph-${up.id}`,
        date: up.date || up.createdAt,
        type: 'PURCHASE',
        subTypeLabel: 'Used Phone Buy / Trade-In',
        referenceNo: up.id,
        partyName: up.sellerName || 'Walk-in Seller',
        partyPhone: up.sellerPhone,
        qtyChange: 1,
        qtyDisplay: '+1 pc',
        buyRate: Number(up.buyPrice) || 0,
        sellRate: Number(up.expectedSellPrice) || null,
        totalAmount: Number(up.buyPrice) || 0,
        profitAmount: null,
        notes: `IMEI: ${up.imei1}${up.storage ? ` • ${up.storage}` : ''}`,
      });
    });

    // 4. Match Consignment Intakes & Returns
    consignments.forEach((csg) => {
      const fullName = `${csg.brand} ${csg.model}`.trim();
      const key = normalizeKey(csg.inventoryItemId, fullName);
      const entry = ensureEntry(key, {
        name: fullName,
        brand: csg.brand,
        category: csg.category,
        barcode: csg.barcode,
        buyPrice: csg.agreedPayoutPrice,
        sellPrice: csg.targetSellingPrice,
        date: csg.date,
      });
      const qty = Math.max(1, Number(csg.quantity) || 1);
      entry.purchasesCount += 1;
      entry.totalPurchasedQty += qty;
      entry.totalPurchasedCost += qty * (Number(csg.agreedPayoutPrice) || 0);
      if (csg.imei1 && !entry.imeis.includes(csg.imei1)) entry.imeis.push(csg.imei1);

      entry.events.push({
        id: `csg-in-${csg.id}`,
        date: csg.date || csg.createdAt,
        type: 'PURCHASE',
        subTypeLabel: 'Consignment Intake',
        referenceNo: csg.voucherNo,
        partyName: csg.consignorName,
        partyPhone: csg.consignorPhone,
        qtyChange: qty,
        qtyDisplay: `+${qty} pcs`,
        buyRate: Number(csg.agreedPayoutPrice) || 0,
        sellRate: Number(csg.targetSellingPrice) || 0,
        totalAmount: +(qty * (Number(csg.agreedPayoutPrice) || 0)).toFixed(3),
        profitAmount: null,
        notes: `IMEI/Code: ${csg.imei1} • Agreed Payout Rate`,
      });

      const retQty = Number(csg.returnedQuantity) || (csg.status === 'returned' ? qty : 0);
      if (retQty > 0) {
        entry.returnsCount += 1;
        entry.totalReturnedQty += retQty;
        entry.events.push({
          id: `csg-ret-${csg.id}`,
          date: csg.returnDate || csg.updatedAt || csg.date,
          type: 'RETURN',
          subTypeLabel: 'Consignment Returned to Owner',
          referenceNo: csg.voucherNo,
          partyName: csg.consignorName,
          partyPhone: csg.consignorPhone,
          qtyChange: -retQty,
          qtyDisplay: `-${retQty} pcs`,
          buyRate: Number(csg.agreedPayoutPrice) || 0,
          sellRate: null,
          totalAmount: +(retQty * (Number(csg.agreedPayoutPrice) || 0)).toFixed(3),
          profitAmount: null,
          notes: csg.returnReason || csg.returnNotes || 'Returned unsold to consignor',
        });
      }
    });

    // 5. Match Sales Invoices
    invoices.forEach((inv) => {
      (inv.items || []).forEach((sItem, idx) => {
        if (sItem.isService) return;
        const key = normalizeKey(sItem.productId, sItem.productName);
        const entry = ensureEntry(key, {
          name: sItem.productName || 'Sold Item',
          brand: sItem.brand || 'General',
          category: sItem.category || 'Other',
          buyPrice: sItem.buyPrice,
          sellPrice: sItem.sellPrice,
          date: inv.date,
        });
        const qty = Math.max(1, Number(sItem.quantity) || 1);
        const revenue = Number(sItem.lineTotal) || +(qty * (Number(sItem.sellPrice) || 0)).toFixed(3);
        const profit = typeof sItem.profit === 'number'
          ? sItem.profit
          : +(revenue - qty * (Number(sItem.buyPrice) || 0)).toFixed(3);

        entry.salesCount += 1;
        entry.totalSoldQty += qty;
        entry.totalSalesRevenue += revenue;
        entry.totalSalesProfit += profit;

        entry.events.push({
          id: `sale-${inv.id}-${idx}`,
          date: inv.date,
          type: 'SALE',
          subTypeLabel: sItem.isConsignment ? 'Consignment Sale (POS)' : 'Retail / POS Sale',
          referenceNo: inv.id,
          partyName: inv.customerName || 'Walk-in Customer',
          partyPhone: inv.customerPhone,
          qtyChange: -qty,
          qtyDisplay: `-${qty} pcs`,
          buyRate: Number(sItem.buyPrice) || 0,
          sellRate: Number(sItem.sellPrice) || 0,
          totalAmount: revenue,
          profitAmount: profit,
          notes: [
            `Pay: ${inv.paymentMethod} (${inv.paymentStatus})`,
            sItem.imeis && sItem.imeis.length > 0 ? `IMEI: ${sItem.imeis.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join(' • '),
          invoiceRef: inv,
        });

        const invTime = new Date(inv.date).getTime();
        if (invTime > new Date(entry.lastActivityDate).getTime()) {
          entry.lastActivityDate = inv.date;
        }
      });
    });

    // 6. Fallback initial stock purchase record if inventory item has stock > 0 or sold qty > 0 but 0 purchase bill entries
    const list = Array.from(map.values()).map((entry) => {
      if (entry.inventoryItem && entry.purchasesCount === 0) {
        const inv = entry.inventoryItem;
        const estimatedInitialQty = Math.max(
          0,
          entry.currentStock + entry.totalSoldQty -
            entry.adjustmentLogs.reduce((acc, log) => {
              const delta = (Number(log.newStockQty) || 0) - (Number(log.previousStockQty) || 0);
              return acc + delta;
            }, 0)
        );
        if (estimatedInitialQty > 0 || inv.createdAt) {
          const initQty = estimatedInitialQty > 0 ? estimatedInitialQty : inv.stockQuantity;
          const unitCost = Number(inv.buyPrice) || 0;
          if (initQty > 0) {
            entry.totalPurchasedQty = initQty;
            entry.totalPurchasedCost = +(initQty * unitCost).toFixed(3);
            entry.events.push({
              id: `init-${inv.id}`,
              date: inv.createdAt || new Date().toISOString(),
              type: 'PURCHASE',
              subTypeLabel: 'Opening / Direct Inventory Entry',
              referenceNo: inv.barcode || inv.id,
              partyName: inv.consignorName || 'Direct Inventory Stock-In',
              qtyChange: initQty,
              qtyDisplay: `+${initQty} pcs`,
              buyRate: unitCost,
              sellRate: Number(inv.sellPrice) || 0,
              totalAmount: +(initQty * unitCost).toFixed(3),
              profitAmount: null,
              notes: 'Recorded directly via Inventory Stock-In',
            });
          }
        }
      }

      entry.weightedAvgPurchaseCost =
        entry.totalPurchasedQty > 0
          ? +(entry.totalPurchasedCost / entry.totalPurchasedQty).toFixed(3)
          : entry.currentBuyPrice;

      // Sort adjustments newest first
      entry.adjustmentLogs.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );

      return entry;
    });

    // Sort catalog entries by most recent activity
    list.sort(
      (a, b) =>
        new Date(b.lastActivityDate).getTime() - new Date(a.lastActivityDate).getTime()
    );

    return list;
  }, [inventory, purchases, invoices, consignments, usedPhones]);

  // Apply initialSelectedProductId from Inventory navigation
  useEffect(() => {
    if (initialSelectedProductId) {
      const targetKey = `id:${initialSelectedProductId}`;
      const found = catalogEntries.find(
        (e) => e.key === targetKey || e.inventoryItem?.id === initialSelectedProductId
      );
      if (found) {
        setSelectedKey(found.key);
        setSearchQuery(found.name);
        setEventTab('ALL');
      }
      if (onClearInitialSelection) onClearInitialSelection();
    }
  }, [initialSelectedProductId, catalogEntries, onClearInitialSelection]);

  // Auto-select first item if none selected yet and catalog has items
  useEffect(() => {
    if (!selectedKey && catalogEntries.length > 0 && !initialSelectedProductId) {
      setSelectedKey(catalogEntries[0].key);
    }
  }, [catalogEntries, selectedKey, initialSelectedProductId]);

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogEntries.filter((entry) => {
      if (catalogFilter === 'has_adjustments' && entry.adjustmentsCount === 0) return false;
      if (catalogFilter === 'has_sales' && entry.totalSoldQty === 0) return false;
      if (catalogFilter === 'has_returns' && entry.returnsCount === 0) return false;
      if (catalogFilter === 'in_stock' && entry.currentStock <= 0) return false;

      if (!q) return true;
      const matchesName = entry.name.toLowerCase().includes(q);
      const matchesBrand = entry.brand.toLowerCase().includes(q);
      const matchesCategory = entry.category.toLowerCase().includes(q);
      const matchesBarcode = entry.barcode.toLowerCase().includes(q);
      const matchesImei = entry.imeis.some((im) => im.toLowerCase().includes(q));
      const matchesEvent = entry.events.some(
        (ev) =>
          ev.referenceNo.toLowerCase().includes(q) ||
          ev.partyName.toLowerCase().includes(q)
      );
      return (
        matchesName ||
        matchesBrand ||
        matchesCategory ||
        matchesBarcode ||
        matchesImei ||
        matchesEvent
      );
    });
  }, [catalogEntries, searchQuery, catalogFilter]);

  const selectedEntry = useMemo(() => {
    if (!selectedKey) return null;
    return catalogEntries.find((e) => e.key === selectedKey) || null;
  }, [catalogEntries, selectedKey]);

  const selectedActiveBatches = useMemo(() => {
    if (!selectedEntry?.inventoryItem) return [];
    return getActiveCostBatches(selectedEntry.inventoryItem);
  }, [selectedEntry]);

  const selectedBatchTotals = useMemo(() => {
    if (!selectedEntry) {
      return { totalQty: 0, totalBuyCost: 0, totalSellValue: 0, totalExpectedProfit: 0 };
    }
    if (selectedActiveBatches.length === 0) {
      const qty = Math.max(0, selectedEntry.currentStock || 0);
      const totalBuy = +(qty * (selectedEntry.currentBuyPrice || 0)).toFixed(3);
      const totalSell = +(qty * (selectedEntry.currentSellPrice || 0)).toFixed(3);
      return {
        totalQty: qty,
        totalBuyCost: totalBuy,
        totalSellValue: totalSell,
        totalExpectedProfit: +(totalSell - totalBuy).toFixed(3),
      };
    }
    const totalQty = selectedActiveBatches.reduce((s, b) => s + b.remainingQty, 0);
    const totalBuyCost = +selectedActiveBatches
      .reduce((s, b) => s + b.remainingQty * b.buyPrice, 0)
      .toFixed(3);
    const totalSellValue = +selectedActiveBatches
      .reduce((s, b) => s + b.remainingQty * (b.sellPrice ?? selectedEntry.currentSellPrice ?? 0), 0)
      .toFixed(3);
    return {
      totalQty,
      totalBuyCost,
      totalSellValue,
      totalExpectedProfit: +(totalSellValue - totalBuyCost).toFixed(3),
    };
  }, [selectedActiveBatches, selectedEntry]);

  const filteredEvents = useMemo(() => {
    if (!selectedEntry) return [];
    const list = selectedEntry.events.filter((ev) => {
      if (eventTab !== 'ALL' && ev.type !== eventTab) return false;
      const evIso = (ev.date || '').slice(0, 10);
      if (dateFrom && evIso < dateFrom) return false;
      if (dateTo && evIso > dateTo) return false;
      return true;
    });
    list.sort((a, b) => {
      const ta = new Date(a.date).getTime() || 0;
      const tb = new Date(b.date).getTime() || 0;
      return sortOrder === 'newest' ? tb - ta : ta - tb;
    });
    return list;
  }, [selectedEntry, eventTab, dateFrom, dateTo, sortOrder]);

  // Open Price & Cost Adjustment Modal with Smart Pre-Fill
  const openPriceAdjustmentModal = (entry: CatalogEntry, defaultMode: 'batch' | 'blend' | 'direct' = 'batch') => {
    const purchaseEvents = entry.events
      .filter((e) => e.type === 'PURCHASE' && (e.buyRate || 0) > 0)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const latestRestock = entry.adjustmentLogs.find((l) => l.type === 'purchase_restock');

    let initialNewQty = 1;
    let initialNewBuy = entry.currentBuyPrice;

    if (defaultMode === 'batch') {
      setOldBatchQtyInput(String(Math.max(0, entry.currentStock)));
      setOldBatchCostInput(entry.currentBuyPrice.toFixed(3));
      initialNewQty = 1;
      initialNewBuy = entry.currentBuyPrice;
      setNewBatchQtyInput('1');
      setNewBatchCostInput(entry.currentBuyPrice.toFixed(3));
      setAddNewBatchToStock(true);
    } else if (latestRestock && latestRestock.oldBatchQty !== undefined && latestRestock.newBatchQty !== undefined) {
      setOldBatchQtyInput(String(latestRestock.oldBatchQty));
      setOldBatchCostInput((latestRestock.oldBatchCost || 0).toFixed(3));
      initialNewQty = latestRestock.newBatchQty;
      initialNewBuy = latestRestock.newBatchCost || 0;
      setNewBatchQtyInput(String(latestRestock.newBatchQty));
      setNewBatchCostInput((latestRestock.newBatchCost || 0).toFixed(3));
      setAddNewBatchToStock(false);
    } else if (purchaseEvents.length >= 2) {
      const newest = purchaseEvents[0];
      const older = purchaseEvents[1];
      setOldBatchQtyInput(String(Math.max(1, older.qtyChange)));
      setOldBatchCostInput((older.buyRate || 0).toFixed(3));
      initialNewQty = Math.max(1, newest.qtyChange);
      initialNewBuy = newest.buyRate || 0;
      setNewBatchQtyInput(String(initialNewQty));
      setNewBatchCostInput(initialNewBuy.toFixed(3));
      setAddNewBatchToStock(false);
    } else {
      setOldBatchQtyInput(String(Math.max(0, entry.currentStock)));
      setOldBatchCostInput(entry.currentBuyPrice.toFixed(3));
      initialNewQty = 1;
      initialNewBuy = entry.currentBuyPrice;
      setNewBatchQtyInput('1');
      setNewBatchCostInput(entry.currentBuyPrice.toFixed(3));
      setAddNewBatchToStock(false);
    }

    setNewBatchTotalCostInput((initialNewQty * initialNewBuy).toFixed(3));
    setNewBatchTotalSellInput((initialNewQty * entry.currentSellPrice).toFixed(3));
    setDirectNewBuyPrice(entry.currentBuyPrice.toFixed(3));
    setDirectNewSellPrice(entry.currentSellPrice.toFixed(3));
    setBlendNewSellPrice(entry.currentSellPrice.toFixed(3));
    setPriceAdjustReason(
      defaultMode === 'batch'
        ? 'Separate FIFO batch added — existing stock keeps previous cost rate'
        : defaultMode === 'blend'
        ? 'Weighted average cost adjustment (previous rate + new purchase rate)'
        : 'Manual price & cost rate adjustment'
    );
    setPriceAdjustMode(defaultMode);
    setIsPriceModalOpen(true);
  };

  // Two-way Per-Pcs <-> Total Cost & Sell Price handlers for Separate Batch modal
  const handleBatchQtyChange = (val: string) => {
    setNewBatchQtyInput(val);
    const qty = Math.max(0, parseFloat(val) || 0);
    const unitBuy = Math.max(0, parseFloat(newBatchCostInput) || 0);
    const unitSell = Math.max(0, parseFloat(blendNewSellPrice) || 0);
    setNewBatchTotalCostInput((qty * unitBuy).toFixed(3));
    setNewBatchTotalSellInput((qty * unitSell).toFixed(3));
  };

  const handleBatchUnitBuyChange = (val: string) => {
    setNewBatchCostInput(val);
    const qty = Math.max(0, parseFloat(newBatchQtyInput) || 0);
    const unitBuy = Math.max(0, parseFloat(val) || 0);
    setNewBatchTotalCostInput((qty * unitBuy).toFixed(3));
  };

  const handleBatchTotalBuyChange = (val: string) => {
    setNewBatchTotalCostInput(val);
    const qty = Math.max(0, parseFloat(newBatchQtyInput) || 0);
    const totalBuy = Math.max(0, parseFloat(val) || 0);
    if (qty > 0) {
      setNewBatchCostInput((totalBuy / qty).toFixed(3));
    }
  };

  const handleBatchUnitSellChange = (val: string) => {
    setBlendNewSellPrice(val);
    const qty = Math.max(0, parseFloat(newBatchQtyInput) || 0);
    const unitSell = Math.max(0, parseFloat(val) || 0);
    setNewBatchTotalSellInput((qty * unitSell).toFixed(3));
  };

  const handleBatchTotalSellChange = (val: string) => {
    setNewBatchTotalSellInput(val);
    const qty = Math.max(0, parseFloat(newBatchQtyInput) || 0);
    const totalSell = Math.max(0, parseFloat(val) || 0);
    if (qty > 0) {
      setBlendNewSellPrice((totalSell / qty).toFixed(3));
    }
  };

  // Live Weighted Average Calculation
  const blendedCalc = useMemo(() => {
    const oldQ = Math.max(0, parseFloat(oldBatchQtyInput) || 0);
    const oldC = Math.max(0, parseFloat(oldBatchCostInput) || 0);
    const newQ = Math.max(0, parseFloat(newBatchQtyInput) || 0);
    const newC = Math.max(0, parseFloat(newBatchCostInput) || 0);
    const totalQ = oldQ + newQ;
    const oldVal = oldQ * oldC;
    const newVal = newQ * newC;
    const totalVal = oldVal + newVal;
    const avgCost = totalQ > 0 ? +(totalVal / totalQ).toFixed(3) : 0;
    return {
      oldQ,
      oldC,
      newQ,
      newC,
      totalQ,
      oldVal,
      newVal,
      totalVal,
      avgCost,
    };
  }, [oldBatchQtyInput, oldBatchCostInput, newBatchQtyInput, newBatchCostInput]);

  // Ensure an InventoryItem object exists so we can persist adjustmentHistory to localStorage + Firestore
  const resolveTargetInventoryItem = (entry: CatalogEntry): InventoryItem => {
    if (entry.inventoryItem) return entry.inventoryItem;
    const now = new Date().toISOString();
    return {
      id: entry.key.startsWith('id:') ? entry.key.slice(3) : `prod-hist-${Date.now()}`,
      name: entry.name,
      category: (entry.category as InventoryItem['category']) || 'Other',
      brand: entry.brand || 'General',
      buyPrice: entry.currentBuyPrice,
      sellPrice: entry.currentSellPrice,
      stockQuantity: entry.currentStock,
      description: '',
      barcode: entry.barcode || `${getShopFirstNameCodePrefix(settings?.shopName)}-${Math.floor(100000 + Math.random() * 900000)}`,
      imeiList: entry.imeis || [],
      soldImeiList: [],
      adjustmentHistory: [],
      createdAt: now,
      updatedAt: now,
    };
  };

  const showToast = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const handleSavePriceAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const targetItem = resolveTargetInventoryItem(selectedEntry);
    const now = new Date().toISOString();

    let nextBuyPrice = targetItem.buyPrice;
    let nextSellPrice = targetItem.sellPrice;
    let nextStockQty = targetItem.stockQuantity;
    let nextCostBatches = targetItem.costBatches;
    let logEntry: InventoryAdjustmentLog;

    if (priceAdjustMode === 'batch') {
      const newQty = Math.max(0, Math.round(parseFloat(newBatchQtyInput) || 0));
      const newCost = Math.max(0, +(parseFloat(newBatchCostInput) || 0).toFixed(3));
      const parsedSell = parseFloat(blendNewSellPrice);
      const batchSell =
        !isNaN(parsedSell) && parsedSell >= 0 ? +parsedSell.toFixed(3) : Number(targetItem.sellPrice) || 0;

      if (newQty <= 0) {
        showToast('Please enter New Batch Qty (at least 1 pc).');
        return;
      }

      const prevBatches = getActiveCostBatches(targetItem);
      const batchRes = appendNewCostBatch(targetItem, {
        qty: newQty,
        buyPrice: newCost,
        sellPrice: batchSell,
        source: 'adjustment',
        date: now,
        note: priceAdjustReason.trim() || `Batch rate ${newCost.toFixed(3)}`,
        addQtyToStock: addNewBatchToStock,
      });

      nextCostBatches = batchRes.nextCostBatches;
      nextBuyPrice = batchRes.nextBuyPrice;
      nextSellPrice = batchRes.nextSellPrice;
      nextStockQty = batchRes.nextStockQty;

      logEntry = {
        id: `ADJ-${Date.now()}`,
        date: now,
        type: 'new_cost_batch',
        previousBuyPrice: Number(targetItem.buyPrice) || 0,
        newBuyPrice: nextBuyPrice,
        previousSellPrice: Number(targetItem.sellPrice) || 0,
        newSellPrice: nextSellPrice,
        previousStockQty: Number(targetItem.stockQuantity) || 0,
        newStockQty: nextStockQty,
        oldBatchQty: prevBatches.reduce((s, b) => s + b.remainingQty, 0),
        oldBatchCost: Number(targetItem.buyPrice) || 0,
        newBatchQty: newQty,
        newBatchCost: newCost,
        reason:
          priceAdjustReason.trim() ||
          `Added separate FIFO Batch (${newQty} pcs @ Buy ${newCost.toFixed(3)}, Sell ${batchSell.toFixed(3)}) — previous batches stay untouched`,
        adjustedBy: 'Admin',
      };
    } else if (priceAdjustMode === 'blend') {
      if (blendedCalc.totalQ <= 0) return;
      nextBuyPrice = blendedCalc.avgCost;
      const parsedSell = parseFloat(blendNewSellPrice);
      nextSellPrice = !isNaN(parsedSell) && parsedSell >= 0 ? +parsedSell.toFixed(3) : targetItem.sellPrice;
      if (addNewBatchToStock && blendedCalc.newQ > 0) {
        nextStockQty = Number(targetItem.stockQuantity || 0) + blendedCalc.newQ;
      }
      nextCostBatches =
        nextStockQty > 0
          ? [
              {
                id: `BATCH-BLD-${Date.now().toString(36)}`,
                date: now,
                buyPrice: nextBuyPrice,
                sellPrice: nextSellPrice,
                initialQty: nextStockQty,
                remainingQty: nextStockQty,
                source: 'adjustment',
                note: 'Blended weighted average batch',
              },
            ]
          : [];
      logEntry = {
        id: `ADJ-${Date.now()}`,
        date: now,
        type: 'weighted_avg_cost',
        previousBuyPrice: Number(targetItem.buyPrice) || 0,
        newBuyPrice: nextBuyPrice,
        previousSellPrice: Number(targetItem.sellPrice) || 0,
        newSellPrice: nextSellPrice,
        previousStockQty: Number(targetItem.stockQuantity) || 0,
        newStockQty: nextStockQty,
        oldBatchQty: blendedCalc.oldQ,
        oldBatchCost: blendedCalc.oldC,
        newBatchQty: blendedCalc.newQ,
        newBatchCost: blendedCalc.newC,
        reason: priceAdjustReason.trim() || 'Weighted average cost rate adjustment',
        adjustedBy: 'Admin',
      };
    } else {
      const parsedBuy = parseFloat(directNewBuyPrice);
      const parsedSell = parseFloat(directNewSellPrice);
      nextBuyPrice = !isNaN(parsedBuy) && parsedBuy >= 0 ? +parsedBuy.toFixed(3) : targetItem.buyPrice;
      nextSellPrice = !isNaN(parsedSell) && parsedSell >= 0 ? +parsedSell.toFixed(3) : targetItem.sellPrice;
      if (Array.isArray(targetItem.costBatches) && targetItem.costBatches.length > 0) {
        let updatedFirstActive = false;
        nextCostBatches = targetItem.costBatches.map((b) => {
          if (!updatedFirstActive && b.remainingQty > 0) {
            updatedFirstActive = true;
            return { ...b, buyPrice: nextBuyPrice, sellPrice: nextSellPrice };
          }
          return b;
        });
      }
      logEntry = {
        id: `ADJ-${Date.now()}`,
        date: now,
        type: 'price_adjustment',
        previousBuyPrice: Number(targetItem.buyPrice) || 0,
        newBuyPrice: nextBuyPrice,
        previousSellPrice: Number(targetItem.sellPrice) || 0,
        newSellPrice: nextSellPrice,
        previousStockQty: Number(targetItem.stockQuantity) || 0,
        newStockQty: nextStockQty,
        reason: priceAdjustReason.trim() || 'Manual buy/sell price adjustment',
        adjustedBy: 'Admin',
      };
    }

    const updatedItem: InventoryItem = {
      ...targetItem,
      buyPrice: nextBuyPrice,
      sellPrice: nextSellPrice,
      stockQuantity: nextStockQty,
      ...(nextCostBatches ? { costBatches: nextCostBatches } : {}),
      adjustmentHistory: [logEntry, ...(targetItem.adjustmentHistory || [])],
      updatedAt: now,
    };

    await onSaveInventoryItem(updatedItem);
    setSelectedKey(`id:${updatedItem.id}`);
    setIsPriceModalOpen(false);
    if (priceAdjustMode === 'batch') {
      const activeCnt = getActiveCostBatches(updatedItem).length;
      showToast(
        `Added separate FIFO batch (#${activeCnt}) for "${updatedItem.name}" — Old batch cost (${cur} ${nextBuyPrice.toFixed(3)}) stays active first!`
      );
    } else {
      showToast(
        `Price & Cost adjusted for "${updatedItem.name}" — Buy: ${cur} ${nextBuyPrice.toFixed(3)}, Sell: ${cur} ${nextSellPrice.toFixed(3)}`
      );
    }
  };

  const handleSaveStockOrReturnAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const targetItem = resolveTargetInventoryItem(selectedEntry);
    const qtyNum = Math.max(0, Math.round(parseFloat(stockAdjustQty) || 0));
    const prevQty = Number(targetItem.stockQuantity) || 0;
    let nextQty = prevQty;

    if (stockAdjustAction === 'sales_return' || stockAdjustAction === 'add_stock') {
      nextQty = prevQty + qtyNum;
    } else if (stockAdjustAction === 'supplier_return' || stockAdjustAction === 'remove_stock') {
      nextQty = Math.max(0, prevQty - qtyNum);
    } else if (stockAdjustAction === 'set_exact') {
      nextQty = qtyNum;
    }

    const now = new Date().toISOString();
    const logType: InventoryAdjustmentLog['type'] =
      stockAdjustAction === 'sales_return'
        ? 'sales_return'
        : stockAdjustAction === 'supplier_return'
        ? 'supplier_return'
        : 'stock_adjustment';

    const defaultReason =
      stockAdjustAction === 'sales_return'
        ? 'Customer sales return added back to stock'
        : stockAdjustAction === 'supplier_return'
        ? 'Returned defective/unsold stock to supplier'
        : stockAdjustAction === 'add_stock'
        ? 'Manual stock increase'
        : stockAdjustAction === 'remove_stock'
        ? 'Damaged / missing stock write-off'
        : 'Physical stock count audit adjustment';

    let batchUpdate: {
      nextCostBatches?: InventoryItem['costBatches'];
      nextBuyPrice: number;
      nextSellPrice: number;
      nextStockQty: number;
    } = {
      nextCostBatches: targetItem.costBatches,
      nextBuyPrice: Number(targetItem.buyPrice) || 0,
      nextSellPrice: Number(targetItem.sellPrice) || 0,
      nextStockQty: nextQty,
    };

    const delta = nextQty - prevQty;
    if (delta > 0) {
      batchUpdate = restoreStockToCostBatches(
        targetItem,
        delta,
        Number(targetItem.buyPrice) || 0,
        Number(targetItem.sellPrice) || 0,
        now,
        stockAdjustRef.trim() || undefined
      );
    } else if (delta < 0) {
      batchUpdate = deductFifoFromCostBatches(targetItem, Math.abs(delta), now);
    }

    const logEntry: InventoryAdjustmentLog = {
      id: `ADJ-${Date.now()}`,
      date: now,
      type: logType,
      previousBuyPrice: Number(targetItem.buyPrice) || 0,
      newBuyPrice: batchUpdate.nextBuyPrice,
      previousSellPrice: Number(targetItem.sellPrice) || 0,
      newSellPrice: batchUpdate.nextSellPrice,
      previousStockQty: prevQty,
      newStockQty: nextQty,
      referenceId: stockAdjustRef.trim() || undefined,
      reason: stockAdjustReason.trim() || defaultReason,
      adjustedBy: 'Admin',
    };

    const updatedItem: InventoryItem = {
      ...targetItem,
      buyPrice: batchUpdate.nextBuyPrice,
      sellPrice: batchUpdate.nextSellPrice,
      stockQuantity: nextQty,
      ...(batchUpdate.nextCostBatches ? { costBatches: batchUpdate.nextCostBatches } : {}),
      adjustmentHistory: [logEntry, ...(targetItem.adjustmentHistory || [])],
      updatedAt: now,
    };

    await onSaveInventoryItem(updatedItem);
    setSelectedKey(`id:${updatedItem.id}`);
    setIsStockModalOpen(false);
    setStockAdjustRef('');
    setStockAdjustReason('');
    showToast(`Recorded ${getAdjustmentLabel(logType)} for "${updatedItem.name}" (Stock: ${prevQty} -> ${nextQty} pcs)`);
  };

  const handleDownloadItemExcel = (entry: CatalogEntry) => {
    const cur = settings.currency || 'BHD';
    const safeName = (entry.name || 'item').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    const eventsToExport = filteredEvents.length > 0 ? filteredEvents : entry.events;
    const batches = entry.inventoryItem ? getActiveCostBatches(entry.inventoryItem) : [];

    exportWorkbookToExcel({
      filename: `item-history-${safeName}`,
      sheets: [
        {
          name: 'Item Summary',
          title: `${settings.shopName || 'Quick Line Phone Accessories'} - Item History & Stock Report`,
          subtitle: `${entry.name} | Brand: ${entry.brand || '-'} | Category: ${entry.category || '-'} | Barcode: ${entry.barcode || '-'}`,
          headers: ['Metric', 'Value'],
          rows: [
            ['Product Name', entry.name],
            ['Brand', entry.brand || '-'],
            ['Category', entry.category || '-'],
            ['Barcode / SKU', entry.barcode || '-'],
            ['Current Stock (pcs)', entry.currentStock],
            ...(canViewProfitCost ? [[`Current Buy Cost (${cur})`, Number(entry.currentBuyPrice.toFixed(3))]] : []),
            [`Current Sell Price (${cur})`, Number(entry.currentSellPrice.toFixed(3))],
            ['Total Purchased (pcs)', entry.totalPurchasedQty],
            ...(canViewProfitCost ? [[`Total Purchase Cost (${cur})`, Number(entry.totalPurchasedCost.toFixed(3))]] : []),
            ['Total Sold (pcs)', entry.totalSoldQty],
            [`Total Sales Revenue (${cur})`, Number(entry.totalSalesRevenue.toFixed(3))],
            ...(canViewProfitCost ? [[`Total Profit (${cur})`, Number(entry.totalSalesProfit.toFixed(3))]] : []),
            ['Total Returned (pcs)', entry.totalReturnedQty],
            ['Adjustments Count', entry.adjustmentsCount],
            ['Tracked IMEIs', entry.imeis.join(', ')],
          ],
        },
        {
          name: 'History Timeline',
          headers: [
            '#',
            'Date & Time',
            'Type',
            'Sub-Type',
            'Ref / Bill / Inv',
            'Party',
            'Qty Change',
            ...(canViewProfitCost ? [`Cost (${cur})`] : []),
            `Sell (${cur})`,
            `Total (${cur})`,
            ...(canViewProfitCost ? [`Profit (${cur})`] : []),
            'Notes',
          ],
          rows: eventsToExport.map((ev, idx) => [
            idx + 1,
            formatDateTime(ev.date),
            ev.type,
            ev.subTypeLabel,
            ev.referenceNo,
            `${ev.partyName}${ev.partyPhone ? ` (${ev.partyPhone})` : ''}`,
            ev.qtyDisplay,
            ...(canViewProfitCost ? [ev.buyRate !== null ? Number(ev.buyRate.toFixed(3)) : ''] : []),
            ev.sellRate !== null ? Number(ev.sellRate.toFixed(3)) : '',
            ev.totalAmount !== null ? Number(ev.totalAmount.toFixed(3)) : '',
            ...(canViewProfitCost ? [ev.profitAmount !== null ? Number(ev.profitAmount.toFixed(3)) : ''] : []),
            ev.notes || '',
          ]),
        },
        ...(canViewProfitCost && batches.length > 0
          ? [
              {
                name: 'Active FIFO Batches',
                headers: ['Batch #', 'Qty Left', `Per Pcs Buy (${cur})`, `Total Buy Cost (${cur})`, `Per Pcs Sell (${cur})`, `Total Sell Value (${cur})`, `Expected Profit (${cur})`],
                rows: batches.map((b, idx) => {
                  const sell = entry.currentSellPrice;
                  const buy = Number(b.buyPrice) || 0;
                  const qty = Number(b.remainingQty) || 0;
                  return [
                    idx + 1,
                    qty,
                    Number(buy.toFixed(3)),
                    Number((buy * qty).toFixed(3)),
                    Number(sell.toFixed(3)),
                    Number((sell * qty).toFixed(3)),
                    Number(((sell - buy) * qty).toFixed(3)),
                  ];
                }),
              },
            ]
          : []),
      ],
    });
  };

  // Download Branded A4 Landscape PDF Report for the Searched/Selected Item
  const handleDownloadItemPdf = async (entry: CatalogEntry) => {
    setIsGeneratingPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const logoDataUrl = await loadLogoAsDataUrl(settings.logoUrl);

      // Navy Header Banner
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 34, 'F');

      if (logoDataUrl) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(10, 4.5, 24, 24, 2, 2, 'F');
          doc.addImage(logoDataUrl, 'PNG', 11, 5.5, 22, 22);
        } catch {
          // skip logo if invalid
        }
      }

      const textStartX = logoDataUrl ? 38 : 12;
      const cleanShopName = sanitizePdfText(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase() || 'QUICK LINE PHONE ACCESSORIES';
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text(cleanShopName, textStartX, 11.5);

      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(203, 213, 225);
      doc.text(
        `CR: ${sanitizePdfText(settings.crNumber || '94103-1')}${settings.vatAccountNumber ? ` | VAT TRN: ${sanitizePdfText(settings.vatAccountNumber)}` : ''} | Tel: ${sanitizePdfText(settings.phone || '')}`,
        textStartX,
        17.5
      );
      const cleanAddress = sanitizePdfText(settings.address);
      if (cleanAddress) {
        doc.text(cleanAddress.slice(0, 95), textStartX, 22.5);
      }
      const cleanEmail = sanitizePdfText(settings.email);
      if (cleanEmail) {
        doc.text(`Email: ${cleanEmail}`, textStartX, 27.5);
      }

      // Report Title (Right)
      doc.setTextColor(251, 191, 36);
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('ITEM HISTORY & PRICE REPORT', pageWidth - 12, 12, { align: 'right' });

      doc.setTextColor(226, 232, 240);
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.text(`Generated: ${sanitizePdfText(formatDateTime(new Date().toISOString()))}`, pageWidth - 12, 18, { align: 'right' });
      doc.text(`Filter: ${eventTab === 'ALL' ? 'Complete Lifecycle' : sanitizePdfText(eventTab)}`, pageWidth - 12, 23, { align: 'right' });

      // Item Info Box
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(12, 38, pageWidth - 24, 18, 2, 2, 'FD');

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(sanitizePdfText(entry.name).slice(0, 75), 16, 45);

      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Brand: ${sanitizePdfText(entry.brand)} | Category: ${sanitizePdfText(entry.category)}${entry.barcode ? ` | SKU/Barcode: ${sanitizePdfText(entry.barcode)}` : ''}`,
        16,
        51.5
      );

      const pdfActiveBatches = entry.inventoryItem ? getActiveCostBatches(entry.inventoryItem) : [];
      const pdfTotalStockCost =
        pdfActiveBatches.length > 0
          ? +pdfActiveBatches.reduce((s, b) => s + b.remainingQty * b.buyPrice, 0).toFixed(3)
          : +(entry.currentStock * entry.currentBuyPrice).toFixed(3);
      const pdfTotalStockSell =
        pdfActiveBatches.length > 0
          ? +pdfActiveBatches
              .reduce((s, b) => s + b.remainingQty * (b.sellPrice ?? entry.currentSellPrice), 0)
              .toFixed(3)
          : +(entry.currentStock * entry.currentSellPrice).toFixed(3);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        canViewProfitCost
          ? `Active Batch Cost: ${cur} ${entry.currentBuyPrice.toFixed(3)}/pc | Total Stock Cost: ${cur} ${pdfTotalStockCost.toFixed(3)}`
          : `Sell Price: ${cur} ${entry.currentSellPrice.toFixed(3)}/pc | Total Sell: ${cur} ${pdfTotalStockSell.toFixed(3)}`,
        pageWidth - 16,
        45,
        { align: 'right' }
      );
      doc.setTextColor(entry.currentStock > 0 ? 5 : 190, entry.currentStock > 0 ? 150 : 18, entry.currentStock > 0 ? 105 : 60);
      doc.text(
        canViewProfitCost
          ? `Left Stock: ${entry.currentStock} pcs (${pdfActiveBatches.length || 1} FIFO batch) | Total Sell Val: ${cur} ${pdfTotalStockSell.toFixed(3)}`
          : `Left Stock: ${entry.currentStock} pcs`,
        pageWidth - 16,
        51.5,
        { align: 'right' }
      );

      // KPI Boxes
      const boxY = 60;
      const kpis = [
        { label: 'PURCHASED', value: `${entry.totalPurchasedQty} pcs`, sub: canViewProfitCost ? `${cur} ${entry.totalPurchasedCost.toFixed(3)}` : 'Stock Batches', color: [37, 99, 235] as [number, number, number] },
        { label: 'SOLD QTY', value: `${entry.totalSoldQty} pcs`, sub: `${cur} ${entry.totalSalesRevenue.toFixed(3)}`, color: [5, 150, 105] as [number, number, number] },
        { label: 'ADJUSTMENTS', value: `${entry.adjustmentsCount} log(s)`, sub: 'Price & Stock', color: [217, 119, 6] as [number, number, number] },
        { label: 'RETURNS', value: `${entry.totalReturnedQty} pcs`, sub: `${entry.returnsCount} record(s)`, color: [225, 29, 72] as [number, number, number] },
        { label: 'LEFT IN STOCK', value: `${entry.currentStock} pcs`, sub: canViewProfitCost ? `Tot Cost: ${cur} ${pdfTotalStockCost.toFixed(3)}` : `Tot Sell: ${cur} ${pdfTotalStockSell.toFixed(3)}`, color: [30, 41, 59] as [number, number, number] },
        ...(canViewProfitCost
          ? [{ label: 'TOTAL PROFIT', value: `${cur} ${entry.totalSalesProfit.toFixed(3)}`, sub: `Exp Stock Profit: +${cur} ${(pdfTotalStockSell - pdfTotalStockCost).toFixed(3)}`, color: [79, 70, 229] as [number, number, number] }]
          : []),
      ];
      const boxW = (pageWidth - 24 - (kpis.length - 1) * 3) / kpis.length;

      kpis.forEach((k, idx) => {
        const x = 12 + idx * (boxW + 3);
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(226, 232, 240);
        doc.roundedRect(x, boxY, boxW, 17, 1.5, 1.5, 'FD');
        doc.setFontSize(7);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(100, 116, 139);
        doc.text(k.label, x + 3, boxY + 5);
        doc.setFontSize(9.5);
        doc.setTextColor(...k.color);
        doc.text(k.value, x + 3, boxY + 10.5);
        doc.setFontSize(7);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text(k.sub, x + 3, boxY + 14.8);
      });

      // Main History Timeline Table
      const eventsToExport = filteredEvents.length > 0 ? filteredEvents : entry.events;
      const bodyRows = eventsToExport.map((ev, idx) => [
        String(idx + 1),
        sanitizePdfText(formatDateTime(ev.date)),
        `${sanitizePdfText(ev.type)}\n${sanitizePdfText(ev.subTypeLabel)}`,
        sanitizePdfText(ev.referenceNo),
        sanitizePdfText(ev.partyName) + (ev.partyPhone ? `\n${sanitizePdfText(ev.partyPhone)}` : ''),
        sanitizePdfText(ev.qtyDisplay),
        ...(canViewProfitCost ? [ev.buyRate !== null ? ev.buyRate.toFixed(3) : '-'] : []),
        ev.sellRate !== null ? ev.sellRate.toFixed(3) : '-',
        ev.totalAmount !== null ? ev.totalAmount.toFixed(3) : '-',
        ...(canViewProfitCost ? [ev.profitAmount !== null ? ev.profitAmount.toFixed(3) : '-'] : []),
        sanitizePdfText(ev.notes) || '-',
      ]);

      autoTable(doc, {
        startY: 81,
        head: [[
          '#',
          'Date & Time',
          'Event Type',
          'Ref / Bill / Inv',
          'Supplier / Customer / By',
          'Qty Change',
          ...(canViewProfitCost ? [`Cost (${cur})`] : []),
          `Sell (${cur})`,
          `Total (${cur})`,
          ...(canViewProfitCost ? [`Profit (${cur})`] : []),
          'Notes / Price Changes',
        ]],
        body: bodyRows,
        theme: 'grid',
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontSize: 7.5,
          fontStyle: 'bold',
        },
        styles: {
          fontSize: 7.2,
          cellPadding: 1.8,
          overflow: 'linebreak',
          valign: 'middle',
        },
        columnStyles: canViewProfitCost
          ? {
              0: { cellWidth: 7, halign: 'center' },
              1: { cellWidth: 28 },
              2: { cellWidth: 28 },
              3: { cellWidth: 24 },
              4: { cellWidth: 32 },
              5: { cellWidth: 21, halign: 'center', fontStyle: 'bold' },
              6: { cellWidth: 18, halign: 'right' },
              7: { cellWidth: 18, halign: 'right' },
              8: { cellWidth: 20, halign: 'right' },
              9: { cellWidth: 20, halign: 'right' },
              10: { cellWidth: 57 },
            }
          : {
              0: { cellWidth: 7, halign: 'center' },
              1: { cellWidth: 30 },
              2: { cellWidth: 30 },
              3: { cellWidth: 26 },
              4: { cellWidth: 36 },
              5: { cellWidth: 22, halign: 'center', fontStyle: 'bold' },
              6: { cellWidth: 22, halign: 'right' },
              7: { cellWidth: 24, halign: 'right' },
              8: { cellWidth: 76 },
            },
        margin: { left: 12, right: 12 },
      });

      let finalY = (doc as any).lastAutoTable?.finalY || 140;

      // Active FIFO Cost Batches Table in PDF (Per Pcs + Total Cost/Sell)
      if (canViewProfitCost && pdfActiveBatches.length > 0) {
        if (finalY + 35 > pageHeight - 15) {
          doc.addPage();
          finalY = 14;
        } else {
          finalY += 8;
        }
        doc.setFontSize(9.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(
          'ACTIVE FIFO COST BATCHES (OLD COST & NEW COST SEPARATE — PER PCS & TOTAL)',
          12,
          finalY
        );

        autoTable(doc, {
          startY: finalY + 3,
          head: [[
            'Batch #',
            'Qty Left',
            `Per Pcs Buy (${cur})`,
            `Total Buy Cost (${cur})`,
            `Per Pcs Sell (${cur})`,
            `Total Sell Value (${cur})`,
            `Total Profit (${cur})`,
          ]],
          body: pdfActiveBatches.map((b, idx) => {
            const uSell = b.sellPrice ?? entry.currentSellPrice;
            const totBuy = +(b.remainingQty * b.buyPrice).toFixed(3);
            const totSell = +(b.remainingQty * uSell).toFixed(3);
            const totProfit = +(totSell - totBuy).toFixed(3);
            return [
              `Batch #${idx + 1} (${idx === 0 ? 'Sells Next' : 'Queued'})`,
              `${b.remainingQty} pcs`,
              b.buyPrice.toFixed(3),
              totBuy.toFixed(3),
              uSell.toFixed(3),
              totSell.toFixed(3),
              `+${totProfit.toFixed(3)}`,
            ];
          }),
          theme: 'grid',
          headStyles: {
            fillColor: [5, 150, 105],
            textColor: [255, 255, 255],
            fontSize: 7.5,
          },
          styles: { fontSize: 7.5, cellPadding: 1.8 },
          margin: { left: 12, right: 12 },
        });

        finalY = (doc as any).lastAutoTable?.finalY || finalY + 25;
      }

      // Dedicated Price & Cost Adjustment Audit Table (if adjustments exist)
      if (entry.adjustmentLogs.length > 0) {
        if (finalY + 35 > pageHeight - 15) {
          doc.addPage();
          finalY = 14;
        } else {
          finalY += 8;
        }
        doc.setFontSize(9.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(
          canViewProfitCost
            ? 'PRICE, BATCH COST (PER PCS & TOTAL) & STOCK ADJUSTMENT AUDIT LOG'
            : 'PRICE & STOCK ADJUSTMENT AUDIT LOG',
          12,
          finalY
        );

        autoTable(doc, {
          startY: finalY + 3,
          head: [[
            'Date & Time',
            'Adjustment Type',
            ...(canViewProfitCost ? ['Old Cost -> New Cost'] : []),
            'Old Sell -> New Sell',
            'Old Qty -> New Qty',
            ...(canViewProfitCost ? ['Batch Breakdown (Per Pcs & Total)'] : []),
            'Reason / Reference',
          ]],
          body: entry.adjustmentLogs.map((log) => [
            sanitizePdfText(formatDateTime(log.date)),
            sanitizePdfText(getAdjustmentLabel(log.type)),
            ...(canViewProfitCost ? [`${log.previousBuyPrice.toFixed(3)} -> ${log.newBuyPrice.toFixed(3)}`] : []),
            `${log.previousSellPrice.toFixed(3)} -> ${log.newSellPrice.toFixed(3)}`,
            `${log.previousStockQty} -> ${log.newStockQty} pcs`,
            ...(canViewProfitCost
              ? [
                  log.oldBatchQty !== undefined && log.newBatchQty !== undefined
                    ? `Old ${log.oldBatchQty}pcs x ${(log.oldBatchCost || 0).toFixed(3)} (Tot ${(log.oldBatchQty * (log.oldBatchCost || 0)).toFixed(3)}) + New ${log.newBatchQty}pcs x ${(log.newBatchCost || 0).toFixed(3)} (Tot ${(log.newBatchQty * (log.newBatchCost || 0)).toFixed(3)})`
                    : '-',
                ]
              : []),
            [log.referenceId ? `Ref: ${sanitizePdfText(log.referenceId)}` : '', sanitizePdfText(log.reason)].filter(Boolean).join(' | ') || '-',
          ]),
          theme: 'striped',
          headStyles: {
            fillColor: [180, 83, 9],
            textColor: [255, 255, 255],
            fontSize: 7.5,
          },
          styles: { fontSize: 7.2, cellPadding: 1.8 },
          margin: { left: 12, right: 12 },
        });
      }

      // Page Numbers Footer
      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `${cleanShopName} - Item History & Price Report`,
          12,
          pageHeight - 6
        );
        doc.text(`Page ${i} of ${totalPages}`, pageWidth - 12, pageHeight - 6, { align: 'right' });
      }

      const safeFile = entry.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
      doc.save(`Item_History_${safeFile}_${new Date().toISOString().slice(0, 10)}.pdf`);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="space-y-5 pb-16">
      {/* Status Toast */}
      {statusNotice && (
        <div className="bg-emerald-600 text-white px-4 py-3 rounded-2xl shadow-lg flex items-center justify-between gap-3 text-xs font-bold animate-in fade-in no-print">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusNotice}</span>
          </div>
          <button onClick={() => setStatusNotice(null)} className="text-emerald-100 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Header & Search Card (Hidden on Print) */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
              <History className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-black text-slate-900 tracking-tight">
                Item History, Returns &amp; Price Adjustment
              </h2>
              <p className="text-xs text-slate-500">
                Search any product to view purchases, stock/price adjustments, sales dates &amp; qty, returns, blend old &amp; new purchase rates, and download a PDF report.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200">
              Total Tracked Items: <strong className="text-slate-900">{catalogEntries.length}</strong>
            </span>
          </div>
        </div>

        {/* Live Search + Filter Pills */}
        <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="relative flex-1 max-w-2xl">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search item by Name, Brand, Category, Barcode/SKU, IMEI, Bill No, or Invoice No..."
                className="w-full pl-10 pr-9 py-2.5 text-xs bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
              {[
                { id: 'all', label: `All (${catalogEntries.length})` },
                { id: 'in_stock', label: 'In Stock' },
                { id: 'has_sales', label: 'With Sales' },
                { id: 'has_adjustments', label: 'Price/Stock Adjusted' },
                { id: 'has_returns', label: 'With Returns' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCatalogFilter(tab.id as any)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                    catalogFilter === tab.id
                      ? 'bg-white text-indigo-900 shadow-xs font-bold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Left Matching Items List + Right Complete Item History & Price Control */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Column: Matching Items Picker (Hidden on Print) */}
        <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden no-print">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
              Matched Items ({filteredCatalog.length})
            </span>
            <span className="text-[10.5px] text-slate-500 font-medium">Select an item</span>
          </div>

          {filteredCatalog.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              No items found matching "{searchQuery}".
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[540px] xl:max-h-[760px] overflow-y-auto">
              {filteredCatalog.map((entry) => {
                const isSelected = selectedEntry?.key === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      setSelectedKey(entry.key);
                      setEventTab('ALL');
                    }}
                    className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-indigo-50/90 border-l-4 border-l-indigo-600'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900 truncate">
                          {entry.name}
                        </div>
                        <div className="text-[10.5px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="font-semibold text-indigo-700">{entry.brand}</span>
                          <span>•</span>
                          <span>{entry.category}</span>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                          entry.currentStock > 0
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {entry.currentStock} left
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                      <div className="font-mono text-slate-700">
                        {canViewProfitCost && (
                          <>
                            Cost: <strong>{entry.currentBuyPrice.toFixed(3)}</strong>/pc{' '}
                            {entry.currentStock > 0 && (
                              <span className="text-slate-500">
                                (Tot:{' '}
                                {entry.inventoryItem
                                  ? getActiveCostBatches(entry.inventoryItem)
                                      .reduce((s, b) => s + b.remainingQty * b.buyPrice, 0)
                                      .toFixed(3)
                                  : (entry.currentStock * entry.currentBuyPrice).toFixed(3)}
                                )
                              </span>
                            )}{' '}
                            |{' '}
                          </>
                        )}
                        Sell: <strong className="text-indigo-700">{entry.currentSellPrice.toFixed(3)}</strong>/pc
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] font-bold">
                        <span className="px-1.5 py-0.2 rounded bg-blue-50 text-blue-700">
                          Buy:{entry.totalPurchasedQty}
                        </span>
                        <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700">
                          Sold:{entry.totalSoldQty}
                        </span>
                        {entry.adjustmentsCount > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-50 text-amber-700">
                            Adj:{entry.adjustmentsCount}
                          </span>
                        )}
                        {entry.totalReturnedQty > 0 && (
                          <span className="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700">
                            Ret:{entry.totalReturnedQty}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Selected Item Full Report & Price Controls */}
        <div className="xl:col-span-8">
          {!selectedEntry ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
              <Search className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-800">Select an item to view full history</h3>
              <p className="text-xs text-slate-500 mt-1">
                Search by item name on the left to view all purchase batches, price/stock adjustments, sales dates &amp; quantities, returns, and PDF downloads.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-6 space-y-5 print-container">
              {/* Printable Shop Letterhead Banner (shown cleanly on print) */}
              <div className="hidden print:flex items-center justify-between border-b-2 border-slate-900 pb-3 mb-2">
                <div className="flex items-center gap-3">
                  <img
                    src={settings.logoUrl || '/logo.jpg'}
                    alt="Logo"
                    className="w-14 h-14 object-contain rounded-lg border border-slate-200"
                  />
                  <div>
                    <h1 className="text-base font-black uppercase text-slate-900">
                      {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
                    </h1>
                    <p className="text-[11px] text-slate-600">
                      CR: {settings.crNumber || '94103-1'}
                      {settings.vatAccountNumber ? ` • VAT TRN: ${settings.vatAccountNumber}` : ''} • Tel: {settings.phone}
                    </p>
                    {settings.address && <p className="text-[10px] text-slate-500">{settings.address}</p>}
                  </div>
                </div>
                <div className="text-right">
                  <span className="px-2.5 py-1 rounded bg-slate-900 text-white text-[10px] font-black uppercase">
                    ITEM HISTORY REPORT
                  </span>
                  <div className="text-[10px] text-slate-500 mt-1">
                    Generated: {formatDateTime(new Date().toISOString())}
                  </div>
                </div>
              </div>

              {/* Selected Item Header & Actions */}
              <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {selectedEntry.category}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-slate-100 text-slate-700">
                      {selectedEntry.brand}
                    </span>
                    {selectedEntry.barcode && (
                      <span className="px-2 py-0.5 rounded-md text-[10.5px] font-mono font-bold bg-slate-100 text-slate-700 flex items-center gap-1">
                        <Barcode className="w-3 h-3 text-slate-500" />
                        {selectedEntry.barcode}
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg sm:text-xl font-black text-slate-900 leading-snug">
                    {selectedEntry.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-0.5">
                    {canViewProfitCost && (
                      <span>
                        Next Batch Buy:{' '}
                        <strong className="font-mono text-slate-900">
                          {formatCurrency(selectedEntry.currentBuyPrice, cur)}/pc
                        </strong>{' '}
                        <span className="font-mono text-[11px] text-slate-500">
                          (Stock Total: <strong className="text-slate-800">{formatCurrency(selectedBatchTotals.totalBuyCost, cur)}</strong>)
                        </span>
                      </span>
                    )}
                    <span>
                      Sell Rate:{' '}
                      <strong className="font-mono text-indigo-700">
                        {formatCurrency(selectedEntry.currentSellPrice, cur)}/pc
                      </strong>{' '}
                      <span className="font-mono text-[11px] text-indigo-500">
                        (Total: <strong className="text-indigo-800">{formatCurrency(selectedBatchTotals.totalSellValue, cur)}</strong>)
                      </span>
                    </span>
                    {canViewProfitCost && (
                      <span>
                        Expected Profit:{' '}
                        <strong className="font-mono text-emerald-700">
                          +{formatCurrency(selectedEntry.currentSellPrice - selectedEntry.currentBuyPrice, cur)}/pc
                        </strong>{' '}
                        <span className="font-mono text-[11px] text-emerald-600">
                          (Total: <strong>+{formatCurrency(selectedBatchTotals.totalExpectedProfit, cur)}</strong>)
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 no-print shrink-0">
                  {canEditPrices && (
                    <button
                      type="button"
                      onClick={() => openPriceAdjustmentModal(selectedEntry, 'batch')}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
                      title="Add separate FIFO cost batch (preserve previous batch cost) or blend/edit rates"
                    >
                      <Calculator className="w-4 h-4" />
                      <span>Adjust Price / Add Batch</span>
                    </button>
                  )}

                  {canEditPrices && (
                    <button
                      type="button"
                      onClick={() => {
                        setStockAdjustAction('sales_return');
                        setStockAdjustQty('1');
                        setStockAdjustRef('');
                        setStockAdjustReason('');
                        setIsStockModalOpen(true);
                      }}
                      className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                      title="Record a Sales Return, Supplier Return, or Manual Stock Adjustment"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Log Stock / Return</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownloadItemPdf(selectedEntry)}
                    disabled={isGeneratingPdf}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isGeneratingPdf ? 'Generating...' : 'Download PDF'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadItemExcel(selectedEntry)}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Download Excel (.xlsx)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print</span>
                  </button>
                </div>
              </div>

              {/* Summary KPI Cards */}
              <div className={`grid grid-cols-2 sm:grid-cols-3 ${canViewProfitCost ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-2.5`}>
                <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
                  <div className="text-[10px] font-bold uppercase text-blue-700">Purchased</div>
                  <div className="text-base font-black text-blue-950 mt-0.5">
                    {selectedEntry.totalPurchasedQty} pcs
                  </div>
                  {canViewProfitCost && (
                    <div className="text-[10.5px] font-mono text-blue-800">
                      {formatCurrency(selectedEntry.totalPurchasedCost, cur)}
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
                  <div className="text-[10px] font-bold uppercase text-emerald-700">Total Sold</div>
                  <div className="text-base font-black text-emerald-950 mt-0.5">
                    {selectedEntry.totalSoldQty} pcs
                  </div>
                  <div className="text-[10.5px] font-mono text-emerald-800">
                    {formatCurrency(selectedEntry.totalSalesRevenue, cur)}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
                  <div className="text-[10px] font-bold uppercase text-amber-800">Adjustments</div>
                  <div className="text-base font-black text-amber-950 mt-0.5">
                    {selectedEntry.adjustmentsCount} logs
                  </div>
                  <div className="text-[10.5px] text-amber-800">Price &amp; Stock</div>
                </div>

                <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
                  <div className="text-[10px] font-bold uppercase text-rose-700">Returns</div>
                  <div className="text-base font-black text-rose-950 mt-0.5">
                    {selectedEntry.totalReturnedQty} pcs
                  </div>
                  <div className="text-[10.5px] text-rose-800">
                    {selectedEntry.returnsCount} record(s)
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Stock Left</div>
                  <div className="text-base font-black text-slate-900 mt-0.5">
                    {selectedEntry.currentStock} pcs
                  </div>
                  {canViewProfitCost ? (
                    <div className="text-[10.5px] font-mono text-slate-700 font-semibold">
                      Tot Cost: {formatCurrency(selectedBatchTotals.totalBuyCost, cur)}
                    </div>
                  ) : (
                    <div className="text-[10.5px] font-mono text-slate-600">
                      Tot Sell: {formatCurrency(selectedBatchTotals.totalSellValue, cur)}
                    </div>
                  )}
                </div>

                {canViewProfitCost && (
                  <div className="p-3 rounded-xl bg-indigo-50/80 border border-indigo-200">
                    <div className="text-[10px] font-bold uppercase text-indigo-700">
                      {selectedActiveBatches.length > 1 ? 'Batch Rates (Old / New)' : 'Batch Rate & Profit'}
                    </div>
                    {selectedActiveBatches.length > 1 ? (
                      <div className="text-[11px] font-black font-mono text-indigo-950 mt-0.5 leading-tight">
                        Old: {selectedActiveBatches[0].buyPrice.toFixed(3)} | New:{' '}
                        {selectedActiveBatches[selectedActiveBatches.length - 1].buyPrice.toFixed(3)}
                      </div>
                    ) : (
                      <div className="text-sm font-black font-mono text-indigo-950 mt-0.5">
                        {formatCurrency(selectedEntry.currentBuyPrice, cur)}/pc
                      </div>
                    )}
                    <div className="text-[10.5px] font-mono text-emerald-700 font-bold">
                      Sold Profit: +{formatCurrency(selectedEntry.totalSalesProfit, cur)}
                    </div>
                  </div>
                )}
              </div>

              {/* Active FIFO Cost Batches Queue */}
              {canViewProfitCost &&
                selectedEntry.inventoryItem &&
                selectedActiveBatches.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5 no-print">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-indigo-600" />
                        <span>
                          Active FIFO Cost Batches ({selectedActiveBatches.length}) — Per Pcs &amp; Total Cost (No Avg Mixing)
                        </span>
                      </div>
                      {canEditPrices && (
                        <button
                          type="button"
                          onClick={() => openPriceAdjustmentModal(selectedEntry, 'batch')}
                          className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10.5px] font-bold cursor-pointer"
                        >
                          + Add 2nd / New Cost Batch
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {selectedActiveBatches.map((b, idx) => {
                        const unitSell = b.sellPrice ?? selectedEntry.currentSellPrice;
                        const unitProfit = unitSell - b.buyPrice;
                        const totalBatchBuy = +(b.remainingQty * b.buyPrice).toFixed(3);
                        const totalBatchSell = +(b.remainingQty * unitSell).toFixed(3);
                        const totalBatchProfit = +(totalBatchSell - totalBatchBuy).toFixed(3);
                        return (
                          <div
                            key={b.id}
                            className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
                              idx === 0
                                ? 'bg-emerald-50/80 border-emerald-300'
                                : 'bg-white border-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 font-black text-slate-900">
                              <span>
                                Batch #{idx + 1} ({idx === 0 ? 'Old / Active' : 'New / Separate'})
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9.5px] uppercase font-black ${
                                  idx === 0
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {idx === 0 ? 'Sells Next' : 'Queued'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between font-mono">
                              <span className="text-slate-600">Qty Left:</span>
                              <strong className="text-slate-900">{b.remainingQty} pcs</strong>
                            </div>
                            <div className="flex items-center justify-between font-mono">
                              <span className="text-slate-600">Buy Cost:</span>
                              <span className="text-right">
                                <strong className="text-slate-900">{formatCurrency(b.buyPrice, cur)}</strong>/pc{' '}
                                <span className="text-blue-800 font-bold">
                                  (Tot: {formatCurrency(totalBatchBuy, cur)})
                                </span>
                              </span>
                            </div>
                            <div className="flex items-center justify-between font-mono">
                              <span className="text-slate-600">Sell Rate:</span>
                              <span className="text-right">
                                <strong className="text-indigo-700">{formatCurrency(unitSell, cur)}</strong>/pc{' '}
                                <span className="text-indigo-900 font-bold">
                                  (Tot: {formatCurrency(totalBatchSell, cur)})
                                </span>
                              </span>
                            </div>
                            <div className="flex items-center justify-between font-mono pt-0.5 border-t border-slate-200/70">
                              <span className="text-slate-600">Est. Profit:</span>
                              <strong className="text-emerald-700">
                                +{unitProfit.toFixed(3)}/pc (Tot: +{formatCurrency(totalBatchProfit, cur)})
                              </strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Combined Total Valuation Summary Across Old & New Batches (No Avg) */}
                    <div className="bg-slate-900 text-white rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                      <div>
                        <span className="text-slate-300">All Batches Total ({selectedBatchTotals.totalQty} pcs): </span>
                        <strong className="text-amber-300">
                          Cost = {formatCurrency(selectedBatchTotals.totalBuyCost, cur)}
                        </strong>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <span>
                          Total Sell:{' '}
                          <strong className="text-sky-300">{formatCurrency(selectedBatchTotals.totalSellValue, cur)}</strong>
                        </span>
                        <span>
                          Expected Profit:{' '}
                          <strong className="text-emerald-300">+{formatCurrency(selectedBatchTotals.totalExpectedProfit, cur)}</strong>
                        </span>
                      </div>
                    </div>
                  </div>
                )}

              {/* Separate Batch Cost Notice Banner when Multiple Cost Batches Exist */}
              {canViewProfitCost && selectedActiveBatches.length > 1 && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs no-print">
                  <div className="flex items-start gap-2 text-amber-900">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <strong>Separate Batch Costs (Old vs New):</strong>{' '}
                      {selectedActiveBatches
                        .map(
                          (b, i) =>
                            `Batch #${i + 1}: ${b.remainingQty} pcs × ${b.buyPrice.toFixed(3)} = Tot ${cur} ${(
                              b.remainingQty * b.buyPrice
                            ).toFixed(3)}`
                        )
                        .join(' + ')}{' '}
                      | Combined Total Cost:{' '}
                      <strong className="font-mono">{formatCurrency(selectedBatchTotals.totalBuyCost, cur)}</strong>
                    </div>
                  </div>
                  {canEditPrices && (
                    <button
                      type="button"
                      onClick={() => openPriceAdjustmentModal(selectedEntry, 'batch')}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold shrink-0 cursor-pointer"
                    >
                      Manage Cost Batches
                    </button>
                  )}
                </div>
              )}

              {/* History Filter Bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1 no-print">
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs">
                  {[
                    { id: 'ALL', label: `All History (${selectedEntry.events.length})` },
                    { id: 'PURCHASE', label: `Purchases (${selectedEntry.events.filter((e) => e.type === 'PURCHASE').length})` },
                    { id: 'PRICE_ADJUST', label: `Price Adjust (${selectedEntry.events.filter((e) => e.type === 'PRICE_ADJUST').length})` },
                    { id: 'STOCK_ADJUST', label: `Stock Adjust (${selectedEntry.events.filter((e) => e.type === 'STOCK_ADJUST').length})` },
                    { id: 'SALE', label: `Sales (${selectedEntry.events.filter((e) => e.type === 'SALE').length})` },
                    { id: 'RETURN', label: `Returns (${selectedEntry.events.filter((e) => e.type === 'RETURN').length})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setEventTab(tab.id as any)}
                      className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                        eventTab === tab.id
                          ? 'bg-white text-slate-900 shadow-xs font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="bg-transparent text-xs text-slate-700 focus:outline-none"
                      title="From Date"
                    />
                    <span className="text-slate-400">to</span>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="bg-transparent text-xs text-slate-700 focus:outline-none"
                      title="To Date"
                    />
                  </div>
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as 'newest' | 'oldest')}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                  </select>
                </div>
              </div>

              {/* Chronological History Table */}
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                {filteredEvents.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No history records found in this filter view.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900 text-white uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Date &amp; Time</th>
                        <th className="p-3">Event Type</th>
                        <th className="p-3">Ref / Bill / Inv</th>
                        <th className="p-3">Supplier / Customer</th>
                        <th className="p-3 text-center">Qty</th>
                        {canViewProfitCost && <th className="p-3 text-right">Buy Cost</th>}
                        <th className="p-3 text-right">Sell Rate</th>
                        <th className="p-3 text-right">{canViewProfitCost ? 'Total / Profit' : 'Total'}</th>
                        <th className="p-3">Details &amp; Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredEvents.map((ev) => {
                        const badgeClass =
                          ev.type === 'PURCHASE'
                            ? 'bg-blue-100 text-blue-800'
                            : ev.type === 'SALE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ev.type === 'PRICE_ADJUST'
                            ? 'bg-amber-100 text-amber-800'
                            : ev.type === 'STOCK_ADJUST'
                            ? 'bg-indigo-100 text-indigo-800'
                            : 'bg-rose-100 text-rose-800';

                        return (
                          <tr key={ev.id} className="hover:bg-slate-50/70">
                            <td className="p-3 whitespace-nowrap text-[11px] font-medium text-slate-700">
                              {formatDateTime(ev.date)}
                            </td>
                            <td className="p-3">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black ${badgeClass}`}>
                                {ev.type}
                              </span>
                              <div className="text-[10.5px] text-slate-500 mt-0.5 font-medium">
                                {ev.subTypeLabel}
                              </div>
                            </td>
                            <td className="p-3 font-mono font-bold text-slate-800">
                              {ev.invoiceRef && onViewInvoice ? (
                                <button
                                  type="button"
                                  onClick={() => onViewInvoice(ev.invoiceRef!)}
                                  className="text-indigo-700 hover:underline cursor-pointer"
                                  title="Open Invoice"
                                >
                                  {ev.referenceNo}
                                </button>
                              ) : (
                                ev.referenceNo
                              )}
                            </td>
                            <td className="p-3">
                              <div className="font-semibold text-slate-800">{ev.partyName}</div>
                              {ev.partyPhone && (
                                <div className="text-[10px] text-slate-500">{ev.partyPhone}</div>
                              )}
                            </td>
                            <td className="p-3 text-center font-black whitespace-nowrap">
                              <span
                                className={
                                  ev.qtyChange > 0
                                    ? 'text-blue-700'
                                    : ev.qtyChange < 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                                }
                              >
                                {ev.qtyDisplay}
                              </span>
                            </td>
                            {canViewProfitCost && (
                              <td className="p-3 text-right font-mono text-slate-700">
                                {ev.buyRate !== null ? (
                                  <div>
                                    <div className="font-bold text-slate-900">{ev.buyRate.toFixed(3)}/pc</div>
                                    {(() => {
                                      const qtyForTot =
                                        ev.adjustmentLog?.newBatchQty && ev.adjustmentLog.type === 'new_cost_batch'
                                          ? ev.adjustmentLog.newBatchQty
                                          : Math.abs(ev.qtyChange);
                                      if (qtyForTot <= 0) return null;
                                      return (
                                        <div className="text-[10px] text-blue-700 font-semibold">
                                          Tot: {(qtyForTot * ev.buyRate).toFixed(3)}
                                        </div>
                                      );
                                    })()}
                                  </div>
                                ) : (
                                  '-'
                                )}
                              </td>
                            )}
                            <td className="p-3 text-right font-mono font-semibold text-slate-900">
                              {ev.sellRate !== null ? (
                                <div>
                                  <div>{ev.sellRate.toFixed(3)}/pc</div>
                                  {(() => {
                                    const qtyForSell =
                                      ev.adjustmentLog?.newBatchQty && ev.adjustmentLog.type === 'new_cost_batch'
                                        ? ev.adjustmentLog.newBatchQty
                                        : Math.abs(ev.qtyChange);
                                    if (qtyForSell <= 1) return null;
                                    return (
                                      <div className="text-[10px] text-indigo-600 font-normal">
                                        Tot: {(qtyForSell * ev.sellRate).toFixed(3)}
                                      </div>
                                    );
                                  })()}
                                </div>
                              ) : (
                                '-'
                              )}
                            </td>
                            <td className="p-3 text-right font-mono">
                              {ev.totalAmount !== null ? (
                                <div className="font-bold text-slate-900">{ev.totalAmount.toFixed(3)}</div>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                              {canViewProfitCost && ev.profitAmount !== null && (
                                <div className="text-[10px] font-bold text-emerald-700">
                                  +{ev.profitAmount.toFixed(3)}
                                </div>
                              )}
                            </td>
                            <td className="p-3 text-[11px] text-slate-600 max-w-xs">
                              {ev.notes || '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Dedicated Price & Rate Adjustment Audit Log Table */}
              {selectedEntry.adjustmentLogs.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                      <span>Price, Cost Rate &amp; Stock Adjustment Audit Log ({selectedEntry.adjustmentLogs.length})</span>
                    </h4>
                  </div>
                  <div className="border border-amber-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-amber-50 text-amber-950 font-bold border-b border-amber-200">
                        <tr>
                          <th className="p-2.5">Date &amp; Time</th>
                          <th className="p-2.5">Adjustment Type</th>
                          {canViewProfitCost && <th className="p-2.5">Old Cost -&gt; New Cost</th>}
                          <th className="p-2.5">Old Sell -&gt; New Sell</th>
                          <th className="p-2.5">Stock Qty Change</th>
                          <th className="p-2.5">Batch Rate Calculation / Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100">
                        {selectedEntry.adjustmentLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-amber-50/40">
                            <td className="p-2.5 whitespace-nowrap text-slate-700">{formatDateTime(log.date)}</td>
                            <td className="p-2.5 font-bold text-slate-800">{getAdjustmentLabel(log.type)}</td>
                            {canViewProfitCost && (
                              <td className="p-2.5 font-mono">
                                <span className="text-slate-500">{log.previousBuyPrice.toFixed(3)}</span>{' '}
                                <ArrowRight className="w-3 h-3 inline text-amber-600" />{' '}
                                <strong className="text-slate-900">{log.newBuyPrice.toFixed(3)}</strong>
                              </td>
                            )}
                            <td className="p-2.5 font-mono">
                              <span className="text-slate-500">{log.previousSellPrice.toFixed(3)}</span>{' '}
                              <ArrowRight className="w-3 h-3 inline text-indigo-600" />{' '}
                              <strong className="text-indigo-800">{log.newSellPrice.toFixed(3)}</strong>
                            </td>
                            <td className="p-2.5 font-mono">
                              {log.previousStockQty} -&gt; <strong>{log.newStockQty} pcs</strong>
                            </td>
                            <td className="p-2.5 text-slate-600">
                              {canViewProfitCost && log.oldBatchQty !== undefined && log.newBatchQty !== undefined && (
                                <div className="font-mono text-[10.5px] text-amber-900 font-semibold">
                                  Old: {log.oldBatchQty}pcs × {(log.oldBatchCost || 0).toFixed(3)} (Tot:{' '}
                                  {(log.oldBatchQty * (log.oldBatchCost || 0)).toFixed(3)}) | New: {log.newBatchQty}pcs ×{' '}
                                  {(log.newBatchCost || 0).toFixed(3)} (Tot:{' '}
                                  {(log.newBatchQty * (log.newBatchCost || 0)).toFixed(3)})
                                </div>
                              )}
                              <div>
                                {log.referenceId ? `[Ref: ${log.referenceId}] ` : ''}
                                {log.reason || '-'}
                              </div>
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
      </div>

      {/* =========================================================================
          MODAL 1: PRICE & COST RATE ADJUSTMENT (WEIGHTED AVG BLENDER + DIRECT EDIT)
          ========================================================================= */}
      {isPriceModalOpen && selectedEntry && (
        <div className="fixed inset-0 z-[85] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-gradient-to-r from-amber-700 to-amber-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Calculator className="w-5 h-5" />
                <div>
                  <h3 className="text-sm sm:text-base font-black">Adjust Item Price &amp; Purchase Rate</h3>
                  <p className="text-[11px] text-amber-100 truncate max-w-sm">{selectedEntry.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPriceModalOpen(false)}
                className="text-amber-100 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePriceAdjustment} className="p-5 space-y-4 text-xs">
              {/* Mode Switcher */}
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPriceAdjustMode('batch')}
                  className={`py-2 px-2 rounded-lg font-bold transition-all cursor-pointer text-[11px] ${
                    priceAdjustMode === 'batch'
                      ? 'bg-white text-emerald-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Separate Batch (FIFO)
                </button>
                <button
                  type="button"
                  onClick={() => setPriceAdjustMode('blend')}
                  className={`py-2 px-2 rounded-lg font-bold transition-all cursor-pointer text-[11px] ${
                    priceAdjustMode === 'blend'
                      ? 'bg-white text-amber-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Blend (Weighted Avg)
                </button>
                <button
                  type="button"
                  onClick={() => setPriceAdjustMode('direct')}
                  className={`py-2 px-2 rounded-lg font-bold transition-all cursor-pointer text-[11px] ${
                    priceAdjustMode === 'direct'
                      ? 'bg-white text-indigo-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Direct Rate Edit
                </button>
              </div>

              {priceAdjustMode === 'batch' ? (
                <div className="space-y-3.5">
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-[11px] text-emerald-950 leading-relaxed">
                    <strong>Separate Cost Batch (No Avg Mixing):</strong> Old stock keeps its{' '}
                    <strong>old Per Pcs &amp; Total Cost</strong>, and your new batch keeps its{' '}
                    <strong>new Per Pcs &amp; Total Cost</strong> separately!
                  </div>

                  {/* Current Active Batches Preview (Per Pcs + Total Cost/Sell) */}
                  {selectedEntry.inventoryItem &&
                    (() => {
                      const existingBatches = getActiveCostBatches(selectedEntry.inventoryItem);
                      if (existingBatches.length === 0) return null;
                      const oldTotalQty = existingBatches.reduce((s, b) => s + b.remainingQty, 0);
                      const oldTotalBuy = existingBatches.reduce((s, b) => s + b.remainingQty * b.buyPrice, 0);
                      return (
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-[10.5px] font-black uppercase text-slate-600">
                            <span>Old / Existing Stock Batches (Preserved First)</span>
                            <span className="font-mono text-slate-800">
                              {oldTotalQty} pcs = Total {cur} {oldTotalBuy.toFixed(3)}
                            </span>
                          </div>
                          {existingBatches.map((b, idx) => {
                            const uSell = b.sellPrice ?? selectedEntry.currentSellPrice;
                            const totBuy = b.remainingQty * b.buyPrice;
                            const totSell = b.remainingQty * uSell;
                            return (
                              <div
                                key={b.id}
                                className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono bg-white px-2.5 py-1.5 rounded-lg border border-slate-200"
                              >
                                <span className="font-bold text-slate-800">
                                  Batch #{idx + 1}: {b.remainingQty} pcs
                                </span>
                                <span className="text-slate-600 text-right">
                                  Buy: <strong className="text-slate-900">{b.buyPrice.toFixed(3)}</strong>/pc (Tot:{' '}
                                  <strong className="text-blue-800">{totBuy.toFixed(3)}</strong>) • Sell:{' '}
                                  <strong className="text-indigo-700">{uSell.toFixed(3)}</strong>/pc (Tot:{' '}
                                  <strong className="text-indigo-900">{totSell.toFixed(3)}</strong>)
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}

                  {/* New Batch Inputs: Qty + Per Pcs & Total Cost + Per Pcs & Total Sell */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        New Batch Qty (pcs) *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={newBatchQtyInput}
                        onChange={(e) => handleBatchQtyChange(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Per Pcs Buy Cost ({cur}) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        required
                        value={newBatchCostInput}
                        onChange={(e) => handleBatchUnitBuyChange(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-emerald-300 bg-white font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-blue-800 mb-1">
                        Total Batch Buy Cost ({cur})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={newBatchTotalCostInput}
                        onChange={(e) => handleBatchTotalBuyChange(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-blue-300 bg-blue-50/40 font-mono font-bold text-blue-950"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Per Pcs Sell Rate ({cur})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={blendNewSellPrice}
                        onChange={(e) => handleBatchUnitSellChange(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-white font-mono font-bold text-indigo-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-800 mb-1">
                        Total Batch Sell Rate ({cur})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={newBatchTotalSellInput}
                        onChange={(e) => handleBatchTotalSellChange(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50/40 font-mono font-bold text-indigo-950"
                      />
                    </div>
                  </div>

                  {/* Live Old Cost + New Cost Summary Card (No Avg Mixing) */}
                  {(() => {
                    const newQ = Math.max(0, Math.round(parseFloat(newBatchQtyInput) || 0));
                    const newUnitBuy = Math.max(0, parseFloat(newBatchCostInput) || 0);
                    const newUnitSell = Math.max(0, parseFloat(blendNewSellPrice) || 0);
                    const newTotBuy = newQ * newUnitBuy;
                    const newTotSell = newQ * newUnitSell;
                    const oldTotQty = selectedBatchTotals.totalQty;
                    const oldTotBuy = selectedBatchTotals.totalBuyCost;
                    const oldTotSell = selectedBatchTotals.totalSellValue;
                    const combinedQty = addNewBatchToStock ? oldTotQty + newQ : Math.max(oldTotQty, newQ);
                    const combinedBuy = addNewBatchToStock ? oldTotBuy + newTotBuy : oldTotBuy - Math.min(oldTotQty, newQ) * selectedEntry.currentBuyPrice + newTotBuy;
                    return (
                      <div className="bg-slate-900 text-white rounded-xl p-3 text-[11px] font-mono space-y-1">
                        <div className="flex items-center justify-between text-slate-300">
                          <span>Old Cost ({oldTotQty} pcs):</span>
                          <span>Total {cur} {oldTotBuy.toFixed(3)}</span>
                        </div>
                        <div className="flex items-center justify-between text-emerald-300">
                          <span>New Batch ({newQ} pcs × {newUnitBuy.toFixed(3)}/pc):</span>
                          <strong>
                            Total {cur} {newTotBuy.toFixed(3)} (Sell Tot: {cur} {newTotSell.toFixed(3)})
                          </strong>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-700 text-amber-300 font-black">
                          <span>Combined Total Cost ({combinedQty} pcs, No Avg):</span>
                          <span>
                            {cur} {Math.max(0, combinedBuy).toFixed(3)}{' '}
                            {addNewBatchToStock ? `| Sell Tot: ${cur} ${(oldTotSell + newTotSell).toFixed(3)}` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })()}

                  <label className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addNewBatchToStock}
                      onChange={(e) => setAddNewBatchToStock(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                    />
                    <span className="text-[11px] text-slate-700 leading-tight">
                      Add <strong>+{Math.max(0, Math.round(parseFloat(newBatchQtyInput) || 0))} pcs</strong> as new stock on top of existing{' '}
                      <strong>{selectedEntry.currentStock} pcs</strong> (uncheck only if splitting qty already inside current stock)
                    </span>
                  </label>
                </div>
              ) : priceAdjustMode === 'blend' ? (
                <div className="space-y-3.5">
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-950">
                    Use this when you bought an item earlier at one rate and bought new stock at a different rate — automatically calculates the exact <strong>Weighted Average Cost</strong>.
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Old Batch Card */}
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="text-[10.5px] font-black uppercase text-slate-600">1. Previous Stock &amp; Old Rate</div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Previous Qty (pcs)</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={oldBatchQtyInput}
                          onChange={(e) => setOldBatchQtyInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">Old Buy Rate ({cur})</label>
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={oldBatchCostInput}
                          onChange={(e) => setOldBatchCostInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div className="text-[10.5px] text-slate-500 font-mono">
                        Old Value: <strong>{cur} {blendedCalc.oldVal.toFixed(3)}</strong>
                      </div>
                    </div>

                    {/* New Batch Card */}
                    <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2">
                      <div className="text-[10.5px] font-black uppercase text-blue-800">2. New Purchase &amp; New Rate</div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">New Qty (pcs)</label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={newBatchQtyInput}
                          onChange={(e) => setNewBatchQtyInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-blue-300 bg-white font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">New Buy Rate ({cur})</label>
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={newBatchCostInput}
                          onChange={(e) => setNewBatchCostInput(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-blue-300 bg-white font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div className="text-[10.5px] text-blue-700 font-mono">
                        New Value: <strong>{cur} {blendedCalc.newVal.toFixed(3)}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Blended Result Preview */}
                  <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-amber-300">
                        Calculated Weighted Average Cost
                      </div>
                      <div className="text-[11px] text-slate-300 font-mono">
                        ({cur} {blendedCalc.oldVal.toFixed(3)} + {cur} {blendedCalc.newVal.toFixed(3)}) / {blendedCalc.totalQ} pcs
                      </div>
                    </div>
                    <div className="text-xl font-black font-mono text-amber-300">
                      {cur} {blendedCalc.avgCost.toFixed(3)}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        Selling Price ({cur})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={blendNewSellPrice}
                        onChange={(e) => setBlendNewSellPrice(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-900"
                      />
                    </div>
                    <label className="flex items-start gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={addNewBatchToStock}
                        onChange={(e) => setAddNewBatchToStock(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                      />
                      <span className="text-[11px] text-slate-700 leading-tight">
                        Also add <strong>{blendedCalc.newQ} pcs</strong> to current stock (leave unchecked if already added via Purchases)
                      </span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Current Buy Cost</div>
                      <div className="text-sm font-black font-mono text-slate-900">
                        {formatCurrency(selectedEntry.currentBuyPrice, cur)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold uppercase text-slate-500">Current Sell Price</div>
                      <div className="text-sm font-black font-mono text-indigo-700">
                        {formatCurrency(selectedEntry.currentSellPrice, cur)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">New Buy Cost ({cur})</label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        required
                        value={directNewBuyPrice}
                        onChange={(e) => setDirectNewBuyPrice(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">New Selling Price ({cur})</label>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        required
                        value={directNewSellPrice}
                        onChange={(e) => setDirectNewSellPrice(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-300 font-mono font-bold text-indigo-900"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">Adjustment Reason / Note</label>
                <input
                  type="text"
                  value={priceAdjustReason}
                  onChange={(e) => setPriceAdjustReason(e.target.value)}
                  placeholder="e.g. Separate 2nd batch 5pcs @ 7.000 while keeping old 10pcs @ 5.000"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPriceModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold shadow-sm cursor-pointer"
                >
                  {priceAdjustMode === 'batch' ? 'Save Separate FIFO Batch' : 'Save Price Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: STOCK & RETURN ADJUSTMENT MODAL
          ========================================================================= */}
      {isStockModalOpen && selectedEntry && (
        <div className="fixed inset-0 z-[85] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto no-print">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <RotateCcw className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-black">Log Stock Adjustment / Return</h3>
                  <p className="text-[11px] text-slate-300 truncate max-w-xs">{selectedEntry.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsStockModalOpen(false)}
                className="text-slate-300 hover:text-white cursor-pointer p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStockOrReturnAdjustment} className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-600">Current Stock Quantity</span>
                <span className="text-base font-black text-slate-900">{selectedEntry.currentStock} pcs</span>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Adjustment / Return Type</label>
                <select
                  value={stockAdjustAction}
                  onChange={(e) => setStockAdjustAction(e.target.value as any)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 bg-white font-semibold text-slate-900 cursor-pointer"
                >
                  <option value="sales_return">Customer Sales Return (+ Add back to Stock)</option>
                  <option value="supplier_return">Supplier Purchase Return (- Remove from Stock)</option>
                  <option value="add_stock">Manual Stock Increase (+ Add Qty)</option>
                  <option value="remove_stock">Damage / Missing Write-Off (- Deduct Qty)</option>
                  <option value="set_exact">Set Exact Physical Stock Count</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {stockAdjustAction === 'set_exact' ? 'Exact New Qty (pcs)' : 'Quantity (pcs)'}
                  </label>
                  <input
                    type="number"
                    min={stockAdjustAction === 'set_exact' ? '0' : '1'}
                    step="1"
                    required
                    value={stockAdjustQty}
                    onChange={(e) => setStockAdjustQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ref Invoice / Bill No</label>
                  <input
                    type="text"
                    value={stockAdjustRef}
                    onChange={(e) => setStockAdjustRef(e.target.value)}
                    placeholder="e.g. INV-2026-0010"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Reason / Notes</label>
                <input
                  type="text"
                  value={stockAdjustReason}
                  onChange={(e) => setStockAdjustReason(e.target.value)}
                  placeholder="Enter reason for stock adjustment or return..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsStockModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold shadow-sm cursor-pointer"
                >
                  Save Adjustment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
