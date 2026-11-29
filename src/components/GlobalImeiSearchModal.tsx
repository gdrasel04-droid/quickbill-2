import React, { useState, useEffect } from 'react';
import {
  Barcode,
  Search,
  ShieldCheck,
  Phone,
  X,
  Camera,
  Truck,
  Smartphone,
  RefreshCw,
} from 'lucide-react';
import {
  ConsignmentItem,
  InventoryItem,
  Invoice,
  PurchaseRecord,
  RepairJob,
  ShopSettings,
  UsedPhonePurchase,
} from '../types';
import { formatCurrency, formatDate, sanitizeItemWarranty, extractWarrantyDays } from '../utils/helpers';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';

interface GlobalImeiSearchModalProps {
  initialImei?: string;
  inventory: InventoryItem[];
  invoices: Invoice[];
  purchases?: PurchaseRecord[];
  repairs?: RepairJob[];
  usedPhones?: UsedPhonePurchase[];
  consignments?: ConsignmentItem[];
  settings: ShopSettings;
  onClose: () => void;
  onViewInvoice: (invoice: Invoice) => void;
}

export const GlobalImeiSearchModal: React.FC<GlobalImeiSearchModalProps> = ({
  initialImei = '',
  inventory,
  invoices,
  purchases = [],
  repairs = [],
  usedPhones = [],
  consignments = [],
  settings,
  onClose,
  onViewInvoice,
}) => {
  const [searchTerm, setSearchTerm] = useState(initialImei);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  useEffect(() => {
    if (initialImei) {
      setSearchTerm(initialImei);
    }
  }, [initialImei]);

  // Helper to trace exact acquisition source of a given IMEI
  const getOriginForImei = React.useCallback(
    (imei: string) => {
      const target = imei.trim().toLowerCase();
      if (!target) return null;

      // 1. Check New Mobile / Used Phone Buy registry
      const phoneBuy = usedPhones.find(
        (u) =>
          (u.imei1 && u.imei1.trim().toLowerCase() === target) ||
          (u.imei2 && u.imei2.trim().toLowerCase() === target)
      );
      if (phoneBuy) {
        const isNewPhone = phoneBuy.phoneCondition === 'new';
        return {
          kind: isNewPhone ? ('new_phone' as const) : ('used_phone' as const),
          badge: isNewPhone ? 'New Mobile Buy' : 'Used Phone Buy',
          refId: phoneBuy.id,
          partyLabel: isNewPhone ? 'Bought From / Source' : 'Seller',
          partyName: phoneBuy.sellerName,
          partyPhone: phoneBuy.sellerPhone,
          sourceDetail: phoneBuy.purchaseSource,
          date: phoneBuy.date,
          buyPrice: phoneBuy.buyPrice,
          warranty: phoneBuy.warranty,
        };
      }

      // 2. Check Wholesale / Supplier Purchase Bills
      for (const pur of purchases) {
        if (!pur?.items) continue;
        for (const pItem of pur.items) {
          if ((pItem.imeis || []).some((im) => im.trim().toLowerCase() === target)) {
            return {
              kind: 'supplier_purchase' as const,
              badge: 'Supplier Purchase Bill',
              refId: pur.id,
              partyLabel: 'Supplier',
              partyName: pur.supplierName || 'Supplier',
              partyPhone: pur.supplierPhone,
              sourceDetail: pur.supplierInvoiceNo ? `Bill #${pur.supplierInvoiceNo}` : undefined,
              date: pur.date,
              buyPrice: Number(pItem.buyPrice) || 0,
              warranty: pItem.warranty,
            };
          }
        }
      }

      // 3. Check Consignment
      const con = consignments.find(
        (c) =>
          (c.imei1 && c.imei1.trim().toLowerCase() === target) ||
          (c.imei2 && c.imei2.trim().toLowerCase() === target)
      );
      if (con) {
        return {
          kind: 'consignment' as const,
          badge: 'Consignment',
          refId: con.voucherNo || con.id,
          partyLabel: 'Owner / Party',
          partyName: con.consignorName,
          partyPhone: con.consignorPhone,
          sourceDetail: `Status: ${con.status}`,
          date: con.date,
          buyPrice: con.agreedCostPrice,
          warranty: undefined,
        };
      }

      return null;
    },
    [usedPhones, purchases, consignments]
  );

  // Find matches across inventory and sold histories
  const matches = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];

    const results: {
      item: InventoryItem;
      imei: string;
      status: 'In Stock' | 'Sold';
      soldDetails?: {
        invoiceId: string;
        soldDate: string;
        sellPrice: number;
        customerPhone?: string;
        invoice?: Invoice;
      };
    }[] = [];

    inventory.forEach((item) => {
      // Check in-stock IMEIs
      item.imeiList.forEach((im) => {
        if (im.toLowerCase().includes(q)) {
          results.push({
            item,
            imei: im,
            status: 'In Stock',
          });
        }
      });

      // Check sold IMEIs
      item.soldImeiList?.forEach((sold) => {
        if (sold.imei.toLowerCase().includes(q)) {
          const inv = invoices.find((x) => x.id === sold.invoiceId);
          results.push({
            item,
            imei: sold.imei,
            status: 'Sold',
            soldDetails: {
              ...sold,
              invoice: inv,
            },
          });
        }
      });
    });

    return results;
  }, [searchTerm, inventory, invoices]);

  // Extra cross-module matches for IMEI/Serial (Purchases, New/Used Phone Buys, Repairs, Consignments)
  const extraImeiMatches = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    const list: {
      source: string;
      tone: 'emerald' | 'indigo' | 'blue' | 'amber' | 'purple';
      refId: string;
      title: string;
      imei: string;
      sub: string;
      badge: string;
    }[] = [];

    purchases.forEach((pur) => {
      (pur.items || []).forEach((it) => {
        (it.imeis || []).forEach((im) => {
          if (im.toLowerCase().includes(q)) {
            list.push({
              source: 'Supplier Purchase',
              tone: 'blue',
              refId: pur.id,
              title: it.productName,
              imei: im,
              sub: `Supplier: ${pur.supplierName || 'Walk-in'}${pur.supplierInvoiceNo ? ` (Bill: ${pur.supplierInvoiceNo})` : ''} · Bought ${formatDate(pur.date)}${it.warranty ? ` · Warranty: ${it.warranty}` : ''}`,
              badge: formatCurrency(Number(it.buyPrice) || 0, settings.currency),
            });
          }
        });
      });
    });

    usedPhones.forEach((u) => {
      const matched = [u.imei1, u.imei2].find((x) => x && x.toLowerCase().includes(q));
      if (matched) {
        const isNewPhone = u.phoneCondition === 'new';
        list.push({
          source: isNewPhone ? 'New Mobile Buy' : 'Used Phone Buy',
          tone: isNewPhone ? 'emerald' : 'indigo',
          refId: u.id,
          title: `${u.brand} ${u.model}${u.storage ? ` ${u.storage}` : ''}`,
          imei: matched,
          sub: `${isNewPhone ? 'From' : 'Seller'}: ${u.sellerName}${u.sellerPhone ? ` (${u.sellerPhone})` : ''}${u.purchaseSource ? ` · ${u.purchaseSource}` : ''} · Bought ${formatDate(u.date)}${u.warranty ? ` · Warranty: ${u.warranty}` : ''}`,
          badge: formatCurrency(u.buyPrice, settings.currency),
        });
      }
    });

    repairs.forEach((r) => {
      if (r.imeiOrSerial && r.imeiOrSerial.toLowerCase().includes(q)) {
        list.push({
          source: 'Repair Ticket',
          tone: 'amber',
          refId: r.id,
          title: r.deviceModel,
          imei: r.imeiOrSerial,
          sub: `${r.customerName} (${r.customerPhone}) · ${r.problemDescription}`,
          badge: r.status,
        });
      }
    });

    consignments.forEach((c) => {
      const matched = [c.imei1, c.imei2].find((x) => x && x.toLowerCase().includes(q));
      if (matched) {
        list.push({
          source: 'Consignment',
          tone: 'purple',
          refId: c.id,
          title: c.model,
          imei: matched,
          sub: `Owner: ${c.consignorName} (${c.consignorPhone})`,
          badge: c.status,
        });
      }
    });

    return list;
  }, [searchTerm, purchases, repairs, usedPhones, consignments, settings.currency]);

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-blue-900 to-blue-800 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-blue-700 text-blue-200">
              <Barcode className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base">Global IMEI / Serial Tracker</h3>
              <p className="text-xs text-blue-200">
                Track purchase origin, stock status, customer sale & warranty lifecycle
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-blue-300 hover:text-white cursor-pointer p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search Bar + Camera Scan */}
        <div className="p-4 bg-slate-50 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                autoFocus
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Enter or scan 15-digit IMEI or Serial number..."
                className="w-full text-xs font-mono font-bold bg-white text-slate-900 rounded-xl pl-9 pr-12 py-2.5 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsCameraOpen(true)}
              className="px-3 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer shadow-xs"
              title="Scan IMEI with Camera"
            >
              <Camera className="w-4 h-4" />
              <span className="hidden sm:inline">Scan IMEI</span>
            </button>
          </div>
        </div>

        {/* Results Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {!searchTerm.trim() ? (
            <div className="text-center py-8 text-slate-400">
              <Barcode className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              <p className="font-semibold text-slate-600">Type or scan an IMEI / Serial number above</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Trace supplier / new & used mobile purchase origin, current stock, customer invoices, warranty, and repairs.
              </p>
            </div>
          ) : matches.length === 0 && extraImeiMatches.length === 0 ? (
            <div className="text-center py-8 text-slate-500">
              <p className="font-bold text-slate-700">No device found for IMEI "{searchTerm}"</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Verify the number or check if the device was recorded under a different serial format.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-slate-500 font-semibold text-[11px]">
                Found {matches.length + extraImeiMatches.length} matching record(s):
              </p>

              {matches.map((match, i) => {
                const isSold = match.status === 'Sold';
                const origin = getOriginForImei(match.imei);
                const soldInvItem = isSold && match.soldDetails?.invoice
                  ? match.soldDetails.invoice.items.find(
                      (it) => (it.imeis || []).includes(match.imei) || it.productId === match.item.id
                    )
                  : undefined;
                const cleanWarranty = soldInvItem
                  ? sanitizeItemWarranty(soldInvItem.warranty)
                  : sanitizeItemWarranty(match.item.description || origin?.warranty);
                const hasWarranty = cleanWarranty.length > 0;
                const warrantyDays = hasWarranty ? extractWarrantyDays(cleanWarranty) : 0;

                const claimsForItem = (match.soldDetails?.invoice?.warrantyClaims || []).filter(
                  (cl) =>
                    (cl.imei && cl.imei.toLowerCase() === match.imei.toLowerCase()) ||
                    (soldInvItem && cl.productId === soldInvItem.productId)
                );

                let daysRemaining: number | null = null;
                let isWarrantyValid = false;

                if (isSold && match.soldDetails?.soldDate && hasWarranty && warrantyDays > 0) {
                  const soldTime = new Date(match.soldDetails.soldDate).getTime();
                  const daysElapsed = Math.floor((Date.now() - soldTime) / (1000 * 60 * 60 * 24));
                  daysRemaining = warrantyDays - daysElapsed;
                  isWarrantyValid = daysRemaining > 0;
                }

                return (
                  <div
                    key={i}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                  >
                    {/* Title & Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-sm font-extrabold text-blue-900 block">
                          IMEI: {match.imei}
                        </span>
                        <h4 className="font-bold text-slate-900 text-sm mt-0.5">{match.item.name}</h4>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Category: {match.item.category} • Brand: {match.item.brand}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                            isSold
                              ? 'bg-amber-100 text-amber-800 border-amber-300'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          }`}
                        >
                          {isSold ? 'Sold' : 'In Stock'}
                        </span>
                        {origin && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              origin.kind === 'new_phone'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : origin.kind === 'supplier_purchase'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            }`}
                          >
                            {origin.badge}
                          </span>
                        )}
                        {isSold && (
                          !hasWarranty ? (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-slate-100 text-slate-600 border-slate-200">
                              No Warranty
                            </span>
                          ) : daysRemaining !== null ? (
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                isWarrantyValid
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {isWarrantyValid
                                ? `Active Warranty: ${daysRemaining} days left`
                                : `Warranty Expired (${Math.abs(daysRemaining)}d ago)`}
                            </span>
                          ) : (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200">
                              Terms Recorded
                            </span>
                          )
                        )}
                      </div>
                    </div>

                    {/* Purchase Origin Box */}
                    {origin && (
                      <div className="bg-blue-50/70 p-2.5 rounded-lg border border-blue-200 text-[11px] space-y-1">
                        <div className="font-bold text-blue-950 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5">
                            {origin.kind === 'supplier_purchase' ? (
                              <Truck className="w-3.5 h-3.5 text-blue-600" />
                            ) : (
                              <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                            Purchase Origin ({origin.badge} · #{origin.refId})
                          </span>
                          <span className="font-mono text-slate-600">{formatDate(origin.date)}</span>
                        </div>
                        <div className="text-slate-700 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {origin.partyLabel}: <strong>{origin.partyName}</strong>
                            {origin.partyPhone ? ` (${origin.partyPhone})` : ''}
                            {origin.sourceDetail ? ` · ${origin.sourceDetail}` : ''}
                          </span>
                          <span className="font-mono font-bold text-blue-900">
                            Cost: {formatCurrency(origin.buyPrice, settings.currency)}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Warranty Terms */}
                    <div className="bg-white p-2.5 rounded-lg border border-slate-200 text-[11px] text-slate-700 flex items-start gap-2">
                      <ShieldCheck className={`w-4 h-4 shrink-0 mt-0.5 ${hasWarranty ? 'text-emerald-600' : 'text-slate-400'}`} />
                      <div>
                        <span className="font-bold text-slate-800">Warranty Coverage: </span>
                        <span className={hasWarranty ? 'text-slate-800 font-semibold' : 'text-slate-400 italic'}>
                          {hasWarranty ? cleanWarranty : 'No Warranty'}
                        </span>
                      </div>
                    </div>

                    {/* Pricing & Stock Details */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] bg-white p-2.5 rounded-lg border border-slate-200">
                      <div>
                        <span className="text-slate-400 block">Retail Price</span>
                        <span className="font-bold font-mono text-slate-800">
                          {formatCurrency(match.item.sellPrice, settings.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Cost / Buy Price</span>
                        <span className="font-bold font-mono text-slate-600">
                          {formatCurrency(match.item.buyPrice, settings.currency)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Current Stock</span>
                        <span className="font-bold text-blue-700">
                          {match.item.stockQuantity} units in shop
                        </span>
                      </div>
                    </div>

                    {/* Sold Information if applicable */}
                    {isSold && match.soldDetails && (
                      <div className="bg-amber-50/70 p-3 rounded-lg border border-amber-200 text-[11px] space-y-1.5">
                        <div className="font-bold text-amber-900 flex items-center justify-between">
                          <span>Sale & Customer Information:</span>
                          <span className="font-mono">{formatDate(match.soldDetails.soldDate)}</span>
                        </div>
                        <div className="text-slate-700 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Invoice ID: <strong className="font-mono text-blue-700">{match.soldDetails.invoiceId}</strong>
                          </span>
                          {match.soldDetails.invoice?.customerName && (
                            <span>
                              Customer: <strong>{match.soldDetails.invoice.customerName}</strong>
                            </span>
                          )}
                        </div>
                        {match.soldDetails.customerPhone && (
                          <div className="text-slate-700 flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-500" />
                            Customer Mobile: <strong>{match.soldDetails.customerPhone}</strong>
                          </div>
                        )}
                        {claimsForItem.length > 0 && (
                          <div className="p-2 rounded bg-white border border-amber-300 text-amber-900 flex items-start gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                              <strong>Warranty Replaced {claimsForItem.length}x</strong> (Last:{' '}
                              {formatDate(claimsForItem[claimsForItem.length - 1].claimDate)}) —{' '}
                              {claimsForItem[claimsForItem.length - 1].remark}
                            </div>
                          </div>
                        )}
                        {match.soldDetails.invoice && (
                          <div className="pt-1 flex justify-end">
                            <button
                              onClick={() => {
                                onViewInvoice(match.soldDetails!.invoice!);
                                onClose();
                              }}
                              className="text-xs font-bold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                            >
                              Open Customer Invoice →
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {extraImeiMatches.map((ex, i) => {
                const toneClasses =
                  ex.tone === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : ex.tone === 'blue'
                    ? 'border-blue-200 bg-blue-50/50'
                    : ex.tone === 'amber'
                    ? 'border-amber-200 bg-amber-50/50'
                    : ex.tone === 'purple'
                    ? 'border-purple-200 bg-purple-50/50'
                    : 'border-indigo-200 bg-indigo-50/50';
                const badgeClasses =
                  ex.tone === 'emerald'
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                    : ex.tone === 'blue'
                    ? 'bg-blue-100 text-blue-800 border-blue-200'
                    : ex.tone === 'amber'
                    ? 'bg-amber-100 text-amber-800 border-amber-200'
                    : ex.tone === 'purple'
                    ? 'bg-purple-100 text-purple-800 border-purple-200'
                    : 'bg-indigo-100 text-indigo-800 border-indigo-200';
                return (
                  <div
                    key={`extra-${i}`}
                    className={`p-3.5 rounded-xl border space-y-1.5 ${toneClasses}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${badgeClasses}`}>
                        {ex.source} · {ex.refId}
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white text-slate-700 border border-slate-200">
                        {ex.badge}
                      </span>
                    </div>
                    <div className="font-mono font-bold text-blue-900 text-xs">IMEI/SN: {ex.imei}</div>
                    <div className="font-bold text-slate-900 text-sm">{ex.title}</div>
                    <div className="text-[11px] text-slate-600">{ex.sub}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 bg-slate-100 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 font-semibold text-slate-800 text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Camera IMEI Scanner */}
      <CameraBarcodeScannerModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onScanSuccess={(scanned) => {
          setSearchTerm(scanned);
          setIsCameraOpen(false);
        }}
        title="Scan IMEI / Serial to Track"
        subtitle="Point camera at the mobile box barcode or 15-digit IMEI"
        autoCloseOnSuccess={true}
      />
    </div>
  );
};
