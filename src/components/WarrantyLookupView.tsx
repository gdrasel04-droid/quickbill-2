import React, { useState, useMemo } from 'react';
import {
  ShieldCheck,
  Search,
  Barcode,
  Calendar,
  Clock,
  Phone,
  User,
  ExternalLink,
  Printer,
  Wrench,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Smartphone,
  FileText,
  Filter,
  Eye,
  X,
  Share2,
  MessageSquare,
  Sparkles,
  Layers,
  ChevronDown,
  ChevronUp,
  Check,
  RefreshCw,
  PlusCircle,
  Trash2,
  Edit3,
} from 'lucide-react';
import { InventoryItem, Invoice, ShopSettings, WarrantyClaimRecord } from '../types';
import {
  formatCurrency,
  formatDate,
  generateWhatsAppInvoiceUrl,
  openWhatsAppLink,
  sanitizeItemWarranty,
  extractWarrantyDays,
} from '../utils/helpers';
import { Language, getTranslation } from '../utils/i18n';
import { rsConfirm } from './RSDialog';

const escapeHtmlSafe = (val?: string | number | null): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const printHtmlViaHiddenIframe = (html: string): void => {
  try {
    const existing = document.getElementById('warranty-print-iframe');
    if (existing) existing.remove();
    const iframe = document.createElement('iframe');
    iframe.id = 'warranty-print-iframe';
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) return;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        // ignore print errors
      }
      setTimeout(() => {
        try {
          iframe.remove();
        } catch {
          // ignore
        }
      }, 2500);
    }, 350);
  } catch {
    // ignore
  }
};

interface WarrantyRecord {
  id: string;
  imei: string;
  productId?: string;
  itemIndex?: number;
  productName: string;
  brand: string;
  category: string;
  saleDate: string;
  invoiceId: string;
  invoice?: Invoice;
  customerName: string;
  customerPhone: string;
  sellPrice: number;
  hasWarranty: boolean;
  warrantyDescription: string;
  warrantyDays: number;
  expiryDate: string;
  daysRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
  isInStock: boolean;
}

interface WarrantyLookupViewProps {
  inventory: InventoryItem[];
  invoices: Invoice[];
  settings: ShopSettings;
  language: Language;
  initialSearchQuery?: string;
  onViewInvoice: (invoice: Invoice) => void;
  onUpdateInvoice?: (invoice: Invoice) => void | Promise<void>;
  currentUserName?: string;
  canDeleteRecords?: boolean;
  onCreateRepairJob?: (prefill: {
    customerName: string;
    customerPhone: string;
    deviceModel: string;
    imeiOrSerial: string;
  }) => void;
}

export const WarrantyLookupView: React.FC<WarrantyLookupViewProps> = ({
  inventory,
  invoices,
  settings,
  language,
  initialSearchQuery = '',
  onViewInvoice,
  onUpdateInvoice,
  currentUserName = 'Admin',
  canDeleteRecords = false,
  onCreateRepairJob,
}) => {
  const t = getTranslation(language);
  const isBn = language === 'bn';
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [searchField, setSearchField] = useState<'all' | 'item' | 'customer' | 'phone' | 'invoice' | 'imei'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'expiring' | 'expired' | 'stock'>('all');
  const [selectedRecordForPreview, setSelectedRecordForPreview] = useState<WarrantyRecord | null>(null);
  const [showAllRecordsManually, setShowAllRecordsManually] = useState(false);

  // Warranty Change / Replacement Remark modal state
  const [claimModalRecord, setClaimModalRecord] = useState<WarrantyRecord | null>(null);
  const [claimActionType, setClaimActionType] = useState<'Replaced' | 'Warranty Exchange' | 'Repaired / Serviced'>('Replaced');
  const [claimDate, setClaimDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [claimNewImei, setClaimNewImei] = useState<string>('');
  const [claimRemark, setClaimRemark] = useState<string>('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [isSavingClaim, setIsSavingClaim] = useState<boolean>(false);

  // Compile all warranties across active invoices and inventory
  const allWarrantyRecords = useMemo<WarrantyRecord[]>(() => {
    const list: WarrantyRecord[] = [];
    const seenIds = new Set<string>();
    const pushUniqueRecord = (rec: WarrantyRecord) => {
      let uniqueId = rec.id;
      if (seenIds.has(uniqueId)) {
        let n = 2;
        while (seenIds.has(`${uniqueId}-${n}`)) n++;
        uniqueId = `${uniqueId}-${n}`;
      }
      seenIds.add(uniqueId);
      list.push(uniqueId === rec.id ? rec : { ...rec, id: uniqueId });
    };
    const now = Date.now();

    // 1. Check all sold items across active (non-cancelled/non-returned) invoices
    invoices.forEach((inv) => {
      if (inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned') {
        return;
      }

      inv.items.forEach((item, itemIdx) => {
        // Only manually written warranty counts (never fabricate a default warranty)
        const cleanWarranty = sanitizeItemWarranty(item.warranty) || sanitizeItemWarranty(item.description);
        const hasWarranty = cleanWarranty.length > 0;
        const itemWarrantyText = hasWarranty ? cleanWarranty : 'No Warranty';
        const warrantyDays = hasWarranty ? extractWarrantyDays(cleanWarranty) : 0;
        const hasTimedExpiry = hasWarranty && warrantyDays > 0;

        const saleTimestamp = new Date(inv.date).getTime();
        const expiryTimestamp = hasTimedExpiry
          ? saleTimestamp + warrantyDays * 24 * 60 * 60 * 1000
          : saleTimestamp;
        const expiryDate = hasTimedExpiry ? new Date(expiryTimestamp).toISOString() : '';
        const daysElapsed = Math.floor((now - saleTimestamp) / (1000 * 60 * 60 * 24));
        const daysRemaining = hasTimedExpiry ? warrantyDays - daysElapsed : 0;
        const isExpired = hasTimedExpiry ? daysRemaining <= 0 : false;
        const isExpiringSoon = hasTimedExpiry ? !isExpired && daysRemaining <= 30 : false;

        if (item.imeis && item.imeis.length > 0) {
          const seenItemImeis = new Set<string>();
          item.imeis.forEach((rawImei, imeiIdx) => {
            const cleanImei = (rawImei || '').trim();
            if (!cleanImei || seenItemImeis.has(cleanImei)) return;
            seenItemImeis.add(cleanImei);
            pushUniqueRecord({
              id: `${inv.id}-${itemIdx}-${cleanImei}-${imeiIdx}`,
              imei: cleanImei,
              productId: item.productId,
              itemIndex: itemIdx,
              productName: item.productName,
              brand: item.brand || 'Mobile',
              category: item.category,
              saleDate: inv.date,
              invoiceId: inv.id,
              invoice: inv,
              customerName: inv.customerName,
              customerPhone: inv.customerPhone,
              sellPrice: item.sellPrice,
              hasWarranty,
              warrantyDescription: itemWarrantyText,
              warrantyDays,
              expiryDate,
              daysRemaining,
              isExpired,
              isExpiringSoon,
              isInStock: false,
            });
          });
        } else {
          // Items without IMEI on invoice
          pushUniqueRecord({
            id: `${inv.id}-${item.productId || 'item'}-${itemIdx}`,
            imei: 'N/A (Standard Item)',
            productId: item.productId,
            itemIndex: itemIdx,
            productName: item.productName,
            brand: item.brand || 'Mobile',
            category: item.category,
            saleDate: inv.date,
            invoiceId: inv.id,
            invoice: inv,
            customerName: inv.customerName,
            customerPhone: inv.customerPhone,
            sellPrice: item.sellPrice,
            hasWarranty,
            warrantyDescription: itemWarrantyText,
            warrantyDays,
            expiryDate,
            daysRemaining,
            isExpired,
            isExpiringSoon,
            isInStock: false,
          });
        }
      });
    });

    // 2. Also incorporate soldImeiList on inventory items if not already present
    inventory.forEach((prod) => {
      if (prod.soldImeiList && prod.soldImeiList.length > 0) {
        prod.soldImeiList.forEach((sold) => {
          const cleanSoldImei = (sold.imei || '').trim();
          if (!cleanSoldImei) return;
          const inv = invoices.find((i) => i.id === sold.invoiceId);
          if (inv && (inv.invoiceStatus === 'Cancelled' || inv.invoiceStatus === 'Returned')) {
            return;
          }
          const already = list.some((x) => x.imei === cleanSoldImei && x.invoiceId === sold.invoiceId);
          if (!already) {
            const matchedInvItem = inv?.items?.find(
              (it) => (it.imeis || []).includes(cleanSoldImei) || it.productId === prod.id
            );
            const cleanWarranty = matchedInvItem
              ? sanitizeItemWarranty(matchedInvItem.warranty) || sanitizeItemWarranty((sold as any).warranty)
              : sanitizeItemWarranty((sold as any).warranty) || sanitizeItemWarranty(prod.description);
            const hasWarranty = cleanWarranty.length > 0;
            const warrantyText = hasWarranty ? cleanWarranty : 'No Warranty';
            const warrantyDays = hasWarranty ? extractWarrantyDays(cleanWarranty) : 0;
            const hasTimedExpiry = hasWarranty && warrantyDays > 0;

            const saleTimestamp = new Date(sold.soldDate).getTime();
            const expiryTimestamp = hasTimedExpiry
              ? saleTimestamp + warrantyDays * 24 * 60 * 60 * 1000
              : saleTimestamp;
            const daysElapsed = Math.floor((now - saleTimestamp) / (1000 * 60 * 60 * 24));
            const daysRemaining = hasTimedExpiry ? warrantyDays - daysElapsed : 0;
            const isExpired = hasTimedExpiry ? daysRemaining <= 0 : false;
            const isExpiringSoon = hasTimedExpiry ? !isExpired && daysRemaining <= 30 : false;

            pushUniqueRecord({
              id: `sold-${prod.id}-${cleanSoldImei}-${sold.invoiceId}`,
              imei: cleanSoldImei,
              productName: prod.name,
              brand: prod.brand,
              category: prod.category,
              saleDate: sold.soldDate,
              invoiceId: sold.invoiceId,
              invoice: inv,
              customerName: inv?.customerName || 'Shop Customer',
              customerPhone: sold.customerPhone || inv?.customerPhone || '',
              sellPrice: sold.sellPrice || prod.sellPrice,
              hasWarranty,
              warrantyDescription: warrantyText,
              warrantyDays,
              expiryDate: hasTimedExpiry ? new Date(expiryTimestamp).toISOString() : '',
              daysRemaining,
              isExpired,
              isExpiringSoon,
              isInStock: false,
            });
          }
        });
      }
    });

    // 3. Add In-Stock Items (both IMEI-tracked and general inventory stock)
    const seenStockKeys = new Set<string>();
    inventory.forEach((prod) => {
      if (prod.stockQuantity > 0) {
        const cleanWarranty = sanitizeItemWarranty(prod.description);
        const hasWarranty = cleanWarranty.length > 0;
        const warrantyText = hasWarranty ? cleanWarranty : 'No Warranty';
        const warrantyDays = hasWarranty ? extractWarrantyDays(cleanWarranty) : 0;

        const uniqueImeis = Array.from(
          new Set<string>((prod.imeiList || []).map((x) => String(x || '').trim()).filter(Boolean))
        );

        if (uniqueImeis.length > 0) {
          uniqueImeis.forEach((imei) => {
            const stockKey = `stock-${prod.id}-${imei}`;
            if (seenStockKeys.has(stockKey)) return;
            seenStockKeys.add(stockKey);
            pushUniqueRecord({
              id: stockKey,
              imei,
              productName: prod.name,
              brand: prod.brand,
              category: prod.category,
              saleDate: prod.updatedAt || prod.createdAt || new Date().toISOString(),
              invoiceId: 'IN-STOCK',
              customerName: 'Current Store Stock',
              customerPhone: settings.phone,
              sellPrice: prod.sellPrice,
              hasWarranty,
              warrantyDescription: warrantyText,
              warrantyDays,
              expiryDate: 'Active Stock',
              daysRemaining: warrantyDays,
              isExpired: false,
              isExpiringSoon: false,
              isInStock: true,
            });
          });
        } else {
          const genKey = `stock-${prod.id}-gen`;
          if (seenStockKeys.has(genKey)) return;
          seenStockKeys.add(genKey);
          pushUniqueRecord({
            id: genKey,
            imei: `Stock: ${prod.stockQuantity} pcs`,
            productName: prod.name,
            brand: prod.brand,
            category: prod.category,
            saleDate: prod.updatedAt || prod.createdAt || new Date().toISOString(),
            invoiceId: 'IN-STOCK',
            customerName: 'Current Store Stock',
            customerPhone: settings.phone,
            sellPrice: prod.sellPrice,
            hasWarranty,
            warrantyDescription: warrantyText,
            warrantyDays,
            expiryDate: 'Active Stock',
            daysRemaining: warrantyDays,
            isExpired: false,
            isExpiringSoon: false,
            isInStock: true,
          });
        }
      }
    });

    return list;
  }, [invoices, inventory, settings.phone]);

  // Filtered warranties based on search and tab
  const filteredRecords = useMemo(() => {
    let result = allWarrantyRecords;

    const rawQuery = searchQuery.trim();
    if (rawQuery) {
      const lowerQuery = rawQuery.toLowerCase();
      // Clean query digits for phone/invoice matching
      const queryDigits = rawQuery.replace(/\D/g, '');
      const queryClean = lowerQuery.replace(/[#\-_/]/g, ' ').trim();
      const queryWords = queryClean.split(/\s+/).filter(Boolean);

      result = result.filter((rec) => {
        const itemText = `${rec.productName || ''} ${rec.brand || ''} ${rec.category || ''}`.toLowerCase();
        const custName = (rec.customerName || '').toLowerCase();
        const phone = rec.customerPhone || '';
        const phoneDigits = phone.replace(/\D/g, '');
        const invId = (rec.invoiceId || '').toLowerCase();
        const invDigits = invId.replace(/\D/g, '');
        const imei = (rec.imei || '').toLowerCase();
        const warranty = (rec.warrantyDescription || '').toLowerCase();

        // 1. Explicit single field search if user deliberately picked a filter pill
        if (searchField === 'item') {
          return queryWords.every((w) => itemText.includes(w));
        }
        if (searchField === 'customer') {
          return queryWords.every((w) => custName.includes(w));
        }
        if (searchField === 'phone') {
          return (
            (queryDigits.length >= 3 && phoneDigits.includes(queryDigits)) ||
            phone.toLowerCase().includes(lowerQuery)
          );
        }
        if (searchField === 'invoice') {
          return (
            invId.includes(lowerQuery) ||
            (queryDigits.length >= 2 && invDigits.includes(queryDigits))
          );
        }
        if (searchField === 'imei') {
          return imei.includes(lowerQuery);
        }

        // 2. Default 'all' - MATCHES ANY FIELD SMARTLY:
        // Combined text contains all words
        const allText = `${itemText} ${custName} ${invId} ${imei} ${warranty} ${phone}`.toLowerCase();
        const matchAllWords =
          queryWords.length > 0 && queryWords.every((w) => allText.includes(w));

        // Phone digits match (e.g. 3+ digits)
        const matchPhone =
          queryDigits.length >= 3 && phoneDigits.includes(queryDigits);

        // Invoice match (e.g. 1001 or INV-1001 or #1001)
        const matchInvoice =
          invId.includes(lowerQuery) ||
          (queryDigits.length >= 2 && invDigits.includes(queryDigits));

        // Direct IMEI match
        const matchImei = imei.includes(lowerQuery);

        return matchAllWords || matchPhone || matchInvoice || matchImei;
      });
    }

    // Status filter
    if (filterStatus === 'active') {
      result = result.filter((r) => !r.isInStock && r.hasWarranty && !r.isExpired);
    } else if (filterStatus === 'expiring') {
      result = result.filter((r) => !r.isInStock && r.hasWarranty && r.warrantyDays > 0 && r.isExpiringSoon);
    } else if (filterStatus === 'expired') {
      result = result.filter((r) => !r.isInStock && r.hasWarranty && r.warrantyDays > 0 && r.isExpired);
    } else if (filterStatus === 'stock') {
      result = result.filter((r) => r.isInStock);
    }

    return result;
  }, [allWarrantyRecords, searchQuery, searchField, filterStatus]);

  // Summary counts
  const stats = useMemo(() => {
    const totalSold = allWarrantyRecords.filter((r) => !r.isInStock).length;
    const activeCount = allWarrantyRecords.filter((r) => !r.isInStock && r.hasWarranty && !r.isExpired).length;
    const expiringCount = allWarrantyRecords.filter(
      (r) => !r.isInStock && r.hasWarranty && r.warrantyDays > 0 && r.isExpiringSoon
    ).length;
    const expiredCount = allWarrantyRecords.filter(
      (r) => !r.isInStock && r.hasWarranty && r.warrantyDays > 0 && r.isExpired
    ).length;
    const inStockCount = allWarrantyRecords.filter((r) => r.isInStock).length;

    return { totalSold, activeCount, expiringCount, expiredCount, inStockCount };
  }, [allWarrantyRecords]);

  const getClaimsForRecord = (rec: WarrantyRecord): WarrantyClaimRecord[] => {
    const claims = rec.invoice?.warrantyClaims || [];
    if (claims.length === 0) return [];
    const recImeiLower = (rec.imei || '').trim().toLowerCase();
    const hasSpecificImei = recImeiLower.length > 0 && !recImeiLower.startsWith('n/a');
    return claims
      .filter((c) => {
        if (hasSpecificImei) {
          if ((c.imei || '').trim().toLowerCase() === recImeiLower) return true;
          if ((c.replacementImei || '').trim().toLowerCase() === recImeiLower) return true;
        }
        if (typeof rec.itemIndex === 'number' && c.itemIndex === rec.itemIndex && !c.imei) {
          return true;
        }
        if (!hasSpecificImei) {
          return (
            (typeof rec.itemIndex === 'number' && c.itemIndex === rec.itemIndex) ||
            (c.productName || '').trim().toLowerCase() === (rec.productName || '').trim().toLowerCase()
          );
        }
        return false;
      })
      .sort(
        (a, b) =>
          new Date(a.replacementDate || a.createdAt).getTime() -
          new Date(b.replacementDate || b.createdAt).getTime()
      );
  };

  const openClaimModal = (rec: WarrantyRecord) => {
    setClaimModalRecord(rec);
    setClaimActionType('Replaced');
    setClaimDate(new Date().toISOString().slice(0, 10));
    setClaimNewImei('');
    setClaimRemark('');
    setClaimError(null);
  };

  const handleSaveWarrantyClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimModalRecord || !claimModalRecord.invoice || !onUpdateInvoice) return;
    if (!claimRemark.trim()) {
      setClaimError(
        isBn
          ? 'অনুগ্রহ করে সমস্যার কারণ বা পরিবর্তন রিমার্ক লিখুন।'
          : 'Please enter the issue / replacement remark.'
      );
      return;
    }

    setIsSavingClaim(true);
    setClaimError(null);
    try {
      const targetInvoice =
        invoices.find((inv) => inv.id === claimModalRecord.invoiceId) || claimModalRecord.invoice;
      const existingAll = targetInvoice.warrantyClaims || [];
      const existingForItem = getClaimsForRecord({
        ...claimModalRecord,
        invoice: targetInvoice,
      });

      const todayStr = new Date().toISOString().slice(0, 10);
      const replacementIso =
        claimDate === todayStr
          ? new Date().toISOString()
          : new Date(`${claimDate}T12:00:00`).toISOString();

      const hasSpecificImei =
        claimModalRecord.imei && !claimModalRecord.imei.startsWith('N/A');

      const newClaim: WarrantyClaimRecord = {
        id: `WCL-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        itemIndex: typeof claimModalRecord.itemIndex === 'number' ? claimModalRecord.itemIndex : 0,
        ...(claimModalRecord.productId ? { productId: claimModalRecord.productId } : {}),
        productName: claimModalRecord.productName,
        ...(hasSpecificImei ? { imei: claimModalRecord.imei } : {}),
        claimNumber: existingForItem.length + 1,
        actionType: claimActionType,
        originalSaleDate: targetInvoice.date || claimModalRecord.saleDate,
        replacementDate: replacementIso,
        ...(claimNewImei.trim() ? { replacementImei: claimNewImei.trim() } : {}),
        issueRemark: claimRemark.trim(),
        ...(claimModalRecord.hasWarranty ? { warrantyAtSale: claimModalRecord.warrantyDescription } : {}),
        recordedBy: currentUserName || 'Admin',
        createdAt: new Date().toISOString(),
      };

      const updatedInvoice: Invoice = {
        ...targetInvoice,
        warrantyClaims: [...existingAll, newClaim],
        updatedAt: new Date().toISOString(),
      };

      await onUpdateInvoice(updatedInvoice);
      if (selectedRecordForPreview && selectedRecordForPreview.invoiceId === updatedInvoice.id) {
        setSelectedRecordForPreview({
          ...selectedRecordForPreview,
          invoice: updatedInvoice,
        });
      }
      setClaimModalRecord(null);
    } catch (err) {
      console.error('[Save Warranty Claim Error]', err);
      setClaimError(isBn ? 'সংরক্ষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' : 'Could not save warranty remark.');
    } finally {
      setIsSavingClaim(false);
    }
  };

  const handleRemoveWarrantyClaim = async (rec: WarrantyRecord, claimId: string) => {
    if (!canDeleteRecords || !rec.invoice || !onUpdateInvoice) return;
    const confirmed = await rsConfirm(
      isBn
        ? 'এই ওয়ারেন্টি পরিবর্তন / রিমার্ক রেকর্ডটি মুছে ফেলবেন?'
        : 'Remove this warranty change / replacement entry?',
      isBn ? 'রেকর্ড মুছুন' : 'Remove Entry',
      true
    );
    if (!confirmed) return;

    const targetInvoice = invoices.find((inv) => inv.id === rec.invoiceId) || rec.invoice;
    const nextClaims = (targetInvoice.warrantyClaims || []).filter((c) => c.id !== claimId);
    const updatedInvoice: Invoice = {
      ...targetInvoice,
      warrantyClaims: nextClaims,
      updatedAt: new Date().toISOString(),
    };
    await onUpdateInvoice(updatedInvoice);
    if (selectedRecordForPreview && selectedRecordForPreview.invoiceId === updatedInvoice.id) {
      setSelectedRecordForPreview({
        ...selectedRecordForPreview,
        invoice: updatedInvoice,
      });
    }
  };

  const handlePrintWarrantySlip = (rec: WarrantyRecord, isReplacementInvoice = false) => {
    const itemClaims = getClaimsForRecord(rec);
    const showReplacementMode = isReplacementInvoice || itemClaims.length > 0;

    const statusLine = !rec.hasWarranty
      ? 'No Warranty'
      : rec.warrantyDays > 0
      ? rec.isExpired
        ? 'Expired'
        : `${rec.daysRemaining} Days Remaining`
      : 'Warranty Terms Recorded';

    const expiryLine = !rec.hasWarranty
      ? 'N/A'
      : rec.warrantyDays > 0 && rec.expiryDate
      ? `Expires: ${formatDate(rec.expiryDate)}`
      : 'Custom Warranty Terms';

    const claimsRowsHtml =
      itemClaims.length > 0
        ? itemClaims
            .map(
              (c, idx) => `
              <tr>
                <td>#${c.claimNumber || idx + 1}</td>
                <td><strong>${escapeHtmlSafe(c.actionType)}</strong></td>
                <td style="font-family:monospace;">${escapeHtmlSafe(formatDate(c.originalSaleDate || rec.saleDate))}</td>
                <td style="font-family:monospace;color:#b45309;font-weight:bold;">${escapeHtmlSafe(formatDate(c.replacementDate))}</td>
                <td style="font-family:monospace;font-size:11px;">
                  ${c.imei ? `Orig: ${escapeHtmlSafe(c.imei)}` : '-'}
                  ${c.replacementImei ? `<br/>New: ${escapeHtmlSafe(c.replacementImei)}` : ''}
                </td>
                <td>${escapeHtmlSafe(c.issueRemark)}</td>
              </tr>`
            )
            .join('')
        : `<tr><td colspan="6" style="text-align:center;color:#64748b;">No replacement/change recorded yet (0 changes).</td></tr>`;

    const badgeText = showReplacementMode
      ? `WARRANTY REPLACEMENT & SERVICE INVOICE (CHANGED ${itemClaims.length} TIME${itemClaims.length === 1 ? '' : 'S'})`
      : 'OFFICIAL WARRANTY CERTIFICATE';

    const logoHtml = settings.logoUrl
      ? `<img src="${escapeHtmlSafe(settings.logoUrl)}" alt="Logo" style="width:52px;height:52px;border-radius:10px;object-fit:contain;border:1px solid #cbd5e1;background:#fff;" />`
      : '';

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>${showReplacementMode ? 'Warranty Replacement Invoice' : 'Warranty Certificate'} - ${escapeHtmlSafe(rec.productName)}</title>
          <style>
            @page { size: A4 portrait; margin: 14mm; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 12px; color: #0f172a; }
            .header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #1e3a8a; padding-bottom: 12px; margin-bottom: 16px; }
            .brand { display: flex; align-items: center; gap: 12px; }
            .title { font-size: 20px; font-weight: 900; color: #1e3a8a; }
            .subtitle { font-size: 11px; color: #475569; margin-top: 2px; }
            .badge { display: inline-block; padding: 5px 12px; border-radius: 9999px; font-size: 11px; font-weight: 800; background: ${showReplacementMode ? '#fef3c7' : '#dcfce7'}; color: ${showReplacementMode ? '#92400e' : '#15803d'}; border: 1px solid ${showReplacementMode ? '#fcd34d' : '#86efac'}; margin-bottom: 14px; }
            .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 12px; margin-bottom: 14px; }
            .info-box { background: #f8fafc; border: 1px solid #cbd5e1; padding: 10px; border-radius: 8px; }
            .label { font-size: 10px; color: #64748b; font-weight: 800; text-transform: uppercase; }
            .val { font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px; }
            table { width: 100%; border-collapse: collapse; margin: 10px 0 14px 0; font-size: 12px; }
            th { background: #1e3a8a; color: #fff; text-align: left; padding: 7px 8px; font-size: 11px; }
            td { border: 1px solid #cbd5e1; padding: 7px 8px; vertical-align: top; }
            .terms { background: #eff6ff; border: 1px solid #bfdbfe; padding: 10px; border-radius: 8px; font-size: 11px; color: #1e40af; margin-top: 12px; line-height: 1.45; }
            .footer { margin-top: 28px; display: flex; justify-content: space-between; font-size: 11px; color: #475569; }
            .sig { width: 160px; border-top: 1px solid #64748b; padding-top: 4px; text-align: center; font-weight: 700; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="brand">
              ${logoHtml}
              <div>
                <div class="title">${escapeHtmlSafe(settings.shopName)}</div>
                <div class="subtitle">CR: ${escapeHtmlSafe(settings.crNumber || '94103-1')} • Phone: ${escapeHtmlSafe(settings.phone)}</div>
                <div class="subtitle">${escapeHtmlSafe(settings.address || 'Sitra, Kingdom of Bahrain')}</div>
              </div>
            </div>
            <div style="text-align:right;font-size:11px;">
              <div><strong>Invoice Ref:</strong> <span style="font-family:monospace;color:#1e3a8a;">${escapeHtmlSafe(rec.invoiceId)}</span></div>
              <div><strong>Original Sale Date:</strong> <span style="font-family:monospace;">${escapeHtmlSafe(formatDate(rec.saleDate))}</span></div>
              <div><strong>Times Changed:</strong> <span style="font-weight:900;color:#b45309;">${itemClaims.length} Time(s)</span></div>
            </div>
          </div>

          <div class="badge">${badgeText}</div>

          <div class="info-grid">
            <div class="info-box">
              <div class="label">Product / Model</div>
              <div class="val">${escapeHtmlSafe(rec.productName)}</div>
              <div style="font-size: 11px; color: #64748b;">${escapeHtmlSafe(rec.brand)} • ${escapeHtmlSafe(rec.category)}</div>
            </div>
            <div class="info-box">
              <div class="label">Original IMEI / Serial Number</div>
              <div class="val" style="font-family: monospace; color: #1d4ed8;">${escapeHtmlSafe(rec.imei)}</div>
            </div>
            <div class="info-box">
              <div class="label">Customer Details</div>
              <div class="val">${escapeHtmlSafe(rec.customerName)}</div>
              <div style="font-size: 11px; color: #475569;">${escapeHtmlSafe(rec.customerPhone || 'N/A')}</div>
            </div>
            <div class="info-box">
              <div class="label">Original Sale Date &amp; Price</div>
              <div class="val" style="font-family:monospace;">${escapeHtmlSafe(formatDate(rec.saleDate))}</div>
              <div style="font-size: 11px; color: #2563eb; font-weight: bold;">Amount: ${escapeHtmlSafe(formatCurrency(rec.sellPrice, settings.currency))}</div>
            </div>
            <div class="info-box">
              <div class="label">Warranty Coverage at Sale</div>
              <div class="val" style="color: ${rec.hasWarranty ? '#059669' : '#64748b'};">${escapeHtmlSafe(rec.warrantyDescription)}</div>
              <div style="font-size: 11px; color: #64748b;">${rec.hasWarranty && rec.warrantyDays > 0 ? `Duration: ${rec.warrantyDays} Days` : 'Manual Warranty Entry'}</div>
            </div>
            <div class="info-box">
              <div class="label">Expiry Date &amp; Current Status</div>
              <div class="val">${escapeHtmlSafe(statusLine)}</div>
              <div style="font-size: 11px; color: #64748b;">${escapeHtmlSafe(expiryLine)}</div>
            </div>
          </div>

          <div style="font-size:12px;font-weight:900;color:#1e3a8a;margin-bottom:4px;text-transform:uppercase;">
            Warranty Change / Replacement History (${itemClaims.length} Time${itemClaims.length === 1 ? '' : 's'})
          </div>
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Action</th>
                <th>Original Sale Date</th>
                <th>Change / Replace Date</th>
                <th>IMEI (Orig → New)</th>
                <th>Issue / Replacement Remark</th>
              </tr>
            </thead>
            <tbody>
              ${claimsRowsHtml}
            </tbody>
          </table>

          ${
            (settings.warrantyPolicy || '').trim()
              ? `<div class="terms">
                  <strong>Warranty Policy &amp; Conditions:</strong><br/>
                  ${escapeHtmlSafe(settings.warrantyPolicy!.trim())}
                </div>`
              : ''
          }

          <div class="footer">
            <div class="sig">Customer Signature</div>
            <div style="text-align:center;color:#94a3b8;">Printed: ${escapeHtmlSafe(new Date().toLocaleDateString())}</div>
            <div class="sig">Authorized Signatory<br/><span style="font-size:10px;color:#1e3a8a;">${escapeHtmlSafe(settings.shopName)}</span></div>
          </div>
        </body>
      </html>
    `;

    printHtmlViaHiddenIframe(html);
  };

  // Quick suggestions extracted from real invoices/items
  const recentSuggestions = useMemo(() => {
    const list: string[] = [];
    invoices.forEach((inv) => {
      if (
        inv.customerName &&
        inv.customerName !== 'Walk-in Customer' &&
        inv.customerName !== 'Due Customer' &&
        inv.customerName !== 'Cash Customer'
      ) {
        if (!list.includes(inv.customerName)) list.push(inv.customerName);
      }
      (inv.items || []).forEach((it) => {
        if (it.productName && !list.includes(it.productName)) list.push(it.productName);
      });
      if (inv.id && !list.includes(inv.id)) list.push(inv.id);
    });
    return list.slice(0, 5);
  }, [invoices]);

  const isSearchActive = searchQuery.trim().length > 0;
  const shouldShowResults = isSearchActive || showAllRecordsManually;

  return (
    <div className="space-y-6">
      {/* Top Header & Search Hero */}
      <div className="bg-gradient-to-r from-blue-900 via-blue-800 to-indigo-900 text-white rounded-2xl p-6 sm:p-7 shadow-xl border border-blue-700/60 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-700/80 text-blue-200 text-xs font-semibold mb-2 border border-blue-500/40">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>{language === 'bn' ? 'ওয়ারেন্টি ও ইনভয়েস অনুসন্ধান' : 'Warranty & Invoice Lookup'}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              {language === 'bn' ? 'ডিভাইস ওয়ারেন্টি ট্র্যাকার ও ইনভয়েস সার্চ' : 'Device Warranty Tracker & Lookup'}
            </h2>
            <p className="text-xs sm:text-sm text-blue-200 mt-0.5 max-w-2xl leading-relaxed">
              {language === 'bn'
                ? 'আইটেম নাম, কাস্টমার নাম, মোবাইল নম্বর বা ইনভয়েস নম্বর লিখলেই ইনভয়েসের তথ্য এবং ওয়ারেন্টি কতদিন বাকি তা সাথে সাথে চলে আসবে।'
                : 'Search by item name, customer name, mobile number, or invoice ID to instantly view invoice details and warranty days remaining.'}
            </p>
          </div>

          {/* Quick Stat Counter Pills */}
          <div className="flex flex-wrap sm:flex-nowrap gap-2 text-xs">
            <div className="px-3 py-1.5 rounded-xl bg-blue-950/70 border border-blue-600/60 flex items-center gap-1.5">
              <span className="text-blue-300 font-medium">{language === 'bn' ? 'মোট বিক্রয়:' : 'Total Sold:'}</span>
              <strong className="text-amber-400 font-mono font-black">{stats.totalSold}</strong>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-blue-950/70 border border-blue-600/60 flex items-center gap-1.5">
              <span className="text-emerald-300 font-medium">{language === 'bn' ? 'সচল ওয়ারেন্টি:' : 'Active:'}</span>
              <strong className="text-emerald-400 font-mono font-black">{stats.activeCount}</strong>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-blue-950/70 border border-blue-600/60 flex items-center gap-1.5">
              <span className="text-rose-300 font-medium">{language === 'bn' ? 'মেয়াদ শেষ:' : 'Expired:'}</span>
              <strong className="text-rose-400 font-mono font-black">{stats.expiredCount}</strong>
            </div>
          </div>
        </div>

        {/* Large Prominent Clean Search Input */}
        <div className="space-y-2 pt-1">
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value.trim().length > 0) {
                  setShowAllRecordsManually(false);
                }
              }}
              placeholder={
                searchField === 'item'
                  ? language === 'bn' ? 'পণ্যের নাম লিখে খুঁজুন (e.g. Samsung A15, Display, iPhone)...' : 'Search by item name / model (e.g. Samsung A15)...'
                  : searchField === 'customer'
                  ? language === 'bn' ? 'কাস্টমারের নাম লিখে খুঁজুন (e.g. Rahim, Bulbul)...' : 'Search by customer name (e.g. Rahim, Bulbul)...'
                  : searchField === 'phone'
                  ? language === 'bn' ? 'কাস্টমারের ফোন/মোবাইল নম্বর লিখুন...' : 'Search by customer phone number...'
                  : searchField === 'invoice'
                  ? language === 'bn' ? 'ইনভয়েস আইডি লিখুন (#INV-... বা নম্বর)...' : 'Search by invoice number (#INV-...)...'
                  : searchField === 'imei'
                  ? language === 'bn' ? 'IMEI বা সিরিয়াল নম্বর লিখুন...' : 'Search by IMEI / serial digits...'
                  : language === 'bn'
                  ? '🔍 আইটেম নাম (Samsung, iPhone), কাস্টমার নাম, ফোন নম্বর বা ইনভয়েস (#INV) লিখুন...'
                  : '🔍 Search by item name, customer name, mobile number, invoice (#INV) or IMEI...'
              }
              className="w-full bg-white text-slate-900 placeholder:text-slate-400 text-sm sm:text-base font-semibold rounded-2xl pl-11 pr-10 py-3.5 border-2 border-amber-400/90 focus:outline-none focus:ring-4 focus:ring-amber-400/30 shadow-lg transition-all"
            />
            <Search className="w-5 h-5 text-blue-700 absolute left-3.5 top-4 pointer-events-none" />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-3.5 p-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                title="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Quick Field Filters & Search Mode */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-blue-200 text-xs font-bold mr-1">
                {language === 'bn' ? 'সার্চ ফিল্টার:' : 'Filter By:'}
              </span>
              {(
                [
                  { id: 'all', labelBn: 'সকল ফিল্ড', labelEn: 'All Fields' },
                  { id: 'item', labelBn: 'পণ্যের নাম', labelEn: 'Item Name' },
                  { id: 'customer', labelBn: 'কাস্টমার নাম', labelEn: 'Customer' },
                  { id: 'phone', labelBn: 'মোবাইল নং', labelEn: 'Phone' },
                  { id: 'invoice', labelBn: 'ইনভয়েস নং', labelEn: 'Invoice No' },
                  { id: 'imei', labelBn: 'IMEI', labelEn: 'IMEI' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSearchField(f.id)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                    searchField === f.id
                      ? 'bg-amber-400 text-blue-950 shadow-xs'
                      : 'bg-blue-950/70 text-blue-200 hover:bg-blue-900 hover:text-white border border-blue-700/60'
                  }`}
                >
                  {language === 'bn' ? f.labelBn : f.labelEn}
                </button>
              ))}
            </div>

            {/* Quick Suggestions Chips */}
            {recentSuggestions.length > 0 && !isSearchActive && (
              <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                <span className="text-blue-300 font-medium">{language === 'bn' ? 'দ্রুত চেষ্টা করুন:' : 'Suggestions:'}</span>
                {recentSuggestions.map((sug, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSearchQuery(sug)}
                    className="px-2 py-0.5 rounded-md bg-blue-700/60 hover:bg-blue-600 text-amber-200 border border-blue-500/50 cursor-pointer font-mono transition-colors"
                  >
                    {sug}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 1. CLEAN INITIAL STATE (When user hasn't typed anything yet) */}
      {/* ========================================================================= */}
      {!shouldShowResults && (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center shadow-xs space-y-6">
          <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto shadow-inner">
            <ShieldCheck className="w-8 h-8 text-blue-600" />
          </div>

          <div className="max-w-md mx-auto space-y-2">
            <h3 className="text-lg sm:text-xl font-black text-slate-900">
              {language === 'bn' ? 'ওয়ারেন্টি ও ইনভয়েস অনুসন্ধান করুন' : 'Instant Warranty & Invoice Lookup'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              {language === 'bn'
                ? 'উপরের সার্চ বক্সে যেকোনো পণ্যের নাম (e.g. Samsung A15), কাস্টমারের নাম, মোবাইল নম্বর অথবা ইনভয়েস আইডি (#INV) লিখুন। সাথে সাথে সেই আইটেমের ইনভয়েসের তথ্য এবং ওয়ারেন্টি কতদিন বাকি তা চলে আসবে।'
                : 'Type any item name, customer name, mobile number, or invoice ID in the search box above to immediately see the invoice details and remaining warranty.'}
            </p>
          </div>

          {/* Quick suggestion buttons */}
          {recentSuggestions.length > 0 && (
            <div className="pt-2">
              <span className="text-xs font-bold text-slate-400 block mb-2">
                {language === 'bn' ? 'সাম্প্রতিক রেকর্ড থেকে সার্চ করতে ক্লিক করুন:' : 'Click to quickly test search:'}
              </span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {recentSuggestions.map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSearchQuery(item)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 border border-slate-200 text-xs font-bold text-slate-700 transition-all cursor-pointer shadow-2xs"
                  >
                    🔍 {item}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Option to toggle viewing all records */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setShowAllRecordsManually(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <Layers className="w-4 h-4 text-amber-400" />
              <span>
                {language === 'bn'
                  ? `সকল বিক্রয় ও ওয়ারেন্টি রেকর্ড একসাথে দেখুন (${stats.totalSold} টি)`
                  : `Browse All Warranty & Sold Records (${stats.totalSold})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. RESULTS STATE (When user searched OR clicked Browse All) */}
      {/* ========================================================================= */}
      {shouldShowResults && (
        <div className="space-y-4 animate-in fade-in duration-200">
          {/* Status Filter Tabs & Results Count Bar */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              <span className="text-slate-400 mr-1 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5" />
                {t.status}:
              </span>
              <button
                onClick={() => setFilterStatus('all')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  filterStatus === 'all'
                    ? 'bg-blue-900 text-white font-bold'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.allWarranties} ({stats.totalSold})
              </button>
              <button
                onClick={() => setFilterStatus('active')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  filterStatus === 'active'
                    ? 'bg-emerald-600 text-white font-bold'
                    : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                {t.activeWarranty} ({stats.activeCount})
              </button>
              <button
                onClick={() => setFilterStatus('expiring')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  filterStatus === 'expiring'
                    ? 'bg-amber-600 text-white font-bold'
                    : 'text-amber-700 hover:bg-amber-50'
                }`}
              >
                {t.expiringSoon} ({stats.expiringCount})
              </button>
              <button
                onClick={() => setFilterStatus('expired')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  filterStatus === 'expired'
                    ? 'bg-rose-600 text-white font-bold'
                    : 'text-rose-700 hover:bg-rose-50'
                }`}
              >
                {t.expiredWarranty} ({stats.expiredCount})
              </button>
              <button
                onClick={() => setFilterStatus('stock')}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  filterStatus === 'stock'
                    ? 'bg-indigo-600 text-white font-bold'
                    : 'text-indigo-700 hover:bg-indigo-50'
                }`}
              >
                {t.inStockWarranty} ({stats.inStockCount})
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="text-xs font-semibold text-slate-500">
                {language === 'bn' ? 'ফলাফল পাওয়া গেছে: ' : 'Found: '}
                <strong className="text-blue-900 font-mono font-black text-sm">{filteredRecords.length}</strong>
              </div>
              {showAllRecordsManually && !isSearchActive && (
                <button
                  type="button"
                  onClick={() => setShowAllRecordsManually(false)}
                  className="text-xs text-blue-600 hover:text-blue-800 font-bold underline cursor-pointer"
                >
                  {language === 'bn' ? 'ক্লিন ভিউতে ফিরুন' : 'Back to Clean View'}
                </button>
              )}
            </div>
          </div>

          {/* Results Cards List */}
          {filteredRecords.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-xs space-y-3">
              <ShieldCheck className="w-12 h-12 text-slate-300 mx-auto" />
              <h4 className="text-base font-bold text-slate-800">
                {language === 'bn' ? 'কোনো ওয়ারেন্টি বা ইনভয়েস রেকর্ড মেলেনি' : 'No Matching Warranty Records Found'}
              </h4>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {language === 'bn'
                  ? 'অনুগ্রহ করে আইটেম নাম, কাস্টমারের নাম, ফোন নম্বর বা ইনভয়েস আইডি ঠিক আছে কিনা যাচাই করুন।'
                  : 'Please verify the item model, customer name, mobile digits, or invoice number.'}
              </p>
              <div className="pt-2">
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSearchField('all');
                    setFilterStatus('all');
                  }}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer transition-colors shadow-xs"
                >
                  {language === 'bn' ? 'সার্চ রিসেট করুন' : 'Reset Search'}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredRecords.map((rec) => {
                const hasInvoice = !!rec.invoice;
                const itemClaims = !rec.isInStock ? getClaimsForRecord(rec) : [];

                return (
                  <div
                    key={rec.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs hover:shadow-md transition-all flex flex-col justify-between group"
                  >
                    <div>
                      {/* Top Header: Device Name & Status Badge */}
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div>
                          <span className="text-[10px] font-bold tracking-wider text-blue-700 uppercase bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                            {rec.category} • {rec.brand}
                          </span>
                          <h3 className="font-extrabold text-base text-slate-900 mt-1 group-hover:text-blue-900 transition-colors">
                            {rec.productName}
                          </h3>
                          <div className="flex items-center gap-1.5 mt-1 text-xs flex-wrap">
                            <Barcode className="w-3.5 h-3.5 text-slate-400" />
                            <span className="font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded text-[11px]">
                              IMEI / Serial: {rec.imei}
                            </span>
                            {itemClaims.length > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-black px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                                <RefreshCw className="w-3 h-3" />
                                {isBn
                                  ? `${itemClaims.length} বার পরিবর্তন`
                                  : `Changed ${itemClaims.length}x`}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Status Badge */}
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {rec.isInStock ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                              <Smartphone className="w-3 h-3 text-blue-600" />
                              {t.inStockStatus}
                            </span>
                          ) : !rec.hasWarranty ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                              <ShieldCheck className="w-3 h-3 text-slate-400" />
                              {language === 'bn' ? 'ওয়ারেন্টি নেই' : 'No Warranty'}
                            </span>
                          ) : rec.warrantyDays === 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                              <CheckCircle2 className="w-3 h-3 text-blue-600" />
                              {language === 'bn' ? 'ওয়ারেন্টি যুক্ত' : 'Warranty Recorded'}
                            </span>
                          ) : rec.isExpired ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                              <XCircle className="w-3 h-3 text-rose-600" />
                              {t.expiredStatus}
                            </span>
                          ) : rec.isExpiringSoon ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-300 animate-pulse">
                              <AlertTriangle className="w-3 h-3 text-amber-600" />
                              {t.expiringSoonStatus}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              {t.activeStatus}
                            </span>
                          )}

                          {/* Kotodin Baki Highlight Pill */}
                          {!rec.isInStock && rec.hasWarranty && rec.warrantyDays > 0 && (
                            <div
                              className={`text-xs font-black px-2.5 py-0.5 rounded-md border font-mono ${
                                rec.isExpired
                                  ? 'bg-rose-100 text-rose-800 border-rose-300'
                                  : rec.isExpiringSoon
                                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              }`}
                            >
                              {rec.isExpired
                                ? `${Math.abs(rec.daysRemaining)} ${t.expiredDaysAgo}`
                                : `⚡ ${rec.daysRemaining} ${t.daysLeft}`}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* ========================================================= */}
                      {/* WARRANTY KOTODIN BAKI & MAIN SALE WARRANTY CARD */}
                      {/* ========================================================= */}
                      <div
                        className={`rounded-xl p-3.5 border-2 shadow-xs mb-3 space-y-2.5 ${
                          !rec.hasWarranty
                            ? 'bg-slate-50/80 border-slate-200'
                            : rec.warrantyDays === 0
                            ? 'bg-blue-50/60 border-blue-200'
                            : rec.isExpired
                            ? 'bg-rose-50/60 border-rose-200'
                            : rec.isExpiringSoon
                            ? 'bg-amber-50/70 border-amber-300'
                            : 'bg-gradient-to-r from-emerald-50/90 via-teal-50/70 to-blue-50/70 border-emerald-300'
                        }`}
                      >
                        {/* Remaining Days Banner (KOTODIN BAKI) */}
                        {!rec.isInStock && rec.hasWarranty && rec.warrantyDays > 0 && (
                          <div className="flex items-center justify-between pb-2 border-b border-slate-200/60">
                            <div className="flex items-center gap-2">
                              <Clock className={`w-4 h-4 ${rec.isExpired ? 'text-rose-600' : 'text-emerald-600'}`} />
                              <span className="text-xs font-extrabold uppercase tracking-wide text-slate-800">
                                {language === 'bn' ? 'ওয়ারেন্টি কতদিন বাকি:' : 'Warranty Days Left:'}
                              </span>
                            </div>

                            <span
                              className={`text-xs font-black px-3 py-1 rounded-full font-mono ${
                                rec.isExpired
                                  ? 'bg-rose-600 text-white'
                                  : rec.isExpiringSoon
                                  ? 'bg-amber-500 text-white animate-pulse'
                                  : 'bg-emerald-600 text-white'
                              }`}
                            >
                              {rec.isExpired
                                ? (language === 'bn' ? `❌ ${Math.abs(rec.daysRemaining)} দিন আগে শেষ` : `Expired ${Math.abs(rec.daysRemaining)} days ago`)
                                : (language === 'bn' ? `⚡ আর ${rec.daysRemaining} দিন বাকি` : `⚡ ${rec.daysRemaining} Days Left`)}
                            </span>
                          </div>
                        )}

                        {/* Main Sale Invoice Warranty description */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                              <ShieldCheck className={`w-3.5 h-3.5 ${rec.hasWarranty ? 'text-blue-600' : 'text-slate-400'}`} />
                              {language === 'bn' ? 'লিখিত ওয়ারেন্টি তথ্য' : 'Entered Warranty Terms'}
                            </span>
                            <span className="text-[10px] font-bold text-slate-500 font-mono">
                              {rec.hasWarranty
                                ? rec.warrantyDays > 0
                                  ? `${rec.warrantyDays} Days`
                                  : language === 'bn'
                                  ? 'কাস্টম'
                                  : 'Custom Terms'
                                : language === 'bn'
                                ? 'দেওয়া হয়নি'
                                : 'Not Set'}
                            </span>
                          </div>

                          <div
                            className={`text-sm font-black p-2 rounded-lg border shadow-2xs ${
                              rec.hasWarranty
                                ? 'text-slate-900 bg-white/95 border-slate-200'
                                : 'text-slate-400 bg-white/70 border-slate-200 italic font-semibold'
                            }`}
                          >
                            {rec.warrantyDescription}
                          </div>
                        </div>

                        {/* Dates grid */}
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/60 text-xs">
                          <div>
                            <span className="text-slate-400 block text-[10px] uppercase font-bold">{t.saleDate}</span>
                            <strong className="text-slate-700 font-mono">{formatDate(rec.saleDate)}</strong>
                          </div>
                          <div>
                            <span className="text-slate-400 block text-[10px] uppercase font-bold">{t.expiresOn}</span>
                            <strong className={`font-mono ${rec.isExpired ? 'text-rose-600' : 'text-slate-700'}`}>
                              {rec.isInStock
                                ? 'Active Stock'
                                : !rec.hasWarranty
                                ? 'N/A'
                                : rec.warrantyDays > 0 && rec.expiryDate
                                ? formatDate(rec.expiryDate)
                                : language === 'bn'
                                ? 'কাস্টম শর্ত'
                                : 'Custom'}
                            </strong>
                          </div>
                        </div>
                      </div>

                      {/* Warranty Change / Replacement Remarks Log Panel (on Sold Items) */}
                      {!rec.isInStock && (
                        <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black text-amber-950 uppercase tracking-wide flex items-center gap-1.5">
                              <RefreshCw className="w-3.5 h-3.5 text-amber-700" />
                              {isBn
                                ? `ওয়ারেন্টি পরিবর্তন ও রিমার্ক (${itemClaims.length} বার)`
                                : `Warranty Changes & Remarks (${itemClaims.length})`}
                            </span>
                            {hasInvoice && onUpdateInvoice && (
                              <button
                                type="button"
                                onClick={() => openClaimModal(rec)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold shadow-2xs cursor-pointer transition-colors"
                              >
                                <PlusCircle className="w-3 h-3" />
                                <span>{isBn ? 'পরিবর্তন / রিমার্ক লিখুন' : '+ Change / Remark'}</span>
                              </button>
                            )}
                          </div>

                          {itemClaims.length > 0 ? (
                            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                              {itemClaims.map((claim, cIdx) => (
                                <div
                                  key={claim.id}
                                  className="p-2 rounded-lg bg-white border border-amber-200/80 text-[11px] space-y-0.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-black text-amber-900">
                                      #{claim.claimNumber || cIdx + 1} • {claim.actionType}
                                    </span>
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono text-[10px] font-bold text-slate-600">
                                        {isBn ? 'পরিবর্তন:' : 'Changed:'} {formatDate(claim.replacementDate)}
                                      </span>
                                      {canDeleteRecords && onUpdateInvoice && (
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveWarrantyClaim(rec, claim.id)}
                                          className="text-rose-500 hover:text-rose-700 p-0.5 cursor-pointer"
                                          title={isBn ? 'মুছুন' : 'Delete Entry'}
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-mono">
                                    {isBn ? 'আসল বিক্রয়ের তারিখ:' : 'Orig Sale Date:'}{' '}
                                    <strong className="text-slate-700">{formatDate(claim.originalSaleDate || rec.saleDate)}</strong>
                                    {claim.replacementImei ? ` • New IMEI: ${claim.replacementImei}` : ''}
                                  </div>
                                  <div className="text-slate-800 font-semibold">
                                    <Edit3 className="w-3 h-3 inline text-amber-600 mr-1" />
                                    {claim.issueRemark}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="text-[11px] text-amber-900/70 italic">
                              {isBn
                                ? 'এখনও কোনো পরিবর্তন/রিপ্লেস রেকর্ড নেই (০ বার)। কাস্টমার সমস্যা নিয়ে আসলে রিমার্ক ও তারিখ যোগ করুন।'
                                : '0 changes recorded. Click "+ Change / Remark" when customer brings this item for warranty exchange/service.'}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Customer & Sale Invoice Info */}
                      {!rec.isInStock && (
                        <div className="flex items-center justify-between bg-blue-50/60 p-3 rounded-xl border border-blue-100 text-xs text-slate-700 mb-3">
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 font-bold text-slate-900">
                              <User className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span>{rec.customerName}</span>
                            </div>
                            {rec.customerPhone && (
                              <div className="flex items-center gap-1.5 text-slate-600 text-[11px] font-mono">
                                <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>{rec.customerPhone}</span>
                              </div>
                            )}
                          </div>

                          <div className="text-right">
                            <span className="text-[10px] text-slate-400 block font-bold uppercase">
                              {language === 'bn' ? 'ইনভয়েস নম্বর' : 'Invoice'}
                            </span>
                            <span className="font-mono font-black text-blue-700 text-xs">{rec.invoiceId}</span>
                            <div className="text-xs font-mono font-extrabold text-slate-900">
                              {formatCurrency(rec.sellPrice, settings.currency)}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Bottom Action Buttons: Open Invoice, WhatsApp, Print Replacement Invoice */}
                    <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 mt-auto">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* View Full Invoice button */}
                        {hasInvoice ? (
                          <button
                            onClick={() => {
                              if (rec.invoice) {
                                onViewInvoice(rec.invoice);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer active:scale-95"
                            title={language === 'bn' ? 'সম্পূর্ণ ইনভয়েস মেমো দেখুন (হোয়াটসঅ্যাপ ও প্রিন্ট অপশনসহ)' : 'View full invoice memo (with WhatsApp & print options)'}
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{language === 'bn' ? 'ইনভয়েস দেখুন' : 'View Invoice'}</span>
                          </button>
                        ) : null}

                        {/* Direct WhatsApp button if phone exists */}
                        {rec.customerPhone && rec.invoice && (
                          <button
                            onClick={() => {
                              const mode = settings.whatsAppTargetApp === 'desktop' ? 'desktop' : 'web';
                              const url = generateWhatsAppInvoiceUrl(rec.invoice!, settings, rec.customerPhone, mode);
                              openWhatsAppLink(url);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer shadow-2xs"
                            title="Send invoice memo via WhatsApp"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </button>
                        )}

                        {/* Print Warranty / Replacement Invoice */}
                        <button
                          onClick={() => handlePrintWarrantySlip(rec, itemClaims.length > 0)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold cursor-pointer transition-colors"
                          title={
                            isBn
                              ? 'আসল বিক্রয় ও পরিবর্তনের তারিখসহ ওয়ারেন্টি / রিপ্লেসমেন্ট ইনভয়েস প্রিন্ট করুন'
                              : 'Print Warranty / Replacement Invoice with Original Sale Date & Change Dates'
                          }
                        >
                          <Printer className="w-3.5 h-3.5 text-amber-300" />
                          <span>
                            {itemClaims.length > 0
                              ? isBn
                                ? 'পরিবর্তন ইনভয়েস'
                                : 'Replacement Invoice'
                              : t.print}
                          </span>
                        </button>
                      </div>

                      {/* Create Repair Job */}
                      <div className="flex items-center gap-1.5">
                        {onCreateRepairJob && (
                          <button
                            onClick={() => {
                              onCreateRepairJob({
                                customerName: rec.customerName,
                                customerPhone: rec.customerPhone,
                                deviceModel: rec.productName,
                                imeiOrSerial: rec.imei,
                              });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer transition-colors"
                            title="If device has damage or issue, send directly to Servicing / Repair job"
                          >
                            <Wrench className="w-3 h-3 text-amber-600" />
                            <span>{t.createRepairJob}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Interactive Invoice Preview Modal */}
      {selectedRecordForPreview && selectedRecordForPreview.invoice && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-300 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Top Bar */}
            <div className="px-5 py-3.5 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-amber-400" />
                <div>
                  <h3 className="font-bold text-sm sm:text-base">
                    {language === 'bn' ? 'ইনভয়েস প্রিভিউ ও বিস্তারিত' : 'Original Invoice Preview'}
                  </h3>
                  <p className="text-[11px] text-blue-200">
                    Invoice ID: <strong className="font-mono text-white">{selectedRecordForPreview.invoice.id}</strong>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedRecordForPreview(null)}
                className="text-blue-300 hover:text-white p-1 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Printable Invoice View */}
            <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-800">
              {/* Shop Branding Header */}
              <div className="border-b border-slate-200 pb-4 flex items-start justify-between gap-4">
                <div className="flex items-center gap-3">
                  <img
                    src={settings.logoUrl || '/logo.jpg'}
                    alt="Shop Logo"
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200"
                  />
                  <div>
                    <h2 className="text-base font-black text-slate-900">{settings.shopName}</h2>
                    <p className="text-[11px] text-slate-500 font-medium">
                      CR: {settings.crNumber || '94103-1'} • Sitra, Bahrain 🇧🇭
                    </p>
                    <p className="text-[11px] text-blue-700 font-semibold">Phone: {settings.phone}</p>
                  </div>
                </div>

                <div className="text-right">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    INVOICE RECEIPT
                  </span>
                  <div className="text-sm font-extrabold font-mono text-blue-900">
                    {selectedRecordForPreview.invoice.id}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                    {formatDate(selectedRecordForPreview.invoice.date)}
                  </div>
                </div>
              </div>

              {/* Customer Info Card */}
              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 grid grid-cols-2 gap-3">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Customer Name</span>
                  <div className="font-bold text-slate-900 text-sm mt-0.5">
                    {selectedRecordForPreview.invoice.customerName}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Contact Phone</span>
                  <div className="font-mono font-bold text-slate-800 text-sm mt-0.5">
                    {selectedRecordForPreview.invoice.customerPhone || 'N/A'}
                  </div>
                </div>
              </div>

              {/* Items Table */}
              <div>
                <h4 className="font-bold text-xs text-slate-700 uppercase tracking-wider mb-2">Purchased Items</h4>
                <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                  <div className="bg-slate-100/80 px-3 py-2 font-bold text-[11px] text-slate-600 grid grid-cols-12 gap-2">
                    <span className="col-span-6">Item &amp; Warranty</span>
                    <span className="col-span-2 text-center">Qty</span>
                    <span className="col-span-2 text-right">Unit Price</span>
                    <span className="col-span-2 text-right">Total</span>
                  </div>

                  {selectedRecordForPreview.invoice.items.map((item, idx) => (
                    <div key={idx} className="p-3 text-xs grid grid-cols-12 gap-2 items-center bg-white">
                      <div className="col-span-6">
                        <div className="font-bold text-slate-900">{item.productName}</div>
                        {item.imeis && item.imeis.length > 0 && (
                          <div className="font-mono text-[10px] text-blue-700 font-bold mt-0.5">
                            IMEI: {item.imeis.join(', ')}
                          </div>
                        )}
                        {sanitizeItemWarranty(item.warranty) && (
                          <div className="text-[10px] text-emerald-700 flex items-center gap-1 mt-0.5 font-semibold">
                            <ShieldCheck className="w-3 h-3 text-emerald-600" />
                            <span>Warranty: {sanitizeItemWarranty(item.warranty)}</span>
                          </div>
                        )}
                      </div>
                      <div className="col-span-2 text-center font-bold">{item.quantity}</div>
                      <div className="col-span-2 text-right font-mono font-semibold">
                        {formatCurrency(item.sellPrice, settings.currency)}
                      </div>
                      <div className="col-span-2 text-right font-mono font-bold text-slate-900">
                        {formatCurrency(item.lineTotal, settings.currency)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Financial Totals */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex justify-end">
                <div className="w-64 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal:</span>
                    <span className="font-mono font-semibold">
                      {formatCurrency(selectedRecordForPreview.invoice.subtotal, settings.currency)}
                    </span>
                  </div>
                  {selectedRecordForPreview.invoice.discount > 0 && (
                    <div className="flex justify-between text-rose-600 font-semibold">
                      <span>Discount:</span>
                      <span className="font-mono">
                        -{formatCurrency(selectedRecordForPreview.invoice.discount, settings.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-black text-slate-900 border-t border-slate-200 pt-2">
                    <span>Grand Total:</span>
                    <span className="font-mono text-blue-900">
                      {formatCurrency(selectedRecordForPreview.invoice.total, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs font-bold text-emerald-700 pt-1">
                    <span>Paid Amount ({selectedRecordForPreview.invoice.paymentMethod}):</span>
                    <span className="font-mono">
                      {formatCurrency(selectedRecordForPreview.invoice.paidAmount ?? selectedRecordForPreview.invoice.total, settings.currency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Terms and Warranty Note */}
              <div className="p-3 bg-blue-50/70 rounded-xl border border-blue-200 text-[11px] text-blue-900 space-y-1">
                <strong className="block text-blue-950">Shop Warranty Policy &amp; Terms:</strong>
                <p className="text-slate-700 leading-relaxed">
                  {selectedRecordForPreview.invoice.termsAndConditions || settings.warrantyPolicy || settings.defaultTerms}
                </p>
              </div>
            </div>

            {/* Modal Bottom Actions */}
            <div className="p-4 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                onClick={() => setSelectedRecordForPreview(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 font-bold text-slate-700 text-xs transition-colors cursor-pointer"
              >
                {t.close}
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const inv = selectedRecordForPreview.invoice;
                    setSelectedRecordForPreview(null);
                    onViewInvoice(inv!);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{language === 'bn' ? 'সম্পূর্ণ ইনভয়েস এডিটর / প্রিন্টার খুলুন' : 'Open Full Invoice Maker'}</span>
                </button>

                <button
                  onClick={() => handlePrintWarrantySlip(selectedRecordForPreview, true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t.printWarrantyCard}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Record Warranty Change / Replacement Remark */}
      {claimModalRecord && (
        <div className="fixed inset-0 z-[90] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-amber-300 max-w-lg w-full overflow-hidden">
            <div className="px-5 py-3.5 bg-gradient-to-r from-amber-700 to-amber-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-5 h-5 text-amber-200" />
                <div>
                  <h3 className="font-bold text-sm sm:text-base">
                    {isBn ? 'ওয়ারেন্টি পরিবর্তন / রিমার্ক যোগ করুন' : 'Record Warranty Change / Remark'}
                  </h3>
                  <p className="text-[11px] text-amber-100">
                    {claimModalRecord.productName} • Invoice {claimModalRecord.invoiceId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClaimModalRecord(null)}
                className="p-1 rounded-lg hover:bg-amber-800 text-amber-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveWarrantyClaim} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    {isBn ? 'আসল বিক্রয়ের তারিখ' : 'Original Sale Date'}
                  </span>
                  <strong className="font-mono text-slate-900">{formatDate(claimModalRecord.saleDate)}</strong>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    {isBn ? 'পূর্ববর্তী পরিবর্তন সংখ্যা' : 'Previous Changes'}
                  </span>
                  <strong className="font-mono text-amber-800">
                    {getClaimsForRecord(claimModalRecord).length}{' '}
                    {isBn ? 'বার (নতুন #' : 'time(s) (New #'}
                    {getClaimsForRecord(claimModalRecord).length + 1}
                    {isBn ? ')' : ')'}
                  </strong>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  {isBn ? 'কার্যক্রমের ধরন' : 'Action Type'}
                </label>
                <select
                  value={claimActionType}
                  onChange={(e) => setClaimActionType(e.target.value as any)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-900 bg-white focus:ring-2 focus:ring-amber-500"
                >
                  <option value="Replaced">{isBn ? 'Replaced (নতুন আইটেম দেওয়া হয়েছে)' : 'Replaced (New Unit/Item Given)'}</option>
                  <option value="Warranty Exchange">{isBn ? 'Warranty Exchange (এক্সচেঞ্জ)' : 'Warranty Exchange'}</option>
                  <option value="Repaired / Serviced">{isBn ? 'Repaired / Serviced (সার্ভিসিং)' : 'Repaired / Serviced Under Warranty'}</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    {isBn ? 'পরিবর্তন / রিপ্লেস তারিখ' : 'Change / Replacement Date'}
                  </label>
                  <input
                    type="date"
                    value={claimDate}
                    onChange={(e) => setClaimDate(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:ring-2 focus:ring-amber-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    {isBn ? 'নতুন IMEI / Serial (যদি থাকে)' : 'New Replacement IMEI (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={claimNewImei}
                    onChange={(e) => setClaimNewImei(e.target.value)}
                    placeholder={isBn ? 'বদলে দিলে নতুন IMEI লিখুন...' : 'Enter new IMEI if unit swapped...'}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  {isBn ? 'সমস্যা ও পরিবর্তন রিমার্ক (বাধ্যতামূলক)' : 'Issue & Replacement Remark (Required)'}
                </label>
                <textarea
                  rows={3}
                  value={claimRemark}
                  onChange={(e) => setClaimRemark(e.target.value)}
                  placeholder={
                    isBn
                      ? 'যেমন: ডিসপ্লে টাচ কাজ করছিল না, ওয়ারেন্টিতে নতুন পিস পরিবর্তন করে দেওয়া হয়েছে...'
                      : 'e.g., Speaker/touch fault - replaced under warranty (#1 time)...'
                  }
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {claimError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                  {claimError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setClaimModalRecord(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingClaim}
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSavingClaim
                      ? isBn
                        ? 'সংরক্ষণ হচ্ছে...'
                        : 'Saving...'
                      : isBn
                      ? 'রিমার্ক ও তারিখ সেভ করুন'
                      : 'Save Change & Remark'}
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
