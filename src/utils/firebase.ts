import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  GoogleAuthProvider,
  signInWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  Auth,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  writeBatch,
  getDoc,
  getDocFromServer,
  query,
  where,
  enableNetwork,
  disableNetwork,
  Firestore,
  CollectionReference,
  DocumentReference,
  Query,
} from 'firebase/firestore';
import {
  OfflineSyncMutation,
  CloudSyncMode,
  OfflineSyncSnapshot,
  beginInFlightMutation,
  clearRecentLocalMutation,
  endInFlightMutation,
  enqueueOfflineMutation,
  getCloudSyncMode,
  setCloudSyncMode,
  getDeviceId,
  getLastCloudSyncForShop,
  getOfflineSnapshot,
  getOutboxForShop,
  getPendingOutboxIdsFor,
  getQueuedOutboxMutations,
  hydrateOutboxFromIndexedDb,
  markCloudSyncTimestamp,
  markRecentLocalMutation,
  purgeOutboxEntriesMatching,
  removeOfflineMutation,
  setFlushingState,
  subscribeOfflineSnapshot,
  idbGetDataset,
} from './offlineDb';
export {
  getCloudSyncMode,
  setCloudSyncMode,
  getDeviceId,
  getLastCloudSyncForShop,
  getOfflineSnapshot,
  getOutboxForShop,
  getPendingOutboxIdsFor,
  getQueuedOutboxMutations,
  hydrateOutboxFromIndexedDb,
  purgeOutboxEntriesMatching,
  removeOfflineMutation,
  subscribeOfflineSnapshot,
};
export type { CloudSyncMode, OfflineSyncSnapshot, OfflineSyncMutation };
export interface FirestoreSnapshotMeta {
  fromCache?: boolean;
  hasPendingWrites?: boolean;
}
import firebaseConfig from '../../firebase-applet-config.json';
import {
  InventoryItem,
  Invoice,
  ShopSettings,
  ShopExpense,
  BalanceTransferRecord,
  BalanceTransferPools,
  RepairJob,
  CustomerDueRecord,
  PurchaseRecord,
  UsedPhonePurchase,
  ConsignmentItem,
  CustomerRecord,
  PartySupplierRecord,
  CustomerAdvanceRecord,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  CashBankEntry,
  BankAccount,
  FieldAgent,
  AgentHandoverRecord,
  ShopTenant,
  AppUserAccount,
  DailyCashClosing,
  Godown,
  StockTransferRecord,
  PdcChequeRecord,
  SaleOrder,
  CreditDebitNote,
  PartyPaymentRecord,
} from '../types';
import { DEFAULT_SHOP_SETTINGS, LEGACY_MOCK_PROD_IDS } from '../data/initialData';
import {
  DEFAULT_MAIN_SHOP_ID,
  SUPER_ADMIN_EMAIL,
  buildDefaultShopSettingsForTenant,
  getDefaultMainShopTenant,
  normalizeShop1TenantEmail,
} from './rbac';
import {
  normalizeVerifyBaseUrl,
  setGlobalPublicVerifyBaseUrl,
} from './vatQrGenerator';
import {
  DEFAULT_BALANCE_POOLS,
  getActiveStorageShopId,
  getDefaultBaseSettingsForCurrentShop,
  getDefaultBaseSettingsForShop,
  getStoredCustomLogo,
  getStoredCustomPaymentQr,
  getDeletedInventoryIds,
  getDeletedInvoiceIds,
  addDeletedInvoiceId,
  saveStoredInvoices,
  getDeletedExpenseIds,
  getDeletedTransferIds,
  getDeletedRepairIds,
  getDeletedDueIds,
  getDeletedPurchaseIds,
  addDeletedPurchaseId,
  saveStoredPurchases,
  getDeletedUsedPhoneIds,
  addDeletedUsedPhoneId,
  getDeletedConsignmentIds,
  getDeletedCustomerIds,
  addDeletedCustomerId,
  getDeletedPartyIds,
  addDeletedPartyId,
  getDeletedCustomerAdvanceIds,
  addDeletedCustomerAdvanceId,
  getDeletedOwnerHandoverPurchaseIds,
  addDeletedOwnerHandoverPurchaseId,
  getDeletedOwnerHandoverIds,
  addDeletedOwnerHandoverId,
  getDeletedCashBankEntryIds,
  addDeletedCashBankEntryId,
  getDeletedBankAccountIds,
  addDeletedBankAccountId,
  getDeletedFieldAgentIds,
  addDeletedFieldAgentId,
  getDeletedAgentHandoverIds,
  addDeletedAgentHandoverId,
  getDeletedShopTenantIds,
  getDeletedAppUserIds,
  getDeletedCashClosingIds,
  addDeletedCashClosingId,
  getDeletedGodownIds,
  addDeletedGodownId,
  getDeletedStockTransferIds,
  addDeletedStockTransferId,
  getDeletedPdcChequeIds,
  addDeletedPdcChequeId,
  getDeletedSaleOrderIds,
  addDeletedSaleOrderId,
  getDeletedCreditDebitNoteIds,
  addDeletedCreditDebitNoteId,
  getDeletedPartyPaymentIds,
  addDeletedPartyPaymentId,
  setActiveStorageShopId,
} from './storage';
import { sanitizeItemWarranty } from './helpers';
import { deductCartItemsFromInventory, generateNextSequentialId } from './dedupe';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);
export const auth: Auth = getAuth(app);

let _provisionAuth: Auth | null = null;
function getProvisioningAuth(): Auth {
  if (_provisionAuth) return _provisionAuth;
  const existing = getApps().find((a) => a.name === 'auth-provisioner');
  const secondaryApp = existing || initializeApp(firebaseConfig, 'auth-provisioner');
  _provisionAuth = getAuth(secondaryApp);
  return _provisionAuth;
}

export interface FirebaseAuthSyncResult {
  linked: boolean;
  uid?: string;
  created?: boolean;
  alreadyExists?: boolean;
  providerDisabled?: boolean;
  reason?: string;
}

/**
 * Provisions a Firebase Auth Email/Password user using a secondary Firebase App instance
 * so that the currently logged-in Super Admin or Shop Admin is NEVER signed out.
 */
export async function provisionFirebaseAuthUser(params: {
  email: string;
  password?: string;
  displayName?: string;
}): Promise<FirebaseAuthSyncResult> {
  const cleanEmail = (params.email || '').trim().toLowerCase();
  const cleanPassword = (params.password || '').trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { linked: false, reason: 'non-email-identifier' };
  }
  if (!cleanPassword || cleanPassword.length < 6) {
    return { linked: false, reason: 'password-too-short' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { linked: false, reason: 'offline' };
  }

  try {
    const provAuth = getProvisioningAuth();
    const cred = await createUserWithEmailAndPassword(provAuth, cleanEmail, cleanPassword);
    if (params.displayName && cred.user) {
      try {
        await updateProfile(cred.user, { displayName: params.displayName.trim() });
      } catch {
        // non-fatal
      }
    }
    await signOut(provAuth).catch(() => {});
    return { linked: true, uid: cred.user.uid, created: true };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/email-already-in-use') {
      // Account already exists in Firebase Auth; try verifying with new password to capture UID cleanly
      try {
        const provAuth = getProvisioningAuth();
        const existingCred = await signInWithEmailAndPassword(provAuth, cleanEmail, cleanPassword);
        const uid = existingCred.user?.uid;
        await signOut(provAuth).catch(() => {});
        return { linked: true, uid, alreadyExists: true };
      } catch {
        return { linked: true, alreadyExists: true };
      }
    }
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      console.warn('[Firebase Auth] Email/Password sign-in provider is not enabled in Firebase Console yet.');
      return { linked: false, providerDisabled: true, reason: code };
    }
    console.warn('[Firebase Auth] Provisioning warning:', code || err);
    return { linked: false, reason: code || err?.message || 'provision-error' };
  }
}

/**
 * Syncs login session with Firebase Auth when user signs in with an Email + Password.
 * Auto-provisions missing Firebase Auth accounts ONLY when caller explicitly verified local RBAC first (allowAutoProvision: true).
 */
export async function syncFirebaseAuthOnLogin(
  email: string,
  password: string,
  displayName?: string,
  options?: { allowAutoProvision?: boolean }
): Promise<FirebaseAuthSyncResult> {
  const cleanEmail = (email || '').trim().toLowerCase();
  const cleanPassword = (password || '').trim();
  if (!cleanEmail || !cleanEmail.includes('@') || cleanPassword.length < 6) {
    return { linked: false, reason: 'skipped-non-email-or-short' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { linked: false, reason: 'offline' };
  }

  try {
    const cred = await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);
    return { linked: true, uid: cred.user?.uid };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (
      options?.allowAutoProvision === true &&
      (code === 'auth/user-not-found' || code === 'auth/invalid-credential')
    ) {
      try {
        const created = await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword);
        if (displayName && created.user) {
          try {
            await updateProfile(created.user, { displayName: displayName.trim() });
          } catch {
            // non-fatal
          }
        }
        return { linked: true, uid: created.user?.uid, created: true };
      } catch (createErr: any) {
        const createCode = String(createErr?.code || '');
        if (createCode === 'auth/operation-not-allowed' || createCode === 'auth/admin-restricted-operation') {
          return { linked: false, providerDisabled: true, reason: createCode };
        }
        if (createCode === 'auth/email-already-in-use') {
          return { linked: false, alreadyExists: true, reason: createCode };
        }
        return { linked: false, reason: createCode || 'login-sync-skipped' };
      }
    }
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      return { linked: false, providerDisabled: true, reason: code };
    }
    return { linked: false, reason: code || 'auth-sync-warning' };
  }
}

export async function sendFirebasePasswordReset(email: string): Promise<boolean> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return false;
  await sendPasswordResetEmail(auth, cleanEmail);
  return true;
}

export function subscribeToFirebaseAuthState(
  onUpdate: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, onUpdate);
}

export async function signInWithGooglePopup(): Promise<{ email: string; displayName: string; uid: string }> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return {
    email: (cred.user?.email || '').trim().toLowerCase(),
    displayName: cred.user?.displayName || '',
    uid: cred.user?.uid || '',
  };
}

export async function signOutFirebaseAuth(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // ignore signout errors
  }
}

// Initialize Firestore using persistent IndexedDB local cache + multi-tab manager (reduces repeat reads)
function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch (err) {
    console.warn('[Firestore] Persistent cache unavailable, falling back to memory cache:', err);
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db: Firestore = createFirestoreInstance();

// -------------------------------------------------------------
// Offline Network Control & Persistent Outbox Mutation Engine
// -------------------------------------------------------------
let _isNetworkPaused = false;
let _networkDesiredPaused = false;
let _networkToggleChain: Promise<void> = Promise.resolve();
let _outboxFlushInProgress: Promise<{ synced: number; remaining: number }> | null = null;
let _allowedFlushShopId: string | null = null;

export type OutboxInvoiceReconciledCallback = (
  shopId: string,
  originalInvoiceId: string,
  reconciledInvoice: Invoice,
  reconciledInventory?: InventoryItem[]
) => void;
const _invoiceReconciledListeners = new Set<OutboxInvoiceReconciledCallback>();

export function subscribeOutboxInvoiceReconciled(
  cb: OutboxInvoiceReconciledCallback
): () => void {
  _invoiceReconciledListeners.add(cb);
  return () => {
    _invoiceReconciledListeners.delete(cb);
  };
}

export function setOutboxAllowedShopId(shopId: string | null): void {
  _allowedFlushShopId = shopId ? shopId.trim() : null;
}

export function isBrowserOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

export async function pauseFirestoreNetwork(): Promise<void> {
  _networkDesiredPaused = true;
  _networkToggleChain = _networkToggleChain.then(async () => {
    if (!_networkDesiredPaused || _isNetworkPaused) return;
    try {
      await disableNetwork(db);
      _isNetworkPaused = true;
    } catch {
      // ignore if already disabled
    }
  });
  return _networkToggleChain;
}

export async function resumeFirestoreNetwork(): Promise<void> {
  if (!isBrowserOnline()) return;
  _networkDesiredPaused = false;
  _networkToggleChain = _networkToggleChain.then(async () => {
    if (_networkDesiredPaused || !_isNetworkPaused) return;
    try {
      await enableNetwork(db);
      _isNetworkPaused = false;
    } catch {
      // leave _isNetworkPaused unchanged on failure so next resume retries cleanly
    }
  });
  return _networkToggleChain;
}

const sleepMs = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isResourceExhaustedError = (err: any): boolean => {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code.includes('resource-exhausted') ||
    code.includes('unavailable') ||
    msg.includes('resource-exhausted') ||
    msg.includes('maximum bandwidth') ||
    msg.includes('quota exceeded')
  );
};

async function commitBatchSafely(
  batch: ReturnType<typeof writeBatch>,
  maxAttempts = 4
): Promise<void> {
  const backoffDelays = [1400, 3200, 6500, 10000];
  let lastErr: any;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      await batch.commit();
      return;
    } catch (err: any) {
      lastErr = err;
      if (!isResourceExhaustedError(err) || attempt >= maxAttempts - 1) {
        throw err;
      }
      await sleepMs(backoffDelays[attempt] || 4000);
    }
  }
  throw lastErr;
}

export async function cleanupObsoleteOutboxMutations(): Promise<number> {
  const deletedShops = getDeletedShopTenantIds();
  const deletedUsers = getDeletedAppUserIds();
  return purgeOutboxEntriesMatching((entry) => {
    if (!entry) return false;
    if (entry.shopId !== '__global__' && deletedShops.has(entry.shopId)) {
      return true;
    }
    if (entry.ownerShopId && deletedShops.has(entry.ownerShopId)) {
      return true;
    }
    if (entry.collection === 'shopTenants' && deletedShops.has(entry.docId)) {
      return true;
    }
    if (
      entry.collection === 'appUsers' &&
      (deletedUsers.has(entry.docId) || (entry.payload?.shopId && deletedShops.has(entry.payload.shopId)))
    ) {
      return true;
    }
    return false;
  });
}

function isMutationAllowedForShop(
  entry: OfflineSyncMutation,
  allowedShopId: string | null
): boolean {
  if (!allowedShopId) return true;
  if (entry.shopId !== '__global__') {
    return entry.shopId === allowedShopId;
  }
  if (entry.ownerShopId && entry.ownerShopId !== allowedShopId) {
    return false;
  }
  if (entry.collection === 'shopTenants') {
    return entry.docId === allowedShopId;
  }
  if (entry.collection === 'appUsers') {
    return !entry.payload?.shopId || entry.payload.shopId === allowedShopId;
  }
  return true;
}

async function executeOfflineMutation(
  entry: {
    shopId: string;
    collection: string;
    docId: string;
    action: OfflineSyncMutation['action'];
    payload?: any;
    extraPayload?: any;
  },
  directCloudWrite: () => Promise<void>
): Promise<void> {
  const opKey = `${entry.shopId}::${entry.collection}::${entry.docId}`;
  const isDeleteAction =
    entry.action === 'delete' ||
    entry.action === 'batch_delete_invoice' ||
    entry.action === 'batch_delete_transfer';

  const batchRefs =
    entry.action === 'batch_multi_doc' && Array.isArray(entry.payload)
      ? entry.payload
          .filter((op: any) => op && op.collection && op.docId)
          .map((op: any) => ({ collection: String(op.collection), docId: String(op.docId) }))
      : undefined;

  if (isDeleteAction) {
    clearRecentLocalMutation(entry.shopId, entry.collection, entry.docId);
  } else {
    markRecentLocalMutation(
      entry.shopId,
      entry.collection,
      entry.docId,
      entry.extraPayload,
      30000,
      entry.action,
      batchRefs
    );
  }

  const enrichedEntry = {
    ...entry,
    ownerShopId: entry.shopId === '__global__' ? getActiveFirebaseShopId() : entry.shopId,
  };
  const queueOnly = !isBrowserOnline() || getCloudSyncMode() === 'economy';

  if (queueOnly) {
    await enqueueOfflineMutation(enrichedEntry);
    // In Economy mode while online, immediately flush the write so Admin/Staff devices sync promptly
    if (isBrowserOnline() && getCloudSyncMode() === 'economy') {
      setTimeout(() => {
        void flushOfflineOutbox(_allowedFlushShopId ?? undefined);
      }, 60);
    }
    return;
  }

  await resumeFirestoreNetwork();
  beginInFlightMutation(opKey, {
    shopId: entry.shopId,
    collection: entry.collection,
    docId: entry.docId,
    action: entry.action,
    payload: batchRefs,
    extraPayload: entry.extraPayload,
  });

  try {
    await Promise.race([
      directCloudWrite(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('CLOUD_WRITE_TIMEOUT')), 12000)
      ),
    ]);
    await removeOfflineMutation(opKey);
    markCloudSyncTimestamp(undefined, entry.shopId);
  } catch (err) {
    console.warn(`[OfflineOutbox] Queued "${opKey}" for automatic retry on reconnect:`, err);
    await enqueueOfflineMutation(enrichedEntry);
  } finally {
    endInFlightMutation(opKey);
  }
}

// Active Shop Context for Strict Multi-Shop Firestore Path Isolation
let _activeFirebaseShopId: string = getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID;

export function getActiveFirebaseShopId(): string {
  return _activeFirebaseShopId || DEFAULT_MAIN_SHOP_ID;
}

export function setActiveFirebaseShopId(shopId: string): void {
  const clean = (shopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  _activeFirebaseShopId = clean;
}

/**
 * Resolves shop-isolated Firestore collection reference.
 * - Shop 1 ('bulbul_main') preserves exact existing top-level root collections (zero risk to live records).
 * - Shops 2..5 store strictly inside `/shops/{shopId}/{collectionName}`.
 */
export function getShopCollectionRef(
  collectionName: string,
  shopIdOverride?: string
): CollectionReference {
  const sid = (shopIdOverride || _activeFirebaseShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  if (sid === DEFAULT_MAIN_SHOP_ID) {
    return collection(db, collectionName);
  }
  return collection(db, 'shops', sid, collectionName);
}

/**
 * Resolves shop-isolated Firestore document reference.
 * - Shop 1 ('bulbul_main') preserves exact existing top-level document paths.
 * - Shops 2..5 store strictly inside `/shops/{shopId}/{collectionName}/{docId}`.
 */
export function getShopDocRef(
  collectionName: string,
  docId: string,
  shopIdOverride?: string
): DocumentReference {
  const sid = (shopIdOverride || _activeFirebaseShopId || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  if (sid === DEFAULT_MAIN_SHOP_ID) {
    return doc(db, collectionName, docId);
  }
  return doc(db, 'shops', sid, collectionName, docId);
}

// Security & Error handling definitions
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operation: OperationType;
  path: string | null;
  authInfo: {
    isAuthenticated: boolean;
    uid?: string;
  };
}

export function handleFirestoreError(
  error: unknown,
  operation: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errObj = error as { message?: string; code?: string };
  const errInfo: FirestoreErrorInfo = {
    error: errObj?.message || String(error),
    operation,
    path,
    authInfo: {
      isAuthenticated: false,
    },
  };
  console.error('[Firebase Firestore Error]', errInfo);
  return errInfo;
}

// Connectivity test
export async function testFirebaseConnection(): Promise<boolean> {
  if (!isBrowserOnline()) return false;
  const wasPaused = _isNetworkPaused;
  try {
    if (wasPaused) await resumeFirestoreNetwork();
    const testDocRef = doc(db, 'test', 'connection');
    await getDocFromServer(testDocRef);
    return true;
  } catch (err) {
    return false;
  } finally {
    if (wasPaused && getCloudSyncMode() === 'economy') {
      await pauseFirestoreNetwork();
    }
  }
}

// -------------------------------------------------------------
// GLOBAL MULTI-SHOP REGISTRY & ACCOUNT SYNC (Super Admin + Shop Admins + Staff)
// -------------------------------------------------------------
export interface UserAccessDirectoryEntry {
  email: string;
  shopId: string;
  roleType: 'shop_admin' | 'shop_staff';
  status: 'active' | 'inactive';
  updatedAt?: string;
}

export async function syncUserAccessEntry(entry: {
  email: string;
  shopId: string;
  roleType: 'shop_admin' | 'shop_staff';
  status: 'active' | 'inactive';
}): Promise<void> {
  const cleanEmail = (entry.email || '').trim().toLowerCase();
  const cleanShopId = (entry.shopId || '').trim();
  if (
    !cleanEmail ||
    !cleanEmail.includes('@') ||
    cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase() ||
    !cleanShopId
  ) {
    return;
  }
  const cleanPayload: UserAccessDirectoryEntry = cleanForFirestore({
    email: cleanEmail,
    shopId: cleanShopId,
    roleType: entry.roleType,
    status: entry.status === 'active' ? 'active' : 'inactive',
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'userAccess',
      docId: cleanEmail,
      action: 'upsert',
      payload: cleanPayload,
    },
    async () => {
      await setDoc(doc(db, 'userAccess', cleanEmail), cleanPayload, { merge: true });
    }
  );
}

export async function deleteUserAccessEntry(email: string): Promise<void> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
    return;
  }
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'userAccess',
      docId: cleanEmail,
      action: 'delete',
    },
    async () => {
      await deleteDoc(doc(db, 'userAccess', cleanEmail));
    }
  );
}

/**
 * Keeps `/userAccess/{email}` and `/globalConfig/access_registry_ready` in sync
 * when signed in as Super Admin so Firestore rules enforce strict shop & user isolation.
 */
export async function syncAuthDirectoryFromRegistry(
  shops: ShopTenant[],
  users: AppUserAccount[]
): Promise<{ synced: number; removed: number }> {
  const authEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  if (!isBrowserOnline() || authEmail !== SUPER_ADMIN_EMAIL.toLowerCase()) {
    return { synced: 0, removed: 0 };
  }

  const effectiveShops: ShopTenant[] = shops.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)
    ? shops.map(normalizeShop1TenantEmail)
    : [getDefaultMainShopTenant(), ...shops.map(normalizeShop1TenantEmail)];

  const shopMap = new Map<string, ShopTenant>();
  effectiveShops.forEach((s) => {
    if (s?.id) shopMap.set(s.id, s);
  });

  const desiredMap = new Map<string, Omit<UserAccessDirectoryEntry, 'updatedAt'>>();

  for (const user of users) {
    if (!user?.shopId || !user.email) continue;
    const cleanEmail = user.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
      continue;
    }
    const parentShop = shopMap.get(user.shopId);
    const effectiveStatus: 'active' | 'inactive' =
      parentShop && parentShop.status !== 'active'
        ? 'inactive'
        : user.status === 'active'
        ? 'active'
        : 'inactive';
    desiredMap.set(cleanEmail, {
      email: cleanEmail,
      shopId: user.shopId,
      roleType: user.roleType === 'shop_admin' ? 'shop_admin' : 'shop_staff',
      status: effectiveStatus,
    });
  }

  for (const shop of effectiveShops) {
    const ownerEmail = (shop.ownerEmail || '').trim().toLowerCase();
    if (!ownerEmail || !ownerEmail.includes('@') || ownerEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
      continue;
    }
    const existingEntry = desiredMap.get(ownerEmail);
    desiredMap.set(ownerEmail, {
      email: ownerEmail,
      shopId: shop.id,
      roleType: 'shop_admin',
      status:
        shop.status === 'active' && (!existingEntry || existingEntry.status === 'active')
          ? 'active'
          : 'inactive',
    });
  }

  const existingSnap = await getDocs(collection(db, 'userAccess')).catch(() => null);
  const existingMap = new Map<string, UserAccessDirectoryEntry>();
  existingSnap?.forEach((d) => {
    const data = d.data() as UserAccessDirectoryEntry;
    if (data) existingMap.set(d.id.toLowerCase(), data);
  });

  const nowIso = new Date().toISOString();
  let batch = writeBatch(db);
  let opCount = 0;
  let synced = 0;
  let removed = 0;

  for (const [emailKey, desired] of desiredMap.entries()) {
    const current = existingMap.get(emailKey);
    const needsUpsert =
      !current ||
      current.email !== desired.email ||
      current.shopId !== desired.shopId ||
      current.roleType !== desired.roleType ||
      current.status !== desired.status;
    if (needsUpsert) {
      batch.set(
        doc(db, 'userAccess', emailKey),
        cleanForFirestore({ ...desired, updatedAt: nowIso }),
        { merge: true }
      );
      opCount++;
      synced++;
      if (opCount >= 80) {
        await commitBatchSafely(batch);
        await sleepMs(180);
        batch = writeBatch(db);
        opCount = 0;
      }
    }
  }

  for (const existingKey of existingMap.keys()) {
    if (!desiredMap.has(existingKey)) {
      batch.delete(doc(db, 'userAccess', existingKey));
      opCount++;
      removed++;
      if (opCount >= 80) {
        await commitBatchSafely(batch);
        await sleepMs(180);
        batch = writeBatch(db);
        opCount = 0;
      }
    }
  }

  // Normalize any legacy mixed-case email inside appUsers so email-scoped queries always match
  for (const user of users) {
    if (!user?.id || !user.email) continue;
    const lower = user.email.trim().toLowerCase();
    if (user.email !== lower) {
      batch.set(doc(db, 'appUsers', user.id), cleanForFirestore({ email: lower, updatedAt: nowIso }), {
        merge: true,
      });
      opCount++;
      if (opCount >= 80) {
        await commitBatchSafely(batch);
        await sleepMs(180);
        batch = writeBatch(db);
        opCount = 0;
      }
    }
  }

  if (opCount > 0) {
    await commitBatchSafely(batch);
  }

  // Enable registry enforcement only when userAccess holds the synchronized directory
  if (desiredMap.size > 0) {
    const readySnap = await getDocFromServer(doc(db, 'globalConfig', 'access_registry_ready')).catch(() => null);
    const readyData = readySnap?.exists() ? (readySnap.data() as { enabled?: boolean; syncedCount?: number }) : null;
    if (!readyData || readyData.enabled !== true || readyData.syncedCount !== desiredMap.size) {
      await setDoc(
        doc(db, 'globalConfig', 'access_registry_ready'),
        cleanForFirestore({
          id: 'access_registry_ready',
          enabled: true,
          syncedCount: desiredMap.size,
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    }
  }

  return { synced, removed };
}

/**
 * Fetches minimal scoped shopTenant + appUser records right after Firebase Auth succeeds
 * on a fresh device (before the user's app session mounts).
 */
export async function fetchAuthBootstrapForSignedInUser(
  email: string,
  isSuperAdminUser: boolean
): Promise<{ shops: ShopTenant[]; users: AppUserAccount[] }> {
  const cleanEmail = (email || auth.currentUser?.email || '').trim().toLowerCase();
  if (!isBrowserOnline() || !auth.currentUser || !cleanEmail) {
    return { shops: [], users: [] };
  }

  await resumeFirestoreNetwork().catch(() => {});

  const shopsList: ShopTenant[] = [];
  const usersList: AppUserAccount[] = [];
  const deletedShops = getDeletedShopTenantIds();
  const deletedUsers = getDeletedAppUserIds();

  const pushShop = (t?: ShopTenant | null) => {
    if (!t || !t.id) return;
    if (t.id !== DEFAULT_MAIN_SHOP_ID && deletedShops.has(t.id)) return;
    const normalized = normalizeShop1TenantEmail(t);
    if (!shopsList.some((x) => x.id === normalized.id)) {
      shopsList.push(normalized);
    }
  };

  const pushUser = (u?: AppUserAccount | null) => {
    if (!u || !u.id || deletedUsers.has(u.id)) return;
    if (!usersList.some((x) => x.id === u.id)) {
      usersList.push(u);
    }
  };

  if (isSuperAdminUser) {
    const [shopsSnap, usersSnap] = await Promise.all([
      getDocs(collection(db, 'shopTenants')).catch(() => null),
      getDocs(collection(db, 'appUsers')).catch(() => null),
    ]);
    shopsSnap?.forEach((d) => pushShop(d.data() as ShopTenant));
    usersSnap?.forEach((d) => pushUser(d.data() as AppUserAccount));
  } else {
    const accessRef = doc(db, 'userAccess', cleanEmail);
    const accessSnap = await getDocFromServer(accessRef).catch(() => getDoc(accessRef).catch(() => null));
    const accessData = accessSnap?.exists() ? (accessSnap.data() as UserAccessDirectoryEntry) : null;

    if (accessData?.shopId) {
      const targetShopId = accessData.shopId;
      const [shopSnap, selfUsersSnap, shopUsersSnap] = await Promise.all([
        getDoc(doc(db, 'shopTenants', targetShopId)).catch(() => null),
        getDocs(query(collection(db, 'appUsers'), where('email', '==', cleanEmail))).catch(() => null),
        accessData.roleType === 'shop_admin'
          ? getDocs(query(collection(db, 'appUsers'), where('shopId', '==', targetShopId))).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (shopSnap?.exists()) {
        pushShop(shopSnap.data() as ShopTenant);
      }
      selfUsersSnap?.forEach((d) => pushUser(d.data() as AppUserAccount));
      shopUsersSnap?.forEach((d) => pushUser(d.data() as AppUserAccount));
    } else {
      // Pre-registry bootstrap fallback before Super Admin publishes globalConfig/access_registry_ready
      const [shopsSnap, selfUsersSnap] = await Promise.all([
        getDocs(collection(db, 'shopTenants')).catch(() => null),
        getDocs(query(collection(db, 'appUsers'), where('email', '==', cleanEmail))).catch(() => null),
      ]);
      shopsSnap?.forEach((d) => pushShop(d.data() as ShopTenant));
      selfUsersSnap?.forEach((d) => pushUser(d.data() as AppUserAccount));
      if (usersList.length === 0) {
        const allUsersSnap = await getDocs(collection(db, 'appUsers')).catch(() => null);
        allUsersSnap?.forEach((d) => pushUser(d.data() as AppUserAccount));
      }
    }
  }

  if (!shopsList.some((s) => s.id === DEFAULT_MAIN_SHOP_ID) && (isSuperAdminUser || shopsList.length === 0)) {
    shopsList.unshift(getDefaultMainShopTenant());
  }
  shopsList.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));

  return { shops: shopsList, users: usersList };
}

export function subscribeToShopTenants(
  onUpdate: (shops: ShopTenant[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void,
  options?: { shopId?: string }
): () => void {
  const scopedShopId = (options?.shopId || '').trim();
  const targetQuery: Query = scopedShopId
    ? query(collection(db, 'shopTenants'), where('id', '==', scopedShopId))
    : collection(db, 'shopTenants');

  return onSnapshot(
    targetQuery,
    (snapshot) => {
      const deletedIds = getDeletedShopTenantIds();
      const list: ShopTenant[] = [];
      snapshot.forEach((docSnap) => {
        const tenant = docSnap.data() as ShopTenant;
        if (!tenant || !tenant.id) return;
        if (tenant.id !== DEFAULT_MAIN_SHOP_ID && deletedIds.has(tenant.id)) {
          return;
        }
        list.push(normalizeShop1TenantEmail(tenant));
      });
      if (!scopedShopId && !list.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)) {
        list.unshift(getDefaultMainShopTenant());
      }
      list.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'shopTenants');
      if (onError) onError(err);
    }
  );
}

export async function syncSaveShopTenant(tenant: ShopTenant): Promise<void> {
  const clean = cleanForFirestore({
    ...tenant,
    shopName: (tenant.shopName && tenant.shopName.trim()) ? tenant.shopName.trim() : `Shop ${tenant.slotNumber}`,
    ownerEmail: (tenant.ownerEmail || '').trim().toLowerCase(),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'shopTenants',
      docId: tenant.id,
      action: 'upsert',
      payload: clean,
    },
    async () => {
      const docRef = doc(db, 'shopTenants', tenant.id);
      await setDoc(docRef, clean, { merge: true });
    }
  );
}

export async function syncDeleteShopTenant(shopId: string): Promise<void> {
  if (shopId === DEFAULT_MAIN_SHOP_ID) return; // Protect Shop 1
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'shopTenants',
      docId: shopId,
      action: 'delete',
    },
    async () => {
      const docRef = doc(db, 'shopTenants', shopId);
      await deleteDoc(docRef);
    }
  );
}

const ISOLATED_SHOP_SUBCOLLECTIONS = [
  'inventory',
  'invoices',
  'purchases',
  'settings',
  'expenses',
  'balanceTransfers',
  'balancePools',
  'repairs',
  'customerDues',
  'consignments',
  'customers',
  'parties',
  'ownerHandoverPurchases',
  'ownerHandovers',
  'cashBankEntries',
  'bankAccounts',
  'fieldAgents',
  'agentHandovers',
  'usedPhones',
  'customerAdvances',
  'cashClosings',
  'godowns',
  'stockTransfers',
  'pdcCheques',
  'saleOrders',
  'creditDebitNotes',
  'partyPayments',
];

/**
 * Deletes every document across all isolated subcollections inside `/shops/{shopId}/...`.
 * Invoked ONLY when Super Admin explicitly deletes a shop slot (after 2 confirmation warnings).
 * Strictly protects Primary Shop 1 ('bulbul_main').
 */
export async function syncPurgeDeletedShopCollections(shopId: string): Promise<void> {
  const cleanId = (shopId || '').trim();
  if (!cleanId || cleanId === DEFAULT_MAIN_SHOP_ID) return;
  if (!isBrowserOnline()) return;

  try {
    await resumeFirestoreNetwork();
    for (const collName of ISOLATED_SHOP_SUBCOLLECTIONS) {
      try {
        const snap = await getDocs(collection(db, 'shops', cleanId, collName));
        if (snap.empty) continue;

        let batch = writeBatch(db);
        let opCount = 0;
        for (const docSnap of snap.docs) {
          batch.delete(docSnap.ref);
          opCount++;
          if (opCount >= 80) {
            await commitBatchSafely(batch).catch(() => {});
            await sleepMs(260);
            batch = writeBatch(db);
            opCount = 0;
          }
        }
        if (opCount > 0) {
          await commitBatchSafely(batch).catch(() => {});
          await sleepMs(200);
        }
      } catch (collErr) {
        console.warn(`[Shop Purge Warning] Could not purge ${cleanId}/${collName}:`, collErr);
      }
    }
  } catch (err) {
    console.warn(`[Shop Purge Error] Failed purging collections for ${cleanId}:`, err);
  }
}

async function _directSeedInitialShopSettingsForTenant(tenant: ShopTenant): Promise<void> {
  if (tenant.id === DEFAULT_MAIN_SHOP_ID) return;
  const initialSettings = buildDefaultShopSettingsForTenant(tenant);
  const settingsRef = getShopDocRef('settings', 'shop_settings', tenant.id);
  await setDoc(settingsRef, cleanForFirestore(initialSettings), { merge: true });

  const poolsRef = getShopDocRef('balancePools', 'main_pools', tenant.id);
  await setDoc(
    poolsRef,
    cleanForFirestore({
      localRechargeBalance: 0,
      bdRemittanceBalance: 0,
      bdCostRate: 3.05,
      bdSellingRate: 3.2,
      bdExchangeRate: 3.2,
      updatedAt: new Date().toISOString(),
    }),
    { merge: true }
  );
}

export async function seedInitialShopSettingsForTenant(tenant: ShopTenant): Promise<void> {
  if (tenant.id === DEFAULT_MAIN_SHOP_ID) return;
  await executeOfflineMutation(
    {
      shopId: tenant.id,
      collection: 'settings',
      docId: 'seed_shop',
      action: 'seed_shop',
      payload: tenant,
    },
    () => _directSeedInitialShopSettingsForTenant(tenant)
  );
}

/**
 * Propagates Super Admin edits of shop profile metadata (name, phone, address, crNumber, currency, ownerEmail)
 * directly to the target shop's `settings/shop_settings` document using merge so branding/QR/VAT policies are preserved.
 */
export async function syncTenantMetadataToShopSettings(tenant: ShopTenant): Promise<void> {
  if (!tenant?.id) return;
  const country =
    tenant.country === 'BD' || tenant.country === 'BH'
      ? tenant.country
      : (tenant.currency || '').trim().toUpperCase() === 'BDT'
      ? 'BD'
      : 'BH';
  const patchPayload: Record<string, any> = {
    shopName: (tenant.shopName || '').trim() || `Shop ${tenant.slotNumber}`,
    country,
    phone: tenant.phone ?? '',
    address: tenant.address ?? '',
    crNumber: tenant.crNumber ?? '',
    currency: tenant.currency || (country === 'BD' ? 'BDT' : 'BHD'),
    email: (tenant.ownerEmail || '').trim(),
    updatedAt: new Date().toISOString(),
  };
  if (tenant.tinNumber !== undefined) {
    patchPayload.tinNumber = tenant.tinNumber ?? '';
  }
  if (tenant.vatAccountNumber !== undefined && tenant.vatAccountNumber.trim() !== '') {
    patchPayload.vatAccountNumber = tenant.vatAccountNumber.trim();
  }
  const patch = cleanForFirestore(patchPayload);
  await executeOfflineMutation(
    {
      shopId: tenant.id,
      collection: 'settings',
      docId: 'shop_settings',
      action: 'upsert',
      payload: patch,
    },
    async () => {
      await setDoc(getShopDocRef('settings', 'shop_settings', tenant.id), patch, { merge: true });
    }
  );
}

export function subscribeToAppUsers(
  onUpdate: (users: AppUserAccount[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void,
  options?: { shopId?: string; email?: string }
): () => void {
  const cleanEmail = (options?.email || '').trim().toLowerCase();
  const cleanShopId = (options?.shopId || '').trim();
  const targetQuery: Query = cleanEmail
    ? query(collection(db, 'appUsers'), where('email', '==', cleanEmail))
    : cleanShopId
    ? query(collection(db, 'appUsers'), where('shopId', '==', cleanShopId))
    : collection(db, 'appUsers');

  return onSnapshot(
    targetQuery,
    (snapshot) => {
      const deletedIds = getDeletedAppUserIds();
      const list: AppUserAccount[] = [];
      snapshot.forEach((docSnap) => {
        const user = docSnap.data() as AppUserAccount;
        if (!user || !user.id) return;
        if (deletedIds.has(user.id)) {
          return;
        }
        list.push(user);
      });
      list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'appUsers');
      if (onError) onError(err);
    }
  );
}

export async function syncSaveAppUser(user: AppUserAccount): Promise<void> {
  const clean = cleanForFirestore({
    ...user,
    name: (user.name && user.name.trim()) ? user.name.trim() : 'Staff User',
    email: (user.email || '').trim().toLowerCase(),
    ...(user.username ? { username: user.username.trim().toLowerCase() } : {}),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'appUsers',
      docId: user.id,
      action: 'upsert',
      payload: clean,
    },
    async () => {
      const docRef = doc(db, 'appUsers', user.id);
      await setDoc(docRef, clean, { merge: true });
    }
  );
}

export async function syncDeleteAppUser(userId: string): Promise<void> {
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'appUsers',
      docId: userId,
      action: 'delete',
    },
    async () => {
      const docRef = doc(db, 'appUsers', userId);
      await deleteDoc(docRef);
    }
  );
}

// -------------------------------------------------------------
// REALTIME SHOP-ISOLATED SUBSCRIPTIONS
// -------------------------------------------------------------
export function subscribeToInventory(
  onUpdate: (items: InventoryItem[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('inventory', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedInventoryIds();
      const items: InventoryItem[] = [];

      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as InventoryItem;
        if (!item || !item.id) return;

        if (LEGACY_MOCK_PROD_IDS.includes(item.id) || deletedIds.has(item.id)) {
          return;
        }

        items.push(item);
      });

      items.sort((a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime());
      onUpdate(items, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/inventory`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToInvoices(
  onUpdate: (invoices: Invoice[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('invoices', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedInvoiceIds();
      const invoices: Invoice[] = [];

      snapshot.forEach((docSnap) => {
        const inv = docSnap.data() as Invoice;
        if (!inv || !inv.id) return;

        // Passive read listener must NEVER call deleteDoc on Firestore
        if (deletedIds.has(inv.id)) {
          return;
        }

        invoices.push(inv);
      });

      invoices.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      onUpdate(invoices, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/invoices`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToSettings(
  onUpdate: (settings: ShopSettings) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const docRef = getShopDocRef('settings', 'shop_settings', shopId);
  return onSnapshot(
    docRef,
    (snapshot) => {
      const baseDefaults = getDefaultBaseSettingsForShop(shopId);
      if (snapshot.exists()) {
        const remote = snapshot.data() as ShopSettings;
        const customLogo = getStoredCustomLogo(shopId);
        const customQr = getStoredCustomPaymentQr(shopId);
        const rawRemoteLogo = typeof remote.logoUrl === 'string' ? remote.logoUrl.trim() : '';
        const sanitizedRemoteLogo =
          shopId !== DEFAULT_MAIN_SHOP_ID && rawRemoteLogo === '/logo.jpg' ? '' : rawRemoteLogo;
        const activeLogo =
          sanitizedRemoteLogo &&
          sanitizedRemoteLogo !== '/logo.jpg' &&
          sanitizedRemoteLogo !== '/quick-bill-logo.png'
            ? sanitizedRemoteLogo
            : customLogo || sanitizedRemoteLogo || baseDefaults.logoUrl;
        const activeQr =
          typeof remote.paymentQrUrl === 'string'
            ? remote.paymentQrUrl.trim()
            : customQr || baseDefaults.paymentQrUrl || '';

        const merged: ShopSettings = {
          ...baseDefaults,
          ...remote,
          logoUrl: activeLogo,
          logoSizePx:
            typeof remote.logoSizePx === 'number'
              ? remote.logoSizePx
              : baseDefaults.logoSizePx ?? 48,
          paymentQrUrl: activeQr,
          paymentQrSizePx:
            typeof remote.paymentQrSizePx === 'number'
              ? remote.paymentQrSizePx
              : baseDefaults.paymentQrSizePx ?? 64,
          paymentQrLabel:
            typeof remote.paymentQrLabel === 'string' && remote.paymentQrLabel.trim()
              ? remote.paymentQrLabel.trim()
              : baseDefaults.paymentQrLabel || 'Scan To Pay',
          warrantyPolicy:
            remote.warrantyPolicy ?? remote.defaultTerms ?? baseDefaults.warrantyPolicy,
        };
        onUpdate(merged);
      } else if (shopId !== DEFAULT_MAIN_SHOP_ID) {
        onUpdate(baseDefaults);
      }
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `shop:${shopId}/settings/shop_settings`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToExpenses(
  onUpdate: (expenses: ShopExpense[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('expenses', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedExpenseIds();
      const expenses: ShopExpense[] = [];
      snapshot.forEach((docSnap) => {
        const exp = docSnap.data() as ShopExpense;
        if (!exp || !exp.id) return;
        if (deletedIds.has(exp.id)) {
          return;
        }
        expenses.push(exp);
      });
      expenses.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      onUpdate(expenses, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/expenses`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToBalanceTransfers(
  onUpdate: (records: BalanceTransferRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('balanceTransfers', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedTransferIds();
      const records: BalanceTransferRecord[] = [];
      snapshot.forEach((docSnap) => {
        const rec = docSnap.data() as BalanceTransferRecord;
        if (!rec || !rec.id) return;
        if (deletedIds.has(rec.id)) {
          return;
        }
        records.push(rec);
      });
      records.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      onUpdate(records, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/balanceTransfers`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToBalancePools(
  onUpdate: (pools: BalanceTransferPools) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const docRef = getShopDocRef('balancePools', 'main_pools', shopId);
  return onSnapshot(
    docRef,
    (snapshot) => {
      const fallbackPools =
        shopId === DEFAULT_MAIN_SHOP_ID
          ? DEFAULT_BALANCE_POOLS
          : {
              localRechargeBalance: 0,
              bdRemittanceBalance: 0,
              bdCostRate: 3.05,
              bdSellingRate: 3.2,
              bdExchangeRate: 3.2,
              updatedAt: new Date().toISOString(),
            };
      if (snapshot.exists()) {
        const raw = snapshot.data() as BalanceTransferPools;
        const costRate = typeof raw.bdCostRate === 'number' ? raw.bdCostRate : 3.05;
        const sellingRate = typeof raw.bdSellingRate === 'number' ? raw.bdSellingRate : (raw.bdExchangeRate || 3.2);
        onUpdate({
          ...fallbackPools,
          ...raw,
          bdCostRate: costRate,
          bdSellingRate: sellingRate,
          bdExchangeRate: sellingRate,
        });
      } else if (!(snapshot as any).metadata?.fromCache && isBrowserOnline() && getActiveFirebaseShopId() === shopId) {
        syncSaveBalancePools(fallbackPools, shopId).catch(() => {});
      }
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `shop:${shopId}/balancePools/main_pools`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToRepairs(
  onUpdate: (repairs: RepairJob[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('repairs', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedRepairIds();
      const list: RepairJob[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as RepairJob;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.createdAt || b.receivedDate).getTime() -
          new Date(a.createdAt || a.receivedDate).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/repairs`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToCustomerDues(
  onUpdate: (dues: CustomerDueRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('customerDues', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedDueIds();
      const list: CustomerDueRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as CustomerDueRecord;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() -
          new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/customerDues`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToCustomers(
  onUpdate: (customers: CustomerRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('customers', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedCustomerIds();
      const list: CustomerRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as CustomerRecord;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/customers`);
      if (onError) onError(err);
    }
  );
}

export function subscribeToParties(
  onUpdate: (parties: PartySupplierRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('parties', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedPartyIds();
      const list: PartySupplierRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as PartySupplierRecord;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/parties`);
      if (onError) onError(err);
    }
  );
}

function stripNullAndUndefinedDeep(value: any): any {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    return value
      .map((entry) => stripNullAndUndefinedDeep(entry))
      .filter((entry) => entry !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(value)) {
      const cleanedVal = stripNullAndUndefinedDeep(value[key]);
      if (cleanedVal !== undefined) {
        out[key] = cleanedVal;
      }
    }
    return out;
  }
  return value;
}

// Sanitize data before sending to Firestore (strips undefined & null so typed rule checks never fail)
export function cleanForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }
  return stripNullAndUndefinedDeep(JSON.parse(JSON.stringify(data)));
}

// CRUD MUTATION HELPERS (Strictly Shop-Scoped + Offline Outbox Protected)
export async function syncSaveInventoryItem(item: InventoryItem): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore(item);
  await executeOfflineMutation(
    { shopId, collection: 'inventory', docId: item.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('inventory', item.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteInventoryItem(itemId: string): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'inventory', docId: itemId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('inventory', itemId, shopId));
    }
  );
}

async function _directSyncSaveInvoice(
  cleanInvoice: Invoice,
  changedItems?: InventoryItem[],
  shopIdOverride?: string,
  options?: { fromOutbox?: boolean; mutationUpdatedAt?: string }
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const originalInvoiceId = cleanInvoice.id;
  let finalInvoice: Invoice = cleanInvoice;
  let finalChangedItems: InventoryItem[] | undefined = changedItems
    ? changedItems.map((item) => ({ ...item }))
    : undefined;
  let didReconcile = false;

  // When replaying queued offline invoices, prevent overwriting another device's bill ID
  // or clobbering concurrent stock deductions made by other staff/admin devices.
  if (options?.fromOutbox) {
    try {
      const candidateRef = getShopDocRef('invoices', originalInvoiceId, shopId);
      const existingSnap = await getDocFromServer(candidateRef).catch(() => getDoc(candidateRef));
      if (existingSnap && existingSnap.exists()) {
        const existingInv = existingSnap.data() as Invoice;
        const sameDevice =
          Boolean(existingInv?.deviceId && cleanInvoice.deviceId) &&
          existingInv.deviceId === cleanInvoice.deviceId;
        const samePayload =
          existingInv?.date === cleanInvoice.date &&
          Math.abs(Number(existingInv?.total || 0) - Number(cleanInvoice.total || 0)) < 0.001 &&
          (existingInv?.customerName || '') === (cleanInvoice.customerName || '');

        if (!sameDevice && !samePayload) {
          const allInvoicesSnap = await getDocs(getShopCollectionRef('invoices', shopId));
          const usedIds = new Set<string>([originalInvoiceId]);
          allInvoicesSnap.forEach((d) => usedIds.add(d.id));
          getQueuedOutboxMutations().forEach((m) => {
            if (m.shopId === shopId && m.collection === 'invoices' && m.docId) {
              usedIds.add(m.docId);
            }
          });
          const invYear = new Date(cleanInvoice.date || Date.now()).getFullYear() || new Date().getFullYear();
          const reconciledId = generateNextSequentialId(`INV-${invYear}-`, usedIds, 4, 1);
          finalInvoice = {
            ...cleanInvoice,
            id: reconciledId,
            updatedAt: new Date().toISOString(),
          };
          if (finalChangedItems) {
            finalChangedItems = finalChangedItems.map((item) => ({
              ...item,
              soldImeiList: Array.isArray(item.soldImeiList)
                ? item.soldImeiList.map((s) =>
                    s.invoiceId === originalInvoiceId ? { ...s, invoiceId: reconciledId } : s
                  )
                : [],
            }));
          }
          didReconcile = true;
        }
      }

      if (finalChangedItems && finalChangedItems.length > 0) {
        const mutationStamp = options.mutationUpdatedAt || cleanInvoice.updatedAt || cleanInvoice.date || '';
        const mergedItems: InventoryItem[] = [];
        for (const localItem of finalChangedItems) {
          const invRef = getShopDocRef('inventory', localItem.id, shopId);
          const remoteSnap = await getDocFromServer(invRef)
            .catch(() => getDoc(invRef))
            .catch(() => null);
          if (remoteSnap && remoteSnap.exists()) {
            const remoteItem = remoteSnap.data() as InventoryItem;
            if (
              remoteItem &&
              remoteItem.updatedAt &&
              mutationStamp &&
              remoteItem.updatedAt > mutationStamp
            ) {
              const matchingLines = (finalInvoice.items || []).filter(
                (line) => line.productId === localItem.id
              );
              if (matchingLines.length > 0) {
                const [recomputed] = deductCartItemsFromInventory(
                  [remoteItem],
                  matchingLines,
                  finalInvoice.id,
                  finalInvoice.customerPhone || '',
                  new Date().toISOString()
                );
                mergedItems.push(recomputed);
                didReconcile = true;
                continue;
              }
            }
          }
          mergedItems.push(localItem);
        }
        finalChangedItems = mergedItems;
      }
    } catch (reconcileErr) {
      console.warn('[OfflineOutbox] Pre-commit invoice reconciliation warning:', reconcileErr);
    }
  }

  const batch = writeBatch(db);
  const invDocRef = getShopDocRef('invoices', finalInvoice.id, shopId);
  batch.set(invDocRef, cleanForFirestore(finalInvoice), { merge: true });

  if (finalChangedItems && finalChangedItems.length > 0) {
    for (const item of finalChangedItems) {
      const cleanItem: InventoryItem = cleanForFirestore({
        ...item,
        brand: item.brand || 'General',
        category: item.category || 'Accessories',
        buyPrice: Number(item.buyPrice) || 0,
        sellPrice: Number(item.sellPrice) || 0,
        stockQuantity: Number(item.stockQuantity) || 0,
        imeiList: Array.isArray(item.imeiList) ? item.imeiList.map(String) : [],
        soldImeiList: Array.isArray(item.soldImeiList) ? item.soldImeiList : [],
      });
      batch.set(getShopDocRef('inventory', cleanItem.id, shopId), cleanItem, { merge: true });
    }
  }

  try {
    await batch.commit();
  } catch (err: any) {
    console.warn('[Firestore] Batch invoice sync failed, attempting single doc write fallback:', err);
    try {
      await setDoc(invDocRef, cleanForFirestore(finalInvoice), { merge: true });
    } catch (singleErr) {
      handleFirestoreError(singleErr, OperationType.WRITE, `invoices/${finalInvoice.id}`);
      throw singleErr;
    }
  }

  if (didReconcile) {
    _invoiceReconciledListeners.forEach((cb) => {
      try {
        cb(shopId, originalInvoiceId, finalInvoice, finalChangedItems);
      } catch {
        // ignore listener errors
      }
    });
  }
}

export async function syncSaveInvoice(invoice: Invoice, updatedInventory?: InventoryItem[]): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const nowIso = new Date().toISOString();
  const cleanInvoice: Invoice = cleanForFirestore({
    ...invoice,
    deviceId: invoice.deviceId || getDeviceId(),
    createdAt: invoice.createdAt || invoice.date || nowIso,
    updatedAt: invoice.updatedAt || nowIso,
    customerName: (invoice.customerName && invoice.customerName.trim()) ? invoice.customerName.trim() : 'Walk-in Customer',
    customerPhone: invoice.customerPhone ? invoice.customerPhone.trim() : '',
    subtotal: Number(invoice.subtotal) || 0,
    total: Number(invoice.total) || 0,
    discount: Number(invoice.discount) || 0,
    tax: Number(invoice.tax) || 0,
    paidAmount: Number(invoice.paidAmount) || 0,
    totalProfit: Number(invoice.totalProfit) || 0,
    items: (invoice.items || []).map((it) => ({
      ...it,
      buyPrice: Number(it.buyPrice) || 0,
      sellPrice: Number(it.sellPrice) || 0,
      quantity: Math.max(1, Number(it.quantity) || 1),
      lineTotal: Number(it.lineTotal) || 0,
      profit: Number(it.profit) || 0,
      warranty: sanitizeItemWarranty(it.warranty),
      imeis: Array.isArray(it.imeis) ? it.imeis.map(String) : [],
    })),
  });

  if (cleanInvoice.attachedPhotoUrl && cleanInvoice.attachedPhotoUrl.length > 350000) {
    delete (cleanInvoice as any).attachedPhotoUrl;
  }

  const soldProductIds = new Set(cleanInvoice.items.map((it) => it.productId));
  const changedItems = updatedInventory
    ? updatedInventory.filter((item) => soldProductIds.has(item.id)).map((item) => cleanForFirestore(item))
    : undefined;

  await executeOfflineMutation(
    {
      shopId,
      collection: 'invoices',
      docId: cleanInvoice.id,
      action: 'batch_invoice',
      payload: cleanInvoice,
      extraPayload: changedItems,
    },
    () => _directSyncSaveInvoice(cleanInvoice, changedItems, shopId)
  );
}

async function _directSyncDeleteInvoice(
  invoiceId: string,
  restoredInventory?: InventoryItem[],
  shopIdOverride?: string
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const batch = writeBatch(db);
  batch.delete(getShopDocRef('invoices', invoiceId, shopId));
  if (restoredInventory && restoredInventory.length > 0) {
    for (const item of restoredInventory) {
      batch.set(getShopDocRef('inventory', item.id, shopId), cleanForFirestore(item), { merge: true });
    }
  }
  await batch.commit();
}

export async function syncDeleteInvoice(invoiceId: string, restoredInventory?: InventoryItem[]): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const cleanRestored = restoredInventory ? restoredInventory.map((i) => cleanForFirestore(i)) : undefined;
  await executeOfflineMutation(
    {
      shopId,
      collection: 'invoices',
      docId: invoiceId,
      action: 'batch_delete_invoice',
      extraPayload: cleanRestored,
    },
    () => _directSyncDeleteInvoice(invoiceId, cleanRestored, shopId)
  );
}

export async function syncSaveSettings(settings: ShopSettings): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...settings,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'settings', docId: 'shop_settings', action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('settings', 'shop_settings', shopId), clean, { merge: true });
    }
  );
}

// EXPENSE MUTATION HELPERS
export async function syncSaveExpense(expense: ShopExpense): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore(expense);
  await executeOfflineMutation(
    { shopId, collection: 'expenses', docId: expense.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('expenses', expense.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteExpense(expenseId: string): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'expenses', docId: expenseId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('expenses', expenseId, shopId));
    }
  );
}

// BALANCE TRANSFER MUTATION HELPERS
async function _directSyncSaveBalanceTransfer(
  record: BalanceTransferRecord,
  updatedPools?: BalanceTransferPools,
  shopIdOverride?: string
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const batch = writeBatch(db);
  batch.set(getShopDocRef('balanceTransfers', record.id, shopId), cleanForFirestore(record), { merge: true });
  if (updatedPools) {
    batch.set(
      getShopDocRef('balancePools', 'main_pools', shopId),
      cleanForFirestore({ ...updatedPools, updatedAt: new Date().toISOString() }),
      { merge: true }
    );
  }
  await batch.commit();
}

export async function syncSaveBalanceTransfer(
  record: BalanceTransferRecord,
  updatedPools?: BalanceTransferPools
): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const cleanRecord = cleanForFirestore(record);
  const cleanPools = updatedPools ? cleanForFirestore(updatedPools) : undefined;
  await executeOfflineMutation(
    {
      shopId,
      collection: 'balanceTransfers',
      docId: record.id,
      action: 'batch_transfer',
      payload: cleanRecord,
      extraPayload: cleanPools,
    },
    () => _directSyncSaveBalanceTransfer(cleanRecord, cleanPools, shopId)
  );
}

async function _directSyncDeleteBalanceTransfer(
  recordId: string,
  restoredPools?: BalanceTransferPools,
  shopIdOverride?: string
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const batch = writeBatch(db);
  batch.delete(getShopDocRef('balanceTransfers', recordId, shopId));
  if (restoredPools) {
    batch.set(
      getShopDocRef('balancePools', 'main_pools', shopId),
      cleanForFirestore({ ...restoredPools, updatedAt: new Date().toISOString() }),
      { merge: true }
    );
  }
  await batch.commit();
}

export async function syncDeleteBalanceTransfer(
  recordId: string,
  restoredPools?: BalanceTransferPools
): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const cleanPools = restoredPools ? cleanForFirestore(restoredPools) : undefined;
  await executeOfflineMutation(
    {
      shopId,
      collection: 'balanceTransfers',
      docId: recordId,
      action: 'batch_delete_transfer',
      extraPayload: cleanPools,
    },
    () => _directSyncDeleteBalanceTransfer(recordId, cleanPools, shopId)
  );
}

export async function syncSaveBalancePools(
  pools: BalanceTransferPools,
  shopIdOverride?: string
): Promise<void> {
  const shopId = (shopIdOverride || getActiveFirebaseShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const clean = cleanForFirestore({
    ...pools,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'balancePools', docId: 'main_pools', action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('balancePools', 'main_pools', shopId), clean, { merge: true });
    }
  );
}

export async function syncSaveRepair(repair: RepairJob): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore(repair);
  await executeOfflineMutation(
    { shopId, collection: 'repairs', docId: repair.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('repairs', repair.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteRepair(repairId: string): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'repairs', docId: repairId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('repairs', repairId, shopId));
    }
  );
}

export async function syncSaveCustomerDue(due: CustomerDueRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore(due);
  await executeOfflineMutation(
    { shopId, collection: 'customerDues', docId: due.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('customerDues', due.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteCustomerDue(dueId: string): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'customerDues', docId: dueId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('customerDues', dueId, shopId));
    }
  );
}

export function subscribeToPurchases(
  onUpdate: (purchases: PurchaseRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('purchases', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedPurchaseIds();
      const list: PurchaseRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as PurchaseRecord;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() -
          new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/purchases`);
      if (onError) onError(err);
    }
  );
}

async function _directSyncSavePurchase(
  sanitizedPurchase: PurchaseRecord,
  affectedItems?: InventoryItem[],
  shopIdOverride?: string
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const batch = writeBatch(db);
  const purchaseRef = getShopDocRef('purchases', sanitizedPurchase.id, shopId);
  batch.set(purchaseRef, cleanForFirestore(sanitizedPurchase), { merge: true });

  if (affectedItems && affectedItems.length > 0) {
    for (const inv of affectedItems) {
      const sanitizedInv: InventoryItem = {
        ...inv,
        buyPrice: Number(inv.buyPrice) || 0,
        sellPrice: Number(inv.sellPrice) || 0,
        stockQuantity: Number(inv.stockQuantity) || 0,
        imeiList: Array.isArray(inv.imeiList) ? inv.imeiList.map(String) : [],
        soldImeiList: Array.isArray(inv.soldImeiList) ? inv.soldImeiList : [],
      };
      const invRef = getShopDocRef('inventory', sanitizedInv.id, shopId);
      batch.set(invRef, cleanForFirestore(sanitizedInv), { merge: true });
    }
  }

  try {
    await batch.commit();
  } catch (err: any) {
    console.warn('[Firestore] Batch purchase sync warning, trying single doc sync:', err);
    try {
      await setDoc(purchaseRef, cleanForFirestore(sanitizedPurchase), { merge: true });
    } catch (singleErr) {
      handleFirestoreError(singleErr, OperationType.WRITE, `purchases/${sanitizedPurchase.id}`);
      throw singleErr;
    }
  }
}

export async function syncSavePurchase(
  purchase: PurchaseRecord,
  updatedInventory?: InventoryItem[]
): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const sanitizedPurchase: PurchaseRecord = cleanForFirestore({
    ...purchase,
    supplierName: (purchase.supplierName && purchase.supplierName.trim()) ? purchase.supplierName.trim() : 'General Supplier',
    subtotal: Number(purchase.subtotal) || 0,
    totalAmount: Number(purchase.totalAmount) || 0,
    paidAmount: Number(purchase.paidAmount) || 0,
    dueAmount: Number(purchase.dueAmount) || 0,
    extraCost: Number(purchase.extraCost) || 0,
    shipping: Number(purchase.shipping) || 0,
    adjustment: Number(purchase.adjustment) || 0,
    discount: Number(purchase.discount) || 0,
    items: (purchase.items || []).map((it) => ({
      ...it,
      buyPrice: Number(it.buyPrice) || 0,
      sellPrice: Number(it.sellPrice) || 0,
      quantity: Math.max(1, Number(it.quantity) || 1),
      totalCost: Number(it.totalCost) || (Number(it.buyPrice) || 0) * (Math.max(1, Number(it.quantity) || 1)),
      discount: Number(it.discount) || 0,
      tax: Number(it.tax) || 0,
      imeis: Array.isArray(it.imeis) ? it.imeis.map(String) : [],
    })),
  });

  if (sanitizedPurchase.attachedBillImage && sanitizedPurchase.attachedBillImage.length > 350000) {
    delete (sanitizedPurchase as any).attachedBillImage;
  }

  let affectedItems: InventoryItem[] | undefined;
  if (updatedInventory && updatedInventory.length > 0) {
    const purchasedProductNames = new Set(
      sanitizedPurchase.items.map((it) => it.productName.toLowerCase())
    );
    const purchasedProductIds = new Set(
      sanitizedPurchase.items.map((it) => it.productId).filter(Boolean)
    );
    affectedItems = updatedInventory
      .filter(
        (inv) => purchasedProductIds.has(inv.id) || purchasedProductNames.has(inv.name.toLowerCase())
      )
      .map((inv) => cleanForFirestore(inv));
  }

  await executeOfflineMutation(
    {
      shopId,
      collection: 'purchases',
      docId: sanitizedPurchase.id,
      action: 'batch_purchase',
      payload: sanitizedPurchase,
      extraPayload: affectedItems,
    },
    () => _directSyncSavePurchase(sanitizedPurchase, affectedItems, shopId)
  );
}

export async function syncDeletePurchase(purchaseId: string): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'purchases', docId: purchaseId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('purchases', purchaseId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Realtime Consignment Subscriptions & Operations
// -------------------------------------------------------------
export function subscribeToConsignments(
  onUpdate: (consignments: ConsignmentItem[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('consignments', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedConsignmentIds();
      const list: ConsignmentItem[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as ConsignmentItem;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() -
          new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/consignments`);
      if (onError) onError(err);
    }
  );
}

async function _directSyncSaveConsignment(
  consignment: ConsignmentItem,
  updatedInventory?: InventoryItem[],
  shopIdOverride?: string
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const batch = writeBatch(db);
  const consignmentRef = getShopDocRef('consignments', consignment.id, shopId);
  batch.set(consignmentRef, cleanForFirestore(consignment), { merge: true });

  if (updatedInventory && updatedInventory.length > 0) {
    for (const inv of updatedInventory) {
      const invRef = getShopDocRef('inventory', inv.id, shopId);
      batch.set(invRef, cleanForFirestore(inv), { merge: true });
    }
  }

  await batch.commit();
}

export async function syncSaveConsignment(
  consignment: ConsignmentItem,
  updatedInventory?: InventoryItem[]
): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const cleanConsignment = cleanForFirestore(consignment);
  const cleanInv = updatedInventory ? updatedInventory.map((i) => cleanForFirestore(i)) : undefined;
  await executeOfflineMutation(
    {
      shopId,
      collection: 'consignments',
      docId: cleanConsignment.id,
      action: 'batch_consignment',
      payload: cleanConsignment,
      extraPayload: cleanInv,
    },
    () => _directSyncSaveConsignment(cleanConsignment, cleanInv, shopId)
  );
}

export async function syncDeleteConsignment(consignmentId: string): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'consignments', docId: consignmentId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('consignments', consignmentId, shopId));
    }
  );
}

// CUSTOMER & PARTY MUTATION HELPERS
export async function syncSaveCustomer(customer: CustomerRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...customer,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'customers', docId: customer.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('customers', customer.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteCustomer(customerId: string): Promise<void> {
  addDeletedCustomerId(customerId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'customers', docId: customerId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('customers', customerId, shopId));
    }
  );
}

export async function syncSaveParty(party: PartySupplierRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...party,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'parties', docId: party.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('parties', party.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteParty(partyId: string): Promise<void> {
  addDeletedPartyId(partyId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'parties', docId: partyId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('parties', partyId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Owner Handover Purchases & Settlements Realtime Sync
// -------------------------------------------------------------
export function subscribeToOwnerHandoverPurchases(
  onUpdate: (items: OwnerHandoverPurchase[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('ownerHandoverPurchases', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedOwnerHandoverPurchaseIds();
      const list: OwnerHandoverPurchase[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as OwnerHandoverPurchase;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/ownerHandoverPurchases`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveOwnerHandoverPurchase(item: OwnerHandoverPurchase): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...item,
    supplierName: (item.supplierName && item.supplierName.trim()) ? item.supplierName.trim() : 'Supplier',
    amount: Math.max(0, Number(item.amount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'ownerHandoverPurchases', docId: item.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('ownerHandoverPurchases', item.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteOwnerHandoverPurchase(purchaseId: string): Promise<void> {
  addDeletedOwnerHandoverPurchaseId(purchaseId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'ownerHandoverPurchases', docId: purchaseId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('ownerHandoverPurchases', purchaseId, shopId));
    }
  );
}

export function subscribeToOwnerHandovers(
  onUpdate: (items: OwnerHandoverRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('ownerHandovers', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedOwnerHandoverIds();
      const list: OwnerHandoverRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as OwnerHandoverRecord;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.handoverDate || b.createdAt).getTime() -
          new Date(a.handoverDate || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/ownerHandovers`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveOwnerHandover(record: OwnerHandoverRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...record,
    totalSale: Number(record.totalSale) || 0,
    totalProfit: Number(record.totalProfit) || 0,
    handoverPurchasesTotal: Math.max(0, Number(record.handoverPurchasesTotal) || 0),
    netHandoverAmount: Number(record.netHandoverAmount) || 0,
    purchaseCount: Math.max(0, Number(record.purchaseCount) || 0),
    invoiceCount: Math.max(0, Number(record.invoiceCount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'ownerHandovers', docId: record.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('ownerHandovers', record.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteOwnerHandover(handoverId: string): Promise<void> {
  addDeletedOwnerHandoverId(handoverId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'ownerHandovers', docId: handoverId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('ownerHandovers', handoverId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Cash Drawer & Bank Account Entries Realtime Sync
// -------------------------------------------------------------
export function subscribeToCashBankEntries(
  onUpdate: (entries: CashBankEntry[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('cashBankEntries', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedCashBankEntryIds();
      const list: CashBankEntry[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as CashBankEntry;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/cashBankEntries`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveCashBankEntry(entry: CashBankEntry): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...entry,
    amount: Math.max(0, Number(entry.amount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'cashBankEntries', docId: entry.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('cashBankEntries', entry.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteCashBankEntry(entryId: string): Promise<void> {
  addDeletedCashBankEntryId(entryId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'cashBankEntries', docId: entryId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('cashBankEntries', entryId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Field Sale Agents & Staff Realtime Sync
// -------------------------------------------------------------
export function subscribeToFieldAgents(
  onUpdate: (agents: FieldAgent[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('fieldAgents', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedFieldAgentIds();
      const list: FieldAgent[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as FieldAgent;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/fieldAgents`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveFieldAgent(agent: FieldAgent): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...agent,
    name: (agent.name && agent.name.trim()) ? agent.name.trim() : 'Sales Agent',
    baseSalary: Math.max(0, Number(agent.baseSalary) || 0),
    commissionRate: Math.max(0, Number(agent.commissionRate) || 0),
    ...(typeof agent.commissionTargetAmount === 'number'
      ? { commissionTargetAmount: Math.max(0, Number(agent.commissionTargetAmount) || 0) }
      : {}),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'fieldAgents', docId: agent.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('fieldAgents', agent.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteFieldAgent(agentId: string): Promise<void> {
  addDeletedFieldAgentId(agentId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'fieldAgents', docId: agentId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('fieldAgents', agentId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Bank Accounts Portfolio Realtime Sync
// -------------------------------------------------------------
export function subscribeToBankAccounts(
  onUpdate: (accounts: BankAccount[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('bankAccounts', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedBankAccountIds();
      const list: BankAccount[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as BankAccount;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort((a, b) => {
        if (Boolean(b.isDefault) !== Boolean(a.isDefault)) return b.isDefault ? 1 : -1;
        return (a.bankName || '').localeCompare(b.bankName || '');
      });
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/bankAccounts`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveBankAccount(account: BankAccount): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...account,
    bankName: (account.bankName && account.bankName.trim()) ? account.bankName.trim() : 'Bank',
    accountName: (account.accountName && account.accountName.trim()) ? account.accountName.trim() : 'Main Account',
    openingBalance: Number(account.openingBalance) || 0,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'bankAccounts', docId: account.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('bankAccounts', account.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteBankAccount(accountId: string): Promise<void> {
  addDeletedBankAccountId(accountId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'bankAccounts', docId: accountId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('bankAccounts', accountId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Field Agent Hand Cash Handover Records Realtime Sync
// -------------------------------------------------------------
export function subscribeToAgentHandovers(
  onUpdate: (handovers: AgentHandoverRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('agentHandovers', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedAgentHandoverIds();
      const list: AgentHandoverRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as AgentHandoverRecord;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/agentHandovers`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveAgentHandover(handover: AgentHandoverRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...handover,
    agentName: (handover.agentName && handover.agentName.trim()) ? handover.agentName.trim() : 'Agent',
    amount: Math.max(0, Number(handover.amount) || 0),
    destination: handover.destination === 'bank' ? 'bank' : 'cash_drawer',
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'agentHandovers', docId: handover.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('agentHandovers', handover.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteAgentHandover(handoverId: string): Promise<void> {
  addDeletedAgentHandoverId(handoverId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'agentHandovers', docId: handoverId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('agentHandovers', handoverId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Used Phone Purchases / Trade-In History Realtime Sync
// -------------------------------------------------------------
export function subscribeToUsedPhones(
  onUpdate: (usedPhones: UsedPhonePurchase[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('usedPhones', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedUsedPhoneIds();
      const list: UsedPhonePurchase[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as UsedPhonePurchase;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/usedPhones`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveUsedPhone(record: UsedPhonePurchase): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const sanitized: UsedPhonePurchase = cleanForFirestore({
    ...record,
    sellerName: (record.sellerName && record.sellerName.trim()) ? record.sellerName.trim() : 'Seller',
    sellerPhone: (record.sellerPhone || '').trim(),
    brand: (record.brand || 'Other').trim(),
    model: (record.model || '').trim(),
    imei1: (record.imei1 || '').trim(),
    buyPrice: Math.max(0, Number(record.buyPrice) || 0),
    paidAmount: Math.max(0, Number(record.paidAmount) || 0),
    updatedAt: new Date().toISOString(),
  });
  if (sanitized.sellerPhotoOrIdUrl && sanitized.sellerPhotoOrIdUrl.length > 350000) {
    delete (sanitized as any).sellerPhotoOrIdUrl;
  }
  await executeOfflineMutation(
    { shopId, collection: 'usedPhones', docId: sanitized.id, action: 'upsert', payload: sanitized },
    async () => {
      await setDoc(getShopDocRef('usedPhones', sanitized.id, shopId), sanitized, { merge: true });
    }
  );
}

export async function syncDeleteUsedPhone(recordId: string): Promise<void> {
  addDeletedUsedPhoneId(recordId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'usedPhones', docId: recordId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('usedPhones', recordId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Customer Advances / Booking Deposits History Realtime Sync
// -------------------------------------------------------------
export function subscribeToCustomerAdvances(
  onUpdate: (advances: CustomerAdvanceRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('customerAdvances', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedCustomerAdvanceIds();
      const list: CustomerAdvanceRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as CustomerAdvanceRecord;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/customerAdvances`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveCustomerAdvance(advance: CustomerAdvanceRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...advance,
    customerName: (advance.customerName && advance.customerName.trim()) ? advance.customerName.trim() : 'Customer',
    customerPhone: (advance.customerPhone || '').trim(),
    amount: Math.max(0, Number(advance.amount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'customerAdvances', docId: advance.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('customerAdvances', advance.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteCustomerAdvance(advanceId: string): Promise<void> {
  addDeletedCustomerAdvanceId(advanceId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'customerAdvances', docId: advanceId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('customerAdvances', advanceId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Daily Cash Closings (Z-Closing) Realtime Sync
// -------------------------------------------------------------
export function subscribeToCashClosings(
  onUpdate: (closings: DailyCashClosing[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('cashClosings', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedCashClosingIds();
      const list: DailyCashClosing[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as DailyCashClosing;
        if (!item || !item.id) return;
        if (deletedIds.has(item.id)) {
          return;
        }
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.closedAt || b.date).getTime() - new Date(a.closedAt || a.date).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/cashClosings`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveCashClosing(closing: DailyCashClosing): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...closing,
    openingCash: Number(closing.openingCash) || 0,
    posSalesCash: Number(closing.posSalesCash) || 0,
    dueCollectedCash: Number(closing.dueCollectedCash) || 0,
    repairsCash: Number(closing.repairsCash) || 0,
    transfersCashIn: Number(closing.transfersCashIn) || 0,
    manualCashIn: Number(closing.manualCashIn) || 0,
    expensesCash: Number(closing.expensesCash) || 0,
    usedPhoneBuyCash: Number(closing.usedPhoneBuyCash) || 0,
    purchasesCash: Number(closing.purchasesCash) || 0,
    manualCashOut: Number(closing.manualCashOut) || 0,
    expectedCash: Number(closing.expectedCash) || 0,
    actualCashCounted: Number(closing.actualCashCounted) || 0,
    difference: Number(closing.difference) || 0,
  });
  await executeOfflineMutation(
    { shopId, collection: 'cashClosings', docId: closing.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('cashClosings', closing.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteCashClosing(closingId: string): Promise<void> {
  addDeletedCashClosingId(closingId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'cashClosings', docId: closingId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('cashClosings', closingId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Multi-Godown Locations & Stock Transfers Realtime Sync
// -------------------------------------------------------------
export function subscribeToGodowns(
  onUpdate: (godowns: Godown[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('godowns', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedGodownIds();
      const list: Godown[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as Godown;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort((a, b) => {
        if (Boolean(b.isDefault) !== Boolean(a.isDefault)) return b.isDefault ? 1 : -1;
        return (a.name || '').localeCompare(b.name || '');
      });
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/godowns`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveGodown(godown: Godown): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...godown,
    name: (godown.name && godown.name.trim()) ? godown.name.trim() : 'Main Godown',
    status: godown.status === 'inactive' ? 'inactive' : 'active',
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'godowns', docId: godown.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('godowns', godown.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteGodown(godownId: string): Promise<void> {
  addDeletedGodownId(godownId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'godowns', docId: godownId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('godowns', godownId, shopId));
    }
  );
}

export function subscribeToStockTransfers(
  onUpdate: (transfers: StockTransferRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('stockTransfers', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedStockTransferIds();
      const list: StockTransferRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as StockTransferRecord;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort(
        (a, b) =>
          new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/stockTransfers`);
      if (onError) onError(err);
    }
  );
}

async function _directSyncSaveStockTransfer(
  transfer: StockTransferRecord,
  updatedInventory?: InventoryItem[],
  shopIdOverride?: string
): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const batch = writeBatch(db);
  batch.set(getShopDocRef('stockTransfers', transfer.id, shopId), cleanForFirestore(transfer), {
    merge: true,
  });

  if (updatedInventory && updatedInventory.length > 0) {
    for (const inv of updatedInventory) {
      batch.set(getShopDocRef('inventory', inv.id, shopId), cleanForFirestore(inv), { merge: true });
    }
  }

  await batch.commit();
}

export async function syncSaveStockTransfer(
  transfer: StockTransferRecord,
  updatedInventory?: InventoryItem[]
): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const cleanTransfer = cleanForFirestore({
    ...transfer,
    quantity: Math.max(1, Number(transfer.quantity) || 1),
    updatedAt: new Date().toISOString(),
  });
  const cleanInv = updatedInventory ? updatedInventory.map((i) => cleanForFirestore(i)) : undefined;

  await executeOfflineMutation(
    {
      shopId,
      collection: 'stockTransfers',
      docId: cleanTransfer.id,
      action: 'batch_stock_transfer',
      payload: cleanTransfer,
      extraPayload: cleanInv,
    },
    () => _directSyncSaveStockTransfer(cleanTransfer, cleanInv, shopId)
  );
}

export async function syncDeleteStockTransfer(transferId: string): Promise<void> {
  addDeletedStockTransferId(transferId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'stockTransfers', docId: transferId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('stockTransfers', transferId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Post-Dated Cheques (PDC) Register & Multi-Doc Atomic Batch
// -------------------------------------------------------------
export function subscribeToPdcCheques(
  onUpdate: (cheques: PdcChequeRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('pdcCheques', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedPdcChequeIds();
      const list: PdcChequeRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as PdcChequeRecord;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort((a, b) => (b.dueDate || b.issueDate || '').localeCompare(a.dueDate || a.issueDate || ''));
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/pdcCheques`);
      if (onError) onError(err);
    }
  );
}

export async function syncSavePdcCheque(cheque: PdcChequeRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...cheque,
    amount: Math.max(0, Number(cheque.amount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'pdcCheques', docId: cheque.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('pdcCheques', cheque.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeletePdcCheque(chequeId: string): Promise<void> {
  addDeletedPdcChequeId(chequeId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'pdcCheques', docId: chequeId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('pdcCheques', chequeId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Sale Orders (Strict Per-Shop Isolation)
// -------------------------------------------------------------
export function subscribeToSaleOrders(
  onUpdate: (orders: SaleOrder[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('saleOrders', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedSaleOrderIds();
      const list: SaleOrder[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as SaleOrder;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/saleOrders`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveSaleOrder(order: SaleOrder): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...order,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'saleOrders', docId: order.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('saleOrders', order.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteSaleOrder(orderId: string): Promise<void> {
  addDeletedSaleOrderId(orderId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'saleOrders', docId: orderId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('saleOrders', orderId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Credit Notes & Debit Notes (Strict Per-Shop Isolation)
// -------------------------------------------------------------
export function subscribeToCreditDebitNotes(
  onUpdate: (notes: CreditDebitNote[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('creditDebitNotes', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedCreditDebitNoteIds();
      const list: CreditDebitNote[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as CreditDebitNote;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/creditDebitNotes`);
      if (onError) onError(err);
    }
  );
}

export async function syncSaveCreditDebitNote(note: CreditDebitNote): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...note,
    taxableAmount: Math.max(0, Number(note.taxableAmount) || 0),
    vatAmount: Math.max(0, Number(note.vatAmount) || 0),
    totalAmount: Math.max(0, Number(note.totalAmount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'creditDebitNotes', docId: note.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('creditDebitNotes', note.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeleteCreditDebitNote(noteId: string): Promise<void> {
  addDeletedCreditDebitNoteId(noteId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'creditDebitNotes', docId: noteId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('creditDebitNotes', noteId, shopId));
    }
  );
}

// -------------------------------------------------------------
// Payment In & Payment Out (Strict Per-Shop Isolation)
// -------------------------------------------------------------
export function subscribeToPartyPayments(
  onUpdate: (payments: PartyPaymentRecord[], meta?: FirestoreSnapshotMeta) => void,
  onError?: (err: any) => void
): () => void {
  const shopId = getActiveFirebaseShopId();
  const collRef = getShopCollectionRef('partyPayments', shopId);
  return onSnapshot(
    collRef,
    (snapshot) => {
      const deletedIds = getDeletedPartyPaymentIds();
      const list: PartyPaymentRecord[] = [];
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as PartyPaymentRecord;
        if (!item || !item.id || deletedIds.has(item.id)) return;
        list.push(item);
      });
      list.sort((a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime());
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `shop:${shopId}/partyPayments`);
      if (onError) onError(err);
    }
  );
}

export async function syncSavePartyPayment(payment: PartyPaymentRecord): Promise<void> {
  const shopId = getActiveFirebaseShopId();
  const clean = cleanForFirestore({
    ...payment,
    amount: Math.max(0, Number(payment.amount) || 0),
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    { shopId, collection: 'partyPayments', docId: payment.id, action: 'upsert', payload: clean },
    async () => {
      await setDoc(getShopDocRef('partyPayments', payment.id, shopId), clean, { merge: true });
    }
  );
}

export async function syncDeletePartyPayment(paymentId: string): Promise<void> {
  addDeletedPartyPaymentId(paymentId);
  const shopId = getActiveFirebaseShopId();
  await executeOfflineMutation(
    { shopId, collection: 'partyPayments', docId: paymentId, action: 'delete' },
    async () => {
      await deleteDoc(getShopDocRef('partyPayments', paymentId, shopId));
    }
  );
}

export interface MultiDocBatchOp {
  collection: string;
  docId: string;
  data: any;
}

async function _directSyncMultiDocBatch(ops: MultiDocBatchOp[], shopIdOverride?: string): Promise<void> {
  const shopId = shopIdOverride || getActiveFirebaseShopId();
  const BATCH_LIMIT = 400;
  let batch = writeBatch(db);
  let count = 0;
  for (const op of ops) {
    if (!op || !op.collection || !op.docId) continue;
    batch.set(getShopDocRef(op.collection, op.docId, shopId), cleanForFirestore(op.data), {
      merge: true,
    });
    count++;
    if (count >= BATCH_LIMIT) {
      await batch.commit();
      batch = writeBatch(db);
      count = 0;
    }
  }
  if (count > 0) {
    await batch.commit();
  }
}

export async function syncMultiDocBatch(batchKey: string, ops: MultiDocBatchOp[]): Promise<void> {
  if (!ops || ops.length === 0) return;
  const shopId = getActiveFirebaseShopId();
  const cleanOps = ops.map((op) => ({
    collection: op.collection,
    docId: op.docId,
    data: cleanForFirestore(op.data),
  }));
  await executeOfflineMutation(
    {
      shopId,
      collection: cleanOps[0].collection,
      docId: batchKey,
      action: 'batch_multi_doc',
      payload: cleanOps,
    },
    () => _directSyncMultiDocBatch(cleanOps, shopId)
  );
}

// Permanently purge ONLY legacy mock prod-* products (NEVER purge any INV-* invoices)
export async function purgeLegacyMockData(): Promise<void> {
  const LEGACY_PURGE_FLAG = 'bulbul_legacy_mock_purged_v2';
  try {
    if (typeof window !== 'undefined' && window.localStorage?.getItem(LEGACY_PURGE_FLAG) === '1') {
      return;
    }
    if (!isBrowserOnline() || getCloudSyncMode() === 'economy') {
      return;
    }
    const shopId = getActiveFirebaseShopId();
    const batch = writeBatch(db);
    let count = 0;

    for (const prodId of LEGACY_MOCK_PROD_IDS) {
      const prodRef = getShopDocRef('inventory', prodId, shopId);
      batch.delete(prodRef);
      count++;
    }

    if (count > 0) {
      await batch.commit();
      if (typeof window !== 'undefined') {
        window.localStorage?.setItem(LEGACY_PURGE_FLAG, '1');
      }
      console.log('[Firestore] Legacy mock products purged (real invoices strictly preserved).');
    }
  } catch (err) {
    console.warn('[Firestore] Error while purging legacy mock items:', err);
  }
}

// Completely purges VAT audit transaction history for the ACTIVE shop ONLY
export async function purgeAllVatAuditHistory(): Promise<void> {
  try {
    const shopId = getActiveFirebaseShopId();
    const [invSnap, purchasesSnap] = await Promise.all([
      getDocs(getShopCollectionRef('invoices', shopId)),
      getDocs(getShopCollectionRef('purchases', shopId)),
    ]);

    const currentBatch = writeBatch(db);
    let count = 0;

    invSnap.forEach((docSnap) => {
      addDeletedInvoiceId(docSnap.id);
      currentBatch.delete(docSnap.ref);
      count++;
    });

    purchasesSnap.forEach((docSnap) => {
      addDeletedPurchaseId(docSnap.id);
      currentBatch.delete(docSnap.ref);
      count++;
    });

    saveStoredInvoices([]);
    saveStoredPurchases([]);

    if (count > 0) {
      await currentBatch.commit();
      console.log(`[Firestore] Purged ${count} audit records for shop ${shopId}.`);
    }
  } catch (err) {
    console.error('[Firestore Purge VAT Audit Error]', err);
  }
}

export async function seedInitialDataIfEmpty(
  _seedInventory?: InventoryItem[],
  _seedInvoices?: Invoice[],
  _seedSettings?: ShopSettings
): Promise<boolean> {
  await purgeLegacyMockData();
  return false;
}

// Strictly restores backup ONLY into the currently active shop namespace
export async function syncFullRestore(backup: {
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
  expenses?: ShopExpense[];
  balanceTransfers?: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  repairs?: RepairJob[];
  customerDues?: CustomerDueRecord[];
  purchases?: PurchaseRecord[];
  consignments?: ConsignmentItem[];
  customers?: CustomerRecord[];
  parties?: PartySupplierRecord[];
  ownerHandoverPurchases?: OwnerHandoverPurchase[];
  ownerHandovers?: OwnerHandoverRecord[];
  cashBankEntries?: CashBankEntry[];
  bankAccounts?: BankAccount[];
  fieldAgents?: FieldAgent[];
  agentHandovers?: AgentHandoverRecord[];
  usedPhones?: UsedPhonePurchase[];
  customerAdvances?: CustomerAdvanceRecord[];
  cashClosings?: DailyCashClosing[];
  godowns?: Godown[];
  stockTransfers?: StockTransferRecord[];
  pdcCheques?: PdcChequeRecord[];
  saleOrders?: SaleOrder[];
  creditDebitNotes?: CreditDebitNote[];
  partyPayments?: PartyPaymentRecord[];
},
  options?: {
    targetShopId?: string;
    isShopMigration?: boolean;
  }
): Promise<void> {
  const shopId = (options?.targetShopId || getActiveFirebaseShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const BATCH_LIMIT = 80;

  const optionalCollections: {
    name: string;
    items?: { id: string }[];
  }[] = [
    { name: 'repairs', items: backup.repairs },
    { name: 'customerDues', items: backup.customerDues },
    { name: 'purchases', items: backup.purchases },
    { name: 'consignments', items: backup.consignments },
    { name: 'customers', items: backup.customers },
    { name: 'parties', items: backup.parties },
    { name: 'ownerHandoverPurchases', items: backup.ownerHandoverPurchases },
    { name: 'ownerHandovers', items: backup.ownerHandovers },
    { name: 'cashBankEntries', items: backup.cashBankEntries },
    { name: 'bankAccounts', items: backup.bankAccounts },
    { name: 'fieldAgents', items: backup.fieldAgents },
    { name: 'agentHandovers', items: backup.agentHandovers },
    { name: 'usedPhones', items: backup.usedPhones },
    { name: 'customerAdvances', items: backup.customerAdvances },
    { name: 'cashClosings', items: backup.cashClosings },
    { name: 'godowns', items: backup.godowns },
    { name: 'stockTransfers', items: backup.stockTransfers },
    { name: 'pdcCheques', items: backup.pdcCheques },
    { name: 'saleOrders', items: backup.saleOrders },
    { name: 'creditDebitNotes', items: backup.creditDebitNotes },
    { name: 'partyPayments', items: backup.partyPayments },
  ];

  const [invSnap, invoicesSnap, expensesSnap, transfersSnap, ...optionalSnaps] = await Promise.all([
    getDocs(getShopCollectionRef('inventory', shopId)),
    getDocs(getShopCollectionRef('invoices', shopId)),
    getDocs(getShopCollectionRef('expenses', shopId)),
    getDocs(getShopCollectionRef('balanceTransfers', shopId)),
    ...optionalCollections.map((c) =>
      Array.isArray(c.items) ? getDocs(getShopCollectionRef(c.name, shopId)) : Promise.resolve(null)
    ),
  ]);

  const restoredInvIdSet = new Set(backup.inventory.map((i) => i.id));
  const restoredInvoiceIdSet = new Set(backup.invoices.map((i) => i.id));
  const restoredExpenseIdSet = new Set((backup.expenses || []).map((e) => e.id));
  const restoredTransferIdSet = new Set((backup.balanceTransfers || []).map((t) => t.id));

  const deleteRefs: DocumentReference[] = [];
  invSnap.forEach((d) => {
    if (!restoredInvIdSet.has(d.id)) {
      deleteRefs.push(getShopDocRef('inventory', d.id, shopId));
    }
  });
  invoicesSnap.forEach((d) => {
    if (!restoredInvoiceIdSet.has(d.id)) {
      deleteRefs.push(getShopDocRef('invoices', d.id, shopId));
    }
  });
  expensesSnap.forEach((d) => {
    if (!restoredExpenseIdSet.has(d.id)) {
      deleteRefs.push(getShopDocRef('expenses', d.id, shopId));
    }
  });
  transfersSnap.forEach((d) => {
    if (!restoredTransferIdSet.has(d.id)) {
      deleteRefs.push(getShopDocRef('balanceTransfers', d.id, shopId));
    }
  });

  optionalCollections.forEach((col, idx) => {
    const snap = optionalSnaps[idx];
    if (!snap || !Array.isArray(col.items)) return;
    const restoredSet = new Set(col.items.map((x) => x.id));
    snap.forEach((d) => {
      if (!restoredSet.has(d.id)) {
        deleteRefs.push(getShopDocRef(col.name, d.id, shopId));
      }
    });
  });

  let currentBatch = writeBatch(db);
  let opCount = 0;

  for (const ref of deleteRefs) {
    currentBatch.delete(ref);
    opCount++;
    if (opCount >= BATCH_LIMIT) {
      await commitBatchSafely(currentBatch);
      await sleepMs(280);
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  }

  const shouldMerge = !options?.isShopMigration;
  const enqueueSet = async (coll: string, id: string, data: any, mergeOverride?: boolean) => {
    const ref = getShopDocRef(coll, id, shopId);
    currentBatch.set(ref, cleanForFirestore(data), { merge: mergeOverride ?? shouldMerge });
    opCount++;
    if (opCount >= BATCH_LIMIT) {
      await commitBatchSafely(currentBatch);
      await sleepMs(280);
      currentBatch = writeBatch(db);
      opCount = 0;
    }
  };

  for (const item of backup.inventory) await enqueueSet('inventory', item.id, item);
  for (const inv of backup.invoices) await enqueueSet('invoices', inv.id, inv);
  if (backup.expenses) for (const exp of backup.expenses) await enqueueSet('expenses', exp.id, exp);
  if (backup.balanceTransfers) for (const tr of backup.balanceTransfers) await enqueueSet('balanceTransfers', tr.id, tr);
  if (backup.repairs) for (const rep of backup.repairs) await enqueueSet('repairs', rep.id, rep);
  if (backup.customerDues) for (const due of backup.customerDues) await enqueueSet('customerDues', due.id, due);
  if (backup.purchases) for (const pur of backup.purchases) await enqueueSet('purchases', pur.id, pur);
  if (backup.consignments) for (const csg of backup.consignments) await enqueueSet('consignments', csg.id, csg);
  if (backup.customers) for (const cust of backup.customers) await enqueueSet('customers', cust.id, cust);
  if (backup.parties) for (const party of backup.parties) await enqueueSet('parties', party.id, party);
  if (backup.ownerHandoverPurchases) for (const ohp of backup.ownerHandoverPurchases) await enqueueSet('ownerHandoverPurchases', ohp.id, ohp);
  if (backup.ownerHandovers) for (const oho of backup.ownerHandovers) await enqueueSet('ownerHandovers', oho.id, oho);
  if (backup.cashBankEntries) for (const cb of backup.cashBankEntries) await enqueueSet('cashBankEntries', cb.id, cb);
  if (backup.bankAccounts) for (const bnk of backup.bankAccounts) await enqueueSet('bankAccounts', bnk.id, bnk);
  if (backup.fieldAgents) for (const ag of backup.fieldAgents) await enqueueSet('fieldAgents', ag.id, ag);
  if (backup.agentHandovers) for (const aho of backup.agentHandovers) await enqueueSet('agentHandovers', aho.id, aho);
  if (backup.usedPhones) for (const up of backup.usedPhones) await enqueueSet('usedPhones', up.id, up);
  if (backup.customerAdvances) for (const adv of backup.customerAdvances) await enqueueSet('customerAdvances', adv.id, adv);
  if (Array.isArray(backup.cashClosings)) {
    for (const cc of backup.cashClosings) await enqueueSet('cashClosings', cc.id, cc);
  }
  if (Array.isArray(backup.godowns)) {
    for (const g of backup.godowns) await enqueueSet('godowns', g.id, g);
  }
  if (Array.isArray(backup.stockTransfers)) {
    for (const stf of backup.stockTransfers) await enqueueSet('stockTransfers', stf.id, stf);
  }
  if (Array.isArray(backup.pdcCheques)) {
    for (const pdc of backup.pdcCheques) await enqueueSet('pdcCheques', pdc.id, pdc);
  }
  if (Array.isArray(backup.saleOrders)) {
    for (const so of backup.saleOrders) await enqueueSet('saleOrders', so.id, so);
  }
  if (Array.isArray(backup.creditDebitNotes)) {
    for (const cdn of backup.creditDebitNotes) await enqueueSet('creditDebitNotes', cdn.id, cdn);
  }
  if (Array.isArray(backup.partyPayments)) {
    for (const pp of backup.partyPayments) await enqueueSet('partyPayments', pp.id, pp);
  }

  if (backup.settings) {
    let finalSettings: ShopSettings;
    if (options?.isShopMigration) {
      const rawBackupLogo = typeof backup.settings.logoUrl === 'string' ? backup.settings.logoUrl.trim() : '';
      const sanitizedMigrationLogo =
        rawBackupLogo && rawBackupLogo !== '/logo.jpg' ? rawBackupLogo : '/quick-bill-logo.png';
      finalSettings = {
        ...backup.settings,
        logoUrl: sanitizedMigrationLogo,
        updatedAt: new Date().toISOString(),
      };
    } else {
      const customLogo = getStoredCustomLogo(shopId);
      const baseDefaults = getDefaultBaseSettingsForShop(shopId);
      const rawBackupLogo = typeof backup.settings.logoUrl === 'string' ? backup.settings.logoUrl.trim() : '';
      const sanitizedBackupLogo =
        shopId !== DEFAULT_MAIN_SHOP_ID && rawBackupLogo === '/logo.jpg' ? '' : rawBackupLogo;
      finalSettings = {
        ...backup.settings,
        logoUrl:
          sanitizedBackupLogo &&
          sanitizedBackupLogo !== '/logo.jpg' &&
          sanitizedBackupLogo !== '/quick-bill-logo.png'
            ? sanitizedBackupLogo
            : customLogo || sanitizedBackupLogo || baseDefaults.logoUrl || (shopId === DEFAULT_MAIN_SHOP_ID ? DEFAULT_SHOP_SETTINGS.logoUrl : '/quick-bill-logo.png'),
        updatedAt: new Date().toISOString(),
      };
    }
    await enqueueSet('settings', 'shop_settings', finalSettings, !options?.isShopMigration);
  }

  if (backup.balancePools) {
    await enqueueSet(
      'balancePools',
      'main_pools',
      {
        ...backup.balancePools,
        updatedAt: new Date().toISOString(),
      },
      !options?.isShopMigration
    );
  }

  if (opCount > 0) {
    await commitBatchSafely(currentBatch);
  }

  console.log(`[Firestore] Full restore completed cleanly for isolated shop ${shopId}.`);
}

// -------------------------------------------------------------
// Offline Outbox Flush & Economy-Mode On-Demand Pull Engine
// -------------------------------------------------------------
async function replaySingleOfflineMutation(entry: OfflineSyncMutation): Promise<void> {
  const isGlobal = entry.shopId === '__global__';
  if (entry.action === 'seed_shop') {
    if (entry.payload) {
      await _directSeedInitialShopSettingsForTenant(entry.payload as ShopTenant);
    }
    return;
  }
  if (entry.action === 'batch_invoice') {
    await _directSyncSaveInvoice(entry.payload as Invoice, entry.extraPayload, entry.shopId, {
      fromOutbox: true,
      mutationUpdatedAt: entry.updatedAt,
    });
    return;
  }
  if (entry.action === 'batch_delete_invoice') {
    await _directSyncDeleteInvoice(entry.docId, entry.extraPayload, entry.shopId);
    return;
  }
  if (entry.action === 'batch_purchase') {
    await _directSyncSavePurchase(entry.payload as PurchaseRecord, entry.extraPayload, entry.shopId);
    return;
  }
  if (entry.action === 'batch_transfer') {
    await _directSyncSaveBalanceTransfer(entry.payload as BalanceTransferRecord, entry.extraPayload, entry.shopId);
    return;
  }
  if (entry.action === 'batch_delete_transfer') {
    await _directSyncDeleteBalanceTransfer(entry.docId, entry.extraPayload, entry.shopId);
    return;
  }
  if (entry.action === 'batch_consignment') {
    await _directSyncSaveConsignment(entry.payload as ConsignmentItem, entry.extraPayload, entry.shopId);
    return;
  }
  if (entry.action === 'batch_stock_transfer') {
    await _directSyncSaveStockTransfer(entry.payload as StockTransferRecord, entry.extraPayload, entry.shopId);
    return;
  }
  if (entry.action === 'batch_multi_doc') {
    await _directSyncMultiDocBatch(Array.isArray(entry.payload) ? entry.payload : [], entry.shopId);
    return;
  }
  const ref = isGlobal
    ? doc(db, entry.collection, entry.docId)
    : getShopDocRef(entry.collection, entry.docId, entry.shopId);
  if (entry.action === 'delete') {
    await deleteDoc(ref);
  } else {
    await setDoc(ref, cleanForFirestore(entry.payload || {}), { merge: true });
  }
}

export async function flushOfflineOutbox(
  allowedShopIdOverride?: string | null
): Promise<{ synced: number; remaining: number }> {
  await hydrateOutboxFromIndexedDb();
  await cleanupObsoleteOutboxMutations();
  const effectiveAllowed =
    allowedShopIdOverride !== undefined ? allowedShopIdOverride : _allowedFlushShopId;
  const queued = getQueuedOutboxMutations().filter((entry) =>
    isMutationAllowedForShop(entry, effectiveAllowed)
  );
  if (queued.length === 0) {
    return { synced: 0, remaining: getQueuedOutboxMutations().length };
  }
  if (!isBrowserOnline()) {
    return { synced: 0, remaining: queued.length };
  }
  if (_outboxFlushInProgress) {
    return _outboxFlushInProgress;
  }

  _outboxFlushInProgress = (async () => {
    setFlushingState(true);
      let synced = 0;
      const syncedShops = new Set<string>();
      try {
        await resumeFirestoreNetwork();
        const latestQueue = getQueuedOutboxMutations().filter((entry) =>
          isMutationAllowedForShop(entry, effectiveAllowed)
        );
        for (const entry of latestQueue) {
          if (!isBrowserOnline()) break;
          try {
            await Promise.race([
              replaySingleOfflineMutation(entry),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('OUTBOX_FLUSH_TIMEOUT')), 20000)
              ),
            ]);
            await removeOfflineMutation(entry.opKey);
            synced++;
            syncedShops.add(entry.shopId);
          } catch (err: any) {
            console.warn(`[OfflineOutbox] Retry deferred for ${entry.opKey}:`, err);
            await enqueueOfflineMutation({
              ...entry,
              retryCount: (entry.retryCount || 0) + 1,
              lastError: String(err?.message || err),
            });
            // Stop batching further items if connection dropped mid-flush
            if (!isBrowserOnline()) break;
          }
        }
        if (synced > 0) {
          syncedShops.forEach((sid) => {
            markCloudSyncTimestamp(undefined, sid === '__global__' ? undefined : sid);
          });
        }
    } finally {
      setFlushingState(false);
      _outboxFlushInProgress = null;
      const remainingAllowed = getQueuedOutboxMutations().filter((entry) =>
        isMutationAllowedForShop(entry, effectiveAllowed)
      ).length;
      if (getCloudSyncMode() === 'economy' && remainingAllowed === 0) {
        await pauseFirestoreNetwork();
      }
    }
    return { synced, remaining: getQueuedOutboxMutations().length };
  })();

  return _outboxFlushInProgress;
}

export interface PulledCloudSnapshot {
  shopTenants: ShopTenant[];
  appUsers: AppUserAccount[];
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings | null;
  expenses: ShopExpense[];
  balanceTransfers: BalanceTransferRecord[];
  balancePools: BalanceTransferPools | null;
  repairs: RepairJob[];
  customerDues: CustomerDueRecord[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  consignments: ConsignmentItem[];
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  cashBankEntries: CashBankEntry[];
  bankAccounts: BankAccount[];
  fieldAgents: FieldAgent[];
  agentHandovers: AgentHandoverRecord[];
  cashClosings: DailyCashClosing[];
  godowns: Godown[];
  stockTransfers: StockTransferRecord[];
  pdcCheques: PdcChequeRecord[];
  saleOrders: SaleOrder[];
  creditDebitNotes: CreditDebitNote[];
  partyPayments: PartyPaymentRecord[];
  globalPublicVerifyUrl?: string;
}

export async function pullShopSnapshotOnce(
  shopIdOverride?: string,
  allowedShopIdOverride?: string | null,
  options?: {
    ignoreDeletedTombstones?: boolean;
    roleType?: 'super_admin' | 'shop_admin' | 'shop_staff';
    userEmail?: string;
  }
): Promise<PulledCloudSnapshot | null> {
  if (!isBrowserOnline()) return null;
  const shopId = (shopIdOverride || getActiveFirebaseShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;

  // Flush local offline changes first so cloud snapshot never lacks recent offline work
  await flushOfflineOutbox(allowedShopIdOverride);
  await resumeFirestoreNetwork();

  const authEmail = (options?.userEmail || auth.currentUser?.email || '').trim().toLowerCase();
  const isSuperRole =
    options?.roleType === 'super_admin' || authEmail === SUPER_ADMIN_EMAIL.toLowerCase();
  const shopsQuery: Query = isSuperRole
    ? collection(db, 'shopTenants')
    : query(collection(db, 'shopTenants'), where('id', '==', shopId));
  const usersQuery: Query | null = isSuperRole
    ? collection(db, 'appUsers')
    : options?.roleType === 'shop_admin'
    ? query(collection(db, 'appUsers'), where('shopId', '==', shopId))
    : authEmail
    ? query(collection(db, 'appUsers'), where('email', '==', authEmail))
    : null;

  const prevStorageShopId = getActiveStorageShopId();
  const switchedStorageScope = prevStorageShopId !== shopId;
  try {
    if (switchedStorageScope) {
      setActiveStorageShopId(shopId, false);
    }

    const [
      shopsSnap,
      usersSnap,
      invSnap,
      invoicesSnap,
      settingsSnap,
      expensesSnap,
      transfersSnap,
      poolsSnap,
      repairsSnap,
      duesSnap,
      purchasesSnap,
      usedPhonesSnap,
      consignmentsSnap,
      customersSnap,
      partiesSnap,
      advancesSnap,
      handoverPurchasesSnap,
      handoversSnap,
      cashBankSnap,
      bankAccountsSnap,
      agentsSnap,
      agentHandoversSnap,
      cashClosingsSnap,
      godownsSnap,
      stockTransfersSnap,
      pdcChequesSnap,
      saleOrdersSnap,
      creditDebitNotesSnap,
      partyPaymentsSnap,
      globalVerifySnap,
    ] = await Promise.all([
      getDocs(shopsQuery).catch(() => null),
      usersQuery ? getDocs(usersQuery).catch(() => null) : Promise.resolve(null),
      getDocs(getShopCollectionRef('inventory', shopId)),
      getDocs(getShopCollectionRef('invoices', shopId)),
      getDocFromServer(getShopDocRef('settings', 'shop_settings', shopId)).catch(() => null),
      getDocs(getShopCollectionRef('expenses', shopId)),
      getDocs(getShopCollectionRef('balanceTransfers', shopId)),
      getDocFromServer(getShopDocRef('balancePools', 'main_pools', shopId)).catch(() => null),
      getDocs(getShopCollectionRef('repairs', shopId)),
      getDocs(getShopCollectionRef('customerDues', shopId)),
      getDocs(getShopCollectionRef('purchases', shopId)),
      getDocs(getShopCollectionRef('usedPhones', shopId)),
      getDocs(getShopCollectionRef('consignments', shopId)),
      getDocs(getShopCollectionRef('customers', shopId)),
      getDocs(getShopCollectionRef('parties', shopId)),
      getDocs(getShopCollectionRef('customerAdvances', shopId)),
      getDocs(getShopCollectionRef('ownerHandoverPurchases', shopId)),
      getDocs(getShopCollectionRef('ownerHandovers', shopId)),
      getDocs(getShopCollectionRef('cashBankEntries', shopId)),
      getDocs(getShopCollectionRef('bankAccounts', shopId)),
      getDocs(getShopCollectionRef('fieldAgents', shopId)),
      getDocs(getShopCollectionRef('agentHandovers', shopId)),
      getDocs(getShopCollectionRef('cashClosings', shopId)),
      getDocs(getShopCollectionRef('godowns', shopId)),
      getDocs(getShopCollectionRef('stockTransfers', shopId)),
      getDocs(getShopCollectionRef('pdcCheques', shopId)),
      getDocs(getShopCollectionRef('saleOrders', shopId)),
      getDocs(getShopCollectionRef('creditDebitNotes', shopId)),
      getDocs(getShopCollectionRef('partyPayments', shopId)),
      getDocFromServer(doc(db, 'globalConfig', 'public_verify')).catch(() => null),
    ]);

    const collect = <T extends { id: string }>(snap: any, deleted?: Set<string>): T[] => {
      const list: T[] = [];
      snap?.forEach((d: any) => {
        const data = d.data() as T;
        if (data && data.id && (!deleted || !deleted.has(data.id))) {
          list.push(data);
        }
      });
      return list;
    };

    const ignoreTombstones = Boolean(options?.ignoreDeletedTombstones);
    const ts = <T,>(fn: () => Set<string>): Set<string> =>
      ignoreTombstones ? new Set<string>() : fn();

    const deletedShops = getDeletedShopTenantIds();
    const shopTenants = collect<ShopTenant>(shopsSnap, deletedShops).map(normalizeShop1TenantEmail);
    if (isSuperRole && !shopTenants.some((s) => s.id === DEFAULT_MAIN_SHOP_ID)) {
      shopTenants.unshift(getDefaultMainShopTenant());
    }
    shopTenants.sort((a, b) => (a.slotNumber || 1) - (b.slotNumber || 1));

    const inventory = collect<InventoryItem>(invSnap, ts(getDeletedInventoryIds)).filter(
      (i) => !LEGACY_MOCK_PROD_IDS.includes(i.id)
    );
    const invoices = collect<Invoice>(invoicesSnap, ts(getDeletedInvoiceIds));

    let settings: ShopSettings | null = null;
    if (settingsSnap && settingsSnap.exists()) {
      const baseDefaults = getDefaultBaseSettingsForShop(shopId);
      const remote = settingsSnap.data() as ShopSettings;
      settings = {
        ...baseDefaults,
        ...remote,
        warrantyPolicy: remote.warrantyPolicy ?? remote.defaultTerms ?? baseDefaults.warrantyPolicy,
      };
    }

    let balancePools: BalanceTransferPools | null = null;
    if (poolsSnap && poolsSnap.exists()) {
      balancePools = poolsSnap.data() as BalanceTransferPools;
    }

    let globalPublicVerifyUrl: string | undefined;
    if (globalVerifySnap && globalVerifySnap.exists()) {
      const data = globalVerifySnap.data() as { publicVerifyBaseUrl?: string };
      globalPublicVerifyUrl = setGlobalPublicVerifyBaseUrl(data?.publicVerifyBaseUrl || '');
    }

    markCloudSyncTimestamp(undefined, shopId);
    return {
      shopTenants,
      appUsers: collect<AppUserAccount>(usersSnap, getDeletedAppUserIds()),
      inventory,
      invoices,
      settings,
      expenses: collect<ShopExpense>(expensesSnap, ts(getDeletedExpenseIds)),
      balanceTransfers: collect<BalanceTransferRecord>(transfersSnap, ts(getDeletedTransferIds)),
      balancePools,
      repairs: collect<RepairJob>(repairsSnap, ts(getDeletedRepairIds)),
      customerDues: collect<CustomerDueRecord>(duesSnap, ts(getDeletedDueIds)),
      purchases: collect<PurchaseRecord>(purchasesSnap, ts(getDeletedPurchaseIds)),
      usedPhones: collect<UsedPhonePurchase>(usedPhonesSnap, ts(getDeletedUsedPhoneIds)),
      consignments: collect<ConsignmentItem>(consignmentsSnap, ts(getDeletedConsignmentIds)),
      customers: collect<CustomerRecord>(customersSnap, ts(getDeletedCustomerIds)),
      parties: collect<PartySupplierRecord>(partiesSnap, ts(getDeletedPartyIds)),
      customerAdvances: collect<CustomerAdvanceRecord>(advancesSnap, ts(getDeletedCustomerAdvanceIds)),
      ownerHandoverPurchases: collect<OwnerHandoverPurchase>(handoverPurchasesSnap, ts(getDeletedOwnerHandoverPurchaseIds)),
      ownerHandovers: collect<OwnerHandoverRecord>(handoversSnap, ts(getDeletedOwnerHandoverIds)),
      cashBankEntries: collect<CashBankEntry>(cashBankSnap, ts(getDeletedCashBankEntryIds)),
      bankAccounts: collect<BankAccount>(bankAccountsSnap, ts(getDeletedBankAccountIds)),
      fieldAgents: collect<FieldAgent>(agentsSnap, ts(getDeletedFieldAgentIds)),
      agentHandovers: collect<AgentHandoverRecord>(agentHandoversSnap, ts(getDeletedAgentHandoverIds)),
      cashClosings: collect<DailyCashClosing>(cashClosingsSnap, ts(getDeletedCashClosingIds)),
      godowns: collect<Godown>(godownsSnap, ts(getDeletedGodownIds)),
      stockTransfers: collect<StockTransferRecord>(stockTransfersSnap, ts(getDeletedStockTransferIds)),
      pdcCheques: collect<PdcChequeRecord>(pdcChequesSnap, ts(getDeletedPdcChequeIds)),
      saleOrders: collect<SaleOrder>(saleOrdersSnap, ts(getDeletedSaleOrderIds)),
      creditDebitNotes: collect<CreditDebitNote>(creditDebitNotesSnap, ts(getDeletedCreditDebitNoteIds)),
      partyPayments: collect<PartyPaymentRecord>(partyPaymentsSnap, ts(getDeletedPartyPaymentIds)),
      globalPublicVerifyUrl,
    };
  } catch (err) {
    console.warn('[Cloud Pull] One-shot pull warning:', err);
    return null;
  } finally {
    if (switchedStorageScope) {
      setActiveStorageShopId(prevStorageShopId, false);
    }
    if (getCloudSyncMode() === 'economy') {
      await pauseFirestoreNetwork();
    }
  }
}

export async function pushMissingLocalRecordsToCloud(params: {
  targetShopId?: string;
  localDatasets: Record<string, any[] | undefined>;
  scanOrphanedShopCaches?: boolean;
}): Promise<{
  pushedTotal: number;
  pushedInvoices: number;
  pushedOther: number;
}> {
  if (!isBrowserOnline()) {
    return { pushedTotal: 0, pushedInvoices: 0, pushedOther: 0 };
  }
  const shopId = (params.targetShopId || getActiveFirebaseShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const wasEconomy = getCloudSyncMode() === 'economy';
  await resumeFirestoreNetwork();

  try {
    const collectionBaseKeys: Record<string, { lsKey: string; getDeleted: () => Set<string> }> = {
      inventory: { lsKey: 'bulbul_inventory_bhd_v2', getDeleted: getDeletedInventoryIds },
      invoices: { lsKey: 'bulbul_invoices_bhd_v2', getDeleted: getDeletedInvoiceIds },
      expenses: { lsKey: 'bulbul_expenses_bhd_v1', getDeleted: getDeletedExpenseIds },
      balanceTransfers: { lsKey: 'bulbul_balance_transfers_v1', getDeleted: getDeletedTransferIds },
      repairs: { lsKey: 'bulbul_repairs_bhd_v1', getDeleted: getDeletedRepairIds },
      customerDues: { lsKey: 'bulbul_customer_dues_bhd_v1', getDeleted: getDeletedDueIds },
      purchases: { lsKey: 'bulbul_purchases_bhd_v1', getDeleted: getDeletedPurchaseIds },
      usedPhones: { lsKey: 'bulbul_used_phones_v1', getDeleted: getDeletedUsedPhoneIds },
      consignments: { lsKey: 'bulbul_consignments_v1', getDeleted: getDeletedConsignmentIds },
      customers: { lsKey: 'bulbul_pos_registered_customers_v1', getDeleted: getDeletedCustomerIds },
      parties: { lsKey: 'bulbul_pos_registered_parties_v1', getDeleted: getDeletedPartyIds },
      customerAdvances: { lsKey: 'bulbul_customer_advances_v1', getDeleted: getDeletedCustomerAdvanceIds },
      ownerHandoverPurchases: { lsKey: 'bulbul_owner_handover_purchases_v1', getDeleted: getDeletedOwnerHandoverPurchaseIds },
      ownerHandovers: { lsKey: 'bulbul_owner_handovers_v1', getDeleted: getDeletedOwnerHandoverIds },
      cashBankEntries: { lsKey: 'bulbul_cash_bank_entries_v1', getDeleted: getDeletedCashBankEntryIds },
      bankAccounts: { lsKey: 'bulbul_bank_accounts_v1', getDeleted: getDeletedBankAccountIds },
      fieldAgents: { lsKey: 'bulbul_field_agents_v1', getDeleted: getDeletedFieldAgentIds },
      agentHandovers: { lsKey: 'bulbul_agent_handovers_v1', getDeleted: getDeletedAgentHandoverIds },
      cashClosings: { lsKey: 'bulbul_cash_closings_v1', getDeleted: getDeletedCashClosingIds },
      godowns: { lsKey: 'bulbul_godowns_v1', getDeleted: getDeletedGodownIds },
      stockTransfers: { lsKey: 'bulbul_stock_transfers_v1', getDeleted: getDeletedStockTransferIds },
      pdcCheques: { lsKey: 'bulbul_pdc_cheques_v1', getDeleted: getDeletedPdcChequeIds },
      saleOrders: { lsKey: 'bulbul_sale_orders_v1', getDeleted: getDeletedSaleOrderIds },
      creditDebitNotes: { lsKey: 'bulbul_credit_debit_notes_v1', getDeleted: getDeletedCreditDebitNoteIds },
      partyPayments: { lsKey: 'bulbul_party_payments_v1', getDeleted: getDeletedPartyPaymentIds },
    };

    // Detect any leftover deleted-shop caches (e.g., shop_shop-2__...) on Mobile/PC when recovering into Primary S1
    const orphanShopIds = new Set<string>();
    if (params.scanOrphanedShopCaches && shopId === DEFAULT_MAIN_SHOP_ID && typeof localStorage !== 'undefined') {
      const deletedShops = getDeletedShopTenantIds();
      deletedShops.forEach((sid) => {
        if (sid && sid !== DEFAULT_MAIN_SHOP_ID) orphanShopIds.add(sid);
      });
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('shop_') && k.includes('__')) {
          const sid = k.slice(5, k.indexOf('__')).trim();
          if (sid && sid !== DEFAULT_MAIN_SHOP_ID && deletedShops.has(sid)) {
            orphanShopIds.add(sid);
          }
        }
      }
    }

    const collNames = Object.keys(collectionBaseKeys);
    const remoteSnaps = await Promise.all(
      collNames.map((name) => getDocs(getShopCollectionRef(name, shopId)))
    );

    const prevStorageShop = getActiveStorageShopId();
    if (prevStorageShop !== shopId) {
      setActiveStorageShopId(shopId, false);
    }

    let pushedInvoices = 0;
    let pushedOther = 0;
    let batch = writeBatch(db);
    let opCount = 0;

    try {
      for (let idx = 0; idx < collNames.length; idx++) {
        const collName = collNames[idx];
        const meta = collectionBaseKeys[collName];
        const snap = remoteSnaps[idx];
        const remoteIds = new Set<string>();
        snap?.forEach((d) => remoteIds.add(d.id));

        const deletedIds = meta.getDeleted();
        const candidateMap = new Map<string, any>();

        const addCandidates = (items?: any[] | null) => {
          if (!Array.isArray(items)) return;
          for (const item of items) {
            if (!item || !item.id) continue;
            if (collName === 'inventory' && LEGACY_MOCK_PROD_IDS.includes(item.id)) continue;
            if (deletedIds.has(item.id)) continue;
            if (remoteIds.has(item.id)) continue;
            if (!candidateMap.has(item.id)) {
              candidateMap.set(item.id, item);
            }
          }
        };

        addCandidates(params.localDatasets[collName]);

        // Also scan active IndexedDB key + any orphaned deleted-shop caches (if S2 -> S1 promoted)
        const activeScopedKey = shopId === DEFAULT_MAIN_SHOP_ID ? meta.lsKey : `shop_${shopId}__${meta.lsKey}`;
        const activeIdb = await idbGetDataset<any[]>(activeScopedKey).catch(() => null);
        addCandidates(activeIdb);

        for (const orphanSid of orphanShopIds) {
          const orphanKey = `shop_${orphanSid}__${meta.lsKey}`;
          try {
            if (typeof localStorage !== 'undefined') {
              const rawLs = localStorage.getItem(orphanKey);
              if (rawLs) addCandidates(JSON.parse(rawLs));
            }
          } catch {
            // ignore
          }
          const orphanIdb = await idbGetDataset<any[]>(orphanKey).catch(() => null);
          addCandidates(orphanIdb);
        }

        for (const item of candidateMap.values()) {
          batch.set(getShopDocRef(collName, item.id, shopId), cleanForFirestore(item), {
            merge: true,
          });
          opCount++;
          if (collName === 'invoices') {
            pushedInvoices++;
          } else {
            pushedOther++;
          }
          if (opCount >= 80) {
            await commitBatchSafely(batch);
            await sleepMs(280);
            batch = writeBatch(db);
            opCount = 0;
          }
        }
      }

      if (opCount > 0) {
        await commitBatchSafely(batch);
      }
      if (pushedInvoices + pushedOther > 0) {
        markCloudSyncTimestamp(undefined, shopId);
      }
    } finally {
      if (prevStorageShop !== shopId) {
        setActiveStorageShopId(prevStorageShop, false);
      }
    }

    return {
      pushedTotal: pushedInvoices + pushedOther,
      pushedInvoices,
      pushedOther,
    };
  } finally {
    if (wasEconomy && getOfflineSnapshot(shopId).pendingCount === 0) {
      await pauseFirestoreNetwork();
    }
  }
}

// -------------------------------------------------------------
// GLOBAL VAT QR VERIFICATION LINK (SUPER ADMIN) & PUBLIC SHOP BRANDING
// -------------------------------------------------------------
export function subscribeToGlobalVerifyConfig(
  onUpdate: (url: string) => void,
  onError?: (err: any) => void
): () => void {
  const docRef = doc(db, 'globalConfig', 'public_verify');
  return onSnapshot(
    docRef,
    (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data() as { publicVerifyBaseUrl?: string };
        const normalized = setGlobalPublicVerifyBaseUrl(data?.publicVerifyBaseUrl || '');
        onUpdate(normalized);
      } else {
        onUpdate(setGlobalPublicVerifyBaseUrl(''));
      }
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, 'globalConfig/public_verify');
      if (onError) onError(err);
    }
  );
}

export async function syncSaveGlobalVerifyUrl(rawUrl: string): Promise<string> {
  const normalized = normalizeVerifyBaseUrl(rawUrl);
  setGlobalPublicVerifyBaseUrl(normalized);
  const payload = cleanForFirestore({
    id: 'public_verify',
    publicVerifyBaseUrl: normalized,
    updatedAt: new Date().toISOString(),
  });
  await executeOfflineMutation(
    {
      shopId: '__global__',
      collection: 'globalConfig',
      docId: 'public_verify',
      action: 'upsert',
      payload,
    },
    async () => {
      try {
        await setDoc(doc(db, 'globalConfig', 'public_verify'), payload, { merge: true });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'globalConfig/public_verify');
        throw err;
      }
    }
  );
  return normalized;
}

export async function syncPublicShopBranding(
  shopId: string,
  shopName: string,
  logoUrl?: string
): Promise<void> {
  const cleanShopId = (shopId || '').trim();
  if (!cleanShopId || !/^[a-zA-Z0-9_\-]+$/.test(cleanShopId) || cleanShopId.length > 128) {
    return;
  }
  const cleanShopName = (shopName || 'Shop').trim().slice(0, 250) || 'Shop';
  const hasLogoArg = typeof logoUrl === 'string';
  const rawLogo = hasLogoArg ? logoUrl.trim() : '';
  const sanitizedLogo =
    cleanShopId !== DEFAULT_MAIN_SHOP_ID && rawLogo === '/logo.jpg'
      ? '/quick-bill-logo.png'
      : rawLogo;
  const safeLogo = sanitizedLogo.length <= 480000 ? sanitizedLogo : '';
  const payload = cleanForFirestore({
    id: cleanShopId,
    shopName: cleanShopName,
    ...(hasLogoArg ? { logoUrl: safeLogo } : {}),
    updatedAt: new Date().toISOString(),
  });
  try {
    await setDoc(doc(db, 'publicShopBranding', cleanShopId), payload, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `publicShopBranding/${cleanShopId}`);
  }
}

export async function fetchPublicShopBranding(
  shopId: string
): Promise<{ shopName: string; logoUrl: string } | null> {
  const cleanShopId = (shopId || '').trim();
  if (!cleanShopId || !/^[a-zA-Z0-9_\-]+$/.test(cleanShopId) || cleanShopId.length > 128) {
    return null;
  }

  const isMainShop = cleanShopId === DEFAULT_MAIN_SHOP_ID;
  const sanitizeLogo = (raw?: string): string => {
    const clean = (raw || '').trim();
    if (!isMainShop && clean === '/logo.jpg') return '';
    return clean;
  };

  let pubShopName = '';
  let pubLogoUrl = '';
  let settingsShopName = '';
  let settingsLogoUrl = '';
  let hasSettingsDoc = false;

  const isSignedInSession = Boolean(auth.currentUser);
  const [pubResult, settingsResult] = await Promise.allSettled([
    getDoc(doc(db, 'publicShopBranding', cleanShopId)),
    isSignedInSession
      ? getDoc(getShopDocRef('settings', 'shop_settings', cleanShopId))
      : Promise.resolve(null),
  ]);

  if (pubResult.status === 'fulfilled') {
    const pubSnap = pubResult.value;
    if (pubSnap.exists()) {
      const data = pubSnap.data() as { shopName?: string; logoUrl?: string };
      pubShopName = (data?.shopName || '').trim();
      pubLogoUrl = sanitizeLogo(data?.logoUrl);
    }
  } else {
    handleFirestoreError(pubResult.reason, OperationType.GET, `publicShopBranding/${cleanShopId}`);
  }

  if (settingsResult.status === 'fulfilled' && settingsResult.value) {
    const settingsSnap = settingsResult.value;
    if (settingsSnap.exists()) {
      hasSettingsDoc = true;
      const sData = settingsSnap.data() as { shopName?: string; logoUrl?: string };
      settingsShopName = (sData?.shopName || '').trim();
      settingsLogoUrl = sanitizeLogo(sData?.logoUrl);
    }
  } else if (settingsResult.status === 'rejected') {
    handleFirestoreError(settingsResult.reason, OperationType.GET, `shop:${cleanShopId}/settings/shop_settings`);
  }

  let shopName = settingsShopName || pubShopName;
  const logoUrl = hasSettingsDoc ? (settingsLogoUrl || (isMainShop ? pubLogoUrl : '')) : pubLogoUrl;

  if (!shopName && isSignedInSession) {
    try {
      const tenantSnap = await getDoc(doc(db, 'shopTenants', cleanShopId));
      if (tenantSnap.exists()) {
        const tData = tenantSnap.data() as { shopName?: string };
        if (tData?.shopName) shopName = tData.shopName.trim();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `shopTenants/${cleanShopId}`);
    }
  }

  if (!shopName && !logoUrl) return null;
  return { shopName, logoUrl };
}

