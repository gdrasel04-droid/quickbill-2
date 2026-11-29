import { InventoryCostBatch, InventoryItem } from '../types';

export interface FifoBatchSlice {
  batchId: string;
  qty: number;
  buyPrice: number;
  sellPrice: number;
}

export interface FifoSaleAllocation {
  unitBuyPrice: number;
  totalCost: number;
  totalProfit: number;
  activeUnitSellPrice: number;
  breakdown: FifoBatchSlice[];
}

/**
 * Returns active FIFO batches (remainingQty > 0) sorted oldest-first.
 * Falls back cleanly to a single synthesized batch from legacy `stockQuantity @ buyPrice`
 * when `costBatches` has not been created yet or has unbatched stock.
 */
export function getActiveCostBatches(item?: InventoryItem | null): InventoryCostBatch[] {
  if (!item) return [];
  const stockQty = Math.max(0, Number(item.stockQuantity) || 0);
  const baseBuy = Math.max(0, Number(item.buyPrice) || 0);
  const baseSell = Math.max(0, Number(item.sellPrice) || 0);
  const fallbackDate = item.createdAt || item.updatedAt || '2000-01-01T00:00:00.000Z';

  if (Array.isArray(item.costBatches) && item.costBatches.length > 0) {
    const active = item.costBatches
      .filter((b) => b && Number(b.remainingQty) > 0)
      .map((b) => ({
        ...b,
        buyPrice: Math.max(0, Number(b.buyPrice) || 0),
        sellPrice:
          b.sellPrice !== undefined && b.sellPrice !== null && Number.isFinite(Number(b.sellPrice))
            ? Math.max(0, Number(b.sellPrice))
            : baseSell,
        initialQty: Math.max(0, Number(b.initialQty) || Number(b.remainingQty) || 0),
        remainingQty: Math.max(0, Number(b.remainingQty) || 0),
      }));

    active.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const activeSum = active.reduce((sum, b) => sum + b.remainingQty, 0);
    if (stockQty > activeSum && active.length > 0) {
      // Keep reconciliation clean if manual edit added unbatched qty
      const diff = stockQty - activeSum;
      active.push({
        id: `BATCH-SYNC-${Date.now().toString(36)}`,
        date: item.updatedAt || fallbackDate,
        buyPrice: baseBuy,
        sellPrice: baseSell,
        initialQty: diff,
        remainingQty: diff,
        source: 'adjustment',
        note: 'Auto-synced unbatched stock',
      });
    } else if (stockQty < activeSum && active.length > 0) {
      // Trim excess from active queue tail if stockQuantity was lowered manually
      let excess = activeSum - stockQty;
      for (let i = active.length - 1; i >= 0 && excess > 0; i--) {
        const take = Math.min(active[i].remainingQty, excess);
        active[i].remainingQty -= take;
        excess -= take;
      }
      return active.filter((b) => b.remainingQty > 0);
    }

    return active;
  }

  if (stockQty > 0) {
    return [
      {
        id: 'BATCH-INITIAL',
        date: fallbackDate,
        buyPrice: baseBuy,
        sellPrice: baseSell,
        initialQty: stockQty,
        remainingQty: stockQty,
        source: 'initial',
        note: 'Opening stock batch',
      },
    ];
  }

  return [];
}

/**
 * Calculates exact FIFO cost & profit for selling `sellQty` units at `unitNetSellPrice`.
 * When `sellQty` spans multiple batches (e.g. 2 pcs from Batch #1 @ 5.000 + 1 pc from Batch #2 @ 7.000),
 * computes exact summed cost (17.000) and stores accurate average unit buyPrice (5.6667)
 * so `(unitNetSellPrice - unitBuyPrice) * qty === exact FIFO profit`!
 */
export function calculateFifoSaleAllocation(
  item: InventoryItem | undefined | null,
  sellQty: number,
  unitNetSellPrice: number
): FifoSaleAllocation {
  const cleanQty = Math.max(0, Number(sellQty) || 0);
  const netSell = Number(unitNetSellPrice) || 0;
  const fallbackBuy = Math.max(0, Number(item?.buyPrice) || 0);
  const fallbackSell = Math.max(0, Number(item?.sellPrice) || netSell);

  if (!item || cleanQty <= 0) {
    const totalCost = +(cleanQty * fallbackBuy).toFixed(3);
    const totalProfit = +(cleanQty * (netSell - fallbackBuy)).toFixed(3);
    return {
      unitBuyPrice: fallbackBuy,
      totalCost,
      totalProfit,
      activeUnitSellPrice: fallbackSell,
      breakdown: [],
    };
  }

  const batches = getActiveCostBatches(item);
  if (batches.length === 0) {
    const totalCost = +(cleanQty * fallbackBuy).toFixed(3);
    const totalProfit = +(cleanQty * (netSell - fallbackBuy)).toFixed(3);
    return {
      unitBuyPrice: fallbackBuy,
      totalCost,
      totalProfit,
      activeUnitSellPrice: fallbackSell,
      breakdown: [
        {
          batchId: 'DEFAULT',
          qty: cleanQty,
          buyPrice: fallbackBuy,
          sellPrice: fallbackSell,
        },
      ],
    };
  }

  let remainingToAllocate = cleanQty;
  let accumulatedCost = 0;
  const breakdown: FifoBatchSlice[] = [];

  for (const batch of batches) {
    if (remainingToAllocate <= 0) break;
    if (batch.remainingQty <= 0) continue;
    const take = Math.min(batch.remainingQty, remainingToAllocate);
    accumulatedCost += take * batch.buyPrice;
    breakdown.push({
      batchId: batch.id,
      qty: take,
      buyPrice: batch.buyPrice,
      sellPrice: batch.sellPrice ?? fallbackSell,
    });
    remainingToAllocate -= take;
  }

  if (remainingToAllocate > 0) {
    const tailCost = batches[batches.length - 1]?.buyPrice ?? fallbackBuy;
    accumulatedCost += remainingToAllocate * tailCost;
    breakdown.push({
      batchId: 'OVERFLOW',
      qty: remainingToAllocate,
      buyPrice: tailCost,
      sellPrice: fallbackSell,
    });
  }

  const totalCost = +accumulatedCost.toFixed(3);
  const unitBuyPrice = cleanQty > 0 ? +(accumulatedCost / cleanQty).toFixed(4) : fallbackBuy;
  const totalProfit = +(netSell * cleanQty - accumulatedCost).toFixed(3);
  const activeUnitSellPrice = batches[0]?.sellPrice ?? fallbackSell;

  return {
    unitBuyPrice,
    totalCost,
    totalProfit,
    activeUnitSellPrice,
    breakdown,
  };
}

/**
 * Deducts `soldQty` from an item's FIFO cost batches and resolves the next active batch's
 * `buyPrice` and `sellPrice` so future sales automatically switch to Batch #2 once Batch #1 empties.
 */
export function deductFifoFromCostBatches(
  item: InventoryItem,
  soldQty: number,
  nowIso: string = new Date().toISOString()
): {
  nextCostBatches: InventoryCostBatch[] | undefined;
  nextBuyPrice: number;
  nextSellPrice: number;
  nextStockQty: number;
} {
  const prevStock = Math.max(0, Number(item.stockQuantity) || 0);
  const deductQty = Math.max(0, Number(soldQty) || 0);
  const nextStockQty = Math.max(0, prevStock - deductQty);

  const hasExplicitBatches = Array.isArray(item.costBatches) && item.costBatches.length > 0;
  if (!hasExplicitBatches) {
    return {
      nextCostBatches: item.costBatches,
      nextBuyPrice: Number(item.buyPrice) || 0,
      nextSellPrice: Number(item.sellPrice) || 0,
      nextStockQty,
    };
  }

  const batches = getActiveCostBatches(item).map((b) => ({ ...b }));
  let toDeduct = deductQty;
  for (const batch of batches) {
    if (toDeduct <= 0) break;
    if (batch.remainingQty <= 0) continue;
    const take = Math.min(batch.remainingQty, toDeduct);
    batch.remainingQty -= take;
    toDeduct -= take;
  }

  const remainingBatches = batches.filter((b) => b.remainingQty > 0);
  const exhaustedHistory = (item.costBatches || [])
    .filter((b) => b.remainingQty <= 0)
    .slice(-15);
  const newlyExhausted = batches.filter((b) => b.remainingQty <= 0);
  const mergedExhausted = [...exhaustedHistory, ...newlyExhausted].slice(-15);

  const nextActiveBatch = remainingBatches[0];
  const lastConsumedBatch = newlyExhausted[newlyExhausted.length - 1] || batches[batches.length - 1];

  const nextBuyPrice = nextActiveBatch
    ? nextActiveBatch.buyPrice
    : lastConsumedBatch
    ? lastConsumedBatch.buyPrice
    : Number(item.buyPrice) || 0;

  const nextSellPrice = nextActiveBatch
    ? nextActiveBatch.sellPrice ?? Number(item.sellPrice) ?? 0
    : lastConsumedBatch?.sellPrice ?? (Number(item.sellPrice) || 0);

  return {
    nextCostBatches: [...remainingBatches, ...mergedExhausted].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    ),
    nextBuyPrice,
    nextSellPrice,
    nextStockQty,
  };
}

/**
 * Adds a separate FIFO cost batch to an item while keeping ALL previous batch costs intact.
 */
export function appendNewCostBatch(
  item: InventoryItem,
  params: {
    qty: number;
    buyPrice: number;
    sellPrice?: number;
    source: InventoryCostBatch['source'];
    date?: string;
    referenceId?: string;
    note?: string;
    addQtyToStock?: boolean;
  }
): {
  nextCostBatches: InventoryCostBatch[];
  nextBuyPrice: number;
  nextSellPrice: number;
  nextStockQty: number;
} {
  const nowIso = params.date || new Date().toISOString();
  const qty = Math.max(0, Number(params.qty) || 0);
  const newBuy = Math.max(0, +Number(params.buyPrice || 0).toFixed(3));
  const newSell =
    params.sellPrice !== undefined && Number.isFinite(Number(params.sellPrice))
      ? Math.max(0, +Number(params.sellPrice).toFixed(3))
      : Math.max(0, Number(item.sellPrice) || 0);

  const existingActive = getActiveCostBatches(item).map((b) => ({ ...b }));
  const latestExistingMs = existingActive.reduce(
    (max, b) => Math.max(max, Number.isFinite(new Date(b.date).getTime()) ? new Date(b.date).getTime() : 0),
    0
  );
  const requestedMs = Number.isFinite(new Date(nowIso).getTime()) ? new Date(nowIso).getTime() : Date.now();
  const guaranteedBatchDate = new Date(Math.max(requestedMs, latestExistingMs + 1)).toISOString();

  const newBatch: InventoryCostBatch = {
    id: `BATCH-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
    date: guaranteedBatchDate,
    buyPrice: newBuy,
    sellPrice: newSell,
    initialQty: qty,
    remainingQty: qty,
    source: params.source,
    ...(params.referenceId ? { referenceId: params.referenceId } : {}),
    ...(params.note ? { note: params.note } : {}),
  };

  let combinedActive: InventoryCostBatch[];
  if (params.addQtyToStock !== false) {
    // Normal path: existing batch stays first in FIFO queue; new qty appended as separate Batch #N
    combinedActive = qty > 0 ? [...existingActive, newBatch] : existingActive;
  } else {
    // Split/re-assign existing stock without increasing stock total:
    // keep oldest stock minus qty (min 0) as Batch #1, plus new batch of `qty` at new cost
    const totalExisting = existingActive.reduce((s, b) => s + b.remainingQty, 0);
    const keepOldQty = Math.max(0, totalExisting - qty);
    if (keepOldQty > 0 && existingActive.length > 0) {
      let leftToKeep = keepOldQty;
      const kept: InventoryCostBatch[] = [];
      for (const b of existingActive) {
        if (leftToKeep <= 0) break;
        const take = Math.min(b.remainingQty, leftToKeep);
        kept.push({ ...b, remainingQty: take });
        leftToKeep -= take;
      }
      combinedActive = qty > 0 ? [...kept, newBatch] : kept;
    } else {
      combinedActive = qty > 0 ? [newBatch] : [];
    }
  }

  const nextStockQty = combinedActive.reduce((sum, b) => sum + b.remainingQty, 0);
  const firstActive = combinedActive[0];

  // Active item cost/sell mirrors the FIRST active FIFO batch so next sale uses old cost first!
  // Once Batch #1 hits 0, deductFifoFromCostBatches automatically switches to Batch #2!
  const nextBuyPrice = firstActive ? firstActive.buyPrice : newBuy;
  const nextSellPrice = firstActive ? firstActive.sellPrice ?? newSell : newSell;

  const exhaustedHistory = (item.costBatches || [])
    .filter((b) => b.remainingQty <= 0)
    .slice(-15);

  return {
    nextCostBatches: [...combinedActive, ...exhaustedHistory],
    nextBuyPrice,
    nextSellPrice,
    nextStockQty,
  };
}

/**
 * Restores returned/cancelled invoice stock back into cost batches cleanly.
 */
export function restoreStockToCostBatches(
  item: InventoryItem,
  restoreQty: number,
  restoreBuyPrice?: number,
  restoreSellPrice?: number,
  nowIso: string = new Date().toISOString(),
  referenceId?: string
): {
  nextCostBatches: InventoryCostBatch[] | undefined;
  nextBuyPrice: number;
  nextSellPrice: number;
  nextStockQty: number;
} {
  const prevStock = Math.max(0, Number(item.stockQuantity) || 0);
  const qty = Math.max(0, Number(restoreQty) || 0);
  const nextStockQty = prevStock + qty;

  if (!Array.isArray(item.costBatches) || item.costBatches.length === 0) {
    return {
      nextCostBatches: item.costBatches,
      nextBuyPrice: Number(item.buyPrice) || 0,
      nextSellPrice: Number(item.sellPrice) || 0,
      nextStockQty,
    };
  }

  const buy =
    restoreBuyPrice !== undefined && Number.isFinite(restoreBuyPrice)
      ? Math.max(0, +restoreBuyPrice.toFixed(3))
      : Math.max(0, Number(item.buyPrice) || 0);
  const sell =
    restoreSellPrice !== undefined && Number.isFinite(restoreSellPrice)
      ? Math.max(0, +restoreSellPrice.toFixed(3))
      : Math.max(0, Number(item.sellPrice) || 0);

  const active = getActiveCostBatches(item).map((b) => ({ ...b }));
  const matchingIdx = active.findIndex((b) => Math.abs(b.buyPrice - buy) < 0.002);

  if (matchingIdx >= 0) {
    active[matchingIdx].remainingQty += qty;
    active[matchingIdx].initialQty = Math.max(
      active[matchingIdx].initialQty,
      active[matchingIdx].remainingQty
    );
  } else if (qty > 0) {
    // Prepend with earlier timestamp so returned original batch sells first
    active.unshift({
      id: `BATCH-RET-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
      date: active[0]?.date ? new Date(new Date(active[0].date).getTime() - 1000).toISOString() : nowIso,
      buyPrice: buy,
      sellPrice: sell,
      initialQty: qty,
      remainingQty: qty,
      source: 'return',
      ...(referenceId ? { referenceId } : {}),
      note: referenceId ? `Restored from ${referenceId}` : 'Returned / Restored stock batch',
    });
  }

  const firstActive = active[0];
  const exhausted = (item.costBatches || []).filter((b) => b.remainingQty <= 0).slice(-15);

  return {
    nextCostBatches: [...active, ...exhausted],
    nextBuyPrice: firstActive ? firstActive.buyPrice : Number(item.buyPrice) || 0,
    nextSellPrice: firstActive ? firstActive.sellPrice ?? Number(item.sellPrice) ?? 0 : Number(item.sellPrice) || 0,
    nextStockQty,
  };
}
