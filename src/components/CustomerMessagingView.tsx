import React, { useState, useMemo } from 'react';
import {
  MessageSquare,
  Send,
  Copy,
  Check,
  Search,
  User,
  Phone,
  Sparkles,
  Smartphone,
  Wrench,
  BookOpen,
  ShoppingBag,
  Filter,
  ExternalLink,
  Info,
  Zap,
  Paperclip,
} from 'lucide-react';
import {
  Invoice,
  CustomerDueRecord,
  RepairJob,
  UsedPhonePurchase,
  ShopSettings,
} from '../types';
import { formatCurrency, formatWhatsAppPhoneNumber, openWhatsAppLink } from '../utils/helpers';
import { Language } from '../utils/i18n';
import {
  sendCustomWhatsAppViaBackend,
  sendDueViaWhatsAppBackend,
  sendRepairViaWhatsAppBackend,
} from '../utils/whatsappBackendClient';
import { getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';

interface CustomerMessagingViewProps {
  invoices: Invoice[];
  customerDues: CustomerDueRecord[];
  repairs: RepairJob[];
  usedPhones: UsedPhonePurchase[];
  settings: ShopSettings;
  language?: Language;
}

interface DueInvoiceDetail {
  id: string;
  date: string;
  total: number;
  paid: number;
  due: number;
  paymentStatus: string;
}

interface AggregatedCustomer {
  id: string;
  name: string;
  phone: string;
  source: 'invoice' | 'due' | 'repair' | 'usedphone';
  dueAmount?: number;
  repairDevice?: string;
  repairStatus?: string;
  lastInvoiceTotal?: number;
  lastDate?: string;
  dueInvoiceCount?: number;
  latestInvoiceId?: string;
  dueInvoicesList?: DueInvoiceDetail[];
}

export const CustomerMessagingView: React.FC<CustomerMessagingViewProps> = ({
  invoices,
  customerDues,
  repairs,
  usedPhones,
  settings,
  language = 'en',
}) => {
  const isBn = language === 'bn';

  const [searchQuery, setSearchQuery] = useState('');
  const [filterSource, setFilterSource] = useState<'all' | 'due' | 'repair' | 'invoice'>('all');
  const [selectedCustomer, setSelectedCustomer] = useState<AggregatedCustomer | null>(null);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string>('due_reminder');
  const [customMessage, setCustomMessage] = useState<string>('');
  const [targetPhoneInput, setTargetPhoneInput] = useState<string>('');
  const [isSendingBackend, setIsSendingBackend] = useState<boolean>(false);
  const [copiedSuccess, setCopiedSuccess] = useState<boolean>(false);

  // Compile Unified Unique Customer Directory with full Due & Partial Balance Aggregation
  const customersList = useMemo(() => {
    const customerMap = new Map<string, AggregatedCustomer>();

    // 1. From Customer Dues Book (Due records)
    customerDues.forEach((due) => {
      const cleanPhone = due.customerPhone?.trim();
      if (!cleanPhone) return;
      const normKey = formatWhatsAppPhoneNumber(cleanPhone) || cleanPhone;
      const existing = customerMap.get(normKey);
      if (existing) {
        existing.dueAmount = Math.max(0, +((existing.dueAmount || 0) + (due.dueAmount || 0)).toFixed(3));
        existing.source = 'due';
        if (due.customerName && (!existing.name || existing.name === 'গ্রাহক' || existing.name === 'Customer')) {
          existing.name = due.customerName;
        }
      } else {
        customerMap.set(normKey, {
          id: due.id,
          name: due.customerName || (isBn ? 'গ্রাহক' : 'Customer'),
          phone: cleanPhone,
          source: 'due',
          dueAmount: due.dueAmount,
          lastDate: due.date,
          dueInvoicesList: [],
        });
      }
    });

    // 2. From Invoices (Include all Partial, Due, and unpaid balance invoices for reminders)
    invoices.forEach((inv) => {
      const cleanPhone = inv.customerPhone?.trim();
      if (!cleanPhone) return;

      const normKey = formatWhatsAppPhoneNumber(cleanPhone) || cleanPhone;
      const isPaid = inv.paymentStatus === 'Paid';
      const paid = typeof inv.paidAmount === 'number' ? inv.paidAmount : (isPaid ? inv.total : 0);
      const invDue = Math.max(0, +(inv.total - paid).toFixed(3));
      const hasDue = (!isPaid && (inv.paymentStatus === 'Partial' || inv.paymentStatus === 'Due' || inv.paymentStatus === 'Unpaid')) || invDue > 0.001;

      const dueItem: DueInvoiceDetail | null = (hasDue && invDue > 0.001) ? {
        id: inv.id,
        date: inv.date,
        total: inv.total,
        paid,
        due: invDue,
        paymentStatus: inv.paymentStatus,
      } : null;

      const existing = customerMap.get(normKey);
      if (existing) {
        if (hasDue && invDue > 0.001) {
          existing.dueAmount = Math.max(0, +((existing.dueAmount || 0) + invDue).toFixed(3));
          existing.source = 'due';
          existing.dueInvoiceCount = (existing.dueInvoiceCount || 0) + 1;
          existing.latestInvoiceId = inv.id;
          if (dueItem) {
            existing.dueInvoicesList = existing.dueInvoicesList ? [...existing.dueInvoicesList, dueItem] : [dueItem];
          }
        }
        if (inv.customerName && (!existing.name || existing.name === 'গ্রাহক' || existing.name === 'Customer')) {
          existing.name = inv.customerName;
        }
        if (!existing.lastInvoiceTotal) {
          existing.lastInvoiceTotal = inv.total;
        }
      } else {
        customerMap.set(normKey, {
          id: inv.id,
          name: inv.customerName || (isBn ? 'গ্রাহক' : 'Customer'),
          phone: cleanPhone,
          source: (hasDue && invDue > 0.001) ? 'due' : 'invoice',
          dueAmount: (hasDue && invDue > 0.001) ? invDue : undefined,
          lastInvoiceTotal: inv.total,
          lastDate: inv.date,
          dueInvoiceCount: (hasDue && invDue > 0.001) ? 1 : 0,
          latestInvoiceId: inv.id,
          dueInvoicesList: dueItem ? [dueItem] : [],
        });
      }
    });

    // 3. From Repairs
    repairs.forEach((rep) => {
      const cleanPhone = rep.customerPhone?.trim();
      if (!cleanPhone) return;
      const normKey = formatWhatsAppPhoneNumber(cleanPhone) || cleanPhone;
      const existing = customerMap.get(normKey);
      if (existing) {
        existing.repairDevice = rep.deviceModel;
        existing.repairStatus = rep.status;
        if (rep.dueAmount && rep.dueAmount > 0) {
          existing.dueAmount = Math.max(0, +((existing.dueAmount || 0) + rep.dueAmount).toFixed(3));
          existing.source = 'due';
        }
      } else {
        customerMap.set(normKey, {
          id: rep.id,
          name: rep.customerName || (isBn ? 'গ্রাহক' : 'Customer'),
          phone: cleanPhone,
          source: rep.dueAmount && rep.dueAmount > 0 ? 'due' : 'repair',
          repairDevice: rep.deviceModel,
          repairStatus: rep.status,
          dueAmount: rep.dueAmount,
          lastDate: rep.receivedDate,
          dueInvoicesList: [],
        });
      }
    });

    return Array.from(customerMap.values());
  }, [customerDues, invoices, repairs]);

  // Filtered Customers
  const filteredCustomers = useMemo(() => {
    return customersList.filter((c) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.latestInvoiceId && c.latestInvoiceId.toLowerCase().includes(q)) ||
        (c.repairDevice && c.repairDevice.toLowerCase().includes(q));

      const matchesFilter =
        filterSource === 'all' ||
        (filterSource === 'due' && (c.dueAmount || 0) > 0) ||
        (filterSource === 'repair' && !!c.repairDevice) ||
        (filterSource === 'invoice' && c.source === 'invoice');

      return matchesSearch && matchesFilter;
    });
  }, [customersList, searchQuery, filterSource]);

  // Templates Definition
  const templates = useMemo(() => [
    {
      key: 'due_reminder',
      titleBn: '💰 বকেয়া ও আংশিক পরিশোধের তাগাদা',
      titleEn: '💰 Due / Partial Payment Reminder',
      icon: <BookOpen className="w-4 h-4 text-rose-500" />,
      getText: (cust?: AggregatedCustomer | null) => {
        const name = cust?.name || (isBn ? '{গ্রাহকের নাম}' : '{Customer Name}');
        const due = cust?.dueAmount ? `${formatCurrency(cust.dueAmount, settings.currency)}` : (isBn ? '{বকেয়া টাকা}' : '{Due Amount}');
        if (!isBn) {
          let invListText = '';
          if (cust?.dueInvoicesList && cust.dueInvoicesList.length > 0) {
            invListText = '\n' + cust.dueInvoicesList.map(inv =>
              `• Invoice #${inv.id}: Total ${formatCurrency(inv.total, settings.currency)}, Paid ${formatCurrency(inv.paid, settings.currency)}, Due ${formatCurrency(inv.due, settings.currency)} (${inv.paymentStatus})`
            ).join('\n');
          } else if (cust?.latestInvoiceId) {
            invListText = ` (Invoice #${cust.latestInvoiceId})`;
          }
          return `Hello ${name},\nThis is ${settings.shopName}. You have an outstanding balance of ${due}:${invListText}\n\nPlease visit our shop or contact us to settle the payment at your earliest convenience.\n\nHelpline: ${settings.phone}\nThank you, ${settings.shopName}`;
        }
        let invListText = '';
        if (cust?.dueInvoicesList && cust.dueInvoicesList.length > 0) {
          invListText = '\n' + cust.dueInvoicesList.map(inv =>
            `• ইনভয়েস #${inv.id}: মোট ${formatCurrency(inv.total, settings.currency)}, জমা ${formatCurrency(inv.paid, settings.currency)}, বকেয়া ${formatCurrency(inv.due, settings.currency)} (${inv.paymentStatus})`
          ).join('\n');
        } else if (cust?.latestInvoiceId) {
          invListText = ` (ইনভয়েস #${cust.latestInvoiceId})`;
        }
        return `আসসালামু আলাইকুম ${name},\n${settings.shopName}-এ আপনার কেনাকাটায় সর্বমোট ${due} বকেয়া রয়েছে:${invListText}\n\nঅনুগ্রহপূর্বক সুবিধাজনক সময়ে বকেয়া পরিশোধ করার বিনীত অনুরোধ করা হচ্ছে।\n\nযেকোনো তথ্যে সরাসরি যোগাযোগ করুন: ${settings.phone}\nধন্যবাদ, ${settings.shopName}`;
      },
    },
    {
      key: 'repair_ready',
      titleBn: '🔧 সার্ভিসিং ডেলিভারি প্রস্তুত',
      titleEn: '🔧 Repair Device Ready for Pickup',
      icon: <Wrench className="w-4 h-4 text-orange-500" />,
      getText: (cust?: AggregatedCustomer | null) => {
        const name = cust?.name || (isBn ? '{গ্রাহকের নাম}' : '{Customer Name}');
        const model = cust?.repairDevice || (isBn ? '{মোবাইলের মডেল}' : '{Device Model}');
        if (!isBn) {
          return `Dear ${name},\nYour repair device "${model}" has been serviced and is ready for pickup! Please visit our shop during working hours to collect your device.\n\nAddress: ${settings.address}\nContact: ${settings.phone}\nThank you, ${settings.shopName}`;
        }
        return `প্রিয় ${name},\nআপনার মেরামত করতে দেওয়া "${model}" মোবাইলটির কাজ সম্পন্ন হয়েছে এবং ডেলিভারির জন্য প্রস্তুত রয়েছে। দোকান চলাকালীন এসে আপনার ফোনটি বুঝে নিতে পারেন।\n\nঠিকানা: ${settings.address}\nযোগাযোগ: ${settings.phone}\nধন্যবাদ, ${settings.shopName}`;
      },
    },
    {
      key: 'new_stock',
      titleBn: '📱 নতুন ফোন আগমন ও অফার',
      titleEn: '📱 New Phone Stock & Promo',
      icon: <Smartphone className="w-4 h-4 text-indigo-500" />,
      getText: (cust?: AggregatedCustomer | null) => {
        const name = cust?.name || (isBn ? '{গ্রাহক}' : '{Customer}');
        if (!isBn) {
          return `Hello ${name}!\nExciting new smartphones and authentic gadget accessories have just arrived at ${settings.shopName}! Visit our showroom today for exclusive discounts and official shop warranty.\n\nAddress: ${settings.address}\nHotline: ${settings.phone}`;
        }
        return `আসসালামু আলাইকুম ${name}!\n${settings.shopName}-এ চলে এসেছে লেটেস্ট অফিশিয়াল স্মার্টফোন ও অরিজিনাল গ্যাজেটের নতুন কালেকশন! আকর্ষনীয় ডিসকাউন্ট ও অফিসিয়াল শপ ওয়ারেন্টি পেতে আজই শোরুমে আসুন।\n\nঠিকানা: ${settings.address}\nহটলাইন: ${settings.phone}`;
      },
    },
    {
      key: 'thank_you',
      titleBn: '🧾 কেনাকাটায় ধন্যবাদ ও ওয়ারেন্টি',
      titleEn: '🧾 Invoice Thank You & Warranty Support',
      icon: <ShoppingBag className="w-4 h-4 text-emerald-500" />,
      getText: (cust?: AggregatedCustomer | null) => {
        const name = cust?.name || (isBn ? '{গ্রাহক}' : '{Customer}');
        if (!isBn) {
          return `Thank you ${name}!\nThank you for shopping at ${settings.shopName}. Your purchase comes with official shop warranty coverage. We are always here to assist you.\n\nPhone: ${settings.phone}\nAddress: ${settings.address}`;
        }
        return `ধন্যবাদ ${name}!\n${settings.shopName} থেকে কেনাকাটা করার জন্য আন্তরিক ধন্যবাদ। আপনার ক্রয়কৃত পণ্যের সাথে রয়েছে আমাদের অফিসিয়াল শপ ওয়ারেন্টি সাপোর্ট। যেকোনো প্রয়োজনে আমরা পাশে আছি।\n\nফোন: ${settings.phone}\nঠিকানা: ${settings.address}`;
      },
    },
    {
      key: 'eid_greeting',
      titleBn: '🌙 ঈদ / উৎসবের শুভেচ্ছা ও ডিসকাউন্ট',
      titleEn: '🌙 Festival & Greetings',
      icon: <Sparkles className="w-4 h-4 text-amber-500" />,
      getText: (cust?: AggregatedCustomer | null) => {
        const name = cust?.name || (isBn ? '{গ্রাহক}' : '{Customer}');
        if (!isBn) {
          return `Warm Greetings ${name}!\nWishing you and your family joy and prosperity from everyone at ${settings.shopName}. Enjoy special seasonal offers on smartphones and accessories.\n\nBest regards, ${settings.shopName}`;
        }
        return `ঈদ মোবারক ${name}!\nআপনার ও আপনার পরিবারের জন্য রইল ${settings.shopName} পরিবারের পক্ষ থেকে আন্তরিক শুভেচ্ছা ও অভিনন্দন। উৎসব উপলক্ষে পাচ্ছেন মোবাইল এক্সেসরিজ ও সার্ভিসে বিশেষ ছাড়।\n\nশুভেচ্ছান্তে: ${settings.shopName}`;
      },
    },
  ], [settings, isBn]);

  // Update text whenever template or customer changes (if user hasn't heavily custom typed)
  React.useEffect(() => {
    const tpl = templates.find((t) => t.key === selectedTemplateKey);
    if (tpl) {
      setCustomMessage(tpl.getText(selectedCustomer));
    }
  }, [selectedTemplateKey, selectedCustomer, templates]);

  const handleSelectCustomer = (cust: AggregatedCustomer) => {
    setSelectedCustomer(cust);
    setTargetPhoneInput(cust.phone || '');
    if (cust.dueAmount && cust.dueAmount > 0) {
      setSelectedTemplateKey('due_reminder');
    } else if (cust.repairDevice) {
      setSelectedTemplateKey('repair_ready');
    }
  };

  const dueCustomersCount = useMemo(() => {
    return customersList.filter((c) => (c.dueAmount || 0) > 0).length;
  }, [customersList]);

  const totalDueSum = useMemo(() => {
    return customersList.reduce((sum, c) => sum + (c.dueAmount || 0), 0);
  }, [customersList]);

  const matchedCustomerRepair = useMemo(() => {
    const rawPhone = (targetPhoneInput || selectedCustomer?.phone || '').trim();
    if (!rawPhone) return null;
    const norm = formatWhatsAppPhoneNumber(rawPhone) || rawPhone;
    const matches = repairs.filter(
      (r) => (formatWhatsAppPhoneNumber(r.customerPhone || '') || (r.customerPhone || '').trim()) === norm
    );
    if (matches.length === 0) return null;
    return matches[matches.length - 1];
  }, [repairs, targetPhoneInput, selectedCustomer]);

  const matchedCustomerDueInvoice = useMemo(() => {
    const latestId = selectedCustomer?.dueInvoicesList?.[0]?.id || selectedCustomer?.latestInvoiceId;
    if (!latestId) return null;
    return invoices.find((inv) => inv.id === latestId) || null;
  }, [invoices, selectedCustomer]);

  const handleSendBackend = async () => {
    const phone = (targetPhoneInput || selectedCustomer?.phone || '').trim();
    const activeSid = (getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
    setIsSendingBackend(true);
    try {
      if (selectedTemplateKey === 'repair_ready' && matchedCustomerRepair) {
        await sendRepairViaWhatsAppBackend({
          shopId: activeSid,
          repair: matchedCustomerRepair,
          settings,
          phoneOverride: phone,
          caption: customMessage,
        });
        return;
      }

      if (
        selectedTemplateKey === 'due_reminder' &&
        (selectedCustomer?.dueAmount || (selectedCustomer?.dueInvoicesList?.length || 0) > 0)
      ) {
        const dueEntries = (selectedCustomer?.dueInvoicesList || []).map((d) => ({
          id: d.id,
          date: d.date,
          description: `Invoice #${d.id}`,
          totalAmount: d.total,
          paidAmount: d.paid,
          dueAmount: d.due,
          statusLabel: d.paymentStatus,
        }));
        // Attach crisp Due Statement PNG (or direct Invoice PNG when single due invoice)
        const singleInvoicePng =
          dueEntries.length === 1 && matchedCustomerDueInvoice ? matchedCustomerDueInvoice : null;
        await sendDueViaWhatsAppBackend({
          shopId: activeSid,
          customerName: selectedCustomer?.name || 'Customer',
          customerPhone: phone,
          totalDue: selectedCustomer?.dueAmount || 0,
          entries: dueEntries,
          settings,
          caption: customMessage,
          invoiceForPng: singleInvoicePng,
        });
        return;
      }

      await sendCustomWhatsAppViaBackend({
        shopId: activeSid,
        phone,
        caption: customMessage,
        country: settings.country || 'BH',
        backendUrl: settings.whatsappBackendUrl,
      });
    } finally {
      setIsSendingBackend(false);
    }
  };

  const handleSendWhatsApp = (mode?: 'desktop' | 'web') => {
    const phone = (targetPhoneInput || selectedCustomer?.phone || '').trim();
    const cleanPhone = formatWhatsAppPhoneNumber(phone);
    const encoded = encodeURIComponent(customMessage);

    const targetMode = mode || (settings.whatsAppTargetApp === 'desktop' ? 'desktop' : 'web');
    const isMobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
    let url = '';
    if (isMobile) {
      url = cleanPhone
        ? `whatsapp://send?phone=${cleanPhone}&text=${encoded}`
        : `whatsapp://send?text=${encoded}`;
    } else if (targetMode === 'desktop') {
      url = cleanPhone
        ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`
        : `https://api.whatsapp.com/send?text=${encoded}`;
    } else {
      url = cleanPhone
        ? `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`
        : `https://web.whatsapp.com/send?text=${encoded}`;
    }

    openWhatsAppLink(url);
  };

  const handleCopyMessage = () => {
    navigator.clipboard.writeText(customMessage).then(() => {
      setCopiedSuccess(true);
      setTimeout(() => setCopiedSuccess(false), 2000);
    });
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-teal-950 via-slate-900 to-indigo-950 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-teal-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-500/20 text-teal-300 border border-teal-400/30 flex items-center gap-1">
                <MessageSquare className="w-3.5 h-3.5" /> Direct WhatsApp & SMS Hub
              </span>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-500/20 text-rose-300 border border-rose-400/30">
                {isBn ? '💰 বকেয়া ও আংশিক তাগাদা রিমাইন্ডার' : '💰 Due & Partial Reminders'}
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <MessageSquare className="w-7 h-7 text-teal-400" />
              {isBn ? 'গ্রাহক মেসেজিং ও বকেয়া নোটিফিকেশন হাব' : 'Customer WhatsApp & SMS Broadcast'}
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-xl">
              {isBn
                ? 'বকেয়া ও আংশিক পরিশোধের তাগাদা, সার্ভিসিং ডেলিভারি নোটিস, ও অফার বার্তা সরাসরি ১-ক্লিকে পিসি হোয়াটসঅ্যাপ বা ওয়েবে পাঠান।'
                : 'Send instant personalized WhatsApp notices for Due / Partial Reminders, Repair Pickups, and Promo messages.'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-white/10 px-4 py-2 rounded-xl border border-white/20 text-right">
              <div className="text-xs text-slate-400">{isBn ? 'মোট নিবন্ধিত কাস্টমার' : 'Total Customers'}</div>
              <div className="text-xl font-bold text-teal-300">{customersList.length} <span className="text-xs font-normal text-slate-400">{isBn ? 'জন' : ''}</span></div>
            </div>
            {dueCustomersCount > 0 && (
              <div className="bg-rose-500/20 px-4 py-2 rounded-xl border border-rose-400/40 text-right">
                <div className="text-xs text-rose-300">{isBn ? 'বাকিদার গ্রাহক' : 'Due Customers'}</div>
                <div className="text-xl font-bold text-rose-300">{dueCustomersCount} <span className="text-xs font-normal text-rose-400">{isBn ? 'জন' : ''}</span></div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid: Customer Directory Left (5 cols), Message Composer Right (7 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Customer Selector */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <User className="w-4 h-4 text-teal-600" />
                {isBn ? 'গ্রাহক নির্বাচন করুন' : 'Select Customer'}
              </h3>
              <span className="text-xs text-slate-500">{filteredCustomers.length} {isBn ? 'জন' : ''}</span>
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isBn ? 'নাম, মোবাইল বা ইনভয়েস নম্বর দিয়ে খুঁজুন...' : 'Search name, phone, or invoice #...'}
                className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-teal-500 focus:bg-white focus:outline-none"
              />
            </div>

            {/* Quick Filter Tabs */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setFilterSource('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  filterSource === 'all' ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {isBn ? 'সকল' : 'All'}
              </button>
              <button
                type="button"
                onClick={() => setFilterSource('due')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer transition-colors flex items-center gap-1.5 ${
                  filterSource === 'due' ? 'bg-rose-600 text-white shadow-xs' : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                }`}
              >
                <span>{isBn ? 'বাকি ও আংশিক (Due & Partial)' : 'Due & Partial'}</span>
                {dueCustomersCount > 0 && (
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                    filterSource === 'due' ? 'bg-white text-rose-700' : 'bg-rose-200 text-rose-900'
                  }`}>
                    {dueCustomersCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setFilterSource('repair')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  filterSource === 'repair' ? 'bg-orange-600 text-white' : 'bg-orange-50 text-orange-700 hover:bg-orange-100'
                }`}
              >
                {isBn ? 'সার্ভিসিং' : 'Repairs'}
              </button>
              <button
                type="button"
                onClick={() => setFilterSource('invoice')}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  filterSource === 'invoice' ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                }`}
              >
                {isBn ? 'ইনভয়েস' : 'Invoices'}
              </button>
            </div>

            {/* Due Filter Summary Banner */}
            {filterSource === 'due' && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 text-xs text-rose-900 flex items-center justify-between">
                <span className="font-semibold">{isBn ? `মোট বকেয়া / বাকিদার: ${dueCustomersCount} জন` : `Total Due Customers: ${dueCustomersCount}`}</span>
                <span className="font-mono font-bold text-rose-700">{formatCurrency(totalDueSum, settings.currency)}</span>
              </div>
            )}

            {/* Customers List Box */}
            <div className="max-h-[500px] overflow-y-auto space-y-1.5 pr-1 divide-y divide-slate-50">
              {filteredCustomers.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  {isBn ? 'কোনো গ্রাহক পাওয়া যায়নি।' : 'No customers matched.'}
                </div>
              ) : (
                filteredCustomers.map((cust) => {
                  const isSelected = selectedCustomer?.phone === cust.phone;
                  return (
                    <div
                      key={cust.phone}
                      onClick={() => handleSelectCustomer(cust)}
                      className={`p-2.5 rounded-xl transition-all cursor-pointer flex items-start justify-between gap-2 border ${
                        isSelected
                          ? 'bg-teal-50/80 border-teal-300 shadow-sm'
                          : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="font-semibold text-xs text-slate-900 truncate flex items-center gap-1.5 flex-wrap">
                          <span>{cust.name}</span>
                          {cust.dueAmount && cust.dueAmount > 0 ? (
                            <span className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 text-[10px] font-black border border-rose-200">
                              {isBn ? 'বাকি' : 'Due'} {formatCurrency(cust.dueAmount, settings.currency)}
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {cust.phone}
                        </div>

                        {/* Due & Partial Invoices List */}
                        {cust.dueInvoicesList && cust.dueInvoicesList.length > 0 && (
                          <div className="space-y-1 pt-0.5">
                            {cust.dueInvoicesList.slice(0, 2).map((inv) => (
                              <div key={inv.id} className="text-[9.5px] text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-100 font-mono flex items-center justify-between">
                                <span>{isBn ? 'মেমো' : 'Invoice'} #{inv.id} ({inv.paymentStatus}):</span>
                                <span className="font-bold">{isBn ? 'বাকি' : 'Due'} {formatCurrency(inv.due, settings.currency)}</span>
                              </div>
                            ))}
                            {cust.dueInvoicesList.length > 2 && (
                              <div className="text-[9px] text-slate-500 italic">
                                {isBn ? `+ আরও ${cust.dueInvoicesList.length - 2}টি বকেয়া ইনভয়েস` : `+ ${cust.dueInvoicesList.length - 2} more due invoices`}
                              </div>
                            )}
                          </div>
                        )}

                        {cust.repairDevice && (
                          <div className="text-[10px] text-orange-600 flex items-center gap-1">
                            <Wrench className="w-2.5 h-2.5" />
                            {cust.repairDevice} ({cust.repairStatus})
                          </div>
                        )}
                      </div>

                      <div className="shrink-0 text-right pt-0.5">
                        <span className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                          isSelected ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {isSelected ? (isBn ? 'নির্বাচিত' : 'Selected') : (isBn ? 'সিলেক্ট' : 'Select')}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Templates & Message Composer */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            {/* Header with Selected Customer Pill */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-teal-600" />
                {isBn ? 'মেসেজ টেমপ্লেট ও কম্পোজার' : 'Message Composer'}
              </h3>

              {selectedCustomer ? (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-teal-50 border border-teal-200 rounded-full text-xs text-teal-900 font-medium">
                  <User className="w-3 h-3 text-teal-600" />
                  <span>{selectedCustomer.name}</span>
                  <span className="font-mono text-slate-500">({selectedCustomer.phone})</span>
                </div>
              ) : (
                <span className="text-xs text-slate-400">
                  {isBn ? 'বামে কোনো কাস্টমার নির্বাচন করতে পারেন' : 'Select a customer from left'}
                </span>
              )}
            </div>

            {/* Selected Customer Due Details Highlight Box */}
            {/* Selected Customer Due Details Highlight Box */}
            {selectedCustomer?.dueInvoicesList && selectedCustomer.dueInvoicesList.length > 0 && (
              <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <span className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-rose-600" />
                    {isBn ? 'গ্রাহকের বকেয়া ও আংশিক পরিশোধিত ইনভয়েসসমূহ:' : 'Customer Due & Partial Invoices:'}
                  </span>
                  <span className="font-mono font-bold text-rose-800 text-xs">
                    {isBn ? 'মোট বকেয়া:' : 'Total Due:'} {formatCurrency(selectedCustomer.dueAmount || 0, settings.currency)}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedCustomer.dueInvoicesList.map((inv) => (
                    <div key={inv.id} className="bg-white p-2.5 rounded-lg border border-rose-200 text-[11px] space-y-0.5 shadow-2xs">
                      <div className="flex justify-between font-bold text-slate-900 font-mono">
                        <span>{isBn ? 'মেমো' : 'Invoice'} #{inv.id}</span>
                        <span className="text-rose-700">{isBn ? 'বাকি:' : 'Due:'} {formatCurrency(inv.due, settings.currency)}</span>
                      </div>
                      <div className="flex justify-between text-[10px] text-slate-500">
                        <span>{isBn ? 'মোট:' : 'Total:'} {formatCurrency(inv.total, settings.currency)}</span>
                        <span>{isBn ? 'জমা:' : 'Paid:'} {formatCurrency(inv.paid, settings.currency)} ({inv.paymentStatus})</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Template Selector Pills */}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                {isBn ? 'রেডিমেড মোবাইল শপ টেমপ্লেট:' : 'Pre-built Templates:'}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {templates.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => setSelectedTemplateKey(tpl.key)}
                    className={`p-2.5 rounded-xl border text-left text-xs font-medium flex items-center gap-2 transition-all cursor-pointer ${
                      selectedTemplateKey === tpl.key
                        ? 'bg-teal-50 border-teal-400 text-teal-900 shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {tpl.icon}
                    <span className="truncate">{isBn ? tpl.titleBn : tpl.titleEn}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Message Textarea */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  {isBn ? 'মেসেজের বিবরণ (প্রয়োজনে এডিট করুন):' : 'Message Content (Editable):'}
                </label>
                <span className="text-[11px] text-slate-400">{customMessage.length} {isBn ? 'অক্ষর' : 'chars'}</span>
              </div>
              <textarea
                rows={7}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-xl text-xs leading-relaxed text-slate-900 font-sans focus:ring-2 focus:ring-teal-500 focus:bg-white focus:outline-none"
                placeholder={isBn ? 'মেসেজ টাইপ করুন...' : 'Type message here...'}
              />
            </div>

            {/* Notice */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-start gap-2 text-[11px] text-slate-600">
              <Info className="w-4 h-4 text-teal-600 shrink-0 mt-0.5" />
              <div>
                {isBn
                  ? 'সরাসরি পিসি WhatsApp এ পাঠালে কোনো ওয়েব ব্রাউজার ওপেন হবে না। চ্যাটে মেসেজটি অটোমেটিক লোড হয়ে যাবে।'
                  : 'Sending directly to PC WhatsApp launches the desktop app without opening a web browser.'}
              </div>
            </div>

            {/* Target Phone & Auto PNG Attachment Indicator */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {isBn ? 'প্রাপকের WhatsApp নম্বর:' : 'Recipient WhatsApp Number:'}
                </label>
                <input
                  type="tel"
                  value={targetPhoneInput}
                  onChange={(e) => setTargetPhoneInput(e.target.value)}
                  placeholder={isBn ? 'যেমন: 33782356 বা +8801...' : 'e.g. 33782356 or +8801...'}
                  className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold focus:ring-2 focus:ring-teal-500 focus:outline-none"
                />
              </div>
              <div className="text-[11px]">
                {selectedTemplateKey === 'due_reminder' &&
                (selectedCustomer?.dueAmount || (selectedCustomer?.dueInvoicesList?.length || 0) > 0) ? (
                  <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-bold flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isBn
                        ? 'অটো-অ্যাটাচ: বকেয়া ইনভয়েস PNG ছবি ব্যাকএন্ডে যাবে'
                        : 'Auto-Attach: Due Invoice PNG will be sent'}
                    </span>
                  </div>
                ) : selectedTemplateKey === 'repair_ready' && matchedCustomerRepair ? (
                  <div className="p-2 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 font-bold flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isBn
                        ? `অটো-অ্যাটাচ: রিপেয়ার টোকেন (${matchedCustomerRepair.id}) PNG ছবি যাবে`
                        : `Auto-Attach: Repair Ticket (${matchedCustomerRepair.id}) PNG`}
                    </span>
                  </div>
                ) : (
                  <div className="p-2 rounded-lg bg-teal-50 border border-teal-200 text-teal-800 font-bold flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isBn
                        ? 'সরাসরি ব্যাকএন্ডে ১-ক্লিক মেসেজ পাঠানো যাবে'
                        : 'Ready for direct 1-click Backend WhatsApp send'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row items-center gap-2 pt-2 flex-wrap">
              <button
                type="button"
                disabled={isSendingBackend}
                onClick={() => void handleSendBackend()}
                className="w-full sm:flex-1 py-3 px-4 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-black flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 cursor-pointer"
                title={
                  isBn
                    ? 'ব্রাউজার ছাড়া সরাসরি ব্যাকএন্ড থেকে মেসেজ (+ অটো Due/Repair PNG) পাঠান'
                    : 'Send directly via Backend WhatsApp (with Auto Due/Repair PNG)'
                }
              >
                <Zap className={`w-4 h-4 ${isSendingBackend ? 'animate-pulse' : ''}`} />
                <span>
                  {isSendingBackend
                    ? isBn
                      ? 'ব্যাকএন্ডে পাঠানো হচ্ছে...'
                      : 'Sending...'
                    : isBn
                    ? '⚡ ব্যাকএন্ডে WhatsApp পাঠান (Auto PNG)'
                    : '⚡ Send Backend WhatsApp (Auto PNG)'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSendWhatsApp('desktop')}
                className="w-full sm:w-auto px-3.5 py-3 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border border-emerald-300 cursor-pointer"
                title={isBn ? 'ওয়েব ব্রাউজার ছাড়া সরাসরি পিসিতে থাকা WhatsApp অ্যাপে মেসেজ পাঠানো হবে' : 'Send message directly using PC WhatsApp Desktop app'}
              >
                <Send className="w-3.5 h-3.5 text-emerald-700" />
                <span>{isBn ? 'PC App' : 'PC App'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSendWhatsApp('web')}
                className="w-full sm:w-auto px-3.5 py-3 bg-slate-50 hover:bg-slate-100 text-slate-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border border-slate-300 transition-colors cursor-pointer"
                title={isBn ? 'ওয়েব ব্রাউজারে WhatsApp Web ওপেন করুন' : 'Open WhatsApp Web in Browser'}
              >
                <ExternalLink className="w-3.5 h-3.5 text-emerald-600" />
                <span>WhatsApp Web</span>
              </button>

              <button
                type="button"
                onClick={handleCopyMessage}
                className="w-full sm:w-auto px-3.5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border border-slate-200 transition-colors cursor-pointer"
              >
                {copiedSuccess ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span className="text-emerald-600 font-bold">{isBn ? 'কপি হয়েছে!' : 'Copied!'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>{isBn ? 'কপি' : 'Copy'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
