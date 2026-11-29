import React, { useState, useEffect } from 'react';
import {
  ShoppingCart,
  PlusCircle,
  MapPin,
  Phone,
  Mail,
  ShieldCheck,
  Receipt,
  Package,
  Truck,
  LayoutDashboard,
  Clock,
  Sparkles,
  ArrowRight,
  Store,
  Smartphone,
  CheckCircle2,
  MessageCircle,
  FileText,
  Coins,
  ChevronRight,
  ExternalLink,
  Wrench,
  UserCog,
} from 'lucide-react';
import { AppTab, AuthSession, ShopSettings, ShopTenant } from '../types';
import { Language } from '../utils/i18n';
import { getShopCountryLabels } from '../utils/helpers';
import { IosInstallGuideModal } from './IosInstallGuideModal';
import {
  canAccessTab,
  DEFAULT_MAIN_SHOP_ID,
  getShopRemainingDays,
  isShopLicenseExpired,
} from '../utils/rbac';

interface HomeViewProps {
  settings: ShopSettings;
  language?: Language;
  onNavigate: (tab: AppTab) => void;
  onNewSale: () => void;
  invoicesCount?: number;
  inventoryCount?: number;
  isMobileView?: boolean;
  session?: AuthSession | null;
  activeShop?: ShopTenant | null;
}

export const HomeView: React.FC<HomeViewProps> = ({
  settings,
  language = 'en',
  onNavigate,
  onNewSale,
  invoicesCount = 0,
  inventoryCount = 0,
  isMobileView = false,
  session = null,
  activeShop = null,
}) => {
  const isBn = language === 'bn';
  const allowTab = (tab: AppTab) => (session ? canAccessTab(session, tab) : true);
  const isMainShop = !activeShop || activeShop.id === DEFAULT_MAIN_SHOP_ID || activeShop.isDefaultRootShop;

  const countryLabels = getShopCountryLabels({
    country: settings.country ?? activeShop?.country,
    currency: settings.currency ?? activeShop?.currency,
  });
  const isBahrainMainFallback = isMainShop && !countryLabels.isBD;

  const shopName = settings.shopName || activeShop?.shopName || (isBahrainMainFallback ? 'BULBUL PHONES AND ELECTRONICS' : 'Cloud Shop POS');
  const crNumber = settings.crNumber || activeShop?.crNumber || (isBahrainMainFallback ? '40977-09' : '');
  const tinNumber = settings.tinNumber || activeShop?.tinNumber || '';
  const phone = settings.phone || activeShop?.phone || (isBahrainMainFallback ? '+973 33782356' : '');
  const address =
    settings.address ||
    activeShop?.address ||
    (isBahrainMainFallback
      ? 'SHOP 1979A, AIN ABDAN ROAD 846, Block 608 WADIYAN _ SITRA, KINGDOM OF BAHRAIN 🇧🇭'
      : countryLabels.defaultAddress);
  const email = settings.email || activeShop?.ownerEmail || (isBahrainMainFallback ? 'bulbulphones@gmail.com' : '');
  const isVat = settings.enableVat === true;
  const vatTrn = settings.vatAccountNumber || activeShop?.vatAccountNumber || (isBahrainMainFallback ? '200004097700002' : '');
  const logoUrl = settings.logoUrl || '/quick-bill-logo.png';
  const remainingDays = activeShop ? getShopRemainingDays(activeShop) : null;
  const isLicenseExpired = activeShop ? isShopLicenseExpired(activeShop) : false;
  const isExpiringSoon = !isLicenseExpired && remainingDays !== null && remainingDays <= 7;

  const [isIosGuideOpen, setIsIosGuideOpen] = useState(false);

  // Check if viewing on iPhone / iPad / iOS
  const isIos =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const isStandalone =
    typeof window !== 'undefined' &&
    ((window.navigator as any).standalone === true ||
      window.matchMedia('(display-mode: standalone)').matches);

  const cleanPhoneForWa = phone.replace(/[^0-9]/g, '');

  const [currentTime, setCurrentTime] = useState<Date>(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const todayStr = currentTime.toLocaleDateString(isBn ? 'bn-BD' : 'en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const timeStr = currentTime.toLocaleTimeString(isBn ? 'bn-BD' : 'en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });

  return (
    <div className="min-h-[calc(100vh-5rem)] max-w-5xl mx-auto px-3 sm:px-6 py-3 sm:py-6 flex flex-col justify-between space-y-5 sm:space-y-6 animate-in fade-in duration-300">
      {/* =========================================================================
          1. TOP LIVE STATUS & DEVICE BAR (Blue Background, White Text & Real-Time Clock)
          ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs bg-gradient-to-r from-blue-900 via-blue-950 to-indigo-950 text-white px-3.5 py-2.5 rounded-2xl border border-blue-800/80 shadow-md">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400"></span>
          </span>
          <span className="font-bold text-white text-[11.5px] sm:text-xs">
            {isBn ? 'সিস্টেম অ্যাক্টিভ ও ক্লাউড সিঙ্কড' : 'System Active & Cloud Synced'}
          </span>
          {activeShop && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                isLicenseExpired
                  ? 'bg-rose-600 text-white border-rose-400'
                  : isExpiringSoon
                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                  : 'bg-blue-800/80 text-amber-300 border-blue-600/70'
              }`}
            >
              <Clock className="w-3 h-3" />
              {isLicenseExpired
                ? isBn
                  ? 'লাইসেন্স মেয়াদ শেষ'
                  : 'Licence Expired'
                : remainingDays !== null
                ? isBn
                  ? `${remainingDays} দিন অ্যাক্টিভ`
                  : `${remainingDays}d Active`
                : isBn
                ? 'সীমাহীন অ্যাক্টিভ'
                : 'Unlimited Active'}
            </span>
          )}
          <span className="hidden sm:inline-block w-1 h-1 rounded-full bg-blue-400"></span>
          <span className="hidden sm:inline-block text-[11px] text-blue-200 font-medium">
            {countryLabels.isBD
              ? `Bangladesh ${countryLabels.flag}`
              : isBahrainMainFallback
              ? 'Sitra, Kingdom of Bahrain 🇧🇭'
              : `Kingdom of Bahrain ${countryLabels.flag}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* iOS Device Badge */}
          {isIos && (
            <button
              type="button"
              onClick={() => setIsIosGuideOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-blue-800/90 hover:bg-blue-700 text-white font-bold text-[11px] border border-blue-600 transition-colors cursor-pointer shadow-xs"
              title={isBn ? 'iPhone ফুলস্ক্রিন ইনস্টল গাইড' : 'iPhone Standalone App Guide'}
            >
              <Smartphone className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isStandalone ? 'iPhone App' : (isBn ? 'iPhone মোড' : 'iPhone Mode')}</span>
            </button>
          )}

          {/* Real-Time Live Clock (Date + Hours : Minutes : Seconds) */}
          <div className="flex items-center gap-2 font-medium text-white text-[11px] sm:text-xs bg-blue-900/90 px-3 py-1 rounded-xl border border-blue-700/70 shadow-xs">
            <Clock className="w-3.5 h-3.5 text-amber-300" />
            <span className="text-white font-semibold">{todayStr}</span>
            <span className="text-blue-300/80 font-bold">•</span>
            <span className="font-mono font-extrabold text-amber-300 tracking-wider">
              {timeStr}
            </span>
          </div>
        </div>
      </div>

      {/* iOS Standalone Suggestion Banner (Only on iOS Safari in browser mode) */}
      {isIos && !isStandalone && (
        <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-indigo-950 text-white p-3.5 sm:p-4 rounded-3xl border border-blue-800/60 shadow-lg flex items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shrink-0 shadow-md">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
                <span>{isBn ? 'iPhone-এ সাফারির লিংক ছাড়া ফুলস্ক্রিন চালান' : 'Run Fullscreen on iPhone (Native App Feel)'}</span>
                <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-1.5 py-0.2 rounded font-mono font-bold">
                  iOS PWA
                </span>
              </div>
              <div className="text-[11px] text-blue-200">
                {isBn
                  ? 'নিচের শেয়ার আইকন ⎋ চেপে "Add to Home Screen" দিন—সরাসরি আসল অ্যাপের মতো খুলবে।'
                  : 'Tap Safari Share ⎋ and select "Add to Home Screen" to open with zero address bars.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsIosGuideOpen(true)}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shrink-0 cursor-pointer shadow-md transition-colors"
          >
            {isBn ? 'নিয়ম দেখুন' : 'Guide'}
          </button>
        </div>
      )}

      {/* =========================================================================
          2. STORE IDENTITY HERO CARD (Dokaner Logo, Dokaner Nam, Dokaner Address)
          ========================================================================= */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xl shadow-slate-200/40 p-5 sm:p-8 text-center relative overflow-hidden transition-all">
        {/* Subtle decorative background gradient halo */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-96 h-28 bg-gradient-to-b from-blue-500/10 via-indigo-500/5 to-transparent blur-2xl pointer-events-none" />
        <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-emerald-500" />

        {/* Circular Store Logo with Premium Outer Glow */}
        <div className="relative mx-auto w-24 h-24 sm:w-28 sm:h-28 mb-3.5">
          <div className="w-full h-full rounded-full overflow-hidden border-4 border-white shadow-xl shadow-blue-900/15 bg-white flex items-center justify-center ring-4 ring-slate-100 hover:scale-105 transition-transform duration-300">
            <img
              src={logoUrl}
              alt={shopName}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLElement).style.display = 'none';
              }}
            />
            <Store className="w-12 h-12 text-slate-400 absolute -z-10" />
          </div>
        </div>

        {/* Dokaner Nam (Store Name) */}
        <h1 className="text-2xl sm:text-3.5xl font-black text-slate-900 tracking-tight uppercase leading-tight mb-2">
          {shopName}
        </h1>

        {/* Arabic Subtitle / Category Header */}
        <div className="text-xs sm:text-sm font-semibold text-slate-500 mb-3.5">
          {isBn ? 'স্মার্ট মোবাইল, গ্যাজেট ও ইলেকট্রনিক্স শপ ম্যানেজমেন্ট' : 'Smart Mobile, Gadget & Electronics Management'}
        </div>

        {/* Official Business Registration Badges */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-4">
          {crNumber && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-blue-50 text-blue-700 border border-blue-200/80 shadow-2xs">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              <span>{countryLabels.regShort.toUpperCase()}: {crNumber}</span>
            </span>
          )}
          {tinNumber && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-violet-50 text-violet-700 border border-violet-200/80 shadow-2xs">
              <span>e-TIN: {tinNumber}</span>
            </span>
          )}
          {isVat && vatTrn && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-2xs">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{countryLabels.taxShort}: {vatTrn}</span>
            </span>
          )}
          {session && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-2xs">
              <span>{session.name} ({session.roleTitle || session.roleType})</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs">
            <span>{countryLabels.countryNameEn} {countryLabels.flag}</span>
          </span>
        </div>

        {/* Dokaner Address (Store Address) */}
        <div className="max-w-2xl mx-auto flex items-center justify-center gap-2 text-xs sm:text-[13px] text-slate-600 font-medium bg-slate-50/80 px-4 py-2.5 rounded-2xl border border-slate-200/70 mb-4">
          <MapPin className="w-4 h-4 text-rose-500 shrink-0" />
          <span className="leading-relaxed">{address}</span>
        </div>

        {/* Quick Contact & Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 text-xs font-bold">
          {phone && (
            <a
              href={`tel:${phone}`}
              className="flex items-center gap-1.5 text-slate-700 hover:text-emerald-700 bg-white hover:bg-emerald-50/80 px-3.5 py-2 rounded-xl border border-slate-200 hover:border-emerald-300 transition-all shadow-xs active:scale-95 cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5 text-emerald-600" />
              <span>{phone}</span>
            </a>
          )}

          {cleanPhoneForWa && (
            <a
              href={`https://wa.me/${cleanPhoneForWa}?text=${encodeURIComponent(`Hello ${shopName}`)}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 text-emerald-700 hover:text-emerald-800 bg-emerald-50 hover:bg-emerald-100/80 px-3.5 py-2 rounded-xl border border-emerald-300 transition-all shadow-xs active:scale-95 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-emerald-600 fill-emerald-600/30" />
              <span>WhatsApp</span>
            </a>
          )}

          {email && (
            <a
              href={`mailto:${email}`}
              className="flex items-center gap-1.5 text-slate-700 hover:text-blue-700 bg-white hover:bg-blue-50/80 px-3.5 py-2 rounded-xl border border-slate-200 hover:border-blue-300 transition-all shadow-xs active:scale-95 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-blue-600" />
              <span>{email}</span>
            </a>
          )}
        </div>
      </div>

      {/* =========================================================================
          3. PRIMARY ACTION SECTION: SALE POS & NEW SALE POS (Only if permitted)
          ========================================================================= */}
      {allowTab('pos') && (
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="w-2 h-4 rounded-full bg-blue-600"></span>
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wider text-slate-700">
              {isBn ? 'প্রধান অপশনসমূহ (Quick POS Actions)' : 'Quick POS Actions'}
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-slate-400">
            {isBn ? '১-ক্লিকে টার্মিনাল চালু করুন' : '1-click to start sales'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* ================= CARD 1: SALES POS (Main Terminal) ================= */}
          <div
            onClick={() => onNavigate('pos')}
            className="group relative bg-gradient-to-br from-emerald-600 via-emerald-700 to-teal-800 hover:from-emerald-500 hover:to-teal-700 text-white rounded-3xl p-6 sm:p-7 shadow-xl shadow-emerald-800/25 hover:shadow-2xl hover:shadow-emerald-700/35 transition-all duration-200 cursor-pointer overflow-hidden border border-emerald-400/30 flex flex-col justify-between active:scale-[0.99]"
          >
            {/* Top decorative glass shimmer */}
            <div className="absolute top-0 right-0 w-44 h-44 bg-white/10 rounded-full blur-2xl group-hover:scale-125 transition-transform duration-500 pointer-events-none" />

            <div>
              <div className="flex items-start justify-between mb-4">
                <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white border border-white/25 group-hover:scale-110 group-hover:bg-white/30 transition-all duration-300 shadow-lg">
                  <ShoppingCart className="w-7 h-7" />
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider bg-white/20 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/25 shadow-xs">
                  <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse"></span>
                  POS TERMINAL
                </span>
              </div>

              <h3 className="text-xl sm:text-2xl font-black tracking-tight mb-2 flex items-center gap-2">
                <span>{isBn ? 'পণ্য বিক্রয় (Sales POS)' : 'Sales (POS)'}</span>
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1.5 transition-transform duration-200" />
              </h3>

              <p className="text-emerald-100 text-xs sm:text-sm leading-relaxed mb-4">
                {isBn
                  ? 'ফুলস্ক্রিন সেলস টার্মিনাল, বারকোড গান স্ক্যানিং, মাল্টি-বিল ট্যাব ও দ্রুত ক্যাশ চেকআউট।'
                  : 'Open full-featured POS counter with barcode gun scanning, multi-tab billing (#1001, #1002), and instant thermal receipt printing.'}
              </p>

              {/* Micro feature pills */}
              <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold text-emerald-100">
                <span className="bg-white/15 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-white/15">
                  ⚡ {isBn ? 'বারকোড স্ক্যানার প্রস্তুত' : 'Barcode Gun Ready'}
                </span>
                <span className="bg-white/15 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-white/15">
                  🧾 {isBn ? 'মাল্টি-বিল ট্যাব' : 'Multi-Bill Tabs'}
                </span>
                <span className="bg-white/15 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-white/15">
                  🖨️ {isBn ? 'থার্মাল স্লিপ' : 'Thermal Slip'}
                </span>
              </div>
            </div>

            {/* Bottom Button Bar */}
            <div className="mt-6 pt-4 border-t border-white/15 flex items-center justify-between text-xs font-black text-emerald-100 group-hover:text-white transition-colors">
              <span>{isBn ? 'টার্মিনাল ওপেন করুন' : 'Launch Sales POS Terminal'}</span>
              <span className="w-8 h-8 rounded-full bg-white text-emerald-800 flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                <ArrowRight className="w-4 h-4 stroke-[3]" />
              </span>
            </div>
          </div>

          {/* ================= CARD 2: NEW SALE (Fast Invoice) ================= */}
          <div
            onClick={onNewSale}
            className="group relative bg-gradient-to-br from-blue-600 via-indigo-600 to-sky-700 hover:from-blue-500 hover:to-sky-600 text-white rounded-3xl p-6 sm:p-7 shadow-xl shadow-blue-800/25 hover:shadow-2xl hover:shadow-blue-700/35 transition-all duration-200 cursor-pointer overflow-hidden border border-blue-400/30 flex flex-col justify-between active:scale-[0.99]"
          >
            {/* Top decorative glass shimmer */}
            <div className="absolute top-0 right-0 w-44 h-44 bg-white/10 rounded-full blur-2xl group-hover:scale-125 transition-transform duration-500 pointer-events-none" />

            <div>
              <div className="flex items-start justify-between mb-4">
                <div className="w-14 h-14 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white border border-white/25 group-hover:scale-110 group-hover:bg-white/30 transition-all duration-300 shadow-lg">
                  <PlusCircle className="w-7 h-7" />
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider bg-white/20 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/25 shadow-xs">
                  <span className="w-2 h-2 rounded-full bg-sky-300 animate-pulse"></span>
                  FAST INVOICE
                </span>
              </div>

              <h3 className="text-xl sm:text-2xl font-black tracking-tight mb-2 flex items-center gap-2">
                <span>{isBn ? 'নতুন বিক্রয় (New Sale POS)' : 'New Sale (POS)'}</span>
                <ArrowRight className="w-5 h-5 group-hover:translate-x-1.5 transition-transform duration-200" />
              </h3>

              <p className="text-blue-100 text-xs sm:text-sm leading-relaxed mb-4">
                {isBn
                  ? 'দ্রুত নতুন কাস্টমার ইনভয়েস তৈরি করুন, স্টক যুক্ত করুন ও সরাসরি WhatsApp এ পাঠান।'
                  : 'Instantly create a new customer invoice, select items, add discounts, and auto-dispatch receipt photo via WhatsApp.'}
              </p>

              {/* Micro feature pills */}
              <div className="flex flex-wrap gap-1.5 text-[10.5px] font-bold text-blue-100">
                <span className="bg-white/15 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-white/15">
                  ⚡ {isBn ? '১-ক্লিকে ইনভয়েস' : '1-Click Invoice'}
                </span>
                <span className="bg-white/15 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-white/15">
                  💬 {isBn ? 'সরাসরি WhatsApp স্লিপ' : 'WhatsApp Slip'}
                </span>
                <span className="bg-white/15 backdrop-blur-xs px-2.5 py-1 rounded-lg border border-white/15">
                  📄 {isBn ? 'A4 ও থার্মাল' : 'A4 & Thermal'}
                </span>
              </div>
            </div>

            {/* Bottom Button Bar */}
            <div className="mt-6 pt-4 border-t border-white/15 flex items-center justify-between text-xs font-black text-blue-100 group-hover:text-white transition-colors">
              <span>{isBn ? 'নতুন বিল তৈরি করুন' : 'Create New Sale Bill'}</span>
              <span className="w-8 h-8 rounded-full bg-white text-blue-800 flex items-center justify-center shadow-md group-hover:scale-110 transition-transform">
                <PlusCircle className="w-4 h-4 stroke-[3]" />
              </span>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* =========================================================================
          4. SECONDARY CLEAN SHORTCUTS (Permitted Modules Only)
          ========================================================================= */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            {isBn ? 'দোকানের অনুমোদিত সেকশন' : 'Quick Management Hub'}
          </span>
          <span className="text-[11px] text-slate-400 font-semibold">
            {isBn ? 'ক্লিক করে সরাসরি যান' : 'Click to jump'}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {/* Shortcut 1: Dashboard */}
          {allowTab('dashboard') && (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="flex items-center gap-2.5 p-3 rounded-2xl hover:bg-indigo-50/70 border border-slate-200/70 hover:border-indigo-200 transition-all text-left cursor-pointer group active:scale-95"
            >
              <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors shadow-2xs">
                <LayoutDashboard className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800 truncate">
                  {isBn ? 'ড্যাশবোর্ড' : 'Dashboard'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {isBn ? 'আয় ও সারসংক্ষেপ' : 'Overview & Profit'}
                </div>
              </div>
            </button>
          )}

          {/* Shortcut 2: Purchases */}
          {allowTab('purchases') && (
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="flex items-center gap-2.5 p-3 rounded-2xl hover:bg-emerald-50/70 border border-slate-200/70 hover:border-emerald-200 transition-all text-left cursor-pointer group active:scale-95"
            >
              <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors shadow-2xs">
                <Truck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800 truncate">
                  {isBn ? 'ক্রয় হিসাব' : 'Purchases'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {isBn ? 'স্টক ইন ও ভ্যাট বিল' : 'Stock In & Bills'}
                </div>
              </div>
            </button>
          )}

          {/* Shortcut 3: Inventory */}
          {allowTab('inventory') && (
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="flex items-center gap-2.5 p-3 rounded-2xl hover:bg-amber-50/70 border border-slate-200/70 hover:border-amber-200 transition-all text-left cursor-pointer group active:scale-95"
            >
              <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600 group-hover:bg-amber-600 group-hover:text-white transition-colors shadow-2xs">
                <Package className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800 truncate">
                  {isBn ? 'মজুদ স্টক' : 'Inventory'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {inventoryCount > 0
                    ? `${inventoryCount} ${isBn ? 'আইটেম মজুদ' : 'in stock'}`
                    : isBn
                    ? 'মজুদ চেক করুন'
                    : 'Check stock'}
                </div>
              </div>
            </button>
          )}

          {/* Shortcut 4: Invoices List */}
          {allowTab('invoices') && (
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="flex items-center gap-2.5 p-3 rounded-2xl hover:bg-sky-50/70 border border-slate-200/70 hover:border-sky-200 transition-all text-left cursor-pointer group active:scale-95"
            >
              <div className="p-2.5 rounded-xl bg-sky-50 text-sky-600 group-hover:bg-sky-600 group-hover:text-white transition-colors shadow-2xs">
                <Receipt className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800 truncate">
                  {isBn ? 'ইনভয়েস তালিকা' : 'Invoices'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {invoicesCount > 0
                    ? `${invoicesCount} ${isBn ? 'টি চালান' : 'records'}`
                    : isBn
                    ? 'চালান হিস্ট্রি'
                    : 'Sales History'}
                </div>
              </div>
            </button>
          )}

          {/* Shortcut 5: Repairs (helpful for Technicians) */}
          {allowTab('repairs') && (
            <button
              type="button"
              onClick={() => onNavigate('repairs')}
              className="flex items-center gap-2.5 p-3 rounded-2xl hover:bg-orange-50/70 border border-slate-200/70 hover:border-orange-200 transition-all text-left cursor-pointer group active:scale-95"
            >
              <div className="p-2.5 rounded-xl bg-orange-50 text-orange-600 group-hover:bg-orange-600 group-hover:text-white transition-colors shadow-2xs">
                <Wrench className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800 truncate">
                  {isBn ? 'সার্ভিস ও রিপেয়ার' : 'Repairs'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {isBn ? 'টিকেট ও বিল' : 'Tickets & Service'}
                </div>
              </div>
            </button>
          )}

          {/* Shortcut 6: Staff & Roles (Shop Admin / Super Admin) */}
          {allowTab('staffroles') && (
            <button
              type="button"
              onClick={() => onNavigate('staffroles')}
              className="flex items-center gap-2.5 p-3 rounded-2xl hover:bg-indigo-50/70 border border-slate-200/70 hover:border-indigo-200 transition-all text-left cursor-pointer group active:scale-95"
            >
              <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 group-hover:bg-indigo-600 group-hover:text-white transition-colors shadow-2xs">
                <UserCog className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800 truncate">
                  {isBn ? 'স্টাফ ও রোল' : 'Staff & Roles'}
                </div>
                <div className="text-[10px] text-slate-500 truncate">
                  {isBn ? 'পাসওয়ার্ড ও অনুমতি' : 'Staff Permissions'}
                </div>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* =========================================================================
          5. FOOTER BRANDING (Clean & Minimal)
          ========================================================================= */}
      <div className="text-center text-[11px] text-slate-400 font-medium py-1">
        {shopName} • {isBn ? 'স্মার্ট মোবাইল ও গ্যাজেট শপ ম্যানেজমেন্ট' : 'Official POS & Retail Management System'}
      </div>

      {/* iOS Standalone App Installation Guide Modal */}
      <IosInstallGuideModal
        isOpen={isIosGuideOpen}
        onClose={() => setIsIosGuideOpen(false)}
        language={language}
      />
    </div>
  );
};
