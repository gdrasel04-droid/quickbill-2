import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
  Warehouse,
  RefreshCw,
} from 'lucide-react';
import { Godown, InventoryItem, ShopSettings } from '../types';
import { formatCurrency } from '../utils/helpers';
import { MAIN_SHOWROOM_ID, MAIN_SHOWROOM_LABEL } from '../utils/godowns';
import {
  ImportColumnMapping,
  ImportDuplicateMode,
  ImportFieldKey,
  InventoryImportPreviewRow,
  ParsedSpreadsheetResult,
  autoDetectImportMapping,
  buildInventoryImportPreview,
  buildInventoryItemsFromImport,
  downloadSampleInventoryCsv,
  parseInventorySpreadsheet,
} from '../utils/inventoryImport';
import { rsAlert } from './RSDialog';

interface InventoryImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  godowns?: Godown[];
  settings: ShopSettings;
  onConfirmImport: (itemsToUpsert: InventoryItem[]) => Promise<void> | void;
}

const MAPPING_FIELDS: { key: ImportFieldKey; label: string; required?: boolean }[] = [
  { key: 'name', label: 'Item Name', required: true },
  { key: 'buyPrice', label: 'Purchase / Buy Price' },
  { key: 'sellPrice', label: 'Sale / Selling Price' },
  { key: 'stockQuantity', label: 'Stock Quantity' },
  { key: 'brand', label: 'Brand' },
  { key: 'category', label: 'Category' },
  { key: 'barcode', label: 'Item Code / Barcode' },
  { key: 'description', label: 'Description / Warranty' },
  { key: 'imeis', label: 'IMEI / Serial Numbers' },
];

export const InventoryImportModal: React.FC<InventoryImportModalProps> = ({
  isOpen,
  onClose,
  inventory,
  godowns = [],
  settings,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [parsedSheet, setParsedSheet] = useState<ParsedSpreadsheetResult | null>(null);
  const [mapping, setMapping] = useState<ImportColumnMapping | null>(null);
  const [duplicateMode, setDuplicateMode] = useState<ImportDuplicateMode>('update_existing');
  const [targetLocationId, setTargetLocationId] = useState<string>(MAIN_SHOWROOM_ID);
  const [deselectedRowIndices, setDeselectedRowIndices] = useState<Set<number>>(new Set());
  const [parseError, setParseError] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);

  const activeGodowns = useMemo(
    () => godowns.filter((g) => g && g.status !== 'inactive'),
    [godowns]
  );

  useEffect(() => {
    if (!isOpen) {
      setFileName('');
      setParsedSheet(null);
      setMapping(null);
      setDeselectedRowIndices(new Set());
      setParseError('');
      setIsDragging(false);
      setIsImporting(false);
      setTargetLocationId(MAIN_SHOWROOM_ID);
      setDuplicateMode('update_existing');
    }
  }, [isOpen]);

  const processSelectedFile = async (file: File) => {
    setParseError('');
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (!['csv', 'xlsx', 'xls'].includes(ext)) {
        setParseError('Please select a valid .csv, .xlsx, or .xls spreadsheet file.');
        return;
      }
      const buffer = await file.arrayBuffer();
      const parsed = parseInventorySpreadsheet(buffer);
      if (parsed.headers.length === 0 || parsed.rows.length === 0) {
        setParseError('No item rows were found inside this spreadsheet.');
        return;
      }
      setFileName(file.name);
      setParsedSheet(parsed);
      setMapping(autoDetectImportMapping(parsed.headers));
      setDeselectedRowIndices(new Set());
    } catch (err: any) {
      setParseError(err?.message || 'Failed to read spreadsheet file. Ensure it is a valid CSV or Excel file.');
    }
  };

  const previewRows: InventoryImportPreviewRow[] = useMemo(() => {
    if (!parsedSheet || !mapping || mapping.name === null) return [];
    return buildInventoryImportPreview({
      rows: parsedSheet.rows,
      mapping,
      existingInventory: inventory,
      duplicateMode,
    });
  }, [parsedSheet, mapping, inventory, duplicateMode]);

  const actionableRows = useMemo(
    () => previewRows.filter((r) => r.status === 'new' || r.status === 'update'),
    [previewRows]
  );

  const selectedRows = useMemo(
    () => actionableRows.filter((r) => !deselectedRowIndices.has(r.rowIndex)),
    [actionableRows, deselectedRowIndices]
  );

  const counts = useMemo(() => {
    let newCount = 0;
    let updateCount = 0;
    let skippedCount = 0;
    for (const r of previewRows) {
      if (r.status === 'new' && !deselectedRowIndices.has(r.rowIndex)) newCount++;
      else if (r.status === 'update' && !deselectedRowIndices.has(r.rowIndex)) updateCount++;
      else if (r.status === 'skipped') skippedCount++;
    }
    return {
      newCount,
      updateCount,
      skippedCount,
      selectedTotal: selectedRows.length,
    };
  }, [previewRows, deselectedRowIndices, selectedRows.length]);

  const handleToggleRow = (rowIndex: number) => {
    setDeselectedRowIndices((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (selectedRows.length === actionableRows.length) {
      setDeselectedRowIndices(new Set(actionableRows.map((r) => r.rowIndex)));
    } else {
      setDeselectedRowIndices(new Set());
    }
  };

  const handleRunImport = async () => {
    if (!mapping || mapping.name === null) {
      setParseError('Please map the "Item Name" column first.');
      return;
    }
    if (selectedRows.length === 0) {
      setParseError('Select at least one valid item row to import.');
      return;
    }

    setIsImporting(true);
    try {
      const result = buildInventoryItemsFromImport({
        selectedRows,
        existingInventory: inventory,
        settings,
        targetLocationId,
      });

      if (result.itemsToUpsert.length === 0) {
        setParseError('No changes to import.');
        setIsImporting(false);
        return;
      }

      await onConfirmImport(result.itemsToUpsert);
      onClose();
      await rsAlert(
        `Successfully imported ${result.createdCount} new item(s) and updated ${result.updatedCount} existing item(s).`,
        'CSV / Excel Import Complete'
      );
    } catch (err: any) {
      setParseError(err?.message || 'Failed importing items into inventory.');
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate">
                Import Items from CSV / Excel (Vyapar &amp; Spreadsheet)
              </h3>
              <p className="text-xs text-slate-500 truncate">
                Upload .csv, .xlsx, or .xls exported from Vyapar or any spreadsheet to bulk-add or restock items.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadSampleInventoryCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer"
              title="Download Sample CSV Template"
            >
              <Download className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Sample CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
              aria-label="Close import modal"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void processSelectedFile(file);
              e.target.value = '';
            }}
          />

          {!parsedSheet ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void processSelectedFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center cursor-pointer transition-all ${
                isDragging
                  ? 'border-emerald-500 bg-emerald-50/70'
                  : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50'
              }`}
            >
              <Upload className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
              <h4 className="text-sm sm:text-base font-bold text-slate-900">
                Click to choose CSV / Excel file or drag &amp; drop here
              </h4>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Supports Vyapar Item Reports (.xlsx / .csv) as well as custom spreadsheets with Item Name, Purchase Price, Sale Price, Stock Qty, Brand, Category &amp; Item Code.
              </p>
              <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-sm">
                <FileSpreadsheet className="w-4 h-4" />
                Browse CSV / Excel File
              </div>
            </div>
          ) : (
            <>
              {/* Loaded File Banner & Import Options */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div className="flex items-center justify-between gap-2 bg-white px-3 py-2.5 rounded-lg border border-slate-200">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-500">Loaded File</div>
                    <div className="text-xs font-bold text-slate-900 truncate">{fileName}</div>
                    <div className="text-[11px] text-emerald-700 font-medium">
                      Sheet: {parsedSheet.sheetName} · {parsedSheet.rows.length} rows
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                <div className="bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 mb-1">
                    <Warehouse className="w-3 h-3 text-indigo-600" />
                    Target Stock Location
                  </label>
                  <select
                    value={targetLocationId}
                    onChange={(e) => setTargetLocationId(e.target.value)}
                    className="w-full text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value={MAIN_SHOWROOM_ID}>{MAIN_SHOWROOM_LABEL}</option>
                    {activeGodowns.map((g) => (
                      <option key={g.id} value={g.id}>
                        Godown: {g.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <label className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 mb-1">
                    <RefreshCw className="w-3 h-3 text-blue-600" />
                    Duplicate Item Rule
                  </label>
                  <select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value as ImportDuplicateMode)}
                    className="w-full text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="update_existing">Add Stock &amp; Update Existing Prices</option>
                    <option value="skip_existing">Skip Existing Items</option>
                    <option value="create_new">Create as Separate New Items</option>
                  </select>
                </div>
              </div>

              {/* Column Mapping */}
              {mapping && (
                <div className="border border-slate-200 rounded-xl p-3.5 bg-white">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <h4 className="text-xs font-bold text-slate-800">
                      Column Mapping (Auto-Detected from Spreadsheet Headers)
                    </h4>
                    {mapping.name === null && (
                      <span className="text-[11px] font-semibold text-rose-600">
                        * Select the &quot;Item Name&quot; column to preview rows
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {MAPPING_FIELDS.map((field) => (
                      <div key={field.key}>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          {field.label}
                          {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                        </label>
                        <select
                          value={mapping[field.key] === null ? '' : String(mapping[field.key])}
                          onChange={(e) => {
                            const val = e.target.value === '' ? null : Number(e.target.value);
                            setMapping((prev) => (prev ? { ...prev, [field.key]: val } : prev));
                          }}
                          className={`w-full text-xs rounded-lg px-2 py-1.5 border focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                            field.required && mapping[field.key] === null
                              ? 'border-rose-400 bg-rose-50 text-rose-900'
                              : 'border-slate-200 bg-slate-50 text-slate-800'
                          }`}
                        >
                          <option value="">-- Ignore --</option>
                          {parsedSheet.headers.map((h, idx) => (
                            <option key={`${idx}-${h}`} value={String(idx)}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview Summary & Table */}
              {previewRows.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                        New: {counts.newCount}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                        Update Existing: {counts.updateCount}
                      </span>
                      {counts.skippedCount > 0 && (
                        <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 border border-slate-200 font-semibold">
                          Skipped: {counts.skippedCount}
                        </span>
                      )}
                    </div>

                    {actionableRows.length > 0 && (
                      <button
                        type="button"
                        onClick={handleToggleAll}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        {selectedRows.length === actionableRows.length
                          ? 'Deselect All'
                          : 'Select All Ready Rows'}
                      </button>
                    )}
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="max-h-72 overflow-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                          <tr className="text-[11px] font-bold text-slate-600">
                            <th className="py-2 px-2.5 w-8 text-center">Use</th>
                            <th className="py-2 px-2.5">Status</th>
                            <th className="py-2 px-2.5">Item Name</th>
                            <th className="py-2 px-2.5">Brand</th>
                            <th className="py-2 px-2.5">Category</th>
                            <th className="py-2 px-2.5 text-right">Buy Price</th>
                            <th className="py-2 px-2.5 text-right">Sale Price</th>
                            <th className="py-2 px-2.5 text-right">Qty</th>
                            <th className="py-2 px-2.5">Item Code</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {previewRows.slice(0, 300).map((row) => {
                            const isSelectable = row.status === 'new' || row.status === 'update';
                            const isChecked = isSelectable && !deselectedRowIndices.has(row.rowIndex);
                            return (
                              <tr
                                key={`${row.rowIndex}-${row.name}`}
                                className={
                                  row.status === 'skipped'
                                    ? 'bg-slate-50/60 text-slate-400'
                                    : isChecked
                                    ? 'hover:bg-blue-50/30'
                                    : 'opacity-50'
                                }
                              >
                                <td className="py-2 px-2.5 text-center">
                                  {isSelectable ? (
                                    <input
                                      type="checkbox"
                                      checked={isChecked}
                                      onChange={() => handleToggleRow(row.rowIndex)}
                                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                                    />
                                  ) : (
                                    <span>-</span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 whitespace-nowrap">
                                  {row.status === 'new' && (
                                    <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                      NEW
                                    </span>
                                  )}
                                  {row.status === 'update' && (
                                    <span
                                      className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[10px] font-bold"
                                      title={row.reason}
                                    >
                                      UPDATE
                                    </span>
                                  )}
                                  {row.status === 'skipped' && (
                                    <span
                                      className="px-2 py-0.5 rounded bg-slate-200 text-slate-600 text-[10px] font-bold"
                                      title={row.reason}
                                    >
                                      SKIP
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 font-semibold text-slate-900 max-w-[220px] truncate">
                                  {row.name}
                                  {row.reason && row.status === 'update' && (
                                    <div className="text-[10px] font-normal text-blue-600 truncate">
                                      {row.reason}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-2.5">{row.brand}</td>
                                <td className="py-2 px-2.5 whitespace-nowrap">{row.category}</td>
                                <td className="py-2 px-2.5 text-right tabular-nums">
                                  {formatCurrency(row.buyPrice, settings.currency)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-semibold tabular-nums">
                                  {formatCurrency(row.sellPrice, settings.currency)}
                                </td>
                                <td className="py-2 px-2.5 text-right font-bold tabular-nums">
                                  {row.stockQuantity}
                                </td>
                                <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 max-w-[120px] truncate">
                                  {row.barcode || 'Auto'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {previewRows.length > 300 && (
                      <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                        Showing first 300 rows in preview; all {selectedRows.length} selected rows will be imported.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {parseError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-500 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Automatically generates unique barcodes &amp; syncs safely to Cloud / Offline queue.
            </span>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isImporting}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleRunImport}
              disabled={isImporting || selectedRows.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>
                {isImporting
                  ? 'Importing Items...'
                  : `Import ${counts.selectedTotal} Item${counts.selectedTotal === 1 ? '' : 's'}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
