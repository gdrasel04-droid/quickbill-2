import React, { useState, useMemo } from 'react';
import {
  Store,
  PlusCircle,
  ShieldCheck,
  Users,
  KeyRound,
  CheckCircle2,
  Ban,
  ArrowRightCircle,
  Edit3,
  Trash2,
  Mail,
  Phone,
  MapPin,
  Lock,
  Eye,
  EyeOff,
  X,
  Save,
  Sparkles,
  RefreshCw,
  CalendarClock,
  Clock,
  AlertTriangle,
  Wifi,
  Zap,
  Globe,
  QrCode,
  Crown,
} from 'lucide-react';
import { AppUserAccount, AuthSession, ShopCountry, ShopTenant } from '../types';
import { Language } from '../utils/i18n';
import { getShopCountryLabels, resolveShopCountry } from '../utils/helpers';
import {
  ALL_SHOP_TABS,
  DEFAULT_MAIN_SHOP_ID,
  FULL_ACTION_PERMISSIONS,
  MAX_SHOPS,
  SUPER_ADMIN_EMAIL,
  computeLicenseDates,
  findUserIdentifierConflict,
  getShopRemainingDays,
  hashPassword,
  isShopLicenseExpired,
} from '../utils/rbac';
import { rsAlert, rsConfirm } from './RSDialog';

interface SuperAdminShopsViewProps {
  session: AuthSession;
  shops: ShopTenant[];
  users: AppUserAccount[];
  activeShopId: string;
  language?: Language;
  onSaveShop: (shop: ShopTenant, isNew?: boolean) => Promise<void> | void;
  onDeleteShop: (shopId: string) => Promise<void> | void;
  onPromoteToPrimary?: (shopId: string) => Promise<boolean> | boolean;
  onSaveUser: (user: AppUserAccount, plainPassword?: string) => Promise<void> | void;
  onSwitchShop: (shopId: string) => void;
  globalPublicVerifyUrl?: string;
  onSaveGlobalPublicVerifyUrl?: (url: string) => Promise<void> | void;
}

export const SuperAdminShopsView: React.FC<SuperAdminShopsViewProps> = ({
  session,
  shops,
  users,
  activeShopId,
  language = 'en',
  onSaveShop,
  onDeleteShop,
  onPromoteToPrimary,
  onSaveUser,
  onSwitchShop,
  globalPublicVerifyUrl = '',
  onSaveGlobalPublicVerifyUrl,
}) => {
  const isBn = language === 'bn';

  const [globalVerifyInput, setGlobalVerifyInput] = useState<string>(globalPublicVerifyUrl || '');
  const [isSavingGlobalVerify, setIsSavingGlobalVerify] = useState(false);
  const [globalVerifySaved, setGlobalVerifySaved] = useState(false);

  React.useEffect(() => {
    setGlobalVerifyInput(globalPublicVerifyUrl || '');
  }, [globalPublicVerifyUrl]);

  const handleSaveGlobalVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveGlobalPublicVerifyUrl) return;
    setIsSavingGlobalVerify(true);
    setGlobalVerifySaved(false);
    try {
      await onSaveGlobalPublicVerifyUrl(globalVerifyInput.trim());
      setGlobalVerifySaved(true);
      setTimeout(() => setGlobalVerifySaved(false), 3000);
    } finally {
      setIsSavingGlobalVerify(false);
    }
  };

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingShop, setEditingShop] = useState<ShopTenant | null>(null);

  // Form states
  const [shopName, setShopName] = useState('');
  const [country, setCountry] = useState<ShopCountry>('BH');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('Kingdom of Bahrain');
  const [currency, setCurrency] = useState('BHD');
  const [crNumber, setCrNumber] = useState('');
  const [vatAccountNumber, setVatAccountNumber] = useState('');
  const [tinNumber, setTinNumber] = useState('');
  const [status, setStatus] = useState<'active' | 'suspended'>('active');
  const [modalSyncMode, setModalSyncMode] = useState<'live' | 'economy'>('live');
  const [modalStaffLimitMode, setModalStaffLimitMode] = useState<'limited' | 'unlimited'>('limited');
  const [modalMaxStaffLimit, setModalMaxStaffLimit] = useState<string>('2');
  const [modalLicenseMode, setModalLicenseMode] = useState<'days' | 'unlimited'>('days');
  const [modalLicenseDays, setModalLicenseDays] = useState<string>('365');
  const [modalLicenseApplyMode, setModalLicenseApplyMode] = useState<'from_now' | 'extend_remaining'>('from_now');
  const [isSaving, setIsSaving] = useState(false);

  const countryLabels = useMemo(
    () => getShopCountryLabels({ country, currency }),
    [country, currency]
  );

  const handleSelectShopCountry = (nextCountry: ShopCountry) => {
    setCountry(nextCountry);
    setCurrency(nextCountry === 'BD' ? 'BDT' : 'BHD');
    setAddress((prev) => {
      const trimmed = (prev || '').trim();
      if (!trimmed || trimmed === 'Kingdom of Bahrain' || trimmed === 'Dhaka, Bangladesh') {
        return nextCountry === 'BD' ? 'Dhaka, Bangladesh' : 'Kingdom of Bahrain';
      }
      return prev;
    });
  };

  // Per-slot quick inline license day controls
  const [slotDayInputs, setSlotDayInputs] = useState<Record<string, string>>({});
  const [savingLicenseShopId, setSavingLicenseShopId] = useState<string | null>(null);
  const [promotingShopId, setPromotingShopId] = useState<string | null>(null);

  // Dedicated Super-Admin-Only Admin Password Reset Modal state
  const [resetTargetShop, setResetTargetShop] = useState<ShopTenant | null>(null);
  const [resetAdminEmail, setResetAdminEmail] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [isResettingPwd, setIsResettingPwd] = useState(false);

  const usedSlots = useMemo(() => new Set(shops.map((s) => s.slotNumber)), [shops]);
  const nextAvailableSlot = useMemo(() => {
    for (let slot = 1; slot <= MAX_SHOPS; slot++) {
      if (!usedSlots.has(slot)) return slot;
    }
    return null;
  }, [usedSlots]);

  const canCreateMore = shops.length < MAX_SHOPS && nextAvailableSlot !== null;

  const openCreateModal = () => {
    if (!canCreateMore) {
      rsAlert(
        isBn
          ? `সর্বোচ্চ ${MAX_SHOPS} টি দোকান তৈরি করা যাবে। নতুন দোকান যোগ করতে চাইলে খালি স্লট প্রয়োজন।`
          : `Maximum ${MAX_SHOPS} shops limit reached.`,
        isBn ? 'সীমা পূর্ণ' : 'Shop Limit Reached'
      );
      return;
    }
    setEditingShop(null);
    setShopName('');
    setCountry('BH');
    setOwnerName('');
    setOwnerEmail('');
    setAdminPassword('');
    setShowPassword(false);
    setPhone('');
    setAddress('Kingdom of Bahrain');
    setCurrency('BHD');
    setCrNumber('');
    setVatAccountNumber('');
    setTinNumber('');
    setStatus('active');
    setModalSyncMode('live');
    setModalStaffLimitMode('limited');
    setModalMaxStaffLimit('2');
    setModalLicenseMode('days');
    setModalLicenseDays('365');
    setModalLicenseApplyMode('from_now');
    setIsModalOpen(true);
  };

  const openEditModal = (shop: ShopTenant) => {
    const resolvedCountry = resolveShopCountry(shop);
    setEditingShop(shop);
    setShopName(shop.shopName || '');
    setCountry(resolvedCountry);
    setOwnerName(shop.ownerName || '');
    setOwnerEmail(shop.ownerEmail || '');
    setAdminPassword(''); // Leave blank unless changing password
    setShowPassword(false);
    setPhone(shop.phone || '');
    setAddress(shop.address || '');
    setCurrency(shop.currency || (resolvedCountry === 'BD' ? 'BDT' : 'BHD'));
    setCrNumber(shop.crNumber || '');
    setVatAccountNumber(shop.vatAccountNumber || '');
    setTinNumber(shop.tinNumber || '');
    setStatus(shop.status || 'active');
    setModalSyncMode(shop.syncMode === 'economy' ? 'economy' : 'live');
    if (typeof shop.maxStaffLimit === 'number' && Number.isFinite(shop.maxStaffLimit) && shop.maxStaffLimit >= 0) {
      setModalStaffLimitMode('limited');
      setModalMaxStaffLimit(String(shop.maxStaffLimit));
    } else {
      setModalStaffLimitMode('unlimited');
      setModalMaxStaffLimit('2');
    }

    if (shop.licenseExpiresAt) {
      const rem = getShopRemainingDays(shop);
      setModalLicenseMode('days');
      setModalLicenseDays(String(rem !== null && rem > 0 ? rem : shop.licenseDays || 365));
      setModalLicenseApplyMode('from_now');
    } else {
      setModalLicenseMode('unlimited');
      setModalLicenseDays('365');
      setModalLicenseApplyMode('from_now');
    }

    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanShopName = shopName.trim();
    const cleanEmail = ownerEmail.trim().toLowerCase();
    const cleanPwd = adminPassword.trim();

    if (!cleanShopName) {
      await rsAlert(isBn ? 'দোকানের নাম লিখুন।' : 'Please enter Shop Name.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      await rsAlert(
        isBn
          ? 'দোকান মালিক/অ্যাডমিনের সঠিক ইমেইল লিখুন।'
          : 'Please enter a valid Shop Admin email address.'
      );
      return;
    }
    if (cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
      await rsAlert(
        isBn
          ? 'সুপার অ্যাডমিন ইমেইল দোকান অ্যাডমিন হিসেবে ব্যবহার করা যাবে না।'
          : 'Super Admin email cannot be assigned as a Shop Admin email.'
      );
      return;
    }

    // Check duplicate shop name across all slots
    const duplicateShopName = shops.find(
      (s) =>
        s.id !== (editingShop?.id || '') &&
        s.shopName.trim().toLowerCase() === cleanShopName.toLowerCase()
    );
    if (duplicateShopName) {
      await rsAlert(
        isBn
          ? `"${cleanShopName}" নামে ইতিমধ্যেই আরেকটি দোকান আছে! প্রতিটি দোকানের নাম আলাদা হতে হবে।`
          : `Shop "${cleanShopName}" already exists (Slot ${duplicateShopName.slotNumber}). Please use a unique Shop Name.`
      );
      return;
    }

    // Check email collision with existing users & other shops
    const emailConflict = findUserIdentifierConflict({
      email: cleanEmail,
      users,
      shops,
      excludeUserId: editingShop
        ? users.find((u) => u.shopId === editingShop.id && u.roleType === 'shop_admin')?.id
        : undefined,
      excludeShopId: editingShop?.id,
    });
    if (emailConflict) {
      await rsAlert(emailConflict);
      return;
    }

    const existingShopAdmin = editingShop
      ? users.find((u) => u.shopId === editingShop.id && u.roleType === 'shop_admin')
      : undefined;

    if (!editingShop && cleanPwd.length < 6) {
      await rsAlert(
        isBn
          ? 'নতুন দোকানের অ্যাডমিনের জন্য কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।'
          : 'Please enter an Admin Password (at least 6 characters).'
      );
      return;
    }

    if (editingShop && !existingShopAdmin && cleanPwd.length < 6) {
      await rsAlert(
        isBn
          ? 'এই দোকানের অ্যাডমিন অ্যাকাউন্ট তৈরি করতে কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।'
          : 'Please set a password (at least 6 characters) to activate this Shop Admin email login.'
      );
      return;
    }

    const parsedDays =
      modalLicenseMode === 'unlimited' ? null : Math.round(Number(modalLicenseDays));
    if (
      modalLicenseMode === 'days' &&
      (!Number.isFinite(parsedDays as number) || (parsedDays as number) <= 0)
    ) {
      await rsAlert(
        isBn
          ? 'দয়া করে বৈধ লাইসেন্স দিন সংখ্যা (কমপক্ষে ১ দিন) লিখুন অথবা Unlimited নির্বাচন করুন।'
          : 'Please enter a valid number of license days (at least 1) or select Unlimited.'
      );
      return;
    }

    let parsedStaffLimit: number | null = null;
    if (modalStaffLimitMode === 'limited') {
      const rawStaffLimit = Math.round(Number(modalMaxStaffLimit));
      if (!Number.isFinite(rawStaffLimit) || rawStaffLimit < 0 || rawStaffLimit > 500) {
        await rsAlert(
          isBn
            ? 'স্টাফ সংখ্যা ০ থেকে ৫০০-এর মধ্যে লিখুন অথবা Unlimited সিলেক্ট করুন।'
            : 'Please enter a valid Max Staff Limit between 0 and 500, or choose Unlimited.'
        );
        return;
      }
      parsedStaffLimit = rawStaffLimit;
    }

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const slot = editingShop ? editingShop.slotNumber : nextAvailableSlot || shops.length + 1;
      const shopId = editingShop ? editingShop.id : `shop-${slot}-${Date.now().toString(36).slice(-4)}`;
      const licenseDates = computeLicenseDates({
        days: parsedDays,
        mode: editingShop ? modalLicenseApplyMode : 'from_now',
        currentExpiresAt: editingShop?.licenseExpiresAt,
      });

      const savedShop: ShopTenant = {
        id: shopId,
        slotNumber: slot,
        shopName: cleanShopName,
        country,
        ownerName: ownerName.trim() || `${cleanShopName} Admin`,
        ownerEmail: cleanEmail,
        phone: phone.trim(),
        address: address.trim(),
        currency: currency.trim() || (country === 'BD' ? 'BDT' : 'BHD'),
        crNumber: crNumber.trim(),
        vatAccountNumber: vatAccountNumber.trim(),
        tinNumber: country === 'BD' ? tinNumber.trim() : (editingShop?.tinNumber || ''),
        status,
        isDefaultRootShop: editingShop?.id === DEFAULT_MAIN_SHOP_ID || Boolean(editingShop?.isDefaultRootShop),
        syncMode: modalSyncMode,
        maxStaffLimit: parsedStaffLimit,
        licenseDays: licenseDates.licenseDays,
        licenseStartDate: licenseDates.licenseStartDate,
        licenseExpiresAt: licenseDates.licenseExpiresAt,
        createdAt: editingShop?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await onSaveShop(savedShop, !editingShop);

      // Upsert the Shop Admin user account bound strictly to this shopId
      if (existingShopAdmin) {
        const updatedAdmin: AppUserAccount = {
          ...existingShopAdmin,
          name: ownerName.trim() || existingShopAdmin.name || `${cleanShopName} Admin`,
          email: cleanEmail,
          phone: phone.trim() || existingShopAdmin.phone,
          roleType: 'shop_admin',
          rolePreset: 'manager',
          roleTitle: 'Shop Admin',
          allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
          permissions: { ...FULL_ACTION_PERMISSIONS },
          passwordHash: cleanPwd ? hashPassword(cleanPwd) : existingShopAdmin.passwordHash,
          status: status === 'active' ? 'active' : 'inactive',
          updatedAt: nowIso,
        };
        await onSaveUser(updatedAdmin, cleanPwd || undefined);
      } else {
        const newAdmin: AppUserAccount = {
          id: `USR-ADM-${slot}-${Date.now().toString(36)}`,
          shopId,
          name: ownerName.trim() || `${cleanShopName} Admin`,
          email: cleanEmail,
          phone: phone.trim(),
          roleType: 'shop_admin',
          rolePreset: 'manager',
          roleTitle: 'Shop Admin',
          allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
          permissions: { ...FULL_ACTION_PERMISSIONS },
          passwordHash: hashPassword(cleanPwd),
          status: status === 'active' ? 'active' : 'inactive',
          createdBy: session.email,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await onSaveUser(newAdmin, cleanPwd || undefined);
      }

      setIsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const openResetPasswordModal = (shop: ShopTenant) => {
    const existingAdmin = users.find((u) => u.shopId === shop.id && u.roleType === 'shop_admin');
    setResetTargetShop(shop);
    setResetAdminEmail(existingAdmin?.email || shop.ownerEmail || '');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setShowResetPassword(true);
  };

  const handleGenerateRandomPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789@#';
    let pwd = '';
    for (let i = 0; i < 10; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setResetNewPassword(pwd);
    setResetConfirmPassword(pwd);
    setShowResetPassword(true);
  };

  const handleResetAdminPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (session.roleType !== 'super_admin' || !resetTargetShop) return;

    const cleanEmail = resetAdminEmail.trim().toLowerCase();
    const cleanNewPwd = resetNewPassword.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      await rsAlert(
        isBn ? 'দোকান অ্যাডমিনের সঠিক ইমেইল লিখুন।' : 'Please enter a valid Shop Admin email address.'
      );
      return;
    }
    if (cleanNewPwd.length < 6) {
      await rsAlert(
        isBn ? 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' : 'New password must be at least 6 characters.'
      );
      return;
    }
    if (cleanNewPwd !== resetConfirmPassword.trim()) {
      await rsAlert(
        isBn ? 'দুইবারের পাসওয়ার্ড মেলেনি! আবার চেক করুন।' : 'Passwords do not match. Please re-enter carefully.'
      );
      return;
    }

    const existingShopAdmin = users.find(
      (u) => u.shopId === resetTargetShop.id && u.roleType === 'shop_admin'
    );
    const conflict = findUserIdentifierConflict({
      email: cleanEmail,
      users,
      shops,
      excludeUserId: existingShopAdmin?.id,
      excludeShopId: resetTargetShop.id,
    });
    if (conflict) {
      await rsAlert(conflict);
      return;
    }

    setIsResettingPwd(true);
    try {
      const nowIso = new Date().toISOString();
      if (resetTargetShop.ownerEmail?.toLowerCase() !== cleanEmail) {
        await onSaveShop({ ...resetTargetShop, ownerEmail: cleanEmail, updatedAt: nowIso }, false);
      }

      if (existingShopAdmin) {
        await onSaveUser(
          {
            ...existingShopAdmin,
            email: cleanEmail,
            roleType: 'shop_admin',
            allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
            permissions: { ...FULL_ACTION_PERMISSIONS },
            passwordHash: hashPassword(cleanNewPwd),
            status: resetTargetShop.status === 'active' ? 'active' : existingShopAdmin.status,
            updatedAt: nowIso,
          },
          cleanNewPwd
        );
      } else {
        await onSaveUser(
          {
            id: `USR-ADM-${resetTargetShop.slotNumber}-${Date.now().toString(36)}`,
            shopId: resetTargetShop.id,
            name: resetTargetShop.ownerName || `${resetTargetShop.shopName} Admin`,
            email: cleanEmail,
            phone: resetTargetShop.phone,
            roleType: 'shop_admin',
            rolePreset: 'manager',
            roleTitle: 'Shop Admin',
            allowedTabs: ALL_SHOP_TABS.map((t) => t.id),
            permissions: { ...FULL_ACTION_PERMISSIONS },
            passwordHash: hashPassword(cleanNewPwd),
            status: resetTargetShop.status === 'active' ? 'active' : 'inactive',
            createdBy: session.email,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          cleanNewPwd
        );
      }

      const targetName = resetTargetShop.shopName;
      setResetTargetShop(null);
      await rsAlert(
        isBn
          ? `"${targetName}" এর Shop Admin পাসওয়ার্ড সফলভাবে রিসেট হয়েছে!\nলগইন ইমেইল: ${cleanEmail}`
          : `Shop Admin password for "${targetName}" has been reset!\nLogin Email: ${cleanEmail}`,
        isBn ? 'পাসওয়ার্ড রিসেট সফল' : 'Password Reset Complete'
      );
    } finally {
      setIsResettingPwd(false);
    }
  };

  const handleQuickToggleSyncMode = async (shop: ShopTenant) => {
    const nextMode: 'live' | 'economy' = shop.syncMode === 'economy' ? 'live' : 'economy';
    setSavingLicenseShopId(shop.id);
    try {
      await onSaveShop(
        {
          ...shop,
          syncMode: nextMode,
          updatedAt: new Date().toISOString(),
        },
        false
      );
    } finally {
      setSavingLicenseShopId(null);
    }
  };

  const handleQuickApplyLicenseDays = async (
    shop: ShopTenant,
    days: number | null,
    mode: 'from_now' | 'extend_remaining' = 'from_now'
  ) => {
    if (days !== null && (!Number.isFinite(days) || days <= 0)) {
      await rsAlert(
        isBn
          ? 'দয়া করে ১ বা তার বেশি দিন (Days) লিখুন।'
          : 'Please enter 1 or more days.'
      );
      return;
    }

    setSavingLicenseShopId(shop.id);
    try {
      const licenseDates = computeLicenseDates({
        days,
        mode,
        currentExpiresAt: shop.licenseExpiresAt,
      });
      await onSaveShop(
        {
          ...shop,
          ...licenseDates,
          updatedAt: new Date().toISOString(),
        },
        false
      );
      setSlotDayInputs((prev) => ({
        ...prev,
        [shop.id]: days ? String(days) : '',
      }));
      const expLabel = licenseDates.licenseExpiresAt
        ? new Date(licenseDates.licenseExpiresAt).toLocaleDateString()
        : 'Unlimited';
      await rsAlert(
        isBn
          ? `"${shop.shopName}" এর লাইসেন্স আপডেট হয়েছে (${
              days === null ? 'Unlimited / সীমাহীন' : `${licenseDates.licenseDays} দিন`
            } • মেয়াদ: ${expLabel})।\nদোকানের সব আগের ডেটা ১০০% সুরক্ষিত আছে!`
          : `License updated for "${shop.shopName}" (${
              days === null ? 'Unlimited' : `${licenseDates.licenseDays} days`
            } • Expires: ${expLabel}).\nAll existing shop data stays 100% intact!`,
        isBn ? 'লাইসেন্স রিনিউ সফল' : 'License Updated'
      );
    } finally {
      setSavingLicenseShopId(null);
    }
  };

  const handleToggleSuspend = async (shop: ShopTenant) => {
    const nextStatus = shop.status === 'active' ? 'suspended' : 'active';
    const confirmed = await rsConfirm(
      nextStatus === 'suspended'
        ? isBn
          ? `আপনি কি "${shop.shopName}" সাময়িকভাবে স্থগিত (Suspend) করতে চান? এতে এই দোকানের কেউ লগইন করতে পারবে না, তবে সব ডেটা ১০০% সুরক্ষিত থাকবে।`
          : `Suspend "${shop.shopName}"? Users in this shop will be blocked from signing in until reactivated. 100% of shop data stays safe.`
        : isBn
        ? `আপনি কি "${shop.shopName}" পুনরায় চালু (Activate) করতে চান? আগের সব ডেটা নিয়েই দোকান আবার চলবে।`
        : `Reactivate "${shop.shopName}"? Admin and Staff will regain access immediately with all existing data intact.`,
      isBn ? 'দোকানের স্ট্যাটাস পরিবর্তন' : 'Update Shop Status',
      nextStatus === 'suspended'
    );
    if (!confirmed) return;

    const nowIso = new Date().toISOString();
    await onSaveShop({ ...shop, status: nextStatus, updatedAt: nowIso }, false);

    if (nextStatus === 'active') {
      const existingAdmin = users.find((u) => u.shopId === shop.id && u.roleType === 'shop_admin');
      if (existingAdmin && existingAdmin.status !== 'active') {
        await onSaveUser({ ...existingAdmin, status: 'active', updatedAt: nowIso });
      }
    }
  };

  const handleDeleteShopClick = async (shop: ShopTenant) => {
    if (shop.id === DEFAULT_MAIN_SHOP_ID || shop.isDefaultRootShop) {
      await rsAlert(
        isBn
          ? 'মূল দোকান (Shop 1 - Bulbul Phones) ডিলিট করা যাবে না, কারণ এতে আপনার মূল লাইভ রেকর্ড সংরক্ষিত আছে।'
          : 'Primary Shop 1 cannot be deleted because it holds the primary live shop database.'
      );
      return;
    }

    // Warning 1 of 2
    const firstWarning = await rsConfirm(
      isBn
        ? `সতর্কতা ১/২: আপনি কি নিশ্চিত যে আপনি "S${shop.slotNumber} — ${shop.shopName}" স্লটটি ডিলিট করতে চান?\n\nএটি করলে এই দোকানের সব ইনভয়েস, স্টক, বাকি, ইউজার এবং অন্যান্য রেকর্ড মুছে ফেলার জন্য প্রস্তুত হবে। (অন্য কোনো দোকানের ডেটায় কোনো প্রভাব পড়বে না।)`
        : `Warning 1 of 2: Are you sure you want to delete Shop Slot "S${shop.slotNumber} — ${shop.shopName}"?\n\nDeleting this slot will erase ONLY this shop's inventory, invoices, dues, customers, and accounts. Other shops will stay 100% untouched.`,
      isBn ? 'সতর্কতা ১/২: দোকান ডিলিট' : 'Warning 1/2: Delete Shop Slot?',
      true
    );
    if (!firstWarning) return;

    // Warning 2 of 2 (Final irreversible confirmation)
    const secondWarning = await rsConfirm(
      isBn
        ? `চূড়ান্ত সতর্কতা ২/২: "${shop.shopName}"-এর সমস্ত ডেটা এবং লগইন অ্যাকাউন্ট স্থায়ীভাবে মুছে ফেলা হবে!\n\nভুলে ক্লিক করে থাকলে Cancel চাপুন। আর স্থায়ীভাবে ডিলিট করতে চাইলে Confirm চাপুন — এটি আর ফিরিয়ে আনা যাবে না।`
        : `FINAL WARNING 2 of 2: Permanent deletion of "${shop.shopName}"!\n\nAll records and user logins for this shop will be permanently deleted and cannot be undone. Click Confirm ONLY if you really want to delete this shop.`,
      isBn ? 'চূড়ান্ত সতর্কতা ২/২: স্থায়ীভাবে ডিলিট' : 'Final Warning 2/2: Permanent Deletion',
      true
    );
    if (!secondWarning) return;

    await onDeleteShop(shop.id);
  };

  const handlePromoteToPrimaryClick = async (shop: ShopTenant) => {
    if (!onPromoteToPrimary || shop.id === DEFAULT_MAIN_SHOP_ID || shop.isDefaultRootShop) return;

    const firstConfirm = await rsConfirm(
      isBn
        ? `নিশ্চিতকরণ ১/২: আপনি কি "S${shop.slotNumber} — ${shop.shopName}"-কে মূল প্রাইমারি দোকান (S1) বানাতে চান?\n\nএটি করলে S${shop.slotNumber}-এর সব ইনভয়েস, স্টক, পারচেজ, কাস্টমার, ক্যাশ/ব্যাংক, রিপেয়ার, ভ্যাট সেটিংস, লোগো ও ইউজার অ্যাকাউন্টগুলো S1-এ স্থানান্তর হয়ে স্থায়ীভাবে লক হয়ে যাবে।`
        : `Step 1 of 2: Promote "S${shop.slotNumber} — ${shop.shopName}" to Primary Shop (S1)?\n\nAll invoices, stock, purchases, customers, cash/bank, repairs, VAT settings, logo, and login accounts from S${shop.slotNumber} will move cleanly into S1 and stay locked as Primary.`,
      isBn ? 'S1 প্রাইমারি হিসেবে সেট করুন (১/২)' : 'Promote to Primary Shop S1 (1/2)',
      true
    );
    if (!firstConfirm) return;

    const secondConfirm = await rsConfirm(
      isBn
        ? `চূড়ান্ত নিশ্চিতকরণ ২/২: S1-এর পুরনো ডেটা মুছে "S${shop.slotNumber} — ${shop.shopName}"-এর সম্পূর্ণ ডেটা S1-এ বসানো হবে এবং পুরনো S${shop.slotNumber} স্লটটি ডুপ্লিকেট এড়াতে রিমুভ করা হবে।\n\nএগিয়ে যেতে চাইলে Confirm চাপুন।`
        : `Final Confirmation 2 of 2: Existing S1 records will be replaced by "${shop.shopName}" and old slot S${shop.slotNumber} will be removed cleanly to prevent duplicates.\n\nClick Confirm to proceed.`,
      isBn ? 'চূড়ান্ত নিশ্চিতকরণ ২/২' : 'Final Confirmation (2/2)',
      true
    );
    if (!secondConfirm) return;

    setPromotingShopId(shop.id);
    try {
      const ok = await onPromoteToPrimary(shop.id);
      if (ok) {
        await rsAlert(
          isBn
            ? `"${shop.shopName}" সফলভাবে S1 (Primary Locked) হিসেবে সেট হয়েছে! সব ডেটা ও লগইন অ্যাকাউন্ট S1-এ স্থানান্তর করা হয়েছে।`
            : `"${shop.shopName}" is now locked as Primary Shop S1! All data and login accounts have been migrated cleanly.`,
          isBn ? 'S1 প্রাইমারি সম্পন্ন' : 'Primary S1 Ready'
        );
      }
    } finally {
      setPromotingShopId(null);
    }
  };

  if (session.roleType !== 'super_admin') {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white rounded-3xl border border-rose-200 p-8 text-center shadow-sm">
        <Lock className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h2 className="text-lg font-black text-slate-900">
          {isBn ? 'সুপার অ্যাডমিন অ্যাক্সেস প্রয়োজন' : 'Super Admin Access Required'}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {isBn
            ? 'এই সেকশন শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত।'
            : 'This multi-shop management console is restricted strictly to the Super Admin.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto animate-in fade-in duration-200">
      {/* Header Hero Card */}
      <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 rounded-3xl p-6 text-white shadow-xl border border-blue-800/60">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-[#081838] border-2 border-blue-400/50 shadow-xl overflow-hidden shrink-0">
              <img
                src="/quick-bill-logo.png"
                alt="Quick BILL-2"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-black">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>QUICK BILL-2 • MULTI-SHOP SUPER ADMIN</span>
              </div>
              <h1 className="text-2xl font-black tracking-tight">
                {isBn
                  ? `Quick BILL-2 — ${MAX_SHOPS}-দোকান কন্ট্রোল প্যানেল`
                  : `Quick BILL-2 — ${MAX_SHOPS}-Shop Control Panel`}
              </h1>
              <p className="text-xs sm:text-sm text-blue-200 max-w-2xl">
                {isBn
                  ? 'এটি আপনার মূল Quick BILL-2 সুপার অ্যাডমিন প্যানেল। S1 (Bulbul Phones) সহ সব দোকান আলাদা স্লটে রাখা হয়েছে — যেকোনো দোকানে প্রবেশ করতে নিচের কার্ড থেকে বাটনে চাপ দিন।'
                  : `Welcome to Quick BILL-2 Master Console. All ${MAX_SHOPS} shops (including S1) are completely separate workspaces — click any shop below to manage its isolated workspace.`}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <div className="px-4 py-2.5 rounded-2xl bg-white/10 border border-white/15 text-center">
              <div className="text-[10px] uppercase tracking-wider text-blue-200 font-bold">
                {isBn ? 'দোকান স্লট' : 'Shop Slots Used'}
              </div>
              <div className="text-xl font-black text-amber-300 font-mono">
                {shops.length} / {MAX_SHOPS}
              </div>
            </div>

            <button
              type="button"
              onClick={openCreateModal}
              disabled={!canCreateMore}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 font-black text-sm shadow-lg transition-all cursor-pointer active:scale-95"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{isBn ? 'নতুন দোকান যোগ করুন' : 'Create New Shop'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Super Admin Global VAT QR Netlify Link Card */}
      <form
        onSubmit={handleSaveGlobalVerifySubmit}
        className="bg-white rounded-3xl border border-emerald-200 p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-black text-slate-900">
                {isBn
                  ? 'গ্লোবাল ভ্যাট QR নেটলিফাই ভেরিফিকেশন লিংক (সব দোকানের জন্য)'
                  : 'Global VAT QR Netlify Verification URL (All Shops)'}
              </h2>
              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {isBn ? 'শুধুমাত্র সুপার অ্যাডমিন' : 'Super Admin Only'}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {isBn
                ? 'এখানে একবার আপনার লাইভ Netlify ওয়েবসাইট লিংক সেভ করলে সব দোকানের VAT চালু থাকা ইনভয়েস QR স্ক্যান করলে ওই দোকানের নিজস্ব নাম ও লোগোসহ সম্পূর্ণ VAT ও ইনভয়েস ডিটেইলস দেখাবে (কাস্টমারের তথ্য হাইড থাকবে)।'
                : 'Set your live Netlify app URL once here. Every shop with VAT enabled will automatically use this link on invoice QR codes, displaying that shop’s own Name, Logo, VAT & Invoice breakdown when scanned (with customer details hidden).'}
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 lg:w-[460px]">
          <div className="relative flex-1">
            <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              value={globalVerifyInput}
              onChange={(e) => setGlobalVerifyInput(e.target.value)}
              placeholder="https://your-shop.netlify.app"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-300 text-xs font-mono text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none bg-slate-50 focus:bg-white"
            />
          </div>
          <button
            type="submit"
            disabled={isSavingGlobalVerify}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-black shadow-sm cursor-pointer shrink-0 transition-all active:scale-95"
          >
            {globalVerifySaved ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>{isBn ? 'সেভ হয়েছে!' : 'Saved!'}</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>{isSavingGlobalVerify ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...') : (isBn ? 'লিংক সেভ করুন' : 'Save Global Link')}</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Shops Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {shops.map((shop) => {
          const shopUsers = users.filter((u) => u.shopId === shop.id);
          const shopAdmin = shopUsers.find((u) => u.roleType === 'shop_admin');
          const staffCount = shopUsers.filter((u) => u.roleType === 'shop_staff').length;
          const isCurrentlyActive = false && activeShopId === shop.id;
          const isExpired = isShopLicenseExpired(shop);
          const remainingDays = getShopRemainingDays(shop);
          const isExpiringSoon = !isExpired && remainingDays !== null && remainingDays <= 7;
          const expiryDateText = shop.licenseExpiresAt
            ? new Date(shop.licenseExpiresAt).toLocaleDateString()
            : null;
          const quickDayValue =
            slotDayInputs[shop.id] !== undefined
              ? slotDayInputs[shop.id]
              : remainingDays !== null && remainingDays > 0
              ? String(remainingDays)
              : shop.licenseDays
              ? String(shop.licenseDays)
              : '';
          const parsedQuickDays = Math.round(Number(quickDayValue));
          const isUpdatingThisLicense = savingLicenseShopId === shop.id;

          return (
            <div
              key={shop.id}
              className={`bg-white rounded-3xl border p-5 shadow-sm flex flex-col justify-between transition-all ${
                isExpired
                  ? 'border-rose-300 ring-1 ring-rose-200'
                  : isCurrentlyActive
                  ? 'border-blue-500 ring-2 ring-blue-500/20 shadow-md'
                  : 'border-slate-200 hover:border-blue-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 ${
                        shop.isDefaultRootShop
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'bg-indigo-100 text-indigo-700'
                      }`}
                    >
                      S{shop.slotNumber}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-black text-slate-900 text-base truncate">{shop.shopName}</h3>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        {shop.isDefaultRootShop && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                            {isBn ? 'মূল লাইভ দোকান' : 'Primary Live DB'}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            shop.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {shop.status === 'active'
                            ? isBn
                              ? 'সক্রিয়'
                              : 'Active'
                            : isBn
                            ? 'স্থগিত'
                            : 'Suspended'}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                            isExpired
                              ? 'bg-rose-100 text-rose-800 border-rose-300'
                              : isExpiringSoon
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : remainingDays !== null
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {isExpired
                            ? isBn
                              ? 'লাইসেন্স শেষ'
                              : 'Licence Expired'
                            : remainingDays !== null
                            ? isBn
                              ? `${remainingDays} দিন বাকি`
                              : `${remainingDays}d Left`
                            : isBn
                            ? 'সীমাহীন (Unlimited)'
                            : 'Unlimited'}
                        </span>
                        {(() => {
                          const cLabels = getShopCountryLabels(shop);
                          return (
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                cLabels.isBD
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : 'bg-red-50 text-red-800 border-red-200'
                              }`}
                            >
                              {cLabels.flag} {cLabels.isBD ? (isBn ? 'বাংলাদেশ' : 'BD') : (isBn ? 'বাহরাইন' : 'BH')} • {shop.currency || cLabels.defaultCurrency}
                            </span>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  {isCurrentlyActive && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-600 text-white text-[10px] font-black shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      {isBn ? 'ওপেন' : 'Viewing'}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 text-xs text-slate-600 bg-slate-50 rounded-2xl p-3 border border-slate-100 mb-3">
                  <div className="flex items-center gap-2 truncate">
                    <Mail className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="font-bold text-slate-800 truncate">
                      {shop.ownerEmail || 'Not assigned'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>
                      {shopAdmin ? (
                        <span className="text-emerald-700 font-bold">
                          {isBn ? 'অ্যাডমিন পাসওয়ার্ড সেট আছে' : 'Shop Admin Login Ready'}
                        </span>
                      ) : (
                        <span className="text-amber-700 font-bold">
                          {isBn
                            ? 'এডিট করে ইমেইল পাসওয়ার্ড সেট করুন'
                            : 'Click Edit to set Email Login Password'}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                      <span>
                        {isBn ? 'স্টাফ লিমিট:' : 'Staff Quota:'}{' '}
                        <strong className="text-slate-900">
                          {staffCount} /{' '}
                          {typeof shop.maxStaffLimit === 'number'
                            ? `${shop.maxStaffLimit}`
                            : isBn
                            ? '∞ সীমাহীন'
                            : '∞ Unlimited'}
                        </strong>
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="flex items-center gap-1.5 font-semibold">
                      {shop.syncMode === 'economy' ? (
                        <Zap className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      ) : (
                        <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span>
                        {shop.syncMode === 'economy'
                          ? isBn
                            ? 'সিঙ্ক: ইকোনমি (কম Read)'
                            : 'Sync: Economy (Low Read)'
                          : isBn
                          ? 'সিঙ্ক: লাইভ অটো সিঙ্ক'
                          : 'Sync: Live Auto-Sync'}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={isUpdatingThisLicense}
                      onClick={() => handleQuickToggleSyncMode(shop)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-black border cursor-pointer transition-colors ${
                        shop.syncMode === 'economy'
                          ? 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-300'
                          : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                      }`}
                      title={
                        isBn
                          ? 'শুধুমাত্র Super Admin সিঙ্ক মোড পরিবর্তন করতে পারবেন'
                          : 'Super Admin Lock: Click to switch between Live Auto-Sync & Economy (Low Read)'
                      }
                    >
                      {shop.syncMode === 'economy'
                        ? isBn
                          ? 'Live করুন'
                          : 'Switch Live'
                        : isBn
                        ? 'Economy করুন'
                        : 'Switch Economy'}
                    </button>
                  </div>
                  {shop.crNumber && (
                    <div className="flex items-center gap-2 truncate">
                      <ShieldCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span className="truncate font-mono">
                        {getShopCountryLabels(shop).regShort}: <strong>{shop.crNumber}</strong>
                      </span>
                    </div>
                  )}
                  {shop.phone && (
                    <div className="flex items-center gap-2 truncate">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{shop.phone}</span>
                    </div>
                  )}
                  {shop.address && (
                    <div className="flex items-center gap-2 truncate">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{shop.address}</span>
                    </div>
                  )}
                </div>

                {/* Per-Slot License Validity & Quick Day Controls */}
                <div
                  className={`rounded-2xl p-3 border mb-4 space-y-2 ${
                    isExpired
                      ? 'bg-rose-50/80 border-rose-200'
                      : isExpiringSoon
                      ? 'bg-amber-50/70 border-amber-200'
                      : 'bg-indigo-50/60 border-indigo-200/80'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-black text-slate-800 flex items-center gap-1.5">
                      <CalendarClock
                        className={`w-3.5 h-3.5 ${
                          isExpired ? 'text-rose-600' : 'text-indigo-600'
                        }`}
                      />
                      <span>{isBn ? 'লাইসেন্স মেয়াদ (Days)' : 'License Days'}</span>
                    </span>
                    <span
                      className={`font-bold ${
                        isExpired
                          ? 'text-rose-700'
                          : isExpiringSoon
                          ? 'text-amber-800'
                          : 'text-slate-600'
                      }`}
                    >
                      {expiryDateText
                        ? isExpired
                          ? isBn
                            ? `মেয়াদ শেষ: ${expiryDateText}`
                            : `Expired: ${expiryDateText}`
                          : isBn
                          ? `শেষ: ${expiryDateText}`
                          : `Exp: ${expiryDateText}`
                        : isBn
                        ? 'সীমাহীন মেয়াদ'
                        : 'No Expiry'}
                    </span>
                  </div>

                  {/* Quick Day Preset Chips */}
                  <div className="flex items-center gap-1 flex-wrap">
                    {[
                      { label: '7d', days: 7 },
                      { label: '1M (30d)', days: 30 },
                      { label: '6M', days: 180 },
                      { label: '1Y (365d)', days: 365 },
                      { label: '2Y (730d)', days: 730 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        disabled={isUpdatingThisLicense}
                        onClick={() => handleQuickApplyLicenseDays(shop, preset.days, 'from_now')}
                        className="px-2 py-1 rounded-lg bg-white hover:bg-indigo-600 hover:text-white border border-indigo-200 text-indigo-800 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                        title={
                          isBn
                            ? `আজ থেকে ${preset.days} দিন সেট করুন`
                            : `Set ${preset.days} days from today`
                        }
                      >
                        {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={isUpdatingThisLicense}
                      onClick={() => handleQuickApplyLicenseDays(shop, null)}
                      className="px-2 py-1 rounded-lg bg-white hover:bg-slate-800 hover:text-white border border-slate-300 text-slate-700 text-[10px] font-bold transition-colors cursor-pointer disabled:opacity-50"
                      title={isBn ? 'সীমাহীন (Unlimited) করুন' : 'Set Unlimited (No Expiry)'}
                    >
                      {isBn ? '∞ সীমাহীন' : '∞ Unlim'}
                    </button>
                  </div>

                  {/* Custom Days Input + Set / Extend Buttons */}
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={36500}
                      value={quickDayValue}
                      onChange={(e) =>
                        setSlotDayInputs((prev) => ({ ...prev, [shop.id]: e.target.value }))
                      }
                      placeholder={isBn ? 'দিন লিখুন (যেমন 365)' : 'Days e.g. 365'}
                      className="w-full min-w-0 px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      disabled={isUpdatingThisLicense || !Number.isFinite(parsedQuickDays) || parsedQuickDays <= 0}
                      onClick={() => handleQuickApplyLicenseDays(shop, parsedQuickDays, 'from_now')}
                      className="px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-300 text-white text-[11px] font-black shrink-0 cursor-pointer"
                      title={isBn ? 'আজ থেকে এই দিনগুলো সেট করুন' : 'Set these days starting today'}
                    >
                      {isExpired ? (isBn ? 'রিনিউ' : 'Renew') : isBn ? 'সেট' : 'Set'}
                    </button>
                    {!isExpired && shop.licenseExpiresAt && (
                      <button
                        type="button"
                        disabled={isUpdatingThisLicense || !Number.isFinite(parsedQuickDays) || parsedQuickDays <= 0}
                        onClick={() =>
                          handleQuickApplyLicenseDays(shop, parsedQuickDays, 'extend_remaining')
                        }
                        className="px-2 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-300 text-white text-[11px] font-black shrink-0 cursor-pointer"
                        title={
                          isBn
                            ? 'বাকি দিনের সাথে আরও যোগ করুন'
                            : 'Add these days onto existing expiry'
                        }
                      >
                        +Add
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => onSwitchShop(shop.id)}
                  className="w-full py-2.5 px-3 rounded-xl font-black text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-blue-600 hover:bg-blue-500 text-white shadow-sm"
                >
                  <ArrowRightCircle className="w-4 h-4" />
                  <span>
                    {isBn
                      ? `S${shop.slotNumber}: এই দোকানে প্রবেশ করুন`
                      : `Enter Shop S${shop.slotNumber} Workspace`}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => openEditModal(shop)}
                    className="flex-1 py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{isBn ? 'এডিট' : 'Edit'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openResetPasswordModal(shop)}
                    className="flex-1 py-2 px-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                    title={isBn ? 'ভুলে যাওয়া অ্যাডমিন পাসওয়ার্ড রিসেট করুন' : 'Reset Forgotten Shop Admin Password'}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{isBn ? 'পাসওয়ার্ড রিসেট' : 'Reset Pass'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleSuspend(shop)}
                    className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer ${
                      shop.status === 'active'
                        ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                    title={shop.status === 'active' ? 'Suspend Shop' : 'Activate Shop'}
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>{shop.status === 'active' ? (isBn ? 'বন্ধ' : 'Suspend') : (isBn ? 'চালু' : 'Activate')}</span>
                  </button>

                  {!shop.isDefaultRootShop && shop.id !== DEFAULT_MAIN_SHOP_ID && (
                    <button
                      type="button"
                      onClick={() => handleDeleteShopClick(shop)}
                      className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 cursor-pointer"
                      title={isBn ? 'দোকান রিমুভ' : 'Remove Shop'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {onPromoteToPrimary && !shop.isDefaultRootShop && shop.id !== DEFAULT_MAIN_SHOP_ID && (
                  <button
                    type="button"
                    disabled={promotingShopId === shop.id}
                    onClick={() => handlePromoteToPrimaryClick(shop)}
                    className="w-full py-2 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-amber-900 border border-amber-300 text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    title={
                      isBn
                        ? `S${shop.slotNumber}-কে স্থায়ীভাবে S1 (Primary Locked) বানান`
                        : `Move S${shop.slotNumber} to S1 and lock as Primary Shop`
                    }
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-600" />
                    <span>
                      {promotingShopId === shop.id
                        ? isBn
                          ? 'S1-এ স্থানান্তর হচ্ছে...'
                          : 'Moving to Primary S1...'
                        : isBn
                        ? `S${shop.slotNumber}-কে S1 প্রাইমারি করুন`
                        : `Make S${shop.slotNumber} Primary (S1)`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Empty Slot Cards up to MAX_SHOPS */}
        {Array.from({ length: Math.max(0, MAX_SHOPS - shops.length) }).map((_, idx) => (
          <button
            key={`empty-slot-${idx}`}
            type="button"
            onClick={openCreateModal}
            className="rounded-3xl border-2 border-dashed border-slate-300 hover:border-blue-400 bg-slate-50/70 hover:bg-blue-50/40 p-6 flex flex-col items-center justify-center text-center min-h-[240px] transition-all cursor-pointer group"
          >
            <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 group-hover:border-blue-300 flex items-center justify-center text-slate-400 group-hover:text-blue-600 mb-3 shadow-xs">
              <PlusCircle className="w-6 h-6" />
            </div>
            <div className="font-black text-slate-700 text-sm">
              {isBn ? `খালি দোকান স্লট #${shops.length + idx + 1}` : `Available Shop Slot #${shops.length + idx + 1}`}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {isBn
                ? 'ক্লিক করে নতুন আলাদা দোকান ও অ্যাডমিন তৈরি করুন'
                : 'Click to create an isolated shop & Shop Admin account'}
            </div>
          </button>
        ))}
      </div>

      {/* Create / Edit Shop Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden my-auto animate-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Store className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="font-black text-base">
                    {editingShop
                      ? isBn
                        ? `দোকান এডিট করুন (S${editingShop.slotNumber})`
                        : `Edit Shop (Slot ${editingShop.slotNumber})`
                      : isBn
                      ? `নতুন দোকান তৈরি করুন (স্লট ${nextAvailableSlot})`
                      : `Create New Shop (Slot ${nextAvailableSlot} of ${MAX_SHOPS})`}
                  </h3>
                  <p className="text-[11px] text-blue-200">
                    {isBn
                      ? 'এই ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করলে সে শুধুমাত্র এই দোকানের Admin হবে'
                      : 'Assigned email automatically receives Shop Admin role strictly for this shop'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Shop Country / Region Selector (Bahrain vs Bangladesh) */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800">
                    {isBn ? 'দোকানের দেশ নির্বাচন করুন *' : 'Shop Country & Legal Format *'}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                    {country === 'BD'
                      ? isBn
                        ? 'অটো BDT ও বাংলাদেশ নিয়ম'
                        : 'Auto BDT & Bangladesh Rules'
                      : isBn
                      ? 'অটো BHD ও বাহরাইন নিয়ম'
                      : 'Auto BHD & Bahrain Rules'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSelectShopCountry('BH')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      country === 'BH'
                        ? 'bg-red-50 border-red-500 ring-2 ring-red-500/20 text-slate-900 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <span className="text-base">🇧🇭</span>
                        <span>{isBn ? 'বাহরাইন (Bahrain)' : 'Bahrain'}</span>
                      </span>
                      {country === 'BH' && <CheckCircle2 className="w-4 h-4 text-red-600 shrink-0" />}
                    </div>
                    <p className="text-[10.5px] text-slate-500 mt-1">
                      CR No • VAT TRN • BHD
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSelectShopCountry('BD')}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      country === 'BD'
                        ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-500/20 text-slate-900 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black flex items-center gap-1.5">
                        <span className="text-base">🇧🇩</span>
                        <span>{isBn ? 'বাংলাদেশ (Bangladesh)' : 'Bangladesh'}</span>
                      </span>
                      {country === 'BD' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                    </div>
                    <p className="text-[10.5px] text-slate-500 mt-1">
                      Trade License • BIN / e-TIN • BDT
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'দোকানের নাম *' : 'Shop Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={shopName}
                    onChange={(e) => setShopName(e.target.value)}
                    placeholder={country === 'BD' ? 'e.g. Dhaka Gadget House' : 'e.g. Al-Noor Mobile Zone'}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'মালিকের / অ্যাডমিনের নাম' : 'Shop Owner / Admin Name'}
                  </label>
                  <input
                    type="text"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Owner full name"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'কারেন্সি (চাইলে পরিবর্তনযোগ্য)' : 'Currency (Editable Anytime)'}
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white font-bold"
                  >
                    <option value="BHD">BHD (Bahraini Dinar)</option>
                    <option value="BDT">BDT (Bangladeshi Taka)</option>
                    <option value="SAR">SAR (Saudi Riyal)</option>
                    <option value="AED">AED (UAE Dirham)</option>
                    <option value="QAR">QAR (Qatari Riyal)</option>
                    <option value="OMR">OMR (Omani Rial)</option>
                    <option value="KWD">KWD (Kuwaiti Dinar)</option>
                    <option value="USD">USD (US Dollar)</option>
                  </select>
                </div>

                <div className="sm:col-span-2 p-3.5 rounded-2xl bg-blue-50/80 border border-blue-200 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-black text-blue-900">
                    <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                    <span>
                      {isBn
                        ? 'দোকান অ্যাডমিন লগইন ক্রেডেনশিয়াল (Shop Admin Role)'
                        : 'Shop Admin Login Credentials (Auto-Assigned Admin Role)'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? 'দোকান মালিকের ইমেইল *' : 'Shop Admin Email *'}
                    </label>
                    <input
                      type="email"
                      required
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      placeholder="shopowner@gmail.com"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-blue-200 bg-white text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {editingShop
                        ? isBn
                          ? 'অ্যাডমিন পাসওয়ার্ড (পরিবর্তন করতে চাইলে দিন)'
                          : 'Admin Password (leave blank to keep existing)'
                        : isBn
                        ? 'অ্যাডমিন পাসওয়ার্ড * (কমপক্ষে ৬ অক্ষর)'
                        : 'Admin Password * (min 6 chars)'}
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder={editingShop ? 'Leave blank to keep unchanged' : 'Set login password...'}
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-blue-200 bg-white text-sm font-mono focus:ring-2 focus:ring-blue-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ফোন নম্বর' : 'Phone Number'}
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={countryLabels.phonePlaceholder}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? countryLabels.regLabelBn : countryLabels.regLabelEn}
                  </label>
                  <input
                    type="text"
                    value={crNumber}
                    onChange={(e) => setCrNumber(e.target.value)}
                    placeholder={countryLabels.regPlaceholder}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn
                      ? country === 'BD'
                        ? 'ভ্যাট BIN / মূসক নম্বর (ঐচ্ছিক)'
                        : 'ভ্যাট TRN নম্বর (১৫ ডিজিট, ঐচ্ছিক)'
                      : country === 'BD'
                      ? 'VAT BIN / Mushak No. (Optional)'
                      : 'VAT TRN (15 Digits, Optional)'}
                  </label>
                  <input
                    type="text"
                    maxLength={countryLabels.taxDigitsCount}
                    value={vatAccountNumber}
                    onChange={(e) => setVatAccountNumber(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder={countryLabels.taxPlaceholder}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                  />
                </div>

                {country === 'BD' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? countryLabels.tinLabelBn : countryLabels.tinLabelEn}
                    </label>
                    <input
                      type="text"
                      maxLength={16}
                      value={tinNumber}
                      onChange={(e) => setTinNumber(e.target.value)}
                      placeholder={countryLabels.tinPlaceholder}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-mono"
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'দোকানের ঠিকানা' : 'Shop Address'}
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={country === 'BD' ? 'e.g. Mirpur-10, Dhaka, Bangladesh' : 'e.g. Sitra, Kingdom of Bahrain'}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                {/* License Duration Selector inside Create / Edit Modal */}
                <div className="sm:col-span-2 p-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-indigo-950">
                      <CalendarClock className="w-4 h-4 text-indigo-600" />
                      <span>
                        {isBn ? 'দোকান চালানোর মেয়াদ (License Days)' : 'Shop License Validity (Days)'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setModalLicenseMode((prev) => (prev === 'unlimited' ? 'days' : 'unlimited'))
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        modalLicenseMode === 'unlimited'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {modalLicenseMode === 'unlimited'
                        ? isBn
                          ? '∞ সীমাহীন (Unlimited) চালু'
                          : '∞ Unlimited Active'
                        : isBn
                        ? '∞ Unlimited করুন'
                        : 'Set Unlimited'}
                    </button>
                  </div>

                  {modalLicenseMode === 'days' ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[
                          { label: isBn ? '৭ দিন' : '7 Days', days: 7 },
                          { label: isBn ? '১ মাস (30d)' : '1 Month (30d)', days: 30 },
                          { label: isBn ? '৬ মাস (180d)' : '6 Months (180d)', days: 180 },
                          { label: isBn ? '১ বছর (365d)' : '1 Year (365d)', days: 365 },
                          { label: isBn ? '২ বছর (730d)' : '2 Years (730d)', days: 730 },
                        ].map((preset) => (
                          <button
                            key={preset.days}
                            type="button"
                            onClick={() => setModalLicenseDays(String(preset.days))}
                            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer transition-colors ${
                              Number(modalLicenseDays) === preset.days
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-white text-indigo-900 border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            {isBn ? 'কাস্টম দিন লিখুন (Days) *' : 'Custom Days *'}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={36500}
                            value={modalLicenseDays}
                            onChange={(e) => setModalLicenseDays(e.target.value)}
                            placeholder="365"
                            className="w-full px-3 py-2 rounded-xl border border-indigo-200 bg-white text-sm font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                          />
                        </div>
                        {editingShop?.licenseExpiresAt && (
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {isBn ? 'রিনিউ পদ্ধতি' : 'Apply Mode'}
                            </label>
                            <select
                              value={modalLicenseApplyMode}
                              onChange={(e) =>
                                setModalLicenseApplyMode(
                                  e.target.value as 'from_now' | 'extend_remaining'
                                )
                              }
                              className="w-full px-3 py-2 rounded-xl border border-indigo-200 bg-white text-xs font-bold focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                            >
                              <option value="from_now">
                                {isBn ? 'আজ থেকে নতুন করে গণনা' : 'Set from Today'}
                              </option>
                              <option value="extend_remaining">
                                {isBn ? 'বাকি দিনের সাথে যোগ করুন' : 'Extend Remaining Days'}
                              </option>
                            </select>
                          </div>
                        )}
                      </div>

                      {Number(modalLicenseDays) > 0 && (
                        <div className="text-[11px] text-indigo-800 font-semibold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span>
                            {(() => {
                              const preview = computeLicenseDates({
                                days: Number(modalLicenseDays),
                                mode: editingShop ? modalLicenseApplyMode : 'from_now',
                                currentExpiresAt: editingShop?.licenseExpiresAt,
                              });
                              const expDate = preview.licenseExpiresAt
                                ? new Date(preview.licenseExpiresAt).toLocaleDateString()
                                : '';
                              return isBn
                                ? `নতুন মেয়াদ শেষ হবে: ${expDate} (${preview.licenseDays} দিন)। মেয়াদ শেষে "Licence Expired" দেখাবে, কিন্তু কোনো ডেটা ডিলিট হবে না।`
                                : `Expires on: ${expDate} (${preview.licenseDays} days). When expired, admins see "Licence Expired" with zero data loss.`;
                            })()}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 font-medium">
                      {isBn
                        ? 'সীমাহীন (Unlimited) চালু আছে — কোনো দিন শেষ হবে না।'
                        : 'Unlimited license selected — this shop will never auto-expire.'}
                    </p>
                  )}
                </div>

                {/* Super-Admin Cloud Sync Mode Selector (Locked for Shop Admin) */}
                <div className="sm:col-span-2 p-3.5 rounded-2xl bg-sky-50/80 border border-sky-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-sky-950">
                      <Wifi className="w-4 h-4 text-sky-600" />
                      <span>
                        {isBn ? 'ক্লাউড সিঙ্ক মোড (সুপার অ্যাডমিন লকড)' : 'Cloud Sync Mode (Super Admin Controlled)'}
                      </span>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white">
                      {isBn ? 'অ্যাডমিন বদলাতে পারবে না' : 'Admin Locked'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setModalSyncMode('live')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        modalSyncMode === 'live'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-emerald-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-black">
                        <Wifi className="w-3.5 h-3.5" />
                        <span>{isBn ? 'লাইভ অটো সিঙ্ক (Live Auto-Sync)' : 'Live Auto-Sync'}</span>
                      </div>
                      <p className={`text-[10.5px] mt-0.5 ${modalSyncMode === 'live' ? 'text-emerald-50' : 'text-slate-500'}`}>
                        {isBn ? 'PC ও মোবাইলে সাথে সাথে লাইভ আপডেট হবে।' : 'Instant 2-way cloud sync across devices.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setModalSyncMode('economy')}
                      className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        modalSyncMode === 'economy'
                          ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-sky-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-black">
                        <Zap className="w-3.5 h-3.5" />
                        <span>{isBn ? 'ইকোনমি (কম Read / Low Read)' : 'Economy (Low Read)'}</span>
                      </div>
                      <p className={`text-[10.5px] mt-0.5 ${modalSyncMode === 'economy' ? 'text-sky-50' : 'text-slate-500'}`}>
                        {isBn ? 'IndexedDB থেকে চলবে (Read খরচ অনেক কম)।' : 'Runs off IndexedDB; saves Firebase cloud reads.'}
                      </p>
                    </button>
                  </div>
                </div>

                {/* Super-Admin Max Staff Permission Limit */}
                <div className="sm:col-span-2 p-3.5 rounded-2xl bg-purple-50/70 border border-purple-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-black text-purple-950">
                      <Users className="w-4 h-4 text-purple-600" />
                      <span>
                        {isBn ? 'স্টাফ যোগ করার পারমিশন লিমিট' : 'Max Staff Permission Limit'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setModalStaffLimitMode((prev) => (prev === 'unlimited' ? 'limited' : 'unlimited'))
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        modalStaffLimitMode === 'unlimited'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {modalStaffLimitMode === 'unlimited'
                        ? isBn
                          ? '∞ সীমাহীন চালু'
                          : '∞ Unlimited Active'
                        : isBn
                        ? '∞ সীমাহীন করুন'
                        : 'Set Unlimited'}
                    </button>
                  </div>

                  {modalStaffLimitMode === 'limited' ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {[0, 1, 2, 3, 5, 10].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() => setModalMaxStaffLimit(String(cnt))}
                            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer transition-colors ${
                              Number(modalMaxStaffLimit) === cnt
                                ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                                : 'bg-white text-purple-900 border-purple-200 hover:bg-purple-100'
                            }`}
                          >
                            {cnt === 0
                              ? isBn
                                ? '০ (স্টাফ বন্ধ)'
                                : '0 (No Staff)'
                              : isBn
                              ? `${cnt} জন স্টাফ`
                              : `${cnt} Staff`}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="w-44">
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            {isBn ? 'সর্বোচ্চ স্টাফ সংখ্যা *' : 'Allowed Staff Count *'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={500}
                            value={modalMaxStaffLimit}
                            onChange={(e) => setModalMaxStaffLimit(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-purple-200 bg-white text-sm font-bold focus:ring-2 focus:ring-purple-500 focus:outline-none"
                          />
                        </div>
                        <p className="text-[11px] text-purple-900/80 font-medium pt-4">
                          {isBn
                            ? `এই দোকানের Admin সর্বোচ্চ ${Number(modalMaxStaffLimit) || 0} জন স্টাফ যোগ করতে পারবে।`
                            : `Shop Admin can create up to ${Number(modalMaxStaffLimit) || 0} staff account(s).`}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 font-medium">
                      {isBn
                        ? 'Shop Admin চাইলে যত খুশি স্টাফ অ্যাকাউন্ট যোগ করতে পারবে।'
                        : 'Shop Admin can add unlimited staff accounts.'}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black shadow-md cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? isBn
                        ? 'সংরক্ষণ হচ্ছে...'
                        : 'Saving...'
                      : editingShop
                      ? isBn
                        ? 'আপডেট করুন'
                        : 'Save Changes'
                      : isBn
                      ? 'দোকান তৈরি করুন'
                      : 'Create Isolated Shop'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Super-Admin-Only Forgotten Admin Password Reset Modal */}
      {resetTargetShop && (
        <div className="fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-indigo-200 overflow-hidden my-auto animate-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="font-black text-base">
                    {isBn ? 'অ্যাডমিন পাসওয়ার্ড রিসেট (Super Admin)' : 'Reset Shop Admin Password'}
                  </h3>
                  <p className="text-[11px] text-indigo-200">
                    S{resetTargetShop.slotNumber} — {resetTargetShop.shopName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResetTargetShop(null)}
                className="p-1.5 rounded-xl hover:bg-white/10 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleResetAdminPasswordSubmit} className="p-6 space-y-4">
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-semibold leading-relaxed">
                {isBn
                  ? 'শুধুমাত্র Super Admin এই রিসেট করতে পারেন। নতুন পাসওয়ার্ড সেভ করার পর দোকান অ্যাডমিন নতুন পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।'
                  : 'Super Admin Exclusive Control: Set a new login password for this shop’s Admin if they forgot their credentials.'}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'দোকান অ্যাডমিন ইমেইল *' : 'Shop Admin Email *'}
                </label>
                <input
                  type="email"
                  required
                  value={resetAdminEmail}
                  onChange={(e) => setResetAdminEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none font-semibold"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    {isBn ? 'নতুন পাসওয়ার্ড *' : 'New Admin Password *'}
                  </label>
                  <button
                    type="button"
                    onClick={handleGenerateRandomPassword}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{isBn ? 'অটো তৈরি' : 'Generate'}</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder={isBn ? 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড' : 'Minimum 6 characters'}
                    className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword(!showResetPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'নতুন পাসওয়ার্ড পুনরায় দিন *' : 'Confirm New Password *'}
                </label>
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={resetConfirmPassword}
                  onChange={(e) => setResetConfirmPassword(e.target.value)}
                  placeholder={isBn ? 'আবার লিখুন...' : 'Re-enter new password'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setResetTargetShop(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isResettingPwd}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-md cursor-pointer disabled:opacity-50"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>
                    {isResettingPwd
                      ? isBn
                        ? 'রিসেট হচ্ছে...'
                        : 'Resetting...'
                      : isBn
                      ? 'পাসওয়ার্ড রিসেট সেভ করুন'
                      : 'Reset Admin Password'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
