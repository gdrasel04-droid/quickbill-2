import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Barcode as BarcodeIcon,
  Printer,
  X,
  Copy,
  Check,
  Download,
  RefreshCw,
  Layers,
  Sparkles,
  Smartphone,
  Tag,
  Search,
  Lock,
} from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { InventoryItem, ShopSettings } from '../types';
import { formatCurrency } from '../utils/helpers';
import { BarcodeStickerModal, BarcodeStickerItem } from './BarcodeStickerModal';
import { Language } from '../utils/i18n';
import { getShopFirstNameCodePrefix } from '../utils/dedupe';

interface BarcodeGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  settings: ShopSettings;
  language?: Language;
}

export const BarcodeGeneratorModal: React.FC<BarcodeGeneratorModalProps> = ({
  isOpen,
  onClose,
  inventory,
  settings,
  language = 'en',
}) => {
  const isBn = language === 'bn';
  const [codeType, setCodeType] = useState<'custom' | 'product' | 'imei'>('custom');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [inventorySearch, setInventorySearch] = useState<string>('');
  const [customCode, setCustomCode] = useState<string>('');
  const [customLabel, setCustomLabel] = useState<string>(() => settings?.shopName || 'Quick BILL POS');
  const [customPrice, setCustomPrice] = useState<string>('');
  const [barcodeFormat, setBarcodeFormat] = useState<'CODE128' | 'EAN13'>('CODE128');
  const [showText, setShowText] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [stickerModalOpen, setStickerModalOpen] = useState<boolean>(false);

  const svgRef = useRef<SVGSVGElement | null>(null);

  // Auto-generate a random 12-digit code initially if empty
  useEffect(() => {
    if (!customCode) {
      handleGenerateRandom();
    }
  }, []);

  const handleGenerateRandom = () => {
    if (customCode.trim()) return;
    // Generate standard 12-digit unique store barcode
    const randomDigits = Math.floor(100000000000 + Math.random() * 900000000000).toString();
    setCustomCode(randomDigits);
  };

  // Filter inventory by item name, brand, barcode, or IMEI for easy barcode generation
  const searchFilteredInventory = useMemo(() => {
    const q = inventorySearch.toLowerCase().trim();
    if (!q) return inventory;
    return inventory.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.brand && item.brand.toLowerCase().includes(q)) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)) ||
        (item.category && item.category.toLowerCase().includes(q)) ||
        (item.imeiList && item.imeiList.some((im) => im.toLowerCase().includes(q)))
    );
  }, [inventory, inventorySearch]);

  // When selected product changes
  const selectedProduct = inventory.find((i) => i.id === selectedProductId);

  const activeCode = (() => {
    if (codeType === 'product' && selectedProduct) {
      return selectedProduct.barcode || selectedProduct.id;
    }
    if (codeType === 'imei' && selectedProduct) {
      return selectedProduct.imeiList?.[0] || selectedProduct.barcode || selectedProduct.id;
    }
    return customCode.trim() || '123456789012';
  })();

  const activeLabel = (() => {
    if ((codeType === 'product' || codeType === 'imei') && selectedProduct) {
      return `${selectedProduct.name}${selectedProduct.brand ? ` (${selectedProduct.brand})` : ''}`;
    }
    return customLabel.trim() || settings.shopName;
  })();

  const activePrice = (() => {
    if ((codeType === 'product' || codeType === 'imei') && selectedProduct) {
      return selectedProduct.sellPrice;
    }
    return parseFloat(customPrice) || 0;
  })();

  // Render barcode in SVG
  useEffect(() => {
    if (!isOpen || !svgRef.current || !activeCode) return;

    try {
      svgRef.current.innerHTML = '';
      JsBarcode(svgRef.current, activeCode, {
        format: barcodeFormat,
        width: 2,
        height: 60,
        displayValue: showText,
        text: activeCode,
        font: 'monospace',
        fontSize: 14,
        textMargin: 4,
        margin: 10,
        background: '#ffffff',
        lineColor: '#090d16',
      });
    } catch (err) {
      console.warn('Barcode render error, falling back to CODE128:', err);
      try {
        svgRef.current.innerHTML = '';
        JsBarcode(svgRef.current, activeCode, {
          format: 'CODE128',
          width: 2,
          height: 60,
          displayValue: showText,
          text: activeCode,
          font: 'monospace',
          fontSize: 14,
          margin: 10,
          background: '#ffffff',
          lineColor: '#090d16',
        });
      } catch {
        // Fallback text
        if (svgRef.current) {
          svgRef.current.innerHTML = `<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" font-family="monospace" font-size="12" fill="#ef4444">Invalid Code Format: ${activeCode}</text>`;
        }
      }
    }
  }, [isOpen, activeCode, barcodeFormat, showText]);

  const handleCopyCode = () => {
    navigator.clipboard.writeText(activeCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadPNG = () => {
    if (!svgRef.current) return;
    try {
      const svgData = new XMLSerializer().serializeToString(svgRef.current);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const img = new Image();

      img.onload = () => {
        canvas.width = img.width + 40;
        canvas.height = img.height + (activePrice > 0 ? 80 : 50);
        if (!ctx) return;

        // White background
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Header label
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(activeLabel.slice(0, 35), canvas.width / 2, 25);

        // Barcode image
        ctx.drawImage(img, 20, 35);

        // Price footer
        if (activePrice > 0) {
          ctx.fillStyle = '#1d4ed8';
          ctx.font = 'bold 15px monospace';
          ctx.fillText(
            `Price: ${formatCurrency(activePrice, settings.currency)}`,
            canvas.width / 2,
            canvas.height - 15
          );
        }

        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `barcode-${activeCode}.png`;
        link.href = pngUrl;
        link.click();
      };

      img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
    } catch (err) {
      console.error('Download PNG failed', err);
    }
  };

  const handleOpenPrintStickers = () => {
    setStickerModalOpen(true);
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-5 overflow-y-auto overflow-x-hidden">
        <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full flex flex-col overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
          {/* Header */}
          <div className="px-6 py-4 bg-gradient-to-r from-blue-900 via-indigo-900 to-blue-950 text-white flex items-center justify-between border-b border-blue-800">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-600/80 border border-blue-400/30 flex items-center justify-center shadow-md">
                <BarcodeIcon className="w-5 h-5 text-white" />
              </div>
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <span>Barcode Generator &amp; Sticker Tool</span>
                  <span className="text-[10px] bg-amber-400 text-blue-950 font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                    PRO
                  </span>
                </h3>
                <p className="text-xs text-blue-200">
                  Generate Code-128 / EAN barcodes for any product, IMEI, or custom SKU.
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 space-y-6 max-h-[82vh] overflow-y-auto">
            {/* Mode Selector */}
            <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setCodeType('custom')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  codeType === 'custom'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Custom SKU / Code</span>
              </button>

              <button
                type="button"
                onClick={() => setCodeType('product')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  codeType === 'product'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Tag className="w-3.5 h-3.5" />
                <span>From Inventory Product</span>
              </button>

              <button
                type="button"
                onClick={() => setCodeType('imei')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  codeType === 'imei'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Device IMEI / Serial</span>
              </button>
            </div>

            {/* Inputs based on Mode */}
            {codeType === 'custom' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Barcode Value / Digits
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customCode}
                      onChange={(e) => setCustomCode(e.target.value)}
                      placeholder={`e.g. 890123456789 or ${getShopFirstNameCodePrefix(settings?.shopName)}-1002`}
                      className="w-full text-xs font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                    />
                    <button
                      type="button"
                      disabled={Boolean(customCode.trim())}
                      onClick={handleGenerateRandom}
                      className={`px-2.5 py-2.5 rounded-xl text-xs font-semibold shrink-0 border flex items-center gap-1 ${
                        customCode.trim()
                          ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer border-slate-200'
                      }`}
                      title={
                        customCode.trim()
                          ? 'Barcode already set — edit manually if needed; auto-generate runs only once when empty'
                          : 'Generate unique random 12-digit number'
                      }
                    >
                      {customCode.trim() ? <Lock className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5 text-amber-600" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Label Title / Product Name
                  </label>
                  <input
                    type="text"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="e.g. Samsung 25W Charger"
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Selling Price ({settings.currency}) - Optional
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={customPrice}
                    onChange={(e) => setCustomPrice(e.target.value)}
                    placeholder="e.g. 5.500"
                    className="w-full text-xs font-mono bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Barcode Symbology
                  </label>
                  <select
                    value={barcodeFormat}
                    onChange={(e) => setBarcodeFormat(e.target.value as any)}
                    className="w-full text-xs font-semibold bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  >
                    <option value="CODE128">CODE 128 (Universal - Numbers &amp; Letters)</option>
                    <option value="EAN13">EAN 13 (Standard 13 numeric digits)</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Search Inventory by Item Name */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700">
                      {isBn ? 'ইনভেন্টরি আইটেম খুঁজুন:' : 'Search Inventory by Item Name:'}
                    </label>
                    <span className="text-[11px] font-semibold text-slate-500">
                      {searchFilteredInventory.length} of {inventory.length} items
                    </span>
                  </div>

                  <div className="relative">
                    <input
                      type="text"
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      placeholder={isBn ? 'পণ্যের নাম, ব্র্যান্ড বা কোড লিখে খুঁজুন (e.g. Samsung, Charger, iPhone)...' : 'Search by product name, brand or code (e.g. Samsung, Charger, iPhone)...'}
                      className="w-full text-xs font-medium bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-8 py-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
                    />
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    {inventorySearch && (
                      <button
                        type="button"
                        onClick={() => setInventorySearch('')}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                        title="Clear search"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Filtered Interactive Product List */}
                  {searchFilteredInventory.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto p-1 bg-slate-50/70 border border-slate-200 rounded-xl">
                      {searchFilteredInventory.map((item) => {
                        const isSelected = item.id === selectedProductId;
                        return (
                          <div
                            key={item.id}
                            onClick={() => {
                              setSelectedProductId(item.id);
                              if (codeType === 'imei' && item.imeiList && item.imeiList.length > 0) {
                                setCustomCode(item.imeiList[0]);
                              }
                            }}
                            className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all flex items-start justify-between gap-2 ${
                              isSelected
                                ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-300 shadow-xs'
                                : 'bg-white border-slate-200 hover:border-blue-300 hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs text-slate-900 truncate">
                                  {item.name}
                                </span>
                                {item.brand && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-semibold">
                                    {item.brand}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-1 text-[10.5px] text-slate-500 font-mono">
                                <span className="font-bold text-emerald-700">
                                  Stock: {item.stockQuantity} pcs
                                </span>
                                <span>•</span>
                                <span className="font-bold text-blue-700">
                                  {formatCurrency(item.sellPrice, settings.currency)}
                                </span>
                              </div>
                              {item.barcode && (
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                  Barcode: {item.barcode}
                                </div>
                              )}
                            </div>

                            {isSelected && (
                              <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                                <Check className="w-3 h-3 stroke-[3]" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                      {isBn ? `কোনো পণ্য পাওয়া যায়নি: "${inventorySearch}"` : `No products found: "${inventorySearch}"`}
                    </div>
                  )}

                  {/* Fallback Standard Dropdown */}
                  <div className="pt-1">
                    <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
                      {isBn ? 'অথবা ড্রপডাউন থেকে নির্বাচন করুন:' : 'Or select from dropdown:'}
                    </label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => {
                        setSelectedProductId(e.target.value);
                        const found = inventory.find((it) => it.id === e.target.value);
                        if (codeType === 'imei' && found?.imeiList && found.imeiList.length > 0) {
                          setCustomCode(found.imeiList[0]);
                        }
                      }}
                      className="w-full text-xs font-semibold bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      <option value="">-- Choose Inventory Item ({inventory.length} total) --</option>
                      {inventory.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} {item.brand ? `[${item.brand}]` : ''} - Stock: {item.stockQuantity} - {formatCurrency(item.sellPrice, settings.currency)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Selected Product Summary Card */}
                {selectedProduct && (
                  <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-blue-950">
                        {selectedProduct.name} {selectedProduct.brand ? `(${selectedProduct.brand})` : ''}
                      </span>
                      <span className="font-mono font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Stock: {selectedProduct.stockQuantity}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-600 font-mono">
                      <span>Price: <strong>{formatCurrency(selectedProduct.sellPrice, settings.currency)}</strong></span>
                      {selectedProduct.barcode && (
                        <span>Product Barcode: <strong>{selectedProduct.barcode}</strong></span>
                      )}
                    </div>
                  </div>
                )}

                {selectedProduct && codeType === 'imei' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Choose In-Stock IMEI to generate barcode
                    </label>
                    {selectedProduct.imeiList && selectedProduct.imeiList.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {selectedProduct.imeiList.map((im, idx) => (
                          <button
                            key={`${im}-${idx}`}
                            type="button"
                            onClick={() => setCustomCode(im)}
                            className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold border transition-all cursor-pointer ${
                              customCode === im
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {im}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-amber-600 italic">
                        No active IMEIs tracked for this product. Fallback to product code.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Live Barcode Preview Card */}
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center text-center shadow-inner relative">
              <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                {activeLabel}
              </div>

              {/* The SVG element rendered by JsBarcode */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-sm inline-block">
                <svg ref={svgRef} className="max-w-full h-auto" />
              </div>

              {activePrice > 0 && (
                <div className="text-sm font-black text-blue-700 font-mono mt-2">
                  Price: {formatCurrency(activePrice, settings.currency)}
                </div>
              )}

              <div className="flex items-center gap-3 mt-4">
                <label className="flex items-center gap-1.5 text-xs text-slate-600 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showText}
                    onChange={(e) => setShowText(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500"
                  />
                  <span>Display digits under bars</span>
                </label>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Code Copied!' : 'Copy Code'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPNG}
                  className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-blue-600" />
                  <span>Download Image</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenPrintStickers}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-600/30 transition-all cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Print Box / Shelf Stickers</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Adhesive Barcode Sticker Modal */}
      {stickerModalOpen && (
        <BarcodeStickerModal
          isOpen={stickerModalOpen}
          onClose={() => setStickerModalOpen(false)}
          settings={settings}
          items={[
            {
              code: activeCode,
              productName: activeLabel,
              sellPrice: activePrice,
              warranty: selectedProduct?.description,
              labelType: /^\d{15}$/.test(activeCode) ? 'IMEI' : 'BARCODE',
            },
          ]}
          defaultTitle={`Adhesive Barcode Labels for ${activeLabel}`}
        />
      )}
    </>
  );
};
