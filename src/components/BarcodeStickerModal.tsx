import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  X,
  Barcode as BarcodeIcon,
  Check,
  ShieldCheck,
  Settings2,
  Layers,
  Sliders,
  FileText,
} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { ShopSettings } from '../types';
import { formatCurrency } from '../utils/helpers';
import { BarcodeView } from './BarcodeView';
import { getSilentPrintBridgeInfo, printBarcodeHtmlSmart } from '../utils/silentPrintBridge';
import { isDesktopApp } from '../utils/thermalReceiptPrinter';

export interface BarcodeStickerItem {
  code: string; // IMEI, Serial Number, or Product Barcode
  productName: string;
  brand?: string;
  sellPrice: number;
  warranty?: string;
  labelType?: 'IMEI' | 'S/N' | 'BARCODE';
}

export type StickerLabelSizeType =
  | 'thermal-50x25'
  | 'thermal-50x30'
  | 'thermal-40x25'
  | 'custom'
  | 'a4-sheet';

interface BarcodeStickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ShopSettings;
  items: BarcodeStickerItem[];
  defaultTitle?: string;
  defaultCopies?: number;
}

export const BarcodeStickerModal: React.FC<BarcodeStickerModalProps> = ({
  isOpen,
  onClose,
  settings,
  items,
  defaultTitle = 'Print Adhesive Barcode Stickers',
  defaultCopies = 1,
}) => {
  // Label customizer options
  const [showShopName, setShowShopName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showWarranty, setShowWarranty] = useState(false);
  const [showCodeText, setShowCodeText] = useState(true);
  const [copiesPerItem, setCopiesPerItem] = useState<number>(defaultCopies > 0 ? defaultCopies : 1);
  const [labelSize, setLabelSize] = useState<StickerLabelSizeType>('thermal-50x25');

  // Auto-sync copies with defaultCopies (e.g. available inventory stock) whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setCopiesPerItem(defaultCopies && defaultCopies > 0 ? defaultCopies : 1);
    }
  }, [isOpen, defaultCopies]);

  // Custom size state in millimeters
  const [customWidthMm, setCustomWidthMm] = useState<number>(50);
  const [customHeightMm, setCustomHeightMm] = useState<number>(25);

  // A4 layout columns
  const [a4Columns, setA4Columns] = useState<3 | 4>(3);
  const [printWarning, setPrintWarning] = useState<string | null>(null);

  // Compute active dimensions in mm
  const activeDimensions = (() => {
    switch (labelSize) {
      case 'thermal-50x25':
        return { width: 50, height: 25 };
      case 'thermal-50x30':
        return { width: 50, height: 30 };
      case 'thermal-40x25':
        return { width: 40, height: 25 };
      case 'custom':
        return {
          width: Math.max(20, customWidthMm || 50),
          height: Math.max(15, customHeightMm || 25),
        };
      case 'a4-sheet':
      default:
        return { width: 210, height: 297 };
    }
  })();

  const isThermal = labelSize !== 'a4-sheet';

  useEffect(() => {
    let styleTag: HTMLStyleElement | null = null;

    if (isOpen) {
      if (isThermal) {
        document.body.classList.add('printing-thermal-stickers');
        document.body.classList.remove('printing-stickers');

        styleTag = document.createElement('style');
        styleTag.id = 'barcode-thermal-custom-print';
        styleTag.textContent = `
          @media print {
            body.printing-thermal-stickers #root {
              display: none !important;
            }
            body.printing-thermal-stickers nav,
            body.printing-thermal-stickers header,
            body.printing-thermal-stickers footer,
            body.printing-thermal-stickers main,
            body.printing-thermal-stickers .no-print {
              display: none !important;
            }
            body.printing-thermal-stickers {
              background: #ffffff !important;
              margin: 0 !important;
              padding: 0 !important;
              font-size: 0 !important;
              line-height: 0 !important;
            }
            body.printing-thermal-stickers .barcode-label-box,
            body.printing-thermal-stickers .sticker-card {
              width: ${activeDimensions.width}mm !important;
              height: calc(${activeDimensions.height}mm - 1.2mm) !important;
              max-width: ${activeDimensions.width}mm !important;
              max-height: calc(${activeDimensions.height}mm - 1.2mm) !important;
              box-sizing: border-box !important;
              margin: 0 auto !important;
              padding: 0.4mm 1.5mm 0.3mm 1.5mm !important;
              overflow: hidden !important;
              page-break-after: always !important;
              break-after: page !important;
              page-break-inside: avoid !important;
              break-inside: avoid !important;
              background: #ffffff !important;
            }
            body.printing-thermal-stickers .barcode-label-box:last-child,
            body.printing-thermal-stickers .sticker-card:last-child {
              page-break-after: avoid !important;
              break-after: avoid !important;
            }
            @page {
              size: ${activeDimensions.width}mm ${activeDimensions.height}mm;
              margin: 0mm !important;
            }
          }
        `;
        document.head.appendChild(styleTag);
      } else {
        document.body.classList.add('printing-stickers');
        document.body.classList.remove('printing-thermal-stickers');
      }
    } else {
      document.body.classList.remove('printing-stickers');
      document.body.classList.remove('printing-thermal-stickers');
      const existing = document.getElementById('barcode-thermal-custom-print');
      if (existing) existing.remove();
    }

    return () => {
      document.body.classList.remove('printing-stickers');
      document.body.classList.remove('printing-thermal-stickers');
      const existing = document.getElementById('barcode-thermal-custom-print');
      if (existing) existing.remove();
    };
  }, [isOpen, labelSize, activeDimensions.width, activeDimensions.height, isThermal]);

  if (!isOpen || items.length === 0) return null;

  // Flatten items by copiesPerItem
  const flattenedStickers: BarcodeStickerItem[] = [];
  items.forEach((item) => {
    for (let c = 0; c < Math.max(1, copiesPerItem); c++) {
      flattenedStickers.push(item);
    }
  });

  // Isolated JavaScript iframe printing function (routes to Electron Barcode Printer silently when active):
  const handlePrint = async () => {
    setPrintWarning(null);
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

    const barcodeSvgHeight = heightMm <= 25 ? 16 : heightMm <= 30 ? 22 : 30;
    const barcodeSvgScale = Math.min(1.2, Math.max(0.85, widthMm / 46));

    // Build HTML for each sticker matching Photo 2
    const stickerHtml = flattenedStickers
      .map((sticker, idx) => {
        const labelType =
          sticker.labelType ||
          (sticker.code.startsWith('35') || sticker.code.startsWith('86') || /^\d{15}$/.test(sticker.code)
            ? 'IMEI'
            : 'SKU');

        const svgString = generateStickerSvgString(sticker.code, barcodeSvgScale, barcodeSvgHeight);
        const formattedPrice = `BD ${(Number(sticker.sellPrice) || 0).toFixed(3)}`;

        return `
          <div class="sticker-card" id="sticker-${idx}">
            <div class="sticker-top">
              ${
                showShopName
                  ? `<div class="sticker-header">${escapeHtml(settings.shopName || 'Quick Bill')}</div>`
                  : ''
              }
              <div class="product-name" title="${escapeHtml(sticker.productName)}">
                ${escapeHtml(sticker.productName)}
              </div>
              ${
                showCodeText
                  ? `<div class="sku-line">${escapeHtml(labelType)}: ${escapeHtml(sticker.code)}</div>`
                  : ''
              }
            </div>

            <div class="barcode-wrap">
              <div class="barcode-svg-container">
                ${svgString}
              </div>
              <div class="barcode-number">${escapeHtml(sticker.code)}</div>
            </div>

            <div class="price-line">
              ${showPrice ? formattedPrice : ''}
            </div>
          </div>
        `;
      })
      .join('');

    const fullHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>Barcode Labels - ${escapeHtml(settings.shopName || 'Quick Bill')}</title>
        <style>
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          @page {
            size: ${isThermal ? `${widthMm}mm ${heightMm}mm` : 'A4'};
            margin: 0mm !important;
          }
          html, body {
            width: ${isThermal ? `${widthMm}mm` : '100%'} !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            font-family: Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
            font-size: 0 !important;
            line-height: 0 !important;
          }

          ${
            isThermal
              ? `
          /* Thermal Sticker Roll (${widthMm}x${heightMm}mm) */
          body {
            display: block;
            width: ${widthMm}mm !important;
            background: #ffffff !important;
          }
          .sticker-card {
            width: ${widthMm}mm !important;
            height: calc(${heightMm}mm - 1.2mm) !important;
            max-width: ${widthMm}mm !important;
            max-height: calc(${heightMm}mm - 1.2mm) !important;
            padding: 0.4mm 1.5mm 0.3mm 1.5mm !important;
            margin: 0 auto !important;
            box-sizing: border-box !important;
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
          .sticker-card:last-child {
            page-break-after: avoid !important;
            break-after: avoid !important;
          }
          `
              : `
          /* A4 Paper Multi-Sticker Grid */
          body {
            padding: 4mm;
            display: grid;
            grid-template-columns: repeat(${a4Columns}, 1fr);
            gap: 2.5mm;
            background: #ffffff;
            font-size: 12px !important;
            line-height: normal !important;
          }
          .sticker-card {
            width: 100%;
            height: ${a4Columns === 4 ? '26mm' : '34mm'};
            padding: 1.5mm 2mm;
            box-sizing: border-box;
            border: 0.2mm dashed #888;
            border-radius: 1.2mm;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            align-items: center;
            text-align: center;
            overflow: hidden;
            background: #ffffff;
            page-break-inside: avoid;
            break-inside: avoid;
          }
          `
          }

          .sticker-top {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            overflow: hidden;
            line-height: 1;
          }

          .sticker-header {
            font-size: ${heightMm <= 25 ? '6.8pt' : '8.2pt'};
            font-weight: 900;
            color: #000;
            text-align: center;
            line-height: 1.05;
            text-transform: uppercase;
            letter-spacing: 0.2px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 98%;
            margin: 0;
          }

          .product-name {
            font-size: ${heightMm <= 25 ? '6.2pt' : '7.2pt'};
            font-weight: 700;
            color: #000;
            text-align: center;
            line-height: 1.05;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 98%;
            margin-top: 0.2mm;
          }

          .sku-line {
            font-size: ${heightMm <= 25 ? '5.5pt' : '6.5pt'};
            font-weight: 800;
            color: #000;
            font-family: Arial, sans-serif;
            text-align: center;
            line-height: 1;
            margin-top: 0.2mm;
            white-space: nowrap;
          }

          .barcode-wrap {
            width: 96%;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            margin: 0.1mm auto;
            overflow: hidden;
          }

          .barcode-svg-container {
            width: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: hidden;
          }

          .barcode-svg-container svg {
            width: 100% !important;
            max-width: 95% !important;
            height: ${heightMm <= 25 ? '4.8mm' : heightMm <= 30 ? '6.5mm' : '9mm'} !important;
            display: block;
            margin: 0 auto;
          }

          .barcode-number {
            font-family: Arial, monospace, sans-serif;
            font-size: ${heightMm <= 25 ? '5.8pt' : '6.8pt'};
            font-weight: 900;
            letter-spacing: 0.8px;
            line-height: 1;
            margin-top: 0.2mm;
            color: #000;
            text-align: center;
          }

          .price-line {
            font-family: Arial, -apple-system, sans-serif;
            font-size: ${heightMm <= 25 ? '8.5pt' : '10pt'};
            font-weight: 900;
            letter-spacing: 0.2px;
            color: #000;
            line-height: 1;
            text-align: center;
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
      if (!res.printed) {
        setPrintWarning(
          res.error || 'Barcode printer unavailable. Check ZDesigner ZD220 / Barcode Printer.'
        );
      }
      return;
    }

    const existingFrame = document.getElementById('pure-barcode-print-frame');
    if (existingFrame) existingFrame.remove();

    const iframe = document.createElement('iframe');
    iframe.id = 'pure-barcode-print-frame';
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

    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error('Iframe print error, falling back to window.print():', err);
        window.print();
      } finally {
        setTimeout(() => {
          iframe.remove();
        }, 5000);
      }
    }, 200);
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto overflow-x-hidden modal-backdrop-print">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-4xl w-full max-h-[94vh] flex flex-col overflow-hidden my-auto modal-card-print">
        {/* Top Control Bar (Hidden when printing) */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 no-print border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white">
              <BarcodeIcon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-sm tracking-wide flex items-center gap-1.5">
                {defaultTitle}
              </h2>
              <p className="text-[11px] text-slate-300">
                {flattenedStickers.length} sticker{flattenedStickers.length > 1 ? 's' : ''} ready to print
                ({activeDimensions.width}×{activeDimensions.height}mm {isThermal ? 'Thermal Label' : 'A4 Sheet'})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/30 transition-all cursor-pointer hover:shadow"
              title="Print adhesive stickers on thermal label or standard printer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Stickers ({activeDimensions.width}×{activeDimensions.height}mm)</span>
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sticker Configuration Controls (Hidden when printing) */}
        <div className="bg-slate-50 border-b border-slate-200 p-4 text-xs no-print space-y-3">
          {printWarning && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 font-bold flex items-center justify-between gap-2">
              <span>⚠ {printWarning}</span>
              <button
                type="button"
                onClick={() => setPrintWarning(null)}
                className="text-amber-700 hover:text-amber-950 font-black px-1.5 cursor-pointer"
              >
                ×
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Label Size Selection Tabs */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-700 flex items-center gap-1">
                <Settings2 className="w-3.5 h-3.5 text-blue-600" /> Sticker Size:
              </span>
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 flex-wrap">
                <button
                  type="button"
                  onClick={() => setLabelSize('thermal-50x25')}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                    labelSize === 'thermal-50x25'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  50×25mm (Standard)
                </button>
                <button
                  type="button"
                  onClick={() => setLabelSize('thermal-50x30')}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                    labelSize === 'thermal-50x30'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  50×30mm
                </button>
                <button
                  type="button"
                  onClick={() => setLabelSize('thermal-40x25')}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                    labelSize === 'thermal-40x25'
                      ? 'bg-blue-600 text-white font-bold shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  40×25mm
                </button>
                <button
                  type="button"
                  onClick={() => setLabelSize('custom')}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors flex items-center gap-1 ${
                    labelSize === 'custom'
                      ? 'bg-amber-600 text-white font-bold shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Sliders className="w-3 h-3" />
                  <span>Custom Size</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLabelSize('a4-sheet')}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors flex items-center gap-1 ${
                    labelSize === 'a4-sheet'
                      ? 'bg-indigo-600 text-white font-bold shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <FileText className="w-3 h-3" />
                  <span>A4 Paper Sheet</span>
                </button>
              </div>
            </div>

            {/* Copies per item with +/- and custom number adjuster */}
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-600 text-xs">Copies/Item:</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCopiesPerItem((prev) => Math.max(1, prev - 1))}
                  className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center border border-slate-300 cursor-pointer transition-all"
                  title="Decrease 1 copy"
                >
                  -
                </button>
                <input
                  type="number"
                  min="1"
                  max="500"
                  value={copiesPerItem}
                  onChange={(e) => setCopiesPerItem(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-12 h-7 text-center text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg text-slate-900 focus:ring-2 focus:ring-blue-500"
                  title="Enter any number of copies"
                />
                <button
                  type="button"
                  onClick={() => setCopiesPerItem((prev) => prev + 1)}
                  className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center border border-slate-300 cursor-pointer transition-all"
                  title="Increase 1 copy"
                >
                  +
                </button>
              </div>

              {/* Quick preset buttons */}
              <div className="flex items-center gap-1 ml-1">
                {[1, 2, 3, 5, 10].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setCopiesPerItem(num)}
                    className={`w-6 h-6 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                      copiesPerItem === num
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {num}
                  </button>
                ))}

                {defaultCopies && defaultCopies > 0 && (
                  <button
                    type="button"
                    onClick={() => setCopiesPerItem(defaultCopies)}
                    className="px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 transition-colors cursor-pointer flex items-center gap-1 shadow-xs ml-1"
                    title={`Reset copies to available stock quantity (${defaultCopies} pcs)`}
                  >
                    📦 Stock: {defaultCopies}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Sub-bar for Custom Size Inputs or A4 Columns */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
            {/* Custom mm Size Inputs */}
            {labelSize === 'custom' && (
              <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-xl">
                <span className="font-bold text-amber-900">Custom Dimensions (mm):</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">Width:</span>
                  <input
                    type="number"
                    min="20"
                    max="150"
                    value={customWidthMm}
                    onChange={(e) => setCustomWidthMm(parseInt(e.target.value) || 50)}
                    className="w-14 bg-white border border-amber-300 rounded px-1.5 py-0.5 text-center font-mono font-bold text-slate-900"
                  />
                  <span>mm</span>
                </div>
                <span className="text-slate-400">×</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600">Height:</span>
                  <input
                    type="number"
                    min="15"
                    max="100"
                    value={customHeightMm}
                    onChange={(e) => setCustomHeightMm(parseInt(e.target.value) || 25)}
                    className="w-14 bg-white border border-amber-300 rounded px-1.5 py-0.5 text-center font-mono font-bold text-slate-900"
                  />
                  <span>mm</span>
                </div>
              </div>
            )}

            {/* A4 Sheet Columns selection */}
            {labelSize === 'a4-sheet' && (
              <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl">
                <span className="font-bold text-indigo-900">A4 Grid Layout:</span>
                <div className="flex items-center gap-1 bg-white p-0.5 rounded border border-indigo-200">
                  <button
                    type="button"
                    onClick={() => setA4Columns(3)}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                      a4Columns === 3 ? 'bg-indigo-600 text-white' : 'text-slate-600'
                    }`}
                  >
                    3 Columns (~24/page)
                  </button>
                  <button
                    type="button"
                    onClick={() => setA4Columns(4)}
                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                      a4Columns === 4 ? 'bg-indigo-600 text-white' : 'text-slate-600'
                    }`}
                  >
                    4 Columns (~40/page)
                  </button>
                </div>
              </div>
            )}

            {/* Elements Visibility Checkboxes */}
            <div className="flex items-center gap-2 ml-auto">
              <label className="flex items-center gap-1.5 cursor-pointer bg-white px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={showShopName}
                  onChange={(e) => setShowShopName(e.target.checked)}
                  className="rounded text-blue-600"
                />
                <span>Shop Header</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer bg-white px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={showPrice}
                  onChange={(e) => setShowPrice(e.target.checked)}
                  className="rounded text-blue-600"
                />
                <span>Price</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer bg-white px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={showWarranty}
                  onChange={(e) => setShowWarranty(e.target.checked)}
                  className="rounded text-blue-600"
                />
                <span>Warranty</span>
              </label>
            </div>
          </div>
        </div>

        {/* Printable Stickers Sheet */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-slate-100/70 print:bg-white print:p-0 print:overflow-visible">
          <div
            id="printable-barcode-stickers"
            className={`mx-auto ${
              labelSize === 'a4-sheet'
                ? a4Columns === 4
                  ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 print:grid-cols-4 gap-2.5 max-w-4xl'
                  : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3 gap-3 max-w-4xl'
                : 'flex flex-wrap justify-center gap-3.5 print:gap-0 print:block max-w-4xl'
            }`}
          >
            {flattenedStickers.map((sticker, idx) => {
              const labelType =
                sticker.labelType ||
                (sticker.code.startsWith('35') || sticker.code.startsWith('86') || /^\d{15}$/.test(sticker.code)
                  ? 'IMEI'
                  : 'S/N');

              return (
                <div
                  key={`${sticker.code}-${idx}`}
                  className={`bg-white text-slate-900 border border-slate-300 rounded-xl shadow-xs flex flex-col justify-between items-center text-center overflow-hidden sticker-item barcode-label-box transition-all ${
                    isThermal
                      ? 'thermal-sticker-roll-item print:border-none print:shadow-none'
                      : 'print:shadow-none print:border-slate-400 print:rounded-md'
                  } ${
                    activeDimensions.height <= 25
                      ? 'w-60 p-2 min-h-[115px] print:w-[50mm] print:h-[25mm] print:min-h-0 print:p-[1mm]'
                      : 'w-68 p-2.5 min-h-[135px] print:w-[50mm] print:h-[30mm] print:min-h-0 print:p-[1.5mm]'
                  }`}
                  style={{
                    pageBreakInside: 'avoid',
                    breakInside: 'avoid',
                    ...(isThermal ? { pageBreakAfter: 'always', breakAfter: 'page' } : {}),
                  }}
                >
                  {/* Top section: Header + Product Title + SKU */}
                  <div className="w-full flex flex-col items-center">
                    {/* 1. Header: Quick Bill / Shop Name */}
                    {showShopName && (
                      <div className="font-extrabold text-[12px] uppercase tracking-wide text-slate-950 truncate max-w-full leading-tight">
                        {settings.shopName || 'Quick Bill'}
                      </div>
                    )}

                    {/* 2. Product Title */}
                    <div className="font-medium text-[10px] text-slate-800 line-clamp-1 max-w-full leading-tight mt-0.5" title={sticker.productName}>
                      {sticker.productName}
                    </div>

                    {/* 3. SKU Line */}
                    {showCodeText && (
                      <div className="font-mono text-[9px] font-bold text-slate-700 tracking-wider leading-tight mt-0.5">
                        {labelType}: {sticker.code}
                      </div>
                    )}
                  </div>

                  {/* 4. Barcode SVG Image */}
                  <div className="w-full py-0.5 flex flex-col items-center justify-center bg-white my-auto">
                    <BarcodeView
                      value={sticker.code}
                      height={activeDimensions.height <= 25 ? 24 : 32}
                      width={1.25}
                      fontSize={9}
                      displayValue={false}
                    />
                    {/* 5. Barcode Digits directly under bars */}
                    <div className="font-mono text-[10px] font-bold tracking-widest text-slate-900 mt-0.5 leading-none">
                      {sticker.code}
                    </div>
                  </div>

                  {/* 6. Bottom Price Line (Prominent & Centered like Photo 2) */}
                  <div className="w-full pt-0.5 flex items-center justify-center">
                    {showPrice && (
                      <div className="font-mono font-black text-slate-950 text-[12px] tracking-wide leading-none">
                        BD {(Number(sticker.sellPrice) || 0).toFixed(3)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Modal Footer Controls (Hidden when printing) */}
        <div className="px-5 py-3 bg-white border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="text-xs text-slate-600 font-medium">
            {isThermal
              ? `✓ Thermal Label Roll: ${activeDimensions.width}×${activeDimensions.height}mm individual continuous sticker printing.`
              : `✓ A4 Paper Grid: Prints multiple barcode stickers across standard A4 sheets (${a4Columns} columns).`}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
            >
              Close
            </button>
            <button
              onClick={handlePrint}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold shadow-md shadow-blue-600/20 cursor-pointer transition-all flex items-center gap-1.5"
            >
              <Printer className="w-4 h-4" />
              <span>Print {flattenedStickers.length} Sticker{flattenedStickers.length > 1 ? 's' : ''}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
