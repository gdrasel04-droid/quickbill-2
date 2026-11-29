import React, { useState, useEffect, useRef } from 'react';
import { Sparkles, AlertCircle, HelpCircle, Check, X, ShieldAlert } from 'lucide-react';

import { getStoredLanguage, Language } from '../utils/i18n';

export type RSDialogType = 'alert' | 'confirm' | 'prompt';

export interface RSDialogOptions {
  type: RSDialogType;
  title?: string;
  message: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
  cancelText?: string;
  isDestructive?: boolean;
  resolve: (value: any) => void;
}

// Global event bus for dialogs so any module can trigger RS-Studio dialogs
type DialogListener = (options: RSDialogOptions | null) => void;
let activeListener: DialogListener | null = null;

export const showRSDialog = (options: Omit<RSDialogOptions, 'resolve'>): Promise<any> => {
  return new Promise((resolve) => {
    if (activeListener) {
      activeListener({
        ...options,
        title: options.title || 'RS-Studio',
        resolve,
      });
    } else {
      // Fallback
      resolve(options.type === 'confirm' ? true : options.type === 'prompt' ? '' : undefined);
    }
  });
};

export const rsAlert = (message: string, title = 'RS-Studio'): Promise<void> => {
  const isBn = getStoredLanguage() === 'bn';
  return showRSDialog({
    type: 'alert',
    title,
    message,
    confirmText: isBn ? 'ঠিক আছে' : 'OK',
  });
};

export const rsConfirm = (
  message: string,
  title = 'RS-Studio',
  isDestructive = false
): Promise<boolean> => {
  const isBn = getStoredLanguage() === 'bn';
  return showRSDialog({
    type: 'confirm',
    title,
    message,
    confirmText: isBn ? 'হ্যাঁ, নিশ্চিত' : 'Confirm',
    cancelText: isBn ? 'বাতিল' : 'Cancel',
    isDestructive,
  });
};

export const rsPrompt = (options: {
  message: string;
  title?: string;
  defaultValue?: string;
  placeholder?: string;
}): Promise<string | null> => {
  const isBn = getStoredLanguage() === 'bn';
  return showRSDialog({
    type: 'prompt',
    title: options.title || 'RS-Studio',
    message: options.message,
    defaultValue: options.defaultValue || '',
    placeholder: options.placeholder || (isBn ? 'এখানে লিখুন...' : 'Type here...'),
    confirmText: isBn ? 'নিশ্চিত করুন' : 'Submit',
    cancelText: isBn ? 'বাতিল' : 'Cancel',
  });
};

/**
 * Global RSDialogContainer Component.
 * Mount this once inside App.tsx.
 * Also intercepts native window.alert, window.confirm, window.prompt so browser domain "ai.studio says" never appears!
 */
export const RSDialogContainer: React.FC<{ language?: Language }> = ({ language }) => {
  const [currentDialog, setCurrentDialog] = useState<RSDialogOptions | null>(null);
  const [inputValue, setInputValue] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    activeListener = (dialog) => {
      setCurrentDialog(dialog);
      if (dialog && dialog.type === 'prompt') {
        setInputValue(dialog.defaultValue || '');
        setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 50);
      }
    };

    // Override browser native alert, confirm, prompt to prevent "ai.studio says"
    const originalAlert = window.alert;
    const originalConfirm = window.confirm;
    const originalPrompt = window.prompt;

    window.alert = (msg?: any) => {
      rsAlert(String(msg || ''));
    };

    window.confirm = (msg?: any) => {
      // Note: native confirm is synchronous, but we handle via async RS-Studio modal
      rsConfirm(String(msg || ''));
      return true;
    };

    window.prompt = (msg?: any, _defaultText?: any) => {
      rsPrompt({ message: String(msg || ''), defaultValue: String(_defaultText || '') });
      return null;
    };

    return () => {
      activeListener = null;
      window.alert = originalAlert;
      window.confirm = originalConfirm;
      window.prompt = originalPrompt;
    };
  }, []);

  // Keyboard navigation: Enter to confirm, Escape to cancel
  useEffect(() => {
    if (!currentDialog) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCancel();
      } else if (e.key === 'Enter' && currentDialog.type !== 'prompt') {
        e.preventDefault();
        handleConfirm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentDialog, inputValue]);

  if (!currentDialog) return null;

  const handleConfirm = () => {
    const dialog = currentDialog;
    setCurrentDialog(null);
    if (dialog.type === 'prompt') {
      dialog.resolve(inputValue.trim());
    } else if (dialog.type === 'confirm') {
      dialog.resolve(true);
    } else {
      dialog.resolve(undefined);
    }
  };

  const handleCancel = () => {
    const dialog = currentDialog;
    setCurrentDialog(null);
    if (dialog.type === 'confirm') {
      dialog.resolve(false);
    } else if (dialog.type === 'prompt') {
      dialog.resolve(null);
    } else {
      dialog.resolve(undefined);
    }
  };

  const isBn = (language ?? getStoredLanguage()) === 'bn';

  return (
    <div className="fixed inset-0 z-[9999] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden transform transition-all scale-100 animate-in zoom-in-95 duration-150">
        {/* Header with RS-Studio branding */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white px-5 py-3.5 flex items-center justify-between border-b border-indigo-900/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white shadow-xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-black tracking-wide text-white uppercase">
                  RS-Studio
                </span>
                <span className="text-[10px] bg-blue-500/30 text-blue-200 font-bold px-1.5 py-0.2 rounded border border-blue-400/30">
                  SYSTEM
                </span>
              </div>
              <div className="text-[11px] text-slate-300 font-medium">
                {currentDialog.title && currentDialog.title !== 'RS-Studio'
                  ? currentDialog.title
                  : isBn
                  ? 'অফিসিয়াল সিস্টেম নোটিফিকেশন'
                  : 'Official System Notification'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                currentDialog.isDestructive
                  ? 'bg-rose-100 text-rose-600'
                  : currentDialog.type === 'confirm'
                  ? 'bg-amber-100 text-amber-700'
                  : currentDialog.type === 'prompt'
                  ? 'bg-blue-100 text-blue-700'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {currentDialog.isDestructive ? (
                <ShieldAlert className="w-5 h-5" />
              ) : currentDialog.type === 'confirm' ? (
                <HelpCircle className="w-5 h-5" />
              ) : currentDialog.type === 'prompt' ? (
                <Sparkles className="w-5 h-5" />
              ) : (
                <AlertCircle className="w-5 h-5" />
              )}
            </div>

            <div className="flex-1">
              <p className="text-xs sm:text-sm text-slate-700 font-semibold leading-relaxed whitespace-pre-line">
                {currentDialog.message}
              </p>
            </div>
          </div>

          {/* Prompt Input Field */}
          {currentDialog.type === 'prompt' && (
            <div className="pt-1">
              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleConfirm();
                  }
                }}
                placeholder={currentDialog.placeholder || (isBn ? 'এখানে লিখুন...' : 'Type here...')}
                className="w-full text-xs sm:text-sm font-semibold rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-slate-50 focus:bg-white transition-all text-slate-900 shadow-xs"
              />
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            {(currentDialog.type === 'confirm' || currentDialog.type === 'prompt') && (
              <button
                type="button"
                onClick={handleCancel}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 transition-all cursor-pointer"
              >
                {currentDialog.cancelText || (isBn ? 'বাতিল' : 'Cancel')}
              </button>
            )}

            <button
              type="button"
              onClick={handleConfirm}
              className={`px-5 py-2 rounded-xl text-xs font-bold text-white shadow-sm transition-all cursor-pointer flex items-center gap-1.5 ${
                currentDialog.isDestructive
                  ? 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/25'
                  : 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/25'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>{currentDialog.confirmText || (isBn ? 'ঠিক আছে' : 'OK')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
