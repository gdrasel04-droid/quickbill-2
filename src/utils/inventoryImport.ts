import * as XLSX from 'xlsx';
import {
  InventoryAdjustmentLog,
  InventoryCostBatch,
  InventoryItem,
  ShopSettings,
} from '../types';
import {
  findDuplicateInventoryProduct,
  generateCollisionFreeId,
  generateUniqueBarcodeCode,
  getShopFirstNameCodePrefix,
  normalizeTextKey,
} from './dedupe';
import { sanitizeItemWarranty } from './helpers';
import { appendNewCostBatch } from './fifoBatches';
import { MAIN_SHOWROOM_ID, applyLocationStockAddition, normalizeItemLocationData } from './godowns';

export type ImportFieldKey =
  | 'name'
  | 'brand'
  | 'category'
  | 'buyPrice'
  | 'sellPrice'
  | 'stockQuantity'
  | 'barcode'
  | 'description'
  | 'imeis';

export type ImportColumnMapping = Record<ImportFieldKey, number | null>;

export type ImportDuplicateMode = 'update_existing' | 'skip_existing' | 'create_new';

export interface ParsedSpreadsheetResult {
  sheetName: string;
  headers: string[];
  rows: string[][];
  totalRawRows: number;
}

export interface InventoryImportPreviewRow {
  rowIndex: number; // 1-based display row from spreadsheet
  name: string;
  brand: string;
  category: InventoryItem['category'];
  buyPrice: number;
  sellPrice: number;
  stockQuantity: number;
  barcode: string;
  description: string;
  imeis: string[];
  status: 'new' | 'update' | 'skipped' | 'error';
  reason?: string;
  matchedExistingId?: string;
  matchedExistingName?: string;
}

const KNOWN_HEADER_KEYWORDS: Record<ImportFieldKey, string[]> = {
  name: [
    'item name',
    'product name',
    'model name',
    'item title',
    'product',
    'item',
    'name',
    'model',
    'particulars',
  ],
  brand: ['brand', 'manufacturer', 'company', 'make'],
  category: ['category', 'item category', 'group', 'item group', 'product type'],
  buyPrice: [
    'purchase price',
    'buy price',
    'buying price',
    'cost price',
    'purchase rate',
    'unit cost',
    'cost',
    'buy',
    'purchase',
  ],
  sellPrice: [
    'sale price',
    'selling price',
    'sales price',
    'retail price',
    'unit price',
    'mrp',
    'sell',
    'sale rate',
    'price',
  ],
  stockQuantity: [
    'current stock',
    'opening stock',
    'closing stock',
    'stock quantity',
    'stock qty',
    'available stock',
    'available qty',
    'quantity',
    'stock',
    'qty',
    'balance qty',
  ],
  barcode: ['barcode', 'item code', 'product code', 'sku', 'code', 'ean', 'upc'],
  description: ['description', 'warranty', 'item description', 'remarks', 'note', 'notes'],
  imeis: ['imei', 'imeis', 'serial', 'serial no', 'serial number', 'serials'],
};

const ALL_HEADER_TOKENS = new Set(
  Object.values(KNOWN_HEADER_KEYWORDS)
    .flat()
    .map((k) => k.toLowerCase())
);

const cleanHeaderToken = (raw: string): string =>
  (raw || '')
    .toLowerCase()
    .replace(/[_/\\|()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function scoreHeaderRow(cells: string[]): number {
  let score = 0;
  let nonEmpty = 0;
  for (const cell of cells) {
    const clean = cleanHeaderToken(cell);
    if (!clean) continue;
    nonEmpty++;
    if (ALL_HEADER_TOKENS.has(clean)) {
      score += 4;
      continue;
    }
    for (const token of ALL_HEADER_TOKENS) {
      if (token.length >= 4 && clean.includes(token)) {
        score += 2;
        break;
      }
    }
  }
  if (nonEmpty < 2) return 0;
  return score;
}

export function parseInventorySpreadsheet(buffer: ArrayBuffer): ParsedSpreadsheetResult {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { sheetName: 'Sheet1', headers: [], rows: [], totalRawRows: 0 };
  }
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  const nonEmptyRows: string[][] = matrix
    .map((row) =>
      (Array.isArray(row) ? row : []).map((cell) =>
        cell === null || cell === undefined ? '' : String(cell).trim()
      )
    )
    .filter((row) => row.some((c) => c.length > 0));

  if (nonEmptyRows.length === 0) {
    return { sheetName: firstSheetName, headers: [], rows: [], totalRawRows: 0 };
  }

  let bestHeaderIdx = 0;
  let bestScore = -1;
  const searchLimit = Math.min(25, nonEmptyRows.length);
  for (let i = 0; i < searchLimit; i++) {
    const s = scoreHeaderRow(nonEmptyRows[i]);
    if (s > bestScore) {
      bestScore = s;
      bestHeaderIdx = i;
    }
  }

  if (bestScore <= 0) {
    bestHeaderIdx = nonEmptyRows.findIndex((r) => r.filter(Boolean).length >= 2);
    if (bestHeaderIdx < 0) bestHeaderIdx = 0;
  }

  const rawHeaders = nonEmptyRows[bestHeaderIdx] || [];
  const maxCols = Math.max(
    rawHeaders.length,
    ...nonEmptyRows.slice(bestHeaderIdx + 1).map((r) => r.length)
  );
  const headers = Array.from({ length: maxCols }, (_, idx) => {
    const h = (rawHeaders[idx] || '').trim();
    return h || `Column ${idx + 1}`;
  });

  const dataRows = nonEmptyRows
    .slice(bestHeaderIdx + 1)
    .filter((row) => row.some((c) => c.trim().length > 0))
    .map((row) =>
      Array.from({ length: maxCols }, (_, idx) => (row[idx] || '').trim())
    );

  return {
    sheetName: firstSheetName,
    headers,
    rows: dataRows,
    totalRawRows: dataRows.length,
  };
}

export function autoDetectImportMapping(headers: string[]): ImportColumnMapping {
  const mapping: ImportColumnMapping = {
    name: null,
    brand: null,
    category: null,
    buyPrice: null,
    sellPrice: null,
    stockQuantity: null,
    barcode: null,
    description: null,
    imeis: null,
  };

  const usedIndices = new Set<number>();
  const normalizedHeaders = headers.map(cleanHeaderToken);

  const assignBestMatch = (field: ImportFieldKey) => {
    const keywords = KNOWN_HEADER_KEYWORDS[field];
    // 1. Exact keyword match first
    for (const kw of keywords) {
      const idx = normalizedHeaders.findIndex((h, i) => !usedIndices.has(i) && h === kw);
      if (idx !== -1) {
        mapping[field] = idx;
        usedIndices.add(idx);
        return;
      }
    }
    // 2. Partial match next
    for (const kw of keywords) {
      if (kw.length < 3) continue;
      const idx = normalizedHeaders.findIndex((h, i) => !usedIndices.has(i) && h.includes(kw));
      if (idx !== -1) {
        mapping[field] = idx;
        usedIndices.add(idx);
        return;
      }
    }
  };

  // Order most-specific fields before generic ones like 'price' or 'name'
  assignBestMatch('barcode');
  assignBestMatch('buyPrice');
  assignBestMatch('sellPrice');
  assignBestMatch('stockQuantity');
  assignBestMatch('imeis');
  assignBestMatch('brand');
  assignBestMatch('category');
  assignBestMatch('description');
  assignBestMatch('name');

  return mapping;
}

export function normalizeImportedCategory(raw?: string): InventoryItem['category'] {
  const text = (raw || '').trim().toLowerCase();
  if (!text) return 'Accessories';
  if (text.includes('feature') || text.includes('keypad') || text.includes('button phone')) {
    return 'Feature Phones';
  }
  if (text.includes('tablet') || text.includes('ipad') || text.includes('tab')) {
    return 'Tablets';
  }
  if (
    text.includes('repair') ||
    text.includes('part') ||
    text.includes('lcd') ||
    text.includes('display') ||
    text.includes('screen') ||
    text.includes('touch') ||
    text.includes('battery') ||
    text.includes('ic') ||
    text.includes('flex')
  ) {
    return 'Repairs & Parts';
  }
  if (
    text.includes('audio') ||
    text.includes('wearable') ||
    text.includes('earbud') ||
    text.includes('airpod') ||
    text.includes('headphone') ||
    text.includes('neckband') ||
    text.includes('speaker') ||
    text.includes('watch')
  ) {
    return 'Audio & Wearables';
  }
  if (
    text.includes('smart') ||
    text.includes('mobile') ||
    text.includes('phone') ||
    text.includes('iphone') ||
    text.includes('handset')
  ) {
    return 'Smartphones';
  }
  if (
    text.includes('access') ||
    text.includes('cover') ||
    text.includes('case') ||
    text.includes('charger') ||
    text.includes('cable') ||
    text.includes('glass') ||
    text.includes('protector') ||
    text.includes('adapter') ||
    text.includes('power bank')
  ) {
    return 'Accessories';
  }
  if (text === 'other' || text === 'others' || text === 'general') {
    return 'Other';
  }
  return 'Accessories';
}

export function parseImportNumber(raw?: string): number {
  const clean = (raw || '').trim();
  if (!clean || clean === '-' || clean === '--') return 0;
  // Extract first signed/unsigned decimal token (handles "BHD 12.500", "1,250.00", "15 PCS")
  const normalized = clean.replace(/,/g, '');
  const match = normalized.match(/-?\d+(\.\d+)?/);
  if (!match) return 0;
  const parsed = Number(match[0]);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return +parsed.toFixed(3);
}

function parseImportImeis(raw?: string): string[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw
    .split(/[\n,;|\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
  return Array.from(new Set(parts));
}

function isSummaryFooterRow(name: string): boolean {
  const key = normalizeTextKey(name);
  return (
    key === 'total' ||
    key === 'grand total' ||
    key === 'sub total' ||
    key === 'subtotal' ||
    key.startsWith('total ')
  );
}

export function buildInventoryImportPreview(params: {
  rows: string[][];
  mapping: ImportColumnMapping;
  existingInventory: InventoryItem[];
  duplicateMode: ImportDuplicateMode;
}): InventoryImportPreviewRow[] {
  const { rows, mapping, existingInventory, duplicateMode } = params;
  const previews: InventoryImportPreviewRow[] = [];
  const seenKeyInFile = new Map<string, number>();

  const readCol = (row: string[], field: ImportFieldKey): string => {
    const idx = mapping[field];
    if (idx === null || idx === undefined || idx < 0 || idx >= row.length) return '';
    return (row[idx] || '').trim();
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const name = readCol(row, 'name');
    if (!name || isSummaryFooterRow(name)) continue;

    const brand = readCol(row, 'brand') || 'General';
    const category = normalizeImportedCategory(readCol(row, 'category'));
    const buyPrice = parseImportNumber(readCol(row, 'buyPrice'));
    const sellPrice = parseImportNumber(readCol(row, 'sellPrice'));
    const stockQuantity = Math.max(0, Math.floor(parseImportNumber(readCol(row, 'stockQuantity'))));
    const barcode = readCol(row, 'barcode');
    const description = sanitizeItemWarranty(readCol(row, 'description'));
    const imeis = parseImportImeis(readCol(row, 'imeis'));

    const dup = findDuplicateInventoryProduct(name, brand, barcode || undefined, existingInventory);
    const matched = dup.duplicateByBarcode || dup.duplicateByNameBrand;
    const fileKey = `${normalizeTextKey(name)}::${normalizeTextKey(brand)}`;
    const seenEarlier = seenKeyInFile.has(fileKey);
    if (!seenEarlier) {
      seenKeyInFile.set(fileKey, i + 1);
    }

    if (matched) {
      if (duplicateMode === 'skip_existing') {
        previews.push({
          rowIndex: i + 1,
          name,
          brand,
          category,
          buyPrice,
          sellPrice,
          stockQuantity,
          barcode,
          description,
          imeis,
          status: 'skipped',
          reason: `Already exists (${matched.name})`,
          matchedExistingId: matched.id,
          matchedExistingName: matched.name,
        });
        continue;
      }
      if (duplicateMode === 'update_existing') {
        previews.push({
          rowIndex: i + 1,
          name,
          brand,
          category,
          buyPrice,
          sellPrice,
          stockQuantity,
          barcode: matched.barcode || barcode,
          description,
          imeis,
          status: 'update',
          reason: `Updates existing "${matched.name}" (+${stockQuantity} stock)`,
          matchedExistingId: matched.id,
          matchedExistingName: matched.name,
        });
        continue;
      }
    }

    if (seenEarlier && duplicateMode === 'skip_existing') {
      previews.push({
        rowIndex: i + 1,
        name,
        brand,
        category,
        buyPrice,
        sellPrice,
        stockQuantity,
        barcode,
        description,
        imeis,
        status: 'skipped',
        reason: `Duplicate row in file (first at row ${seenKeyInFile.get(fileKey)})`,
      });
      continue;
    }

    previews.push({
      rowIndex: i + 1,
      name,
      brand,
      category,
      buyPrice,
      sellPrice,
      stockQuantity,
      barcode,
      description,
      imeis,
      status: 'new',
      reason: seenEarlier ? 'Duplicate in file (imported separately)' : undefined,
    });
  }

  return previews;
}

export function buildInventoryItemsFromImport(params: {
  selectedRows: InventoryImportPreviewRow[];
  existingInventory: InventoryItem[];
  settings: ShopSettings;
  targetLocationId: string; // MAIN_SHOWROOM_ID or godownId
}): {
  itemsToUpsert: InventoryItem[];
  createdCount: number;
  updatedCount: number;
} {
  const { selectedRows, existingInventory, settings, targetLocationId } = params;
  const workingInventory: InventoryItem[] = existingInventory.map((item) => ({ ...item }));
  const upsertMap = new Map<string, InventoryItem>();
  const prefix = getShopFirstNameCodePrefix(settings.shopName, 'SHOP');
  const nowIso = new Date().toISOString();
  const isGodownTarget = Boolean(targetLocationId && targetLocationId !== MAIN_SHOWROOM_ID);

  let createdCount = 0;
  let updatedCount = 0;

  for (const row of selectedRows) {
    if (row.status === 'skipped' || row.status === 'error') continue;

    if (row.status === 'update' && row.matchedExistingId) {
      const targetIdx = workingInventory.findIndex((i) => i.id === row.matchedExistingId);
      if (targetIdx !== -1) {
        const current = workingInventory[targetIdx];
        const nextBuy = row.buyPrice > 0 ? row.buyPrice : Number(current.buyPrice) || 0;
        const nextSell = row.sellPrice > 0 ? row.sellPrice : Number(current.sellPrice) || 0;
        const addedQty = Math.max(0, row.stockQuantity);

        const existingImeiSet = new Set(
          (current.imeiList || []).map((im) => im.trim().toLowerCase())
        );
        const freshImeis = row.imeis.filter((im) => !existingImeiSet.has(im.trim().toLowerCase()));
        const mergedImeis = [...(current.imeiList || []), ...freshImeis];

        let updatedBatches = current.costBatches;
        let finalBuy = nextBuy;
        let finalSell = nextSell;
        let finalQty = Math.max(0, Number(current.stockQuantity) || 0) + addedQty;

        if (addedQty > 0) {
          const appended = appendNewCostBatch(current, {
            qty: addedQty,
            buyPrice: nextBuy,
            sellPrice: nextSell,
            source: 'purchase',
            date: nowIso,
            note: 'CSV/Excel Bulk Import',
            addQtyToStock: true,
          });
          updatedBatches = appended.nextCostBatches;
          finalBuy = appended.nextBuyPrice;
          finalSell = appended.nextSellPrice;
          finalQty = appended.nextStockQty;
        }

        const adjLog: InventoryAdjustmentLog = {
          id: `ADJ-IMP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
          date: nowIso,
          type: addedQty > 0 ? 'purchase_restock' : 'price_adjustment',
          previousBuyPrice: Number(current.buyPrice) || 0,
          newBuyPrice: nextBuy,
          previousSellPrice: Number(current.sellPrice) || 0,
          newSellPrice: nextSell,
          previousStockQty: Number(current.stockQuantity) || 0,
          newStockQty: finalQty,
          reason: `CSV/Excel Import${addedQty > 0 ? ` (+${addedQty} stock)` : ''}`,
          adjustedBy: 'CSV Import',
        };

        const baseUpdated: InventoryItem = {
          ...current,
          buyPrice: finalBuy,
          sellPrice: finalSell,
          stockQuantity: finalQty,
          ...(row.description ? { description: sanitizeItemWarranty(row.description) } : {}),
          ...(updatedBatches ? { costBatches: updatedBatches } : {}),
          imeiList: mergedImeis,
          adjustmentHistory: [adjLog, ...(current.adjustmentHistory || [])].slice(0, 60),
          updatedAt: nowIso,
        };

        const locationApplied =
          addedQty > 0
            ? applyLocationStockAddition(baseUpdated, {
                addedQty,
                godownId: isGodownTarget ? targetLocationId : undefined,
                godownQty: isGodownTarget ? addedQty : 0,
                addedImeis: freshImeis,
              })
            : normalizeItemLocationData(baseUpdated);

        workingInventory[targetIdx] = locationApplied;
        upsertMap.set(locationApplied.id, locationApplied);
        updatedCount++;
        continue;
      }
    }

    // Create new inventory item
    const existingIds = workingInventory.map((x) => x.id);
    const newId = generateCollisionFreeId('PROD', existingIds);

    const candidateBarcode = (row.barcode || '').trim();
    const barcodeAlreadyUsed =
      candidateBarcode.length > 0 &&
      workingInventory.some(
        (x) => (x.barcode || '').trim().toLowerCase() === candidateBarcode.toLowerCase()
      );
    const finalBarcode =
      candidateBarcode && !barcodeAlreadyUsed
        ? candidateBarcode
        : generateUniqueBarcodeCode(workingInventory, prefix, settings.shopName);

    const qty = Math.max(0, row.stockQuantity);
    const initialBatches: InventoryCostBatch[] =
      qty > 0
        ? [
            {
              id: `BATCH-IMP-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
              date: nowIso,
              buyPrice: row.buyPrice,
              sellPrice: row.sellPrice,
              initialQty: qty,
              remainingQty: qty,
              source: 'initial',
              note: 'Imported from CSV/Excel',
            },
          ]
        : [];

    const newItem: InventoryItem = normalizeItemLocationData({
      id: newId,
      name: row.name,
      brand: row.brand || 'General',
      category: row.category || 'Accessories',
      buyPrice: row.buyPrice,
      sellPrice: row.sellPrice,
      stockQuantity: qty,
      description: sanitizeItemWarranty(row.description),
      barcode: finalBarcode,
      imeiList: row.imeis,
      soldImeiList: [],
      ...(initialBatches.length > 0 ? { costBatches: initialBatches } : {}),
      ...(isGodownTarget && qty > 0
        ? {
            godownStocks: { [targetLocationId]: qty },
            ...(row.imeis.length > 0 ? { godownImeis: { [targetLocationId]: row.imeis } } : {}),
          }
        : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    workingInventory.unshift(newItem);
    upsertMap.set(newItem.id, newItem);
    createdCount++;
  }

  return {
    itemsToUpsert: Array.from(upsertMap.values()),
    createdCount,
    updatedCount,
  };
}

export function downloadSampleInventoryCsv(): void {
  const header = [
    'Item Name',
    'Brand',
    'Category',
    'Purchase Price',
    'Sale Price',
    'Opening Stock',
    'Item Code',
    'Description',
  ];
  const sampleRows = [
    ['iPhone 15 Pro Max 256GB', 'Apple', 'Smartphones', '380.000', '425.000', '4', 'SKU-IP15PM-256', '1 Year Apple Warranty'],
    ['Samsung 25W Fast Charger', 'Samsung', 'Accessories', '3.500', '6.500', '25', 'SKU-SAM-25W', '3 Months Shop Warranty'],
    ['AirPods Pro 2 USB-C', 'Apple', 'Audio & Wearables', '68.000', '82.000', '8', 'SKU-APP2-USBC', '6 Months Warranty'],
    ['iPhone 13 OLED Display', 'Generic', 'Repairs & Parts', '14.000', '22.000', '10', 'SKU-IP13-LCD', 'Original Grade Replacement'],
  ];

  const escapeCsvCell = (cell: string) => {
    if (/[",\n\r]/.test(cell)) {
      return `"${cell.replace(/"/g, '""')}"`;
    }
    return cell;
  };

  const csvContent =
    '\uFEFF' +
    [header, ...sampleRows]
      .map((line) => line.map(escapeCsvCell).join(','))
      .join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'quick-bill-sample-items.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
