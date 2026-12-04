import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Cloud,
  CheckCircle2,
  RefreshCw,
  Laptop,
  Smartphone,
  Database,
  Wifi,
  WifiOff,
  X,
  AlertCircle,
  Zap,
  ShieldCheck,
  HardDrive,
  Clock,
  Lock,
  UploadCloud,
  Trash2,
} from 'lucide-react';
import { InventoryItem, Invoice, ShopSettings, ShopTenant } from '../types';
import {
  CloudSyncMode,
  getOutboxForShop,
  removeOfflineMutation,
  cleanupObsoleteOutboxMutations,
  testFirebaseConnection,
} from '../utils/firebase';
import { getShopRemainingDays, isShopLicenseExpired } from '../utils/rbac';
import { useBodyScrollLock } from '../utils/scrollLock';

interface CloudSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
  isCloudSynced: boolean;
  lastSyncTime: Date | null;
  isOnline?: boolean;
  pendingSyncCount?: number;
  isFlushingQueue?: boolean;
  syncMode?: CloudSyncMode;
  onChangeSyncMode?: (mode: CloudSyncMode) => void;
  canChangeSyncMode?: boolean;
  onManualSyncNow?: () => Promise<void> | void;
  onPushMissingLocalToCloud?: () => Promise<{
    pushedTotal: number;
    pushedInvoices: number;
    pushedOther: number;
  }>;
  language?: 'en' | 'bn';
  activeShop?: ShopTenant | null;
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  isOpen,
  onClose,
  inventory,
  invoices,
  settings,
  isCloudSynced,
  lastSyncTime,
  isOnline = true,
  pendingSyncCount = 0,
  isFlushingQueue = false,
  syncMode = 'live',
  onChangeSyncMode,
  canChangeSyncMode = false,
  onManualSyncNow,
  onPushMissingLocalToCloud,
  language = 'en',
  activeShop = null,
}) => {
  const [testing, setTesting] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [pushingMissing, setPushingMissing] = useState(false);
  const [pushNotice, setPushNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ success: boolean; latencyMs: number } | null>(null);

  useBodyScrollLock(isOpen);

  if (!isOpen) return null;

  const isBn = language === 'bn';
  const totalUnits = inventory.reduce((sum, i) => sum + i.stockQuantity, 0);
  const totalSales = invoices.reduce((sum, inv) => sum + inv.total, 0);
  const remainingDays = activeShop ? getShopRemainingDays(activeShop) : null;
  const isLicenseExpired = activeShop ? isShopLicenseExpired(activeShop) : false;
  const isExpiringSoon = !isLicenseExpired && remainingDays !== null && remainingDays <= 7;
  const expiryDateStr = activeShop?.licenseExpiresAt
    ? new Date(activeShop.licenseExpiresAt).toLocaleDateString()
    : null;

  const handleRunTest = async () => {
    setTesting(true);
    setTestResult(null);
    const start = performance.now();
    try {
      const ok = await testFirebaseConnection();
      const end = performance.now();
      setTestResult({
        success: ok,
        latencyMs: Math.round(end - start),
      });
    } catch {
      setTestResult({
        success: false,
        latencyMs: 0,
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSyncNowClick = async () => {
    if (!onManualSyncNow) return;
    setSyncingNow(true);
    setPushNotice(null);
    try {
      await cleanupObsoleteOutboxMutations();
      await onManualSyncNow();
    } finally {
      setSyncingNow(false);
    }
  };

  const handlePushMissingClick = async () => {
    if (!onPushMissingLocalToCloud) return;
    setPushingMissing(true);
    setPushNotice(null);
    try {
      const res = await onPushMissingLocalToCloud();
      if (res.pushedTotal > 0) {
        setPushNotice(
          isBn
            ? `✓ ক্লাউডে পাঠানো সম্পন্ন: ${res.pushedInvoices}টি ইনভয়েস ও ${res.pushedOther}টি অন্যান্য রেকর্ড। এখন অন্য ডিভাইসে "Sync & Pull" দিন।`
            : `✓ Pushed ${res.pushedInvoices} missing invoice(s) & ${res.pushedOther} record(s) to Cloud. Click "Sync & Pull" on your other device.`
        );
      } else {
        setPushNotice(
          isBn
            ? '✓ লোকাল ডিভাইসের সব রেকর্ড আগে থেকেই ক্লাউডে সেভ আছে।'
            : '✓ Cloud already has all local records from this device.'
        );
      }
    } finally {
      setPushingMissing(false);
    }
  };

  const handleClearQueueEntry = async (opKey: string) => {
    await removeOfflineMutation(opKey);
    await cleanupObsoleteOutboxMutations();
  };

  const queuedItems = getOutboxForShop(activeShop?.id);
  const busySync = syncingNow || isFlushingQueue || pushingMissing;

  const modalMarkup = (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center px-3 sm:px-4 bg-slate-900/70 backdrop-blur-xs no-print touch-none"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[92dvh] sm:max-h-[90dvh] flex flex-col touch-auto">
        {/* Header */}
        <div className="bg-linear-to-r from-blue-900 via-blue-800 to-indigo-900 text-white p-3.5 sm:p-5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-xl border ${
                !isOnline
                  ? 'bg-amber-600/30 border-amber-400/50 text-amber-300'
                  : 'bg-blue-700/60 border-blue-500/40 text-emerald-300'
              }`}
            >
              {!isOnline ? <WifiOff className="w-6 h-6" /> : <Cloud className="w-6 h-6" />}
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold flex items-center gap-2 flex-wrap">
                <span>{isBn ? 'অফলাইন ও ক্লাউড সিঙ্ক' : 'Offline Vault & Cloud Sync'}</span>
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    !isOnline
                      ? 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                      : syncMode === 'economy'
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full mr-1.5 ${
                      !isOnline
                        ? 'bg-amber-400'
                        : syncMode === 'economy'
                        ? 'bg-sky-300'
                        : 'bg-emerald-400 animate-pulse'
                    }`}
                  />
                  {!isOnline
                    ? isBn
                      ? 'অফলাইন মোড'
                      : 'Offline'
                    : syncMode === 'economy'
                    ? isBn
                      ? 'রিড-সাশ্রয়ী মোড'
                      : 'Low-Read Mode'
                    : isBn
                    ? 'লাইভ'
                    : 'Live'}
                </span>
              </h2>
              <p className="text-xs text-blue-200 mt-0.5">
                {isBn
                  ? 'নেট ছাড়াই IndexedDB-তে সেভ হয় • নেট ফিরলেই অটো Cloud Sync'
                  : 'Dual IndexedDB + LocalStorage Offline Storage • Auto Cloud Re-Sync'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-blue-200 hover:text-white hover:bg-blue-800/80 p-1.5 rounded-lg transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-3 sm:p-6 space-y-2.5 sm:space-y-3.5 overflow-y-auto overscroll-contain touch-pan-y flex-1 min-h-0">
          {/* Shop License Validity Status Card */}
          {activeShop && (
            <div
              className={`rounded-xl p-2.5 sm:p-3.5 border flex items-center justify-between gap-3 ${
                isLicenseExpired
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : isExpiringSoon
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-950'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock
                  className={`w-5 h-5 shrink-0 ${
                    isLicenseExpired
                      ? 'text-rose-600'
                      : isExpiringSoon
                      ? 'text-amber-600'
                      : 'text-indigo-600'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-black truncate">
                    S{activeShop.slotNumber}: {activeShop.shopName}
                  </div>
                  <div className="text-[11px] opacity-80">
                    {expiryDateStr
                      ? isBn
                        ? `লাইসেন্স মেয়াদ: ${expiryDateStr}`
                        : `License Expires: ${expiryDateStr}`
                      : isBn
                      ? 'সীমাহীন লাইসেন্স মেয়াদ (Unlimited)'
                      : 'Unlimited Shop License Validity'}
                  </div>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-xs font-black shrink-0 border ${
                  isLicenseExpired
                    ? 'bg-rose-600 text-white border-rose-700'
                    : isExpiringSoon
                    ? 'bg-amber-400 text-slate-950 border-amber-500'
                    : 'bg-indigo-600 text-white border-indigo-700'
                }`}
              >
                {isLicenseExpired
                  ? isBn
                    ? 'মেয়াদ শেষ'
                    : 'Expired'
                  : remainingDays !== null
                  ? isBn
                    ? `${remainingDays} দিন বাকি`
                    : `${remainingDays} Days Left`
                  : isBn
                  ? 'সীমাহীন'
                  : 'Unlimited'}
              </span>
            </div>
          )}

          {/* Status Banner (PC View only so Mobile Modal stays compact and Test/Done buttons stay visible) */}
          {!isOnline ? (
            <div className="hidden sm:flex bg-amber-50 border border-amber-300 rounded-xl p-4 items-start gap-3">
              <HardDrive className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-bold text-amber-900">
                  {isBn
                    ? 'অফলাইন মোড চালু আছে — সব হিসাব নিরাপদ!'
                    : 'Working Offline — Data Saved Locally in IndexedDB'}
                </p>
                <p className="text-amber-800 text-xs mt-0.5 leading-relaxed">
                  {isBn
                    ? 'ইন্টারনেট না থাকলেও বিক্রি, স্টক, বাকি, খরচ ও পুরাতন ফোন ক্রয় সব কাজ স্বাভাবিকভাবে চলবে। নেট চালু হলেই বাকি থাকা কাজ অটো Firebase-এ সেভ হয়ে যাবে।'
                    : 'POS billing, stock updates, dues, used phones, and repairs continue normally without internet. Pending records will sync automatically once internet returns.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="hidden sm:flex bg-emerald-50 border border-emerald-200 rounded-xl p-4 items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-sm">
                <p className="font-semibold text-emerald-900">
                  {syncMode === 'economy'
                    ? isBn
                      ? 'লো-রিড ইকোনমি মোড চালু (Read সাশ্রয়)'
                      : 'Low-Read Economy Mode Active'
                    : isBn
                    ? 'IndexedDB অফলাইন ভল্ট + ক্লাউড সিঙ্ক সক্রিয়'
                    : 'Dual Offline Vault + Cloud Firestore Active'}
                </p>
                <p className="text-emerald-700 text-xs mt-0.5 leading-relaxed">
                  {syncMode === 'economy'
                    ? isBn
                      ? 'কাজ করার সময় কোনো বাড়তি ব্যাকগ্রাউন্ড Read খরচ হবে না। আপনার নতুন বিক্রি/এন্ট্রি অনলাইনে গেলে অটো পুশ হবে এবং চাইলে নিচের বাটন দিয়ে ক্লাউড থেকে লেটেস্ট ডেটা টানতে পারবেন।'
                      : 'Reads from fast local IndexedDB while billing (zero continuous background reads). Changes push cleanly to Firestore, and you can pull updates anytime.'
                    : isBn
                    ? 'আপনার PC এবং মোবাইল একই ক্লাউড ডাটাবেজের সাথে লাইভ সিঙ্ক হচ্ছে। পাশাপাশি IndexedDB-তেও ব্যাকআপ সেভ থাকছে যাতে নেট গেলেও কোনো কাজ না থামে।'
                    : 'PC and Mobile share live Firestore sync with IndexedDB local backup. Tab auto-sleeps after 2 minutes in background to save cloud reads.'}
                </p>
              </div>
            </div>
          )}

          {/* Pending Offline Outbox Queue Card + Local-to-Cloud Recovery */}
          <div
            className={`rounded-xl border p-2.5 sm:p-3.5 space-y-2.5 ${
              pendingSyncCount > 0
                ? 'bg-indigo-50 border-indigo-200'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    pendingSyncCount > 0 ? 'bg-indigo-600 text-white' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">
                    {pendingSyncCount > 0
                      ? isBn
                        ? `${pendingSyncCount}টি অফলাইন কাজ Cloud-এ যাওয়ার অপেক্ষায়`
                        : `${pendingSyncCount} offline change(s) queued to sync`
                      : isBn
                      ? 'সব অফলাইন কাজ Cloud-এ সিঙ্ক সম্পন্ন'
                      : 'All local changes synced with Cloud'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {isBn
                      ? 'IndexedDB + LocalStorage ব্যাকআপ চালু'
                      : 'IndexedDB + LocalStorage outbox protected'}
                  </div>
                </div>
              </div>

              {onManualSyncNow && (
                <button
                  type="button"
                  onClick={handleSyncNowClick}
                  disabled={!isOnline || busySync}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingNow ? 'animate-spin' : ''}`} />
                  <span>{syncingNow ? (isBn ? 'সিঙ্ক হচ্ছে...' : 'Syncing...') : isBn ? 'এখনই সিঙ্ক করুন' : 'Sync & Pull'}</span>
                </button>
              )}
            </div>

            {queuedItems.length > 0 && (
              <div className="bg-white rounded-lg border border-indigo-200 p-2 space-y-1.5">
                <div className="text-[10.5px] font-bold text-indigo-900">
                  {isBn ? 'অপেক্ষমাণ আইটেম (Queued Details):' : 'Queued Items:'}
                </div>
                {queuedItems.slice(0, 5).map((q) => (
                  <div
                    key={q.opKey}
                    className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 px-2 py-1 rounded border border-slate-200"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-slate-800">
                        {q.collection} • {q.docId}
                      </span>
                      {q.lastError && (
                        <div className="text-[10px] text-rose-600 truncate">{q.lastError}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleClearQueueEntry(q.opKey)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold shrink-0 cursor-pointer"
                      title={isBn ? 'আটকে থাকা কিউ মুছুন' : 'Clear stuck queue item'}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{isBn ? 'মুছুন' : 'Clear'}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {onPushMissingLocalToCloud && (
              <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[10.5px] text-slate-600 leading-snug max-w-[65%]">
                  {isBn
                    ? 'মোবাইল ও PC-তে ইনভয়েস সংখ্যা কম-বেশি হলে বেশি ডেটা থাকা ডিভাইস থেকে এটি ক্লিক করুন।'
                    : 'If one device has extra local invoices missing in Cloud, push them safely without overwriting newer records.'}
                </div>
                <button
                  type="button"
                  onClick={() => void handlePushMissingClick()}
                  disabled={!isOnline || busySync}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold shadow-xs transition-colors cursor-pointer shrink-0"
                >
                  <UploadCloud className={`w-3.5 h-3.5 ${pushingMissing ? 'animate-bounce' : ''}`} />
                  <span>
                    {pushingMissing
                      ? isBn
                        ? 'পাঠানো হচ্ছে...'
                        : 'Pushing...'
                      : isBn
                      ? 'লোকাল ডেটা ক্লাউডে পাঠান'
                      : 'Push Local -> Cloud'}
                  </span>
                </button>
              </div>
            )}

            {pushNotice && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold">
                {pushNotice}
              </div>
            )}
          </div>

          {/* Sync Mode Section: Super Admin can switch; Shop Admin / Staff see locked mode set by Super Admin */}
          {canChangeSyncMode && onChangeSyncMode ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center justify-between">
                <span>{isBn ? 'সিঙ্ক ও Read খরচ নিয়ন্ত্রণ মোড' : 'Sync Mode (Read Cost Control)'}</span>
                <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                  {isBn ? 'সুপার অ্যাডমিন কন্ট্রোল' : 'Super Admin Control'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onChangeSyncMode('live')}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    syncMode === 'live'
                      ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-500 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                      {isBn ? 'লাইভ অটো সিঙ্ক' : 'Live Auto-Sync'}
                    </span>
                    {syncMode === 'live' && (
                      <span className="text-[10px] font-black text-emerald-700 uppercase">Active</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                    {isBn
                      ? 'PC ও মোবাইলে সাথে সাথে আপডেট হবে। ব্যাকগ্রাউন্ডে থাকলে অটো স্লিপ।'
                      : 'Instant 2-way updates across PC & phone. Auto-sleeps idle tabs.'}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => onChangeSyncMode('economy')}
                  className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    syncMode === 'economy'
                      ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-500 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-sky-600" />
                      {isBn ? 'ইকোনমি (কম Read)' : 'Economy (Low Read)'}
                    </span>
                    {syncMode === 'economy' && (
                      <span className="text-[10px] font-black text-sky-700 uppercase">Active</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-snug">
                    {isBn
                      ? 'IndexedDB থেকে চলবে (০ ব্যাকগ্রাউন্ড Read)। কাজ শুধু Cloud-এ পুশ হবে।'
                      : 'Runs off IndexedDB (zero live reads). Pushes writes & pulls on demand.'}
                  </p>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    syncMode === 'economy'
                      ? 'bg-sky-100 text-sky-700'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {syncMode === 'economy' ? <Zap className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900">
                    {syncMode === 'economy'
                      ? isBn
                        ? 'মোড: ইকোনমি (কম Read)'
                        : 'Mode: Economy (Low Read)'
                      : isBn
                      ? 'মোড: লাইভ অটো সিঙ্ক'
                      : 'Mode: Live Auto-Sync'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {isBn
                      ? 'সুপার অ্যাডমিন নির্ধারিত (অ্যাডমিন পরিবর্তন করতে পারবেন না)'
                      : 'Assigned by Super Admin — locked for shop accounts'}
                  </div>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-1 rounded-lg bg-slate-200 text-slate-700 shrink-0">
                <Lock className="w-3 h-3" />
                {isBn ? 'লকড' : 'Locked'}
              </span>
            </div>
          )}

          {/* Cross-Device Visual Illustration */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex items-center gap-2.5 sm:gap-3">
              <div className="p-1.5 sm:p-2 bg-blue-50 text-blue-700 rounded-lg shrink-0">
                <Laptop className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-bold text-slate-800 truncate">PC / Desktop POS</div>
                <div className="text-[10px] sm:text-[11px] text-emerald-600 font-medium truncate">
                  IndexedDB + Cloud
                </div>
              </div>
            </div>

            <div className="bg-slate-50 p-2.5 sm:p-3 rounded-xl border border-slate-200 flex items-center gap-2.5 sm:gap-3">
              <div className="p-1.5 sm:p-2 bg-purple-50 text-purple-700 rounded-lg shrink-0">
                <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs font-bold text-slate-800 truncate">Mobile Phone</div>
                <div className="text-[10px] sm:text-[11px] text-emerald-600 font-medium truncate">
                  Offline App Ready
                </div>
              </div>
            </div>
          </div>

          {/* Database Stats */}
          <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 text-xs">
            <div className="flex justify-between items-center p-2.5 sm:p-3 bg-slate-50/70">
              <span className="text-slate-600 font-medium flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-blue-600" />
                {isBn ? 'স্টোরেজ অবস্থা:' : 'Storage Engine:'}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  !isOnline ? 'text-amber-700' : isCloudSynced ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    !isOnline ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                />
                {!isOnline
                  ? 'IndexedDB Active (Offline)'
                  : isCloudSynced
                  ? 'IndexedDB + Firestore Connected'
                  : 'Local IndexedDB Active'}
              </span>
            </div>

            <div className="flex justify-between items-center p-2.5 sm:p-3">
              <span className="text-slate-600 font-medium">Inventory Saved:</span>
              <span className="font-bold text-slate-900">
                {inventory.length} products • {totalUnits} units
              </span>
            </div>

            <div className="flex justify-between items-center p-2.5 sm:p-3">
              <span className="text-slate-600 font-medium">Sales &amp; Invoices Saved:</span>
              <span className="font-bold text-slate-900">
                {invoices.length} invoices • {totalSales.toFixed(3)} {settings.currency}
              </span>
            </div>

            <div className="flex justify-between items-center p-2.5 sm:p-3">
              <span className="text-slate-600 font-medium">Last Cloud Sync:</span>
              <span className="font-semibold text-slate-800">
                {lastSyncTime ? lastSyncTime.toLocaleTimeString() : 'Waiting for online sync'}
              </span>
            </div>
          </div>

          {testResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                testResult.success
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              {testResult.success ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    Firestore server responded in <strong>{testResult.latencyMs}ms</strong>.
                  </span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {!isOnline
                      ? 'Device is currently offline — IndexedDB is storing all entries safely.'
                      : 'Server check finished; local IndexedDB & queue remain active.'}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="bg-slate-50 px-4 sm:px-6 py-3 sm:py-3.5 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
          <button
            onClick={handleRunTest}
            disabled={testing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin text-blue-600' : ''}`} />
            {testing ? 'Testing...' : 'Test Cloud'}
          </button>

          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg shadow-xs transition-colors cursor-pointer"
          >
            {isBn ? 'ঠিক আছে' : 'Done'}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalMarkup, document.body) : modalMarkup;
};
