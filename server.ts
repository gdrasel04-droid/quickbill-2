import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import {
  connectWhatsAppSession,
  disconnectWhatsAppSession,
  getWhatsAppStatus,
  initExistingWhatsAppSessions,
  sendWhatsAppInvoiceMessage,
} from './server/whatsappManager';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', true);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

function isAllowedClientOrigin(origin: string | undefined, req?: express.Request): boolean {
  if (!origin || origin === 'null') return true; // Electron file://, same-origin server calls, or non-CORS requests
  if (
    origin.startsWith('http://localhost') ||
    origin.startsWith('https://localhost') ||
    origin.startsWith('http://127.0.0.1') ||
    origin.startsWith('https://127.0.0.1') ||
    origin.startsWith('file://') ||
    origin.startsWith('capacitor://') ||
    origin.startsWith('app://')
  ) {
    return true;
  }
  try {
    const parsed = new URL(origin);
    const hostHeader = req?.headers.host;
    const forwardedHost = (req?.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim();
    const envAppUrl = process.env.APP_URL ? new URL(process.env.APP_URL).host : '';

    if (
      (hostHeader && parsed.host === hostHeader) ||
      (forwardedHost && parsed.host === forwardedHost) ||
      (req?.hostname && parsed.hostname === req.hostname) ||
      (envAppUrl && parsed.host === envAppUrl)
    ) {
      return true;
    }

    if (
      parsed.hostname.endsWith('.run.app') ||
      parsed.hostname.endsWith('.aistudio.google.com') ||
      parsed.hostname.endsWith('.vercel.app') ||
      parsed.hostname.endsWith('.pages.dev') ||
      parsed.hostname.endsWith('.workers.dev') ||
      parsed.hostname.endsWith('.netlify.app')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

// CORS support for Localhost, Cloud Run, Electron / Nativefier & Same-Origin clients
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && isAllowedClientOrigin(origin, req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, HEAD');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With, Origin, Accept, Accept-Encoding, X-QuickBill-Client'
  );
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Health check
app.get(['/api/health', '/health'], (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

// OPTIONS preflight for parse-bill
app.options(['/api/parse-bill', '/parse-bill'], (req, res) => {
  res.status(204).end();
});

// GET ping for parse-bill
app.get(['/api/parse-bill', '/parse-bill'], (req, res) => {
  res.json({ status: 'ok', endpoint: 'parse-bill', method: 'POST required' });
});

// API route for parsing supplier purchase bills / receipts using Gemini AI with model fallback
app.post(['/api/parse-bill', '/parse-bill'], async (req, res) => {
  try {
    const { fileBase64, mimeType, rawText } = req.body;
    const cleanRawText = typeof rawText === 'string' ? rawText.trim() : '';

    if (!fileBase64 && !cleanRawText) {
      return res.status(400).json({ error: 'Missing fileBase64 or rawText payload' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY is not configured in server environment.',
      });
    }

    // Sanitize and validate mime type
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

    // Strip any data-uri prefix and all whitespace from base64 string
    const cleanFileBase64 = fileBase64
      ? String(fileBase64).replace(/^data:.*?;base64,/, '').replace(/[\r\n\s]+/g, '')
      : '';

    const ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const prompt = `You are a high-precision purchase invoice / receipt data extractor for a retail & wholesale electronics shop.
Read EVERY table row from this supplier bill (${cleanRawText ? 'copied text' : 'image or PDF'}) with 100% numeric fidelity.

STRICT ACCURACY RULES (CRITICAL):
- NEVER guess, invent, round off, or estimate any Quantity, Unit Price, or Line Total. Read exact printed digits from the bill.
- quantity: Exact purchased quantity for that row (e.g. 1, 2, 5, 10). Default 1 only if no qty column is printed.
- unitPrice: Exact unit cost / rate printed on the bill for that row (pure number, strip currency codes like BHD/BD/SAR/AED/USD/TK/RS and strip thousand commas like 1,250.00 -> 1250). Never confuse model/SKU numbers (like "150", "128GB", "3IN1") with price or quantity!
- totalAmount: Exact printed line total / amount for that row. If only quantity & totalAmount are printed, compute unitPrice = totalAmount / quantity.
- sellPrice: Set to 0 UNLESS a separate retail/MRP selling price is explicitly printed on the bill. NEVER calculate or invent a markup!
- supplierName, supplierPhone, billNumber, billDate (YYYY-MM-DD): Extract exact header values when visible, otherwise empty string "".
- serials: Any printed 15-digit IMEIs or S/N values under/beside the row.
- barcode: Printed barcode/SKU/item code if present, otherwise "".`;

    const BILL_RESPONSE_SCHEMA = {
      type: Type.OBJECT,
      properties: {
        supplierName: { type: Type.STRING },
        supplierPhone: { type: Type.STRING },
        billNumber: { type: Type.STRING },
        billDate: { type: Type.STRING },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              category: { type: Type.STRING },
              brand: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
              unitPrice: { type: Type.NUMBER },
              sellPrice: { type: Type.NUMBER },
              totalAmount: { type: Type.NUMBER },
              unit: { type: Type.STRING },
              description: { type: Type.STRING },
              serials: { type: Type.ARRAY, items: { type: Type.STRING } },
              barcode: { type: Type.STRING },
            },
            required: ['name', 'quantity', 'unitPrice', 'totalAmount'],
          },
        },
        shipping: { type: Type.NUMBER },
        adjustment: { type: Type.NUMBER },
        totalAmount: { type: Type.NUMBER },
      },
      required: ['items'],
    };

    const candidateModels = [
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
    ];

    let lastError: any = null;
    let responseText = '';

    for (const model of candidateModels) {
      try {
        console.log(`[RS-DATABASE Parser] Attempting OCR with model: ${model}`);
        const modelConfig: any = {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: BILL_RESPONSE_SCHEMA,
        };

        const requestParts: any[] = cleanRawText
          ? [
              {
                text: `${prompt}\n\nRAW COPIED INVOICE TEXT TO PARSE:\n"""\n${cleanRawText.slice(0, 30000)}\n"""`,
              },
            ]
          : [
              {
                inlineData: {
                  mimeType: cleanMimeType,
                  data: cleanFileBase64,
                },
              },
              {
                text: prompt,
              },
            ];

        const modelPromise = ai.models.generateContent({
          model,
          contents: {
            parts: requestParts,
          },
          config: modelConfig,
        });

        // 25s per-model timeout so unresponsive or throttled models fail over immediately
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after 25s on ${model}`)), 25000)
        );

        const response: any = await Promise.race([modelPromise, timeoutPromise]);

        if (response && response.text) {
          responseText = response.text;
          console.log(`[RS-DATABASE Parser] Successfully extracted bill text using ${model}`);
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`[RS-DATABASE Parser] Model ${model} failed, trying next candidate. Error:`, err?.message || err);
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }

    if (!responseText) {
      const errStr = String(lastError?.message || lastError || '');
      if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({
          error: 'RS-DATABASE: Daily/Minute scan limit reached on Free Tier. Please wait 30 seconds before uploading again, or use Quick Paste.',
        });
      }
      throw lastError || new Error('All candidate OCR models failed to process the document.');
    }

    let parsedData: any = {};
    try {
      parsedData = JSON.parse(responseText);
    } catch {
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsedData = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('Failed to parse valid JSON from AI response.');
      }
    }

    const toCleanNum = (v: any): number => {
      if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
      if (v === null || v === undefined) return 0;
      const cleaned = String(v).replace(/,/g, '').replace(/[^0-9.\-]/g, '');
      const n = parseFloat(cleaned);
      return Number.isFinite(n) ? n : 0;
    };

    // Normalize extracted items faithfully without guessing or inflating printed bill prices
    if (Array.isArray(parsedData.items)) {
      parsedData.items = parsedData.items.map((it: any, idx: number) => {
        const qty = Math.max(1, Math.round(toCleanNum(it.quantity ?? it.qty ?? 1)) || 1);
        let buyPrice = Math.max(0, toCleanNum(it.unitPrice ?? it.price ?? it.rate ?? 0));
        let lineTotal = Math.max(0, toCleanNum(it.totalAmount ?? it.total ?? it.amount ?? 0));
        if (buyPrice === 0 && lineTotal > 0) {
          buyPrice = +(lineTotal / qty).toFixed(3);
        }
        if (lineTotal === 0 && buyPrice > 0) {
          lineTotal = +(buyPrice * qty).toFixed(3);
        }

        const sellPrice = Math.max(0, toCleanNum(it.sellPrice ?? it.sellingPrice ?? it.retailPrice ?? 0));
        const barcode = (it.barcode && String(it.barcode).trim()) || '';

        return {
          ...it,
          name: String(it.name || `Item ${idx + 1}`).trim(),
          category: it.category || 'Smartphones',
          brand: it.brand || 'General',
          quantity: qty,
          unitPrice: buyPrice,
          totalAmount: lineTotal,
          sellPrice,
          unit: it.unit || 'PCS',
          barcode,
          serials: Array.isArray(it.serials) ? it.serials.map(String).map((s) => s.trim()).filter(Boolean) : [],
        };
      });
    }

    return res.json({ success: true, data: parsedData });
  } catch (error: any) {
    console.error('Error parsing bill with Gemini:', error);
    return res.status(500).json({
      error: error?.message || 'Failed to parse bill with AI',
    });
  }
});

// ============================================================================
// WhatsApp Multi-Device QR Backend Routes (Real Baileys Socket, No API / No Mock)
// ============================================================================
app.use('/api/whatsapp', (req, res, next) => {
  const origin = req.headers.origin;
  const hasAppHeader = req.headers['x-quickbill-client'] === 'pos-web';
  if (origin && !hasAppHeader && !isAllowedClientOrigin(origin, req)) {
    return res.status(403).json({ error: 'Origin not permitted for WhatsApp backend control.' });
  }
  next();
});

app.get('/api/whatsapp/status', async (req, res) => {
  try {
    const status = await getWhatsAppStatus(req.query.shopId);
    return res.json(status);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to read WhatsApp status.' });
  }
});

app.post('/api/whatsapp/connect', async (req, res) => {
  try {
    const { shopId, forceFreshQr } = req.body || {};
    const status = await connectWhatsAppSession(shopId, { forceFreshQr: Boolean(forceFreshQr) });
    return res.json(status);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to start WhatsApp QR session.' });
  }
});

app.post('/api/whatsapp/disconnect', async (req, res) => {
  try {
    const { shopId } = req.body || {};
    const status = await disconnectWhatsAppSession(shopId);
    return res.json(status);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to disconnect WhatsApp session.' });
  }
});

app.post('/api/whatsapp/send-invoice', async (req, res) => {
  try {
    const { shopId, phone, caption, imageBase64, country } = req.body || {};
    const result = await sendWhatsAppInvoiceMessage({
      shopId,
      phone,
      caption,
      imageBase64,
      country,
    });
    return res.json(result);
  } catch (err: any) {
    const code = Number(err?.statusCode) || 500;
    return res.status(code).json({
      error: err?.message || 'Failed to send WhatsApp message.',
    });
  }
});

// Start Express server and mount Vite in development
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server is running at http://0.0.0.0:${PORT}`);
    void initExistingWhatsAppSessions();
  });
}

startServer();
