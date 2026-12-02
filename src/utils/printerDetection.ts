import { ShopSettings } from '../types';

export interface PrinterDeviceLike {
  name: string;
  displayName?: string;
  description?: string;
  isDefault?: boolean;
}

export type PrinterRole = 'receipt' | 'barcode' | 'a4';

const BARCODE_PRINTER_REGEX =
  /(\bzebra\b|zdesigner|\bzd\d*\b|\bgk\d+\b|\bgt\d+\b|\bgc\d+\b|\blp\d+\b|barcode|label|\bzpl\b|\btspl\b|\btsc\b|te2\d+|ttp-?\d+|godex|argox|\bsato\b|brother\s*ql|dymo|niimbot|phomemo|munbyn\s*itpp)/i;

const THERMAL_RECEIPT_PRINTER_REGEX =
  /(\bpos\d*\b|pos[-_\s]?80|pos[-_\s]?58|pos[-_\s]?76|thermal|receipt|bill\s*printer|counter\s*printer|slip\s*printer|gainscha|ga-?[ep]\d+|\be200\w*\b|xprinter|\bxp[-_\s]?\w+|80mm|58mm|72mm|76mm|2\s*inch|3\s*inch|epson\s*tm|\btm-[tm]\d*\b|bixolon|\bsrp[-_\s]?\d+\b|star\s*tsp|\btsp\d+\b|mc-?print|sewoo|\bslk[-_\s]?\w+|rongta|\brp\d+\w*\b|hoin|\bhop[-_\s]?\w+|zjiang|\bzj[-_\s]?\d+\b|munbyn|gprinter|\bgp[-_\s]?\d*\b|snbc|\bbtp[-_\s]?\w+|citizen\s*ct|\btvs[-_\s]?\w+|everycom|\bec[-_\s]?\d+\w*|rugtek|\bbp[-_\s]?\d+|zywell|zonerich|sprt|sunmi|seiko|sam4s|custom\s*k\d*|wincor|generic\s*\/?\s*text)/i;

const VIRTUAL_PDF_PRINTER_REGEX =
  /(microsoft\s+print\s+to\s+pdf|onenote|fax|xps\s+document\s+writer|adobe\s+pdf|foxit\s+pdf|cutepdf|pdfcreator|send\s+to\s+onenote)/i;

function combinedPrinterText(printer: Pick<PrinterDeviceLike, 'name' | 'displayName' | 'description'>): string {
  return `${printer.name || ''} ${printer.displayName || ''} ${printer.description || ''}`.trim();
}

export function isBarcodePrinterName(
  name?: string,
  displayName?: string,
  description?: string
): boolean {
  const combined = `${name || ''} ${displayName || ''} ${description || ''}`.trim();
  if (!combined) return false;
  return BARCODE_PRINTER_REGEX.test(combined);
}

export function isThermalReceiptPrinterName(
  name?: string,
  displayName?: string,
  description?: string
): boolean {
  const combined = `${name || ''} ${displayName || ''} ${description || ''}`.trim();
  if (!combined) return false;
  if (BARCODE_PRINTER_REGEX.test(combined)) return false;
  return THERMAL_RECEIPT_PRINTER_REGEX.test(combined);
}

export function isVirtualPrinterName(
  name?: string,
  displayName?: string,
  description?: string
): boolean {
  const combined = `${name || ''} ${displayName || ''} ${description || ''}`.trim();
  if (!combined) return false;
  return VIRTUAL_PDF_PRINTER_REGEX.test(combined);
}

export function classifyPrinterRole(
  printer: PrinterDeviceLike
): 'barcode' | 'thermal' | 'a4' | 'virtual' {
  const text = combinedPrinterText(printer);
  if (BARCODE_PRINTER_REGEX.test(text)) return 'barcode';
  if (THERMAL_RECEIPT_PRINTER_REGEX.test(text)) return 'thermal';
  if (VIRTUAL_PDF_PRINTER_REGEX.test(text)) return 'virtual';
  return 'a4';
}

function findMatchingPrinter(
  printers: PrinterDeviceLike[],
  targetName?: string
): PrinterDeviceLike | undefined {
  const target = (targetName || '').trim().toLowerCase();
  if (!target) return undefined;
  return (
    printers.find((p) => (p.name || '').trim().toLowerCase() === target) ||
    printers.find((p) => (p.displayName || '').trim().toLowerCase() === target) ||
    printers.find((p) => combinedPrinterText(p).toLowerCase().includes(target))
  );
}

export function autoDetectReceiptPrinter(
  printers: PrinterDeviceLike[]
): PrinterDeviceLike | undefined {
  const thermals = printers.filter((p) => classifyPrinterRole(p) === 'thermal');
  if (thermals.length > 0) {
    return thermals.find((p) => p.isDefault) || thermals[0];
  }
  return undefined;
}

export function autoDetectBarcodePrinter(
  printers: PrinterDeviceLike[]
): PrinterDeviceLike | undefined {
  const barcodes = printers.filter((p) => classifyPrinterRole(p) === 'barcode');
  if (barcodes.length > 0) {
    return barcodes.find((p) => p.isDefault) || barcodes[0];
  }
  return undefined;
}

export function autoDetectA4Printer(
  printers: PrinterDeviceLike[]
): PrinterDeviceLike | undefined {
  const standards = printers.filter((p) => classifyPrinterRole(p) === 'a4');
  if (standards.length > 0) {
    return standards.find((p) => p.isDefault) || standards[0];
  }
  return undefined;
}

export function resolveTargetPrinterForRole(
  printers: PrinterDeviceLike[],
  role: PrinterRole,
  settings?: Partial<ShopSettings>
): {
  printerName?: string;
  matchedBy?: 'saved' | 'auto-detect' | 'default' | 'fallback';
  error?: string;
} {
  const savedReceipt = (settings?.silentPrinterName || '').trim();
  const savedBarcode = (settings?.barcodePrinterName || '').trim();

  if (!printers || printers.length === 0) {
    if (role === 'receipt' && savedReceipt) {
      return { printerName: savedReceipt, matchedBy: 'saved' };
    }
    if (role === 'barcode' && savedBarcode) {
      return { printerName: savedBarcode, matchedBy: 'saved' };
    }
    return {
      error:
        role === 'barcode'
          ? 'No Windows printers detected for barcode label printing.'
          : 'No Windows printers detected.',
    };
  }

  if (role === 'receipt') {
    if (savedReceipt) {
      const savedMatch = findMatchingPrinter(printers, savedReceipt);
      if (savedMatch) {
        return { printerName: savedMatch.name, matchedBy: 'saved' };
      }
    }

    const thermal = autoDetectReceiptPrinter(printers);
    if (thermal) {
      return { printerName: thermal.name, matchedBy: 'auto-detect' };
    }

    const def = printers.find((p) => p.isDefault);
    if (def && classifyPrinterRole(def) !== 'barcode' && classifyPrinterRole(def) !== 'virtual') {
      return { printerName: def.name, matchedBy: 'default' };
    }

    const nonBarcodePhysical = printers.find(
      (p) => classifyPrinterRole(p) !== 'barcode' && classifyPrinterRole(p) !== 'virtual'
    );
    if (nonBarcodePhysical) {
      return { printerName: nonBarcodePhysical.name, matchedBy: 'fallback' };
    }

    return {
      error:
        'No Thermal Receipt printer detected (saved or POS80/Thermal printer not found; skipped barcode printer).',
    };
  }

  if (role === 'barcode') {
    if (savedBarcode) {
      const savedMatch = findMatchingPrinter(printers, savedBarcode);
      if (savedMatch) {
        return { printerName: savedMatch.name, matchedBy: 'saved' };
      }
    }

    const barcode = autoDetectBarcodePrinter(printers);
    if (barcode) {
      return { printerName: barcode.name, matchedBy: 'auto-detect' };
    }

    return {
      error:
        'No Barcode label printer detected (Zebra / ZDesigner / ZD / TSC / ZPL not found in Windows printer list).',
    };
  }

  // role === 'a4'
  const a4Printer = autoDetectA4Printer(printers);
  if (a4Printer) {
    return { printerName: a4Printer.name, matchedBy: a4Printer.isDefault ? 'default' : 'auto-detect' };
  }

  const def = printers.find((p) => p.isDefault);
  if (def && classifyPrinterRole(def) !== 'barcode' && classifyPrinterRole(def) !== 'thermal') {
    return { printerName: def.name, matchedBy: 'default' };
  }

  const pdfOrAny = printers.find(
    (p) => classifyPrinterRole(p) !== 'barcode' && classifyPrinterRole(p) !== 'thermal'
  );
  if (pdfOrAny) {
    return { printerName: pdfOrAny.name, matchedBy: 'fallback' };
  }

  return {
    error: 'No A4 / standard printer found in Windows printer list.',
  };
}
