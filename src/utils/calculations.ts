import {
  AgentHandoverRecord,
  BalanceTransferRecord,
  BankAccount,
  CashBankEntry,
  CashBankEntryType,
  ConsignmentItem,
  CreditDebitNote,
  CustomerAdvanceRecord,
  CustomerDueRecord,
  FieldAgent,
  InventoryItem,
  Invoice,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  PartyPaymentRecord,
  PaymentMethod,
  PdcChequeRecord,
  PurchaseRecord,
  RepairJob,
  SaleItem,
  ShopExpense,
  UsedPhonePurchase,
} from '../types';
import { getActiveCostBatches } from './fifoBatches';

export const isConsignmentInventoryItem = (item?: Partial<InventoryItem> | null): boolean => {
  if (!item) return false;
  return Boolean(
    item.isConsignment ||
    item.consignmentId ||
    (typeof item.id === 'string' && item.id.startsWith('PROD-CSG-')) ||
    (typeof item.name === 'string' && item.name.toLowerCase().includes('[consignment')) ||
    (typeof item.description === 'string' && item.description.toLowerCase().startsWith('consignment'))
  );
};

export const isConsignmentSaleItem = (item?: Partial<SaleItem> | null): boolean => {
  if (!item) return false;
  return Boolean(
    item.isConsignment ||
    item.consignmentId ||
    (typeof item.productId === 'string' && item.productId.startsWith('PROD-CSG-')) ||
    (typeof item.productName === 'string' && item.productName.toLowerCase().includes('[consignment'))
  );
};

export interface ConsignmentTotals {
  totalQty: number;
  soldQty: number;
  returnedQty: number;
  remainingQty: number;
  unitPayout: number;
  unitTarget: number;
  advancePaid: number;
  inStockPayoutValue: number;
  inStockTargetValue: number;
  soldPayoutTotal: number;
  grossPayableForSold: number;
  settledPaid: number;
  pendingPayable: number;
  soldRevenue: number;
  shopProfitEarned: number;
}

export const getConsignmentTotals = (c: ConsignmentItem): ConsignmentTotals => {
  const totalQty = typeof c.quantity === 'number' && c.quantity > 1 ? Math.floor(c.quantity) : 1;
  const hasExplicitSoldQty = typeof c.soldQuantity === 'number' && !isNaN(c.soldQuantity);
  const hasExplicitReturnedQty = typeof c.returnedQuantity === 'number' && !isNaN(c.returnedQuantity);

  let soldQty = 0;
  let returnedQty = 0;

  if (hasExplicitSoldQty || hasExplicitReturnedQty) {
    soldQty = hasExplicitSoldQty ? Math.min(totalQty, Math.max(0, c.soldQuantity!)) : 0;
    returnedQty = hasExplicitReturnedQty
      ? Math.min(totalQty - soldQty, Math.max(0, c.returnedQuantity!))
      : 0;
  } else if (c.status === 'returned') {
    returnedQty = totalQty;
  } else if (c.status === 'sold' || c.status === 'settled' || Boolean(c.soldDate)) {
    soldQty = totalQty;
  }

  const remainingQty = Math.max(0, totalQty - soldQty - returnedQty);
  const unitPayout = typeof c.agreedPayoutPrice === 'number' && !isNaN(c.agreedPayoutPrice) ? Math.max(0, c.agreedPayoutPrice) : 0;
  const unitTarget = typeof c.targetSellingPrice === 'number' && !isNaN(c.targetSellingPrice) ? Math.max(0, c.targetSellingPrice) : unitPayout;
  const advancePaid = typeof c.advancePaidToConsignor === 'number' && !isNaN(c.advancePaidToConsignor) ? Math.max(0, c.advancePaidToConsignor) : 0;

  const inStockPayoutValue = +(unitPayout * remainingQty).toFixed(3);
  const inStockTargetValue = +(unitTarget * remainingQty).toFixed(3);
  const soldPayoutTotal = +(unitPayout * soldQty).toFixed(3);

  const calculatedNetPayable = soldQty > 0 ? Math.max(0, +(soldPayoutTotal - advancePaid).toFixed(3)) : 0;
  const grossPayableForSold =
    soldQty > 0
      ? !hasExplicitSoldQty && typeof c.netPayableToConsignor === 'number' && !isNaN(c.netPayableToConsignor)
        ? Math.max(0, c.netPayableToConsignor)
        : calculatedNetPayable
      : 0;

  const settledPaid =
    typeof c.settledAmount === 'number' && !isNaN(c.settledAmount) && c.settledAmount > 0
      ? +c.settledAmount.toFixed(3)
      : c.status === 'settled'
      ? grossPayableForSold > 0
        ? grossPayableForSold
        : Math.max(0, +(unitPayout * totalQty - advancePaid).toFixed(3))
      : 0;

  const pendingPayable =
    c.status === 'settled' ? 0 : Math.max(0, +(grossPayableForSold - settledPaid).toFixed(3));

  const soldRevenue =
    soldQty > 0
      ? typeof c.soldPrice === 'number' && !isNaN(c.soldPrice) && c.soldPrice > 0
        ? +c.soldPrice.toFixed(3)
        : +(unitTarget * soldQty).toFixed(3)
      : 0;

  const shopProfitEarned =
    soldQty > 0
      ? typeof c.shopProfitEarned === 'number' && !isNaN(c.shopProfitEarned)
        ? Math.max(0, +c.shopProfitEarned.toFixed(3))
        : Math.max(0, +(soldRevenue - soldPayoutTotal).toFixed(3))
      : 0;

  return {
    totalQty,
    soldQty,
    returnedQty,
    remainingQty,
    unitPayout,
    unitTarget,
    advancePaid,
    inStockPayoutValue,
    inStockTargetValue,
    soldPayoutTotal,
    grossPayableForSold,
    settledPaid,
    pendingPayable,
    soldRevenue,
    shopProfitEarned,
  };
};

/**
 * Returns ONLY the consignment shop profit not already represented in `invoices`,
 * guaranteeing zero duplicate counting between POS invoices and manual consignment sales.
 */
export const getUninvoicedConsignmentProfit = (c: ConsignmentItem, invoices: Invoice[]): number => {
  const totals = getConsignmentTotals(c);
  if (totals.soldQty <= 0 || totals.shopProfitEarned <= 0) return 0;

  let invoicedUnits = 0;
  const linkedInvIds = new Set<string>(c.soldInvoiceIds || []);
  if (c.soldInvoiceId) linkedInvIds.add(c.soldInvoiceId);

  for (const inv of invoices) {
    const items = inv.items || [];
    for (const it of items) {
      if (!isConsignmentSaleItem(it)) continue;
      const matchesConsignment = it.consignmentId
        ? it.consignmentId === c.id
        : Boolean(c.inventoryItemId && it.productId === c.inventoryItemId) ||
          it.productId === `PROD-${c.id}` ||
          (!(it.productId && it.productId.startsWith('PROD-CSG-') && it.productId !== `PROD-${c.id}`) &&
            linkedInvIds.has(inv.id));
      if (matchesConsignment) {
        invoicedUnits += typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : 1;
      }
    }
  }

  if (invoicedUnits >= totals.soldQty) return 0;
  if (invoicedUnits === 0) return totals.shopProfitEarned;
  const manualUnits = totals.soldQty - invoicedUnits;
  return +(totals.shopProfitEarned * (manualUnits / totals.soldQty)).toFixed(3);
};

export const doesSaleItemMatchConsignment = (saleItem: SaleItem, c: ConsignmentItem): boolean => {
  if (!saleItem || !c) return false;
  if (saleItem.consignmentId) return saleItem.consignmentId === c.id;
  if (c.inventoryItemId && saleItem.productId === c.inventoryItemId) return true;
  if (saleItem.productId === `PROD-${c.id}`) return true;
  if (
    isConsignmentSaleItem(saleItem) &&
    Array.isArray(saleItem.imeis) &&
    c.imei1 &&
    saleItem.imeis.includes(c.imei1)
  ) {
    return true;
  }
  return false;
};

const getInvoiceItemDiscountShare = (invoice: Invoice, item: SaleItem): number => {
  const discount = typeof invoice.discount === 'number' && invoice.discount > 0 ? invoice.discount : 0;
  if (discount <= 0) return 0;
  const items = invoice.items || [];
  const grossSubtotal = items.reduce((sum, it) => {
    const qty = typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : 1;
    const lt = typeof it.lineTotal === 'number' ? it.lineTotal : (Number(it.sellPrice) || 0) * qty;
    return sum + lt;
  }, 0);
  const denom = invoice.subtotal > 0 ? invoice.subtotal : grossSubtotal;
  if (denom <= 0) return 0;
  const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
  const lineTotal = typeof item.lineTotal === 'number' ? item.lineTotal : (Number(item.sellPrice) || 0) * qty;
  return +(discount * (lineTotal / denom)).toFixed(3);
};

export const applyInvoiceSaleToConsignments = (
  consignments: ConsignmentItem[],
  invoice: Invoice
): { nextConsignments: ConsignmentItem[]; changedConsignments: ConsignmentItem[] } => {
  if (!Array.isArray(consignments) || consignments.length === 0 || !invoice?.items?.length) {
    return { nextConsignments: consignments, changedConsignments: [] };
  }

  const changedIds = new Set<string>();
  const nowIso = new Date().toISOString();

  const nextConsignments = consignments.map((c) => {
    const matchedItems = invoice.items.filter((it) => doesSaleItemMatchConsignment(it, c));
    if (matchedItems.length === 0) return c;

    // Prevent duplicate application if invoice ID was already recorded on this consignment
    const existingInvIds = new Set<string>(c.soldInvoiceIds || (c.soldInvoiceId ? [c.soldInvoiceId] : []));
    if (existingInvIds.has(invoice.id)) return c;

    const prevTotals = getConsignmentTotals(c);
    let addedQty = 0;
    let addedRevenue = 0;
    for (const it of matchedItems) {
      const qty = typeof it.quantity === 'number' && it.quantity > 0 ? Math.floor(it.quantity) : 1;
      const lineTotal =
        typeof it.lineTotal === 'number' && !isNaN(it.lineTotal)
          ? it.lineTotal
          : (Number(it.sellPrice) || 0) * qty;
      const discountShare = getInvoiceItemDiscountShare(invoice, it);
      addedQty += qty;
      addedRevenue += Math.max(0, lineTotal - discountShare);
    }

    const maxSellable = Math.max(0, prevTotals.totalQty - prevTotals.returnedQty);
    const newSoldQty = Math.min(maxSellable, prevTotals.soldQty + addedQty);
    const prevSoldRevenue = prevTotals.soldQty > 0 ? prevTotals.soldRevenue : 0;
    const newSoldPrice = +(prevSoldRevenue + addedRevenue).toFixed(3);
    const newSoldPayoutTotal = +(prevTotals.unitPayout * newSoldQty).toFixed(3);
    const newShopProfit = Math.max(0, +(newSoldPrice - newSoldPayoutTotal).toFixed(3));
    const newNetPayable = Math.max(0, +(newSoldPayoutTotal - prevTotals.advancePaid).toFixed(3));
    const remainingAfter = Math.max(0, prevTotals.totalQty - newSoldQty - prevTotals.returnedQty);
    const isFullySettled =
      remainingAfter === 0 &&
      prevTotals.settledPaid >= newNetPayable - 0.001 &&
      (c.status === 'settled' || prevTotals.settledPaid > 0);
    const nextStatus: ConsignmentItem['status'] =
      remainingAfter > 0 ? 'in_stock' : isFullySettled ? 'settled' : 'sold';

    existingInvIds.add(invoice.id);
    changedIds.add(c.id);

    return {
      ...c,
      status: nextStatus,
      soldQuantity: newSoldQty,
      returnedQuantity: prevTotals.returnedQty,
      soldPrice: newSoldPrice,
      soldDate: invoice.date || c.soldDate || nowIso,
      soldInvoiceId: invoice.id,
      soldInvoiceIds: Array.from(existingInvIds),
      soldToCustomerName: invoice.customerName || c.soldToCustomerName || 'Walk-in Customer',
      soldToCustomerPhone: invoice.customerPhone || c.soldToCustomerPhone || '',
      shopProfitEarned: newShopProfit,
      netPayableToConsignor: newNetPayable,
      updatedAt: nowIso,
    };
  });

  const changedConsignments = nextConsignments.filter((c) => changedIds.has(c.id));
  return { nextConsignments, changedConsignments };
};

export const revertInvoiceSaleFromConsignments = (
  consignments: ConsignmentItem[],
  targetInvoice: Invoice
): { nextConsignments: ConsignmentItem[]; changedConsignments: ConsignmentItem[] } => {
  if (!Array.isArray(consignments) || consignments.length === 0 || !targetInvoice) {
    return { nextConsignments: consignments, changedConsignments: [] };
  }

  const changedIds = new Set<string>();
  const nowIso = new Date().toISOString();

  const nextConsignments = consignments.map((c) => {
    const matchedItems = (targetInvoice.items || []).filter((it) => doesSaleItemMatchConsignment(it, c));
    const existingInvIds = c.soldInvoiceIds || (c.soldInvoiceId ? [c.soldInvoiceId] : []);
    const isLinkedById = existingInvIds.includes(targetInvoice.id);
    if (matchedItems.length === 0 && !isLinkedById) return c;

    const prevTotals = getConsignmentTotals(c);
    let removedQty = 0;
    let removedRevenue = 0;
    for (const it of matchedItems) {
      const qty = typeof it.quantity === 'number' && it.quantity > 0 ? Math.floor(it.quantity) : 1;
      const lineTotal =
        typeof it.lineTotal === 'number' && !isNaN(it.lineTotal)
          ? it.lineTotal
          : (Number(it.sellPrice) || 0) * qty;
      const discountShare = getInvoiceItemDiscountShare(targetInvoice, it);
      removedQty += qty;
      removedRevenue += Math.max(0, lineTotal - discountShare);
    }

    const newSoldQty = Math.max(0, prevTotals.soldQty - removedQty);
    const newSoldPrice =
      newSoldQty === 0 ? 0 : Math.max(0, +(prevTotals.soldRevenue - removedRevenue).toFixed(3));
    const newSoldPayoutTotal = +(prevTotals.unitPayout * newSoldQty).toFixed(3);
    const newShopProfit =
      newSoldQty > 0 ? Math.max(0, +(newSoldPrice - newSoldPayoutTotal).toFixed(3)) : 0;
    const newNetPayable =
      newSoldQty > 0 ? Math.max(0, +(newSoldPayoutTotal - prevTotals.advancePaid).toFixed(3)) : 0;
    const remainingAfter = Math.max(0, prevTotals.totalQty - newSoldQty - prevTotals.returnedQty);

    const nextInvoiceIds = existingInvIds.filter((id) => id !== targetInvoice.id);
    let nextStatus: ConsignmentItem['status'] = 'in_stock';
    if (remainingAfter > 0) {
      nextStatus = 'in_stock';
    } else if (newSoldQty > 0) {
      const isFullySettled =
        prevTotals.settledPaid >= newNetPayable - 0.001 &&
        (c.status === 'settled' || prevTotals.settledPaid > 0);
      nextStatus = isFullySettled ? 'settled' : 'sold';
    } else if (prevTotals.returnedQty > 0) {
      nextStatus = 'returned';
    }

    changedIds.add(c.id);

    return {
      ...c,
      status: nextStatus,
      soldQuantity: newSoldQty,
      returnedQuantity: prevTotals.returnedQty,
      soldPrice: newSoldPrice,
      soldInvoiceId: nextInvoiceIds.length > 0 ? nextInvoiceIds[nextInvoiceIds.length - 1] : '',
      soldInvoiceIds: nextInvoiceIds,
      soldDate: newSoldQty > 0 ? c.soldDate : '',
      soldToCustomerName: newSoldQty > 0 ? c.soldToCustomerName : '',
      soldToCustomerPhone: newSoldQty > 0 ? c.soldToCustomerPhone : '',
      shopProfitEarned: newShopProfit,
      netPayableToConsignor: newNetPayable,
      updatedAt: nowIso,
    };
  });

  const changedConsignments = nextConsignments.filter((c) => changedIds.has(c.id));
  return { nextConsignments, changedConsignments };
};

export const syncEditedInvoiceToConsignments = (
  consignments: ConsignmentItem[],
  prevInvoice: Invoice | undefined,
  updatedInvoice: Invoice
): { nextConsignments: ConsignmentItem[]; changedConsignments: ConsignmentItem[] } => {
  if (!prevInvoice || !Array.isArray(consignments) || consignments.length === 0) {
    return { nextConsignments: consignments, changedConsignments: [] };
  }

  // Skip payment-only updates (e.g. DueBook payment collection) without touching consignments
  const prevSig = JSON.stringify({
    items: prevInvoice.items,
    discount: prevInvoice.discount,
    subtotal: prevInvoice.subtotal,
    total: prevInvoice.total,
    date: prevInvoice.date,
    customerName: prevInvoice.customerName,
    customerPhone: prevInvoice.customerPhone,
  });
  const nextSig = JSON.stringify({
    items: updatedInvoice.items,
    discount: updatedInvoice.discount,
    subtotal: updatedInvoice.subtotal,
    total: updatedInvoice.total,
    date: updatedInvoice.date,
    customerName: updatedInvoice.customerName,
    customerPhone: updatedInvoice.customerPhone,
  });
  if (prevSig === nextSig) {
    return { nextConsignments: consignments, changedConsignments: [] };
  }

  const reverted = revertInvoiceSaleFromConsignments(consignments, prevInvoice);
  const reapplied = applyInvoiceSaleToConsignments(reverted.nextConsignments, updatedInvoice);
  const changedMap = new Map<string, ConsignmentItem>();
  reverted.changedConsignments.forEach((c) => changedMap.set(c.id, c));
  reapplied.changedConsignments.forEach((c) => changedMap.set(c.id, c));

  const finalConsignments = reapplied.nextConsignments.map((c) => changedMap.get(c.id) || c);
  return {
    nextConsignments: finalConsignments,
    changedConsignments: Array.from(changedMap.values()),
  };
};

export const syncInventoryEditToConsignments = (
  consignments: ConsignmentItem[],
  updatedInvItem: InventoryItem
): { nextConsignments: ConsignmentItem[]; changedConsignment: ConsignmentItem | null } => {
  if (!Array.isArray(consignments) || !isConsignmentInventoryItem(updatedInvItem)) {
    return { nextConsignments: consignments, changedConsignment: null };
  }

  let changedConsignment: ConsignmentItem | null = null;
  const nowIso = new Date().toISOString();

  const nextConsignments = consignments.map((c) => {
    const matches =
      c.inventoryItemId === updatedInvItem.id ||
      updatedInvItem.consignmentId === c.id ||
      updatedInvItem.id === `PROD-${c.id}`;
    if (!matches) return c;

    const totals = getConsignmentTotals(c);
    const newRemaining = Math.max(0, Math.floor(Number(updatedInvItem.stockQuantity) || 0));
    const newTotalQty = Math.max(1, newRemaining + totals.soldQty + totals.returnedQty);
    const newUnitPayout =
      typeof updatedInvItem.buyPrice === 'number' && !isNaN(updatedInvItem.buyPrice)
        ? Math.max(0, updatedInvItem.buyPrice)
        : totals.unitPayout;
    const newUnitTarget =
      typeof updatedInvItem.sellPrice === 'number' && !isNaN(updatedInvItem.sellPrice)
        ? Math.max(0, updatedInvItem.sellPrice)
        : totals.unitTarget;
    const newImei1 =
      Array.isArray(updatedInvItem.imeiList) && updatedInvItem.imeiList.length > 0 && newTotalQty === 1
        ? updatedInvItem.imeiList[0]
        : c.imei1;

    const hasChange =
      newRemaining !== totals.remainingQty ||
      newTotalQty !== totals.totalQty ||
      newUnitPayout !== totals.unitPayout ||
      newUnitTarget !== totals.unitTarget ||
      newImei1 !== c.imei1;

    if (!hasChange) return c;

    const newSoldPayoutTotal = +(newUnitPayout * totals.soldQty).toFixed(3);
    const newShopProfit =
      totals.soldQty > 0 ? Math.max(0, +(totals.soldRevenue - newSoldPayoutTotal).toFixed(3)) : c.shopProfitEarned;
    const newNetPayable =
      totals.soldQty > 0 ? Math.max(0, +(newSoldPayoutTotal - totals.advancePaid).toFixed(3)) : c.netPayableToConsignor;

    let nextStatus = c.status;
    if (newRemaining > 0) {
      nextStatus = 'in_stock';
    } else if (totals.soldQty > 0) {
      const isFullySettled =
        totals.settledPaid >= (newNetPayable || 0) - 0.001 &&
        (c.status === 'settled' || totals.settledPaid > 0);
      nextStatus = isFullySettled ? 'settled' : 'sold';
    } else if (totals.returnedQty > 0) {
      nextStatus = 'returned';
    }

    const updatedRecord: ConsignmentItem = {
      ...c,
      quantity: newTotalQty,
      agreedPayoutPrice: newUnitPayout,
      targetSellingPrice: newUnitTarget,
      imei1: newImei1,
      status: nextStatus,
      ...(totals.soldQty > 0 ? { shopProfitEarned: newShopProfit, netPayableToConsignor: newNetPayable } : {}),
      updatedAt: nowIso,
    };
    changedConsignment = updatedRecord;
    return updatedRecord;
  });

  return { nextConsignments, changedConsignment };
};

/**
 * Returns the accounting date for an invoice:
 * - For Card sales with a scheduled bank deposit date (`cardSettlementDate`), reports/dashboard count it on that deposit date.
 * - Customer-facing printed/WhatsApp receipts continue using `inv.date` (actual sale timestamp).
 */
export const getInvoiceAccountingDate = (
  inv?: Pick<Invoice, 'date' | 'cardSettlementDate'> | null
): string => {
  if (!inv) return '';
  const cardDate = typeof inv.cardSettlementDate === 'string' ? inv.cardSettlementDate.trim() : '';
  return cardDate || inv.date || '';
};

export const getInvoiceCardFee = (
  inv?: Pick<Invoice, 'cardFeeAmount' | 'invoiceStatus'> | null
): number => {
  if (!inv || inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') return 0;
  return Math.max(0, +(Number(inv.cardFeeAmount) || 0).toFixed(3));
};

/**
 * Detailed financial calculation breakdown for an invoice with partial payment & custom service support.
 */
export interface InvoiceFinancials {
  grossInvoiceTotal: number; // Customer-facing billed total (after any refund, BEFORE card fee deduction)
  cardFeeAmount: number;     // Card processing fee deducted from net sale (never from cost or profit)
  totalSale: number;         // Net invoice sale after card fee deduction
  totalCost: number;         // Sum of (buyPrice * quantity), 0 for custom services and consignment supplier cost
  grossProfit: number;       // Gross profit (unchanged by card fee)
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  paidAmount: number;        // Amount customer has paid so far
  dueAmount: number;         // Remaining balance due (based on grossInvoiceTotal)
  paymentRatio: number;      // Proportion paid (0.0 to 1.0)
  realizedSale: number;      // Proportionate net sale recognized on dashboard (after card fee; consignment profit only)
  realizedCost: number;      // Proportionate cost recognized on dashboard (consignment supplier cost excluded)
  realizedProfit: number;    // Proportionate profit recognized on dashboard (unchanged by card fee)
  serviceSales: number;      // Sales amount from custom service & repair items
  serviceCost: number;       // Spare parts cost amount for repair/service items (0 for pure labor)
  serviceProfit: number;     // Profit amount for service & repair items
  posSales: number;          // Sales amount from physical POS items (consignment contributes profit only)
  posCost: number;           // Cost amount from physical POS items
  posProfit: number;         // Profit amount from physical POS items
}

/**
 * Determines whether an invoice had tax added on top (Exclusive VAT) rather than included in item prices (Inclusive VAT / No VAT).
 */
export const isExclusiveVatInvoice = (
  inv: Pick<Invoice, 'subtotal' | 'discount' | 'tax' | 'total' | 'vatPricingMode'> | null | undefined
): boolean => {
  if (!inv) return false;
  if (inv.vatPricingMode === 'exclusive') return true;
  if (inv.vatPricingMode === 'inclusive' || inv.vatPricingMode === 'none') return false;
  const tax = Number(inv.tax) || 0;
  if (tax <= 0.0005) return false;
  const sub = Number(inv.subtotal) || 0;
  const disc = Number(inv.discount) || 0;
  const tot = Number(inv.total) || 0;
  const exclusiveDiff = Math.abs(sub - disc + tax - tot);
  const inclusiveDiff = Math.abs(sub - disc - tot);
  return exclusiveDiff <= 0.02 && exclusiveDiff < inclusiveDiff;
};

/**
 * Calculates complete financial breakdown for an invoice.
 * Guaranteed 100% profit for Custom Services & Repairs (buyPrice = 0 or isService = true).
 * Strictly applies partial payment logic: if a customer pays partially (e.g. 2000 out of 5000),
 * only the paid amount contributes proportionately to the current sale, cost, and profit.
 */
export const calculateInvoiceFinancials = (inv: Invoice): InvoiceFinancials => {
  if (
    !inv ||
    inv.invoiceStatus === 'Cancelled' ||
    inv.invoiceStatus === 'Returned'
  ) {
    return {
      grossInvoiceTotal: 0,
      cardFeeAmount: 0,
      totalSale: 0,
      totalCost: 0,
      grossProfit: 0,
      paymentStatus: 'Paid',
      paidAmount: 0,
      dueAmount: 0,
      paymentRatio: 0,
      realizedSale: 0,
      realizedCost: 0,
      realizedProfit: 0,
      serviceSales: 0,
      serviceCost: 0,
      serviceProfit: 0,
      posSales: 0,
      posCost: 0,
      posProfit: 0,
    };
  }

  let totalSale = typeof inv.total === 'number' && !isNaN(inv.total) ? inv.total : 0;
  let totalCost = 0;
  let rawProfit = 0;
  let serviceSales = 0;
  let serviceCost = 0;
  let serviceProfit = 0;
  let posSales = 0;
  let posCost = 0;
  let posProfit = 0;
  let consignmentCostDeduction = 0;
  let hasConsignmentItem = false;

  if (Array.isArray(inv.items) && inv.items.length > 0) {
    for (const item of inv.items) {
      const qty = typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1;
      const sellPrice = typeof item.sellPrice === 'number' ? item.sellPrice : 0;
      const lineTotal = typeof item.lineTotal === 'number' ? item.lineTotal : sellPrice * qty;

      if (isConsignmentSaleItem(item)) {
        // Consignment accounting rule:
        // Only the consignment profit is added to Dashboard Total Sale and Total Profit.
        // Supplier's item cost is recorded separately in supplier payable/balance (NOT as shop cost).
        hasConsignmentItem = true;
        const supplierUnitCost = typeof item.buyPrice === 'number' && !isNaN(item.buyPrice) ? Math.max(0, item.buyPrice) : 0;
        const supplierCost = supplierUnitCost * qty;
        const itemProf =
          typeof item.profit === 'number' && !isNaN(item.profit)
            ? Math.max(0, item.profit)
            : Math.max(0, lineTotal - supplierCost);
        consignmentCostDeduction += supplierCost;
        posSales += itemProf;
        posProfit += itemProf;
        rawProfit += itemProf;
        continue;
      }

      const buyPrice = typeof item.buyPrice === 'number' && !isNaN(item.buyPrice) ? Math.max(0, item.buyPrice) : 0;
      const isServiceOrRepair = Boolean(
        item.isService ||
        buyPrice === 0 ||
        item.category === 'Service' ||
        item.category === 'Services' ||
        item.category === 'Custom Service' ||
        item.category === 'Custom Service & Repair' ||
        item.category === 'Repairs & Parts' ||
        item.productId?.startsWith('service_') ||
        item.productId?.startsWith('REP-JOB-') ||
        item.productName?.toLowerCase().includes('service') ||
        item.productName?.toLowerCase().includes('repair') ||
        item.productName?.toLowerCase().includes('software') ||
        item.productName?.toLowerCase().includes('screen replacement') ||
        item.productName?.toLowerCase().includes('charging port')
      );

      if (isServiceOrRepair) {
        // Pure labor service has buyPrice=0 (100% profit); repair job with spare parts records buyPrice = partsCost
        const itemCost = +(buyPrice * qty).toFixed(3);
        const itemProf =
          typeof item.profit === 'number' && !isNaN(item.profit) && buyPrice > 0
            ? item.profit
            : Math.max(0, +(lineTotal - itemCost).toFixed(3));
        totalCost += itemCost;
        serviceSales += lineTotal;
        serviceCost += itemCost;
        serviceProfit += itemProf;
        rawProfit += itemProf;
      } else {
        const itemCost = buyPrice * qty;
        const itemProf = typeof item.profit === 'number' && !isNaN(item.profit)
          ? item.profit
          : Math.max(0, lineTotal - itemCost);
        totalCost += itemCost;
        posSales += lineTotal;
        posCost += itemCost;
        posProfit += itemProf;
        rawProfit += itemProf;
      }
    }
  }

  const discount = typeof inv.discount === 'number' && !isNaN(inv.discount) ? inv.discount : 0;
  let grossProfit = Math.max(0, rawProfit - discount);

  // Fallback to stored totalProfit if calculated is 0 and totalProfit exists (never override consignment 0-margin items)
  if (!hasConsignmentItem && grossProfit === 0 && typeof inv.totalProfit === 'number' && inv.totalProfit > 0) {
    grossProfit = inv.totalProfit;
    totalCost = Math.max(0, totalSale - grossProfit);
  }

  // Payment Status & Partial Payment Ratio Logic
  const paymentStatus = inv.paymentStatus || 'Paid';
  let paymentRatio = 1.0;
  let paidAmount = totalSale;
  let dueAmount = 0;

  if (paymentStatus === 'Due') {
    paymentRatio = 0.0;
    paidAmount = 0;
    dueAmount = totalSale;
  } else if (paymentStatus === 'Partial') {
    paidAmount = typeof inv.paidAmount === 'number' && !isNaN(inv.paidAmount) ? Math.max(0, inv.paidAmount) : 0;
    paymentRatio = totalSale > 0 ? Math.min(1.0, Math.max(0, paidAmount / totalSale)) : 0;
    dueAmount = Math.max(0, +(totalSale - paidAmount).toFixed(3));
  } else {
    // Fully Paid
    paidAmount = typeof inv.paidAmount === 'number' && inv.paidAmount > 0 ? inv.paidAmount : totalSale;
    paymentRatio = 1.0;
    dueAmount = 0;
  }

  const finRefundRaw =
    inv.invoiceStatus === 'Refunded'
      ? Math.max(
          0,
          typeof inv.financialRefundAmount === 'number'
            ? inv.financialRefundAmount
            : Number(inv.refundAmount) || 0
        )
      : 0;
  const refundAmt = Math.min(totalSale, finRefundRaw);
  const cashRefundAmt =
    inv.invoiceStatus === 'Refunded' ? Math.max(0, Number(inv.refundAmount) || 0) : 0;

  if (inv.invoiceStatus === 'Refunded' && totalSale - refundAmt <= 0.001) {
    return {
      grossInvoiceTotal: 0,
      cardFeeAmount: 0,
      totalSale: 0,
      totalCost: 0,
      grossProfit: 0,
      paymentStatus: 'Paid',
      paidAmount: 0,
      dueAmount: 0,
      paymentRatio: 0,
      realizedSale: 0,
      realizedCost: 0,
      realizedProfit: 0,
      serviceSales: 0,
      serviceCost: 0,
      serviceProfit: 0,
      posSales: 0,
      posCost: 0,
      posProfit: 0,
    };
  }
  const netRefundScale =
    inv.invoiceStatus === 'Refunded' && totalSale > 0
      ? Math.max(0, (totalSale - refundAmt) / totalSale)
      : 1;
  if (inv.invoiceStatus === 'Refunded' && (refundAmt > 0 || cashRefundAmt > 0)) {
    totalSale = +(totalSale - refundAmt).toFixed(3);
    grossProfit = Math.max(0, +(grossProfit - refundAmt).toFixed(3));
    if (inv.originalPaidAmount !== undefined) {
      paidAmount = Math.max(0, +(Number(inv.originalPaidAmount) - cashRefundAmt).toFixed(3));
    } else {
      paidAmount = Math.max(0, +(paidAmount - refundAmt).toFixed(3));
    }
    dueAmount = Math.max(0, +(totalSale - paidAmount).toFixed(3));
    paymentRatio = totalSale > 0 ? Math.min(1.0, Math.max(0, paidAmount / totalSale)) : 0;
  }

  // Gross invoice total before card fee deduction (used for customer bills, VAT & due balances)
  const grossInvoiceTotal = +totalSale.toFixed(3);
  const rawCardFee = Math.max(0, +(Number(inv.cardFeeAmount) || 0).toFixed(3));
  const scaledCardFee = paymentStatus === 'Due' ? 0 : +(rawCardFee * netRefundScale).toFixed(3);
  const effectiveCardFee = Math.min(grossInvoiceTotal, scaledCardFee);
  const netTotalSale = Math.max(0, +(grossInvoiceTotal - effectiveCardFee).toFixed(3));

  const effectiveTotalSale = hasConsignmentItem
    ? Math.max(0, +(grossInvoiceTotal - consignmentCostDeduction * netRefundScale).toFixed(3))
    : grossInvoiceTotal;
  const effectivePosSales = hasConsignmentItem
    ? Math.max(0, +((posSales - Math.min(posSales, discount)) * netRefundScale).toFixed(3))
    : +(posSales * netRefundScale).toFixed(3);
  const effectivePosProfit = hasConsignmentItem
    ? Math.max(0, +((posProfit - Math.min(posProfit, discount)) * netRefundScale).toFixed(3))
    : +(posProfit * netRefundScale).toFixed(3);

  const realizedGrossSale = +(effectiveTotalSale * paymentRatio).toFixed(3);
  const realizedSale = Math.max(0, +(realizedGrossSale - Math.min(realizedGrossSale, effectiveCardFee)).toFixed(3));
  const realizedCost = +(totalCost * paymentRatio).toFixed(3);
  const realizedProfit = +(grossProfit * paymentRatio).toFixed(3);

  let realizedServiceSales = +(serviceSales * netRefundScale * paymentRatio).toFixed(3);
  const realizedServiceCost = +(serviceCost * paymentRatio).toFixed(3);
  const realizedServiceProfit = +(serviceProfit * netRefundScale * paymentRatio).toFixed(3);
  let realizedPosSales = +(effectivePosSales * paymentRatio).toFixed(3);
  const realizedPosCost = +(posCost * paymentRatio).toFixed(3);
  const realizedPosProfit = +(effectivePosProfit * paymentRatio).toFixed(3);

  if (effectiveCardFee > 0) {
    const posDed = Math.min(realizedPosSales, effectiveCardFee);
    realizedPosSales = +(realizedPosSales - posDed).toFixed(3);
    const remFee = +(effectiveCardFee - posDed).toFixed(3);
    if (remFee > 0) {
      realizedServiceSales = Math.max(0, +(realizedServiceSales - remFee).toFixed(3));
    }
  }

  return {
    grossInvoiceTotal,
    cardFeeAmount: effectiveCardFee,
    totalSale: netTotalSale,
    totalCost: +totalCost.toFixed(3),
    grossProfit: +grossProfit.toFixed(3),
    paymentStatus,
    paidAmount: +paidAmount.toFixed(3),
    dueAmount,
    paymentRatio,
    realizedSale,
    realizedCost,
    realizedProfit,
    serviceSales: realizedServiceSales,
    serviceCost: realizedServiceCost,
    serviceProfit: realizedServiceProfit,
    posSales: realizedPosSales,
    posCost: realizedPosCost,
    posProfit: realizedPosProfit,
  };
};

/**
 * Accurately calculates the profit of an invoice.
 * Backward-compatible helper that returns realized gross profit.
 */
export const calculateInvoiceProfit = (inv: Invoice): number => {
  return calculateInvoiceFinancials(inv).realizedProfit;
};

/**
 * Detailed financial breakdown for a Balance Transfer record (bKash, BD recharge, local recharge).
 */
export interface TransferFinancials {
  totalSale: number;        // Customer charge in BHD (e.g. 6.400)
  dynamicCost: number;      // Dynamic cost in BHD (e.g. 6.100)
  grossProfit: number;      // Gross profit in BHD (e.g. 0.300)
  paymentStatus: 'Paid' | 'Partial' | 'Due';
  paidAmount: number;
  dueAmount: number;
  paymentRatio: number;
  realizedSale: number;     // Proportionate sale recognized on dashboard
  realizedCost: number;     // Proportionate dynamic cost on dashboard
  realizedProfit: number;   // Proportionate gross profit on dashboard
}

/**
 * Calculates complete universal dynamic cost, profit, and partial payment breakdown for a balance transfer.
 * Universal Dynamic Cost Tracking: Rates/costs entered by user on specific days
 * (e.g. specific rates per unit/1000) are tracked across all sales.
 * Calculation Example: total sale = 6.400, dynamic cost = 6.100 => gross profit = 0.300.
 */
export const calculateTransferFinancials = (t: BalanceTransferRecord): TransferFinancials => {
  if (!t || t.status === 'Returned' || t.status === 'Cancelled') {
    return {
      totalSale: 0,
      dynamicCost: 0,
      grossProfit: 0,
      paymentStatus: 'Paid',
      paidAmount: 0,
      dueAmount: 0,
      paymentRatio: 0,
      realizedSale: 0,
      realizedCost: 0,
      realizedProfit: 0,
    };
  }

  // 1. Total Sale Value (Customer Charge in BHD)
  // Both bKash, BD mobile recharge, and local recharge: Customer Selling Rate / Bill Amount goes entirely into Total Sale.
  const totalSale = typeof t.amountBhd === 'number' && !isNaN(t.amountBhd)
    ? t.amountBhd
    : (t.customerChargeBhd ?? t.sendAmountBhd ?? 0);

  // 2. Dynamic Cost and Gross Profit
  let dynamicCost = 0;
  let grossProfit = 0;

  if (t.type === 'local_recharge') {
    // Rule 3: For local mobile recharges, the entered recharge amount goes fully into Total Sale,
    // and a fixed 2.5% profit is automatically calculated and added to Total Profit.
    grossProfit = +(totalSale * 0.025).toFixed(3);
    dynamicCost = typeof t.costBhd === 'number' && !isNaN(t.costBhd) && t.costBhd > 0
      ? t.costBhd
      : Math.max(0, +(totalSale - grossProfit).toFixed(3));
  } else {
    // Rule 2: Unified Dual-Rate Logic for bKash Transfer & BD Mobile Recharge:
    // Customer Selling Rate / Bill Amount goes entirely into Total Sale.
    // Original Cost Rate (dynamically updated daily) goes into Total Cost.
    // The remaining margin/commission between the selling rate and cost rate goes directly into Total Profit.
    if (typeof t.costBhd === 'number' && !isNaN(t.costBhd) && t.costBhd > 0) {
      dynamicCost = t.costBhd;
    } else if (t.amountBdt && t.costRatePer1000Bdt) {
      dynamicCost = +((t.amountBdt / 1000) * t.costRatePer1000Bdt).toFixed(3);
    } else if (typeof t.profit === 'number' && !isNaN(t.profit)) {
      dynamicCost = Math.max(0, +(totalSale - t.profit).toFixed(3));
    } else {
      dynamicCost = totalSale;
    }
    grossProfit = Math.max(0, +(totalSale - dynamicCost).toFixed(3));
  }

  // 4. Payment Status & Partial Payment Ratio Logic
  const paymentStatus = t.paymentStatus || 'Paid';
  let paymentRatio = 1.0;
  let paidAmount = totalSale;
  let dueAmount = 0;

  if (paymentStatus === 'Due') {
    paymentRatio = 0.0;
    paidAmount = 0;
    dueAmount = typeof t.dueAmount === 'number' ? t.dueAmount : totalSale;
  } else if (paymentStatus === 'Partial') {
    paidAmount = typeof t.paidAmount === 'number' && !isNaN(t.paidAmount) ? Math.max(0, t.paidAmount) : 0;
    paymentRatio = totalSale > 0 ? Math.min(1.0, Math.max(0, paidAmount / totalSale)) : 0;
    dueAmount = Math.max(0, +(totalSale - paidAmount).toFixed(3));
  } else {
    // Fully Paid
    paidAmount = typeof t.paidAmount === 'number' && t.paidAmount > 0 ? t.paidAmount : totalSale;
    paymentRatio = 1.0;
    dueAmount = 0;
  }

  const realizedSale = +(totalSale * paymentRatio).toFixed(3);
  const realizedCost = +(dynamicCost * paymentRatio).toFixed(3);
  const realizedProfit = +(grossProfit * paymentRatio).toFixed(3);

  return {
    totalSale,
    dynamicCost: +dynamicCost.toFixed(3),
    grossProfit: +grossProfit.toFixed(3),
    paymentStatus,
    paidAmount: +paidAmount.toFixed(3),
    dueAmount,
    paymentRatio,
    realizedSale,
    realizedCost,
    realizedProfit,
  };
};

/**
 * Backward-compatible helper for transfer dynamic cost.
 */
export const calculateBalanceTransferCost = (transfer: BalanceTransferRecord): number => {
  return calculateTransferFinancials(transfer).dynamicCost;
};

/**
 * Backward-compatible helper for transfer realized profit.
 */
export const calculateBalanceTransferProfit = (transfer: BalanceTransferRecord): number => {
  return calculateTransferFinancials(transfer).realizedProfit;
};

/**
 * Backward-compatible helper for transfer remaining due.
 */
export const calculateBalanceTransferDue = (transfer: BalanceTransferRecord): number => {
  return calculateTransferFinancials(transfer).dueAmount;
};

/**
 * Backward-compatible helper for transfer realized cost.
 */
export const calculateBalanceTransferRealizedCost = (transfer: BalanceTransferRecord): number => {
  return calculateTransferFinancials(transfer).realizedCost;
};

/**
 * Calculates Total Purchase / Stock Value of active inventory in the shop:
 * sum(item.stockQuantity * item.buyPrice) for all active inventory.
 */
export const calculateTotalPurchaseValue = (inventory: InventoryItem[]): number => {
  if (!Array.isArray(inventory)) return 0;
  const val = inventory.reduce((sum, item) => {
    if (isConsignmentInventoryItem(item)) return sum;
    const qty = typeof item.stockQuantity === 'number' && item.stockQuantity > 0 ? item.stockQuantity : 0;
    const buyPrice = typeof item.buyPrice === 'number' && item.buyPrice > 0 ? item.buyPrice : 0;
    return sum + (qty * buyPrice);
  }, 0);
  return +val.toFixed(3);
};

/**
 * Calculates exact FIFO remaining inventory valuation across active cost batches
 * (falls back seamlessly to stockQuantity * buyPrice for unbatched legacy items).
 */
export const calculateFifoTotalInventoryValue = (inventory: InventoryItem[]): number => {
  if (!Array.isArray(inventory)) return 0;
  const val = inventory.reduce((sum, item) => {
    if (!item || isConsignmentInventoryItem(item)) return sum;
    const batches = getActiveCostBatches(item);
    if (batches.length > 0) {
      return sum + batches.reduce((bs, b) => bs + b.remainingQty * b.buyPrice, 0);
    }
    const qty = Math.max(0, Number(item.stockQuantity) || 0);
    const buyPrice = Math.max(0, Number(item.buyPrice) || 0);
    return sum + qty * buyPrice;
  }, 0);
  return +val.toFixed(3);
};

/**
 * Formats a Date object into local YYYY-MM-DD string.
 */
export const formatIsoLocalDate = (d: Date = new Date()): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

/**
 * Helper to match a date string to current Dashboard or Report filter mode.
 * Supports: 'date' (single day), 'range' (startDate to endDate), 'month', 'year', 'all'.
 */
export const isDateInPeriod = (
  dateStr: string,
  filterMode: 'date' | 'range' | 'month' | 'year' | 'all',
  selectedDate: string,
  selectedMonth: string,
  selectedYear: string,
  rangeStartDate?: string,
  rangeEndDate?: string
): boolean => {
  if (!dateStr) return false;
  if (filterMode === 'all') return true;

  try {
    const localIso = extractLocalDateString(dateStr);
    if (!localIso || !/^\d{4}-\d{2}-\d{2}$/.test(localIso)) return false;

    const yearStr = localIso.slice(0, 4);
    const monthStr = String(parseInt(localIso.slice(5, 7), 10));

    if (filterMode === 'date') {
      return localIso === selectedDate;
    }

    if (filterMode === 'range') {
      if (!rangeStartDate || !rangeEndDate) return true;
      return localIso >= rangeStartDate && localIso <= rangeEndDate;
    }

    if (filterMode === 'year') {
      return selectedYear === 'all' || yearStr === selectedYear;
    }

    // filterMode === 'month'
    const matchYear = selectedYear === 'all' || yearStr === selectedYear;
    const matchMonth = selectedMonth === 'all' || monthStr === selectedMonth;
    return matchYear && matchMonth;
  } catch {
    return false;
  }
};

export const formatLocalDateIso = (d: Date = new Date()): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const extractLocalDateString = (dateStr: string): string => {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  try {
    const d = new Date(trimmed);
    if (isNaN(d.getTime())) return trimmed.slice(0, 10);
    return formatLocalDateIso(d);
  } catch {
    return trimmed.slice(0, 10);
  }
};

export interface DailyFinancialSummary {
  date: string;
  totalSale: number;
  totalCost: number;
  grossProfit: number;
  expenses: number;
  dayNet: number;
  priorDeficit: number;
  clearedFromPrior: number;
  carriedDeficit: number;
  rollingBalance: number;
}

export interface RollingFinancialsResult {
  dailyMap: Map<string, DailyFinancialSummary>;
  allDatesSorted: string[];
  totalSaleAllTime: number;
  totalCostAllTime: number;
  totalGrossProfitAllTime: number;
  totalExpensesAllTime: number;
  totalNetAllTime: number;
  currentActiveDeficit: number;
}

/**
 * Calculates day-by-day financial performance, expense deductions, and rolling deficits.
 */
export const calculateRollingFinancials = (
  invoices: Invoice[],
  transfers: BalanceTransferRecord[],
  expenses: ShopExpense[]
): RollingFinancialsResult => {
  const datesSet = new Set<string>();

  invoices.forEach((inv) => {
    const d = extractLocalDateString(getInvoiceAccountingDate(inv));
    if (d) datesSet.add(d);
  });
  transfers.forEach((t) => {
    if (t.status !== 'Returned' && t.status !== 'Cancelled') {
      const d = extractLocalDateString(t.date);
      if (d) datesSet.add(d);
    }
  });
  expenses.forEach((e) => {
    const d = extractLocalDateString(e.date);
    if (d) datesSet.add(d);
  });

  const allDatesSorted = Array.from(datesSet).sort();

  const dailyMap = new Map<string, DailyFinancialSummary>();
  let accumulatedDeficit = 0;
  let totalSaleAllTime = 0;
  let totalCostAllTime = 0;
  let totalGrossProfitAllTime = 0;
  let totalExpensesAllTime = 0;

  for (const date of allDatesSorted) {
    // Invoices for this day (accounting date respects Card Deposit Date)
    const dayInvoices = invoices.filter((inv) => extractLocalDateString(getInvoiceAccountingDate(inv)) === date);
    let dayInvSale = 0;
    let dayInvCost = 0;
    let dayInvProfit = 0;

    dayInvoices.forEach((inv) => {
      const f = calculateInvoiceFinancials(inv);
      dayInvSale += f.realizedSale;
      dayInvCost += f.realizedCost;
      dayInvProfit += f.realizedProfit;
    });

    // Transfers for this day
    const dayTransfers = transfers.filter(
      (t) => t.status !== 'Returned' && t.status !== 'Cancelled' && extractLocalDateString(t.date) === date
    );
    let dayTrSale = 0;
    let dayTrCost = 0;
    let dayTrProfit = 0;

    dayTransfers.forEach((t) => {
      const f = calculateTransferFinancials(t);
      dayTrSale += f.realizedSale;
      dayTrCost += f.realizedCost;
      dayTrProfit += f.realizedProfit;
    });

    const daySale = +(dayInvSale + dayTrSale).toFixed(3);
    const dayCost = +(dayInvCost + dayTrCost).toFixed(3);
    const grossProfit = +(dayInvProfit + dayTrProfit).toFixed(3);

    totalSaleAllTime += daySale;
    totalCostAllTime += dayCost;
    totalGrossProfitAllTime += grossProfit;

    // Expenses for this day
    const dayExpenses = expenses.filter((e) => extractLocalDateString(e.date) === date);
    const dayExpTotal = +dayExpenses.reduce((sum, e) => sum + (e.amount || 0), 0).toFixed(3);
    totalExpensesAllTime += dayExpTotal;

    const dayNet = +(grossProfit - dayExpTotal).toFixed(3);
    const priorDeficit = accumulatedDeficit;

    let clearedFromPrior = 0;
    let carriedDeficit = 0;
    let rollingBalance = 0;

    if (dayNet < 0) {
      carriedDeficit = +(priorDeficit + Math.abs(dayNet)).toFixed(3);
      accumulatedDeficit = carriedDeficit;
      clearedFromPrior = 0;
      rollingBalance = -carriedDeficit;
    } else {
      clearedFromPrior = +Math.min(priorDeficit, dayNet).toFixed(3);
      carriedDeficit = +(priorDeficit - clearedFromPrior).toFixed(3);
      accumulatedDeficit = carriedDeficit;
      rollingBalance = +(dayNet - priorDeficit).toFixed(3);
    }

    dailyMap.set(date, {
      date,
      totalSale: daySale,
      totalCost: dayCost,
      grossProfit,
      expenses: dayExpTotal,
      dayNet,
      priorDeficit,
      clearedFromPrior,
      carriedDeficit,
      rollingBalance,
    });
  }

  totalSaleAllTime = +totalSaleAllTime.toFixed(3);
  totalCostAllTime = +totalCostAllTime.toFixed(3);
  totalGrossProfitAllTime = +totalGrossProfitAllTime.toFixed(3);
  totalExpensesAllTime = +totalExpensesAllTime.toFixed(3);
  const totalNetAllTime = +(totalGrossProfitAllTime - totalExpensesAllTime).toFixed(3);

  return {
    dailyMap,
    allDatesSorted,
    totalSaleAllTime,
    totalCostAllTime,
    totalGrossProfitAllTime,
    totalExpensesAllTime,
    totalNetAllTime,
    currentActiveDeficit: accumulatedDeficit,
  };
};

export const isBankPaymentMethod = (method?: string | null): boolean => {
  if (!method) return false;
  const m = method.trim().toLowerCase();
  return (
    m === 'benefitpay' ||
    m === 'card' ||
    m === 'bank transfer' ||
    m === 'online' ||
    m.includes('benefit') ||
    m.includes('bank') ||
    m.includes('card')
  );
};

export interface OwnerHandoverPeriodSummary {
  fromDate: string;
  toDate: string;
  periodTotalSale: number;
  periodCashSale: number;
  periodBankSale: number;
  periodBenefitPaySale: number;
  periodCardSale: number;
  periodBankTransferSale: number;
  periodInvoiceSale: number;
  periodTransferSale: number;
  periodConsignmentProfitSale: number;
  periodProfit: number; // Gross reference profit — NEVER reduced by handover purchases
  handoverPurchasesTotal: number; // Strictly summed for handover purchases within [fromDate..toDate]
  cashPurchasesTotal: number;
  bankPurchasesTotal: number;
  netOwnerHandoverAmount: number; // periodTotalSale - handoverPurchasesTotal
  netCashHandover: number; // periodCashSale - cashPurchasesTotal
  netBankHandover: number; // periodBankSale - bankPurchasesTotal
  filteredInvoices: Invoice[];
  filteredTransfers: BalanceTransferRecord[];
  filteredPurchases: OwnerHandoverPurchase[];
  invoiceCount: number;
  transferCount: number;
  purchaseCount: number;
}

/**
 * Computes exact Owner Handover figures with Cash & Bank channel separation for an inclusive [fromDate .. toDate] range.
 * Accounting contract:
 *  - Period Total Sale matches Dashboard rules (POS invoices with consignment profit-only rule + uninvoiced consignment profit + valid balance transfers).
 *  - Bank Sales come from BenefitPay, Card, Bank Transfer, and Online invoices; Cash Sales are the remaining realized sales so periodCashSale + periodBankSale === periodTotalSale exactly.
 *  - Handover Purchases whose local YYYY-MM-DD date falls within [fromDate .. toDate] are subtracted STRICTLY from their matching Cash/Bank bucket and Total Sale, NOT from Profit.
 *  - Main shop Purchases and Inventory are never included or modified.
 */
export const calculateOwnerHandoverPeriodSummary = (params: {
  fromDate: string;
  toDate: string;
  invoices: Invoice[];
  balanceTransfers?: BalanceTransferRecord[];
  consignments?: ConsignmentItem[];
  handoverPurchases?: OwnerHandoverPurchase[];
}): OwnerHandoverPeriodSummary => {
  const {
    fromDate,
    toDate,
    invoices = [],
    balanceTransfers = [],
    consignments = [],
    handoverPurchases = [],
  } = params;

  const start = fromDate && toDate && fromDate > toDate ? toDate : fromDate;
  const end = fromDate && toDate && fromDate > toDate ? fromDate : toDate;

  const filteredInvoices = invoices.filter((inv) =>
    isDateInPeriod(getInvoiceAccountingDate(inv), 'range', '', '', '', start, end)
  );

  let invSales = 0;
  let invProfit = 0;
  let invBankSales = 0;
  let benefitPaySales = 0;
  let cardSales = 0;
  let bankTransferSales = 0;

  for (const inv of filteredInvoices) {
    const f = calculateInvoiceFinancials(inv);
    invSales += f.realizedSale;
    invProfit += f.realizedProfit;

    const pm = (inv.paymentMethod || '').trim().toLowerCase();
    if (isBankPaymentMethod(pm)) {
      invBankSales += f.realizedSale;
      if (pm === 'benefitpay' || pm.includes('benefit')) {
        benefitPaySales += f.realizedSale;
      } else if (pm === 'card' || pm.includes('card')) {
        cardSales += f.realizedSale;
      } else {
        bankTransferSales += f.realizedSale;
      }
    }
  }

  let manualCsgProfit = 0;
  for (const c of consignments) {
    const manualProfit = getUninvoicedConsignmentProfit(c, invoices);
    if (manualProfit <= 0) continue;
    const saleDate = c.soldDate || c.updatedAt || c.date;
    if (isDateInPeriod(saleDate, 'range', '', '', '', start, end)) {
      manualCsgProfit += manualProfit;
    }
  }

  const filteredTransfers = balanceTransfers.filter((t) => {
    if (!t || t.status === 'Returned' || t.status === 'Cancelled') return false;
    return isDateInPeriod(t.date, 'range', '', '', '', start, end);
  });

  let trSales = 0;
  let trProfit = 0;
  for (const t of filteredTransfers) {
    const f = calculateTransferFinancials(t);
    trSales += f.realizedSale;
    trProfit += f.realizedProfit;
  }

  const filteredPurchases = handoverPurchases
    .filter((p) => {
      if (!p || !p.date) return false;
      const localDate = extractLocalDateString(p.date);
      if (!localDate) return false;
      if (start && localDate < start) return false;
      if (end && localDate > end) return false;
      return true;
    })
    .sort((a, b) => {
      const da = extractLocalDateString(a.date);
      const db = extractLocalDateString(b.date);
      if (da !== db) return db.localeCompare(da);
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

  const bankPurchasesTotal = +filteredPurchases
    .filter((p) => p.paymentSource === 'bank')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    .toFixed(3);

  const cashPurchasesTotal = +filteredPurchases
    .filter((p) => p.paymentSource !== 'bank')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0)
    .toFixed(3);

  const handoverPurchasesTotal = +(cashPurchasesTotal + bankPurchasesTotal).toFixed(3);

  const periodTotalSale = +(invSales + manualCsgProfit + trSales).toFixed(3);
  const periodBankSale = +invBankSales.toFixed(3);
  const periodCashSale = +(periodTotalSale - periodBankSale).toFixed(3);
  const periodProfit = +(invProfit + manualCsgProfit + trProfit).toFixed(3);

  const netOwnerHandoverAmount = +(periodTotalSale - handoverPurchasesTotal).toFixed(3);
  const netBankHandover = +(periodBankSale - bankPurchasesTotal).toFixed(3);
  const netCashHandover = +(periodCashSale - cashPurchasesTotal).toFixed(3);

  return {
    fromDate: start,
    toDate: end,
    periodTotalSale,
    periodCashSale,
    periodBankSale,
    periodBenefitPaySale: +benefitPaySales.toFixed(3),
    periodCardSale: +cardSales.toFixed(3),
    periodBankTransferSale: +bankTransferSales.toFixed(3),
    periodInvoiceSale: +invSales.toFixed(3),
    periodTransferSale: +trSales.toFixed(3),
    periodConsignmentProfitSale: +manualCsgProfit.toFixed(3),
    periodProfit,
    handoverPurchasesTotal,
    cashPurchasesTotal,
    bankPurchasesTotal,
    netOwnerHandoverAmount,
    netCashHandover,
    netBankHandover,
    filteredInvoices,
    filteredTransfers,
    filteredPurchases,
    invoiceCount: filteredInvoices.length,
    transferCount: filteredTransfers.length,
    purchaseCount: filteredPurchases.length,
  };
};

export type CashBankMovementSource =
  | 'manual_entry'
  | 'pos_invoice'
  | 'invoice_refund'
  | 'balance_transfer'
  | 'repair'
  | 'due_collection'
  | 'customer_advance'
  | 'expense'
  | 'purchase'
  | 'used_phone'
  | 'consignment'
  | 'handover_purchase'
  | 'owner_handover'
  | 'agent_handover'
  | 'card_settlement'
  | 'pdc_cheque'
  | 'party_payment'
  | 'credit_debit_note';

export interface PendingSettlementItem {
  key: string;
  sourceType: 'invoice' | 'invoice_due' | 'transfer' | 'transfer_due' | 'repair' | 'repair_due' | 'manual_due' | 'customer_advance' | 'party_payment';
  recordId: string;
  paymentLogId?: string;
  date: string; // Local YYYY-MM-DD
  sortTime: number;
  customerName: string;
  customerPhone?: string;
  paymentMethod: PaymentMethod;
  amount: number;
  preferredBankAccountId?: string;
  preferredBankName?: string;
  subtitle: string;
}

export interface CashBankLedgerRow {
  id: string;
  date: string; // YYYY-MM-DD
  sortTime: number;
  source: CashBankMovementSource;
  entryType?: CashBankEntryType;
  title: string;
  subtitle: string;
  channel: 'cash' | 'bank' | 'transfer';
  channelLabel: string;
  cashDelta: number;
  bankDelta: number;
  displayAmount?: number;
  bankAccountId?: string;
  bankName?: string;
  toBankAccountId?: string;
  toBankName?: string;
  agentId?: string;
  referenceId?: string;
  rawEntry?: CashBankEntry;
}

export interface BankAccountBalanceSummary {
  account: BankAccount;
  openingBalance: number;
  inflow: number;
  outflow: number;
  transferIn: number;
  transferOut: number;
  currentBalance: number;
}

export interface CashAndBankSummary {
  openingCash: number;
  openingBank: number;
  totalOpening: number;
  startDate: string;
  endDate: string;

  // Cash Drawer Totals
  cashInflow: number;
  cashOutflow: number;
  netCashChange: number;
  currentCashBalance: number;

  // Bank Account Totals
  bankInflow: number;
  bankOutflow: number;
  netBankChange: number;
  currentBankBalance: number;

  // Per-Bank Breakdown & Agent Hand Cash
  bankAccounts: BankAccountBalanceSummary[];
  unassignedBankOpening: number;
  unassignedBankBalance: number;
  totalAgentHandCashHeld: number;

  // Combined Liquid Shop Balance (Shop Drawer + All Banks)
  totalLiquidBalance: number;

  // Detailed Cash Breakdown
  posCashIn: number;
  agentHandoverCashIn: number;
  transferCashIn: number;
  repairCashIn: number;
  dueAndAdvanceCashIn: number;
  manualCashIn: number;
  bankToCashIn: number;

  expensesCashOut: number;
  purchasesCashOut: number;
  usedPhoneCashOut: number;
  consignmentCashOut: number;
  handoverPurchasesCashOut: number;
  ownerHandoverCashOut: number;
  manualCashOut: number;
  cashToBankOut: number;
  refundCashOut: number;

  // Detailed Bank Breakdown
  benefitPayIn: number;
  cardIn: number;
  bankTransferOnlineIn: number;
  posBankIn: number;
  repairBankIn: number;
  agentHandoverBankIn: number;
  transferBankIn: number;
  dueAndAdvanceBankIn: number;
  manualBankIn: number;
  cashToBankIn: number;

  expensesBankOut: number;
  purchasesBankOut: number;
  usedPhoneBankOut: number;
  consignmentBankOut: number;
  handoverPurchasesBankOut: number;
  ownerHandoverBankOut: number;
  manualBankOut: number;
  bankToCashOut: number;
  refundBankOut: number;
  bankToBankVolume: number;

  // Pending Settlements (Card/POS & Bank Transfers awaiting bank clearance)
  pendingSettlements: PendingSettlementItem[];
  pendingSettlementTotal: number;

  // Post-Dated Cheques (PDC) Register Summary
  pdcClearedBankIn: number;
  pdcClearedBankOut: number;
  pdcPendingReceivedTotal: number;
  pdcPendingIssuedTotal: number;
  pdcDueOrOverdueCount: number;

  ledgerRows: CashBankLedgerRow[];
}

export const calculateCashAndBankSummary = (params: {
  openingCashBalance?: number;
  openingBankBalance?: number;
  startDate?: string;
  endDate?: string;
  includeHandoverDeductions?: boolean;
  bankAccounts?: BankAccount[];
  agentHandovers?: AgentHandoverRecord[];
  invoices?: Invoice[];
  balanceTransfers?: BalanceTransferRecord[];
  repairs?: RepairJob[];
  customerDues?: CustomerDueRecord[];
  customerAdvances?: CustomerAdvanceRecord[];
  expenses?: ShopExpense[];
  purchases?: PurchaseRecord[];
  usedPhones?: UsedPhonePurchase[];
  consignments?: ConsignmentItem[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  ownerHandovers?: OwnerHandoverRecord[];
  cashBankEntries?: CashBankEntry[];
  pdcCheques?: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}): CashAndBankSummary => {
  const {
    openingCashBalance = 0,
    openingBankBalance = 0,
    startDate = '',
    endDate = '',
    includeHandoverDeductions = true,
    bankAccounts = [],
    agentHandovers = [],
    invoices = [],
    balanceTransfers = [],
    repairs = [],
    customerDues = [],
    customerAdvances = [],
    expenses = [],
    purchases = [],
    usedPhones = [],
    consignments = [],
    ownerHandoverPurchases = [],
    ownerHandovers = [],
    cashBankEntries = [],
    pdcCheques = [],
    partyPayments = [],
    creditDebitNotes = [],
  } = params;

  const bankOpeningFromAccounts = bankAccounts.reduce(
    (s, acc) => s + (Number(acc.openingBalance) || 0),
    0
  );
  const unassignedBankOpening = +(Number(openingBankBalance) || 0).toFixed(3);
  const openingCash = +(Number(openingCashBalance) || 0).toFixed(3);
  const openingBank = +(unassignedBankOpening + bankOpeningFromAccounts).toFixed(3);
  const totalOpening = +(openingCash + openingBank).toFixed(3);

  const inRange = (dateStr?: string): boolean => {
    if (!dateStr) return !startDate && !endDate;
    const local = extractLocalDateString(dateStr);
    if (!local) return false;
    if (startDate && local < startDate) return false;
    if (endDate && local > endDate) return false;
    return true;
  };

  const upToEndDate = (dateStr?: string): boolean => {
    if (!endDate) return true;
    if (!dateStr) return false;
    const local = extractLocalDateString(dateStr);
    if (!local) return false;
    return local <= endDate;
  };

  const toSortTime = (dateStr?: string, fallback?: string): number => {
    const t = new Date(dateStr || fallback || 0).getTime();
    return isNaN(t) ? 0 : t;
  };

  // Multi-bank ledger accumulators
  const bankAccMap = new Map<string, BankAccount>(bankAccounts.map((b) => [b.id, b]));
  const bankStatsMap = new Map<
    string,
    { inflow: number; outflow: number; transferIn: number; transferOut: number }
  >();
  for (const b of bankAccounts) {
    bankStatsMap.set(b.id, { inflow: 0, outflow: 0, transferIn: 0, transferOut: 0 });
  }
  let unassignedBankDelta = 0;

  const activeBanks = bankAccounts.filter((b) => b.status === 'active');
  const defaultBank =
    activeBanks.find((b) => b.isDefault) || activeBanks[0] || bankAccounts[0];

  const resolveBankAccount = (
    explicitId?: string,
    hint?: string
  ): BankAccount | undefined => {
    if (explicitId && bankAccMap.has(explicitId)) {
      return bankAccMap.get(explicitId);
    }
    if (bankAccounts.length === 0) return undefined;
    const lower = (hint || '').toLowerCase();
    if (lower.includes('benefit')) {
      const match = activeBanks.find((b) => b.channelTag === 'BenefitPay');
      if (match) return match;
    } else if (lower.includes('card')) {
      const match = activeBanks.find((b) => b.channelTag === 'Card Settlement');
      if (match) return match;
    } else if (lower.includes('bank') || lower.includes('online')) {
      const match = activeBanks.find((b) => b.channelTag === 'Bank Account');
      if (match) return match;
    }
    return defaultBank;
  };

  const getBankDisplayName = (acc?: BankAccount, fallback?: string): string => {
    if (acc) return `${acc.bankName} · ${acc.accountName}`;
    return fallback || 'General Bank';
  };

  const applyBankFlow = (
    accId: string | undefined,
    amount: number,
    kind: 'inflow' | 'outflow' | 'transferIn' | 'transferOut'
  ) => {
    if (amount <= 0) return;
    if (accId && bankStatsMap.has(accId)) {
      const st = bankStatsMap.get(accId)!;
      st[kind] += amount;
    } else {
      if (kind === 'inflow' || kind === 'transferIn') unassignedBankDelta += amount;
      else unassignedBankDelta -= amount;
    }
  };

  let posCashIn = 0;
  let agentHandoverCashIn = 0;
  let transferCashIn = 0;
  let repairCashIn = 0;
  let dueAndAdvanceCashIn = 0;
  let manualCashIn = 0;
  let bankToCashIn = 0;

  let expensesCashOut = 0;
  let purchasesCashOut = 0;
  let usedPhoneCashOut = 0;
  let consignmentCashOut = 0;
  let handoverPurchasesCashOut = 0;
  let ownerHandoverCashOut = 0;
  let manualCashOut = 0;
  let cashToBankOut = 0;

  let benefitPayIn = 0;
  let cardIn = 0;
  let bankTransferOnlineIn = 0;
  let posBankIn = 0;
  let repairBankIn = 0;
  let agentHandoverBankIn = 0;
  let transferBankIn = 0;
  let dueAndAdvanceBankIn = 0;
  let manualBankIn = 0;
  let cashToBankIn = 0;

  let expensesBankOut = 0;
  let purchasesBankOut = 0;
  let usedPhoneBankOut = 0;
  let consignmentBankOut = 0;
  let handoverPurchasesBankOut = 0;
  let ownerHandoverBankOut = 0;
  let manualBankOut = 0;
  let bankToCashOut = 0;
  let refundCashOut = 0;
  let refundBankOut = 0;
  let bankToBankVolume = 0;
  let pdcClearedBankIn = 0;
  let pdcClearedBankOut = 0;
  let pdcPendingReceivedTotal = 0;
  let pdcPendingIssuedTotal = 0;
  let pdcDueOrOverdueCount = 0;

  let totalAgentCashCollectedUpToEnd = 0;
  let totalAgentHandedOverUpToEnd = 0;

  const pendingSettlements: PendingSettlementItem[] = [];
  const ledgerRows: CashBankLedgerRow[] = [];

  // 1. POS Invoices (inflows + dated due collections + any cash/bank refunds)
  // NOTE: Cash collected on invoices attributed to a Field Agent (inv.agentId) sits in
  // the Agent's Hand Cash wallet until formally handed over via AgentHandoverRecord!
  // Bank/BenefitPay/Card payments on agent invoices go straight to Shop Bank.
  for (const inv of invoices) {
    if (!inv) continue;

    const hasAgent = Boolean(inv.agentId && inv.agentId.trim());
    const total = Number(inv.originalTotal ?? inv.total) || 0;
    const rawPaid =
      inv.originalPaidAmount !== undefined
        ? Math.max(0, Number(inv.originalPaidAmount) || 0)
        : inv.paymentStatus === 'Due'
        ? 0
        : inv.paymentStatus === 'Paid'
        ? typeof inv.paidAmount === 'number' && inv.paidAmount > 0
          ? inv.paidAmount
          : total
        : Math.max(0, Number(inv.paidAmount) || 0);
    const advUsed = Math.max(0, Number(inv.advanceUsed) || 0);
    const pm = (inv.paymentMethod || 'Cash').trim();
    const collectedTotal =
      pm === 'Customer Advance'
        ? Math.max(0, rawPaid - (advUsed > 0 ? advUsed : total))
        : Math.max(0, rawPaid - advUsed);

    const invPayHistory = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
    const loggedHistorySum = invPayHistory.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
    const initialCollected = +Math.max(0, collectedTotal - loggedHistorySum).toFixed(3);

    // Track cumulative agent hand cash collected up to endDate
    if (hasAgent && initialCollected > 0 && !isBankPaymentMethod(pm) && upToEndDate(inv.date)) {
      totalAgentCashCollectedUpToEnd += initialCollected;
    }

    // 1a. Original Sale Collection
    if (initialCollected > 0) {
      if (isBankPaymentMethod(pm)) {
        if (inv.settlementStatus === 'pending') {
          if (upToEndDate(inv.date)) {
            const preferred = resolveBankAccount(inv.bankAccountId, pm);
            pendingSettlements.push({
              key: `invoice::${inv.id}`,
              sourceType: 'invoice',
              recordId: inv.id,
              date: extractLocalDateString(inv.date),
              sortTime: toSortTime(inv.date),
              customerName: inv.customerName || 'Walk-in Customer',
              customerPhone: inv.customerPhone,
              paymentMethod: pm as PaymentMethod,
              amount: initialCollected,
              preferredBankAccountId: inv.bankAccountId || preferred?.id,
              preferredBankName: inv.bankName || preferred?.bankName,
              subtitle: `POS Sale · ${inv.id} · ${pm}`,
            });
          }
        } else {
          const isExplicitSettlement = inv.settlementStatus === 'settled' && Boolean(inv.settledDate);
          const effectiveDate = inv.settledDate || inv.cardSettlementDate || inv.date;
          if (inRange(effectiveDate)) {
            const localDate = extractLocalDateString(effectiveDate);
            const sortTime = toSortTime(effectiveDate, inv.date);
            const targetBank = resolveBankAccount(inv.settledBankAccountId || inv.bankAccountId, pm);
            const posCardFee = !inv.settlementExpenseId
              ? Math.min(initialCollected, Math.max(0, +(Number(inv.cardFeeAmount) || 0).toFixed(3)))
              : 0;
            const netBankCollected = +Math.max(0, initialCollected - posCardFee).toFixed(3);
            applyBankFlow(targetBank?.id, netBankCollected, 'inflow');
            posBankIn += netBankCollected;
            const lower = pm.toLowerCase();
            if (lower === 'benefitpay' || lower.includes('benefit')) {
              benefitPayIn += netBankCollected;
            } else if (lower === 'card' || lower.includes('card')) {
              cardIn += netBankCollected;
            } else {
              bankTransferOnlineIn += netBankCollected;
            }
            ledgerRows.push({
              id: `inv-${inv.id}`,
              date: localDate,
              sortTime,
              source: isExplicitSettlement ? 'card_settlement' : 'pos_invoice',
              title: inv.customerName || 'Walk-in Customer',
              subtitle: isExplicitSettlement
                ? `Settled ${pm} · ${inv.id}${posCardFee > 0 ? ` · Fee: -${posCardFee.toFixed(3)}` : ''}${inv.settlementRef ? ` · Ref: ${inv.settlementRef}` : ''}`
                : `POS Sale · ${inv.id} · ${pm}${posCardFee > 0 ? ` · Fee: -${posCardFee.toFixed(3)}` : ''}${hasAgent && inv.agentName ? ` · Agent: ${inv.agentName}` : ''}`,
              channel: 'bank',
              channelLabel: isExplicitSettlement ? `${pm} Settled` : pm,
              cashDelta: 0,
              bankDelta: netBankCollected,
              bankAccountId: targetBank?.id,
              bankName: getBankDisplayName(targetBank, inv.settledBankName || inv.bankName),
              agentId: inv.agentId,
              referenceId: inv.id,
            });
          }
        }
      } else if (!hasAgent && inRange(inv.date)) {
        const localDate = extractLocalDateString(inv.date);
        const sortTime = toSortTime(inv.date);
        posCashIn += initialCollected;
        ledgerRows.push({
          id: `inv-${inv.id}`,
          date: localDate,
          sortTime,
          source: 'pos_invoice',
          title: inv.customerName || 'Walk-in Customer',
          subtitle: `POS Sale · ${inv.id} · ${pm}`,
          channel: 'cash',
          channelLabel: pm,
          cashDelta: initialCollected,
          bankDelta: 0,
          referenceId: inv.id,
        });
      }
    }

    // 1a-ii. Dated Due Collections on this Invoice (skip logs created by PDC clearance to avoid double counting)
    for (const log of invPayHistory) {
      if (log.viaPdcId || log.viaPartyPaymentId) continue;
      const logAmt = +Math.max(0, Number(log.amount) || 0).toFixed(3);
      if (logAmt <= 0) continue;
      const logPm = (log.paymentMethod || 'Cash').trim();
      if (logPm === 'Customer Advance') continue;

      if (hasAgent && !isBankPaymentMethod(logPm) && upToEndDate(log.date)) {
        totalAgentCashCollectedUpToEnd += logAmt;
      }

      if (isBankPaymentMethod(logPm)) {
        if (log.settlementStatus === 'pending') {
          if (upToEndDate(log.date)) {
            const preferred = resolveBankAccount(log.bankAccountId || inv.bankAccountId, logPm);
            pendingSettlements.push({
              key: `invoice_due::${inv.id}::${log.id}`,
              sourceType: 'invoice_due',
              recordId: inv.id,
              paymentLogId: log.id,
              date: extractLocalDateString(log.date),
              sortTime: toSortTime(log.date),
              customerName: inv.customerName || 'Invoice Due Collection',
              customerPhone: inv.customerPhone,
              paymentMethod: logPm as PaymentMethod,
              amount: logAmt,
              preferredBankAccountId: log.bankAccountId || inv.bankAccountId || preferred?.id,
              preferredBankName: log.bankName || inv.bankName || preferred?.bankName,
              subtitle: `Invoice Due · ${inv.id} · ${logPm}`,
            });
          }
        } else {
          const isExplicitSettlement = log.settlementStatus === 'settled' && Boolean(log.settledDate);
          const effectiveDate = log.settledDate || log.date;
          if (!inRange(effectiveDate)) continue;
          const localDate = extractLocalDateString(effectiveDate);
          const sortTime = toSortTime(effectiveDate, log.date);
          const targetBank = resolveBankAccount(
            log.settledBankAccountId || log.bankAccountId || inv.bankAccountId,
            logPm
          );
          applyBankFlow(targetBank?.id, logAmt, 'inflow');
          dueAndAdvanceBankIn += logAmt;
          const lower = logPm.toLowerCase();
          if (lower === 'benefitpay' || lower.includes('benefit')) {
            benefitPayIn += logAmt;
          } else if (lower === 'card' || lower.includes('card')) {
            cardIn += logAmt;
          } else {
            bankTransferOnlineIn += logAmt;
          }
          ledgerRows.push({
            id: `inv-due-${inv.id}-${log.id}`,
            date: localDate,
            sortTime,
            source: isExplicitSettlement ? 'card_settlement' : 'due_collection',
            title: inv.customerName || 'Invoice Due Collection',
            subtitle: isExplicitSettlement
              ? `Settled Due ${logPm} · ${inv.id}${log.settlementRef ? ` · Ref: ${log.settlementRef}` : ''}`
              : `Invoice Due · ${inv.id} · ${logPm}`,
            channel: 'bank',
            channelLabel: isExplicitSettlement ? `${logPm} Settled` : logPm,
            cashDelta: 0,
            bankDelta: logAmt,
            bankAccountId: targetBank?.id,
            bankName: getBankDisplayName(targetBank, log.settledBankName || log.bankName || inv.bankName),
            referenceId: inv.id,
          });
        }
      } else if (!hasAgent && inRange(log.date)) {
        const localDate = extractLocalDateString(log.date);
        const sortTime = toSortTime(log.date);
        dueAndAdvanceCashIn += logAmt;
        ledgerRows.push({
          id: `inv-due-${inv.id}-${log.id}`,
          date: localDate,
          sortTime,
          source: 'due_collection',
          title: inv.customerName || 'Invoice Due Collection',
          subtitle: `Invoice Due · ${inv.id} · ${logPm}`,
          channel: 'cash',
          channelLabel: logPm,
          cashDelta: logAmt,
          bankDelta: 0,
          referenceId: inv.id,
        });
      }
    }

    // 1b. Invoice Refunds / Return Payouts (excluding Customer Advance wallet credits)
    const refundAmt = +(Number(inv.refundAmount) || 0).toFixed(3);
    const refundDateIso = inv.refundDate || inv.returnedAt || inv.date;
    const refPm = (inv.refundMethod || inv.paymentMethod || 'Cash').trim();
    if (
      refundAmt > 0 &&
      refPm !== 'Customer Advance' &&
      inRange(refundDateIso)
    ) {
      const localDate = extractLocalDateString(refundDateIso);
      const sortTime = toSortTime(refundDateIso);
      if (isBankPaymentMethod(refPm)) {
        const targetBank = resolveBankAccount(inv.refundBankAccountId || inv.bankAccountId, refPm);
        applyBankFlow(targetBank?.id, refundAmt, 'outflow');
        refundBankOut += refundAmt;
        ledgerRows.push({
          id: `inv-ref-${inv.id}`,
          date: localDate,
          sortTime,
          source: 'invoice_refund',
          title: `Refund: ${inv.customerName || 'Customer'}`,
          subtitle: `${inv.invoiceStatus || 'Refund'} · ${inv.id} · ${refPm}`,
          channel: 'bank',
          channelLabel: refPm,
          cashDelta: 0,
          bankDelta: -refundAmt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, inv.bankName),
          referenceId: inv.id,
        });
      } else {
        refundCashOut += refundAmt;
        ledgerRows.push({
          id: `inv-ref-${inv.id}`,
          date: localDate,
          sortTime,
          source: 'invoice_refund',
          title: `Refund: ${inv.customerName || 'Customer'}`,
          subtitle: `${inv.invoiceStatus || 'Refund'} · ${inv.id} · ${refPm}`,
          channel: 'cash',
          channelLabel: refPm,
          cashDelta: -refundAmt,
          bankDelta: 0,
          referenceId: inv.id,
        });
      }
    }
  }

  // 1c. Field Sale Agent / Staff Cash Handovers -> Shop Cash Drawer or Selected Bank Account
  for (const h of agentHandovers) {
    if (!h) continue;
    const amt = +Math.max(0, Number(h.amount) || 0).toFixed(3);
    if (amt <= 0) continue;

    if (upToEndDate(h.date)) {
      totalAgentHandedOverUpToEnd += amt;
    }

    if (!inRange(h.date)) continue;
    const localDate = extractLocalDateString(h.date);
    const sortTime = toSortTime(h.date, h.createdAt);
    const refPart = h.referenceNo ? ` · Ref: ${h.referenceNo}` : '';

    if (h.destination === 'bank') {
      const targetBank = resolveBankAccount(h.bankAccountId, h.bankName);
      applyBankFlow(targetBank?.id, amt, 'inflow');
      agentHandoverBankIn += amt;
      bankTransferOnlineIn += amt;
      ledgerRows.push({
        id: `aho-${h.id}`,
        date: localDate,
        sortTime,
        source: 'agent_handover',
        title: `Agent Handover: ${h.agentName}`,
        subtitle: `Deposited to ${getBankDisplayName(targetBank, h.bankName)}${refPart}`,
        channel: 'bank',
        channelLabel: 'Agent → Bank',
        cashDelta: 0,
        bankDelta: amt,
        bankAccountId: targetBank?.id,
        bankName: getBankDisplayName(targetBank, h.bankName),
        agentId: h.agentId,
        referenceId: h.id,
      });
    } else {
      agentHandoverCashIn += amt;
      ledgerRows.push({
        id: `aho-${h.id}`,
        date: localDate,
        sortTime,
        source: 'agent_handover',
        title: `Agent Handover: ${h.agentName}`,
        subtitle: `Handed over to Shop Cash Drawer${refPart}`,
        channel: 'cash',
        channelLabel: 'Agent → Cash Drawer',
        cashDelta: amt,
        bankDelta: 0,
        agentId: h.agentId,
        referenceId: h.id,
      });
    }
  }

  // 2. Balance Transfers & Recharges (initial collection + dated due collections)
  for (const t of balanceTransfers) {
    if (!t || t.status === 'Returned' || t.status === 'Cancelled') continue;
    const f = calculateTransferFinancials(t);
    const realizedTotal = +f.realizedSale.toFixed(3);
    const trPayHistory = Array.isArray(t.paymentHistory) ? t.paymentHistory : [];
    const loggedTrSum = trPayHistory.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
    const initialAmt = +Math.max(0, realizedTotal - loggedTrSum).toFixed(3);

    const pm = (t.paymentMethod || 'Cash').trim();
    if (initialAmt > 0) {
      if (isBankPaymentMethod(pm)) {
        if (t.settlementStatus === 'pending') {
          if (upToEndDate(t.date)) {
            const preferred = resolveBankAccount(t.bankAccountId, pm);
            pendingSettlements.push({
              key: `transfer::${t.id}`,
              sourceType: 'transfer',
              recordId: t.id,
              date: extractLocalDateString(t.date),
              sortTime: toSortTime(t.date, t.createdAt),
              customerName: t.customerName || t.receiverNumber || 'Balance Transfer',
              customerPhone: t.customerPhone,
              paymentMethod: pm as PaymentMethod,
              amount: initialAmt,
              preferredBankAccountId: t.bankAccountId || preferred?.id,
              preferredBankName: t.bankName || preferred?.bankName,
              subtitle: `Transfer · ${t.id} · ${pm}`,
            });
          }
        } else {
          const isExplicitSettlement = t.settlementStatus === 'settled' && Boolean(t.settledDate);
          const effectiveDate = t.settledDate || t.date;
          if (inRange(effectiveDate)) {
            const localDate = extractLocalDateString(effectiveDate);
            const sortTime = toSortTime(effectiveDate, t.createdAt);
            const targetBank = resolveBankAccount(t.settledBankAccountId || t.bankAccountId, pm);
            applyBankFlow(targetBank?.id, initialAmt, 'inflow');
            transferBankIn += initialAmt;
            const lower = pm.toLowerCase();
            if (lower.includes('benefit')) benefitPayIn += initialAmt;
            else if (lower.includes('card')) cardIn += initialAmt;
            else bankTransferOnlineIn += initialAmt;

            ledgerRows.push({
              id: `tr-${t.id}`,
              date: localDate,
              sortTime,
              source: isExplicitSettlement ? 'card_settlement' : 'balance_transfer',
              title: t.customerName || t.receiverNumber || 'Balance Transfer',
              subtitle: isExplicitSettlement ? `Settled ${pm} · ${t.id}` : `${t.type} · ${t.id}`,
              channel: 'bank',
              channelLabel: isExplicitSettlement ? `${pm} Settled` : pm,
              cashDelta: 0,
              bankDelta: initialAmt,
              bankAccountId: targetBank?.id,
              bankName: getBankDisplayName(targetBank, t.settledBankName || t.bankName),
              referenceId: t.id,
            });
          }
        }
      } else if (inRange(t.date)) {
        const localDate = extractLocalDateString(t.date);
        const sortTime = toSortTime(t.date, t.createdAt);
        transferCashIn += initialAmt;
        ledgerRows.push({
          id: `tr-${t.id}`,
          date: localDate,
          sortTime,
          source: 'balance_transfer',
          title: t.customerName || t.receiverNumber || 'Balance Transfer',
          subtitle: `${t.type} · ${t.id}`,
          channel: 'cash',
          channelLabel: 'Cash',
          cashDelta: initialAmt,
          bankDelta: 0,
          referenceId: t.id,
        });
      }
    }

    for (const log of trPayHistory) {
      if (log.viaPdcId || log.viaPartyPaymentId) continue;
      const logAmt = +Math.max(0, Number(log.amount) || 0).toFixed(3);
      if (logAmt <= 0) continue;
      const logPm = (log.paymentMethod || 'Cash').trim();
      if (isBankPaymentMethod(logPm)) {
        if (log.settlementStatus === 'pending') {
          if (upToEndDate(log.date)) {
            const preferred = resolveBankAccount(log.bankAccountId || t.bankAccountId, logPm);
            pendingSettlements.push({
              key: `transfer_due::${t.id}::${log.id}`,
              sourceType: 'transfer_due',
              recordId: t.id,
              paymentLogId: log.id,
              date: extractLocalDateString(log.date),
              sortTime: toSortTime(log.date),
              customerName: t.customerName || t.receiverNumber || 'Transfer Due Collection',
              customerPhone: t.customerPhone,
              paymentMethod: logPm as PaymentMethod,
              amount: logAmt,
              preferredBankAccountId: log.bankAccountId || t.bankAccountId || preferred?.id,
              preferredBankName: log.bankName || t.bankName || preferred?.bankName,
              subtitle: `Transfer Due · ${t.id} · ${logPm}`,
            });
          }
        } else {
          const isExplicitSettlement = log.settlementStatus === 'settled' && Boolean(log.settledDate);
          const effectiveDate = log.settledDate || log.date;
          if (!inRange(effectiveDate)) continue;
          const localDate = extractLocalDateString(effectiveDate);
          const sortTime = toSortTime(effectiveDate, log.date);
          const targetBank = resolveBankAccount(
            log.settledBankAccountId || log.bankAccountId || t.bankAccountId,
            logPm
          );
          applyBankFlow(targetBank?.id, logAmt, 'inflow');
          dueAndAdvanceBankIn += logAmt;
          const lower = logPm.toLowerCase();
          if (lower.includes('benefit')) benefitPayIn += logAmt;
          else if (lower.includes('card')) cardIn += logAmt;
          else bankTransferOnlineIn += logAmt;
          ledgerRows.push({
            id: `tr-due-${t.id}-${log.id}`,
            date: localDate,
            sortTime,
            source: isExplicitSettlement ? 'card_settlement' : 'due_collection',
            title: t.customerName || t.receiverNumber || 'Transfer Due Collection',
            subtitle: isExplicitSettlement ? `Settled Due ${logPm} · ${t.id}` : `Transfer Due · ${t.id} · ${logPm}`,
            channel: 'bank',
            channelLabel: isExplicitSettlement ? `${logPm} Settled` : logPm,
            cashDelta: 0,
            bankDelta: logAmt,
            bankAccountId: targetBank?.id,
            bankName: getBankDisplayName(targetBank, log.settledBankName || log.bankName || t.bankName),
            referenceId: t.id,
          });
        }
      } else if (inRange(log.date)) {
        const localDate = extractLocalDateString(log.date);
        const sortTime = toSortTime(log.date);
        dueAndAdvanceCashIn += logAmt;
        ledgerRows.push({
          id: `tr-due-${t.id}-${log.id}`,
          date: localDate,
          sortTime,
          source: 'due_collection',
          title: t.customerName || t.receiverNumber || 'Transfer Due Collection',
          subtitle: `Transfer Due · ${t.id} · ${logPm}`,
          channel: 'cash',
          channelLabel: logPm,
          cashDelta: logAmt,
          bankDelta: 0,
          referenceId: t.id,
        });
      }
    }
  }

  // 3. Repairs & Servicing Collections (skip repairs already converted to an Invoice to prevent double counting)
  for (const r of repairs) {
    if (!r || r.status === 'Cancelled' || r.invoiceId) continue;
    const refDate = r.receivedDate || r.createdAt;
    const totalAdv = +Math.max(0, Number(r.advancePaid) || 0).toFixed(3);
    const repPayHistory = Array.isArray(r.paymentHistory) ? r.paymentHistory : [];
    const loggedRepSum = repPayHistory.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
    const initialAmt = +Math.max(0, totalAdv - loggedRepSum).toFixed(3);

    const pm = r.paymentMethod || 'Cash';
    if (initialAmt > 0) {
      if (isBankPaymentMethod(pm)) {
        if (r.settlementStatus === 'pending') {
          if (upToEndDate(refDate)) {
            const preferred = resolveBankAccount(r.bankAccountId, pm);
            pendingSettlements.push({
              key: `repair::${r.id}`,
              sourceType: 'repair',
              recordId: r.id,
              date: extractLocalDateString(refDate),
              sortTime: toSortTime(refDate, r.createdAt),
              customerName: r.customerName || 'Repair Customer',
              customerPhone: r.customerPhone,
              paymentMethod: pm as PaymentMethod,
              amount: initialAmt,
              preferredBankAccountId: r.bankAccountId || preferred?.id,
              preferredBankName: r.bankName || preferred?.bankName,
              subtitle: `Repair · ${r.deviceModel} · ${r.id} · ${pm}`,
            });
          }
        } else {
          const isExplicitSettlement = r.settlementStatus === 'settled' && Boolean(r.settledDate);
          const effectiveDate = r.settledDate || refDate;
          if (inRange(effectiveDate)) {
            const targetBank = resolveBankAccount(r.settledBankAccountId || r.bankAccountId, pm);
            applyBankFlow(targetBank?.id, initialAmt, 'inflow');
            repairBankIn += initialAmt;
            const lower = pm.toLowerCase();
            if (lower.includes('benefit')) benefitPayIn += initialAmt;
            else if (lower.includes('card')) cardIn += initialAmt;
            else bankTransferOnlineIn += initialAmt;

            ledgerRows.push({
              id: `rep-${r.id}`,
              date: extractLocalDateString(effectiveDate),
              sortTime: toSortTime(effectiveDate, r.createdAt),
              source: isExplicitSettlement ? 'card_settlement' : 'repair',
              title: r.customerName || 'Repair Customer',
              subtitle: isExplicitSettlement ? `Settled ${pm} · ${r.id}` : `${r.deviceModel} · ${r.id} · ${pm}`,
              channel: 'bank',
              channelLabel: isExplicitSettlement ? `${pm} Settled` : pm,
              cashDelta: 0,
              bankDelta: initialAmt,
              bankAccountId: targetBank?.id,
              bankName: getBankDisplayName(targetBank, r.settledBankName || r.bankName),
              referenceId: r.id,
            });
          }
        }
      } else if (inRange(refDate)) {
        repairCashIn += initialAmt;
        ledgerRows.push({
          id: `rep-${r.id}`,
          date: extractLocalDateString(refDate),
          sortTime: toSortTime(refDate, r.createdAt),
          source: 'repair',
          title: r.customerName || 'Repair Customer',
          subtitle: `${r.deviceModel} · ${r.id}`,
          channel: 'cash',
          channelLabel: 'Cash',
          cashDelta: initialAmt,
          bankDelta: 0,
          referenceId: r.id,
        });
      }
    }

    for (const log of repPayHistory) {
      if (log.viaPdcId || log.viaPartyPaymentId) continue;
      const logAmt = +Math.max(0, Number(log.amount) || 0).toFixed(3);
      if (logAmt <= 0) continue;
      const logPm = (log.paymentMethod || 'Cash').trim();
      if (isBankPaymentMethod(logPm)) {
        if (log.settlementStatus === 'pending') {
          if (upToEndDate(log.date)) {
            const preferred = resolveBankAccount(log.bankAccountId || r.bankAccountId, logPm);
            pendingSettlements.push({
              key: `repair_due::${r.id}::${log.id}`,
              sourceType: 'repair_due',
              recordId: r.id,
              paymentLogId: log.id,
              date: extractLocalDateString(log.date),
              sortTime: toSortTime(log.date),
              customerName: r.customerName || 'Repair Due Collection',
              customerPhone: r.customerPhone,
              paymentMethod: logPm as PaymentMethod,
              amount: logAmt,
              preferredBankAccountId: log.bankAccountId || r.bankAccountId || preferred?.id,
              preferredBankName: log.bankName || r.bankName || preferred?.bankName,
              subtitle: `Repair Due · ${r.id} · ${logPm}`,
            });
          }
        } else {
          const isExplicitSettlement = log.settlementStatus === 'settled' && Boolean(log.settledDate);
          const effectiveDate = log.settledDate || log.date;
          if (!inRange(effectiveDate)) continue;
          const localDate = extractLocalDateString(effectiveDate);
          const sortTime = toSortTime(effectiveDate, log.date);
          const targetBank = resolveBankAccount(
            log.settledBankAccountId || log.bankAccountId || r.bankAccountId,
            logPm
          );
          applyBankFlow(targetBank?.id, logAmt, 'inflow');
          dueAndAdvanceBankIn += logAmt;
          const lower = logPm.toLowerCase();
          if (lower.includes('benefit')) benefitPayIn += logAmt;
          else if (lower.includes('card')) cardIn += logAmt;
          else bankTransferOnlineIn += logAmt;
          ledgerRows.push({
            id: `rep-due-${r.id}-${log.id}`,
            date: localDate,
            sortTime,
            source: isExplicitSettlement ? 'card_settlement' : 'due_collection',
            title: r.customerName || 'Repair Due Collection',
            subtitle: isExplicitSettlement ? `Settled Due ${logPm} · ${r.id}` : `Repair Due · ${r.id} · ${logPm}`,
            channel: 'bank',
            channelLabel: isExplicitSettlement ? `${logPm} Settled` : logPm,
            cashDelta: 0,
            bankDelta: logAmt,
            bankAccountId: targetBank?.id,
            bankName: getBankDisplayName(targetBank, log.settledBankName || log.bankName || r.bankName),
            referenceId: r.id,
          });
        }
      } else if (inRange(log.date)) {
        const localDate = extractLocalDateString(log.date);
        const sortTime = toSortTime(log.date);
        dueAndAdvanceCashIn += logAmt;
        ledgerRows.push({
          id: `rep-due-${r.id}-${log.id}`,
          date: localDate,
          sortTime,
          source: 'due_collection',
          title: r.customerName || 'Repair Due Collection',
          subtitle: `Repair Due · ${r.id} · ${logPm}`,
          channel: 'cash',
          channelLabel: logPm,
          cashDelta: logAmt,
          bankDelta: 0,
          referenceId: r.id,
        });
      }
    }
  }

  // 4. Manual Customer Due Collections (invoice/transfer/repair/purchase dues update source records directly)
  for (const d of customerDues) {
    if (!d || d.sourceType !== 'manual') continue;
    const payments = Array.isArray(d.payments) ? d.payments : [];
    let loggedTotal = 0;

    for (const p of payments) {
      const pAmt = +Math.max(0, Number(p.amount) || 0).toFixed(3);
      loggedTotal += pAmt;
      if (p.viaPdcId || p.viaPartyPaymentId) continue;
      if (pAmt <= 0) continue;
      const pm = p.paymentMethod || 'Cash';
      if (isBankPaymentMethod(pm)) {
        if (p.settlementStatus === 'pending') {
          if (upToEndDate(p.date)) {
            const preferred = resolveBankAccount(p.bankAccountId, pm);
            pendingSettlements.push({
              key: `manual_due::${d.id}::${p.id}`,
              sourceType: 'manual_due',
              recordId: d.id,
              paymentLogId: p.id,
              date: extractLocalDateString(p.date),
              sortTime: toSortTime(p.date),
              customerName: d.customerName || 'Customer Due Collection',
              customerPhone: d.customerPhone,
              paymentMethod: pm as PaymentMethod,
              amount: pAmt,
              preferredBankAccountId: p.bankAccountId || preferred?.id,
              preferredBankName: p.bankName || preferred?.bankName,
              subtitle: `Manual Due · ${d.description} · ${pm}`,
            });
          }
        } else {
          const isExplicitSettlement = p.settlementStatus === 'settled' && Boolean(p.settledDate);
          const effectiveDate = p.settledDate || p.date;
          if (!inRange(effectiveDate)) continue;
          const localDate = extractLocalDateString(effectiveDate);
          const sortTime = toSortTime(effectiveDate, p.date);
          const targetBank = resolveBankAccount(p.settledBankAccountId || p.bankAccountId, pm);
          applyBankFlow(targetBank?.id, pAmt, 'inflow');
          dueAndAdvanceBankIn += pAmt;
          const lower = pm.toLowerCase();
          if (lower.includes('benefit')) benefitPayIn += pAmt;
          else if (lower.includes('card')) cardIn += pAmt;
          else bankTransferOnlineIn += pAmt;
          ledgerRows.push({
            id: `duepay-${d.id}-${p.id}`,
            date: localDate,
            sortTime,
            source: isExplicitSettlement ? 'card_settlement' : 'due_collection',
            title: d.customerName || 'Customer Due Collection',
            subtitle: isExplicitSettlement ? `Settled Due ${pm} · ${d.description}` : `${d.description} · ${pm}`,
            channel: 'bank',
            channelLabel: isExplicitSettlement ? `${pm} Settled` : pm,
            cashDelta: 0,
            bankDelta: pAmt,
            bankAccountId: targetBank?.id,
            bankName: getBankDisplayName(targetBank, p.settledBankName || p.bankName),
            referenceId: d.id,
          });
        }
      } else if (inRange(p.date)) {
        const localDate = extractLocalDateString(p.date);
        const sortTime = toSortTime(p.date);
        dueAndAdvanceCashIn += pAmt;
        ledgerRows.push({
          id: `duepay-${d.id}-${p.id}`,
          date: localDate,
          sortTime,
          source: 'due_collection',
          title: d.customerName || 'Customer Due Collection',
          subtitle: `${d.description} · Cash`,
          channel: 'cash',
          channelLabel: 'Cash',
          cashDelta: pAmt,
          bankDelta: 0,
          referenceId: d.id,
        });
      }
    }

    const unloggedInitial = +Math.max(0, (Number(d.paidAmount) || 0) - loggedTotal).toFixed(3);
    if (unloggedInitial > 0 && inRange(d.date)) {
      dueAndAdvanceCashIn += unloggedInitial;
      ledgerRows.push({
        id: `dueinit-${d.id}`,
        date: extractLocalDateString(d.date),
        sortTime: toSortTime(d.date, d.createdAt),
        source: 'due_collection',
        title: d.customerName || 'Manual Due Initial Paid',
        subtitle: `${d.description} · ${d.id}`,
        channel: 'cash',
        channelLabel: 'Cash',
        cashDelta: unloggedInitial,
        bankDelta: 0,
        referenceId: d.id,
      });
    }
  }

  // 5. Customer Advances (exclude internal refund wallet credits created by 'Customer Advance' refunds)
  for (const adv of customerAdvances) {
    if (!adv) continue;
    const amt = +Math.max(0, Number(adv.amount) || 0).toFixed(3);
    if (amt <= 0) continue;
    const pm = adv.paymentMethod || 'Cash';
    if (pm === 'Customer Advance' || adv.id.startsWith('ADV-REF-')) continue;

    if (isBankPaymentMethod(pm)) {
      if (adv.settlementStatus === 'pending') {
        if (upToEndDate(adv.date)) {
          const preferred = resolveBankAccount(adv.bankAccountId, pm);
          pendingSettlements.push({
            key: `customer_advance::${adv.id}`,
            sourceType: 'customer_advance',
            recordId: adv.id,
            date: extractLocalDateString(adv.date),
            sortTime: toSortTime(adv.date, adv.createdAt),
            customerName: adv.customerName || 'Customer Advance',
            customerPhone: adv.customerPhone,
            paymentMethod: pm as PaymentMethod,
            amount: amt,
            preferredBankAccountId: adv.bankAccountId || preferred?.id,
            preferredBankName: adv.bankName || preferred?.bankName,
            subtitle: `Advance Deposit · ${adv.id} · ${pm}`,
          });
        }
      } else {
        const isExplicitSettlement = adv.settlementStatus === 'settled' && Boolean(adv.settledDate);
        const effectiveDate = adv.settledDate || adv.date;
        if (!inRange(effectiveDate)) continue;
        const localDate = extractLocalDateString(effectiveDate);
        const sortTime = toSortTime(effectiveDate, adv.createdAt);
        const targetBank = resolveBankAccount(adv.settledBankAccountId || adv.bankAccountId, pm);
        applyBankFlow(targetBank?.id, amt, 'inflow');
        dueAndAdvanceBankIn += amt;
        const lower = pm.toLowerCase();
        if (lower.includes('benefit')) benefitPayIn += amt;
        else if (lower.includes('card')) cardIn += amt;
        else bankTransferOnlineIn += amt;
        ledgerRows.push({
          id: `adv-${adv.id}`,
          date: localDate,
          sortTime,
          source: isExplicitSettlement ? 'card_settlement' : 'customer_advance',
          title: adv.customerName || 'Customer Advance',
          subtitle: isExplicitSettlement ? `Settled Advance ${pm} · ${adv.id}` : `Advance Deposit · ${adv.id} · ${pm}`,
          channel: 'bank',
          channelLabel: isExplicitSettlement ? `${pm} Settled` : pm,
          cashDelta: 0,
          bankDelta: amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, adv.settledBankName || adv.bankName),
          referenceId: adv.id,
        });
      }
    } else if (inRange(adv.date)) {
      const localDate = extractLocalDateString(adv.date);
      const sortTime = toSortTime(adv.date, adv.createdAt);
      dueAndAdvanceCashIn += amt;
      ledgerRows.push({
        id: `adv-${adv.id}`,
        date: localDate,
        sortTime,
        source: 'customer_advance',
        title: adv.customerName || 'Customer Advance',
        subtitle: `Advance Deposit · ${adv.id} · Cash`,
        channel: 'cash',
        channelLabel: 'Cash',
        cashDelta: amt,
        bankDelta: 0,
        referenceId: adv.id,
      });
    }
  }

  // 6. Shop Expenses (Cash or Bank Outflow)
  for (const e of expenses) {
    if (!e || !inRange(e.date)) continue;
    const amt = +Math.max(0, Number(e.amount) || 0).toFixed(3);
    if (amt <= 0) continue;
    const pm = e.paymentMethod || 'Cash';

    if (isBankPaymentMethod(pm)) {
      const targetBank = resolveBankAccount(e.bankAccountId, pm);
      applyBankFlow(targetBank?.id, amt, 'outflow');
      expensesBankOut += amt;
      ledgerRows.push({
        id: `exp-${e.id}`,
        date: extractLocalDateString(e.date),
        sortTime: toSortTime(e.date, e.createdAt),
        source: 'expense',
        title: e.title || 'Shop Expense',
        subtitle: `${e.category} · ${e.id} · ${pm}`,
        channel: 'bank',
        channelLabel: pm,
        cashDelta: 0,
        bankDelta: -amt,
        bankAccountId: targetBank?.id,
        bankName: getBankDisplayName(targetBank, e.bankName),
        referenceId: e.id,
      });
    } else {
      expensesCashOut += amt;
      ledgerRows.push({
        id: `exp-${e.id}`,
        date: extractLocalDateString(e.date),
        sortTime: toSortTime(e.date, e.createdAt),
        source: 'expense',
        title: e.title || 'Shop Expense',
        subtitle: `${e.category} · ${e.id}`,
        channel: 'cash',
        channelLabel: 'Cash Expense',
        cashDelta: -amt,
        bankDelta: 0,
        referenceId: e.id,
      });
    }
  }

  // 7. Stock Purchases (initial payment + dated supplier due payments)
  for (const p of purchases) {
    if (!p) continue;
    const totalPurPaid =
      p.paymentStatus === 'Due'
        ? 0
        : +Math.max(0, Number(p.paidAmount) || 0).toFixed(3);
    const purPayHistory = Array.isArray(p.paymentHistory) ? p.paymentHistory : [];
    const loggedPurSum = purPayHistory.reduce((s, l) => s + Math.max(0, Number(l.amount) || 0), 0);
    const initialAmt = +Math.max(0, totalPurPaid - loggedPurSum).toFixed(3);

    const pm = p.paymentMethod || 'Cash';
    if (initialAmt > 0 && inRange(p.date)) {
      const localDate = extractLocalDateString(p.date);
      const sortTime = toSortTime(p.date, p.createdAt);

      if (isBankPaymentMethod(pm)) {
        const targetBank = resolveBankAccount(p.bankAccountId, pm);
        applyBankFlow(targetBank?.id, initialAmt, 'outflow');
        purchasesBankOut += initialAmt;
        ledgerRows.push({
          id: `pur-${p.id}`,
          date: localDate,
          sortTime,
          source: 'purchase',
          title: p.supplierName || 'Supplier Purchase',
          subtitle: `Stock Purchase · ${p.id} · ${pm}`,
          channel: 'bank',
          channelLabel: pm,
          cashDelta: 0,
          bankDelta: -initialAmt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, p.bankName),
          referenceId: p.id,
        });
      } else {
        purchasesCashOut += initialAmt;
        ledgerRows.push({
          id: `pur-${p.id}`,
          date: localDate,
          sortTime,
          source: 'purchase',
          title: p.supplierName || 'Supplier Purchase',
          subtitle: `Stock Purchase · ${p.id} · ${pm}`,
          channel: 'cash',
          channelLabel: pm,
          cashDelta: -initialAmt,
          bankDelta: 0,
          referenceId: p.id,
        });
      }
    }

    for (const log of purPayHistory) {
      if (log.viaPdcId || log.viaPartyPaymentId) continue;
      const logAmt = +Math.max(0, Number(log.amount) || 0).toFixed(3);
      if (logAmt <= 0 || !inRange(log.date)) continue;
      const logPm = (log.paymentMethod || 'Cash').trim();
      const localDate = extractLocalDateString(log.date);
      const sortTime = toSortTime(log.date);
      if (isBankPaymentMethod(logPm)) {
        const targetBank = resolveBankAccount(log.bankAccountId || p.bankAccountId, logPm);
        applyBankFlow(targetBank?.id, logAmt, 'outflow');
        purchasesBankOut += logAmt;
        ledgerRows.push({
          id: `pur-due-${p.id}-${log.id}`,
          date: localDate,
          sortTime,
          source: 'purchase',
          title: p.supplierName || 'Supplier Due Payment',
          subtitle: `Supplier Due · ${p.id} · ${logPm}`,
          channel: 'bank',
          channelLabel: logPm,
          cashDelta: 0,
          bankDelta: -logAmt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, log.bankName || p.bankName),
          referenceId: p.id,
        });
      } else {
        purchasesCashOut += logAmt;
        ledgerRows.push({
          id: `pur-due-${p.id}-${log.id}`,
          date: localDate,
          sortTime,
          source: 'purchase',
          title: p.supplierName || 'Supplier Due Payment',
          subtitle: `Supplier Due · ${p.id} · ${logPm}`,
          channel: 'cash',
          channelLabel: logPm,
          cashDelta: -logAmt,
          bankDelta: 0,
          referenceId: p.id,
        });
      }
    }
  }

  // 8. Used / New Phone Buys
  for (const u of usedPhones) {
    if (!u || !inRange(u.date)) continue;
    const amt =
      u.paymentStatus === 'Due'
        ? 0
        : u.paymentStatus === 'Paid'
        ? +Math.max(0, (Number(u.paidAmount) || 0) > 0 ? Number(u.paidAmount) : Number(u.buyPrice) || 0).toFixed(3)
        : +Math.max(0, Number(u.paidAmount) || 0).toFixed(3);
    if (amt <= 0) continue;

    const pm = u.paymentMethod || 'Cash';
    const localDate = extractLocalDateString(u.date);
    const sortTime = toSortTime(u.date, u.createdAt);
    const buyKindLabel = u.phoneCondition === 'new' ? 'New Mobile Buy' : 'Used Phone Buy';

    if (isBankPaymentMethod(pm)) {
      const targetBank = resolveBankAccount(u.bankAccountId, pm);
      applyBankFlow(targetBank?.id, amt, 'outflow');
      usedPhoneBankOut += amt;
      ledgerRows.push({
        id: `uph-${u.id}`,
        date: localDate,
        sortTime,
        source: 'used_phone',
        title: `${u.brand} ${u.model}`,
        subtitle: `${buyKindLabel} · ${u.sellerName} · ${pm}`,
        channel: 'bank',
        channelLabel: pm,
        cashDelta: 0,
        bankDelta: -amt,
        bankAccountId: targetBank?.id,
        bankName: getBankDisplayName(targetBank, u.bankName),
        referenceId: u.id,
      });
    } else {
      usedPhoneCashOut += amt;
      ledgerRows.push({
        id: `uph-${u.id}`,
        date: localDate,
        sortTime,
        source: 'used_phone',
        title: `${u.brand} ${u.model}`,
        subtitle: `${buyKindLabel} · ${u.sellerName} · Cash`,
        channel: 'cash',
        channelLabel: 'Cash',
        cashDelta: -amt,
        bankDelta: 0,
        referenceId: u.id,
      });
    }
  }

  // 9. Consignment Advances & Settlements
  for (const c of consignments) {
    if (!c) continue;
    const cTotals = getConsignmentTotals(c);

    if (cTotals.advancePaid > 0 && inRange(c.date)) {
      const advAmt = +cTotals.advancePaid.toFixed(3);
      const advPm = c.advancePaymentMethod || 'Cash';
      if (isBankPaymentMethod(advPm)) {
        const targetBank = resolveBankAccount(c.advanceBankAccountId, advPm);
        applyBankFlow(targetBank?.id, advAmt, 'outflow');
        consignmentBankOut += advAmt;
        ledgerRows.push({
          id: `csg-adv-${c.id}`,
          date: extractLocalDateString(c.date),
          sortTime: toSortTime(c.date, c.createdAt),
          source: 'consignment',
          title: c.consignorName || 'Consignor Advance',
          subtitle: `Consignment Advance · ${c.model} · ${c.voucherNo} · ${advPm}`,
          channel: 'bank',
          channelLabel: advPm,
          cashDelta: 0,
          bankDelta: -advAmt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank),
          referenceId: c.id,
        });
      } else {
        consignmentCashOut += advAmt;
        ledgerRows.push({
          id: `csg-adv-${c.id}`,
          date: extractLocalDateString(c.date),
          sortTime: toSortTime(c.date, c.createdAt),
          source: 'consignment',
          title: c.consignorName || 'Consignor Advance',
          subtitle: `Consignment Advance · ${c.model} · ${c.voucherNo}`,
          channel: 'cash',
          channelLabel: 'Cash',
          cashDelta: -advAmt,
          bankDelta: 0,
          referenceId: c.id,
        });
      }
    }

    if (cTotals.settledPaid > 0) {
      const settleDate = c.settlementDate || c.updatedAt || c.date;
      if (inRange(settleDate)) {
        const settleAmt = +cTotals.settledPaid.toFixed(3);
        const pm = c.settlementPaymentMethod || 'Cash';
        const localDate = extractLocalDateString(settleDate);
        const sortTime = toSortTime(settleDate, c.createdAt);

        if (isBankPaymentMethod(pm)) {
          const targetBank = resolveBankAccount(c.settlementBankAccountId, pm);
          applyBankFlow(targetBank?.id, settleAmt, 'outflow');
          consignmentBankOut += settleAmt;
          ledgerRows.push({
            id: `csg-set-${c.id}`,
            date: localDate,
            sortTime,
            source: 'consignment',
            title: c.consignorName || 'Consignor Payout',
            subtitle: `Consignment Settlement · ${c.model} · ${pm}`,
            channel: 'bank',
            channelLabel: pm,
            cashDelta: 0,
            bankDelta: -settleAmt,
            bankAccountId: targetBank?.id,
            bankName: getBankDisplayName(targetBank),
            referenceId: c.id,
          });
        } else {
          consignmentCashOut += settleAmt;
          ledgerRows.push({
            id: `csg-set-${c.id}`,
            date: localDate,
            sortTime,
            source: 'consignment',
            title: c.consignorName || 'Consignor Payout',
            subtitle: `Consignment Settlement · ${c.model} · Cash`,
            channel: 'cash',
            channelLabel: 'Cash',
            cashDelta: -settleAmt,
            bankDelta: 0,
            referenceId: c.id,
          });
        }
      }
    }
  }

  // 10. Owner Handover Purchases & Saved Handovers
  if (includeHandoverDeductions) {
    for (const hp of ownerHandoverPurchases) {
      if (!hp || !inRange(hp.date)) continue;
      const amt = +Math.max(0, Number(hp.amount) || 0).toFixed(3);
      if (amt <= 0) continue;

      const localDate = extractLocalDateString(hp.date);
      const sortTime = toSortTime(hp.date, hp.createdAt);

      if (hp.paymentSource === 'bank') {
        const targetBank = resolveBankAccount(hp.bankAccountId, 'Bank Transfer');
        applyBankFlow(targetBank?.id, amt, 'outflow');
        handoverPurchasesBankOut += amt;
        ledgerRows.push({
          id: `ohp-${hp.id}`,
          date: localDate,
          sortTime,
          source: 'handover_purchase',
          title: hp.supplierName || 'Handover Purchase',
          subtitle: hp.note ? `${hp.note} · Bank` : 'Handover Purchase · Bank',
          channel: 'bank',
          channelLabel: 'Bank / BenefitPay',
          cashDelta: 0,
          bankDelta: -amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, hp.bankName),
          referenceId: hp.id,
        });
      } else {
        handoverPurchasesCashOut += amt;
        ledgerRows.push({
          id: `ohp-${hp.id}`,
          date: localDate,
          sortTime,
          source: 'handover_purchase',
          title: hp.supplierName || 'Handover Purchase',
          subtitle: hp.note ? `${hp.note} · Cash` : 'Handover Purchase · Cash Drawer',
          channel: 'cash',
          channelLabel: 'Cash Drawer',
          cashDelta: -amt,
          bankDelta: 0,
          referenceId: hp.id,
        });
      }
    }

    for (const h of ownerHandovers) {
      if (!h) continue;
      const hDate = h.handoverDate || h.toDate || h.createdAt;
      if (!inRange(hDate)) continue;

      const cashTaken =
        typeof h.netCashHandover === 'number'
          ? h.netCashHandover
          : Number(h.netHandoverAmount) || 0;
      const bankTaken = typeof h.netBankHandover === 'number' ? h.netBankHandover : 0;
      const shiftAmt = Math.max(0, Number(h.cashToBankTransfer) || 0);

      ownerHandoverCashOut += cashTaken;
      ownerHandoverBankOut += bankTaken;
      const targetBank = resolveBankAccount(h.bankAccountId, 'Bank Transfer');
      if (shiftAmt > 0) {
        cashToBankOut += shiftAmt;
        cashToBankIn += shiftAmt;
        applyBankFlow(targetBank?.id, shiftAmt, 'transferIn');
      }
      if (bankTaken > 0) {
        applyBankFlow(targetBank?.id, bankTaken, 'outflow');
      } else if (bankTaken < 0) {
        applyBankFlow(targetBank?.id, Math.abs(bankTaken), 'inflow');
      }

      const cashDelta = +(-(cashTaken + shiftAmt)).toFixed(3);
      const bankDelta = +(shiftAmt - bankTaken).toFixed(3);

      if (Math.abs(cashDelta) > 0 || Math.abs(bankDelta) > 0) {
        ledgerRows.push({
          id: `oho-${h.id}`,
          date: extractLocalDateString(hDate),
          sortTime: toSortTime(hDate, h.createdAt),
          source: 'owner_handover',
          title: h.ownerName ? `Owner Handover (${h.ownerName})` : 'Owner Handover Settlement',
          subtitle: `${h.fromDate} to ${h.toDate} · ${h.id}`,
          channel: shiftAmt > 0 || (cashDelta !== 0 && bankDelta !== 0) ? 'transfer' : cashDelta !== 0 ? 'cash' : 'bank',
          channelLabel: 'Owner Settlement',
          cashDelta,
          bankDelta,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, h.bankName),
          referenceId: h.id,
        });
      }
    }
  }

  // 11. Manual Cash & Bank Entries (Deposits, Withdrawals, Transfers, Bank-to-Bank, Adjustments)
  for (const cb of cashBankEntries) {
    if (!cb || !inRange(cb.date)) continue;
    const amt = +Math.max(0, Number(cb.amount) || 0).toFixed(3);
    if (amt <= 0) continue;

    const localDate = extractLocalDateString(cb.date);
    const sortTime = toSortTime(cb.date, cb.createdAt);
    const channelSuffix = cb.bankChannel ? ` (${cb.bankChannel})` : '';
    const refPart = cb.referenceNo ? ` · Ref: ${cb.referenceNo}` : '';

    let cashDelta = 0;
    let bankDelta = 0;
    let displayAmount: number | undefined = undefined;
    let channel: 'cash' | 'bank' | 'transfer' = 'cash';
    let channelLabel = 'Cash Drawer';
    let title = 'Cash / Bank Entry';

    const primaryBank = resolveBankAccount(cb.bankAccountId, cb.bankChannel || cb.bankName);
    const destBank = cb.entryType === 'bank_to_bank'
      ? resolveBankAccount(cb.toBankAccountId, cb.toBankName)
      : undefined;

    switch (cb.entryType) {
      case 'cash_to_bank':
        cashDelta = -amt;
        bankDelta = amt;
        cashToBankOut += amt;
        cashToBankIn += amt;
        applyBankFlow(primaryBank?.id, amt, 'transferIn');
        channel = 'transfer';
        channelLabel = `Cash → Bank${channelSuffix}`;
        title = 'Cash Deposited to Bank';
        break;
      case 'bank_to_cash':
        cashDelta = amt;
        bankDelta = -amt;
        bankToCashIn += amt;
        bankToCashOut += amt;
        applyBankFlow(primaryBank?.id, amt, 'transferOut');
        channel = 'transfer';
        channelLabel = `Bank → Cash${channelSuffix}`;
        title = 'Bank Withdrawn to Cash Drawer';
        break;
      case 'bank_to_bank':
        cashDelta = 0;
        bankDelta = 0;
        displayAmount = amt;
        bankToBankVolume += amt;
        applyBankFlow(primaryBank?.id, amt, 'transferOut');
        applyBankFlow(destBank?.id, amt, 'transferIn');
        channel = 'transfer';
        channelLabel = `${getBankDisplayName(primaryBank, cb.bankName)} → ${getBankDisplayName(destBank, cb.toBankName)}`;
        title = 'Bank to Bank Transfer';
        break;
      case 'cash_in':
        cashDelta = amt;
        manualCashIn += amt;
        channel = 'cash';
        channelLabel = 'Cash In (+)';
        title = 'Cash Added to Drawer';
        break;
      case 'cash_out':
        cashDelta = -amt;
        manualCashOut += amt;
        channel = 'cash';
        channelLabel = 'Cash Out (-)';
        title = 'Cash Paid / Taken from Drawer';
        break;
      case 'bank_in':
        bankDelta = amt;
        manualBankIn += amt;
        applyBankFlow(primaryBank?.id, amt, 'inflow');
        channel = 'bank';
        channelLabel = `Bank In (+)${channelSuffix}`;
        title = 'Bank Deposit / Adjustment (+)';
        break;
      case 'bank_out':
        bankDelta = -amt;
        manualBankOut += amt;
        applyBankFlow(primaryBank?.id, amt, 'outflow');
        channel = 'bank';
        channelLabel = `Bank Out (-)${channelSuffix}`;
        title = 'Bank Withdrawal / Charge (-)';
        break;
    }

    ledgerRows.push({
      id: `cb-${cb.id}`,
      date: localDate,
      sortTime,
      source: 'manual_entry',
      entryType: cb.entryType,
      title: cb.note?.trim() || title,
      subtitle: `${title}${refPart}`,
      channel,
      channelLabel,
      cashDelta,
      bankDelta,
      displayAmount,
      bankAccountId: primaryBank?.id,
      bankName: cb.entryType === 'cash_in' || cb.entryType === 'cash_out' ? undefined : getBankDisplayName(primaryBank, cb.bankName),
      toBankAccountId: destBank?.id,
      toBankName: cb.entryType === 'bank_to_bank' ? getBankDisplayName(destBank, cb.toBankName) : undefined,
      referenceId: cb.id,
      rawEntry: cb,
    });
  }

  // 12. Post-Dated Cheques (PDC) Register: pending totals + cleared cheque bank movements
  const todayLocalIso = formatIsoLocalDate(new Date());
  for (const ch of pdcCheques) {
    if (!ch) continue;
    const amt = +Math.max(0, Number(ch.amount) || 0).toFixed(3);
    if (amt <= 0) continue;

    if (ch.status === 'pending') {
      if (ch.direction === 'received') pdcPendingReceivedTotal += amt;
      else pdcPendingIssuedTotal += amt;
      const dueLocal = extractLocalDateString(ch.dueDate || ch.issueDate);
      if (dueLocal && dueLocal <= todayLocalIso) {
        pdcDueOrOverdueCount++;
      }
      continue;
    }

    if (ch.status === 'cleared') {
      const clearDate = ch.clearedDate || ch.dueDate || ch.issueDate;
      if (!inRange(clearDate)) continue;
      const localDate = extractLocalDateString(clearDate);
      const sortTime = toSortTime(clearDate, ch.updatedAt || ch.createdAt);
      const targetBank = resolveBankAccount(ch.targetBankAccountId, ch.bankName || 'Bank Transfer');

      if (ch.direction === 'received') {
        applyBankFlow(targetBank?.id, amt, 'inflow');
        pdcClearedBankIn += amt;
        bankTransferOnlineIn += amt;
        ledgerRows.push({
          id: `pdc-clr-${ch.id}`,
          date: localDate,
          sortTime,
          source: 'pdc_cheque',
          title: ch.partyName || 'Customer PDC Cleared',
          subtitle: `PDC Cheque #${ch.chequeNumber} (${ch.bankName}) Cleared${ch.referenceId ? ` · Ref: ${ch.referenceId}` : ''}`,
          channel: 'bank',
          channelLabel: 'PDC Cleared (+)',
          cashDelta: 0,
          bankDelta: amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, ch.targetBankName || ch.bankName),
          referenceId: ch.id,
        });
      } else {
        applyBankFlow(targetBank?.id, amt, 'outflow');
        pdcClearedBankOut += amt;
        ledgerRows.push({
          id: `pdc-clr-${ch.id}`,
          date: localDate,
          sortTime,
          source: 'pdc_cheque',
          title: ch.partyName || 'Supplier PDC Cleared',
          subtitle: `Issued PDC #${ch.chequeNumber} (${ch.bankName}) Cleared${ch.referenceId ? ` · Ref: ${ch.referenceId}` : ''}`,
          channel: 'bank',
          channelLabel: 'PDC Cleared (-)',
          cashDelta: 0,
          bankDelta: -amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, ch.targetBankName || ch.bankName),
          referenceId: ch.id,
        });
      }
    }
  }

  // 13. Party Payments (Payment In & Payment Out vouchers)
  for (const pp of partyPayments) {
    if (!pp) continue;
    const amt = +Math.max(0, Number(pp.amount) || 0).toFixed(3);
    if (amt <= 0) continue;
    const pm = (pp.paymentMethod || 'Cash').trim();

    if (pp.direction === 'in') {
      if (isBankPaymentMethod(pm)) {
        if (pp.settlementStatus === 'pending') {
          if (upToEndDate(pp.date)) {
            const preferred = resolveBankAccount(pp.bankAccountId, pm);
            pendingSettlements.push({
              key: `party_payment::${pp.id}`,
              sourceType: 'party_payment',
              recordId: pp.id,
              date: extractLocalDateString(pp.date),
              sortTime: toSortTime(pp.date, pp.createdAt),
              customerName: pp.partyName || 'Customer Payment In',
              customerPhone: pp.partyPhone,
              paymentMethod: pm as PaymentMethod,
              amount: amt,
              preferredBankAccountId: pp.bankAccountId || preferred?.id,
              preferredBankName: pp.bankName || preferred?.bankName,
              subtitle: `Payment In · ${pp.receiptNumber || pp.id}${pp.referenceId ? ` · Ref: ${pp.referenceId}` : ''} · ${pm}`,
            });
          }
        } else {
          const isExplicitSettlement = pp.settlementStatus === 'settled' && Boolean(pp.settledDate);
          const effectiveDate = pp.settledDate || pp.date;
          if (!inRange(effectiveDate)) continue;
          const targetBank = resolveBankAccount(pp.settledBankAccountId || pp.bankAccountId, pm);
          applyBankFlow(targetBank?.id, amt, 'inflow');
          dueAndAdvanceBankIn += amt;
          const lower = pm.toLowerCase();
          if (lower.includes('benefit')) benefitPayIn += amt;
          else if (lower.includes('card')) cardIn += amt;
          else bankTransferOnlineIn += amt;
          ledgerRows.push({
            id: `pp-${pp.id}`,
            date: extractLocalDateString(effectiveDate),
            sortTime: toSortTime(effectiveDate, pp.date || pp.createdAt),
            source: isExplicitSettlement ? 'card_settlement' : 'party_payment',
            title: pp.partyName || 'Customer Payment In',
            subtitle: `Payment In · ${pp.receiptNumber || pp.id}${pp.referenceId ? ` · ${pp.referenceId}` : ''} · ${pm}`,
            channel: 'bank',
            channelLabel: isExplicitSettlement ? `${pm} Settled` : pm,
            cashDelta: 0,
            bankDelta: amt,
            bankAccountId: targetBank?.id,
            bankName: getBankDisplayName(targetBank, pp.settledBankName || pp.bankName),
            referenceId: pp.receiptNumber || pp.id,
          });
        }
      } else if (inRange(pp.date)) {
        dueAndAdvanceCashIn += amt;
        ledgerRows.push({
          id: `pp-${pp.id}`,
          date: extractLocalDateString(pp.date),
          sortTime: toSortTime(pp.date, pp.createdAt),
          source: 'party_payment',
          title: pp.partyName || 'Customer Payment In',
          subtitle: `Payment In · ${pp.receiptNumber || pp.id}${pp.referenceId ? ` · ${pp.referenceId}` : ''} · ${pm}`,
          channel: 'cash',
          channelLabel: pm,
          cashDelta: amt,
          bankDelta: 0,
          referenceId: pp.receiptNumber || pp.id,
        });
      }
    } else {
      // Payment Out (Supplier / Vendor payout)
      if (!inRange(pp.date)) continue;
      if (isBankPaymentMethod(pm)) {
        const targetBank = resolveBankAccount(pp.bankAccountId, pm);
        applyBankFlow(targetBank?.id, amt, 'outflow');
        purchasesBankOut += amt;
        ledgerRows.push({
          id: `pp-${pp.id}`,
          date: extractLocalDateString(pp.date),
          sortTime: toSortTime(pp.date, pp.createdAt),
          source: 'party_payment',
          title: pp.partyName || 'Supplier Payment Out',
          subtitle: `Payment Out · ${pp.receiptNumber || pp.id}${pp.referenceId ? ` · ${pp.referenceId}` : ''} · ${pm}`,
          channel: 'bank',
          channelLabel: pm,
          cashDelta: 0,
          bankDelta: -amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, pp.bankName),
          referenceId: pp.receiptNumber || pp.id,
        });
      } else {
        purchasesCashOut += amt;
        ledgerRows.push({
          id: `pp-${pp.id}`,
          date: extractLocalDateString(pp.date),
          sortTime: toSortTime(pp.date, pp.createdAt),
          source: 'party_payment',
          title: pp.partyName || 'Supplier Payment Out',
          subtitle: `Payment Out · ${pp.receiptNumber || pp.id}${pp.referenceId ? ` · ${pp.referenceId}` : ''} · ${pm}`,
          channel: 'cash',
          channelLabel: pm,
          cashDelta: -amt,
          bankDelta: 0,
          referenceId: pp.receiptNumber || pp.id,
        });
      }
    }
  }

  // 14. Credit & Debit Notes with Cash / Bank Settlement
  for (const note of creditDebitNotes) {
    if (!note || note.status === 'cancelled' || note.settlementMode === 'adjust_due') continue;
    if (!inRange(note.date)) continue;
    const amt = +Math.max(0, Number(note.totalAmount) || 0).toFixed(3);
    if (amt <= 0) continue;
    const isBank = note.settlementMode === 'bank';
    const localDate = extractLocalDateString(note.date);
    const sortTime = toSortTime(note.date, note.createdAt);

    if (note.noteType === 'credit') {
      // Credit Note settled via cash/bank refunds customer
      if (isBank) {
        const targetBank = resolveBankAccount(note.bankAccountId, note.bankName || 'Bank Transfer');
        applyBankFlow(targetBank?.id, amt, 'outflow');
        refundBankOut += amt;
        ledgerRows.push({
          id: `cdn-${note.id}`,
          date: localDate,
          sortTime,
          source: 'credit_debit_note',
          title: note.partyName || 'Customer Credit Note',
          subtitle: `Credit Note Refund · ${note.noteNumber || note.id}${note.referenceId ? ` · ${note.referenceId}` : ''}`,
          channel: 'bank',
          channelLabel: 'Credit Note (Bank)',
          cashDelta: 0,
          bankDelta: -amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, note.bankName),
          referenceId: note.noteNumber || note.id,
        });
      } else {
        refundCashOut += amt;
        ledgerRows.push({
          id: `cdn-${note.id}`,
          date: localDate,
          sortTime,
          source: 'credit_debit_note',
          title: note.partyName || 'Customer Credit Note',
          subtitle: `Credit Note Refund · ${note.noteNumber || note.id}${note.referenceId ? ` · ${note.referenceId}` : ''}`,
          channel: 'cash',
          channelLabel: 'Credit Note (Cash)',
          cashDelta: -amt,
          bankDelta: 0,
          referenceId: note.noteNumber || note.id,
        });
      }
    } else {
      // Debit Note settled via cash/bank receives refund from supplier
      if (isBank) {
        const targetBank = resolveBankAccount(note.bankAccountId, note.bankName || 'Bank Transfer');
        applyBankFlow(targetBank?.id, amt, 'inflow');
        dueAndAdvanceBankIn += amt;
        bankTransferOnlineIn += amt;
        ledgerRows.push({
          id: `cdn-${note.id}`,
          date: localDate,
          sortTime,
          source: 'credit_debit_note',
          title: note.partyName || 'Supplier Debit Note',
          subtitle: `Debit Note Credit · ${note.noteNumber || note.id}${note.referenceId ? ` · ${note.referenceId}` : ''}`,
          channel: 'bank',
          channelLabel: 'Debit Note (Bank)',
          cashDelta: 0,
          bankDelta: amt,
          bankAccountId: targetBank?.id,
          bankName: getBankDisplayName(targetBank, note.bankName),
          referenceId: note.noteNumber || note.id,
        });
      } else {
        dueAndAdvanceCashIn += amt;
        ledgerRows.push({
          id: `cdn-${note.id}`,
          date: localDate,
          sortTime,
          source: 'credit_debit_note',
          title: note.partyName || 'Supplier Debit Note',
          subtitle: `Debit Note Credit · ${note.noteNumber || note.id}${note.referenceId ? ` · ${note.referenceId}` : ''}`,
          channel: 'cash',
          channelLabel: 'Debit Note (Cash)',
          cashDelta: amt,
          bankDelta: 0,
          referenceId: note.noteNumber || note.id,
        });
      }
    }
  }

  pendingSettlements.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.sortTime - a.sortTime;
  });

  ledgerRows.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.sortTime - a.sortTime;
  });

  const cashInflow = +(
    posCashIn +
    agentHandoverCashIn +
    transferCashIn +
    repairCashIn +
    dueAndAdvanceCashIn +
    manualCashIn +
    bankToCashIn
  ).toFixed(3);

  const cashOutflow = +(
    expensesCashOut +
    purchasesCashOut +
    usedPhoneCashOut +
    consignmentCashOut +
    handoverPurchasesCashOut +
    ownerHandoverCashOut +
    manualCashOut +
    cashToBankOut +
    refundCashOut
  ).toFixed(3);

  const netCashChange = +(cashInflow - cashOutflow).toFixed(3);
  const currentCashBalance = +(openingCash + netCashChange).toFixed(3);

  const bankInflow = +(
    posBankIn +
    repairBankIn +
    agentHandoverBankIn +
    transferBankIn +
    dueAndAdvanceBankIn +
    manualBankIn +
    cashToBankIn +
    pdcClearedBankIn
  ).toFixed(3);

  const bankOutflow = +(
    expensesBankOut +
    purchasesBankOut +
    usedPhoneBankOut +
    consignmentBankOut +
    handoverPurchasesBankOut +
    ownerHandoverBankOut +
    manualBankOut +
    bankToCashOut +
    refundBankOut +
    pdcClearedBankOut
  ).toFixed(3);

  const netBankChange = +(bankInflow - bankOutflow).toFixed(3);
  const currentBankBalance = +(openingBank + netBankChange).toFixed(3);
  const totalLiquidBalance = +(currentCashBalance + currentBankBalance).toFixed(3);

  const bankAccountSummaries: BankAccountBalanceSummary[] = bankAccounts.map((account) => {
    const st = bankStatsMap.get(account.id) || { inflow: 0, outflow: 0, transferIn: 0, transferOut: 0 };
    const open = +(Number(account.openingBalance) || 0).toFixed(3);
    const inflow = +st.inflow.toFixed(3);
    const outflow = +st.outflow.toFixed(3);
    const transferIn = +st.transferIn.toFixed(3);
    const transferOut = +st.transferOut.toFixed(3);
    const currentBalance = +(open + inflow + transferIn - outflow - transferOut).toFixed(3);
    return {
      account,
      openingBalance: open,
      inflow,
      outflow,
      transferIn,
      transferOut,
      currentBalance,
    };
  });

  const bankAccountsCurrentSum = bankAccountSummaries.reduce((s, b) => s + b.currentBalance, 0);
  const unassignedBankBalance = +(currentBankBalance - bankAccountsCurrentSum).toFixed(3);
  const totalAgentHandCashHeld = +Math.max(
    0,
    totalAgentCashCollectedUpToEnd - totalAgentHandedOverUpToEnd
  ).toFixed(3);
  const pendingSettlementTotal = +pendingSettlements
    .reduce((s, item) => s + item.amount, 0)
    .toFixed(3);

  return {
    openingCash,
    openingBank,
    totalOpening,
    startDate,
    endDate,
    cashInflow,
    cashOutflow,
    netCashChange,
    currentCashBalance,
    bankInflow,
    bankOutflow,
    netBankChange,
    currentBankBalance,
    bankAccounts: bankAccountSummaries,
    unassignedBankOpening,
    unassignedBankBalance,
    totalAgentHandCashHeld,
    totalLiquidBalance,
    posCashIn: +posCashIn.toFixed(3),
    agentHandoverCashIn: +agentHandoverCashIn.toFixed(3),
    transferCashIn: +transferCashIn.toFixed(3),
    repairCashIn: +repairCashIn.toFixed(3),
    dueAndAdvanceCashIn: +dueAndAdvanceCashIn.toFixed(3),
    manualCashIn: +manualCashIn.toFixed(3),
    bankToCashIn: +bankToCashIn.toFixed(3),
    expensesCashOut: +expensesCashOut.toFixed(3),
    purchasesCashOut: +purchasesCashOut.toFixed(3),
    usedPhoneCashOut: +usedPhoneCashOut.toFixed(3),
    consignmentCashOut: +consignmentCashOut.toFixed(3),
    handoverPurchasesCashOut: +handoverPurchasesCashOut.toFixed(3),
    ownerHandoverCashOut: +ownerHandoverCashOut.toFixed(3),
    manualCashOut: +manualCashOut.toFixed(3),
    cashToBankOut: +cashToBankOut.toFixed(3),
    refundCashOut: +refundCashOut.toFixed(3),
    benefitPayIn: +benefitPayIn.toFixed(3),
    cardIn: +cardIn.toFixed(3),
    bankTransferOnlineIn: +bankTransferOnlineIn.toFixed(3),
    posBankIn: +posBankIn.toFixed(3),
    repairBankIn: +repairBankIn.toFixed(3),
    agentHandoverBankIn: +agentHandoverBankIn.toFixed(3),
    transferBankIn: +transferBankIn.toFixed(3),
    dueAndAdvanceBankIn: +dueAndAdvanceBankIn.toFixed(3),
    manualBankIn: +manualBankIn.toFixed(3),
    cashToBankIn: +cashToBankIn.toFixed(3),
    expensesBankOut: +expensesBankOut.toFixed(3),
    purchasesBankOut: +purchasesBankOut.toFixed(3),
    usedPhoneBankOut: +usedPhoneBankOut.toFixed(3),
    consignmentBankOut: +consignmentBankOut.toFixed(3),
    handoverPurchasesBankOut: +handoverPurchasesBankOut.toFixed(3),
    ownerHandoverBankOut: +ownerHandoverBankOut.toFixed(3),
    manualBankOut: +manualBankOut.toFixed(3),
    bankToCashOut: +bankToCashOut.toFixed(3),
    refundBankOut: +refundBankOut.toFixed(3),
    bankToBankVolume: +bankToBankVolume.toFixed(3),
    pendingSettlements,
    pendingSettlementTotal,
    pdcClearedBankIn: +pdcClearedBankIn.toFixed(3),
    pdcClearedBankOut: +pdcClearedBankOut.toFixed(3),
    pdcPendingReceivedTotal: +pdcPendingReceivedTotal.toFixed(3),
    pdcPendingIssuedTotal: +pdcPendingIssuedTotal.toFixed(3),
    pdcDueOrOverdueCount,
    ledgerRows,
  };
};

// -------------------------------------------------------------
// Field Sale Agents & Staff Performance + Salary/Commission Calculations
// -------------------------------------------------------------
export const computeAgentCommissionForInvoice = (
  agent: FieldAgent | undefined,
  invoiceTotal: number,
  invoiceProfit: number = 0
): number => {
  if (!agent || !agent.commissionEnabled) return 0;
  const rate = Math.max(0, Number(agent.commissionRate) || 0);
  if (rate <= 0) return 0;
  if (agent.commissionType === 'percentage') {
    return +((Math.max(0, Number(invoiceTotal) || 0) * rate) / 100).toFixed(3);
  }
  if (agent.commissionType === 'fixed_per_sale') {
    return +rate.toFixed(3);
  }
  if (agent.commissionType === 'profit_percentage') {
    return +((Math.max(0, Number(invoiceProfit) || 0) * rate) / 100).toFixed(3);
  }
  if (agent.commissionType === 'profit_target') {
    const targetUnit = Math.max(0, Number(agent.commissionTargetAmount) || 0);
    if (targetUnit <= 0) return 0;
    const profit = Math.max(0, Number(invoiceProfit) || 0);
    const steps = Math.floor(profit / targetUnit + 1e-9);
    return +(steps * rate).toFixed(3);
  }
  return 0;
};

// Reconcile proportional shares to match exact target sum to 3 decimals (1 fil precision)
const allocateProportional = (weights: number[], totalToDistribute: number): number[] => {
  const n = weights.length;
  if (n === 0 || totalToDistribute <= 0) return weights.map(() => 0);

  const safeWeights = weights.map((w) => Math.max(0, Number(w) || 0));
  const weightSum = safeWeights.reduce((s, w) => s + w, 0);

  if (weightSum <= 0) {
    // Fallback equal split if all weights are 0
    const base = Math.floor((totalToDistribute * 1000) / n) / 1000;
    const out = Array(n).fill(base);
    let remMils = Math.round(totalToDistribute * 1000) - Math.round(base * 1000) * n;
    for (let i = 0; i < n && remMils > 0; i++) {
      out[i] = +(out[i] + 0.001).toFixed(3);
      remMils--;
    }
    return out;
  }

  const shares = safeWeights.map((w) => +((totalToDistribute * w) / weightSum).toFixed(3));
  const roundedSumMils = shares.reduce((s, v) => s + Math.round(v * 1000), 0);
  const targetMils = Math.round(totalToDistribute * 1000);
  let diffMils = targetMils - roundedSumMils;

  if (diffMils !== 0) {
    // Adjust largest weight index cleanly
    let maxIdx = 0;
    for (let i = 1; i < n; i++) {
      if (safeWeights[i] > safeWeights[maxIdx]) maxIdx = i;
    }
    shares[maxIdx] = Math.max(0, +((Math.round(shares[maxIdx] * 1000) + diffMils) / 1000).toFixed(3));
  }

  return shares;
};

export interface AgentSaleItemRow {
  invoiceId: string;
  localDate: string;
  customerName: string;
  productId: string;
  productName: string;
  category: string;
  quantity: number;
  sellPrice: number;
  lineTotal: number;
  itemProfit: number;
  commission: number;
}

export interface AgentSaleRow {
  invoice: Invoice;
  localDate: string;
  saleTotal: number;
  collectedAmount: number;
  dueAmount: number;
  profit: number;
  commission: number;
  items: AgentSaleItemRow[];
}

export interface AgentPerformanceRow {
  agent: FieldAgent;
  invoiceCount: number;
  itemsSoldCount: number;
  totalSales: number;
  collectedAmount: number;
  dueAmount: number;
  cashCollectedInPeriod: number;
  bankCollectedInPeriod: number;
  cashCollectedAllTime: number;
  handedOverToDrawerAllTime: number;
  handedOverToBankAllTime: number;
  totalHandedOverAllTime: number;
  handedOverInPeriod: number;
  handCashBalance: number;
  handoverRecords: AgentHandoverRecord[];
  totalProfit: number;
  salaryAmount: number;
  commissionEarned: number;
  totalPayable: number;
  targetUnitAmount: number;
  completedTargetsCount: number;
  remainingProfitToNextTarget: number;
  neededForNextTarget: number;
  sales: AgentSaleRow[];
  itemBreakdown: AgentSaleItemRow[];
}

export interface FieldAgentsReportSummary {
  rows: AgentPerformanceRow[];
  totalAgents: number;
  activeAgents: number;
  totalInvoicesAttributed: number;
  totalAgentSales: number;
  totalAgentProfit: number;
  totalCollectedSales: number;
  totalAgentCashCollectedPeriod: number;
  totalAgentBankCollectedPeriod: number;
  totalAgentHandCashHeld: number;
  totalAgentHandedOverPeriod: number;
  totalAgentHandedOverAllTime: number;
  allHandoversInPeriod: AgentHandoverRecord[];
  totalSalary: number;
  totalCommission: number;
  totalPayable: number;
}

export const calculateAgentPerformanceReport = (params: {
  fieldAgents?: FieldAgent[];
  invoices?: Invoice[];
  agentHandovers?: AgentHandoverRecord[];
  startDate?: string;
  endDate?: string;
}): FieldAgentsReportSummary => {
  const {
    fieldAgents = [],
    invoices = [],
    agentHandovers = [],
    startDate = '',
    endDate = '',
  } = params;

  const inRange = (dateStr?: string): boolean => {
    if (!startDate && !endDate) return true;
    const local = extractLocalDateString(dateStr || '');
    if (!local) return false;
    if (startDate && local < startDate) return false;
    if (endDate && local > endDate) return false;
    return true;
  };

  const getInvoiceCashAndBankCollected = (
    inv: Invoice,
    filterByRange: boolean
  ): { cashCollected: number; bankCollected: number } => {
    const total = Number(inv.originalTotal ?? inv.total) || 0;
    const rawPaid =
      inv.originalPaidAmount !== undefined
        ? Math.max(0, Number(inv.originalPaidAmount) || 0)
        : inv.paymentStatus === 'Due'
        ? 0
        : inv.paymentStatus === 'Paid'
        ? typeof inv.paidAmount === 'number' && inv.paidAmount > 0
          ? inv.paidAmount
          : total
        : Math.max(0, Number(inv.paidAmount) || 0);
    const advUsed = Math.max(0, Number(inv.advanceUsed) || 0);
    const pm = (inv.paymentMethod || 'Cash').trim();
    const collectedTotal =
      pm === 'Customer Advance'
        ? Math.max(0, rawPaid - (advUsed > 0 ? advUsed : total))
        : Math.max(0, rawPaid - advUsed);

    const invPayHistory = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
    const loggedHistorySum = invPayHistory.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
    const initialCollected = +Math.max(0, collectedTotal - loggedHistorySum).toFixed(3);

    let cashCollected = 0;
    let bankCollected = 0;

    if (initialCollected > 0 && (!filterByRange || inRange(inv.date))) {
      if (isBankPaymentMethod(pm)) bankCollected += initialCollected;
      else if (pm !== 'Customer Advance') cashCollected += initialCollected;
    }

    for (const log of invPayHistory) {
      const logAmt = +Math.max(0, Number(log.amount) || 0).toFixed(3);
      if (logAmt <= 0) continue;
      if (filterByRange && !inRange(log.date)) continue;
      const logPm = (log.paymentMethod || 'Cash').trim();
      if (logPm === 'Customer Advance') continue;
      if (isBankPaymentMethod(logPm)) bankCollected += logAmt;
      else cashCollected += logAmt;
    }

    return {
      cashCollected: +cashCollected.toFixed(3),
      bankCollected: +bankCollected.toFixed(3),
    };
  };

  const rows: AgentPerformanceRow[] = fieldAgents.map((agent) => {
    const allAgentInvoices = invoices.filter((inv) => inv && inv.agentId === agent.id);
    const matched = allAgentInvoices
      .filter((inv) => inRange(getInvoiceAccountingDate(inv)))
      .sort((a, b) => new Date(getInvoiceAccountingDate(b)).getTime() - new Date(getInvoiceAccountingDate(a)).getTime());

    let cashCollectedAllTime = 0;
    for (const inv of allAgentInvoices) {
      cashCollectedAllTime += getInvoiceCashAndBankCollected(inv, false).cashCollected;
    }
    cashCollectedAllTime = +cashCollectedAllTime.toFixed(3);

    // Note: also add cash from paymentHistory dated inside the selected range even if invoice was created earlier
    let cashCollectedInPeriod = 0;
    let bankCollectedInPeriod = 0;
    for (const inv of allAgentInvoices) {
      const periodRes = getInvoiceCashAndBankCollected(inv, true);
      cashCollectedInPeriod += periodRes.cashCollected;
      bankCollectedInPeriod += periodRes.bankCollected;
    }
    cashCollectedInPeriod = +cashCollectedInPeriod.toFixed(3);
    bankCollectedInPeriod = +bankCollectedInPeriod.toFixed(3);

    const allAgentHandovers = agentHandovers
      .filter((h) => h && h.agentId === agent.id)
      .sort((a, b) => {
        const dCmp = (b.date || '').localeCompare(a.date || '');
        if (dCmp !== 0) return dCmp;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });

    let handedOverToDrawerAllTime = 0;
    let handedOverToBankAllTime = 0;
    let handedOverInPeriod = 0;
    const handoverRecords: AgentHandoverRecord[] = [];

    for (const h of allAgentHandovers) {
      const amt = +Math.max(0, Number(h.amount) || 0).toFixed(3);
      if (h.destination === 'bank') handedOverToBankAllTime += amt;
      else handedOverToDrawerAllTime += amt;

      if (inRange(h.date)) {
        handedOverInPeriod += amt;
        handoverRecords.push(h);
      }
    }

    handedOverToDrawerAllTime = +handedOverToDrawerAllTime.toFixed(3);
    handedOverToBankAllTime = +handedOverToBankAllTime.toFixed(3);
    const totalHandedOverAllTime = +(handedOverToDrawerAllTime + handedOverToBankAllTime).toFixed(3);
    handedOverInPeriod = +handedOverInPeriod.toFixed(3);
    const handCashBalance = +(cashCollectedAllTime - totalHandedOverAllTime).toFixed(3);

    let itemsSoldCount = 0;
    let totalSales = 0;
    let collectedAmount = 0;
    let dueAmount = 0;
    let totalProfit = 0;

    // First pass: extract itemized saleTotals and net item profits (respecting invoice discount & fallback profit)
    const rawSales = matched.map((inv) => {
      const fin = calculateInvoiceFinancials(inv);
      const saleTotal = +fin.totalSale.toFixed(3);
      const collected = +fin.realizedSale.toFixed(3);
      const due = +fin.dueAmount.toFixed(3);
      const billProfit = +fin.grossProfit.toFixed(3);
      const localDate = extractLocalDateString(getInvoiceAccountingDate(inv));

      const rawItems = Array.isArray(inv.items) ? inv.items : [];
      const prelimItems = rawItems.map((it) => {
        const qty = typeof it.quantity === 'number' && it.quantity > 0 ? it.quantity : 1;
        const lineTotal =
          typeof it.lineTotal === 'number' && !isNaN(it.lineTotal)
            ? Math.max(0, +it.lineTotal.toFixed(3))
            : Math.max(0, +((Number(it.sellPrice) || 0) * qty).toFixed(3));
        const rawProfit = it.isService
          ? lineTotal
          : typeof it.profit === 'number' && !isNaN(it.profit)
          ? Math.max(0, +it.profit.toFixed(3))
          : Math.max(0, +(lineTotal - (Number(it.buyPrice) || 0) * qty).toFixed(3));
        return { it, qty, lineTotal, rawProfit };
      });

      const rawProfitSum = prelimItems.reduce((s, p) => s + p.rawProfit, 0);
      const discount = typeof inv.discount === 'number' && !isNaN(inv.discount) ? Math.max(0, inv.discount) : 0;

      // Distribute billProfit across items proportionally to match fin.grossProfit cleanly
      let itemProfits: number[];
      if (rawProfitSum > 0) {
        if (discount > 0 || Math.abs(rawProfitSum - billProfit) > 0.01) {
          itemProfits = allocateProportional(
            prelimItems.map((p) => p.rawProfit),
            Math.max(0, billProfit)
          );
        } else {
          itemProfits = prelimItems.map((p) => p.rawProfit);
        }
      } else if (billProfit > 0 && prelimItems.length > 0) {
        itemProfits = allocateProportional(
          prelimItems.map((p) => p.lineTotal),
          billProfit
        );
      } else {
        itemProfits = prelimItems.map(() => 0);
      }

      const itemRows: AgentSaleItemRow[] = prelimItems.map((p, idx) => ({
        invoiceId: inv.id,
        localDate,
        customerName: inv.customerName || 'Walk-in Customer',
        productId: p.it.productId || `item-${idx}`,
        productName: p.it.productName || 'Item',
        category: p.it.category || 'General',
        quantity: p.qty,
        sellPrice: +(Number(p.it.sellPrice) || 0).toFixed(3),
        lineTotal: p.lineTotal,
        itemProfit: +(itemProfits[idx] || 0).toFixed(3),
        commission: 0,
      }));

      const qtySum = prelimItems.reduce((acc, p) => acc + p.qty, 0);
      itemsSoldCount += qtySum;
      totalSales += saleTotal;
      collectedAmount += collected;
      dueAmount += due;
      totalProfit += billProfit;

      return {
        invoice: inv,
        localDate,
        saleTotal,
        collectedAmount: collected,
        dueAmount: due,
        profit: billProfit,
        items: itemRows,
      };
    });

    totalProfit = +totalProfit.toFixed(3);
    totalSales = +totalSales.toFixed(3);

    const targetUnitAmount =
      agent.commissionEnabled && agent.commissionType === 'profit_target'
        ? Math.max(0, +(Number(agent.commissionTargetAmount) || 0).toFixed(3))
        : 0;
    const rewardRate = Math.max(0, Number(agent.commissionRate) || 0);

    let completedTargetsCount = 0;
    let remainingProfitToNextTarget = 0;
    let neededForNextTarget = 0;
    let commissionEarned = 0;

    let sales: AgentSaleRow[];

    if (agent.commissionEnabled && agent.commissionType === 'profit_target' && targetUnitAmount > 0 && rewardRate > 0) {
      const safeProfit = Math.max(0, totalProfit);
      completedTargetsCount = Math.floor(safeProfit / targetUnitAmount + 1e-9);
      remainingProfitToNextTarget = Math.max(0, +(safeProfit - completedTargetsCount * targetUnitAmount).toFixed(3));
      neededForNextTarget = Math.max(0, +(targetUnitAmount - remainingProfitToNextTarget).toFixed(3));
      commissionEarned = +(completedTargetsCount * rewardRate).toFixed(3);

      const flatItems = rawSales.flatMap((s) => s.items);
      const itemCommissions = allocateProportional(
        flatItems.map((it) => it.itemProfit),
        commissionEarned
      );

      let cursor = 0;
      sales = rawSales.map((rs) => {
        const updatedItems = rs.items.map((it) => {
          const comm = +(itemCommissions[cursor++] || 0).toFixed(3);
          return { ...it, commission: comm };
        });
        const billComm = +updatedItems.reduce((sum, it) => sum + it.commission, 0).toFixed(3);
        return {
          ...rs,
          commission: billComm,
          items: updatedItems,
        };
      });
    } else {
      sales = rawSales.map((rs) => {
        const inv = rs.invoice;
        const billComm =
          typeof inv.agentCommission === 'number' && inv.agentCommission >= 0
            ? +inv.agentCommission.toFixed(3)
            : computeAgentCommissionForInvoice(agent, rs.saleTotal, rs.profit);

        const weights =
          agent.commissionType === 'profit_percentage'
            ? rs.items.map((it) => it.itemProfit)
            : rs.items.map((it) => it.lineTotal);

        const itemCommissions = allocateProportional(weights, billComm);
        const updatedItems = rs.items.map((it, idx) => ({
          ...it,
          commission: +(itemCommissions[idx] || 0).toFixed(3),
        }));

        commissionEarned += billComm;
        return {
          ...rs,
          commission: billComm,
          items: updatedItems,
        };
      });
      commissionEarned = +commissionEarned.toFixed(3);
    }

    const itemBreakdown: AgentSaleItemRow[] = sales.flatMap((s) => s.items);

    const salaryAmount =
      agent.salaryEnabled && (Number(agent.baseSalary) || 0) > 0
        ? +(Number(agent.baseSalary) || 0).toFixed(3)
        : 0;
    const roundedCommission = +commissionEarned.toFixed(3);
    const totalPayable = +(salaryAmount + roundedCommission).toFixed(3);

    return {
      agent,
      invoiceCount: sales.length,
      itemsSoldCount,
      totalSales,
      collectedAmount: +collectedAmount.toFixed(3),
      dueAmount: +dueAmount.toFixed(3),
      cashCollectedInPeriod,
      bankCollectedInPeriod,
      cashCollectedAllTime,
      handedOverToDrawerAllTime,
      handedOverToBankAllTime,
      totalHandedOverAllTime,
      handedOverInPeriod,
      handCashBalance,
      handoverRecords,
      totalProfit,
      salaryAmount,
      commissionEarned: roundedCommission,
      totalPayable,
      targetUnitAmount,
      completedTargetsCount,
      remainingProfitToNextTarget,
      neededForNextTarget,
      sales,
      itemBreakdown,
    };
  });

  rows.sort((a, b) => b.handCashBalance - a.handCashBalance || b.totalSales - a.totalSales || a.agent.name.localeCompare(b.agent.name));

  const allHandoversInPeriod = agentHandovers
    .filter((h) => h && inRange(h.date))
    .sort((a, b) => {
      const dCmp = (b.date || '').localeCompare(a.date || '');
      if (dCmp !== 0) return dCmp;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });

  return {
    rows,
    totalAgents: fieldAgents.length,
    activeAgents: fieldAgents.filter((a) => a.status === 'active').length,
    totalInvoicesAttributed: rows.reduce((s, r) => s + r.invoiceCount, 0),
    totalAgentSales: +rows.reduce((s, r) => s + r.totalSales, 0).toFixed(3),
    totalAgentProfit: +rows.reduce((s, r) => s + r.totalProfit, 0).toFixed(3),
    totalCollectedSales: +rows.reduce((s, r) => s + r.collectedAmount, 0).toFixed(3),
    totalAgentCashCollectedPeriod: +rows.reduce((s, r) => s + r.cashCollectedInPeriod, 0).toFixed(3),
    totalAgentBankCollectedPeriod: +rows.reduce((s, r) => s + r.bankCollectedInPeriod, 0).toFixed(3),
    totalAgentHandCashHeld: +rows.reduce((s, r) => s + Math.max(0, r.handCashBalance), 0).toFixed(3),
    totalAgentHandedOverPeriod: +rows.reduce((s, r) => s + r.handedOverInPeriod, 0).toFixed(3),
    totalAgentHandedOverAllTime: +rows.reduce((s, r) => s + r.totalHandedOverAllTime, 0).toFixed(3),
    allHandoversInPeriod,
    totalSalary: +rows.reduce((s, r) => s + r.salaryAmount, 0).toFixed(3),
    totalCommission: +rows.reduce((s, r) => s + r.commissionEarned, 0).toFixed(3),
    totalPayable: +rows.reduce((s, r) => s + r.totalPayable, 0).toFixed(3),
  };
};
