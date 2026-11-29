import { Godown, InventoryItem, StockTransferRecord, StockTransferType } from '../types';
import { generateNextSequentialId } from './dedupe';

export const MAIN_SHOWROOM_ID = 'main';
export const MAIN_SHOWROOM_LABEL = 'Main Showroom';

const normImei = (im?: string | null): string => (im || '').trim().toLowerCase();

/**
 * Resolves display label for a location ID ('main' -> 'Main Showroom', else Godown name).
 */
export function getLocationLabel(
  locationId: string | undefined | null,
  godowns: Godown[] = [],
  fallbackName?: string
): string {
  if (!locationId || locationId === MAIN_SHOWROOM_ID) {
    return MAIN_SHOWROOM_LABEL;
  }
  const found = godowns.find((g) => g.id === locationId);
  if (found?.name) return found.name;
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  return locationId;
}

/**
 * Returns a clean, positive-only map of { godownId -> qty } clamped so total across godowns
 * never exceeds `item.stockQuantity`.
 */
export function getNormalizedGodownMap(item: Pick<InventoryItem, 'stockQuantity' | 'godownStocks'>): Record<string, number> {
  const totalStock = Math.max(0, Math.round(Number(item.stockQuantity) || 0));
  const raw = item.godownStocks || {};
  const result: Record<string, number> = {};
  let running = 0;

  for (const key of Object.keys(raw)) {
    if (!key || key === MAIN_SHOWROOM_ID) continue;
    const val = Math.max(0, Math.round(Number(raw[key]) || 0));
    if (val <= 0) continue;
    const remainingRoom = Math.max(0, totalStock - running);
    const clamped = Math.min(val, remainingRoom);
    if (clamped > 0) {
      result[key] = clamped;
      running += clamped;
    }
  }
  return result;
}

/**
 * Cleans `godownImeis` so every IMEI belongs to `item.imeiList` and appears in at most one godown.
 */
export function getNormalizedGodownImeisMap(
  item: Pick<InventoryItem, 'imeiList' | 'godownImeis' | 'godownStocks' | 'stockQuantity'>
): Record<string, string[]> {
  const stockImeis = item.imeiList || [];
  const stockByNorm = new Map<string, string>();
  for (const rawIm of stockImeis) {
    const clean = (rawIm || '').trim();
    const k = normImei(clean);
    if (k && !stockByNorm.has(k)) {
      stockByNorm.set(k, clean);
    }
  }

  const cleanStocks = getNormalizedGodownMap(item);
  const rawImeis = item.godownImeis || {};
  const seen = new Set<string>();
  const out: Record<string, string[]> = {};

  for (const gId of Object.keys(rawImeis)) {
    if (!gId || gId === MAIN_SHOWROOM_ID) continue;
    const maxForGodown = cleanStocks[gId] || 0;
    if (maxForGodown <= 0) continue;

    const list = Array.isArray(rawImeis[gId]) ? rawImeis[gId] : [];
    const cleanList: string[] = [];
    for (const rawIm of list) {
      if (cleanList.length >= maxForGodown) break;
      const k = normImei(rawIm);
      const canonical = stockByNorm.get(k);
      if (k && canonical && !seen.has(k)) {
        seen.add(k);
        cleanList.push(canonical);
      }
    }
    if (cleanList.length > 0) {
      out[gId] = cleanList;
    }
  }

  return out;
}

/**
 * Total stock quantity sitting across all Godowns for this item.
 */
export function getItemGodownTotal(item: Pick<InventoryItem, 'stockQuantity' | 'godownStocks'>): number {
  const clean = getNormalizedGodownMap(item);
  return Object.values(clean).reduce((sum, q) => sum + q, 0);
}

/**
 * Stock quantity currently sitting inside the Main Showroom ('main').
 */
export function getItemMainShowroomQty(item: Pick<InventoryItem, 'stockQuantity' | 'godownStocks'>): number {
  const total = Math.max(0, Math.round(Number(item.stockQuantity) || 0));
  return Math.max(0, total - getItemGodownTotal(item));
}

/**
 * Stock quantity for a specific locationId ('main' or godownId).
 */
export function getItemLocationQty(
  item: Pick<InventoryItem, 'stockQuantity' | 'godownStocks'>,
  locationId?: string | null
): number {
  if (!locationId || locationId === MAIN_SHOWROOM_ID) {
    return getItemMainShowroomQty(item);
  }
  const clean = getNormalizedGodownMap(item);
  return clean[locationId] || 0;
}

/**
 * Returns IMEIs currently physically stored at the given locationId ('main' or godownId).
 */
export function getItemLocationImeis(
  item: Pick<InventoryItem, 'imeiList' | 'godownImeis' | 'godownStocks' | 'stockQuantity'>,
  locationId?: string | null
): string[] {
  const cleanGodownImeis = getNormalizedGodownImeisMap(item);
  if (!locationId || locationId === MAIN_SHOWROOM_ID) {
    const inGodowns = new Set<string>();
    Object.values(cleanGodownImeis).forEach((arr) => {
      arr.forEach((im) => inGodowns.add(normImei(im)));
    });
    return (item.imeiList || []).filter((im) => !inGodowns.has(normImei(im)));
  }
  return cleanGodownImeis[locationId] || [];
}

export interface LocationStockBreakdownEntry {
  locationId: string;
  locationName: string;
  isMain: boolean;
  quantity: number;
  imeis: string[];
  status?: 'active' | 'inactive';
}

/**
 * Returns structured breakdown of [Main Showroom, ...Godowns with qty > 0 or active].
 */
export function getItemStockBreakdown(
  item: InventoryItem,
  godowns: Godown[] = [],
  includeZeroGodowns = false
): LocationStockBreakdownEntry[] {
  const cleanMap = getNormalizedGodownMap(item);
  const cleanImeis = getNormalizedGodownImeisMap(item);
  const result: LocationStockBreakdownEntry[] = [
    {
      locationId: MAIN_SHOWROOM_ID,
      locationName: MAIN_SHOWROOM_LABEL,
      isMain: true,
      quantity: getItemMainShowroomQty(item),
      imeis: getItemLocationImeis(item, MAIN_SHOWROOM_ID),
      status: 'active',
    },
  ];

  const seenIds = new Set<string>();
  for (const g of godowns) {
    seenIds.add(g.id);
    const qty = cleanMap[g.id] || 0;
    if (qty > 0 || includeZeroGodowns) {
      result.push({
        locationId: g.id,
        locationName: g.name,
        isMain: false,
        quantity: qty,
        imeis: cleanImeis[g.id] || [],
        status: g.status,
      });
    }
  }

  // Include any legacy/orphaned godown ID present on item even if godown metadata was deleted
  for (const gId of Object.keys(cleanMap)) {
    if (!seenIds.has(gId) && (cleanMap[gId] || 0) > 0) {
      result.push({
        locationId: gId,
        locationName: gId,
        isMain: false,
        quantity: cleanMap[gId],
        imeis: cleanImeis[gId] || [],
        status: 'inactive',
      });
    }
  }

  return result;
}

/**
 * Normalizes `godownStocks` and `godownImeis` on an InventoryItem so invariants always hold:
 * `mainShowroomQty + sum(godownStocks) === stockQuantity`.
 */
export function normalizeItemLocationData(item: InventoryItem): InventoryItem {
  const nextStocks = getNormalizedGodownMap(item);
  const nextImeis = getNormalizedGodownImeisMap({
    ...item,
    godownStocks: nextStocks,
  });

  const copy: InventoryItem = { ...item };
  if (Object.keys(nextStocks).length > 0) {
    copy.godownStocks = nextStocks;
  } else {
    delete copy.godownStocks;
  }

  if (Object.keys(nextImeis).length > 0) {
    copy.godownImeis = nextImeis;
  } else {
    delete copy.godownImeis;
  }

  return copy;
}

/**
 * Applies added stock split (Main Showroom vs a Godown) onto an InventoryItem whose `stockQuantity`
 * & `imeiList` ALREADY reflect the post-addition totals (or returns updated godown maps).
 */
export function applyLocationStockAddition(
  item: InventoryItem,
  params: {
    addedQty: number;
    godownId?: string;
    godownQty?: number;
    addedImeis?: string[];
    explicitGodownImeis?: string[];
  }
): InventoryItem {
  const addedQty = Math.max(0, Math.round(Number(params.addedQty) || 0));
  const rawGodownQty = params.godownId ? Math.max(0, Math.round(Number(params.godownQty) || 0)) : 0;
  const gQty = Math.min(addedQty, rawGodownQty);

  if (!params.godownId || gQty <= 0) {
    return normalizeItemLocationData(item);
  }

  const nextStocks = getNormalizedGodownMap(item);
  nextStocks[params.godownId] = (nextStocks[params.godownId] || 0) + gQty;

  const nextImeis = getNormalizedGodownImeisMap({
    ...item,
    godownStocks: nextStocks,
  });

  let imeisForGodown: string[] = [];
  if (params.explicitGodownImeis && params.explicitGodownImeis.length > 0) {
    imeisForGodown = params.explicitGodownImeis.slice(0, gQty);
  } else if (params.addedImeis && params.addedImeis.length > 0) {
    const mainShare = Math.max(0, addedQty - gQty);
    if (params.addedImeis.length > mainShare) {
      imeisForGodown = params.addedImeis.slice(mainShare, mainShare + gQty);
    } else if (mainShare === 0) {
      imeisForGodown = params.addedImeis.slice(0, gQty);
    }
  }

  if (imeisForGodown.length > 0) {
    const existing = nextImeis[params.godownId] || [];
    const mergedSet = new Set(existing.map(normImei));
    const merged = [...existing];
    for (const im of imeisForGodown) {
      const clean = im.trim();
      if (clean && !mergedSet.has(normImei(clean))) {
        mergedSet.add(normImei(clean));
        merged.push(clean);
      }
    }
    nextImeis[params.godownId] = merged;
  }

  return normalizeItemLocationData({
    ...item,
    godownStocks: nextStocks,
    godownImeis: nextImeis,
  });
}

/**
 * Transfers stock units (and optional IMEIs) between Main Showroom and Godown(s)
 * without changing total `item.stockQuantity`.
 */
export function applyStockTransferToItem(
  item: InventoryItem,
  params: {
    fromLocationId: string;
    toLocationId: string;
    quantity: number;
    imeis?: string[];
    nowIso?: string;
  }
): {
  ok: boolean;
  error?: string;
  updatedItem: InventoryItem;
  movedImeis: string[];
} {
  const fromId = params.fromLocationId || MAIN_SHOWROOM_ID;
  const toId = params.toLocationId || MAIN_SHOWROOM_ID;
  const qty = Math.max(0, Math.round(Number(params.quantity) || 0));

  if (fromId === toId) {
    return {
      ok: false,
      error: 'Source and destination locations must be different.',
      updatedItem: item,
      movedImeis: [],
    };
  }
  if (qty <= 0) {
    return {
      ok: false,
      error: 'Transfer quantity must be at least 1.',
      updatedItem: item,
      movedImeis: [],
    };
  }

  const normalized = normalizeItemLocationData(item);
  const availAtSource = getItemLocationQty(normalized, fromId);
  if (qty > availAtSource) {
    return {
      ok: false,
      error: `Only ${availAtSource} pcs available at source location.`,
      updatedItem: item,
      movedImeis: [],
    };
  }

  const nextStocks = { ...(normalized.godownStocks || {}) };
  if (fromId !== MAIN_SHOWROOM_ID) {
    const rem = Math.max(0, (nextStocks[fromId] || 0) - qty);
    if (rem > 0) nextStocks[fromId] = rem;
    else delete nextStocks[fromId];
  }
  if (toId !== MAIN_SHOWROOM_ID) {
    nextStocks[toId] = (nextStocks[toId] || 0) + qty;
  }

  // Handle IMEI location movement cleanly
  const sourceImeis = getItemLocationImeis(normalized, fromId);
  const sourceByNorm = new Map(sourceImeis.map((im) => [normImei(im), im]));
  let movedImeis: string[] = [];

  if (params.imeis && params.imeis.length > 0) {
    const seen = new Set<string>();
    for (const raw of params.imeis) {
      if (movedImeis.length >= qty) break;
      const k = normImei(raw);
      const match = sourceByNorm.get(k);
      if (match && !seen.has(k)) {
        seen.add(k);
        movedImeis.push(match);
      }
    }
  } else if (sourceImeis.length > 0) {
    // Auto-select serialized IMEIs from source if qty equals or exceeds non-IMEI remainder
    const nonImeiUnits = Math.max(0, availAtSource - sourceImeis.length);
    const mustMoveImeisCount = Math.max(0, qty - nonImeiUnits);
    const takeCount = sourceImeis.length === availAtSource ? qty : mustMoveImeisCount;
    movedImeis = sourceImeis.slice(0, takeCount);
  }

  const movedSet = new Set(movedImeis.map(normImei));
  const nextGodownImeis: Record<string, string[]> = {};
  for (const gId of Object.keys(normalized.godownImeis || {})) {
    const filtered = (normalized.godownImeis?.[gId] || []).filter((im) => !movedSet.has(normImei(im)));
    if (filtered.length > 0) {
      nextGodownImeis[gId] = filtered;
    }
  }
  if (toId !== MAIN_SHOWROOM_ID && movedImeis.length > 0) {
    const existingDest = nextGodownImeis[toId] || [];
    const destSet = new Set(existingDest.map(normImei));
    const combined = [...existingDest];
    for (const im of movedImeis) {
      if (!destSet.has(normImei(im))) {
        destSet.add(normImei(im));
        combined.push(im);
      }
    }
    nextGodownImeis[toId] = combined;
  }

  const updatedItem = normalizeItemLocationData({
    ...normalized,
    godownStocks: nextStocks,
    godownImeis: nextGodownImeis,
    updatedAt: params.nowIso || new Date().toISOString(),
  });

  return {
    ok: true,
    updatedItem,
    movedImeis,
  };
}

/**
 * Deducts location-level quantities & IMEIs from `godownStocks`/`godownImeis`
 * AFTER `stockQuantity` and `imeiList` have been updated for a sale.
 */
export function applyLocationDeductionToItem(
  item: InventoryItem,
  deductions: Array<{ locationId?: string; quantity: number; imeis?: string[] }>
): InventoryItem {
  const nextStocks = { ...(item.godownStocks || {}) };
  const nextImeis: Record<string, string[]> = {};
  for (const gId of Object.keys(item.godownImeis || {})) {
    nextImeis[gId] = [...(item.godownImeis?.[gId] || [])];
  }

  for (const ded of deductions) {
    const loc = ded.locationId || MAIN_SHOWROOM_ID;
    const qty = Math.max(0, Math.round(Number(ded.quantity) || 0));
    const imeiSet = new Set((ded.imeis || []).map(normImei).filter(Boolean));

    if (loc !== MAIN_SHOWROOM_ID && qty > 0) {
      const rem = Math.max(0, (nextStocks[loc] || 0) - qty);
      if (rem > 0) nextStocks[loc] = rem;
      else delete nextStocks[loc];
    }

    if (imeiSet.size > 0) {
      for (const gId of Object.keys(nextImeis)) {
        nextImeis[gId] = nextImeis[gId].filter((im) => !imeiSet.has(normImei(im)));
      }
    }
  }

  return normalizeItemLocationData({
    ...item,
    godownStocks: nextStocks,
    godownImeis: nextImeis,
  });
}

/**
 * Restores returned/cancelled/deleted sale quantities & IMEIs back to their originating
 * `stockSourceLocation` AFTER `stockQuantity` and `imeiList` have been incremented.
 */
export function applyLocationRestoreToItem(
  item: InventoryItem,
  restores: Array<{ locationId?: string; quantity: number; imeis?: string[] }>
): InventoryItem {
  const nextStocks = { ...(item.godownStocks || {}) };
  const nextImeis: Record<string, string[]> = {};
  for (const gId of Object.keys(item.godownImeis || {})) {
    nextImeis[gId] = [...(item.godownImeis?.[gId] || [])];
  }

  for (const res of restores) {
    const loc = res.locationId || MAIN_SHOWROOM_ID;
    const qty = Math.max(0, Math.round(Number(res.quantity) || 0));
    if (loc === MAIN_SHOWROOM_ID || qty <= 0) continue;

    nextStocks[loc] = (nextStocks[loc] || 0) + qty;
    if (res.imeis && res.imeis.length > 0) {
      const curr = nextImeis[loc] || [];
      const seen = new Set(curr.map(normImei));
      for (const im of res.imeis) {
        const clean = im.trim();
        if (clean && !seen.has(normImei(clean))) {
          seen.add(normImei(clean));
          curr.push(clean);
        }
      }
      nextImeis[loc] = curr;
    }
  }

  return normalizeItemLocationData({
    ...item,
    godownStocks: nextStocks,
    godownImeis: nextImeis,
  });
}

export function resolveTransferType(fromLocationId: string, toLocationId: string): StockTransferType {
  if (fromLocationId === MAIN_SHOWROOM_ID && toLocationId !== MAIN_SHOWROOM_ID) return 'main_to_godown';
  if (fromLocationId !== MAIN_SHOWROOM_ID && toLocationId === MAIN_SHOWROOM_ID) return 'godown_to_main';
  return 'godown_to_godown';
}

export function generateNextGodownId(existing: Pick<Godown, 'id'>[]): string {
  const year = new Date().getFullYear();
  return generateNextSequentialId(
    `GDW-${year}-`,
    existing.map((g) => g.id),
    4,
    1001
  );
}

export function generateNextStockTransferId(existing: Pick<StockTransferRecord, 'id'>[]): string {
  const year = new Date().getFullYear();
  return generateNextSequentialId(
    `TRF-${year}-`,
    existing.map((t) => t.id),
    4,
    1001
  );
}
