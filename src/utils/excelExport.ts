import * as XLSX from 'xlsx';

export type ExcelCellValue = string | number | boolean | null | undefined;

export interface ExcelSheetInput {
  name: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: ExcelCellValue[][];
  summaryRows?: ExcelCellValue[][];
  colWidths?: number[];
}

export interface ExportWorkbookOptions {
  filename: string;
  sheets: ExcelSheetInput[];
}

const sanitizeSheetName = (rawName: string, usedNames: Set<string>): string => {
  const cleaned = String(rawName || 'Sheet')
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet';

  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
};

const normalizeCellValue = (val: ExcelCellValue): string | number | boolean => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  return String(val);
};

export const buildExcelWorkbook = (sheets: ExcelSheetInput[]): XLSX.WorkBook => {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  for (const sheet of sheets) {
    const sheetData: (string | number | boolean)[][] = [];
    if (sheet.title) {
      sheetData.push([sheet.title]);
    }
    if (sheet.subtitle) {
      sheetData.push([sheet.subtitle]);
    }
    if (sheet.title || sheet.subtitle) {
      sheetData.push([]);
    }

    sheetData.push(sheet.headers.map((h) => String(h ?? '')));

    for (const r of sheet.rows) {
      sheetData.push(r.map(normalizeCellValue));
    }

    if (sheet.summaryRows && sheet.summaryRows.length > 0) {
      sheetData.push([]);
      for (const sr of sheet.summaryRows) {
        sheetData.push(sr.map(normalizeCellValue));
      }
    }

    const ws = XLSX.utils.aoa_to_sheet(sheetData);

    // Auto-calculate comfortable column widths unless explicitly provided
    const colCount = Math.max(
      sheet.headers.length,
      ...sheet.rows.map((r) => r.length),
      ...(sheet.summaryRows || []).map((r) => r.length),
      1
    );

    const cols: XLSX.ColInfo[] = [];
    for (let c = 0; c < colCount; c++) {
      if (sheet.colWidths && typeof sheet.colWidths[c] === 'number') {
        cols.push({ wch: sheet.colWidths[c] });
        continue;
      }
      let maxLen = String(sheet.headers[c] || '').length;
      const startRowIdx = (sheet.title ? 1 : 0) + (sheet.subtitle ? 1 : 0) + (sheet.title || sheet.subtitle ? 1 : 0) + 1;
      for (let r = startRowIdx; r < sheetData.length; r++) {
        const cellVal = sheetData[r]?.[c];
        if (cellVal !== undefined && cellVal !== null && cellVal !== '') {
          const str = typeof cellVal === 'number' ? cellVal.toFixed(3) : String(cellVal);
          const longestLine = str.split('\n').reduce((m, line) => Math.max(m, line.length), 0);
          if (longestLine > maxLen) maxLen = longestLine;
        }
      }
      cols.push({ wch: Math.min(48, Math.max(11, maxLen + 3)) });
    }
    ws['!cols'] = cols;

    const finalName = sanitizeSheetName(sheet.name, usedNames);
    XLSX.utils.book_append_sheet(wb, ws, finalName);
  }

  return wb;
};

export function exportWorkbookToExcel(options: ExportWorkbookOptions): void;
export function exportWorkbookToExcel(filename: string, sheets: ExcelSheetInput[]): void;
export function exportWorkbookToExcel(
  optionsOrFilename: ExportWorkbookOptions | string,
  maybeSheets?: ExcelSheetInput[]
): void {
  const filename =
    typeof optionsOrFilename === 'string' ? optionsOrFilename : optionsOrFilename.filename;
  const sheets =
    typeof optionsOrFilename === 'string' ? maybeSheets || [] : optionsOrFilename.sheets;
  const wb = buildExcelWorkbook(sheets);
  const finalFilename = filename.toLowerCase().endsWith('.xlsx')
    ? filename
    : `${filename}.xlsx`;
  XLSX.writeFile(wb, finalFilename);
}

export const exportSingleSheetExcel = (options: {
  filename: string;
  sheetName: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: ExcelCellValue[][];
  summaryRows?: ExcelCellValue[][];
  colWidths?: number[];
}): void => {
  exportWorkbookToExcel({
    filename: options.filename,
    sheets: [
      {
        name: options.sheetName,
        title: options.title,
        subtitle: options.subtitle,
        headers: options.headers,
        rows: options.rows,
        summaryRows: options.summaryRows,
        colWidths: options.colWidths,
      },
    ],
  });
};
