import React from 'react';
import {
  X,
  Share2,
  PlusSquare,
  Smartphone,
  CheckCircle2,
  Sparkles,
  ExternalLink,
  ChevronRight,
} from 'lucide-react';
import { Language } from '../utils/i18n';

interface IosInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  language?: Language;
}

export const IosInstallGuideModal: React.FC<IosInstallGuideModalProps> = ({
  isOpen,
  onClose,
  language = 'en',
}) => {
  if (!isOpen) return null;

  const isBn = language === 'bn';

  return (
    <div className="fixed inset-0 z-[95] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overscroll-contain">
      <div className="bg-slate-900 border border-slate-700 rounded-3xl shadow-2xl max-w-lg w-full text-white p-5 sm:p-6 space-y-5 animate-in fade-in zoom-in-95 my-auto">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#081838] flex items-center justify-center shadow-lg shadow-blue-500/20 overflow-hidden border border-slate-700">
              <img
                src="/quick-bill-logo.png"
                alt="Quick BILL-2"
                className="w-12 h-12 object-cover"
              />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                <span>{isBn ? 'iPhone-এ ফুলস্ক্রিন অ্যাপ ইনস্টল করুন' : 'Install Standalone App on iPhone'}</span>
                <span className="text-[10px] bg-blue-500/30 text-blue-300 border border-blue-400/40 px-2 py-0.5 rounded-full font-bold">
                  iOS PWA
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                {isBn
                  ? 'Safari ব্রাউজার বার ছাড়া আসল অ্যাপের মতো সরাসরি ফুল স্ক্রিনে চালান'
                  : 'Run as a standalone native app with no Safari address bar or bottom link bars'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Feature Highlight Pill */}
        <div className="bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-2xl flex items-center gap-2.5 text-xs text-emerald-300">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            {isBn
              ? 'হোম স্ক্রিন থেকে ওপেন করলে সাফারির কোনো লিংক বা ব্যাক বার আসবে না, সরাসরি ডিরেক্ট অ্যাপ ওপেন হবে।'
              : 'Once installed, opening from home screen hides all Safari navigation and URL bars completely.'}
          </span>
        </div>

        {/* 3 Easy Steps */}
        <div className="space-y-3.5 text-xs">
          {/* Step 1 */}
          <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-3.5 flex items-start gap-3.5">
            <div className="w-7 h-7 rounded-full bg-blue-600 text-white font-black flex items-center justify-center text-xs shrink-0 shadow-xs">
              {isBn ? '১' : '1'}
            </div>
            <div className="flex-1 space-y-1">
              <div className="font-bold text-slate-200 text-sm flex items-center gap-2">
                <span>{isBn ? 'Safari-র শেয়ার আইকনে চাপ দিন' : 'Tap Safari Share Button'}</span>
                <span className="inline-flex items-center gap-1 bg-slate-700 px-2 py-0.5 rounded text-[11px] font-mono text-blue-300">
                  <Share2 className="w-3.5 h-3.5 text-blue-400" /> Share
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed text-[11.5px]">
                {isBn
                  ? 'iPhone Safari ব্রাউজারের নিচে বা উপরে থাকা শেয়ার আইকনটিতে (তীরের চিহ্ন) ক্লিক করুন।'
                  : 'In your iPhone Safari browser, tap the Share icon at the bottom of the screen.'}
              </p>
            </div>
          </div>

          {/* Step 2 */}
          <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-3.5 flex items-start gap-3.5">
            <div className="w-7 h-7 rounded-full bg-indigo-600 text-white font-black flex items-center justify-center text-xs shrink-0 shadow-xs">
              {isBn ? '২' : '2'}
            </div>
            <div className="flex-1 space-y-1">
              <div className="font-bold text-slate-200 text-sm flex items-center gap-2">
                <span>{isBn ? '"Add to Home Screen" সিলেক্ট করুন' : 'Select "Add to Home Screen"'}</span>
                <span className="inline-flex items-center gap-1 bg-slate-700 px-2 py-0.5 rounded text-[11px] font-mono text-emerald-300">
                  <PlusSquare className="w-3.5 h-3.5 text-emerald-400" /> + Add
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed text-[11.5px]">
                {isBn
                  ? 'শেয়ার অপশন স্ক্রোল করে "Add to Home Screen" (বা বাংলায় "হোম স্ক্রিনে যোগ করুন") বাটনে চাপুন।'
                  : 'Scroll down the share menu options and tap "Add to Home Screen".'}
              </p>
            </div>
          </div>

          {/* Step 3 */}
          <div className="bg-slate-800/80 border border-slate-700/80 rounded-2xl p-3.5 flex items-start gap-3.5">
            <div className="w-7 h-7 rounded-full bg-emerald-600 text-white font-black flex items-center justify-center text-xs shrink-0 shadow-xs">
              {isBn ? '৩' : '3'}
            </div>
            <div className="flex-1 space-y-1">
              <div className="font-bold text-slate-200 text-sm flex items-center gap-2">
                <span>{isBn ? 'উপরে "Add" চাপুন' : 'Tap "Add" at Top Right'}</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <p className="text-slate-400 leading-relaxed text-[11.5px]">
                {isBn
                  ? 'উপরে ডানে "Add" বাটনে ক্লিক করুন। আপনার মোবাইলের স্ক্রিনে "Quick BILL-2" আইকন তৈরি হয়ে যাবে।'
                  : 'Tap "Add" in top-right corner. The Quick BILL-2 icon will appear on your iPhone screen.'}
              </p>
            </div>
          </div>
        </div>

        {/* Action Button */}
        <div className="pt-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-sm shadow-lg shadow-blue-600/30 cursor-pointer flex items-center justify-center gap-2 transition-all active:scale-98"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isBn ? 'বুঝেছি, ঠিক আছে' : 'Got it, Close Guide'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
