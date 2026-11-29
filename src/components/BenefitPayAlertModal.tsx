import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Clock, Landmark, Smartphone, X } from 'lucide-react';
import { BankAccount, PaymentMethod } from '../types';
import { formatCurrency } from '../utils/helpers';
import { Language } from '../utils/i18n';
import {
  formatBankAccountLabel,
  getActiveBankAccounts,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  isPendingSettlementPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';

interface BankRoutingSelectorProps {
  paymentMethod: PaymentMethod | string;
  bankAccounts?: BankAccount[];
  selectedBankId: string;
  onSelectBankId: (bankId: string) => void;
  language?: Language;
  compact?: boolean;
}

export const BankRoutingSelector: React.FC<BankRoutingSelectorProps> = ({
  paymentMethod,
  bankAccounts = [],
  selectedBankId,
  onSelectBankId,
  language = 'en',
  compact = false,
}) => {
  const isBn = language === 'bn';
  if (!isBankLinkedPaymentMethod(paymentMethod)) return null;

  const activeBanks = getActiveBankAccounts(bankAccounts);
  const resolved = resolvePreferredBankForPayment(bankAccounts, paymentMethod, selectedBankId);
  const effectiveId = selectedBankId || resolved?.id || '';
  const isBenefitPay = isBenefitPayPaymentMethod(paymentMethod);
  const isPending = isPendingSettlementPaymentMethod(paymentMethod);

  return (
    <div
      className={`rounded-xl border ${compact ? 'p-2' : 'p-2.5'} space-y-1.5 ${
        isBenefitPay
          ? 'bg-emerald-50/90 border-emerald-200 text-emerald-950'
          : isPending
          ? 'bg-amber-50/90 border-amber-200 text-amber-950'
          : 'bg-blue-50/80 border-blue-200 text-blue-950'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-bold flex items-center gap-1.5">
          {isBenefitPay ? (
            <Smartphone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          ) : (
            <Landmark className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          )}
          <span>
            {isBenefitPay
              ? isBn
                ? 'BenefitPay রিসিভিং ব্যাংক অ্যাকাউন্ট'
                : 'BenefitPay Receiving Bank Account'
              : isPending
              ? isBn
                ? 'প্রত্যাশিত সেটেলমেন্ট ব্যাংক'
                : 'Expected Settlement Bank Account'
              : isBn
              ? 'ব্যাংক অ্যাকাউন্ট নির্বাচন'
              : 'Receiving Bank Account'}
          </span>
        </label>
        <span
          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
            isBenefitPay
              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
              : isPending
              ? 'bg-amber-100 text-amber-800 border border-amber-300'
              : 'bg-blue-100 text-blue-800 border border-blue-300'
          }`}
        >
          {isBenefitPay
            ? isBn
              ? 'তাৎক্ষণিক ব্যাংকে জমা'
              : 'Instant Bank Credit'
            : isPending
            ? isBn
              ? 'পেন্ডিং সেটেলমেন্ট'
              : 'Pending Settlement'
            : 'Bank'}
        </span>
      </div>

      {activeBanks.length > 0 ? (
        <select
          value={effectiveId}
          onChange={(e) => onSelectBankId(e.target.value)}
          className="w-full text-xs font-semibold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
        >
          {activeBanks.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {formatBankAccountLabel(acc)}
              {acc.channelTag ? ` (${acc.channelTag})` : ''}
              {acc.isDefault ? ' ★ Default' : ''}
            </option>
          ))}
        </select>
      ) : (
        <div className="text-[11px] font-medium px-2 py-1.5 bg-white/80 rounded-lg border border-slate-200 text-slate-700">
          {isBn
            ? 'কোনো ব্যাংক অ্যাকাউন্ট সেট করা নেই — Cash & Bank থেকে ব্যাংক অ্যাকাউন্ট যোগ করতে পারেন।'
            : 'No bank account added yet — deposits will route to General Bank (add banks in Cash & Bank).'}
        </div>
      )}

      <div className="text-[10.5px] leading-snug flex items-start gap-1.5">
        {isBenefitPay ? (
          <>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              {isBn
                ? `জমা হওয়ার সাথে সাথে নির্বাচিত ব্যাংক ব্যালেন্স, Cash & Bank ও Day Book-এ যুক্ত হবে।`
                : `Added immediately to ${resolved ? formatBankAccountLabel(resolved) : 'Bank Balance'}, Cash & Bank, and Day Book.`}
            </span>
          </>
        ) : isPending ? (
          <>
            <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
            <span>
              {isBn
                ? 'Cash & Bank > Pending Settlements-এ পেন্ডিং থাকবে, ব্যাংক সেটেলমেন্ট কনফার্ম করলে ব্যাংকে যোগ হবে।'
                : 'Held in Pending Settlements until settled into a bank account inside Cash & Bank.'}
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
};

interface BenefitPayConfirmModalProps {
  isOpen: boolean;
  amount: number;
  currency: string;
  bankAccounts: BankAccount[];
  initialBankId?: string;
  contextLabel?: string;
  language?: Language;
  onConfirm: (selectedBankId: string) => void;
  onCancel: () => void;
}

export const BenefitPayConfirmModal: React.FC<BenefitPayConfirmModalProps> = ({
  isOpen,
  amount,
  currency,
  bankAccounts,
  initialBankId,
  contextLabel,
  language = 'en',
  onConfirm,
  onCancel,
}) => {
  const isBn = language === 'bn';
  const activeBanks = getActiveBankAccounts(bankAccounts);
  const preferred = resolvePreferredBankForPayment(bankAccounts, 'BenefitPay', initialBankId);
  const [chosenBankId, setChosenBankId] = useState<string>(initialBankId || preferred?.id || '');

  useEffect(() => {
    if (isOpen) {
      const nextPref = resolvePreferredBankForPayment(bankAccounts, 'BenefitPay', initialBankId);
      setChosenBankId(initialBankId || nextPref?.id || '');
    }
  }, [isOpen, initialBankId, bankAccounts]);

  if (!isOpen || typeof document === 'undefined') return null;

  const chosenBank =
    activeBanks.find((b) => b.id === chosenBankId) ||
    bankAccounts.find((b) => b.id === chosenBankId) ||
    preferred;

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-emerald-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-700 to-teal-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/15">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black">
                {isBn ? 'BenefitPay ব্যাংক ডিপোজিট নিশ্চিতকরণ' : 'BenefitPay Bank Routing Alert'}
              </h3>
              <p className="text-[11px] text-emerald-100">
                {isBn ? 'ব্যাংক অ্যাকাউন্টে তাৎক্ষণিক জমা নিশ্চিত করুন' : 'Confirm receiving bank account for instant deposit'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold text-emerald-800 uppercase">
                {contextLabel || (isBn ? 'BenefitPay পেমেন্ট' : 'BenefitPay Deposit Amount')}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5">
                {isBn ? 'তাৎক্ষণিক ব্যাংক ব্যালেন্সে যোগ হবে' : 'Immediate Bank Balance + Day Book Sync'}
              </div>
            </div>
            <div className="text-lg font-black font-mono text-emerald-900">
              {formatCurrency(amount, currency)}
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-800 mb-1.5">
              {isBn ? 'কোন ব্যাংক অ্যাকাউন্টে টাকা জমা হবে নির্বাচন করুন:' : 'Select Receiving Bank Account:'}
            </label>
            {activeBanks.length > 0 ? (
              <select
                value={chosenBankId}
                onChange={(e) => setChosenBankId(e.target.value)}
                className="w-full px-3 py-2.5 text-xs font-bold bg-white border-2 border-emerald-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
              >
                {activeBanks.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {formatBankAccountLabel(acc)}
                    {acc.channelTag ? ` · ${acc.channelTag}` : ''}
                    {acc.isDefault ? ' ★ Default' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  {isBn
                    ? 'কোনো ব্যাংক অ্যাকাউন্ট তৈরি করা হয়নি। General Bank ব্যালেন্সে যোগ হবে।'
                    : 'No bank accounts configured yet. This deposit will be recorded under General Bank Balance. You can add bank accounts in Cash & Bank.'}
                </div>
              </div>
            )}
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500">{isBn ? 'নির্বাচিত ব্যাংক:' : 'Target Bank:'}</span>
              <span className="font-bold text-slate-900">
                {chosenBank ? formatBankAccountLabel(chosenBank) : 'General Bank Balance'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">{isBn ? 'সিঙ্ক স্ট্যাটাস:' : 'Live Sync:'}</span>
              <span className="font-bold text-emerald-700">Cash &amp; Bank + Day Book ✓</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={() => onConfirm(chosenBankId)}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isBn ? 'নিশ্চিত ও ব্যাংকে জমা করুন' : 'Confirm & Deposit to Bank'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
