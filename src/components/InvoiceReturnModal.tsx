import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  CreditCard,
  PackageCheck,
  RotateCcw,
  Wallet,
  X,
} from 'lucide-react';
import {
  Invoice,
  InvoiceReturnCancelRefundPayload,
  PaymentMethod,
} from '../types';
import { formatCurrency } from '../utils/helpers';
import { isExclusiveVatInvoice } from '../utils/calculations';
import { Language } from '../utils/i18n';

interface InvoiceReturnModalProps {
  invoice: Invoice;
  currency: string;
  language?: Language;
  initialActionType?: 'return' | 'cancel' | 'refund';
  onClose: () => void;
  onConfirm: (payload: InvoiceReturnCancelRefundPayload) => void | Promise<void>;
}

interface ItemReturnSelection {
  selected: boolean;
  quantity: number;
  imeis: string[];
}

const REFUND_METHODS: PaymentMethod[] = [
  'Cash',
  'BenefitPay',
  'Card',
  'Bank Transfer',
  'Online',
  'Customer Advance',
];

export const InvoiceReturnModal: React.FC<InvoiceReturnModalProps> = ({
  invoice,
  currency,
  language = 'en',
  initialActionType = 'return',
  onClose,
  onConfirm,
}) => {
  const isBn = language === 'bn';
  const items = invoice.items || [];

  const originalPaid = useMemo(() => {
    if (typeof invoice.originalPaidAmount === 'number') {
      return Math.max(0, invoice.originalPaidAmount);
    }
    if (invoice.paymentStatus === 'Due') return 0;
    if (invoice.paymentStatus === 'Paid') {
      return Number(invoice.paidAmount) > 0
        ? Number(invoice.paidAmount)
        : Number(invoice.total) || 0;
    }
    return Math.max(0, Number(invoice.paidAmount) || 0);
  }, [invoice]);

  const remainingRefundablePaid = useMemo(() => {
    const currentPaid =
      invoice.paymentStatus === 'Due'
        ? 0
        : invoice.paymentStatus === 'Paid'
        ? Number(invoice.paidAmount) > 0
          ? Number(invoice.paidAmount)
          : Number(invoice.total) || 0
        : Math.max(0, Number(invoice.paidAmount) || 0);
    return +Math.max(0, currentPaid).toFixed(3);
  }, [invoice]);

  const [actionType, setActionType] = useState<'return' | 'cancel' | 'refund'>(initialActionType);
  const [selections, setSelections] = useState<ItemReturnSelection[]>(() =>
    items.map((it) => ({
      selected: true,
      quantity: Math.max(1, Number(it.quantity) || 1),
      imeis: [...(it.imeis || [])],
    }))
  );
  const [restoreStock, setRestoreStock] = useState<boolean>(initialActionType !== 'refund');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>(() => {
    const pm = invoice.paymentMethod;
    if (pm && REFUND_METHODS.includes(pm)) return pm;
    return 'Cash';
  });
  const [reason, setReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const computedItemsRefund = useMemo(() => {
    if (remainingRefundablePaid <= 0) return 0;
    if (actionType === 'cancel') {
      return +Math.min(remainingRefundablePaid, invoice.total).toFixed(3);
    }
    if (actionType === 'refund') {
      return remainingRefundablePaid;
    }
    let rawSum = 0;
    items.forEach((it, idx) => {
      const sel = selections[idx];
      if (!sel || !sel.selected || sel.quantity <= 0) return;
      const qty = Math.max(1, Number(it.quantity) || 1);
      const returnQty = Math.min(qty, Math.max(1, sel.quantity));
      const unitLine = (Number(it.lineTotal) || 0) / qty;
      rawSum += unitLine * returnQty;
    });
    const subtotalRatio =
      invoice.subtotal > 0 ? Math.min(1, rawSum / invoice.subtotal) : 0;
    const exclusiveTaxPortion = isExclusiveVatInvoice(invoice)
      ? (Number(invoice.tax) || 0) * subtotalRatio
      : 0;
    const adjusted = Math.max(
      0,
      rawSum -
        (Number(invoice.discount) || 0) * subtotalRatio +
        exclusiveTaxPortion
    );
    return +Math.min(adjusted, remainingRefundablePaid).toFixed(3);
  }, [actionType, items, selections, invoice, remainingRefundablePaid]);

  const [customRefundAmount, setCustomRefundAmount] = useState<string>(() =>
    remainingRefundablePaid.toFixed(3)
  );
  const [refundManuallyEdited, setRefundManuallyEdited] = useState<boolean>(false);

  const effectiveRefundAmount = useMemo(() => {
    const val = refundManuallyEdited
      ? Math.max(0, parseFloat(customRefundAmount) || 0)
      : computedItemsRefund;
    return +Math.min(val, remainingRefundablePaid).toFixed(3);
  }, [refundManuallyEdited, customRefundAmount, computedItemsRefund, remainingRefundablePaid]);

  const handleActionTabChange = (nextType: 'return' | 'cancel' | 'refund') => {
    setActionType(nextType);
    setRefundManuallyEdited(false);
    if (nextType === 'cancel') {
      setRestoreStock(true);
      setSelections(
        items.map((it) => ({
          selected: true,
          quantity: Math.max(1, Number(it.quantity) || 1),
          imeis: [...(it.imeis || [])],
        }))
      );
    } else if (nextType === 'refund') {
      setRestoreStock(false);
    } else {
      setRestoreStock(true);
    }
  };

  const toggleItemSelected = (idx: number) => {
    setRefundManuallyEdited(false);
    setSelections((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, selected: !s.selected } : s))
    );
  };

  const updateItemQty = (idx: number, nextQtyRaw: number) => {
    const item = items[idx];
    if (!item) return;
    const maxQty = Math.max(1, Number(item.quantity) || 1);
    const clamped = Math.max(1, Math.min(maxQty, Math.floor(nextQtyRaw || 1)));
    setRefundManuallyEdited(false);
    setSelections((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        const nextImeis =
          (item.imeis || []).length > 0
            ? s.imeis.slice(0, clamped).length === clamped
              ? s.imeis.slice(0, clamped)
              : (item.imeis || []).slice(0, clamped)
            : [];
        return {
          ...s,
          selected: true,
          quantity: clamped,
          imeis: nextImeis,
        };
      })
    );
  };

  const toggleImei = (idx: number, imei: string) => {
    setRefundManuallyEdited(false);
    setSelections((prev) =>
      prev.map((s, i) => {
        if (i !== idx) return s;
        const exists = s.imeis.includes(imei);
        const nextImeis = exists ? s.imeis.filter((x) => x !== imei) : [...s.imeis, imei];
        return {
          ...s,
          selected: nextImeis.length > 0,
          quantity: Math.max(1, nextImeis.length),
          imeis: nextImeis,
        };
      })
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const returnedItems: InvoiceReturnCancelRefundPayload['returnedItems'] = [];

    if (actionType === 'cancel') {
      items.forEach((it, idx) => {
        const qty = Math.max(1, Number(it.quantity) || 1);
        returnedItems.push({
          itemIndex: idx,
          productId: it.productId,
          productName: it.productName,
          quantity: qty,
          imeis: [...(it.imeis || [])],
          refundAmount: +(Number(it.lineTotal) || 0).toFixed(3),
        });
      });
    } else if (actionType === 'return') {
      items.forEach((it, idx) => {
        const sel = selections[idx];
        if (!sel || !sel.selected || sel.quantity <= 0) return;
        const qty = Math.max(1, Number(it.quantity) || 1);
        const retQty = Math.min(qty, Math.max(1, sel.quantity));
        const unitLine = (Number(it.lineTotal) || 0) / qty;
        returnedItems.push({
          itemIndex: idx,
          productId: it.productId,
          productName: it.productName,
          quantity: retQty,
          imeis:
            (it.imeis || []).length > 0
              ? sel.imeis.length > 0
                ? sel.imeis.slice(0, retQty)
                : (it.imeis || []).slice(0, retQty)
              : [],
          refundAmount: +(unitLine * retQty).toFixed(3),
        });
      });

      if (returnedItems.length === 0) return;
    }

    setIsSubmitting(true);
    try {
      await onConfirm({
        invoiceId: invoice.id,
        actionType,
        restoreStock: actionType === 'refund' ? restoreStock : restoreStock,
        refundAmount: effectiveRefundAmount,
        refundMethod,
        reason: reason.trim() || undefined,
        returnedItems,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const hasAnySelectedReturn =
    actionType !== 'return' || selections.some((s) => s.selected && s.quantity > 0);

  return (
    <div
      className="fixed inset-0 z-[95] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto animate-in zoom-in-95"
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-300 shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black tracking-tight truncate">
                {isBn
                  ? `রিটার্ন / ক্যান্সেল / রিফান্ড — #${invoice.id}`
                  : `Return / Cancel / Refund — #${invoice.id}`}
              </h3>
              <p className="text-[11px] text-slate-300 truncate">
                {invoice.customerName || 'Walk-in Customer'} • Bill:{' '}
                <strong className="text-white font-mono">
                  {formatCurrency(invoice.total, currency)}
                </strong>{' '}
                • Paid:{' '}
                <strong className="text-emerald-300 font-mono">
                  {formatCurrency(remainingRefundablePaid, currency)}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Action Type Selector */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleActionTabChange('return')}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                actionType === 'return'
                  ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-500/20 text-blue-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black">
                <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                <span>{isBn ? 'আইটেম রিটার্ন' : 'Return Items'}</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                {isBn ? 'আংশিক বা সম্পূর্ণ পণ্য ফেরত' : 'Partial or full item return'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleActionTabChange('cancel')}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                actionType === 'cancel'
                  ? 'bg-rose-50 border-rose-500 ring-2 ring-rose-500/20 text-rose-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Ban className="w-3.5 h-3.5 text-rose-600" />
                <span>{isBn ? 'বিল ক্যান্সেল' : 'Cancel Invoice'}</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                {isBn ? 'সম্পূর্ণ ইনভয়েস বাতিল ও স্টক ফেরত' : 'Void invoice & revert all'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleActionTabChange('refund')}
              className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                actionType === 'refund'
                  ? 'bg-amber-50 border-amber-500 ring-2 ring-amber-500/20 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Wallet className="w-3.5 h-3.5 text-amber-600" />
                <span>{isBn ? 'টাকা রিফান্ড' : 'Refund Only'}</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                {isBn ? 'আংশিক বা সম্পূর্ণ টাকা ফেরত' : 'Cash, bank or advance refund'}
              </div>
            </button>
          </div>

          {/* Item Selection (for Return) */}
          {actionType === 'return' && items.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                {isBn ? 'ফেরত নেওয়ার আইটেম সিলেক্ট করুন:' : 'Select Items to Return:'}
              </div>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                {items.map((it, idx) => {
                  const sel = selections[idx] || {
                    selected: false,
                    quantity: 1,
                    imeis: [],
                  };
                  const maxQty = Math.max(1, Number(it.quantity) || 1);
                  const unitPrice = (Number(it.lineTotal) || 0) / maxQty;
                  return (
                    <div
                      key={`${it.productId}-${idx}`}
                      className={`p-3 space-y-2 transition-colors ${
                        sel.selected ? 'bg-blue-50/40' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sel.selected}
                            onChange={() => toggleItemSelected(idx)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {it.productName}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">
                              Sold: {maxQty} × {formatCurrency(unitPrice, currency)} ={' '}
                              {formatCurrency(it.lineTotal, currency)}
                            </div>
                          </div>
                        </label>

                        {sel.selected && maxQty > 1 && !(it.imeis && it.imeis.length > 0) && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] font-bold text-slate-500">Qty:</span>
                            <input
                              type="number"
                              min={1}
                              max={maxQty}
                              value={sel.quantity}
                              onChange={(e) =>
                                updateItemQty(idx, parseInt(e.target.value, 10) || 1)
                              }
                              className="w-16 text-xs font-bold text-center px-2 py-1 border border-blue-300 rounded-lg bg-white"
                            />
                          </div>
                        )}
                      </div>

                      {sel.selected && it.imeis && it.imeis.length > 0 && (
                        <div className="pl-6 flex flex-wrap gap-1.5">
                          {it.imeis.map((im) => {
                            const checked = sel.imeis.includes(im);
                            return (
                              <button
                                key={im}
                                type="button"
                                onClick={() => toggleImei(idx, im)}
                                className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono font-bold border transition-all cursor-pointer ${
                                  checked
                                    ? 'bg-blue-600 text-white border-blue-600'
                                    : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                                }`}
                              >
                                {checked ? '✓ ' : ''}
                                {im}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {actionType === 'cancel' && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {isBn
                    ? 'ইনভয়েস ক্যান্সেল করলে বিলটি Void হয়ে যাবে'
                    : 'Cancelling voids this invoice cleanly across reports & dues'}
                </div>
                <div className="text-[11px] text-rose-800">
                  {isBn
                    ? 'ডিলিট না করেই রেকর্ডটি Cancelled হিসেবে থাকবে, বকেয়া থাকলে শূন্য হবে এবং নিচের অপশন অনুযায়ী স্টক/IMEI ফেরত যাবে।'
                    : 'The invoice stays in your audit history as CANCELLED, clears remaining due, and restores stock/IMEIs below.'}
                </div>
              </div>
            </div>
          )}

          {/* Stock Restoration Toggle */}
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <div className="flex items-center gap-2.5">
              <PackageCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  {isBn
                    ? 'স্টক ও IMEI ইনভেন্টরিতে ফেরত দিন'
                    : 'Restore items & IMEIs back to inventory stock'}
                </div>
                <div className="text-[10.5px] text-slate-500">
                  {isBn
                    ? 'বন্ধ রাখলে নষ্ট/সার্ভিস আইটেমের স্টক বাড়বে না'
                    : 'Uncheck for damaged goods or fee-only refunds'}
                </div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={restoreStock}
              onChange={(e) => setRestoreStock(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
            />
          </label>

          {/* Refund Amount & Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {isBn
                  ? `রিফান্ড পরিমাণ (${currency}):`
                  : `Refund Amount (${currency}):`}
              </label>
              <input
                type="number"
                step="0.001"
                min="0"
                max={remainingRefundablePaid}
                disabled={remainingRefundablePaid <= 0}
                value={refundManuallyEdited ? customRefundAmount : computedItemsRefund.toFixed(3)}
                onChange={(e) => {
                  setRefundManuallyEdited(true);
                  setCustomRefundAmount(e.target.value);
                }}
                className="w-full text-sm font-mono font-black px-3 py-2 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
              />
              <div className="text-[10px] text-slate-500 mt-1">
                {remainingRefundablePaid <= 0 ? (
                  <span className="text-amber-700 font-semibold">
                    {isBn
                      ? 'বকেয়া বিল — কোনো নগদ রিফান্ড হবে না, শুধু বাকি ব্যালেন্স সমন্বয় হবে।'
                      : 'Unpaid Due bill — Customer Due balance will be reduced/cleared with 0 cash refund.'}
                  </span>
                ) : (
                  <>
                    {isBn ? 'সর্বোচ্চ পরিশোধিত:' : 'Collected so far:'}{' '}
                    <strong className="font-mono">
                      {formatCurrency(remainingRefundablePaid, currency)}
                    </strong>
                  </>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
                <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                <span>{isBn ? 'রিফান্ড মাধ্যম:' : 'Refund Method:'}</span>
              </label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                className="w-full text-xs font-bold px-3 py-2.5 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 cursor-pointer"
              >
                <option value="Cash">Cash Drawer</option>
                <option value="BenefitPay">BenefitPay (Bank)</option>
                <option value="Card">Card / POS (Bank)</option>
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="Online">Online Payment</option>
                <option value="Customer Advance">
                  Customer Advance Wallet (Store Credit)
                </option>
              </select>
            </div>
          </div>

          {/* Reason */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {isBn ? 'কারণ / নোট (ঐচ্ছিক):' : 'Return / Cancel Reason (Optional):'}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                isBn
                  ? 'যেমন: কাস্টমার মডেল পরিবর্তন করেছে / ত্রুটিপূর্ণ পণ্য'
                  : 'e.g. Customer exchanged device / Warranty return / Wrong model'
              }
              className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <div className="text-xs text-slate-600">
            <span>{isBn ? 'মোট রিফান্ড:' : 'Net Refund:'} </span>
            <strong className="font-mono text-rose-700 font-black">
              {formatCurrency(effectiveRefundAmount, currency)}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Close'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !hasAnySelectedReturn}
              className={`px-4 py-2 rounded-xl text-white text-xs font-black flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50 ${
                actionType === 'cancel'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : actionType === 'refund'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-blue-600 hover:bg-blue-700'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {isSubmitting
                  ? isBn
                    ? 'সেভ হচ্ছে...'
                    : 'Processing...'
                  : actionType === 'cancel'
                  ? isBn
                    ? 'ইনভয়েস ক্যান্সেল করুন'
                    : 'Confirm Cancel'
                  : actionType === 'refund'
                  ? isBn
                    ? 'রিফান্ড নিশ্চিত করুন'
                    : 'Confirm Refund'
                  : isBn
                  ? 'রিটার্ন নিশ্চিত করুন'
                  : 'Confirm Return'}
              </span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
