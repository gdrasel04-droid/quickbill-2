import { Invoice, RepairJob, ShopSettings } from '../types';
import { buildA4InvoiceDocument, printA4InvoiceDocument } from './a4InvoicePrinter';
import { PrinterRole, resolveTargetPrinterForRole } from './printerDetection';
import {
  buildThermalReceiptDocument,
  buildThermalRepairTicketDocument,
  isDesktopApp,
  printThermalReceipt,
  printThermalRepairTicket,
  ThermalPaperWidth,
} from './thermalReceiptPrinter';

export interface SilentPrintPayload {
  html: string;
  bodyHtml: string;
  css: string;
  baseUrl?: string;
  printerName?: string;
  printerRole?: PrinterRole;
  paperWidth: ThermalPaperWidth | 'a4' | 'barcode';
  printWidthMm: number;
  pageSizeMm?: { width: number; height: number };
  silent: boolean;
  jobTitle: string;
}

export interface SilentPrintResult {
  printed: boolean;
  mode: 'electron-silent' | 'browser-dialog' | 'silent-failed';
  printerUsed?: string;
  error?: string;
  fallbackFromSilentError?: string;
}

type ElectronSilentHandler = (
  payload: SilentPrintPayload
) => Promise<{ success?: boolean; printerUsed?: string; error?: string } | boolean | void>;

function resolveElectronSilentHandler(): {
  kind: string;
  invoke: ElectronSilentHandler;
} | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    electronAPI?: { silentPrint?: ElectronSilentHandler };
    electronPOS?: { silentPrint?: ElectronSilentHandler };
    quickBillElectron?: { silentPrint?: ElectronSilentHandler };
    require?: (id: string) => {
      ipcRenderer?: {
        invoke?: (channel: string, payload: SilentPrintPayload) => Promise<any>;
      };
    };
  };

  if (typeof win.electronAPI?.silentPrint === 'function') {
    return {
      kind: 'window.electronAPI.silentPrint',
      invoke: (payload) => win.electronAPI!.silentPrint!(payload),
    };
  }
  if (typeof win.electronPOS?.silentPrint === 'function') {
    return {
      kind: 'window.electronPOS.silentPrint',
      invoke: (payload) => win.electronPOS!.silentPrint!(payload),
    };
  }
  if (typeof win.quickBillElectron?.silentPrint === 'function') {
    return {
      kind: 'window.quickBillElectron.silentPrint',
      invoke: (payload) => win.quickBillElectron!.silentPrint!(payload),
    };
  }

  try {
    if (typeof win.require === 'function') {
      const electronMod = win.require('electron');
      if (typeof electronMod?.ipcRenderer?.invoke === 'function') {
        return {
          kind: 'ipcRenderer.invoke(quickbill:silent-print)',
          invoke: (payload) =>
            electronMod.ipcRenderer!.invoke!('quickbill:silent-print', payload),
        };
      }
    }
  } catch {
    // nodeIntegration is disabled; rely on contextBridge preload API
  }

  return null;
}

export interface DetectedPrinterInfo {
  name: string;
  displayName?: string;
  description?: string;
  isDefault?: boolean;
}

export async function getAvailableElectronPrinters(): Promise<DetectedPrinterInfo[]> {
  if (typeof window === 'undefined') return [];
  const win = window as unknown as {
    electronAPI?: { getPrinters?: () => Promise<DetectedPrinterInfo[]> };
  };
  if (typeof win.electronAPI?.getPrinters !== 'function') return [];
  try {
    const list = await win.electronAPI.getPrinters();
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function getSilentPrintBridgeInfo(): {
  isDesktopWrapper: boolean;
  hasSilentBridge: boolean;
  bridgeMethod: string | null;
} {
  const handler = resolveElectronSilentHandler();
  return {
    isDesktopWrapper: isDesktopApp(),
    hasSilentBridge: Boolean(handler),
    bridgeMethod: handler?.kind || null,
  };
}

async function invokeElectronSilentJob(
  bridge: NonNullable<ReturnType<typeof resolveElectronSilentHandler>>,
  payload: SilentPrintPayload
): Promise<SilentPrintResult> {
  const isBarcodeJob =
    payload.printerRole === 'barcode' || payload.paperWidth === 'barcode';
  const raceTimeoutMs = isBarcodeJob ? 20000 : 2000;
  try {
    const res = await Promise.race([
      bridge.invoke(payload),
      new Promise<{ success: false; error: string }>((resolve) =>
        setTimeout(
          () =>
            resolve({
              success: false,
              error: isBarcodeJob
                ? 'Barcode silent print timed out after 20s.'
                : 'Thermal silent print did not respond in 2s.',
            }),
          raceTimeoutMs
        )
      ),
    ]);
    if (
      res === false ||
      (typeof res === 'object' && res !== null && res.success === false)
    ) {
      const errMsg =
        typeof res === 'object' && res !== null && res.error
          ? String(res.error)
          : 'Silent printer unavailable or failed.';
      return {
        printed: false,
        mode: 'silent-failed',
        error: errMsg,
      };
    }
    const printerUsed =
      typeof res === 'object' &&
      res !== null &&
      'printerUsed' in res &&
      res.printerUsed
        ? String(res.printerUsed)
        : payload.printerName;
    return { printed: true, mode: 'electron-silent', printerUsed };
  } catch (err: any) {
    return {
      printed: false,
      mode: 'silent-failed',
      error: err?.message || 'Electron silent print bridge error.',
    };
  }
}

/**
 * Resolves the target printer from installed Windows/OS printers when in Electron,
 * ensuring receipts go to POS80/Thermal even if Windows default is Zebra Barcode.
 */
async function resolvePrinterNameWithElectronList(
  role: PrinterRole,
  settings: ShopSettings
): Promise<{ printerName?: string; error?: string }> {
  const printers = await getAvailableElectronPrinters();
  if (printers.length > 0) {
    const resolved = resolveTargetPrinterForRole(printers, role, settings);
    return { printerName: resolved.printerName, error: resolved.error };
  }
  // Fallback to explicitly saved name if printer listing returned empty
  if (role === 'receipt') {
    return { printerName: (settings.silentPrinterName || '').trim() || undefined };
  }
  if (role === 'barcode') {
    return { printerName: (settings.barcodePrinterName || '').trim() || undefined };
  }
  return {};
}

function openInvoiceBrowserPrintDialog(
  invoice: Invoice,
  settings: ShopSettings,
  targetFormat: 'thermal-80' | 'thermal-58' | 'a4',
  immediate: boolean = true
): void {
  if (targetFormat === 'a4') {
    printA4InvoiceDocument(invoice, settings, immediate);
    return;
  }
  const paperWidth: ThermalPaperWidth = targetFormat === 'thermal-58' ? '58mm' : '80mm';
  printThermalReceipt(invoice, settings, paperWidth, undefined, immediate);
}

export async function printBillBySettingsSmart(
  invoice: Invoice,
  settings: ShopSettings,
  options?: {
    formatOverride?: 'thermal-80' | 'thermal-58' | 'a4';
    strictNoPopup?: boolean;
  }
): Promise<SilentPrintResult> {
  const targetFormat = options?.formatOverride || settings.ctrlPPrintFormat || 'thermal-80';
  const silentEnabled = settings.silentPrintEnabled !== false;
  const allowPopupFallback = options?.strictNoPopup !== true;

  // When Silent Print is OFF: open Print Preview / Printer Selection Dialog immediately in 0ms
  if (!silentEnabled) {
    openInvoiceBrowserPrintDialog(invoice, settings, targetFormat, true);
    return { printed: true, mode: 'browser-dialog' };
  }

  const bridge = resolveElectronSilentHandler();
  const baseUrl =
    typeof window !== 'undefined' && /^https?:$/i.test(window.location?.protocol || '')
      ? `${window.location.origin}/`
      : undefined;

  if (bridge) {
    let silentRes: SilentPrintResult;
    if (targetFormat === 'a4') {
      const a4Doc = buildA4InvoiceDocument(invoice, settings);
      const target = await resolvePrinterNameWithElectronList('a4', settings);
      if (target.error && !target.printerName) {
        silentRes = {
          printed: false,
          mode: 'silent-failed',
          error: target.error,
        };
      } else {
        silentRes = await invokeElectronSilentJob(bridge, {
          html: a4Doc.fullHtml,
          bodyHtml: a4Doc.bodyInnerHtml,
          css: a4Doc.innerCss,
          baseUrl,
          printerName: target.printerName,
          printerRole: 'a4',
          paperWidth: 'a4',
          printWidthMm: 210,
          silent: true,
          jobTitle: a4Doc.docTitle,
        });
      }
    } else {
      const paperWidth: ThermalPaperWidth = targetFormat === 'thermal-58' ? '58mm' : '80mm';
      const built = buildThermalReceiptDocument(invoice, settings, paperWidth);
      const target = await resolvePrinterNameWithElectronList('receipt', settings);
      if (target.error && !target.printerName) {
        silentRes = {
          printed: false,
          mode: 'silent-failed',
          error: target.error,
        };
      } else {
        silentRes = await invokeElectronSilentJob(bridge, {
          html: built.fullHtml,
          bodyHtml: built.bodyInnerHtml,
          css: built.innerCss,
          baseUrl,
          printerName: target.printerName,
          printerRole: 'receipt',
          paperWidth,
          printWidthMm: paperWidth === '58mm' ? 58 : 80,
          silent: true,
          jobTitle: built.docTitle,
        });
      }
    }

    if (silentRes.printed) {
      return silentRes;
    }

    if (!allowPopupFallback) {
      return silentRes;
    }

    // Silent print failed or timed out at 2s -> immediately open Print Preview / Printer Dialog
    openInvoiceBrowserPrintDialog(invoice, settings, targetFormat, true);
    return {
      printed: true,
      mode: 'browser-dialog',
      fallbackFromSilentError: silentRes.error,
    };
  }

  if (!allowPopupFallback) {
    return {
      printed: false,
      mode: 'silent-failed',
      error: 'Silent printer bridge unavailable — skipped browser print popup.',
    };
  }

  openInvoiceBrowserPrintDialog(invoice, settings, targetFormat, true);
  return { printed: true, mode: 'browser-dialog' };
}

/**
 * Backward-compatible wrapper calling unified printBillBySettingsSmart.
 */
export async function printThermalReceiptSmart(
  invoice: Invoice,
  settings: ShopSettings,
  paperWidth: ThermalPaperWidth = '80mm',
  strictNoPopup?: boolean
): Promise<SilentPrintResult> {
  return printBillBySettingsSmart(invoice, settings, {
    formatOverride: paperWidth === '58mm' ? 'thermal-58' : 'thermal-80',
    strictNoPopup,
  });
}

/**
 * Prints a Repair Ticket silently on Thermal Receipt Printer in Electron/Desktop mode,
 * with 2-second fallback to Print Preview / Dialog if driver stalls or Silent Print is OFF.
 */
export async function printThermalRepairTicketSmart(
  repair: RepairJob,
  settings: ShopSettings,
  paperWidth: ThermalPaperWidth = '80mm',
  strictNoPopup?: boolean
): Promise<SilentPrintResult> {
  const silentEnabled = settings.silentPrintEnabled !== false;
  const allowPopupFallback = strictNoPopup !== true;

  if (!silentEnabled) {
    printThermalRepairTicket(repair, settings, paperWidth, true);
    return { printed: true, mode: 'browser-dialog' };
  }

  const bridge = resolveElectronSilentHandler();
  const built = buildThermalRepairTicketDocument(repair, settings, paperWidth);

  const baseUrl =
    typeof window !== 'undefined' && /^https?:$/i.test(window.location?.protocol || '')
      ? `${window.location.origin}/`
      : undefined;

  if (bridge) {
    const target = await resolvePrinterNameWithElectronList('receipt', settings);
    const silentRes =
      target.error && !target.printerName
        ? ({
            printed: false,
            mode: 'silent-failed',
            error: target.error,
          } as SilentPrintResult)
        : await invokeElectronSilentJob(bridge, {
            html: built.fullHtml,
            bodyHtml: built.bodyInnerHtml,
            css: built.innerCss,
            baseUrl,
            printerName: target.printerName,
            printerRole: 'receipt',
            paperWidth,
            printWidthMm: paperWidth === '58mm' ? 58 : 80,
            silent: true,
            jobTitle: built.docTitle,
          });

    if (silentRes.printed) {
      return silentRes;
    }
    if (!allowPopupFallback) {
      return silentRes;
    }
    printThermalRepairTicket(repair, settings, paperWidth, true);
    return {
      printed: true,
      mode: 'browser-dialog',
      fallbackFromSilentError: silentRes.error,
    };
  }

  if (!allowPopupFallback) {
    return {
      printed: false,
      mode: 'silent-failed',
      error: 'Silent printer bridge unavailable — skipped popup.',
    };
  }

  printThermalRepairTicket(repair, settings, paperWidth, true);
  return { printed: true, mode: 'browser-dialog' };
}

/**
 * Prints Barcode Labels silently via Electron IPC targeting the Barcode Printer
 * (e.g. ZDesigner ZD220-203dpi ZPL / Zebra / TSC) without falling back to popup in Desktop mode.
 */
export async function printBarcodeHtmlSmart(
  fullHtml: string,
  settings: ShopSettings,
  options?: {
    isThermalLabel?: boolean;
    widthMm?: number;
    heightMm?: number;
    jobTitle?: string;
    strictNoPopup?: boolean;
  }
): Promise<SilentPrintResult> {
  const silentEnabled = settings.silentPrintEnabled !== false;
  const bridge = silentEnabled ? resolveElectronSilentHandler() : null;
  const desktopMode = isDesktopApp();
  const strictNoPopup = options?.strictNoPopup ?? (desktopMode || Boolean(bridge));
  const isThermal = options?.isThermalLabel !== false;
  const widthMm = options?.widthMm || 38;
  const heightMm = options?.heightMm || 25;

  const baseUrl =
    typeof window !== 'undefined' && /^https?:$/i.test(window.location?.protocol || '')
      ? `${window.location.origin}/`
      : undefined;

  if (bridge) {
    const role: PrinterRole = isThermal ? 'barcode' : 'a4';
    const target = await resolvePrinterNameWithElectronList(role, settings);
    if (target.error && !target.printerName) {
      return {
        printed: false,
        mode: 'silent-failed',
        error: target.error,
      };
    }

    return invokeElectronSilentJob(bridge, {
      html: fullHtml,
      bodyHtml: '',
      css: '',
      baseUrl,
      printerName: target.printerName,
      printerRole: role,
      paperWidth: isThermal ? 'barcode' : 'a4',
      printWidthMm: isThermal ? widthMm : 210,
      pageSizeMm: isThermal ? { width: widthMm, height: heightMm } : undefined,
      silent: true,
      jobTitle: options?.jobTitle || 'Barcode Labels',
    });
  }

  if (strictNoPopup) {
    return {
      printed: false,
      mode: 'silent-failed',
      error: 'Barcode silent printer bridge unavailable — skipped popup.',
    };
  }

  return {
    printed: false,
    mode: 'silent-failed',
    error: 'Use iframe browser dialog outside Electron.',
  };
}

export const ELECTRON_MAIN_PRELOAD_SNIPPET = `// 1) In Electron preload.js:
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('electronAPI', {
  silentPrint: (payload) => ipcRenderer.invoke('quickbill:silent-print', payload),
  getPrinters: () => ipcRenderer.invoke('quickbill:get-printers'),
});

// 2) Built into electron-app/main.cjs:
// Auto-routes printerRole: 'receipt' -> POS80 / Gainscha / Thermal
// and printerRole: 'barcode' -> ZDesigner ZD220 / Zebra / TSC (zero popup fallback).`;
