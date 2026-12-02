import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Barcode as BarcodeIcon,
  Printer,
  Copy,
  Check,
  Download,
  RefreshCw,
  Search,
  Sparkles,
  Layers,
  Sliders,
  FileText,
  Package,
  Truck,
  Plus,
  Trash2,
  CheckCircle2,
  Eye,
  Settings2,
  Tag,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { InventoryItem, PurchaseRecord, ShopSettings } from '../types';
import { formatCurrency, sanitizeItemWarranty } from '../utils/helpers';
import { Language } from '../utils/i18n';
import { getShopFirstNameCodePrefix } from '../utils/dedupe';
import { getSilentPrintBridgeInfo, printBarcodeHtmlSmart } from '../utils/silentPrintBridge';
import { isDesktopApp } from '../utils/thermalReceiptPrinter';

export type LabelSizeType =
  | 'thermal-50x25'
  | 'thermal-50x30'
  | 'thermal-40x25'
  | 'thermal-60x40'
  | 'custom'
  | 'a4-sheet';

export interface BatchPrintItem {
  id: string;
  code: string;
  productName: string;
  brand?: string;
  sellPrice: number;
  warranty?: string;
  imei?: string;
  copies: number;
}

interface BarcodeGeneratorPageProps {
  inventory: InventoryItem[];
  settings: ShopSettings;
  purchases?: PurchaseRecord[];
  language?: Language;
  initialPurchaseId?: string;
  initialBatchItems?: BatchPrintItem[];
}

export const BarcodeGeneratorPage: React.FC<BarcodeGeneratorPageProps> = ({
  inventory,
  settings,
  purchases = [],
  language = 'en',
  initialPurchaseId,
  initialBatchItems,
}) => {
  const isBn = language === 'bn';
  // Mode: single item vs batch
  const [activeMode, setActiveMode] = useState<'single' | 'batch'>(
    initialBatchItems && initialBatchItems.length > 0 ? 'batch' : 'single'
  );

  // Single Item State
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [productSearch, setProductSearch] = useState<string>('');
  const [customCode, setCustomCode] = useState<string>(
    () => `${getShopFirstNameCodePrefix(settings?.shopName)}846001290`
  );
  const [customTitle, setCustomTitle] = useState<string>('Wireless Earbuds Pro');
  const [customBrand, setCustomBrand] = useState<string>('Anker');
  const [customPrice, setCustomPrice] = useState<string>('12.500');
  const [customWarranty, setCustomWarranty] = useState<string>('6 Months Warranty');
  const [customImei, setCustomImei] = useState<string>('');
  const [copies, setCopies] = useState<number>(1);
  const [selectedPreviewIndex, setSelectedPreviewIndex] = useState<number>(0);

  // Batch Print Queue
  const [batchItems, setBatchItems] = useState<BatchPrintItem[]>(() =>
    (initialBatchItems || []).map((it) => ({ ...it, sellPrice: Number(it.sellPrice) || 0 }))
  );
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<string>(() => initialPurchaseId || '');

  useEffect(() => {
    if (initialBatchItems && initialBatchItems.length > 0) {
      const sanitized = initialBatchItems.map((it) => ({
        ...it,
        sellPrice: Number(it.sellPrice) || 0,
      }));
      setBatchItems(sanitized);
      setActiveMode('batch');
      setSelectedPreviewIndex(0);

      // Pre-populate single custom fields with the first purchase item so previews and single mode reflect real retail prices
      if (sanitized.length > 0) {
        const first = sanitized[0];
        setCustomCode(first.code || '');
        setCustomTitle(first.productName || '');
        setCustomBrand(first.brand || '');
        setCustomPrice((Number(first.sellPrice) || 0).toFixed(3));
        setCustomWarranty(first.warranty || '');
        setCustomImei(first.imei || '');
        setCopies(first.copies || 1);
      }

      if (initialPurchaseId) setSelectedPurchaseId(initialPurchaseId);
      const totalLabels = sanitized.reduce((acc, it) => acc + (it.copies || 1), 0);
      setNotification(
        language === 'bn'
          ? `✓ ক্রয় চালান থেকে ${sanitized.length}টি পণ্য (${totalLabels}টি লেবেল) বিক্রয় মূল্যসহ বারকোড স্টুডিওতে লোড হয়েছে`
          : `✓ Loaded ${sanitized.length} products (${totalLabels} labels) with sale price into Barcode Studio`
      );
      setTimeout(() => setNotification(null), 4500);
    } else if (initialPurchaseId) {
      handleLoadFromPurchase(initialPurchaseId);
    }
  }, [initialPurchaseId, initialBatchItems]);

  // Label Size Settings
  const [labelSize, setLabelSize] = useState<LabelSizeType>('thermal-50x25');
  const [customWidthMm, setCustomWidthMm] = useState<number>(50);
  const [customHeightMm, setCustomHeightMm] = useState<number>(25);
  const [a4Columns, setA4Columns] = useState<number>(3);

  // Field Toggles
  const [showShopName, setShowShopName] = useState<boolean>(true);
  const [showProductName, setShowProductName] = useState<boolean>(true);
  const [showPrice, setShowPrice] = useState<boolean>(true);
  const [showBarcodeText, setShowBarcodeText] = useState<boolean>(true);
  const [showWarranty, setShowWarranty] = useState<boolean>(true);
  const [showImei, setShowImei] = useState<boolean>(true);

  // Barcode Render Dimensions
  const [barcodeHeightPx, setBarcodeHeightPx] = useState<number>(28);
  const [barcodeWidthScale, setBarcodeWidthScale] = useState<number>(1.2);

  // Notifications
  const [notification, setNotification] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // SVG ref for live preview
  const liveSvgRef = useRef<SVGSVGElement | null>(null);

  // Compute active dimensions in mm
  const activeDimensions = useMemo(() => {
    switch (labelSize) {
      case 'thermal-50x25':
        return { width: 50, height: 25 };
      case 'thermal-50x30':
        return { width: 50, height: 30 };
      case 'thermal-40x25':
        return { width: 40, height: 25 };
      case 'thermal-60x40':
        return { width: 60, height: 40 };
      case 'custom':
        return {
          width: Math.max(20, Math.min(200, customWidthMm || 50)),
          height: Math.max(15, Math.min(200, customHeightMm || 25)),
        };
      case 'a4-sheet':
      default:
        return { width: 210, height: 297 };
    }
  }, [labelSize, customWidthMm, customHeightMm]);

  // Generate random 12-digit store barcode (only once when empty so existing barcodes cannot be overwritten accidentally)
  const handleGenerateRandomCode = () => {
    if (customCode.trim()) return;
    const randomDigits =
      getShopFirstNameCodePrefix(settings?.shopName) +
      Math.floor(100000000 + Math.random() * 900000000).toString();
    setCustomCode(randomDigits);
    setNotification(language === 'bn' ? '✓ নতুন বারকোড তৈরি হয়েছে: ' + randomDigits : '✓ New barcode generated: ' + randomDigits);
    setTimeout(() => setNotification(null), 3000);
  };

  // Filter inventory items for quick selection
  const filteredInventory = useMemo(() => {
    const q = productSearch.toLowerCase().trim();
    if (!q) return inventory.slice(0, 40);
    return inventory.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.brand && item.brand.toLowerCase().includes(q)) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q)) ||
        (item.imeiList && item.imeiList.some((im) => im.toLowerCase().includes(q)))
    ).slice(0, 50);
  }, [inventory, productSearch]);

  // When user selects a product from inventory
  const handleSelectProduct = (item: InventoryItem) => {
    setSelectedProductId(item.id);
    setCustomTitle(item.name);
    setCustomBrand(item.brand || '');
    setCustomPrice(item.sellPrice.toString());
    setCustomWarranty(sanitizeItemWarranty(item.description));
    setCustomCode(item.barcode || item.imeiList?.[0] || item.id);
    // Auto-populate copies to match available inventory stock (e.g. 3 pcs in stock -> 3 copies)
    setCopies(Math.max(1, item.stockQuantity || 1));
    if (item.imeiList && item.imeiList.length > 0) {
      setCustomImei(item.imeiList[0]);
    } else {
      setCustomImei('');
    }
    setNotification(
      language === 'bn'
        ? `✓ "${item.name}" পণ্য নির্বাচন করা হয়েছে (স্টক: ${item.stockQuantity} টি)`
        : `✓ Selected "${item.name}" (${item.stockQuantity} pcs in stock)`
    );
    setTimeout(() => setNotification(null), 3000);
  };

  // Compute preview item for the live sticker simulation
  const previewItem = useMemo(() => {
    if (activeMode === 'batch' && batchItems.length > 0) {
      const validIdx = Math.min(Math.max(0, selectedPreviewIndex), batchItems.length - 1);
      const item = batchItems[validIdx];
      return {
        code: item.code || '1234567890',
        productName: item.productName || 'Product Name',
        brand: item.brand || undefined,
        sellPrice: (Number(item.sellPrice) || 0).toFixed(3),
        warranty: item.warranty || undefined,
        imei: item.imei || undefined,
      };
    }
    return {
      code: customCode.trim() || '1234567890',
      productName: customTitle.trim() || 'Product Name',
      brand: customBrand.trim() || undefined,
      sellPrice: (parseFloat(customPrice) || 0).toFixed(3),
      warranty: customWarranty.trim() || undefined,
      imei: customImei.trim() || undefined,
    };
  }, [
    activeMode,
    batchItems,
    selectedPreviewIndex,
    customCode,
    customTitle,
    customBrand,
    customPrice,
    customWarranty,
    customImei,
  ]);

  // Live Barcode SVG Rendering
  useEffect(() => {
    if (!liveSvgRef.current) return;
    const code = previewItem.code.trim() || '123456789012';

    try {
      liveSvgRef.current.innerHTML = '';
      JsBarcode(liveSvgRef.current, code, {
        format: 'CODE128',
        width: barcodeWidthScale,
        height: barcodeHeightPx,
        displayValue: false, // We render human-readable digits manually for high precision
        margin: 0,
        background: 'transparent',
        lineColor: '#000000',
      });
    } catch (err) {
      console.warn('JsBarcode render error in preview:', err);
    }
  }, [previewItem.code, barcodeHeightPx, barcodeWidthScale]);

  // Copy Barcode Code
  const handleCopyCode = () => {
    const codeToCopy = previewItem.code || customCode;
    if (!codeToCopy) return;
    navigator.clipboard.writeText(codeToCopy).then(() => {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    });
  };

  // Add Current Single Item to Batch Queue
  const handleAddToBatch = () => {
    const newItem: BatchPrintItem = {
      id: `batch-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      code: customCode.trim() || '1234567890',
      productName: customTitle.trim() || 'Custom Product',
      brand: customBrand.trim() || undefined,
      sellPrice: parseFloat(customPrice) || 0,
      warranty: customWarranty.trim() || undefined,
      imei: customImei.trim() || undefined,
      copies: Math.max(1, copies),
    };
    setBatchItems((prev) => [...prev, newItem]);
    setNotification(language === 'bn' ? '✓ প্রিন্ট কিউতে যোগ করা হয়েছে' : '✓ Added to print queue');
    setTimeout(() => setNotification(null), 3000);
  };

  // Load items from selected purchase record
  const handleLoadFromPurchase = (purchaseId: string) => {
    setSelectedPurchaseId(purchaseId);
    if (!purchaseId) return;
    const purchase = purchases.find((p) => p.id === purchaseId);
    if (!purchase) return;

    const newBatch: BatchPrintItem[] = [];
    purchase.items.forEach((pItem, idx) => {
      if (pItem.imeis && pItem.imeis.length > 0) {
        pItem.imeis.forEach((im, imIdx) => {
          newBatch.push({
            id: `pur-${purchase.id}-${idx}-${imIdx}`,
            code: im,
            productName: pItem.productName,
            brand: pItem.brand,
            sellPrice: Number(pItem.sellPrice) || Number(pItem.buyPrice) || 0,
            warranty: sanitizeItemWarranty(pItem.warranty),
            imei: im,
            copies: 1,
          });
        });
      } else {
        newBatch.push({
          id: `pur-${purchase.id}-${idx}`,
          code: pItem.productId || `PUR-${purchase.id.slice(-4)}-${idx + 1}`,
          productName: pItem.productName,
          brand: pItem.brand,
          sellPrice: Number(pItem.sellPrice) || Number(pItem.buyPrice) || 0,
          warranty: sanitizeItemWarranty(pItem.warranty),
          copies: pItem.quantity || 1,
        });
      }
    });

    setBatchItems(newBatch);
    setActiveMode('batch');
    setSelectedPreviewIndex(0);

    if (newBatch.length > 0) {
      const first = newBatch[0];
      setCustomCode(first.code || '');
      setCustomTitle(first.productName || '');
      setCustomBrand(first.brand || '');
      setCustomPrice((Number(first.sellPrice) || 0).toFixed(3));
      setCustomWarranty(first.warranty || '');
      setCustomImei(first.imei || '');
      setCopies(first.copies || 1);
    }

    setNotification(
      language === 'bn'
        ? `✓ ক্রয় চালান #${purchase.id} থেকে ${newBatch.length}টি লেবেল বিক্রয় মূল্যসহ লোড করা হয়েছে`
        : `✓ Loaded ${newBatch.length} labels with sale price from Purchase #${purchase.id}`
    );
    setTimeout(() => setNotification(null), 4000);
  };

  // Prepare items for printing
  const itemsToPrint: BatchPrintItem[] = useMemo(() => {
    if (activeMode === 'single') {
      return [
        {
          id: 'single-item',
          code: customCode.trim() || '1234567890',
          productName: customTitle.trim() || 'Product Name',
          brand: customBrand.trim() || undefined,
          sellPrice: parseFloat(customPrice) || 0,
          warranty: customWarranty.trim() || undefined,
          imei: customImei.trim() || undefined,
          copies: Math.max(1, copies),
        },
      ];
    }
    return batchItems;
  }, [
    activeMode,
    customCode,
    customTitle,
    customBrand,
    customPrice,
    customWarranty,
    customImei,
    copies,
    batchItems,
  ]);

  // Flattened stickers based on copies count
  const flattenedStickers = useMemo(() => {
    const list: BatchPrintItem[] = [];
    itemsToPrint.forEach((it) => {
      const copyCount = Math.max(1, it.copies || 1);
      for (let i = 0; i < copyCount; i++) {
        list.push(it);
      }
    });
    return list;
  }, [itemsToPrint]);

  // Helper: Synchronous inline vector SVG barcode generation (100% offline, 0 CDN script dependencies)
  const generateStickerSvgString = (code: string, scale: number = 1.15, height: number = 22): string => {
    try {
      const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const safeCode = (code || '').trim() || '100000000000';
      JsBarcode(svgNode, safeCode, {
        format: 'CODE128',
        width: scale,
        height: height,
        displayValue: false,
        margin: 0,
        background: 'transparent',
        lineColor: '#000000',
      });
      return svgNode.outerHTML;
    } catch {
      try {
        const svgNode = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        const sanitized = code.replace(/[^A-Za-z0-9]/g, '') || '00000000';
        JsBarcode(svgNode, sanitized, {
          format: 'CODE128',
          width: scale,
          height: height,
          displayValue: false,
          margin: 0,
          background: 'transparent',
          lineColor: '#000000',
        });
        return svgNode.outerHTML;
      } catch {
        return `<div style="font-family:monospace;font-size:8px;font-weight:bold;text-align:center;">*${code}*</div>`;
      }
    }
  };

  // Direct High-Performance Print via Electron Silent Barcode Printer (or hidden iframe on web)
  const handlePrint = async () => {
    if (flattenedStickers.length === 0) {
      setNotification(
        language === 'bn' ? 'প্রিন্ট করার মতো কোনো লেবেল নেই।' : 'No labels to print.'
      );
      setTimeout(() => setNotification(null), 4000);
      return;
    }

    const isThermal = labelSize !== 'a4-sheet';
    const widthMm = activeDimensions.width;
    const heightMm = activeDimensions.height;
    const bridgeInfo = getSilentPrintBridgeInfo();
    const useElectronBarcode =
      settings.silentPrintEnabled !== false && (bridgeInfo.hasSilentBridge || isDesktopApp());

    const escapeHtml = (text: string = '') =>
      String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');

    // SVG Barcode Dimensions adapted to sticker height
    const barcodeSvgHeight = heightMm <= 25 ? 16 : heightMm <= 30 ? 22 : 30;
    const barcodeSvgScale = Math.min(1.2, Math.max(0.85, widthMm / 46));

    // Generate HTML for stickers matching Photo 2 (Quick Bill -> Product Title -> SKU -> Barcode -> Number -> BD Price)
    const stickerHtml = flattenedStickers
      .map((item, index) => {
        const svgString = generateStickerSvgString(item.code, barcodeSvgScale, barcodeSvgHeight);
        const formattedPrice = `BD ${(Number(item.sellPrice) || 0).toFixed(3)}`;
        const codeLabel = item.imei ? 'IMEI' : 'SKU';

        return `
          <div class="barcode-label-box" id="label-box-${index}">
            <div class="top-section">
              ${
                showShopName
                  ? `<div class="shop-name">${escapeHtml(settings.shopName || 'Quick Bill')}</div>`
                  : ''
              }
              ${
                showProductName
                  ? `<div class="product-title" title="${escapeHtml(item.productName)}">${escapeHtml(item.productName)}</div>`
                  : ''
              }
              ${
                showBarcodeText
                  ? `<div class="sku-line">${escapeHtml(codeLabel)}: ${escapeHtml(item.code)}</div>`
                  : ''
              }
            </div>

            <div class="barcode-middle">
              <div class="barcode-svg-container">
                ${svgString}
              </div>
              <div class="barcode-code-text">${escapeHtml(item.code)}</div>
            </div>

            <div class="label-footer">
              ${showPrice ? `<div class="price-val">${formattedPrice}</div>` : ''}
            </div>
          </div>
        `;
      })
      .join('');

    const fullHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Barcode Labels - ${escapeHtml(settings.shopName || 'Quick Bill')}</title>
        <meta charset="utf-8" />
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          @page {
            size: ${isThermal ? `${widthMm}mm ${heightMm}mm` : 'A4 portrait'};
            margin: 0mm !important;
          }
          html, body {
            width: ${isThermal ? `${widthMm}mm` : '100%'} !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif !important;
            font-size: 0 !important;
            line-height: 0 !important;
          }

          ${
            isThermal
              ? `
              body {
                display: block;
                width: ${widthMm}mm !important;
                background: #ffffff !important;
              }
              .barcode-label-box {
                width: ${widthMm}mm !important;
                height: calc(${heightMm}mm - 1.2mm) !important;
                max-width: ${widthMm}mm !important;
                max-height: calc(${heightMm}mm - 1.2mm) !important;
                box-sizing: border-box !important;
                margin: 0 auto !important;
                padding: 0.4mm 1.5mm 0.3mm 1.5mm !important;
                display: flex !important;
                flex-direction: column !important;
                justify-content: space-between !important;
                align-items: center !important;
                text-align: center !important;
                overflow: hidden !important;
                background: #ffffff !important;
                page-break-after: always !important;
                break-after: page !important;
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
              .barcode-label-box:last-child {
                page-break-after: avoid !important;
                break-after: avoid !important;
              }
              `
              : `
              body {
                display: grid;
                grid-template-columns: repeat(${a4Columns}, 1fr);
                gap: 2.5mm;
                padding: 3mm;
                background: #ffffff;
                font-size: 12px !important;
                line-height: normal !important;
              }
              .barcode-label-box {
                border: 0.2mm dashed #888;
                border-radius: 1.2mm;
                padding: 1.5mm 2mm;
                display: flex;
                flex-direction: column;
                justify-content: space-between;
                min-height: ${heightMm <= 25 ? '26mm' : '32mm'};
                box-sizing: border-box;
                page-break-inside: avoid;
                break-inside: avoid;
                text-align: center;
                background: #ffffff;
                overflow: hidden;
              }
              `
          }

          .top-section {
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            overflow: hidden;
            width: 100%;
            line-height: 1;
          }

          .shop-name {
            font-size: ${heightMm <= 25 ? '6.8pt' : '8.2pt'};
            font-weight: 900;
            letter-spacing: 0.2px;
            text-transform: uppercase;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.05;
            text-align: center;
            color: #000;
            margin: 0;
          }

          .product-title {
            font-size: ${heightMm <= 25 ? '6.2pt' : '7.2pt'};
            font-weight: 700;
            line-height: 1.05;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            color: #000;
            text-align: center;
            max-width: 98%;
            margin-top: 0.2mm;
          }

          .sku-line {
            font-family: Arial, monospace;
            font-size: ${heightMm <= 25 ? '5.5pt' : '6.5pt'};
            font-weight: 800;
            color: #000;
            text-align: center;
            line-height: 1;
            margin-top: 0.2mm;
            letter-spacing: 0.2px;
            white-space: nowrap;
          }

          .barcode-middle {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            overflow: hidden;
            margin: 0.1mm auto;
            width: 96%;
          }

          .barcode-svg-container {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            overflow: hidden;
          }

          .barcode-svg-container svg {
            width: 100% !important;
            max-width: 95% !important;
            height: ${heightMm <= 25 ? '4.8mm' : heightMm <= 30 ? '6.5mm' : '9mm'} !important;
            display: block;
            margin: 0 auto;
          }

          .barcode-code-text {
            font-family: Arial, monospace;
            font-size: ${heightMm <= 25 ? '5.8pt' : '6.8pt'};
            font-weight: 900;
            letter-spacing: 0.8px;
            line-height: 1;
            margin-top: 0.2mm;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            text-align: center;
            color: #000;
          }

          .label-footer {
            display: flex;
            align-items: center;
            justify-content: center;
            width: 100%;
            text-align: center;
          }

          .price-val {
            font-family: Arial, -apple-system, sans-serif;
            font-weight: 900;
            font-size: ${heightMm <= 25 ? '8.5pt' : '10pt'};
            white-space: nowrap;
            text-align: center;
            letter-spacing: 0.2px;
            color: #000;
            line-height: 1;
            margin-top: 0.2mm;
            display: block;
          }
        </style>
      </head>
      <body>
        ${stickerHtml}
      </body>
      </html>
    `;

    if (useElectronBarcode) {
      const res = await printBarcodeHtmlSmart(fullHtml, settings, {
        isThermalLabel: isThermal,
        widthMm,
        heightMm,
        jobTitle: `Barcode Labels - ${settings.shopName || 'Quick Bill'}`,
        strictNoPopup: true,
      });
      if (res.printed) {
        setNotification(
          isBn
            ? `✓ বারকোড স্টিকার (${res.printerUsed || 'Barcode Printer'})-এ প্রিন্ট হয়েছে`
            : `✓ Barcode labels sent silently to ${res.printerUsed || 'Barcode Printer'}`
        );
      } else {
        setNotification(
          isBn
            ? `⚠ বারকোড প্রিন্টার পাওয়া যায়নি: ${res.error || 'সেটিংস চেক করুন'}`
            : `⚠ Barcode Printer Warning: ${res.error || 'Printer not connected'}`
        );
      }
      setTimeout(() => setNotification(null), 5000);
      return;
    }

    const existingFrame = document.getElementById('barcode-isolated-print-frame');
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'barcode-isolated-print-frame';
    iframe.style.position = 'fixed';
    iframe.style.top = '-9999px';
    iframe.style.left = '-9999px';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      window.print();
      return;
    }

    doc.open();
    doc.write(fullHtml);
    doc.close();

    // Give browser 200ms to render inline SVG vector nodes then trigger print
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error('Print iframe error:', err);
        window.print();
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 5000);
      }
    }, 200);
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Toast Notification */}
      {notification && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-3 shadow-xs animate-in fade-in">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{notification}</span>
          </div>
          <button
            onClick={() => setNotification(null)}
            className="text-emerald-600 hover:text-emerald-800 text-xs font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Main Studio Header */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 shadow-sm border border-slate-200">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 rounded-2xl bg-yellow-50 text-yellow-600 border border-yellow-200 shadow-xs">
              <BarcodeIcon className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                  {language === 'bn'
                    ? 'বারকোড ও স্টিকার প্রিন্টার স্টুডিও'
                    : 'Barcode & Sticker Studio'}
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-yellow-400 text-yellow-950 uppercase tracking-wider">
                  PRO
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {language === 'bn'
                  ? 'থার্মাল প্রিন্টার (50×25mm, 40×25mm, কাস্টম মাপ mm) এবং A4 পেপারে পেশাদার বারকোড লেবেল তৈরি ও প্রিন্ট করুন'
                  : 'Design and print professional barcode labels for thermal printers (50×25mm, 40×25mm, custom mm) and A4 paper'}
              </p>
            </div>
          </div>

          {/* Quick Print Action */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={handlePrint}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/30 transition-all cursor-pointer hover:shadow"
            >
              <Printer className="w-4 h-4" />
              <span>
                {language === 'bn'
                  ? `প্রিন্ট করুন (${flattenedStickers.length} টি লেবেল)`
                  : `Print (${flattenedStickers.length} Labels)`}
              </span>
            </button>
          </div>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveMode('single')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeMode === 'single'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Tag className="w-3.5 h-3.5" />
              <span>{language === 'bn' ? 'একক পণ্য / কাস্টম লেবেল' : 'Single / Custom Label'}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveMode('batch')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeMode === 'batch'
                  ? 'bg-white text-blue-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>
                {language === 'bn' ? 'বাল্ক ও পারচেজ ব্যাচ প্রিন্ট' : 'Batch / Purchase Labels'}
              </span>
              {batchItems.length > 0 && (
                <span className="px-1.5 py-0.2 bg-blue-600 text-white rounded-full text-[10px]">
                  {batchItems.length}
                </span>
              )}
            </button>
          </div>

          <div className="text-xs text-slate-500 font-medium flex items-center gap-2">
            <span>{isBn ? 'দোকান:' : 'Shop:'} <strong>{settings.shopName}</strong></span>
            <span>•</span>
            <span>{isBn ? 'মুদ্রা:' : 'Currency:'} <strong>{settings.currency}</strong></span>
          </div>
        </div>
      </div>

      {/* Main Studio Grid: Left Config Panel, Right Live Sticker Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (7 cols): Configuration & Inputs */}
        <div className="lg:col-span-7 space-y-5">
          {/* SECTION 1: Label Size & Paper Dimensions */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-blue-600" />
                <span>{language === 'bn' ? '১. স্টিকার সাইজ ও পরিমাপ নির্ধারণ' : '1. Label Size & Paper Dimensions'}</span>
              </h3>
              <span className="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                {activeDimensions.width} × {activeDimensions.height} mm
              </span>
            </div>

            {/* Preset Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setLabelSize('thermal-50x25')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  labelSize === 'thermal-50x25'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-950 ring-2 ring-blue-500/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className="font-bold text-xs flex items-center justify-between">
                  <span>50 × 25 mm</span>
                  <span className="text-[10px] px-1.5 py-0.5 bg-emerald-100 text-emerald-800 rounded font-semibold">
                    {isBn ? 'সুপারিশকৃত' : 'Recommended'}
                  </span>
                </div>
                <div className="text-[10.5px] text-slate-500 mt-0.5">{isBn ? 'স্ট্যান্ডার্ড থার্মাল স্টিকার' : 'Standard Thermal Sticker'}</div>
              </button>

              <button
                type="button"
                onClick={() => setLabelSize('thermal-50x30')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  labelSize === 'thermal-50x30'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-950 ring-2 ring-blue-500/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className="font-bold text-xs">50 × 30 mm</div>
                <div className="text-[10.5px] text-slate-500 mt-0.5">{isBn ? 'মিডিয়াম থার্মাল লেবেল' : 'Medium Thermal Label'}</div>
              </button>

              <button
                type="button"
                onClick={() => setLabelSize('thermal-40x25')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  labelSize === 'thermal-40x25'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-950 ring-2 ring-blue-500/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className="font-bold text-xs">40 × 25 mm</div>
                <div className="text-[10.5px] text-slate-500 mt-0.5">{isBn ? 'ছোট কম্প্যাক্ট স্টিকার' : 'Small Compact Sticker'}</div>
              </button>

              <button
                type="button"
                onClick={() => setLabelSize('thermal-60x40')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  labelSize === 'thermal-60x40'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-950 ring-2 ring-blue-500/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className="font-bold text-xs">60 × 40 mm</div>
                <div className="text-[10.5px] text-slate-500 mt-0.5">{isBn ? 'লার্জ বক্স লেবেল' : 'Large Box Label'}</div>
              </button>

              <button
                type="button"
                onClick={() => setLabelSize('custom')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  labelSize === 'custom'
                    ? 'border-amber-600 bg-amber-50/70 text-amber-950 ring-2 ring-amber-500/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className="font-bold text-xs flex items-center gap-1">
                  <Sliders className="w-3.5 h-3.5 text-amber-600" />
                  <span>{isBn ? 'কাস্টম সাইজ' : 'Custom Size (mm)'}</span>
                </div>
                <div className="text-[10.5px] text-slate-500 mt-0.5">{isBn ? 'ইচ্ছামত মাপ' : 'Custom Dimensions'}</div>
              </button>

              <button
                type="button"
                onClick={() => setLabelSize('a4-sheet')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                  labelSize === 'a4-sheet'
                    ? 'border-indigo-600 bg-indigo-50/70 text-indigo-950 ring-2 ring-indigo-500/30'
                    : 'border-slate-200 hover:border-slate-300 bg-slate-50/50 text-slate-700'
                }`}
              >
                <div className="font-bold text-xs flex items-center gap-1">
                  <FileText className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{isBn ? 'A4 পেপার শিট' : 'A4 Sheet'}</span>
                </div>
                <div className="text-[10.5px] text-slate-500 mt-0.5">{isBn ? 'লেজার বা সাধারণ প্রিন্টারে' : 'Standard/Laser Printer'}</div>
              </button>
            </div>

            {/* Custom mm inputs (when custom is selected) */}
            {labelSize === 'custom' && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-3 animate-in fade-in">
                <div className="flex items-center justify-between text-xs font-bold text-amber-950">
                  <span>{isBn ? 'কাস্টম মিলিমিটার পরিমাপ:' : 'Custom Millimeter Dimensions:'}</span>
                  <span className="font-mono text-amber-700">{customWidthMm}mm × {customHeightMm}mm</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'প্রস্থ (মিমি):' : 'Width (mm):'}
                    </label>
                    <input
                      type="number"
                      min="20"
                      max="150"
                      value={customWidthMm}
                      onChange={(e) => setCustomWidthMm(parseInt(e.target.value) || 50)}
                      className="w-full text-xs font-mono font-bold bg-white border border-amber-300 rounded-lg px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'উচ্চতা (মিমি):' : 'Height (mm):'}
                    </label>
                    <input
                      type="number"
                      min="15"
                      max="150"
                      value={customHeightMm}
                      onChange={(e) => setCustomHeightMm(parseInt(e.target.value) || 25)}
                      className="w-full text-xs font-mono font-bold bg-white border border-amber-300 rounded-lg px-3 py-2"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* A4 Sheet Columns (when a4-sheet is selected) */}
            {labelSize === 'a4-sheet' && (
              <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2 animate-in fade-in">
                <div className="flex items-center justify-between text-xs font-bold text-indigo-950">
                  <span>{isBn ? 'A4 পেপারে কলাম সংখ্যা:' : 'Columns per A4 Page:'}</span>
                </div>
                <div className="flex items-center gap-2">
                  {[2, 3, 4, 5].map((cols) => (
                    <button
                      key={cols}
                      type="button"
                      onClick={() => setA4Columns(cols)}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        a4Columns === cols
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-white text-indigo-900 border border-indigo-200 hover:bg-indigo-100'
                      }`}
                    >
                      {cols} {isBn ? `কলাম (${cols * 8} টি/পৃষ্ঠা)` : `Cols (${cols * 8}/page)`}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* SECTION 2: Content Fields (Single vs Batch) */}
          {activeMode === 'single' ? (
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <Tag className="w-4 h-4 text-emerald-600" />
                  <span>{language === 'bn' ? '২. পণ্যের তথ্য ও বারকোড কোড' : '2. Product Information & Code'}</span>
                </h3>

                <button
                  type="button"
                  disabled={Boolean(customCode.trim())}
                  onClick={handleGenerateRandomCode}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 border rounded-lg text-xs font-bold transition-colors ${
                    customCode.trim()
                      ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                      : 'bg-yellow-50 hover:bg-yellow-100 text-yellow-800 border-yellow-200 cursor-pointer'
                  }`}
                  title={
                    customCode.trim()
                      ? isBn
                        ? 'বারকোড একবার সেট হয়ে গেছে — অটো পরিবর্তন বন্ধ (ম্যানুয়ালি বক্সে এডিট করা যাবে)'
                        : 'Barcode already set — auto-generate locked (edit manually below if needed)'
                      : isBn
                      ? 'ইউনিক ১২-সংখ্যার কোড তৈরি করুন'
                      : 'Generate unique 12-digit code'
                  }
                >
                  {customCode.trim() ? (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>{isBn ? 'কোড সেট আছে' : 'Code Set'}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-yellow-600" />
                      <span>{isBn ? '🎲 অটো কোড তৈরি' : '🎲 Auto Code'}</span>
                    </>
                  )}
                </button>
              </div>

              {/* Quick Select from Inventory Dropdown */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'ইনভেন্টরি থেকে পণ্য নির্বাচন করুন:' : 'Select Product from Inventory:'}
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder={isBn ? 'পণ্য খুঁজুন (নাম, ব্র্যান্ড, বারকোড, বা IMEI দিয়ে)...' : 'Search product (name, brand, barcode, IMEI)...'}
                    className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-slate-900"
                  />
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                </div>

                {productSearch.trim() && filteredInventory.length > 0 && (
                  <div className="mt-1 max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg divide-y divide-slate-100 z-20 relative">
                    {filteredInventory.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          handleSelectProduct(item);
                          setProductSearch('');
                        }}
                        className="w-full px-3 py-2 text-left hover:bg-blue-50/70 transition-colors cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-800">{item.name}</div>
                          <div className="text-[10.5px] text-slate-500">
                            {item.brand} • {isBn ? 'স্টক' : 'Stock'}: {item.stockQuantity} • {isBn ? 'কোড' : 'Code'}: {item.barcode || item.id}
                          </div>
                        </div>
                        <div className="text-xs font-mono font-bold text-blue-700">
                          {formatCurrency(item.sellPrice, settings.currency)}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Input Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'বারকোড কোড / এসকেইউ:' : 'Barcode Value / SKU:'}
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={customCode}
                      onChange={(e) => setCustomCode(e.target.value)}
                      placeholder="e.g. 123456789012"
                      className="flex-1 text-xs font-mono font-bold bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                      title="Copy code"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? `বিক্রয় মূল্য (${settings.currency}):` : `Sell Price (${settings.currency}):`}
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="0.000"
                    className="w-full text-xs font-mono font-bold bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'পণ্যের নাম:' : 'Product Name / Title:'}
                  </label>
                  <input
                    type="text"
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="e.g. Samsung Galaxy S24 Ultra"
                    className="w-full text-xs font-semibold bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ব্র্যান্ড / মডেল:' : 'Brand / Model:'}
                  </label>
                  <input
                    type="text"
                    value={customBrand}
                    onChange={(e) => setCustomBrand(e.target.value)}
                    placeholder="e.g. Samsung"
                    className="w-full text-xs bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'ওয়ারেন্টি নোট:' : 'Warranty Note:'}
                  </label>
                  <input
                    type="text"
                    value={customWarranty}
                    onChange={(e) => setCustomWarranty(e.target.value)}
                    placeholder="e.g. 1 Year Official Warranty"
                    className="w-full text-xs bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'আইএমইআই / সিরিয়াল (ঐচ্ছিক):' : 'IMEI / Serial Number (Optional):'}
                  </label>
                  <input
                    type="text"
                    value={customImei}
                    onChange={(e) => setCustomImei(e.target.value)}
                    placeholder="e.g. 356891234567890"
                    className="w-full text-xs font-mono bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900"
                  />
                </div>
              </div>

              {/* Number of Copies */}
              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-700">{isBn ? 'প্রিন্ট কপি সংখ্যা:' : 'Print Copies:'}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCopies((prev) => Math.max(1, prev - 1))}
                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center border border-slate-300 cursor-pointer transition-all"
                      title="Decrease 1 copy"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={copies}
                      onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-14 text-center text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg py-1 text-slate-900 focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setCopies((prev) => prev + 1)}
                      className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center border border-slate-300 cursor-pointer transition-all"
                      title="Increase 1 copy"
                    >
                      +
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 5, 10].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setCopies(num)}
                        className={`w-6 h-6 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                          copies === num
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {num}
                      </button>
                    ))}

                    {(() => {
                      const selItem = inventory.find((it) => it.id === selectedProductId);
                      if (selItem && selItem.stockQuantity > 0) {
                        return (
                          <button
                            type="button"
                            onClick={() => setCopies(Math.max(1, selItem.stockQuantity))}
                            className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 transition-colors cursor-pointer flex items-center gap-1 shadow-xs ml-1"
                            title={`Reset copies to available inventory stock (${selItem.stockQuantity} pcs)`}
                          >
                            📦 Stock: {selItem.stockQuantity}
                          </button>
                        );
                      }
                      return null;
                    })()}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAddToBatch}
                  className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ml-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'কিউতে যোগ করুন' : 'Add to Batch'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* BATCH PRINTING MODE */
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  <span>{language === 'bn' ? '২. ব্যাচ ও পারচেজ লেবেল কিউ' : '2. Batch & Purchase Label Queue'}</span>
                </h3>

                {batchItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setBatchItems([])}
                    className="text-xs text-rose-600 hover:text-rose-800 font-bold cursor-pointer"
                  >
                    {isBn ? 'কিউ খালি করুন' : 'Clear Queue'}
                  </button>
                )}
              </div>

              {/* Load from Purchase Record Dropdown */}
              {purchases.length > 0 && (
                <div className="p-3.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                    <Truck className="w-4 h-4 text-emerald-700" />
                    <span>{isBn ? 'সাম্প্রতিক ক্রয় চালান থেকে লেবেল লোড করুন:' : 'Load labels from recent purchase:'}</span>
                  </div>
                  <select
                    value={selectedPurchaseId}
                    onChange={(e) => handleLoadFromPurchase(e.target.value)}
                    className="w-full text-xs font-medium bg-white border border-emerald-300 rounded-lg px-3 py-2 text-slate-800 cursor-pointer"
                  >
                    <option value="">{isBn ? '-- ক্রয় চালান নির্বাচন করুন --' : '-- Select Purchase Invoice --'}</option>
                    {purchases.map((pur) => (
                      <option key={pur.id} value={pur.id}>
                        {isBn ? 'চালান #' : 'Invoice #'}{pur.id} • {pur.supplierName} • {pur.items.length} {isBn ? 'আইটেম' : 'items'} (
                        {pur.date.split('T')[0]})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Batch Queue Table */}
              {batchItems.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-xs font-bold text-slate-600">{isBn ? 'কোনো লেবেল যোগ করা হয়নি' : 'No labels in queue'}</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {isBn ? "উপরের 'একক পণ্য' ট্যাব থেকে পণ্য যোগ করুন অথবা ক্রয় চালান থেকে লোড করুন" : "Add products from single mode or load from purchase invoices"}
                  </p>
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {batchItems.map((item, idx) => {
                    const isCurrentPreview = activeMode === 'batch' && selectedPreviewIndex === idx;
                    return (
                      <div
                        key={item.id}
                        onClick={() => setSelectedPreviewIndex(idx)}
                        className={`p-3 flex items-center justify-between gap-3 text-xs cursor-pointer transition-all ${
                          isCurrentPreview
                            ? 'bg-amber-50/90 border-l-4 border-amber-500 shadow-xs'
                            : 'hover:bg-slate-50'
                        }`}
                        title="Click to preview this sticker in the live simulation"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 truncate">{item.productName}</span>
                            {item.brand && (
                              <span className="text-[10px] px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded">
                                {item.brand}
                              </span>
                            )}
                            {isCurrentPreview && (
                              <span className="text-[9px] px-2 py-0.5 bg-amber-400 text-amber-950 rounded-full font-black tracking-wide">
                                {isBn ? 'লাইভ প্রিভিউ' : 'Previewing'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 font-mono mt-1 flex items-center gap-2 flex-wrap">
                            <span>{isBn ? 'কোড' : 'Code'}: <strong>{item.code}</strong></span>
                            <span>•</span>
                            <span className="text-amber-950 font-black bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-md shadow-xs">
                              {isBn ? 'বিক্রয় মূল্য' : 'Sale Price'}: {(Number(item.sellPrice) || 0).toFixed(3)} {settings.currency}
                            </span>
                            {item.imei && (
                              <span className="text-blue-700 font-bold">IMEI: {item.imei}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <span className="text-[11px] text-slate-600 font-semibold">{isBn ? 'কপি:' : 'Copies:'}</span>
                          <input
                            type="number"
                            min="1"
                            max="500"
                            value={item.copies}
                            onChange={(e) => {
                              const val = parseInt(e.target.value) || 1;
                              setBatchItems((prev) =>
                                prev.map((b, bIdx) => (bIdx === idx ? { ...b, copies: val } : b))
                              );
                            }}
                            className="w-14 text-center text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg px-1.5 py-1"
                          />
                          <button
                            type="button"
                            onClick={() => setBatchItems((prev) => prev.filter((_, bIdx) => bIdx !== idx))}
                            className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer rounded-lg hover:bg-rose-50"
                            title="Delete"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: Field Toggles & Visibility */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <Sliders className="w-4 h-4 text-purple-600" />
              <span>{isBn ? '৩. লেবেলে প্রদর্শিত তথ্য নিয়ন্ত্রণ' : '3. Label Field Visibility'}</span>
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 cursor-pointer select-none border border-slate-200">
                <input
                  type="checkbox"
                  checked={showShopName}
                  onChange={(e) => setShowShopName(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-800">{isBn ? 'দোকানের নাম' : 'Shop Name'}</span>
              </label>

              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 cursor-pointer select-none border border-slate-200">
                <input
                  type="checkbox"
                  checked={showProductName}
                  onChange={(e) => setShowProductName(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-800">{isBn ? 'পণ্যের নাম' : 'Product Name'}</span>
              </label>

              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 cursor-pointer select-none border border-slate-200">
                <input
                  type="checkbox"
                  checked={showPrice}
                  onChange={(e) => setShowPrice(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-800">{isBn ? 'বিক্রয় মূল্য' : 'Sell Price'}</span>
              </label>

              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 cursor-pointer select-none border border-slate-200">
                <input
                  type="checkbox"
                  checked={showBarcodeText}
                  onChange={(e) => setShowBarcodeText(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-800">{isBn ? 'বারকোড কোড' : 'Barcode Text'}</span>
              </label>

              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 cursor-pointer select-none border border-slate-200">
                <input
                  type="checkbox"
                  checked={showWarranty}
                  onChange={(e) => setShowWarranty(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-800">{isBn ? 'ওয়ারেন্টি' : 'Warranty'}</span>
              </label>

              <label className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 cursor-pointer select-none border border-slate-200">
                <input
                  type="checkbox"
                  checked={showImei}
                  onChange={(e) => setShowImei(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-800">{isBn ? 'IMEI ট্যাগ' : 'IMEI Tag'}</span>
              </label>
            </div>
          </div>
        </div>

        {/* Right Column (5 cols): Live Interactive Visual Preview & Print Button */}
        <div className="lg:col-span-5 space-y-5 sticky top-20">
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-600" />
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                  {language === 'bn' ? 'লাইভ স্টিকার প্রিভিউ' : 'Live Sticker Simulation'}
                </h3>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {activeDimensions.width}mm × {activeDimensions.height}mm
              </span>
            </div>

            {/* Sticker Visual Simulation Box */}
            <div className="p-6 bg-slate-100/80 rounded-2xl flex items-center justify-center border border-slate-200 overflow-hidden">
              <div
                style={{
                  width: `${Math.min(320, activeDimensions.width * 5)}px`,
                  minHeight: `${Math.max(120, activeDimensions.height * 5)}px`,
                }}
                className="bg-white rounded-lg shadow-md border border-slate-300 p-2.5 flex flex-col justify-between text-center transition-all select-none relative group"
              >
                {/* Visual Dimension Label badge */}
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-2 py-0.5 bg-slate-800 text-white rounded text-[9px] font-mono font-bold shadow-xs">
                  {activeDimensions.width}mm × {activeDimensions.height}mm
                </div>

                {/* Top section: Shop Header + Product Title + SKU */}
                <div className="w-full flex flex-col items-center">
                  {/* 1. Header: Quick Bill / Shop Name */}
                  {showShopName && (
                    <div className="text-[12px] font-black text-slate-950 uppercase tracking-wide truncate max-w-full leading-tight">
                      {settings.shopName || 'Quick Bill'}
                    </div>
                  )}

                  {/* 2. Product Name */}
                  {showProductName && (
                    <div className="text-[10px] font-medium text-slate-800 line-clamp-1 max-w-full leading-tight mt-0.5" title={previewItem.productName}>
                      {previewItem.productName || 'Product Name'}
                    </div>
                  )}

                  {/* 3. SKU / Code */}
                  {showBarcodeText && (
                    <div className="text-[9px] font-mono font-bold text-slate-700 tracking-wider leading-tight mt-0.5">
                      {previewItem.imei && showImei ? 'IMEI' : 'SKU'}: {previewItem.code || '1234567890'}
                    </div>
                  )}
                </div>

                {/* 4. Barcode Render SVG */}
                <div className="my-auto py-1 flex flex-col items-center justify-center overflow-hidden">
                  <svg ref={liveSvgRef} className="max-w-full h-8 sm:h-9"></svg>
                  {/* 5. Human-readable Barcode digits */}
                  <div className="text-[10px] font-mono font-bold tracking-widest text-slate-900 mt-0.5 leading-none">
                    {previewItem.code || '1234567890'}
                  </div>
                </div>

                {/* 6. Footer: Bold Prominent Centered Price */}
                <div className="w-full pt-1 flex items-center justify-center">
                  {showPrice && (
                    <div className="font-mono font-black text-slate-950 text-[12px] tracking-wide leading-none">
                      BD {(Number(previewItem.sellPrice) || 0).toFixed(3)}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Print & Summary Actions */}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={handlePrint}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/30 transition-all cursor-pointer flex items-center justify-center gap-2 hover:shadow"
              >
                <Printer className="w-4 h-4" />
                <span>
                  {language === 'bn'
                    ? `🖨️ প্রিন্ট করুন (${flattenedStickers.length} টি লেবেল)`
                    : `🖨️ Print Labels (${flattenedStickers.length} Copies)`}
                </span>
              </button>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-blue-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                  <span>{isBn ? 'প্রিন্টার রেকমেন্ডেশন:' : 'Printer Recommendation:'}</span>
                </div>
                <p className="text-slate-600 leading-relaxed">
                  {isBn
                    ? `Xprinter, TSC, Zebra বা যেকোনো থার্মাল লেবেল প্রিন্টারে স্বয়ংক্রিয়ভাবে ${activeDimensions.width}×${activeDimensions.height}mm পেপার সাইজ সিঙ্ক হবে। অথবা A4 শিট সিলেক্ট করে যেকোনো সাধারণ প্রিন্টারে পেজ জুড়ে লেবেল প্রিন্ট করা যাবে।`
                    : `Xprinter, TSC, Zebra or any thermal printer automatically syncs to ${activeDimensions.width}×${activeDimensions.height}mm label size. Select A4 sheet to print full-page labels on any standard laser/inkjet printer.`}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
