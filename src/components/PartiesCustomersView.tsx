import React, { useState, useMemo, useRef } from 'react';
import {
  Users,
  Building2,
  Plus,
  Search,
  Phone,
  MessageSquare,
  FileText,
  DollarSign,
  TrendingUp,
  AlertCircle,
  CheckCircle2,
  Edit2,
  Trash2,
  X,
  Printer,
  Download,
  ShoppingCart,
  Truck,
  BookOpen,
  Filter,
  ShieldCheck,
  CreditCard,
  MapPin,
  Mail,
  ArrowUpRight,
  ArrowDownRight,
  Eye,
  RotateCcw,
  Package,
  Calendar,
  Receipt,
  History,
  FileSpreadsheet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { exportWorkbookToExcel } from '../utils/excelExport';
import {
  CustomerRecord,
  PartySupplierRecord,
  Invoice,
  PurchaseRecord,
  CustomerDueRecord,
  ShopSettings,
  CustomerAdvanceRecord,
  PaymentMethod,
  ConsignmentItem,
  InventoryItem,
} from '../types';
import { formatCurrency, formatDate, formatDateTime, getShopCountryLabels, sanitizePdfText } from '../utils/helpers';
import { formatLocalDateIso, getConsignmentTotals } from '../utils/calculations';
import {
  findDuplicateCustomer,
  findDuplicateParty,
  generateCollisionFreeId,
  generateNextSequentialId,
  getCustomerMergeKey,
  isGenericWalkInCustomer,
  matchesCustomerOrPartySearch,
  normalizePhoneDigits,
  normalizeTextKey,
  phonesMatch,
  stripPhoneLocalPrefix,
} from '../utils/dedupe';
import { Language } from '../utils/i18n';
import { rsAlert } from './RSDialog';

interface CustomerReturnEvent {
  id: string;
  date: string;
  referenceId: string;
  itemName: string;
  qtyReturned: number;
  amount: number;
  reason: string;
}

interface CustomerSummaryEntry {
  mergeKey: string;
  record: CustomerRecord;
  totalSpent: number;
  totalPaid: number;
  invoiceCount: number;
  totalPurchasedPcs: number;
  currentDue: number;
  lastActive: string;
  isRegistered: boolean;
  invoicesList: Invoice[];
  returnEvents: CustomerReturnEvent[];
  totalReturnedPcs: number;
  advanceHistory: CustomerAdvanceRecord[];
  manualDues: CustomerDueRecord[];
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

interface PartiesCustomersViewProps {
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  inventory?: InventoryItem[];
  consignments?: ConsignmentItem[];
  customerDues: CustomerDueRecord[];
  customerAdvances?: CustomerAdvanceRecord[];
  settings: ShopSettings;
  language?: Language;
  onSaveCustomer: (customer: CustomerRecord) => void;
  onDeleteCustomer: (customerId: string) => void;
  onSaveParty: (party: PartySupplierRecord) => void;
  onDeleteParty: (partyId: string) => void;
  onReceiveAdvance?: (advance: CustomerAdvanceRecord, updatedCustomer: CustomerRecord) => void;
  onDeleteAdvance?: (advanceId: string) => void;
  onViewInvoice?: (invoice: Invoice) => void;
  onViewCustomerInvoices?: (searchText: string) => void;
  onNavigateToPos?: (customerName?: string, customerPhone?: string) => void;
  onNavigateToPurchases?: (supplierName?: string) => void;
  onNavigateToDueBook?: (customerName?: string) => void;
  canDeleteRecords?: boolean;
}

export const PartiesCustomersView: React.FC<PartiesCustomersViewProps> = ({
  customers,
  parties,
  invoices,
  purchases,
  inventory = [],
  consignments = [],
  customerDues,
  customerAdvances = [],
  settings,
  language = 'en',
  onSaveCustomer,
  onDeleteCustomer,
  onSaveParty,
  onDeleteParty,
  onReceiveAdvance,
  onDeleteAdvance,
  onViewInvoice,
  onViewCustomerInvoices,
  onNavigateToPos,
  onNavigateToPurchases,
  onNavigateToDueBook,
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const currency = settings.currency || 'BHD';

  // Active sub-tab: 'customers' | 'parties' | 'overview'
  const [activeTab, setActiveTab] = useState<'customers' | 'parties' | 'overview'>('customers');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDueOnly, setFilterDueOnly] = useState(false);
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'purchases' | 'returns' | 'ledger'>('purchases');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  // Modals state
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [custFormError, setCustFormError] = useState('');

  const [showPartyModal, setShowPartyModal] = useState(false);
  const [editingParty, setEditingParty] = useState<PartySupplierRecord | null>(null);
  const [partyFormError, setPartyFormError] = useState('');
  const isSubmittingRef = useRef(false);

  // Receive Customer Advance Modal State
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceForm, setAdvanceForm] = useState<{
    customerName: string;
    customerPhone: string;
    amount: string;
    paymentMethod: PaymentMethod;
    notes: string;
    date: string;
  }>({
    customerName: '',
    customerPhone: '',
    amount: '',
    paymentMethod: 'Cash',
    notes: '',
    date: formatLocalDateIso(new Date()),
  });

  const handleOpenReceiveAdvance = (customer?: CustomerRecord) => {
    setAdvanceForm({
      customerName: customer?.name || '',
      customerPhone: customer?.phone || '',
      amount: '',
      paymentMethod: 'Cash',
      notes: '',
      date: formatLocalDateIso(new Date()),
    });
    setShowAdvanceModal(true);
  };

  const handleSaveAdvance = () => {
    if (isSubmittingRef.current) return;
    const amt = parseFloat(advanceForm.amount);
    if (isNaN(amt) || amt <= 0) {
      void rsAlert('Please enter a valid advance amount greater than 0', 'Advance Amount');
      return;
    }
    const phone = advanceForm.customerPhone.trim();
    const name = advanceForm.customerName.trim() || 'Customer';

    const matchedCustomer = customers.find(
      (c) =>
        (phone && phonesMatch(c.phone, phone)) ||
        c.name.toLowerCase().trim() === name.toLowerCase()
    );

    isSubmittingRef.current = true;
    try {
      const updatedAdvanceBalance = +((matchedCustomer?.advanceBalance || 0) + amt).toFixed(3);
      const nowIso = new Date().toISOString();
      const updatedCustomer: CustomerRecord = matchedCustomer
        ? {
            ...matchedCustomer,
            advanceBalance: updatedAdvanceBalance,
            updatedAt: nowIso,
          }
        : {
            id: generateCollisionFreeId(
              'CUST',
              customers.map((c) => c.id)
            ),
            name,
            phone,
            customerType: 'Retail',
            advanceBalance: updatedAdvanceBalance,
            createdAt: nowIso,
            updatedAt: nowIso,
          };

      const advPrefix = `ADV-${new Date().getFullYear()}-`;
      const advanceId = generateNextSequentialId(
        advPrefix,
        customerAdvances.map((a) => a.id),
        4
      );
      const advanceRecord: CustomerAdvanceRecord = {
        id: advanceId,
        customerId: updatedCustomer.id,
        customerName: updatedCustomer.name,
        customerPhone: updatedCustomer.phone,
        amount: amt,
        paymentMethod: advanceForm.paymentMethod,
        date: new Date(advanceForm.date || Date.now()).toISOString(),
        notes: advanceForm.notes.trim(),
        receiptNo: advanceId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (onReceiveAdvance) {
        onReceiveAdvance(advanceRecord, updatedCustomer);
      } else {
        onSaveCustomer(updatedCustomer);
      }

      setShowAdvanceModal(false);
    } finally {
      setTimeout(() => {
        isSubmittingRef.current = false;
      }, 300);
    }
  };

  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    type: 'customer' | 'party';
    id: string;
    name: string;
  } | null>(null);

  // Form states - Customer
  const [custForm, setCustForm] = useState<Partial<CustomerRecord>>({
    name: '',
    phone: '',
    email: '',
    address: '',
    cprOrCr: '',
    customerType: 'Retail',
    openingBalance: 0,
    creditLimit: 0,
    notes: '',
  });

  // Form states - Party
  const [partyForm, setPartyForm] = useState<Partial<PartySupplierRecord>>({
    name: '',
    contactPerson: '',
    phone: '',
    email: '',
    vatTrn: '',
    crNumber: '',
    address: '',
    category: 'Smartphones & Gadgets',
    paymentTerms: 'Due on Receipt',
    openingPayable: 0,
    notes: '',
  });

  // -------------------------------------------------------------
  // Customer Calculations & Aggregations (Normalized Phone + Name Keys)
  // -------------------------------------------------------------
  const customerStats = useMemo<CustomerSummaryEntry[]>(() => {
    const map = new Map<string, CustomerSummaryEntry>();
    const idToKey = new Map<string, string>();
    const nameToKey = new Map<string, string>();
    const invoiceDueByKey = new Map<string, number>();
    const manualDueByKey = new Map<string, number>();

    const registerNameHint = (name: string | undefined, key: string) => {
      const clean = normalizeTextKey(name);
      if (clean && !isGenericWalkInCustomer(name, '') && !nameToKey.has(clean)) {
        nameToKey.set(clean, key);
      }
    };

    const resolveExistingKey = (
      customerId?: string | null,
      name?: string | null,
      phone?: string | null
    ): string | null => {
      if (customerId && idToKey.has(customerId)) {
        return idToKey.get(customerId)!;
      }
      const mk = getCustomerMergeKey(name, phone);
      if (mk && map.has(mk)) return mk;

      // Fallback: phone match across map when prefix differs slightly
      if (normalizePhoneDigits(phone).length >= 6) {
        for (const [k, entry] of map.entries()) {
          if (entry.record.phone && phonesMatch(entry.record.phone, phone)) {
            return k;
          }
        }
      }

      // Fallback: match by exact non-generic name when incoming phone is missing OR existing record lacks phone
      const cleanName = normalizeTextKey(name);
      if (cleanName && !isGenericWalkInCustomer(name, '')) {
        const candidateKey = nameToKey.get(cleanName);
        if (candidateKey && map.has(candidateKey)) {
          const existing = map.get(candidateKey)!;
          const incomingHasPhone = normalizePhoneDigits(phone).length >= 6;
          const existingHasPhone = normalizePhoneDigits(existing.record.phone).length >= 6;
          if (!incomingHasPhone || !existingHasPhone) {
            return candidateKey;
          }
        }
      }
      return null;
    };

    // 1. Registered customers
    customers.forEach((c) => {
      const key = getCustomerMergeKey(c.name, c.phone) || `id:${c.id}`;
      if (!map.has(key)) {
        map.set(key, {
          mergeKey: key,
          record: c,
          totalSpent: 0,
          totalPaid: 0,
          invoiceCount: 0,
          totalPurchasedPcs: 0,
          currentDue: c.openingBalance || 0,
          lastActive: c.updatedAt || c.createdAt || '',
          isRegistered: true,
          invoicesList: [],
          returnEvents: [],
          totalReturnedPcs: 0,
          advanceHistory: [],
          manualDues: [],
        });
      }
      idToKey.set(c.id, key);
      registerNameHint(c.name, key);
    });

    const invoiceIdsSet = new Set(invoices.map((i) => i.id));
    const invoiceIdToKey = new Map<string, string>();

    // 2. Aggregate Invoices (Purchases + Pcs + Unpaid Balances)
    invoices.forEach((inv) => {
      let key = resolveExistingKey(null, inv.customerName, inv.customerPhone);
      if (!key) {
        if (isGenericWalkInCustomer(inv.customerName, inv.customerPhone)) {
          return;
        }
        key = getCustomerMergeKey(inv.customerName, inv.customerPhone) || `inv:${inv.id}`;
        const displayName =
          !isGenericWalkInCustomer(inv.customerName, '') && inv.customerName?.trim()
            ? inv.customerName.trim()
            : (inv.customerPhone || 'Customer').trim();
        map.set(key, {
          mergeKey: key,
          record: {
            id: `cust-auto-${inv.id}`,
            name: displayName,
            phone: inv.customerPhone || '',
            createdAt: inv.date,
            customerType: 'Retail',
          },
          totalSpent: 0,
          totalPaid: 0,
          invoiceCount: 0,
          totalPurchasedPcs: 0,
          currentDue: 0,
          lastActive: inv.date,
          isRegistered: false,
          invoicesList: [],
          returnEvents: [],
          totalReturnedPcs: 0,
          advanceHistory: [],
          manualDues: [],
        });
        registerNameHint(displayName, key);
      }

      const entry = map.get(key)!;
      invoiceIdToKey.set(inv.id, key);
      entry.invoicesList.push(inv);
      entry.invoiceCount += 1;
      entry.totalSpent = +(entry.totalSpent + (Number(inv.total) || 0)).toFixed(3);
      const paid =
        typeof inv.paidAmount === 'number'
          ? inv.paidAmount
          : inv.paymentStatus === 'Paid'
          ? Number(inv.total) || 0
          : 0;
      entry.totalPaid = +(entry.totalPaid + paid).toFixed(3);
      const pcs = (inv.items || []).reduce((s, it) => s + Math.max(0, Number(it.quantity) || 0), 0);
      entry.totalPurchasedPcs += pcs;

      const invDue = Math.max(0, +((Number(inv.total) || 0) - paid).toFixed(3));
      if (invDue > 0.001 || inv.paymentStatus === 'Due' || inv.paymentStatus === 'Partial') {
        invoiceDueByKey.set(key, +((invoiceDueByKey.get(key) || 0) + (invDue > 0 ? invDue : Number(inv.total) || 0)).toFixed(3));
      }

      if (
        inv.date &&
        (!entry.lastActive || new Date(inv.date).getTime() > new Date(entry.lastActive).getTime())
      ) {
        entry.lastActive = inv.date;
      }
    });

    // 3. Aggregate Manual Customer Dues (skip any entry referencing an invoice already counted above)
    customerDues.forEach((due) => {
      if (due.status === 'Cleared' || (due.dueAmount || 0) <= 0.001) return;
      const key = resolveExistingKey(null, due.customerName, due.customerPhone);
      if (!key) return;
      const entry = map.get(key)!;
      entry.manualDues.push(due);
      const alreadyCountedViaInvoice = Boolean(
        due.sourceReferenceId && invoiceIdsSet.has(due.sourceReferenceId)
      );
      if (!alreadyCountedViaInvoice) {
        manualDueByKey.set(key, +((manualDueByKey.get(key) || 0) + (Number(due.dueAmount) || 0)).toFixed(3));
      }
    });

    // 4. Aggregate Advance Deposit History
    customerAdvances.forEach((adv) => {
      const key = resolveExistingKey(adv.customerId, adv.customerName, adv.customerPhone);
      if (!key) return;
      map.get(key)!.advanceHistory.push(adv);
    });

    // 5. Match Sales Returns / Cancelled Invoices from Inventory Adjustment Logs
    inventory.forEach((invItem) => {
      (invItem.adjustmentHistory || []).forEach((log) => {
        if (log.type !== 'sales_return') return;

        let targetKey: string | null = null;
        if (log.referenceId && invoiceIdToKey.has(log.referenceId)) {
          targetKey = invoiceIdToKey.get(log.referenceId)!;
        }
        if (!targetKey && log.reason) {
          const reasonLower = log.reason.toLowerCase();
          const reasonDigits = normalizePhoneDigits(log.reason);
          for (const [k, entry] of map.entries()) {
            const custPhone = stripPhoneLocalPrefix(normalizePhoneDigits(entry.record.phone));
            if (custPhone.length >= 7 && reasonDigits.includes(custPhone)) {
              targetKey = k;
              break;
            }
            const cleanName = normalizeTextKey(entry.record.name);
            if (
              cleanName.length >= 2 &&
              !isGenericWalkInCustomer(cleanName, '') &&
              (reasonLower.includes(`(${cleanName})`) || reasonLower.includes(cleanName))
            ) {
              targetKey = k;
              break;
            }
          }
        }
        if (!targetKey) return;

        const qtyReturned = Math.max(
          1,
          (Number(log.newStockQty) || 0) - (Number(log.previousStockQty) || 0)
        );
        const unitSell =
          Number(log.newSellPrice) ||
          Number(log.previousSellPrice) ||
          Number(invItem.sellPrice) ||
          0;
        const entry = map.get(targetKey)!;
        entry.returnEvents.push({
          id: `${invItem.id}-${log.id}`,
          date: log.date,
          referenceId: log.referenceId || 'RETURN',
          itemName: invItem.name,
          qtyReturned,
          amount: +(qtyReturned * unitSell).toFixed(3),
          reason: log.reason || 'Customer sales return',
        });
        entry.totalReturnedPcs += qtyReturned;
      });
    });

    // Finalize totals & sort histories newest first
    const result = Array.from(map.values()).map((entry) => {
      entry.invoicesList.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      entry.returnEvents.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      entry.advanceHistory.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      entry.manualDues.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
      );
      const invDue = invoiceDueByKey.get(entry.mergeKey) || 0;
      const manDue = manualDueByKey.get(entry.mergeKey) || 0;
      entry.currentDue = +((entry.record.openingBalance || 0) + invDue + manDue).toFixed(3);
      return entry;
    });

    return result.sort((a, b) => {
      const ta = a.lastActive ? new Date(a.lastActive).getTime() : 0;
      const tb = b.lastActive ? new Date(b.lastActive).getTime() : 0;
      return tb - ta;
    });
  }, [customers, invoices, customerDues, customerAdvances, inventory]);

  const selectedCustomerEntry = useMemo(() => {
    if (!selectedCustomerKey) return null;
    return customerStats.find((c) => c.mergeKey === selectedCustomerKey) || null;
  }, [customerStats, selectedCustomerKey]);

  // -------------------------------------------------------------
  // Party / Supplier Calculations & Aggregations
  // -------------------------------------------------------------
  const partyStats = useMemo(() => {
    // Map supplier purchase spend & due
    const purchaseMap = new Map<string, { totalPurchased: number; billCount: number; dueAmount: number; lastDate: string }>();
    purchases.forEach((p) => {
      const key = (p.supplierName || '').toLowerCase().trim();
      const existing = purchaseMap.get(key) || { totalPurchased: 0, billCount: 0, dueAmount: 0, lastDate: p.date };
      purchaseMap.set(key, {
        totalPurchased: existing.totalPurchased + (p.totalAmount || 0),
        billCount: existing.billCount + 1,
        dueAmount: existing.dueAmount + (p.dueAmount || 0),
        lastDate: new Date(p.date) > new Date(existing.lastDate) ? p.date : existing.lastDate,
      });
    });

    // Map consignment payables & activity per supplier
    const csgByPartyId = new Map<string, { pendingPayable: number; soldCost: number; count: number; lastDate: string; sample: ConsignmentItem }>();
    const csgByName = new Map<string, { pendingPayable: number; soldCost: number; count: number; lastDate: string; sample: ConsignmentItem }>();
    consignments.forEach((c) => {
      const t = getConsignmentTotals(c);
      const itemDate = c.soldDate || c.date || c.createdAt;
      const accumulate = (map: Map<string, { pendingPayable: number; soldCost: number; count: number; lastDate: string; sample: ConsignmentItem }>, k: string) => {
        if (!k) return;
        const prev = map.get(k) || { pendingPayable: 0, soldCost: 0, count: 0, lastDate: itemDate, sample: c };
        map.set(k, {
          pendingPayable: +(prev.pendingPayable + t.pendingPayable).toFixed(3),
          soldCost: +(prev.soldCost + t.soldPayoutTotal).toFixed(3),
          count: prev.count + 1,
          lastDate: new Date(itemDate) > new Date(prev.lastDate) ? itemDate : prev.lastDate,
          sample: prev.sample,
        });
      };
      if (c.consignorPartyId) accumulate(csgByPartyId, c.consignorPartyId);
      const nameKey = (c.consignorName || '').toLowerCase().trim();
      if (nameKey) accumulate(csgByName, nameKey);
    });

    const allPartiesMap = new Map<string, {
      record: PartySupplierRecord;
      totalPurchased: number;
      billCount: number;
      currentPayable: number;
      consignmentCount: number;
      consignmentPendingPayable: number;
      lastActive: string;
      isRegistered: boolean;
    }>();

    // 1. Registered parties
    parties.forEach((p) => {
      const key = p.name.toLowerCase().trim();
      const pInfo = purchaseMap.get(key) || { totalPurchased: 0, billCount: 0, dueAmount: 0, lastDate: p.createdAt };
      const cInfo = csgByPartyId.get(p.id) || csgByName.get(key);
      const csgPending = cInfo ? cInfo.pendingPayable : 0;
      allPartiesMap.set(key, {
        record: p,
        totalPurchased: pInfo.totalPurchased,
        billCount: pInfo.billCount,
        currentPayable: +((p.openingPayable || 0) + pInfo.dueAmount + csgPending).toFixed(3),
        consignmentCount: cInfo ? cInfo.count : 0,
        consignmentPendingPayable: csgPending,
        lastActive:
          cInfo && new Date(cInfo.lastDate) > new Date(pInfo.lastDate || p.createdAt)
            ? cInfo.lastDate
            : pInfo.lastDate || p.createdAt,
        isRegistered: true,
      });
    });

    // 2. Discover suppliers from purchases if not registered
    purchases.forEach((p) => {
      if (!p.supplierName) return;
      const key = p.supplierName.toLowerCase().trim();
      if (!allPartiesMap.has(key)) {
        const pInfo = purchaseMap.get(key) || { totalPurchased: p.totalAmount || 0, billCount: 1, dueAmount: p.dueAmount || 0, lastDate: p.date };
        const cInfo = csgByName.get(key);
        const csgPending = cInfo ? cInfo.pendingPayable : 0;
        allPartiesMap.set(key, {
          record: {
            id: `party-auto-${p.id}`,
            name: p.supplierName,
            phone: p.supplierPhone || '',
            createdAt: p.date,
            category: 'Stock Supplier',
          },
          totalPurchased: pInfo.totalPurchased,
          billCount: pInfo.billCount,
          currentPayable: +(pInfo.dueAmount + csgPending).toFixed(3),
          consignmentCount: cInfo ? cInfo.count : 0,
          consignmentPendingPayable: csgPending,
          lastActive: pInfo.lastDate,
          isRegistered: false,
        });
      }
    });

    // 3. Discover suppliers from consignments if not registered via parties or purchases
    csgByName.forEach((cInfo, key) => {
      if (!allPartiesMap.has(key)) {
        const sample = cInfo.sample;
        allPartiesMap.set(key, {
          record: {
            id: sample.consignorPartyId || `party-csg-${sample.id}`,
            name: sample.consignorName,
            phone: sample.consignorPhone || '',
            address: sample.consignorAddress,
            crNumber: sample.consignorIdNumber,
            createdAt: sample.date || sample.createdAt,
            category: 'Consignment Supplier',
          },
          totalPurchased: 0,
          billCount: 0,
          currentPayable: cInfo.pendingPayable,
          consignmentCount: cInfo.count,
          consignmentPendingPayable: cInfo.pendingPayable,
          lastActive: cInfo.lastDate,
          isRegistered: false,
        });
      }
    });

    return Array.from(allPartiesMap.values());
  }, [parties, purchases, consignments]);

  // Overall totals
  const totalCustomerReceivables = useMemo(() => {
    return customerStats.reduce((sum, c) => sum + (c.currentDue > 0 ? c.currentDue : 0), 0);
  }, [customerStats]);

  const totalPartyPayables = useMemo(() => {
    return partyStats.reduce((sum, p) => sum + (p.currentPayable > 0 ? p.currentPayable : 0), 0);
  }, [partyStats]);

  // Filtered lists (Normalized Phone + Multi-Word Name Search)
  const filteredCustomers = useMemo(() => {
    return customerStats.filter((c) => {
      const matchQuery = matchesCustomerOrPartySearch(searchQuery, c.record.phone, [
        c.record.name,
        c.record.address,
        c.record.cprOrCr,
        c.record.email,
      ]);
      const matchDue = !filterDueOnly || c.currentDue > 0;
      return matchQuery && matchDue;
    });
  }, [customerStats, searchQuery, filterDueOnly]);

  const filteredParties = useMemo(() => {
    return partyStats.filter((p) => {
      const matchQuery = matchesCustomerOrPartySearch(searchQuery, p.record.phone, [
        p.record.name,
        p.record.vatTrn,
        p.record.crNumber,
        p.record.contactPerson,
        p.record.address,
      ]);
      const matchDue = !filterDueOnly || p.currentPayable > 0;
      return matchQuery && matchDue;
    });
  }, [partyStats, searchQuery, filterDueOnly]);

  const handleDownloadCustomerExcel = (entry: CustomerSummaryEntry) => {
    const c = entry.record;
    const cur = settings.currency || 'BHD';
    const safeName = (c.name || 'customer').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);

    const purchaseRows: (string | number)[][] = [];
    entry.invoicesList.forEach((inv) => {
      const invPaid =
        typeof inv.paidAmount === 'number'
          ? inv.paidAmount
          : inv.paymentStatus === 'Paid'
          ? inv.total
          : 0;
      const invDue = Math.max(0, +(inv.total - invPaid).toFixed(3));
      const items = inv.items || [];
      if (items.length === 0) {
        purchaseRows.push([
          formatDateTime(inv.date),
          inv.id,
          'Invoice Bill',
          '',
          0,
          Number((inv.total || 0).toFixed(3)),
          Number((inv.total || 0).toFixed(3)),
          inv.paymentStatus,
          Number(invPaid.toFixed(3)),
          invDue,
        ]);
      } else {
        items.forEach((it) => {
          purchaseRows.push([
            formatDateTime(inv.date),
            inv.id,
            it.productName,
            (it.imeis || []).join(', '),
            it.quantity,
            Number((Number(it.sellPrice) || 0).toFixed(3)),
            Number((Number(it.lineTotal) || 0).toFixed(3)),
            inv.paymentStatus,
            Number(invPaid.toFixed(3)),
            invDue,
          ]);
        });
      }
    });

    exportWorkbookToExcel({
      filename: `customer-statement-${safeName}`,
      sheets: [
        {
          name: 'Customer Summary',
          title: `${settings.shopName || 'Quick Line Phone Accessories'} - Customer Account Statement`,
          subtitle: `Customer: ${c.name} | Phone: ${c.phone || 'N/A'}`,
          headers: ['Field', 'Value'],
          rows: [
            ['Customer Name', c.name],
            ['Phone', c.phone || 'N/A'],
            ['Address', c.address || ''],
            ['Total Invoices', entry.invoiceCount],
            ['Total Purchased Pcs', entry.totalPurchasedPcs],
            ['Returned Pcs', entry.totalReturnedPcs],
            [`Total Spent (${cur})`, Number(entry.totalSpent.toFixed(3))],
            [`Total Paid (${cur})`, Number(entry.totalPaid.toFixed(3))],
            [`Current Due (${cur})`, Number(entry.currentDue.toFixed(3))],
            [`Advance Balance (${cur})`, Number((c.advanceBalance || 0).toFixed(3))],
            ['Last Active', entry.lastActive ? formatDateTime(entry.lastActive) : ''],
          ],
        },
        {
          name: 'Purchases',
          headers: ['Date', 'Invoice #', 'Item Name', 'IMEIs', 'Qty', `Rate (${cur})`, `Line Total (${cur})`, 'Payment Status', `Invoice Paid (${cur})`, `Invoice Due (${cur})`],
          rows: purchaseRows,
        },
        {
          name: 'Returns & Ledger',
          headers: ['Date', 'Type', 'Ref #', 'Detail / Method', 'Qty', `Amount (${cur})`, 'Notes / Reason'],
          rows: [
            ...entry.returnEvents.map((r) => [
              formatDateTime(r.date),
              'Return / Cancel',
              r.referenceId,
              r.itemName,
              r.qtyReturned,
              Number(r.amount.toFixed(3)),
              r.reason,
            ]),
            ...entry.advanceHistory.map((a) => [
              formatDateTime(a.date),
              'Advance Deposit',
              a.receiptNo || a.id,
              a.paymentMethod || 'Cash',
              0,
              Number((Number(a.amount) || 0).toFixed(3)),
              a.notes || '',
            ]),
            ...entry.manualDues.map((d) => [
              formatDateTime(d.date),
              'Manual Due',
              d.id,
              d.status || 'Due',
              0,
              Number((Number(d.dueAmount) || 0).toFixed(3)),
              d.notes || '',
            ]),
          ],
        },
      ],
    });
  };

  // Download Branded Customer Full History Statement PDF
  const handleDownloadCustomerPdf = async (entry: CustomerSummaryEntry) => {
    setIsGeneratingPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const logoDataUrl = await loadLogoAsDataUrl(settings.logoUrl);
      const c = entry.record;

      // Navy Header Banner
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 34, 'F');

      if (logoDataUrl) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(10, 5, 24, 24, 2, 2, 'F');
          doc.addImage(logoDataUrl, 'PNG', 11, 6, 22, 22);
        } catch {
          // skip invalid logo
        }
      }

      const textX = logoDataUrl ? 38 : 12;
      const cleanShop =
        sanitizePdfText(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase() ||
        'QUICK BILL SHOP';
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(13);
      doc.setFont('helvetica', 'bold');
      doc.text(cleanShop, textX, 11.5);

      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(203, 213, 225);
      const countryLabels = getShopCountryLabels(settings);
      doc.text(
        `${countryLabels.regShort}: ${sanitizePdfText(settings.crNumber || '-')}${
          settings.vatAccountNumber ? ` | ${countryLabels.taxShort}: ${sanitizePdfText(settings.vatAccountNumber)}` : ''
        }${settings.phone ? ` | Tel: ${sanitizePdfText(settings.phone)}` : ''}`,
        textX,
        17.5
      );
      const cleanAddress = sanitizePdfText(settings.address);
      if (cleanAddress) {
        doc.text(cleanAddress.slice(0, 85), textX, 22.5);
      }
      doc.setTextColor(56, 189, 248);
      doc.setFont('helvetica', 'bold');
      doc.text('CUSTOMER ACCOUNT STATEMENT & PURCHASE HISTORY', textX, 28.5);

      // Customer Details Card
      let cursorY = 40;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(10, cursorY, pageWidth - 20, 26, 2, 2, 'FD');

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(11);
      doc.setFont('helvetica', 'bold');
      doc.text(`Customer: ${sanitizePdfText(c.name)}`, 14, cursorY + 7);

      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Mobile: ${sanitizePdfText(c.phone || 'N/A')}  |  Type: ${sanitizePdfText(
          c.customerType || 'Retail'
        )}${c.cprOrCr ? `  |  CPR/CR: ${sanitizePdfText(c.cprOrCr)}` : ''}`,
        14,
        cursorY + 13
      );
      if (c.address || c.email) {
        doc.text(
          `${c.address ? `Address: ${sanitizePdfText(c.address).slice(0, 55)}` : ''}${
            c.address && c.email ? '  |  ' : ''
          }${c.email ? `Email: ${sanitizePdfText(c.email)}` : ''}`,
          14,
          cursorY + 18.5
        );
      }
      doc.text(`Generated: ${formatDateTime(new Date().toISOString())}`, 14, cursorY + 23.5);

      // Right side totals badge
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(`Bills: ${entry.invoiceCount}  |  Pcs Bought: ${entry.totalPurchasedPcs}`, pageWidth - 14, cursorY + 7, { align: 'right' });
      doc.setTextColor(entry.totalReturnedPcs > 0 ? 180 : 100, entry.totalReturnedPcs > 0 ? 83 : 116, entry.totalReturnedPcs > 0 ? 9 : 139);
      doc.text(`Returned Pcs: ${entry.totalReturnedPcs}`, pageWidth - 14, cursorY + 13, { align: 'right' });
      doc.setTextColor(5, 150, 105);
      doc.text(`Total Bought: ${currency} ${entry.totalSpent.toFixed(3)}`, pageWidth - 14, cursorY + 18.5, { align: 'right' });
      doc.setTextColor(entry.currentDue > 0 ? 225 : 5, entry.currentDue > 0 ? 29 : 150, entry.currentDue > 0 ? 72 : 105);
      doc.text(
        entry.currentDue > 0
          ? `Remaining Due: ${currency} ${entry.currentDue.toFixed(3)}`
          : `Advance Bal: ${currency} ${(c.advanceBalance || 0).toFixed(3)}`,
        pageWidth - 14,
        cursorY + 23.5,
        { align: 'right' }
      );

      cursorY += 32;

      // Table 1: Chronological Itemized Purchase History
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text('1. Purchase & Item History (Chronological)', 10, cursorY);
      cursorY += 3;

      const purchaseRows: string[][] = [];
      entry.invoicesList.forEach((inv) => {
        const invDateStr = formatDate(inv.date);
        const invPaid =
          typeof inv.paidAmount === 'number'
            ? inv.paidAmount
            : inv.paymentStatus === 'Paid'
            ? inv.total
            : 0;
        const invDue = Math.max(0, +(inv.total - invPaid).toFixed(3));
        const items = inv.items || [];
        if (items.length === 0) {
          purchaseRows.push([
            invDateStr,
            sanitizePdfText(inv.id),
            'Invoice Bill',
            '0',
            (inv.total || 0).toFixed(3),
            (inv.total || 0).toFixed(3),
            `${inv.paymentStatus} (${invPaid.toFixed(3)})`,
          ]);
        } else {
          items.forEach((it, idx) => {
            const imeiNote =
              it.imeis && it.imeis.length > 0 ? `\nIMEI: ${sanitizePdfText(it.imeis.join(', '))}` : '';
            purchaseRows.push([
              idx === 0 ? invDateStr : '',
              idx === 0 ? sanitizePdfText(inv.id) : '',
              `${sanitizePdfText(it.productName)}${imeiNote}`,
              `${it.quantity} pc`,
              (Number(it.sellPrice) || 0).toFixed(3),
              (Number(it.lineTotal) || 0).toFixed(3),
              idx === 0
                ? `${inv.paymentStatus}\nPaid: ${invPaid.toFixed(3)}${
                    invDue > 0 ? `\nDue: ${invDue.toFixed(3)}` : ''
                  }`
                : '',
            ]);
          });
        }
      });

      if (purchaseRows.length === 0) {
        purchaseRows.push(['-', '-', 'No purchases recorded yet', '0', '0.000', '0.000', '-']);
      }

      autoTable(doc, {
        startY: cursorY,
        margin: { left: 10, right: 10 },
        head: [['Date', 'Invoice #', 'Item Details & IMEI', 'Qty', `Rate (${currency})`, `Total (${currency})`, 'Payment Status']],
        body: purchaseRows,
        foot: [
          [
            '',
            'TOTAL',
            `${entry.invoiceCount} Invoice(s)`,
            `${entry.totalPurchasedPcs} pcs`,
            '',
            entry.totalSpent.toFixed(3),
            `Paid: ${entry.totalPaid.toFixed(3)}`,
          ],
        ],
        styles: { fontSize: 7.5, cellPadding: 2, textColor: [30, 41, 59], valign: 'middle' },
        headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
        footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 21 },
          1: { cellWidth: 26 },
          3: { cellWidth: 14, halign: 'center' },
          4: { cellWidth: 22, halign: 'right' },
          5: { cellWidth: 24, halign: 'right' },
          6: { cellWidth: 32 },
        },
      });

      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 20) + 8;

      // Table 2: Returns & Cancelled Invoices
      if (cursorY > pageHeight - 40) {
        doc.addPage();
        cursorY = 16;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(15, 23, 42);
      doc.text('2. Returns & Cancelled Stock History', 10, cursorY);
      cursorY += 3;

      const returnRows =
        entry.returnEvents.length > 0
          ? entry.returnEvents.map((r) => [
              formatDate(r.date),
              sanitizePdfText(r.referenceId),
              sanitizePdfText(r.itemName),
              `${r.qtyReturned} pc`,
              r.amount.toFixed(3),
              sanitizePdfText(r.reason),
            ])
          : [['-', '-', 'No returns or cancelled bills recorded for this customer', '0', '0.000', '-']];

      autoTable(doc, {
        startY: cursorY,
        margin: { left: 10, right: 10 },
        head: [['Date', 'Ref / Invoice #', 'Returned Item', 'Qty', `Value (${currency})`, 'Reason / Note']],
        body: returnRows,
        styles: { fontSize: 7.5, cellPadding: 2, textColor: [30, 41, 59] },
        headStyles: { fillColor: [180, 83, 9], textColor: [255, 255, 255], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [255, 251, 235] },
      });

      cursorY = ((doc as any).lastAutoTable?.finalY || cursorY + 20) + 8;

      // Table 3: Advances & Manual Dues (if any)
      if (entry.advanceHistory.length > 0 || entry.manualDues.length > 0) {
        if (cursorY > pageHeight - 40) {
          doc.addPage();
          cursorY = 16;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text('3. Advance Deposits & Manual Due Ledger', 10, cursorY);
        cursorY += 3;

        const ledgerRows: string[][] = [
          ...entry.advanceHistory.map((a) => [
            formatDate(a.date),
            'Advance Deposit',
            sanitizePdfText(a.receiptNo || a.id),
            sanitizePdfText(a.paymentMethod || 'Cash'),
            `+${(Number(a.amount) || 0).toFixed(3)}`,
            sanitizePdfText(a.notes || '-'),
          ]),
          ...entry.manualDues.map((d) => [
            formatDate(d.date),
            'Manual Due / Credit',
            sanitizePdfText(d.id),
            sanitizePdfText(d.status || 'Due'),
            `${(Number(d.dueAmount) || 0).toFixed(3)}`,
            sanitizePdfText(d.description || d.notes || '-'),
          ]),
        ];

        autoTable(doc, {
          startY: cursorY,
          margin: { left: 10, right: 10 },
          head: [['Date', 'Entry Type', 'Reference #', 'Method / Status', `Amount (${currency})`, 'Notes']],
          body: ledgerRows,
          styles: { fontSize: 7.5, cellPadding: 2, textColor: [30, 41, 59] },
          headStyles: { fillColor: [5, 150, 105], textColor: [255, 255, 255], fontStyle: 'bold' },
        });
      }

      // Page Numbers Footer
      const totalPages = doc.getNumberOfPages();
      for (let i = 1; i <= totalPages; i++) {
        doc.setPage(i);
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `${cleanShop} • Customer Statement: ${sanitizePdfText(c.name)} • Page ${i} of ${totalPages}`,
          pageWidth / 2,
          pageHeight - 6,
          { align: 'center' }
        );
      }

      const safeFile = sanitizePdfText(c.name || c.phone || 'Customer').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const todayIso = formatLocalDateIso(new Date());
      doc.save(`Customer_Statement_${safeFile}_${todayIso}.pdf`);
    } catch (err) {
      console.error('Failed to generate customer statement PDF:', err);
      void rsAlert('Could not generate customer PDF statement. Please try again.', 'PDF Error');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Handlers for Customer
  const handleOpenAddCustomer = () => {
    setEditingCustomer(null);
    setCustForm({
      name: '',
      phone: '',
      email: '',
      address: '',
      cprOrCr: '',
      customerType: 'Retail',
      openingBalance: 0,
      creditLimit: 0,
      notes: '',
    });
    setCustFormError('');
    setShowCustomerModal(true);
  };

  const handleOpenEditCustomer = (c: CustomerRecord) => {
    setEditingCustomer(c);
    setCustFormError('');
    setCustForm({
      name: c.name || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      cprOrCr: c.cprOrCr || '',
      customerType: c.customerType || 'Retail',
      openingBalance: c.openingBalance || 0,
      creditLimit: c.creditLimit || 0,
      notes: c.notes || '',
    });
    setShowCustomerModal(true);
  };

  const handleSaveCustomerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!custForm.name || !custForm.name.trim()) return;

    const cleanName = custForm.name.trim();
    const cleanPhone = (custForm.phone || '').trim();
    const duplicate = findDuplicateCustomer(
      cleanName,
      cleanPhone,
      customers,
      editingCustomer?.id
    );
    if (duplicate) {
      setCustFormError(
        isBn
          ? `এই মোবাইল নম্বর বা নাম দিয়ে ইতিমধ্যেই কাস্টমার ("${duplicate.name}"${duplicate.phone ? ' - ' + duplicate.phone : ''}) নিবন্ধিত আছেন। ডুপ্লিকেট কাস্টমার যোগ করা যাবে না।`
          : `A customer with this phone or name already exists ("${duplicate.name}"${duplicate.phone ? ` - ${duplicate.phone}` : ''}). Duplicate customers are not allowed.`
      );
      return;
    }

    setCustFormError('');
    isSubmittingRef.current = true;
    try {
      const recordToSave: CustomerRecord = {
        id: editingCustomer
          ? editingCustomer.id
          : generateCollisionFreeId(
              'CUST',
              customers.map((c) => c.id)
            ),
        name: cleanName,
        phone: cleanPhone,
        email: (custForm.email || '').trim(),
        address: (custForm.address || '').trim(),
        cprOrCr: (custForm.cprOrCr || '').trim(),
        customerType: custForm.customerType || 'Retail',
        openingBalance: Number(custForm.openingBalance) || 0,
        creditLimit: Number(custForm.creditLimit) || 0,
        notes: (custForm.notes || '').trim(),
        createdAt: editingCustomer?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      onSaveCustomer(recordToSave);
      setShowCustomerModal(false);
    } finally {
      setTimeout(() => {
        isSubmittingRef.current = false;
      }, 300);
    }
  };

  // Handlers for Party
  const handleOpenAddParty = () => {
    setEditingParty(null);
    setPartyFormError('');
    setPartyForm({
      name: '',
      contactPerson: '',
      phone: '',
      email: '',
      vatTrn: '',
      crNumber: '',
      address: '',
      category: 'Smartphones & Gadgets',
      paymentTerms: 'Due on Receipt',
      openingPayable: 0,
      notes: '',
    });
    setShowPartyModal(true);
  };

  const handleOpenEditParty = (p: PartySupplierRecord) => {
    setEditingParty(p);
    setPartyFormError('');
    setPartyForm({
      name: p.name || '',
      contactPerson: p.contactPerson || '',
      phone: p.phone || '',
      email: p.email || '',
      vatTrn: p.vatTrn || '',
      crNumber: p.crNumber || '',
      address: p.address || '',
      category: p.category || 'Smartphones & Gadgets',
      paymentTerms: p.paymentTerms || 'Due on Receipt',
      openingPayable: p.openingPayable || 0,
      notes: p.notes || '',
    });
    setShowPartyModal(true);
  };

  const handleSavePartySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    if (!partyForm.name || !partyForm.name.trim()) return;

    const cleanName = partyForm.name.trim();
    const cleanPhone = (partyForm.phone || '').trim();
    const duplicate = findDuplicateParty(
      cleanName,
      cleanPhone,
      parties,
      editingParty?.id
    );
    if (duplicate) {
      setPartyFormError(
        isBn
          ? `এই নাম বা ফোন নম্বর দিয়ে ইতিমধ্যেই পার্টি/সাপ্লায়ার ("${duplicate.name}"${duplicate.phone ? ' - ' + duplicate.phone : ''}) যুক্ত আছেন। ডুপ্লিকেট পার্টি তৈরি করা যাবে না।`
          : `A supplier/party with this name or phone already exists ("${duplicate.name}"${duplicate.phone ? ` - ${duplicate.phone}` : ''}). Duplicate suppliers are not allowed.`
      );
      return;
    }

    setPartyFormError('');
    isSubmittingRef.current = true;
    try {
      const recordToSave: PartySupplierRecord = {
        id: editingParty
          ? editingParty.id
          : generateCollisionFreeId(
              'SUP',
              parties.map((p) => p.id)
            ),
        name: cleanName,
        contactPerson: (partyForm.contactPerson || '').trim(),
        phone: cleanPhone,
        email: (partyForm.email || '').trim(),
        vatTrn: (partyForm.vatTrn || '').trim(),
        crNumber: (partyForm.crNumber || '').trim(),
        address: (partyForm.address || '').trim(),
        category: partyForm.category || 'Smartphones & Gadgets',
        paymentTerms: partyForm.paymentTerms || 'Due on Receipt',
        openingPayable: Number(partyForm.openingPayable) || 0,
        notes: (partyForm.notes || '').trim(),
        createdAt: editingParty?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      onSaveParty(recordToSave);
      setShowPartyModal(false);
    } finally {
      setTimeout(() => {
        isSubmittingRef.current = false;
      }, 300);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteConfirmTarget) return;
    if (deleteConfirmTarget.type === 'customer') {
      onDeleteCustomer(deleteConfirmTarget.id);
    } else {
      onDeleteParty(deleteConfirmTarget.id);
    }
    setDeleteConfirmTarget(null);
  };

  const openWhatsApp = (phone: string, name: string) => {
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    if (!cleanPhone) return;
    const msg = encodeURIComponent(`Hello ${name}, greetings from ${settings.shopName}!`);
    window.open(`https://wa.me/${cleanPhone}?text=${msg}`, '_blank');
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Header Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-cyan-500/5 rounded-full blur-3xl -z-0 pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                CRM & Directory
              </span>
              <span className="text-xs text-slate-400">Official Bahrain Directory</span>
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
              <Users className="w-7 h-7 text-cyan-400" />
              {isBn ? 'কাস্টমার ও পার্টি খাতা' : 'Customers & Wholesale Parties'}
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              {isBn
                ? 'গ্রাহক ও পাইকারি সাপ্লায়ারদের প্রোফাইল, দেনা-পাওনা এবং ক্রয়-বিক্রয় আলাদাভাবে পরিচালনা করুন'
                : 'Manage customer accounts and wholesale supplier parties with dual ledgers, VAT credentials, and credit limits'}
            </p>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => handleOpenReceiveAdvance()}
              className="px-4 py-2.5 bg-gradient-to-r from-emerald-600 to-green-500 hover:from-emerald-500 hover:to-green-400 text-white rounded-xl font-medium shadow-lg shadow-emerald-500/20 flex items-center gap-2 transition-all active:scale-95 text-sm cursor-pointer"
            >
              <DollarSign className="w-4 h-4" />
              <span>+ Receive Customer Advance</span>
            </button>
            <button
              onClick={handleOpenAddCustomer}
              className="px-4 py-2.5 bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 text-white rounded-xl font-medium shadow-lg shadow-cyan-500/20 flex items-center gap-2 transition-all active:scale-95 text-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {isBn ? '+ নতুন কাস্টমার যোগ' : '+ Add Customer'}
            </button>
            <button
              onClick={handleOpenAddParty}
              className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white rounded-xl font-medium shadow-lg shadow-blue-500/20 flex items-center gap-2 transition-all active:scale-95 text-sm cursor-pointer"
            >
              <Building2 className="w-4 h-4" />
              {isBn ? '+ নতুন পার্টি/সাপ্লায়ার যোগ' : '+ Add Wholesale Party'}
            </button>
          </div>
        </div>

        {/* Top Metric Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6 pt-6 border-t border-slate-800">
          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{isBn ? 'মোট কাস্টমার' : 'Total Customers'}</span>
              <Users className="w-4 h-4 text-cyan-400" />
            </div>
            <p className="text-2xl font-bold text-white mt-1">{customerStats.length}</p>
            <span className="text-[11px] text-cyan-400/80 mt-0.5 block">
              {customers.length} {isBn ? 'নিবন্ধিত' : 'Registered'}
            </span>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{isBn ? 'কাস্টমার পাওনা (বাকি)' : 'Customer Receivables'}</span>
              <ArrowDownRight className="w-4 h-4 text-rose-400" />
            </div>
            <p className="text-2xl font-bold text-rose-400 mt-1">
              {formatCurrency(totalCustomerReceivables, currency)}
            </p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">
              {isBn ? 'দোকানের প্রাপ্য অর্থ' : 'Outstanding due to collect'}
            </span>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{isBn ? 'মোট পার্টি / সাপ্লায়ার' : 'Wholesale Parties'}</span>
              <Building2 className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-2xl font-bold text-white mt-1">{partyStats.length}</p>
            <span className="text-[11px] text-emerald-400/80 mt-0.5 block">
              {parties.length} {isBn ? 'নিবন্ধিত ভেন্ডর' : 'Registered vendors'}
            </span>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>{isBn ? 'পার্টি দেনা (বিল বাকি)' : 'Party Payables'}</span>
              <ArrowUpRight className="w-4 h-4 text-amber-400" />
            </div>
            <p className="text-2xl font-bold text-amber-400 mt-1">
              {formatCurrency(totalPartyPayables, currency)}
            </p>
            <span className="text-[11px] text-slate-400 mt-0.5 block">
              {isBn ? 'পার্টিকে পরিশোধযোগ্য' : 'Due payable to suppliers'}
            </span>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-900/80 border border-slate-800 p-3 rounded-xl backdrop-blur">
        {/* Tab Buttons */}
        <div className="flex items-center gap-1.5 p-1 bg-slate-950 rounded-lg border border-slate-800">
          <button
            onClick={() => setActiveTab('customers')}
            className={`px-4 py-2 rounded-md font-medium text-sm flex items-center gap-2 transition-all ${
              activeTab === 'customers'
                ? 'bg-cyan-500 text-slate-950 font-bold shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Users className="w-4 h-4" />
            {isBn ? 'কাস্টমার তালিকা' : 'Customers'} ({filteredCustomers.length})
          </button>
          <button
            onClick={() => setActiveTab('parties')}
            className={`px-4 py-2 rounded-md font-medium text-sm flex items-center gap-2 transition-all ${
              activeTab === 'parties'
                ? 'bg-emerald-500 text-slate-950 font-bold shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Building2 className="w-4 h-4" />
            {isBn ? 'পার্টি / সাপ্লায়ার তালিকা' : 'Suppliers & Parties'} ({filteredParties.length})
          </button>
          <button
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2 rounded-md font-medium text-sm flex items-center gap-2 transition-all ${
              activeTab === 'overview'
                ? 'bg-purple-500 text-white font-bold shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            {isBn ? 'দেনা-পাওনা ও অগ্রিম' : 'Ledger & Advances'} ({customerAdvances.length})
          </button>
        </div>

        {/* Search & Filters */}
        <div className="flex items-center gap-2 flex-1 max-w-lg">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'customers'
                  ? isBn
                    ? 'নাম, মোবাইল, CPR বা ঠিকানা দিয়ে খুঁজুন...'
                    : 'Search customers by name, mobile, CPR, address...'
                  : isBn
                  ? 'কোম্পানি নাম, ফোন, VAT TRN বা CR দিয়ে খুঁজুন...'
                  : 'Search wholesale parties by company, phone, VAT TRN...'
              }
              className="w-full bg-slate-950 border border-slate-700/80 rounded-xl pl-9 pr-8 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 transition"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            onClick={() => setFilterDueOnly(!filterDueOnly)}
            className={`px-3 py-2 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition ${
              filterDueOnly
                ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            {isBn ? 'শুধু বাকি' : 'With Balance'}
          </button>
        </div>
      </div>

      {/* ============================================================ */}
      {/* VIEW 1: CUSTOMERS TAB */}
      {/* ============================================================ */}
      {activeTab === 'customers' && (
        <div className="space-y-4">
          {filteredCustomers.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <Users className="w-12 h-12 text-slate-600 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-white">
                {searchQuery
                  ? isBn
                    ? 'কোন কাস্টমার খুঁজে পাওয়া যায়নি'
                    : 'No matching customers found'
                  : isBn
                  ? 'এখনও কোন কাস্টমার যোগ করা হয়নি'
                  : 'No customers recorded yet'}
              </h3>
              <p className="text-slate-400 text-sm mt-1 max-w-md mx-auto">
                {isBn
                  ? 'উপরে "+ নতুন কাস্টমার যোগ" বাটনে ক্লিক করে কাস্টমার প্রোফাইল তৈরি করুন।'
                  : 'Click "+ Add Customer" above to create customer profiles with contact details and credit limits.'}
              </p>
              <button
                onClick={handleOpenAddCustomer}
                className="mt-4 px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-sm font-medium transition"
              >
                + {isBn ? 'নতুন কাস্টমার যোগ করুন' : 'Add First Customer'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredCustomers.map((entry) => {
                const {
                  mergeKey,
                  record: c,
                  totalSpent,
                  invoiceCount,
                  totalPurchasedPcs,
                  totalReturnedPcs,
                  currentDue,
                } = entry;
                return (
                <div
                  key={mergeKey || c.id}
                  className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-5 shadow-lg transition-all flex flex-col justify-between group"
                >
                  <div>
                    {/* Header: Name, Type Badge, Due Indicator */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3
                            onClick={() => {
                              setDetailTab('purchases');
                              setSelectedCustomerKey(mergeKey);
                            }}
                            className="font-bold text-white text-base group-hover:text-cyan-400 transition cursor-pointer"
                          >
                            {c.name}
                          </h3>
                          {c.customerType && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                              {c.customerType}
                            </span>
                          )}
                          {totalReturnedPcs > 0 && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                              {totalReturnedPcs} {isBn ? 'রিটার্ন' : 'Returned'}
                            </span>
                          )}
                        </div>
                        {c.cprOrCr && (
                          <span className="text-[11px] text-slate-400 block mt-0.5 font-mono">
                            CPR/CR: {c.cprOrCr}
                          </span>
                        )}
                      </div>

                      {/* Due & Advance Pills */}
                      <div className="flex flex-col items-end gap-1">
                        {c.advanceBalance && c.advanceBalance > 0 ? (
                          <div className="text-right">
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1 font-mono">
                              <DollarSign className="w-3 h-3 text-emerald-400" />
                              {formatCurrency(c.advanceBalance, currency)}
                            </span>
                            <span className="text-[9.5px] text-emerald-400/90 block font-semibold text-right">
                              Advance Balance
                            </span>
                          </div>
                        ) : null}

                        {currentDue > 0 ? (
                          <div className="text-right">
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center gap-1 font-mono">
                              <AlertCircle className="w-3 h-3" />
                              {formatCurrency(currentDue, currency)}
                            </span>
                            <span className="text-[9.5px] text-rose-400/80 block font-semibold text-right">
                              {isBn ? 'বাকি পাওনা' : 'Due Balance'}
                            </span>
                          </div>
                        ) : !c.advanceBalance ? (
                          <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            {isBn ? 'পরিশোধিত' : 'Settled'}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Contact Details */}
                    <div className="mt-4 space-y-1.5 text-xs text-slate-300">
                      {c.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span className="font-mono text-white">{c.phone}</span>
                        </div>
                      )}
                      {c.address && (
                        <div className="flex items-center gap-2">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate text-slate-400">{c.address}</span>
                        </div>
                      )}
                      {c.creditLimit && c.creditLimit > 0 ? (
                        <div className="flex items-center gap-2 text-cyan-300/90 font-medium">
                          <CreditCard className="w-3.5 h-3.5 text-cyan-400" />
                          <span>
                            {isBn ? 'ক্রেডিট লিমিট: ' : 'Credit Limit: '}
                            {formatCurrency(c.creditLimit, currency)}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    {/* Stats bar */}
                    <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-slate-800 text-center">
                      <div className="bg-slate-950/60 rounded-lg p-2 border border-slate-800/80">
                        <span className="text-[10px] text-slate-400 block">
                          {isBn ? 'চালান' : 'Invoices'}
                        </span>
                        <span className="text-sm font-semibold text-white">{invoiceCount}</span>
                      </div>
                      <div className="bg-slate-950/60 rounded-lg p-2 border border-slate-800/80">
                        <span className="text-[10px] text-slate-400 block">
                          {isBn ? 'পিস ক্রয়' : 'Pcs Bought'}
                        </span>
                        <span className="text-sm font-semibold text-cyan-300">{totalPurchasedPcs} pcs</span>
                      </div>
                      <div className="bg-slate-950/60 rounded-lg p-2 border border-slate-800/80">
                        <span className="text-[10px] text-slate-400 block">
                          {isBn ? 'মোট কেনাকাটা' : 'Total Spent'}
                        </span>
                        <span className="text-sm font-semibold text-emerald-400">
                          {formatCurrency(totalSpent, currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Primary Full Details & PDF Strip */}
                  <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setDetailTab('purchases');
                        setSelectedCustomerKey(mergeKey);
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>{isBn ? 'বিস্তারিত হিস্টরি' : 'Full History'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingPdf}
                      onClick={() => handleDownloadCustomerPdf(entry)}
                      title={isBn ? 'কাস্টমারের সম্পূর্ণ PDF ডাউনলোড করুন' : 'Download Full Statement PDF'}
                      className="px-3 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadCustomerExcel(entry)}
                      title={isBn ? 'কাস্টমারের সম্পূর্ণ Excel (.xlsx) ডাউনলোড করুন' : 'Download Full Statement Excel (.xlsx)'}
                      className="px-2.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Excel</span>
                    </button>
                    {onViewCustomerInvoices && invoiceCount > 0 && (
                      <button
                        type="button"
                        onClick={() => onViewCustomerInvoices(c.phone || c.name)}
                        title={isBn ? 'ইনভয়েস লিস্টে সব বিল দেখুন' : 'View All Bills in Invoice List'}
                        className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5 text-amber-400" />
                        <span>{isBn ? 'বিল' : 'Bills'}</span>
                      </button>
                    )}
                  </div>

                  {/* Actions Footer */}
                  <div className="mt-2.5 pt-2.5 border-t border-slate-800 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      {c.phone && (
                        <button
                          onClick={() => openWhatsApp(c.phone, c.name)}
                          title="WhatsApp"
                          className="p-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 transition cursor-pointer"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      )}
                      {onNavigateToPos && (
                        <button
                          onClick={() => onNavigateToPos(c.name, c.phone)}
                          title={isBn ? 'এই কাস্টমারের জন্য বিক্রয় করুন' : 'New POS Sale for Customer'}
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>{isBn ? 'বিক্রয়' : 'POS'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenReceiveAdvance(c)}
                        title="Receive Advance Deposit"
                        className="px-2 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                      >
                        <DollarSign className="w-3.5 h-3.5" />
                        <span>+ Advance</span>
                      </button>
                      {currentDue > 0 && onNavigateToDueBook && (
                        <button
                          onClick={() => onNavigateToDueBook(c.name)}
                          title={isBn ? 'বাকির খাতায় দেখুন' : 'View in Due Book'}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-medium flex items-center gap-1 transition cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          <span>{isBn ? 'বাকি' : 'Due'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenEditCustomer(c)}
                        title={isBn ? 'সম্পাদনা' : 'Edit'}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      {canDeleteRecords && entry.isRegistered && (
                        <button
                          onClick={() =>
                            setDeleteConfirmTarget({
                              type: 'customer',
                              id: c.id,
                              name: c.name,
                            })
                          }
                          title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* VIEW 2: PARTIES / SUPPLIERS TAB */}
      {/* ============================================================ */}
      {activeTab === 'parties' && (
        <div className="space-y-4">
          {filteredParties.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <Building2 className="w-12 h-12 text-slate-600 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-white">
                {searchQuery
                  ? isBn
                    ? 'কোন পার্টি বা সাপ্লায়ার খুঁজে পাওয়া যায়নি'
                    : 'No matching wholesale parties found'
                  : isBn
                  ? 'এখনও কোন পার্টি বা সাপ্লায়ার যোগ করা হয়নি'
                  : 'No wholesale parties recorded yet'}
              </h3>
              <p className="text-slate-400 text-sm mt-1 max-w-md mx-auto">
                {isBn
                  ? 'উপরে "+ নতুন পার্টি/সাপ্লায়ার যোগ" বাটনে ক্লিক করে হোলসেল বা ডিলার প্রোফাইল সংরক্ষণ করুন।'
                  : `Click "+ Add Wholesale Party" above to record wholesale vendors with ${getShopCountryLabels(settings).taxShort} & credit terms.`}
              </p>
              <button
                onClick={handleOpenAddParty}
                className="mt-4 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-sm font-medium transition"
              >
                + {isBn ? 'নতুন পার্টি যোগ করুন' : 'Add First Wholesale Party'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredParties.map(({ record: p, totalPurchased, billCount, currentPayable, consignmentCount, consignmentPendingPayable }) => (
                <div
                  key={p.id}
                  className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-5 shadow-lg transition-all flex flex-col justify-between group"
                >
                  <div>
                    {/* Header: Company Name, Category, Payable Indicator */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-white text-base group-hover:text-emerald-400 transition">
                            {p.name}
                          </h3>
                        </div>
                        {p.category && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 inline-block mt-1">
                            {p.category}
                          </span>
                        )}
                      </div>

                      {/* Payable Pill */}
                      {currentPayable > 0 ? (
                        <div className="text-right">
                          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" />
                            {formatCurrency(currentPayable, currency)}
                          </span>
                          <span className="text-[10px] text-amber-400/80 block mt-0.5">
                            {consignmentPendingPayable > 0
                              ? `${isBn ? 'পাওনা' : 'Payable'} (${isBn ? 'কনসাইনমেন্ট' : 'Consign.'}: ${formatCurrency(consignmentPendingPayable, currency)})`
                              : isBn ? 'পার্টি দেনা' : 'Payable Due'}
                          </span>
                        </div>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          {isBn ? 'পরিশোধিত' : 'Settled'}
                        </span>
                      )}
                    </div>

                    {/* Credentials & Details */}
                    <div className="mt-4 space-y-1.5 text-xs text-slate-300">
                      {p.contactPerson && (
                        <div className="flex items-center gap-2">
                          <Users className="w-3.5 h-3.5 text-slate-400" />
                          <span className="text-slate-300">{p.contactPerson}</span>
                        </div>
                      )}
                      {p.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span className="font-mono text-white">{p.phone}</span>
                        </div>
                      )}
                      {p.vatTrn && (
                        <div className="flex items-center gap-2 text-cyan-300 font-mono">
                          <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                          <span>{getShopCountryLabels(settings).taxShort}: {p.vatTrn}</span>
                        </div>
                      )}
                      {p.crNumber && (
                        <div className="flex items-center gap-2 text-slate-400 font-mono">
                          <span className="text-[10px] px-1 py-0.2 bg-slate-800 rounded">{getShopCountryLabels(settings).regShort}</span>
                          <span>{p.crNumber}</span>
                        </div>
                      )}
                      {p.paymentTerms && (
                        <div className="flex items-center gap-2 text-slate-400">
                          <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                          <span>{p.paymentTerms}</span>
                        </div>
                      )}
                    </div>

                    {/* Stats bar */}
                    <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-slate-800 text-center">
                      <div className="bg-slate-950/60 rounded-lg p-2 border border-slate-800/80">
                        <span className="text-[10px] text-slate-400 block">
                          {consignmentCount > 0 && billCount === 0
                            ? isBn ? 'কনসাইনমেন্ট' : 'Consignments'
                            : isBn ? 'মোট ক্রয় চালান' : 'Purchase Bills'}
                        </span>
                        <span className="text-sm font-semibold text-white">
                          {consignmentCount > 0 && billCount === 0 ? consignmentCount : billCount}
                          {consignmentCount > 0 && billCount > 0 ? ` (+${consignmentCount} csg)` : ''}
                        </span>
                      </div>
                      <div className="bg-slate-950/60 rounded-lg p-2 border border-slate-800/80">
                        <span className="text-[10px] text-slate-400 block">
                          {isBn ? 'মোট ক্রয় মূল্য' : 'Total Purchased'}
                        </span>
                        <span className="text-sm font-semibold text-teal-400">
                          {formatCurrency(totalPurchased, currency)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Footer */}
                  <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1">
                      {p.phone && (
                        <button
                          onClick={() => openWhatsApp(p.phone, p.name)}
                          title="WhatsApp"
                          className="p-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 transition"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      )}
                      {onNavigateToPurchases && (
                        <button
                          onClick={() => onNavigateToPurchases(p.name)}
                          title={isBn ? 'এই পার্টির থেকে স্টক ক্রয় চালান লিখুন' : 'New Purchase from Supplier'}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 text-xs font-medium flex items-center gap-1 transition"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>{isBn ? 'স্টক ক্রয়' : 'Restock'}</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenEditParty(p)}
                        title={isBn ? 'সম্পাদনা' : 'Edit'}
                        className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      {canDeleteRecords && (
                        <button
                          onClick={() =>
                            setDeleteConfirmTarget({
                              type: 'party',
                              id: p.id,
                              name: p.name,
                            })
                          }
                          title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                          className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ============================================================ */}
      {/* VIEW 3: LEDGER OVERVIEW / DUES & PAYABLES SUMMARY */}
      {/* ============================================================ */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Customer Dues (Receivables) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
                    <ArrowDownRight className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-base">
                      {isBn ? 'কাস্টমার পাওনা খাতা' : 'Customer Receivables'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {isBn ? 'দোকানের বাকি পাওনা টাকা' : 'Money customers owe your shop'}
                    </p>
                  </div>
                </div>
                <span className="text-lg font-bold text-rose-400">
                  {formatCurrency(totalCustomerReceivables, currency)}
                </span>
              </div>

              <div className="divide-y divide-slate-800 max-h-96 overflow-y-auto pr-1">
                {customerStats
                  .filter((c) => c.currentDue > 0)
                  .sort((a, b) => b.currentDue - a.currentDue)
                  .map(({ record: c, currentDue }) => (
                    <div key={c.id} className="py-3 flex items-center justify-between">
                      <div>
                        <p className="font-medium text-white text-sm">{c.name}</p>
                        <span className="text-xs text-slate-400 font-mono">{c.phone || 'No phone'}</span>
                      </div>
                      <div className="text-right flex items-center gap-3">
                        <span className="font-bold text-rose-400 text-sm">
                          {formatCurrency(currentDue, currency)}
                        </span>
                        {c.phone && (
                          <button
                            onClick={() => openWhatsApp(c.phone, c.name)}
                            className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                {customerStats.filter((c) => c.currentDue > 0).length === 0 && (
                  <div className="py-8 text-center text-slate-400 text-xs">
                    {isBn ? 'বর্তমানে কোন কাস্টমার বাকি নেই!' : 'No pending customer dues!'}
                  </div>
                )}
              </div>
            </div>

            {/* Party Payables */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <ArrowUpRight className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-base">
                      {isBn ? 'পার্টি দেনা খাতা' : 'Wholesale Party Payables'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {isBn ? 'সাপ্লায়ার ও পার্টিকে পরিশোধযোগ্য' : 'Money you owe to wholesale suppliers'}
                    </p>
                  </div>
                </div>
                <span className="text-lg font-bold text-amber-400">
                  {formatCurrency(totalPartyPayables, currency)}
                </span>
              </div>

              <div className="divide-y divide-slate-800 max-h-96 overflow-y-auto pr-1">
                {partyStats
                  .filter((p) => p.currentPayable > 0)
                  .sort((a, b) => b.currentPayable - a.currentPayable)
                  .map(({ record: p, currentPayable }) => (
                    <div key={p.id} className="py-3 flex items-center justify-between">
                      <div>
                        <p className="font-medium text-white text-sm">{p.name}</p>
                        <span className="text-xs text-slate-400">{p.phone || p.category || 'Wholesaler'}</span>
                      </div>
                      <div className="text-right flex items-center gap-3">
                        <span className="font-bold text-amber-400 text-sm">
                          {formatCurrency(currentPayable, currency)}
                        </span>
                        {p.phone && (
                          <button
                            onClick={() => openWhatsApp(p.phone, p.name)}
                            className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                {partyStats.filter((p) => p.currentPayable > 0).length === 0 && (
                  <div className="py-8 text-center text-slate-400 text-xs">
                    {isBn ? 'বর্তমানে কোন পার্টি দেনা নেই!' : 'No pending supplier payables!'}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Customer Advance Deposits History (Cloud Synced) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">
                    {isBn ? 'কাস্টমার অগ্রিম জমার ইতিহাস (Advance History)' : 'Customer Advance Deposits History'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {isBn
                      ? 'গ্রাহকদের নেওয়া সকল অগ্রিম জমার স্থায়ী ক্লাউড রেকর্ড'
                      : 'Permanent cloud-synced history of all customer advance deposits'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-base sm:text-lg font-bold text-emerald-400 font-mono">
                  {formatCurrency(
                    customerAdvances.reduce((sum, a) => sum + (Number(a.amount) || 0), 0),
                    currency
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => handleOpenReceiveAdvance()}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'নতুন অগ্রিম' : 'Receive Advance'}</span>
                </button>
              </div>
            </div>

            {customerAdvances.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-xs bg-slate-950/50 rounded-xl border border-slate-800/80">
                {isBn
                  ? 'এখনো কোনো অগ্রিম জমার ইতিহাস নেই।'
                  : 'No customer advance deposit history recorded yet.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[10px]">
                      <th className="py-2.5 px-3">{isBn ? 'তারিখ' : 'Date'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'রিসিট আইডি' : 'Receipt No'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'কাস্টমার' : 'Customer'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'মাধ্যম' : 'Method'}</th>
                      <th className="py-2.5 px-3">{isBn ? 'নোট' : 'Notes'}</th>
                      <th className="py-2.5 px-3 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                      {canDeleteRecords && onDeleteAdvance && <th className="py-2.5 px-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {[...customerAdvances]
                      .sort(
                        (a, b) =>
                          new Date(b.date || b.createdAt).getTime() -
                          new Date(a.date || a.createdAt).getTime()
                      )
                      .map((adv) => (
                        <tr key={adv.id} className="hover:bg-slate-800/40 transition">
                          <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap font-mono">
                            {formatDateTime(adv.date || adv.createdAt)}
                          </td>
                          <td className="py-2.5 px-3 text-cyan-300 font-mono font-semibold whitespace-nowrap">
                            {adv.receiptNo || adv.id}
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-white">{adv.customerName}</div>
                            {adv.customerPhone && (
                              <div className="text-[11px] text-slate-400 font-mono">{adv.customerPhone}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 font-medium">
                              {adv.paymentMethod}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-400 max-w-xs truncate">
                            {adv.notes || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-400 font-mono whitespace-nowrap">
                            {formatCurrency(adv.amount, currency)}
                          </td>
                          {canDeleteRecords && onDeleteAdvance && (
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => onDeleteAdvance(adv.id)}
                                title={isBn ? 'মুছে ফেলুন' : 'Delete Advance'}
                                className="p-1.5 rounded-lg hover:bg-rose-500/20 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 1: ADD / EDIT CUSTOMER */}
      {/* ============================================================ */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm overflow-y-auto overflow-x-hidden">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">
                    {editingCustomer
                      ? isBn
                        ? 'কাস্টমার প্রোফাইল সম্পাদনা'
                        : 'Edit Customer'
                      : isBn
                      ? 'নতুন কাস্টমার নিবন্ধন'
                      : 'Add New Customer'}
                  </h3>
                  <span className="text-xs text-slate-400">
                    {isBn ? 'গ্রাহকের যোগাযোগের তথ্য ও ক্রেডিট সীমা' : 'Customer profile & credit terms'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setShowCustomerModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomerSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {custFormError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span className="font-semibold">{custFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isBn ? 'কাস্টমারের নাম *' : 'Customer Full Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={custForm.name || ''}
                  onChange={(e) => setCustForm({ ...custForm, name: e.target.value })}
                  placeholder={isBn ? 'নাম লিখুন' : 'Enter customer full name (e.g. Ahmed Ali)'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'মোবাইল / WhatsApp *' : 'Mobile / WhatsApp *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={custForm.phone || ''}
                    onChange={(e) => setCustForm({ ...custForm, phone: e.target.value })}
                    placeholder="+973 3378 2356"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'কাস্টমার ধরন' : 'Customer Type'}
                  </label>
                  <select
                    value={custForm.customerType || 'Retail'}
                    onChange={(e) =>
                      setCustForm({
                        ...custForm,
                        customerType: e.target.value as any,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                  >
                    <option value="Retail">{isBn ? 'খুচরা (Retail)' : 'Retail'}</option>
                    <option value="Wholesale">{isBn ? 'পাইকারি (Wholesale)' : 'Wholesale'}</option>
                    <option value="VIP">{isBn ? 'ভিআইপি (VIP)' : 'VIP Customer'}</option>
                    <option value="Corporate">{isBn ? 'করপোরেট (Corporate)' : 'Corporate / Company'}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'CPR / CR নম্বর' : 'CPR or CR Number'}
                  </label>
                  <input
                    type="text"
                    value={custForm.cprOrCr || ''}
                    onChange={(e) => setCustForm({ ...custForm, cprOrCr: e.target.value })}
                    placeholder={isBn ? 'CPR / CR নম্বর' : 'Bahrain CPR or CR Number'}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'ইমেইল (ঐচ্ছিক)' : 'Email (Optional)'}
                  </label>
                  <input
                    type="email"
                    value={custForm.email || ''}
                    onChange={(e) => setCustForm({ ...custForm, email: e.target.value })}
                    placeholder="customer@email.com"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isBn ? 'ঠিকানা / এলাকা' : 'Address / City / Area'}
                </label>
                <input
                  type="text"
                  value={custForm.address || ''}
                  onChange={(e) => setCustForm({ ...custForm, address: e.target.value })}
                  placeholder={isBn ? 'ঠিকানা লিখুন' : 'e.g. Shop 12, Manama Souq, Bahrain'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'ক্রেডিট লিমিট (BHD)' : 'Credit Limit (BHD)'}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={custForm.creditLimit || ''}
                    onChange={(e) =>
                      setCustForm({
                        ...custForm,
                        creditLimit: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.000"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'প্রারম্ভিক বাকি (BHD)' : 'Opening Due Balance (BHD)'}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={custForm.openingBalance || ''}
                    onChange={(e) =>
                      setCustForm({
                        ...custForm,
                        openingBalance: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.000"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isBn ? 'নোট / মন্তব্য' : 'Notes / Remarks'}
                </label>
                <textarea
                  rows={2}
                  value={custForm.notes || ''}
                  onChange={(e) => setCustForm({ ...custForm, notes: e.target.value })}
                  placeholder={isBn ? 'বিশেষ কোনো নোট থাকলে লিখুন...' : 'Additional notes or remarks...'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-cyan-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCustomerModal(false)}
                  className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 text-sm font-medium transition"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 text-white rounded-xl text-sm font-medium shadow-lg shadow-cyan-500/20 transition active:scale-95"
                >
                  {editingCustomer
                    ? isBn
                      ? 'সংরক্ষণ করুন'
                      : 'Update Customer'
                    : isBn
                    ? 'কাস্টমার সংরক্ষণ করুন'
                    : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 2: ADD / EDIT PARTY / WHOLESALER */}
      {/* ============================================================ */}
      {showPartyModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm overflow-y-auto overflow-x-hidden">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">
                    {editingParty
                      ? isBn
                        ? 'পার্টি / সাপ্লায়ার তথ্য সম্পাদন'
                        : 'Edit Wholesale Party'
                      : isBn
                      ? 'নতুন পার্টি / সাপ্লায়ার যোগ'
                      : 'Add Wholesale Party'}
                  </h3>
                  <span className="text-xs text-slate-400">
                    {isBn ? 'হোলসেলার / ডিলার প্রোফাইল ও ভ্যাট তথ্য' : 'Wholesale vendor credentials & credit terms'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setShowPartyModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePartySubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {partyFormError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span className="font-semibold">{partyFormError}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isBn ? 'কোম্পানি / পার্টি নাম *' : 'Company / Wholesaler Name *'}
                </label>
                <input
                  type="text"
                  required
                  value={partyForm.name || ''}
                  onChange={(e) => setPartyForm({ ...partyForm, name: e.target.value })}
                  placeholder={isBn ? 'কোম্পানির নাম লিখুন' : 'e.g. Apple Middle East W.L.L / Star Telecom'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'যোগাযোগকারী ব্যক্তি' : 'Contact Person'}
                  </label>
                  <input
                    type="text"
                    value={partyForm.contactPerson || ''}
                    onChange={(e) => setPartyForm({ ...partyForm, contactPerson: e.target.value })}
                    placeholder={isBn ? 'ব্যক্তির নাম' : 'Manager / Sales Rep'}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'ফোন / WhatsApp *' : 'Phone / WhatsApp *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={partyForm.phone || ''}
                    onChange={(e) => setPartyForm({ ...partyForm, phone: e.target.value })}
                    placeholder="+973 1722 0000"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn
                      ? getShopCountryLabels(settings).taxShort
                      : getShopCountryLabels(settings).isBD
                      ? 'Bangladesh VAT BIN (13 digits)'
                      : 'Bahrain VAT TRN (15 digits)'}
                  </label>
                  <input
                    type="text"
                    value={partyForm.vatTrn || ''}
                    onChange={(e) => setPartyForm({ ...partyForm, vatTrn: e.target.value })}
                    placeholder={getShopCountryLabels(settings).taxPlaceholder}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? getShopCountryLabels(settings).regLabelBn : getShopCountryLabels(settings).regLabelEn}
                  </label>
                  <input
                    type="text"
                    value={partyForm.crNumber || ''}
                    onChange={(e) => setPartyForm({ ...partyForm, crNumber: e.target.value })}
                    placeholder={getShopCountryLabels(settings).regPlaceholder}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'পণ্য ক্যাটাগরি' : 'Dealing Category'}
                  </label>
                  <input
                    type="text"
                    value={partyForm.category || ''}
                    onChange={(e) => setPartyForm({ ...partyForm, category: e.target.value })}
                    placeholder={isBn ? 'ক্যাটাগরি' : 'e.g. Smartphones, Spare Parts, Accessories'}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'পেমেন্ট শর্ত' : 'Payment Terms'}
                  </label>
                  <select
                    value={partyForm.paymentTerms || 'Due on Receipt'}
                    onChange={(e) => setPartyForm({ ...partyForm, paymentTerms: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  >
                    <option value="Due on Receipt">{isBn ? 'নগদ (Due on Receipt)' : 'Due on Receipt'}</option>
                    <option value="Net 7 Days">{isBn ? '৭ দিন (Net 7 Days)' : 'Net 7 Days'}</option>
                    <option value="Net 15 Days">{isBn ? '১৫ দিন (Net 15 Days)' : 'Net 15 Days'}</option>
                    <option value="Net 30 Days">{isBn ? '৩০ দিন (Net 30 Days)' : 'Net 30 Days'}</option>
                    <option value="Cash on Delivery">{isBn ? 'ক্যাশ অন ডেলিভারি (COD)' : 'Cash on Delivery'}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'প্রারম্ভিক দেনা (BHD)' : 'Opening Payable Due (BHD)'}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={partyForm.openingPayable || ''}
                    onChange={(e) =>
                      setPartyForm({
                        ...partyForm,
                        openingPayable: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.000"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {isBn ? 'অফিস / গুদাম ঠিকানা' : 'Office / Warehouse Address'}
                  </label>
                  <input
                    type="text"
                    value={partyForm.address || ''}
                    onChange={(e) => setPartyForm({ ...partyForm, address: e.target.value })}
                    placeholder={isBn ? 'ঠিকানা লিখুন' : 'Manama, Bahrain'}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {isBn ? 'নোট / মন্তব্য' : 'Notes / Remarks'}
                </label>
                <textarea
                  rows={2}
                  value={partyForm.notes || ''}
                  onChange={(e) => setPartyForm({ ...partyForm, notes: e.target.value })}
                  placeholder={isBn ? 'সাপ্লায়ার সম্পর্কিত তথ্য...' : 'Delivery terms, contact hours, or remarks...'}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowPartyModal(false)}
                  className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 text-sm font-medium transition"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-sm font-medium shadow-lg shadow-emerald-500/20 transition active:scale-95"
                >
                  {editingParty
                    ? isBn
                      ? 'সংরক্ষণ করুন'
                      : 'Update Wholesale Party'
                    : isBn
                    ? 'পার্টি সংরক্ষণ করুন'
                    : 'Save Wholesale Party'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* CONFIRM DELETE MODAL */}
      {/* ============================================================ */}
      {/* ============================================================ */}
      {/* MODAL 4: RECEIVE CUSTOMER ADVANCE DEPOSIT */}
      {/* ============================================================ */}
      {showAdvanceModal && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto overflow-x-hidden">
          <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">
                    Receive Customer Advance Deposit
                  </h3>
                  <span className="text-xs text-slate-400">
                    Record upfront deposit or pre-order balance from customer
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanceModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Customer Name <span className="text-emerald-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={advanceForm.customerName}
                    onChange={(e) =>
                      setAdvanceForm({ ...advanceForm, customerName: e.target.value })
                    }
                    placeholder="e.g. Mohammad Ali"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Mobile / Phone Number <span className="text-emerald-400">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={advanceForm.customerPhone}
                    onChange={(e) =>
                      setAdvanceForm({ ...advanceForm, customerPhone: e.target.value })
                    }
                    placeholder="e.g. 34392298"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Quick Matching Existing Customers Dropdown / Suggestion */}
              {customers.length > 0 && !advanceForm.customerPhone && (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Or select an existing customer:
                  </label>
                  <select
                    onChange={(e) => {
                      const selected = customers.find((c) => c.id === e.target.value);
                      if (selected) {
                        setAdvanceForm({
                          ...advanceForm,
                          customerName: selected.name,
                          customerPhone: selected.phone || '',
                        });
                      }
                    }}
                    defaultValue=""
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-emerald-500"
                  >
                    <option value="" disabled>
                      -- Choose Existing Customer --
                    </option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.phone || 'No phone'}) - Current Advance: {formatCurrency(c.advanceBalance || 0, currency)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Advance Amount ({currency}) <span className="text-emerald-400">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={advanceForm.amount}
                    onChange={(e) =>
                      setAdvanceForm({ ...advanceForm, amount: e.target.value })
                    }
                    placeholder="e.g. 25.000"
                    className="w-full bg-slate-950 border border-emerald-500/50 rounded-xl px-3.5 py-2.5 text-base text-emerald-400 font-mono font-bold focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={advanceForm.paymentMethod}
                    onChange={(e) =>
                      setAdvanceForm({
                        ...advanceForm,
                        paymentMethod: e.target.value as PaymentMethod,
                      })
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="Cash">{isBn ? 'নগদ ক্যাশ' : 'Cash'}</option>
                    <option value="BenefitPay">{isBn ? 'বেনিফিট পে (BenefitPay)' : 'BenefitPay'}</option>
                    <option value="Card">{isBn ? 'ডেবিট/ক্রেডিট কার্ড' : 'Card (Debit / Credit)'}</option>
                    <option value="Bank Transfer">{isBn ? 'ব্যাংক ট্রান্সফার (Fawri / IBAN)' : 'Bank Transfer (Fawri / IBAN)'}</option>
                    <option value="Online">{isBn ? 'অনলাইন পেমেন্ট' : 'Online Payment'}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Deposit Date
                </label>
                <input
                  type="date"
                  value={advanceForm.date}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, date: e.target.value })}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white font-mono focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Notes / Reference (Optional)
                </label>
                <textarea
                  rows={2}
                  value={advanceForm.notes}
                  onChange={(e) => setAdvanceForm({ ...advanceForm, notes: e.target.value })}
                  placeholder="e.g. Advance deposit for booking iPhone 16 Pro Max 256GB"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAdvanceModal(false)}
                  className="px-4 py-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 text-sm font-medium transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveAdvance}
                  className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-green-500 hover:from-emerald-500 hover:to-green-400 text-white rounded-xl text-sm font-bold shadow-lg shadow-emerald-500/20 transition active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Receive &amp; Save Advance</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto overflow-x-hidden">
          <div className="bg-slate-900 border border-rose-500/30 rounded-2xl w-full max-w-md p-6 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20 flex items-center justify-center mx-auto mb-4">
              <Trash2 className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-white">
              {isBn ? 'মুছে ফেলার নিশ্চিতকরণ' : 'Confirm Deletion'}
            </h3>
            <p className="text-slate-400 text-sm mt-2">
              {isBn
                ? `আপনি কি নিশ্চিত যে "${deleteConfirmTarget.name}" মুছে ফেলতে চান?`
                : `Are you sure you want to remove "${deleteConfirmTarget.name}"?`}
            </p>
            <div className="flex items-center justify-center gap-3 mt-6">
              <button
                onClick={() => setDeleteConfirmTarget(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-sm font-medium transition"
              >
                {isBn ? 'না, বাতিল' : 'Cancel'}
              </button>
              <button
                onClick={handleConfirmDelete}
                className="px-5 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-sm font-medium shadow-lg shadow-rose-600/30 transition"
              >
                {isBn ? 'হ্যাঁ, মুছে ফেলুন' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL 5: CUSTOMER FULL DETAILS, HISTORY & PDF STATEMENT */}
      {/* ============================================================ */}
      {selectedCustomerEntry && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-bold text-white">{selectedCustomerEntry.record.name}</h3>
                  {selectedCustomerEntry.record.customerType && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                      {selectedCustomerEntry.record.customerType}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 mt-1">
                  {selectedCustomerEntry.record.phone && (
                    <span className="font-mono text-slate-200 flex items-center gap-1">
                      <Phone className="w-3 h-3 text-cyan-400" />
                      {selectedCustomerEntry.record.phone}
                    </span>
                  )}
                  {selectedCustomerEntry.record.cprOrCr && (
                    <span className="font-mono">CPR/CR: {selectedCustomerEntry.record.cprOrCr}</span>
                  )}
                  {selectedCustomerEntry.record.address && (
                    <span>• {selectedCustomerEntry.record.address}</span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {onViewCustomerInvoices && selectedCustomerEntry.invoiceCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const q =
                        selectedCustomerEntry.record.phone || selectedCustomerEntry.record.name;
                      setSelectedCustomerKey(null);
                      onViewCustomerInvoices(q);
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5 text-amber-400" />
                    <span>{isBn ? 'ইনভয়েস লিস্টে দেখুন' : 'Search All Bills'}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isGeneratingPdf}
                  onClick={() => handleDownloadCustomerPdf(selectedCustomerEntry)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-bold shadow-lg shadow-cyan-500/20 flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isGeneratingPdf
                      ? 'Generating PDF...'
                      : isBn
                      ? 'সম্পূর্ণ হিস্টরি PDF ডাউনলোড'
                      : 'Download Statement PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadCustomerExcel(selectedCustomerEntry)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/20 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>{isBn ? 'Excel (.xlsx)' : 'Download Excel (.xlsx)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCustomerKey(null)}
                  className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* KPI Summary Row */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 p-4 bg-slate-950/40 border-b border-slate-800">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                <span className="text-[10px] text-slate-400 block">
                  {isBn ? 'মোট বিল' : 'Invoices'}
                </span>
                <span className="text-base font-bold text-white">
                  {selectedCustomerEntry.invoiceCount}
                </span>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                <span className="text-[10px] text-slate-400 block">
                  {isBn ? 'ক্রয়কৃত পিস' : 'Pcs Bought'}
                </span>
                <span className="text-base font-bold text-cyan-400">
                  {selectedCustomerEntry.totalPurchasedPcs} pcs
                </span>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                <span className="text-[10px] text-slate-400 block">
                  {isBn ? 'রিটার্ন পিস' : 'Returned Pcs'}
                </span>
                <span className="text-base font-bold text-amber-400">
                  {selectedCustomerEntry.totalReturnedPcs} pcs
                </span>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                <span className="text-[10px] text-slate-400 block">
                  {isBn ? 'মোট ক্রয়' : 'Total Purchased'}
                </span>
                <span className="text-sm font-bold text-emerald-400 font-mono">
                  {formatCurrency(selectedCustomerEntry.totalSpent, currency)}
                </span>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                <span className="text-[10px] text-slate-400 block">
                  {isBn ? 'মোট পরিশোধ' : 'Total Paid'}
                </span>
                <span className="text-sm font-bold text-sky-400 font-mono">
                  {formatCurrency(selectedCustomerEntry.totalPaid, currency)}
                </span>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-2.5">
                <span className="text-[10px] text-slate-400 block">
                  {selectedCustomerEntry.currentDue > 0
                    ? isBn
                      ? 'বাকি পাওনা'
                      : 'Remaining Due'
                    : isBn
                    ? 'অগ্রিম ব্যালেন্স'
                    : 'Advance Bal.'}
                </span>
                <span
                  className={`text-sm font-bold font-mono ${
                    selectedCustomerEntry.currentDue > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {selectedCustomerEntry.currentDue > 0
                    ? formatCurrency(selectedCustomerEntry.currentDue, currency)
                    : formatCurrency(selectedCustomerEntry.record.advanceBalance || 0, currency)}
                </span>
              </div>
            </div>

            {/* Sub-Tabs inside Customer Details */}
            <div className="px-4 pt-3 border-b border-slate-800 flex items-center gap-2 bg-slate-900">
              <button
                type="button"
                onClick={() => setDetailTab('purchases')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                  detailTab === 'purchases'
                    ? 'border-cyan-400 text-cyan-300 bg-slate-800/50'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>
                  {isBn ? 'ক্রয় হিস্টরি' : 'Purchase History'} ({selectedCustomerEntry.invoicesList.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('returns')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                  detailTab === 'returns'
                    ? 'border-amber-400 text-amber-300 bg-slate-800/50'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {isBn ? 'রিটার্ন হিস্টরি' : 'Returns & Cancelled'} ({selectedCustomerEntry.returnEvents.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('ledger')}
                className={`px-3.5 py-2 text-xs font-bold rounded-t-xl border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                  detailTab === 'ledger'
                    ? 'border-emerald-400 text-emerald-300 bg-slate-800/50'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>
                  {isBn ? 'অগ্রিম ও বাকি খাতা' : 'Advances & Manual Dues'} (
                  {selectedCustomerEntry.advanceHistory.length + selectedCustomerEntry.manualDues.length})
                </span>
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {detailTab === 'purchases' && (
                <>
                  {selectedCustomerEntry.invoicesList.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-sm bg-slate-950/50 rounded-xl border border-slate-800">
                      {isBn
                        ? 'এই কাস্টমারের নামে এখনও কোনো ক্রয় বিল পাওয়া যায়নি।'
                        : 'No sales invoices recorded yet for this customer.'}
                    </div>
                  ) : (
                    selectedCustomerEntry.invoicesList.map((inv) => {
                      const invPaid =
                        typeof inv.paidAmount === 'number'
                          ? inv.paidAmount
                          : inv.paymentStatus === 'Paid'
                          ? inv.total
                          : 0;
                      const invDue = Math.max(0, +(inv.total - invPaid).toFixed(3));
                      const invPcs = (inv.items || []).reduce(
                        (s, it) => s + Math.max(0, Number(it.quantity) || 0),
                        0
                      );
                      return (
                        <div
                          key={inv.id}
                          className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
                            <div className="flex items-center gap-2.5 flex-wrap">
                              <span className="font-mono font-bold text-cyan-400 text-sm">
                                {inv.id}
                              </span>
                              <span className="text-xs text-slate-400 flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                {formatDateTime(inv.date)}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[11px] font-semibold">
                                {invPcs} pcs
                              </span>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                  inv.paymentStatus === 'Paid'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : inv.paymentStatus === 'Partial'
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                                }`}
                              >
                                {inv.paymentStatus} • {inv.paymentMethod}
                              </span>
                              <span className="font-mono font-bold text-white text-sm">
                                {formatCurrency(inv.total, currency)}
                              </span>
                              {invDue > 0 && (
                                <span className="text-xs font-mono text-rose-400 font-semibold">
                                  (Due: {formatCurrency(invDue, currency)})
                                </span>
                              )}
                              {onViewInvoice && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedCustomerKey(null);
                                    onViewInvoice(inv);
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  Open Bill
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {(inv.items || []).map((item, idx) => (
                              <div
                                key={`${inv.id}-it-${idx}`}
                                className="flex items-start justify-between gap-2 text-xs text-slate-300 bg-slate-900/70 px-3 py-2 rounded-lg"
                              >
                                <div>
                                  <span className="font-semibold text-white">{item.productName}</span>
                                  {item.imeis && item.imeis.length > 0 && (
                                    <span className="block text-[10px] font-mono text-slate-400 mt-0.5">
                                      IMEI: {item.imeis.join(', ')}
                                    </span>
                                  )}
                                  {item.warranty && (
                                    <span className="block text-[10px] text-cyan-400/80">
                                      Warranty: {item.warranty}
                                    </span>
                                  )}
                                </div>
                                <div className="text-right font-mono shrink-0">
                                  <span className="text-slate-200 font-semibold">
                                    {item.quantity} pc × {formatCurrency(item.sellPrice, currency)}
                                  </span>
                                  <span className="block text-emerald-400 font-bold">
                                    {formatCurrency(item.lineTotal, currency)}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {detailTab === 'returns' && (
                <>
                  {selectedCustomerEntry.returnEvents.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-sm bg-slate-950/50 rounded-xl border border-slate-800">
                      {isBn
                        ? 'এই কাস্টমারের কোনো রিটার্ন বা বাতিলকৃত বিল পাওয়া যায়নি।'
                        : 'No returns or cancelled stock entries found for this customer.'}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {selectedCustomerEntry.returnEvents.map((ret) => (
                        <div
                          key={ret.id}
                          className="bg-slate-950/70 border border-amber-500/25 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white text-sm">{ret.itemName}</span>
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[11px] font-semibold">
                                {ret.qtyReturned} pc returned
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                              Ref: <span className="font-mono text-slate-200">{ret.referenceId}</span> •{' '}
                              {formatDateTime(ret.date)}
                            </div>
                            <div className="text-xs text-slate-400 mt-0.5">{ret.reason}</div>
                          </div>
                          <div className="font-mono font-bold text-amber-300 text-sm">
                            {formatCurrency(ret.amount, currency)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {detailTab === 'ledger' && (
                <div className="space-y-3">
                  {selectedCustomerEntry.advanceHistory.length === 0 &&
                  selectedCustomerEntry.manualDues.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-sm bg-slate-950/50 rounded-xl border border-slate-800">
                      {isBn
                        ? 'কোনো অগ্রিম জমা বা ম্যানুয়াল বাকি রেকর্ড নেই।'
                        : 'No advance deposits or manual due entries recorded.'}
                    </div>
                  ) : (
                    <>
                      {selectedCustomerEntry.advanceHistory.map((adv) => (
                        <div
                          key={adv.id}
                          className="bg-slate-950/70 border border-emerald-500/25 rounded-xl p-3.5 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] font-bold">
                                Advance Deposit
                              </span>
                              <span className="font-mono text-xs text-slate-300">
                                {adv.receiptNo || adv.id}
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                              {formatDateTime(adv.date)} • {adv.paymentMethod}
                              {adv.notes ? ` • ${adv.notes}` : ''}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-emerald-400 text-sm">
                            +{formatCurrency(adv.amount, currency)}
                          </span>
                        </div>
                      ))}
                      {selectedCustomerEntry.manualDues.map((due) => (
                        <div
                          key={due.id}
                          className="bg-slate-950/70 border border-rose-500/25 rounded-xl p-3.5 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[11px] font-bold">
                                Manual Due ({due.status})
                              </span>
                              <span className="font-mono text-xs text-slate-300">{due.id}</span>
                            </div>
                            <div className="text-xs text-slate-400 mt-1">
                              {formatDateTime(due.date)} • {due.description}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-rose-400 text-sm">
                            {formatCurrency(due.dueAmount, currency)}
                          </span>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
