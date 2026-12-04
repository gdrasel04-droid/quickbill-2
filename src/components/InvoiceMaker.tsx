import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  Printer,
  Phone,
  ShieldCheck,
  CheckCircle2,
  Copy,
  X,
  MessageSquare,
  Receipt,
  Trash2,
  Wrench,
  Download,
  Image as ImageIcon,
  Check,
  Paperclip,
  Upload,
  Edit3,
  Save,
  Plus,
  RotateCcw,
  Calendar,
  DollarSign,
  CreditCard,
  AlertCircle,
  ExternalLink,
  RefreshCw,
  Palette,
  Share2,
  FileSpreadsheet,
  MapPin,
  Mail,
  User,
} from 'lucide-react';
import html2canvas from 'html2canvas';
import { A4InvoiceTheme, BankAccount, FieldAgent, Invoice, InvoiceReturnCancelRefundPayload, PaymentMethod, SaleItem, ShopSettings } from '../types';
import {
  buildRecordPaymentFields,
  computeCardFeeAmount,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  isCardPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector, BenefitPayConfirmModal } from './BenefitPayAlertModal';
import { A4_INVOICE_THEMES, getA4ThemeConfig } from '../utils/a4Themes';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatWhatsAppPhoneNumber,
  generateWhatsAppInvoiceText,
  generateWhatsAppInvoiceUrl,
  getCurrencyDecimals,
  getShopCountryLabels,
  openWhatsAppLink,
  optimizeImageForStorage,
  sanitizeItemWarranty,
} from '../utils/helpers';
import { computeA4InvoiceBreakdown, getInvoiceVisualPalette } from '../utils/invoiceFormatting';
import { BarcodeView } from './BarcodeView';
import { VatQrCodeView } from './VatQrCodeView';
import { InvoiceReturnModal } from './InvoiceReturnModal';
import { InvoiceShareModal } from './InvoiceShareModal';
import {
  GeneratedInvoicePdf,
  generateInvoicePdf,
  shareInvoicePdf,
  triggerBlobDownload,
} from '../utils/invoicePdfShare';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { calculateInvoiceFinancials, extractLocalDateString, formatLocalDateIso, isExclusiveVatInvoice } from '../utils/calculations';
import { Language } from '../utils/i18n';
import { cleanupThermalPrintPortal, isDesktopApp } from '../utils/thermalReceiptPrinter';
import { printBillBySettingsSmart } from '../utils/silentPrintBridge';
import { sendInvoiceViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import { getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import { createInstantInvoiceCanvas, isMobileDevice, preloadLogoImage, preloadOptionalImage } from '../utils/whatsappDispatch';
import { shouldShowVatQr } from '../utils/vatQrGenerator';
import { rsAlert } from './RSDialog';

interface InvoiceMakerProps {
  invoice: Invoice;
  settings: ShopSettings;
  fieldAgents?: FieldAgent[];
  bankAccounts?: BankAccount[];
  onClose: () => void;
  onUpdateInvoice?: (updatedInvoice: Invoice) => void;
  onDeleteInvoice?: (invoiceId: string) => void;
  onReturnCancelRefundInvoice?: (payload: InvoiceReturnCancelRefundPayload) => void | Promise<void>;
  initialEditMode?: boolean;
  autoSendWhatsApp?: boolean;
  language?: Language;
}

export const InvoiceMaker: React.FC<InvoiceMakerProps> = ({
  invoice,
  settings,
  fieldAgents = [],
  bankAccounts = [],
  onClose,
  onUpdateInvoice,
  onReturnCancelRefundInvoice,
  initialEditMode = false,
  autoSendWhatsApp = false,
  language = 'en',
}) => {
  const isBn = language === 'bn';
  // Main view state
  const [customerPhone, setCustomerPhone] = useState(invoice.customerPhone || '');
  const [customerName, setCustomerName] = useState(invoice.customerName || '');
  const [terms, setTerms] = useState(
    settings.warrantyPolicy !== undefined
      ? settings.warrantyPolicy.trim()
      : (settings.defaultTerms && settings.defaultTerms.trim()) ||
        (invoice.termsAndConditions && invoice.termsAndConditions.trim()) ||
        ''
  );
  const [attachedPhotoUrl, setAttachedPhotoUrl] = useState<string | null>(
    invoice.attachedPhotoUrl || null
  );
  const [copiedNotification, setCopiedNotification] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [isGeneratingImage, setIsGeneratingImage] = useState(false);
  const [whatsappImageReadyNotice, setWhatsappImageReadyNotice] = useState<string | null>(null);
  const [autoDownloadPhoto, setAutoDownloadPhoto] = useState<boolean>(() => {
    return settings.autoDownloadInvoiceOnWhatsApp === true;
  });
  const [showReturnModal, setShowReturnModal] = useState<boolean>(false);
  const [shareModalPdf, setShareModalPdf] = useState<GeneratedInvoicePdf | null>(null);
  const [isSharingPdf, setIsSharingPdf] = useState<boolean>(false);
  const [isDownloadingDirectPdf, setIsDownloadingDirectPdf] = useState<boolean>(false);

  const handleDownloadDirectPdf = async () => {
    setIsDownloadingDirectPdf(true);
    try {
      const pdf = await generateInvoicePdf(invoice, settings, a4Theme);
      triggerBlobDownload(pdf.blob, pdf.filename);
      setWhatsappImageReadyNotice(
        isBn
          ? `ইনভয়েস #${invoice.id} এর PDF ডাউনলোড হয়েছে।`
          : `Invoice #${invoice.id} PDF downloaded (${pdf.filename}).`
      );
      setTimeout(() => setWhatsappImageReadyNotice(null), 4000);
    } catch (err) {
      console.error('[InvoiceMaker Direct PDF error]:', err);
      setWhatsappImageReadyNotice(
        isBn ? 'PDF তৈরি করতে সমস্যা হয়েছে।' : 'Could not generate invoice PDF.'
      );
      setTimeout(() => setWhatsappImageReadyNotice(null), 4000);
    } finally {
      setIsDownloadingDirectPdf(false);
    }
  };

  const handleDownloadInvoiceExcel = () => {
    const cur = settings.currency || 'BHD';
    const safeId = (invoice.id || 'INV').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fin = calculateInvoiceFinancials(invoice);
    exportWorkbookToExcel({
      filename: `Invoice-${safeId}`,
      sheets: [
        {
          name: 'Invoice Summary',
          title: `${settings.shopName || 'Shop'} - Invoice #${invoice.id}`,
          subtitle: `Date: ${formatDateTime(invoice.date)} | Customer: ${customerName || invoice.customerName || 'Walk-in'} | Phone: ${customerPhone || invoice.customerPhone || 'N/A'}`,
          headers: ['Field', 'Value'],
          rows: [
            ['Invoice #', invoice.id],
            ['Date', formatDateTime(invoice.date)],
            ['Customer Name', customerName || invoice.customerName || 'Walk-in Customer'],
            ['Customer Phone', customerPhone || invoice.customerPhone || 'N/A'],
            ['Payment Method', invoice.paymentMethod],
            ['Payment Status', invoice.paymentStatus],
            ['Invoice Status', invoice.invoiceStatus || 'Active'],
            ['Subtotal (' + cur + ')', Number((invoice.subtotal || 0).toFixed(3))],
            ['Discount (' + cur + ')', Number((invoice.discount || 0).toFixed(3))],
            ['VAT (' + cur + ')', Number((invoice.tax || 0).toFixed(3))],
            ['Grand Total (' + cur + ')', Number(fin.grossInvoiceTotal.toFixed(3))],
            ...(fin.cardFeeAmount > 0
              ? [
                  ['Card Fee (' + cur + ')', Number(fin.cardFeeAmount.toFixed(3))],
                  ['Net Sale (' + cur + ')', Number(fin.totalSale.toFixed(3))],
                ]
              : []),
            ['Paid (' + cur + ')', Number(fin.paidAmount.toFixed(3))],
            ['Due (' + cur + ')', Number(fin.dueAmount.toFixed(3))],
            ['Refund (' + cur + ')', Number((invoice.refundAmount || 0).toFixed(3))],
          ],
        },
        {
          name: 'Invoice Items',
          headers: ['SL', 'Product / Service', 'Type', 'Qty', `Unit Price (${cur})`, `Line Total (${cur})`, 'IMEIs / Serials', 'Warranty'],
          rows: (invoice.items || []).map((it, idx) => [
            idx + 1,
            it.productName,
            it.isService ? 'Service' : 'Product',
            it.quantity,
            Number((it.sellPrice || 0).toFixed(3)),
            Number((it.lineTotal || 0).toFixed(3)),
            (it.imeis || []).join(', '),
            it.warranty || '-',
          ]),
        },
      ],
    });
  };

  const handleSharePdf = async () => {
    setIsSharingPdf(true);
    try {
      const result = await shareInvoicePdf(invoice, settings, a4Theme);
      if (!result.sharedNatively) {
        triggerBlobDownload(result.pdf.blob, result.pdf.filename);
        setShareModalPdf(result.pdf);
      } else if (!result.cancelled) {
        setWhatsappImageReadyNotice(
          isBn
            ? `ইনভয়েস #${invoice.id} এর PDF সফলভাবে শেয়ার হয়েছে।`
            : `Invoice #${invoice.id} PDF shared successfully.`
        );
        setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
      }
    } catch (err) {
      console.error('[InvoiceMaker Share PDF error]:', err);
      setWhatsappImageReadyNotice(
        isBn
          ? 'PDF তৈরি করতে সমস্যা হয়েছে।'
          : 'Could not generate invoice PDF. Please try again.'
      );
      setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
    } finally {
      setIsSharingPdf(false);
    }
  };

  // Print Mode: 'standard' (A4 PDF) or 'thermal-80' (80mm thermal roll) or 'thermal-58' (58mm thermal roll)
  const [printFormat, setPrintFormat] = useState<'standard' | 'thermal-80' | 'thermal-58'>(() => {
    if (settings.ctrlPPrintFormat === 'thermal-58') return 'thermal-58';
    if (settings.ctrlPPrintFormat === 'thermal-80') return 'thermal-80';
    return 'standard';
  });

  // A4 Print Color Mode: 'color' (full color) or 'bw' (high contrast black & white)
  const [a4ColorMode, setA4ColorMode] = useState<'color' | 'bw'>(() => {
    return settings.a4PrintColorMode || 'color';
  });

  // A4 Invoice Visual Theme (defaults to shop setting, can be switched live in preview)
  const [a4Theme, setA4Theme] = useState<A4InvoiceTheme>(() => {
    return settings.a4InvoiceTheme || 'classic';
  });
  useEffect(() => {
    setA4Theme(settings.a4InvoiceTheme || 'classic');
  }, [settings.a4InvoiceTheme]);
  const activeA4Theme = getA4ThemeConfig(a4Theme);

  // Edit Mode state
  const [isEditing, setIsEditing] = useState<boolean>(initialEditMode);
  const [editCustomerName, setEditCustomerName] = useState(invoice.customerName || '');
  const [editCustomerPhone, setEditCustomerPhone] = useState(invoice.customerPhone || '');
  const [editDate, setEditDate] = useState(invoice.date || new Date().toISOString());
  const [editCardSettlementDate, setEditCardSettlementDate] = useState<string>(
    invoice.cardSettlementDate || extractLocalDateString(invoice.date) || formatLocalDateIso(new Date())
  );
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod>(invoice.paymentMethod || 'Cash');
  const [editBankAccountId, setEditBankAccountId] = useState<string>(invoice.bankAccountId || '');
  const [benefitPayConfirm, setBenefitPayConfirm] = useState<{
    amount: number;
    initialBankId?: string;
  } | null>(null);
  const [editPaymentStatus, setEditPaymentStatus] = useState<'Paid' | 'Partial' | 'Due'>(invoice.paymentStatus || 'Paid');
  const [editDiscount, setEditDiscount] = useState<number>(invoice.discount || 0);
  const [editPaidAmount, setEditPaidAmount] = useState<number>(invoice.paidAmount ?? invoice.total);
  const [editTerms, setEditTerms] = useState(
    settings.warrantyPolicy !== undefined
      ? settings.warrantyPolicy.trim()
      : (settings.defaultTerms && settings.defaultTerms.trim()) ||
        (invoice.termsAndConditions && invoice.termsAndConditions.trim()) ||
        ''
  );
  const [editNotes, setEditNotes] = useState(invoice.notes || '');
  const [editAgentId, setEditAgentId] = useState(invoice.agentId || '');
  const [editItems, setEditItems] = useState<SaleItem[]>(invoice.items || []);

  // New item draft in edit mode
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemQty, setNewItemQty] = useState('1');
  const [newItemImei, setNewItemImei] = useState('');
  const [newItemWarranty, setNewItemWarranty] = useState('');
  const [showAddItemForm, setShowAddItemForm] = useState(false);

  // References for capture
  const standardA4ContainerRef = useRef<HTMLDivElement | null>(null);
  const dedicatedA4CaptureRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const countryLabels = getShopCountryLabels(settings);
  const isBD = countryLabels.isBD;
  const currencyDecimals = getCurrencyDecimals(settings.currency);
  const crNumber = (settings.crNumber || '').trim();
  const vatTrn = (settings.vatAccountNumber || '').trim();

  // Sync state if invoice prop changes
  useEffect(() => {
    setCustomerPhone(invoice.customerPhone || '');
    setCustomerName(invoice.customerName || '');
    const activeTerms =
      settings.warrantyPolicy !== undefined
        ? settings.warrantyPolicy.trim()
        : (settings.defaultTerms && settings.defaultTerms.trim()) ||
          (invoice.termsAndConditions && invoice.termsAndConditions.trim()) ||
          '';
    setTerms(activeTerms);
    setAttachedPhotoUrl(invoice.attachedPhotoUrl || null);
    setEditCustomerName(invoice.customerName || '');
    setEditCustomerPhone(invoice.customerPhone || '');
    setEditDate(invoice.date || new Date().toISOString());
    setEditCardSettlementDate(
      invoice.cardSettlementDate || extractLocalDateString(invoice.date) || formatLocalDateIso(new Date())
    );
    setEditPaymentMethod(invoice.paymentMethod || 'Cash');
    setEditBankAccountId(invoice.bankAccountId || '');
    setEditPaymentStatus(invoice.paymentStatus || 'Paid');
    setEditDiscount(invoice.discount || 0);
    setEditPaidAmount(invoice.paidAmount ?? invoice.total);
    setEditTerms(activeTerms);
    setEditNotes(invoice.notes || '');
    setEditAgentId(invoice.agentId || '');
    setEditItems(
      (invoice.items || []).map((it) => ({
        ...it,
        warranty: sanitizeItemWarranty(it.warranty),
      }))
    );
  }, [invoice, settings]);

  // Sync body class and @page size for thermal vs standard printing (covers Ctrl+P too)
  useEffect(() => {
    const existingStyle = document.getElementById('invoicemaker-thermal-page-style');
    if (existingStyle) existingStyle.remove();

    if (printFormat === 'thermal-80' || printFormat === 'thermal-58') {
      const thermalWidth = printFormat === 'thermal-58' ? '48mm' : '72mm';
      document.body.classList.add('printing-thermal-receipt');
      document.documentElement.style.setProperty('--thermal-width', thermalWidth);

      const pageStyle = document.createElement('style');
      pageStyle.id = 'invoicemaker-thermal-page-style';
      pageStyle.textContent = `@page { size: ${thermalWidth} auto; margin: 0mm; }`;
      document.head.appendChild(pageStyle);
    } else {
      document.body.classList.remove('printing-thermal-receipt');
    }

    return () => {
      document.body.classList.remove('printing-thermal-receipt');
      document.getElementById('invoicemaker-thermal-page-style')?.remove();
    };
  }, [printFormat]);

  // Sync back edits to invoice object
  const currentInvoice: Invoice = {
    ...invoice,
    customerName,
    customerPhone,
    termsAndConditions: terms,
    attachedPhotoUrl: attachedPhotoUrl || undefined,
  };

  // Cached Canvas Ref for Instant 0ms WhatsApp Dispatch
  const cachedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Helper: capture dedicated A4 invoice element to canvas
  const captureA4InvoiceCanvas = async (): Promise<HTMLCanvasElement | null> => {
    // Prefer the dedicated fixed-width A4 element so scaling & layout are always 100% exact
    const el = dedicatedA4CaptureRef.current || standardA4ContainerRef.current;
    if (!el) return null;

    try {
      const canvas = await html2canvas(el, {
        scale: 2, // 2x Retina scale prevents QR downsampling blur/darkening
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        width: 794, // Standard 96 DPI A4 width in px (210mm)
        windowWidth: 794,
        scrollX: 0,
        scrollY: 0,
        logging: false,
        imageTimeout: 500,
      });
      return canvas;
    } catch (err) {
      console.warn('html2canvas A4 capture error:', err);
      return null;
    }
  };

  // Pre-generate A4 canvas in background as soon as invoice is ready (< 120ms)
  // When user clicks WhatsApp button, the image is ALREADY ready in memory, so clicking is 100% INSTANT with zero lag!
  useEffect(() => {
    cachedCanvasRef.current = null;
    let isCancelled = false;

    const timer = setTimeout(async () => {
      if (isCancelled || isEditing) return;
      try {
        const canvas = await captureA4InvoiceCanvas();
        if (!isCancelled && canvas) {
          cachedCanvasRef.current = canvas;
        }
      } catch {
        // silent
      }
    }, 120);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [
    invoice.id,
    invoice.total,
    invoice.tax,
    customerName,
    customerPhone,
    terms,
    attachedPhotoUrl,
    isEditing,
    settings.enableVat,
    settings.vatAccountNumber,
    settings.defaultVatRate,
    a4Theme,
  ]);

  // If autoSendWhatsApp is passed as true, automatically trigger WhatsApp once ready
  useEffect(() => {
    if (autoSendWhatsApp && customerPhone.trim()) {
      const preferredMode = settings.whatsAppTargetApp === 'desktop' ? 'desktop' : 'web';
      const timer = setTimeout(() => {
        handleSendWhatsApp(preferredMode);
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [autoSendWhatsApp, customerPhone, settings.whatsAppTargetApp]);

  // Helper: download image file
  const downloadCanvasAsPng = (canvas: HTMLCanvasElement) => {
    try {
      const imageLink = document.createElement('a');
      imageLink.download = `Invoice-${invoice.id}-${(customerName || 'customer').replace(/\s+/g, '_')}.png`;
      imageLink.href = canvas.toDataURL('image/png');
      imageLink.click();
    } catch (err) {
      console.warn('Auto download error:', err);
    }
  };

  // Direct 1-Click Copy Invoice A4 Photo to Clipboard for Ctrl+V
  const handleCopyInvoicePhoto = async () => {
    setIsGeneratingImage(true);
    try {
      const canvas = cachedCanvasRef.current || (await captureA4InvoiceCanvas());
      if (!canvas) return;
      cachedCanvasRef.current = canvas;

      const whatsappText = generateWhatsAppInvoiceText(currentInvoice, settings);

      let copied = false;
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        try {
          const blobPromise = new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((b) => {
              if (b) resolve(b);
              else reject(new Error('Canvas toBlob failed'));
            }, 'image/png');
          });

          // Copy pure PNG image to clipboard so Ctrl+V in WhatsApp immediately pastes the photo
          await navigator.clipboard.write([
            new ClipboardItem({
              'image/png': blobPromise,
            }),
          ]);
          copied = true;
        } catch {
          try {
            const resolvedBlob = await new Promise<Blob | null>((resolve) => {
              canvas.toBlob((b) => resolve(b), 'image/png');
            });
            if (resolvedBlob) {
              await navigator.clipboard.write([
                new ClipboardItem({ 'image/png': resolvedBlob }),
              ]);
              copied = true;
            }
          } catch (fallbackErr) {
            console.warn('Clipboard write image failed:', fallbackErr);
          }
        }
      }

      // Only download image file if auto download is enabled in settings or toggled on
      if (autoDownloadPhoto && canvas) {
        downloadCanvasAsPng(canvas);
      }

      setWhatsappImageReadyNotice(
        copied
          ? autoDownloadPhoto
            ? isBn
              ? '✓ ইনভয়েসের A4 ফটো ক্লিপবোর্ডে কপি ও ডাউনলোড করা হয়েছে! WhatsApp এ গিয়ে Ctrl + V চাপুন।'
              : '✓ Invoice A4 image copied & downloaded! Press Ctrl+V in WhatsApp chat.'
            : isBn
            ? '✓ ইনভয়েসের A4 ফটো ক্লিপবোর্ডে কপি হয়েছে! WhatsApp এ গিয়ে শুধু Ctrl + V চাপলেই ফটো অ্যাটাচ হয়ে যাবে (ডাউনলোড বন্ধ আছে)।'
            : '✓ Invoice A4 image copied to clipboard! Press Ctrl+V in WhatsApp chat to attach.'
          : isBn
          ? '✓ ইনভয়েসের A4 ফটো তৈরি হয়েছে! WhatsApp এ ড্র্যাগ/অ্যাটাচ করে ফাইলটি পাঠান।'
          : '✓ Invoice A4 image generated! Attach and send file via WhatsApp.'
      );
      setTimeout(() => setWhatsappImageReadyNotice(null), 9000);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // WhatsApp Trigger with Image Auto-Copy to Clipboard & direct image download
  // Supports WhatsApp Web directly (web.whatsapp.com) or PC Desktop App (whatsapp://)
  const handleSendWhatsApp = async (mode?: 'desktop' | 'web') => {
    const targetMode = mode || (settings.whatsAppTargetApp === 'desktop' ? 'desktop' : 'web');
    if (!customerPhone.trim()) {
      setPhoneError(isBn ? 'WhatsApp এ ইনভয়েস পাঠাতে অনুগ্রহ করে গ্রাহকের মোবাইল নম্বর লিখুন।' : 'Customer phone number is required to send invoice via WhatsApp.');
      return;
    }
    setPhoneError('');

    const hasInvoiceChanges =
      customerName !== (invoice.customerName || '') ||
      customerPhone !== (invoice.customerPhone || '') ||
      terms !== (invoice.termsAndConditions || '') ||
      (attachedPhotoUrl || undefined) !== invoice.attachedPhotoUrl;

    if (onUpdateInvoice && hasInvoiceChanges) {
      onUpdateInvoice(currentInvoice);
    }

    setIsGeneratingImage(true);

    try {
      // 1. Preload logo & payment QR and generate razor-sharp 2x retina Canvas
      const [logoImg, paymentQrImg] = await Promise.all([
        preloadLogoImage(settings.logoUrl || '/logo.png'),
        preloadOptionalImage(settings.paymentQrUrl),
      ]);
      const canvas = createInstantInvoiceCanvas(currentInvoice, settings, logoImg, paymentQrImg, a4Theme);
      let copiedToClipboard = false;

      if (canvas) {
        cachedCanvasRef.current = canvas;
        try {
          if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
            const blobPromise = new Promise<Blob>((resolve, reject) => {
              canvas.toBlob((b) => {
                if (b) resolve(b);
                else reject(new Error('Canvas toBlob failed'));
              }, 'image/png');
            });

            // Copy pure PNG image to clipboard so Ctrl+V in WhatsApp pastes photo immediately
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blobPromise }),
            ]);
            copiedToClipboard = true;
          }
        } catch {
          try {
            const blob = await new Promise<Blob | null>((resolve) => {
              canvas.toBlob((b) => resolve(b), 'image/png');
            });
            if (blob) {
              await navigator.clipboard.write([
                new ClipboardItem({ 'image/png': blob }),
              ]);
              copiedToClipboard = true;
            }
          } catch (fallbackErr) {
            console.warn('Direct clipboard image copy not supported on this browser:', fallbackErr);
          }
        }

        // Only download photo if auto download is enabled
        if (autoDownloadPhoto && canvas) {
          downloadCanvasAsPng(canvas);
        }
      }

      const isMobile = isMobileDevice();

      // Show notification banner confirming image is in clipboard
      setWhatsappImageReadyNotice(
        copiedToClipboard
          ? isMobile
            ? isBn
              ? '✓ ইনভয়েসের ছবি ক্লিপবোর্ডে কপি হয়েছে এবং WhatsApp ওপেন হয়েছে! চ্যাটে লং প্রেস করে পেস্ট (Paste) চাপুন।'
              : '✓ Invoice image copied to clipboard! WhatsApp opened. Long-press in chat and tap Paste.'
            : isBn
            ? '✓ ইনভয়েসের ছবি ক্লিপবোর্ডে কপি হয়েছে এবং WhatsApp ওপেন হয়েছে! চ্যাটে শুধু Ctrl + V চাপলেই ফটো পেস্ট হয়ে যাবে।'
            : '✓ Invoice image copied to clipboard! WhatsApp opened. Press Ctrl+V in chat to attach image.'
          : isBn
          ? '✓ WhatsApp ওপেন করা হয়েছে!'
          : '✓ WhatsApp opened!'
      );
      setTimeout(() => setWhatsappImageReadyNotice(null), 12000);

      // 2. Open WhatsApp (Universal mobile app on phone, PC app/web on desktop)
      const whatsappUrl = generateWhatsAppInvoiceUrl(currentInvoice, settings, customerPhone, targetMode);
      openWhatsAppLink(whatsappUrl);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // Download Invoice as PNG Photo Directly
  const handleDownloadInvoiceImage = async () => {
    setIsGeneratingImage(true);
    try {
      const canvas = await captureA4InvoiceCanvas();
      if (!canvas) return;

      downloadCanvasAsPng(canvas);

      setWhatsappImageReadyNotice(
        isBn
          ? '✓ ইনভয়েসের পূর্ণাঙ্গ A4 ছবি সফলভাবে ডাউনলোড করা হয়েছে!'
          : '✓ Full A4 invoice image downloaded successfully!'
      );
      setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
    } finally {
      setIsGeneratingImage(false);
    }
  };

  // Handle Ctrl+V paste of images directly into the invoice memo & Ctrl+C copy
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.indexOf('image') !== -1) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void (async () => {
              let finalUrl = '';
              try {
                const opt = await optimizeImageForStorage(blob, 'document');
                finalUrl = opt.dataUrl;
              } catch {
                finalUrl = await new Promise<string>((res) => {
                  const r = new FileReader();
                  r.onload = (ev) => res((ev.target?.result as string) || '');
                  r.readAsDataURL(blob);
                });
              }
              if (finalUrl) {
                setAttachedPhotoUrl(finalUrl);
                if (onUpdateInvoice) {
                  onUpdateInvoice({
                    ...currentInvoice,
                    attachedPhotoUrl: finalUrl,
                  });
                }
                setWhatsappImageReadyNotice(
                  isBn
                    ? '✓ ছবি কম-MB অপ্টিমাইজ করে পেস্ট (Ctrl+V) ও সংযুক্ত করা হয়েছে!'
                    : '✓ Image compressed (Low-MB) & pasted (Ctrl+V) to invoice!'
                );
                setTimeout(() => setWhatsappImageReadyNotice(null), 6000);
              }
            })();
            break;
          }
        }
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput = activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;
      const keyLower = (e.key || '').toLowerCase();
      const hasCtrl = e.ctrlKey || e.metaKey;

      if (hasCtrl && (e.code === 'KeyP' || keyLower === 'p') && !isEditing) {
        e.preventDefault();
        e.stopPropagation();
        const resolvedFormat: 'a4' | 'thermal-80' | 'thermal-58' =
          printFormat === 'standard'
            ? 'a4'
            : printFormat === 'thermal-58'
            ? 'thermal-58'
            : 'thermal-80';
        const phoneToDispatch = (customerPhone || '').trim();
        const activeSid = (getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;

        const doPrint = () => {
          cleanupThermalPrintPortal();
          return printBillBySettingsSmart(currentInvoice, settings, {
            formatOverride: resolvedFormat,
            strictNoPopup: false,
          });
        };

        if (!isMobileDevice() && settings.ctrlPAutoPrintAndWhatsApp !== false && phoneToDispatch) {
          const silentEnabled = settings.silentPrintEnabled !== false;
          void (async () => {
            const waPromise = sendInvoiceViaWhatsAppBackend({
              shopId: activeSid,
              invoice: currentInvoice,
              settings,
              customerPhone: phoneToDispatch,
              backendUrl: settings.whatsappBackendUrl,
            });
            if (!silentEnabled) {
              await Promise.race([
                waPromise,
                new Promise<void>((resolve) => setTimeout(resolve, 250)),
              ]);
            }
            const [printRes, waRes] = await Promise.all([doPrint(), waPromise]);
            const printWarn = !printRes.printed
              ? isBn
                ? `সতর্কতা: প্রিন্টার পাওয়া যায়নি (${printRes.error || 'অফলাইন'})`
                : `Print Warning: ${printRes.error || 'Printer unavailable'}`
              : printRes.fallbackFromSilentError
              ? isBn
                ? 'সাইলেন্ট প্রিন্ট সাড়া না দেওয়ায় প্রিন্ট পপআপ খোলা হয়েছে'
                : 'Silent print unavailable — opened Print dialog'
              : '';
            setWhatsappImageReadyNotice(
              waRes.success
                ? printWarn
                  ? `⚠ ${printWarn} • ✓ WhatsApp sent (${phoneToDispatch})!`
                  : isBn
                  ? `✓ প্রিন্ট ও ${phoneToDispatch}-এ WhatsApp পাঠানো সম্পন্ন!`
                  : `✓ Printed & sent to WhatsApp (${phoneToDispatch})!`
                : waRes.notConnected
                ? isBn
                  ? `${printWarn ? printWarn + ' • ' : ''}⚠ WhatsApp QR সংযুক্ত নয় (Shop Settings → WhatsApp)`
                  : `${printWarn ? printWarn + ' • ' : ''}⚠ WhatsApp QR is not connected (Shop Settings → WhatsApp)`
                : `${printWarn ? printWarn + ' • ' : ''}⚠ WhatsApp: ${waRes.error || 'Failed'}`
            );
            setTimeout(() => setWhatsappImageReadyNotice(null), 6000);
          })();
        } else {
          void doPrint().then((printRes) => {
            if (!printRes.printed) {
              setWhatsappImageReadyNotice(
                isBn
                  ? `⚠ প্রিন্টার পাওয়া যায়নি বা প্রিন্ট ব্যর্থ: ${printRes.error || 'চেক করুন'}`
                  : `⚠ Print Failed: ${printRes.error || 'Check printer connection'}`
              );
              setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
            }
          });
        }
        return;
      }

      if (hasCtrl && (e.code === 'KeyC' || keyLower === 'c') && !isInput && !isEditing) {
        e.preventDefault();
        handleCopyInvoicePhoto();
      }
    };

    window.addEventListener('paste', handlePaste);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('paste', handlePaste);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [currentInvoice, isEditing, onUpdateInvoice, printFormat, customerPhone, settings]);

  // Handle file select for photo attachment
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void (async () => {
        let finalUrl = '';
        try {
          const opt = await optimizeImageForStorage(file, 'document');
          finalUrl = opt.dataUrl;
        } catch {
          finalUrl = await new Promise<string>((res) => {
            const r = new FileReader();
            r.onload = (ev) => res((ev.target?.result as string) || '');
            r.readAsDataURL(file);
          });
        }
        if (finalUrl) {
          setAttachedPhotoUrl(finalUrl);
          if (onUpdateInvoice) {
            onUpdateInvoice({
              ...currentInvoice,
              attachedPhotoUrl: finalUrl,
            });
          }
          setWhatsappImageReadyNotice(
            isBn
              ? '✓ ছবি কম-MB অপ্টিমাইজ করে ইনভয়েসে সংযুক্ত করা হয়েছে!'
              : '✓ Image compressed (Low-MB) & attached to invoice!'
          );
          setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
        }
      })();
    }
    e.target.value = '';
  };

  const handleRemoveAttachedPhoto = () => {
    setAttachedPhotoUrl(null);
    if (onUpdateInvoice) {
      onUpdateInvoice({
        ...currentInvoice,
        attachedPhotoUrl: undefined,
      });
    }
  };

  // Print Action
  const handlePrint = (
    format: 'standard' | 'thermal-80' | 'thermal-58',
    colorMode?: 'color' | 'bw'
  ) => {
    if (colorMode) {
      setA4ColorMode(colorMode);
    }
    setPrintFormat(format);
    if (isEditing && onUpdateInvoice) {
      onUpdateInvoice(currentInvoice);
    }

    const mappedFormat: 'a4' | 'thermal-80' | 'thermal-58' =
      format === 'thermal-80'
        ? 'thermal-80'
        : format === 'thermal-58'
        ? 'thermal-58'
        : 'a4';

    cleanupThermalPrintPortal();
    void printBillBySettingsSmart(currentInvoice, settings, {
      formatOverride: mappedFormat,
      strictNoPopup: false,
    }).then((printRes) => {
      if (!printRes.printed) {
        setWhatsappImageReadyNotice(
          isBn
            ? `⚠ প্রিন্টার পাওয়া যায়নি বা প্রিন্ট ব্যর্থ: ${printRes.error || 'সেটিংস চেক করুন'}`
            : `⚠ Print Warning: ${printRes.error || 'Printer unavailable'}`
        );
        setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
      }
    });
  };

  // Copy text memo
  const handleCopyText = () => {
    const decoded = generateWhatsAppInvoiceText(currentInvoice, settings);
    navigator.clipboard.writeText(decoded);
    setCopiedNotification(true);
    setTimeout(() => setCopiedNotification(false), 2500);
  };

  // =========================================================================
  // EDIT INVOICE HANDLERS
  // =========================================================================

  // Calculate live totals for edit mode (preserving original invoice VAT mode/rate)
  const editVatMode = invoice.vatPricingMode
    ? invoice.vatPricingMode
    : (Number(invoice.tax) || 0) > 0
    ? isExclusiveVatInvoice(invoice)
      ? 'exclusive'
      : 'inclusive'
    : settings.enableVat
    ? settings.vatPricingMode === 'exclusive'
      ? 'exclusive'
      : 'inclusive'
    : 'none';
  const editVatRate =
    typeof invoice.vatRatePercent === 'number' && invoice.vatRatePercent >= 0
      ? invoice.vatRatePercent
      : typeof settings.defaultVatRate === 'number'
      ? settings.defaultVatRate
      : 10;
  const editIsVatEnabled = editVatMode !== 'none' && editVatRate > 0;
  const editIsExclusive = editVatMode === 'exclusive';

  const editSubtotal = +editItems.reduce((sum, it) => sum + (it.lineTotal || 0), 0).toFixed(3);
  const editNetAfterDisc = Math.max(0, +(editSubtotal - editDiscount).toFixed(3));
  const editTax = !editIsVatEnabled
    ? 0
    : editIsExclusive
    ? +((editNetAfterDisc * editVatRate) / 100).toFixed(3)
    : +(editNetAfterDisc - editNetAfterDisc / (1 + editVatRate / 100)).toFixed(3);
  const editGrandTotal = editIsVatEnabled && editIsExclusive
    ? +(editNetAfterDisc + editTax).toFixed(3)
    : editNetAfterDisc;
  const editTotalProfit = Math.max(
    0,
    +(editItems.reduce((sum, it) => sum + (it.profit || 0), 0) - editDiscount).toFixed(3)
  );
  const editDueBalance = Math.max(0, +(editGrandTotal - editPaidAmount).toFixed(3));

  const handleItemFieldChange = (
    index: number,
    field: keyof SaleItem,
    value: string | number
  ) => {
    setEditItems((prev) => {
      const updated = [...prev];
      const item = { ...updated[index] };

      if (field === 'productName') item.productName = String(value);
      if (field === 'category') item.category = String(value);
      if (field === 'warranty') item.warranty = String(value);

      if (field === 'quantity') {
        const qty = Math.max(1, parseInt(String(value)) || 1);
        item.quantity = qty;
        item.lineTotal = +(qty * item.sellPrice).toFixed(3);
        item.profit = +(qty * (item.sellPrice - item.buyPrice)).toFixed(3);
      }

      if (field === 'sellPrice') {
        const price = Math.max(0, parseFloat(String(value)) || 0);
        item.sellPrice = price;
        item.lineTotal = +(item.quantity * price).toFixed(3);
        item.profit = +(item.quantity * (price - item.buyPrice)).toFixed(3);
      }

      if (field === 'imeis') {
        // comma separated imeis
        const imeiArr = String(value)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        item.imeis = imeiArr;
      }

      updated[index] = item;
      return updated;
    });
  };

  const handleRemoveEditItem = (index: number) => {
    if (editItems.length <= 1) {
      void rsAlert('An invoice must contain at least one item.', 'Invoice Items');
      return;
    }
    setEditItems((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddNewItemToInvoice = () => {
    if (!newItemName.trim()) {
      void rsAlert('Please enter product name.', 'Missing Product');
      return;
    }
    const priceNum = parseFloat(newItemPrice) || 0;
    const qtyNum = parseInt(newItemQty) || 1;
    const imeisArr = newItemImei
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const newItem: SaleItem = {
      productId: `custom_${Date.now()}`,
      productName: newItemName.trim(),
      category: 'Smartphones',
      buyPrice: 0,
      sellPrice: priceNum,
      quantity: qtyNum,
      imeis: imeisArr,
      warranty: sanitizeItemWarranty(newItemWarranty),
      lineTotal: +(qtyNum * priceNum).toFixed(3),
      profit: +(qtyNum * priceNum).toFixed(3),
    };

    setEditItems((prev) => [...prev, newItem]);
    setNewItemName('');
    setNewItemPrice('');
    setNewItemQty('1');
    setNewItemImei('');
    setNewItemWarranty('');
    setShowAddItemForm(false);
  };

  const commitInvoiceEdits = (confirmedBankId?: string) => {
    if (editItems.length === 0) {
      void rsAlert('Invoice must have at least one product.', 'Invoice Items');
      return;
    }

    // Clamp paid amount to [0, editGrandTotal] and determine payment status
    const finalEditPaid = +Math.max(0, Math.min(editGrandTotal, Number(editPaidAmount) || 0)).toFixed(3);
    const effectiveStatus: 'Paid' | 'Partial' | 'Due' =
      finalEditPaid >= editGrandTotal - 0.001
        ? 'Paid'
        : finalEditPaid > 0.001
        ? 'Partial'
        : 'Due';

    const matchedAgent = editAgentId
      ? fieldAgents.find((a) => a.id === editAgentId)
      : undefined;
    const agentChanged = (editAgentId || '') !== (invoice.agentId || '');

    const methodChanged = editPaymentMethod !== (invoice.paymentMethod || 'Cash');
    const isEditCardPaid = isCardPaymentMethod(editPaymentMethod) && finalEditPaid > 0.0001;
    const effectiveCardPct = isEditCardPaid
      ? typeof invoice.cardFeePercent === 'number' && !methodChanged
        ? invoice.cardFeePercent
        : settings.enableCardFee
        ? Number(settings.cardFeePercent) || 0
        : 0
      : 0;
    const effectiveCardFeeAmt =
      isEditCardPaid && effectiveCardPct > 0
        ? computeCardFeeAmount(finalEditPaid, true, effectiveCardPct)
        : 0;
    const effectiveCardDate = isEditCardPaid
      ? (editCardSettlementDate || extractLocalDateString(editDate) || formatLocalDateIso(new Date()))
      : undefined;

    const cardDetailsChanged =
      isEditCardPaid &&
      (effectiveCardDate !== (invoice.cardSettlementDate || '') ||
        Math.abs(effectiveCardFeeAmt - (invoice.cardFeeAmount || 0)) > 0.0005 ||
        Math.abs(finalEditPaid - (invoice.paidAmount ?? invoice.total)) > 0.0005);

    const alreadySettledSameMethod =
      !methodChanged && !cardDetailsChanged && invoice.settlementStatus === 'settled';
    const computedSettlement = alreadySettledSameMethod
      ? {
          bankAccountId: confirmedBankId ?? (editBankAccountId || invoice.bankAccountId),
          bankName: invoice.bankName,
          settlementStatus: 'settled' as const,
          settledDate: invoice.settledDate,
          settledBankAccountId: confirmedBankId ?? (editBankAccountId || invoice.settledBankAccountId),
          settledBankName: invoice.settledBankName,
          settlementFee: invoice.settlementFee,
        }
      : buildRecordPaymentFields({
          paymentMethod: editPaymentMethod,
          paidAmount: finalEditPaid,
          bankAccounts,
          selectedBankId: confirmedBankId ?? editBankAccountId,
          dateIso: editDate || new Date().toISOString(),
          cardSettlementDate: effectiveCardDate,
          cardFeeAmount: effectiveCardFeeAmt,
        });

    const updatedInvoice: Invoice = {
      ...invoice,
      customerName: editCustomerName.trim() || 'Walk-in Customer',
      customerPhone: editCustomerPhone.trim(),
      date: editDate,
      items: editItems.map((it) => ({
        ...it,
        warranty: sanitizeItemWarranty(it.warranty),
      })),
      subtotal: editSubtotal,
      discount: editDiscount,
      tax: editTax,
      vatPricingMode: editVatMode,
      vatRatePercent: editIsVatEnabled ? editVatRate : 0,
      total: editGrandTotal,
      totalProfit: editTotalProfit,
      paidAmount: finalEditPaid,
      paymentMethod: editPaymentMethod,
      paymentStatus: effectiveStatus,
      bankAccountId: computedSettlement.bankAccountId,
      bankName: computedSettlement.bankName,
      settlementStatus: computedSettlement.settlementStatus,
      settledDate: computedSettlement.settledDate,
      settledBankAccountId: computedSettlement.settledBankAccountId,
      settledBankName: computedSettlement.settledBankName,
      settlementFee: computedSettlement.settlementFee,
      cardSettlementDate: effectiveCardDate,
      cardFeePercent: effectiveCardFeeAmt > 0 ? effectiveCardPct : undefined,
      cardFeeAmount: effectiveCardFeeAmt > 0 ? effectiveCardFeeAmt : undefined,
      termsAndConditions: editTerms,
      notes: editNotes.trim() || undefined,
      attachedPhotoUrl: attachedPhotoUrl || undefined,
      agentId: matchedAgent ? matchedAgent.id : undefined,
      agentName: matchedAgent ? matchedAgent.name : undefined,
      ...(agentChanged ? { agentCommission: undefined } : {}),
    };

    // Update parent and Firestore
    if (onUpdateInvoice) {
      onUpdateInvoice(updatedInvoice);
    }

    // Sync local state
    setEditPaidAmount(finalEditPaid);
    setEditPaymentStatus(effectiveStatus);
    setCustomerName(updatedInvoice.customerName);
    setCustomerPhone(updatedInvoice.customerPhone);
    setTerms(editTerms);
    setWhatsappImageReadyNotice(
      isBn
        ? '✓ ইনভয়েস সফলভাবে আপডেট ও সেভ করা হয়েছে!'
        : '✓ Invoice updated & saved successfully!'
    );
    setTimeout(() => setWhatsappImageReadyNotice(null), 5000);
  };

  const handleSaveInvoiceEdits = () => {
    if (editItems.length === 0) {
      void rsAlert('Invoice must have at least one product.', 'Invoice Items');
      return;
    }
    const finalEditPaid = +Math.max(0, Math.min(editGrandTotal, Number(editPaidAmount) || 0)).toFixed(3);
    if (isBenefitPayPaymentMethod(editPaymentMethod) && finalEditPaid > 0.0001) {
      setBenefitPayConfirm({
        amount: finalEditPaid,
        initialBankId:
          editBankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
      });
      return;
    }
    commitInvoiceEdits();
  };

  const handleCancelInvoiceEdits = () => {
    // Revert form state to current invoice
    setEditCustomerName(invoice.customerName || '');
    setEditCustomerPhone(invoice.customerPhone || '');
    setEditDate(invoice.date || new Date().toISOString());
    setEditPaymentMethod(invoice.paymentMethod || 'Cash');
    setEditBankAccountId(invoice.bankAccountId || '');
    setEditPaymentStatus(invoice.paymentStatus || 'Paid');
    setEditDiscount(invoice.discount || 0);
    setEditPaidAmount(invoice.paidAmount ?? invoice.total);
    setEditTerms(
      settings.warrantyPolicy !== undefined
        ? settings.warrantyPolicy.trim()
        : invoice.termsAndConditions || settings.defaultTerms || ''
    );
    setEditNotes(invoice.notes || '');
    setEditAgentId(invoice.agentId || '');
    setEditItems(
      (invoice.items || []).map((it) => ({
        ...it,
        warranty: sanitizeItemWarranty(it.warranty),
      }))
    );
    setIsEditing(false);
  };

  // Accurate Paid & Due Balance calculation for print and capture
  const invoicePaidAmount =
    invoice.paymentStatus === 'Due'
      ? 0
      : typeof invoice.paidAmount === 'number'
      ? invoice.paidAmount
      : invoice.paymentStatus === 'Paid'
      ? invoice.total
      : 0;
  const invoiceDueBalance = Math.max(0, +(invoice.total - invoicePaidAmount).toFixed(3));
  const a4Breakdown = computeA4InvoiceBreakdown(currentInvoice, settings, {
    customerName,
    customerPhone,
    terms,
  });
  const a4Palette = getInvoiceVisualPalette(a4Theme, a4ColorMode === 'bw');

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4 overflow-y-auto overflow-x-hidden modal-backdrop-print"
      style={{
        paddingTop: 'max(env(safe-area-inset-top, 0px), 0px)',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 0px)',
      }}
    >
      <div className="bg-white rounded-none sm:rounded-3xl shadow-2xl border-0 sm:border border-slate-200 max-w-4xl w-full h-full sm:h-auto sm:max-h-[92vh] flex flex-col overflow-hidden my-auto modal-card-print overflow-x-hidden">
        {/* Top Control Bar (Hidden on Print) */}
        <div className="px-3 sm:px-5 py-2.5 sm:py-3.5 bg-slate-900 text-white flex items-center justify-between gap-2 no-print border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <img
              src={settings.logoUrl || '/logo.jpg'}
              alt="Shop Logo"
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl object-cover border border-amber-400/40 bg-white shadow-xs shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="min-w-0 flex-1">
              <h3 className="text-xs sm:text-sm font-bold flex items-center gap-1.5 truncate">
                <span className="truncate">{settings.shopName}</span>
                {isEditing && (
                  <span className="px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-bold bg-amber-500 text-slate-950 uppercase tracking-wider shrink-0">
                    Editing
                  </span>
                )}
              </h3>
              <p className="text-[10px] sm:text-[11px] text-slate-400 font-mono truncate">
                Invoice #{invoice.id}{crNumber ? ` • ${countryLabels.regShort}: ${crNumber}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Toggle Edit Button */}
            {!isEditing ? (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="px-2.5 sm:px-3 py-1.5 min-h-[32px] sm:min-h-[36px] rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-all shadow-xs cursor-pointer flex items-center gap-1 active:scale-95 shrink-0"
                title={isBn ? 'ইনভয়েস তথ্য এডিট করুন' : 'Edit invoice details'}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span className="hidden xs:inline sm:inline">{isBn ? 'এডিট' : 'Edit'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelInvoiceEdits}
                className="px-2.5 sm:px-3 py-1.5 min-h-[32px] sm:min-h-[36px] rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-95 shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isBn ? 'প্রিভিউ' : 'Preview'}</span>
              </button>
            )}

            {/* Touch-Friendly Close (X) Button */}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95 shrink-0 ml-0.5"
              title={isBn ? 'বন্ধ করুন (X)' : 'Close (X)'}
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Action Panel: Customer Mobile & Multi-format Print Triggers (Hidden on Print & Hidden during full Edit) */}
        {!isEditing && (
          <div className="p-2.5 sm:p-4 bg-blue-50/70 border-b border-blue-100 no-print space-y-2 shrink-0">
            <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
              {/* Customer Mobile Field & Direct WhatsApp Send */}
              <div className="flex items-center gap-1.5 flex-1 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Phone className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerPhone}
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      if (phoneError) setPhoneError('');
                    }}
                    placeholder="Customer Mobile (for WhatsApp)..."
                    className="w-full text-xs font-mono font-bold bg-white text-slate-900 pl-8 pr-2.5 py-1.5 sm:py-2 rounded-xl border border-blue-200 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-xs"
                  />
                </div>
                {/* 1-Click WhatsApp Trigger */}
                <button
                  type="button"
                  onClick={() => handleSendWhatsApp('desktop')}
                  disabled={isGeneratingImage}
                  className="px-3 py-1.5 sm:py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-black shadow-md shadow-emerald-600/30 transition-all cursor-pointer disabled:opacity-60 flex items-center gap-1 shrink-0 active:scale-95"
                  title={isBn ? 'WhatsApp এ পাঠান' : 'Send via WhatsApp'}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>
                    {isGeneratingImage
                      ? (isBn ? 'প্রস্তুত হচ্ছে...' : 'Generating...')
                      : (isBn ? 'WhatsApp' : 'WhatsApp')}
                  </span>
                </button>
              </div>

              {/* Format & Color Switcher */}
              <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                {/* Format Selector: A4 vs Thermal */}
                <div className="flex bg-slate-200/80 p-0.5 rounded-xl gap-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPrintFormat('standard')}
                    className={`py-1 px-2.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      printFormat === 'standard'
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-300/60'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>A4</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintFormat('thermal-80')}
                    className={`py-1 px-2.5 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      printFormat === 'thermal-80' || printFormat === 'thermal-58'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-300/60'
                    }`}
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>Thermal</span>
                  </button>
                </div>

                {/* Color Mode Switcher */}
                {printFormat === 'standard' && (
                  <div className="flex bg-slate-200/80 p-0.5 rounded-xl gap-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setA4ColorMode('color')}
                      className={`py-1 px-2 rounded-lg font-bold transition-all cursor-pointer ${
                        a4ColorMode === 'color'
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-slate-300/60'
                      }`}
                      title={isBn ? 'রঙিন' : 'Color'}
                    >
                      <span>🎨 {isBn ? 'রঙিন' : 'Color'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setA4ColorMode('bw')}
                      className={`py-1 px-2 rounded-lg font-bold transition-all cursor-pointer ${
                        a4ColorMode === 'bw'
                          ? 'bg-slate-900 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-slate-300/60'
                      }`}
                      title={isBn ? 'সাদাকালো' : 'B&W'}
                    >
                      <span>🖤 {isBn ? 'সাদাকালো' : 'B&W'}</span>
                    </button>
                  </div>
                )}

                {/* Thermal Width Switcher */}
                {(printFormat === 'thermal-80' || printFormat === 'thermal-58') && (
                  <div className="flex bg-slate-200/80 p-0.5 rounded-xl gap-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPrintFormat('thermal-80')}
                      className={`py-1 px-2 rounded-lg font-bold transition-all cursor-pointer ${
                        printFormat === 'thermal-80'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-slate-300/60'
                      }`}
                    >
                      80mm
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintFormat('thermal-58')}
                      className={`py-1 px-2 rounded-lg font-bold transition-all cursor-pointer ${
                        printFormat === 'thermal-58'
                          ? 'bg-emerald-700 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-slate-300/60'
                      }`}
                    >
                      58mm
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Quick Action Tools Toolbar */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
              {/* Quick Print Button */}
              {printFormat === 'standard' ? (
                <>
                  <button
                    type="button"
                    onClick={() => handlePrint('standard', 'color')}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1 shrink-0 shadow-xs cursor-pointer active:scale-95"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>🎨 {isBn ? 'রঙিন' : 'Color'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrint('standard', 'bw')}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white flex items-center gap-1 shrink-0 shadow-xs cursor-pointer active:scale-95"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>🖤 {isBn ? 'সাদাকালো' : 'B&W'}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handlePrint(printFormat)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 shrink-0 shadow-xs cursor-pointer active:scale-95"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span>{isBn ? 'থার্মাল প্রিন্ট' : 'Thermal Print'}</span>
                </button>
              )}

              {/* Copy Photo */}
              <button
                type="button"
                onClick={handleCopyInvoicePhoto}
                disabled={isGeneratingImage}
                className="px-2.5 py-1.5 rounded-xl bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer hover:bg-teal-100"
                title={isBn ? 'ছবি কপি করুন' : 'Copy Invoice Photo'}
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="whitespace-nowrap">{isBn ? 'ফটো কপি' : 'Copy'}</span>
              </button>

              {/* WhatsApp Web Direct */}
              <button
                type="button"
                onClick={() => handleSendWhatsApp('web')}
                disabled={isGeneratingImage}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer hover:bg-emerald-100 hidden sm:inline-flex"
                title="WhatsApp Web"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Web</span>
              </button>

              {/* Attach Photo */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-1.5 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 hover:bg-purple-100 shrink-0 cursor-pointer"
                title={isBn ? 'ছবি সংযুক্ত করুন' : 'Attach Photo'}
              >
                <Paperclip className="w-3.5 h-3.5" />
              </button>

              {/* Download Image */}
              <button
                type="button"
                onClick={handleDownloadInvoiceImage}
                disabled={isGeneratingImage}
                className="p-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100 shrink-0 cursor-pointer"
                title={isBn ? 'ফটো ডাউনলোড করুন' : 'Download Photo'}
              >
                <ImageIcon className="w-3.5 h-3.5" />
              </button>

              {/* Direct Download PDF */}
              <button
                type="button"
                onClick={handleDownloadDirectPdf}
                disabled={isDownloadingDirectPdf}
                className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                title={isBn ? 'সরাসরি PDF ডাউনলোড করুন' : 'Download PDF directly'}
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isDownloadingDirectPdf ? '...' : 'PDF'}</span>
              </button>

              {/* Direct Download Excel */}
              <button
                type="button"
                onClick={handleDownloadInvoiceExcel}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                title={isBn ? 'Excel (.xlsx) ডাউনলোড করুন' : 'Download Excel (.xlsx)'}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>

              {/* Auto Download Toggle */}
              <label
                className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-slate-200 rounded-xl text-[10.5px] font-semibold text-slate-700 cursor-pointer shrink-0"
              >
                <input
                  type="checkbox"
                  checked={autoDownloadPhoto}
                  onChange={(e) => setAutoDownloadPhoto(e.target.checked)}
                  className="w-3 h-3 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
                />
                <span className="whitespace-nowrap">
                  {autoDownloadPhoto ? 'DL: ON' : 'DL: OFF'}
                </span>
              </label>
            </div>

            {/* A4 Invoice Visual Theme Picker Strip */}
            {!isEditing && printFormat === 'standard' && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none pt-0.5">
                <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-slate-500 shrink-0 pr-0.5">
                  <Palette className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{isBn ? 'A4 থিম:' : 'A4 Theme:'}</span>
                </span>
                {A4_INVOICE_THEMES.map((themeOption) => {
                  const selected = a4Theme === themeOption.id;
                  return (
                    <button
                      key={themeOption.id}
                      type="button"
                      onClick={() => setA4Theme(themeOption.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                      title={isBn ? themeOption.descriptionBn : themeOption.descriptionEn}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/60 shrink-0"
                        style={{ backgroundColor: themeOption.swatchPrimary }}
                      />
                      <span className="whitespace-nowrap">
                        {isBn ? themeOption.nameBn : themeOption.nameEn}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Attached Photo Pill (if present) */}
            {attachedPhotoUrl && (
              <div className="flex items-center justify-between bg-purple-50 border border-purple-200 px-3 py-1.5 rounded-xl text-xs text-purple-900 font-semibold">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-purple-600" />
                  <span>{isBn ? '১টি ছবি/রসিদ ইনভয়েসে সংযুক্ত আছে' : '1 document / image attached to invoice'}</span>
                </div>
                <button
                  type="button"
                  onClick={handleRemoveAttachedPhoto}
                  className="text-rose-600 hover:text-rose-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> {isBn ? 'মুছুন' : 'Remove'}
                </button>
              </div>
            )}

            {/* WhatsApp / Image Ready Notice */}
            {whatsappImageReadyNotice && (
              <div className="text-xs font-bold text-emerald-800 bg-emerald-100/90 px-3 py-2 rounded-xl border border-emerald-300 text-center animate-in fade-in flex items-center justify-center gap-2 shadow-xs">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{whatsappImageReadyNotice}</span>
              </div>
            )}

            {copiedNotification && (
              <div className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-lg border border-emerald-200 text-center">
                ✓ Invoice text summary copied to clipboard!
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* EDIT INVOICE MODE INTERFACE */}
        {/* ========================================================================= */}
        {isEditing && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-50 space-y-5">
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-amber-500 text-slate-950 font-bold">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-amber-950">
                    {isBn ? `ইনভয়েস এডিট করছেন (#${invoice.id})` : `Editing Invoice #${invoice.id}`}
                  </h4>
                  <p className="text-xs text-amber-800">
                    {isBn
                      ? 'গ্রাহকের নাম, ফোন, আইটেমের দাম, পরিমাণ, IMEI, ডিসকাউন্ট ও পেমেন্ট আপডেট করে সেভ করুন।'
                      : 'Update customer name, phone, item prices, quantities, IMEI, discount, and payment details.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCancelInvoiceEdits}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveInvoiceEdits}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition-all shadow-md shadow-emerald-600/20 flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Changes</span>
                </button>
              </div>
            </div>

            {/* Customer & Invoice Meta Details Form */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
              <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-100 pb-2">
                <Phone className="w-3.5 h-3.5 text-blue-600" />
                {isBn ? '১. গ্রাহক ও ইনভয়েস তথ্য' : '1. Customer & Invoice Details'}
              </h5>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer Name:
                  </label>
                  <input
                    type="text"
                    value={editCustomerName}
                    onChange={(e) => setEditCustomerName(e.target.value)}
                    placeholder="Walk-in Customer"
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Customer Mobile (WhatsApp):
                  </label>
                  <input
                    type="text"
                    value={editCustomerPhone}
                    onChange={(e) => setEditCustomerPhone(e.target.value)}
                    placeholder="e.g. +973 3xxxxxxx"
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-mono font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Invoice Date:
                  </label>
                  <input
                    type="datetime-local"
                    value={editDate ? editDate.slice(0, 16) : ''}
                    onChange={(e) => setEditDate(new Date(e.target.value).toISOString())}
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Payment Method:
                  </label>
                  <select
                    value={editPaymentMethod}
                    onChange={(e) => setEditPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-semibold"
                  >
                    <option value="Cash">Cash</option>
                    <option value="BenefitPay">BenefitPay</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Online">Online</option>
                  </select>
                </div>

                {isBankLinkedPaymentMethod(editPaymentMethod) && (
                  <div className="sm:col-span-2 md:col-span-3 space-y-2">
                    <BankRoutingSelector
                      paymentMethod={editPaymentMethod}
                      bankAccounts={bankAccounts}
                      selectedBankId={editBankAccountId}
                      onSelectBankId={setEditBankAccountId}
                      language={language}
                      compact
                    />
                    {isCardPaymentMethod(editPaymentMethod) && (
                      <div className="p-2.5 rounded-xl bg-blue-50/80 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <label className="font-bold text-blue-900 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-blue-600" />
                            <span>{isBn ? 'কার্ড ব্যাংক জমার তারিখ (Accounting Date):' : 'Card Bank Deposit Date (Accounting Date):'}</span>
                          </label>
                          <p className="text-[10px] text-slate-500 mt-0.5">
                            {isBn
                              ? 'কাস্টমার প্রিন্টে উপরের Invoice Date থাকবে; ড্যাশবোর্ড ও রিপোর্টে এই তারিখ ব্যবহৃত হবে।'
                              : 'Customer bill keeps the Invoice Date; Dashboard & Reports use this Card Deposit Date.'}
                          </p>
                        </div>
                        <input
                          type="date"
                          value={editCardSettlementDate}
                          onChange={(e) => setEditCardSettlementDate(e.target.value)}
                          className="text-xs font-mono font-bold bg-white border border-blue-200 rounded-lg px-2.5 py-1.5 text-slate-800 shrink-0"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Discount Amount (BHD):
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={editDiscount || ''}
                    onChange={(e) => setEditDiscount(parseFloat(e.target.value) || 0)}
                    placeholder="0.000"
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-mono font-bold text-amber-700"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Paid Amount (BHD):
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={editPaidAmount === undefined ? '' : editPaidAmount}
                    onChange={(e) => setEditPaidAmount(parseFloat(e.target.value) || 0)}
                    placeholder="0.000"
                    className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-mono font-bold text-emerald-700"
                  />
                </div>

                {(fieldAgents.length > 0 || invoice.agentId) && (
                  <div className="sm:col-span-2 md:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'ফিল্ড সেলস এজেন্ট / স্টাফ (ঐচ্ছিক):' : 'Field Sale Agent / Staff (Optional):'}
                    </label>
                    <select
                      value={editAgentId}
                      onChange={(e) => setEditAgentId(e.target.value)}
                      className="w-full text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-semibold"
                    >
                      <option value="">{isBn ? 'সরাসরি দোকান (কোনো এজেন্ট নয়)' : 'Direct Shop Sale (No Agent)'}</option>
                      {fieldAgents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}{a.areaOrRoute ? ` (${a.areaOrRoute})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Items Table in Edit Mode */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Receipt className="w-3.5 h-3.5 text-blue-600" />
                  {isBn ? '২. আইটেম ও প্রোডাক্ট এডিট' : '2. Invoice Items & Products'}
                </h5>

                <button
                  type="button"
                  onClick={() => setShowAddItemForm((prev) => !prev)}
                  className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold cursor-pointer transition-colors flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? '+ নতুন আইটেম যোগ করুন' : '+ Add New Item'}</span>
                </button>
              </div>

              {/* Add New Item Mini Panel */}
              {showAddItemForm && (
                <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl space-y-3 animate-in fade-in">
                  <div className="font-bold text-xs text-blue-900">Add Item to Invoice:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        placeholder="Product Name / Model"
                        value={newItemName}
                        onChange={(e) => setNewItemName(e.target.value)}
                        className="w-full text-xs px-3 py-1.5 bg-white border border-blue-200 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        placeholder="Qty"
                        value={newItemQty}
                        onChange={(e) => setNewItemQty(e.target.value)}
                        className="w-full text-xs px-3 py-1.5 bg-white border border-blue-200 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <input
                        type="number"
                        step="0.001"
                        placeholder="Sell Price"
                        value={newItemPrice}
                        onChange={(e) => setNewItemPrice(e.target.value)}
                        className="w-full text-xs px-3 py-1.5 bg-white border border-blue-200 rounded-lg font-mono"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        placeholder="IMEI / S/N (comma separated)"
                        value={newItemImei}
                        onChange={(e) => setNewItemImei(e.target.value)}
                        className="w-full text-xs px-3 py-1.5 bg-white border border-blue-200 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Warranty note (optional, leave blank for none)"
                      value={newItemWarranty}
                      onChange={(e) => setNewItemWarranty(e.target.value)}
                      className="flex-1 text-xs px-3 py-1.5 bg-white border border-blue-200 rounded-lg"
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowAddItemForm(false)}
                        className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleAddNewItemToInvoice}
                        className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                      >
                        Add Item
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Items List */}
              <div className="space-y-3">
                {editItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 transition-colors space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <div className="sm:col-span-5">
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Item Name:
                          </label>
                          <input
                            type="text"
                            value={item.productName}
                            onChange={(e) =>
                              handleItemFieldChange(idx, 'productName', e.target.value)
                            }
                            className="w-full text-xs font-bold text-slate-900 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Qty:
                          </label>
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) =>
                              handleItemFieldChange(idx, 'quantity', e.target.value)
                            }
                            className="w-full text-xs font-bold text-slate-900 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-center"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Unit Price:
                          </label>
                          <input
                            type="number"
                            step="0.001"
                            value={item.sellPrice}
                            onChange={(e) =>
                              handleItemFieldChange(idx, 'sellPrice', e.target.value)
                            }
                            className="w-full text-xs font-mono font-bold text-slate-900 px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label className="block text-[10px] font-bold text-slate-500 uppercase">
                            Line Total:
                          </label>
                          <div className="text-xs font-mono font-bold text-blue-900 px-2.5 py-2 bg-blue-50/60 border border-blue-100 rounded-lg text-right">
                            {formatCurrency(item.lineTotal, settings.currency)}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveEditItem(idx)}
                        className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0 mt-3"
                        title="Delete item from invoice"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-200/60 text-xs">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          IMEI / Serial (Comma separated):
                        </label>
                        <input
                          type="text"
                          value={(item.imeis || []).join(', ')}
                          onChange={(e) =>
                            handleItemFieldChange(idx, 'imeis', e.target.value)
                          }
                          placeholder="e.g. 352849102847592, 352849102847593"
                          className="w-full text-xs font-mono px-2 py-1 bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500">
                          Warranty Note:
                        </label>
                        <input
                          type="text"
                          value={item.warranty || ''}
                          onChange={(e) =>
                            handleItemFieldChange(idx, 'warranty', e.target.value)
                          }
                          placeholder="e.g. 1 Year Official / 7 Days Checking"
                          className="w-full text-xs px-2 py-1 bg-white border border-slate-200 rounded-lg text-emerald-800"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Warranty & Terms Text */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
              <h5 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5 border-b border-slate-100 pb-2">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                {isBn ? '৩. ওয়ারেন্টি ও শর্তাবলী' : '3. Warranty & Terms Policy'}
              </h5>

              <textarea
                value={editTerms}
                onChange={(e) => setEditTerms(e.target.value)}
                rows={3}
                className="w-full text-xs p-3 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-blue-500 font-sans leading-relaxed"
                placeholder="Shop warranty terms..."
              />
            </div>

            {/* Calculations Summary Card */}
            <div className="bg-blue-900 text-white rounded-2xl p-5 shadow-lg space-y-2">
              <div className="flex justify-between text-xs text-blue-200">
                <span>Subtotal ({editItems.length} items):</span>
                <span className="font-mono font-bold text-white">
                  {formatCurrency(editSubtotal, settings.currency)}
                </span>
              </div>
              {editDiscount > 0 && (
                <div className="flex justify-between text-xs text-amber-300">
                  <span>Discount:</span>
                  <span className="font-mono font-bold">
                    -{formatCurrency(editDiscount, settings.currency)}
                  </span>
                </div>
              )}
              {editTax > 0 && (
                <div className="flex justify-between text-xs text-emerald-300">
                  <span>VAT ({editVatRate}%{editIsExclusive ? ' Excl.' : ' Incl.'}):</span>
                  <span className="font-mono font-bold">
                    {editIsExclusive ? '+' : ''}{formatCurrency(editTax, settings.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold text-white pt-2 border-t border-blue-800">
                <span>Grand Total:</span>
                <span className="font-mono font-black text-amber-400">
                  {formatCurrency(editGrandTotal, settings.currency)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-blue-200 pt-1">
                <span>Paid Amount:</span>
                <span className="font-mono font-semibold text-emerald-300">
                  {formatCurrency(editPaidAmount, settings.currency)}
                </span>
              </div>
              {editDueBalance > 0 && (
                <div className="flex justify-between text-xs font-bold text-rose-300">
                  <span>Due Balance:</span>
                  <span className="font-mono">
                    {formatCurrency(editDueBalance, settings.currency)}
                  </span>
                </div>
              )}
            </div>

            {/* Bottom Actions in Edit Mode */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleCancelInvoiceEdits}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
              >
                Cancel Edit
              </button>
              <button
                type="button"
                onClick={handleSaveInvoiceEdits}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition-all shadow-md shadow-emerald-600/20 flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                <span>Save Changes & Sync</span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW 1: STANDARD A4 / PDF INVOICE SHEET */}
        {/* ========================================================================= */}
        {!isEditing && printFormat === 'standard' && (
          <div
            id="printable-invoice"
            ref={standardA4ContainerRef}
            className={`flex-1 overflow-y-auto overflow-x-auto p-3 sm:p-8 bg-white print-container print:p-0 print:overflow-hidden print:max-h-none print:w-full ${
              a4ColorMode === 'bw' ? 'invoice-bw-mode' : 'invoice-color-mode'
            }`}
          >
            {/* High-Contrast B&W Mode vs Vivid Color Mode Style Tag */}
            <style>{`
              .invoice-bw-mode {
                color: #000000 !important;
                -webkit-filter: grayscale(100%);
                filter: grayscale(100%);
              }
              .invoice-bw-mode * {
                border-color: #000000 !important;
              }
              .invoice-bw-mode .bg-blue-900,
              .invoice-bw-mode .bg-blue-950,
              .invoice-bw-mode .bg-emerald-600,
              .invoice-bw-mode .bg-indigo-600 {
                background-color: #000000 !important;
                color: #ffffff !important;
              }
              .invoice-bw-mode .bg-blue-50,
              .invoice-bw-mode .bg-emerald-50,
              .invoice-bw-mode .bg-emerald-100,
              .invoice-bw-mode .bg-purple-50,
              .invoice-bw-mode .bg-indigo-50,
              .invoice-bw-mode .bg-amber-50,
              .invoice-bw-mode .bg-rose-50,
              .invoice-bw-mode .bg-slate-50 {
                background-color: #f8fafc !important;
                color: #000000 !important;
              }
              .invoice-bw-mode .text-blue-900,
              .invoice-bw-mode .text-blue-950,
              .invoice-bw-mode .text-blue-700,
              .invoice-bw-mode .text-blue-800,
              .invoice-bw-mode .text-emerald-700,
              .invoice-bw-mode .text-emerald-800,
              .invoice-bw-mode .text-amber-400,
              .invoice-bw-mode .text-amber-700,
              .invoice-bw-mode .text-rose-700 {
                color: #000000 !important;
              }
              .invoice-bw-mode .a4-theme-top-bar {
                background-color: #000000 !important;
              }
              .invoice-bw-mode .a4-theme-header,
              .invoice-bw-mode .a4-theme-border {
                border-color: #000000 !important;
              }
              .invoice-bw-mode .a4-theme-solid-box {
                background-color: #000000 !important;
                color: #ffffff !important;
                border-color: #000000 !important;
              }
              .invoice-bw-mode .a4-theme-light-box {
                background-color: #f8fafc !important;
                border-color: #000000 !important;
                color: #000000 !important;
              }
              .invoice-bw-mode .a4-theme-accent-text {
                color: #000000 !important;
              }
              .invoice-bw-mode img {
                filter: grayscale(100%) contrast(130%) !important;
                -webkit-filter: grayscale(100%) contrast(130%) !important;
              }
              @media print {
                .invoice-bw-mode {
                  filter: grayscale(100%) !important;
                  -webkit-filter: grayscale(100%) !important;
                  color: #000000 !important;
                }
                .invoice-bw-mode * {
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
              }
            `}</style>
            {/* 1. Soft Mint/Theme Header Banner Card */}
            <div
              className="rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row justify-between items-start gap-4 avoid-break print:p-3"
              style={{
                backgroundColor: a4Palette.headerBg,
                borderColor: a4Palette.headerBorder,
              }}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3">
                  {a4Breakdown.logoUrl ? (
                    <img
                      src={a4Breakdown.logoUrl}
                      alt={a4Breakdown.shopName}
                      style={{
                        width: `${Math.max(36, Math.min(80, Number(settings.logoSizePx) || 50))}px`,
                        height: `${Math.max(36, Math.min(80, Number(settings.logoSizePx) || 50))}px`,
                        borderColor: a4Palette.logoBorder,
                      }}
                      className="rounded-xl object-contain border bg-white p-0.5 shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div
                      className="rounded-xl font-black text-white flex items-center justify-center shrink-0 text-sm"
                      style={{
                        width: `${Math.max(36, Math.min(80, Number(settings.logoSizePx) || 50))}px`,
                        height: `${Math.max(36, Math.min(80, Number(settings.logoSizePx) || 50))}px`,
                        backgroundColor: a4Palette.tableHeaderBg,
                      }}
                    >
                      {a4Breakdown.shopName.slice(0, 4).toUpperCase()}
                    </div>
                  )}
                  <h1
                    className="text-xl sm:text-2xl font-black tracking-tight leading-tight print:text-lg"
                    style={{ color: a4Palette.titleColor }}
                  >
                    {a4Breakdown.shopName}
                  </h1>
                </div>

                <div className="text-[11.5px] text-slate-700 mt-2.5 space-y-1 print:mt-1.5 print:text-[9.5px]">
                  {a4Breakdown.address && (
                    <p className="flex items-start gap-1.5 font-medium text-slate-700">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: a4Palette.accentText }} />
                      <span>{a4Breakdown.address}</span>
                    </p>
                  )}
                  {(a4Breakdown.phone || a4Breakdown.email) && (
                    <p className="flex flex-wrap items-center gap-x-4 gap-y-0.5 font-medium text-slate-700">
                      {a4Breakdown.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3 h-3 shrink-0" style={{ color: a4Palette.accentText }} />
                          <span>Tel: {a4Breakdown.phone}</span>
                        </span>
                      )}
                      {a4Breakdown.email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 shrink-0" style={{ color: a4Palette.accentText }} />
                          <span>Email: {a4Breakdown.email}</span>
                        </span>
                      )}
                    </p>
                  )}
                  {(a4Breakdown.crNumber || a4Breakdown.tinNumber || (a4Breakdown.showVat && a4Breakdown.vatTrn)) && (
                    <p
                      className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] font-bold pt-0.5 print:text-[9px]"
                      style={{ color: a4Palette.accentText }}
                    >
                      {a4Breakdown.crNumber && (
                        <span>
                          {countryLabels.regShort} No:{' '}
                          <span className="font-mono">{a4Breakdown.crNumber}</span>
                        </span>
                      )}
                      {a4Breakdown.tinNumber && (
                        <span>
                          e-TIN: <span className="font-mono">{a4Breakdown.tinNumber}</span>
                        </span>
                      )}
                      {a4Breakdown.showVat && a4Breakdown.vatTrn && (
                        <span>
                          {countryLabels.taxShort}:{' '}
                          <span className="font-mono">{a4Breakdown.vatTrn}</span>
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>

              {/* Top-Right: Tax Invoice Pill, Stacked Meta & Optional Payment QR */}
              <div className="flex items-start sm:justify-end gap-3 shrink-0 w-full sm:w-auto justify-between">
                <div className="sm:text-right text-xs print:text-[9.5px]">
                  <span
                    className="inline-block px-3.5 py-1 rounded-lg font-extrabold text-xs mb-2 print:mb-1 print:py-0.5 print:px-2.5 print:text-[9.5px]"
                    style={{
                      backgroundColor: a4Palette.badgeBg,
                      color: a4Palette.badgeText,
                      border: `1.5px solid ${a4Palette.badgeBorder}`,
                    }}
                  >
                    {a4Breakdown.showVat
                      ? isBD
                        ? 'TAX INVOICE / মূসক চালান'
                        : 'TAX INVOICE / فاتورة ضريبية'
                      : 'SALES INVOICE / فاتورة مبيعات'}
                  </span>
                  <div className="space-y-0.5 text-[11px] text-slate-600 print:text-[9px]">
                    <p>
                      Invoice Number:{' '}
                      <strong className="font-mono text-slate-900">{invoice.id}</strong>
                    </p>
                    <p>
                      Invoice Date:{' '}
                      <strong className="font-mono text-slate-900">{a4Breakdown.invoiceDateYmd}</strong>
                    </p>
                    <p>
                      Invoice Time:{' '}
                      <strong className="font-mono text-slate-900">{a4Breakdown.invoiceTime12h || '—'}</strong>
                    </p>
                    <p>
                      Staff / Salesman:{' '}
                      <strong className="font-mono text-slate-900">{a4Breakdown.staffName}</strong>
                    </p>
                  </div>
                </div>

                {a4Breakdown.paymentQrUrl && (
                  <div className="flex flex-col items-center shrink-0">
                    <img
                      src={a4Breakdown.paymentQrUrl}
                      alt="Payment QR"
                      style={{
                        width: `${Math.max(44, Math.min(96, Number(settings.paymentQrSizePx) || 68))}px`,
                        height: `${Math.max(44, Math.min(96, Number(settings.paymentQrSizePx) || 68))}px`,
                        imageRendering: 'pixelated',
                      }}
                      className="object-contain rounded-lg border border-slate-300 bg-white p-1"
                      referrerPolicy="no-referrer"
                    />
                    <span className="text-[8.5px] font-black text-slate-900 mt-1 uppercase tracking-wide text-center">
                      {a4Breakdown.paymentQrLabel}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Status Banner for Cancelled / Returned / Refunded */}
            {invoice.invoiceStatus && invoice.invoiceStatus !== 'Active' && (
              <div className="my-3 px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 text-rose-900 flex flex-wrap items-center justify-between gap-2 text-xs avoid-break">
                <div className="font-black uppercase tracking-wider">
                  INVOICE STATUS: {invoice.invoiceStatus}
                  {invoice.returnReason ? ` — ${invoice.returnReason}` : ''}
                </div>
                {(Number(invoice.refundAmount) || 0) > 0 && (
                  <div className="font-mono font-black text-rose-800">
                    Refunded: {formatCurrency(invoice.refundAmount || 0, settings.currency)}
                  </div>
                )}
              </div>
            )}

            {/* 2. Two-Column Customer & Accounting Status Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-3 print:grid-cols-2 print:my-2 print:gap-2 avoid-break">
              <div
                className="rounded-xl border p-3.5 flex flex-col justify-between print:p-2.5"
                style={{
                  backgroundColor: a4Palette.cardBg,
                  borderColor: a4Palette.cardBorder,
                }}
              >
                <div>
                  <div
                    className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wide mb-1.5 print:text-[8.5px]"
                    style={{ color: a4Palette.cardLabel }}
                  >
                    <User className="w-3 h-3 shrink-0" />
                    <span>BILLED TO / CUSTOMER INFORMATION (بيانات العميل)</span>
                  </div>
                  <div className="font-extrabold text-slate-900 text-sm print:text-xs">
                    {a4Breakdown.customerName}
                  </div>
                  <div className="text-slate-600 text-xs mt-0.5 print:text-[9.5px]">
                    Phone: <span className="font-mono">{a4Breakdown.customerPhone || 'N/A'}</span>
                  </div>
                </div>
                <div className="mt-3 pt-2 border-t border-slate-200 text-[11px] text-slate-600 flex justify-between print:text-[9px]">
                  <span>Customer Account:</span>
                  <strong className="text-slate-800">{a4Breakdown.customerAccountType}</strong>
                </div>
              </div>

              <div
                className="rounded-xl border p-3.5 flex flex-col justify-between print:p-2.5"
                style={{
                  backgroundColor: a4Palette.cardBg,
                  borderColor: a4Palette.cardBorder,
                }}
              >
                <div className="space-y-1 text-xs print:text-[9.5px]">
                  <div
                    className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wide mb-1.5 print:text-[8.5px]"
                    style={{ color: a4Palette.cardLabel }}
                  >
                    <FileText className="w-3 h-3 shrink-0" />
                    <span>TRANSACTION &amp; ACCOUNTING STATUS</span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Invoice Status:</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold ${
                        a4ColorMode === 'bw'
                          ? 'bg-slate-200 text-black'
                          : a4Breakdown.statusBadgeTone === 'emerald'
                          ? 'bg-emerald-100 text-emerald-900'
                          : a4Breakdown.statusBadgeTone === 'amber'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-rose-100 text-rose-900'
                      }`}
                    >
                      {a4Breakdown.statusBadgeText}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Payment Channel:</span>
                    <strong className="text-slate-900">{invoice.paymentMethod || 'Cash'}</strong>
                  </div>
                  <div className="flex justify-between items-center text-slate-600">
                    <span>Currency:</span>
                    <strong className="text-slate-900">{a4Breakdown.currInfo.fullName}</strong>
                  </div>
                </div>
                <div className="mt-2 pt-2 border-t border-slate-200 text-[11px] text-slate-600 flex justify-between print:text-[9px]">
                  <span>
                    {a4Breakdown.showVat && a4Breakdown.vatTrn
                      ? 'VAT Registration No:'
                      : 'Invoice Reference:'}
                  </span>
                  <strong className="font-mono text-slate-900">
                    {a4Breakdown.showVat && a4Breakdown.vatTrn ? a4Breakdown.vatTrn : invoice.id}
                  </strong>
                </div>
              </div>
            </div>

            {/* 3. Items Table */}
            <div
              className="overflow-x-auto rounded-xl border my-3 print:my-2 avoid-break"
              style={{ borderColor: a4Palette.tableBorder }}
            >
              <table className="w-full text-left text-xs border-collapse print:text-[9.5px]">
                <thead>
                  <tr
                    className="font-bold text-[10.5px] print:text-[9px]"
                    style={{
                      backgroundColor: a4Palette.tableHeaderBg,
                      color: a4Palette.tableHeaderText,
                    }}
                  >
                    <th className="py-2.5 px-2.5 text-center w-8">#</th>
                    <th className="py-2.5 px-2.5">
                      <div>Item Description &amp; Specifications</div>
                      <div className="text-[9px] font-normal opacity-90">
                        اسم المنتج والمواصفات والرقم التسلسلي
                      </div>
                    </th>
                    <th className="py-2.5 px-2 text-center w-12">Qty</th>
                    {a4Breakdown.showVat ? (
                      <>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Unit/Price</th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">
                          VAT/{a4Breakdown.vatRate}%
                        </th>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Unit/Incld VAT</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Total Incld VAT</th>
                      </>
                    ) : (
                      <>
                        <th className="py-2.5 px-2 text-right whitespace-nowrap">Unit Price</th>
                        <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Total</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {a4Breakdown.items.map((item) => (
                    <tr key={item.index}>
                      <td className="py-2.5 px-2.5 text-center font-mono font-bold text-slate-500 align-top">
                        {item.index}
                      </td>
                      <td className="py-2.5 px-2.5 align-top">
                        <div className="font-bold text-slate-900 text-[12.5px] print:text-[10.5px] flex items-center gap-1.5 flex-wrap">
                          <span>{item.productName}</span>
                          {item.isService && (
                            <span className="text-[8.5px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-extrabold border border-emerald-300 inline-flex items-center gap-1">
                              <Wrench className="w-2.5 h-2.5" />
                              <span>REPAIR &amp; SERVICE</span>
                            </span>
                          )}
                        </div>
                        {item.warranty && (
                          <div
                            className="mt-1 inline-block text-[10px] font-bold px-2 py-0.5 rounded border print:text-[8.5px]"
                            style={{
                              backgroundColor: a4Palette.warrantyBg,
                              borderColor: a4Palette.warrantyBorder,
                              color: a4Palette.warrantyText,
                            }}
                          >
                            Warranty: {item.warranty} &bull; Verified &#10003;
                          </div>
                        )}
                        {item.skuOrSerialLine && (
                          <div className="mt-1 font-mono text-[10px] text-slate-500 print:text-[8.5px]">
                            {item.skuOrSerialLine}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-center font-mono font-bold text-slate-800 align-top">
                        {item.qty}
                      </td>
                      {a4Breakdown.showVat ? (
                        <>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-600 align-top whitespace-nowrap">
                            {item.unitExVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-600 align-top whitespace-nowrap">
                            {item.unitVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono font-bold text-slate-900 align-top whitespace-nowrap">
                            {item.unitInclVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono font-extrabold text-slate-900 align-top whitespace-nowrap">
                            {item.lineTotalInclVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2.5 px-2 text-right font-mono text-slate-600 align-top whitespace-nowrap">
                            {item.unitExVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono font-extrabold text-slate-900 align-top whitespace-nowrap">
                            {item.lineTotalInclVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 4. Notes Strip (Only when populated) */}
            {a4Breakdown.notesLine && (
              <div
                className="my-3 px-3.5 py-2 rounded-lg border text-xs print:my-2 print:text-[9.5px] avoid-break"
                style={{
                  backgroundColor: a4Palette.notesBg,
                  borderColor: a4Palette.notesBorder,
                }}
              >
                <div className="font-extrabold" style={{ color: a4Palette.notesText }}>
                  Invoice Notes &amp; Special Remarks:
                </div>
                <div className="text-slate-700 mt-0.5">{a4Breakdown.notesLine}</div>
              </div>
            )}

            {/* 5. Bottom 2-Column Split: Verification QR + Totals Card */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-3 print:grid-cols-2 print:my-2 print:gap-2 avoid-break">
              {/* Left: VAT Verification QR or Summary */}
              <div
                className="rounded-xl border p-3.5 bg-white flex flex-col justify-between print:p-2.5"
                style={{ borderColor: a4Palette.tableBorder }}
              >
                {shouldShowVatQr(settings, currentInvoice) ? (
                  <>
                    <div>
                      <div className="text-[10px] font-extrabold text-slate-600 uppercase tracking-wide mb-2">
                        VAT VERIFICATION QR
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="p-1 bg-white border border-slate-300 rounded-lg shrink-0">
                          <VatQrCodeView invoice={currentInvoice} settings={settings} shopId={getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID} size={108} />
                        </div>
                        <div className="text-[10.5px] space-y-1 text-slate-600 min-w-0 print:text-[8.5px]">
                          <div>
                            <div>{countryLabels.taxShort} (TRN):</div>
                            <strong className="font-mono text-slate-900">
                              {a4Breakdown.vatTrn || 'N/A'}
                            </strong>
                          </div>
                          <div>
                            <div>Invoice Ref:</div>
                            <strong className="font-mono text-slate-900">{invoice.id}</strong>
                          </div>
                          <div>
                            <div>Total VAT:</div>
                            <strong className="font-mono text-slate-900">
                              {a4Breakdown.tax.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short} (
                              {a4Breakdown.vatRate}%)
                            </strong>
                          </div>
                          <div>
                            <div>Total Incl. VAT:</div>
                            <strong className="font-mono text-slate-900">
                              {a4Breakdown.grandTotal.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                            </strong>
                          </div>
                          <div>
                            <div>Paid / Due:</div>
                            <strong className="font-mono text-slate-900">
                              {a4Breakdown.paidAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short} /{' '}
                              {a4Breakdown.dueAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                            </strong>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-slate-200 text-[9.5px] text-slate-500">
                      {isBD
                        ? 'Bangladesh NBR VAT Verification Data'
                        : 'Bahrain NBR Official VAT Verification Data'}
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="text-[10px] font-extrabold text-slate-600 uppercase tracking-wide mb-2">
                        INVOICE SUMMARY &amp; VERIFICATION
                      </div>
                      <div className="text-[11px] space-y-1.5 text-slate-600 print:text-[9px]">
                        <div className="flex justify-between gap-2">
                          <span>Invoice Ref:</span>
                          <strong className="font-mono text-slate-900">{invoice.id}</strong>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Payment Method:</span>
                          <strong className="text-slate-900">{invoice.paymentMethod || 'Cash'}</strong>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Total Items:</span>
                          <strong className="font-mono text-slate-900">
                            {a4Breakdown.items.reduce((s, it) => s + it.qty, 0)} Units
                          </strong>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Paid / Due:</span>
                          <strong className="font-mono text-slate-900">
                            {a4Breakdown.paidAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short} /{' '}
                            {a4Breakdown.dueAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                          </strong>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Staff / Salesman:</span>
                          <strong className="text-slate-900">{a4Breakdown.staffName}</strong>
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 pt-2 border-t border-slate-200 text-[9.5px] text-slate-500">
                      Official Electronic Invoice &bull; {a4Breakdown.shopName}
                    </div>
                  </>
                )}
              </div>

              {/* Right: Totals Box + Amount in Words */}
              <div
                className="rounded-xl border p-3.5 space-y-1.5 text-xs print:p-2.5 print:text-[9.5px]"
                style={{
                  backgroundColor: a4Palette.totalsBg,
                  borderColor: a4Palette.totalsBorder,
                }}
              >
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal (Net Amount):</span>
                  <strong className="font-mono text-slate-900">
                    {a4Breakdown.subtotalNet.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                  </strong>
                </div>
                {a4Breakdown.discount > 0 && (
                  <div className="flex justify-between text-amber-700">
                    <span>Discount:</span>
                    <strong className="font-mono">
                      -{a4Breakdown.discount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                    </strong>
                  </div>
                )}
                {a4Breakdown.showVat && (
                  <div className="flex justify-between text-slate-600">
                    <span>VAT {a4Breakdown.vatRate}%:</span>
                    <strong className="font-mono text-slate-900">
                      {a4Breakdown.isExclusiveVat ? '+' : ''}
                      {a4Breakdown.tax.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                    </strong>
                  </div>
                )}

                <div className="flex justify-between items-baseline pt-2 border-t border-slate-300">
                  <span className="font-extrabold text-sm text-slate-900">Grand Total</span>
                  <span
                    className="font-mono font-black text-lg print:text-base"
                    style={{ color: a4Palette.grandTotalColor }}
                  >
                    {a4Breakdown.grandTotal.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                  </span>
                </div>

                {/* Amount in Words White Card */}
                <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-2 my-1">
                  <div className="text-[9px] font-extrabold text-slate-500 uppercase">
                    TOTAL AMOUNT IN WORDS:
                  </div>
                  <div className="text-[10.5px] font-bold text-slate-900 mt-0.5 leading-snug">
                    {a4Breakdown.amountInWordsLine}
                  </div>
                </div>

                <div className="flex justify-between text-slate-600">
                  <span>Payment Method:</span>
                  <strong className="text-slate-900">{invoice.paymentMethod || 'Cash'}</strong>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Received:</span>
                  <strong className="font-mono text-slate-900">
                    {a4Breakdown.paidAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                  </strong>
                </div>

                <div
                  className={`flex justify-between items-center px-2.5 py-1.5 rounded-lg border font-bold ${
                    a4Breakdown.dueAmount > 0.001
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : ''
                  }`}
                  style={
                    a4Breakdown.dueAmount <= 0.001
                      ? {
                          backgroundColor: a4Palette.balanceBg,
                          borderColor: a4Palette.balanceBorder,
                          color: a4Palette.balanceText,
                        }
                      : undefined
                  }
                >
                  <span>Balance</span>
                  <span className="font-mono">
                    {a4Breakdown.dueAmount <= 0.001
                      ? `${(0).toFixed(currencyDecimals)} ${a4Breakdown.currInfo.code} (Settled)`
                      : `${a4Breakdown.dueAmount.toFixed(currencyDecimals)} ${a4Breakdown.currInfo.code} (Due)`}
                  </span>
                </div>

                {a4Breakdown.advanceUsed > 0.0001 && (
                  <div className="flex justify-between text-slate-600 pt-0.5">
                    <span>Advance Used:</span>
                    <strong className="font-mono text-slate-900">
                      {a4Breakdown.advanceUsed.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                    </strong>
                  </div>
                )}
                {a4Breakdown.changeReturned > 0.001 && (
                  <div className="flex justify-between text-slate-600 pt-0.5">
                    <span>Change Returned:</span>
                    <strong className="font-mono text-slate-900">
                      {a4Breakdown.changeReturned.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                    </strong>
                  </div>
                )}
                {a4Breakdown.discount > 0 && (
                  <div className="flex justify-between pt-0.5" style={{ color: a4Palette.grandTotalColor }}>
                    <span>You Saved:</span>
                    <strong className="font-mono">
                      {a4Breakdown.discount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                    </strong>
                  </div>
                )}
              </div>
            </div>

            {/* Attached Photo / Receipt Document */}
            {attachedPhotoUrl && (
              <div className="mt-3 pt-2 border-t border-slate-200 avoid-break">
                <span className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5 print:text-[9px] mb-1.5">
                  <ImageIcon className="w-3.5 h-3.5 text-purple-600" />
                  {isBn ? 'সংযুক্ত রসিদ / ফটো কপি' : 'Attached Document / Photo'}
                </span>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2 inline-block max-w-full">
                  <img
                    src={attachedPhotoUrl}
                    alt="Attached Invoice Memo Photo"
                    className="max-h-56 rounded-lg object-contain shadow-xs"
                  />
                </div>
              </div>
            )}

            {/* 6. Shop Warranty / Exchange Terms & Footer Terms */}
            {a4Breakdown.exchangeTerms && (
              <div className="mt-3 pt-2 avoid-break">
                <div className="text-[10.5px] font-extrabold text-slate-900 mb-1 print:text-[9px]">
                  TERMS &amp; EXCHANGE CONDITIONS / الشروط وسياسة الاستبدال
                </div>
                <div className="text-[10.5px] text-slate-600 whitespace-pre-line leading-relaxed print:text-[8.5px]">
                  {a4Breakdown.exchangeTerms}
                </div>
              </div>
            )}
            {a4Breakdown.invoiceTerms && (
              <div className="mt-2.5 avoid-break">
                <div className="text-[10.5px] font-extrabold text-slate-900 mb-1 print:text-[9px]">
                  INVOICE TERMS &amp; CONDITIONS / الشروط والأحكام
                </div>
                <div className="text-[10.5px] text-slate-600 whitespace-pre-line leading-relaxed print:text-[8.5px]">
                  {a4Breakdown.invoiceTerms}
                </div>
              </div>
            )}

            {/* Warranty Change / Replacement History Log */}
            {currentInvoice.warrantyClaims && currentInvoice.warrantyClaims.length > 0 && (
              <div className="mt-3 pt-2 border-t border-amber-300 print:mt-1.5 print:pt-1 avoid-break">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-extrabold text-amber-900 uppercase tracking-wider flex items-center gap-1.5 print:text-[9px]">
                    <RefreshCw className="w-3.5 h-3.5 text-amber-700" />
                    Warranty Change / Replacement Invoice Log
                  </span>
                  <div className="flex items-center gap-2 text-[10px] font-bold print:text-[8px]">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-300 font-mono">
                      Orig. Sale Date: {formatDate(currentInvoice.date)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300">
                      Total Changed: {currentInvoice.warrantyClaims.length} Time(s)
                    </span>
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/50 divide-y divide-amber-200/70 text-[10.5px] print:text-[8px]">
                  {currentInvoice.warrantyClaims.map((claim, cIdx) => (
                    <div key={claim.id || cIdx} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 print:py-1 print:px-2">
                      <div>
                        <span className="font-black text-amber-950">
                          #{claim.claimNumber || cIdx + 1} ({claim.actionType}) — {claim.productName}
                        </span>
                        {(claim.imei || claim.replacementImei) && (
                          <div className="font-mono text-[9.5px] text-slate-700 mt-0.5">
                            {claim.imei ? `Orig IMEI: ${claim.imei}` : ''}
                            {claim.replacementImei ? `  →  New IMEI: ${claim.replacementImei}` : ''}
                          </div>
                        )}
                        <div className="text-slate-800 mt-0.5 font-medium">
                          Remark: <span className="font-semibold text-slate-950">{claim.issueRemark}</span>
                        </div>
                      </div>
                      <div className="sm:text-right font-mono text-[10px] shrink-0 text-slate-700 print:text-[8px]">
                        <div>Orig Sale: <strong>{formatDate(claim.originalSaleDate || currentInvoice.date)}</strong></div>
                        <div className="text-amber-900 font-bold">
                          Changed On: <strong>{formatDate(claim.replacementDate)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 7. Thank-You Banner + Dual Signatures + Bottom Hairline */}
            <div
              className="mt-4 rounded-xl border px-4 py-2.5 text-center avoid-break print:mt-2.5 print:py-2"
              style={{
                backgroundColor: a4Palette.thankYouBg,
                borderColor: a4Palette.thankYouBorder,
              }}
            >
              <div className="text-xs font-extrabold" style={{ color: a4Palette.thankYouText }}>
                Thank you for shopping with {a4Breakdown.shopName}!
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">
                شكراً لتسوقكم معنا ويسعدنا دائماً تقديم أفضل الخدمات لكم
              </div>
            </div>

            <div className="mt-8 flex justify-between items-end gap-4 text-[10px] text-slate-500 print:mt-6 print:text-[8.5px] avoid-break">
              <div className="w-56 border-t border-slate-300 pt-1.5 font-bold uppercase tracking-tight">
                AUTHORIZED SIGNATORY &amp; STAMP / ختم وتوقيع المحل
              </div>
              <div className="w-56 border-t border-slate-300 pt-1.5 font-bold uppercase tracking-tight text-right">
                CUSTOMER ACCEPTANCE SIGNATURE / توقيع المستلم
              </div>
            </div>

            <div className="mt-3 pt-2 border-t border-slate-200 flex justify-between text-[10px] text-slate-500 print:text-[8.5px]">
              <span>{a4Breakdown.shopName}</span>
              <span>Staff / Salesman: {a4Breakdown.staffName}</span>
              <span>{a4Breakdown.customerName}</span>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* VIEW 2: COMPACT THERMAL POS RECEIPT (58mm / 80mm) */}
        {/* ========================================================================= */}
        {!isEditing && (printFormat === 'thermal-80' || printFormat === 'thermal-58') && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-200/50 flex justify-center print:bg-white print:p-0">
            <div
              id="printable-thermal-receipt"
              className={`bg-white text-black p-3.5 sm:p-5 shadow-lg border border-slate-300 rounded-lg font-sans font-bold select-text print:shadow-none print:border-none print:rounded-none print:p-0 print:m-0 print:mx-auto ${
                printFormat === 'thermal-58' ? 'max-w-[270px] w-full text-[10.5px]' : 'max-w-[360px] w-full text-[12px] leading-snug'
              }`}
            >
              {/* Thermal Header: QR ("Scan To Pay") + Logo side-by-side if QR added, else Logo centered */}
              <div className="text-center pb-2 border-b-1.5 border-black">
                {settings.paymentQrUrl && settings.paymentQrUrl.trim() ? (
                  <div className="flex items-start justify-center gap-3 mb-1.5">
                    <div className="flex flex-col items-center shrink-0">
                      <img
                        src={settings.paymentQrUrl}
                        alt="Payment QR"
                        style={{
                          width: `${Math.round(
                            Math.max(32, Math.min(130, Number(settings.paymentQrSizePx) || 64)) *
                              (printFormat === 'thermal-58' ? 0.78 : 1)
                          )}px`,
                          height: `${Math.round(
                            Math.max(32, Math.min(130, Number(settings.paymentQrSizePx) || 64)) *
                              (printFormat === 'thermal-58' ? 0.78 : 1)
                          )}px`,
                          imageRendering: 'pixelated',
                        }}
                        className="object-contain bg-white"
                        referrerPolicy="no-referrer"
                      />
                      <span className="text-[9.5px] font-black text-black leading-tight mt-0.5 text-center">
                        {settings.paymentQrLabel?.trim() || 'Scan To Pay'}
                      </span>
                    </div>
                    <img
                      src={settings.logoUrl || '/logo.jpg'}
                      alt="Shop Logo"
                      style={{
                        width: `${Math.round(
                          Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48)) *
                            (printFormat === 'thermal-58' ? 0.78 : 1)
                        )}px`,
                        height: `${Math.round(
                          Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48)) *
                            (printFormat === 'thermal-58' ? 0.78 : 1)
                        )}px`,
                      }}
                      className="rounded-md object-contain bg-white shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                ) : (
                  <img
                    src={settings.logoUrl || '/logo.jpg'}
                    alt="Shop Logo"
                    style={{
                      width: `${Math.round(
                        Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48)) *
                          (printFormat === 'thermal-58' ? 0.78 : 1)
                      )}px`,
                      height: `${Math.round(
                        Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48)) *
                          (printFormat === 'thermal-58' ? 0.78 : 1)
                      )}px`,
                    }}
                    className="block rounded-md object-contain mx-auto mb-1.5 bg-white"
                    referrerPolicy="no-referrer"
                  />
                )}
                <h2 className="font-black text-base uppercase tracking-tight leading-tight">
                  {settings.shopName}
                </h2>
                <p className="text-[10px] font-bold text-slate-900 mt-0.5">
                  Mobile Phones, Accessories &amp; Certified Repair Center
                </p>
                <p className="text-[10.5px] font-bold text-slate-900 mt-0.5 leading-snug">
                  {settings.address || `${countryLabels.defaultAddress} ${countryLabels.flag}`}
                </p>
                <div className="text-[10.5px] font-bold text-slate-900 mt-0.5 flex flex-wrap justify-center gap-x-2">
                  {settings.phone && <span>Tel: {settings.phone}</span>}
                  {crNumber && <span>{countryLabels.regShort}: {crNumber}</span>}
                  {settings.tinNumber && <span>e-TIN: {settings.tinNumber}</span>}
                  {(settings.enableVat || (Number(invoice.tax) || 0) > 0) && vatTrn && (
                    <span>{countryLabels.taxShort}: {vatTrn}</span>
                  )}
                </div>
                <div className="mt-1.5 inline-block px-3 py-0.5 border-1.2 border-black rounded text-[10px] font-black uppercase tracking-wider">
                  {settings.enableVat || (Number(invoice.tax) || 0) > 0
                    ? 'TAX INVOICE / فاتورة ضريبية'
                    : 'SALES INVOICE / فاتورة مبيعات'}
                </div>
                {invoice.invoiceStatus && invoice.invoiceStatus !== 'Active' && (
                  <div className="mt-1.5 px-2 py-0.5 border border-black bg-slate-100 text-[10px] font-black uppercase">
                    *** STATUS: {invoice.invoiceStatus} ***
                    {(Number(invoice.refundAmount) || 0) > 0
                      ? ` | REFUND: ${(Number(invoice.refundAmount) || 0).toFixed(currencyDecimals)} ${settings.currency}`
                      : ''}
                  </div>
                )}
              </div>

              {/* Thermal Invoice Meta (Structured 2-Column Grid - Zero Overlapping) */}
              <div className="py-2 border-b border-black text-[11px] leading-snug">
                <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                  <div>
                    <span className="text-slate-800">Invoice:</span>{' '}
                    <span className="font-black">{invoice.id}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-800">Time:</span>{' '}
                    <span className="font-bold">
                      {new Date(invoice.date).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-800">Date:</span>{' '}
                    <span className="font-bold">
                      {new Date(invoice.date).toLocaleDateString('en-GB')}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-800">Cashier:</span>{' '}
                    <span className="font-bold">Admin</span>
                  </div>
                  <div>
                    <span className="text-slate-800">Customer:</span>{' '}
                    <span className="font-black">{customerName || 'Walk-In Customer'}</span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-800">Payment:</span>{' '}
                    <span className="font-bold">{invoice.paymentMethod || 'Cash'}</span>
                  </div>
                  {customerPhone && (
                    <div className="col-span-2 pt-0.5">
                      <span className="text-slate-800">Phone:</span>{' '}
                      <span className="font-bold">{customerPhone}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* 4-Column Thermal Items Table matching Photo 1 */}
              <div className="py-2 border-b-1.5 border-dashed border-black">
                <table className="w-full table-fixed border-collapse text-[11.5px]">
                  <colgroup>
                    <col className="w-[43%]" />
                    <col className="w-[13%]" />
                    <col className="w-[22%]" />
                    <col className="w-[22%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b-1.5 border-black text-[11px] font-black">
                      <th className="text-left py-1 pr-1">ITEM / IMEI</th>
                      <th className="text-center py-1">QTY</th>
                      <th className="text-right py-1 pr-1.5">RATE</th>
                      <th className="text-right py-1">TOTAL {settings.currency}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-dashed divide-slate-300">
                    {invoice.items.map((item, idx) => (
                      <React.Fragment key={idx}>
                        <tr className="align-top font-bold text-[11.5px]">
                          <td className="py-1.5 pr-1 text-left break-words">
                            <span>{idx + 1}. {item.productName}</span>
                          </td>
                          <td className="py-1.5 text-center font-bold whitespace-nowrap">{item.quantity}</td>
                          <td className="py-1.5 text-right font-mono font-bold whitespace-nowrap pr-1.5">
                            {item.sellPrice.toFixed(3)}
                          </td>
                          <td className="py-1.5 text-right font-mono font-black whitespace-nowrap">
                            {item.lineTotal.toFixed(3)}
                          </td>
                        </tr>
                        {((item.imeis && item.imeis.length > 0) || sanitizeItemWarranty(item.warranty)) && (
                          <tr className="text-[10px] text-slate-800">
                            <td colSpan={4} className="pb-1.5 pt-0">
                              {item.imeis && item.imeis.length > 0 && (
                                <div className="font-mono font-bold">
                                  IMEI: {item.imeis.join(', ')}
                                </div>
                              )}
                              {sanitizeItemWarranty(item.warranty) && (
                                <div className="italic text-slate-700">
                                  Warranty: {sanitizeItemWarranty(item.warranty)}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Thermal Totals Table */}
              <div className="py-2 border-b-1.5 border-black space-y-1 text-[11.5px]">
                <div className="flex justify-between font-bold">
                  <span>Subtotal:</span>
                  <span className="font-mono">{invoice.subtotal.toFixed(3)} {settings.currency}</span>
                </div>
                {invoice.discount > 0 && (
                  <div className="flex justify-between font-bold text-slate-800">
                    <span>Discount:</span>
                    <span className="font-mono">-{invoice.discount.toFixed(3)} {settings.currency}</span>
                  </div>
                )}
                {invoice.tax > 0 && (
                  <div className="flex justify-between font-bold text-slate-800">
                    <span>
                      VAT ({invoice.vatRatePercent || settings.defaultVatRate || 10}% {isExclusiveVatInvoice(invoice) ? 'Excl.' : 'Incl.'}):
                    </span>
                    <span className="font-mono">
                      {isExclusiveVatInvoice(invoice) ? '+' : ''}{invoice.tax.toFixed(3)} {settings.currency}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[14px] font-black py-1.5 my-1 border-y-1.5 border-black">
                  <span>Grand Total / الإجمالي:</span>
                  <span className="font-mono">{invoice.total.toFixed(3)} {settings.currency}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Payment:</span>
                  <span>{invoice.paymentMethod || 'Cash'}</span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>Paid Amount:</span>
                  <span className="font-mono">{invoicePaidAmount.toFixed(3)} {settings.currency}</span>
                </div>
                <div className="flex justify-between font-black">
                  <span>Due Amount:</span>
                  <span className="font-mono">
                    {invoiceDueBalance <= 0.001
                      ? `0.000 ${settings.currency} (Settled)`
                      : `${invoiceDueBalance.toFixed(3)} ${settings.currency}`}
                  </span>
                </div>
              </div>

              {/* Notes Box */}
              {invoice.notes && (
                <div className="my-1.5 p-1.5 border border-black rounded text-[10px] font-bold">
                  Notes: {invoice.notes}
                </div>
              )}

              {/* Condensed Thermal Warranty Policy */}
              {terms && terms.trim() && (
                <div className="py-1.5 text-[10px] leading-snug text-center border-b border-dashed border-black space-y-0.5">
                  <p className="font-black text-[10.5px]">*** WARRANTY &amp; RETURN POLICY ***</p>
                  <div className="whitespace-pre-line text-slate-900 font-medium">
                    {terms.trim()}
                  </div>
                </div>
              )}

              {/* Thermal Warranty Replacement / Change Log */}
              {currentInvoice.warrantyClaims && currentInvoice.warrantyClaims.length > 0 && (
                <div className="py-1.5 border-b border-dashed border-black text-[9.5px] leading-snug space-y-1">
                  <div className="text-center font-black uppercase">
                    *** WARRANTY REPLACEMENT LOG ({currentInvoice.warrantyClaims.length}x) ***
                  </div>
                  <div className="text-center font-bold">
                    Original Sale Date: {formatDate(currentInvoice.date)}
                  </div>
                  {currentInvoice.warrantyClaims.map((claim, cIdx) => (
                    <div key={claim.id || cIdx} className="border border-black rounded px-1.5 py-1 bg-slate-50">
                      <div className="font-black">
                        #{claim.claimNumber || cIdx + 1} {claim.actionType}: {claim.productName}
                      </div>
                      <div className="font-bold">
                        Change Date: {formatDate(claim.replacementDate)}
                      </div>
                      {(claim.imei || claim.replacementImei) && (
                        <div className="font-mono text-[8.5px]">
                          {claim.imei ? `Old: ${claim.imei}` : ''}
                          {claim.replacementImei ? ` -> New: ${claim.replacementImei}` : ''}
                        </div>
                      )}
                      <div>Remark: {claim.issueRemark}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Invoice Barcode, Footer & Real VAT QR */}
              <div className="pt-2 text-center flex flex-col items-center justify-center">
                <BarcodeView
                  value={invoice.id}
                  height={26}
                  width={1.3}
                  fontSize={10.5}
                  displayValue={true}
                />
                <p className="text-[11px] font-black mt-1.5 uppercase tracking-wide">
                  *** {settings.invoiceFooterNote || 'THANK YOU FOR YOUR BUSINESS'} ***
                </p>
                {!(settings.invoiceFooterNote || '').toLowerCase().includes((settings.shopName || '').toLowerCase().slice(0, 8)) && (
                  <p className="text-[10px] font-bold text-slate-800 mt-0.5 uppercase">
                    {settings.shopName}
                  </p>
                )}
                {shouldShowVatQr(settings, currentInvoice) && (
                  <div className="mt-2 pt-2 border-t border-dashed border-black w-full flex flex-col items-center bg-white">
                    <span className="text-[9px] font-black uppercase tracking-wide mb-1">
                      INVOICE QR • SCAN TO VERIFY
                    </span>
                    <VatQrCodeView
                      invoice={currentInvoice}
                      settings={settings}
                      shopId={getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID}
                      size={printFormat === 'thermal-58' ? 120 : 136}
                    />
                    <span className="text-[8.5px] font-bold mt-1">
                      {vatTrn ? `${countryLabels.taxMini}: ${vatTrn} • ` : ''}{invoice.id}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Bottom Modal Actions (Hidden on Print & Hidden during Edit) */}
        {!isEditing && (
          <div
            className="p-2.5 sm:p-3.5 bg-slate-100 border-t border-slate-200 no-print shrink-0"
            style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 10px)' }}
          >
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
              {/* Primary Print & Close Action Row */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {printFormat === 'standard' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePrint('standard', 'color')}
                      className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-xs"
                      title={isBn ? 'A4 রঙিন প্রিন্ট' : 'Print A4 in Color'}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{isBn ? '🎨 A4 রঙিন' : '🎨 A4 Color'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint('standard', 'bw')}
                      className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-xs"
                      title={isBn ? 'A4 সাদাকালো প্রিন্ট' : 'Print A4 in B&W'}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{isBn ? '🖤 A4 সাদাকালো' : '🖤 A4 B&W'}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handlePrint('thermal-80')}
                      className="flex-1 sm:flex-none px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-black cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-xs"
                      title={isBn ? '৮০মিমি পেপার ফিট প্রিন্ট' : 'Print Thermal 80mm'}
                    >
                      <Receipt className="w-4 h-4" />
                      <span>{isBn ? 'থার্মাল ৮০মিমি' : 'Thermal 80mm'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrint('thermal-58')}
                      className="px-3 py-2 rounded-xl bg-emerald-800 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-1 shadow-xs"
                      title="58mm Mini Roll"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>58mm</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
                >
                  {isBn ? 'বন্ধ' : 'Close'}
                </button>
              </div>

              {/* Management Row (Return/Cancel/Refund, Edit & Delete) */}
              <div className="flex items-center gap-2 justify-end flex-wrap">
                {onReturnCancelRefundInvoice &&
                  invoice.invoiceStatus !== 'Cancelled' &&
                  invoice.invoiceStatus !== 'Returned' && (
                    <button
                      type="button"
                      onClick={() => setShowReturnModal(true)}
                      className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer transition-colors flex items-center justify-center gap-1.5 shadow-xs active:scale-95"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBn ? 'রিটার্ন / ক্যান্সেল / রিফান্ড' : 'Return / Cancel / Refund'}</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => setIsEditing(true)}
                  className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer transition-colors flex items-center justify-center gap-1.5 shadow-xs active:scale-95"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isBn ? 'এডিট' : 'Edit'}</span>
                </button>

                <button
                  type="button"
                  disabled={isSharingPdf}
                  onClick={handleSharePdf}
                  className="flex-1 sm:flex-none px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 active:scale-95 text-white text-xs font-bold cursor-pointer transition-all flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-60"
                  title={isBn ? 'WhatsApp, Email, Telegram, IMO, Messenger এ PDF শেয়ার করুন' : 'Share Invoice PDF to WhatsApp, Email, Telegram, IMO, Messenger'}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>
                    {isSharingPdf
                      ? isBn
                        ? 'PDF তৈরি...'
                        : 'Preparing...'
                      : isBn
                      ? 'শেয়ার (PDF)'
                      : 'Share'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showReturnModal && onReturnCancelRefundInvoice && (
        <InvoiceReturnModal
          invoice={invoice}
          currency={settings.currency}
          language={language}
          onClose={() => setShowReturnModal(false)}
          onConfirm={onReturnCancelRefundInvoice}
        />
      )}

      {shareModalPdf && (
        <InvoiceShareModal
          invoice={invoice}
          settings={settings}
          pdf={shareModalPdf}
          onClose={() => setShareModalPdf(null)}
          language={language}
        />
      )}

      {/* ========================================================================= */}
      {/* HIDDEN FIXED 794px A4 CANVAS ELEMENT FOR 100% RELIABLE IMAGE CAPTURE      */}
      {/* Ensures capture is ALWAYS true A4 proportions regardless of user device   */}
      {/* ========================================================================= */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 0,
          left: '-9999px',
          width: '794px',
          minHeight: '1123px',
          backgroundColor: '#ffffff',
          color: '#0f172a',
          padding: '28px',
          boxSizing: 'border-box',
          zIndex: -999,
          pointerEvents: 'none',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
        }}
        ref={dedicatedA4CaptureRef}
      >
        {/* Offscreen Header Banner Card */}
        <div
          style={{
            backgroundColor: a4Palette.headerBg,
            border: `1.25px solid ${a4Palette.headerBorder}`,
            borderRadius: '12px',
            padding: '14px 16px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '16px',
            marginBottom: '12px',
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              {a4Breakdown.logoUrl ? (
                <img
                  src={a4Breakdown.logoUrl}
                  alt={a4Breakdown.shopName}
                  style={{
                    width: `${Math.max(36, Math.min(64, Number(settings.logoSizePx) || 48))}px`,
                    height: `${Math.max(36, Math.min(64, Number(settings.logoSizePx) || 48))}px`,
                    borderRadius: '10px',
                    objectFit: 'contain',
                    border: `1px solid ${a4Palette.logoBorder}`,
                    backgroundColor: '#ffffff',
                    padding: '2px',
                  }}
                  crossOrigin="anonymous"
                />
              ) : (
                <div
                  style={{
                    width: '48px',
                    height: '48px',
                    borderRadius: '10px',
                    backgroundColor: a4Palette.tableHeaderBg,
                    color: '#ffffff',
                    fontWeight: 800,
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {a4Breakdown.shopName.slice(0, 4).toUpperCase()}
                </div>
              )}
              <h1 style={{ fontSize: '20px', fontWeight: 900, color: a4Palette.titleColor, margin: 0, lineHeight: 1.15 }}>
                {a4Breakdown.shopName}
              </h1>
            </div>

            <div style={{ fontSize: '10.5px', color: '#334155', marginTop: '8px', lineHeight: 1.45 }}>
              {a4Breakdown.address && <div style={{ marginBottom: '2px' }}>📍 {a4Breakdown.address}</div>}
              {(a4Breakdown.phone || a4Breakdown.email) && (
                <div style={{ marginBottom: '2px' }}>
                  {a4Breakdown.phone ? `Tel: ${a4Breakdown.phone}` : ''}
                  {a4Breakdown.phone && a4Breakdown.email ? '   ' : ''}
                  {a4Breakdown.email ? `Email: ${a4Breakdown.email}` : ''}
                </div>
              )}
              {(a4Breakdown.crNumber || a4Breakdown.tinNumber || (a4Breakdown.showVat && a4Breakdown.vatTrn)) && (
                <div style={{ fontWeight: 700, color: a4Palette.accentText, fontSize: '10px', marginTop: '2px' }}>
                  {a4Breakdown.crNumber ? `${countryLabels.regShort} No: ${a4Breakdown.crNumber}` : ''}
                  {a4Breakdown.tinNumber ? `   e-TIN: ${a4Breakdown.tinNumber}` : ''}
                  {a4Breakdown.showVat && a4Breakdown.vatTrn ? `   ${countryLabels.taxShort}: ${a4Breakdown.vatTrn}` : ''}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', flexShrink: 0 }}>
            <div style={{ textAlign: 'right', fontSize: '10.5px' }}>
              <span
                style={{
                  display: 'inline-block',
                  padding: '4px 12px',
                  borderRadius: '7px',
                  backgroundColor: a4Palette.badgeBg,
                  color: a4Palette.badgeText,
                  border: `1.5px solid ${a4Palette.badgeBorder}`,
                  fontWeight: 800,
                  fontSize: '10.5px',
                  marginBottom: '6px',
                }}
              >
                {a4Breakdown.showVat
                  ? isBD
                    ? 'TAX INVOICE / মূসক চালান'
                    : 'TAX INVOICE / فاتورة ضريبية'
                  : 'SALES INVOICE / فاتورة مبيعات'}
              </span>
              <div style={{ color: '#64748b', lineHeight: 1.55 }}>
                <div>
                  Invoice Number: <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{invoice.id}</strong>
                </div>
                <div>
                  Invoice Date: <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.invoiceDateYmd}</strong>
                </div>
                <div>
                  Invoice Time: <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.invoiceTime12h || '—'}</strong>
                </div>
                <div>
                  Staff / Salesman: <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.staffName}</strong>
                </div>
              </div>
            </div>

            {a4Breakdown.paymentQrUrl && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
                <img
                  src={a4Breakdown.paymentQrUrl}
                  alt="Payment QR"
                  style={{
                    width: `${Math.max(44, Math.min(80, Number(settings.paymentQrSizePx) || 64))}px`,
                    height: `${Math.max(44, Math.min(80, Number(settings.paymentQrSizePx) || 64))}px`,
                    objectFit: 'contain',
                    border: '1px solid #cbd5e1',
                    borderRadius: '6px',
                    backgroundColor: '#ffffff',
                    padding: '2px',
                  }}
                  crossOrigin="anonymous"
                />
                <span style={{ fontSize: '8px', fontWeight: 900, color: '#0f172a', marginTop: '3px', textAlign: 'center' }}>
                  {a4Breakdown.paymentQrLabel}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Offscreen Status Banner */}
        {invoice.invoiceStatus && invoice.invoiceStatus !== 'Active' && (
          <div style={{ marginBottom: '10px', padding: '7px 12px', borderRadius: '8px', backgroundColor: '#fff1f2', border: '1px solid #fda4af', color: '#881337', display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', fontWeight: 800 }}>
            <span>INVOICE STATUS: {invoice.invoiceStatus.toUpperCase()}{invoice.returnReason ? ` — ${invoice.returnReason}` : ''}</span>
            {(Number(invoice.refundAmount) || 0) > 0 && (
              <span style={{ fontFamily: 'monospace' }}>
                Refunded: {formatCurrency(invoice.refundAmount || 0, settings.currency)}
              </span>
            )}
          </div>
        )}

        {/* Offscreen 2-Column Customer & Status Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
          <div style={{ backgroundColor: a4Palette.cardBg, border: `1px solid ${a4Palette.cardBorder}`, borderRadius: '10px', padding: '10px 14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '9px', fontWeight: 800, color: a4Palette.cardLabel, textTransform: 'uppercase', marginBottom: '5px' }}>
                BILLED TO / CUSTOMER INFORMATION (بيانات العميل)
              </div>
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0f172a' }}>{a4Breakdown.customerName}</div>
              <div style={{ fontSize: '10.5px', color: '#475569', marginTop: '2px' }}>
                Phone: <span style={{ fontFamily: 'monospace' }}>{a4Breakdown.customerPhone || 'N/A'}</span>
              </div>
            </div>
            <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '10px', paddingTop: '6px', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#475569' }}>
              <span>Customer Account:</span>
              <strong style={{ color: '#0f172a' }}>{a4Breakdown.customerAccountType}</strong>
            </div>
          </div>

          <div style={{ backgroundColor: a4Palette.cardBg, border: `1px solid ${a4Palette.cardBorder}`, borderRadius: '10px', padding: '10px 14px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '9px', fontWeight: 800, color: a4Palette.cardLabel, textTransform: 'uppercase', marginBottom: '5px' }}>
                TRANSACTION &amp; ACCOUNTING STATUS
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10.5px', marginBottom: '3px', color: '#64748b' }}>
                <span>Invoice Status:</span>
                <span style={{ backgroundColor: a4Breakdown.statusBadgeTone === 'emerald' ? '#d1fae5' : a4Breakdown.statusBadgeTone === 'amber' ? '#fef3c7' : '#ffe4e6', color: a4Breakdown.statusBadgeTone === 'emerald' ? '#065f46' : a4Breakdown.statusBadgeTone === 'amber' ? '#92400e' : '#9f1239', padding: '2px 8px', borderRadius: '999px', fontSize: '9px', fontWeight: 800 }}>
                  {a4Breakdown.statusBadgeText}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', marginBottom: '3px', color: '#64748b' }}>
                <span>Payment Channel:</span>
                <strong style={{ color: '#0f172a' }}>{invoice.paymentMethod || 'Cash'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: '#64748b' }}>
                <span>Currency:</span>
                <strong style={{ color: '#0f172a' }}>{a4Breakdown.currInfo.fullName}</strong>
              </div>
            </div>
            <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '8px', paddingTop: '6px', display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#64748b' }}>
              <span>{a4Breakdown.showVat && a4Breakdown.vatTrn ? 'VAT Registration No:' : 'Invoice Reference:'}</span>
              <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>
                {a4Breakdown.showVat && a4Breakdown.vatTrn ? a4Breakdown.vatTrn : invoice.id}
              </strong>
            </div>
          </div>
        </div>

        {/* Offscreen Items Table */}
        <div style={{ border: `1px solid ${a4Palette.tableBorder}`, borderRadius: '8px', overflow: 'hidden', marginBottom: '12px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '10.5px' }}>
            <thead>
              <tr style={{ backgroundColor: a4Palette.tableHeaderBg, color: a4Palette.tableHeaderText, fontWeight: 800, fontSize: '10px' }}>
                <th style={{ padding: '8px 10px', width: '28px', textAlign: 'center' }}>#</th>
                <th style={{ padding: '8px 10px' }}>
                  <div>Item Description &amp; Specifications</div>
                  <div style={{ fontSize: '9px', fontWeight: 500, opacity: 0.9 }}>اسم المنتج والمواصفات والرقم التسلسلي</div>
                </th>
                <th style={{ padding: '8px 8px', textAlign: 'center', width: '38px' }}>Qty</th>
                {a4Breakdown.showVat ? (
                  <>
                    <th style={{ padding: '8px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>Unit/Price</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>VAT/{a4Breakdown.vatRate}%</th>
                    <th style={{ padding: '8px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>Unit/Incld VAT</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>Total Incld VAT</th>
                  </>
                ) : (
                  <>
                    <th style={{ padding: '8px 8px', textAlign: 'right', whiteSpace: 'nowrap' }}>Unit Price</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>Total</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {a4Breakdown.items.map((item) => (
                <tr key={item.index} style={{ borderTop: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '8px 10px', textAlign: 'center', fontFamily: 'monospace', fontWeight: 700, color: '#64748b', verticalAlign: 'top' }}>{item.index}</td>
                  <td style={{ padding: '8px 10px', verticalAlign: 'top' }}>
                    <div style={{ fontWeight: 800, color: '#0f172a', fontSize: '11.5px' }}>
                      {item.productName}
                      {item.isService && (
                        <span style={{ marginLeft: '6px', fontSize: '8.5px', padding: '1px 5px', borderRadius: '4px', backgroundColor: '#d1fae5', color: '#065f46', fontWeight: 800 }}>
                          REPAIR &amp; SERVICE
                        </span>
                      )}
                    </div>
                    {item.warranty && (
                      <div style={{ display: 'inline-block', marginTop: '4px', fontSize: '9.5px', fontWeight: 700, color: a4Palette.warrantyText, backgroundColor: a4Palette.warrantyBg, padding: '2px 8px', borderRadius: '5px', border: `1px solid ${a4Palette.warrantyBorder}` }}>
                        Warranty: {item.warranty} &bull; Verified &#10003;
                      </div>
                    )}
                    {item.skuOrSerialLine && (
                      <div style={{ marginTop: '3px', fontFamily: 'monospace', fontSize: '9.5px', color: '#64748b' }}>
                        {item.skuOrSerialLine}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '8px 8px', textAlign: 'center', fontFamily: 'monospace', fontWeight: 800, color: '#0f172a', verticalAlign: 'top' }}>
                    {item.qty}
                  </td>
                  {a4Breakdown.showVat ? (
                    <>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontFamily: 'monospace', color: '#334155', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {item.unitExVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontFamily: 'monospace', color: '#334155', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {item.unitVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#0f172a', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {item.unitInclVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </td>
                      <td style={{ padding: '8px 10px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#0f172a', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {item.lineTotalInclVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </td>
                    </>
                  ) : (
                    <>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontFamily: 'monospace', color: '#334155', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {item.unitExVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </td>
                      <td style={{ padding: '8px 10px', textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#0f172a', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        {item.lineTotalInclVat.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Offscreen Notes Strip */}
        {a4Breakdown.notesLine && (
          <div style={{ backgroundColor: a4Palette.notesBg, border: `1px solid ${a4Palette.notesBorder}`, borderRadius: '8px', padding: '8px 12px', marginBottom: '12px', fontSize: '10.5px', color: '#334155' }}>
            <div style={{ fontWeight: 800, color: a4Palette.notesText }}>Invoice Notes &amp; Special Remarks:</div>
            <div style={{ marginTop: '2px' }}>{a4Breakdown.notesLine}</div>
          </div>
        )}

        {/* Offscreen Bottom 2-Column Split */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '14px' }}>
          <div style={{ border: `1px solid ${a4Palette.tableBorder}`, borderRadius: '10px', padding: '12px', backgroundColor: '#ffffff', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            {shouldShowVatQr(settings, currentInvoice) ? (
              <>
                <div>
                  <div style={{ fontSize: '9.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '8px' }}>
                    VAT VERIFICATION QR
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ padding: '4px', backgroundColor: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', flexShrink: 0 }}>
                      <VatQrCodeView invoice={currentInvoice} settings={settings} shopId={getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID} size={108} />
                    </div>
                    <div style={{ fontSize: '9.5px', color: '#475569', lineHeight: 1.45 }}>
                      <div>{countryLabels.taxShort} (TRN): <strong style={{ display: 'block', fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.vatTrn || 'N/A'}</strong></div>
                      <div>Invoice Ref: <strong style={{ display: 'block', fontFamily: 'monospace', color: '#0f172a' }}>{invoice.id}</strong></div>
                      <div>Total VAT: <strong style={{ display: 'block', fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.tax.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short} ({a4Breakdown.vatRate}%)</strong></div>
                      <div>Total Incl. VAT: <strong style={{ display: 'block', fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.grandTotal.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong></div>
                      <div>Paid / Due: <strong style={{ display: 'block', fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.paidAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short} / {a4Breakdown.dueAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong></div>
                    </div>
                  </div>
                </div>
                <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '10px', paddingTop: '6px', fontSize: '9px', color: '#64748b' }}>
                  {isBD ? 'Bangladesh NBR VAT Verification Data' : 'Bahrain NBR Official VAT Verification Data'}
                </div>
              </>
            ) : (
              <>
                <div>
                  <div style={{ fontSize: '9.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '8px' }}>
                    INVOICE SUMMARY &amp; VERIFICATION
                  </div>
                  <div style={{ fontSize: '10px', color: '#475569', lineHeight: 1.7 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>Invoice Ref:</span>
                      <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{invoice.id}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>Payment Method:</span>
                      <strong style={{ color: '#0f172a' }}>{invoice.paymentMethod || 'Cash'}</strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>Total Items:</span>
                      <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>
                        {a4Breakdown.items.reduce((s, it) => s + it.qty, 0)} Units
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>Paid / Due:</span>
                      <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>
                        {a4Breakdown.paidAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short} / {a4Breakdown.dueAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                      </strong>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span>Staff / Salesman:</span>
                      <strong style={{ color: '#0f172a' }}>{a4Breakdown.staffName}</strong>
                    </div>
                  </div>
                </div>
                <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '10px', paddingTop: '6px', fontSize: '9px', color: '#64748b' }}>
                  Official Electronic Invoice &bull; {a4Breakdown.shopName}
                </div>
              </>
            )}
          </div>

          <div style={{ backgroundColor: a4Palette.totalsBg, border: `1px solid ${a4Palette.totalsBorder}`, borderRadius: '10px', padding: '12px 14px', fontSize: '10.5px', lineHeight: 1.6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
              <span>Subtotal (Net Amount):</span>
              <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.subtotalNet.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong>
            </div>
            {a4Breakdown.discount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b45309' }}>
                <span>Discount:</span>
                <strong style={{ fontFamily: 'monospace' }}>-{a4Breakdown.discount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong>
              </div>
            )}
            {a4Breakdown.showVat && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
                <span>VAT {a4Breakdown.vatRate}%:</span>
                <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>
                  {a4Breakdown.isExclusiveVat ? '+' : ''}{a4Breakdown.tax.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
                </strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid #cbd5e1', marginTop: '6px', paddingTop: '6px' }}>
              <span style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a' }}>Grand Total</span>
              <span style={{ fontFamily: 'monospace', fontSize: '16px', fontWeight: 900, color: a4Palette.grandTotalColor }}>
                {a4Breakdown.grandTotal.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}
              </span>
            </div>

            <div style={{ backgroundColor: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '7px 9px', margin: '8px 0' }}>
              <div style={{ fontSize: '8.5px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>TOTAL AMOUNT IN WORDS:</div>
              <div style={{ fontSize: '10px', fontWeight: 700, color: '#0f172a', marginTop: '2px', lineHeight: 1.35 }}>
                {a4Breakdown.amountInWordsLine}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
              <span>Payment Method:</span>
              <strong style={{ color: '#0f172a' }}>{invoice.paymentMethod || 'Cash'}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
              <span>Received:</span>
              <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.paidAmount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong>
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderRadius: '6px',
                padding: '5px 8px',
                marginTop: '6px',
                fontWeight: 800,
                backgroundColor: a4Breakdown.dueAmount > 0.001 ? '#fff1f2' : a4Palette.balanceBg,
                border: `1px solid ${a4Breakdown.dueAmount > 0.001 ? '#fecdd3' : a4Palette.balanceBorder}`,
                color: a4Breakdown.dueAmount > 0.001 ? '#be123c' : a4Palette.balanceText,
              }}
            >
              <span>Balance</span>
              <span style={{ fontFamily: 'monospace' }}>
                {a4Breakdown.dueAmount <= 0.001
                  ? `${(0).toFixed(currencyDecimals)} ${a4Breakdown.currInfo.code} (Settled)`
                  : `${a4Breakdown.dueAmount.toFixed(currencyDecimals)} ${a4Breakdown.currInfo.code} (Due)`}
              </span>
            </div>

            {a4Breakdown.advanceUsed > 0.0001 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', marginTop: '4px' }}>
                <span>Advance Used:</span>
                <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.advanceUsed.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong>
              </div>
            )}
            {a4Breakdown.changeReturned > 0.001 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', marginTop: '4px' }}>
                <span>Change Returned:</span>
                <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{a4Breakdown.changeReturned.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong>
              </div>
            )}
            {a4Breakdown.discount > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: a4Palette.grandTotalColor, marginTop: '4px' }}>
                <span>You Saved:</span>
                <strong style={{ fontFamily: 'monospace' }}>{a4Breakdown.discount.toFixed(currencyDecimals)} {a4Breakdown.currInfo.short}</strong>
              </div>
            )}
          </div>
        </div>

        {/* Offscreen Attached Photo if any */}
        {attachedPhotoUrl && (
          <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
            <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0f172a', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
              Attached Document / Photo:
            </span>
            <img src={attachedPhotoUrl} alt="Attached Document" style={{ maxHeight: '160px', borderRadius: '6px', objectFit: 'contain' }} />
          </div>
        )}

        {/* Offscreen Terms Sections */}
        {a4Breakdown.exchangeTerms && (
          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '10px', fontWeight: 800, color: '#0f172a', marginBottom: '2px' }}>
              TERMS &amp; EXCHANGE CONDITIONS / الشروط وسياسة الاستبدال
            </div>
            <div style={{ fontSize: '10px', color: '#475569', whiteSpace: 'pre-line', lineHeight: 1.45 }}>
              {a4Breakdown.exchangeTerms}
            </div>
          </div>
        )}
        {a4Breakdown.invoiceTerms && (
          <div style={{ marginBottom: '10px' }}>
            <div style={{ fontSize: '10px', fontWeight: 800, color: '#0f172a', marginBottom: '2px' }}>
              INVOICE TERMS &amp; CONDITIONS / الشروط والأحكام
            </div>
            <div style={{ fontSize: '10px', color: '#475569', whiteSpace: 'pre-line', lineHeight: 1.45 }}>
              {a4Breakdown.invoiceTerms}
            </div>
          </div>
        )}

        {/* Offscreen Warranty Replacement / Change History Log */}
        {currentInvoice.warrantyClaims && currentInvoice.warrantyClaims.length > 0 && (
          <div style={{ marginBottom: '10px', padding: '8px 10px', border: '1px solid #fcd34d', borderRadius: '8px', backgroundColor: '#fffbeb', fontSize: '10px' }}>
            <div style={{ fontWeight: 900, color: '#92400e', marginBottom: '4px' }}>
              WARRANTY REPLACEMENT LOG ({currentInvoice.warrantyClaims.length}x)
            </div>
            {currentInvoice.warrantyClaims.map((claim, cIdx) => (
              <div key={claim.id || cIdx} style={{ marginTop: cIdx > 0 ? '4px' : '0' }}>
                <strong style={{ color: '#78350f' }}>#{claim.claimNumber || cIdx + 1} ({claim.actionType}) — {claim.productName}</strong>
                <div style={{ color: '#475569' }}>Remark: {claim.issueRemark}</div>
              </div>
            ))}
          </div>
        )}

        {/* Offscreen Thank-You Banner & Dual Signatures */}
        <div style={{ backgroundColor: a4Palette.thankYouBg, border: `1px solid ${a4Palette.thankYouBorder}`, borderRadius: '10px', padding: '10px 14px', textAlign: 'center', marginTop: '12px', marginBottom: '22px' }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: a4Palette.thankYouText }}>
            Thank you for shopping with {a4Breakdown.shopName}!
          </div>
          <div style={{ fontSize: '10.5px', color: '#475569', marginTop: '2px' }}>
            شكراً لتسوقكم معنا ويسعدنا دائماً تقديم أفضل الخدمات لكم
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '16px' }}>
          <div style={{ width: '240px', borderTop: '1px solid #cbd5e1', paddingTop: '5px', fontSize: '9px', fontWeight: 700, color: '#64748b' }}>
            AUTHORIZED SIGNATORY &amp; STAMP / ختم وتوقيع المحل
          </div>
          <div style={{ width: '240px', borderTop: '1px solid #cbd5e1', paddingTop: '5px', fontSize: '9px', fontWeight: 700, color: '#64748b', textAlign: 'right' }}>
            CUSTOMER ACCEPTANCE SIGNATURE / توقيع المستلم
          </div>
        </div>

        <div style={{ borderTop: '1px solid #e2e8f0', marginTop: '12px', paddingTop: '6px', display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', color: '#64748b' }}>
          <span>{a4Breakdown.shopName}</span>
          <span>Staff / Salesman: {a4Breakdown.staffName}</span>
          <span>{a4Breakdown.customerName}</span>
        </div>
      </div>

      <BenefitPayConfirmModal
        isOpen={Boolean(benefitPayConfirm)}
        amount={benefitPayConfirm?.amount || 0}
        currency={settings.currency || 'BHD'}
        bankAccounts={bankAccounts}
        selectedBankId={benefitPayConfirm?.initialBankId || editBankAccountId}
        language={language}
        onCancel={() => setBenefitPayConfirm(null)}
        onConfirm={(chosenBankId) => {
          setBenefitPayConfirm(null);
          if (chosenBankId) setEditBankAccountId(chosenBankId);
          commitInvoiceEdits(chosenBankId);
        }}
      />
    </div>
  );
};
