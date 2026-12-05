import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Smartphone,
  PhoneCall,
  LayoutDashboard,
  Home,
  ShoppingCart,
  Package,
  FileText,
  BarChart3,
  Search,
  PlusCircle,
  Menu,
  X,
  Sparkles,
  Database,
  Settings,
  Cloud,
  Send,
  Receipt,
  Lock,
  RotateCw,
  Wrench,
  BookOpen,
  ShieldCheck,
  Languages,
  ChevronRight,
  Clock,
  Coins,
  Truck,
  Barcode,
  MessageSquare,
  Handshake,
  Percent,
  Users,
  History,
  Landmark,
  Wallet,
  Briefcase,
  Store,
  UserCog,
  WifiOff,
  Zap,
  ChevronDown,
  Layers,
  Warehouse,
  FileCheck2,
  ClipboardList,
  FileMinus2,
  FilePlus2,
  ArrowDownLeft,
  ArrowUpRight,
} from 'lucide-react';
import {
  AppTab,
  AuthSession,
  BalanceTransferRecord,
  CashBankEntry,
  ConsignmentItem,
  CreditDebitNote,
  CustomerDueRecord,
  CustomerRecord,
  FieldAgent,
  Godown,
  InventoryItem,
  Invoice,
  OwnerHandoverPurchase,
  PartyPaymentRecord,
  PartySupplierRecord,
  PurchaseRecord,
  RepairJob,
  SaleOrder,
  ShopExpense,
  ShopSettings,
  ShopTenant,
  StaffActionPermissions,
  StockTransferRecord,
  UsedPhonePurchase,
} from '../types';
import { CloudSyncModal } from './CloudSyncModal';
import { PWAInstallButton } from './PWAInstallButton';
import { CloudSyncMode } from '../utils/firebase';
import { Language, getTranslation } from '../utils/i18n';
import { getShopCountryLabels } from '../utils/helpers';
import {
  GlobalSearchCategory,
  GlobalSearchResult,
  runGlobalSearch,
} from '../utils/globalSearch';
import {
  canAccessTab,
  getEffectivePermissions,
  getShopRemainingDays,
  isShopLicenseExpired,
  MAX_SHOPS,
} from '../utils/rbac';
import { useBodyScrollLock } from '../utils/scrollLock';

interface NavbarProps {
  currentTab: AppTab;
  setCurrentTab: (tab: AppTab) => void;
  settings: ShopSettings;
  inventory: InventoryItem[];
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
  isCloudSynced?: boolean;
  lastSyncTime?: Date | null;
  isOnline?: boolean;
  pendingSyncCount?: number;
  isFlushingQueue?: boolean;
  syncMode?: CloudSyncMode;
  onChangeSyncMode?: (mode: CloudSyncMode) => void;
  onManualSyncNow?: () => Promise<void> | void;
  onPushMissingLocalToCloud?: () => Promise<{
    pushedTotal: number;
    pushedInvoices: number;
    pushedOther: number;
  }>;
  language?: Language;
  onToggleLanguage?: () => void;
  onSetLanguage?: (lang: Language) => void;
  onOpenAddStock: () => void;
  onOpenNewSale?: () => void;
  onOpenBarcodeGenerator?: () => void;
  onOpenImeiLookup: (imei?: string) => void;
  onViewInvoice?: (invoice: Invoice) => void;
  onOpenItemHistory?: (productId?: string) => void;
  onOpenBackupRestore?: () => void;
  onLockApp?: () => void;
  onRefreshApp?: () => void;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  isMobileView?: boolean;
  viewModePreference?: 'auto' | 'mobile' | 'pc';
  onSetViewModePreference?: (mode: 'auto' | 'mobile' | 'pc') => void;
  isMobileDrawerOpen?: boolean;
  onSetMobileDrawerOpen?: (open: boolean) => void;
  isPosOpen?: boolean;
  isPosMinimized?: boolean;
  session?: AuthSession | null;
  activeShop?: ShopTenant | null;
  shops?: ShopTenant[];
  onSwitchShop?: (shopId: string) => void;
  actionPermissions?: StaffActionPermissions;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  setCurrentTab,
  settings,
  inventory,
  invoices = [],
  repairs = [],
  customers = [],
  parties = [],
  purchases = [],
  usedPhones = [],
  consignments = [],
  customerDues = [],
  balanceTransfers = [],
  fieldAgents = [],
  expenses = [],
  ownerHandoverPurchases = [],
  cashBankEntries = [],
  godowns = [],
  stockTransfers = [],
  saleOrders = [],
  creditDebitNotes = [],
  partyPayments = [],
  isCloudSynced = true,
  lastSyncTime = null,
  isOnline = true,
  pendingSyncCount = 0,
  isFlushingQueue = false,
  syncMode = 'live',
  onChangeSyncMode,
  onManualSyncNow,
  onPushMissingLocalToCloud,
  language = 'en',
  onToggleLanguage,
  onSetLanguage,
  onOpenAddStock,
  onOpenNewSale,
  onOpenBarcodeGenerator,
  onOpenImeiLookup,
  onViewInvoice,
  onOpenItemHistory,
  onOpenBackupRestore,
  onLockApp,
  onRefreshApp,
  isSidebarCollapsed = false,
  onToggleSidebar,
  isMobileView = false,
  viewModePreference = 'auto',
  onSetViewModePreference,
  isMobileDrawerOpen,
  onSetMobileDrawerOpen,
  isPosOpen = false,
  isPosMinimized = false,
  session = null,
  activeShop = null,
  shops = [],
  onSwitchShop,
  actionPermissions,
}) => {
  const [internalDrawerOpen, setInternalDrawerOpen] = useState(false);
  const isDrawerOpen = onSetMobileDrawerOpen && isMobileDrawerOpen !== undefined ? isMobileDrawerOpen : internalDrawerOpen;
  const setDrawerOpen = (open: boolean) => {
    if (onSetMobileDrawerOpen) {
      onSetMobileDrawerOpen(open);
    }
    setInternalDrawerOpen(open);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<GlobalSearchCategory>('all');
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [isCloudModalOpen, setIsCloudModalOpen] = useState(false);
  const [openSidebarGroupId, setOpenSidebarGroupId] = useState<string | null>(null);
  const [compactFlyoutPos, setCompactFlyoutPos] = useState<{ top: number; left: number } | null>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useBodyScrollLock(isDrawerOpen);

  // Auto-collapse open sidebar group (Utilities, Sales & Stock, etc.) when clicking outside
  useEffect(() => {
    if (!openSidebarGroupId) return;

    const handleOutsidePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-sidebar-group-root]')) return;
      setOpenSidebarGroupId(null);
      setCompactFlyoutPos(null);
    };

    const handleEscapeGroup = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenSidebarGroupId(null);
        setCompactFlyoutPos(null);
      }
    };

    document.addEventListener('mousedown', handleOutsidePointerDown);
    document.addEventListener('touchstart', handleOutsidePointerDown, { passive: true });
    document.addEventListener('keydown', handleEscapeGroup);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointerDown);
      document.removeEventListener('touchstart', handleOutsidePointerDown);
      document.removeEventListener('keydown', handleEscapeGroup);
    };
  }, [openSidebarGroupId]);

  const t = getTranslation(language);
  const allowTab = (tab: AppTab) => (session ? canAccessTab(session, tab) : true);
  const effectivePerms = actionPermissions || getEffectivePermissions(session || null);
  const isSuperAdminConsoleMode =
    session?.roleType === 'super_admin' && currentTab === 'superadmin';
  const displayShopName = isSuperAdminConsoleMode
    ? 'Quick BILL-2'
    : (settings.shopName || activeShop?.shopName || 'Quick BILL-2').trim();
  const brandPrimaryTitle = isSuperAdminConsoleMode ? 'Quick BILL-2' : displayShopName;
  const brandSubTitle = isSuperAdminConsoleMode
    ? 'SUPER ADMIN CONSOLE'
    : activeShop?.slotNumber
    ? `Quick BILL-2 • SHOP #${activeShop.slotNumber}`
    : 'Quick BILL-2';
  const shopLogoSrc = isSuperAdminConsoleMode
    ? '/quick-bill-logo.png'
    : settings.logoUrl || '/quick-bill-logo.png';

  const remainingDays = activeShop ? getShopRemainingDays(activeShop) : null;
  const isLicenseExpired = activeShop ? isShopLicenseExpired(activeShop) : false;
  const isExpiringSoon = !isLicenseExpired && remainingDays !== null && remainingDays <= 7;
  const expiryDateLabel = activeShop?.licenseExpiresAt
    ? new Date(activeShop.licenseExpiresAt).toLocaleDateString()
    : null;
  const licenseCompactEn = isLicenseExpired
    ? 'Expired'
    : remainingDays !== null
    ? `${remainingDays}d Left`
    : '∞ Unlim';
  const licenseCompactBn = isLicenseExpired
    ? 'মেয়াদ শেষ'
    : remainingDays !== null
    ? `${remainingDays} দিন`
    : '∞ সীমাহীন';
  const syncButtonTooltip = isSuperAdminConsoleMode
    ? `Quick BILL-2 Master App • ${shops.length}/${MAX_SHOPS} Shops Configured`
    : activeShop
    ? `Offline Vault, Cloud Sync & Shop License: ${
        isLicenseExpired
          ? 'Licence Expired'
          : remainingDays !== null
          ? `${remainingDays} days left (Exp: ${expiryDateLabel || ''})`
          : 'Unlimited validity'
      }`
    : 'Offline Vault, Queue & Cloud Sync Settings';

  // Close search dropdown on outside click & support Ctrl/Cmd+K shortcut + Escape
  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setShowSearchResults(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setShowSearchResults(true);
      } else if (e.key === 'Escape') {
        setShowSearchResults(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleRefresh = () => {
    if (onRefreshApp) {
      onRefreshApp();
    } else {
      window.location.reload();
    }
  };

  // App-Wide Global Search across permitted modules only
  const allSearchResults = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const results = runGlobalSearch({
      query: searchQuery,
      settings,
      inventory,
      invoices,
      repairs,
      customers,
      parties,
      purchases,
      usedPhones,
      consignments,
      customerDues,
      balanceTransfers,
      fieldAgents,
      expenses,
      ownerHandoverPurchases,
      cashBankEntries,
      godowns,
      stockTransfers,
      saleOrders,
      creditDebitNotes,
      partyPayments,
    });
    if (!session) return results;
    return results.filter((res) => canAccessTab(session, res.targetTab));
  }, [
    searchQuery,
    settings,
    inventory,
    invoices,
    repairs,
    customers,
    parties,
    purchases,
    usedPhones,
    consignments,
    customerDues,
    balanceTransfers,
    fieldAgents,
    expenses,
    ownerHandoverPurchases,
    cashBankEntries,
    godowns,
    stockTransfers,
    saleOrders,
    creditDebitNotes,
    partyPayments,
    session,
  ]);

  const categoryCounts = useMemo(() => {
    const counts: Record<GlobalSearchCategory, number> = {
      all: allSearchResults.length,
      products_imei: 0,
      invoices: 0,
      repairs: 0,
      people: 0,
      purchases_stock: 0,
      finance: 0,
    };
    allSearchResults.forEach((r) => {
      counts[r.category] = (counts[r.category] || 0) + 1;
    });
    return counts;
  }, [allSearchResults]);

  const displayedSearchResults = useMemo(() => {
    const list =
      searchCategory === 'all'
        ? allSearchResults
        : allSearchResults.filter((r) => r.category === searchCategory);
    return list.slice(0, 30);
  }, [allSearchResults, searchCategory]);

  const handleSelectSearchResult = (res: GlobalSearchResult) => {
    setShowSearchResults(false);
    setSearchQuery('');
    setSearchCategory('all');
    if (res.actionType === 'imei' && res.imeiValue) {
      onOpenImeiLookup(res.imeiValue);
    } else if (res.actionType === 'invoice' && res.invoiceObj && onViewInvoice) {
      onViewInvoice(res.invoiceObj);
    } else {
      setCurrentTab(res.targetTab);
    }
  };

  const getBadgeToneClass = (tone: GlobalSearchResult['badgeTone']): string => {
    switch (tone) {
      case 'emerald':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'amber':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'indigo':
        return 'bg-indigo-100 text-indigo-800 border-indigo-200';
      case 'purple':
        return 'bg-purple-100 text-purple-800 border-purple-200';
      case 'rose':
        return 'bg-rose-100 text-rose-800 border-rose-200';
      case 'cyan':
        return 'bg-cyan-100 text-cyan-800 border-cyan-200';
      case 'slate':
        return 'bg-slate-200 text-slate-800 border-slate-300';
      default:
        return 'bg-blue-100 text-blue-800 border-blue-200';
    }
  };

  // Count low stock items (< 3 units)
  const lowStockCount = inventory.filter((i) => i.stockQuantity <= 2).length;

  // Complete List of Navigation Items on the Left Side (filtered per user's RBAC permissions)
  const allNavItems: {
    id: AppTab;
    labelEn: string;
    labelBn: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeColor?: string;
  }[] = [
    {
      id: 'home',
      labelEn: 'Home',
      labelBn: 'হোম',
      icon: <Home className="w-4 h-4 shrink-0 text-sky-300" />,
    },
    {
      id: 'dashboard',
      labelEn: 'Dashboard',
      labelBn: 'ড্যাশবোর্ড',
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'pos',
      labelEn: 'Sales (POS)',
      labelBn: 'পণ্য বিক্রয়',
      icon: <ShoppingCart className="w-4 h-4 shrink-0 text-emerald-300" />,
      badge: isPosOpen ? (isPosMinimized ? (language === 'bn' ? 'ড্রাফট' : 'MINI') : (language === 'bn' ? 'ওপেন' : 'OPEN')) : undefined,
      badgeColor: isPosOpen ? (isPosMinimized ? 'bg-amber-400 text-slate-950 font-bold animate-pulse' : 'bg-emerald-400 text-slate-950 font-bold') : undefined,
    },
    {
      id: 'purchases',
      labelEn: 'Purchases (Stock In)',
      labelBn: 'ক্রয় হিসাব',
      icon: <Truck className="w-4 h-4 shrink-0 text-emerald-400" />,
      badge: 'NEW',
      badgeColor: 'bg-emerald-500 text-emerald-950',
    },
    {
      id: 'parties',
      labelEn: 'Customers & Parties',
      labelBn: 'কাস্টমার ও পার্টি',
      icon: <Users className="w-4 h-4 shrink-0 text-cyan-300" />,
      badge: 'CRM',
      badgeColor: 'bg-cyan-500 text-cyan-950 font-bold',
    },
    {
      id: 'tradein',
      labelEn: 'Phone Buy (New & Used)',
      labelBn: 'মোবাইল ক্রয় (নতুন ও পুরাতন)',
      icon: <Smartphone className="w-4 h-4 shrink-0 text-emerald-400" />,
      badge: 'IMEI',
      badgeColor: 'bg-emerald-500 text-emerald-950 font-bold',
    },
    {
      id: 'consignment',
      labelEn: 'Consignment & Stock on Return',
      labelBn: 'কনসাইনমেন্ট ও আমানত স্টক',
      icon: <Handshake className="w-4 h-4 shrink-0 text-purple-400" />,
      badge: 'PARTY',
      badgeColor: 'bg-purple-500 text-purple-950 font-bold',
    },
    {
      id: 'inventory',
      labelEn: 'Inventory & Stock',
      labelBn: 'মজুদ স্টক',
      icon: <Package className="w-4 h-4 shrink-0 text-amber-300" />,
      badge: lowStockCount > 0 ? `${lowStockCount}` : undefined,
      badgeColor: 'bg-amber-500 text-amber-950',
    },
    {
      id: 'godowns',
      labelEn: 'Godown & Transfers',
      labelBn: 'গোডাউন ও স্টক ট্রান্সফার',
      icon: <Warehouse className="w-4 h-4 shrink-0 text-indigo-300" />,
      badge: godowns.filter((g) => g.status === 'active').length > 0 ? `${godowns.filter((g) => g.status === 'active').length}` : 'NEW',
      badgeColor: 'bg-indigo-400 text-slate-950 font-bold',
    },
    {
      id: 'itemhistory',
      labelEn: 'Item Search & History',
      labelBn: 'আইটেম সার্চ ও ইতিহাস',
      icon: <History className="w-4 h-4 shrink-0 text-amber-300" />,
      badge: 'PDF',
      badgeColor: 'bg-amber-400 text-amber-950 font-bold',
    },
    {
      id: 'barcode',
      labelEn: 'Barcode',
      labelBn: 'বারকোড স্টুডিও',
      icon: <Barcode className="w-4 h-4 shrink-0 text-yellow-300" />,
      badge: 'PRO',
      badgeColor: 'bg-yellow-400 text-yellow-950 font-bold',
    },
    {
      id: 'warranty',
      labelEn: 'Warranty Lookup',
      labelBn: 'ওয়ারেন্টি লুকআপ',
      icon: <ShieldCheck className="w-4 h-4 shrink-0 text-cyan-300" />,
      badge: 'NEW',
      badgeColor: 'bg-cyan-500 text-cyan-950',
    },
    {
      id: 'repairs',
      labelEn: 'Repairs & Service',
      labelBn: 'সার্ভিসিং ও মেরামত',
      icon: <Wrench className="w-4 h-4 shrink-0 text-orange-300" />,
    },
    {
      id: 'duebook',
      labelEn: 'Due Book (Khata)',
      labelBn: 'বাকির খাতা',
      icon: <BookOpen className="w-4 h-4 shrink-0 text-rose-300" />,
    },
    {
      id: 'cashregister',
      labelEn: 'Daily Cash Register & Z-Closing',
      labelBn: 'ডেইলি ক্যাশ রেজিস্টার ও Z-ক্লোজিং',
      icon: <Coins className="w-4 h-4 shrink-0 text-emerald-400" />,
      badge: 'DAILY',
      badgeColor: 'bg-teal-500 text-teal-950 font-bold',
    },
    {
      id: 'cashandbank',
      labelEn: 'Cash & Bank',
      labelBn: 'ক্যাশ ও ব্যাংক হিসাব',
      icon: <Wallet className="w-4 h-4 shrink-0 text-emerald-300" />,
      badge: 'LIVE',
      badgeColor: 'bg-emerald-400 text-slate-950 font-bold',
    },
    {
      id: 'handover',
      labelEn: 'Owner Handover',
      labelBn: 'মালিক হ্যান্ডওভার',
      icon: <Landmark className="w-4 h-4 shrink-0 text-amber-300" />,
    },
    {
      id: 'agents',
      labelEn: 'Field Sale Agents',
      labelBn: 'ফিল্ড সেলস এজেন্ট',
      icon: <Briefcase className="w-4 h-4 shrink-0 text-amber-300" />,
    },
    {
      id: 'messaging',
      labelEn: 'Customer WhatsApp & SMS Broadcast',
      labelBn: 'হোয়াটসঅ্যাপ ও এসএমএস ব্রডকাস্ট',
      icon: <MessageSquare className="w-4 h-4 shrink-0 text-teal-400" />,
    },
    {
      id: 'transfers',
      labelEn: 'Balance & Remittance',
      labelBn: 'ব্যালেন্স ও রেমিট্যান্স',
      icon: <Send className="w-4 h-4 shrink-0 text-blue-300" />,
    },
    {
      id: 'expenses',
      labelEn: 'Shop Expenses',
      labelBn: 'দোকানের খরচ',
      icon: <Receipt className="w-4 h-4 shrink-0 text-amber-200" />,
    },
    {
      id: 'invoices',
      labelEn: 'Invoices List',
      labelBn: 'চালান ও রসিদ',
      icon: <FileText className="w-4 h-4 shrink-0 text-slate-300" />,
    },
    {
      id: 'reports',
      labelEn: 'Reports & Analytics',
      labelBn: 'হিসাব ও রিপোর্ট',
      icon: <BarChart3 className="w-4 h-4 shrink-0 text-purple-300" />,
    },
    {
      id: 'vatreport',
      labelEn: getShopCountryLabels(settings).isBD ? 'BD VAT & Audit' : 'Bahrain VAT & Audit',
      labelBn: 'ভ্যাট ও অডিট রিপোর্ট',
      icon: <Percent className="w-4 h-4 shrink-0 text-emerald-300" />,
      badge: settings.enableVat ? `${settings.defaultVatRate ?? getShopCountryLabels(settings).defaultVatRate}%` : (language === 'bn' ? 'বন্ধ' : 'OFF'),
      badgeColor: settings.enableVat ? 'bg-emerald-500 text-emerald-950 font-bold' : 'bg-slate-700 text-slate-300',
    },
    {
      id: 'saleorders',
      labelEn: 'Sale Order',
      labelBn: 'সেল অর্ডার',
      icon: <ClipboardList className="w-4 h-4 shrink-0 text-sky-300" />,
      badge: saleOrders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length > 0
        ? `${saleOrders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length}`
        : undefined,
      badgeColor: 'bg-sky-400 text-slate-950 font-bold',
    },
    {
      id: 'creditnotes',
      labelEn: 'Credit Note',
      labelBn: 'ক্রেডিট নোট',
      icon: <FileMinus2 className="w-4 h-4 shrink-0 text-amber-300" />,
    },
    {
      id: 'debitnotes',
      labelEn: 'Debit Note',
      labelBn: 'ডেবিট নোট',
      icon: <FilePlus2 className="w-4 h-4 shrink-0 text-purple-300" />,
    },
    {
      id: 'paymentin',
      labelEn: 'Payment In',
      labelBn: 'পেমেন্ট ইন',
      icon: <ArrowDownLeft className="w-4 h-4 shrink-0 text-emerald-300" />,
    },
    {
      id: 'paymentout',
      labelEn: 'Payment Out',
      labelBn: 'পেমেন্ট আউট',
      icon: <ArrowUpRight className="w-4 h-4 shrink-0 text-rose-300" />,
    },
    {
      id: 'staffroles',
      labelEn: 'Staff & Roles',
      labelBn: 'স্টাফ ও রোল',
      icon: <UserCog className="w-4 h-4 shrink-0 text-indigo-300" />,
      badge: 'RBAC',
      badgeColor: 'bg-indigo-400 text-slate-950 font-bold',
    },
    {
      id: 'superadmin',
      labelEn: `${MAX_SHOPS}-Shop Super Admin`,
      labelBn: 'সুপার অ্যাডমিন (১০ দোকান)',
      icon: <Store className="w-4 h-4 shrink-0 text-amber-300" />,
      badge: `${shops.length || 1}/${MAX_SHOPS}`,
      badgeColor: 'bg-amber-400 text-slate-950 font-bold',
    },
    {
      id: 'settings',
      labelEn: 'Shop Settings',
      labelBn: 'সেটিংস ও পলিসি',
      icon: <Settings className="w-4 h-4 shrink-0 text-slate-400" />,
    },
  ];

  const filteredNavItems = allNavItems.filter((item) => allowTab(item.id));
  const navItems =
    session?.roleType === 'super_admin'
      ? [
          ...filteredNavItems.filter((item) => item.id === 'superadmin'),
          ...filteredNavItems.filter((item) => item.id !== 'superadmin'),
        ]
      : filteredNavItems;
  const displayedSidebarNavItems = isSuperAdminConsoleMode
    ? navItems.filter((item) => item.id === 'superadmin')
    : navItems;

  const navItemById = useMemo(() => {
    const map = new Map<AppTab, (typeof allNavItems)[number]>();
    displayedSidebarNavItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [displayedSidebarNavItems]);

  const pickItems = (ids: AppTab[]) =>
    ids.map((id) => navItemById.get(id)).filter((item): item is NonNullable<typeof item> => Boolean(item));

  const coreTopItems = pickItems(['home', 'dashboard', 'invoices']);
  const adminBottomItems = pickItems(
    session?.roleType === 'super_admin'
      ? ['superadmin', 'staffroles', 'settings']
      : ['staffroles', 'superadmin', 'settings']
  );

  const sidebarDropdownGroups = [
    {
      id: 'sales_stock',
      labelEn: 'Sales & Stock',
      labelBn: 'ব্যবসা ও স্টক',
      icon: <Layers className="w-4 h-4 shrink-0 text-emerald-300" />,
      accentText: 'text-emerald-300',
      items: pickItems(['pos', 'purchases', 'inventory', 'godowns', 'itemhistory', 'tradein', 'consignment']),
    },
    {
      id: 'orders_payments',
      labelEn: 'Orders, Notes & Pay',
      labelBn: 'অর্ডার, নোট ও পেমেন্ট',
      icon: <FileCheck2 className="w-4 h-4 shrink-0 text-sky-300" />,
      accentText: 'text-sky-300',
      items: pickItems(['saleorders', 'creditnotes', 'debitnotes', 'paymentin', 'paymentout']),
    },
    {
      id: 'utilities',
      labelEn: 'Utilities & Tools',
      labelBn: 'ইউটিলিটি ও টুলস',
      icon: <Wrench className="w-4 h-4 shrink-0 text-amber-300" />,
      accentText: 'text-amber-300',
      items: pickItems(['barcode', 'messaging', 'cashregister', 'transfers', 'warranty']),
    },
    {
      id: 'crm_service',
      labelEn: 'CRM & Service',
      labelBn: 'কাস্টমার ও সার্ভিস',
      icon: <Users className="w-4 h-4 shrink-0 text-cyan-300" />,
      accentText: 'text-cyan-300',
      items: pickItems(['parties', 'duebook', 'repairs']),
    },
    {
      id: 'accounts_reports',
      labelEn: 'Accounts & Reports',
      labelBn: 'হিসাব ও রিপোর্ট',
      icon: <BarChart3 className="w-4 h-4 shrink-0 text-purple-300" />,
      accentText: 'text-purple-300',
      items: pickItems(['cashandbank', 'handover', 'agents', 'expenses', 'reports', 'vatreport']),
    },
  ].filter((g) => g.items.length > 0);

  const isNavItemActive = (id: AppTab) =>
    id === 'pos' ? (isPosOpen && !isPosMinimized) : currentTab === id;

  const activeCompactGroup = isSidebarCollapsed
    ? sidebarDropdownGroups.find((g) => g.id === openSidebarGroupId) || null
    : null;

  return (
    <>
      {/* =========================================================================
          LEFT SIDEBAR (DESKTOP) - COMPACT & COLLAPSIBLE ("BAM SITE")
          - When collapsed (isSidebarCollapsed): Slim w-16 (64px) icon-only rail
          - When expanded: Streamlined w-56 (224px) with grouped dropdown menus
          - Rendered only in PC / Desktop view
          ========================================================================= */}
      {!isMobileView && (
        <aside
          className={`hidden lg:flex flex-col fixed left-0 top-0 bottom-0 z-40 bg-blue-950 text-white border-r border-blue-900/80 shadow-2xl overflow-y-auto no-print select-none transition-all duration-300 ${
            isSidebarCollapsed ? 'w-16' : 'w-56'
          }`}
        >
        {isSidebarCollapsed ? (
          /* ================= COMPACT ICON RAIL (w-16) ================= */
          <div className="flex flex-col h-full py-2">
            {/* Top 3-line Toggle Button & Mini Logo */}
            <div className="px-2 pb-2 mb-1.5 border-b border-blue-800/80 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={onToggleSidebar}
                className="w-10 h-10 rounded-xl bg-blue-900/90 hover:bg-blue-800 text-amber-300 hover:text-white flex items-center justify-center transition-all cursor-pointer border border-blue-700/60 shadow-xs group relative"
                title={language === 'bn' ? 'মেনু অপশনসমূহ বড় করুন (3 Line - Click to Expand Menu)' : 'Expand Menu (3 Lines)'}
              >
                <Menu className="w-5 h-5 stroke-[2.5]" />
                <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                  {language === 'bn' ? 'মেনু বড় করুন (3 Line)' : 'Expand Menu'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setCurrentTab(
                    isSuperAdminConsoleMode ? 'superadmin' : allowTab('dashboard') ? 'dashboard' : 'home'
                  )
                }
                className="group relative"
                title={brandPrimaryTitle}
              >
                <img
                  src={shopLogoSrc}
                  alt={brandPrimaryTitle}
                  className="w-8 h-8 rounded-lg object-cover border border-amber-400 bg-white"
                />
                <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                  {brandPrimaryTitle}
                </span>
              </button>
            </div>

            {/* Compact Nav Items List (Separated Core + Grouped Flyouts + Admin) */}
            <nav className="px-2 py-1 space-y-1.5 flex-1 flex flex-col items-center">
              {isSuperAdminConsoleMode ? (
                displayedSidebarNavItems.map((item) => {
                  const isActive = isNavItemActive(item.id);
                  const label = language === 'bn' ? item.labelBn : item.labelEn;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCurrentTab(item.id)}
                      className={`relative w-11 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer group ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-600/40 border border-blue-400/50'
                          : 'text-blue-200 hover:bg-blue-900/80 hover:text-white'
                      }`}
                    >
                      {item.icon}
                      {isActive && <span className="absolute -left-2 top-2 bottom-2 w-1 bg-amber-400 rounded-r shadow-xs" />}
                      <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 border border-slate-700">
                        {label}
                      </div>
                    </button>
                  );
                })
              ) : (
                <>
                  {coreTopItems.map((item) => {
                    const isActive = isNavItemActive(item.id);
                    const label = language === 'bn' ? item.labelBn : item.labelEn;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setOpenSidebarGroupId(null);
                          setCompactFlyoutPos(null);
                          setCurrentTab(item.id);
                        }}
                        className={`relative w-11 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer group ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-md shadow-blue-600/40 border border-blue-400/50'
                            : 'text-blue-200 hover:bg-blue-900/80 hover:text-white'
                        }`}
                      >
                        {item.icon}
                        {isActive && <span className="absolute -left-2 top-2 bottom-2 w-1 bg-amber-400 rounded-r shadow-xs" />}
                        <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 border border-slate-700">
                          {label}
                        </div>
                      </button>
                    );
                  })}

                  <div className="w-8 border-t border-blue-800/80 my-1" />

                  <div data-sidebar-group-root className="w-full flex flex-col items-center space-y-1.5">
                    {sidebarDropdownGroups.map((group) => {
                      const hasActiveChild = group.items.some((i) => isNavItemActive(i.id));
                      const isGroupOpen = openSidebarGroupId === group.id;
                      const groupLabel = language === 'bn' ? group.labelBn : group.labelEn;
                      return (
                        <button
                          key={group.id}
                          type="button"
                          onClick={(e) => {
                            if (isGroupOpen) {
                              setOpenSidebarGroupId(null);
                              setCompactFlyoutPos(null);
                            } else {
                              const rect = e.currentTarget.getBoundingClientRect();
                              const estimatedH = group.items.length * 40 + 44;
                              const clampedTop = Math.min(window.innerHeight - estimatedH - 12, Math.max(12, rect.top));
                              setCompactFlyoutPos({ top: clampedTop, left: rect.right + 8 });
                              setOpenSidebarGroupId(group.id);
                            }
                          }}
                          className={`relative w-11 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer group ${
                            isGroupOpen || hasActiveChild
                              ? 'bg-blue-800 text-white shadow-md border border-blue-500/60'
                              : 'bg-blue-900/50 text-blue-200 hover:bg-blue-900 hover:text-white border border-blue-800/60'
                          }`}
                          title={groupLabel}
                        >
                          {group.icon}
                          {hasActiveChild && <span className="absolute -left-2 top-2 bottom-2 w-1 bg-amber-400 rounded-r shadow-xs" />}
                          <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full bg-blue-700 text-amber-300 font-black text-[8.5px] flex items-center justify-center ring-2 ring-blue-950 font-mono">
                            {group.items.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {(adminBottomItems.length > 0 || (onOpenBackupRestore && effectivePerms.canManageBackup)) && (
                    <>
                      <div className="w-8 border-t border-blue-800/80 my-1" />
                      {adminBottomItems.map((item) => {
                        const isActive = isNavItemActive(item.id);
                        const label = language === 'bn' ? item.labelBn : item.labelEn;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setOpenSidebarGroupId(null);
                              setCompactFlyoutPos(null);
                              setCurrentTab(item.id);
                            }}
                            className={`relative w-11 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer group ${
                              isActive
                                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/40 border border-blue-400/50'
                                : 'text-blue-200 hover:bg-blue-900/80 hover:text-white'
                            }`}
                          >
                            {item.icon}
                            {isActive && <span className="absolute -left-2 top-2 bottom-2 w-1 bg-amber-400 rounded-r shadow-xs" />}
                            <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 border border-slate-700">
                              {label}
                            </div>
                          </button>
                        );
                      })}
                      {onOpenBackupRestore && effectivePerms.canManageBackup && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenSidebarGroupId(null);
                            setCompactFlyoutPos(null);
                            onOpenBackupRestore();
                          }}
                          className="relative w-11 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer group text-cyan-300 hover:bg-blue-900/80 hover:text-white"
                        >
                          <Database className="w-4 h-4 shrink-0 text-cyan-300" />
                          <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50 border border-slate-700">
                            {language === 'bn' ? 'ব্যাকআপ ও রিস্টোর' : 'Backup & Restore'}
                          </div>
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </nav>

            {/* Compact Bottom Quick Tools */}
            <div className="pt-2 border-t border-blue-900/80 px-2 flex flex-col items-center gap-1.5">
              {!isSuperAdminConsoleMode && allowTab('pos') && (
                <button
                  type="button"
                  onClick={() => (onOpenNewSale ? onOpenNewSale() : setCurrentTab('pos'))}
                  className="w-10 h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center transition-colors cursor-pointer group relative shadow-xs"
                  title={language === 'bn' ? 'নতুন বিক্রয়' : 'New Sale'}
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                    {language === 'bn' ? '+ নতুন বিক্রয়' : '+ New Sale'}
                  </span>
                </button>
              )}

              {!isSuperAdminConsoleMode && allowTab('inventory') && (
                <button
                  type="button"
                  onClick={onOpenAddStock}
                  className="w-10 h-8 rounded-lg bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center transition-colors cursor-pointer group relative shadow-xs"
                  title={language === 'bn' ? 'স্টক যোগ করুন' : 'Add Stock'}
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                    {language === 'bn' ? '+ স্টক যোগ করুন' : '+ Add Stock'}
                  </span>
                </button>
              )}

              {!isSuperAdminConsoleMode && onOpenBarcodeGenerator && allowTab('barcode') && (
                <button
                  type="button"
                  onClick={onOpenBarcodeGenerator}
                  className="w-10 h-8 rounded-lg bg-blue-900/80 hover:bg-blue-800 text-amber-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer group relative border border-blue-800"
                  title="Barcode Generator"
                >
                  <Barcode className="w-3.5 h-3.5" />
                  <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                    {language === 'bn' ? 'বারকোড জেনারেটর' : 'Barcode Generator'}
                  </span>
                </button>
              )}

              {/* Language toggle pill mini */}
              <button
                type="button"
                onClick={onToggleLanguage}
                className="w-10 h-7 rounded-lg bg-blue-900 text-blue-200 hover:text-amber-300 font-bold text-[10px] flex items-center justify-center transition-colors cursor-pointer group relative border border-blue-800"
                title="Switch Language"
              >
                {language === 'bn' ? 'বাং' : 'EN'}
                <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                  {language === 'bn' ? 'English এ পরিবর্তন করুন' : 'Switch to Bangla'}
                </span>
              </button>

              {/* Lock app */}
              {onLockApp && (
                <button
                  type="button"
                  onClick={onLockApp}
                  className="w-10 h-7 rounded-lg text-rose-400 hover:bg-rose-950/60 flex items-center justify-center transition-colors cursor-pointer group relative"
                  title="Lock App"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span className="absolute left-full ml-2.5 px-2.5 py-1 bg-slate-900 text-white text-xs font-bold rounded-lg shadow-xl whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity z-50 border border-slate-700">
                    {t.lock}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          /* ================= STREAMLINED EXPANDED MENU (w-56) ================= */
          <div className="flex flex-col h-full">
            {/* Sidebar Brand Header with 3-Line Collapse Toggle */}
            <div className="p-3 bg-gradient-to-b from-blue-900 to-blue-950 border-b border-blue-800/80">
              <div className="flex items-center justify-between gap-2">
                <div
                  className="flex items-center gap-2 cursor-pointer group min-w-0"
                  onClick={() =>
                    setCurrentTab(
                      isSuperAdminConsoleMode ? 'superadmin' : allowTab('dashboard') ? 'dashboard' : 'home'
                    )
                  }
                >
                  <img
                    src={shopLogoSrc}
                    alt={brandPrimaryTitle}
                    className="w-9 h-9 rounded-lg object-cover border border-amber-400 bg-white group-hover:scale-105 transition-transform shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0">
                    <h1
                      className={`text-xs font-black text-white leading-tight tracking-tight truncate ${
                        isSuperAdminConsoleMode ? '' : 'uppercase'
                      }`}
                    >
                      {brandPrimaryTitle}
                    </h1>
                    <span className="text-[9px] font-extrabold text-amber-300 block tracking-wider truncate">
                      {brandSubTitle}
                    </span>
                  </div>
                </div>

                {/* 3-Line Menu Collapse Toggle Button */}
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  className="p-1.5 rounded-lg text-amber-300 hover:text-white hover:bg-blue-850 bg-blue-900/60 border border-blue-700/60 transition-colors cursor-pointer shrink-0"
                  title={language === 'bn' ? 'মেনু ছোট করুন (3 Line - Compact Mode for Bigger Dashboard)' : 'Collapse Menu (3 Lines - Compact Mode)'}
                >
                  <Menu className="w-4 h-4" />
                </button>
              </div>

              {/* Language Switcher Pill & CR / Master App */}
              <div className="mt-2.5 pt-2 border-t border-blue-800/70 flex items-center justify-between">
                <span className="text-[10px] text-blue-300 truncate">
                  {isSuperAdminConsoleMode
                    ? `MASTER APP • ${shops.length}/${MAX_SHOPS}`
                    : (() => {
                        const cl = getShopCountryLabels(settings);
                        const regVal = settings.crNumber || (cl.isBD ? '—' : '94103-1');
                        return `${cl.regShort}: ${regVal}`;
                      })()}
                </span>

                <div className="inline-flex items-center p-0.5 bg-blue-900/90 rounded-md border border-blue-700/60 shadow-inner">
                  <button
                    type="button"
                    onClick={() => onSetLanguage && onSetLanguage('bn')}
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold transition-all cursor-pointer ${
                      language === 'bn'
                        ? 'bg-amber-400 text-blue-950 shadow-xs'
                        : 'text-blue-200 hover:text-white'
                    }`}
                  >
                    {language === 'bn' ? 'বাং' : 'BN'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetLanguage && onSetLanguage('en')}
                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold transition-all cursor-pointer ${
                      language === 'en'
                        ? 'bg-amber-400 text-blue-950 shadow-xs'
                        : 'text-blue-200 hover:text-white'
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>

              {/* Cloud & Offline Sync Status Badge */}
              <div className="mt-1.5">
                <button
                  onClick={() => setIsCloudModalOpen(true)}
                  className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer border ${
                    !isOnline
                      ? 'bg-amber-950/90 border-amber-500/60 text-amber-300 hover:bg-amber-900/70'
                      : isFlushingQueue || pendingSyncCount > 0
                      ? 'bg-indigo-950/90 border-indigo-400/60 text-indigo-200 hover:bg-indigo-900/70'
                      : syncMode === 'economy'
                      ? 'bg-sky-950/90 border-sky-500/50 text-sky-200 hover:bg-sky-900/70'
                      : isCloudSynced
                      ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-300 hover:bg-emerald-900/60'
                      : 'bg-amber-950/80 border-amber-500/50 text-amber-300 hover:bg-amber-900/60'
                  }`}
                  title={syncButtonTooltip}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        !isOnline
                          ? 'bg-amber-400'
                          : isFlushingQueue || pendingSyncCount > 0
                          ? 'bg-indigo-400 animate-ping'
                          : syncMode === 'economy'
                          ? 'bg-sky-400'
                          : isCloudSynced
                          ? 'bg-emerald-400 animate-pulse'
                          : 'bg-amber-400 animate-ping'
                      }`}
                    />
                    <span className="truncate">
                      {!isOnline
                        ? language === 'bn'
                          ? `অফলাইন সেভ (${pendingSyncCount})`
                          : `Offline Ready (${pendingSyncCount})`
                        : isFlushingQueue
                        ? language === 'bn'
                          ? `সিঙ্ক হচ্ছে (${pendingSyncCount})...`
                          : `Syncing (${pendingSyncCount})...`
                        : pendingSyncCount > 0
                        ? language === 'bn'
                          ? `অপেক্ষায়: ${pendingSyncCount}টি`
                          : `Queued: ${pendingSyncCount}`
                        : syncMode === 'economy'
                        ? language === 'bn'
                          ? '⚡ ইকোনমি'
                          : '⚡ Economy'
                        : isCloudSynced
                        ? language === 'bn'
                          ? '⚡ ক্লাউড সিঙ্ক'
                          : '⚡ Cloud Synced'
                        : 'IndexedDB Active'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0 ml-1">
                    {isSuperAdminConsoleMode ? (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-black border bg-white/10 text-amber-200 border-white/20">
                        {shops.length}/{MAX_SHOPS} Shops
                      </span>
                    ) : (
                      activeShop && (
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-black border ${
                            isLicenseExpired
                              ? 'bg-rose-600 text-white border-rose-400'
                              : isExpiringSoon
                              ? 'bg-amber-400 text-slate-950 border-amber-200'
                              : 'bg-white/10 text-amber-200 border-white/20'
                          }`}
                        >
                          {language === 'bn' ? licenseCompactBn : licenseCompactEn}
                        </span>
                      )
                    )}
                    <ChevronRight className="w-2.5 h-2.5 opacity-60 shrink-0" />
                  </div>
                </button>
              </div>
            </div>

            {/* Sidebar Nav Items List - Separated Core, Collapsible Category Groups & Admin */}
            <nav className="p-2.5 space-y-2 flex-1 overflow-y-auto">
              <div className="px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-blue-400/80 flex items-center justify-between">
                <span>
                  {isSuperAdminConsoleMode
                    ? language === 'bn'
                      ? 'Quick BILL-2 মাস্টার'
                      : 'Quick BILL-2 Master'
                    : language === 'bn'
                    ? 'দোকানের মেনু'
                    : 'Shop Menu'}
                </span>
              </div>

              {isSuperAdminConsoleMode ? (
                displayedSidebarNavItems.map((item) => {
                  const isActive = isNavItemActive(item.id);
                  const label =
                    item.id === 'superadmin' && isSuperAdminConsoleMode
                      ? language === 'bn'
                        ? 'Quick BILL-2 (১০ দোকান)'
                        : 'Quick BILL-2 Console'
                      : language === 'bn'
                      ? item.labelBn
                      : item.labelEn;

                  return (
                    <button
                      key={item.id}
                      onClick={() => setCurrentTab(item.id)}
                      className={`relative w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer group ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 border border-blue-400/40'
                          : 'text-blue-200 hover:bg-blue-900/70 hover:text-white'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-amber-300 rounded-r qb-active-pill" />
                      )}
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`p-1 rounded-md transition-transform duration-150 group-hover:scale-105 ${
                            isActive ? 'bg-white/20 text-white' : 'bg-blue-900/50 text-blue-300 group-hover:text-white'
                          }`}
                        >
                          {item.icon}
                        </div>
                        <span className="truncate text-[11.5px] transition-transform duration-150 group-hover:translate-x-0.5">{label}</span>
                      </div>
                    </button>
                  );
                })
              ) : (
                <>
                  {/* 1. Core Top Links */}
                  <div className="space-y-1">
                    {coreTopItems.map((item) => {
                      const isActive = isNavItemActive(item.id);
                      const label = language === 'bn' ? item.labelBn : item.labelEn;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setOpenSidebarGroupId(null);
                            setCurrentTab(item.id);
                          }}
                          className={`relative w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer group ${
                            isActive
                              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 border border-blue-400/40'
                              : 'text-blue-100 hover:bg-blue-900/70 hover:text-white'
                          }`}
                        >
                          {isActive && (
                            <span className="absolute left-0 top-1.5 bottom-1.5 w-1 bg-amber-300 rounded-r qb-active-pill" />
                          )}
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`p-1 rounded-md transition-transform duration-150 group-hover:scale-105 ${
                                isActive ? 'bg-white/20 text-white' : 'bg-blue-900/60 text-blue-300 group-hover:text-white'
                              }`}
                            >
                              {item.icon}
                            </div>
                            <span className="truncate text-[11.5px] transition-transform duration-150 group-hover:translate-x-0.5">{label}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* 2. Collapsible Category Groups (Click to Expand Below, Click Outside to Collapse Inside) */}
                  <div className="pt-2 border-t border-blue-800/70 space-y-2" data-sidebar-group-root>
                    {sidebarDropdownGroups.map((group) => {
                      const isOpen = openSidebarGroupId === group.id;
                      const hasActiveChild = group.items.some((item) => isNavItemActive(item.id));
                      const groupLabel = language === 'bn' ? group.labelBn : group.labelEn;

                      return (
                        <div key={group.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSidebarGroupId((prev) => (prev === group.id ? null : group.id))
                            }
                            aria-expanded={isOpen}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                              isOpen
                                ? 'bg-blue-800/95 text-white border-blue-500/60 shadow-md'
                                : hasActiveChild
                                ? 'bg-blue-900/90 text-white border-amber-400/50'
                                : 'bg-blue-900/40 text-blue-100 border-blue-800/60 hover:bg-blue-900/80 hover:text-white'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`p-1 rounded-lg ${
                                  isOpen || hasActiveChild ? 'bg-blue-950/70' : 'bg-blue-950/50'
                                }`}
                              >
                                {group.icon}
                              </div>
                              <span className="truncate text-[11.5px]">{groupLabel}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] font-mono text-blue-300 tabular-nums">
                                {group.items.length}
                              </span>
                                <ChevronDown
                                  className={`w-3.5 h-3.5 text-blue-300 transition-transform duration-200 ${
                                    isOpen ? 'rotate-180 text-amber-300' : ''
                                  }`}
                                />
                              </div>
                            </button>

                          {isOpen && (
                            <div className="ml-2 pl-2 border-l border-blue-700/70 space-y-1 py-1 qb-submenu-panel">
                              {group.items.map((item, idx) => {
                                const isActive = isNavItemActive(item.id);
                                const label = language === 'bn' ? item.labelBn : item.labelEn;
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    style={{ '--stagger-i': idx } as React.CSSProperties}
                                    onClick={() => {
                                      setCurrentTab(item.id);
                                      setOpenSidebarGroupId(null);
                                    }}
                                    className={`qb-submenu-item relative w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer group ${
                                      isActive
                                        ? 'bg-blue-600 text-white shadow-sm border border-blue-400/40'
                                        : 'text-blue-200 hover:bg-blue-900/80 hover:text-white'
                                    }`}
                                  >
                                    {isActive && (
                                      <span className="absolute left-0 top-1 bottom-1 w-1 bg-amber-300 rounded-r qb-active-pill" />
                                    )}
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="shrink-0 transition-transform duration-150 group-hover:scale-105">{item.icon}</span>
                                      <span className="truncate text-[11px] transition-transform duration-150 group-hover:translate-x-0.5">{label}</span>
                                    </div>
                                    {item.badge && (
                                      <span
                                        className={`text-[8.5px] font-black px-1.5 py-0.2 rounded font-mono shrink-0 ml-1 ${
                                          item.badgeColor || 'bg-blue-500 text-white'
                                        }`}
                                      >
                                        {item.badge}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* 3. Admin, Backup & System Settings */}
                  {(adminBottomItems.length > 0 || (onOpenBackupRestore && effectivePerms.canManageBackup)) && (
                    <div className="pt-2 border-t border-blue-800/70 space-y-1">
                      {adminBottomItems.map((item) => {
                        const isActive = isNavItemActive(item.id);
                        const label = language === 'bn' ? item.labelBn : item.labelEn;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setOpenSidebarGroupId(null);
                              setCurrentTab(item.id);
                            }}
                            className={`relative w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer group ${
                              isActive
                                ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 border border-blue-400/40'
                                : 'text-blue-200 hover:bg-blue-900/70 hover:text-white'
                            }`}
                          >
                            {isActive && (
                              <span className="absolute left-0 top-1 bottom-1 w-1 bg-amber-300 rounded-r qb-active-pill" />
                            )}
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className={`p-1 rounded-md transition-transform duration-150 group-hover:scale-105 ${
                                  isActive ? 'bg-white/20 text-white' : 'bg-blue-900/50 text-blue-300 group-hover:text-white'
                                }`}
                              >
                                {item.icon}
                              </div>
                              <span className="truncate text-[11.5px] transition-transform duration-150 group-hover:translate-x-0.5">{label}</span>
                            </div>
                          </button>
                        );
                      })}
                      {onOpenBackupRestore && effectivePerms.canManageBackup && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenSidebarGroupId(null);
                            onOpenBackupRestore();
                          }}
                          className="relative w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer group text-blue-200 hover:bg-blue-900/70 hover:text-white"
                          title={language === 'bn' ? 'পুরো দোকানের ব্যাকআপ ও রিস্টোর' : 'Backup & Restore Shop Data'}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="p-1 rounded-md transition-transform duration-150 group-hover:scale-105 bg-blue-900/50 text-cyan-300 group-hover:text-white">
                              <Database className="w-4 h-4 shrink-0 text-cyan-300" />
                            </div>
                            <span className="truncate text-[11.5px] transition-transform duration-150 group-hover:translate-x-0.5">
                              {language === 'bn' ? 'ব্যাকআপ ও রিস্টোর' : 'Backup & Restore'}
                            </span>
                          </div>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Separate Shop Workspaces List when Super Admin is on Quick BILL-2 Master Console */}
              {isSuperAdminConsoleMode && onSwitchShop && shops.length > 0 && (
                <div className="pt-3 mt-2 border-t border-blue-900/70 space-y-1">
                  <div className="px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-amber-300/90 flex items-center justify-between">
                    <span>{language === 'bn' ? 'দোকানসমূহ (আলাদা)' : 'Enter Any Shop'}</span>
                    <span className="text-[9px] text-blue-400/80">({shops.length})</span>
                  </div>
                  {shops.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onSwitchShop(s.id)}
                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-blue-200 hover:bg-blue-900/80 hover:text-white transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-1.5 py-0.2 rounded bg-blue-900 text-amber-300 font-mono text-[9.5px] font-black border border-blue-700/60 shrink-0">
                          S{s.slotNumber}
                        </span>
                        <span className="truncate">{s.shopName}</span>
                      </div>
                      <ChevronRight className="w-3 h-3 text-blue-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </nav>

            {/* Sidebar Quick Actions & Footer */}
            <div className="p-2.5 bg-blue-950 border-t border-blue-900/80 space-y-1.5">
              {/* Quick Add Stock, Sale & Purchase Shortcuts (Hidden on Quick BILL-2 Master Console) */}
              {!isSuperAdminConsoleMode && (
                <>
                  <div className="grid grid-cols-3 gap-1">
                    {allowTab('inventory') && (
                      <button
                        onClick={onOpenAddStock}
                        className="flex flex-col items-center justify-center p-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-[9.5px] font-bold shadow-xs transition-colors cursor-pointer text-center"
                        title="Add new inventory or purchase stock"
                      >
                        <PlusCircle className="w-3 h-3 mb-0.5" />
                        <span>{language === 'bn' ? '+ স্টক' : '+ Stock'}</span>
                      </button>
                    )}
                    {allowTab('pos') && (
                      <button
                        onClick={() => (onOpenNewSale ? onOpenNewSale() : setCurrentTab('pos'))}
                        className="flex flex-col items-center justify-center p-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[9.5px] font-bold shadow-xs transition-colors cursor-pointer text-center"
                        title="New Sale Popup entry"
                      >
                        <ShoppingCart className="w-3 h-3 mb-0.5" />
                        <span>{language === 'bn' ? '+ বিক্রয়' : '+ Sale'}</span>
                      </button>
                    )}
                    {allowTab('purchases') && (
                      <button
                        onClick={() => setCurrentTab('purchases')}
                        className="flex flex-col items-center justify-center p-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[9.5px] font-bold shadow-xs transition-colors cursor-pointer text-center"
                        title="Record supplier purchase & bill"
                      >
                        <Truck className="w-3 h-3 mb-0.5" />
                        <span>{language === 'bn' ? '+ ক্রয়' : '+ Buy'}</span>
                      </button>
                    )}
                  </div>

                  {/* Quick Barcode & IMEI tools */}
                  {(allowTab('barcode') || allowTab('inventory') || allowTab('warranty') || allowTab('repairs')) && (
                    <div className="grid grid-cols-2 gap-1">
                      {onOpenBarcodeGenerator && allowTab('barcode') && (
                        <button
                          onClick={onOpenBarcodeGenerator}
                          className="flex items-center justify-center gap-1 px-1.5 py-1 rounded-md bg-blue-900/80 hover:bg-blue-800 text-amber-300 hover:text-white text-[9.5px] font-bold border border-blue-800 transition-colors cursor-pointer"
                          title="Barcode Generator & Stickers"
                        >
                          <Barcode className="w-3 h-3" />
                          <span>{language === 'bn' ? 'বারকোড' : 'Barcode'}</span>
                        </button>
                      )}
                      <button
                        onClick={() => onOpenImeiLookup()}
                        className={`flex items-center justify-center gap-1 px-1.5 py-1 rounded-md bg-blue-900/80 hover:bg-blue-800 text-blue-200 hover:text-white text-[9.5px] font-bold border border-blue-800 transition-colors cursor-pointer ${
                          !(onOpenBarcodeGenerator && allowTab('barcode')) ? 'col-span-2' : ''
                        }`}
                        title="Search IMEI & Track history"
                      >
                        <Sparkles className="w-3 h-3 text-amber-300" />
                        <span>{language === 'bn' ? 'আইএমইআই' : 'IMEI'}</span>
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Utility Buttons: Refresh, Lock */}
              <div className="flex items-center justify-between pt-1 text-[10.5px] text-blue-300">
                <button
                  onClick={handleRefresh}
                  className="flex items-center gap-1 hover:text-white cursor-pointer px-1 py-0.5 rounded hover:bg-blue-900 transition-colors"
                  title="Safely refresh application"
                >
                  <RotateCw className="w-2.5 h-2.5 text-cyan-300" />
                  <span>{t.refresh}</span>
                </button>

                {onLockApp && (
                  <button
                    onClick={onLockApp}
                    className="flex items-center gap-1 text-rose-300 hover:text-white cursor-pointer px-1 py-0.5 rounded hover:bg-rose-950/60 transition-colors"
                    title="Sign Out / Lock App"
                  >
                    <Lock className="w-2.5 h-2.5 text-rose-400" />
                    <span>{t.lock}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </aside>
    )}

      {/* Compact Sidebar Icon-Rail Floating Flyout Group Menu */}
      {!isMobileView && isSidebarCollapsed && activeCompactGroup && compactFlyoutPos && (
        <div
          data-sidebar-group-root
          style={{ top: `${compactFlyoutPos.top}px`, left: `${compactFlyoutPos.left}px` }}
          className="hidden lg:block fixed z-50 w-64 bg-blue-950 text-white rounded-xl shadow-2xl border border-blue-700/80 p-2 space-y-1 animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="px-2.5 py-1.5 border-b border-blue-800/80 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              {activeCompactGroup.icon}
              <span>{language === 'bn' ? activeCompactGroup.labelBn : activeCompactGroup.labelEn}</span>
            </div>
            <span className="text-[10px] font-mono text-blue-300">{activeCompactGroup.items.length}</span>
          </div>
          {activeCompactGroup.items.map((item, idx) => {
            const isActive = isNavItemActive(item.id);
            const label = language === 'bn' ? item.labelBn : item.labelEn;
            return (
              <button
                key={item.id}
                type="button"
                style={{ '--stagger-i': idx } as React.CSSProperties}
                onClick={() => {
                  setCurrentTab(item.id);
                  setOpenSidebarGroupId(null);
                  setCompactFlyoutPos(null);
                }}
                className={`qb-submenu-item w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer group ${
                  isActive
                    ? 'bg-blue-600 text-white'
                    : 'text-blue-200 hover:bg-blue-900 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.icon}
                  <span className="truncate transition-transform duration-150 group-hover:translate-x-0.5">{label}</span>
                </div>
                {item.badge && (
                  <span className={`text-[9px] font-black px-1.5 py-0.2 rounded font-mono ${item.badgeColor || 'bg-blue-600 text-white'}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* =========================================================================
          TOP HEADER BAR (Visible on both Desktop [offset by sidebar] and Mobile)
          ========================================================================= */}
      <header
        className={`sticky top-0 z-30 bg-blue-900 text-white shadow-md border-b border-blue-800 no-print transition-all duration-300 ${
          isMobileView ? 'pl-0' : isSidebarCollapsed ? 'lg:pl-16' : 'lg:pl-56'
        }`}
      >
        {/* Top Info Bar */}
        <div className="bg-blue-950 px-3 sm:px-4 py-1 text-[11px] border-b border-blue-900/60 flex flex-wrap justify-between items-center gap-2 text-blue-200">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 font-bold text-white">
              <Smartphone className="w-3.5 h-3.5 text-blue-400" />
              {displayShopName}
            </span>
            {session && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-900/90 border border-blue-700/70 text-[10px] font-bold text-amber-300">
                <span>{session.name}</span>
                <span className="text-blue-400">•</span>
                <span className="text-emerald-300 uppercase">{session.roleTitle || session.roleType}</span>
              </span>
            )}
            {session?.roleType === 'super_admin' && shops.length > 0 && onSwitchShop && (
              <select
                value={
                  isSuperAdminConsoleMode
                    ? '__super_console__'
                    : activeShop?.id || session.activeShopId
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__super_console__') {
                    setCurrentTab('superadmin');
                  } else {
                    onSwitchShop(val);
                  }
                }}
                className="bg-indigo-950 text-amber-200 border border-indigo-600/80 rounded-lg px-2 py-0.5 text-[10px] font-bold focus:outline-none cursor-pointer"
                title="Switch between Quick BILL-2 Master Console and any Shop (S1..S10)"
              >
                <option value="__super_console__">⚡ Quick BILL-2 (Super Admin)</option>
                {shops.map((s) => (
                  <option key={s.id} value={s.id}>
                    Shop {s.slotNumber}: {s.shopName}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* View Mode Switcher: Auto / Mobile / PC */}
            {onSetViewModePreference && (
              <div className="inline-flex items-center p-0.5 bg-blue-900/90 rounded-md border border-blue-700/60 text-[10px]">
                <button
                  type="button"
                  onClick={() => onSetViewModePreference('auto')}
                  className={`px-1.5 py-0.2 rounded font-bold transition-all cursor-pointer ${
                    viewModePreference === 'auto'
                      ? 'bg-amber-400 text-blue-950 shadow-xs'
                      : 'text-blue-200 hover:text-white'
                  }`}
                  title={language === 'bn' ? 'অটো স্ক্রিন সাইজ' : 'Auto Detect Screen'}
                >
                  ⚙️ {language === 'bn' ? 'অটো' : 'Auto'}
                </button>
                <button
                  type="button"
                  onClick={() => onSetViewModePreference('mobile')}
                  className={`px-1.5 py-0.2 rounded font-bold transition-all cursor-pointer ${
                    viewModePreference === 'mobile'
                      ? 'bg-emerald-400 text-blue-950 shadow-xs'
                      : 'text-blue-200 hover:text-white'
                  }`}
                  title={language === 'bn' ? 'মোবাইল ফোন ভিউ' : 'Mobile Phone View'}
                >
                  📱 {language === 'bn' ? 'মোবাইল' : 'Mobile'}
                </button>
                <button
                  type="button"
                  onClick={() => onSetViewModePreference('pc')}
                  className={`px-1.5 py-0.2 rounded font-bold transition-all cursor-pointer ${
                    viewModePreference === 'pc'
                      ? 'bg-cyan-400 text-blue-950 shadow-xs'
                      : 'text-blue-200 hover:text-white'
                  }`}
                  title={language === 'bn' ? 'পিসি ও ডেস্কটপ ভিউ' : 'PC Desktop View'}
                >
                  💻 {language === 'bn' ? 'পিসি' : 'PC'}
                </button>
              </div>
            )}

            {/* Language Switcher in Top Bar */}
            <div className="inline-flex items-center p-0.5 bg-blue-900 rounded-md border border-blue-700/60 text-[10px]">
              <button
                type="button"
                onClick={() => onSetLanguage && onSetLanguage('bn')}
                className={`px-1.5 py-0.2 rounded font-bold cursor-pointer ${
                  language === 'bn' ? 'bg-amber-400 text-blue-950' : 'text-blue-200 hover:text-white'
                }`}
              >
                {language === 'bn' ? 'বাংলা' : 'BN'}
              </button>
              <button
                type="button"
                onClick={() => onSetLanguage && onSetLanguage('en')}
                className={`px-1.5 py-0.2 rounded font-bold cursor-pointer ${
                  language === 'en' ? 'bg-amber-400 text-blue-950' : 'text-blue-200 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            {!isSuperAdminConsoleMode && settings.phone && (
              <a
                href={`tel:${settings.phone}`}
                className="hidden sm:flex items-center gap-1 font-semibold text-blue-100 hover:text-white transition-colors bg-blue-800/60 px-2 py-0.5 rounded-full border border-blue-700/50"
              >
                <PhoneCall className="w-3 h-3 text-emerald-400 animate-pulse" />
                <span>{settings.phone}</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => setIsCloudModalOpen(true)}
              className={`flex items-center gap-1 text-[10.5px] font-bold cursor-pointer px-2 py-0.5 rounded-full border transition-colors ${
                !isOnline
                  ? 'bg-amber-900/90 border-amber-500/60 text-amber-200 hover:bg-amber-800'
                  : pendingSyncCount > 0 || isFlushingQueue
                  ? 'bg-indigo-800/90 border-indigo-400/60 text-indigo-100 hover:bg-indigo-700'
                  : syncMode === 'economy'
                  ? 'bg-sky-900/90 border-sky-500/60 text-sky-200 hover:bg-sky-800'
                  : 'bg-emerald-900/70 border-emerald-600/60 text-emerald-200 hover:bg-emerald-800'
              }`}
              title={syncButtonTooltip}
            >
              {!isOnline ? (
                <WifiOff className="w-3 h-3 text-amber-300" />
              ) : syncMode === 'economy' ? (
                <Zap className="w-3 h-3 text-sky-300" />
              ) : (
                <Cloud className="w-3 h-3 text-emerald-300" />
              )}
              <span>
                {!isOnline
                  ? pendingSyncCount > 0
                    ? `Offline (${pendingSyncCount})`
                    : 'Offline'
                  : pendingSyncCount > 0
                  ? `Sync (${pendingSyncCount})`
                  : syncMode === 'economy'
                  ? 'Low-Read'
                  : 'Cloud Synced'}
              </span>
              {isSuperAdminConsoleMode ? (
                <span className="ml-0.5 px-1.5 py-0 rounded-full text-[9.5px] font-black border bg-blue-950/70 text-amber-200 border-blue-700/60">
                  {shops.length}/{MAX_SHOPS} Shops
                </span>
              ) : (
                activeShop && (
                  <span
                    className={`ml-0.5 px-1.5 py-0 rounded-full text-[9.5px] font-black border ${
                      isLicenseExpired
                        ? 'bg-rose-600 text-white border-rose-300'
                        : isExpiringSoon
                        ? 'bg-amber-400 text-slate-950 border-amber-200'
                        : 'bg-blue-950/70 text-amber-200 border-blue-700/60'
                    }`}
                  >
                    {language === 'bn' ? licenseCompactBn : licenseCompactEn}
                  </span>
                )
              )}
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              className="flex items-center gap-1 text-blue-100 hover:text-white transition-colors text-xs font-semibold cursor-pointer bg-blue-800/80 hover:bg-blue-700 px-2 py-0.5 rounded-full border border-blue-600/60 shadow-xs active:scale-95"
              title="Safe Refresh: Safely reloads page without losing data"
            >
              <RotateCw className="w-3 h-3 text-cyan-300" />
              <span>{t.refresh}</span>
            </button>

            <PWAInstallButton variant="topbar" language={language} />
          </div>
        </div>

        {/* Main Header Row */}
        <div className="max-w-[1650px] mx-auto px-3 sm:px-6 lg:px-8 py-2">
          <div className="flex items-center justify-between gap-2.5">
            {/* Desktop 3-Line Menu Toggle Button (when in PC mode) */}
            {!isMobileView && (
              <div className="hidden lg:flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onToggleSidebar}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-blue-950 hover:bg-blue-800 text-white border border-blue-700/80 cursor-pointer shadow-xs transition-all active:scale-95 group"
                  title={
                    language === 'bn'
                      ? (isSidebarCollapsed
                          ? 'মেনু অপশনসমূহ বড় করুন (3 Line - Click to Expand Options)'
                          : 'মেনু অপশনসমূহ ছোট করুন (3 Line - Click to Compact for Big Dashboard)')
                      : (isSidebarCollapsed
                          ? 'Expand Menu Options (3 Lines)'
                          : 'Collapse Menu Options (3 Lines)')
                  }
                >
                  <Menu className="w-4 h-4 text-amber-300 group-hover:text-amber-200" />
                  <span className="text-[11px] font-bold text-blue-100">
                    {isSidebarCollapsed
                      ? (language === 'bn' ? 'মেনু খুলুন' : 'Menu')
                      : (language === 'bn' ? 'মেনু ছোট' : 'Compact')}
                  </span>
                </button>
              </div>
            )}

            {/* Left Mobile Menu Hamburger (Opens Left Sidebar Drawer) */}
            <div className={`flex items-center gap-2.5 ${isMobileView ? 'flex' : 'lg:hidden'}`}>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="p-2 rounded-xl bg-blue-950 hover:bg-blue-800 text-white border border-blue-700 focus:outline-none cursor-pointer"
                title="Open Left Sidebar Menu"
              >
                <Menu className="w-5 h-5 text-amber-300" />
              </button>

              <div
                className="flex items-center gap-2 cursor-pointer"
                onClick={() =>
                  setCurrentTab(
                    isSuperAdminConsoleMode ? 'superadmin' : allowTab('dashboard') ? 'dashboard' : 'home'
                  )
                }
              >
                <img
                  src={shopLogoSrc}
                  alt={brandPrimaryTitle}
                  className="w-8 h-8 rounded-lg object-cover border border-amber-400 bg-white"
                />
                <div>
                  <h1 className="text-xs font-black text-white leading-tight truncate max-w-[140px]">
                    {brandPrimaryTitle}
                  </h1>
                  <span className="text-[9px] text-amber-300 font-bold block truncate max-w-[140px]">
                    {brandSubTitle}
                  </span>
                </div>
              </div>
            </div>

            {isSuperAdminConsoleMode ? (
              <div className="flex-1 flex items-center justify-between gap-3">
                <div className="hidden sm:flex items-center gap-2.5">
                  <img
                    src="/quick-bill-logo.png"
                    alt="Quick BILL-2"
                    className="w-8 h-8 rounded-lg object-contain border border-blue-400/50 bg-[#081838]"
                  />
                  <div>
                    <div className="text-sm font-black text-white leading-tight">Quick BILL-2</div>
                    <div className="text-[10px] font-semibold text-blue-200">
                      {language === 'bn'
                        ? 'সুপার অ্যাডমিন মাস্টার প্যানেল — সব দোকান আলাদা'
                        : 'Super Admin Master Console • Each Shop Workspace Isolated'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  {onLockApp && (
                    <button
                      type="button"
                      onClick={onLockApp}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-900/80 hover:bg-rose-700 text-white text-xs font-bold border border-rose-600/60 transition-colors cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-rose-300" />
                      <span>{t.lock}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
            {/* True App-Wide Global Search Bar */}
            <div ref={searchContainerRef} className="relative flex-1 max-w-xl">
              <div className="relative">
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchCategory('all');
                    setShowSearchResults(true);
                  }}
                  onFocus={() => setShowSearchResults(true)}
                  placeholder={t.searchPlaceholder}
                  className="w-full bg-blue-950/80 text-white placeholder-blue-300/70 text-xs rounded-xl pl-9 pr-14 py-2 border border-blue-700/60 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent transition-all shadow-inner font-mono"
                />
                <Search className="w-4 h-4 text-blue-300 absolute left-3 top-2.5 pointer-events-none" />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchCategory('all');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2.5 top-2 text-blue-300 hover:text-white text-xs cursor-pointer px-1"
                  >
                    ✕
                  </button>
                ) : (
                  <span className="hidden xl:inline-flex items-center px-1.5 py-0.5 rounded bg-blue-900/90 text-[10px] font-mono text-blue-300 border border-blue-700/60 absolute right-2.5 top-1.5 pointer-events-none">
                    Ctrl K
                  </span>
                )}
              </div>

              {/* Global Search Results Dropdown */}
              {showSearchResults && searchQuery.trim().length > 0 && (
                <div className="fixed sm:absolute top-16 sm:top-full left-2 right-2 sm:left-0 sm:right-0 sm:min-w-[520px] mt-1.5 bg-white text-slate-900 rounded-2xl shadow-2xl border border-blue-200 overflow-hidden z-[90] animate-in fade-in slide-in-from-top-1 duration-150">
                  {/* Header */}
                  <div className="px-3.5 py-2.5 bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-blue-100 flex items-center justify-between gap-2 text-xs text-blue-900 font-bold">
                    <span className="truncate">
                      {language === 'bn'
                        ? `"${searchQuery}" এর গ্লোবাল রেজাল্ট (${allSearchResults.length} টি)`
                        : `Global Search: "${searchQuery}" (${allSearchResults.length} matches)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSearchResults(false)}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer text-[11px] font-semibold px-2 py-0.5 rounded hover:bg-white"
                    >
                      {language === 'bn' ? 'বন্ধ' : 'Close'}
                    </button>
                  </div>

                  {/* Category Filter Tabs (only when there are results) */}
                  {allSearchResults.length > 0 && (
                    <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto text-[11px]">
                      {(
                        [
                          { id: 'all', label: language === 'bn' ? 'সব' : 'All' },
                          { id: 'products_imei', label: language === 'bn' ? 'পণ্য ও IMEI' : 'Products & IMEI' },
                          { id: 'invoices', label: language === 'bn' ? 'ইনভয়েস' : 'Invoices' },
                          { id: 'repairs', label: language === 'bn' ? 'রিপেয়ার' : 'Repairs' },
                          { id: 'people', label: language === 'bn' ? 'কাস্টমার/স্টাফ' : 'CRM & Agents' },
                          { id: 'purchases_stock', label: language === 'bn' ? 'ক্রয়/ফোন/কনসাইন' : 'Buy & Stock' },
                          { id: 'finance', label: language === 'bn' ? 'হিসাব/বাকি' : 'Finance & Due' },
                        ] as { id: GlobalSearchCategory; label: string }[]
                      )
                        .filter((tab) => tab.id === 'all' || categoryCounts[tab.id] > 0)
                        .map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setSearchCategory(tab.id)}
                            className={`px-2 py-0.5 rounded-full font-bold whitespace-nowrap cursor-pointer transition ${
                              searchCategory === tab.id
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'bg-white text-slate-600 border border-slate-200 hover:bg-blue-50'
                            }`}
                          >
                            {tab.label} ({categoryCounts[tab.id]})
                          </button>
                        ))}
                    </div>
                  )}

                  {displayedSearchResults.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      {language === 'bn'
                        ? `"${searchQuery}" এর জন্য কোনো পণ্য, IMEI, ইনভয়েস, কাস্টমার বা রিপেয়ার পাওয়া যায়নি।`
                        : `No matching products, IMEIs, invoices, repairs, customers, or accounts found for "${searchQuery}".`}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-[62vh] overflow-y-auto">
                      {displayedSearchResults.map((res) => (
                        <div
                          key={res.id}
                          onClick={() => handleSelectSearchResult(res)}
                          className="p-3 hover:bg-blue-50/70 transition-colors cursor-pointer flex items-center justify-between gap-2 text-left"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded border uppercase tracking-tight ${getBadgeToneClass(
                                  res.badgeTone
                                )}`}
                              >
                                {res.badgeLabel}
                              </span>
                              <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                {res.title}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {res.subtitle}
                            </div>
                            {res.metaTag && (
                              <div className="mt-1 inline-block font-mono text-[10.5px] font-bold text-blue-800 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200/70">
                                {res.metaTag}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {res.productId && onOpenItemHistory && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowSearchResults(false);
                                  setSearchQuery('');
                                  onOpenItemHistory(res.productId);
                                }}
                                className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                title="View Item History & Adjust Price"
                              >
                                <History className="w-3 h-3" />
                                History
                              </button>
                            )}
                            {res.invoiceObj && onViewInvoice && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setShowSearchResults(false);
                                  setSearchQuery('');
                                  onViewInvoice(res.invoiceObj!);
                                }}
                                className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                                title="Open Customer Invoice"
                              >
                                <FileText className="w-3 h-3" />
                                Invoice
                              </button>
                            )}
                            <div className="text-right">
                              {res.amountDisplay && (
                                <div className="text-xs sm:text-sm font-bold text-blue-700 font-mono">
                                  {res.amountDisplay}
                                </div>
                              )}
                              <span className="text-[10px] text-slate-400 block">
                                {res.actionType === 'imei'
                                  ? 'Track IMEI →'
                                  : res.actionType === 'invoice'
                                  ? 'Open Invoice →'
                                  : `Go to ${res.targetTab} →`}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Quick Actions (Desktop & Tablet, strictly RBAC-gated) */}
            <div className="hidden sm:flex items-center gap-2">
              {allowTab('inventory') && (
                <button
                  onClick={onOpenAddStock}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  <span>{t.addStock}</span>
                </button>
              )}
              {allowTab('pos') && (
                <button
                  onClick={() => (onOpenNewSale ? onOpenNewSale() : setCurrentTab('pos'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer shadow-emerald-900/30"
                  title="Open New Sale Popup Modal"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>{t.newSale}</span>
                </button>
              )}
              {allowTab('purchases') && (
                <button
                  onClick={() => setCurrentTab('purchases')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                  title="Supplier Purchases & Stock In"
                >
                  <Truck className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'ক্রয়' : 'Purchase'}</span>
                </button>
              )}
              {onOpenBarcodeGenerator && allowTab('barcode') && (
                <button
                  onClick={onOpenBarcodeGenerator}
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                  title="Generate barcodes & stickers"
                >
                  <Barcode className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'বারকোড' : 'Barcode'}</span>
                </button>
              )}
              {allowTab('warranty') && (
                <button
                  onClick={() => setCurrentTab('warranty')}
                  className="hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-xs font-semibold shadow-sm transition-all cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t.warranty}</span>
                </button>
              )}
            </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* =========================================================================
          MOBILE SLIDE-OVER DRAWER FROM THE LEFT ("BAM SITE")
          ========================================================================= */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-50 flex overscroll-none">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs transition-opacity touch-none"
            onClick={() => setDrawerOpen(false)}
          />

          {/* Left Drawer Menu */}
          <div className="relative w-72 sm:w-80 bg-blue-950 text-white h-full flex flex-col shadow-2xl z-50 border-r border-blue-900 animate-in slide-in-from-left duration-200 overscroll-contain">
            {/* Drawer Header with iPhone Notch & Status Bar Safe Area */}
            <div
              className="px-4 pb-3.5 bg-gradient-to-r from-blue-900 via-blue-950 to-blue-900 border-b border-blue-800/90 flex items-center justify-between shrink-0 shadow-sm"
              style={{
                paddingTop: 'max(env(safe-area-inset-top, 0px), 52px)',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={shopLogoSrc}
                  alt="Shop Logo"
                  className="w-11 h-11 rounded-xl object-cover border-2 border-amber-400 bg-white shadow-md shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-white leading-tight truncate">{brandPrimaryTitle}</h2>
                  <span className="text-[10px] text-amber-300 font-bold block tracking-wider truncate">{brandSubTitle}</span>
                </div>
              </div>

              {/* Enhanced Easy-Touch Close Button for iPhone & Mobile */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDrawerOpen(false);
                }}
                className="w-11 h-11 rounded-2xl bg-blue-900/90 hover:bg-rose-600 text-white flex items-center justify-center transition-all cursor-pointer shadow-lg border border-blue-700/80 active:scale-95 shrink-0 touch-manipulation ml-2"
                aria-label="Close menu"
                title={language === 'bn' ? 'মেনু বন্ধ করুন (Close)' : 'Close Menu (X)'}
              >
                <X className="w-6 h-6 stroke-[2.5]" />
              </button>
            </div>

            {/* View Mode Switcher in Mobile Drawer */}
            {onSetViewModePreference && (
              <div className="px-4 py-2.5 bg-blue-900/60 border-b border-blue-800/80 flex items-center justify-between">
                <span className="text-xs font-semibold text-blue-200 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{language === 'bn' ? 'ভিউ মোড' : 'View Mode'}</span>
                </span>
                <div className="inline-flex items-center p-0.5 bg-blue-950 rounded-lg border border-blue-700 text-xs">
                  <button
                    type="button"
                    onClick={() => onSetViewModePreference('auto')}
                    className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                      viewModePreference === 'auto' ? 'bg-amber-400 text-blue-950 shadow-xs' : 'text-blue-300'
                    }`}
                  >
                    {language === 'bn' ? 'অটো' : 'Auto'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetViewModePreference('mobile')}
                    className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                      viewModePreference === 'mobile' ? 'bg-emerald-400 text-blue-950 shadow-xs' : 'text-blue-300'
                    }`}
                  >
                    {language === 'bn' ? 'মোবাইল' : 'Mobile'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetViewModePreference('pc')}
                    className={`px-2 py-0.5 rounded font-bold transition-all cursor-pointer ${
                      viewModePreference === 'pc' ? 'bg-cyan-400 text-blue-950 shadow-xs' : 'text-blue-300'
                    }`}
                  >
                    {language === 'bn' ? 'পিসি' : 'PC'}
                  </button>
                </div>
              </div>
            )}

            {/* Language Switcher in Mobile Drawer */}
            <div className="px-4 py-2.5 bg-blue-900/40 border-b border-blue-800/80 flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-200 flex items-center gap-1.5">
                <Languages className="w-3.5 h-3.5 text-amber-300" />
                {t.language}
              </span>
              <div className="inline-flex items-center p-0.5 bg-blue-950 rounded-lg border border-blue-700 text-xs">
                <button
                  type="button"
                  onClick={() => onSetLanguage && onSetLanguage('bn')}
                  className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                    language === 'bn' ? 'bg-amber-400 text-blue-950' : 'text-blue-300'
                  }`}
                >
                  {language === 'bn' ? 'বাংলা' : 'Bangla'}
                </button>
                <button
                  type="button"
                  onClick={() => onSetLanguage && onSetLanguage('en')}
                  className={`px-2 py-0.5 rounded font-bold cursor-pointer ${
                    language === 'en' ? 'bg-amber-400 text-blue-950' : 'text-blue-300'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            {/* Navigation Options List (Separated & Collapsible Groups on Mobile) */}
            <div className="p-3 overflow-y-auto overscroll-contain touch-pan-y flex-1 space-y-2">
              <div className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-400">
                {isSuperAdminConsoleMode
                  ? language === 'bn'
                    ? 'Quick BILL-2 মাস্টার কন্ট্রোল'
                    : 'Quick BILL-2 Master Control'
                  : language === 'bn'
                  ? 'দোকানের মেনু অপশনসমূহ'
                  : 'Shop Menu'}
              </div>

              {isSuperAdminConsoleMode ? (
                displayedSidebarNavItems.map((item) => {
                  const isActive = isNavItemActive(item.id);
                  const label =
                    item.id === 'superadmin' && isSuperAdminConsoleMode
                      ? language === 'bn'
                        ? 'Quick BILL-2 (১০ দোকান)'
                        : 'Quick BILL-2 Console'
                      : language === 'bn'
                      ? item.labelBn
                      : item.labelEn;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setCurrentTab(item.id);
                        setDrawerOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        isActive
                          ? 'bg-blue-600 text-white shadow-md border border-blue-400/50'
                          : 'text-blue-200 hover:bg-blue-900 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        {item.icon}
                        <span>{label}</span>
                      </div>
                    </button>
                  );
                })
              ) : (
                <>
                  {/* Core Top Items */}
                  <div className="space-y-1">
                    {coreTopItems.map((item) => {
                      const isActive = isNavItemActive(item.id);
                      const label = language === 'bn' ? item.labelBn : item.labelEn;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setOpenSidebarGroupId(null);
                            setCurrentTab(item.id);
                            setDrawerOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                            isActive
                              ? 'bg-blue-600 text-white shadow-md border border-blue-400/50'
                              : 'text-blue-100 hover:bg-blue-900 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            {item.icon}
                            <span>{label}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Collapsible Category Groups */}
                  <div className="pt-2 border-t border-blue-800/80 space-y-2" data-sidebar-group-root>
                    {sidebarDropdownGroups.map((group) => {
                      const isOpen = openSidebarGroupId === group.id;
                      const hasActiveChild = group.items.some((item) => isNavItemActive(item.id));
                      const groupLabel = language === 'bn' ? group.labelBn : group.labelEn;

                      return (
                        <div key={group.id} className="space-y-1">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSidebarGroupId((prev) => (prev === group.id ? null : group.id))
                            }
                            aria-expanded={isOpen}
                            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                              isOpen
                                ? 'bg-blue-800 text-white border-blue-500/70 shadow-md'
                                : hasActiveChild
                                ? 'bg-blue-900/90 text-white border-amber-400/50'
                                : 'bg-blue-900/45 text-blue-100 border-blue-800/70 hover:bg-blue-900'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {group.icon}
                              <span className="truncate">{groupLabel}</span>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] font-mono text-blue-300 tabular-nums">
                                {group.items.length}
                              </span>
                              <ChevronDown
                                className={`w-4 h-4 text-blue-300 transition-transform duration-200 ${
                                  isOpen ? 'rotate-180 text-amber-300' : ''
                                }`}
                              />
                            </div>
                          </button>

                          {isOpen && (
                            <div className="ml-3 pl-2.5 border-l border-blue-700/70 space-y-1 py-1 qb-submenu-panel">
                              {group.items.map((item, idx) => {
                                const isActive = isNavItemActive(item.id);
                                const label = language === 'bn' ? item.labelBn : item.labelEn;
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    style={{ '--stagger-i': idx } as React.CSSProperties}
                                    onClick={() => {
                                      setCurrentTab(item.id);
                                      setOpenSidebarGroupId(null);
                                      setDrawerOpen(false);
                                    }}
                                    className={`qb-submenu-item w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer ${
                                      isActive
                                        ? 'bg-blue-600 text-white shadow-sm border border-blue-400/50'
                                        : 'text-blue-200 hover:bg-blue-900 hover:text-white'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      {item.icon}
                                      <span className="truncate">{label}</span>
                                    </div>
                                    {item.badge && (
                                      <span
                                        className={`text-[9px] font-black px-1.5 py-0.5 rounded font-mono shrink-0 ml-1 ${
                                          item.badgeColor || 'bg-blue-500 text-white'
                                        }`}
                                      >
                                        {item.badge}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Admin, Backup & System Bottom Items */}
                  {(adminBottomItems.length > 0 || (onOpenBackupRestore && effectivePerms.canManageBackup)) && (
                    <div className="pt-2 border-t border-blue-800/80 space-y-1">
                      {adminBottomItems.map((item) => {
                        const isActive = isNavItemActive(item.id);
                        const label = language === 'bn' ? item.labelBn : item.labelEn;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setOpenSidebarGroupId(null);
                              setCurrentTab(item.id);
                              setDrawerOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                              isActive
                                ? 'bg-blue-600 text-white shadow-md border border-blue-400/50'
                                : 'text-blue-200 hover:bg-blue-900 hover:text-white'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              {item.icon}
                              <span>{label}</span>
                            </div>
                          </button>
                        );
                      })}
                      {onOpenBackupRestore && effectivePerms.canManageBackup && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenSidebarGroupId(null);
                            setDrawerOpen(false);
                            onOpenBackupRestore();
                          }}
                          className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer text-blue-200 hover:bg-blue-900 hover:text-white"
                        >
                          <div className="flex items-center gap-3">
                            <Database className="w-4 h-4 shrink-0 text-cyan-300" />
                            <span>{language === 'bn' ? 'ব্যাকআপ ও রিস্টোর' : 'Backup & Restore'}</span>
                          </div>
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}

              {isSuperAdminConsoleMode && onSwitchShop && shops.length > 0 && (
                <div className="pt-3 mt-2 border-t border-blue-800/80 space-y-1">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                    {language === 'bn' ? 'দোকানসমূহ ওপেন করুন (আলাদা)' : 'Enter Shop Workspace'}
                  </div>
                  {shops.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSwitchShop(s.id);
                        setDrawerOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold text-blue-200 hover:bg-blue-900 hover:text-white cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="px-1.5 py-0.5 rounded bg-blue-900 text-amber-300 font-mono text-[10px] font-black border border-blue-700/70 shrink-0">
                          S{s.slotNumber}
                        </span>
                        <span className="truncate">{s.shopName}</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-blue-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Compact Drawer Footer Utilities (Quick actions removed so Shop Menu list stays visible) */}
            <div
              className="px-3 pt-2.5 bg-blue-900/95 border-t border-blue-800 space-y-1.5 shrink-0"
              style={{
                paddingBottom: 'calc(max(env(safe-area-inset-bottom, 0px), 10px) + 64px)',
              }}
            >
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    handleRefresh();
                  }}
                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-blue-800 hover:bg-blue-700 text-white text-[11px] font-bold border border-blue-700 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-cyan-300" />
                  <span>{t.refresh}</span>
                </button>

                {onLockApp ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onLockApp();
                    }}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-rose-900/80 hover:bg-rose-700 text-white text-[11px] font-bold border border-rose-700 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 text-rose-300" />
                    <span>{language === 'bn' ? 'সাইন আউট / লক' : 'Sign Out / Lock'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-blue-950/80 hover:bg-rose-900/60 text-slate-200 hover:text-white border border-blue-800 text-[11px] font-bold cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5 text-rose-400" />
                    <span>{language === 'bn' ? 'বন্ধ করুন' : 'Close Menu'}</span>
                  </button>
                )}
              </div>

              {onLockApp && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="w-full py-1.5 px-3 rounded-lg bg-blue-950/80 hover:bg-rose-900/60 active:bg-rose-800 text-slate-300 hover:text-white border border-blue-800 text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5 text-rose-400" />
                  <span>{language === 'bn' ? 'মেনু বন্ধ করুন (Close)' : 'Close Menu (X)'}</span>
                </button>
              )}

              {!isSuperAdminConsoleMode && settings.phone && (
                <div className="text-center pt-0.5 text-[11px] text-blue-300">
                  <a href={`tel:${settings.phone}`} className="inline-flex items-center justify-center gap-1 font-semibold">
                    <PhoneCall className="w-3 h-3 text-emerald-400" />
                    {settings.phone}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cloud Synchronization Details Modal */}
      <CloudSyncModal
        isOpen={isCloudModalOpen}
        onClose={() => setIsCloudModalOpen(false)}
        inventory={inventory}
        invoices={invoices}
        settings={settings}
        isCloudSynced={isCloudSynced}
        lastSyncTime={lastSyncTime}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        isFlushingQueue={isFlushingQueue}
        syncMode={syncMode}
        onChangeSyncMode={onChangeSyncMode}
        canChangeSyncMode={session?.roleType === 'super_admin'}
        onManualSyncNow={onManualSyncNow}
        onPushMissingLocalToCloud={onPushMissingLocalToCloud}
        language={language}
        activeShop={activeShop}
      />
    </>
  );
};
