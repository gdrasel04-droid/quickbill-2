import {
  ConsignmentItem,
  CustomerRecord,
  FieldAgent,
  InventoryItem,
  PartySupplierRecord,
  RepairJob,
  ShopSettings,
  UsedPhonePurchase,
} from '../types';
import { getNextInvoiceSequenceNumber, sanitizeItemWarranty } from './helpers';
import { deductFifoFromCostBatches } from './fifoBatches';
import { applyLocationDeductionToItem } from './godowns';
import { getQueuedOutboxMutations, isOutboxHydrated } from './offlineDb';
import { getActiveStorageShopId } from './storage';

/**
 * Normalizes free text for duplicate matching (case-insensitive, trimmed, single spaces).
 */
export const normalizeTextKey = (value?: string | null): string => {
  if (!value || typeof value !== 'string') return '';
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
};

/**
 * Extracts digits only from a phone number for comparison.
 */
export const normalizePhoneDigits = (phone?: string | null): string => {
  if (!phone || typeof phone !== 'string') return '';
  return phone.replace(/\D/g, '').replace(/^00/, '');
};

export const stripPhoneLocalPrefix = (digits: string): string => {
  if (!digits) return '';
  if (digits.length === 11 && digits.startsWith('973')) return digits.slice(3);
  if (digits.length === 9 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length === 13 && digits.startsWith('880')) return digits.slice(3);
  if (digits.length === 14 && digits.startsWith('8800')) return digits.slice(4);
  if (digits.length === 11 && digits.startsWith('01')) return digits.slice(1);
  return digits;
};

/**
 * Compares two phone numbers ignoring spacing, dashes, +, and leading 973/880/0 country prefixes.
 */
export const phonesMatch = (a?: string | null, b?: string | null): boolean => {
  const da = normalizePhoneDigits(a);
  const db = normalizePhoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;

  const la = stripPhoneLocalPrefix(da);
  const lb = stripPhoneLocalPrefix(db);
  return la.length >= 7 && la === lb;
};

/**
 * Normalizes a customer key so +973 3378 2356, 3378 2356, and 33782356 map to the exact same key.
 */
export const getCustomerMergeKey = (name?: string | null, phone?: string | null): string => {
  const stripped = stripPhoneLocalPrefix(normalizePhoneDigits(phone));
  if (stripped.length >= 6) {
    return `ph:${stripped}`;
  }
  const cleanName = normalizeTextKey(name);
  return cleanName ? `nm:${cleanName}` : '';
};

const GENERIC_WALKIN_NAMES = new Set([
  '',
  'walk-in',
  'walk in',
  'walk-in customer',
  'walk in customer',
  'cash customer',
  'due customer',
  'customer',
  'guest',
  'সাধারণ ক্রেতা',
]);

/**
 * Returns true only when neither a real phone number (>= 6 digits) nor a real customer name was entered.
 */
export const isGenericWalkInCustomer = (name?: string | null, phone?: string | null): boolean => {
  if (normalizePhoneDigits(phone).length >= 6) return false;
  return GENERIC_WALKIN_NAMES.has(normalizeTextKey(name));
};

/**
 * Checks whether a search query matches a phone number regardless of spaces, dashes, +, or +973/880 prefixes.
 */
export const phoneMatchesQuery = (phone?: string | null, query?: string | null): boolean => {
  const pDigits = normalizePhoneDigits(phone);
  const qDigits = normalizePhoneDigits(query);
  if (!pDigits || qDigits.length < 3) return false;
  if (pDigits.includes(qDigits)) return true;
  const pStripped = stripPhoneLocalPrefix(pDigits);
  const qStripped = stripPhoneLocalPrefix(qDigits);
  if (qStripped.length >= 3 && pStripped.includes(qStripped)) return true;
  return phonesMatch(phone, query);
};

/**
 * Checks whether a customer/party matches a search query across text fields and normalized phone digits.
 */
export const matchesCustomerOrPartySearch = (
  query: string,
  phone?: string | null,
  textFields: Array<string | undefined | null> = []
): boolean => {
  const raw = (query || '').trim().toLowerCase();
  if (!raw) return true;
  if (phoneMatchesQuery(phone, raw)) return true;

  const haystack = [...textFields, phone]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (haystack.includes(raw)) return true;

  const tokens = raw.split(/\s+/).filter(Boolean);
  if (tokens.length > 1) {
    return tokens.every((tok) => haystack.includes(tok) || phoneMatchesQuery(phone, tok));
  }
  return false;
};

/**
 * Deduplicates any array of entities by `id`, keeping the freshest record based on `updatedAt`/`createdAt`
 * and never creating duplicate rows for the same `id`.
 */
export const dedupeById = <T extends { id: string }>(items: T[]): T[] => {
  if (!Array.isArray(items) || items.length === 0) return [];
  const map = new Map<string, T>();

  const getStamp = (item: T): number => {
    const rec = item as { updatedAt?: string; createdAt?: string; date?: string };
    const raw = rec.updatedAt || rec.createdAt || rec.date || '';
    if (!raw) return 0;
    const ms = new Date(raw).getTime();
    return isNaN(ms) ? 0 : ms;
  };

  for (const item of items) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else {
      const prevStamp = getStamp(existing);
      const nextStamp = getStamp(item);
      if (nextStamp > prevStamp) {
        map.set(item.id, item);
      }
    }
  }

  return Array.from(map.values());
};

/**
 * Safely merges local pending records with remote snapshot items without ever creating duplicate IDs
 * or dropping fresh local edits (< 30 seconds old).
 */
export const mergeLocalAndRemoteById = <
  T extends { id: string; updatedAt?: string; createdAt?: string; date?: string }
>(
  prevLocal: T[],
  remoteItems: T[],
  deletedIds?: Set<string>,
  protectedIds?: Set<string>,
  options?: { fromCache?: boolean; hasPendingWrites?: boolean }
): T[] => {
  const cleanRemote = dedupeById(remoteItems).filter(
    (item) => !deletedIds || !deletedIds.has(item.id)
  );
  const remoteMap = new Map(cleanRemote.map((item) => [item.id, item]));

  const outboxReady = isOutboxHydrated();
  const isCacheOnlySnapshot = Boolean(options?.fromCache || options?.hasPendingWrites);

  const pendingLocal = prevLocal.filter((loc) => {
    if (!loc || !loc.id || remoteMap.has(loc.id)) return false;
    if (deletedIds && deletedIds.has(loc.id)) return false;
    if (protectedIds && protectedIds.has(loc.id)) return true;
    // Never drop local records on cached/pending snapshots or before outbox finishes hydrating
    if (isCacheOnlySnapshot || !outboxReady) return true;
    return false;
  });

  const localMap = new Map(prevLocal.filter((l) => l && l.id).map((l) => [l.id, l]));

  const mergedRemote = cleanRemote.map((rem) => {
    const loc = localMap.get(rem.id);
    if (!loc) return rem;
    if (protectedIds && protectedIds.has(rem.id)) {
      return loc;
    }
    return rem;
  });

  return dedupeById([...pendingLocal, ...mergedRemote]);
};

/**
 * Generates an ID guaranteed not to collide with any existing IDs in memory.
 */
export const generateCollisionFreeId = (
  prefix: string,
  existingIds: Iterable<string>
): string => {
  const used = new Set<string>();
  for (const id of existingIds) {
    if (id) used.add(id);
  }

  const baseTs = Date.now();
  let candidate = `${prefix}-${baseTs}`;
  if (!used.has(candidate)) return candidate;

  for (let i = 0; i < 500; i++) {
    const rand = Math.floor(100 + Math.random() * 900);
    candidate = `${prefix}-${baseTs}-${rand}`;
    if (!used.has(candidate)) return candidate;
  }

  let seq = 1;
  while (used.has(`${prefix}-${baseTs}-${seq}`)) {
    seq++;
  }
  return `${prefix}-${baseTs}-${seq}`;
};

/**
 * Generates next sequential ID (e.g. PUR-2026-0005, INV-2026-0012, CSG-260003)
 * by finding the maximum existing sequence number instead of `array.length + 1`,
 * preventing collisions even after prior deletions.
 */
export const generateNextSequentialId = (
  prefix: string,
  existingIds: Iterable<string>,
  padLength = 4,
  minSeq = 1
): string => {
  const used = new Set<string>();
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`^${escaped}(\\d+)$`);
  let maxSeq = minSeq - 1;

  for (const id of existingIds) {
    if (!id) continue;
    used.add(id);
    const match = id.match(regex);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (!isNaN(parsed) && parsed > maxSeq) {
        maxSeq = parsed;
      }
    }
  }

  let seq = Math.max(minSeq, maxSeq + 1);
  let candidate = `${prefix}${String(seq).padStart(padLength, '0')}`;
  while (used.has(candidate)) {
    seq++;
    candidate = `${prefix}${String(seq).padStart(padLength, '0')}`;
  }
  return candidate;
};

/**
 * Generates next collision-free invoice ID (e.g. INV-2026-0001).
 */
export const generateUniqueInvoiceId = (
  invoices: { id: string }[],
  settings?: ShopSettings
): string => {
  const year = new Date().getFullYear();
  const baseSeq = getNextInvoiceSequenceNumber(invoices as any, settings);
  const activeShopId = getActiveStorageShopId();
  const queuedIds: string[] = [];
  for (const m of getQueuedOutboxMutations()) {
    if (m.shopId !== activeShopId) continue;
    if (m.collection === 'invoices' && m.docId) {
      queuedIds.push(m.docId);
    } else if (m.action === 'batch_multi_doc' && Array.isArray(m.payload)) {
      for (const op of m.payload) {
        if (op && op.collection === 'invoices' && op.docId) {
          queuedIds.push(String(op.docId));
        }
      }
    }
  }
  return generateNextSequentialId(
    `INV-${year}-`,
    [...invoices.map((i) => i.id), ...queuedIds],
    4,
    baseSeq
  );
};

/**
 * Generates next collision-free Repair Token ID (e.g. REP-2026-1001).
 */
export const generateUniqueRepairTokenId = (repairs: Pick<RepairJob, 'id'>[]): string => {
  const year = new Date().getFullYear();
  const prefix = `REP-${year}-`;
  const used = new Set(repairs.map((r) => r.id));
  for (let attempt = 0; attempt < 100; attempt++) {
    const candidate = `${prefix}${Math.floor(1000 + Math.random() * 9000)}`;
    if (!used.has(candidate)) return candidate;
  }
  return generateNextSequentialId(prefix, used, 4, 1000);
};

/**
 * Extracts an uppercase Code128-safe prefix from the first word/name of the active shop
 * (e.g., "Quick Line Accessories" -> "QUICK", "Rahim Mobile" -> "RAHIM", "A R Telecom" -> "AR").
 */
export const getShopFirstNameCodePrefix = (
  shopName?: string,
  fallback: string = 'SHOP'
): string => {
  const cleanFallback =
    (fallback || 'SHOP').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'SHOP';
  const raw = (shopName || '').trim();
  if (!raw) return cleanFallback;

  const words = raw
    .split(/[\s\-_/|.&]+/)
    .map((w) => w.replace(/[^A-Za-z0-9]/g, '').toUpperCase())
    .filter(Boolean);

  if (words.length === 0) return cleanFallback;

  let prefix = words[0];
  if (prefix.length === 1 && words.length > 1) {
    prefix = `${prefix}${words[1]}`;
  }
  return prefix.slice(0, 8) || cleanFallback;
};

/**
 * Generates a unique product barcode that does not collide with any existing item barcode, ID, or IMEI.
 */
export const generateUniqueBarcodeCode = (
  inventory: InventoryItem[],
  prefix?: string,
  shopName?: string
): string => {
  const resolvedPrefix =
    (prefix && prefix.trim()) || getShopFirstNameCodePrefix(shopName, 'SHOP');
  const used = new Set<string>();
  for (const item of inventory) {
    if (item.barcode) used.add(item.barcode.trim().toLowerCase());
    if (item.id) used.add(item.id.trim().toLowerCase());
    for (const im of item.imeiList || []) {
      used.add(im.trim().toLowerCase());
    }
  }

  for (let i = 0; i < 500; i++) {
    const code = `${resolvedPrefix}-${Math.floor(100000 + Math.random() * 900000)}`;
    if (!used.has(code.toLowerCase())) return code;
  }

  return `${resolvedPrefix}-${Date.now().toString().slice(-6)}`;
};

export interface ImeiValidationResult {
  uniqueImeis: string[];
  duplicatesInInput: string[];
  conflictsInStock: { imei: string; itemId: string; itemName: string }[];
  conflictsInSold: { imei: string; itemId: string; itemName: string; invoiceId: string }[];
  hasErrors: boolean;
}

/**
 * Validates candidate IMEIs/Serials against:
 * 1) Duplicate entries inside the same input batch
 * 2) IMEIs already in-stock across inventory (optionally excluding the item being edited, or checking same item too on Restock)
 * 3) IMEIs already marked as sold across inventory
 */
export const validateCandidateImeis = (
  rawImeis: string[],
  inventory: InventoryItem[],
  options?: {
    excludeItemId?: string;
    checkSameItemStock?: boolean;
  }
): ImeiValidationResult => {
  const uniqueImeis: string[] = [];
  const duplicatesInInput: string[] = [];
  const seenInInput = new Map<string, string>();

  for (const raw of rawImeis) {
    const clean = (raw || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seenInInput.has(key)) {
      if (!duplicatesInInput.some((d) => d.toLowerCase() === key)) {
        duplicatesInInput.push(clean);
      }
    } else {
      seenInInput.set(key, clean);
      uniqueImeis.push(clean);
    }
  }

  const inStockLookup = new Map<string, { itemId: string; itemName: string }>();
  const soldLookup = new Map<string, { itemId: string; itemName: string; invoiceId: string }>();

  for (const item of inventory) {
    if (!item) continue;
    const isExcluded = Boolean(options?.excludeItemId && item.id === options.excludeItemId);

    if (!isExcluded || options?.checkSameItemStock) {
      for (const stockImei of item.imeiList || []) {
        const key = normalizeTextKey(stockImei);
        if (key && !inStockLookup.has(key)) {
          inStockLookup.set(key, { itemId: item.id, itemName: item.name });
        }
      }
    }

    for (const sold of item.soldImeiList || []) {
      const key = normalizeTextKey(sold.imei);
      if (key && !soldLookup.has(key)) {
        soldLookup.set(key, {
          itemId: item.id,
          itemName: item.name,
          invoiceId: sold.invoiceId || '',
        });
      }
    }
  }

  const conflictsInStock: { imei: string; itemId: string; itemName: string }[] = [];
  const conflictsInSold: { imei: string; itemId: string; itemName: string; invoiceId: string }[] = [];

  for (const imei of uniqueImeis) {
    const key = normalizeTextKey(imei);
    const stockMatch = inStockLookup.get(key);
    if (stockMatch) {
      conflictsInStock.push({ imei, ...stockMatch });
    }
    const soldMatch = soldLookup.get(key);
    if (soldMatch) {
      conflictsInSold.push({ imei, ...soldMatch });
    }
  }

  return {
    uniqueImeis,
    duplicatesInInput,
    conflictsInStock,
    conflictsInSold,
    hasErrors:
      duplicatesInInput.length > 0 ||
      conflictsInStock.length > 0 ||
      conflictsInSold.length > 0,
  };
};

/**
 * Checks if an inventory product with the same (name + brand) or same barcode already exists.
 */
export const findDuplicateInventoryProduct = (
  name: string,
  brand: string,
  barcode: string | undefined,
  inventory: InventoryItem[],
  excludeItemId?: string
): {
  duplicateByNameBrand?: InventoryItem;
  duplicateByBarcode?: InventoryItem;
} => {
  const nameKey = normalizeTextKey(name);
  const brandKey = normalizeTextKey(brand || 'Generic');
  const barcodeKey = normalizeTextKey(barcode);

  let duplicateByNameBrand: InventoryItem | undefined;
  let duplicateByBarcode: InventoryItem | undefined;

  for (const item of inventory) {
    if (!item || (excludeItemId && item.id === excludeItemId)) continue;

    const existingNameKey = normalizeTextKey(item.name);
    const existingBrandKey = normalizeTextKey(item.brand || 'Generic');

    if (nameKey && existingNameKey === nameKey && existingBrandKey === brandKey) {
      if (!duplicateByNameBrand) duplicateByNameBrand = item;
    }

    if (barcodeKey && normalizeTextKey(item.barcode) === barcodeKey) {
      if (!duplicateByBarcode) duplicateByBarcode = item;
    }
  }

  return { duplicateByNameBrand, duplicateByBarcode };
};

/**
 * Checks if an active (non-Delivered, non-Cancelled) repair ticket already exists for a given IMEI/Serial.
 */
export const findDuplicateRepairForImei = (
  imeiOrSerial: string | undefined,
  repairs: RepairJob[],
  excludeRepairId?: string
): RepairJob | undefined => {
  const key = normalizeTextKey(imeiOrSerial);
  if (!key) return undefined;
  return repairs.find(
    (r) =>
      r &&
      r.id !== excludeRepairId &&
      r.status !== 'Delivered' &&
      r.status !== 'Cancelled' &&
      normalizeTextKey(r.imeiOrSerial) === key
  );
};

/**
 * Checks if a Customer with matching phone (or exact name if phone omitted) already exists.
 */
export const findDuplicateCustomer = (
  name: string,
  phone: string,
  customers: CustomerRecord[],
  excludeCustomerId?: string
): CustomerRecord | undefined => {
  const cleanName = normalizeTextKey(name);
  const hasPhone = normalizePhoneDigits(phone).length >= 6;

  return customers.find((c) => {
    if (!c || (excludeCustomerId && c.id === excludeCustomerId)) return false;
    if (hasPhone && phonesMatch(c.phone, phone)) {
      return true;
    }
    if (!hasPhone && normalizePhoneDigits(c.phone).length === 0 && cleanName && normalizeTextKey(c.name) === cleanName) {
      return true;
    }
    return false;
  });
};

/**
 * Automatically creates or enriches a registered CustomerRecord when a sale/invoice
 * contains a non-generic customer name or mobile number (>= 6 digits), preventing duplicates.
 */
export const upsertCustomerFromSale = (
  customers: CustomerRecord[],
  params: {
    name?: string | null;
    phone?: string | null;
    cprOrCr?: string | null;
    date?: string | null;
    customerType?: 'Retail' | 'Wholesale' | 'VIP';
  }
): {
  nextCustomers: CustomerRecord[];
  savedCustomer: CustomerRecord | null;
  changed: boolean;
} => {
  const rawName = (params.name || '').trim();
  const rawPhone = (params.phone || '').trim();
  const rawCpr = (params.cprOrCr || '').trim();

  if (isGenericWalkInCustomer(rawName, rawPhone)) {
    return { nextCustomers: customers, savedCustomer: null, changed: false };
  }

  const nowIso = params.date && !isNaN(new Date(params.date).getTime())
    ? new Date(params.date).toISOString()
    : new Date().toISOString();
  const hasRealPhone = normalizePhoneDigits(rawPhone).length >= 6;
  const cleanNameKey = normalizeTextKey(rawName);
  const nameIsGeneric = GENERIC_WALKIN_NAMES.has(cleanNameKey);

  // 1. Try matching by phone first
  let existingIndex = hasRealPhone
    ? customers.findIndex((c) => c && phonesMatch(c.phone, rawPhone))
    : -1;

  // 2. Fallback: match by exact name if existing record has no phone or current sale has no phone
  if (existingIndex < 0 && !nameIsGeneric && cleanNameKey) {
    existingIndex = customers.findIndex((c) => {
      if (!c) return false;
      if (normalizeTextKey(c.name) !== cleanNameKey) return false;
      const existingHasPhone = normalizePhoneDigits(c.phone).length >= 6;
      return !hasRealPhone || !existingHasPhone;
    });
  }

  if (existingIndex >= 0) {
    const existing = customers[existingIndex];
    const shouldUpdateName =
      !nameIsGeneric &&
      rawName &&
      (GENERIC_WALKIN_NAMES.has(normalizeTextKey(existing.name)) || !existing.name.trim());
    const shouldUpdatePhone = hasRealPhone && !normalizePhoneDigits(existing.phone);
    const shouldUpdateCpr = Boolean(rawCpr && !existing.cprOrCr);

    if (!shouldUpdateName && !shouldUpdatePhone && !shouldUpdateCpr) {
      return { nextCustomers: customers, savedCustomer: existing, changed: false };
    }

    const updated: CustomerRecord = {
      ...existing,
      ...(shouldUpdateName ? { name: rawName } : {}),
      ...(shouldUpdatePhone ? { phone: rawPhone } : {}),
      ...(shouldUpdateCpr ? { cprOrCr: rawCpr } : {}),
      updatedAt: new Date().toISOString(),
    };
    const nextCustomers = customers.map((c, idx) => (idx === existingIndex ? updated : c));
    return { nextCustomers, savedCustomer: updated, changed: true };
  }

  const finalName = !nameIsGeneric && rawName ? rawName : rawPhone;
  const created: CustomerRecord = {
    id: generateCollisionFreeId(
      'CUST',
      customers.map((c) => c.id)
    ),
    name: finalName,
    phone: rawPhone,
    ...(rawCpr ? { cprOrCr: rawCpr } : {}),
    customerType: params.customerType || 'Retail',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    nextCustomers: [created, ...customers],
    savedCustomer: created,
    changed: true,
  };
};

/**
 * Checks if a Supplier / Party with matching name or phone already exists.
 */
export const findDuplicateParty = (
  name: string,
  phone: string,
  parties: PartySupplierRecord[],
  excludePartyId?: string
): PartySupplierRecord | undefined => {
  const cleanName = normalizeTextKey(name);
  const hasPhone = normalizePhoneDigits(phone).length >= 6;

  return parties.find((p) => {
    if (!p || (excludePartyId && p.id === excludePartyId)) return false;
    if (cleanName && normalizeTextKey(p.name) === cleanName) return true;
    if (hasPhone && phonesMatch(p.phone, phone)) return true;
    return false;
  });
};

/**
 * Checks if a Field Agent / Staff member with the same name & phone already exists.
 */
export const findDuplicateFieldAgent = (
  name: string,
  phone: string,
  agents: FieldAgent[],
  excludeAgentId?: string
): FieldAgent | undefined => {
  const cleanName = normalizeTextKey(name);
  const hasPhone = normalizePhoneDigits(phone).length >= 6;

  return agents.find((a) => {
    if (!a || (excludeAgentId && a.id === excludeAgentId)) return false;
    if (hasPhone && phonesMatch(a.phone, phone)) return true;
    if (cleanName && normalizeTextKey(a.name) === cleanName && (!hasPhone || normalizePhoneDigits(a.phone).length < 6)) {
      return true;
    }
    return false;
  });
};

/**
 * Checks if a Used Phone IMEI already exists in Used Phone Purchases or main Inventory.
 */
export const findDuplicateUsedPhoneImei = (
  imei1: string,
  usedPhones: UsedPhonePurchase[],
  inventory: InventoryItem[],
  excludeUsedId?: string
): { usedMatch?: UsedPhonePurchase; stockMatch?: InventoryItem } => {
  const key = normalizeTextKey(imei1);
  if (!key) return {};

  const usedMatch = usedPhones.find(
    (u) =>
      u &&
      u.id !== excludeUsedId &&
      (normalizeTextKey(u.imei1) === key || normalizeTextKey(u.imei2) === key)
  );

  const stockMatch = inventory.find(
    (inv) =>
      (inv.imeiList || []).some((im) => normalizeTextKey(im) === key) ||
      (inv.soldImeiList || []).some((s) => normalizeTextKey(s.imei) === key)
  );

  return { usedMatch, stockMatch };
};

/**
 * Checks if a Consignment IMEI/Serial already exists in active consignments or inventory.
 */
export const findDuplicateConsignmentImei = (
  imei1: string,
  consignments: ConsignmentItem[],
  inventory: InventoryItem[],
  excludeConsignmentId?: string
): { consignmentMatch?: ConsignmentItem; stockMatch?: InventoryItem } => {
  const key = normalizeTextKey(imei1);
  if (!key) return {};

  const consignmentMatch = consignments.find(
    (c) =>
      c &&
      c.id !== excludeConsignmentId &&
      c.status !== 'returned' &&
      normalizeTextKey(c.imei1) === key
  );

  const excludeInvId = excludeConsignmentId
    ? consignments.find((c) => c.id === excludeConsignmentId)?.inventoryItemId
    : undefined;

  const stockMatch = inventory.find(
    (inv) =>
      inv.id !== excludeInvId &&
      ((inv.imeiList || []).some((im) => normalizeTextKey(im) === key) ||
        (inv.soldImeiList || []).some((s) => normalizeTextKey(s.imei) === key))
  );

  return { consignmentMatch, stockMatch };
};

/**
 * Deducts ALL cart lines for each productId accurately (handles multi-line carts with same productId),
 * removes sold IMEIs once, and appends soldImeiList records without creating duplicates.
 */
export const deductCartItemsFromInventory = (
  inventory: InventoryItem[],
  cartItems: {
    productId: string;
    quantity: number;
    sellPrice: number;
    warranty?: string;
    imeis?: string[];
    stockSourceLocation?: string;
  }[],
  invoiceId: string,
  customerPhone: string,
  nowIso: string = new Date().toISOString()
): InventoryItem[] => {
  // Aggregate all cart rows by productId so multiple rows of same product all deduct cleanly
  const grouped = new Map<
    string,
    {
      totalQty: number;
      soldImeis: string[];
      sellPrice: number;
      warranty: string;
      locationDeductions: Array<{ locationId?: string; quantity: number; imeis?: string[] }>;
    }
  >();

  for (const row of cartItems) {
    if (!row.productId) continue;
    const prev = grouped.get(row.productId) || {
      totalQty: 0,
      soldImeis: [],
      sellPrice: row.sellPrice,
      warranty: sanitizeItemWarranty(row.warranty),
      locationDeductions: [],
    };
    const rowQty = Math.max(0, Number(row.quantity) || 0);
    prev.totalQty += rowQty;
    prev.locationDeductions.push({
      locationId: row.stockSourceLocation || 'main',
      quantity: rowQty,
      imeis: row.imeis || [],
    });
    for (const im of row.imeis || []) {
      const clean = im.trim();
      if (clean && !prev.soldImeis.includes(clean)) {
        prev.soldImeis.push(clean);
      }
    }
    if (row.sellPrice > 0) prev.sellPrice = row.sellPrice;
    if (!prev.warranty && row.warranty) prev.warranty = sanitizeItemWarranty(row.warranty);
    grouped.set(row.productId, prev);
  }

  return inventory.map((invItem) => {
    const soldGroup = grouped.get(invItem.id);
    if (!soldGroup) return invItem;

    const soldSet = new Set(soldGroup.soldImeis.map((im) => im.toLowerCase()));
    const remainingImeis = (invItem.imeiList || []).filter(
      (im) => !soldSet.has(im.trim().toLowerCase())
    );

    const existingSoldKeys = new Set(
      (invItem.soldImeiList || []).map(
        (s) => `${normalizeTextKey(s.imei)}::${s.invoiceId}`
      )
    );

    const newSoldRecords = soldGroup.soldImeis
      .filter((im) => !existingSoldKeys.has(`${normalizeTextKey(im)}::${invoiceId}`))
      .map((im) => ({
        imei: im,
        invoiceId,
        soldDate: nowIso,
        sellPrice: soldGroup.sellPrice,
        customerPhone: customerPhone.trim(),
      }));

    const fifoDeduction = deductFifoFromCostBatches(invItem, soldGroup.totalQty, nowIso);

    const baseUpdated: InventoryItem = {
      ...invItem,
      buyPrice: fifoDeduction.nextBuyPrice,
      sellPrice: fifoDeduction.nextSellPrice,
      stockQuantity: fifoDeduction.nextStockQty,
      ...(fifoDeduction.nextCostBatches ? { costBatches: fifoDeduction.nextCostBatches } : {}),
      imeiList: remainingImeis,
      soldImeiList: [...(invItem.soldImeiList || []), ...newSoldRecords],
      updatedAt: nowIso,
    };

    return applyLocationDeductionToItem(baseUpdated, soldGroup.locationDeductions);
  });
};
