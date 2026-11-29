import {
  AppTab,
  BalanceTransferRecord,
  CashBankEntry,
  ConsignmentItem,
  CustomerDueRecord,
  CustomerRecord,
  FieldAgent,
  InventoryItem,
  Invoice,
  OwnerHandoverPurchase,
  PartySupplierRecord,
  PurchaseRecord,
  RepairJob,
  ShopExpense,
  ShopSettings,
  UsedPhonePurchase,
  Godown,
  StockTransferRecord,
  SaleOrder,
  CreditDebitNote,
  PartyPaymentRecord,
} from '../types';
import { formatCurrency, formatDate } from './helpers';

export type GlobalSearchCategory =
  | 'all'
  | 'products_imei'
  | 'invoices'
  | 'repairs'
  | 'people'
  | 'purchases_stock'
  | 'finance';

export interface GlobalSearchResult {
  id: string;
  category: Exclude<GlobalSearchCategory, 'all'>;
  badgeLabel: string;
  badgeTone: 'emerald' | 'amber' | 'blue' | 'indigo' | 'purple' | 'rose' | 'cyan' | 'slate';
  title: string;
  subtitle: string;
  metaTag?: string;
  amountDisplay?: string;
  targetTab: AppTab;
  actionType: 'imei' | 'invoice' | 'tab';
  imeiValue?: string;
  invoiceObj?: Invoice;
  productId?: string;
  score: number;
}

export interface GlobalSearchDataset {
  query: string;
  settings: ShopSettings;
  inventory?: InventoryItem[];
  invoices?: Invoice[];
  repairs?: RepairJob[];
  customers?: CustomerRecord[];
  parties?: PartySupplierRecord[];
  purchases?: PurchaseRecord[];
  usedPhones?: UsedPhonePurchase[];
  consignments?: ConsignmentItem[];
  customerDues?: CustomerDueRecord[];
  balanceTransfers?: BalanceTransferRecord[];
  fieldAgents?: FieldAgent[];
  expenses?: ShopExpense[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  cashBankEntries?: CashBankEntry[];
  godowns?: Godown[];
  stockTransfers?: StockTransferRecord[];
  saleOrders?: SaleOrder[];
  creditDebitNotes?: CreditDebitNote[];
  partyPayments?: PartyPaymentRecord[];
}

const scoreField = (val: string | undefined | null, q: string): number => {
  if (!val) return 0;
  const norm = val.toLowerCase().trim();
  if (!norm) return 0;
  if (norm === q) return 100;
  if (norm.startsWith(q)) return 80;
  if (norm.includes(q)) return 45;
  return 0;
};

const maxScore = (fields: Array<string | undefined | null>, q: string): number => {
  let best = 0;
  for (const f of fields) {
    const s = scoreField(f, q);
    if (s > best) best = s;
  }
  return best;
};

export const runGlobalSearch = (data: GlobalSearchDataset): GlobalSearchResult[] => {
  const q = (data.query || '').trim().toLowerCase();
  if (!q) return [];

  const currency = data.settings?.currency || 'BD';
  const results: GlobalSearchResult[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (key: string, entry: GlobalSearchResult) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push(entry);
  };

  // 1. Inventory Products & Stock / Sold IMEIs
  for (const item of data.inventory || []) {
    // Check in-stock IMEIs first
    for (const imei of item.imeiList || []) {
      const s = scoreField(imei, q);
      if (s > 0) {
        pushUnique(`inv-imei-stock-${item.id}-${imei}`, {
          id: `inv-imei-stock-${item.id}-${imei}`,
          category: 'products_imei',
          badgeLabel: 'IMEI · In Stock',
          badgeTone: 'emerald',
          title: item.name,
          subtitle: `${item.brand} · ${item.category} · ${item.stockQuantity} in stock`,
          metaTag: `IMEI: ${imei}`,
          amountDisplay: formatCurrency(item.sellPrice, currency),
          targetTab: 'inventory',
          actionType: 'imei',
          imeiValue: imei,
          productId: item.id,
          score: s + 25,
        });
      }
    }

    // Check sold IMEIs
    for (const sold of item.soldImeiList || []) {
      const s = maxScore([sold.imei, sold.invoiceId, sold.customerPhone], q);
      if (s > 0) {
        const matchedInv = (data.invoices || []).find((x) => x.id === sold.invoiceId);
        pushUnique(`inv-imei-sold-${item.id}-${sold.imei}`, {
          id: `inv-imei-sold-${item.id}-${sold.imei}`,
          category: 'products_imei',
          badgeLabel: 'IMEI · Sold',
          badgeTone: 'amber',
          title: item.name,
          subtitle: `Sold ${formatDate(sold.soldDate)} · Inv ${sold.invoiceId}${sold.customerPhone ? ` · ${sold.customerPhone}` : ''}`,
          metaTag: `IMEI: ${sold.imei}`,
          amountDisplay: formatCurrency(sold.sellPrice, currency),
          targetTab: 'invoices',
          actionType: 'imei',
          imeiValue: sold.imei,
          invoiceObj: matchedInv,
          productId: item.id,
          score: s + 20,
        });
      }
    }

    // Check Product Name / Brand / Category / SKU / Barcode / Description
    const itemScore = maxScore(
      [item.name, item.brand, item.category, item.barcode, item.id, item.description],
      q
    );
    if (itemScore > 0) {
      pushUnique(`inv-prod-${item.id}`, {
        id: `inv-prod-${item.id}`,
        category: 'products_imei',
        badgeLabel: 'Inventory',
        badgeTone: item.stockQuantity > 0 ? 'blue' : 'rose',
        title: item.name,
        subtitle: `${item.category} · ${item.brand} · Stock: ${item.stockQuantity} pcs`,
        metaTag: item.barcode ? `Barcode: ${item.barcode}` : undefined,
        amountDisplay: formatCurrency(item.sellPrice, currency),
        targetTab: 'inventory',
        actionType: 'tab',
        productId: item.id,
        score: itemScore + 10,
      });
    }
  }

  // 2. Invoices & Sales
  for (const inv of data.invoices || []) {
    const itemFields: string[] = [];
    for (const it of inv.items || []) {
      if (it.productName) itemFields.push(it.productName);
      for (const im of it.imeis || []) itemFields.push(im);
    }
    const s = maxScore(
      [
        inv.id,
        inv.customerName,
        inv.customerPhone,
        inv.notes,
        inv.agentName,
        inv.paymentMethod,
        ...itemFields,
      ],
      q
    );
    if (s > 0) {
      const firstItem = inv.items?.[0]?.productName || 'Sale Invoice';
      const extraCount = (inv.items?.length || 1) - 1;
      pushUnique(`inv-${inv.id}`, {
        id: `inv-${inv.id}`,
        category: 'invoices',
        badgeLabel: `Invoice · ${inv.paymentStatus}`,
        badgeTone:
          inv.paymentStatus === 'Paid'
            ? 'emerald'
            : inv.paymentStatus === 'Partial'
            ? 'amber'
            : 'rose',
        title: `${inv.id} — ${inv.customerName || 'Walk-in Customer'}`,
        subtitle: `${formatDate(inv.date)} · ${firstItem}${extraCount > 0 ? ` (+${extraCount} more)` : ''}`,
        metaTag: inv.customerPhone || inv.paymentMethod,
        amountDisplay: formatCurrency(inv.total, currency),
        targetTab: 'invoices',
        actionType: 'invoice',
        invoiceObj: inv,
        score: s + (scoreField(inv.id, q) > 0 ? 20 : 5),
      });
    }
  }

  // 3. Repair & Servicing Tickets
  for (const rep of data.repairs || []) {
    const s = maxScore(
      [
        rep.id,
        rep.invoiceId,
        rep.customerName,
        rep.customerPhone,
        rep.deviceModel,
        rep.imeiOrSerial,
        rep.problemDescription,
        rep.faultCategory,
        rep.technicianName,
      ],
      q
    );
    if (s > 0) {
      pushUnique(`rep-${rep.id}`, {
        id: `rep-${rep.id}`,
        category: 'repairs',
        badgeLabel: `Repair · ${rep.status}`,
        badgeTone: rep.status === 'Delivered' ? 'emerald' : 'indigo',
        title: `${rep.id} — ${rep.deviceModel}`,
        subtitle: `${rep.customerName}${rep.customerPhone ? ` (${rep.customerPhone})` : ''} · ${rep.problemDescription}`,
        metaTag: rep.imeiOrSerial ? `IMEI/SN: ${rep.imeiOrSerial}` : rep.invoiceId ? `Inv: ${rep.invoiceId}` : undefined,
        amountDisplay: formatCurrency(rep.estimatedCost, currency),
        targetTab: 'repairs',
        actionType: 'tab',
        score: s + 8,
      });
    }
  }

  // 4. Customers & Parties / Suppliers & Field Agents
  for (const cust of data.customers || []) {
    const s = maxScore([cust.name, cust.phone, cust.email, cust.cprOrCr, cust.notes], q);
    if (s > 0) {
      pushUnique(`cust-${cust.id}`, {
        id: `cust-${cust.id}`,
        category: 'people',
        badgeLabel: 'Customer',
        badgeTone: 'cyan',
        title: cust.name,
        subtitle: `${cust.phone || 'No Phone'}${cust.cprOrCr ? ` · CPR/CR: ${cust.cprOrCr}` : ''}`,
        targetTab: 'parties',
        actionType: 'tab',
        score: s + 6,
      });
    }
  }

  for (const party of data.parties || []) {
    const s = maxScore(
      [party.name, party.contactPerson, party.phone, party.vatTrn, party.crNumber, party.category],
      q
    );
    if (s > 0) {
      pushUnique(`party-${party.id}`, {
        id: `party-${party.id}`,
        category: 'people',
        badgeLabel: 'Supplier / Party',
        badgeTone: 'purple',
        title: party.name,
        subtitle: `${party.phone || 'No Phone'}${party.contactPerson ? ` · ${party.contactPerson}` : ''}`,
        targetTab: 'parties',
        actionType: 'tab',
        score: s + 5,
      });
    }
  }

  for (const agent of data.fieldAgents || []) {
    const s = maxScore([agent.name, agent.phone, agent.cprOrId, agent.roleTitle, agent.areaOrRoute], q);
    if (s > 0) {
      pushUnique(`agent-${agent.id}`, {
        id: `agent-${agent.id}`,
        category: 'people',
        badgeLabel: 'Field Agent',
        badgeTone: 'indigo',
        title: agent.name,
        subtitle: `${agent.roleTitle || 'Sales Agent'}${agent.phone ? ` · ${agent.phone}` : ''}${agent.areaOrRoute ? ` · ${agent.areaOrRoute}` : ''}`,
        targetTab: 'agents',
        actionType: 'tab',
        score: s + 4,
      });
    }
  }

  // 5. Purchases, Used Phones, Consignments
  for (const pur of data.purchases || []) {
    const purItemFields: string[] = [];
    for (const it of pur.items || []) {
      if (it.productName) purItemFields.push(it.productName);
      for (const im of it.imeis || []) purItemFields.push(im);
    }
    const s = maxScore(
      [pur.id, pur.supplierName, pur.supplierPhone, pur.supplierInvoiceNo, pur.notes, ...purItemFields],
      q
    );
    if (s > 0) {
      pushUnique(`pur-${pur.id}`, {
        id: `pur-${pur.id}`,
        category: 'purchases_stock',
        badgeLabel: 'Purchase Bill',
        badgeTone: 'blue',
        title: `${pur.id} — ${pur.supplierName}`,
        subtitle: `${formatDate(pur.date)} · ${pur.items?.length || 0} item(s)${pur.supplierInvoiceNo ? ` · Ref: ${pur.supplierInvoiceNo}` : ''}`,
        amountDisplay: formatCurrency(pur.totalAmount, currency),
        targetTab: 'purchases',
        actionType: 'tab',
        score: s + 4,
      });
    }
  }

  for (const up of data.usedPhones || []) {
    const s = maxScore(
      [
        up.id,
        up.model,
        up.brand,
        up.imei1,
        up.imei2,
        up.sellerName,
        up.sellerPhone,
        up.sellerNidOrPassport,
        up.notes,
      ],
      q
    );
    if (s > 0) {
      const displayImei = up.imei1 || up.imei2;
      const isNewPhone = up.phoneCondition === 'new';
      pushUnique(`up-${up.id}`, {
        id: `up-${up.id}`,
        category: 'purchases_stock',
        badgeLabel: isNewPhone ? 'New Mobile Buy' : 'Used Phone Buy',
        badgeTone: isNewPhone ? 'emerald' : 'indigo',
        title: `${up.model}${up.brand ? ` (${up.brand})` : ''}`,
        subtitle: `${isNewPhone ? 'From' : 'Seller'}: ${up.sellerName}${up.sellerPhone ? ` · ${up.sellerPhone}` : ''} · ${formatDate(up.date)}`,
        metaTag: displayImei ? `IMEI: ${displayImei}` : undefined,
        amountDisplay: formatCurrency(up.buyPrice, currency),
        targetTab: 'tradein',
        actionType: 'tab',
        score: s + 6,
      });
    }
  }

  for (const con of data.consignments || []) {
    const s = maxScore(
      [
        con.id,
        con.voucherNo,
        con.model,
        con.brand,
        con.imei1,
        con.imei2,
        con.barcode,
        con.consignorName,
        con.consignorPhone,
        con.notes,
      ],
      q
    );
    if (s > 0) {
      const displayImei = con.imei1 || con.imei2;
      pushUnique(`con-${con.id}`, {
        id: `con-${con.id}`,
        category: 'purchases_stock',
        badgeLabel: `Consignment · ${con.status}`,
        badgeTone: 'purple',
        title: con.model,
        subtitle: `Owner: ${con.consignorName}${con.consignorPhone ? ` · ${con.consignorPhone}` : ''}${con.voucherNo ? ` · ${con.voucherNo}` : ''}`,
        metaTag: displayImei ? `IMEI: ${displayImei}` : undefined,
        amountDisplay: formatCurrency(con.targetSellingPrice, currency),
        targetTab: 'consignment',
        actionType: 'tab',
        score: s + 5,
      });
    }
  }

  // 6. Finance: Due Book, Transfers/Recharge, Expenses, Handover, Cash & Bank
  for (const due of data.customerDues || []) {
    const s = maxScore([due.id, due.customerName, due.customerPhone, due.description, due.sourceReferenceId], q);
    if (s > 0) {
      pushUnique(`due-${due.id}`, {
        id: `due-${due.id}`,
        category: 'finance',
        badgeLabel: `Due · ${due.status}`,
        badgeTone: 'rose',
        title: `${due.customerName} — ${due.description}`,
        subtitle: `${due.customerPhone || 'No Phone'} · ${formatDate(due.date)}`,
        amountDisplay: formatCurrency(due.dueAmount, currency),
        targetTab: 'duebook',
        actionType: 'tab',
        score: s + 4,
      });
    }
  }

  for (const tr of data.balanceTransfers || []) {
    const s = maxScore([tr.id, tr.customerName, tr.customerPhone, tr.receiverNumber, tr.notes, tr.type], q);
    if (s > 0) {
      pushUnique(`tr-${tr.id}`, {
        id: `tr-${tr.id}`,
        category: 'finance',
        badgeLabel: tr.type === 'local_recharge' ? 'Local Recharge' : 'BD Remit / Transfer',
        badgeTone: 'cyan',
        title: tr.customerName || tr.receiverNumber || tr.id,
        subtitle: `${tr.receiverNumber ? `To: ${tr.receiverNumber} · ` : ''}${formatDate(tr.date)}`,
        amountDisplay: formatCurrency(tr.customerChargeBhd || tr.amountBhd || 0, currency),
        targetTab: 'transfers',
        actionType: 'tab',
        score: s + 3,
      });
    }
  }

  for (const exp of data.expenses || []) {
    const s = maxScore([exp.id, exp.title, exp.category, exp.notes], q);
    if (s > 0) {
      pushUnique(`exp-${exp.id}`, {
        id: `exp-${exp.id}`,
        category: 'finance',
        badgeLabel: 'Expense',
        badgeTone: 'rose',
        title: exp.title,
        subtitle: `${exp.category} · ${formatDate(exp.date)}`,
        amountDisplay: formatCurrency(exp.amount, currency),
        targetTab: 'expenses',
        actionType: 'tab',
        score: s + 2,
      });
    }
  }

  for (const hp of data.ownerHandoverPurchases || []) {
    const s = maxScore([hp.id, hp.supplierName, hp.note, hp.date], q);
    if (s > 0) {
      pushUnique(`hp-${hp.id}`, {
        id: `hp-${hp.id}`,
        category: 'finance',
        badgeLabel: 'Handover Purchase',
        badgeTone: 'amber',
        title: hp.supplierName,
        subtitle: `${formatDate(hp.date)}${hp.note ? ` · ${hp.note}` : ''}`,
        amountDisplay: formatCurrency(hp.amount, currency),
        targetTab: 'handover',
        actionType: 'tab',
        score: s + 2,
      });
    }
  }

  for (const cb of data.cashBankEntries || []) {
    const s = maxScore([cb.id, cb.referenceNo, cb.note, cb.bankChannel, cb.entryType], q);
    if (s > 0) {
      pushUnique(`cb-${cb.id}`, {
        id: `cb-${cb.id}`,
        category: 'finance',
        badgeLabel: 'Cash & Bank',
        badgeTone: 'slate',
        title: cb.note || cb.referenceNo || cb.entryType,
        subtitle: `${formatDate(cb.date)}${cb.bankChannel ? ` · ${cb.bankChannel}` : ''}`,
        amountDisplay: formatCurrency(cb.amount, currency),
        targetTab: 'cashandbank',
        actionType: 'tab',
        score: s + 2,
      });
    }
  }

  // 7. Godowns & Stock Transfers
  for (const gdw of data.godowns || []) {
    const s = maxScore([gdw.id, gdw.name, gdw.code, gdw.location, gdw.managerName, gdw.phone, gdw.notes], q);
    if (s > 0) {
      pushUnique(`gdw-${gdw.id}`, {
        id: `gdw-${gdw.id}`,
        category: 'purchases_stock',
        badgeLabel: `Godown · ${gdw.status === 'inactive' ? 'Inactive' : 'Active'}`,
        badgeTone: 'indigo',
        title: gdw.name,
        subtitle: `${gdw.code ? `${gdw.code} · ` : ''}${gdw.location || 'Warehouse'}${gdw.managerName ? ` · ${gdw.managerName}` : ''}`,
        targetTab: 'godowns',
        actionType: 'tab',
        score: s + 6,
      });
    }
  }

  for (const stf of data.stockTransfers || []) {
    const s = maxScore(
      [stf.id, stf.productName, stf.fromLocationName, stf.toLocationName, stf.referenceId, stf.notes, ...(stf.imeis || [])],
      q
    );
    if (s > 0) {
      pushUnique(`stf-${stf.id}`, {
        id: `stf-${stf.id}`,
        category: 'purchases_stock',
        badgeLabel: 'Stock Transfer',
        badgeTone: 'cyan',
        title: `${stf.id} — ${stf.productName}`,
        subtitle: `${stf.fromLocationName} -> ${stf.toLocationName} · ${stf.quantity} pcs · ${formatDate(stf.date)}`,
        targetTab: 'godowns',
        actionType: 'tab',
        score: s + 5,
      });
    }
  }

  // 8. Sale Orders, Credit/Debit Notes, Payment In/Out
  for (const so of data.saleOrders || []) {
    const s = maxScore(
      [so.id, so.orderNumber, so.customerName, so.customerPhone, so.convertedInvoiceId, so.notes, ...(so.items || []).map((it) => it.productName)],
      q
    );
    if (s > 0) {
      pushUnique(`so-${so.id}`, {
        id: `so-${so.id}`,
        category: 'invoices',
        badgeLabel: `Sale Order · ${so.status}`,
        badgeTone: so.status === 'converted' ? 'emerald' : so.status === 'cancelled' ? 'rose' : 'indigo',
        title: `${so.orderNumber || so.id} — ${so.customerName}`,
        subtitle: `${formatDate(so.date)} · ${so.items?.length || 0} item(s)${so.convertedInvoiceId ? ` -> ${so.convertedInvoiceId}` : ''}`,
        amountDisplay: formatCurrency(so.total, currency),
        targetTab: 'saleorders',
        actionType: 'tab',
        score: s + 7,
      });
    }
  }

  for (const cdn of data.creditDebitNotes || []) {
    const s = maxScore([cdn.id, cdn.noteNumber, cdn.partyName, cdn.partyPhone, cdn.referenceId, cdn.reason, cdn.notes], q);
    if (s > 0) {
      pushUnique(`cdn-${cdn.id}`, {
        id: `cdn-${cdn.id}`,
        category: 'finance',
        badgeLabel: cdn.noteType === 'credit' ? 'Credit Note' : 'Debit Note',
        badgeTone: cdn.noteType === 'credit' ? 'amber' : 'purple',
        title: `${cdn.noteNumber || cdn.id} — ${cdn.partyName}`,
        subtitle: `${formatDate(cdn.date)}${cdn.reason ? ` · ${cdn.reason}` : ''}`,
        amountDisplay: formatCurrency(cdn.totalAmount, currency),
        targetTab: cdn.noteType === 'credit' ? 'creditnotes' : 'debitnotes',
        actionType: 'tab',
        score: s + 5,
      });
    }
  }

  for (const pp of data.partyPayments || []) {
    const s = maxScore([pp.id, pp.receiptNumber, pp.partyName, pp.partyPhone, pp.referenceId, pp.notes, pp.paymentMethod], q);
    if (s > 0) {
      pushUnique(`pp-${pp.id}`, {
        id: `pp-${pp.id}`,
        category: 'finance',
        badgeLabel: pp.direction === 'in' ? 'Payment In' : 'Payment Out',
        badgeTone: pp.direction === 'in' ? 'emerald' : 'rose',
        title: `${pp.receiptNumber || pp.id} — ${pp.partyName}`,
        subtitle: `${formatDate(pp.date)} · ${pp.paymentMethod}`,
        amountDisplay: formatCurrency(pp.amount, currency),
        targetTab: pp.direction === 'in' ? 'paymentin' : 'paymentout',
        actionType: 'tab',
        score: s + 5,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score);
};
