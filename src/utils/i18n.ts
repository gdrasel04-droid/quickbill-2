// Internationalization (i18n) for Bul Bul Phones & Electronics
// Supports English (en) and Bangla (bn - বাংলা)

export type Language = 'en' | 'bn';

const LANG_STORAGE_KEY = 'bulbul_app_language_v1';

const LANG_DEFAULT_RESET_KEY = 'bulbul_app_language_pref_reset_en_v4';

export const getStoredLanguage = (): Language => {
  try {
    if (localStorage.getItem(LANG_DEFAULT_RESET_KEY) !== 'done') {
      localStorage.setItem(LANG_DEFAULT_RESET_KEY, 'done');
      localStorage.setItem(LANG_STORAGE_KEY, 'en');
      return 'en';
    }
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'bn') {
      return saved;
    }
    return 'en';
  } catch {
    return 'en';
  }
};

export const saveStoredLanguage = (lang: Language): void => {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch (e) {
    console.error('Failed to save language', e);
  }
};

export const translations = {
  en: {
    // Top Bar & Brand
    shopManagement: 'Official Mobile & Gadget Management System',
    support: 'Support',
    quickImeiTracker: 'Quick IMEI Tracker',
    brandingPolicy: 'Branding & Policy',
    backupRestore: 'Backup / Restore',
    refresh: 'Refresh',
    safeRefresh: 'Safe Refresh',
    lock: 'Lock System',
    liveCloudSync: '⚡ Live Cloud Sync (PC & Mobile)',
    connectingCloud: 'Connecting Cloud...',
    searchPlaceholder: 'Global Search: Product, IMEI, Invoice #, Customer, Repair, Phone...',
    addStock: 'Add Stock / Item',
    newSale: 'New Sale (POS)',
    
    // Navigation Tabs
    home: 'Home',
    dashboard: 'Dashboard',
    pos: 'Sales (POS)',
    inventory: 'Inventory & Stock',
    godowns: 'Godowns & Transfers',
    transfers: 'Balance & Remit',
    expenses: 'Shop Expenses',
    repairs: 'Repairs & Servicing',
    duebook: 'Due Book',
    warranty: 'Warranty Lookup',
    invoices: 'Invoices',
    reports: 'Reports',
    settings: 'Settings',

    // Dashboard Stats & Cards
    totalSale: 'Total Sales',
    totalCost: 'Total Cost / Buy Price',
    totalProfit: 'Total Profit',
    netProfit: 'Net Profit (After Expenses)',
    stockValue: 'Stock Value',
    stockUnits: 'Units in Stock',
    todaySales: "Today's Sales",
    todayProfit: "Today's Profit",
    monthlySales: 'Monthly Sales',
    filterToday: 'Today',
    filterMonth: 'This Month',
    filterYear: 'This Year',
    filterAll: 'All Time',
    quickActions: 'Quick Shop Actions',
    recentActivity: 'Recent Transactions & Activity',
    viewAll: 'View All',
    noActivity: 'No recent activity found.',

    // Warranty Lookup View
    warrantyTitle: 'Device Warranty Lookup & Verification',
    warrantySubtitle: 'Track phone warranty days remaining, sale date, customer info, and view original invoice',
    searchWarrantyPlaceholder: 'Search by IMEI, Serial number, Invoice ID (#INV-...), Customer Phone or Name...',
    allWarranties: 'All Warranties',
    activeWarranty: 'Active Warranty',
    expiringSoon: 'Expiring Soon (< 30d)',
    expiredWarranty: 'Expired Warranty',
    inStockWarranty: 'In-Stock Devices',
    daysRemaining: 'Days Remaining',
    daysLeft: 'days left',
    expiredDaysAgo: 'days ago',
    activeStatus: 'Active Warranty',
    expiredStatus: 'Warranty Expired',
    expiringSoonStatus: 'Expiring Soon',
    inStockStatus: 'In Store Stock',
    viewInvoicePreview: 'View Invoice Preview',
    createRepairJob: 'Create Repair Job',
    saleDate: 'Sale Date',
    customerName: 'Customer Name',
    customerPhone: 'Customer Phone',
    deviceModel: 'Device Model',
    imeiNumber: 'IMEI / Serial',
    warrantyPeriod: 'Warranty Period',
    expiresOn: 'Expires On',
    soldPrice: 'Sold Price',
    printWarrantyCard: 'Print Warranty Slip',
    warrantyCoverage: 'Warranty Coverage Terms',
    noWarrantyRecords: 'No warranty records matched your search query.',

    // Common
    close: 'Close',
    print: 'Print',
    actions: 'Actions',
    status: 'Status',
    date: 'Date',
    amount: 'Amount',
    total: 'Total',
    paid: 'Paid',
    due: 'Due',
    currency: 'BHD',
    language: 'Language',
    bangla: 'Bangla',
    english: 'English',
  },
  bn: {
    // Top Bar & Brand
    shopManagement: 'অফিসিয়াল মোবাইল ও গ্যাজেট ম্যানেজমেন্ট সিস্টেম',
    support: 'সাপোর্ট',
    quickImeiTracker: 'আইএমইআই ট্র্যাকার',
    brandingPolicy: 'ব্র্যান্ডিং ও পলিসি',
    backupRestore: 'ব্যাকআপ / রিস্টোর',
    refresh: 'রিফ্রেশ',
    safeRefresh: 'নিরাপদ রিফ্রেশ',
    lock: 'লক স্ক্রিন',
    liveCloudSync: '⚡ ক্লাউড সিঙ্ক চালু (মোবাইল ও পিসি)',
    connectingCloud: 'ক্লাউডে সংযোগ হচ্ছে...',
    searchPlaceholder: 'গ্লোবাল সার্চ: পণ্য, IMEI, ইনভয়েস, কাস্টমার, রিপেয়ার বা ফোন নম্বর...',
    addStock: 'নতুন স্টক যোগ করুন',
    newSale: 'নতুন বিক্রয় (POS)',

    // Navigation Tabs
    home: 'হোম',
    dashboard: 'ড্যাশবোর্ড',
    pos: 'পণ্য বিক্রয়',
    inventory: 'মজুদ স্টক',
    godowns: 'গোডাউন ও স্টক ট্রান্সফার',
    transfers: 'ব্যালেন্স ও রিচার্জ',
    expenses: 'দোকানের খরচ',
    repairs: 'সার্ভিসিং ও মেরামত',
    duebook: 'বাকির খাতা',
    warranty: 'ওয়ারেন্টি চেক',
    invoices: 'চালান তালিকা',
    reports: 'হিসাব ও রিপোর্ট',
    settings: 'সেটিংস',

    // Dashboard Stats & Cards
    totalSale: 'মোট বিক্রয়',
    totalCost: 'মোট খরচ / কেনা দাম',
    totalProfit: 'মোট লাভ (Gross Profit)',
    netProfit: 'নিট লাভ (খরচ বাদে আসল লাভ)',
    stockValue: 'দোকানে থাকা স্টক মূল্য',
    stockUnits: 'মোট মজুদ পণ্য',
    todaySales: 'আজকের মোট বিক্রয়',
    todayProfit: 'আজকের লাভ',
    monthlySales: 'চলতি মাসের বিক্রয়',
    filterToday: 'আজকে',
    filterMonth: 'এই মাস',
    filterYear: 'এই বছর',
    filterAll: 'সব সময়',
    quickActions: 'জরুরি অপশন ও শর্টকাট',
    recentActivity: 'সাম্প্রতিক লেনদেন ও বিক্রয়',
    viewAll: 'সব দেখুন',
    noActivity: 'কোন লেনদেন পাওয়া যায়নি।',

    // Warranty Lookup View
    warrantyTitle: 'ওয়ারেন্টি যাচাই ও বিস্তারিত (Warranty Lookup)',
    warrantySubtitle: 'কতদিন ওয়ারেন্টি বাকি আছে দেখুন, বিক্রয় তারিখ, কাস্টমার তথ্য এবং আসল ইনভয়েস প্রিভিউ দেখুন',
    searchWarrantyPlaceholder: 'IMEI, সিরিয়াল নম্বর, ইনভয়েস আইডি (#INV-...), কাস্টমারের ফোন বা নাম লিখে খুঁজুন...',
    allWarranties: 'সব ওয়ারেন্টি',
    activeWarranty: 'মেয়াদ আছে (Active)',
    expiringSoon: 'মেয়াদ শেষ হচ্ছে (< ৩০ দিন)',
    expiredWarranty: 'মেয়াদ শেষ (Expired)',
    inStockWarranty: 'দোকানের স্টকে আছে',
    daysRemaining: 'কতদিন বাকি আছে',
    daysLeft: 'দিন বাকি আছে',
    expiredDaysAgo: 'দিন আগে শেষ হয়েছে',
    activeStatus: 'মেয়াদ সচল আছে',
    expiredStatus: 'ওয়ারেন্টির মেয়াদ শেষ',
    expiringSoonStatus: 'দ্রুত মেয়াদ শেষ হচ্ছে',
    inStockStatus: 'দোকানে স্টকে আছে',
    viewInvoicePreview: 'ইনভয়েস প্রিভিউ দেখুন',
    createRepairJob: 'সার্ভিসিং জবে পাঠান',
    saleDate: 'বিক্রয়ের তারিখ',
    customerName: 'কাস্টমারের নাম',
    customerPhone: 'কাস্টমারের মোবাইল',
    deviceModel: 'মোবাইলের মডেল',
    imeiNumber: 'IMEI / সিরিয়াল নম্বর',
    warrantyPeriod: 'ওয়ারেন্টির মেয়াদ',
    expiresOn: 'মেয়াদ শেষের তারিখ',
    soldPrice: 'বিক্রয়মূল্য',
    printWarrantyCard: 'ওয়ারেন্টি স্লিপ প্রিন্ট',
    warrantyCoverage: 'ওয়ারেন্টির নিয়ম ও শর্তাবলী',
    noWarrantyRecords: 'আপনার অনুসন্ধানের সাথে মিল রেখে কোনো ওয়ারেন্টি পাওয়া যায়নি।',

    // Common
    close: 'বন্ধ করুন',
    print: 'প্রিন্ট করুন',
    actions: 'অ্যাকশন',
    status: 'অবস্থা',
    date: 'তারিখ',
    amount: 'পরিমাণ',
    total: 'সর্বমোট',
    paid: 'পরিশোধিত',
    due: 'বাকি',
    currency: 'BHD',
    language: 'ভাষা',
    bangla: 'বাংলা',
    english: 'English',
  },
};

export const getTranslation = (lang?: Language | string | null) => {
  return lang === 'en' ? translations.en : translations.bn;
};
