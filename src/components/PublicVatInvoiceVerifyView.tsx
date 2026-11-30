import React from 'react';
import {
  CheckCircle2,
  ShieldCheck,
  Store,
  Phone,
  MapPin,
  FileText,
  Calendar,
  CreditCard,
  UserCheck,
  Printer,
} from 'lucide-react';
import { DecodedVatVerifyPayload } from '../utils/vatQrGenerator';
import { getCurrencyDecimals } from '../utils/helpers';

interface PublicVatInvoiceVerifyViewProps {
  data: DecodedVatVerifyPayload;
  logoUrl?: string;
  shopNameOverride?: string;
  onExitToApp?: () => void;
}

export const PublicVatInvoiceVerifyView: React.FC<PublicVatInvoiceVerifyViewProps> = ({
  data,
  logoUrl = '',
  shopNameOverride = '',
}) => {
  const decimals = getCurrencyDecimals(data.currency);
  const dueAmount = Math.max(0, +(data.total - data.paidAmount).toFixed(decimals));
  const isPaidFull = dueAmount <= 0.0001;
  const displayShopName =
    (shopNameOverride && shopNameOverride.trim()) || data.shopName || 'Shop';

  let formattedDate = data.dateIsoOrText;
  try {
    const d = new Date(data.dateIsoOrText);
    if (!isNaN(d.getTime())) {
      formattedDate = d.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    }
  } catch {
    // keep raw
  }

  return (
    <div className="min-h-screen bg-slate-100 py-5 px-3 sm:px-6 flex flex-col items-center justify-start font-sans text-slate-900">
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden">
        {/* Top Verified Banner */}
        <div className="bg-gradient-to-r from-emerald-700 via-emerald-600 to-teal-700 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-100">
                {data.isVatEnabled || data.tax > 0
                  ? 'OFFICIAL TAX INVOICE • فاتورة ضريبية'
                  : 'OFFICIAL SALES INVOICE • فاتورة مبيعات'}
              </div>
              <div className="text-base font-black tracking-tight">
                {data.invoiceId}
              </div>
            </div>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-black uppercase ${
              isPaidFull
                ? 'bg-white text-emerald-800'
                : 'bg-amber-300 text-amber-950'
            }`}
          >
            {isPaidFull ? 'PAID' : 'DUE'}
          </span>
        </div>

        {/* Shop Identity & VAT Details */}
        <div className="p-5 border-b border-slate-200 bg-slate-50/70 space-y-3">
          <div className="flex items-start gap-3.5">
            <div className="w-16 h-16 rounded-2xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={displayShopName}
                  className="w-full h-full object-contain p-1"
                  onError={(e) => {
                    (e.currentTarget as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <Store className="w-7 h-7 text-emerald-700" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-base sm:text-lg font-black text-slate-900 uppercase leading-tight">
                {displayShopName}
              </h1>
              {data.vatTrn && (
                <div className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 text-xs font-black font-mono">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>VAT TRN: {data.vatTrn}</span>
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-semibold">
                {data.crNumber && <span>CR: {data.crNumber}</span>}
                {data.phone && (
                  <a
                    href={`tel:${data.phone}`}
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline font-mono"
                  >
                    <Phone className="w-3 h-3" />
                    <span>{data.phone}</span>
                  </a>
                )}
              </div>
            </div>
          </div>

          {data.address && (
            <div className="flex items-start gap-2 text-xs text-slate-600 bg-white px-3 py-2 rounded-xl border border-slate-200">
              <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
              <span className="leading-snug">{data.address}</span>
            </div>
          )}
        </div>

        {/* Invoice Metadata (Customer details hidden for privacy) */}
        <div className="p-5 border-b border-slate-200 grid grid-cols-2 gap-3 text-xs">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
            <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1 mb-0.5">
              <FileText className="w-3 h-3" />
              <span>Invoice No</span>
            </div>
            <div className="font-mono font-black text-slate-900">{data.invoiceId}</div>
          </div>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
            <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1 mb-0.5">
              <Calendar className="w-3 h-3" />
              <span>Date &amp; Time</span>
            </div>
            <div className="font-semibold text-slate-900">{formattedDate}</div>
          </div>
          <div className={`bg-slate-50 p-3 rounded-xl border border-slate-200/80 ${data.staffName ? '' : 'col-span-2'}`}>
            <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1 mb-0.5">
              <CreditCard className="w-3 h-3" />
              <span>Payment Method</span>
            </div>
            <div className="font-bold text-slate-900">{data.paymentMethod}</div>
          </div>
          {data.staffName && (
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1 mb-0.5">
                <UserCheck className="w-3 h-3" />
                <span>Staff / Salesman</span>
              </div>
              <div className="font-bold text-slate-900">{data.staffName}</div>
            </div>
          )}
        </div>

        {/* Itemized Summary (if available) */}
        {data.items.length > 0 && (
          <div className="p-5 border-b border-slate-200">
            <div className="text-[11px] font-black uppercase text-slate-500 tracking-wider mb-2">
              Items Purchased
            </div>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {data.items.map((item, idx) => (
                <div
                  key={idx}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-white text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-900">{item.name}</div>
                    {item.meta && (
                      <div className="text-[10.5px] text-emerald-700 font-semibold mt-0.5">
                        {item.meta}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono">
                    <span className="text-slate-500 font-bold">x{item.qty}</span>
                    {typeof item.total === 'number' && (
                      <span className="font-bold text-slate-900">
                        {data.currency} {item.total.toFixed(decimals)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {data.notes && (
          <div className="px-5 pt-4">
            <div className="px-3.5 py-2 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-950">
              <span className="font-bold block text-[10px] uppercase text-blue-700 mb-0.5">
                Invoice Notes
              </span>
              {data.notes}
            </div>
          </div>
        )}

        {/* Bill Amount Breakdown */}
        <div className="p-5 space-y-2.5 bg-white">
          <div className="flex justify-between text-xs text-slate-600">
            <span className="font-semibold">Subtotal</span>
            <span className="font-mono font-bold text-slate-900">
              {data.currency} {data.subtotal.toFixed(decimals)}
            </span>
          </div>

          {data.discount > 0 && (
            <div className="flex justify-between text-xs text-amber-700">
              <span className="font-semibold">Discount</span>
              <span className="font-mono font-bold">
                -{data.currency} {data.discount.toFixed(decimals)}
              </span>
            </div>
          )}

          {(data.isVatEnabled || data.tax > 0) && (
            <div className="flex justify-between text-xs text-emerald-700">
              <span className="font-semibold">VAT ({data.vatRate}%)</span>
              <span className="font-mono font-bold">
                {data.tax > 0
                  ? `${data.currency} ${data.tax.toFixed(decimals)}`
                  : 'Included'}
              </span>
            </div>
          )}

          <div className="pt-2.5 border-t-2 border-slate-200 flex justify-between items-center">
            <span className="text-sm font-black text-slate-900">Total Bill Amount</span>
            <span className="text-lg font-black font-mono text-emerald-800">
              {data.currency} {data.total.toFixed(decimals)}
            </span>
          </div>

          <div className="flex justify-between text-xs pt-1 text-emerald-800">
            <span className="font-bold">Paid Amount</span>
            <span className="font-mono font-black">
              {data.currency} {data.paidAmount.toFixed(decimals)}
            </span>
          </div>

          <div
            className={`mt-2 px-3.5 py-2.5 rounded-xl border flex justify-between items-center text-xs font-black ${
              isPaidFull
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span>{isPaidFull ? 'Balance Status' : 'Due Remaining'}</span>
            <span className="font-mono">
              {isPaidFull ? 'SETTLED IN FULL' : `${data.currency} ${dueAmount.toFixed(decimals)}`}
            </span>
          </div>
        </div>

        {/* Actions Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-center gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Receipt</span>
          </button>
        </div>
      </div>
    </div>
  );
};
