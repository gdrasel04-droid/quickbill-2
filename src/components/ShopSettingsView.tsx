import React, { useState, useRef, useEffect } from 'react';
import {
  Store,
  Upload,
  Image as ImageIcon,
  ShieldCheck,
  CheckCircle2,
  FileText,
  Receipt,
  Phone,
  MapPin,
  Mail,
  RotateCcw,
  Sparkles,
  AlertCircle,
  Eye,
  Save,
  Check,
  Info,
  MessageSquare,
  Download,
  Laptop,
  Languages,
  Percent,
  Calculator,
  SlidersHorizontal,
  Printer,
  Building2,
  BadgePercent,
  Layers,
  Scale,
  QrCode,
  Trash2,
  Plus,
  Minus,
  Palette,
  RefreshCw,
  LogOut,
  Copy,
  Terminal,
  Wifi,
  WifiOff,
  CreditCard,
  Edit3,
} from 'lucide-react';
import { A4InvoiceTheme, ShopCountry, ShopSettings } from '../types';
import { Language } from '../utils/i18n';
import {
  DEFAULT_WHATSAPP_CORE_TEMPLATE,
  formatWhatsAppCoreMessage,
  getCurrencyDecimals,
  getShopCountryLabels,
  optimizeImageForStorage,
  resolveShopCountry,
} from '../utils/helpers';
import { A4_INVOICE_THEMES, getA4ThemeConfig } from '../utils/a4Themes';
import { getCurrencyDisplayInfo, getInvoiceVisualPalette } from '../utils/invoiceFormatting';
import { VatQrCodeView } from './VatQrCodeView';
import { getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import {
  connectWhatsAppBackend,
  disconnectWhatsAppBackend,
  getCachedWhatsAppBackendStatus,
  getWhatsAppBackendStatus,
  resolveEffectiveWhatsAppBackendInfo,
  subscribeWhatsAppBackendStatus,
  WhatsAppBackendStatusResponse,
} from '../utils/whatsappBackendClient';
import {
  DetectedPrinterInfo,
  ELECTRON_MAIN_PRELOAD_SNIPPET,
  getAvailableElectronPrinters,
  getSilentPrintBridgeInfo,
  openWindowsPrinterPreferences,
  runSilentTestPrintReceipt,
} from '../utils/silentPrintBridge';
import {
  autoDetectBarcodePrinter,
  autoDetectReceiptPrinter,
  classifyPrinterRole,
} from '../utils/printerDetection';
import { computeThermalDarknessStyles } from '../utils/thermalReceiptPrinter';

interface ShopSettingsViewProps {
  settings: ShopSettings;
  onSaveSettings: (updatedSettings: ShopSettings) => Promise<void> | void;
  isCloudSynced?: boolean;
  language?: Language;
  onSetLanguage?: (lang: Language) => void;
  canManageSettings?: boolean;
  activeShopId?: string;
  globalPublicVerifyUrl?: string;
  isSuperAdmin?: boolean;
}

export type SettingsCategoryTab = 'shop' | 'vat' | 'print' | 'whatsapp' | 'language' | 'all';

function buildSettingsFormState(settings: ShopSettings, language: Language): ShopSettings {
  const resolvedCountry = resolveShopCountry(settings);
  return {
    shopName: settings.shopName ?? '',
    country: resolvedCountry,
    phone: settings.phone ?? '',
    address: settings.address ?? '',
    crNumber: settings.crNumber ?? '',
    tinNumber: settings.tinNumber ?? '',
    email: settings.email ?? '',
    currency: settings.currency || (resolvedCountry === 'BD' ? 'BDT' : 'BHD'),
    defaultTerms: settings.warrantyPolicy ?? settings.defaultTerms ?? '',
    warrantyPolicy: settings.warrantyPolicy ?? settings.defaultTerms ?? '',
    logoUrl: settings.logoUrl || '/quick-bill-logo.png',
    logoSizePx: typeof settings.logoSizePx === 'number' ? settings.logoSizePx : 48,
    paymentQrUrl: settings.paymentQrUrl ?? '',
    paymentQrSizePx: typeof settings.paymentQrSizePx === 'number' ? settings.paymentQrSizePx : 64,
    paymentQrLabel: settings.paymentQrLabel ?? 'Scan To Pay',
    invoiceFooterNote: settings.invoiceFooterNote ?? '',
    autoDownloadInvoiceOnWhatsApp: settings.autoDownloadInvoiceOnWhatsApp ?? false,
    whatsAppTargetApp: settings.whatsAppTargetApp || 'web',
    whatsappHeader: settings.whatsappHeader ?? '',
    whatsappFooter: settings.whatsappFooter ?? '',
    whatsappCoreTemplate: settings.whatsappCoreTemplate ?? '',
    invoiceStartNumber: settings.invoiceStartNumber ?? 1,
    nextInvoiceSeq: settings.nextInvoiceSeq,
    language: (language === 'en' || settings.language === 'en' ? 'en' : 'bn') as Language,
    enableVat: settings.enableVat ?? false,
    defaultVatRate: typeof settings.defaultVatRate === 'number' ? settings.defaultVatRate : resolvedCountry === 'BD' ? 15 : 10,
    vatAccountNumber: settings.vatAccountNumber ?? '',
    vatPricingMode: settings.vatPricingMode || 'inclusive',
    vatQrFormat: settings.vatQrFormat || 'auto',
    publicVerifyBaseUrl: settings.publicVerifyBaseUrl || '',
    thermalFitMode: settings.thermalFitMode || 'fit-paper',
    a4PrintColorMode: settings.a4PrintColorMode || 'color',
    a4InvoiceTheme: settings.a4InvoiceTheme || 'classic',
    desktopThermalLeftMarginMm: settings.desktopThermalLeftMarginMm ?? 11,
    openingCashBalance: settings.openingCashBalance,
    openingBankBalance: settings.openingBankBalance,
    cashBankStartDate: settings.cashBankStartDate,
    silentPrintEnabled: settings.silentPrintEnabled ?? true,
    silentPrinterName: settings.silentPrinterName ?? '',
    barcodePrinterName: settings.barcodePrinterName ?? '',
    ctrlPPrintFormat: settings.ctrlPPrintFormat || 'thermal-80',
    ctrlPAutoPrintAndWhatsApp: settings.ctrlPAutoPrintAndWhatsApp ?? true,
    whatsappBackendUrl: settings.whatsappBackendUrl ?? '',
    enableCardFee: settings.enableCardFee ?? false,
    cardFeePercent: typeof settings.cardFeePercent === 'number' && !isNaN(settings.cardFeePercent) ? settings.cardFeePercent : 0,
    thermalTextDarkness: typeof settings.thermalTextDarkness === 'number' ? settings.thermalTextDarkness : 135,
    thermalLogoDarkness: typeof settings.thermalLogoDarkness === 'number' ? settings.thermalLogoDarkness : 130,
    thermalLogoMonochrome: settings.thermalLogoMonochrome !== false,
    thermalLogoInvert: settings.thermalLogoInvert === true,
    thermalQrDarkness: typeof settings.thermalQrDarkness === 'number' ? settings.thermalQrDarkness : 165,
    thermalExtraEndLines:
      typeof settings.thermalExtraEndLines === 'number' && !isNaN(settings.thermalExtraEndLines)
        ? Math.max(0, Math.min(20, Math.round(settings.thermalExtraEndLines)))
        : 0,
  };
}

export const ShopSettingsView: React.FC<ShopSettingsViewProps> = ({
  settings,
  onSaveSettings,
  isCloudSynced = true,
  language = 'en',
  onSetLanguage,
  canManageSettings = true,
  activeShopId,
  globalPublicVerifyUrl = '',
  isSuperAdmin = false,
}) => {
  const effectiveShopId = (activeShopId || getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() || DEFAULT_MAIN_SHOP_ID;
  const activeLang: Language = language === 'bn' ? 'bn' : 'en';
  const [formData, setFormData] = useState<ShopSettings>(() =>
    buildSettingsFormState(settings, activeLang)
  );

  // Keep form synced whenever active shop switches or Firestore settings update
  useEffect(() => {
    setFormData(buildSettingsFormState(settings, activeLang));
  }, [settings, activeLang]);

  const isBn = activeLang === 'bn';

  // Active Category Tab - Start on Shop Details & Logo so Admins can set shop branding immediately
  const [activeTab, setActiveTab] = useState<SettingsCategoryTab>('shop');
  const [previewTab, setPreviewTab] = useState<'thermal' | 'a4'>('thermal');
  const [isDragging, setIsDragging] = useState(false);
  const [isQrDragging, setIsQrDragging] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [imageOptNotice, setImageOptNotice] = useState<{
    target: 'logo' | 'qr';
    message: string;
  } | null>(null);

  // Real Baileys WhatsApp QR Backend State (Zero Demo Numbers, Strictly 1-Way Send Only)
  const [waBackendStatus, setWaBackendStatus] = useState<WhatsAppBackendStatusResponse | null>(() =>
    getCachedWhatsAppBackendStatus(effectiveShopId)
  );
  const [waActionBusy, setWaActionBusy] = useState(false);
  const [waBackendError, setWaBackendError] = useState<string | null>(null);
  const [showElectronSnippet, setShowElectronSnippet] = useState(false);
  const [electronSnippetCopied, setElectronSnippetCopied] = useState(false);
  const [showCustomWaBackend, setShowCustomWaBackend] = useState(false);
  const [isEditingCoreTemplate, setIsEditingCoreTemplate] = useState(false);
  const [waPreviewType, setWaPreviewType] = useState<'auto' | 'sale' | 'tax' | 'purchase' | 'repair'>('auto');
  const [detectedPrinters, setDetectedPrinters] = useState<DetectedPrinterInfo[]>([]);
  const [testPrintBusy, setTestPrintBusy] = useState(false);
  const [printerSetupNotice, setPrinterSetupNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const effectiveShopIdRef = useRef<string>(effectiveShopId);
  const autoReconnectAttemptedRef = useRef<string>('');
  const silentBridgeInfo = getSilentPrintBridgeInfo();
  const effectiveWaBackend = resolveEffectiveWhatsAppBackendInfo(formData.whatsappBackendUrl);

  useEffect(() => {
    effectiveShopIdRef.current = effectiveShopId;
    autoReconnectAttemptedRef.current = '';
    setWaBackendStatus(getCachedWhatsAppBackendStatus(effectiveShopId));
    setWaBackendError(null);
    setIsEditingCoreTemplate(false);
  }, [effectiveShopId]);

  useEffect(() => {
    return subscribeWhatsAppBackendStatus((latest) => {
      if (latest.shopId === effectiveShopIdRef.current) {
        setWaBackendStatus(latest);
        if (latest.status === 'connected') {
          setWaBackendError(null);
        } else if (latest.lastError) {
          setWaBackendError(latest.lastError);
        }
      }
    });
  }, []);

  useEffect(() => {
    if (silentBridgeInfo.hasSilentBridge) {
      void getAvailableElectronPrinters().then((list) => setDetectedPrinters(list));
    }
  }, [silentBridgeInfo.hasSilentBridge]);

  const refreshWaBackendStatus = async () => {
    const targetShop = effectiveShopId;
    try {
      const status = await getWhatsAppBackendStatus(targetShop, formData.whatsappBackendUrl);
      if (effectiveShopIdRef.current !== targetShop || status.shopId !== targetShop) return;
      setWaBackendStatus(status);
      setWaBackendError(status.lastError || null);
      if (
        status.hasSavedCreds &&
        (status.status === 'disconnected' || status.status === 'error') &&
        autoReconnectAttemptedRef.current !== targetShop
      ) {
        autoReconnectAttemptedRef.current = targetShop;
        void connectWhatsAppBackend(targetShop, false, formData.whatsappBackendUrl)
          .then((nextStatus) => {
            if (effectiveShopIdRef.current === targetShop && nextStatus.shopId === targetShop) {
              setWaBackendStatus(nextStatus);
              setWaBackendError(nextStatus.lastError || null);
            }
          })
          .catch(() => {});
      }
    } catch (err: any) {
      if (effectiveShopIdRef.current !== targetShop) return;
      setWaBackendError(err?.message || 'Unable to reach WhatsApp backend server.');
    }
  };

  useEffect(() => {
    if (activeTab === 'whatsapp' || activeTab === 'all') {
      void refreshWaBackendStatus();
    }
  }, [activeTab, effectiveShopId, formData.whatsappBackendUrl]);

  useEffect(() => {
    const st = waBackendStatus?.shopId === effectiveShopId ? waBackendStatus?.status : null;
    const hasSaved = Boolean(waBackendStatus?.shopId === effectiveShopId && waBackendStatus?.hasSavedCreds);
    const shouldPoll =
      st === 'connecting' ||
      st === 'qr_ready' ||
      (hasSaved && st !== 'connected');
    if ((activeTab !== 'whatsapp' && activeTab !== 'all') || !shouldPoll) {
      return;
    }
    const timer = setInterval(() => {
      void refreshWaBackendStatus();
    }, 2000);
    return () => clearInterval(timer);
  }, [activeTab, waBackendStatus?.status, waBackendStatus?.hasSavedCreds, waBackendStatus?.shopId, effectiveShopId, formData.whatsappBackendUrl]);

  const handleWaConnect = async (forceFreshQr: boolean = false) => {
    const targetShop = effectiveShopId;
    setWaActionBusy(true);
    setWaBackendError(null);
    try {
      const status = await connectWhatsAppBackend(
        targetShop,
        forceFreshQr,
        formData.whatsappBackendUrl
      );
      if (effectiveShopIdRef.current !== targetShop || status.shopId !== targetShop) return;
      setWaBackendStatus(status);
      if (status.lastError) setWaBackendError(status.lastError);
    } catch (err: any) {
      if (effectiveShopIdRef.current !== targetShop) return;
      setWaBackendError(err?.message || 'Failed to start WhatsApp QR session.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleWaDisconnect = async () => {
    const targetShop = effectiveShopId;
    setWaActionBusy(true);
    setWaBackendError(null);
    try {
      const status = await disconnectWhatsAppBackend(
        targetShop,
        formData.whatsappBackendUrl
      );
      if (effectiveShopIdRef.current !== targetShop || status.shopId !== targetShop) return;
      setWaBackendStatus(status);
    } catch (err: any) {
      if (effectiveShopIdRef.current !== targetShop) return;
      setWaBackendError(err?.message || 'Failed to disconnect WhatsApp session.');
    } finally {
      setWaActionBusy(false);
    }
  };

  const handleCopyElectronSnippet = async () => {
    try {
      await navigator.clipboard.writeText(ELECTRON_MAIN_PRELOAD_SNIPPET);
      setElectronSnippetCopied(true);
      setTimeout(() => setElectronSnippetCopied(false), 2500);
    } catch {
      setElectronSnippetCopied(false);
    }
  };

  const handleQuickPrinterSetup = async (preset: '3inch' | '2inch' | 'barcode' | 'a4') => {
    setPrinterSetupNotice(null);
    let latestList = detectedPrinters;
    if (silentBridgeInfo.hasSilentBridge) {
      const fresh = await getAvailableElectronPrinters();
      if (fresh.length > 0) {
        latestList = fresh;
        setDetectedPrinters(fresh);
      }
    }

    const autoReceipt = autoDetectReceiptPrinter(latestList);
    const autoBarcode = autoDetectBarcodePrinter(latestList);

    if (preset === '3inch' || preset === '2inch') {
      const targetFormat = preset === '2inch' ? 'thermal-58' : 'thermal-80';
      const boundName = autoReceipt?.name || formData.silentPrinterName || '';
      setFormData((prev) => ({
        ...prev,
        ctrlPPrintFormat: targetFormat,
        thermalFitMode: 'fit-paper',
        silentPrintEnabled: true,
        silentPrinterName: boundName || prev.silentPrinterName,
      }));
      setPreviewTab('thermal');
      setPrinterSetupNotice({
        type: 'success',
        message: boundName
          ? isBn
            ? `✓ ${preset === '2inch' ? '২ ইঞ্চি (58mm)' : '৩ ইঞ্চি (80mm)'} প্রিন্টার সেটআপ সম্পন্ন • "${boundName}" যুক্ত হয়েছে — এখন Save দিয়ে Test Print করুন।`
            : `✓ ${preset === '2inch' ? '2-Inch (58mm)' : '3-Inch (80mm)'} Quick Setup ready • Linked to "${boundName}". Click Save or Test Silent Print.`
          : isBn
          ? `✓ ${preset === '2inch' ? '২ ইঞ্চি (58mm)' : '৩ ইঞ্চি (80mm)'} প্রোফাইল সেট হয়েছে। নিচ থেকে আপনার থার্মাল প্রিন্টার বেছে Save করুন।`
          : `✓ ${preset === '2inch' ? '2-Inch (58mm)' : '3-Inch (80mm)'} profile applied. Select or verify your thermal printer below and Save.`,
      });
      return;
    }

    if (preset === 'barcode') {
      const boundBarcode = autoBarcode?.name || formData.barcodePrinterName || '';
      setFormData((prev) => ({
        ...prev,
        silentPrintEnabled: true,
        barcodePrinterName: boundBarcode || prev.barcodePrinterName,
      }));
      setPrinterSetupNotice({
        type: boundBarcode ? 'success' : 'error',
        message: boundBarcode
          ? isBn
            ? `✓ বারকোড লেবেল প্রিন্টার "${boundBarcode}" অটো-সিলেক্ট হয়েছে — Save করুন।`
            : `✓ Barcode label printer "${boundBarcode}" linked automatically — click Save.`
          : isBn
          ? 'Windows-এ Zebra / ZDesigner / TSC বারকোড প্রিন্টার পাওয়া যায়নি (USB/পাওয়ার চেক করুন)।'
          : 'No Zebra / ZDesigner / TSC barcode printer found on Windows yet (check USB & power).',
      });
      return;
    }

    setFormData((prev) => ({
      ...prev,
      ctrlPPrintFormat: 'a4',
    }));
    setPreviewTab('a4');
    setPrinterSetupNotice({
      type: 'success',
      message: isBn
        ? '✓ রেগুলার A4 প্রিন্টার মোড চালু হয়েছে — Save করুন।'
        : '✓ Regular A4 Printer mode selected — click Save Settings.',
    });
  };

  const handleRunSilentTestPrint = async () => {
    setTestPrintBusy(true);
    setPrinterSetupNotice(null);
    try {
      const res = await runSilentTestPrintReceipt(formData);
      if (res.printed) {
        setPrinterSetupNotice({
          type: 'success',
          message: isBn
            ? `✓ সাইলেন্ট টেস্ট প্রিন্ট সফল হয়েছে! প্রিন্টার: ${res.printerUsed || 'Auto-Detect'}${res.strategy ? ` (${res.strategy})` : ''}`
            : `✓ Silent Test Print sent cleanly to "${res.printerUsed || 'Auto-Detect'}"${res.strategy ? ` via ${res.strategy}` : ''}.`,
        });
      } else {
        setPrinterSetupNotice({
          type: 'error',
          message:
            res.error ||
            (isBn
              ? 'সাইলেন্ট টেস্ট প্রিন্ট করা যায়নি — প্রিন্টার অনলাইন ও সিলেক্ট করা আছে কি না দেখুন।'
              : 'Silent test print failed — check printer USB/power and Windows Preferences.'),
        });
      }
    } finally {
      setTestPrintBusy(false);
    }
  };

  const handleOpenWinPrinterPrefs = async (mode: 'preferences' | 'settings') => {
    const targetName =
      (formData.silentPrinterName || '').trim() ||
      autoDetectReceiptPrinter(detectedPrinters)?.name ||
      '';
    const res = await openWindowsPrinterPreferences(targetName, mode);
    if (!res.ok) {
      setPrinterSetupNotice({
        type: 'error',
        message:
          res.error ||
          (isBn
            ? 'শুধুমাত্র PC Desktop অ্যাপ (v1.0.2+) থেকে Windows Printer Preferences খোলা যায়।'
            : 'Open Quick BILL PC Desktop App (v1.0.2+) to launch Windows Printer Preferences.'),
      });
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const qrFileInputRef = useRef<HTMLInputElement>(null);

  const getApproxKb = (url?: string): number | null => {
    if (!url || !url.startsWith('data:')) return null;
    const commaIdx = url.indexOf(',');
    const b64 = commaIdx >= 0 ? url.slice(commaIdx + 1) : url;
    return Math.max(1, Math.round((b64.length * 3) / 4 / 1024));
  };

  // Ultra-low-storage optimization: Logo (<42 KB WebP/JPEG) & Payment QR (crisp 1-bit B&W PNG, ~5-32 KB)
  const processImageFile = async (file: File, target: 'logo' | 'qr' = 'logo') => {
    if (!canManageSettings) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage(
        isBn
          ? 'অনুগ্রহ করে একটি বৈধ ইমেজ ফাইল দিন (PNG, JPG, WEBP, SVG)।'
          : 'Please upload a valid image file (PNG, JPG, WEBP, SVG).'
      );
      return;
    }
    setErrorMessage(null);

    try {
      const optimized = await optimizeImageForStorage(file, target);
      setFormData((prev) =>
        target === 'qr'
          ? { ...prev, paymentQrUrl: optimized.dataUrl }
          : { ...prev, logoUrl: optimized.dataUrl }
      );
      const origKb = Math.max(1, Math.round((optimized.originalBytes || file.size) / 1024));
      const nextKb = Math.max(1, Math.round(optimized.compressedBytes / 1024));
      const savedPct =
        origKb > nextKb ? Math.round(((origKb - nextKb) / origKb) * 100) : 0;
      setImageOptNotice({
        target,
        message: isBn
          ? `✓ কম MB মোডে সেভ প্রস্তুত: ${origKb} KB → ${nextKb} KB${savedPct > 0 ? ` (${savedPct}% স্টোরেজ সাশ্রয়)` : ''}`
          : `✓ Low-Storage Optimized: ${origKb} KB → ${nextKb} KB${savedPct > 0 ? ` (${savedPct}% storage saved)` : ''}`,
      });
    } catch {
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        if (!result) return;
        setFormData((prev) =>
          target === 'qr' ? { ...prev, paymentQrUrl: result } : { ...prev, logoUrl: result }
        );
      };
      reader.readAsDataURL(file);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file, 'logo');
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processImageFile(file, 'logo');
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleQrFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file, 'qr');
    }
    e.target.value = '';
  };

  const handleQrDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsQrDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processImageFile(file, 'qr');
    }
  };

  const handleRemovePaymentQr = () => {
    setFormData((prev) => ({ ...prev, paymentQrUrl: '' }));
  };

  const handleResetToDefaultLogo = () => {
    setFormData((prev) => ({ ...prev, logoUrl: '/quick-bill-logo.png' }));
  };

  const handleInsertClause = (clause: string) => {
    setFormData((prev) => {
      const current = prev.warrantyPolicy?.trim() || '';
      const updated = current ? `${current}\n• ${clause}` : `• ${clause}`;
      return {
        ...prev,
        warrantyPolicy: updated,
        defaultTerms: updated,
      };
    });
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canManageSettings) {
      setErrorMessage(
        isBn
          ? 'আপনার রোলে সেটিংস পরিবর্তনের অনুমতি (canManageSettings) নেই।'
          : 'Your role does not have permission to modify Shop Settings.'
      );
      return;
    }
    if (!formData.shopName?.trim()) {
      setErrorMessage(isBn ? 'দোকানের নাম অবশ্যই লিখতে হবে।' : 'Shop Name cannot be empty.');
      return;
    }
    setErrorMessage(null);
    setSaveStatus('saving');

    const updated: ShopSettings = {
      ...formData,
      shopName: formData.shopName.trim(),
      country: resolveShopCountry(formData),
      phone: (formData.phone || '').trim(),
      address: (formData.address || '').trim(),
      crNumber: (formData.crNumber || '').trim(),
      tinNumber: (formData.tinNumber || '').trim(),
      email: (formData.email || '').trim(),
      currency: (formData.currency || 'BHD').trim() || 'BHD',
      language: activeLang,
      enableVat: formData.enableVat ?? false,
      defaultVatRate: typeof formData.defaultVatRate === 'number' ? formData.defaultVatRate : 10,
      vatAccountNumber: (formData.vatAccountNumber || '').trim(),
      vatQrFormat: formData.vatQrFormat || 'auto',
      publicVerifyBaseUrl: (formData.publicVerifyBaseUrl || '').trim(),
      warrantyPolicy: formData.warrantyPolicy ?? formData.defaultTerms ?? '',
      defaultTerms: formData.warrantyPolicy ?? formData.defaultTerms ?? '',
      logoSizePx: Math.max(24, Math.min(120, Number(formData.logoSizePx) || 48)),
      paymentQrUrl: (formData.paymentQrUrl || '').trim(),
      paymentQrSizePx: Math.max(36, Math.min(140, Number(formData.paymentQrSizePx) || 64)),
      paymentQrLabel: (formData.paymentQrLabel ?? 'Scan To Pay').trim() || 'Scan To Pay',
      a4InvoiceTheme: formData.a4InvoiceTheme || 'classic',
      silentPrintEnabled: formData.silentPrintEnabled ?? true,
      silentPrinterName: (formData.silentPrinterName || '').trim(),
      barcodePrinterName: (formData.barcodePrinterName || '').trim(),
      ctrlPPrintFormat: formData.ctrlPPrintFormat || 'thermal-80',
      ctrlPAutoPrintAndWhatsApp: formData.ctrlPAutoPrintAndWhatsApp ?? true,
      whatsappBackendUrl: (formData.whatsappBackendUrl || '').trim(),
      whatsappHeader: (formData.whatsappHeader || '').trim(),
      whatsappFooter: (formData.whatsappFooter || '').trim(),
      whatsappCoreTemplate: isSuperAdmin
        ? (formData.whatsappCoreTemplate || '').trim()
        : (settings.whatsappCoreTemplate || '').trim(),
      enableCardFee: formData.enableCardFee ?? false,
      cardFeePercent: formData.enableCardFee
        ? Math.max(0, Math.min(50, +(Number(formData.cardFeePercent) || 0).toFixed(4)))
        : Math.max(0, Math.min(50, +(Number(formData.cardFeePercent) || 0).toFixed(4))),
      thermalTextDarkness: Math.max(70, Math.min(220, Math.round(Number(formData.thermalTextDarkness) || 135))),
      thermalLogoDarkness: Math.max(50, Math.min(250, Math.round(Number(formData.thermalLogoDarkness) || 130))),
      thermalLogoMonochrome: formData.thermalLogoMonochrome !== false,
      thermalLogoInvert: formData.thermalLogoInvert === true,
      thermalQrDarkness: Math.max(70, Math.min(250, Math.round(Number(formData.thermalQrDarkness) || 165))),
      updatedAt: new Date().toISOString(),
    };

    try {
      if (onSetLanguage) onSetLanguage(activeLang);
      await onSaveSettings(updated);
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 3000);
    } catch (err) {
      console.error('Error saving shop settings:', err);
      setSaveStatus('idle');
      setErrorMessage(
        isBn
          ? 'সেটিংস সংরক্ষণ ব্যর্থ হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।'
          : 'Failed to save settings. Please try again.'
      );
    }
  };

  // Quick country & VAT rate helper
  const countryLabels = getShopCountryLabels(formData);
  const isBD = countryLabels.isBD;
  const activeCurrency = (formData.currency || countryLabels.defaultCurrency).trim().toUpperCase();
  const currencyDecimals = getCurrencyDecimals(activeCurrency);
  const vatRate = typeof formData.defaultVatRate === 'number' ? formData.defaultVatRate : countryLabels.defaultVatRate;
  const isVatInclusive = formData.vatPricingMode !== 'exclusive';
  const previewDarkness = computeThermalDarknessStyles(formData);

  const handleCountrySwitch = (nextCountry: ShopCountry) => {
    const nextIsBD = nextCountry === 'BD';
    setFormData((prev) => {
      const prevAddr = (prev.address || '').trim();
      const nextAddr =
        !prevAddr || prevAddr === 'Kingdom of Bahrain' || prevAddr === 'Dhaka, Bangladesh'
          ? nextIsBD
            ? 'Dhaka, Bangladesh'
            : 'Kingdom of Bahrain'
          : prev.address;
      return {
        ...prev,
        country: nextCountry,
        currency: nextIsBD ? 'BDT' : 'BHD',
        defaultVatRate: nextIsBD && prev.defaultVatRate === 10 ? 15 : !nextIsBD && prev.defaultVatRate === 15 ? 10 : prev.defaultVatRate,
        address: nextAddr,
      };
    });
  };

  // Sample calculation: 100 item in active currency
  const sampleBasePrice = isBD ? 1000 : 100;
  const sampleVatAmount = isVatInclusive
    ? (sampleBasePrice - sampleBasePrice / (1 + vatRate / 100))
    : (sampleBasePrice * vatRate) / 100;
  const sampleFinalTotal = isVatInclusive
    ? sampleBasePrice
    : sampleBasePrice + sampleVatAmount;

  // Category Tabs Configuration
  const categoryTabs: {
    id: SettingsCategoryTab;
    labelBn: string;
    labelEn: string;
    subBn: string;
    subEn: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }[] = [
    {
      id: 'vat',
      labelBn: isBD ? 'ভ্যাট ও কার্ড ফি' : 'ভ্যাট ও কার্ড ফি',
      labelEn: isBD ? 'VAT, BIN & Card Fees' : 'VAT & Card Fees',
      subBn: isBD ? '১৫% ভ্যাট, BIN ও কার্ড ফি % সেটিংস' : '১০% ভ্যাট, TRN ও কার্ড প্রসেসিং ফি %',
      subEn: isBD ? '15% VAT, BIN & card fee %' : '10% VAT, TRN & card fee %',
      icon: Percent,
      badge: formData.enableVat ? `${vatRate}%` : formData.enableCardFee ? `${Number(formData.cardFeePercent || 0)}% Card` : (isBn ? 'বন্ধ' : 'OFF'),
    },
    {
      id: 'shop',
      labelBn: 'দোকানের তথ্য ও লোগো',
      labelEn: 'Shop Details & Logo',
      subBn: isBD ? 'নাম, ট্রেড লাইসেন্স, কারেন্সি ও লোগো' : 'নাম, সিআর, ফোন, ঠিকানা ও লোগো',
      subEn: isBD ? 'Name, Trade License, currency, logo' : 'Name, CR No, phone, logo upload',
      icon: Store,
    },
    {
      id: 'print',
      labelBn: 'প্রিন্ট ও ইনভয়েস',
      labelEn: 'Print & Invoices',
      subBn: 'ইনভয়েস ক্রম, ফুটার ও ওয়ারেন্টি পলিসি',
      subEn: 'Serial numbers, footer note, warranty',
      icon: Printer,
    },
    {
      id: 'whatsapp',
      labelBn: 'হোয়াটসঅ্যাপ ও শেয়ারিং',
      labelEn: 'WhatsApp & Sharing',
      subBn: 'ফটো ডাউনলোড, ক্লিপবোর্ড ও মাধ্যম',
      subEn: 'Photo auto-save, clipboard, target',
      icon: MessageSquare,
    },
    {
      id: 'language',
      labelBn: 'সিস্টেমের ভাষা',
      labelEn: 'System Language',
      subBn: 'বাংলা অথবা ইংরেজি পরিবর্তন',
      subEn: 'Bangla or pure English selection',
      icon: Languages,
      badge: activeLang === 'bn' ? 'বাংলা' : 'EN',
    },
    {
      id: 'all',
      labelBn: 'সব সেটিংস',
      labelEn: 'All Settings',
      subBn: 'এক নজরে সকল অপশন',
      subEn: 'View all sections together',
      icon: SlidersHorizontal,
    },
  ];

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header */}
      <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-indigo-950 text-white rounded-2xl p-5 shadow-sm border border-blue-900/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-600/30">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black tracking-tight text-white">
                {isBn ? 'দোকানের সেটিংস ও ভ্যাট কনফিগারেশন' : 'Shop Settings & VAT Configuration'}
              </h1>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-bold px-2.5 py-0.5 rounded-full border border-emerald-400/30 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {isBD
                  ? isBn ? 'বাংলাদেশ NBR মূসক প্রস্তুত' : 'Bangladesh NBR Ready'
                  : isBn ? 'বাহরাইন NBR অনুমোদিত' : 'Bahrain NBR Ready'}
              </span>
            </div>
            <p className="text-xs text-blue-200 mt-0.5">
              {isBD
                ? isBn
                  ? 'বাংলাদেশ ট্রেড লাইসেন্স, ১৩-ডিজিট ভ্যাট BIN/মূসক, e-TIN, BDT কারেন্সি, প্রিন্ট ও ব্র্যান্ডিং সেটিংস।'
                  : 'Configure Bangladesh Trade License, 13-digit VAT BIN (Mushak), e-TIN, BDT currency, print & branding.'
                : isBn
                ? 'বাহরাইন অফিসিয়াল ১০% ভ্যাট, সিআর ও ১৫-ডিজিট TRN, ইনভয়েস প্রিন্ট, ওয়ারেন্টি ও ব্র্যান্ডিং সেটিংস।'
                : 'Configure official Kingdom of Bahrain 10% VAT, 15-digit TRN, print preferences, warranty, and shop branding.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {canManageSettings ? (
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saveStatus === 'saving'}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/25 cursor-pointer transition-all flex items-center justify-center gap-2"
            >
              {saveStatus === 'saving' ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>{isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...'}</span>
                </>
              ) : saveStatus === 'saved' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-100" />
                  <span>{isBn ? 'সফলভাবে সংরক্ষিত!' : 'Saved to Cloud & Local!'}</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{isBn ? 'সব সেটিংস সংরক্ষণ করুন' : 'Save All Changes'}</span>
                </>
              )}
            </button>
          ) : (
            <span className="px-4 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold">
              {isBn ? 'শুধুমাত্র দেখার অনুমতি (Read Only)' : 'Read Only — Admin Permission Required'}
            </span>
          )}
        </div>
      </div>

      {/* Save Success Banner */}
      {saveStatus === 'saved' && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              {isBn
                ? 'দোকানের তথ্য, ভ্যাট নিয়ম, লোগো ও প্রিন্ট সেটিংস সফলভাবে ক্লাউড ও ডিভাইসে সংরক্ষিত হয়েছে!'
                : 'Shop details, VAT rules, logo, and invoice print preferences saved to cloud and local storage!'}
            </span>
          </div>
          <span className="text-[11px] text-emerald-600 font-normal">
            {isBn ? 'সকল ডিভাইসে কার্যকর' : 'Active across all devices'}
          </span>
        </div>
      )}

      {/* Error Banner */}
      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* CATEGORY NAVIGATION TABS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-2 shadow-xs">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
          {categoryTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`p-3 rounded-xl text-left transition-all cursor-pointer flex flex-col justify-between relative ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 border border-slate-200/70'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1.5">
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  {tab.badge && (
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        isActive
                          ? 'bg-white/25 text-white'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </div>
                <div>
                  <div className="font-bold text-xs truncate">
                    {isBn ? tab.labelBn : tab.labelEn}
                  </div>
                  <div
                    className={`text-[10px] truncate mt-0.5 ${
                      isActive ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    {isBn ? tab.subBn : tab.subEn}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Form & Category Settings (7 cols) */}
        <fieldset disabled={!canManageSettings} className="lg:col-span-7 space-y-6 disabled:opacity-90 border-0 p-0 m-0 min-w-0">

          {/* ========================================================================= */}
          {/* CATEGORY 1: BAHRAIN OFFICIAL VAT & NBR SETTINGS                           */}
          {/* ========================================================================= */}
          {(activeTab === 'vat' || activeTab === 'all') && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              {/* Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 bg-gradient-to-r from-emerald-50/80 via-teal-50/40 to-slate-50 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <Percent className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold text-slate-900">
                        {isBD
                          ? isBn
                            ? 'বাংলাদেশ ভ্যাট ও মূসক (NBR) অফিসিয়াল ট্যাক্স সেটিংস'
                            : 'Bangladesh Official VAT & NBR (Mushak) Settings'
                          : isBn
                          ? 'বাহরাইন ভ্যাট ও NBR অফিসিয়াল ট্যাক্স সেটিংস'
                          : 'Kingdom of Bahrain Official VAT & NBR Settings'}
                      </h2>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border flex items-center gap-1 ${
                        isBD
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                          : 'bg-red-100 text-red-800 border-red-200'
                      }`}>
                        <span>{countryLabels.flag}</span>
                        <span>{isBD ? 'Mushak NBR' : 'NBR'}</span>
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {isBD
                        ? isBn
                          ? 'বাংলাদেশ ভ্যাট ও মূসক নিয়ম অনুযায়ী ১৫%/৭.৫%/৫% ভ্যাট ও ১৩-ডিজিট BIN/মূসক।'
                          : 'Configured for Bangladesh NBR VAT rates (15% / 7.5% / 5%) & 13-digit BIN.'
                        : isBn
                        ? 'বাহরাইন জাতীয় রাজস্ব সংস্থা (NBR) অনুযায়ী ১০% ভ্যাট, ১৫-ডিজিট TRN ও ট্যাক্স ইনভয়েস।'
                        : 'Configured for Kingdom of Bahrain National Bureau for Revenue (NBR) 10% VAT & 15-digit TRN.'}
                    </p>
                  </div>
                </div>

                <div>
                  {formData.enableVat ? (
                    <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold border border-emerald-300 flex items-center gap-1.5 shadow-2xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{vatRate}% {isBn ? 'ভ্যাট চালু' : 'VAT Active'}</span>
                    </span>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-bold border border-slate-300">
                      {isBn ? 'ভ্যাট বন্ধ (০%)' : 'VAT Disabled (0%)'}
                    </span>
                  )}
                </div>
              </div>

              <div className="p-5 space-y-5">
                {/* 1. Main VAT Master On/Off Switch */}
                <div
                  onClick={() => setFormData((prev) => ({ ...prev, enableVat: !prev.enableVat }))}
                  className={`p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                    formData.enableVat
                      ? 'border-emerald-300 bg-emerald-50/70 hover:bg-emerald-50'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100/70'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {isBn ? 'ভ্যাট ও ট্যাক্স হিসাব সক্রিয় রাখুন (Master VAT Toggle)' : 'Enable Official VAT Calculation (Master Toggle)'}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          formData.enableVat
                            ? 'bg-emerald-200 text-emerald-950 font-black'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {formData.enableVat ? (isBn ? 'চালু (ON)' : 'ON') : (isBn ? 'বন্ধ (OFF)' : 'OFF')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 max-w-md leading-relaxed">
                      {isBD
                        ? isBn
                          ? 'চালু রাখলে POS বিক্রয় এবং ক্রয় চালানে বাংলাদেশ ভ্যাট হিসাব কার্যকর হবে এবং ইনভয়েসে TAX INVOICE ও ১৩-ডিজিট BIN প্রদর্শিত হবে।'
                          : 'When enabled, Bangladesh VAT applies across POS sales & purchases, and invoices display TAX INVOICE and your 13-digit BIN.'
                        : isBn
                        ? 'চালু রাখলে POS বিক্রয় এবং ক্রয় চালানে বাহরাইন ভ্যাট হিসাব কার্যকর হবে এবং ইনভয়েসে TAX INVOICE ও ১৫-ডিজিট TRN প্রদর্শিত হবে।'
                        : 'When enabled, Bahrain VAT will be computed across POS sales and purchases, and invoices will display official TAX INVOICE title and 15-digit TRN.'}
                    </p>
                  </div>

                  {/* Switch indicator */}
                  <div
                    className={`w-12 h-6.5 rounded-full p-0.5 transition-colors duration-200 flex items-center shrink-0 ${
                      formData.enableVat ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-5.5 h-5.5 rounded-full bg-white shadow-md transform transition-transform duration-200 ${
                        formData.enableVat ? 'translate-x-5.5' : 'translate-x-0'
                      }`}
                    />
                  </div>
                </div>

                {/* 2. Official VAT Account Number / TRN (15 digits BH) or BIN / Mushak (13 digits BD) */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-emerald-700" />
                      <span>{isBn ? countryLabels.taxLabelBn : countryLabels.taxLabelEn}</span>
                    </label>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {isBD ? 'মূসক / BIN নিবন্ধন' : 'الرقم التعريفي لضريبة القيمة المضافة'}
                    </span>
                  </div>

                  <div className="relative">
                    <input
                      type="text"
                      maxLength={countryLabels.taxDigitsCount}
                      value={formData.vatAccountNumber || ''}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/[^0-9]/g, '');
                        setFormData({ ...formData, vatAccountNumber: clean });
                      }}
                      placeholder={countryLabels.taxPlaceholder}
                      className="w-full text-xs font-mono font-bold tracking-wider rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900 shadow-xs"
                    />
                    <div className="absolute right-3 top-2.5 flex items-center gap-1.5">
                      {formData.vatAccountNumber?.length === countryLabels.taxDigitsCount ? (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          {isBn
                            ? `${countryLabels.taxDigitsCount} ডিজিট সম্পূর্ণ`
                            : `${countryLabels.taxDigitsCount} Digits Valid`}
                        </span>
                      ) : (
                        <span className="text-[10px] font-bold text-slate-400">
                          {formData.vatAccountNumber?.length || 0}/{countryLabels.taxDigitsCount}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {isBD
                      ? isBn
                        ? 'বাংলাদেশ জাতীয় রাজস্ব বোর্ড (NBR) থেকে প্রাপ্ত ১৩-ডিজিটের BIN (Business Identification Number / মূসক নম্বর)। এটি প্রিন্ট ইনভয়েস ও থার্মাল রসিদে ট্রেড লাইসেন্সের পাশাপাশি প্রদর্শিত হবে।'
                        : 'The 13-digit Business Identification Number (BIN) issued by Bangladesh NBR for Mushak-6.3 VAT invoices.'
                      : isBn
                      ? 'বাহরাইন জাতীয় রাজস্ব সংস্থা (NBR) থেকে প্রাপ্ত অফিসিয়াল ১৫-ডিজিটের ভ্যাট অ্যাকাউন্ট নম্বর। এটি সকল প্রিন্ট ইনভয়েস এবং থার্মাল রসিদে সিআর নম্বরের পাশাপাশি প্রদর্শিত হবে।'
                      : 'The 15-digit Tax Registration Number (TRN) issued by the National Bureau for Revenue. Mandatory on all Bahrain tax invoices.'}
                  </p>
                </div>

                {/* 3. Country VAT Rate Selection */}
                {formData.enableVat && (
                  <div className="space-y-4 pt-1 animate-in fade-in duration-200">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <Calculator className="w-3.5 h-3.5 text-emerald-700" />
                          <span>{isBn ? 'ভ্যাট শতকরা হার (%)' : 'VAT Percentage Rate (%)'}</span>
                        </label>
                        <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                          {isBD
                            ? isBn
                              ? 'বাংলাদেশ প্রমিত হার: ১৫% (রিটেইল ট্রেড ৫% / সার্ভিস ৭.৫%)'
                              : 'Bangladesh Standard: 15% (Retail Trade 5% / Service 7.5%)'
                            : isBn
                            ? 'বাহরাইন প্রমিত হার: ১০% (১ জানুয়ারি ২০২২ থেকে)'
                            : 'Bahrain Standard: 10% (Effective Jan 1, 2022)'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="relative w-36">
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            max={100}
                            value={vatRate}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              setFormData({
                                ...formData,
                                defaultVatRate: isNaN(val) ? 0 : Math.max(0, Math.min(100, val)),
                              });
                            }}
                            className="w-full text-xs font-mono font-bold rounded-xl border border-slate-300 pl-3.5 pr-8 py-2.5 focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900 shadow-xs"
                            placeholder={String(countryLabels.defaultVatRate)}
                          />
                          <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400 font-mono">
                            %
                          </span>
                        </div>

                        {/* Presets */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(isBD
                            ? [
                                { label: isBn ? '১৫% (BD প্রমিত VAT)' : '15% (BD Standard VAT)', val: 15 },
                                { label: isBn ? '৭.৫% (সার্ভিস / হ্রাসকৃত)' : '7.5% (Reduced / Service)', val: 7.5 },
                                { label: isBn ? '৫% (ট্রেড / খুচরা বিক্রয়)' : '5% (Retail / Trading)', val: 5 },
                                { label: isBn ? '০% (অব্যাহতি / Zero)' : '0% (Exempt / Zero)', val: 0 },
                              ]
                            : [
                                { label: isBn ? '১০% (বাহরাইন প্রমিত NBR)' : '10% (Bahrain Standard NBR)', val: 10 },
                                { label: isBn ? '০% (শূন্য হার / Zero-rated)' : '0% (Zero-rated)', val: 0 },
                                { label: isBn ? '৫% (পূর্ববর্তী হার)' : '5% (Legacy)', val: 5 },
                                { label: isBn ? '১৫% (সৌদি আরবের হার)' : '15% (KSA Standard)', val: 15 },
                              ]
                          ).map((preset) => (
                            <button
                              key={preset.val}
                              type="button"
                              onClick={() => setFormData({ ...formData, defaultVatRate: preset.val })}
                              className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                                vatRate === preset.val
                                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-500 mt-2 leading-relaxed">
                        {isBD
                          ? isBn
                            ? 'বাংলাদেশে সাধারণ প্রমিত ভ্যাট হার ১৫% (খুচরা ট্রেডিংয়ে ৫% বা সার্ভিসে ৭.৫% নির্ধারিত হতে পারে)।'
                            : 'Standard VAT rate in Bangladesh is 15%, with 5% for commercial trading/retail and 7.5% for selected services.'
                          : isBn
                          ? 'বাহরাইনে ২০২২ সালের ১ জানুয়ারি থেকে স্ট্যান্ডার্ড ভ্যাট হার ১০%। চিকিৎসা বা আন্তর্জাতিক ট্রান্সপোর্টের মতো পণ্যে ০% প্রযোজ্য।'
                          : 'Standard VAT rate in the Kingdom of Bahrain is 10% since Jan 1, 2022. 0% is reserved for zero-rated goods.'}
                      </p>
                    </div>

                    {/* 4. Retail Pricing Policy: Inclusive vs Exclusive */}
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-800">
                        {isBn ? 'খুচরা বিক্রয় মূল্য নির্ধারণ পদ্ধতি (Retail Pricing Mode):' : 'Retail Pricing Mode (Tax Compliance):'}
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, vatPricingMode: 'inclusive' })}
                          className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all ${
                            isVatInclusive
                              ? 'border-emerald-600 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-500/20'
                              : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          <div className="font-bold text-xs flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <BadgePercent className="w-4 h-4 text-emerald-700" />
                              {isBn ? 'মূল্যের সাথে ভ্যাট অন্তর্ভুক্ত (VAT-Inclusive)' : 'VAT-Inclusive Prices (Recommended)'}
                            </span>
                            {isVatInclusive && <CheckCircle2 className="w-4 h-4 text-emerald-700" />}
                          </div>
                          <p className="text-[11px] text-slate-600 mt-1.5 leading-relaxed">
                            {isBn
                              ? `✓ রিটেল শপের জন্য প্রমিত: প্রদর্শিত বিক্রয় মূল্যের ভেতরেই ${vatRate}% ভ্যাট অন্তর্ভুক্ত থাকে।`
                              : `✓ Consumer retail standard: Displayed prices already include ${vatRate}% VAT.`}
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, vatPricingMode: 'exclusive' })}
                          className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all ${
                            !isVatInclusive
                              ? 'border-emerald-600 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-500/20'
                              : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          <div className="font-bold text-xs flex items-center justify-between">
                            <span className="flex items-center gap-1.5">
                              <Layers className="w-4 h-4 text-emerald-700" />
                              {isBn ? 'মূল্যের বাইরে আলাদা ভ্যাট (VAT-Exclusive)' : 'VAT-Exclusive (Add at Checkout)'}
                            </span>
                            {!isVatInclusive && <CheckCircle2 className="w-4 h-4 text-emerald-700" />}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                            {isBn
                              ? 'পাইকারি বা B2B সাপ্লাইয়ের জন্য: মূল দামের ওপর চেকআউটের সময় নির্ধারিত হারে আলাদা ভ্যাট যুক্ত হবে।'
                              : `B2B/Wholesale mode: ${vatRate}% VAT added as an additional line item on top of base amount.`}
                          </p>
                        </button>
                      </div>
                    </div>

                    {/* 5. Live VAT Calculator Simulator Preview */}
                    <div className="p-4 rounded-xl bg-slate-900 text-white shadow-sm space-y-2.5">
                      <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-2">
                        <div className="font-bold flex items-center gap-1.5 text-emerald-400">
                          <Calculator className="w-3.5 h-3.5" />
                          <span>
                            {isBn
                              ? `লাইভ ভ্যাট ক্যালকুলেটর (${sampleBasePrice.toFixed(currencyDecimals)} ${activeCurrency} পণ্যে):`
                              : `Live VAT Simulation (${sampleBasePrice.toFixed(currencyDecimals)} ${activeCurrency} Item):`}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 uppercase font-mono">
                          {isVatInclusive ? (isBn ? 'অন্তর্ভুক্ত পদ্ধতি' : 'Inclusive Mode') : (isBn ? 'আলাদা ভ্যাট' : 'Exclusive Mode')}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 font-mono text-center">
                        <div className="bg-slate-800/80 p-2 rounded-lg">
                          <span className="text-[10px] text-slate-400 block">{isBn ? 'মূল দাম' : 'Base Price'}</span>
                          <span className="text-xs font-bold text-white">
                            {(isVatInclusive ? sampleBasePrice - sampleVatAmount : sampleBasePrice).toFixed(currencyDecimals)} {activeCurrency}
                          </span>
                        </div>
                        <div className="bg-slate-800/80 p-2 rounded-lg border border-emerald-500/30">
                          <span className="text-[10px] text-emerald-400 block">{isBn ? `ভ্যাট (${vatRate}%)` : `VAT (${vatRate}%)`}</span>
                          <span className="text-xs font-bold text-emerald-300">
                            +{sampleVatAmount.toFixed(currencyDecimals)} {activeCurrency}
                          </span>
                        </div>
                        <div className="bg-emerald-950 p-2 rounded-lg border border-emerald-600/50">
                          <span className="text-[10px] text-emerald-300 block">{isBn ? 'সর্বমোট প্রদেয়' : 'Final Total'}</span>
                          <span className="text-xs font-black text-emerald-200">
                            {sampleFinalTotal.toFixed(currencyDecimals)} {activeCurrency}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 6. Compliance Checklist */}
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1.5">
                      <div className="font-bold flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-700" />
                        <span>
                          {isBD
                            ? isBn ? 'বাংলাদেশ মূসক (NBR) ট্যাক্স ইনভয়েস নীতিমালা:' : 'Bangladesh NBR VAT Invoice Compliance Checklist:'
                            : isBn ? 'বাহরাইন NBR ট্যাক্স ইনভয়েস নীতিমালার পূর্ণ অনুসৃতি:' : 'Bahrain NBR Tax Invoice Compliance Checklist:'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-emerald-800">
                        {isBD ? (
                          <>
                            <div>✓ {isBn ? '১৩-ডিজিট ভ্যাট BIN / মূসক নম্বর প্রদর্শিত' : '13-Digit VAT BIN / Mushak Reg. No. displayed'}</div>
                            <div>✓ {isBn ? 'ট্রেড লাইসেন্স নম্বর ইনভয়েস হেডারে' : 'Trade License No. on invoice header'}</div>
                            <div>✓ {isBn ? 'TAX INVOICE ও কাস্টমার কপি ফরম্যাট' : 'Official TAX INVOICE & Mushak-style breakdown'}</div>
                            <div>✓ {isBn ? `${activeCurrency} ২ দশমিক ঘর (0.00) নিখুঁত হিসাব` : `Precise 2-decimal currency (0.00 ${activeCurrency})`}</div>
                          </>
                        ) : (
                          <>
                            <div>✓ {isBn ? '১৫ ডিজিট ভ্যাট TRN নম্বর প্রদর্শিত' : '15-Digit VAT Account Number displayed'}</div>
                            <div>✓ {isBn ? 'সিআর (CR) নম্বর ইনভয়েস হেডারে' : 'Commercial Registration (CR) on header'}</div>
                            <div>✓ {isBn ? 'ট্যাক্স ইনভয়েস / فاتورة ضريبية টাইটেল' : 'Official TAX INVOICE title in Arabic & EN'}</div>
                            <div>✓ {isBn ? `${activeCurrency} ৩ দশমিক ঘর (0.000) নিখুঁত হিসাব` : `Precise ${currencyDecimals}-decimal currency (${activeCurrency})`}</div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* 7. Supplier Input VAT Deduction Policy Note */}
                    <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 space-y-1.5">
                      <div className="font-bold flex items-center gap-1.5 text-blue-950">
                        <Scale className="w-4 h-4 text-blue-700" />
                        <span>{isBn ? 'সাপ্লায়ার ভ্যাট কর্তন (Input Tax Credit) নিয়ম:' : 'Supplier Input Tax Deduction Policy:'}</span>
                      </div>
                      <p className="text-[11px] text-blue-800 leading-relaxed">
                        {isBD
                          ? isBn
                            ? 'পণ্য ক্রয়ের সময় সাপ্লায়ারকে প্রদত্ত ইনপুট ভ্যাট (মূসক-৬.৩ অনুযায়ী) বিক্রয়ের আউটপুট ভ্যাট থেকে সমন্বয়/বাদ দেওয়া হয়। বিস্তারিত দেখতে "ভ্যাট ও অডিট রিপোর্ট" পেইজ ব্যবহার করুন।'
                            : 'Input VAT paid to registered suppliers is subtracted from Output VAT collected from sales. View details in the VAT & Audit Report page.'
                          : isBn
                          ? 'সাপ্লায়ার বা খরচের বিলে প্রদত্ত ভ্যাট (Input VAT) গ্রাহক থেকে আদায়কৃত ভ্যাট (Output VAT) থেকে বিয়োগ (মাইনাস) হবে। NBR-কে শুধু নেট পার্থক্য দিতে হয়। বিস্তারিত দেখতে "ভ্যাট ও NBR অডিট" পেইজ ব্যবহার করুন।'
                          : 'Input VAT paid on registered supplier purchases and VAT-able business expenses is subtracted from customer Output VAT collected. Only the net difference is payable to NBR.'}
                      </p>
                    </div>

                    {/* 8. VAT QR Scan Mode (Super Admin sets global Netlify link once for all shops) */}
                    <div className="pt-3 border-t border-emerald-200/70">
                      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-bold text-slate-900">
                            {isBn ? 'ভ্যাট QR স্ক্যান মোড (A4 ও রিসিট)' : 'VAT QR Scan Mode (A4 & Receipts)'}
                          </label>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                            {(formData.vatQrFormat || 'auto') === 'text'
                              ? 'Plain Text (Offline)'
                              : (globalPublicVerifyUrl || '').trim() ||
                                  (typeof window !== 'undefined' &&
                                    !/\.run\.app$|localhost|127\.0\.0\.1/i.test(window.location.hostname))
                                ? 'Netlify Web Link + Shop Logo ✓'
                                : 'Auto: Plain Text (Local)'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, vatQrFormat: 'auto' })}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              (formData.vatQrFormat || 'auto') !== 'text'
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="text-xs font-bold">Smart Auto (Netlify Web Link / Offline Text)</div>
                            <div
                              className={`text-[10.5px] mt-0.5 ${
                                (formData.vatQrFormat || 'auto') !== 'text' ? 'text-emerald-100' : 'text-slate-500'
                              }`}
                            >
                              Uses the global Netlify verification link so scanning displays this shop&apos;s Name, Logo, Invoice &amp; VAT details (customer details hidden).
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, vatQrFormat: 'text' })}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              formData.vatQrFormat === 'text'
                                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <div className="text-xs font-bold">Always Offline Plain Text QR</div>
                            <div
                              className={`text-[10.5px] mt-0.5 ${
                                formData.vatQrFormat === 'text' ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              Embeds Shop, Invoice Ref, Items, VAT &amp; Totals directly inside QR text (customer hidden).
                            </div>
                          </button>
                        </div>

                        {(formData.vatQrFormat || 'auto') !== 'text' && (
                          <div className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-slate-700">
                              {isBn ? 'গ্লোবাল ভেরিফিকেশন লিংক (Super Admin নির্ধারিত):' : 'Global Verification Link (Managed by Super Admin):'}
                            </span>
                            {(globalPublicVerifyUrl || '').trim() ? (
                              <span className="font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                {globalPublicVerifyUrl}
                              </span>
                            ) : (
                              <span className="font-semibold text-amber-700">
                                {isBn ? 'সুপার অ্যাডমিন প্যানেল থেকে সেট করা হয়নি' : 'Set once in Super Admin Panel (falls back to live domain)'}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                  </div>
                )}

                {/* 9. Card Processing Fees (%) Configuration */}
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <div
                    onClick={() =>
                      setFormData((prev) => ({ ...prev, enableCardFee: !prev.enableCardFee }))
                    }
                    className={`p-4 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                      formData.enableCardFee
                        ? 'bg-blue-50/70 border-blue-300 shadow-2xs'
                        : 'bg-slate-50 border-slate-200 hover:bg-slate-100/70'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          formData.enableCardFee
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-200 text-slate-500'
                        }`}
                      >
                        <CreditCard className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-slate-900">
                          {isBn
                            ? 'কার্ড পেমেন্ট প্রসেসিং ফি (Card Fees %)'
                            : 'Card Payment Processing Fee (Card Fees %)'}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          {isBn
                            ? 'চালু করলে Card-এ বিক্রয়ের সময় টোটাল ইনভয়েস সেলস ও ব্যাংক জমা থেকে নির্ধারিত % কার্ড ফি বাদ যাবে — তবে মেইন ক্রয় খরচ (Cost) ও লাভ (Profit) অপরিবর্তিত থাকবে।'
                            : 'When enabled, automatically deducts the configured % card fee from Total Sales & Bank Deposit on Card sales — leaving Main Cost & Profit completely unchanged.'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFormData((prev) => ({ ...prev, enableCardFee: !prev.enableCardFee }));
                      }}
                      className={`w-12 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        formData.enableCardFee ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <div
                        className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          formData.enableCardFee ? 'translate-x-6' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {formData.enableCardFee && (
                    <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/30 space-y-3 animate-in fade-in duration-150">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">
                            {isBn
                              ? 'কার্ড ফি শতকরা হার (Card Fee %)'
                              : 'Custom Card Fee Percentage (%)'}
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max="50"
                              value={formData.cardFeePercent ?? ''}
                              onChange={(e) =>
                                setFormData((prev) => ({
                                  ...prev,
                                  cardFeePercent: e.target.value === '' ? 0 : Math.max(0, Math.min(50, Number(e.target.value))),
                                }))
                              }
                              placeholder="2.35"
                              className="w-full text-xs font-mono font-bold rounded-xl border border-blue-300 px-3 py-2 pr-8 bg-white text-slate-900 focus:ring-2 focus:ring-blue-500"
                            />
                            <span className="absolute right-3 top-2 text-xs font-bold text-slate-400">
                              %
                            </span>
                          </div>
                        </div>

                        <div>
                          <div className="text-[10.5px] font-bold text-slate-500 mb-1">
                            {isBn ? 'দ্রুত পছন্দ (Presets):' : 'Quick Presets:'}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {[1.5, 2, 2.35, 2.5, 3].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() =>
                                  setFormData((prev) => ({ ...prev, cardFeePercent: preset }))
                                }
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border cursor-pointer transition-all ${
                                  Number(formData.cardFeePercent) === preset
                                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50'
                                }`}
                              >
                                {preset}%
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {(() => {
                        const pct = Math.max(0, Number(formData.cardFeePercent) || 0);
                        const sampleBill = isBD ? 1000 : 100;
                        const sampleCost = isBD ? 800 : 80;
                        const sampleProfit = sampleBill - sampleCost;
                        const sampleFee = +((sampleBill * pct) / 100).toFixed(3);
                        const sampleNetSale = +(sampleBill - sampleFee).toFixed(3);
                        const dec = getCurrencyDecimals(formData.currency || (isBD ? 'BDT' : 'BHD'));
                        return (
                          <div className="p-3 rounded-xl bg-white border border-blue-200/80 text-[11px] space-y-1.5">
                            <div className="font-bold text-blue-900 flex items-center justify-between">
                              <span>
                                {isBn
                                  ? `উদাহরণ (${sampleBill.toFixed(dec)} ${formData.currency || 'BHD'} কার্ড বিক্রয়ে):`
                                  : `Live Preview (on a ${sampleBill.toFixed(dec)} ${formData.currency || 'BHD'} Card Sale):`}
                              </span>
                              <span className="font-mono text-rose-600">
                                {isBn ? `কার্ড ফি (${pct}%):` : `Card Fee (${pct}%):`} -{sampleFee.toFixed(dec)}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-center font-mono">
                              <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                                <div className="text-[9.5px] text-slate-500 font-sans">
                                  {isBn ? 'কাস্টমার বিল' : 'Customer Bill'}
                                </div>
                                <div className="font-bold text-slate-900">{sampleBill.toFixed(dec)}</div>
                              </div>
                              <div className="p-1.5 rounded-lg bg-blue-50 border border-blue-200">
                                <div className="text-[9.5px] text-blue-700 font-sans">
                                  {isBn ? 'নেট সেলস / ব্যাংক জমা' : 'Net Sale / Bank'}
                                </div>
                                <div className="font-bold text-blue-800">{sampleNetSale.toFixed(dec)}</div>
                              </div>
                              <div className="p-1.5 rounded-lg bg-amber-50 border border-amber-200">
                                <div className="text-[9.5px] text-amber-700 font-sans">
                                  {isBn ? 'মেইন কস্ট (অপরিবর্তিত)' : 'Main Cost (Same)'}
                                </div>
                                <div className="font-bold text-amber-800">{sampleCost.toFixed(dec)}</div>
                              </div>
                              <div className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200">
                                <div className="text-[9.5px] text-emerald-700 font-sans">
                                  {isBn ? 'লাভ (অপরিবর্তিত)' : 'Profit (Same)'}
                                </div>
                                <div className="font-bold text-emerald-800">+{sampleProfit.toFixed(dec)}</div>
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Quick Save Card Button */}
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    disabled={saveStatus === 'saving'}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ভ্যাট ও কার্ড ফি সেটিংস সংরক্ষণ করুন' : 'Save VAT & Card Fee Settings'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* CATEGORY 2: SHOP DETAILS & LOGO                                           */}
          {/* ========================================================================= */}
          {(activeTab === 'shop' || activeTab === 'all') && (
            <div className="space-y-6">
              {/* Shop Info Card */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-800 flex items-center justify-center">
                      <Store className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {isBn ? 'দোকানের যোগাযোগ ও নিবন্ধন তথ্য' : 'Shop Contact & Registration Info'}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {isBn ? 'ব্যবসার নাম, সিআর রেজিস্ট্রেশন নম্বর, ঠিকানা ও ফোন।' : 'Business name, CR registration, address, and phone details.'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {/* Shop Country & Currency Quick Bar */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          {isBn ? 'দোকানের দেশ (Country)' : 'Shop Country & Legal Format'}
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleCountrySwitch('BH')}
                            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                              !isBD
                                ? 'bg-red-50 border-red-500 text-red-900 ring-2 ring-red-500/20'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            <span>🇧🇭</span>
                            <span>{isBn ? 'বাহরাইন' : 'Bahrain'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCountrySwitch('BD')}
                            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                              isBD
                                ? 'bg-emerald-50 border-emerald-600 text-emerald-900 ring-2 ring-emerald-500/20'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                            }`}
                          >
                            <span>🇧🇩</span>
                            <span>{isBn ? 'বাংলাদেশ' : 'Bangladesh'}</span>
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          {isBn ? 'কারেন্সি (চাইলে পরিবর্তনযোগ্য)' : 'Shop Currency (Editable Anytime)'}
                        </label>
                        <select
                          value={formData.currency || countryLabels.defaultCurrency}
                          onChange={(e) => setFormData({ ...formData, currency: e.target.value })}
                          className="w-full text-xs rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-bold text-slate-900 bg-white shadow-xs"
                        >
                          <option value="BHD">BHD (Bahraini Dinar)</option>
                          <option value="BDT">BDT (Bangladeshi Taka)</option>
                          <option value="SAR">SAR (Saudi Riyal)</option>
                          <option value="AED">AED (UAE Dirham)</option>
                          <option value="QAR">QAR (Qatari Riyal)</option>
                          <option value="OMR">OMR (Omani Rial)</option>
                          <option value="KWD">KWD (Kuwaiti Dinar)</option>
                          <option value="USD">USD (US Dollar)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        {isBn ? 'দোকানের অফিসিয়াল নাম' : 'Shop Legal Name'}
                      </label>
                      <input
                        type="text"
                        value={formData.shopName}
                        onChange={(e) => setFormData({ ...formData, shopName: e.target.value })}
                        className="w-full text-xs rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-semibold text-slate-900 shadow-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        {isBn ? countryLabels.regLabelBn : countryLabels.regLabelEn}
                      </label>
                      <input
                        type="text"
                        value={formData.crNumber || ''}
                        onChange={(e) => setFormData({ ...formData, crNumber: e.target.value })}
                        placeholder={countryLabels.regPlaceholder}
                        className="w-full text-xs rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-mono font-semibold text-slate-900 shadow-xs"
                      />
                    </div>

                    {isBD && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          {isBn ? countryLabels.tinLabelBn : countryLabels.tinLabelEn}
                        </label>
                        <input
                          type="text"
                          value={formData.tinNumber || ''}
                          onChange={(e) => setFormData({ ...formData, tinNumber: e.target.value })}
                          placeholder={countryLabels.tinPlaceholder}
                          className="w-full text-xs rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-mono font-semibold text-slate-900 shadow-xs"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        {isBn ? 'ফোন বা হেল্পলাইন নম্বর' : 'Phone / Helpline (WhatsApp)'}
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                          placeholder={countryLabels.phonePlaceholder}
                          className="w-full text-xs rounded-xl border border-slate-300 pl-9 pr-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-mono text-slate-900 shadow-xs"
                        />
                        <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        {isBn ? 'সাপোর্ট ইমেইল' : 'Support Email'}
                      </label>
                      <div className="relative">
                        <input
                          type="email"
                          value={formData.email}
                          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                          className="w-full text-xs rounded-xl border border-slate-300 pl-9 pr-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 shadow-xs"
                        />
                        <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {isBn ? 'দোকানের পূর্ণ ঠিকানা' : 'Shop Full Physical Address'}
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={formData.address}
                        onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                        placeholder={countryLabels.defaultAddress}
                        className="w-full text-xs rounded-xl border border-slate-300 pl-9 pr-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 shadow-xs"
                      />
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Dynamic Shop Logo Upload Card */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                      <ImageIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        {isBn ? 'দোকানের লোগো ও হেডার ছবি' : 'Shop Logo & Visual Identity'}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {isBn
                          ? 'ডিভাইস থেকে যেকোনো ছবি আপলোড করুন। সমস্ত ইনভয়েস ও রসিদে প্রদর্শিত হবে।'
                          : 'Upload shop logo dynamically. Saved and synced across all invoices and receipts.'}
                      </p>
                    </div>
                  </div>

                  {formData.logoUrl && formData.logoUrl !== '/quick-bill-logo.png' && (
                    <button
                      type="button"
                      onClick={handleResetToDefaultLogo}
                      className="text-xs text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer bg-slate-200/70 hover:bg-slate-200 px-2.5 py-1 rounded-lg transition-colors font-medium"
                      title="Reset to default logo"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {isBn ? 'ডিফল্ট লোগো ফিরিয়ে আনুন' : 'Reset to Default'}
                    </button>
                  )}
                </div>

                <div className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    {/* Logo Preview */}
                    <div className="flex flex-col items-center gap-2 shrink-0">
                      <div className="relative group">
                        <img
                          src={formData.logoUrl || '/quick-bill-logo.png'}
                          alt="Shop Logo Preview"
                          className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover border-2 border-amber-400/80 shadow-md bg-white p-0.5"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-black/40 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                          <span className="text-[10px] text-white font-bold px-2 py-1 bg-black/60 rounded">
                            Active Logo
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                        Current Logo
                      </span>
                      {getApproxKb(formData.logoUrl) !== null && (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                          ~{getApproxKb(formData.logoUrl)} KB • Low MB
                        </span>
                      )}
                    </div>

                    {/* Drag and Drop Zone */}
                    <div
                      onDrop={handleDrop}
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onClick={() => fileInputRef.current?.click()}
                      className={`flex-1 w-full border-2 border-dashed rounded-2xl p-5 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                        isDragging
                          ? 'border-blue-500 bg-blue-50/80 scale-[0.99]'
                          : 'border-slate-300 hover:border-blue-400 bg-slate-50/50 hover:bg-blue-50/30'
                      }`}
                    >
                      <input
                        type="file"
                        ref={fileInputRef}
                        onChange={handleFileChange}
                        accept="image/png, image/jpeg, image/webp, image/svg+xml"
                        className="hidden"
                      />
                      <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center mb-2 shadow-xs">
                        <Upload className="w-5 h-5" />
                      </div>
                      <p className="text-xs font-bold text-slate-800">
                        {isBn ? 'নতুন লোগো আপলোড করতে ক্লিক করুন বা টেনে আনুন' : 'Click to browse or drag & drop shop logo'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        JPG, PNG, WEBP, or SVG
                      </p>
                      <span className="mt-2 text-[10px] bg-white border border-slate-200 text-blue-700 font-semibold px-2 py-0.5 rounded-full shadow-xs">
                        {isBn ? 'অটো কম-MB অপ্টিমাইজ হয়ে সেভ হবে (~15-35 KB)' : 'Auto-compressed for ultra-low Firebase storage (~15-35 KB)'}
                      </span>
                    </div>
                  </div>
                  {imageOptNotice?.target === 'logo' && (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{imageOptNotice.message}</span>
                    </div>
                  )}

                  {/* Shop Logo Custom Size Control */}
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-bold text-slate-900">
                          {isBn ? 'দোকানের লোগোর সাইজ (ছোট / বড় করুন)' : 'Shop Logo Size (Resize Small / Large)'}
                        </span>
                        <p className="text-[11px] text-slate-500">
                          {isBn
                            ? 'স্লিপ ও ইনভয়েসে আপনার লোগো কত বড় দেখাবে তা ঠিক করুন।'
                            : 'Adjust how large your shop logo prints on Thermal & A4 invoices.'}
                        </p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-900 text-white font-mono text-xs font-black">
                        {formData.logoSizePx ?? 48} px
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            logoSizePx: Math.max(24, (prev.logoSizePx ?? 48) - 4),
                          }))
                        }
                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                        title="Smaller Logo"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="range"
                        min={24}
                        max={120}
                        step={2}
                        value={formData.logoSizePx ?? 48}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            logoSizePx: Number(e.target.value),
                          }))
                        }
                        className="flex-1 accent-blue-700 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            logoSizePx: Math.min(120, (prev.logoSizePx ?? 48) + 4),
                          }))
                        }
                        className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                        title="Larger Logo"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { label: isBn ? 'ছোট (34px)' : 'Small (34px)', val: 34 },
                        { label: isBn ? 'মাঝারি (48px)' : 'Medium (48px)', val: 48 },
                        { label: isBn ? 'বড় (68px)' : 'Large (68px)', val: 68 },
                        { label: isBn ? 'এক্সট্রা বড় (90px)' : 'XL (90px)', val: 90 },
                      ].map((preset) => (
                        <button
                          key={preset.val}
                          type="button"
                          onClick={() => setFormData((prev) => ({ ...prev, logoSizePx: preset.val }))}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-all ${
                            (formData.logoSizePx ?? 48) === preset.val
                              ? 'bg-blue-700 text-white border-blue-700 shadow-xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Optional Payment QR Code Upload & Custom Size Control */}
                  <div className="p-4 rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center">
                          <QrCode className="w-4 h-4" />
                        </div>
                        <div>
                          <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                            {isBn
                              ? 'পেমেন্ট QR কোড যোগ করুন (BenefitPay / Bank QR)'
                              : 'Receipt Payment QR Code (Optional — Shown Beside Logo)'}
                          </h3>
                          <p className="text-[11px] text-slate-600">
                            {isBn
                              ? 'QR যোগ করলে রসিদের উপরে QR (নিচে "Scan To Pay") ও লোগো পাশাপাশি দেখাবে; QR না থাকলে লোগো ঠিক মাঝখানে থাকবে।'
                              : 'If added, QR ("Scan To Pay" below it) & Shop Logo sit side-by-side centered; if removed, Logo centers alone.'}
                          </p>
                        </div>
                      </div>

                      {formData.paymentQrUrl && (
                        <button
                          type="button"
                          onClick={handleRemovePaymentQr}
                          className="text-xs text-rose-700 hover:text-rose-900 flex items-center gap-1 cursor-pointer bg-rose-100 hover:bg-rose-200 px-2.5 py-1 rounded-lg transition-colors font-bold"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {isBn ? 'QR সরান (লোগো মাঝখানে)' : 'Remove QR'}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-4">
                      {/* QR Preview */}
                      <div className="flex flex-col items-center justify-center p-2.5 bg-white rounded-xl border border-slate-300 shadow-xs shrink-0 min-w-[108px] min-h-[108px]">
                        {formData.paymentQrUrl ? (
                          <>
                            <img
                              src={formData.paymentQrUrl}
                              alt="Payment QR Preview"
                              className="w-20 h-20 object-contain"
                              style={{ imageRendering: 'pixelated' }}
                            />
                            <span className="text-[10px] font-black text-slate-900 mt-1 text-center">
                              {formData.paymentQrLabel?.trim() || 'Scan To Pay'}
                            </span>
                            {getApproxKb(formData.paymentQrUrl) !== null && (
                              <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 mt-1 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                                ~{getApproxKb(formData.paymentQrUrl)} KB
                              </span>
                            )}
                          </>
                        ) : (
                          <div className="text-center px-2 py-3 text-slate-400">
                            <QrCode className="w-8 h-8 mx-auto mb-1 opacity-40" />
                            <span className="text-[10px] font-bold block">
                              {isBn ? 'QR যোগ করা হয়নি' : 'No QR Added'}
                            </span>
                            <span className="text-[9px] block">
                              {isBn ? 'লোগো মাঝখানে' : 'Logo Centered'}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* QR Upload Drop Zone */}
                      <div
                        onDrop={handleQrDrop}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsQrDragging(true);
                        }}
                        onDragLeave={() => setIsQrDragging(false)}
                        onClick={() => qrFileInputRef.current?.click()}
                        className={`flex-1 w-full border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
                          isQrDragging
                            ? 'border-indigo-500 bg-indigo-100/70'
                            : 'border-indigo-300 hover:border-indigo-500 bg-white/80 hover:bg-indigo-50/40'
                        }`}
                      >
                        <input
                          type="file"
                          ref={qrFileInputRef}
                          onChange={handleQrFileChange}
                          accept="image/png, image/jpeg, image/webp, image/svg+xml"
                          className="hidden"
                        />
                        <Upload className="w-5 h-5 text-indigo-700 mb-1.5" />
                        <p className="text-xs font-bold text-slate-800">
                          {isBn
                            ? 'BenefitPay / পেমেন্ট QR ছবি আপলোড করুন'
                            : 'Click or drop Payment QR image here'}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          PNG, JPG, WEBP • {isBn ? 'অটো ক্রিস্প B&W লো-MB QR (~5-28 KB)' : 'Auto crisp B&W low-MB QR (~5-28 KB)'}
                        </p>
                      </div>
                    </div>
                    {imageOptNotice?.target === 'qr' && (
                      <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{imageOptNotice.message}</span>
                      </div>
                    )}

                    {/* QR Caption & Size Controls */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1.5">
                        <label className="block text-[11px] font-bold text-slate-700">
                          {isBn ? 'QR কোডের নিচের লেখা' : 'Caption Under QR Code'}
                        </label>
                        <input
                          type="text"
                          value={formData.paymentQrLabel ?? 'Scan To Pay'}
                          onChange={(e) =>
                            setFormData((prev) => ({ ...prev, paymentQrLabel: e.target.value }))
                          }
                          placeholder="Scan To Pay"
                          className="w-full text-xs font-bold rounded-lg border border-slate-300 px-3 py-2 text-slate-900 focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] font-bold text-slate-700">
                            {isBn ? 'QR কোডের সাইজ (ছোট / বড়)' : 'Payment QR Size'}
                          </label>
                          <span className="px-2 py-0.5 rounded bg-indigo-900 text-white font-mono text-[11px] font-black">
                            {formData.paymentQrSizePx ?? 64} px
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                paymentQrSizePx: Math.max(36, (prev.paymentQrSizePx ?? 64) - 4),
                              }))
                            }
                            className="p-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="range"
                            min={36}
                            max={140}
                            step={2}
                            value={formData.paymentQrSizePx ?? 64}
                            onChange={(e) =>
                              setFormData((prev) => ({
                                ...prev,
                                paymentQrSizePx: Number(e.target.value),
                              }))
                            }
                            className="flex-1 accent-indigo-700 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                paymentQrSizePx: Math.min(140, (prev.paymentQrSizePx ?? 64) + 4),
                              }))
                            }
                            className="p-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {[48, 64, 84, 104].map((v) => (
                            <button
                              key={v}
                              type="button"
                              onClick={() =>
                                setFormData((prev) => ({ ...prev, paymentQrSizePx: v }))
                              }
                              className={`px-2 py-0.5 rounded text-[10px] font-bold border cursor-pointer ${
                                (formData.paymentQrSizePx ?? 64) === v
                                  ? 'bg-indigo-700 text-white border-indigo-700'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}
                            >
                              {v}px
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold flex items-center gap-1.5">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>
                          {isBn
                            ? 'থার্মাল প্রিন্টে লোগো, QR ও লেখা খুব কালো বা আবছা আসে?'
                            : 'Logo, QR or text printing too light or muddy on thermal paper?'}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-300">
                        {isBn
                          ? 'প্রিন্ট সেটিংস থেকে আলাদা ডার্কনেস (%), Crisp B&W ও ডার্ক-লোগো ইনভার্ট ঠিক করুন।'
                          : 'Adjust separate Thermal Darkness (%), Crisp B&W & Dark-Background Invert in Print Settings.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('print');
                        setPreviewTab('thermal');
                      }}
                      className="px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    >
                      {isBn ? 'ডার্কনেস সেটিংস খুলুন →' : 'Adjust Print Darkness →'}
                    </button>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => handleSave()}
                      disabled={saveStatus === 'saving'}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center justify-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isBn ? 'দোকানের তথ্য ও ছবি সংরক্ষণ করুন' : 'Save Shop Details & Branding'}</span>
                    </button>
                  </div>
                </div>
              </div>


            </div>
          )}

          {/* ========================================================================= */}
          {/* CATEGORY 3: PRINT & INVOICE SETTINGS                                      */}
          {/* ========================================================================= */}
          {(activeTab === 'print' || activeTab === 'all') && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center">
                    <Printer className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {isBn ? 'প্রিন্ট, সিরিয়াল নম্বর ও ওয়ারেন্টি শর্তাবলী' : 'Print, Invoice Serial & Warranty Policy Settings'}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {isBn
                        ? 'ইনভয়েসের ক্রমিক নম্বর, রসিদের ফুটার বার্তা এবং ওয়ারেন্টি নীতি নির্ধারণ করুন।'
                        : 'Configure invoice starting sequence, thermal footer notes, and shop warranty policies.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-5">
                {/* 1. Invoice Starting Sequence Number */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Receipt className="w-3.5 h-3.5 text-blue-600" />
                      <span>{isBn ? 'ইনভয়েস শুরুর ক্রমিক নম্বর (সিরিয়াল)' : 'Invoice Starting Serial Number'}</span>
                    </label>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {isBn ? 'ডিফল্ট: 1 (#1, #2, #3...)' : 'Default: 1 (#1, #2, #3...)'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-36">
                      <input
                        type="number"
                        min={1}
                        max={99999}
                        value={formData.invoiceStartNumber ?? 1}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          const cleanVal = isNaN(val) || val < 1 ? 1 : val;
                          setFormData({
                            ...formData,
                            invoiceStartNumber: cleanVal,
                            nextInvoiceSeq: cleanVal,
                          });
                        }}
                        className="w-full text-xs font-mono font-bold rounded-xl border border-slate-300 px-3.5 py-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 shadow-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData({
                          ...formData,
                          invoiceStartNumber: 1,
                          nextInvoiceSeq: 1,
                        })
                      }
                      className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                        (formData.invoiceStartNumber ?? 1) === 1
                          ? 'bg-blue-50 border-blue-400 text-blue-700 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      #1 {isBn ? '(শুরু ১ থেকে)' : '(Start from 1)'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData({
                          ...formData,
                          invoiceStartNumber: 1001,
                          nextInvoiceSeq: 1001,
                        })
                      }
                      className={`px-3 py-2 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                        formData.invoiceStartNumber === 1001
                          ? 'bg-blue-50 border-blue-400 text-blue-700 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      #1001 {isBn ? '(১০০১ থেকে)' : '(Start from 1001)'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {isBn
                      ? 'POS ট্যাবে নতুন বিল তৈরি করার সময় এই নম্বরটি প্রথম ইনভয়েস হিসেবে থাকবে (যেমন: #1 বা #1001)।'
                      : 'POS multi-bill tabs will begin from this starting sequence number.'}
                  </p>
                </div>

                {/* 2. Thermal Paper Fit & Alignment (Fit Paper vs Centered) */}
                <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                      <Receipt className="w-4 h-4 text-emerald-700" />
                      <span>{isBn ? 'থার্মাল পেপার ফিট মোড (৮০ মিমি রোল প্রিন্ট)' : 'Thermal Receipt Paper Fit Mode (80mm Roll)'}</span>
                    </label>
                    <span className="text-[11px] font-black text-emerald-800 bg-white px-2 py-0.5 rounded-md border border-emerald-200">
                      {(formData.thermalFitMode || 'fit-paper') === 'fit-paper'
                        ? (isBn ? '✓ পেপার ফিট (নো সাইড গ্যাপ)' : '✓ Fit Paper (Zero Gaps)')
                        : (isBn ? 'সেন্টার্ড (১১ মিমি মার্জিন)' : 'Centered (11mm Margin)')}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-900 leading-relaxed">
                    {isBn
                      ? '✓ "১০০% পেপার ফিট" মোড চালু রাখলে রসিদটি ৮০ মিমি কাগজের পূর্ণ প্রস্থে চমৎকারভাবে ফিট হবে এবং বাইরে কোনো ফাঁকা গ্যাপ থাকবে না।'
                      : '✓ "Fit Paper" fills the full 80mm roll width with balanced edge margins, eliminating empty blank gaps.'}
                  </p>
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, thermalFitMode: 'fit-paper' })}
                      className={`text-xs px-3.5 py-2 rounded-xl font-black border transition-all cursor-pointer flex items-center gap-1.5 ${
                        (formData.thermalFitMode || 'fit-paper') === 'fit-paper'
                          ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{isBn ? '১০০% পেপার ফিট (রিকমেন্ডেড - কোনো সাইড গ্যাপ নেই)' : 'Fit Paper (Recommended - No Outer Gap)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, thermalFitMode: 'centered' })}
                      className={`text-xs px-3.5 py-2 rounded-xl font-bold border transition-all cursor-pointer ${
                        formData.thermalFitMode === 'centered'
                          ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span>{isBn ? 'মাঝখানে মার্জিন (Centered - ১১ মিমি)' : 'Centered Margin (11mm)'}</span>
                    </button>
                  </div>
                </div>

                {/* 2B. PC Electron Silent Thermal Print Bridge (Zero Popup) */}
                <div className="bg-indigo-50/70 p-4 rounded-xl border border-indigo-200/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                        <Printer className="w-4 h-4 text-indigo-700" />
                        <span>
                          {isBn
                            ? 'PC Electron সাইলেন্ট থার্মাল প্রিন্ট ব্রিজ (কোনো পপআপ ছাড়া)'
                            : 'PC Electron Silent Print (ON: Silent Print | OFF: 0s Preview)'}
                        </span>
                      </label>
                      <p className="text-[11px] text-indigo-900 mt-0.5 leading-relaxed">
                        {isBn
                          ? 'ON থাকলে থার্মাল রিসিপ্ট ও Zebra বারকোড সরাসরি সাইলেন্ট প্রিন্ট হবে (প্রিন্টার অফলাইন থাকলে পপআপ দেখাবে)। OFF থাকলে ০ সেকেন্ডে WhatsApp পাঠিয়ে সরাসরি প্রিন্ট প্রিভিউ / পপআপ খুলবে।'
                          : 'When ON: prints thermal receipts and Zebra barcode stickers silently (falls back cleanly if printer is offline). When OFF: dispatches WhatsApp and opens Print Preview in 0s.'}
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={formData.silentPrintEnabled !== false}
                        onChange={(e) =>
                          setFormData({ ...formData, silentPrintEnabled: e.target.checked })
                        }
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-indigo-200/70 text-[11px]">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          silentBridgeInfo.hasSilentBridge ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      <span className="font-bold text-slate-800">
                        {silentBridgeInfo.hasSilentBridge
                          ? isSuperAdmin
                            ? `Electron Silent Bridge Active (${silentBridgeInfo.bridgeMethod})`
                            : isBn
                            ? 'ডেস্কটপ সাইলেন্ট প্রিন্ট ব্রিজ সক্রিয়'
                            : 'Desktop Silent Print Bridge Active'
                          : isSuperAdmin
                          ? isBn
                            ? 'ব্রাউজার মোড — Electron অ্যাপে নিচের ব্রিজ কোড যুক্ত করলে পপআপ ছাড়া প্রিন্ট হবে'
                            : 'Browser Mode — Add the preload/main handler below to your Electron app for zero-popup printing'
                          : isBn
                          ? 'ব্রাউজার মোড — পপআপ ছাড়া প্রিন্টের জন্য PC Desktop অ্যাপ ব্যবহার করুন'
                          : 'Browser Mode — Use the PC Desktop App for zero-popup silent printing'}
                      </span>
                    </div>
                    {isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => setShowElectronSnippet((prev) => !prev)}
                        className="px-2.5 py-1 rounded-lg bg-indigo-100 hover:bg-indigo-200 text-indigo-900 font-bold text-[10.5px] flex items-center gap-1 cursor-pointer"
                      >
                        <Terminal className="w-3 h-3" />
                        <span>{showElectronSnippet ? 'Hide Bridge Code' : 'Electron Setup Code'}</span>
                      </button>
                    )}
                  </div>

                  {/* Default Ctrl+P Format: Thermal 80mm / 58mm / A4 */}
                  <div className="bg-white p-3 rounded-xl border border-indigo-200/80 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11px] font-black text-indigo-950">
                        {isBn
                          ? 'Ctrl+P / কুইক প্রিন্ট ডিফল্ট মোড (Thermal বনাম A4)'
                          : 'Default Ctrl+P / Quick Print Format (Thermal vs A4)'}
                      </label>
                      <span className="text-[10px] font-bold text-indigo-700">
                        {isBn ? 'যেইটা সিলেক্ট থাকবে সেভাবেই অটো প্রিন্ট হবে' : 'Auto-prints using selected format'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'thermal-80', label: isBn ? 'Thermal 80mm (POS)' : 'Thermal 80mm (POS)' },
                          { id: 'thermal-58', label: isBn ? 'Thermal 58mm' : 'Thermal 58mm' },
                          { id: 'a4', label: isBn ? 'A4 ইনভয়েস' : 'A4 Invoice' },
                        ] as const
                      ).map((opt) => {
                        const active = (formData.ctrlPPrintFormat || 'thermal-80') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFormData({ ...formData, ctrlPPrintFormat: opt.id })
                            }
                            className={`px-2.5 py-2 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                              active
                                ? 'bg-indigo-600 text-white border-indigo-700 shadow-xs'
                                : 'bg-indigo-50/50 text-indigo-950 border-indigo-200 hover:bg-indigo-100'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Separate Windows Receipt Printer & Barcode Printer Selectors + Auto-Detect */}
                  <div className="space-y-3 bg-white p-3 rounded-xl border border-indigo-200/80">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-black text-indigo-950">
                        {isBn
                          ? 'Windows প্রিন্টার লিস্ট ও স্মার্ট অটো-ডিটেকশন (Receipt vs Barcode)'
                          : 'Windows Printers & Smart Auto-Detection (Receipt vs Barcode)'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void getAvailableElectronPrinters().then((list) => {
                            setDetectedPrinters(list);
                            const autoR = autoDetectReceiptPrinter(list);
                            const autoB = autoDetectBarcodePrinter(list);
                            setFormData((prev) => ({
                              ...prev,
                              silentPrinterName: prev.silentPrinterName || autoR?.name || '',
                              barcodePrinterName: prev.barcodePrinterName || autoB?.name || '',
                            }));
                          });
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{isBn ? 'প্রিন্টার খুঁজুন / অটো-ডিটেক্ট' : 'Refresh & Auto-Detect'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* 1. Receipt Printer */}
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <label className="text-[11px] font-black text-slate-900">
                            {isBn ? '১. রিসিপ্ট প্রিন্টার (POS80 / Gainscha)' : '1. Receipt Printer (POS80 / Thermal)'}
                          </label>
                          {autoDetectReceiptPrinter(detectedPrinters) && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                              Auto: {autoDetectReceiptPrinter(detectedPrinters)?.name}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={formData.silentPrinterName || ''}
                          onChange={(e) =>
                            setFormData({ ...formData, silentPrinterName: e.target.value })
                          }
                          placeholder="Auto-Detect (e.g. POS80 Printer / Gainscha GA-E200i)"
                          className="w-full text-xs rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 focus:ring-2 focus:ring-indigo-500 text-slate-900 font-mono"
                        />
                        {detectedPrinters.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => setFormData({ ...formData, silentPrinterName: '' })}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                                !(formData.silentPrinterName || '').trim()
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              Auto-Detect
                            </button>
                            {detectedPrinters.map((pr) => {
                              const role = classifyPrinterRole(pr);
                              const isSel = formData.silentPrinterName === pr.name;
                              return (
                                <button
                                  key={`rec-${pr.name}`}
                                  type="button"
                                  onClick={() =>
                                    setFormData({ ...formData, silentPrinterName: pr.name })
                                  }
                                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                                    isSel
                                      ? 'bg-indigo-700 text-white border-indigo-800'
                                      : role === 'thermal'
                                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {pr.displayName || pr.name}
                                  {role === 'thermal' ? ' [POS]' : role === 'barcode' ? ' [Barcode]' : ''}
                                  {pr.isDefault ? ' ★' : ''}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* 2. Barcode Label Printer */}
                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <label className="text-[11px] font-black text-slate-900">
                            {isBn ? '২. বারকোড প্রিন্টার (Zebra ZD220)' : '2. Barcode Printer (Zebra ZD220)'}
                          </label>
                          {autoDetectBarcodePrinter(detectedPrinters) && (
                            <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                              Auto: {autoDetectBarcodePrinter(detectedPrinters)?.name}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={formData.barcodePrinterName || ''}
                          onChange={(e) =>
                            setFormData({ ...formData, barcodePrinterName: e.target.value })
                          }
                          placeholder="Auto-Detect (e.g. ZDesigner ZD220-203dpi ZPL)"
                          className="w-full text-xs rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 focus:ring-2 focus:ring-indigo-500 text-slate-900 font-mono"
                        />
                        {detectedPrinters.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => setFormData({ ...formData, barcodePrinterName: '' })}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                                !(formData.barcodePrinterName || '').trim()
                                  ? 'bg-blue-600 text-white border-blue-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              Auto-Detect
                            </button>
                            {detectedPrinters.map((pr) => {
                              const role = classifyPrinterRole(pr);
                              const isSel = formData.barcodePrinterName === pr.name;
                              return (
                                <button
                                  key={`bar-${pr.name}`}
                                  type="button"
                                  onClick={() =>
                                    setFormData({ ...formData, barcodePrinterName: pr.name })
                                  }
                                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                                    isSel
                                      ? 'bg-blue-700 text-white border-blue-800'
                                      : role === 'barcode'
                                      ? 'bg-blue-50 text-blue-900 border-blue-300 hover:bg-blue-100'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {pr.displayName || pr.name}
                                  {role === 'barcode' ? ' [Barcode]' : role === 'thermal' ? ' [POS]' : ''}
                                  {pr.isDefault ? ' ★' : ''}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Quick BILL Universal Printer Setup (2-Inch, 3-Inch, Barcode, Regular A4 + Live Test) */}
                    <div className="pt-3 border-t border-indigo-200/80 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-black text-indigo-950 block">
                            {isBn
                              ? 'Quick BILL প্রিন্টার সেটআপ (সব দোকানের প্রিন্টার অটো-সেটআপ)'
                              : 'Quick BILL Printer Setup (Universal 2-Inch / 3-Inch / Barcode)'}
                          </span>
                          <span className="text-[10.5px] text-slate-600">
                            {isBn
                              ? '১ ক্লিকে পেপার সাইজ, সাইলেন্ট প্রিন্ট ও প্রিন্টার অটো-ডিটেক্ট সেট করে সরাসরি টেস্ট প্রিন্ট করুন।'
                              : 'One-click setup for any POS80, Gainscha, Xprinter, Epson, Rongta, Zebra or A4 printer.'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                        <button
                          type="button"
                          onClick={() => void handleQuickPrinterSetup('3inch')}
                          className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            (formData.ctrlPPrintFormat || 'thermal-80') === 'thermal-80'
                              ? 'bg-indigo-600 text-white border-indigo-700'
                              : 'bg-indigo-50/70 hover:bg-indigo-100 text-indigo-950 border-indigo-200'
                          }`}
                        >
                          <div className="text-[11px] font-bold whitespace-nowrap">
                            3 Inch (80mm) Setup
                          </div>
                          <div
                            className={`text-[10px] ${
                              (formData.ctrlPPrintFormat || 'thermal-80') === 'thermal-80'
                                ? 'text-indigo-100'
                                : 'text-slate-600'
                            }`}
                          >
                            POS80 / Gainscha / Xprinter
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleQuickPrinterSetup('2inch')}
                          className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            formData.ctrlPPrintFormat === 'thermal-58'
                              ? 'bg-indigo-600 text-white border-indigo-700'
                              : 'bg-indigo-50/70 hover:bg-indigo-100 text-indigo-950 border-indigo-200'
                          }`}
                        >
                          <div className="text-[11px] font-bold whitespace-nowrap">
                            2 Inch (58mm) Setup
                          </div>
                          <div
                            className={`text-[10px] ${
                              formData.ctrlPPrintFormat === 'thermal-58'
                                ? 'text-indigo-100'
                                : 'text-slate-600'
                            }`}
                          >
                            POS58 / Mini / Bluetooth
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleQuickPrinterSetup('barcode')}
                          className="px-3 py-2 rounded-lg border text-left bg-slate-50 hover:bg-slate-100 text-slate-900 border-slate-300 transition-colors cursor-pointer"
                        >
                          <div className="text-[11px] font-bold whitespace-nowrap">
                            Barcode Label Setup
                          </div>
                          <div className="text-[10px] text-slate-600">
                            Zebra ZD220 / TSC / ZPL
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleQuickPrinterSetup('a4')}
                          className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            formData.ctrlPPrintFormat === 'a4'
                              ? 'bg-indigo-600 text-white border-indigo-700'
                              : 'bg-slate-50 hover:bg-slate-100 text-slate-900 border-slate-300'
                          }`}
                        >
                          <div className="text-[11px] font-bold whitespace-nowrap">
                            Regular A4 Setup
                          </div>
                          <div
                            className={`text-[10px] ${
                              formData.ctrlPPrintFormat === 'a4'
                                ? 'text-indigo-100'
                                : 'text-slate-600'
                            }`}
                          >
                            Laser / Inkjet A4 Invoice
                          </div>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={testPrintBusy}
                          onClick={() => void handleRunSilentTestPrint()}
                          className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>
                            {testPrintBusy
                              ? isBn
                                ? 'টেস্ট প্রিন্ট হচ্ছে...'
                                : 'Printing Test...'
                              : isBn
                              ? 'সাইলেন্ট টেস্ট প্রিন্ট করুন'
                              : 'Test Silent Receipt Print'}
                          </span>
                        </button>

                        {silentBridgeInfo.hasSilentBridge && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleOpenWinPrinterPrefs('preferences')}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-700" />
                              <span>
                                {isBn ? 'Windows ড্রাইভার সেটিংস' : 'Windows Printing Preferences'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleOpenWinPrinterPrefs('settings')}
                              className="px-3 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              <Laptop className="w-3.5 h-3.5 text-slate-700" />
                              <span>
                                {isBn ? 'সব প্রিন্টার দেখুন (Windows)' : 'Windows Printers List'}
                              </span>
                            </button>
                          </>
                        )}
                      </div>

                      {printerSetupNotice && (
                        <div
                          className={`px-3 py-2 rounded-lg border text-[11px] font-bold ${
                            printerSetupNotice.type === 'success'
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                              : 'bg-rose-50 text-rose-900 border-rose-200'
                          }`}
                        >
                          {printerSetupNotice.message}
                        </div>
                      )}

                      <p className="text-[10.5px] text-slate-600 leading-relaxed">
                        {isBn
                          ? 'টিপস: যেকোনো দোকানের নতুন পিসিতে প্রিন্টারের Windows ড্রাইভার ইনস্টল করে নিলে Quick BILL অটোমেটিক ধরে নেয়। ড্রাইভারের Layout-এ PaperSize ৭২x৩২৭৬ মিমি (অথবা ৮০ মিমি রোল) রাখুন এবং "Force Use Driver Selection" বন্ধ রাখুন।'
                          : 'Note: Once any shop installs its printer Windows driver (POS80, Gainscha, Xprinter, Epson, Rongta, TVS, Zebra), Quick BILL auto-detects it automatically. In driver Preferences, choose Roll paper (72×3276mm or 80mm) and leave "Force Use Driver Selection" unchecked.'}
                      </p>
                    </div>
                  </div>

                  {isSuperAdmin && showElectronSnippet && (
                    <div className="bg-slate-900 text-slate-100 rounded-xl p-3 space-y-2 border border-slate-700">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-bold text-emerald-300">
                          Electron main.js &amp; preload.js Handler
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyElectronSnippet}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>{electronSnippetCopied ? 'Copied!' : 'Copy Code'}</span>
                        </button>
                      </div>
                      <pre className="text-[10.5px] font-mono overflow-x-auto leading-relaxed text-slate-200 max-h-56">
                        {ELECTRON_MAIN_PRELOAD_SNIPPET}
                      </pre>
                    </div>
                  )}
                </div>

                {/* 2C. Custom Thermal Print Darkness Studio (Text, Shop Logo & QR / Barcode) */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                        <SlidersHorizontal className="w-4 h-4 text-slate-800 shrink-0" />
                        <span>
                          {isBn
                            ? 'থার্মাল প্রিন্ট ডার্কনেস ও কনট্রাস্ট কন্ট্রোল (লোগো, QR ও লেখা)'
                            : 'Thermal Print Darkness & Contrast (Logo, QR, Barcode & Text)'}
                        </span>
                      </label>
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {isBn
                          ? 'এক এক কোম্পানির থার্মাল প্রিন্টারে কালি কম বা বেশি আসে। আলাদাভাবে লেখা, লোগো ও QR কোডের ডার্কনেস বাড়ান বা কমান—ডানদিকের লাইভ প্রিভিউতে সাথে সাথেই দেখুন।'
                          : 'Tune print density separately for receipt text, your shop logo, and QR/barcode labels. Changes update live in the Thermal POS simulation.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFormData((prev) => ({
                          ...prev,
                          thermalTextDarkness: 135,
                          thermalLogoDarkness: 130,
                          thermalLogoMonochrome: true,
                          thermalLogoInvert: false,
                          thermalQrDarkness: 165,
                        }));
                        setPreviewTab('thermal');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{isBn ? 'স্ট্যান্ডার্ড High-Res রিসেট' : 'Reset Standard High-Res'}</span>
                    </button>
                  </div>

                  {/* Quick One-Tap Thermal Printer Calibration Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-600 mr-1">
                      {isBn ? 'কুইক প্রিসেট:' : 'Quick Presets:'}
                    </span>
                    {[
                      {
                        id: 'light',
                        label: isBn ? 'হালকা কালি (Light 85%)' : 'Light Ink (85%)',
                        text: 90,
                        logo: 80,
                        qr: 105,
                      },
                      {
                        id: 'balanced',
                        label: isBn ? 'হাই-রেজোলিউশন স্ট্যান্ডার্ড (Default 135%)' : 'High-Res Crisp Standard (Default)',
                        text: 135,
                        logo: 130,
                        qr: 165,
                      },
                      {
                        id: 'dark',
                        label: isBn ? 'গাঢ় কালো (Dark 160%)' : 'Deep Black (160%)',
                        text: 160,
                        logo: 155,
                        qr: 185,
                      },
                      {
                        id: 'ultra',
                        label: isBn ? 'হাই-কনট্রাস্ট (Ultra 195%)' : 'Ultra Crisp (195%)',
                        text: 195,
                        logo: 185,
                        qr: 215,
                      },
                    ].map((preset) => {
                      const active =
                        (formData.thermalTextDarkness ?? 135) === preset.text &&
                        (formData.thermalLogoDarkness ?? 130) === preset.logo &&
                        (formData.thermalQrDarkness ?? 165) === preset.qr;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalTextDarkness: preset.text,
                              thermalLogoDarkness: preset.logo,
                              thermalQrDarkness: preset.qr,
                            }));
                            setPreviewTab('thermal');
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {/* Slider 1: Thermal Text & Borders Darkness */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-900">
                            {isBn ? '১. থার্মাল লেখা ও বর্ডার ডার্কনেস (Text Ink)' : '1. Receipt Text & Divider Darkness'}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {isBn
                              ? 'ইনভয়েসের সব লেখা, দাম এবং লাইন কতটা মোটা ও গাঢ় প্রিন্ট হবে তা ঠিক করুন (৭০% - ২২০%)।'
                              : 'Adjust how bold and dark receipt text, prices, and borders print (70% - 220%).'}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-mono text-xs font-black tabular-nums">
                          {formData.thermalTextDarkness ?? 135}%
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalTextDarkness: Math.max(70, (prev.thermalTextDarkness ?? 135) - 5),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
                          aria-label="Decrease text darkness"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="range"
                          min={70}
                          max={220}
                          step={5}
                          value={formData.thermalTextDarkness ?? 135}
                          onChange={(e) => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalTextDarkness: Number(e.target.value),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="flex-1 h-2 accent-slate-900 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalTextDarkness: Math.min(220, (prev.thermalTextDarkness ?? 135) + 5),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
                          aria-label="Increase text darkness"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Slider 2: Shop Logo Darkness + Crisp B&W & Dark-Logo Invert */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-900">
                            {isBn ? '২. দোকানের লোগো ডার্কনেস ও প্রিন্ট ক্ল্যারিটি (Logo)' : '2. Shop Logo Darkness & Thermal Clarity'}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {isBn
                              ? 'রঙিন বা গাঢ় ব্যাকগ্রাউন্ডের লোগো থার্মালে কালচে দেখালে কমান (<১০০%) বা "ডার্কার ব্যাকগ্রাউন্ড ইনভার্ট" চালু করে দেখুন।'
                              : 'Lower (<100%) to brighten dark/muddy logos, raise (>100%) for bold stamps, or enable Invert for dark-box logos.'}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-blue-900 text-white font-mono text-xs font-black tabular-nums">
                          {formData.thermalLogoDarkness ?? 130}%
                        </span>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalLogoDarkness: Math.max(50, (prev.thermalLogoDarkness ?? 130) - 5),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
                          aria-label="Lighten logo"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="range"
                          min={50}
                          max={250}
                          step={5}
                          value={formData.thermalLogoDarkness ?? 130}
                          onChange={(e) => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalLogoDarkness: Number(e.target.value),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="flex-1 h-2 accent-blue-700 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalLogoDarkness: Math.min(250, (prev.thermalLogoDarkness ?? 130) + 5),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
                          aria-label="Darken logo"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                        <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-slate-900 block">
                              {isBn ? 'ক্রিস্প সাদাকালো (Crisp B&W)' : 'Crisp B&W Thermal Mode'}
                            </span>
                            <span className="text-[10.5px] text-slate-500 block">
                              {isBn ? 'রঙিন লোগো পরিষ্কার সাদাকালো করবে' : 'Converts color gradients cleanly for 1-bit printers'}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            checked={formData.thermalLogoMonochrome !== false}
                            onChange={(e) => {
                              setFormData((prev) => ({
                                ...prev,
                                thermalLogoMonochrome: e.target.checked,
                              }));
                              setPreviewTab('thermal');
                            }}
                            className="w-4 h-4 accent-blue-700 cursor-pointer shrink-0"
                          />
                        </label>

                        <label className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-slate-900 block">
                              {isBn ? 'কালো ব্যাকগ্রাউন্ড সাদা করুন (Invert)' : 'Invert Dark Logo Background'}
                            </span>
                            <span className="text-[10.5px] text-slate-500 block">
                              {isBn ? 'ডার্ক বক্স লোগোকে পরিষ্কার সাদা স্ট্যাম্প বানাবে' : 'Turns dark-box logos into crisp black-on-white stamps'}
                            </span>
                          </div>
                          <input
                            type="checkbox"
                            checked={formData.thermalLogoInvert === true}
                            onChange={(e) => {
                              setFormData((prev) => ({
                                ...prev,
                                thermalLogoInvert: e.target.checked,
                              }));
                              setPreviewTab('thermal');
                            }}
                            className="w-4 h-4 accent-blue-700 cursor-pointer shrink-0"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Slider 3: QR Code & Barcode Darkness */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-xs font-bold text-slate-900">
                            {isBn ? '৩. QR কোড ও বারকোড ডার্কনেস (Payment + VAT QR)' : '3. QR Code & Barcode Darkness (Payment + VAT QR)'}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {isBn
                              ? 'স্ক্যানিং সহজ করতে পেমেন্ট QR, ভ্যাট QR ও বারকোডের কালো দাগগুলো হালকা বা আরও গাঢ় করুন (৭০% - ২৫০%)।'
                              : 'Fine-tune ink contrast for Payment QR, VAT verification QR & inline barcodes (70% - 250%).'}
                          </p>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-indigo-900 text-white font-mono text-xs font-black tabular-nums">
                          {formData.thermalQrDarkness ?? 165}%
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalQrDarkness: Math.max(70, (prev.thermalQrDarkness ?? 165) - 5),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
                          aria-label="Decrease QR darkness"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="range"
                          min={70}
                          max={250}
                          step={5}
                          value={formData.thermalQrDarkness ?? 165}
                          onChange={(e) => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalQrDarkness: Number(e.target.value),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="flex-1 h-2 accent-indigo-700 cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              thermalQrDarkness: Math.min(250, (prev.thermalQrDarkness ?? 165) + 5),
                            }));
                            setPreviewTab('thermal');
                          }}
                          className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
                          aria-label="Increase QR darkness"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2C. Extra Feed Lines Before Auto-Cut */}
                <div className="bg-amber-50/70 p-4 rounded-xl border border-amber-200/90 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <Printer className="w-4 h-4 text-amber-700" />
                      <span>
                        {isBn
                          ? 'রসিদের নিচে অতিরিক্ত ফাঁকা লাইন (Extra lines at the end)'
                          : 'Extra lines at the end (before Auto-Cut)'}
                      </span>
                    </label>
                    <span className="text-[11px] font-black text-amber-900 bg-white px-2.5 py-0.5 rounded-md border border-amber-300 font-mono">
                      {formData.thermalExtraEndLines ?? 0}{' '}
                      {(formData.thermalExtraEndLines ?? 0) === 1 ? 'line' : 'lines'}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    {isBn
                      ? 'প্রিন্ট শেষে প্রিন্টার Auto-Cut করার আগে রসিদের নিচে কত লাইন ফাঁকা জায়গা ছাড়বে তা লিখুন। যেমন: 1 দিলে নিচে 1 লাইন স্পেস রেখে কাটবে, 2 দিলে 2 লাইন স্পেস রাখবে (0 থেকে 20 পর্যন্ত)।'
                      : 'Set how many blank lines to feed at the bottom of thermal receipts & repair tickets before the printer auto-cuts (e.g. 1 = 1 line space, 2 = 2 lines space). Range: 0 to 20.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <div className="inline-flex items-center rounded-xl border border-amber-300 bg-white overflow-hidden shadow-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setFormData((prev) => ({
                            ...prev,
                            thermalExtraEndLines: Math.max(0, (prev.thermalExtraEndLines ?? 0) - 1),
                          }));
                          setPreviewTab('thermal');
                        }}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-amber-50 text-slate-800 border-r border-amber-200 cursor-pointer"
                        aria-label="Decrease extra lines"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        step={1}
                        value={formData.thermalExtraEndLines ?? 0}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          const clamped = Number.isNaN(parsed) ? 0 : Math.max(0, Math.min(20, parsed));
                          setFormData((prev) => ({
                            ...prev,
                            thermalExtraEndLines: clamped,
                          }));
                          setPreviewTab('thermal');
                        }}
                        className="w-16 text-center text-xs font-black font-mono text-slate-900 py-2 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setFormData((prev) => ({
                            ...prev,
                            thermalExtraEndLines: Math.min(20, (prev.thermalExtraEndLines ?? 0) + 1),
                          }));
                          setPreviewTab('thermal');
                        }}
                        className="min-w-[36px] min-h-[36px] flex items-center justify-center hover:bg-amber-50 text-slate-800 border-l border-amber-200 cursor-pointer"
                        aria-label="Increase extra lines"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {[0, 1, 2, 3, 5].map((presetVal) => {
                        const isPresetActive = (formData.thermalExtraEndLines ?? 0) === presetVal;
                        return (
                          <button
                            key={presetVal}
                            type="button"
                            onClick={() => {
                              setFormData((prev) => ({
                                ...prev,
                                thermalExtraEndLines: presetVal,
                              }));
                              setPreviewTab('thermal');
                            }}
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                              isPresetActive
                                ? 'bg-amber-700 text-white border-amber-800 shadow-xs'
                                : 'bg-white text-slate-700 border-amber-200 hover:bg-amber-100/70'
                            }`}
                          >
                            {presetVal === 0 ? (isBn ? '0 (বন্ধ)' : '0 (Off)') : `${presetVal} ${presetVal === 1 ? 'Line' : 'Lines'}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 3. A4 Invoice Default Print Color Mode (Color vs B&W) */}
                <div className="bg-blue-50/70 p-4 rounded-xl border border-blue-200/80 space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                      <Printer className="w-4 h-4 text-blue-700" />
                      <span>{isBn ? 'A4 ইনভয়েস ডিফল্ট প্রিন্ট মোড (রঙিন বনাম সাদাকালো)' : 'A4 Invoice Default Print Mode (Color vs B&W)'}</span>
                    </label>
                    <span className="text-[11px] font-black text-blue-800 bg-white px-2 py-0.5 rounded-md border border-blue-200">
                      {(formData.a4PrintColorMode || 'color') === 'color'
                        ? (isBn ? '🎨 রঙিন' : '🎨 Color')
                        : (isBn ? '🖤 সাদাকালো' : '🖤 Black & White')}
                    </span>
                  </div>
                  <p className="text-[11px] text-blue-900 leading-relaxed">
                    {isBn
                      ? 'অফিসে লেজার প্রিন্টারে টোনার সাশ্রয় করতে "সাদাকালো (B&W)" বেছে নিতে পারেন, অথবা অফিসিয়াল নীল ও সবুজ হেডারের জন্য "রঙিন (Color)" রাখতে পারেন।'
                      : 'Choose Black & White for toner-saving monochrome office laser printers, or Color for official vibrant styling.'}
                  </p>
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, a4PrintColorMode: 'color' })}
                      className={`text-xs px-3.5 py-2 rounded-xl font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                        (formData.a4PrintColorMode || 'color') === 'color'
                          ? 'bg-blue-700 text-white border-blue-800 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span>🎨 {isBn ? 'রঙিন প্রিন্ট (Color - অফিসিয়াল ব্লু ও গ্রিন)' : 'Color Print (Official Vibrant)'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, a4PrintColorMode: 'bw' })}
                      className={`text-xs px-3.5 py-2 rounded-xl font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                        formData.a4PrintColorMode === 'bw'
                          ? 'bg-slate-900 text-white border-black shadow-xs'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span>🖤 {isBn ? 'সাদাকালো প্রিন্ট (B&W - টোনার সাশ্রয়ী হাই-কনট্রাস্ট)' : 'Black & White (Toner-Saver High Contrast)'}</span>
                    </button>
                  </div>
                </div>

                {/* 3B. A4 Invoice Default Visual Theme */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Palette className="w-4 h-4 text-indigo-600" />
                      <span>{isBn ? 'A4 ইনভয়েস ডিজাইন ও থিম (Theme Template)' : 'A4 Invoice Visual Theme (Shop Default)'}</span>
                    </label>
                    <span className="text-[11px] font-bold text-indigo-800 bg-indigo-50 px-2.5 py-0.5 rounded-md border border-indigo-200">
                      {isBn
                        ? getA4ThemeConfig(formData.a4InvoiceTheme).nameBn
                        : getA4ThemeConfig(formData.a4InvoiceTheme).nameEn}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {isBn
                      ? 'আপনার দোকানের জন্য পছন্দের A4 ইনভয়েস থিম বেছে নিন। ইনভয়েস প্রিন্ট এবং WhatsApp A4 ছবি উভয়েই এই থিম দেখাবে। ইনভয়েসের ভেতর থেকেও থিম পরিবর্তন করা যাবে।'
                      : 'Choose the default visual theme for A4 printing and WhatsApp A4 invoice images. Staff can also switch themes anytime directly inside the Invoice preview.'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                    {A4_INVOICE_THEMES.map((themeItem) => {
                      const isSelected = (formData.a4InvoiceTheme || 'classic') === themeItem.id;
                      return (
                        <button
                          key={themeItem.id}
                          type="button"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              a4InvoiceTheme: themeItem.id as A4InvoiceTheme,
                            })
                          }
                          className={`text-left p-3 rounded-xl border-2 transition-all cursor-pointer relative ${
                            isSelected
                              ? 'border-indigo-600 bg-white shadow-sm ring-2 ring-indigo-500/20'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          {/* Mini A4 Header Preview Bar */}
                          <div
                            className="h-7 rounded-lg mb-2.5 flex items-center justify-between px-2 border"
                            style={{
                              backgroundColor: themeItem.swatchBg,
                              borderColor: themeItem.cardBorder,
                            }}
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className="w-3.5 h-3.5 rounded-sm inline-block"
                                style={{ backgroundColor: themeItem.swatchPrimary }}
                              />
                              <span
                                className="w-6 h-1.5 rounded-full inline-block"
                                style={{ backgroundColor: themeItem.swatchSecondary }}
                              />
                            </div>
                            <span
                              className="text-[8px] font-black uppercase px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: themeItem.tableHeaderBg,
                                color: themeItem.tableHeaderText,
                                border: themeItem.tableHeaderBorderBottom
                                  ? `1px solid ${themeItem.tableHeaderBorderBottom}`
                                  : undefined,
                              }}
                            >
                              A4
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-slate-900">
                              {isBn ? themeItem.nameBn : themeItem.nameEn}
                            </span>
                            {isSelected && (
                              <Check className="w-4 h-4 text-indigo-600 shrink-0" />
                            )}
                          </div>
                          <p className="text-[10.5px] text-slate-500 mt-0.5 leading-snug">
                            {isBn ? themeItem.descriptionBn : themeItem.descriptionEn}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Thermal Invoice Footer Custom Note */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {isBn ? 'থার্মাল রসিদের নিচের ফুটার বার্তা' : 'Thermal Receipt Custom Footer Note'}
                  </label>
                  <input
                    type="text"
                    value={formData.invoiceFooterNote || ''}
                    onChange={(e) => setFormData({ ...formData, invoiceFooterNote: e.target.value })}
                    placeholder={isBn ? 'যেমন: আমাদের সাথে কেনাকাটা করার জন্য ধন্যবাদ' : 'e.g. THANK YOU FOR YOUR BUSINESS • QUICK LINE'}
                    className="w-full text-xs rounded-xl border border-slate-300 px-3.5 py-2.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 font-mono shadow-xs"
                  />
                </div>

                {/* 3. Warranty & Return Policy Editor */}
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>{isBn ? 'দোকানের ওয়ারেন্টি ও শর্তাবলী' : 'Shop Warranty & Return Policy Terms'}</span>
                    </label>
                    <span className="text-[10px] text-slate-400">
                      {formData.warrantyPolicy?.length || 0} {isBn ? 'অক্ষর' : 'characters'}
                    </span>
                  </div>

                  {/* Quick Clause Insert Chips */}
                  <div>
                    <span className="text-[11px] font-semibold text-slate-600 block mb-1.5">
                      {isBn ? '১-ক্লিক শর্ত যুক্ত করুন:' : '1-Click Clause Inserters:'}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertClause('7 Days replacement for official manufacturing defects.')
                        }
                        className="text-[10.5px] bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 font-medium px-2.5 py-1 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                      >
                        {isBn ? '+ ৭ দিন রিপ্লেসমেন্ট' : '+ 7 Days Replacement'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertClause('6 Months standard Shop Service Warranty for eligible devices.')
                        }
                        className="text-[10.5px] bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 font-medium px-2.5 py-1 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                      >
                        {isBn ? '+ ৬ মাস সার্ভিস ওয়ারেন্টি' : '+ 6 Months Service Warranty'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertClause(
                            'No warranty for physical damage, broken glass, or water/liquid ingress.'
                          )
                        }
                        className="text-[10.5px] bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 font-medium px-2.5 py-1 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                      >
                        {isBn ? '+ ভাঙা ও পানির ক্ষতি প্রযোজ্য নয়' : '+ Physical & Liquid Exclusion'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertClause(
                            'Original printed invoice and intact IMEI / Serial sticker are mandatory for any claim.'
                          )
                        }
                        className="text-[10.5px] bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 font-medium px-2.5 py-1 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                      >
                        {isBn ? '+ আসল ইনভয়েস আবশ্যক' : '+ Original Invoice Mandatory'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleInsertClause(
                            'Accessories & charging cables carry 1 month replacement warranty if undamaged.'
                          )
                        }
                        className="text-[10.5px] bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-700 font-medium px-2.5 py-1 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                      >
                        {isBn ? '+ এক্সেসরিজ ১ মাস' : '+ Accessories 1 Month'}
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={6}
                    value={formData.warrantyPolicy ?? formData.defaultTerms ?? ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        warrantyPolicy: e.target.value,
                        defaultTerms: e.target.value,
                      })
                    }
                    placeholder={
                      isBn
                        ? 'আপনার দোকানের অফিসিয়াল ওয়ারেন্টি শর্ত, রিটার্ন পলিসি এবং নিয়মাবলী লিখুন...'
                        : "Enter your shop's official warranty terms, return policy, and conditions..."
                    }
                    className="w-full text-xs font-sans rounded-xl border border-slate-300 p-3.5 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900 leading-relaxed shadow-xs"
                  />
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    disabled={saveStatus === 'saving'}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isBn ? 'প্রিন্ট সেটিংস সংরক্ষণ করুন' : 'Save Print Settings'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* CATEGORY 4: WHATSAPP & SHARING SETTINGS                                    */}
          {/* ========================================================================= */}
          {(activeTab === 'whatsapp' || activeTab === 'all') && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {isBn ? 'হোয়াটসঅ্যাপ ও ইনভয়েস শেয়ারিং সেটিংস' : 'WhatsApp & Invoice Sharing Settings'}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {isBn
                        ? 'ইনভয়েস সম্পন্ন হলে WhatsApp এ পাঠানোর সময় ফটো ডাউনলোড ও কপি সেটিংস।'
                        : 'Configure invoice photo sharing, copy-to-clipboard, and WhatsApp sending options.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-4">
                {/* REAL WHATSAPP QR BACKEND LOGIN (NO API, NO DEMO NUMBERS) */}
                <div className="p-4 rounded-xl border-2 border-emerald-300/80 bg-emerald-50/60 space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <QrCode className="w-4 h-4 text-emerald-700" />
                        <span className="text-xs font-black text-emerald-950">
                          {isBn
                            ? 'WhatsApp ব্যাকএন্ড QR লগইন (Smart Connection)'
                            : 'WhatsApp Backend QR Login (Smart Connection)'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 border border-indigo-200">
                          <ShieldCheck className="w-3 h-3" />
                          <span>{isBn ? '১-মুখী সেন্ড অনলি (1-Way)' : 'Strictly 1-Way Send Only'}</span>
                        </span>
                        {waBackendStatus?.status === 'connected' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                            <Wifi className="w-3 h-3" />
                            <span>{isBn ? 'সংযুক্ত (Connected)' : 'Connected'}</span>
                          </span>
                        ) : waBackendStatus?.status === 'qr_ready' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-500 text-white">
                            <span>{isBn ? 'QR স্ক্যানের অপেক্ষায়' : 'Scan QR Now'}</span>
                          </span>
                        ) : waBackendStatus?.status === 'connecting' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-blue-600 text-white">
                            <span>{isBn ? 'সংযোগ হচ্ছে...' : 'Connecting...'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 text-slate-700">
                            <WifiOff className="w-3 h-3" />
                            <span>{isBn ? 'সংযুক্ত নয়' : 'Disconnected'}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-emerald-900 mt-1 leading-relaxed">
                        {isBn
                          ? 'শুধুমাত্র দোকান থেকে কাস্টমারের কাছে ইনভয়েস ছবি ও টেক্সট যাবে — কাস্টমারের কোনো ইনকামিং মেসেজ বা চ্যাট হিস্ট্রি অ্যাপে আসবে না। PC Electron অ্যাপ থেকে Ctrl+P দিলে কোনো পপআপ ছাড়াই প্রিন্ট ও ব্যাকগ্রাউন্ড সেন্ড হবে।'
                          : 'Strictly 1-Way outbound only: invoices go out to customers, and zero incoming chats or history are synced back into the app. Once QR-linked, Ctrl+P on PC prints silently and dispatches PNG + text in the background.'}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      {waBackendStatus?.status !== 'connected' ? (
                        <>
                          {waBackendStatus?.hasSavedCreds ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleWaConnect(false)}
                                disabled={waActionBusy}
                                className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${waActionBusy ? 'animate-spin' : ''}`} />
                                <span>
                                  {isBn ? 'সেভ করা সেশন চালু করুন' : 'Reconnect Saved Session'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleWaConnect(true)}
                                disabled={waActionBusy}
                                className="px-3 py-2 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-300 disabled:opacity-60 text-emerald-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <QrCode className="w-3.5 h-3.5" />
                                <span>{isBn ? 'নতুন QR স্ক্যান' : 'Link New QR'}</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                handleWaConnect(
                                  waBackendStatus?.status === 'qr_ready' ||
                                    waBackendStatus?.status === 'error'
                                )
                              }
                              disabled={waActionBusy}
                              className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${waActionBusy ? 'animate-spin' : ''}`} />
                              <span>
                                {waBackendStatus?.status === 'qr_ready'
                                  ? isBn
                                    ? 'নতুন QR নিন'
                                    : 'Refresh QR'
                                  : isBn
                                  ? 'QR কোড তৈরি করুন'
                                  : 'Generate WhatsApp QR'}
                              </span>
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={handleWaDisconnect}
                          disabled={waActionBusy}
                          className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>{isBn ? 'লগআউট করুন' : 'Disconnect / Logout'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {(waBackendStatus?.updateRequired ||
                    /update required|connection failure|\b405\b|outdated/i.test(waBackendError || '')) && (
                    <div className="p-3 rounded-xl bg-amber-50 border-2 border-amber-300 text-[11.5px] text-amber-950 space-y-1">
                      <div className="font-black flex items-center gap-1.5 text-amber-900">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          {isBn
                            ? 'নতুন WhatsApp আপডেট এসেছে — সার্ভিস আপডেট প্রয়োজন'
                            : 'New WhatsApp Update Detected — Service Update Needed'}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-amber-900">
                        {isBn
                          ? 'WhatsApp নতুন প্রোটোকল আপডেট দেওয়ায় কানেকশন আটকেছে। প্রথমে "QR কোড তৈরি করুন" আবার চেষ্টা করুন; তাতেও ঠিক না হলে কোডে WhatsApp লাইব্রেরি আপডেট করে GitHub-এ push এবং নতুন PC Release দিন।'
                          : 'WhatsApp updated its Web protocol. Try clicking "Generate WhatsApp QR" once first; if it still fails, update the WhatsApp package, push to GitHub, and publish a new PC Release.'}
                      </p>
                    </div>
                  )}

                  {waBackendError && (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-800 flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>{waBackendError}</span>
                    </div>
                  )}

                  {/* Live QR Display Area (Strictly Scoped to effectiveShopId) */}
                  {waBackendStatus?.shopId === effectiveShopId &&
                    waBackendStatus?.status === 'qr_ready' &&
                    waBackendStatus.qrDataUrl && (
                    <div className="bg-white rounded-xl border border-emerald-200 p-4 flex flex-col sm:flex-row items-center gap-4">
                      <img
                        src={waBackendStatus.qrDataUrl}
                        alt="WhatsApp Link QR Code"
                        className="w-48 h-48 rounded-lg border border-slate-200 bg-white p-1 shrink-0"
                      />
                      <div className="space-y-1.5 text-xs text-slate-700">
                        <div className="font-black text-slate-900">
                          {isBn ? 'কিভাবে স্ক্যান করবেন:' : 'How to Connect Your Shop WhatsApp:'}
                          <span className="ml-2 text-[10px] font-mono bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200">
                            Shop: {effectiveShopId}
                          </span>
                        </div>
                        <ol className="list-decimal list-inside space-y-1 text-[11px]">
                          <li>{isBn ? 'আপনার ফোনে WhatsApp অ্যাপ খুলুন।' : 'Open WhatsApp on your phone.'}</li>
                          <li>
                            {isBn
                              ? 'Menu (⋮) অথবা Settings → Linked Devices → Link a Device এ যান।'
                              : 'Go to Menu (⋮) or Settings → Linked Devices → Link a Device.'}
                          </li>
                          <li>
                            {isBn
                              ? 'এই QR কোডটি স্ক্যান করুন — সংযোগ হলে সাথে সাথে সবুজ হবে।'
                              : 'Point your phone camera at this QR code. Status updates automatically.'}
                          </li>
                        </ol>
                      </div>
                    </div>
                  )}

                  {waBackendStatus?.shopId === effectiveShopId &&
                    waBackendStatus?.status === 'connecting' && (
                    <div className="bg-white rounded-xl border border-blue-200 p-4 flex items-center gap-3 text-xs text-blue-900 font-semibold">
                      <span className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
                      <span>
                        {isBn
                          ? 'WhatsApp সার্ভারের সাথে সংযোগ স্থাপন করা হচ্ছে, অনুগ্রহ করে অপেক্ষা করুন...'
                          : 'Connecting to WhatsApp Multi-Device session, please wait...'}
                      </span>
                    </div>
                  )}

                  {waBackendStatus?.shopId === effectiveShopId &&
                    waBackendStatus?.status === 'connected' && (
                    <div className="bg-white rounded-xl border border-emerald-300 p-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        <div className="text-xs">
                          <div className="font-black text-emerald-950">
                            {waBackendStatus.connectedName || 'WhatsApp Linked Device'}
                          </div>
                          <div className="font-mono text-[11px] font-bold text-emerald-700">
                            {waBackendStatus.connectedPhone
                              ? `+${waBackendStatus.connectedPhone}`
                              : 'Active Multi-Device Session'}
                            <span className="ml-2 text-[10px] font-normal text-slate-500">
                              (Isolated Shop: {effectiveShopId})
                            </span>
                          </div>
                        </div>
                      </div>
                      <span className="text-[10.5px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-1 rounded-lg">
                        {isBn ? '✓ শুধুমাত্র এই শপের জন্য সক্রিয়' : '✓ Isolated to This Shop Only'}
                      </span>
                    </div>
                  )}

                  {/* PC Ctrl+P Auto Print + WhatsApp Background Toggle */}
                  <div className="pt-2 border-t border-emerald-200/70 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-bold text-emerald-950">
                        {isBn
                          ? 'PC Ctrl+P অটো প্রিন্ট ও ব্যাকএন্ড WhatsApp সেন্ড'
                          : 'PC Ctrl+P Auto Print & Background WhatsApp Send'}
                      </div>
                      <p className="text-[11px] text-emerald-900 mt-0.5 leading-relaxed">
                        {isBn
                          ? 'পিসি POS-এ Ctrl+P দিলে কাস্টমারের নম্বর লেখা থাকলে প্রিন্টের পাশাপাশি ব্যাকএন্ড দিয়ে সরাসরি WhatsApp মেসেজ ও ইনভয়েস ছবি চলে যাবে; নম্বর না থাকলে শুধু প্রিন্ট হবে (কোনো পপআপ খুলবে না)।'
                          : 'On PC, pressing Ctrl+P prints directly without modal popups and sends the invoice PNG + text via backend WhatsApp if a customer number is entered (prints only if empty). Existing Ctrl+V photo attach stays active.'}
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                      <input
                        type="checkbox"
                        checked={formData.ctrlPAutoPrintAndWhatsApp !== false}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            ctrlPAutoPrintAndWhatsApp: e.target.checked,
                          })
                        }
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>

                  {/* Backend Server Route Info & Optional Custom Server URL */}
                  <div className="pt-2 border-t border-emerald-200/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-emerald-950">
                        {effectiveWaBackend.source === 'electron'
                          ? `✓ Electron Local Engine Active (${effectiveWaBackend.baseUrl})`
                          : effectiveWaBackend.source === 'custom'
                          ? `Custom WhatsApp Engine: ${effectiveWaBackend.baseUrl}`
                          : effectiveWaBackend.source === 'file-fallback'
                          ? `Desktop Local Fallback (${effectiveWaBackend.baseUrl})`
                          : isBn
                          ? 'ব্যাকএন্ড সার্ভার: একই অ্যাপ সার্ভার (Same-Origin)'
                          : 'WhatsApp Engine: Same-Origin App Server'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowCustomWaBackend((v) => !v)}
                        className="text-[10.5px] font-bold text-emerald-800 hover:text-emerald-950 underline cursor-pointer"
                      >
                        {showCustomWaBackend
                          ? isBn
                            ? 'সার্ভার URL লুকান'
                            : 'Hide Server URL'
                          : isBn
                          ? 'কাস্টম সার্ভার URL (ঐচ্ছিক)'
                          : 'Custom Server URL (Optional)'}
                      </button>
                    </div>
                    {showCustomWaBackend && (
                      <div className="bg-white/90 p-3 rounded-xl border border-emerald-200 space-y-1.5">
                        <label className="block text-[10.5px] font-bold text-slate-700">
                          {isBn
                            ? 'WhatsApp ব্যাকএন্ড URL (খালি রাখলে PC Electron অ্যাপ অটো কাজ করবে)'
                            : 'Custom WhatsApp Backend URL (leave blank inside PC Electron App)'}
                        </label>
                        <input
                          type="url"
                          value={formData.whatsappBackendUrl || ''}
                          onChange={(e) =>
                            setFormData({ ...formData, whatsappBackendUrl: e.target.value })
                          }
                          placeholder="http://127.0.0.1:3777"
                          className="w-full text-xs font-mono rounded-lg border border-slate-300 px-3 py-1.5 text-slate-900"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Auto Download Toggle */}
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {isBn ? 'ইনভয়েস ফটো অটো-ডাউনলোড' : 'Invoice Photo Auto-Download'}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            formData.autoDownloadInvoiceOnWhatsApp
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {isBn
                            ? formData.autoDownloadInvoiceOnWhatsApp ? 'চালু (ডাউনলোড সহ)' : 'বন্ধ (ক্লিপবোর্ডে কপি)'
                            : formData.autoDownloadInvoiceOnWhatsApp ? 'Enabled (Download)' : 'Disabled (Clipboard Only)'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                        {isBn
                          ? formData.autoDownloadInvoiceOnWhatsApp
                            ? '✓ চালু আছে: WhatsApp এ ক্লিক করলে ইনভয়েসের A4 ফটো ক্লিপবোর্ডে কপির পাশাপাশি পিসিতে PNG ফাইল হিসেবেও ডাউনলোড হবে।'
                            : '✓ বন্ধ আছে (সুপারিশকৃত): WhatsApp এ ক্লিক করলে ইনভয়েসের A4 ফটো স্বয়ংক্রিয়ভাবে ক্লিপবোর্ডে কপি থাকবে। ব্রাউজার কোনো ফাইল ডাউনলোড করবে না এবং পিসি জ্যাম হবে না; WhatsApp এ গিয়ে শুধু Ctrl + V চাপলেই ইনভয়েসের পূর্ণাঙ্গ A4 ছবি সরাসরি মেসেজের সাথে পেস্ট হয়ে যাবে।'
                          : formData.autoDownloadInvoiceOnWhatsApp
                            ? '✓ Enabled: Clicking WhatsApp copies the invoice A4 photo to clipboard and also downloads a PNG file to your PC.'
                            : '✓ Disabled (Recommended): Clicking WhatsApp automatically copies the A4 invoice image to your clipboard. Simply press Ctrl + V in WhatsApp chat to paste the invoice image without downloading extra files or filling up disk space.'}
                      </p>
                    </div>

                    <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
                      <input
                        type="checkbox"
                        checked={!!formData.autoDownloadInvoiceOnWhatsApp}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            autoDownloadInvoiceOnWhatsApp: e.target.checked,
                          })
                        }
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>
                </div>

                {/* Default WhatsApp Target (PC Desktop App vs Web) */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    {isBn ? 'ডিফল্ট WhatsApp ওপেনিং মাধ্যম:' : 'Default WhatsApp Target:'}
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, whatsAppTargetApp: 'web' })}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        formData.whatsAppTargetApp !== 'desktop'
                          ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      <div className="font-bold text-xs flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <MessageSquare className="w-4 h-4 text-emerald-600" />
                          <span>{isBn ? 'হোয়াটসঅ্যাপ ওয়েব ব্রাউজার' : 'WhatsApp Web (Recommended)'}</span>
                        </div>
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-1.5 py-0.5 rounded-full">
                          {isBn ? '১০০% নির্ভরযোগ্য' : '100% Reliable'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-1">
                        {isBn
                          ? 'ব্রাউজারে সরাসরি web.whatsapp.com চালু করবে। Nativefier ও পিসির জন্য সবচেয়ে মসৃণ।'
                          : 'Opens web.whatsapp.com directly in browser. Most reliable for Nativefier and desktop.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setFormData({ ...formData, whatsAppTargetApp: 'desktop' })}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                        formData.whatsAppTargetApp === 'desktop'
                          ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                      }`}
                    >
                      <div className="font-bold text-xs flex items-center gap-1.5">
                        <Laptop className="w-4 h-4 text-emerald-600" />
                        <span>{isBn ? 'পিসি ডেস্কটপ অ্যাপ' : 'PC Desktop App (Windows App)'}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {isBn
                          ? 'পিসির জন্য ইনস্টল করা WhatsApp অ্যাপ চালু করবে।'
                          : 'Launches installed WhatsApp desktop app on Windows PC.'}
                      </p>
                    </button>
                  </div>
                </div>

                {/* WhatsApp Message Template & Custom Header / Footer */}
                <div className="pt-3 border-t border-slate-200/80 space-y-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-emerald-600" />
                      <span>WhatsApp Invoice Message Template &amp; Custom Notes</span>
                    </h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      The core transaction message is standardized. You can add custom notes before or after the message.
                    </p>
                  </div>

                  {/* Custom Header Note (Before message) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Custom Header Note (Optional - placed before the message)
                    </label>
                    <textarea
                      rows={2}
                      value={formData.whatsappHeader || ''}
                      onChange={(e) => setFormData({ ...formData, whatsappHeader: e.target.value })}
                      placeholder="e.g. Dear Valued Customer, here is your official invoice details:"
                      className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
                    />
                  </div>

                  {/* Core Standard Message Card (Super Admin Editable) */}
                  {(() => {
                    const previewShopName = formData.shopName || 'Quick Line Phone Accessories';
                    const previewCurrency = formData.currency || 'BHD';
                    const sampleDecimals = getCurrencyDecimals(previewCurrency);
                    const sampleAmt = `15.${'0'.repeat(sampleDecimals)} ${previewCurrency}`;
                    const sampleBal = `0.${'0'.repeat(sampleDecimals)} ${previewCurrency}`;
                    const resolvedPreviewTitle =
                      waPreviewType === 'tax'
                        ? 'Tax Invoice'
                        : waPreviewType === 'purchase'
                        ? 'Purchase Invoice'
                        : waPreviewType === 'repair'
                        ? 'Repair Ticket'
                        : waPreviewType === 'sale'
                        ? 'Sale Invoice'
                        : formData.enableVat
                        ? 'Tax Invoice'
                        : 'Sale Invoice';
                    const sampleRecordId =
                      resolvedPreviewTitle === 'Purchase Invoice'
                        ? 'PUR-2026-0001'
                        : resolvedPreviewTitle === 'Repair Ticket'
                        ? 'REP-0001'
                        : 'INV-2026-0001';
                    const corePreviewOnly = formatWhatsAppCoreMessage({
                      template: formData.whatsappCoreTemplate,
                      shopName: previewShopName,
                      transactionTitle: resolvedPreviewTitle,
                      recordId: sampleRecordId,
                      dateLabel: 'Dec 2, 2026',
                      amountLabel: sampleAmt,
                      balanceLabel: sampleBal,
                    });
                    const fullPreviewMessage = formatWhatsAppCoreMessage({
                      template: formData.whatsappCoreTemplate,
                      shopName: previewShopName,
                      transactionTitle: resolvedPreviewTitle,
                      recordId: sampleRecordId,
                      dateLabel: 'Dec 2, 2026',
                      amountLabel: sampleAmt,
                      balanceLabel: sampleBal,
                      settings: {
                        ...formData,
                        whatsappHeader: formData.whatsappHeader,
                        whatsappFooter: formData.whatsappFooter,
                      },
                    });

                    return (
                      <>
                        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-2">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex flex-wrap items-center justify-between gap-2">
                            <span>
                              {isSuperAdmin
                                ? 'Standard Core Transaction Message (Super Admin Editable)'
                                : 'Standard Core Transaction Message (Fixed Format)'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-mono">
                                Core Template
                              </span>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isEditingCoreTemplate && !(formData.whatsappCoreTemplate || '').trim()) {
                                      setFormData((prev) => ({
                                        ...prev,
                                        whatsappCoreTemplate: DEFAULT_WHATSAPP_CORE_TEMPLATE,
                                      }));
                                    }
                                    setIsEditingCoreTemplate((prev) => !prev);
                                  }}
                                  className={`px-2 py-0.5 rounded font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                    isEditingCoreTemplate
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                                      : 'bg-blue-600 text-white hover:bg-blue-500'
                                  }`}
                                >
                                  <Edit3 className="w-2.5 h-2.5" />
                                  <span>{isEditingCoreTemplate ? 'Done' : 'Edit'}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Transaction Type Preview Switcher */}
                          <div className="flex flex-wrap items-center gap-1 text-[10px]">
                            <span className="text-slate-500 font-semibold mr-1">Auto Title Preview:</span>
                            {(
                              [
                                { id: 'auto', label: `Auto (${formData.enableVat ? 'Tax Invoice' : 'Sale Invoice'})` },
                                { id: 'sale', label: 'Sale Invoice' },
                                { id: 'tax', label: 'Tax Invoice (VAT)' },
                                { id: 'purchase', label: 'Purchase Invoice' },
                                { id: 'repair', label: 'Repair Ticket' },
                              ] as const
                            ).map((tab) => (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setWaPreviewType(tab.id)}
                                className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition-colors ${
                                  waPreviewType === tab.id
                                    ? 'bg-slate-800 text-white'
                                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {tab.label}
                              </button>
                            ))}
                          </div>

                          {isSuperAdmin && isEditingCoreTemplate ? (
                            <div className="space-y-2 bg-white p-2.5 rounded-lg border border-blue-200">
                              <textarea
                                rows={10}
                                value={formData.whatsappCoreTemplate ?? DEFAULT_WHATSAPP_CORE_TEMPLATE}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    whatsappCoreTemplate: e.target.value,
                                  })
                                }
                                placeholder={DEFAULT_WHATSAPP_CORE_TEMPLATE}
                                className="w-full font-mono text-[11px] text-slate-800 p-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-slate-50/50"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                                  <span className="font-semibold text-slate-700">Auto Tokens:</span>
                                  {[
                                    '{shop_name}',
                                    '{transaction_title}',
                                    '{invoice_id}',
                                    '{date}',
                                    '{amount}',
                                    '{balance}',
                                  ].map((token) => (
                                    <button
                                      key={token}
                                      type="button"
                                      onClick={() =>
                                        setFormData((prev) => ({
                                          ...prev,
                                          whatsappCoreTemplate: `${
                                            prev.whatsappCoreTemplate ?? DEFAULT_WHATSAPP_CORE_TEMPLATE
                                          }${
                                            (prev.whatsappCoreTemplate ?? DEFAULT_WHATSAPP_CORE_TEMPLATE).endsWith('\n')
                                              ? ''
                                              : ' '
                                          }${token}`,
                                        }))
                                      }
                                      className="px-1.5 py-0.5 rounded bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 font-mono border border-slate-200 cursor-pointer"
                                    >
                                      {token}
                                    </button>
                                  ))}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormData((prev) => ({
                                      ...prev,
                                      whatsappCoreTemplate: DEFAULT_WHATSAPP_CORE_TEMPLATE,
                                    }))
                                  }
                                  className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Reset Default</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <pre className="font-mono text-[11px] text-slate-700 whitespace-pre-wrap bg-white p-2.5 rounded-lg border border-slate-200/80">
                              {corePreviewOnly}
                            </pre>
                          )}
                        </div>

                        {/* Custom Footer Note (After message) */}
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Custom Footer Note (Optional - placed after the message)
                          </label>
                          <textarea
                            rows={2}
                            value={formData.whatsappFooter || ''}
                            onChange={(e) => setFormData({ ...formData, whatsappFooter: e.target.value })}
                            placeholder="e.g. For inquiries or warranty claims, call our hotline: +973 3xxxxxxx"
                            className="w-full text-xs p-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
                          />
                        </div>

                        {/* Live Complete Message Preview */}
                        {(formData.whatsappHeader?.trim() ||
                          formData.whatsappFooter?.trim() ||
                          formData.whatsappCoreTemplate?.trim()) && (
                          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 text-xs space-y-1">
                            <span className="text-[10.5px] font-bold text-emerald-900 block">
                              Live Preview (What customer receives in WhatsApp — {resolvedPreviewTitle}):
                            </span>
                            <pre className="font-mono text-[11px] text-slate-800 whitespace-pre-wrap bg-white p-2.5 rounded-lg border border-emerald-200">
                              {fullPreviewMessage}
                            </pre>
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    disabled={saveStatus === 'saving'}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isBn ? 'শেয়ারিং সেটিংস সংরক্ষণ করুন' : 'Save WhatsApp Settings'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* CATEGORY 5: SYSTEM DISPLAY LANGUAGE                                       */}
          {/* ========================================================================= */}
          {(activeTab === 'language' || activeTab === 'all') && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center">
                    <Languages className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      {isBn ? 'সিস্টেমের ভাষা নির্বাচন' : 'System Display Language'}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {isBn
                        ? 'বাংলা বা ইংরেজি নির্বাচন করে সেভ করুন। সেভ করলে পুরো সিস্টেমে নির্বাচিত ভাষা কার্যকর হবে।'
                        : 'Select English or natural Bangla. When saved, the selected language applies across the entire system.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="p-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setFormData((prev) => ({ ...prev, language: 'bn' }));
                      if (onSetLanguage) onSetLanguage('bn');
                    }}
                    className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex items-center justify-between ${
                      formData.language === 'bn'
                        ? 'border-blue-600 bg-blue-50/90 text-blue-950 ring-2 ring-blue-500/30'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🇧🇩</span>
                      <div>
                        <div className="font-bold text-sm text-slate-900">
                          {isBn ? 'বাংলা (Bangla)' : 'Bangla (Bengali)'}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {isBn
                            ? 'সমস্ত মেনু, বাটন, ইনভয়েস ও ফিচার বাংলায় প্রদর্শিত হবে।'
                            : 'Menus, buttons, invoices, and tools will display in natural Bangla.'}
                        </p>
                      </div>
                    </div>
                    {formData.language === 'bn' && (
                      <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormData((prev) => ({ ...prev, language: 'en' }));
                      if (onSetLanguage) onSetLanguage('en');
                    }}
                    className={`p-4 rounded-xl border text-left cursor-pointer transition-all flex items-center justify-between ${
                      formData.language === 'en'
                        ? 'border-blue-600 bg-blue-50/90 text-blue-950 ring-2 ring-blue-500/30'
                        : 'border-slate-200 hover:border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🇬🇧</span>
                      <div>
                        <div className="font-bold text-sm text-slate-900">English</div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {isBn
                            ? 'সেটিংসসহ পুরো সফটওয়্যার কোনো বাংলা ছাড়া সম্পূর্ণ ইংরেজিতে প্রদর্শিত হবে।'
                            : 'Entire system displays purely in English without any Bengali text.'}
                        </p>
                      </div>
                    </div>
                    {formData.language === 'en' && (
                      <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
                    )}
                  </button>
                </div>

                <div className="pt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    disabled={saveStatus === 'saving'}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-xs cursor-pointer transition-all flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isBn ? 'ভাষা প্রয়োগ ও সংরক্ষণ করুন' : 'Apply & Save Language'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

        </fieldset>

        {/* ========================================================================= */}
        {/* Right Column: Live Print & Invoice Simulation (5 cols)                    */}
        {/* ========================================================================= */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 sticky top-20">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                  {isBn ? 'লাইভ প্রিন্ট প্রিভিউ' : 'Live Print Simulation'}
                </h3>
              </div>

              {/* Toggle Preview Format */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setPreviewTab('thermal')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all flex items-center gap-1 ${
                    previewTab === 'thermal'
                      ? 'bg-white text-blue-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5" />
                  {isBn ? 'থার্মাল POS' : 'Thermal POS'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('a4')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all flex items-center gap-1 ${
                    previewTab === 'a4'
                      ? 'bg-white text-blue-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  {isBn ? 'A4 ইনভয়েস' : 'A4 Invoice'}
                </button>
              </div>
            </div>

            {/* PREVIEW 1: THERMAL RECEIPT SIMULATION */}
            {previewTab === 'thermal' && (
              <div className="bg-slate-100 p-4 rounded-xl flex flex-col items-center gap-2.5">
                <div
                  className="bg-white p-4 rounded shadow border border-slate-300 w-full max-w-[285px] font-mono text-[10px] space-y-2 select-none"
                  style={{
                    color: previewDarkness.textColorHex,
                    fontWeight: previewDarkness.textWeight,
                    WebkitTextStroke: previewDarkness.textStrokeCss,
                  }}
                >
                  {/* Thermal Header: QR ("Scan To Pay") + Logo side-by-side if QR added, else Logo centered */}
                  <div
                    className="text-center pb-2"
                    style={{ borderBottom: `${previewDarkness.dashedBorderPx}px dashed ${previewDarkness.textColorHex}` }}
                  >
                    {formData.paymentQrUrl && formData.paymentQrUrl.trim() ? (
                      <div className="flex items-start justify-center gap-2.5 mb-1.5">
                        <div className="flex flex-col items-center shrink-0">
                          <img
                            src={formData.paymentQrUrl}
                            alt="Payment QR"
                            style={{
                              width: `${Math.min(100, Math.round((formData.paymentQrSizePx || 64) * 0.85))}px`,
                              height: `${Math.min(100, Math.round((formData.paymentQrSizePx || 64) * 0.85))}px`,
                              imageRendering: 'pixelated',
                              filter: previewDarkness.qrFilterCss,
                            }}
                            className="object-contain bg-white"
                          />
                          <span className="text-[8.5px] font-black leading-tight mt-0.5 text-center">
                            {formData.paymentQrLabel?.trim() || 'Scan To Pay'}
                          </span>
                        </div>
                        <img
                          src={formData.logoUrl || '/quick-bill-logo.png'}
                          alt="Shop Logo"
                          style={{
                            width: `${Math.min(96, Math.round((formData.logoSizePx || 48) * 0.85))}px`,
                            height: `${Math.min(96, Math.round((formData.logoSizePx || 48) * 0.85))}px`,
                            filter: previewDarkness.logoFilterCss,
                          }}
                          className="object-contain rounded-md bg-white shrink-0"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    ) : (
                      <img
                        src={formData.logoUrl || '/quick-bill-logo.png'}
                        alt="Shop Logo"
                        style={{
                          width: `${Math.min(96, Math.round((formData.logoSizePx || 48) * 0.85))}px`,
                          height: `${Math.min(96, Math.round((formData.logoSizePx || 48) * 0.85))}px`,
                          filter: previewDarkness.logoFilterCss,
                        }}
                        className="block object-contain rounded-md mx-auto mb-1 bg-white"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <h4
                      className="text-xs uppercase tracking-tight"
                      style={{ fontWeight: previewDarkness.subTextWeight }}
                    >
                      {formData.shopName}
                    </h4>
                    <div className="text-[9px] mt-0.5 flex flex-wrap justify-center gap-x-2">
                      {formData.crNumber && (
                        <span>
                          {countryLabels.regShort}: {formData.crNumber}
                        </span>
                      )}
                      {formData.enableVat && formData.vatAccountNumber && (
                        <span>
                          {countryLabels.taxShort}: {formData.vatAccountNumber}
                        </span>
                      )}
                    </div>
                    <p className="text-[8.5px] mt-0.5 opacity-90">
                      {formData.address || 'Shop Address'}
                    </p>
                    <p className="text-[9px] mt-0.5">TEL: {formData.phone || '—'}</p>
                    {formData.enableVat && (
                      <div
                        className="mt-1 inline-block px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase"
                        style={{ border: `${previewDarkness.borderPx}px solid ${previewDarkness.textColorHex}` }}
                      >
                        {isBD ? 'TAX INVOICE • মূসক চালান' : 'TAX INVOICE • فاتورة ضريبية'}
                      </div>
                    )}
                  </div>

                  {/* Sample Receipt Body */}
                  <div
                    className="space-y-0.5 text-[9.5px] pb-2"
                    style={{ borderBottom: `${previewDarkness.dashedBorderPx}px dashed ${previewDarkness.textColorHex}` }}
                  >
                    <div className="flex justify-between">
                      <span>INVOICE #:</span>
                      <span style={{ fontWeight: previewDarkness.subTextWeight }}>INV-2026-1002</span>
                    </div>
                    <div className="flex justify-between">
                      <span>DATE:</span>
                      <span>10/09/2026 14:35</span>
                    </div>
                    <div className="flex justify-between">
                      <span>PAYMENT:</span>
                      <span>Cash / Card</span>
                    </div>
                  </div>

                  <div
                    className="space-y-1 text-[9.5px] pb-2"
                    style={{ borderBottom: `${previewDarkness.dashedBorderPx}px dashed ${previewDarkness.textColorHex}` }}
                  >
                    <div className="flex justify-between" style={{ fontWeight: previewDarkness.subTextWeight }}>
                      <span>1x iPhone 15 Pro Max 256GB</span>
                      <span>{(isBD ? 145000 : 445).toFixed(currencyDecimals)} {activeCurrency}</span>
                    </div>
                    <div className="text-[8.5px] opacity-85">IMEI: 356984110294821</div>
                  </div>

                  <div
                    className="space-y-0.5 text-[9.5px] pb-2"
                    style={{ borderBottom: `${previewDarkness.dashedBorderPx}px dashed ${previewDarkness.textColorHex}` }}
                  >
                    <div className="flex justify-between">
                      <span>SUBTOTAL:</span>
                      <span>{(isBD ? 126086.96 : 404.545).toFixed(currencyDecimals)} {activeCurrency}</span>
                    </div>
                    {formData.enableVat && (
                      <div className="flex justify-between">
                        <span>VAT ({vatRate}%):</span>
                        <span>{(isBD ? 18913.04 : 40.455).toFixed(currencyDecimals)} {activeCurrency}</span>
                      </div>
                    )}
                    <div
                      className="flex justify-between text-xs pt-1"
                      style={{
                        borderTop: `${previewDarkness.borderPx}px solid ${previewDarkness.textColorHex}`,
                        fontWeight: previewDarkness.subTextWeight,
                      }}
                    >
                      <span>TOTAL PAID:</span>
                      <span>{(isBD ? 145000 : 445).toFixed(currencyDecimals)} {activeCurrency}</span>
                    </div>
                  </div>

                  {/* Live Warranty Clause on Thermal (shown only when policy text is non-empty) */}
                  {(formData.warrantyPolicy ?? '').trim().length > 0 && (
                    <div
                      className="py-1 text-[8.5px] leading-tight text-center space-y-0.5"
                      style={{ borderBottom: `${previewDarkness.dashedBorderPx}px dashed ${previewDarkness.textColorHex}` }}
                    >
                      <p style={{ fontWeight: previewDarkness.subTextWeight }}>*** WARRANTY POLICY ***</p>
                      <p className="whitespace-pre-line line-clamp-4">
                        {formData.warrantyPolicy?.trim()}
                      </p>
                    </div>
                  )}

                  {/* Footer Note */}
                  <div className="text-center pt-1 text-[8px] uppercase">
                    *** {formData.invoiceFooterNote || 'THANK YOU FOR YOUR BUSINESS'} ***
                  </div>

                  {/* Live VAT QR Code Preview */}
                  {formData.enableVat && (
                    <div
                      className="pt-1.5 mt-1 flex flex-col items-center bg-white"
                      style={{ borderTop: `${previewDarkness.dashedBorderPx}px dashed ${previewDarkness.textColorHex}` }}
                    >
                      <span className="text-[7.5px] font-black uppercase mb-1">
                        INVOICE QR • SCAN TO VERIFY
                      </span>
                      <div style={{ filter: previewDarkness.qrFilterCss }}>
                        <VatQrCodeView
                          invoice={{
                            id: 'INV-2026-0042',
                            date: '2026-11-14T10:30:00.000Z',
                            customerName: 'Walk-in Customer',
                            items: [{ productName: 'Samsung S24 Ultra', quantity: 1 }],
                            subtotal: 404.545,
                            discount: 0,
                            tax: +(404.545 * (vatRate / 100)).toFixed(currencyDecimals),
                            total: +(404.545 * (1 + vatRate / 100)).toFixed(currencyDecimals),
                            paidAmount: +(404.545 * (1 + vatRate / 100)).toFixed(currencyDecimals),
                            paymentMethod: isBD ? 'Card' : 'BenefitPay',
                            paymentStatus: 'Paid',
                          }}
                          settings={formData}
                          shopId={effectiveShopId}
                          size={96}
                        />
                      </div>
                      <span className="text-[7px] mt-0.5">
                        {countryLabels.taxMini}: {formData.vatAccountNumber || '—'}
                      </span>
                    </div>
                  )}

                  {/* Extra End Feed Lines Preview */}
                  {(formData.thermalExtraEndLines ?? 0) > 0 && (
                    <div className="mt-1 pt-1 border-t border-dotted border-amber-400/80 text-center">
                      {Array.from({ length: Math.min(20, formData.thermalExtraEndLines ?? 0) }).map((_, lineIdx) => (
                        <div key={lineIdx} className="h-[11px] leading-[11px] text-[7px] text-amber-500/70 font-mono">
                          · feed line {lineIdx + 1} ·
                        </div>
                      ))}
                      <div className="border-t border-dashed border-rose-400 text-[7px] font-bold text-rose-500 pt-0.5 tracking-wider uppercase">
                        ✂ auto-cut here ({formData.thermalExtraEndLines} extra {(formData.thermalExtraEndLines ?? 0) === 1 ? 'line' : 'lines'})
                      </div>
                    </div>
                  )}
                </div>

                <div className="text-[11px] text-slate-600 tabular-nums text-center">
                  Text {previewDarkness.textDarkness}% · Logo {previewDarkness.logoDarkness}%
                  {previewDarkness.logoMonochrome ? ' (B&W' : ' (Color'}
                  {previewDarkness.logoInvert ? ' + Invert)' : ')'} · QR {previewDarkness.qrDarkness}%
                </div>
              </div>
            )}

            {/* PREVIEW 2: A4 INVOICE SHEET SIMULATION */}
            {previewTab === 'a4' && (() => {
              const pal = getInvoiceVisualPalette(
                formData.a4InvoiceTheme,
                formData.a4PrintColorMode === 'bw'
              );
              const curInfo = getCurrencyDisplayInfo(activeCurrency);
              const sampleNet = isBD ? 116363.64 : 377.273;
              const sampleTax = +(sampleNet * (vatRate / 100)).toFixed(currencyDecimals);
              const sampleTotal = +(sampleNet + (formData.enableVat ? sampleTax : 0)).toFixed(currencyDecimals);
              return (
                <div className="bg-slate-100 p-3 rounded-xl flex justify-center">
                  <div className="bg-white text-slate-900 p-3 rounded shadow border border-slate-200 w-full text-[8.5px] space-y-2.5 select-none">
                    {/* A4 Header Card */}
                    <div
                      className="flex justify-between items-start p-2.5 rounded-lg border gap-2"
                      style={{ backgroundColor: pal.headerBg, borderColor: pal.headerBorder }}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {formData.logoUrl && (
                            <img
                              src={formData.logoUrl}
                              alt="Logo"
                              style={{
                                width: `${Math.min(44, Math.max(22, Math.round((formData.logoSizePx || 48) * 0.6)))}px`,
                                height: `${Math.min(44, Math.max(22, Math.round((formData.logoSizePx || 48) * 0.6)))}px`,
                              }}
                              className="rounded object-contain border border-slate-200 p-0.5 bg-white shrink-0"
                              referrerPolicy="no-referrer"
                            />
                          )}
                          <h4
                            className="font-black text-[11px] uppercase truncate"
                            style={{ color: pal.titleColor }}
                          >
                            {formData.shopName || 'YOUR SHOP NAME'}
                          </h4>
                          <span
                            className="px-1.5 py-0.5 rounded bg-white border text-[6.5px] font-bold uppercase shrink-0"
                            style={{ borderColor: pal.badgeBorder, color: pal.badgeText }}
                          >
                            POS ERP
                          </span>
                        </div>
                        {formData.address && (
                          <p className="text-[7px] truncate text-slate-600">
                            {formData.address}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[7px] text-slate-600">
                          {formData.phone && <span>Tel: {formData.phone}</span>}
                          {formData.email && <span>Email: {formData.email}</span>}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-[7px] font-bold" style={{ color: pal.accentText }}>
                          {formData.crNumber && (
                            <span>
                              {countryLabels.regShort}: {formData.crNumber}
                            </span>
                          )}
                          {formData.enableVat && formData.vatAccountNumber && (
                            <span>
                              {countryLabels.taxShort}: {formData.vatAccountNumber}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-2 shrink-0">
                        <div className="text-right space-y-0.5">
                          <span
                            className="inline-block px-2 py-0.5 bg-white border rounded font-black text-[7px] uppercase"
                            style={{ borderColor: pal.badgeBorder, color: pal.badgeText }}
                          >
                            {formData.enableVat
                              ? isBD
                                ? 'TAX INVOICE / মূসক'
                                : 'TAX INVOICE / فاتورة ضريبية'
                              : 'OFFICIAL INVOICE'}
                          </span>
                          <p className="text-[7px] text-slate-600 font-mono">
                            Invoice: <strong className="text-slate-900">INV-2026-0042</strong>
                          </p>
                          <p className="text-[7px] text-slate-500">Date: 2026-11-29</p>
                        </div>
                        {formData.paymentQrUrl && formData.paymentQrUrl.trim() && (
                          <div className="flex flex-col items-center shrink-0 bg-white border border-slate-200 rounded p-1">
                            <img
                              src={formData.paymentQrUrl}
                              alt="Payment QR"
                              style={{
                                width: `${Math.min(44, Math.max(24, Math.round((formData.paymentQrSizePx || 64) * 0.5)))}px`,
                                height: `${Math.min(44, Math.max(24, Math.round((formData.paymentQrSizePx || 64) * 0.5)))}px`,
                                imageRendering: 'pixelated',
                              }}
                              className="object-contain"
                            />
                            <span className="text-[5.5px] font-black text-slate-800 mt-0.5 uppercase">
                              {formData.paymentQrLabel?.trim() || 'SCAN TO PAY'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Customer & Transaction Cards */}
                    <div className="grid grid-cols-2 gap-2">
                      <div
                        className="p-2 rounded border"
                        style={{ backgroundColor: pal.cardBg, borderColor: pal.cardBorder }}
                      >
                        <p className="text-[7px] font-black uppercase" style={{ color: pal.cardLabel }}>
                          BILLED TO / CUSTOMER INFO
                        </p>
                        <p className="text-[8.5px] font-bold text-slate-900 mt-0.5">Walk-in Customer</p>
                        <p className="text-[7px] text-slate-500">Currency: {curInfo.fullName}</p>
                      </div>
                      <div
                        className="p-2 rounded border"
                        style={{ backgroundColor: pal.cardBg, borderColor: pal.cardBorder }}
                      >
                        <p className="text-[7px] font-black uppercase" style={{ color: pal.cardLabel }}>
                          TRANSACTION STATUS
                        </p>
                        <div className="flex justify-between items-center mt-0.5 text-[7px]">
                          <span className="text-slate-500">Status:</span>
                          <span
                            className="px-1.5 py-0.2 rounded-full font-bold border text-[6.5px]"
                            style={{
                              backgroundColor: pal.balanceBg,
                              borderColor: pal.balanceBorder,
                              color: pal.balanceText,
                            }}
                          >
                            FULLY SETTLED
                          </span>
                        </div>
                        <div className="flex justify-between items-center mt-0.5 text-[7px]">
                          <span className="text-slate-500">Payment:</span>
                          <span className="font-bold text-slate-800">Card / BenefitPay</span>
                        </div>
                      </div>
                    </div>

                    {/* Items Table */}
                    <div className="rounded overflow-hidden border" style={{ borderColor: pal.tableBorder }}>
                      <div
                        className="grid grid-cols-12 px-2 py-1 text-[7px] font-bold"
                        style={{ backgroundColor: pal.tableHeaderBg, color: pal.tableHeaderText }}
                      >
                        <span className="col-span-6"># Item Description</span>
                        <span className="col-span-2 text-center">Qty</span>
                        <span className="col-span-4 text-right">Total</span>
                      </div>
                      <div className="grid grid-cols-12 px-2 py-1.5 text-[7.5px] bg-white items-center">
                        <div className="col-span-6">
                          <span className="font-bold text-slate-900 block">Samsung S24 Ultra (512GB)</span>
                          <span
                            className="inline-block mt-0.5 px-1 py-0.2 rounded text-[6px] font-bold"
                            style={{
                              backgroundColor: pal.warrantyBg,
                              color: pal.warrantyText,
                            }}
                          >
                            1 Year Official Warranty • Verified ✓
                          </span>
                        </div>
                        <span className="col-span-2 text-center font-mono">1</span>
                        <span className="col-span-4 text-right font-mono font-bold">
                          {sampleTotal.toFixed(currencyDecimals)} {curInfo.short}
                        </span>
                      </div>
                    </div>

                    {/* Bottom Grid: VAT QR (only when VAT enabled) or Summary + Totals Card */}
                    <div className="grid grid-cols-12 gap-2 items-stretch">
                      <div
                        className="col-span-6 p-2 rounded border flex items-center gap-2"
                        style={{ backgroundColor: pal.cardBg, borderColor: pal.cardBorder }}
                      >
                        {formData.enableVat ? (
                          <>
                            <div className="bg-white p-1 rounded border border-slate-200 shrink-0">
                              <VatQrCodeView
                                invoice={{
                                  id: 'INV-2026-0042',
                                  date: '2026-11-29T10:30:00.000Z',
                                  customerName: 'Walk-in Customer',
                                  items: [{ productName: 'Samsung S24 Ultra', quantity: 1 }],
                                  subtotal: sampleNet,
                                  discount: 0,
                                  tax: sampleTax,
                                  total: sampleTotal,
                                  paidAmount: sampleTotal,
                                  paymentMethod: 'Card',
                                  paymentStatus: 'Paid',
                                }}
                                settings={formData}
                                shopId={effectiveShopId}
                                size={64}
                              />
                            </div>
                            <div className="text-[6.5px] text-slate-600 space-y-0.5 min-w-0">
                              <p className="font-black uppercase" style={{ color: pal.cardLabel }}>
                                VAT VERIFICATION QR
                              </p>
                              <p className="truncate">Ref: INV-2026-0042</p>
                              <p>
                                VAT ({vatRate}%): {sampleTax.toFixed(currencyDecimals)}
                              </p>
                            </div>
                          </>
                        ) : (
                          <div className="text-[6.5px] text-slate-600 space-y-0.5 min-w-0 w-full">
                            <p className="font-black uppercase" style={{ color: pal.cardLabel }}>
                              INVOICE SUMMARY &amp; VERIFICATION
                            </p>
                            <p className="truncate">Ref: INV-2026-0042 • Card</p>
                            <p>Total: {sampleTotal.toFixed(currencyDecimals)} {curInfo.short} (Paid)</p>
                          </div>
                        )}
                      </div>
                      <div
                        className="col-span-6 p-2 rounded border space-y-1"
                        style={{ backgroundColor: pal.totalsBg, borderColor: pal.totalsBorder }}
                      >
                        {formData.enableVat && (
                          <>
                            <div className="flex justify-between text-[7px] text-slate-600">
                              <span>Subtotal (Net):</span>
                              <span className="font-mono">{sampleNet.toFixed(currencyDecimals)} {curInfo.short}</span>
                            </div>
                            <div className="flex justify-between text-[7px] text-slate-600">
                              <span>VAT {vatRate}%:</span>
                              <span className="font-mono">{sampleTax.toFixed(currencyDecimals)} {curInfo.short}</span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-between text-[8.5px] font-black pt-0.5 border-t border-slate-200">
                          <span className="text-slate-900">Grand Total</span>
                          <span className="font-mono" style={{ color: pal.grandTotalColor }}>
                            {sampleTotal.toFixed(currencyDecimals)} {curInfo.short}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Thank You & Signatures */}
                    <div
                      className="rounded-lg border px-2 py-1.5 text-center"
                      style={{ backgroundColor: pal.thankYouBg, borderColor: pal.thankYouBorder }}
                    >
                      <p className="font-bold text-[8px]" style={{ color: pal.thankYouText }}>
                        Thank you for shopping with {formData.shopName || 'our store'}!
                      </p>
                    </div>
                    <div className="flex justify-between items-end pt-1 text-[7px] text-slate-500">
                      <span>Seal: {(formData.shopName || 'SHOP').slice(0, 22)}</span>
                      <span>Customer Sign: ____________</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                {isCloudSynced ? 'Live Sync Active' : 'Offline Ready'}
              </span>
              {canManageSettings && (
                <button
                  type="button"
                  onClick={() => handleSave()}
                  className="font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  {isBn ? 'এখনই প্রয়োগ ও সংরক্ষণ করুন →' : 'Apply & Save Now →'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
