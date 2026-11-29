import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

function configurePdfJsWorker(): void {
  if (typeof window !== 'undefined' && (pdfjsLib as any).GlobalWorkerOptions) {
    const gwo = (pdfjsLib as any).GlobalWorkerOptions;
    if (!gwo.workerSrc) {
      try {
        if (window.location.protocol === 'file:') {
          gwo.workerSrc = new URL('./pdf.worker.min.mjs', window.location.href).href;
        } else {
          gwo.workerSrc = new URL('/pdf.worker.min.mjs', window.location.origin).href;
        }
      } catch {
        gwo.workerSrc = '/pdf.worker.min.mjs';
      }
    }
  }
}

configurePdfJsWorker();

export interface ParsedBillItem {
  name: string;
  category?: string;
  brand?: string;
  quantity: number;
  unitPrice: number;
  sellPrice?: number;
  totalAmount: number;
  unit?: string;
  description?: string;
  serials?: string[];
  barcode?: string;
}

export interface ParsedBillData {
  supplierName?: string;
  supplierPhone?: string;
  billNumber?: string;
  billDate?: string;
  items: ParsedBillItem[];
  shipping?: number;
  adjustment?: number;
  totalAmount?: number;
}

function getCandidateParseEndpoints(): string[] {
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isHttpOrigin = currentOrigin.startsWith('http://') || currentOrigin.startsWith('https://');
  const isHttps = currentOrigin.startsWith('https://');

  const rawEndpoints: string[] = [];

  // 1. Netlify native serverless function endpoints (primary for Netlify deployments)
  rawEndpoints.push('/.netlify/functions/parse-bill');
  if (isHttpOrigin) {
    rawEndpoints.push(`${currentOrigin}/.netlify/functions/parse-bill`);
  }

  // 2. Relative API endpoints
  rawEndpoints.push('/api/parse-bill');
  rawEndpoints.push('/parse-bill');

  // 3. Current origin absolute endpoints
  if (isHttpOrigin) {
    rawEndpoints.push(`${currentOrigin}/api/parse-bill`);
    rawEndpoints.push(`${currentOrigin}/parse-bill`);
  }

  // 4. Localhost endpoints (only when on http: or file: to prevent browser mixed content blocks on HTTPS)
  if (!isHttps) {
    rawEndpoints.push('http://localhost:3000/api/parse-bill');
    rawEndpoints.push('http://127.0.0.1:3000/api/parse-bill');
  }

  return Array.from(new Set(rawEndpoints));
}

/**
 * Multi-tier resilient parser for supplier purchase bills & receipts.
 * Works seamlessly across Nativefier, Electron desktop apps, and web browsers.
 */
export async function parseSupplierBillMultiTier(
  fileBase64: string,
  mimeType: string,
  onStatusUpdate?: (status: string) => void
): Promise<ParsedBillData> {
  const cleanBase64 = fileBase64.replace(/^data:.*?;base64,/, '').replace(/[\r\n\s]+/g, '');
  let cleanMimeType = (mimeType || 'image/jpeg').toLowerCase();
  if (cleanMimeType.includes('pdf')) {
    cleanMimeType = 'application/pdf';
  } else if (cleanMimeType.includes('png')) {
    cleanMimeType = 'image/png';
  } else if (cleanMimeType.includes('webp')) {
    cleanMimeType = 'image/webp';
  } else if (cleanMimeType.includes('jpg') || cleanMimeType.includes('jpeg')) {
    cleanMimeType = 'image/jpeg';
  } else if (!cleanMimeType.startsWith('image/')) {
    cleanMimeType = 'image/jpeg';
  }

  const candidateEndpoints = getCandidateParseEndpoints();

  let lastError: Error | null = null;

  for (const endpoint of candidateEndpoints) {
    try {
      const isRemote = endpoint.startsWith('http');
      onStatusUpdate?.(
        isRemote
          ? 'Scanning invoice via RS-DATABASE Engine...'
          : 'Connecting to RS-DATABASE...'
      );

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 65000); // 65s timeout for thorough OCR processing

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ fileBase64: cleanBase64, mimeType: cleanMimeType }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';

      // If the response is HTML (e.g. Netlify 404 falling back to index.html or Google cookie redirect), skip
      if (!contentType.includes('application/json') && !contentType.includes('text/json')) {
        console.warn(`[RS-DATABASE] Endpoint ${endpoint} returned non-JSON (${contentType}), trying next candidate.`);
        continue;
      }

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const sanitized = sanitizeParsedData(json.data);
          if (sanitized.items.length > 0 || sanitized.supplierName || sanitized.billNumber) {
            return sanitized;
          }
        } else if (json.error) {
          lastError = new Error(json.error);
        }
      } else {
        const errJson = await res.json().catch(() => null);
        let errMsg = errJson?.error || `Server HTTP ${res.status}`;
        
        // Clean up raw Google API 429 quota exhaustion messages into clear, friendly guidance
        if (
          errMsg.includes('429') ||
          errMsg.includes('quota') ||
          errMsg.includes('RESOURCE_EXHAUSTED') ||
          res.status === 429
        ) {
          errMsg = 'RS-DATABASE: Daily/Minute scan limit reached on Free Tier. Please wait 30 seconds before uploading again, or use Quick Paste.';
        }
        
        lastError = new Error(errMsg);
        if (errMsg.includes('GEMINI_API_KEY') || errMsg.includes('limit reached')) {
          break;
        }
      }
    } catch (err: any) {
      lastError = err;
      console.warn(`[RS-DATABASE] Failed endpoint ${endpoint}:`, err?.message || err);
    }
  }

  // Tier 2 Real Local Extraction Fallback (No Demo Data):
  // Runs automatically when server / Netlify GEMINI_API_KEY is not configured, quota-limited (429), or offline.
  let localOcrAttempted = false;
  let localOcrError: Error | null = null;
  let partialLocalDoc: ParsedBillData | null = null;

  if (cleanMimeType === 'application/pdf') {
    try {
      onStatusUpdate?.('RS-DATABASE: Extracting invoice table directly from PDF...');
      const extractedText = await extractTextFromPdfUsingPdfJs(cleanBase64);
      if (extractedText && extractedText.trim().length > 10) {
        const doc = parsePastedInvoiceDocument(extractedText);
        if (doc.items.length > 0) {
          return {
            ...doc,
            billDate: doc.billDate || new Date().toISOString().slice(0, 10),
            totalAmount: doc.totalAmount || doc.items.reduce((s, i) => s + i.totalAmount, 0),
          };
        }
        partialLocalDoc = doc;
      }

      // Scanned / image-only PDF: render page(s) to PNG and run real Tesseract OCR
      if (typeof document !== 'undefined') {
        onStatusUpdate?.('RS-DATABASE: Running OCR on scanned PDF pages...');
        const pageImages = await renderPdfPagesToPngDataUrls(cleanBase64, 2);
        if (pageImages.length > 0) {
          localOcrAttempted = true;
          const ocrChunks: string[] = [];
          for (let idx = 0; idx < pageImages.length; idx++) {
            const pageBase64 = pageImages[idx].split(',')[1] || '';
            if (!pageBase64) continue;
            const pageText = await extractTextFromImageUsingTesseract(
              pageBase64,
              'image/png',
              onStatusUpdate,
              `Page ${idx + 1}/${pageImages.length}`
            );
            if (pageText.trim()) ocrChunks.push(pageText);
          }
          const combinedOcr = ocrChunks.join('\n');
          if (combinedOcr.trim()) {
            const ocrDoc = parsePastedInvoiceDocument(combinedOcr);
            if (ocrDoc.items.length > 0) {
              return {
                ...ocrDoc,
                billDate: ocrDoc.billDate || new Date().toISOString().slice(0, 10),
                totalAmount: ocrDoc.totalAmount || ocrDoc.items.reduce((s, i) => s + i.totalAmount, 0),
              };
            }
            partialLocalDoc = ocrDoc;
          }
        }
      }
    } catch (pdfErr: any) {
      localOcrError = pdfErr instanceof Error ? pdfErr : new Error(String(pdfErr));
      console.warn('[RS-DATABASE] Client PDF extraction fallback error:', pdfErr);
    }
  } else if (cleanMimeType.startsWith('image/')) {
    try {
      localOcrAttempted = true;
      onStatusUpdate?.('RS-DATABASE: Scanning PNG/Photo invoice locally...');
      const ocrText = await extractTextFromImageUsingTesseract(
        cleanBase64,
        cleanMimeType,
        onStatusUpdate
      );
      if (ocrText && ocrText.trim().length > 0) {
        const doc = parsePastedInvoiceDocument(ocrText);
        if (doc.items.length > 0) {
          return {
            ...doc,
            billDate: doc.billDate || new Date().toISOString().slice(0, 10),
            totalAmount: doc.totalAmount || doc.items.reduce((s, i) => s + i.totalAmount, 0),
          };
        }
        partialLocalDoc = doc;
      } else {
        partialLocalDoc = { items: [] };
      }
    } catch (ocrErr: any) {
      localOcrError = ocrErr instanceof Error ? ocrErr : new Error(String(ocrErr));
      console.warn('[RS-DATABASE] Client image OCR fallback failed:', ocrErr);
    }
  }

  // If local OCR ran cleanly without error, return real extracted result (even if 0 items)
  // so PurchasesView reports honestly without masking with fake demo data or Netlify key jargon.
  if (localOcrAttempted && !localOcrError && partialLocalDoc) {
    return partialLocalDoc;
  }

  if (partialLocalDoc && (partialLocalDoc.supplierName || partialLocalDoc.billNumber)) {
    return partialLocalDoc;
  }

  const rawErrMsg = String(lastError?.message || '');
  if (rawErrMsg.includes('GEMINI_API_KEY') && localOcrError) {
    throw new Error(
      `Offline OCR could not initialize (${localOcrError.message}). Please check internet or paste invoice text via Quick Paste.`
    );
  }
  throw lastError || localOcrError || new Error('Could not connect to RS-DATABASE server. File attached to draft.');
}

/**
 * Sends raw copied text (from Photo OCR, WhatsApp, or messy PDFs) to the lightweight AI text parser,
 * automatically falling back to the upgraded offline parser if offline or rate-limited.
 */
export async function parseBillTextWithAI(
  rawText: string,
  onStatusUpdate?: (status: string) => void
): Promise<ParsedBillData> {
  const cleanText = (rawText || '').trim();
  if (!cleanText) {
    return { items: [] };
  }

  const candidateEndpoints = getCandidateParseEndpoints();
  let lastError: Error | null = null;

  for (const endpoint of candidateEndpoints) {
    try {
      onStatusUpdate?.('RS-DATABASE দিয়ে টেক্সট সাজানো হচ্ছে...');
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 25000);

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ rawText: cleanText }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json') && !contentType.includes('text/json')) {
        continue;
      }

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) {
          const sanitized = sanitizeParsedData(json.data);
          if (sanitized.items.length > 0) {
            return sanitized;
          }
        } else if (json.error) {
          lastError = new Error(json.error);
        }
      } else {
        const errJson = await res.json().catch(() => null);
        lastError = new Error(errJson?.error || `Server HTTP ${res.status}`);
        if (res.status === 429 || String(lastError.message).includes('GEMINI_API_KEY')) {
          break;
        }
      }
    } catch (err: any) {
      lastError = err;
    }
  }

  // Seamless fallback to offline smart text parser
  const offlineParsed = parsePastedInvoiceDocument(cleanText);
  if (offlineParsed.items.length > 0) {
    return offlineParsed;
  }

  throw lastError || new Error('Could not parse pasted text.');
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:.*?;base64,/, '').replace(/[\r\n\s]+/g, '');
  const binaryStr = atob(clean);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return bytes;
}

/**
 * Extracts all printable text across all pages from a PDF base64 string using pdfjs-dist,
 * reconstructing visual row alignment and column spacing for accurate table parsing.
 */
export async function extractTextFromPdfUsingPdfJs(base64: string): Promise<string> {
  try {
    configurePdfJsWorker();
    const bytes = base64ToUint8Array(base64);

    const loadingTask = (pdfjsLib as any).getDocument({
      data: bytes,
      isEvalSupported: false,
      useSystemFonts: true,
    });

    const pdf = await loadingTask.promise;
    let fullText = '';

    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();

      interface PositionedChunk {
        str: string;
        x: number;
        y: number;
      }

      const chunks: PositionedChunk[] = [];
      for (const item of textContent.items) {
        if ('str' in item && typeof item.str === 'string' && item.str.trim().length > 0) {
          const x = Number((item as any).transform?.[4] ?? 0);
          const y = Number((item as any).transform?.[5] ?? 0);
          chunks.push({ str: item.str.trim(), x, y });
        }
      }

      const rows: Array<{ y: number; items: PositionedChunk[] }> = [];
      for (const chunk of chunks) {
        let matchedRow = rows.find((r) => Math.abs(r.y - chunk.y) <= 4);
        if (!matchedRow) {
          matchedRow = { y: chunk.y, items: [] };
          rows.push(matchedRow);
        }
        matchedRow.items.push(chunk);
      }

      rows.sort((a, b) => b.y - a.y);

      const pageLines: string[] = [];
      for (const row of rows) {
        row.items.sort((a, b) => a.x - b.x);
        let line = '';
        let prevEndX: number | null = null;
        for (const chunk of row.items) {
          if (prevEndX !== null) {
            const gap = chunk.x - prevEndX;
            line += gap > 14 ? '  ' : ' ';
          }
          line += chunk.str;
          prevEndX = chunk.x + chunk.str.length * 4.5;
        }
        if (line.trim()) {
          pageLines.push(line.trim());
        }
      }

      fullText += pageLines.join('\n') + '\n';
    }

    if (fullText.trim().length > 10) {
      return fullText;
    }
  } catch (e) {
    console.warn('[RS-DATABASE] pdfjs text extraction error:', e);
  }

  return extractTextFromPdfBase64(base64);
}

/**
 * Renders the first N pages of a PDF to PNG data URLs in browser so scanned/image PDFs can be OCR'd.
 */
async function renderPdfPagesToPngDataUrls(base64: string, maxPages = 2): Promise<string[]> {
  if (typeof document === 'undefined') return [];
  try {
    configurePdfJsWorker();
    const bytes = base64ToUint8Array(base64);
    const loadingTask = (pdfjsLib as any).getDocument({
      data: bytes,
      isEvalSupported: false,
      useSystemFonts: true,
    });
    const pdf = await loadingTask.promise;
    const count = Math.min(pdf.numPages || 0, maxPages);
    const results: string[] = [];

    for (let i = 1; i <= count; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      results.push(canvas.toDataURL('image/png'));
    }
    return results;
  } catch (err) {
    console.warn('[RS-DATABASE] Failed to render PDF page for OCR:', err);
    return [];
  }
}

/**
 * Enhances small or low-contrast invoice photos onto a crisp canvas PNG before Tesseract OCR.
 */
async function preprocessImageForOcr(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return dataUrl;
  }
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = dataUrl;
    });

    if (!img.width || !img.height) return dataUrl;

    let targetW = img.width;
    let targetH = img.height;
    if (targetW < 1400) {
      const scale = Math.min(2.5, 1600 / targetW);
      targetW = Math.round(targetW * scale);
      targetH = Math.round(targetH * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.filter = 'grayscale(100%) contrast(135%)';
    ctx.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/png');
  } catch {
    return dataUrl;
  }
}

/**
 * Runs real client-side OCR using tesseract.js without synthetic/demo data.
 */
export async function extractTextFromImageUsingTesseract(
  base64: string,
  mimeType: string,
  onStatusUpdate?: (status: string) => void,
  labelSuffix?: string
): Promise<string> {
  const cleanBase64 = base64.replace(/^data:.*?;base64,/, '').replace(/[\r\n\s]+/g, '');
  const rawDataUrl = `data:${mimeType || 'image/png'};base64,${cleanBase64}`;
  const preparedInput = await preprocessImageForOcr(rawDataUrl);

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (m: any) => {
      if (m?.status === 'recognizing text' && typeof m.progress === 'number') {
        const pct = Math.round(m.progress * 100);
        const suffix = labelSuffix ? ` (${labelSuffix})` : '';
        onStatusUpdate?.(`RS-DATABASE: Reading image text${suffix} ${pct}%...`);
      }
    },
  });

  try {
    await worker.setParameters({
      preserve_interword_spaces: '1',
    });
    const { data } = await worker.recognize(preparedInput);
    return data?.text || '';
  } finally {
    await worker.terminate().catch(() => {});
  }
}

/**
 * Fallback: Extracts printable ASCII/UTF text strings from PDF stream without external dependencies.
 */
export function extractTextFromPdfBase64(base64: string): string {
  try {
    const raw = atob(base64);
    const textMatches: string[] = [];
    const tjRegex = /\(([^)]+)\)\s*(?:Tj|'|")/g;
    let match;
    while ((match = tjRegex.exec(raw)) !== null) {
      const cleaned = match[1].replace(/\\([()\\])/g, '$1').trim();
      if (cleaned.length > 0) {
        textMatches.push(cleaned);
      }
    }
    return textMatches.join('\n');
  } catch {
    return '';
  }
}

function toCleanNum(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  const cleaned = String(val)
    .replace(/,/g, '')
    .replace(/[^0-9.\-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function sanitizeParsedData(raw: any): ParsedBillData {
  const today = new Date().toISOString().slice(0, 10);
  const items: ParsedBillItem[] = [];

  // Handle common array keys returned by AI models
  const rawList = Array.isArray(raw?.items)
    ? raw.items
    : Array.isArray(raw?.products)
    ? raw.products
    : Array.isArray(raw?.lineItems)
    ? raw.lineItems
    : Array.isArray(raw?.invoiceItems)
    ? raw.invoiceItems
    : [];

  rawList.forEach((it: any, idx: number) => {
    const rawName = String(
      it.name || it.productName || it.item || it.title || it.description || `Item ${idx + 1}`
    ).trim();

    const rawQty = toCleanNum(it.quantity ?? it.qty ?? it.count ?? 1);
    const qty = Math.max(1, Math.round(rawQty) || 1);
    let buyPrice = Math.max(
      0,
      toCleanNum(it.unitPrice ?? it.price ?? it.rate ?? it.cost ?? it.pricePerUnit ?? 0)
    );

    let lineTotal = Math.max(0, toCleanNum(it.totalAmount ?? it.total ?? it.amount ?? 0));
    if (buyPrice === 0 && lineTotal > 0) {
      buyPrice = +(lineTotal / qty).toFixed(3);
    }
    if (lineTotal === 0 && buyPrice > 0) {
      lineTotal = +(buyPrice * qty).toFixed(3);
    }

    const sellPrice = Math.max(
      0,
      toCleanNum(it.sellPrice ?? it.sellingPrice ?? it.retailPrice ?? 0)
    );

    const barcode =
      (it.barcode && String(it.barcode).trim()) ||
      `24${Date.now().toString().slice(-6)}${String(idx + 1).padStart(2, '0')}`;

    const rawSerials = Array.isArray(it.serials)
      ? it.serials
      : Array.isArray(it.imeis)
      ? it.imeis
      : it.imei
      ? [it.imei]
      : it.serialNumber
      ? [it.serialNumber]
      : [];

    items.push({
      name: rawName,
      category: it.category || 'Smartphones',
      brand: it.brand || 'General',
      quantity: qty,
      unitPrice: buyPrice,
      sellPrice,
      totalAmount: lineTotal,
      unit: it.unit || 'PCS',
      description: it.description || '',
      serials: rawSerials.map(String).map((s) => s.trim()).filter(Boolean),
      barcode,
    });
  });

  return {
    supplierName: String(raw.supplierName || raw.supplier || raw.vendor || raw.company || '').trim(),
    supplierPhone: String(raw.supplierPhone || raw.phone || raw.telephone || raw.mobile || '').trim(),
    billNumber: String(raw.billNumber || raw.invoiceNumber || raw.invoiceNo || raw.billNo || '').trim(),
    billDate: String(raw.billDate || raw.invoiceDate || raw.date || today).trim(),
    items,
    shipping: toCleanNum(raw.shipping ?? raw.freight ?? 0),
    adjustment: toCleanNum(raw.adjustment ?? raw.discount ?? 0),
    totalAmount: toCleanNum(raw.totalAmount ?? raw.grandTotal ?? raw.total ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Smart Offline Paste Parser for PDFs, Photo OCR (Google Lens), Excel & WhatsApp
// ---------------------------------------------------------------------------
const CURRENCY_REGEX = /(?:^|(?<=[\s(/]))(?:BHD|SAR|AED|USD|OMR|QAR|KWD|BDT|INR|EUR|GBP|BD|TK|RS)(?=\s|\d|$|[.,:/-])|[৳$€£]/gi;
const CURRENCY_TEST_REGEX = /(?:^|[\s(/])(?:BHD|SAR|AED|USD|OMR|QAR|KWD|BDT|INR|EUR|GBP|BD|TK|RS)(?=\s|\d|$|[.,:/-])|[৳$€£]/i;
const UNIT_REGEX = /\b(pcs?|nos?|boxes?|box|sets?|pkts?|ctns?|units?|pairs?)\b/i;

function guessCategoryAndBrand(name: string): { category: string; brand: string } {
  const lower = name.toLowerCase();
  let brand = 'General';
  const brandMap: Array<[RegExp, string]> = [
    [/\b(iphone|ipad|airpods|apple|macbook|watch)\b/i, 'Apple'],
    [/\b(samsung|galaxy)\b/i, 'Samsung'],
    [/\b(xiaomi|redmi|poco)\b/i, 'Xiaomi'],
    [/\b(realme)\b/i, 'Realme'],
    [/\b(oneplus)\b/i, 'OnePlus'],
    [/\b(honor)\b/i, 'Honor'],
    [/\b(huawei)\b/i, 'Huawei'],
    [/\b(oppo)\b/i, 'Oppo'],
    [/\b(vivo)\b/i, 'Vivo'],
    [/\b(infinix)\b/i, 'Infinix'],
    [/\b(tecno)\b/i, 'Tecno'],
    [/\b(nokia)\b/i, 'Nokia'],
    [/\b(motorola|moto)\b/i, 'Motorola'],
    [/\b(google|pixel)\b/i, 'Google'],
    [/\b(anker)\b/i, 'Anker'],
    [/\b(baseus)\b/i, 'Baseus'],
    [/\b(ugreen)\b/i, 'Ugreen'],
    [/\b(jbl)\b/i, 'JBL'],
    [/\b(oraimo)\b/i, 'Oraimo'],
    [/\b(joyroom)\b/i, 'Joyroom'],
    [/\b(remax)\b/i, 'Remax'],
    [/\b(hoco)\b/i, 'Hoco'],
    [/\b(sandisk)\b/i, 'SanDisk'],
  ];
  for (const [re, b] of brandMap) {
    if (re.test(name)) {
      brand = b;
      break;
    }
  }

  let category = 'Smartphones';
  if (/(cable|charger|adapter|case|cover|glass|protector|temper|powerbank|power bank|holder|stand|card|otg|hub|usb)/i.test(lower)) {
    category = 'Accessories';
  } else if (/(airpods|earbuds|earphone|headphone|speaker|watch|band|buds|neckband)/i.test(lower)) {
    category = 'Audio & Wearables';
  } else if (/(ipad|tablet|tab )/i.test(lower)) {
    category = 'Tablets';
  } else if (/(lcd|display|screen|battery|flex|charging port|ic |spare|part)/i.test(lower)) {
    category = 'Repairs & Parts';
  } else if (/(nokia 105|nokia 106|button|feature|keypad)/i.test(lower)) {
    category = 'Feature Phones';
  }

  return { category, brand };
}

function normalizeDateToIso(rawDate: string): string | undefined {
  const clean = rawDate.trim();
  const isoMatch = clean.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const dmyMatch = clean.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if (dmyMatch) {
    const p1 = parseInt(dmyMatch[1], 10);
    const p2 = parseInt(dmyMatch[2], 10);
    const day = p1 > 12 || p2 <= 12 ? dmyMatch[1] : dmyMatch[2];
    const month = p1 > 12 || p2 <= 12 ? dmyMatch[2] : dmyMatch[1];
    return `${dmyMatch[3]}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  return undefined;
}

function isTableHeaderRow(line: string): boolean {
  const lower = line.toLowerCase();
  const headerKeywords = [
    /\bsl\b|\bs\.?\s*no\b|\bsr\.?\s*no\b|#/,
    /\b(item|product|description|particulars|details|model|goods)\b/,
    /\b(qty|quantity|qnty|pcs)\b/,
    /\b(rate|price|unit\s*price|cost|u\.?\s*price)\b/,
    /\b(amount|total|line\s*total|net\s*amount)\b/,
  ];
  let hits = 0;
  for (const re of headerKeywords) {
    if (re.test(lower)) hits++;
  }
  // If 2+ table column words appear and there is no realistic price/product combo, treat as header
  const hasBigDecimal = /\d+\.\d{2,3}/.test(line);
  return hits >= 2 && !hasBigDecimal;
}

function isSummaryOrNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^[-=_*.\s|]{3,}$/.test(trimmed)) return true;

  const lower = trimmed.toLowerCase();

  // Extract label portion before digits/colons/tabs
  const labelOnly = lower
    .replace(/[\d.,]+/g, ' ')
    .replace(CURRENCY_REGEX, ' ')
    .replace(/[:|\t/%-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!labelOnly) return false;

  const exactSummaryLabels = [
    'total',
    'sub total',
    'subtotal',
    'grand total',
    'net total',
    'net payable',
    'total amount',
    'invoice total',
    'bill total',
    'total qty',
    'total quantity',
    'total items',
    'discount',
    'total discount',
    'vat',
    'vat 10',
    'tax',
    'gst',
    'cgst',
    'sgst',
    'igst',
    'shipping',
    'freight',
    'delivery',
    'delivery charge',
    'adjustment',
    'round off',
    'rounding',
    'balance',
    'balance due',
    'amount due',
    'previous balance',
    'current balance',
    'paid',
    'amount paid',
    'received',
    'cash',
    'card',
    'benefitpay',
    'benefit pay',
    'bank transfer',
    'change',
    'paid amount',
    'due amount',
    'cash paid',
    'total due',
  ];
  if (exactSummaryLabels.includes(labelOnly)) return true;

  if (
    /^(sub\s*total|grand\s*total|net\s*(total|amount|payable)|total\s*(amount|qty|quantity|items|vat|tax|discount|price)|vat\s*\d*%?|tax\s*\d*%?|gst\s*\d*%?|balance\s*(due)?|amount\s*(paid|received|due)|paid\s*amount|due\s*amount|cash\s*paid|previous\s*balance|thank\s*you|terms\s*&?\s*conditions|warranty\s*policy|authorized\s*sign|customer\s*sign|prepared\s*by|printed\s*by|page\s*\d+|cr\.?\s*no|trn\s*no|vat\s*(no|reg|account)|iban\b|swift\b)/i.test(
      trimmed
    )
  ) {
    return true;
  }

  // Contact / address / document-title / invoice metadata lines
  if (
    /^(invoice\s*(no|number|#)|bill\s*(no|number|#)|voucher\s*(no|#)|receipt\s*(no|#)|order\s*(no|#)|date\s*[:\-]|time\s*[:\-]|tel\s*[:\-]|tek\s*[:\-]|phone\s*[:\-]|mob(ile)?\s*[:\-]|whatsapp\s*[:\-]|email\s*[:\-]|e-mail\s*[:\-]|web(site)?\s*[:\-]|address\s*[:\-]|supplier\s*[:\-]|vendor\s*[:\-]|bill\s*to\s*[:\-]|ship\s*to\s*[:\-]|customer\s*[:\-]|cr\s*[:\-]|shop\s+\d|block\s+\d)/i.test(
      trimmed
    )
  ) {
    return true;
  }

  if (/\b(sales\s*invoice|tax\s*invoice|purchase\s*invoice|commercial\s*invoice|cash\s*memo)\b/i.test(trimmed)) {
    return true;
  }

  if (/\b(?:tel|tek|phone|cr|trn)\s*[:.]?\s*[+\d\-]{4,}/i.test(trimmed) && !/\d+\.\d{2,3}/.test(trimmed)) {
    return true;
  }

  if (/\b(www\.|http:\/\/|https:\/\/|@gmail|@hotmail|@yahoo|@outlook)\b/i.test(trimmed) && !/\d+\.\d{2,3}/.test(trimmed)) {
    return true;
  }

  return false;
}

function extractImeisFromLine(line: string): { imeis: string[]; remaining: string; isPureSerialLine: boolean } {
  const imeis: string[] = [];
  let remaining = line;

  // Match explicit IMEI / S/N prefixes
  const explicitPrefix = /^\s*(?:imei|s\/?n|serial(?:\s*no\.?)?|esn)\s*[:#\-]?\s*/i;
  const hasExplicitPrefix = explicitPrefix.test(line);
  if (hasExplicitPrefix) {
    remaining = remaining.replace(explicitPrefix, '');
  }

  // Extract all 14-16 digit device IMEI/serial tokens
  const imeiMatches = remaining.match(/\b\d{14,16}\b/g);
  if (imeiMatches) {
    imeiMatches.forEach((m) => {
      if (!imeis.includes(m)) imeis.push(m);
    });
    remaining = remaining.replace(/\b\d{14,16}\b/g, ' ');
  }

  const cleanedRemaining = remaining.replace(/[,;/|\s\-]+/g, ' ').trim();
  const isPureSerialLine =
    imeis.length > 0 && (hasExplicitPrefix || cleanedRemaining.length <= 3);

  return { imeis, remaining: cleanedRemaining, isPureSerialLine };
}

interface ExtractedNumberToken {
  value: number;
  raw: string;
  hasDecimal: boolean;
  isQtyHint: boolean;
  isCurrencyHint: boolean;
  unitLabel?: string;
}

function parseNumericToken(token: string): ExtractedNumberToken | null {
  let work = token.trim();
  if (!work) return null;

  const isCurrencyHint = CURRENCY_TEST_REGEX.test(work);

  let isQtyHint = false;
  let unitLabel: string | undefined;

  const unitMatch = work.match(UNIT_REGEX);
  if (unitMatch) {
    isQtyHint = true;
    unitLabel = unitMatch[1].toUpperCase();
    if (unitLabel === 'PC') unitLabel = 'PCS';
  }

  if (/^(?:qty|qnty)\s*[:=]?\s*\d+$/i.test(work) || /^x\s*\d+$/i.test(work) || /^\d+\s*x$/i.test(work)) {
    isQtyHint = true;
  }

  work = work
    .replace(CURRENCY_REGEX, '')
    .replace(UNIT_REGEX, '')
    .replace(/^(?:qty|qnty|rate|price|cost|total|amt|amount)\s*[:=]?\s*/i, '')
    .replace(/^[x@*]+|[x*]+$/gi, '')
    .replace(/\/-$/, '')
    .replace(/,/g, '')
    .trim();

  if (!/^\d+(?:\.\d+)?$/.test(work)) return null;
  const value = parseFloat(work);
  if (!isFinite(value) || value < 0) return null;

  return {
    value,
    raw: work,
    hasDecimal: work.includes('.'),
    isQtyHint,
    isCurrencyHint,
    unitLabel,
  };
}

function isPureNumericOrMetricLine(line: string): boolean {
  const cleaned = line
    .replace(CURRENCY_REGEX, ' ')
    .replace(UNIT_REGEX, ' ')
    .replace(/\b(?:qty|qnty|rate|price|unit\s*price|cost|total|amount|amt)\b\s*[:=]?/gi, ' ')
    .replace(/[x@*,:/|\-\s\d.%]+/g, '')
    .trim();
  return cleaned.length === 0 && /\d/.test(line);
}

function isPureRowIndexLine(line: string): boolean {
  return /^#?\d{1,3}[.)]?$/.test(line.trim());
}

function stripLeadingRowIndex(line: string): string {
  // Strip "1. ", "1.ITEM", "1) ", "(1) ", "#1 ", "01 | ", "01   " — careful NOT to strip "128GB" or "1 TB" or "1M Cable"
  return line
    .replace(/^\s*(?:#\d{1,3}|\(?\d{1,3}[.)]|0?\d{1,2}\s*\|)\s*(?=[A-Za-z\u0980-\u09FF])/, '')
    .replace(/^\s*(?:#\d{1,3}|\(?\d{1,3}[.)]|0?\d{1,2}\s*\|)\s+/, '')
    .replace(/^\s*\d{1,2}\s{2,}(?=[A-Za-z\u0980-\u09FF])/, '')
    .replace(/^\s*\d{1,2}\s+(?=[A-Za-z\u0980-\u09FF]{3,})/, '');
}

function resolveQtyPriceTotal(tokens: ExtractedNumberToken[]): {
  qty: number;
  unitPrice: number;
  totalAmount: number;
  unit: string;
} {
  if (tokens.length === 0) {
    return { qty: 1, unitPrice: 0, totalAmount: 0, unit: 'PCS' };
  }

  // Filter out 12-13 digit barcodes accidentally parsed as numbers unless it's the only number
  let nums = tokens.filter((t) => !(t.raw.length >= 12 && !t.hasDecimal));
  if (nums.length === 0) nums = tokens;

  const detectedUnit = nums.find((t) => t.unitLabel)?.unitLabel || 'PCS';

  if (nums.length === 1) {
    const p = nums[0].value;
    return { qty: 1, unitPrice: p, totalAmount: +p.toFixed(3), unit: detectedUnit };
  }

  const approxEqual = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.05, b * 0.03);

  if (nums.length >= 3) {
    // Try standard [..., Qty, Rate, Total] on the last 3 numbers first, then first 3
    const candidates: Array<[ExtractedNumberToken, ExtractedNumberToken, ExtractedNumberToken]> = [
      [nums[nums.length - 3], nums[nums.length - 2], nums[nums.length - 1]],
      [nums[0], nums[1], nums[2]],
    ];
    if (nums.length >= 4) {
      // E.g. [Qty, Rate, Tax/Disc, Total] or [Qty, Rate, Subtotal, Total]
      candidates.push([nums[0], nums[1], nums[nums.length - 1]]);
      candidates.push([nums[0], nums[1], nums[2]]);
    }

    for (const [a, b, c] of candidates) {
      // Case 1: Qty * Rate = Total
      if (Number.isInteger(a.value) && a.value >= 1 && a.value <= 5000 && !a.isCurrencyHint && b.value > 0 && approxEqual(a.value * b.value, c.value)) {
        return { qty: a.value, unitPrice: b.value, totalAmount: +c.value.toFixed(3), unit: detectedUnit };
      }
      // Case 2: Rate * Qty = Total
      if (Number.isInteger(b.value) && b.value >= 1 && b.value <= 5000 && !b.isCurrencyHint && a.value > 0 && approxEqual(a.value * b.value, c.value)) {
        return { qty: b.value, unitPrice: a.value, totalAmount: +c.value.toFixed(3), unit: detectedUnit };
      }
      // Case 3: RTL copy: Total | Rate | Qty
      if (Number.isInteger(c.value) && c.value >= 1 && c.value <= 5000 && b.value > 0 && approxEqual(c.value * b.value, a.value)) {
        return { qty: c.value, unitPrice: b.value, totalAmount: +a.value.toFixed(3), unit: detectedUnit };
      }
    }

    // Fallback with explicit qty hint
    const qtyIdx = nums.findIndex((t) => t.isQtyHint && Number.isInteger(t.value) && t.value >= 1);
    if (qtyIdx !== -1) {
      const q = nums[qtyIdx].value;
      const others = nums.filter((_, i) => i !== qtyIdx);
      const rate = others[0]?.value || 0;
      const tot = others[others.length - 1]?.value || +(q * rate).toFixed(3);
      return { qty: q, unitPrice: rate, totalAmount: +tot.toFixed(3), unit: detectedUnit };
    }

    // If trailing two numbers are equal (e.g. [modelCode, Rate, Total] for Qty=1), don't treat modelCode as Qty
    const tailA = nums[nums.length - 2];
    const tailB = nums[nums.length - 1];
    if (approxEqual(tailA.value, tailB.value) && (tailA.hasDecimal || tailA.value >= 15)) {
      return { qty: 1, unitPrice: tailA.value, totalAmount: +tailB.value.toFixed(3), unit: detectedUnit };
    }

    // Generic 3-column fallback: first small integer is Qty, second is Rate, last is Total
    const firstInt = nums.findIndex(
      (t) =>
        Number.isInteger(t.value) &&
        t.value >= 1 &&
        t.value <= 200 &&
        !t.isCurrencyHint &&
        !t.hasDecimal &&
        !(t.value > 50 && tailB.value < t.value)
    );
    if (firstInt !== -1 && nums[firstInt + 1]) {
      const q = nums[firstInt].value;
      const r = nums[firstInt + 1].value;
      const tot = nums[nums.length - 1].value || +(q * r).toFixed(3);
      return { qty: q, unitPrice: r, totalAmount: +tot.toFixed(3), unit: detectedUnit };
    }
  }

  // Exactly 2 numbers [a, b]
  const [a, b] = [nums[nums.length - 2], nums[nums.length - 1]];
  if (a.isQtyHint && !b.isQtyHint) {
    const q = Math.max(1, Math.round(a.value));
    return { qty: q, unitPrice: b.value, totalAmount: +(q * b.value).toFixed(3), unit: detectedUnit };
  }
  if (b.isQtyHint && !a.isQtyHint) {
    const q = Math.max(1, Math.round(b.value));
    return { qty: q, unitPrice: a.value, totalAmount: +(q * a.value).toFixed(3), unit: detectedUnit };
  }

  // If [Price, Total] for Qty=1 (e.g. "340.000   340.000")
  if (approxEqual(a.value, b.value) && (a.hasDecimal || a.value >= 15)) {
    return { qty: 1, unitPrice: a.value, totalAmount: +b.value.toFixed(3), unit: detectedUnit };
  }

  // If a looks like decimal price and b is an integer multiple >= a (e.g. "12.500   25.000")
  if (a.hasDecimal && b.value > a.value && a.value > 0) {
    const ratio = b.value / a.value;
    if (Math.abs(ratio - Math.round(ratio)) < 0.02 && Math.round(ratio) >= 1 && Math.round(ratio) <= 500) {
      const q = Math.round(ratio);
      return { qty: q, unitPrice: a.value, totalAmount: +b.value.toFixed(3), unit: detectedUnit };
    }
  }

  // Standard [Qty, UnitPrice]
  if (Number.isInteger(a.value) && a.value >= 1 && a.value <= 1000 && !a.isCurrencyHint) {
    return { qty: a.value, unitPrice: b.value, totalAmount: +(a.value * b.value).toFixed(3), unit: detectedUnit };
  }

  // Reverse [UnitPrice, Qty]
  if (Number.isInteger(b.value) && b.value >= 1 && b.value <= 1000 && !b.isCurrencyHint) {
    return { qty: b.value, unitPrice: a.value, totalAmount: +(b.value * a.value).toFixed(3), unit: detectedUnit };
  }

  return { qty: 1, unitPrice: a.value, totalAmount: +a.value.toFixed(3), unit: detectedUnit };
}

function extractNameAndNumericTokens(rawLine: string): {
  name: string;
  tokens: ExtractedNumberToken[];
  imeis: string[];
  barcode?: string;
} {
  const { imeis, remaining } = extractImeisFromLine(rawLine);
  let line = stripLeadingRowIndex(remaining);

  // Check for explicit 12-13 digit barcode token
  let barcode: string | undefined;
  const barcodeMatch = line.match(/\b(\d{12,13})\b/);
  if (barcodeMatch) {
    barcode = barcodeMatch[1];
    line = line.replace(barcodeMatch[0], ' ').trim();
  }

  // Case 1: Structured delimited columns (Tab, Pipe, Semicolon, 2+ spaces, or Comma outside thousands like 1,250.00)
  let cols: string[] = [];
  if (line.includes('\t')) {
    cols = line.split('\t').map((c) => c.trim()).filter(Boolean);
  } else if (line.includes('|')) {
    cols = line.split('|').map((c) => c.trim()).filter(Boolean);
  } else if (line.includes(';')) {
    cols = line.split(';').map((c) => c.trim()).filter(Boolean);
  } else if (/\s{2,}/.test(line)) {
    cols = line.split(/\s{2,}/).map((c) => c.trim()).filter(Boolean);
  } else if (line.includes(',')) {
    // Split commas only when NOT inside a number like 1,250.00
    cols = line.split(/,(?!\d{3}\b)/).map((c) => c.trim()).filter(Boolean);
  } else if (line.includes(' - ')) {
    cols = line.split(' - ').map((c) => c.trim()).filter(Boolean);
  }

  if (cols.length >= 2) {
    const nameParts: string[] = [];
    const tokens: ExtractedNumberToken[] = [];
    let reachedNumericTail = false;

    for (let colIdx = 0; colIdx < cols.length; colIdx++) {
      const col = cols[colIdx];
      const parsed = parseNumericToken(col);
      if (parsed && (reachedNumericTail || nameParts.length > 0)) {
        reachedNumericTail = true;
        tokens.push(parsed);
      } else {
        const trailingStandaloneNumericCols = cols
          .slice(colIdx + 1)
          .filter((c) => parseNumericToken(c) !== null).length;

        // If 2+ clean numeric columns already follow (e.g. ["CABALE SAMSUNG 150", "1", "2.500", "2.500"]),
        // preserve model numbers in the description column instead of peeling them off.
        if (trailingStandaloneNumericCols >= 2) {
          nameParts.push(col);
        } else {
          // Otherwise check if column has trailing inline qty/price like "iPhone 15 2 pcs"
          const inlineRes = extractTrailingNumbersFromSingleText(col);
          if (inlineRes.tokens.length > 0 && inlineRes.name) {
            nameParts.push(inlineRes.name);
            tokens.push(...inlineRes.tokens);
            reachedNumericTail = true;
          } else {
            nameParts.push(col);
          }
        }
      }
    }

    if (tokens.length > 0 && nameParts.length > 0) {
      return {
        name: nameParts.join(' ').replace(/\s+/g, ' ').trim(),
        tokens,
        imeis,
        barcode,
      };
    }
  }

  // Case 2: Single-space text line (e.g. "iPhone 15 Pro Max 256GB 2 pcs 340 BHD" or "Anker Cable x5 @ 1.500")
  const trailing = extractTrailingNumbersFromSingleText(line);
  return {
    name: trailing.name,
    tokens: trailing.tokens,
    imeis,
    barcode,
  };
}

function extractTrailingNumbersFromSingleText(text: string): {
  name: string;
  tokens: ExtractedNumberToken[];
} {
  // Split words while keeping "2 pcs" or "340 BHD" together cleanly
  const words = text.trim().split(/\s+/);
  const tokensRev: ExtractedNumberToken[] = [];
  let cutIndex = words.length;

  let pendingUnitOrCurrency = '';

  for (let i = words.length - 1; i >= 1; i--) {
    const w = words[i];
    const wClean = w.replace(/[,:;()]+$/g, '');

    if (
      (CURRENCY_TEST_REGEX.test(wClean) || UNIT_REGEX.test(wClean)) &&
      !/\d/.test(wClean)
    ) {
      pendingUnitOrCurrency = `${wClean} ${pendingUnitOrCurrency}`.trim();
      cutIndex = i;
      continue;
    }

    if (wClean === '@' || wClean === 'x' || wClean === '*' || wClean === '-' || wClean === '=') {
      cutIndex = i;
      continue;
    }

    // Skip VAT/Tax/Discount percentage column between Rate and Total (e.g. "10%", "0%", "5%")
    if (/^\d+(?:\.\d+)?%$/.test(wClean) && tokensRev.length >= 1) {
      cutIndex = i;
      continue;
    }

    const candidateStr = pendingUnitOrCurrency ? `${wClean} ${pendingUnitOrCurrency}` : wClean;
    const parsed = parseNumericToken(candidateStr);

    if (parsed) {
      // If we already captured 3 clean tokens satisfying Qty * Rate = Total (e.g. "CABALE SAMSUNG 150 1 2.500 2.500"),
      // do NOT swallow a preceding model number like "150" into the numeric tail!
      if (tokensRev.length >= 3) {
        const lastQty = tokensRev[tokensRev.length - 1].value;
        const lastRate = tokensRev[tokensRev.length - 2].value;
        const lastTot = tokensRev[tokensRev.length - 3].value;
        if (
          Number.isInteger(lastQty) &&
          lastQty >= 1 &&
          lastRate > 0 &&
          Math.abs(lastQty * lastRate - lastTot) <= Math.max(0.05, lastTot * 0.03)
        ) {
          break;
        }
      }

      // Protect product model numbers like "iPhone 15" if there are NO other trailing numbers and no unit/currency/decimal
      const prevWord = (words[i - 1] || '').toLowerCase();
      const looksLikeModelNumber =
        tokensRev.length === 0 &&
        !parsed.hasDecimal &&
        !parsed.isCurrencyHint &&
        !parsed.isQtyHint &&
        /^(iphone|ipad|galaxy|note|redmi|pixel|tab|watch|series|gen|version|usb|hdmi|cat|android|ios|windows|nokia|samsung|moto)$/.test(
          prevWord
        );

      if (looksLikeModelNumber) {
        break;
      }

      tokensRev.push(parsed);
      pendingUnitOrCurrency = '';
      cutIndex = i;
    } else {
      break;
    }
  }

  return {
    name: words.slice(0, cutIndex).join(' ').trim(),
    tokens: tokensRev.reverse(),
  };
}

/**
 * Full document-aware offline invoice text parser.
 * Understands PDFs, Google Lens / Phone Photo OCR copies, Excel rows & WhatsApp supplier messages.
 */
export function parsePastedInvoiceDocument(text: string): ParsedBillData {
  if (!text || !text.trim()) {
    return { items: [] };
  }

  const rawLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let supplierName = '';
  let supplierPhone = '';
  let billNumber = '';
  let billDate = '';

  const items: ParsedBillItem[] = [];
  let pendingNameBuffer: string[] = [];
  let pendingMetricTokens: ExtractedNumberToken[] = [];
  let pendingImeis: string[] = [];

  const flushPendingAsItem = () => {
    if (pendingNameBuffer.length === 0 || pendingMetricTokens.length === 0) {
      pendingNameBuffer = [];
      pendingMetricTokens = [];
      pendingImeis = [];
      return;
    }
    const name = pendingNameBuffer.join(' ').replace(/\s+/g, ' ').trim();
    const { qty, unitPrice, totalAmount, unit } = resolveQtyPriceTotal(pendingMetricTokens);
    const finalQty = pendingImeis.length > qty ? pendingImeis.length : qty;
    const finalTotal = finalQty !== qty ? +(finalQty * unitPrice).toFixed(3) : totalAmount;
    const { category, brand } = guessCategoryAndBrand(name);

    items.push({
      name,
      category,
      brand,
      quantity: Math.max(1, finalQty),
      unitPrice,
      sellPrice: 0,
      totalAmount: finalTotal,
      unit,
      description: '',
      serials: [...pendingImeis],
      barcode: `24${Date.now().toString().slice(-6)}${String(items.length + 1).padStart(2, '0')}`,
    });

    pendingNameBuffer = [];
    pendingMetricTokens = [];
    pendingImeis = [];
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    // 1. Metadata detection from top/header lines
    if (!supplierName) {
      const supMatch = line.match(/^(?:supplier|vendor|from|company)\s*[:\-]\s*(.+)$/i);
      if (supMatch) supplierName = supMatch[1].trim();
    }
    if (!billNumber) {
      const billMatch = line.match(/\b(?:invoice|bill|voucher|receipt|inv)\s*(?:no\.?|number|#)?\s*[:#\-]\s*([A-Za-z0-9\-\/]{2,32})/i);
      if (billMatch && !/^(date|time|to|total)$/i.test(billMatch[1])) {
        billNumber = billMatch[1].trim();
      }
    }
    if (!billDate) {
      const dateMatch = line.match(/\b(?:invoice\s*)?date\s*[:\-]\s*([^\s,;]+(?:\s+[^\s,;]+)?)/i);
      if (dateMatch) {
        billDate = normalizeDateToIso(dateMatch[1]) || '';
      } else if (i < 12) {
        billDate = normalizeDateToIso(line) || '';
      }
    }
    if (!supplierPhone) {
      const phMatch = line.match(/\b(?:tel|phone|mob(?:ile)?|whatsapp)\s*[:#\-]?\s*([+\d][\d\s\-()]{5,18}\d)/i);
      if (phMatch) supplierPhone = phMatch[1].trim();
    }

    // Fallback: infer supplier/company name from the first prominent header line if no explicit label
    if (
      !supplierName &&
      i < 4 &&
      !isTableHeaderRow(line) &&
      !isSummaryOrNoiseLine(line) &&
      !/\b(sales\s*invoice|tax\s*invoice|purchase\s*bill|cash\s*memo|receipt|date|invoice|bill)\b/i.test(line) &&
      /[A-Za-z]{3,}/.test(line) &&
      !/\d+\.\d{2,3}/.test(line)
    ) {
      supplierName = line.replace(/\s{2,}/g, ' ').trim();
    }

    // 2. Skip headers, totals & noise
    if (isTableHeaderRow(line) || isSummaryOrNoiseLine(line)) {
      flushPendingAsItem();
      continue;
    }

    // 3. Check for IMEI / Serial number lines
    const imeiCheck = extractImeisFromLine(line);
    if (imeiCheck.isPureSerialLine) {
      if (pendingNameBuffer.length > 0) {
        pendingImeis.push(...imeiCheck.imeis);
      } else if (items.length > 0) {
        const lastItem = items[items.length - 1];
        const merged = Array.from(new Set([...(lastItem.serials || []), ...imeiCheck.imeis]));
        lastItem.serials = merged;
        if (merged.length > lastItem.quantity) {
          lastItem.quantity = merged.length;
          lastItem.totalAmount = +(lastItem.unitPrice * lastItem.quantity).toFixed(3);
        }
      }
      continue;
    }

    // 4. Skip standalone row serial lines like "1", "2."
    if (isPureRowIndexLine(line) && pendingNameBuffer.length === 0) {
      continue;
    }

    // 5. Handle vertical metric-only lines (from Google Lens / Photo OCR column copies)
    if (isPureNumericOrMetricLine(line)) {
      const parts = line
        .split(/\s{2,}|\t|\||,(?!\d{3}\b)/)
        .map((p) => p.trim())
        .filter(Boolean);
      const tokensHere: ExtractedNumberToken[] = [];
      for (const p of parts) {
        const subTokens = p.split(/\s+/);
        // Try full cell first, then word-by-word
        const direct = parseNumericToken(p);
        if (direct) {
          tokensHere.push(direct);
        } else {
          for (let j = 0; j < subTokens.length; j++) {
            const next = subTokens[j + 1] || '';
            const combined =
              (UNIT_REGEX.test(next) || CURRENCY_TEST_REGEX.test(next)) && !/\d/.test(next)
                ? `${subTokens[j]} ${next}`
                : subTokens[j];
            const t = parseNumericToken(combined);
            if (t) {
              tokensHere.push(t);
              if (combined !== subTokens[j]) j++;
            }
          }
        }
      }
      if (pendingNameBuffer.length > 0 && tokensHere.length > 0) {
        pendingMetricTokens.push(...tokensHere);
        // Auto-flush once we have 3 columns (Qty, Rate, Total) or look ahead ends
        if (pendingMetricTokens.length >= 3) {
          flushPendingAsItem();
        }
      }
      continue;
    }

    // 6. Standard line with product name + possibly numbers on the same line
    const extracted = extractNameAndNumericTokens(line);

    if (extracted.tokens.length > 0 && extracted.name.length >= 2) {
      // Flush any previous multi-line pending item first
      flushPendingAsItem();

      const { qty, unitPrice, totalAmount, unit } = resolveQtyPriceTotal(extracted.tokens);
      const finalQty = extracted.imeis.length > qty ? extracted.imeis.length : qty;
      const finalTotal = finalQty !== qty ? +(finalQty * unitPrice).toFixed(3) : totalAmount;
      const { category, brand } = guessCategoryAndBrand(extracted.name);

      items.push({
        name: extracted.name,
        category,
        brand,
        quantity: Math.max(1, finalQty),
        unitPrice,
        sellPrice: 0,
        totalAmount: finalTotal,
        unit,
        description: '',
        serials: extracted.imeis,
        barcode:
          extracted.barcode ||
          `24${Date.now().toString().slice(-6)}${String(items.length + 1).padStart(2, '0')}`,
      });
    } else if (extracted.name.length >= 2) {
      // Text-only line (could be wrapped name or vertical OCR product name waiting for numeric lines below)
      if (pendingMetricTokens.length > 0) {
        flushPendingAsItem();
      }
      if (pendingNameBuffer.length < 2) {
        pendingNameBuffer.push(extracted.name);
        if (extracted.imeis.length > 0) pendingImeis.push(...extracted.imeis);
      } else {
        pendingNameBuffer = [extracted.name];
        pendingImeis = [...extracted.imeis];
      }
    }
  }

  flushPendingAsItem();

  return {
    supplierName: supplierName || undefined,
    supplierPhone: supplierPhone || undefined,
    billNumber: billNumber || undefined,
    billDate: billDate || undefined,
    items,
    totalAmount: items.reduce((s, it) => s + it.totalAmount, 0),
  };
}

/**
 * Parses freeform pasted text (from PDFs, Photo OCR, WhatsApp, or Excel)
 * into purchase items with smart pricing, IMEI extraction, and unique barcodes.
 */
export function parsePastedInvoiceText(text: string): ParsedBillItem[] {
  return parsePastedInvoiceDocument(text).items;
}
