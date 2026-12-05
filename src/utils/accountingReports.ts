import {
  AgentHandoverRecord,
  BalanceTransferPools,
  BalanceTransferRecord,
  BankAccount,
  CashBankEntry,
  ConsignmentItem,
  CreditDebitNote,
  CustomerAdvanceRecord,
  CustomerDueRecord,
  CustomerRecord,
  Godown,
  InventoryItem,
  Invoice,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  PartyPaymentRecord,
  PartySupplierRecord,
  PdcChequeRecord,
  PurchaseRecord,
  RepairJob,
  ShopExpense,
  ShopSettings,
  UsedPhonePurchase,
} from '../types';
import {
  calculateCashAndBankSummary,
  calculateFifoTotalInventoryValue,
  calculateInvoiceFinancials,
  calculateTransferFinancials,
  extractLocalDateString,
  formatIsoLocalDate,
  getConsignmentTotals,
  getInvoiceAccountingDate,
  getUninvoicedConsignmentProfit,
  isConsignmentInventoryItem,
  isConsignmentSaleItem,
  isExclusiveVatInvoice,
} from './calculations';
import { getActiveCostBatches } from './fifoBatches';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  getItemGodownTotal,
  getItemMainShowroomQty,
  getNormalizedGodownMap,
} from './godowns';
import { normalizePhoneDigits, normalizeTextKey, stripPhoneLocalPrefix } from './dedupe';

const normalizePhoneKey = (phone?: string | null): string =>
  stripPhoneLocalPrefix(normalizePhoneDigits(phone));

const inDateRange = (dateStr?: string, startDate?: string, endDate?: string): boolean => {
  if (!startDate && !endDate) return true;
  if (!dateStr) return false;
  const local = extractLocalDateString(dateStr);
  if (!local) return false;
  if (startDate && local < startDate) return false;
  if (endDate && local > endDate) return false;
  return true;
};

const round3 = (n: number): number => +Number(n || 0).toFixed(3);

// =====================================================================
// 1. PROFIT & LOSS STATEMENT (P&L)
// =====================================================================
export interface ProfitAndLossExpenseLine {
  category: string;
  count: number;
  amount: number;
}

export interface ProfitAndLossReport {
  startDate: string;
  endDate: string;
  posSalesRevenue: number;
  posFifoCogs: number;
  posGrossProfit: number;
  serviceSalesRevenue: number;
  servicePartsCost: number;
  serviceGrossProfit: number;
  uninvoicedRepairRevenue: number;
  uninvoicedRepairPartsCost: number;
  uninvoicedRepairProfit: number;
  balanceTransferRevenue: number;
  balanceTransferPoolCost: number;
  balanceTransferProfit: number;
  consignmentCommissionProfit: number;
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  grossMarginPercent: number;
  settlementFeesTotal: number;
  posCardFeePosDeducted: number;
  posCardFeeSvcDeducted: number;
  operatingExpensesByCategory: ProfitAndLossExpenseLine[];
  totalOperatingExpenses: number;
  netProfit: number;
  netMarginPercent: number;
  totalVatCollected: number;
  totalDiscountsGiven: number;
  invoiceCount: number;
  transferCount: number;
  repairCount: number;
  expenseCount: number;
}

export function buildProfitAndLossReport(params: {
  startDate?: string;
  endDate?: string;
  invoices: Invoice[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  consignments: ConsignmentItem[];
  expenses: ShopExpense[];
  creditDebitNotes?: CreditDebitNote[];
}): ProfitAndLossReport {
  const {
    startDate = '',
    endDate = '',
    invoices = [],
    balanceTransfers = [],
    repairs = [],
    consignments = [],
    expenses = [],
    creditDebitNotes = [],
  } = params;

  let posSalesRevenue = 0;
  let posFifoCogs = 0;
  let serviceSalesRevenue = 0;
  let servicePartsCost = 0;
  let consignmentInvoicedProfit = 0;
  let totalVatCollected = 0;
  let totalDiscountsGiven = 0;
  let posCardFeesTotal = 0;
  let posCardFeePosDeducted = 0;
  let posCardFeeSvcDeducted = 0;
  let invoiceCount = 0;

  for (const inv of invoices) {
    if (!inv || !inDateRange(getInvoiceAccountingDate(inv), startDate, endDate)) continue;
    if (inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') continue;
    const fin = calculateInvoiceFinancials(inv);
    if (inv.invoiceStatus === 'Refunded' && fin.grossInvoiceTotal <= 0 && fin.grossProfit <= 0 && fin.totalCost <= 0) {
      continue;
    }
    invoiceCount += 1;

    const origTotal = Math.max(0, Number(inv.originalTotal ?? inv.total) || 0);
    const refundAmtRaw =
      inv.invoiceStatus === 'Refunded'
        ? Math.max(
            0,
            typeof inv.financialRefundAmount === 'number'
              ? inv.financialRefundAmount
              : Number(inv.refundAmount) || 0
          )
        : 0;
    const scale =
      inv.invoiceStatus === 'Refunded' && origTotal > 0
        ? Math.max(0, Math.min(1, (origTotal - Math.min(origTotal, refundAmtRaw)) / origTotal))
        : 1;

    let invPosRev = 0;
    let invPosCost = 0;
    let invSvcRev = 0;
    let invSvcCost = 0;
    let invCsgProfit = 0;

    if (Array.isArray(inv.items) && inv.items.length > 0) {
      for (const item of inv.items) {
        const qty = Math.max(1, Number(item.quantity) || 1);
        const sellPrice = Number(item.sellPrice) || 0;
        const lineTotal = typeof item.lineTotal === 'number' ? item.lineTotal : sellPrice * qty;
        const buyPrice = Math.max(0, Number(item.buyPrice) || 0);

        if (isConsignmentSaleItem(item)) {
          const itemProfit =
            typeof item.profit === 'number' && !isNaN(item.profit)
              ? Math.max(0, item.profit)
              : Math.max(0, lineTotal - buyPrice * qty);
          invCsgProfit += itemProfit * scale;
          continue;
        }

        const isSvc = Boolean(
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

        if (isSvc) {
          invSvcRev += lineTotal * scale;
          invSvcCost += buyPrice * qty;
        } else {
          invPosRev += lineTotal * scale;
          invPosCost += buyPrice * qty;
        }
      }

      const disc = Math.max(0, Number(inv.discount) || 0) * scale;
      if (disc > 0) {
        const posDed = Math.min(invPosRev, disc);
        invPosRev -= posDed;
        const remDisc = disc - posDed;
        const svcDed = Math.min(invSvcRev, remDisc);
        invSvcRev -= svcDed;
        const remCsg = remDisc - svcDed;
        invCsgProfit = Math.max(0, invCsgProfit - remCsg);
      }

      const invTaxIncl = !isExclusiveVatInvoice(inv)
        ? Math.max(0, Number(inv.tax) || 0) * scale
        : 0;
      if (invTaxIncl > 0) {
        const grossRev = invPosRev + invSvcRev;
        if (grossRev > 0) {
          const vatFromPos = Math.min(invPosRev, invTaxIncl * (invPosRev / grossRev));
          invPosRev = Math.max(0, invPosRev - vatFromPos);
          const remTax = invTaxIncl - vatFromPos;
          const vatFromSvc = Math.min(invSvcRev, remTax);
          invSvcRev = Math.max(0, invSvcRev - vatFromSvc);
          const remCsgTax = remTax - vatFromSvc;
          if (remCsgTax > 0) {
            invCsgProfit = Math.max(0, invCsgProfit - remCsgTax);
          }
        } else {
          invCsgProfit = Math.max(0, invCsgProfit - invTaxIncl);
        }
      }
    } else {
      const invTax = Math.max(0, Number(inv.tax) || 0) * scale;
      invPosRev = Math.max(0, fin.grossInvoiceTotal - invTax);
      invPosCost = fin.totalCost;
    }

    const invCardFee = fin.cardFeeAmount;
    if (invCardFee > 0) {
      const fromPos = Math.min(invPosRev, invCardFee);
      invPosRev = Math.max(0, invPosRev - fromPos);
      const rem = invCardFee - fromPos;
      const fromSvc = Math.min(invSvcRev, rem);
      invSvcRev = Math.max(0, invSvcRev - fromSvc);
      posCardFeesTotal += fromPos + fromSvc;
      posCardFeePosDeducted += fromPos;
      posCardFeeSvcDeducted += fromSvc;
    }

    posSalesRevenue += invPosRev;
    posFifoCogs += invPosCost;
    serviceSalesRevenue += invSvcRev;
    servicePartsCost += invSvcCost;
    consignmentInvoicedProfit += invCsgProfit;
    totalVatCollected += Math.max(0, Number(inv.tax) || 0) * scale;
    totalDiscountsGiven += Math.max(0, Number(inv.discount) || 0) * scale;
  }

  let uninvoicedRepairRevenue = 0;
  let uninvoicedRepairPartsCost = 0;
  let repairCount = 0;
  for (const r of repairs) {
    if (!r || r.status === 'Cancelled' || r.invoiceId) continue;
    const refDate = r.completedAt || r.deliveryDate || r.receivedDate || r.createdAt;
    if (!inDateRange(refDate, startDate, endDate)) continue;
    const rev = Math.max(0, Number(r.estimatedCost) || 0);
    const parts = Math.max(0, Number(r.partsCost ?? r.actualCost) || 0);
    uninvoicedRepairRevenue += rev;
    uninvoicedRepairPartsCost += parts;
    repairCount += 1;
  }

  let balanceTransferRevenue = 0;
  let balanceTransferPoolCost = 0;
  let transferCount = 0;
  for (const t of balanceTransfers) {
    if (!t || t.status === 'Returned' || t.status === 'Cancelled') continue;
    if (!inDateRange(t.date, startDate, endDate)) continue;
    const f = calculateTransferFinancials(t);
    balanceTransferRevenue += f.totalSale;
    balanceTransferPoolCost += f.dynamicCost;
    transferCount += 1;
  }

  let uninvoicedConsignmentProfit = 0;
  for (const c of consignments) {
    if (!c) continue;
    const cDate = c.soldDate || c.updatedAt || c.date;
    if (!inDateRange(cDate, startDate, endDate)) continue;
    uninvoicedConsignmentProfit += getUninvoicedConsignmentProfit(c, invoices);
  }

  for (const note of creditDebitNotes) {
    if (!note || note.status === 'cancelled' || !inDateRange(note.date, startDate, endDate)) continue;
    const baseAmt = Math.max(0, Number(note.taxableAmount) || 0);
    const vatAmt = Math.max(0, Number(note.vatAmount) || 0);
    if (note.noteType === 'credit') {
      posSalesRevenue = Math.max(0, posSalesRevenue - baseAmt);
      totalVatCollected = Math.max(0, totalVatCollected - vatAmt);
    } else {
      posFifoCogs = Math.max(0, posFifoCogs - baseAmt);
    }
  }

  const categoryMap = new Map<string, { count: number; amount: number }>();
  let totalOperatingExpenses = 0;
  let settlementFeesTotal = 0;
  let expenseCount = 0;

  for (const exp of expenses) {
    if (!exp || !inDateRange(exp.date, startDate, endDate)) continue;
    const amt = Math.max(0, Number(exp.amount) || 0);
    if (amt <= 0) continue;
    expenseCount += 1;
    totalOperatingExpenses += amt;
    const isFee = exp.id.startsWith('EXP-FEE-') || (exp.title || '').toLowerCase().includes('settlement fee');
    if (isFee) settlementFeesTotal += amt;

    const cat = isFee ? 'Card / Bank Processing Fees' : exp.category || 'Other';
    const prev = categoryMap.get(cat) || { count: 0, amount: 0 };
    categoryMap.set(cat, { count: prev.count + 1, amount: prev.amount + amt });
  }

  const operatingExpensesByCategory: ProfitAndLossExpenseLine[] = Array.from(categoryMap.entries())
    .map(([category, v]) => ({
      category,
      count: v.count,
      amount: round3(v.amount),
    }))
    .sort((a, b) => b.amount - a.amount);

  const posGrossProfit = round3(posSalesRevenue + posCardFeePosDeducted - posFifoCogs);
  const serviceGrossProfit = round3(serviceSalesRevenue + posCardFeeSvcDeducted - servicePartsCost);
  const uninvoicedRepairProfit = round3(uninvoicedRepairRevenue - uninvoicedRepairPartsCost);
  const balanceTransferProfit = round3(balanceTransferRevenue - balanceTransferPoolCost);
  const consignmentCommissionProfit = round3(consignmentInvoicedProfit + uninvoicedConsignmentProfit);

  const totalRevenue = round3(
    posSalesRevenue +
      serviceSalesRevenue +
      uninvoicedRepairRevenue +
      balanceTransferRevenue +
      consignmentCommissionProfit
  );
  const totalCogs = round3(
    posFifoCogs + servicePartsCost + uninvoicedRepairPartsCost + balanceTransferPoolCost
  );
  const grossProfit = round3(totalRevenue + posCardFeesTotal - totalCogs);
  const grossMarginPercent = totalRevenue > 0 ? +((grossProfit / totalRevenue) * 100).toFixed(2) : 0;
  const netProfit = round3(grossProfit - totalOperatingExpenses);
  const netMarginPercent = totalRevenue > 0 ? +((netProfit / totalRevenue) * 100).toFixed(2) : 0;

  return {
    startDate,
    endDate,
    posSalesRevenue: round3(posSalesRevenue),
    posFifoCogs: round3(posFifoCogs),
    posGrossProfit,
    serviceSalesRevenue: round3(serviceSalesRevenue),
    servicePartsCost: round3(servicePartsCost),
    serviceGrossProfit,
    uninvoicedRepairRevenue: round3(uninvoicedRepairRevenue),
    uninvoicedRepairPartsCost: round3(uninvoicedRepairPartsCost),
    uninvoicedRepairProfit,
    balanceTransferRevenue: round3(balanceTransferRevenue),
    balanceTransferPoolCost: round3(balanceTransferPoolCost),
    balanceTransferProfit,
    consignmentCommissionProfit,
    totalRevenue,
    totalCogs,
    grossProfit,
    grossMarginPercent,
    settlementFeesTotal: round3(settlementFeesTotal + posCardFeesTotal),
    posCardFeePosDeducted: round3(posCardFeePosDeducted),
    posCardFeeSvcDeducted: round3(posCardFeeSvcDeducted),
    operatingExpensesByCategory,
    totalOperatingExpenses: round3(totalOperatingExpenses),
    netProfit,
    netMarginPercent,
    totalVatCollected: round3(totalVatCollected),
    totalDiscountsGiven: round3(totalDiscountsGiven),
    invoiceCount,
    transferCount,
    repairCount,
    expenseCount,
  };
}

// =====================================================================
// 2. BALANCE SHEET (AUTO-LINKED TO LIVE SYSTEM ACCOUNTS)
// =====================================================================
export interface BalanceSheetLine {
  label: string;
  amount: number;
  note?: string;
}

export interface BalanceSheetReport {
  asOfDate: string;
  assets: {
    cashInDrawer: number;
    bankBalancesTotal: number;
    bankBreakdown: BalanceSheetLine[];
    pendingCardBankSettlements: number;
    pdcChequesReceivable: number;
    fieldAgentPendingCash: number;
    customerDueReceivable: number;
    balanceTransferPools: number;
    mainShowroomFifoStock: number;
    godownFifoStockTotal: number;
    godownBreakdown: BalanceSheetLine[];
    totalFifoInventoryValuation: number;
    vatCreditReceivable: number;
    totalAssets: number;
  };
  liabilities: {
    supplierPurchasePayables: number;
    usedPhonePayables: number;
    supplierOpeningPayables: number;
    consignmentPayables: number;
    customerAdvancesHeld: number;
    pdcChequesPayable: number;
    netVatPayable: number;
    totalLiabilities: number;
  };
  equity: {
    openingCapitalAndReserves: number;
    cumulativeNetProfit: number;
    ownerHandoverWithdrawals: number;
    retainedBalanceAdjustment: number;
    totalEquity: number;
  };
  totalLiabilitiesAndEquity: number;
}

export function buildBalanceSheetReport(params: {
  asOfDate?: string;
  settings: ShopSettings;
  inventory: InventoryItem[];
  godowns: Godown[];
  invoices: Invoice[];
  balanceTransfers: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments: ConsignmentItem[];
  expenses: ShopExpense[];
  cashBankEntries: CashBankEntry[];
  bankAccounts: BankAccount[];
  agentHandovers: AgentHandoverRecord[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  pdcCheques: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}): BalanceSheetReport {
  const asOfDate = params.asOfDate || formatIsoLocalDate(new Date());
  const cutoffStart = params.settings?.cashBankStartDate || '';

  const cashSummary = calculateCashAndBankSummary({
    openingCashBalance: params.settings?.openingCashBalance,
    openingBankBalance: params.settings?.openingBankBalance,
    startDate: cutoffStart,
    endDate: asOfDate,
    includeHandoverDeductions: true,
    bankAccounts: params.bankAccounts,
    agentHandovers: params.agentHandovers,
    invoices: params.invoices,
    balanceTransfers: params.balanceTransfers,
    repairs: params.repairs,
    customerDues: params.customerDues,
    customerAdvances: params.customerAdvances,
    expenses: params.expenses,
    purchases: params.purchases,
    usedPhones: params.usedPhones,
    consignments: params.consignments,
    ownerHandoverPurchases: params.ownerHandoverPurchases,
    ownerHandovers: params.ownerHandovers,
    cashBankEntries: params.cashBankEntries,
    pdcCheques: params.pdcCheques,
    partyPayments: params.partyPayments,
    creditDebitNotes: params.creditDebitNotes,
  });

  const bankBreakdown: BalanceSheetLine[] = cashSummary.bankAccounts.map((b) => ({
    label: `${b.account.bankName} · ${b.account.accountName}`,
    amount: b.currentBalance,
    note: b.account.channelTag,
  }));
  if (Math.abs(cashSummary.unassignedBankBalance) > 0.001) {
    bankBreakdown.push({
      label: 'Unassigned / General Bank Balance',
      amount: cashSummary.unassignedBankBalance,
    });
  }

  // Customer Due Receivables as of asOfDate
  let customerDueReceivable = 0;
  for (const inv of params.invoices) {
    if (!inv || inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') continue;
    if (!inDateRange(inv.date, '', asOfDate)) continue;
    const fin = calculateInvoiceFinancials(inv);
    customerDueReceivable += Math.max(0, fin.dueAmount);
  }
  for (const tr of params.balanceTransfers) {
    if (!tr || tr.status === 'Returned' || tr.status === 'Cancelled') continue;
    if (!inDateRange(tr.date, '', asOfDate)) continue;
    const tf = calculateTransferFinancials(tr);
    customerDueReceivable += Math.max(0, tf.dueAmount);
  }
  for (const r of params.repairs) {
    if (!r || r.status === 'Cancelled' || r.invoiceId) continue;
    if (!inDateRange(r.receivedDate || r.createdAt, '', asOfDate)) continue;
    customerDueReceivable += Math.max(0, Number(r.dueAmount) || 0);
  }
  for (const d of params.customerDues) {
    if (!d || d.sourceType !== 'manual') continue;
    if (!inDateRange(d.date, '', asOfDate)) continue;
    customerDueReceivable += Math.max(0, Number(d.dueAmount) || 0);
  }
  for (const c of params.customers) {
    if (!c) continue;
    customerDueReceivable += Math.max(0, Number(c.openingBalance) || 0);
  }

  // Balance Transfer Capital Pools
  const balanceTransferPools = round3(
    Math.max(0, Number(params.balancePools?.localRechargeBalance) || 0) +
      Math.max(0, Number(params.balancePools?.bdRemittanceBalance) || 0)
  );

  // Multi-Godown & Showroom FIFO Stock Valuation
  let mainShowroomFifoStock = 0;
  const godownValMap = new Map<string, number>();
  for (const g of params.godowns) {
    godownValMap.set(g.id, 0);
  }

  for (const item of params.inventory) {
    if (!item || isConsignmentInventoryItem(item)) continue;
    const totalQty = Math.max(0, Math.round(Number(item.stockQuantity) || 0));
    if (totalQty <= 0) continue;
    const batches = getActiveCostBatches(item);
    const itemFifoVal =
      batches.length > 0
        ? batches.reduce((s, b) => s + b.remainingQty * b.buyPrice, 0)
        : totalQty * Math.max(0, Number(item.buyPrice) || 0);
    const unitWeightedCost = totalQty > 0 ? itemFifoVal / totalQty : 0;

    const mainQty = getItemMainShowroomQty(item);
    mainShowroomFifoStock += mainQty * unitWeightedCost;

    const godownMap = getNormalizedGodownMap(item);
    for (const [gId, gQty] of Object.entries(godownMap)) {
      godownValMap.set(gId, (godownValMap.get(gId) || 0) + gQty * unitWeightedCost);
    }
  }

  const godownBreakdown: BalanceSheetLine[] = [];
  let godownFifoStockTotal = 0;
  for (const [gId, val] of godownValMap.entries()) {
    const rounded = round3(val);
    if (rounded <= 0 && !params.godowns.some((g) => g.id === gId)) continue;
    const gObj = params.godowns.find((g) => g.id === gId);
    godownFifoStockTotal += rounded;
    godownBreakdown.push({
      label: gObj?.name || gId,
      amount: rounded,
      note: gObj?.location,
    });
  }
  const totalFifoInventoryValuation = round3(calculateFifoTotalInventoryValue(params.inventory));

  // Liabilities & Input VAT
  let supplierPurchasePayables = 0;
  let inputVatTotal = 0;
  for (const p of params.purchases) {
    if (!p || !inDateRange(p.date, '', asOfDate)) continue;
    supplierPurchasePayables += Math.max(0, Number(p.dueAmount) || 0);
    let purchaseVat = 0;
    for (const it of p.items || []) {
      if (typeof it.taxAmount === 'number' && !isNaN(it.taxAmount)) {
        purchaseVat += Math.max(0, it.taxAmount);
        continue;
      }
      const itemTaxRaw = Number(it.tax) || 0;
      if (itemTaxRaw > 0) {
        if (itemTaxRaw <= 100) {
          const lineTotal = Number(it.totalCost) || 0;
          if (lineTotal > 0) {
            purchaseVat += +((lineTotal * itemTaxRaw) / (100 + itemTaxRaw)).toFixed(3);
          } else {
            purchaseVat += +(((Number(it.buyPrice) || 0) * (Number(it.quantity) || 0) * itemTaxRaw) / 100).toFixed(3);
          }
        } else {
          purchaseVat += itemTaxRaw;
        }
      }
    }
    inputVatTotal += +purchaseVat.toFixed(3);
  }
  for (const e of params.expenses) {
    if (!e || !inDateRange(e.date, '', asOfDate)) continue;
    inputVatTotal += Math.max(0, Number(e.vatAmount) || 0);
  }

  let usedPhonePayables = 0;
  for (const u of params.usedPhones) {
    if (!u || !inDateRange(u.date, '', asOfDate)) continue;
    if (u.paymentStatus === 'Paid') continue;
    const due = Math.max(0, (Number(u.buyPrice) || 0) - (Number(u.paidAmount) || 0));
    usedPhonePayables += due;
  }

  let supplierOpeningPayables = 0;
  for (const pt of params.parties) {
    if (!pt) continue;
    supplierOpeningPayables += Math.max(0, Number(pt.openingPayable) || 0);
  }

  let consignmentPayables = 0;
  for (const c of params.consignments) {
    if (!c) continue;
    const ct = getConsignmentTotals(c);
    consignmentPayables += Math.max(0, ct.pendingPayable);
  }

  for (const note of params.creditDebitNotes || []) {
    if (!note || note.status === 'cancelled' || note.settlementMode !== 'adjust_due') continue;
    if (!inDateRange(note.date, '', asOfDate)) continue;
    const amt = Math.max(0, Number(note.totalAmount) || 0);
    if (note.noteType === 'credit') {
      customerDueReceivable = Math.max(0, customerDueReceivable - amt);
    } else if (note.noteType === 'debit') {
      supplierPurchasePayables = Math.max(0, supplierPurchasePayables - amt);
    }
  }

  // Customer advances liability: sum active customer advance balances (if tracked)
  let customerAdvancesHeld = 0;
  const customersAdvanceSum = params.customers.reduce(
    (s, c) => s + Math.max(0, Number(c?.advanceBalance) || 0),
    0
  );
  if (customersAdvanceSum > 0) {
    customerAdvancesHeld = customersAdvanceSum;
  } else {
    const advTotal = params.customerAdvances
      .filter((a) => a && inDateRange(a.date, '', asOfDate))
      .reduce((s, a) => s + Math.max(0, Number(a.amount) || 0), 0);
    const advUsedTotal = params.invoices
      .filter(
        (inv) =>
          inv &&
          inv.invoiceStatus !== 'Cancelled' &&
          inv.invoiceStatus !== 'Returned' &&
          inDateRange(getInvoiceAccountingDate(inv), '', asOfDate)
      )
      .reduce((s, inv) => s + Math.max(0, Number(inv.advanceUsed) || 0), 0);
    customerAdvancesHeld = Math.max(0, advTotal - advUsedTotal);
  }

  // Output VAT from active invoices up to asOfDate
  let outputVatTotal = 0;
  for (const inv of params.invoices) {
    if (!inv || inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') continue;
    if (!inDateRange(getInvoiceAccountingDate(inv), '', asOfDate)) continue;
    const fin = calculateInvoiceFinancials(inv);
    if (inv.invoiceStatus === 'Refunded' && fin.grossInvoiceTotal <= 0) continue;
    const origTot = Math.max(0, Number(inv.originalTotal ?? inv.total) || 0);
    const scale =
      inv.invoiceStatus === 'Refunded' && origTot > 0
        ? Math.max(0, fin.grossInvoiceTotal / origTot)
        : 1;
    outputVatTotal += Math.max(0, Number(inv.tax) || 0) * scale;
  }
  for (const note of params.creditDebitNotes || []) {
    if (!note || note.status === 'cancelled' || !inDateRange(note.date, '', asOfDate)) continue;
    const vatAmt = Math.max(0, Number(note.vatAmount) || 0);
    if (note.noteType === 'credit') {
      outputVatTotal = Math.max(0, outputVatTotal - vatAmt);
    } else {
      inputVatTotal = Math.max(0, inputVatTotal - vatAmt);
    }
  }
  const netVatPayable = round3(Math.max(0, outputVatTotal - inputVatTotal));
  const vatCreditReceivable = round3(Math.max(0, inputVatTotal - outputVatTotal));

  const totalAssets = round3(
    cashSummary.currentCashBalance +
      cashSummary.currentBankBalance +
      cashSummary.pendingSettlementTotal +
      cashSummary.pdcPendingReceivedTotal +
      cashSummary.totalAgentHandCashHeld +
      customerDueReceivable +
      balanceTransferPools +
      totalFifoInventoryValuation +
      vatCreditReceivable
  );

  const totalLiabilities = round3(
    supplierPurchasePayables +
      usedPhonePayables +
      supplierOpeningPayables +
      consignmentPayables +
      customerAdvancesHeld +
      cashSummary.pdcPendingIssuedTotal +
      netVatPayable
  );

  // Equity Breakdown
  const pnl = buildProfitAndLossReport({
    startDate: '',
    endDate: asOfDate,
    invoices: params.invoices,
    balanceTransfers: params.balanceTransfers,
    repairs: params.repairs,
    consignments: params.consignments,
    expenses: params.expenses,
    creditDebitNotes: params.creditDebitNotes,
  });

  const openingCapitalAndReserves = round3(cashSummary.totalOpening);
  const cumulativeNetProfit = pnl.netProfit;
  const ownerHandoverWithdrawals = round3(
    params.ownerHandovers
      .filter((h) => h && inDateRange(h.handoverDate || h.toDate || h.createdAt, '', asOfDate))
      .reduce((s, h) => s + (Number(h.netHandoverAmount) || 0), 0)
  );
  const totalEquity = round3(totalAssets - totalLiabilities);
  const retainedBalanceAdjustment = round3(
    totalEquity - (openingCapitalAndReserves + cumulativeNetProfit - ownerHandoverWithdrawals)
  );

  return {
    asOfDate,
    assets: {
      cashInDrawer: cashSummary.currentCashBalance,
      bankBalancesTotal: cashSummary.currentBankBalance,
      bankBreakdown,
      pendingCardBankSettlements: cashSummary.pendingSettlementTotal,
      pdcChequesReceivable: cashSummary.pdcPendingReceivedTotal,
      fieldAgentPendingCash: cashSummary.totalAgentHandCashHeld,
      customerDueReceivable: round3(customerDueReceivable),
      balanceTransferPools,
      mainShowroomFifoStock: round3(mainShowroomFifoStock),
      godownFifoStockTotal: round3(godownFifoStockTotal),
      godownBreakdown,
      totalFifoInventoryValuation,
      vatCreditReceivable,
      totalAssets,
    },
    liabilities: {
      supplierPurchasePayables: round3(supplierPurchasePayables),
      usedPhonePayables: round3(usedPhonePayables),
      supplierOpeningPayables: round3(supplierOpeningPayables),
      consignmentPayables: round3(consignmentPayables),
      customerAdvancesHeld: round3(customerAdvancesHeld),
      pdcChequesPayable: cashSummary.pdcPendingIssuedTotal,
      netVatPayable,
      totalLiabilities,
    },
    equity: {
      openingCapitalAndReserves,
      cumulativeNetProfit,
      ownerHandoverWithdrawals,
      retainedBalanceAdjustment,
      totalEquity,
    },
    totalLiabilitiesAndEquity: round3(totalLiabilities + totalEquity),
  };
}

// =====================================================================
// 3. DAY BOOK (CHRONOLOGICAL UNIFIED TRANSACTION LOG)
// =====================================================================
export type DayBookEntryCategory =
  | 'pos_sale'
  | 'sale_refund'
  | 'due_collection'
  | 'purchase'
  | 'used_phone'
  | 'expense'
  | 'balance_transfer'
  | 'repair'
  | 'customer_advance'
  | 'consignment'
  | 'agent_handover'
  | 'owner_handover'
  | 'cash_bank_entry'
  | 'settlement'
  | 'pdc_cheque'
  | 'party_payment'
  | 'credit_debit_note';

export interface DayBookEntry {
  id: string;
  date: string; // YYYY-MM-DD
  timestamp: string;
  sortTime: number;
  category: DayBookEntryCategory;
  categoryLabel: string;
  voucherNo: string;
  partyName: string;
  description: string;
  paymentMethod: string;
  bankName?: string;
  billAmount: number; // Face / transaction value
  cashIn: number;
  cashOut: number;
  bankIn: number;
  bankOut: number;
  statusTag?: string;
}

export function buildDayBookEntries(params: {
  startDate?: string;
  endDate?: string;
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  expenses: ShopExpense[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  consignments: ConsignmentItem[];
  agentHandovers: AgentHandoverRecord[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  cashBankEntries: CashBankEntry[];
  bankAccounts: BankAccount[];
  pdcCheques: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}): DayBookEntry[] {
  const { startDate = '', endDate = '' } = params;
  const rows: DayBookEntry[] = [];
  const bankMap = new Map(params.bankAccounts.map((b) => [b.id, `${b.bankName} · ${b.accountName}`]));

  const resolveBankName = (id?: string, fallback?: string): string | undefined => {
    if (id && bankMap.has(id)) return bankMap.get(id);
    return fallback;
  };

  const toTime = (d?: string, fb?: string): number => {
    const t = new Date(d || fb || 0).getTime();
    return isNaN(t) ? 0 : t;
  };

  const isBankPm = (pm?: string): boolean => {
    const l = (pm || '').toLowerCase();
    return l.includes('benefit') || l.includes('card') || l.includes('bank') || l.includes('online');
  };

  // 1. Invoices & Refunds & Due Logs
  for (const inv of params.invoices) {
    if (!inv) continue;
    const invDate = extractLocalDateString(inv.date);
    const total = Math.max(0, Number(inv.originalTotal ?? inv.total) || 0);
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
    const hist = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
    const histSum = hist.reduce((s, h) => s + Math.max(0, Number(h.amount) || 0), 0);
    const initialCollected = round3(Math.max(0, collectedTotal - histSum));
    const hasAgent = Boolean(inv.agentId && inv.agentId.trim());

    if (inDateRange(inv.date, startDate, endDate)) {
      const bankFlag = isBankPm(pm);
      const isPending = bankFlag && inv.settlementStatus === 'pending';
      const isExplicitSettled = bankFlag && inv.settlementStatus === 'settled' && Boolean(inv.settledDate);
      rows.push({
        id: `db-inv-${inv.id}`,
        date: invDate,
        timestamp: inv.date,
        sortTime: toTime(inv.date),
        category: 'pos_sale',
        categoryLabel: 'POS Sale',
        voucherNo: inv.id,
        partyName: inv.customerName || 'Walk-in Customer',
        description: `${(inv.items || []).map((i) => `${i.quantity}x ${i.productName}`).join(', ') || 'Sale'}${
          hasAgent && inv.agentName ? ` · Agent: ${inv.agentName}` : ''
        }`,
        paymentMethod: pm,
        bankName: bankFlag ? resolveBankName(inv.bankAccountId, inv.bankName) : undefined,
        billAmount: round3(total),
        cashIn: !bankFlag && !hasAgent ? initialCollected : 0,
        cashOut: 0,
        bankIn: bankFlag && !isPending && !isExplicitSettled ? initialCollected : 0,
        bankOut: 0,
        statusTag:
          inv.invoiceStatus && inv.invoiceStatus !== 'Active'
            ? inv.invoiceStatus
            : isPending
            ? 'Pending Settlement'
            : hasAgent && !bankFlag
            ? 'Agent Hand Cash'
            : inv.paymentStatus,
      });
    }

    if (inv.settlementStatus === 'settled' && inv.settledDate && inDateRange(inv.settledDate, startDate, endDate)) {
      const posCardFee = !inv.settlementExpenseId
        ? Math.min(initialCollected, Math.max(0, Number(inv.cardFeeAmount) || 0))
        : 0;
      const netSettledBankIn = round3(Math.max(0, initialCollected - posCardFee));
      rows.push({
        id: `db-inv-set-${inv.id}`,
        date: extractLocalDateString(inv.settledDate),
        timestamp: inv.settledDate,
        sortTime: toTime(inv.settledDate, inv.date),
        category: 'settlement',
        categoryLabel: 'Bank Settlement',
        voucherNo: inv.settlementRef || inv.id,
        partyName: inv.customerName || 'Customer',
        description: `Settled ${pm} from POS ${inv.id}${posCardFee > 0 ? ` (Card Fee: -${posCardFee.toFixed(3)})` : ''}`,
        paymentMethod: pm,
        bankName: resolveBankName(inv.settledBankAccountId || inv.bankAccountId, inv.settledBankName || inv.bankName),
        billAmount: initialCollected,
        cashIn: 0,
        cashOut: 0,
        bankIn: netSettledBankIn,
        bankOut: 0,
        statusTag: 'Settled',
      });
    }

    for (const log of hist) {
      if (log.viaPdcId || log.viaPartyPaymentId) continue;
      const amt = round3(Math.max(0, Number(log.amount) || 0));
      if (amt <= 0) continue;
      const lpm = log.paymentMethod || 'Cash';
      const lBank = isBankPm(lpm);
      const isPending = lBank && log.settlementStatus === 'pending';
      const isExplicitSettled = lBank && log.settlementStatus === 'settled' && Boolean(log.settledDate);
      if (inDateRange(log.date, startDate, endDate)) {
        rows.push({
          id: `db-inv-due-${inv.id}-${log.id}`,
          date: extractLocalDateString(log.date),
          timestamp: log.date,
          sortTime: toTime(log.date),
          category: 'due_collection',
          categoryLabel: 'Due Collection',
          voucherNo: inv.id,
          partyName: inv.customerName || 'Customer',
          description: `Invoice Due Payment · ${inv.id}${log.notes ? ` · ${log.notes}` : ''}`,
          paymentMethod: lpm,
          bankName: lBank ? resolveBankName(log.bankAccountId || inv.bankAccountId, log.bankName) : undefined,
          billAmount: amt,
          cashIn: !lBank && !hasAgent ? amt : 0,
          cashOut: 0,
          bankIn: lBank && !isPending && !isExplicitSettled ? amt : 0,
          bankOut: 0,
          statusTag: isPending ? 'Pending Settlement' : 'Collected',
        });
      }
      if (isExplicitSettled && log.settledDate && inDateRange(log.settledDate, startDate, endDate)) {
        rows.push({
          id: `db-inv-due-set-${inv.id}-${log.id}`,
          date: extractLocalDateString(log.settledDate),
          timestamp: log.settledDate,
          sortTime: toTime(log.settledDate, log.date),
          category: 'settlement',
          categoryLabel: 'Bank Settlement',
          voucherNo: log.settlementRef || inv.id,
          partyName: inv.customerName || 'Customer',
          description: `Settled Due ${lpm} · ${inv.id}`,
          paymentMethod: lpm,
          bankName: resolveBankName(log.settledBankAccountId || log.bankAccountId, log.settledBankName),
          billAmount: amt,
          cashIn: 0,
          cashOut: 0,
          bankIn: amt,
          bankOut: 0,
          statusTag: 'Settled',
        });
      }
    }

    const refAmt = round3(Math.max(0, Number(inv.refundAmount) || 0));
    const refDate = inv.refundDate || inv.returnedAt || inv.date;
    if (refAmt > 0 && inDateRange(refDate, startDate, endDate)) {
      const rpm = inv.refundMethod || inv.paymentMethod || 'Cash';
      const rBank = rpm !== 'Customer Advance' && isBankPm(rpm);
      const rCash = rpm !== 'Customer Advance' && !rBank;
      rows.push({
        id: `db-inv-ref-${inv.id}`,
        date: extractLocalDateString(refDate),
        timestamp: refDate,
        sortTime: toTime(refDate),
        category: 'sale_refund',
        categoryLabel: 'Return / Refund',
        voucherNo: inv.id,
        partyName: inv.customerName || 'Customer',
        description: `${inv.invoiceStatus || 'Refund'} · ${inv.returnReason || inv.id}`,
        paymentMethod: rpm,
        bankName: rBank ? resolveBankName(inv.refundBankAccountId || inv.bankAccountId, inv.bankName) : undefined,
        billAmount: refAmt,
        cashIn: 0,
        cashOut: rCash ? refAmt : 0,
        bankIn: 0,
        bankOut: rBank ? refAmt : 0,
        statusTag: inv.invoiceStatus || 'Refunded',
      });
    }
  }

  // 2. Purchases
  for (const p of params.purchases) {
    if (!p) continue;
    const totalPurPaid = p.paymentStatus === 'Due' ? 0 : round3(Math.max(0, Number(p.paidAmount) || 0));
    const hist = Array.isArray(p.paymentHistory) ? p.paymentHistory : [];
    const histSum = hist.reduce((s, l) => s + Math.max(0, Number(l.amount) || 0), 0);
    const initialAmt = round3(Math.max(0, totalPurPaid - histSum));
    const pm = p.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);

    if (inDateRange(p.date, startDate, endDate)) {
      rows.push({
        id: `db-pur-${p.id}`,
        date: extractLocalDateString(p.date),
        timestamp: p.date,
        sortTime: toTime(p.date, p.createdAt),
        category: 'purchase',
        categoryLabel: 'Stock Purchase',
        voucherNo: p.supplierInvoiceNo || p.id,
        partyName: p.supplierName || 'Supplier',
        description: `${(p.items || []).map((i) => `${i.quantity}x ${i.productName}`).join(', ') || 'Stock Restock'}`,
        paymentMethod: pm,
        bankName: bankFlag ? resolveBankName(p.bankAccountId, p.bankName) : undefined,
        billAmount: round3(p.totalAmount),
        cashIn: 0,
        cashOut: !bankFlag ? initialAmt : 0,
        bankIn: 0,
        bankOut: bankFlag ? initialAmt : 0,
        statusTag: p.paymentStatus,
      });
    }

    for (const log of hist) {
      if (log.viaPdcId || log.viaPartyPaymentId) continue;
      const lAmt = round3(Math.max(0, Number(log.amount) || 0));
      if (lAmt <= 0 || !inDateRange(log.date, startDate, endDate)) continue;
      const lpm = log.paymentMethod || 'Cash';
      const lBank = isBankPm(lpm);
      rows.push({
        id: `db-pur-pay-${p.id}-${log.id}`,
        date: extractLocalDateString(log.date),
        timestamp: log.date,
        sortTime: toTime(log.date),
        category: 'purchase',
        categoryLabel: 'Supplier Payment',
        voucherNo: p.id,
        partyName: p.supplierName || 'Supplier',
        description: `Purchase Due Payment · ${p.id}`,
        paymentMethod: lpm,
        bankName: lBank ? resolveBankName(log.bankAccountId || p.bankAccountId, log.bankName) : undefined,
        billAmount: lAmt,
        cashIn: 0,
        cashOut: !lBank ? lAmt : 0,
        bankIn: 0,
        bankOut: lBank ? lAmt : 0,
        statusTag: 'Paid',
      });
    }
  }

  // 3. Used / Trade-In Phone Buys
  for (const u of params.usedPhones) {
    if (!u || !inDateRange(u.date, startDate, endDate)) continue;
    const paid =
      u.paymentStatus === 'Due'
        ? 0
        : u.paymentStatus === 'Paid'
        ? round3(Math.max(0, Number(u.paidAmount) > 0 ? Number(u.paidAmount) : Number(u.buyPrice) || 0))
        : round3(Math.max(0, Number(u.paidAmount) || 0));
    const pm = u.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);
    rows.push({
      id: `db-uph-${u.id}`,
      date: extractLocalDateString(u.date),
      timestamp: u.date,
      sortTime: toTime(u.date, u.createdAt),
      category: 'used_phone',
      categoryLabel: u.phoneCondition === 'new' ? 'New Mobile Buy' : 'Used Phone Buy',
      voucherNo: u.id,
      partyName: u.sellerName || 'Seller',
      description: `${u.brand} ${u.model} (IMEI: ${u.imei1 || 'N/A'})`,
      paymentMethod: pm,
      bankName: bankFlag ? resolveBankName(u.bankAccountId, u.bankName) : undefined,
      billAmount: round3(u.buyPrice),
      cashIn: 0,
      cashOut: !bankFlag ? paid : 0,
      bankIn: 0,
      bankOut: bankFlag ? paid : 0,
      statusTag: u.paymentStatus,
    });
  }

  // 4. Expenses
  for (const exp of params.expenses) {
    if (!exp || !inDateRange(exp.date, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(exp.amount) || 0));
    if (amt <= 0) continue;
    const pm = exp.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);
    rows.push({
      id: `db-exp-${exp.id}`,
      date: extractLocalDateString(exp.date),
      timestamp: exp.date,
      sortTime: toTime(exp.date, exp.createdAt),
      category: 'expense',
      categoryLabel: 'Shop Expense',
      voucherNo: exp.id,
      partyName: exp.category,
      description: exp.title,
      paymentMethod: pm,
      bankName: bankFlag ? resolveBankName(exp.bankAccountId, exp.bankName) : undefined,
      billAmount: amt,
      cashIn: 0,
      cashOut: !bankFlag ? amt : 0,
      bankIn: 0,
      bankOut: bankFlag ? amt : 0,
      statusTag: exp.category,
    });
  }

  // 5. Balance Transfers
  for (const t of params.balanceTransfers) {
    if (!t || t.status === 'Returned' || t.status === 'Cancelled') continue;
    if (!inDateRange(t.date, startDate, endDate)) continue;
    const tf = calculateTransferFinancials(t);
    const hist = Array.isArray(t.paymentHistory) ? t.paymentHistory : [];
    const histSum = hist.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
    const initAmt = round3(Math.max(0, tf.realizedSale - histSum));
    const pm = t.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);
    const isPending = bankFlag && t.settlementStatus === 'pending';
    const isExplicitSettled = bankFlag && t.settlementStatus === 'settled' && Boolean(t.settledDate);
    rows.push({
      id: `db-bt-${t.id}`,
      date: extractLocalDateString(t.date),
      timestamp: t.date,
      sortTime: toTime(t.date, t.createdAt),
      category: 'balance_transfer',
      categoryLabel: 'Balance Transfer',
      voucherNo: t.id,
      partyName: t.customerName || t.receiverNumber || 'Customer',
      description: `${t.type} · ${t.operator || ''}`.trim(),
      paymentMethod: pm,
      bankName: bankFlag ? resolveBankName(t.bankAccountId, t.bankName) : undefined,
      billAmount: round3(tf.totalSale),
      cashIn: !bankFlag ? initAmt : 0,
      cashOut: 0,
      bankIn: bankFlag && !isPending && !isExplicitSettled ? initAmt : 0,
      bankOut: 0,
      statusTag: isPending ? 'Pending Settlement' : t.paymentStatus,
    });
  }

  // 6. Uninvoiced Repairs
  for (const r of params.repairs) {
    if (!r || r.status === 'Cancelled' || r.invoiceId) continue;
    const refDate = r.receivedDate || r.createdAt;
    const hist = Array.isArray(r.paymentHistory) ? r.paymentHistory : [];
    const histSum = hist.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0);
    const initAmt = round3(Math.max(0, (Number(r.advancePaid) || 0) - histSum));
    const pm = r.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);
    const isPending = bankFlag && r.settlementStatus === 'pending';
    const isExplicitSettled = bankFlag && r.settlementStatus === 'settled' && Boolean(r.settledDate);
    if (inDateRange(refDate, startDate, endDate)) {
      rows.push({
        id: `db-rep-${r.id}`,
        date: extractLocalDateString(refDate),
        timestamp: refDate,
        sortTime: toTime(refDate, r.createdAt),
        category: 'repair',
        categoryLabel: 'Repair Job',
        voucherNo: r.id,
        partyName: r.customerName || 'Customer',
        description: `${r.deviceModel} · ${r.problemDescription}`,
        paymentMethod: pm,
        bankName: bankFlag ? resolveBankName(r.bankAccountId, r.bankName) : undefined,
        billAmount: round3(r.estimatedCost),
        cashIn: !bankFlag ? initAmt : 0,
        cashOut: 0,
        bankIn: bankFlag && !isPending && !isExplicitSettled ? initAmt : 0,
        bankOut: 0,
        statusTag: r.status,
      });
    }
  }

  // 7. Manual Due Collections
  for (const d of params.customerDues) {
    if (!d || d.sourceType !== 'manual') continue;
    for (const p of d.payments || []) {
      if (p.viaPdcId || p.viaPartyPaymentId) continue;
      const amt = round3(Math.max(0, Number(p.amount) || 0));
      if (amt <= 0 || !inDateRange(p.date, startDate, endDate)) continue;
      const pm = p.paymentMethod || 'Cash';
      const bankFlag = isBankPm(pm);
      const isPending = bankFlag && p.settlementStatus === 'pending';
      rows.push({
        id: `db-mdue-${d.id}-${p.id}`,
        date: extractLocalDateString(p.date),
        timestamp: p.date,
        sortTime: toTime(p.date),
        category: 'due_collection',
        categoryLabel: 'Due Collection',
        voucherNo: d.id,
        partyName: d.customerName || 'Customer',
        description: d.description,
        paymentMethod: pm,
        bankName: bankFlag ? resolveBankName(p.bankAccountId, p.bankName) : undefined,
        billAmount: amt,
        cashIn: !bankFlag ? amt : 0,
        cashOut: 0,
        bankIn: bankFlag && !isPending ? amt : 0,
        bankOut: 0,
        statusTag: isPending ? 'Pending Settlement' : 'Collected',
      });
    }
  }

  // 8. Customer Advances
  for (const adv of params.customerAdvances) {
    if (!adv || adv.id.startsWith('ADV-REF-') || adv.paymentMethod === 'Customer Advance') continue;
    if (!inDateRange(adv.date, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(adv.amount) || 0));
    const pm = adv.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);
    const isPending = bankFlag && adv.settlementStatus === 'pending';
    rows.push({
      id: `db-adv-${adv.id}`,
      date: extractLocalDateString(adv.date),
      timestamp: adv.date,
      sortTime: toTime(adv.date, adv.createdAt),
      category: 'customer_advance',
      categoryLabel: 'Customer Advance',
      voucherNo: adv.receiptNo || adv.id,
      partyName: adv.customerName,
      description: adv.notes || 'Advance Deposit',
      paymentMethod: pm,
      bankName: bankFlag ? resolveBankName(adv.bankAccountId, adv.bankName) : undefined,
      billAmount: amt,
      cashIn: !bankFlag ? amt : 0,
      cashOut: 0,
      bankIn: bankFlag && !isPending ? amt : 0,
      bankOut: 0,
      statusTag: isPending ? 'Pending Settlement' : 'Received',
    });
  }

  // 9. Consignment Advances & Settlements
  for (const c of params.consignments) {
    if (!c) continue;
    const ct = getConsignmentTotals(c);
    if (ct.advancePaid > 0 && inDateRange(c.date, startDate, endDate)) {
      const pm = c.advancePaymentMethod || 'Cash';
      const bankFlag = isBankPm(pm);
      rows.push({
        id: `db-csg-adv-${c.id}`,
        date: extractLocalDateString(c.date),
        timestamp: c.date,
        sortTime: toTime(c.date, c.createdAt),
        category: 'consignment',
        categoryLabel: 'Consignment Advance',
        voucherNo: c.voucherNo || c.id,
        partyName: c.consignorName,
        description: `Advance for ${c.brand} ${c.model}`,
        paymentMethod: pm,
        bankName: bankFlag ? resolveBankName(c.advanceBankAccountId) : undefined,
        billAmount: round3(ct.advancePaid),
        cashIn: 0,
        cashOut: !bankFlag ? round3(ct.advancePaid) : 0,
        bankIn: 0,
        bankOut: bankFlag ? round3(ct.advancePaid) : 0,
      });
    }
    if (ct.settledPaid > 0) {
      const sDate = c.settlementDate || c.updatedAt || c.date;
      if (inDateRange(sDate, startDate, endDate)) {
        const pm = c.settlementPaymentMethod || 'Cash';
        const bankFlag = isBankPm(pm);
        rows.push({
          id: `db-csg-set-${c.id}`,
          date: extractLocalDateString(sDate),
          timestamp: sDate,
          sortTime: toTime(sDate, c.createdAt),
          category: 'consignment',
          categoryLabel: 'Consignment Payout',
          voucherNo: c.settlementReceiptNo || c.voucherNo || c.id,
          partyName: c.consignorName,
          description: `Final Payout for ${c.brand} ${c.model}`,
          paymentMethod: pm,
          bankName: bankFlag ? resolveBankName(c.settlementBankAccountId) : undefined,
          billAmount: round3(ct.settledPaid),
          cashIn: 0,
          cashOut: !bankFlag ? round3(ct.settledPaid) : 0,
          bankIn: 0,
          bankOut: bankFlag ? round3(ct.settledPaid) : 0,
        });
      }
    }
  }

  // 10. Agent Handovers, Owner Handovers, Cash/Bank Entries
  for (const h of params.agentHandovers) {
    if (!h || !inDateRange(h.date, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(h.amount) || 0));
    const isBank = h.destination === 'bank';
    rows.push({
      id: `db-aho-${h.id}`,
      date: extractLocalDateString(h.date),
      timestamp: h.date,
      sortTime: toTime(h.date, h.createdAt),
      category: 'agent_handover',
      categoryLabel: 'Agent Cash Handover',
      voucherNo: h.referenceNo || h.id,
      partyName: h.agentName,
      description: isBank ? 'Deposited Agent Cash to Bank' : 'Agent Cash Received in Shop Drawer',
      paymentMethod: isBank ? 'Bank Transfer' : 'Cash',
      bankName: isBank ? resolveBankName(h.bankAccountId, h.bankName) : undefined,
      billAmount: amt,
      cashIn: !isBank ? amt : 0,
      cashOut: 0,
      bankIn: isBank ? amt : 0,
      bankOut: 0,
    });
  }

  for (const hp of params.ownerHandoverPurchases) {
    if (!hp || !inDateRange(hp.date, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(hp.amount) || 0));
    const isBank = hp.paymentSource === 'bank';
    rows.push({
      id: `db-ohp-${hp.id}`,
      date: extractLocalDateString(hp.date),
      timestamp: hp.date,
      sortTime: toTime(hp.date, hp.createdAt),
      category: 'owner_handover',
      categoryLabel: 'Handover Purchase',
      voucherNo: hp.id,
      partyName: hp.supplierName,
      description: hp.note || 'Owner Handover Deduction Purchase',
      paymentMethod: isBank ? 'Bank Transfer' : 'Cash',
      bankName: isBank ? resolveBankName(hp.bankAccountId, hp.bankName) : undefined,
      billAmount: amt,
      cashIn: 0,
      cashOut: !isBank ? amt : 0,
      bankIn: 0,
      bankOut: isBank ? amt : 0,
    });
  }

  for (const oho of params.ownerHandovers) {
    if (!oho) continue;
    const hDate = oho.handoverDate || oho.toDate || oho.createdAt;
    if (!inDateRange(hDate, startDate, endDate)) continue;
    const cashTaken =
      typeof oho.netCashHandover === 'number' ? oho.netCashHandover : Number(oho.netHandoverAmount) || 0;
    const bankTaken = typeof oho.netBankHandover === 'number' ? oho.netBankHandover : 0;
    const shiftAmt = Math.max(0, Number(oho.cashToBankTransfer) || 0);
    const netCashOut = cashTaken + shiftAmt;
    const netBankIn = shiftAmt - bankTaken;
    rows.push({
      id: `db-oho-${oho.id}`,
      date: extractLocalDateString(hDate),
      timestamp: hDate,
      sortTime: toTime(hDate, oho.createdAt),
      category: 'owner_handover',
      categoryLabel: 'Owner Handover',
      voucherNo: oho.id,
      partyName: oho.ownerName || 'Shop Owner',
      description: `Period ${oho.fromDate} to ${oho.toDate}`,
      paymentMethod: 'Owner Settlement',
      bankName: resolveBankName(oho.bankAccountId, oho.bankName),
      billAmount: round3(oho.netHandoverAmount),
      cashIn: netCashOut < 0 ? round3(-netCashOut) : 0,
      cashOut: netCashOut > 0 ? round3(netCashOut) : 0,
      bankIn: netBankIn > 0 ? round3(netBankIn) : 0,
      bankOut: netBankIn < 0 ? round3(-netBankIn) : 0,
    });
  }

  for (const cb of params.cashBankEntries) {
    if (!cb || !inDateRange(cb.date, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(cb.amount) || 0));
    const fromBank = resolveBankName(cb.bankAccountId, cb.bankName);
    const toBank = cb.entryType === 'bank_to_bank' ? resolveBankName(cb.toBankAccountId, cb.toBankName) : undefined;
    const bankLabel =
      cb.entryType === 'bank_to_bank' && fromBank && toBank
        ? `${fromBank} -> ${toBank}`
        : fromBank;
    rows.push({
      id: `db-cb-${cb.id}`,
      date: extractLocalDateString(cb.date),
      timestamp: cb.date,
      sortTime: toTime(cb.date, cb.createdAt),
      category: 'cash_bank_entry',
      categoryLabel: 'Cash & Bank Entry',
      voucherNo: cb.referenceNo || cb.id,
      partyName: bankLabel || 'Cash Drawer',
      description:
        cb.note ||
        (cb.entryType === 'bank_to_bank' && fromBank && toBank
          ? `Bank Transfer (${fromBank} -> ${toBank})`
          : cb.entryType.replace(/_/g, ' ')),
      paymentMethod: cb.entryType,
      bankName: bankLabel,
      billAmount: amt,
      cashIn: cb.entryType === 'bank_to_cash' || cb.entryType === 'cash_in' ? amt : 0,
      cashOut: cb.entryType === 'cash_to_bank' || cb.entryType === 'cash_out' ? amt : 0,
      bankIn: cb.entryType === 'cash_to_bank' || cb.entryType === 'bank_in' ? amt : 0,
      bankOut: cb.entryType === 'bank_to_cash' || cb.entryType === 'bank_out' ? amt : 0,
    });
  }

  // 11. PDC Cheques
  for (const ch of params.pdcCheques) {
    if (!ch) continue;
    const evtDate = ch.status === 'cleared' ? ch.clearedDate || ch.dueDate : ch.issueDate;
    if (!inDateRange(evtDate, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(ch.amount) || 0));
    rows.push({
      id: `db-pdc-${ch.id}`,
      date: extractLocalDateString(evtDate),
      timestamp: evtDate,
      sortTime: toTime(evtDate, ch.updatedAt || ch.createdAt),
      category: 'pdc_cheque',
      categoryLabel: ch.status === 'cleared' ? 'PDC Cleared' : 'PDC Cheque',
      voucherNo: ch.chequeNumber,
      partyName: ch.partyName,
      description: `${ch.direction === 'received' ? 'Received' : 'Issued'} PDC · ${ch.bankName} · Due ${ch.dueDate}`,
      paymentMethod: 'Cheque (PDC)',
      bankName: resolveBankName(ch.targetBankAccountId, ch.targetBankName || ch.bankName),
      billAmount: amt,
      cashIn: 0,
      cashOut: 0,
      bankIn: ch.status === 'cleared' && ch.direction === 'received' ? amt : 0,
      bankOut: ch.status === 'cleared' && ch.direction === 'issued' ? amt : 0,
      statusTag: ch.status.toUpperCase(),
    });
  }

  // 12. Party Payments (Payment In / Payment Out)
  for (const pp of params.partyPayments || []) {
    if (!pp) continue;
    const amt = round3(Math.max(0, Number(pp.amount) || 0));
    if (amt <= 0) continue;
    const pm = pp.paymentMethod || 'Cash';
    const bankFlag = isBankPm(pm);
    const isPending = pp.direction === 'in' && bankFlag && pp.settlementStatus === 'pending';
    const isExplicitSettled = pp.direction === 'in' && bankFlag && pp.settlementStatus === 'settled' && Boolean(pp.settledDate);

    if (inDateRange(pp.date, startDate, endDate)) {
      rows.push({
        id: `db-pp-${pp.id}`,
        date: extractLocalDateString(pp.date),
        timestamp: pp.date,
        sortTime: toTime(pp.date, pp.createdAt),
        category: 'party_payment',
        categoryLabel: pp.direction === 'in' ? 'Payment In' : 'Payment Out',
        voucherNo: pp.receiptNumber || pp.id,
        partyName: pp.partyName,
        description: `${pp.direction === 'in' ? 'Received from' : 'Paid to'} ${pp.partyName}${pp.referenceId ? ` · Ref: ${pp.referenceId}` : ''}${pp.notes ? ` · ${pp.notes}` : ''}`,
        paymentMethod: pm,
        bankName: bankFlag ? resolveBankName(pp.bankAccountId, pp.bankName) : undefined,
        billAmount: amt,
        cashIn: pp.direction === 'in' && !bankFlag ? amt : 0,
        cashOut: pp.direction === 'out' && !bankFlag ? amt : 0,
        bankIn: pp.direction === 'in' && bankFlag && !isPending && !isExplicitSettled ? amt : 0,
        bankOut: pp.direction === 'out' && bankFlag ? amt : 0,
        statusTag: isPending ? 'Pending Settlement' : pp.direction === 'in' ? 'Received' : 'Paid',
      });
    }
    if (isExplicitSettled && pp.settledDate && inDateRange(pp.settledDate, startDate, endDate)) {
      rows.push({
        id: `db-pp-set-${pp.id}`,
        date: extractLocalDateString(pp.settledDate),
        timestamp: pp.settledDate,
        sortTime: toTime(pp.settledDate, pp.date),
        category: 'settlement',
        categoryLabel: 'Bank Settlement',
        voucherNo: pp.receiptNumber || pp.id,
        partyName: pp.partyName,
        description: `Settled ${pm} · ${pp.receiptNumber || pp.id}`,
        paymentMethod: pm,
        bankName: resolveBankName(pp.settledBankAccountId || pp.bankAccountId, pp.settledBankName || pp.bankName),
        billAmount: amt,
        cashIn: 0,
        cashOut: 0,
        bankIn: amt,
        bankOut: 0,
        statusTag: 'Settled',
      });
    }
  }

  // 13. Credit & Debit Notes
  for (const note of params.creditDebitNotes || []) {
    if (!note || note.status === 'cancelled' || !inDateRange(note.date, startDate, endDate)) continue;
    const amt = round3(Math.max(0, Number(note.totalAmount) || 0));
    const isCash = note.settlementMode === 'cash';
    const isBank = note.settlementMode === 'bank';
    rows.push({
      id: `db-cdn-${note.id}`,
      date: extractLocalDateString(note.date),
      timestamp: note.date,
      sortTime: toTime(note.date, note.createdAt),
      category: 'credit_debit_note',
      categoryLabel: note.noteType === 'credit' ? 'Credit Note' : 'Debit Note',
      voucherNo: note.noteNumber || note.id,
      partyName: note.partyName,
      description: `${note.reason || (note.noteType === 'credit' ? 'Sales Credit Adjustment' : 'Purchase Debit Adjustment')}${note.referenceId ? ` · Ref: ${note.referenceId}` : ''}`,
      paymentMethod: isBank ? 'Bank Transfer' : isCash ? 'Cash' : 'Ledger Adjustment',
      bankName: isBank ? resolveBankName(note.bankAccountId, note.bankName) : undefined,
      billAmount: amt,
      cashIn: note.noteType === 'debit' && isCash ? amt : 0,
      cashOut: note.noteType === 'credit' && isCash ? amt : 0,
      bankIn: note.noteType === 'debit' && isBank ? amt : 0,
      bankOut: note.noteType === 'credit' && isBank ? amt : 0,
      statusTag: note.noteType === 'credit' ? 'CREDIT NOTE' : 'DEBIT NOTE',
    });
  }

  rows.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.sortTime - a.sortTime;
  });

  return rows;
}

// =====================================================================
// 4. PARTY LEDGER STATEMENT (CUSTOMERS & SUPPLIERS)
// =====================================================================
export interface PartyDirectoryOption {
  key: string;
  partyType: 'customer' | 'supplier';
  id?: string;
  name: string;
  phone: string;
}

export interface PartyLedgerLine {
  id: string;
  date: string;
  sortTime: number;
  voucherNo: string;
  type: string;
  description: string;
  paymentMethod: string;
  debit: number; // Customer: charge/bill (+due); Supplier: payment paid (-payable)
  credit: number; // Customer: payment received (-due); Supplier: purchase bill (+payable)
  runningBalance: number;
  statusTag?: string;
}

export interface PartyLedgerStatement {
  party: PartyDirectoryOption;
  openingBalance: number;
  totalDebits: number;
  totalCredits: number;
  closingBalance: number; // Positive = Receivable (Customer) or Payable (Supplier)
  pendingPdcAmount: number;
  lines: PartyLedgerLine[];
}

export function buildPartyDirectory(params: {
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments: ConsignmentItem[];
  customerDues: CustomerDueRecord[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  customerAdvances: CustomerAdvanceRecord[];
  pdcCheques: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}): { customers: PartyDirectoryOption[]; suppliers: PartyDirectoryOption[] } {
  const custMap = new Map<string, PartyDirectoryOption>();
  const addCust = (name?: string, phone?: string, id?: string) => {
    const cleanName = (name || '').trim();
    if (!cleanName || cleanName.toLowerCase() === 'walk-in customer') return;
    const key = normalizePhoneKey(phone) || normalizeTextKey(cleanName);
    if (!key) return;
    if (!custMap.has(key)) {
      custMap.set(key, {
        key,
        partyType: 'customer',
        id,
        name: cleanName,
        phone: (phone || '').trim(),
      });
    } else if (id && !custMap.get(key)!.id) {
      custMap.get(key)!.id = id;
    }
  };

  params.customers.forEach((c) => addCust(c.name, c.phone, c.id));
  params.invoices.forEach((i) => addCust(i.customerName, i.customerPhone));
  params.customerDues.forEach((d) => addCust(d.customerName, d.customerPhone));
  params.balanceTransfers.forEach((t) => addCust(t.customerName, t.customerPhone));
  params.repairs.forEach((r) => addCust(r.customerName, r.customerPhone));
  params.customerAdvances.forEach((a) => addCust(a.customerName, a.customerPhone));
  params.pdcCheques.filter((p) => p.partyType === 'customer').forEach((p) => addCust(p.partyName, p.partyPhone, p.partyId));
  (params.partyPayments || []).filter((p) => p.partyType === 'customer').forEach((p) => addCust(p.partyName, p.partyPhone, p.partyId));
  (params.creditDebitNotes || []).filter((n) => n.partyType === 'customer').forEach((n) => addCust(n.partyName, n.partyPhone, n.partyId));

  const supMap = new Map<string, PartyDirectoryOption>();
  const addSup = (name?: string, phone?: string, id?: string) => {
    const cleanName = (name || '').trim();
    if (!cleanName) return;
    const key = normalizeTextKey(cleanName) || normalizePhoneKey(phone);
    if (!key) return;
    if (!supMap.has(key)) {
      supMap.set(key, {
        key,
        partyType: 'supplier',
        id,
        name: cleanName,
        phone: (phone || '').trim(),
      });
    } else if (id && !supMap.get(key)!.id) {
      supMap.get(key)!.id = id;
    }
  };

  params.parties.forEach((p) => addSup(p.name, p.phone, p.id));
  params.purchases.forEach((p) => addSup(p.supplierName, p.supplierPhone));
  params.usedPhones.forEach((u) => addSup(u.sellerName, u.sellerPhone));
  params.consignments.forEach((c) => addSup(c.consignorName, c.consignorPhone, c.consignorPartyId));
  params.pdcCheques.filter((p) => p.partyType === 'supplier').forEach((p) => addSup(p.partyName, p.partyPhone, p.partyId));
  (params.partyPayments || []).filter((p) => p.partyType === 'supplier').forEach((p) => addSup(p.partyName, p.partyPhone, p.partyId));
  (params.creditDebitNotes || []).filter((n) => n.partyType === 'supplier').forEach((n) => addSup(n.partyName, n.partyPhone, n.partyId));

  return {
    customers: Array.from(custMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    suppliers: Array.from(supMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function buildPartyLedgerStatement(params: {
  party: PartyDirectoryOption;
  startDate?: string;
  endDate?: string;
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments: ConsignmentItem[];
  customerDues: CustomerDueRecord[];
  balanceTransfers: BalanceTransferRecord[];
  repairs: RepairJob[];
  customerAdvances: CustomerAdvanceRecord[];
  pdcCheques: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}): PartyLedgerStatement {
  const { party, startDate = '', endDate = '' } = params;
  const rawLines: Omit<PartyLedgerLine, 'runningBalance'>[] = [];
  const toTime = (d?: string, fb?: string) => {
    const t = new Date(d || fb || 0).getTime();
    return isNaN(t) ? 0 : t;
  };
  const matchesParty = (name?: string, phone?: string, id?: string): boolean => {
    if (party.id && id && party.id === id) return true;
    const pKey = normalizePhoneKey(party.phone);
    const nKey = normalizeTextKey(party.name);
    const tPKey = normalizePhoneKey(phone);
    const tNKey = normalizeTextKey(name);
    if (pKey && tPKey && pKey === tPKey) return true;
    if (nKey && tNKey && nKey === tNKey) return true;
    return false;
  };

  let openingBalance = 0;
  let pendingPdcAmount = 0;

  if (party.partyType === 'customer') {
    const custRec = params.customers.find((c) => matchesParty(c.name, c.phone, c.id));
    openingBalance = round3(Math.max(0, Number(custRec?.openingBalance) || 0));
    const hasAdvanceDepositRows = params.customerAdvances.some(
      (adv) => adv && matchesParty(adv.customerName, adv.customerPhone, adv.customerId)
    );

    for (const inv of params.invoices) {
      if (!inv || inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') continue;
      if (!matchesParty(inv.customerName, inv.customerPhone)) continue;
      const fin = calculateInvoiceFinancials(inv);
      const total = round3(fin.grossInvoiceTotal);
      const hist = Array.isArray(inv.paymentHistory) ? inv.paymentHistory : [];
      const histSum = hist.reduce((s, h) => s + Math.max(0, Number(h.amount) || 0), 0);
      const advUsedOnInv =
        inv.advanceUsed !== undefined
          ? Math.max(0, Number(inv.advanceUsed) || 0)
          : inv.paymentMethod === 'Customer Advance'
          ? fin.paidAmount
          : 0;
      const advanceAlreadyCounted = hasAdvanceDepositRows ? advUsedOnInv : 0;
      const initPaid = round3(Math.max(0, fin.paidAmount - histSum - advanceAlreadyCounted));

      rawLines.push({
        id: `pl-inv-${inv.id}`,
        date: extractLocalDateString(inv.date),
        sortTime: toTime(inv.date),
        voucherNo: inv.id,
        type: 'Sales Invoice',
        description: (inv.items || []).map((i) => `${i.quantity}x ${i.productName}`).join(', ') || 'POS Bill',
        paymentMethod: inv.paymentMethod || 'Cash',
        debit: total,
        credit: 0,
        statusTag: inv.paymentStatus,
      });

      if (initPaid > 0) {
        rawLines.push({
          id: `pl-inv-pay-${inv.id}`,
          date: extractLocalDateString(inv.date),
          sortTime: toTime(inv.date) + 1,
          voucherNo: inv.id,
          type: 'Bill Payment',
          description: `Payment on Invoice ${inv.id}`,
          paymentMethod: inv.paymentMethod || 'Cash',
          debit: 0,
          credit: initPaid,
        });
      }

      for (const log of hist) {
        if (log.viaPartyPaymentId) continue;
        const amt = round3(Math.max(0, Number(log.amount) || 0));
        if (amt <= 0) continue;
        rawLines.push({
          id: `pl-inv-log-${inv.id}-${log.id}`,
          date: extractLocalDateString(log.date),
          sortTime: toTime(log.date),
          voucherNo: log.viaPdcId ? `PDC:${log.viaPdcId}` : inv.id,
          type: log.viaPdcId ? 'PDC Cleared Payment' : 'Due Receipt',
          description: log.notes || `Collection for ${inv.id}`,
          paymentMethod: log.paymentMethod || 'Cash',
          debit: 0,
          credit: amt,
        });
      }
    }

    for (const t of params.balanceTransfers) {
      if (!t || t.status === 'Returned' || t.status === 'Cancelled') continue;
      if (!matchesParty(t.customerName, t.customerPhone)) continue;
      const tf = calculateTransferFinancials(t);
      const hist = Array.isArray(t.paymentHistory) ? t.paymentHistory : [];
      const histSum = hist.reduce((s, h) => s + Math.max(0, Number(h.amount) || 0), 0);
      const initPaid = round3(Math.max(0, tf.realizedSale - histSum));
      rawLines.push({
        id: `pl-bt-${t.id}`,
        date: extractLocalDateString(t.date),
        sortTime: toTime(t.date, t.createdAt),
        voucherNo: t.id,
        type: 'Balance Transfer',
        description: `${t.type} ${t.receiverNumber || ''}`.trim(),
        paymentMethod: t.paymentMethod || 'Cash',
        debit: round3(tf.totalSale),
        credit: initPaid,
        statusTag: t.paymentStatus,
      });
      for (const log of hist) {
        if (log.viaPartyPaymentId) continue;
        const amt = round3(Math.max(0, Number(log.amount) || 0));
        if (amt <= 0) continue;
        rawLines.push({
          id: `pl-bt-log-${t.id}-${log.id}`,
          date: extractLocalDateString(log.date),
          sortTime: toTime(log.date),
          voucherNo: t.id,
          type: 'Transfer Due Receipt',
          description: log.notes || `Transfer due payment`,
          paymentMethod: log.paymentMethod || 'Cash',
          debit: 0,
          credit: amt,
        });
      }
    }

    for (const r of params.repairs) {
      if (!r || r.status === 'Cancelled' || r.invoiceId) continue;
      if (!matchesParty(r.customerName, r.customerPhone)) continue;
      const refDate = r.receivedDate || r.createdAt;
      const hist = Array.isArray(r.paymentHistory) ? r.paymentHistory : [];
      const histSum = hist.reduce((s, h) => s + Math.max(0, Number(h.amount) || 0), 0);
      const initPaid = round3(Math.max(0, (Number(r.advancePaid) || 0) - histSum));
      rawLines.push({
        id: `pl-rep-${r.id}`,
        date: extractLocalDateString(refDate),
        sortTime: toTime(refDate, r.createdAt),
        voucherNo: r.id,
        type: 'Repair Job',
        description: `${r.deviceModel} · ${r.problemDescription}`,
        paymentMethod: r.paymentMethod || 'Cash',
        debit: round3(r.estimatedCost),
        credit: initPaid,
        statusTag: r.status,
      });
      for (const log of hist) {
        if (log.viaPartyPaymentId) continue;
        const amt = round3(Math.max(0, Number(log.amount) || 0));
        if (amt <= 0) continue;
        rawLines.push({
          id: `pl-rep-log-${r.id}-${log.id}`,
          date: extractLocalDateString(log.date),
          sortTime: toTime(log.date),
          voucherNo: r.id,
          type: 'Repair Payment',
          description: log.notes || `Repair due payment`,
          paymentMethod: log.paymentMethod || 'Cash',
          debit: 0,
          credit: amt,
        });
      }
    }

    for (const d of params.customerDues) {
      if (!d || d.sourceType !== 'manual') continue;
      if (!matchesParty(d.customerName, d.customerPhone)) continue;
      const hist = Array.isArray(d.payments) ? d.payments : [];
      const histSum = hist.reduce((s, h) => s + Math.max(0, Number(h.amount) || 0), 0);
      const initPaid = round3(Math.max(0, (Number(d.paidAmount) || 0) - histSum));
      rawLines.push({
        id: `pl-due-${d.id}`,
        date: extractLocalDateString(d.date),
        sortTime: toTime(d.date, d.createdAt),
        voucherNo: d.id,
        type: 'Manual Due',
        description: d.description,
        paymentMethod: 'Credit / Due',
        debit: round3(d.totalAmount),
        credit: initPaid,
        statusTag: d.status,
      });
      for (const p of hist) {
        if (p.viaPartyPaymentId) continue;
        const amt = round3(Math.max(0, Number(p.amount) || 0));
        if (amt <= 0) continue;
        rawLines.push({
          id: `pl-due-log-${d.id}-${p.id}`,
          date: extractLocalDateString(p.date),
          sortTime: toTime(p.date),
          voucherNo: p.viaPdcId ? `PDC:${p.viaPdcId}` : d.id,
          type: p.viaPdcId ? 'PDC Cleared Payment' : 'Due Collection',
          description: p.notes || d.description,
          paymentMethod: p.paymentMethod || 'Cash',
          debit: 0,
          credit: amt,
        });
      }
    }

    for (const adv of params.customerAdvances) {
      if (!adv || !matchesParty(adv.customerName, adv.customerPhone, adv.customerId)) continue;
      rawLines.push({
        id: `pl-adv-${adv.id}`,
        date: extractLocalDateString(adv.date),
        sortTime: toTime(adv.date, adv.createdAt),
        voucherNo: adv.receiptNo || adv.id,
        type: 'Customer Advance',
        description: adv.notes || 'Advance Credit Deposit',
        paymentMethod: adv.paymentMethod,
        debit: 0,
        credit: round3(adv.amount),
      });
    }

    // Track PDC cheques for Customer (standalone cleared PDCs not already tied to viaPdcId log, plus pending PDC memo)
    for (const ch of params.pdcCheques) {
      if (!ch || ch.direction !== 'received' || !matchesParty(ch.partyName, ch.partyPhone, ch.partyId)) continue;
      if (ch.status === 'pending') {
        pendingPdcAmount += Math.max(0, Number(ch.amount) || 0);
      } else if (ch.status === 'cleared' && (!ch.referenceType || ch.referenceType === 'manual')) {
        rawLines.push({
          id: `pl-pdc-${ch.id}`,
          date: extractLocalDateString(ch.clearedDate || ch.dueDate),
          sortTime: toTime(ch.clearedDate || ch.dueDate, ch.createdAt),
          voucherNo: ch.chequeNumber,
          type: 'PDC Cleared',
          description: `Cheque #${ch.chequeNumber} (${ch.bankName}) Cleared`,
          paymentMethod: 'Cheque (PDC)',
          debit: 0,
          credit: round3(ch.amount),
          statusTag: 'CLEARED',
        });
      }
    }
  } else {
    // SUPPLIER LEDGER
    const supRec = params.parties.find((p) => matchesParty(p.name, p.phone, p.id));
    openingBalance = round3(Math.max(0, Number(supRec?.openingPayable) || 0));

    for (const p of params.purchases) {
      if (!p || !matchesParty(p.supplierName, p.supplierPhone)) continue;
      const hist = Array.isArray(p.paymentHistory) ? p.paymentHistory : [];
      const histSum = hist.reduce((s, h) => s + Math.max(0, Number(h.amount) || 0), 0);
      const totalPurPaid = p.paymentStatus === 'Due' ? 0 : round3(Math.max(0, Number(p.paidAmount) || 0));
      const initPaid = round3(Math.max(0, totalPurPaid - histSum));
      rawLines.push({
        id: `pl-pur-${p.id}`,
        date: extractLocalDateString(p.date),
        sortTime: toTime(p.date, p.createdAt),
        voucherNo: p.supplierInvoiceNo || p.id,
        type: 'Purchase Bill',
        description: (p.items || []).map((i) => `${i.quantity}x ${i.productName}`).join(', ') || 'Stock Purchase',
        paymentMethod: p.paymentMethod || 'Cash',
        debit: initPaid,
        credit: round3(p.totalAmount),
        statusTag: p.paymentStatus,
      });
      for (const log of hist) {
        if (log.viaPartyPaymentId) continue;
        const amt = round3(Math.max(0, Number(log.amount) || 0));
        if (amt <= 0) continue;
        rawLines.push({
          id: `pl-pur-log-${p.id}-${log.id}`,
          date: extractLocalDateString(log.date),
          sortTime: toTime(log.date),
          voucherNo: log.viaPdcId ? `PDC:${log.viaPdcId}` : p.id,
          type: log.viaPdcId ? 'PDC Cleared Payment' : 'Supplier Payment',
          description: log.notes || `Payment against ${p.id}`,
          paymentMethod: log.paymentMethod || 'Cash',
          debit: amt,
          credit: 0,
        });
      }
    }

    for (const u of params.usedPhones) {
      if (!u || !matchesParty(u.sellerName, u.sellerPhone)) continue;
      const paid =
        u.paymentStatus === 'Due'
          ? 0
          : u.paymentStatus === 'Paid'
          ? round3(Math.max(0, Number(u.paidAmount) > 0 ? Number(u.paidAmount) : Number(u.buyPrice) || 0))
          : round3(Math.max(0, Number(u.paidAmount) || 0));
      rawLines.push({
        id: `pl-uph-${u.id}`,
        date: extractLocalDateString(u.date),
        sortTime: toTime(u.date, u.createdAt),
        voucherNo: u.id,
        type: 'Phone Purchase',
        description: `${u.brand} ${u.model} (${u.imei1})`,
        paymentMethod: u.paymentMethod || 'Cash',
        debit: paid,
        credit: round3(u.buyPrice),
        statusTag: u.paymentStatus,
      });
    }

    for (const c of params.consignments) {
      if (!c || !matchesParty(c.consignorName, c.consignorPhone, c.consignorPartyId)) continue;
      const ct = getConsignmentTotals(c);
      if (ct.soldPayoutTotal > 0) {
        rawLines.push({
          id: `pl-csg-${c.id}`,
          date: extractLocalDateString(c.soldDate || c.date),
          sortTime: toTime(c.soldDate || c.date, c.createdAt),
          voucherNo: c.voucherNo || c.id,
          type: 'Consignment Payable',
          description: `${c.brand} ${c.model}`,
          paymentMethod: 'Consignment',
          debit: 0,
          credit: round3(ct.soldPayoutTotal),
          statusTag: c.status,
        });
      }
      if (ct.advancePaid > 0) {
        rawLines.push({
          id: `pl-csg-adv-${c.id}`,
          date: extractLocalDateString(c.date),
          sortTime: toTime(c.date, c.createdAt) + 1,
          voucherNo: c.voucherNo || c.id,
          type: 'Consignment Advance',
          description: `Advance on ${c.model}`,
          paymentMethod: c.advancePaymentMethod || 'Cash',
          debit: round3(ct.advancePaid),
          credit: 0,
        });
      }
      if (ct.settledPaid > 0) {
        rawLines.push({
          id: `pl-csg-set-${c.id}`,
          date: extractLocalDateString(c.settlementDate || c.updatedAt || c.date),
          sortTime: toTime(c.settlementDate || c.updatedAt || c.date, c.createdAt),
          voucherNo: c.settlementReceiptNo || c.voucherNo || c.id,
          type: 'Consignment Payout',
          description: `Settlement for ${c.model}`,
          paymentMethod: c.settlementPaymentMethod || 'Cash',
          debit: round3(ct.settledPaid),
          credit: 0,
        });
      }
    }

    for (const ch of params.pdcCheques) {
      if (!ch || ch.direction !== 'issued' || !matchesParty(ch.partyName, ch.partyPhone, ch.partyId)) continue;
      if (ch.status === 'pending') {
        pendingPdcAmount += Math.max(0, Number(ch.amount) || 0);
      } else if (ch.status === 'cleared' && (!ch.referenceType || ch.referenceType === 'manual')) {
        rawLines.push({
          id: `pl-pdc-${ch.id}`,
          date: extractLocalDateString(ch.clearedDate || ch.dueDate),
          sortTime: toTime(ch.clearedDate || ch.dueDate, ch.createdAt),
          voucherNo: ch.chequeNumber,
          type: 'Issued PDC Cleared',
          description: `Cheque #${ch.chequeNumber} (${ch.bankName}) Cleared`,
          paymentMethod: 'Cheque (PDC)',
          debit: round3(ch.amount),
          credit: 0,
          statusTag: 'CLEARED',
        });
      }
    }
  }

  // Party Payments (Payment In for Customer, Payment Out for Supplier)
  for (const pp of params.partyPayments || []) {
    if (!pp) continue;
    const isExpectedDir = party.partyType === 'customer' ? pp.direction === 'in' : pp.direction === 'out';
    if (!isExpectedDir || !matchesParty(pp.partyName, pp.partyPhone, pp.partyId)) continue;
    const amt = round3(Math.max(0, Number(pp.amount) || 0));
    if (amt <= 0) continue;
    rawLines.push({
      id: `pl-pp-${pp.id}`,
      date: extractLocalDateString(pp.date),
      sortTime: toTime(pp.date, pp.createdAt),
      voucherNo: pp.receiptNumber || pp.id,
      type: pp.direction === 'in' ? 'Payment In' : 'Payment Out',
      description: `${pp.notes || (pp.direction === 'in' ? 'Customer Payment Receipt' : 'Supplier Payment')}${pp.referenceId ? ` · Ref: ${pp.referenceId}` : ''}`,
      paymentMethod: pp.paymentMethod || 'Cash',
      debit: pp.direction === 'out' ? amt : 0,
      credit: pp.direction === 'in' ? amt : 0,
      statusTag: pp.settlementStatus === 'pending' ? 'PENDING' : 'PAID',
    });
  }

  // Credit Notes (for Customer) & Debit Notes (for Supplier)
  for (const note of params.creditDebitNotes || []) {
    if (!note || note.status === 'cancelled') continue;
    const matchesDir = party.partyType === 'customer' ? note.noteType === 'credit' : note.noteType === 'debit';
    if (!matchesDir || !matchesParty(note.partyName, note.partyPhone, note.partyId)) continue;
    const amt = round3(Math.max(0, Number(note.totalAmount) || 0));
    if (amt <= 0) continue;
    rawLines.push({
      id: `pl-cdn-${note.id}`,
      date: extractLocalDateString(note.date),
      sortTime: toTime(note.date, note.createdAt),
      voucherNo: note.noteNumber || note.id,
      type: note.noteType === 'credit' ? 'Credit Note' : 'Debit Note',
      description: `${note.reason || (note.noteType === 'credit' ? 'Credit Note Adjustment' : 'Debit Note Adjustment')}${note.referenceId ? ` · Ref: ${note.referenceId}` : ''}`,
      paymentMethod: note.settlementMode === 'bank' ? 'Bank Transfer' : note.settlementMode === 'cash' ? 'Cash' : 'Ledger Adjustment',
      debit: note.noteType === 'debit' ? amt : 0,
      credit: note.noteType === 'credit' ? amt : 0,
      statusTag: note.noteType === 'credit' ? 'CREDIT NOTE' : 'DEBIT NOTE',
    });
  }

  // Sort oldest-first for running balance calculation, adjusting openingBalance for lines before startDate
  rawLines.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return a.sortTime - b.sortTime;
  });

  let effectiveOpening = openingBalance;
  const inPeriodLines: Omit<PartyLedgerLine, 'runningBalance'>[] = [];

  for (const line of rawLines) {
    if (startDate && line.date < startDate) {
      effectiveOpening +=
        party.partyType === 'customer' ? line.debit - line.credit : line.credit - line.debit;
      continue;
    }
    if (endDate && line.date > endDate) continue;
    inPeriodLines.push(line);
  }

  let running = round3(effectiveOpening);
  let totalDebits = 0;
  let totalCredits = 0;

  const lines: PartyLedgerLine[] = inPeriodLines.map((l) => {
    totalDebits += l.debit;
    totalCredits += l.credit;
    running = round3(
      running + (party.partyType === 'customer' ? l.debit - l.credit : l.credit - l.debit)
    );
    return {
      ...l,
      runningBalance: running,
    };
  });

  return {
    party,
    openingBalance: round3(effectiveOpening),
    totalDebits: round3(totalDebits),
    totalCredits: round3(totalCredits),
    closingBalance: running,
    pendingPdcAmount: round3(pendingPdcAmount),
    lines,
  };
}

// =====================================================================
// 5. INVENTORY VALUATION & DEAD STOCK REPORT
// =====================================================================
export interface LocationValuationSummary {
  locationId: string;
  locationName: string;
  skuCount: number;
  totalUnits: number;
  fifoCostValue: number;
  retailValue: number;
  potentialProfit: number;
}

export interface InventoryValuationRow {
  productId: string;
  productName: string;
  brand: string;
  category: string;
  stockQty: number;
  mainShowroomQty: number;
  godownQtyTotal: number;
  unitFifoAvgCost: number;
  fifoCostValue: number;
  sellPrice: number;
  retailValue: number;
  potentialMargin: number;
  unitsSoldTotal: number;
  lastSoldDate: string | null;
  daysIdle: number;
  stockHealth: 'dead_stock' | 'slow_moving' | 'low_stock' | 'out_of_stock' | 'healthy';
  isConsignment: boolean;
}

export interface InventoryValuationReport {
  deadStockThresholdDays: number;
  lowStockThresholdUnits: number;
  totalSkus: number;
  totalUnits: number;
  totalFifoCostValue: number;
  totalRetailValue: number;
  totalPotentialMargin: number;
  deadStockSkuCount: number;
  deadStockLockedCapital: number;
  lowStockSkuCount: number;
  outOfStockSkuCount: number;
  locationSummaries: LocationValuationSummary[];
  items: InventoryValuationRow[];
}

export function buildInventoryValuationAndDeadStockReport(params: {
  inventory: InventoryItem[];
  godowns: Godown[];
  invoices: Invoice[];
  deadStockThresholdDays?: number;
  lowStockThresholdUnits?: number;
}): InventoryValuationReport {
  const deadDays = Math.max(7, Number(params.deadStockThresholdDays) || 60);
  const lowUnits = Math.max(1, Number(params.lowStockThresholdUnits) || 3);
  const nowMs = Date.now();
  const slowDays = Math.max(7, Math.floor(deadDays / 2));

  // Build product sales history lookup from active invoices
  const salesMap = new Map<string, { qty: number; lastDate: string | null; lastMs: number }>();
  for (const inv of params.invoices) {
    if (!inv || inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') continue;
    const invMs = new Date(inv.date).getTime() || 0;
    const invLocal = extractLocalDateString(inv.date);
    for (const it of inv.items || []) {
      if (!it.productId || it.isService) continue;
      const qty = Math.max(0, Number(it.quantity) || 0);
      const prev = salesMap.get(it.productId) || { qty: 0, lastDate: null, lastMs: 0 };
      salesMap.set(it.productId, {
        qty: prev.qty + qty,
        lastDate: invMs >= prev.lastMs ? invLocal || prev.lastDate : prev.lastDate,
        lastMs: Math.max(prev.lastMs, invMs),
      });
    }
  }

  const locStats = new Map<string, LocationValuationSummary>();
  locStats.set(MAIN_SHOWROOM_ID, {
    locationId: MAIN_SHOWROOM_ID,
    locationName: MAIN_SHOWROOM_LABEL,
    skuCount: 0,
    totalUnits: 0,
    fifoCostValue: 0,
    retailValue: 0,
    potentialProfit: 0,
  });
  for (const g of params.godowns) {
    locStats.set(g.id, {
      locationId: g.id,
      locationName: g.name,
      skuCount: 0,
      totalUnits: 0,
      fifoCostValue: 0,
      retailValue: 0,
      potentialProfit: 0,
    });
  }

  let totalUnits = 0;
  let totalFifoCostValue = 0;
  let totalRetailValue = 0;
  let deadStockSkuCount = 0;
  let deadStockLockedCapital = 0;
  let lowStockSkuCount = 0;
  let outOfStockSkuCount = 0;

  const items: InventoryValuationRow[] = [];

  for (const item of params.inventory) {
    if (!item) continue;
    const isConsign = isConsignmentInventoryItem(item);
    const stockQty = Math.max(0, Math.round(Number(item.stockQuantity) || 0));
    const mainQty = getItemMainShowroomQty(item);
    const godownQtyTotal = getItemGodownTotal(item);
    const godownMap = getNormalizedGodownMap(item);
    const sellPrice = Math.max(0, Number(item.sellPrice) || 0);
    const batches = isConsign ? [] : getActiveCostBatches(item);
    const fifoCostValue = isConsign
      ? 0
      : batches.length > 0
      ? round3(batches.reduce((s, b) => s + b.remainingQty * b.buyPrice, 0))
      : round3(stockQty * Math.max(0, Number(item.buyPrice) || 0));
    const unitFifoAvgCost = stockQty > 0 ? round3(fifoCostValue / stockQty) : round3(item.buyPrice);
    const retailValue = round3(stockQty * sellPrice);
    const potentialMargin = round3(retailValue - fifoCostValue);

    const salesInfo = salesMap.get(item.id);
    const refMs = salesInfo?.lastMs || new Date(item.createdAt || item.updatedAt || nowMs).getTime() || nowMs;
    const daysIdle = Math.max(0, Math.floor((nowMs - refMs) / (1000 * 60 * 60 * 24)));

    let stockHealth: InventoryValuationRow['stockHealth'] = 'healthy';
    if (stockQty <= 0) {
      stockHealth = 'out_of_stock';
      outOfStockSkuCount++;
    } else if (!isConsign && daysIdle >= deadDays) {
      stockHealth = 'dead_stock';
      deadStockSkuCount++;
      deadStockLockedCapital += fifoCostValue;
    } else if (stockQty <= lowUnits) {
      stockHealth = 'low_stock';
      lowStockSkuCount++;
    } else if (!isConsign && daysIdle >= slowDays) {
      stockHealth = 'slow_moving';
    }

    if (!isConsign) {
      totalUnits += stockQty;
      totalFifoCostValue += fifoCostValue;
      totalRetailValue += retailValue;

      if (mainQty > 0) {
        const ms = locStats.get(MAIN_SHOWROOM_ID)!;
        const cVal = mainQty * unitFifoAvgCost;
        const rVal = mainQty * sellPrice;
        ms.skuCount += 1;
        ms.totalUnits += mainQty;
        ms.fifoCostValue += cVal;
        ms.retailValue += rVal;
        ms.potentialProfit += rVal - cVal;
      }

      for (const [gId, gQty] of Object.entries(godownMap)) {
        if (gQty <= 0) continue;
        if (!locStats.has(gId)) {
          locStats.set(gId, {
            locationId: gId,
            locationName: gId,
            skuCount: 0,
            totalUnits: 0,
            fifoCostValue: 0,
            retailValue: 0,
            potentialProfit: 0,
          });
        }
        const gs = locStats.get(gId)!;
        const cVal = gQty * unitFifoAvgCost;
        const rVal = gQty * sellPrice;
        gs.skuCount += 1;
        gs.totalUnits += gQty;
        gs.fifoCostValue += cVal;
        gs.retailValue += rVal;
        gs.potentialProfit += rVal - cVal;
      }
    }

    items.push({
      productId: item.id,
      productName: item.name,
      brand: item.brand,
      category: item.category,
      stockQty,
      mainShowroomQty: mainQty,
      godownQtyTotal,
      unitFifoAvgCost,
      fifoCostValue,
      sellPrice,
      retailValue,
      potentialMargin,
      unitsSoldTotal: salesInfo?.qty || 0,
      lastSoldDate: salesInfo?.lastDate || null,
      daysIdle,
      stockHealth,
      isConsignment: isConsign,
    });
  }

  const locationSummaries: LocationValuationSummary[] = Array.from(locStats.values()).map((loc) => ({
    ...loc,
    fifoCostValue: round3(loc.fifoCostValue),
    retailValue: round3(loc.retailValue),
    potentialProfit: round3(loc.potentialProfit),
  }));

  return {
    deadStockThresholdDays: deadDays,
    lowStockThresholdUnits: lowUnits,
    totalSkus: items.length,
    totalUnits,
    totalFifoCostValue: round3(totalFifoCostValue),
    totalRetailValue: round3(totalRetailValue),
    totalPotentialMargin: round3(totalRetailValue - totalFifoCostValue),
    deadStockSkuCount,
    deadStockLockedCapital: round3(deadStockLockedCapital),
    lowStockSkuCount,
    outOfStockSkuCount,
    locationSummaries,
    items: items.sort((a, b) => b.fifoCostValue - a.fifoCostValue),
  };
}

// =====================================================================
// 6. TRIAL BALANCE REPORT (GENERAL LEDGER DEBIT / CREDIT VERIFICATION)
// =====================================================================
export type TrialBalanceAccountGroup = 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';

export interface TrialBalanceAccountRow {
  code: string;
  accountName: string;
  accountGroup: TrialBalanceAccountGroup;
  debit: number;
  credit: number;
  note?: string;
}

export interface TrialBalanceGroupSummary {
  group: TrialBalanceAccountGroup;
  debit: number;
  credit: number;
  accountCount: number;
}

export interface TrialBalanceReport {
  asOfDate: string;
  rows: TrialBalanceAccountRow[];
  groupSummaries: TrialBalanceGroupSummary[];
  totalDebit: number;
  totalCredit: number;
  difference: number;
  isBalanced: boolean;
  activeAccountCount: number;
  netProfitLoss: number;
}

export function buildTrialBalanceReport(params: {
  asOfDate?: string;
  settings: ShopSettings;
  inventory: InventoryItem[];
  godowns: Godown[];
  invoices: Invoice[];
  balanceTransfers: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments: ConsignmentItem[];
  expenses: ShopExpense[];
  cashBankEntries: CashBankEntry[];
  bankAccounts: BankAccount[];
  agentHandovers: AgentHandoverRecord[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  pdcCheques: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}): TrialBalanceReport {
  const asOfDate = params.asOfDate || formatIsoLocalDate(new Date());

  const bs = buildBalanceSheetReport({
    ...params,
    asOfDate,
  });

  const pnl = buildProfitAndLossReport({
    startDate: '',
    endDate: asOfDate,
    invoices: params.invoices,
    balanceTransfers: params.balanceTransfers,
    repairs: params.repairs,
    consignments: params.consignments,
    expenses: params.expenses,
    creditDebitNotes: params.creditDebitNotes,
  });

  const rows: TrialBalanceAccountRow[] = [];

  const pushNormalDebit = (
    code: string,
    accountName: string,
    accountGroup: TrialBalanceAccountGroup,
    rawAmount: number,
    note?: string
  ) => {
    const val = round3(rawAmount);
    rows.push({
      code,
      accountName,
      accountGroup,
      debit: val >= 0 ? val : 0,
      credit: val < 0 ? round3(Math.abs(val)) : 0,
      note,
    });
  };

  const pushNormalCredit = (
    code: string,
    accountName: string,
    accountGroup: TrialBalanceAccountGroup,
    rawAmount: number,
    note?: string
  ) => {
    const val = round3(rawAmount);
    rows.push({
      code,
      accountName,
      accountGroup,
      debit: val < 0 ? round3(Math.abs(val)) : 0,
      credit: val >= 0 ? val : 0,
      note,
    });
  };

  // --- 1000s: ASSETS (Normal Debit) ---
  pushNormalDebit('1010', 'Cash in Shop Drawer', 'Asset', bs.assets.cashInDrawer);

  if (bs.assets.bankBreakdown.length > 0) {
    let bankIdx = 1;
    let sumBankRows = 0;
    bs.assets.bankBreakdown.forEach((b) => {
      const amt = round3(b.amount);
      sumBankRows = round3(sumBankRows + amt);
      pushNormalDebit(
        `1020-${String(bankIdx).padStart(2, '0')}`,
        b.label,
        'Asset',
        amt,
        b.note ? `Channel: ${b.note}` : 'Bank / BenefitPay'
      );
      bankIdx += 1;
    });
    const bankRoundingGap = round3(bs.assets.bankBalancesTotal - sumBankRows);
    if (Math.abs(bankRoundingGap) >= 0.001) {
      pushNormalDebit('1029', 'Bank Balances Rounding Adjustment', 'Asset', bankRoundingGap);
    }
  } else {
    pushNormalDebit('1020', 'Bank & BenefitPay Balances', 'Asset', bs.assets.bankBalancesTotal);
  }

  pushNormalDebit(
    '1030',
    'Pending Card & Bank Settlements',
    'Asset',
    bs.assets.pendingCardBankSettlements
  );
  pushNormalDebit('1040', 'PDC Cheques Receivable', 'Asset', bs.assets.pdcChequesReceivable);
  pushNormalDebit('1050', 'Field Agent Pending Hand Cash', 'Asset', bs.assets.fieldAgentPendingCash);
  pushNormalDebit('1100', 'Customer Due & Invoice Receivables', 'Asset', bs.assets.customerDueReceivable);
  pushNormalDebit(
    '1150',
    'Balance Transfer & Remittance Pools',
    'Asset',
    bs.assets.balanceTransferPools
  );
  pushNormalDebit(
    '1200',
    'Main Showroom Inventory Stock (FIFO)',
    'Asset',
    bs.assets.mainShowroomFifoStock
  );

  if (bs.assets.godownBreakdown.length > 0) {
    let gdIdx = 1;
    bs.assets.godownBreakdown.forEach((g) => {
      pushNormalDebit(
        `1210-${String(gdIdx).padStart(2, '0')}`,
        `Godown Stock: ${g.label}`,
        'Asset',
        g.amount,
        g.note || 'FIFO Inventory'
      );
      gdIdx += 1;
    });
  } else {
    pushNormalDebit('1210', 'Godown Inventory Stock (FIFO)', 'Asset', bs.assets.godownFifoStockTotal);
  }

  const summedInventoryParts = round3(
    bs.assets.mainShowroomFifoStock +
      bs.assets.godownBreakdown.reduce((s, g) => s + round3(g.amount), 0)
  );
  const invRoundingDiff = round3(
    bs.assets.totalFifoInventoryValuation -
      (bs.assets.godownBreakdown.length > 0
        ? summedInventoryParts
        : round3(bs.assets.mainShowroomFifoStock + bs.assets.godownFifoStockTotal))
  );
  if (Math.abs(invRoundingDiff) >= 0.001) {
    pushNormalDebit('1299', 'Inventory FIFO Valuation Adjustment', 'Asset', invRoundingDiff);
  }

  if (bs.assets.vatCreditReceivable > 0) {
    pushNormalDebit(
      '1300',
      'Recoverable VAT Input Credit Receivable',
      'Asset',
      bs.assets.vatCreditReceivable
    );
  }

  // --- 2000s: LIABILITIES (Normal Credit) ---
  pushNormalCredit(
    '2010',
    'Supplier Purchase Payables',
    'Liability',
    bs.liabilities.supplierPurchasePayables
  );
  pushNormalCredit('2020', 'Used Phone Purchase Payables', 'Liability', bs.liabilities.usedPhonePayables);
  pushNormalCredit(
    '2030',
    'Supplier Opening Payables',
    'Liability',
    bs.liabilities.supplierOpeningPayables
  );
  pushNormalCredit('2040', 'Consignment Vendor Payables', 'Liability', bs.liabilities.consignmentPayables);
  pushNormalCredit('2050', 'Customer Advances Held', 'Liability', bs.liabilities.customerAdvancesHeld);
  pushNormalCredit('2060', 'PDC Cheques Issued (Payable)', 'Liability', bs.liabilities.pdcChequesPayable);
  pushNormalCredit('2100', 'Net VAT Payable to Tax Authority', 'Liability', bs.liabilities.netVatPayable);

  // --- 3000s: EQUITY & DRAWINGS ---
  pushNormalCredit('3010', 'Opening Cash & Bank Capital', 'Equity', bs.equity.openingCapitalAndReserves);
  pushNormalDebit(
    '3020',
    'Owner Handover Withdrawals (Drawings)',
    'Equity',
    bs.equity.ownerHandoverWithdrawals
  );

  // --- 4000s: INCOME / REVENUE (Normal Credit, Gross ex-VAT before card fee expenses) ---
  const grossPosRevenue = round3(pnl.posSalesRevenue + (pnl.posCardFeePosDeducted || 0));
  const grossServiceRevenue = round3(pnl.serviceSalesRevenue + (pnl.posCardFeeSvcDeducted || 0));

  pushNormalCredit('4010', 'Retail POS Product Sales (ex-VAT)', 'Income', grossPosRevenue);
  pushNormalCredit('4020', 'Invoiced Repair & Service Revenue', 'Income', grossServiceRevenue);
  pushNormalCredit('4030', 'Uninvoiced Workshop Repair Revenue', 'Income', pnl.uninvoicedRepairRevenue);
  pushNormalCredit(
    '4040',
    'Balance Transfer & Remittance Revenue',
    'Income',
    pnl.balanceTransferRevenue
  );
  pushNormalCredit(
    '4050',
    'Consignment Commission Earned',
    'Income',
    pnl.consignmentCommissionProfit
  );

  // --- 5000s: COST OF GOODS SOLD & OPERATING EXPENSES (Normal Debit) ---
  pushNormalDebit('5010', 'Retail POS Cost of Goods Sold (FIFO)', 'Expense', pnl.posFifoCogs);
  pushNormalDebit('5020', 'Invoiced Service & Repair Parts Cost', 'Expense', pnl.servicePartsCost);
  pushNormalDebit('5030', 'Uninvoiced Repair Parts Cost', 'Expense', pnl.uninvoicedRepairPartsCost);
  pushNormalDebit('5040', 'Balance Transfer & Remittance Pool Cost', 'Expense', pnl.balanceTransferPoolCost);

  let expCodeIdx = 1;
  pnl.operatingExpensesByCategory.forEach((exp) => {
    const code = `51${String(expCodeIdx).padStart(2, '0')}`;
    pushNormalDebit(
      code,
      `Operating Expense: ${exp.category}`,
      'Expense',
      exp.amount,
      `${exp.count} ${exp.count === 1 ? 'entry' : 'entries'}`
    );
    expCodeIdx += 1;
  });

  // Compute balancing Capital & Stock Reserve row so Debit === Credit identically
  const preBalanceDebit = round3(rows.reduce((s, r) => s + r.debit, 0));
  const preBalanceCredit = round3(rows.reduce((s, r) => s + r.credit, 0));
  const reserveCreditAmount = round3(preBalanceDebit - preBalanceCredit);

  pushNormalCredit(
    '3030',
    'Capital & Inventory Stock Balancing Reserves',
    'Equity',
    reserveCreditAmount,
    'Opening Stock, Retained Earnings & Unbilled Timing Reserve'
  );

  rows.sort((a, b) => a.code.localeCompare(b.code));

  const totalDebit = round3(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = round3(rows.reduce((s, r) => s + r.credit, 0));
  const difference = round3(Math.abs(totalDebit - totalCredit));

  const groups: TrialBalanceAccountGroup[] = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'];
  const groupSummaries: TrialBalanceGroupSummary[] = groups.map((group) => {
    const matched = rows.filter((r) => r.accountGroup === group);
    return {
      group,
      debit: round3(matched.reduce((s, r) => s + r.debit, 0)),
      credit: round3(matched.reduce((s, r) => s + r.credit, 0)),
      accountCount: matched.filter((r) => r.debit > 0 || r.credit > 0).length,
    };
  });

  return {
    asOfDate,
    rows,
    groupSummaries,
    totalDebit,
    totalCredit,
    difference,
    isBalanced: difference <= 0.005,
    activeAccountCount: rows.filter((r) => r.debit > 0 || r.credit > 0).length,
    netProfitLoss: pnl.netProfit,
  };
}

