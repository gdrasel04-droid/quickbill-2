import React, { useState, useMemo } from 'react';
import {
  Users,
  UserPlus,
  Shield,
  KeyRound,
  Edit3,
  Trash2,
  CheckCircle2,
  XCircle,
  Eye,
  EyeOff,
  Save,
  X,
  Lock,
} from 'lucide-react';
import {
  AppTab,
  AppUserAccount,
  AuthSession,
  ShopTenant,
  StaffActionPermissions,
  StaffRolePreset,
} from '../types';
import { Language } from '../utils/i18n';
import {
  ALL_SHOP_TABS,
  FULL_ACTION_PERMISSIONS,
  RESTRICTED_ACTION_PERMISSIONS,
  ROLE_PRESET_DEFINITIONS,
  SUPER_ADMIN_EMAIL,
  findUserIdentifierConflict,
  hashPassword,
} from '../utils/rbac';
import { rsAlert, rsConfirm } from './RSDialog';

interface StaffRolesManagementViewProps {
  session: AuthSession;
  activeShop: ShopTenant;
  shops?: ShopTenant[];
  users: AppUserAccount[]; // Caller may pass all users; we strictly filter by activeShop.id
  language?: Language;
  onSaveUser: (user: AppUserAccount, plainPassword?: string) => Promise<void> | void;
  onDeleteUser: (userId: string) => Promise<void> | void;
}

export const StaffRolesManagementView: React.FC<StaffRolesManagementViewProps> = ({
  session,
  activeShop,
  shops = [],
  users,
  language = 'en',
  onSaveUser,
  onDeleteUser,
}) => {
  const isBn = language === 'bn';

  // Strictly scope users visible to THIS shop only
  const shopUsers = useMemo(
    () => users.filter((u) => u.shopId === activeShop.id),
    [users, activeShop.id]
  );

  const staffUsers = useMemo(
    () => shopUsers.filter((u) => u.roleType === 'shop_staff'),
    [shopUsers]
  );

  const adminUsers = useMemo(
    () => shopUsers.filter((u) => u.roleType === 'shop_admin'),
    [shopUsers]
  );

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUserAccount | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rolePreset, setRolePreset] = useState<StaffRolePreset>('cashier');
  const [roleTitle, setRoleTitle] = useState('Cashier / POS Operator');
  const [allowedTabs, setAllowedTabs] = useState<AppTab[]>(ROLE_PRESET_DEFINITIONS.cashier.allowedTabs);
  const [permissions, setPermissions] = useState<StaffActionPermissions>(
    ROLE_PRESET_DEFINITIONS.cashier.permissions
  );
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [isSaving, setIsSaving] = useState(false);

  const canManage = session.roleType === 'super_admin' || session.roleType === 'shop_admin';
  const isSuperAdmin = session.roleType === 'super_admin';
  const staffLimit =
    typeof activeShop.maxStaffLimit === 'number' &&
    Number.isFinite(activeShop.maxStaffLimit) &&
    activeShop.maxStaffLimit >= 0
      ? activeShop.maxStaffLimit
      : null;
  const isStaffLimitReached = staffLimit !== null && staffUsers.length >= staffLimit;
  const canAddNewStaff = isSuperAdmin || !isStaffLimitReached;

  const applyPreset = (preset: StaffRolePreset) => {
    setRolePreset(preset);
    const def = ROLE_PRESET_DEFINITIONS[preset];
    if (def) {
      setRoleTitle(isBn ? def.labelBn : def.labelEn);
      setAllowedTabs([...def.allowedTabs]);
      setPermissions({ ...def.permissions });
    }
  };

  const openAddModal = () => {
    if (!canAddNewStaff) {
      void rsAlert(
        isBn
          ? `আপনার দোকানে সর্বোচ্চ ${staffLimit} জন স্টাফ যোগ করার অনুমতি আছে (বর্তমানে ${staffUsers.length}/${staffLimit} জন)। আরও স্টাফ যোগ করতে Super Admin-এর সাথে যোগাযোগ করুন।`
          : `Staff limit reached! Super Admin allowed maximum ${staffLimit} staff account(s) for this shop (${staffUsers.length}/${staffLimit} used).`,
        isBn ? 'স্টাফ লিমিট পূর্ণ' : 'Staff Limit Reached'
      );
      return;
    }
    setEditingUser(null);
    setName('');
    setEmail('');
    setUsername('');
    setPhone('');
    setPassword('');
    setShowPassword(false);
    applyPreset('cashier');
    setStatus('active');
    setIsModalOpen(true);
  };

  const openEditModal = (user: AppUserAccount) => {
    setEditingUser(user);
    setName(user.name || '');
    setEmail(user.email || '');
    setUsername(user.username || '');
    setPhone(user.phone || '');
    setPassword('');
    setShowPassword(false);
    setRolePreset(user.rolePreset || 'custom');
    setRoleTitle(user.roleTitle || '');
    setAllowedTabs(
      Array.isArray(user.allowedTabs) && user.allowedTabs.length > 0
        ? [...user.allowedTabs]
        : ['home']
    );
    setPermissions(user.permissions ? { ...user.permissions } : { ...RESTRICTED_ACTION_PERMISSIONS });
    setStatus(user.status || 'active');
    setIsModalOpen(true);
  };

  const toggleTab = (tabId: AppTab) => {
    setAllowedTabs((prev) =>
      prev.includes(tabId) ? prev.filter((t) => t !== tabId) : [...prev, tabId]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();
    const cleanPwd = password.trim();

    if (!cleanName) {
      await rsAlert(isBn ? 'স্টাফের নাম লিখুন।' : 'Please enter Staff Name.');
      return;
    }
    if (!cleanEmail) {
      await rsAlert(isBn ? 'লগইন ইমেইল বা আইডি লিখুন।' : 'Please enter Staff Login Email.');
      return;
    }
    if (cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()) {
      await rsAlert(
        isBn ? 'সুপার অ্যাডমিন ইমেইল ব্যবহার করা যাবে না।' : 'Cannot use Super Admin email.'
      );
      return;
    }

    // Prevent duplicate login identifiers across any shop (including Shop Owner emails) so login always resolves deterministically
    const conflictMsg = findUserIdentifierConflict({
      email: cleanEmail,
      username: cleanUsername,
      users,
      shops,
      excludeUserId: editingUser?.id,
      excludeShopId: editingUser?.roleType === 'shop_admin' ? activeShop.id : undefined,
    });
    if (conflictMsg) {
      await rsAlert(conflictMsg);
      return;
    }

    if (!editingUser && !canAddNewStaff) {
      await rsAlert(
        isBn
          ? `সর্বোচ্চ ${staffLimit} জন স্টাফ লিমিট পূর্ণ হয়ে গেছে! আর নতুন স্টাফ যোগ করা যাবে না।`
          : `Staff limit reached (${staffUsers.length}/${staffLimit}). Cannot create more staff accounts.`,
        isBn ? 'স্টাফ লিমিট পূর্ণ' : 'Staff Limit Reached'
      );
      return;
    }

    if (editingUser?.roleType === 'shop_admin' && session.roleType !== 'super_admin') {
      await rsAlert(
        isBn
          ? 'দোকান অ্যাডমিন পাসওয়ার্ড পরিবর্তন বা রিসেট শুধুমাত্র Super Admin করতে পারবেন।'
          : 'Only the Super Admin can modify or reset a Shop Admin password.'
      );
      return;
    }

    if (!editingUser && cleanPwd.length < 6) {
      await rsAlert(
        isBn
          ? 'নতুন স্টাফের জন্য কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন (Firebase Auth-এর জন্য)।'
          : 'Please set a password (minimum 6 characters for Firebase Auth) for this staff account.'
      );
      return;
    }

    if (editingUser && cleanPwd.length > 0 && cleanPwd.length < 6) {
      await rsAlert(
        isBn
          ? 'নতুন পাসওয়ার্ড দিলে কমপক্ষে ৬ অক্ষরের হতে হবে।'
          : 'New password must be at least 6 characters.'
      );
      return;
    }

    if (allowedTabs.length === 0) {
      await rsAlert(
        isBn ? 'কমপক্ষে ১টি মেনু অপশন (Permission) সিলেক্ট করুন।' : 'Select at least 1 allowed module tab.'
      );
      return;
    }

    setIsSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const isEditingShopAdmin = editingUser?.roleType === 'shop_admin';

      const account: AppUserAccount = {
        id: editingUser ? editingUser.id : `USR-STF-${Date.now().toString(36)}-${Math.floor(100 + Math.random() * 900)}`,
        shopId: activeShop.id, // STRICTLY bound to current shop
        name: cleanName,
        email: cleanEmail,
        ...(cleanUsername ? { username: cleanUsername } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        roleType: isEditingShopAdmin ? 'shop_admin' : 'shop_staff',
        rolePreset: isEditingShopAdmin ? 'manager' : rolePreset,
        roleTitle: isEditingShopAdmin ? 'Shop Admin' : roleTitle.trim() || 'Shop Staff',
        allowedTabs: isEditingShopAdmin ? ALL_SHOP_TABS.map((t) => t.id) : allowedTabs,
        permissions: isEditingShopAdmin ? { ...FULL_ACTION_PERMISSIONS } : permissions,
        passwordHash: cleanPwd
          ? hashPassword(cleanPwd)
          : editingUser?.passwordHash || hashPassword('123456'),
        ...(editingUser?.firebaseUid ? { firebaseUid: editingUser.firebaseUid } : {}),
        status,
        createdBy: editingUser?.createdBy || session.email,
        createdAt: editingUser?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      await onSaveUser(account, cleanPwd || undefined);
      setIsModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (user: AppUserAccount) => {
    if (user.roleType === 'shop_admin') {
      await rsAlert(
        isBn
          ? 'দোকান অ্যাডমিন অ্যাকাউন্ট এখান থেকে ডিলিট করা যাবে না।'
          : 'Shop Admin accounts cannot be deleted from staff list.'
      );
      return;
    }
    const confirmed = await rsConfirm(
      isBn
        ? `আপনি কি "${user.name}" এর স্টাফ অ্যাকাউন্ট ও পাসওয়ার্ড মুছে ফেলতে চান?`
        : `Delete staff account "${user.name}"? They will no longer be able to sign in.`,
      isBn ? 'স্টাফ অ্যাকাউন্ট মুছুন' : 'Delete Staff Account',
      true
    );
    if (!confirmed) return;
    await onDeleteUser(user.id);
  };

  if (!canManage) {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white rounded-3xl border border-rose-200 p-8 text-center shadow-sm">
        <Lock className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h2 className="text-lg font-black text-slate-900">
          {isBn ? 'অ্যাডমিন অনুমতি প্রয়োজন' : 'Shop Admin Access Required'}
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          {isBn
            ? 'স্টাফ এবং রোল ম্যানেজমেন্ট শুধুমাত্র দোকানের Admin পরিচালনা করতে পারবেন।'
            : 'Only this shop’s Admin can create staff accounts and assign role permissions.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 rounded-3xl p-6 text-white shadow-lg border border-blue-800/60">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-black text-amber-300 mb-2">
              <Shield className="w-3.5 h-3.5" />
              <span>{activeShop.shopName} • ISOLATED RBAC</span>
            </div>
            <h1 className="text-2xl font-black tracking-tight">
              {isBn ? 'দোকানের স্টাফ ও রোল পারমিশন' : 'Shop Staff & Role Permissions'}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100/90 mt-1">
              {isBn
                ? 'আপনার দোকানের কর্মচারীদের জন্য আলাদা রোল ও পাসওয়ার্ড সেট করুন। স্টাফ লগইন করলে সে শুধুমাত্র আপনার দেওয়া পারমিশন অনুযায়ী এই দোকানে কাজ করতে পারবে।'
                : 'Create login credentials and custom roles for your shop staff. Staff can only access permitted modules strictly inside this shop.'}
            </p>
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className={`inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl font-black text-sm shadow-lg transition-all shrink-0 ${
              canAddNewStaff
                ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer active:scale-95'
                : 'bg-slate-700 text-slate-300 cursor-not-allowed opacity-80'
            }`}
          >
            {canAddNewStaff ? <UserPlus className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>
              {canAddNewStaff
                ? isBn
                  ? '+ নতুন স্টাফ ও রোল যোগ করুন'
                  : '+ Add Staff & Role'
                : isBn
                ? `লিমিট পূর্ণ (${staffUsers.length}/${staffLimit})`
                : `Limit Reached (${staffUsers.length}/${staffLimit})`}
            </span>
          </button>
        </div>
      </div>

      {/* Shop Admins Section */}
      {adminUsers.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-blue-600" />
              <span>{isBn ? 'দোকান অ্যাডমিন (মালিক)' : 'Shop Owner / Admin'}</span>
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {adminUsers.map((adm) => (
              <div
                key={adm.id}
                className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-black text-slate-900 text-sm truncate">{adm.name}</div>
                  <div className="text-xs text-blue-700 font-semibold truncate">{adm.email}</div>
                  <span className="inline-block mt-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-600 text-white">
                    SHOP ADMIN • FULL ACCESS
                  </span>
                </div>
                {session.roleType === 'super_admin' ? (
                  <button
                    type="button"
                    onClick={() => openEditModal(adm)}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{isBn ? 'পাসওয়ার্ড' : 'Password'}</span>
                  </button>
                ) : (
                  <span className="px-2.5 py-1 rounded-xl bg-white/80 text-slate-500 border border-slate-200 text-[10px] font-bold shrink-0">
                    {isBn ? 'রিসেট: সুপার অ্যাডমিন' : 'Reset: Super Admin Only'}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Staff Accounts List */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-600" />
            <span>
              {isBn
                ? `দোকানের স্টাফ তালিকা (${staffUsers.length}${staffLimit !== null ? ` / ${staffLimit}` : ''} জন)`
                : `Staff Accounts (${staffUsers.length}${staffLimit !== null ? ` / ${staffLimit} Max` : ''})`}
            </span>
          </h2>
          <span
            className={`text-[11px] font-black px-3 py-1 rounded-full border ${
              isStaffLimitReached
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
            }`}
          >
            {staffLimit !== null
              ? isBn
                ? `অনুমোদিত কোটা: ${staffUsers.length} / ${staffLimit} জন`
                : `Allowed Staff Quota: ${staffUsers.length} / ${staffLimit}`
              : isBn
              ? 'স্টাফ কোটা: সীমাহীন'
              : 'Staff Quota: Unlimited'}
          </span>
        </div>

        {staffUsers.length === 0 ? (
          <div className="text-center py-12 px-4 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
            <Users className="w-10 h-10 text-slate-400 mx-auto mb-2" />
            <div className="font-black text-slate-700 text-sm">
              {isBn ? 'এখনো কোনো স্টাফ অ্যাকাউন্ট যোগ করা হয়নি' : 'No Staff Accounts Added Yet'}
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              {isBn
                ? 'ক্যাশিয়ার, সেলসম্যান বা রিপেয়ার টেকনিশিয়ানের জন্য আলাদা রোল ও পাসওয়ার্ড তৈরি করতে উপরে "+ নতুন স্টাফ ও রোল যোগ করুন" বাটনে ক্লিক করুন।'
                : 'Click "+ Add Staff & Role" to create login accounts for cashiers, technicians, salesmen, or managers.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {staffUsers.map((st) => {
              const presetDef = ROLE_PRESET_DEFINITIONS[st.rolePreset] || ROLE_PRESET_DEFINITIONS.custom;
              return (
                <div
                  key={st.id}
                  className="p-4 rounded-2xl border border-slate-200 hover:border-blue-300 bg-white shadow-2xs flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-black text-slate-900 text-base truncate">{st.name}</h3>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1 ${
                              st.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {st.status === 'active' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <XCircle className="w-3 h-3" />
                            )}
                            {st.status === 'active'
                              ? isBn
                                ? 'সক্রিয়'
                                : 'Active'
                              : isBn
                              ? 'নিষ্ক্রিয়'
                              : 'Inactive'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5 font-medium truncate">
                          {st.email}
                          {st.username ? ` (@${st.username})` : ''}
                        </div>
                      </div>

                      <span className="text-[10px] font-black px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                        {st.roleTitle || (isBn ? presetDef.labelBn : presetDef.labelEn)}
                      </span>
                    </div>

                    {/* Allowed Tabs Preview */}
                    <div className="mt-3 flex flex-wrap gap-1">
                      {(st.allowedTabs || []).slice(0, 6).map((tabId) => {
                        const tMeta = ALL_SHOP_TABS.find((t) => t.id === tabId);
                        return (
                          <span
                            key={tabId}
                            className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700"
                          >
                            {tMeta ? (isBn ? tMeta.labelBn : tMeta.labelEn) : tabId}
                          </span>
                        );
                      })}
                      {(st.allowedTabs || []).length > 6 && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700">
                          +{(st.allowedTabs || []).length - 6} more
                        </span>
                      )}
                    </div>

                    {/* Capability summary */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          st.permissions?.canViewProfitCost
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-400 line-through'
                        }`}
                      >
                        {isBn ? 'লাভ ও খরচ দেখা' : 'Profit/Cost'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          st.permissions?.canEditPrices
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-400 line-through'
                        }`}
                      >
                        {isBn ? 'দাম পরিবর্তন' : 'Edit Prices'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-bold ${
                          st.permissions?.canDeleteRecords
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-400 line-through'
                        }`}
                      >
                        {isBn ? 'ডিলিট করা' : 'Delete Bills'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => openEditModal(st)}
                      className="flex-1 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isBn ? 'রোল ও পাসওয়ার্ড এডিট' : 'Edit Role & Password'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(st)}
                      className="p-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 cursor-pointer"
                      title={isBn ? 'মুছুন' : 'Delete Staff'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Staff Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto animate-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <UserPlus className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="font-black text-base">
                    {editingUser
                      ? isBn
                        ? `${editingUser.name} - রোল ও পাসওয়ার্ড`
                        : `Edit Account: ${editingUser.name}`
                      : isBn
                      ? 'নতুন স্টাফ অ্যাকাউন্ট ও রোল তৈরি করুন'
                      : 'Create Shop Staff Account & Role'}
                  </h3>
                  <p className="text-[11px] text-blue-200">
                    {activeShop.shopName}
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

            <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              {/* Credentials */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'স্টাফের নাম *' : 'Staff Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Karim Ahmed"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'লগইন ইমেইল *' : 'Login Email *'}
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="staff@shop.com"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'শর্ট ইউজারনেম (ঐচ্ছিক)' : 'Short Username (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. karim_pos"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {editingUser
                      ? isBn
                        ? 'নতুন পাসওয়ার্ড (পরিবর্তন করতে চাইলে দিন)'
                        : 'New Password (optional when editing)'
                      : isBn
                      ? 'লগইন পাসওয়ার্ড *'
                      : 'Login Password *'}
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingUser ? 'Leave blank to keep current' : 'Set staff password...'}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-500 focus:outline-none"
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

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ফোন নম্বর' : 'Phone'}
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+973 ..."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'অ্যাকাউন্ট স্ট্যাটাস' : 'Account Status'}
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-bold bg-white"
                  >
                    <option value="active">{isBn ? 'সক্রিয় (Active)' : 'Active (Can Login)'}</option>
                    <option value="inactive">{isBn ? 'নিষ্ক্রিয় (Deactivated)' : 'Inactive (Blocked)'}</option>
                  </select>
                </div>
              </div>

              {/* Role & Permissions (Shown for Staff accounts; Shop Admin already gets full access) */}
              {editingUser?.roleType !== 'shop_admin' && (
                <>
                  <div className="space-y-2.5">
                    <label className="block text-xs font-black text-slate-800 uppercase tracking-wider">
                      {isBn ? '১. স্টাফের রোল নির্বাচন করুন (Role Preset)' : '1. Choose Staff Role Preset'}
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(Object.keys(ROLE_PRESET_DEFINITIONS) as StaffRolePreset[]).map((key) => {
                        const def = ROLE_PRESET_DEFINITIONS[key];
                        const isSelected = rolePreset === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => applyPreset(key)}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                : 'bg-slate-50 hover:bg-blue-50 text-slate-800 border-slate-200'
                            }`}
                          >
                            <div className="text-xs font-black truncate">
                              {isBn ? def.labelBn : def.labelEn}
                            </div>
                            <div
                              className={`text-[10px] mt-0.5 line-clamp-2 ${
                                isSelected ? 'text-blue-100' : 'text-slate-500'
                              }`}
                            >
                              {isBn ? def.descriptionBn : def.descriptionEn}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Allowed Tabs */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-black text-slate-800 uppercase tracking-wider">
                        {isBn ? '২. অনুমোদিত মেনু (Allowed Pages)' : '2. Allowed Modules / Tabs'}
                      </label>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setAllowedTabs(ALL_SHOP_TABS.map((t) => t.id))}
                          className="text-blue-600 font-bold hover:underline cursor-pointer"
                        >
                          {isBn ? 'সব দিন' : 'Select All'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllowedTabs(['home'])}
                          className="text-slate-500 font-bold hover:underline cursor-pointer"
                        >
                          {isBn ? 'রিসেট' : 'Clear'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 bg-slate-50 p-3 rounded-2xl border border-slate-200 max-h-48 overflow-y-auto">
                      {ALL_SHOP_TABS.map((tab) => {
                        const checked = allowedTabs.includes(tab.id);
                        return (
                          <label
                            key={tab.id}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                              checked
                                ? 'bg-blue-100/80 text-blue-900 border border-blue-200'
                                : 'bg-white text-slate-600 border border-slate-200/70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                toggleTab(tab.id);
                                setRolePreset('custom');
                              }}
                              className="rounded text-blue-600 focus:ring-blue-500"
                            />
                            <span className="truncate">{isBn ? tab.labelBn : tab.labelEn}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Granular Action Permissions */}
                  <div className="space-y-2">
                    <label className="block text-xs font-black text-slate-800 uppercase tracking-wider">
                      {isBn ? '৩. বিশেষ কাজের ক্ষমতা (Action Permissions)' : '3. Special Action Permissions'}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200 text-xs">
                      {[
                        {
                          key: 'canViewProfitCost' as const,
                          labelEn: 'View Profit & Buy Cost',
                          labelBn: 'লাভ ও ক্রয়মূল্য দেখতে পারবে',
                        },
                        {
                          key: 'canEditPrices' as const,
                          labelEn: 'Edit Product Prices & Stock',
                          labelBn: 'পণ্যের দাম ও স্টক এডিট করতে পারবে',
                        },
                        {
                          key: 'canDeleteRecords' as const,
                          labelEn: 'Delete Invoices / Records',
                          labelBn: 'ইনভয়েস ও রেকর্ড ডিলিট করতে পারবে',
                        },
                        {
                          key: 'canManageSettings' as const,
                          labelEn: 'Modify Shop Settings',
                          labelBn: 'দোকানের সেটিংস পরিবর্তন করতে পারবে',
                        },
                        {
                          key: 'canManageBackup' as const,
                          labelEn: 'Export / Restore Backups',
                          labelBn: 'ব্যাকআপ ডাউনলোড ও রিস্টোর করতে পারবে',
                        },
                      ].map((perm) => (
                        <label
                          key={perm.key}
                          className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 cursor-pointer font-semibold text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(permissions[perm.key])}
                            onChange={(e) => {
                              setPermissions((prev) => ({
                                ...prev,
                                [perm.key]: e.target.checked,
                              }));
                              setRolePreset('custom');
                            }}
                            className="rounded text-blue-600"
                          />
                          <span>{isBn ? perm.labelBn : perm.labelEn}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </>
              )}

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
                      : isBn
                      ? 'স্টাফ অ্যাকাউন্ট সংরক্ষণ করুন'
                      : 'Save Staff Account'}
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
