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
} from 'lucide-react';
import { AppUserAccount, AuthSession, ShopSettings, ShopTenant } from '../types';
import { authenticateAppUser, authenticateByGoogleEmail } from '../utils/rbac';
import {
  syncFirebaseAuthOnLogin,
  signInWithGooglePopup,
  signOutFirebaseAuth,
} from '../utils/firebase';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginOverlayProps {
  settings: ShopSettings;
  shops: ShopTenant[];
  users: AppUserAccount[];
  externalError?: string | null;
  onDismissExternalError?: () => void;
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
  settings,
  shops,
  users,
  externalError,
  onDismissExternalError,
  onAuthenticated,
}) => {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  // Clear legacy bypass so login overlay is always required on cold launch
  useEffect(() => {
    try {
      localStorage.removeItem('bulbul_saved_device_auth');
      localStorage.removeItem('bulbul_face_id_enabled');
    } catch {
      // ignore
    }
  }, []);

  // Close saved credentials dropdown on outside click/tap or Escape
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

  const handleDeleteSavedLogin = (
    e: React.MouseEvent,
    key: string
  ) => {
    e.stopPropagation();
    const updated = removeSavedDeviceLogin(key);
    setSavedLogins(updated);
    if (updated.length === 0) {
      setIsSavedDropdownOpen(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const enteredPwd = password.trim();

    if (!enteredPwd) {
      setError('Please enter your password.');
      return;
    }

    setIsSavedDropdownOpen(false);
    setIsSubmitting(true);
    setError(null);
    onDismissExternalError?.();

    const authResult = authenticateAppUser({
      identifier,
      password: enteredPwd,
      shops,
      users,
    });

    if (authResult.ok && authResult.session) {
      let sessionToApply = authResult.session;
      const loginEmail =
        (sessionToApply.email && sessionToApply.email.includes('@')
          ? sessionToApply.email
          : identifier.trim().includes('@')
          ? identifier.trim()
          : '') || '';

      if (loginEmail && enteredPwd.length >= 6) {
        try {
          const fbRes = await syncFirebaseAuthOnLogin(
            loginEmail,
            enteredPwd,
            sessionToApply.name
          );
          if (fbRes.uid) {
            sessionToApply = { ...sessionToApply, firebaseUid: fbRes.uid };
          }
        } catch {
          // Non-blocking: app RBAC login continues cleanly even offline
        }
      }

      if (rememberCredentials && identifier.trim()) {
        const updated = upsertSavedDeviceLogin({
          identifier: identifier.trim(),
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
      setError(authResult.error || 'Invalid credentials or account deactivated.');
      setPassword('');
      setIsSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    onDismissExternalError?.();
    setIsGoogleLoading(true);
    try {
      const googleUser = await signInWithGooglePopup();
      const authResult = authenticateByGoogleEmail({
        email: googleUser.email,
        displayName: googleUser.displayName,
        firebaseUid: googleUser.uid,
        shops,
        users,
      });

      if (authResult.ok && authResult.session) {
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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 p-3 sm:p-4 select-none overflow-y-auto"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 16px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 16px)',
      }}
    >
      {/* Top-Right App Install Button (auto-hides once installed on this device) */}
      <div
        className="fixed right-3 sm:right-5 z-[60]"
        style={{ top: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <PWAInstallButton variant="overlay" />
      </div>

      <div className="w-full max-w-sm sm:max-w-md bg-slate-900/95 backdrop-blur-xl border border-slate-700/80 shadow-2xl rounded-3xl p-6 sm:p-8 text-white relative my-auto animate-in fade-in zoom-in-95 duration-200">
        {/* Decorative background glow clipped cleanly inside card bounds */}
        <div className="absolute inset-0 overflow-hidden rounded-3xl pointer-events-none">
          <div className="absolute -top-24 -right-24 w-48 h-48 bg-blue-600/20 rounded-full blur-3xl" />
          <div className="absolute -bottom-24 -left-24 w-48 h-48 bg-indigo-600/20 rounded-full blur-3xl" />
        </div>

        {/* Header Branding - App Level (Quick BILL-2) */}
        <div className="text-center mb-6 relative">
          <div className="w-20 h-20 mx-auto mb-3 rounded-2xl bg-[#081838] flex items-center justify-center shadow-xl shadow-blue-950/50 border-2 border-blue-400/40 overflow-hidden">
            <img
              src="/quick-bill-logo.png"
              alt="Quick BILL-2 Logo"
              className="w-full h-full object-contain"
            />
          </div>

          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            Quick BILL-2
          </h2>
          <p className="text-xs text-blue-200/80 mt-1 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Multi-Shop Isolated Cloud POS &amp; Role Access</span>
          </p>
        </div>

        {/* Email / Username + Password Form */}
        <form onSubmit={handleSubmit} className="space-y-4 relative">
          <div ref={identifierContainerRef} className="relative">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-blue-400" />
                <span>Email / Staff Username</span>
              </label>
              {savedLogins.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsSavedDropdownOpen((prev) => !prev)}
                  className="text-[11px] font-semibold text-blue-300 hover:text-blue-200 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <UserCheck className="w-3 h-3" />
                  <span>Saved ({savedLogins.length})</span>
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
                } py-3 bg-slate-950/80 border border-slate-700 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all`}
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
              <div className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-slate-950 border border-slate-700 rounded-xl shadow-2xl shadow-black/60 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <span>Saved Accounts on This Device</span>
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
                        <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 truncate">
                          {item.displayName && (
                            <span className="truncate">{item.displayName}</span>
                          )}
                          {item.roleLabel && (
                            <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-semibold shrink-0">
                              {item.roleLabel}
                            </span>
                          )}
                          <span className="text-slate-500 font-mono shrink-0">
                            ••••••
                          </span>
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
            <label className="block text-xs font-bold text-slate-300 mb-1.5 flex items-center gap-1.5">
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
                className="w-full pl-4 pr-11 py-3 bg-slate-950/80 border border-slate-700 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all font-mono tracking-wide"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 transition-colors cursor-pointer"
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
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
            <span>Save email &amp; password on this device (Autofill)</span>
          </label>

          {displayError && (
            <div
              className={`p-3.5 rounded-xl flex items-start gap-2.5 text-xs leading-relaxed animate-in fade-in duration-200 border ${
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
              <div className="space-y-1">
                {isLicenseExpiredMsg && (
                  <div className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                    Licence Expired / লাইসেন্স মেয়াদ শেষ
                  </div>
                )}
                <div className="font-medium">{displayError}</div>
                {isLicenseExpiredMsg && (
                  <div className="text-[11px] text-amber-200/90">
                    দোকানের সব হিসাব ও ডেটা সুরক্ষিত আছে। পুনরায় চালু করতে Super Admin-এর কাছ থেকে নতুন দিন (Days) রিনিউ করুন।
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || isGoogleLoading}
            className="w-full py-3 px-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 active:scale-[0.99] text-white text-sm font-bold rounded-xl shadow-lg shadow-blue-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Lock className="w-4 h-4" />
            <span>{isSubmitting ? 'Signing In...' : 'Sign In'}</span>
            <ArrowRight className="w-4 h-4 ml-0.5" />
          </button>
        </form>

        <div className="my-4 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-800" />
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">or</span>
          <div className="h-px flex-1 bg-slate-800" />
        </div>

        <button
          type="button"
          onClick={handleGoogleSignIn}
          disabled={isSubmitting || isGoogleLoading}
          className="w-full py-2.5 px-4 bg-white hover:bg-slate-100 active:scale-[0.99] text-slate-900 text-xs sm:text-sm font-bold rounded-xl shadow-md transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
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
          <span>{isGoogleLoading ? 'Connecting Google...' : 'Continue with Google (Assigned Email)'}</span>
        </button>

        {/* Role Access Notice */}
        <div className="mt-5 pt-3.5 border-t border-slate-800/80 text-center space-y-1">
          <p className="text-[11px] text-slate-400">
            Super Admin, Shop Admin &amp; Shop Staff login with role-based shop isolation.
          </p>
          <p className="text-[10px] text-slate-500">
            {shops.length} active {shops.length === 1 ? 'shop' : 'shops'} configured • Firebase Auth &amp; Per-Shop Isolation Enabled
          </p>
        </div>
      </div>
    </div>
  );
};
