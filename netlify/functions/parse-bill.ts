import { GoogleGenAI, Type } from '@google/genai';

const PROMPT = `You are a high-precision purchase invoice / receipt data extractor for a retail & wholesale electronics shop.
Read EVERY table row from this supplier bill with 100% numeric fidelity.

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

function toCleanNum(val: any): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  const cleaned = String(val).replace(/,/g, '').replace(/[^0-9.\-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

async function processBillOCR(fileBase64?: string, mimeType?: string, rawText?: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in Netlify environment variables.');
  }

  const cleanRawText = typeof rawText === 'string' ? rawText.trim() : '';

  let cleanMimeType = (mimeType || 'image/jpeg').toLowerCase();
  if (cleanMimeType.includes('pdf')) cleanMimeType = 'application/pdf';
  else if (cleanMimeType.includes('png')) cleanMimeType = 'image/png';
  else if (cleanMimeType.includes('webp')) cleanMimeType = 'image/webp';
  else cleanMimeType = 'image/jpeg';

  const cleanFileBase64 = fileBase64
    ? String(fileBase64).replace(/^data:.*?;base64,/, '').replace(/[\r\n\s]+/g, '')
    : '';

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });

  const candidateModels = [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ];

  let lastError: any = null;
  let responseText = '';

  for (const model of candidateModels) {
    try {
      const modelConfig: any = {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: BILL_RESPONSE_SCHEMA,
      };

      const requestParts: any[] = cleanRawText
        ? [
            {
              text: `${PROMPT}\n\nRAW COPIED INVOICE TEXT TO PARSE:\n"""\n${cleanRawText.slice(0, 30000)}\n"""`,
            },
          ]
        : [
            { inlineData: { mimeType: cleanMimeType, data: cleanFileBase64 } },
            { text: PROMPT },
          ];

      const response = await ai.models.generateContent({
        model,
        contents: {
          parts: requestParts,
        },
        config: modelConfig,
      });

      if (response && response.text) {
        responseText = response.text;
        break;
      }
    } catch (err: any) {
      lastError = err;
    }
  }

  if (!responseText) {
    const errStr = String(lastError?.message || lastError || '');
    if (errStr.includes('429') || errStr.includes('quota') || errStr.includes('RESOURCE_EXHAUSTED')) {
      throw new Error('RS-DATABASE: Daily/Minute scan limit reached on Free Tier. Please wait 30 seconds before uploading again, or use Quick Paste.');
    }
    throw lastError || new Error('All candidate OCR models failed to process invoice.');
  }

  let parsedData: any = {};
  try {
    parsedData = JSON.parse(responseText);
  } catch {
    const match = responseText.match(/\{[\s\S]*\}/);
    if (match) parsedData = JSON.parse(match[0]);
    else throw new Error('Failed to parse valid JSON from AI response.');
  }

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
        barcode: (it.barcode && String(it.barcode).trim()) || '',
        serials: Array.isArray(it.serials) ? it.serials.map(String).map((s) => s.trim()).filter(Boolean) : [],
      };
    });
  }

  return parsedData;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, Origin, Accept',
  'Content-Type': 'application/json',
};

// Netlify Functions v2 (Standard Web Request/Response)
export default async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method === 'GET') {
    return new Response(
      JSON.stringify({ status: 'ok', service: 'Netlify OCR Function' }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  try {
    const body = await req.json();
    const { fileBase64, mimeType, rawText } = body || {};

    if (!fileBase64 && !(typeof rawText === 'string' && rawText.trim())) {
      return new Response(
        JSON.stringify({ error: 'Missing fileBase64 or rawText payload' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const data = await processBillOCR(fileBase64, mimeType, rawText);
    return new Response(
      JSON.stringify({ success: true, data }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal server error' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// Netlify Functions v1 (Classic Lambda event handler for older Netlify runtimes)
export const handler = async (event: any) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ status: 'ok', service: 'Netlify OCR Function' }),
    };
  }

  try {
    const body = event.body ? JSON.parse(event.body) : {};
    const { fileBase64, mimeType, rawText } = body;

    if (!fileBase64 && !(typeof rawText === 'string' && rawText.trim())) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'Missing fileBase64 or rawText payload' }),
      };
    }

    const data = await processBillOCR(fileBase64, mimeType, rawText);
    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ success: true, data }),
    };
  } catch (err: any) {
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: err?.message || 'Internal server error' }),
    };
  }
};
