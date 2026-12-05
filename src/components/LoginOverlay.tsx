import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  KeyRound,
  Mail,
  ArrowRight,
  ChevronDown,
  X,
  UserCheck,
  Landmark,
  Printer,
  MessageSquare,
  Smartphone,
  QrCode,
  MonitorSmartphone,
  Warehouse,
  Users,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { AppUserAccount, AuthSession, ShopSettings, ShopTenant } from '../types';
import {
  SUPER_ADMIN_EMAIL,
  authenticateAppUser,
  authenticateByGoogleEmail,
  saveSuperAdminLocalPasswordHash,
} from '../utils/rbac';
import {
  auth,
  isBrowserOnline,
  syncFirebaseAuthOnLogin,
  signInWithGooglePopup,
  signOutFirebaseAuth,
  fetchAuthBootstrapForSignedInUser,
  sendFirebasePasswordReset,
} from '../utils/firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginOverlayProps {
  settings: ShopSettings;
  shops: ShopTenant[];
  users: AppUserAccount[];
  externalError?: string | null;
  onDismissExternalError?: () => void;
  onBootstrapDirectory?: (data: { shops?: ShopTenant[]; users?: AppUserAccount[] }) => void;
  onAuthenticated: (session: AuthSession) => void;
}

interface SavedDeviceLogin {
  key: string;
  identifier: string;
  displayName?: string;
  roleLabel?: string;
  pwdB64: string;
  updatedAt: string;
}

const SAVED_LOGINS_STORAGE_KEY = 'quickbill_saved_login_credentials_v1';
const MAX_SAVED_LOGINS = 8;

const PLATFORM_FEATURES = [
  {
    icon: MonitorSmartphone,
    title: 'Mobile, Tablet & Windows PC Ready',
    detail:
      'Run smoothly on Android, iPhone, tablet PWA, web browsers, and the Windows Desktop app with real-time cloud sync everywhere.',
  },
  {
    icon: Landmark,
    title: 'Live Cash, Bank & Auto Accounting',
    detail:
      'Track cash drawers, multiple bank accounts, customer due books, PDC cheques, daily expenses, and instant Profit & Loss or Balance Sheet reports.',
  },
  {
    icon: Warehouse,
    title: 'Multiple Godowns & Stock Transfers',
    detail:
      'Create unlimited godowns or warehouses, split purchase stock across locations, and transfer products or IMEIs between counters.',
  },
  {
    icon: Users,
    title: 'Staff Roles & Custom Permissions',
    detail:
      'Assign Manager, Cashier, Salesman, or Technician roles with custom tab locks, profit hiding, discount limits, and delete protection.',
  },
  {
    icon: Printer,
    title: 'Silent Thermal & Barcode Print',
    detail:
      'Zero-popup 80mm/58mm POS printing, Zebra/TSC barcode stickers, and customizable Logo, QR & Text print darkness.',
  },
  {
    icon: MessageSquare,
    title: '1-Way WhatsApp Invoice Dispatch',
    detail:
      'Automatically send crisp PNG bills, repair tokens, and due reminders directly to customer WhatsApp with no chat clutter.',
  },
  {
    icon: Smartphone,
    title: 'IMEI, Serial & Repair Tracking',
    detail:
      'Track every phone or gadget by IMEI from purchase to sale, plus repair jobs, spare parts, and supplier ledgers.',
  },
  {
    icon: QrCode,
    title: 'VAT Compliance & QR Verification',
    detail:
      'Print A4 and thermal tax invoices with scannable QR verification codes, card fee calculation, and audit-ready VAT summaries.',
  },
] as const;

const encodeDevicePwd = (pwd: string): string => {
  try {
    const bytes = new TextEncoder().encode(pwd);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  } catch {
    try {
      return btoa(unescape(encodeURIComponent(pwd)));
    } catch {
      return '';
    }
  }
};

const decodeDevicePwd = (b64: string): string => {
  if (!b64) return '';
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  } catch {
    try {
      return decodeURIComponent(escape(atob(b64)));
    } catch {
      return '';
    }
  }
};

const formatSavedRoleLabel = (role?: string): string => {
  if (!role) return '';
  const r = role.toLowerCase();
  if (r === 'super_admin') return 'Super Admin';
  if (r === 'shop_admin') return 'Shop Admin';
  if (r === 'shop_staff' || r === 'staff') return 'Staff';
  return role;
};

const loadSavedDeviceLogins = (): SavedDeviceLogin[] => {
  try {
    const raw = localStorage.getItem(SAVED_LOGINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedDeviceLogin =>
          Boolean(
            item &&
              typeof item.key === 'string' &&
              typeof item.identifier === 'string' &&
              typeof item.pwdB64 === 'string' &&
              item.identifier.trim().length > 0 &&
              item.pwdB64.length > 0
          )
      )
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      .slice(0, MAX_SAVED_LOGINS);
  } catch {
    return [];
  }
};

const persistSavedDeviceLogins = (list: SavedDeviceLogin[]) => {
  try {
    localStorage.setItem(
      SAVED_LOGINS_STORAGE_KEY,
      JSON.stringify(list.slice(0, MAX_SAVED_LOGINS))
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
};

const upsertSavedDeviceLogin = (params: {
  identifier: string;
  password: string;
  displayName?: string;
  roleLabel?: string;
}): SavedDeviceLogin[] => {
  const cleanId = params.identifier.trim();
  const cleanPwd = params.password;
  if (!cleanId || !cleanPwd) return loadSavedDeviceLogins();
  const pwdB64 = encodeDevicePwd(cleanPwd);
  if (!pwdB64) return loadSavedDeviceLogins();

  const key = cleanId.toLowerCase();
  const existing = loadSavedDeviceLogins().filter((item) => item.key !== key);
  const next: SavedDeviceLogin[] = [
    {
      key,
      identifier: cleanId,
      displayName: params.displayName?.trim() || undefined,
      roleLabel: formatSavedRoleLabel(params.roleLabel) || undefined,
      pwdB64,
      updatedAt: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, MAX_SAVED_LOGINS);

  persistSavedDeviceLogins(next);
  return next;
};

const removeSavedDeviceLogin = (key: string): SavedDeviceLogin[] => {
  const next = loadSavedDeviceLogins().filter((item) => item.key !== key);
  persistSavedDeviceLogins(next);
  return next;
};

export const LoginOverlay: React.FC<LoginOverlayProps> = ({
  shops,
  users,
  externalError,
  onDismissExternalError,
  onBootstrapDirectory,
  onAuthenticated,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetEmailTarget, setResetEmailTarget] = useState<string | null>(null);
  const [resetSentMsg, setResetSentMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [savedLogins, setSavedLogins] = useState<SavedDeviceLogin[]>(() =>
    loadSavedDeviceLogins()
  );
  const [isSavedDropdownOpen, setIsSavedDropdownOpen] = useState(false);
  const [rememberCredentials, setRememberCredentials] = useState(true);
  const identifierContainerRef = useRef<HTMLDivElement | null>(null);

  const displayError = error || externalError || null;
  const isLicenseExpiredMsg = Boolean(
    displayError && displayError.toLowerCase().includes('licence expired')
  );

  useEffect(() => {
    try {
      localStorage.removeItem('bulbul_saved_device_auth');
      localStorage.removeItem('bulbul_face_id_enabled');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isSavedDropdownOpen) return;
    const handlePointerDown = (ev: MouseEvent | TouchEvent) => {
      const target = ev.target as Node | null;
      if (
        identifierContainerRef.current &&
        target &&
        !identifierContainerRef.current.contains(target)
      ) {
        setIsSavedDropdownOpen(false);
      }
    };
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setIsSavedDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSavedDropdownOpen]);

  const filteredSavedLogins = useMemo(() => {
    const q = identifier.trim().toLowerCase();
    if (!q) return savedLogins;
    const exactMatch = savedLogins.some((item) => item.key === q);
    if (exactMatch) return savedLogins;
    const matched = savedLogins.filter(
      (item) =>
        item.identifier.toLowerCase().includes(q) ||
        (item.displayName && item.displayName.toLowerCase().includes(q))
    );
    return matched.length > 0 ? matched : savedLogins;
  }, [identifier, savedLogins]);

  const handleSelectSavedLogin = (item: SavedDeviceLogin) => {
    const decodedPwd = decodeDevicePwd(item.pwdB64);
    setIdentifier(item.identifier);
    setPassword(decodedPwd);
    setIsSavedDropdownOpen(false);
    if (error) setError(null);
    if (externalError) onDismissExternalError?.();
  };

  const handleDeleteSavedLogin = (e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    const updated = removeSavedDeviceLogin(key);
    setSavedLogins(updated);
    if (updated.length === 0) {
      setIsSavedDropdownOpen(false);
    }
  };

  const mergeByIdSafe = <T extends { id: string }>(localList: T[], remoteList: T[]): T[] => {
    if (!remoteList || remoteList.length === 0) return localList;
    const map = new Map<string, T>();
    localList.forEach((x) => x?.id && map.set(x.id, x));
    remoteList.forEach((x) => x?.id && map.set(x.id, x));
    return Array.from(map.values());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const enteredPwd = password.trim();
    const rawId = identifier.trim();

    if (!enteredPwd) {
      setError('Please enter your password.');
      return;
    }

    setIsSavedDropdownOpen(false);
    setIsSubmitting(true);
    setError(null);
    setResetEmailTarget(null);
    setResetSentMsg(null);
    onDismissExternalError?.();

    let effectiveShops = shops;
    let effectiveUsers = users;
    let authResult = authenticateAppUser({
      identifier: rawId,
      password: enteredPwd,
      shops: effectiveShops,
      users: effectiveUsers,
    });

    const currentSignedEmail = (auth.currentUser?.email || '').trim().toLowerCase();
    let firebaseLinked = Boolean(
      auth.currentUser && (!rawId.includes('@') || currentSignedEmail === rawId.toLowerCase())
    );
    let firebaseUidFromBoot = firebaseLinked ? auth.currentUser?.uid || '' : '';

    // Brand-new device / cleared localStorage / updated Cloud password:
    // Verify strictly against Firebase Auth (NO auto-registration), fetch scoped directory,
    // and enforce full RBAC authorization checks.
    if (!authResult.ok && isBrowserOnline() && rawId.includes('@') && enteredPwd.length >= 6) {
      const cleanEmail = rawId.toLowerCase();
      const fbCheck = await syncFirebaseAuthOnLogin(cleanEmail, enteredPwd, undefined, {
        allowAutoProvision: false,
      });
      if (fbCheck.linked) {
        const verifiedEmail = (auth.currentUser?.email || '').trim().toLowerCase();
        if (!verifiedEmail || verifiedEmail === cleanEmail) {
          firebaseLinked = true;
          firebaseUidFromBoot = fbCheck.uid || '';
          const boot = await fetchAuthBootstrapForSignedInUser(
            cleanEmail,
            cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()
          );
          effectiveShops = mergeByIdSafe(effectiveShops, boot.shops);
          effectiveUsers = mergeByIdSafe(effectiveUsers, boot.users);
          authResult = authenticateAppUser({
            identifier: rawId,
            password: enteredPwd,
            shops: effectiveShops,
            users: effectiveUsers,
            firebaseVerified: true,
          });
          if (
            authResult.ok &&
            authResult.session?.roleType === 'super_admin' &&
            cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase()
          ) {
            saveSuperAdminLocalPasswordHash(enteredPwd);
          }
          if (!authResult.ok) {
            await signOutFirebaseAuth();
            firebaseLinked = false;
          }
        }
      }
    }

    if (authResult.ok && authResult.session) {
      let sessionToApply = authResult.session;
      const loginEmail =
        (sessionToApply.email && sessionToApply.email.includes('@')
          ? sessionToApply.email
          : rawId.includes('@')
          ? rawId
          : '') || '';

      if (isBrowserOnline()) {
        if (!firebaseLinked && loginEmail && enteredPwd.length >= 6) {
          const fbRes = await syncFirebaseAuthOnLogin(loginEmail, enteredPwd, sessionToApply.name, {
            allowAutoProvision: true,
          });
          if (fbRes.linked && fbRes.uid) {
            firebaseLinked = true;
            firebaseUidFromBoot = fbRes.uid;
            if (
              sessionToApply.roleType === 'super_admin' &&
              loginEmail.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()
            ) {
              saveSuperAdminLocalPasswordHash(enteredPwd);
            }
          } else if (fbRes.alreadyExists) {
            setResetEmailTarget(loginEmail.toLowerCase());
            setError(
              'Cloud password differs from your updated app password. Click "Continue with Google" below, enter your previous Cloud password, or send a password reset email.'
            );
            setIsSubmitting(false);
            return;
          }
        }

        if (firebaseUidFromBoot) {
          sessionToApply = { ...sessionToApply, firebaseUid: firebaseUidFromBoot };
        }

        if (firebaseLinked && loginEmail) {
          const isSuper =
            sessionToApply.roleType === 'super_admin' &&
            loginEmail.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
          if (effectiveShops.length <= 1 || effectiveUsers.length === 0 || isSuper) {
            try {
              const boot = await fetchAuthBootstrapForSignedInUser(loginEmail, isSuper);
              effectiveShops = mergeByIdSafe(effectiveShops, boot.shops);
              effectiveUsers = mergeByIdSafe(effectiveUsers, boot.users);
            } catch {
              // ignore non-fatal directory refresh
            }
          }
        }

        if (!firebaseLinked && !auth.currentUser) {
          setError(
            enteredPwd.length < 6
              ? 'Cloud Security requires at least a 6-character password (or sign in with Google below).'
              : 'Could not verify Cloud session. Please sign in with Email & Password or Google.'
          );
          setIsSubmitting(false);
          return;
        }
      }

      if (effectiveShops !== shops || effectiveUsers !== users) {
        onBootstrapDirectory?.({ shops: effectiveShops, users: effectiveUsers });
      }

      if (rememberCredentials && rawId) {
        const updated = upsertSavedDeviceLogin({
          identifier: rawId,
          password: enteredPwd,
          displayName: sessionToApply.name,
          roleLabel: sessionToApply.roleTitle || sessionToApply.roleType,
        });
        setSavedLogins(updated);
      }

      setError(null);
      setIsSubmitting(false);
      onAuthenticated(sessionToApply);
    } else {
      if (isBrowserOnline() && users.length === 0 && rawId && !rawId.includes('@')) {
        setError(
          'First sign-in on a new device requires your registered Email & Password or "Continue with Google".'
        );
      } else {
        setError(authResult.error || 'Invalid credentials or account deactivated.');
      }
      setPassword('');
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setResetEmailTarget(null);
    setResetSentMsg(null);
    onDismissExternalError?.();
    setIsGoogleLoading(true);
    try {
      const googleUser = await signInWithGooglePopup();
      let effectiveShops = shops;
      let effectiveUsers = users;
      if (isBrowserOnline()) {
        const isSuper = googleUser.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
        const boot = await fetchAuthBootstrapForSignedInUser(googleUser.email, isSuper);
        effectiveShops = mergeByIdSafe(effectiveShops, boot.shops);
        effectiveUsers = mergeByIdSafe(effectiveUsers, boot.users);
      }

      const authResult = authenticateByGoogleEmail({
        email: googleUser.email,
        displayName: googleUser.displayName,
        firebaseUid: googleUser.uid,
        shops: effectiveShops,
        users: effectiveUsers,
      });

      if (authResult.ok && authResult.session) {
        if (effectiveShops !== shops || effectiveUsers !== users) {
          onBootstrapDirectory?.({ shops: effectiveShops, users: effectiveUsers });
        }
        onAuthenticated(authResult.session);
      } else {
        await signOutFirebaseAuth();
        setError(authResult.error || 'Google email is not linked to any active shop.');
      }
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError(null);
      } else if (code === 'auth/popup-blocked') {
        setError('Popup blocked by browser. Please allow popups or sign in using Email & Password.');
      } else {
        setError(err?.message || 'Google Sign-In failed. Please use Email & Password.');
      }
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const easeOut = [0.16, 1, 0.3, 1] as const;

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="fixed inset-0 z-50 bg-[#070d1d] text-slate-100 select-none overflow-y-auto font-['Plus_Jakarta_Sans',system-ui,sans-serif]"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 16px)',
          paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 24px)',
        }}
      >
        {/* Subtle ambient compositor-only motion backdrop */}
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <motion.div
            animate={{
              x: [0, 28, -12, 0],
              y: [0, -18, 16, 0],
              scale: [1, 1.06, 0.98, 1],
            }}
            transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -top-40 -left-32 w-[520px] h-[520px] rounded-full bg-blue-600/12 blur-[120px]"
          />
          <motion.div
            animate={{
              x: [0, -24, 14, 0],
              y: [0, 22, -14, 0],
              scale: [1, 0.95, 1.05, 1],
            }}
            transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute -bottom-48 -right-32 w-[560px] h-[560px] rounded-full bg-emerald-500/10 blur-[130px]"
          />
          <div
            className="absolute inset-0 opacity-[0.035]"
            style={{
              backgroundImage:
                'linear-gradient(to right, rgba(148,163,184,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.6) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
            }}
          />
        </div>

        {/* Top-Right PC Download & Web App Install Controls */}
        <div
          className="fixed right-3 sm:right-6 z-[60]"
          style={{ top: 'max(env(safe-area-inset-top, 0px), 14px)' }}
        >
          <PWAInstallButton variant="overlay" language="en" />
        </div>

        {/* Main 2-Column Responsive Split Container (Mobile: Sign-In First, PC: Showcase Left + Sign-In Right) */}
        <div className="relative z-10 min-h-full w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-16 lg:pt-6 pb-8 flex items-start lg:items-center">
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-10 items-center">
            {/* LEFT COLUMN (PC) / BELOW LOGIN (MOBILE): Product Showcase, Benefits & Animated RS-Studio Credit */}
            <motion.section
              initial={{ opacity: 0, x: -18 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, ease: easeOut }}
              className="lg:col-span-7 space-y-5 sm:space-y-6 order-2 lg:order-1"
            >
              {/* Hero Brand Lockup */}
              <div className="space-y-3">
                <div className="flex items-center gap-3.5">
                  <motion.div
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.4, ease: easeOut }}
                    className="w-12 h-12 rounded-xl bg-[#081838] border border-blue-400/35 shadow-lg shadow-blue-950/50 overflow-hidden shrink-0 flex items-center justify-center"
                  >
                    <img
                      src="/quick-bill-logo.png"
                      alt="Quick BILL-2"
                      className="w-full h-full object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </motion.div>
                  <div>
                    <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
                      Quick BILL-2 POS
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-400 font-medium">
                      Smart Cloud POS Billing, Inventory &amp; Automated WhatsApp Suite
                    </p>
                  </div>
                </div>

                {/* Animated RS-Studio Signature */}
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.1, ease: easeOut }}
                  className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs sm:text-sm border-b border-slate-800/80 pb-4"
                >
                  <span className="text-slate-400 font-medium">
                    Designed &amp; Engineered by
                  </span>
                  <span className="relative inline-flex flex-col">
                    <motion.span
                      animate={{
                        backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'],
                      }}
                      transition={{ duration: 4.5, repeat: Infinity, ease: 'linear' }}
                      className="font-extrabold tracking-wide text-transparent bg-clip-text bg-[length:200%_auto] bg-gradient-to-r from-sky-300 via-emerald-300 to-blue-400"
                    >
                      RS-Studio
                    </motion.span>
                    <motion.span
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 0.65, delay: 0.25, ease: easeOut }}
                      className="h-[2px] w-full origin-left rounded-full bg-gradient-to-r from-sky-400 via-emerald-400 to-blue-500/40"
                    />
                  </span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="text-slate-400 text-xs tabular-nums">
                    Cloud Vault &amp; Offline Sync Ready
                  </span>
                </motion.div>
              </div>

              {/* Detailed Features & Benefits Grid */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-200 tracking-wide">
                    Everything Built Into Your Store Operations
                  </h2>
                  <span className="text-xs text-slate-500 font-medium hidden sm:inline">
                    Built for speed &amp; complete store control
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {PLATFORM_FEATURES.map((feat, idx) => {
                    const Icon = feat.icon;
                    return (
                      <motion.div
                        key={feat.title}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{
                          duration: 0.35,
                          delay: 0.08 + idx * 0.05,
                          ease: easeOut,
                        }}
                        whileHover={{ y: -2 }}
                        className="p-3.5 rounded-xl bg-slate-900/55 border border-slate-800/90 hover:border-blue-500/40 transition-colors"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 rounded-lg bg-blue-500/12 border border-blue-400/20 text-blue-300 flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <h3 className="text-xs sm:text-[13px] font-bold text-white leading-snug">
                              {feat.title}
                            </h3>
                            <p className="text-[11.5px] text-slate-400 leading-relaxed">
                              {feat.detail}
                            </p>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              </div>

              {/* Clean Quiet Footer Metadata */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 pt-1">
                <span>Role-Based Access Control</span>
                <span aria-hidden="true">·</span>
                <span>Automated Profit &amp; Ledger Reports</span>
                <span aria-hidden="true">·</span>
                <span>Crafted by RS-Studio</span>
              </div>
            </motion.section>

            {/* RIGHT COLUMN: Sign-In Form Card */}
            <motion.section
              initial={{ opacity: 0, y: 14, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.4, ease: easeOut }}
              className="lg:col-span-5 order-1 lg:order-2 w-full max-w-md mx-auto lg:max-w-none"
            >
              <div className="bg-slate-900/90 backdrop-blur-xl border border-slate-800 shadow-2xl rounded-2xl p-6 sm:p-8 text-white relative">
                {/* Header Branding */}
                <div className="text-center mb-6">
                  <motion.div
                    initial={{ scale: 0.92, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.35, ease: easeOut }}
                    className="w-16 h-16 mx-auto mb-3 rounded-2xl bg-[#081838] flex items-center justify-center shadow-lg shadow-blue-950/50 border border-blue-400/35 overflow-hidden"
                  >
                    <img
                      src="/quick-bill-logo.png"
                      alt="Quick BILL-2 Logo"
                      className="w-full h-full object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </motion.div>

                  <h2 className="text-xl font-bold tracking-tight text-white">
                    Sign In to Quick BILL-2
                  </h2>
                  <p className="text-xs text-slate-400 mt-1 flex items-center justify-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Protected Cloud Workspace Access</span>
                  </p>
                </div>

                {/* Email / Username + Password Form */}
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div ref={identifierContainerRef} className="relative">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-blue-400" />
                        <span>Email or Staff Username</span>
                      </label>
                      {savedLogins.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIsSavedDropdownOpen((prev) => !prev)}
                          className="text-[11px] font-semibold text-blue-300 hover:text-blue-200 flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                        >
                          <UserCheck className="w-3 h-3" />
                          <span className="tabular-nums">Saved ({savedLogins.length})</span>
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        value={identifier}
                        onClick={() => {
                          if (savedLogins.length > 0) setIsSavedDropdownOpen(true);
                        }}
                        onFocus={() => {
                          if (savedLogins.length > 0) setIsSavedDropdownOpen(true);
                        }}
                        onChange={(e) => {
                          setIdentifier(e.target.value);
                          if (savedLogins.length > 0) setIsSavedDropdownOpen(true);
                          if (error) setError(null);
                          if (externalError) onDismissExternalError?.();
                        }}
                        placeholder="owner@shop.com or username"
                        autoComplete="username"
                        className={`w-full pl-4 ${
                          savedLogins.length > 0 ? 'pr-10' : 'pr-4'
                        } py-3 bg-slate-950/90 border border-slate-700/90 rounded-xl text-white placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all`}
                      />
                      {savedLogins.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIsSavedDropdownOpen((prev) => !prev)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800/80 transition-colors cursor-pointer"
                          title="Show saved accounts"
                          aria-label="Show saved accounts"
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-150 ${
                              isSavedDropdownOpen ? 'rotate-180 text-blue-400' : ''
                            }`}
                          />
                        </button>
                      )}
                    </div>

                    {isSavedDropdownOpen && filteredSavedLogins.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-slate-950 border border-slate-700 rounded-xl shadow-2xl shadow-black/60 overflow-hidden">
                        <div className="px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                          <span>Saved Accounts</span>
                          <span>Click to Autofill</span>
                        </div>
                        <div className="max-h-48 overflow-y-auto divide-y divide-slate-800/80">
                          {filteredSavedLogins.map((item) => (
                            <div
                              key={item.key}
                              onClick={() => handleSelectSavedLogin(item)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(ev) => {
                                if (ev.key === 'Enter' || ev.key === ' ') {
                                  ev.preventDefault();
                                  handleSelectSavedLogin(item);
                                }
                              }}
                              className="w-full px-3 py-2.5 flex items-center justify-between gap-2 hover:bg-blue-600/20 active:bg-blue-600/30 transition-colors cursor-pointer text-left"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-xs sm:text-sm font-semibold text-white truncate">
                                  {item.identifier}
                                </div>
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400 truncate">
                                  {item.displayName && (
                                    <span className="truncate">{item.displayName}</span>
                                  )}
                                  {item.roleLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-blue-300 font-medium shrink-0">
                                        {item.roleLabel}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={(ev) => handleDeleteSavedLogin(ev, item.key)}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/15 transition-colors shrink-0 cursor-pointer"
                                title="Remove saved account from this device"
                                aria-label={`Remove ${item.identifier}`}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-blue-400" />
                      <span>Password</span>
                    </label>

                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (error) setError(null);
                          if (externalError) onDismissExternalError?.();
                        }}
                        placeholder="Enter password..."
                        autoComplete="current-password"
                        className="w-full pl-4 pr-11 py-3 bg-slate-950/90 border border-slate-700/90 rounded-xl text-white placeholder-slate-500 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all font-['JetBrains_Mono',monospace] tracking-wide"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 transition-colors cursor-pointer"
                        title={showPassword ? 'Hide password' : 'Show password'}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={rememberCredentials}
                      onChange={(e) => setRememberCredentials(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-950 text-blue-500 focus:ring-blue-500 focus:ring-offset-0 cursor-pointer"
                    />
                    <span>Remember login on this device</span>
                  </label>

                  {displayError && (
                    <div
                      className={`p-3.5 rounded-xl flex items-start gap-2.5 text-xs leading-relaxed border ${
                        isLicenseExpiredMsg
                          ? 'bg-amber-500/15 border-amber-400/60 text-amber-100'
                          : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                      }`}
                    >
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isLicenseExpiredMsg ? 'text-amber-300' : 'text-rose-400'
                        }`}
                      />
                      <div className="space-y-1.5 flex-1">
                        {isLicenseExpiredMsg && (
                          <div className="text-[11px] font-bold text-amber-300">
                            License Expired
                          </div>
                        )}
                        <div className="font-medium">{displayError}</div>
                        {isLicenseExpiredMsg && (
                          <div className="text-[11px] text-amber-200/90">
                            All store records and ledger data remain safely preserved. Contact Super Admin to renew your subscription days.
                          </div>
                        )}
                        {resetEmailTarget && (
                          <div className="pt-1 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await sendFirebasePasswordReset(resetEmailTarget);
                                  setResetSentMsg(`Reset link sent to ${resetEmailTarget}. Check inbox/spam.`);
                                } catch {
                                  setResetSentMsg('Could not send reset email right now. Use "Continue with Google" below.');
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                            >
                              Send Cloud Password Reset Email
                            </button>
                            {resetSentMsg && (
                              <span className="text-[11px] text-emerald-300 font-medium">{resetSentMsg}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.985 }}
                    disabled={isSubmitting || isGoogleLoading}
                    className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold rounded-xl shadow-lg shadow-blue-600/25 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{isSubmitting ? 'Signing In...' : 'Sign In'}</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </motion.button>
                </form>

                <div className="my-4 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-800" />
                  <span className="text-[11px] font-medium text-slate-500">or</span>
                  <div className="h-px flex-1 bg-slate-800" />
                </div>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.985 }}
                  onClick={handleGoogleSignIn}
                  disabled={isSubmitting || isGoogleLoading}
                  className="w-full py-2.5 px-4 bg-white hover:bg-slate-100 text-slate-900 text-xs sm:text-sm font-bold rounded-xl shadow-md transition-colors flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.22 1.16-3.24 0-5.99-2.19-6.97-5.13H1.03v3.14C3.05 21.18 7.21 24 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.03 14.02c-.25-.73-.39-1.52-.39-2.32s.14-1.59.39-2.32V6.24H1.03C.37 7.55 0 9.03 0 11.7s.37 4.15 1.03 5.46l4-3.14z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.79 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.05 2.82 1.03 6.24l4 3.14C6.01 6.44 8.76 4.75 12 4.75z"
                    />
                  </svg>
                  <span>
                    {isGoogleLoading ? 'Connecting Google...' : 'Continue with Google'}
                  </span>
                </motion.button>

                {/* Role Access & Animated Mobile-Visible Studio Credit */}
                <div className="mt-5 pt-4 border-t border-slate-800/80 text-center space-y-1">
                  <p className="text-[11px] text-slate-400">
                    PC &amp; Mobile POS · Role-Protected Store Access
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Crafted by{' '}
                    <motion.span
                      animate={{
                        backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'],
                      }}
                      transition={{ duration: 4.5, repeat: Infinity, ease: 'linear' }}
                      className="font-bold text-transparent bg-clip-text bg-[length:200%_auto] bg-gradient-to-r from-sky-300 via-emerald-300 to-blue-400"
                    >
                      RS-Studio
                    </motion.span>
                  </p>
                </div>
              </div>
            </motion.section>
          </div>
        </div>
      </div>
    </MotionConfig>
  );
};
