import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import Tesseract from 'tesseract.js';
import { GoogleGenAI } from '@google/genai';
import { db, UPLOAD_DIR, toPaise, fromPaise } from './db.ts';

// Point pdfjs worker to local legacy worker file
const workerPath = path.resolve(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs');
const standardFontDataUrl = pathToFileURL(
  path.resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts') + path.sep
).href;

if (pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pathToFileURL(workerPath).href;
}

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_PDF_PAGES_TO_RENDER = 5;

let aiClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;
function getAiClient(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) {
    aiClient = null;
    cachedApiKey = null;
    return null;
  }
  if (!aiClient || cachedApiKey !== key) {
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = key;
  }
  return aiClient;
}

export interface PageTextInfo {
  pageNumber: number;
  method: 'pdf_text' | 'ocr' | 'svg_text';
  text: string;
  previewDataUrl?: string;
}

export interface ExtractedLineItem {
  name: string;
  quantity: number | null;
  unit?: string | null;
  unitPrice: number | null;
  discount: number | null;
  taxRate: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  total: number | null;
}

export interface StructuredInvoiceData {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  sellerName: string | null;
  sellerGstin: string | null;
  customerName: string | null;
  customerNameEnglish?: string | null;
  customerPhone: string | null;
  customerAddress: string | null;
  customerGstin: string | null;
  gstin: string | null;
  items: ExtractedLineItem[];
  subtotal: number | null;
  discount: number | null;
  taxRate: number | null;
  cgst: number | null;
  sgst: number | null;
  igst: number | null;
  tax: number | null;
  totalAmount: number | null;
  amountPaid: number | null;
  outstandingBalance: number | null;
  paymentMethod: string | null;
  transactionTypeSuggestion: 'sale' | 'purchase' | 'expense' | null;
  confidence: number;
  // Aliases kept compatible with existing UI components
  supplier?: string | null;
  billNumber?: string | null;
  date?: string | null;
  notes?: string | null;
}

export interface ExtractionWarning {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface DuplicateWarning {
  isDuplicate: boolean;
  reason: string | null;
  matchingTransactionId?: string;
  matchingDocumentId?: string;
  matchingReferenceNumber?: string;
}

export interface SuggestedItemPrice {
  unitPrice: number;
  lastDate: string;
  source: 'customer_history' | 'store_history' | 'catalog';
  unit?: string | null;
}

export interface ExtractionPipelineOutput {
  documentId: string;
  originalFilename: string;
  mimeType: string;
  documentFormat: 'digital_pdf' | 'scanned_pdf' | 'mixed_pdf' | 'image';
  recommendedWorkflow: 'simple' | 'advanced';
  documentQuality: 'structured_invoice' | 'receipt_or_scan' | 'handwritten_or_low_quality' | 'unreadable';
  pageCount: number;
  extractionSource: string;
  aiConfigured: boolean;
  rawText: string;
  pageTexts: PageTextInfo[];
  previewPages: string[];
  extracted: StructuredInvoiceData;
  warnings: ExtractionWarning[];
  duplicateWarning: DuplicateWarning;
  matchedParty: { id: string; name: string; phone: string; gstin?: string } | null;
  suggestedPrices?: Record<string, SuggestedItemPrice>;
}

export class DocumentValidationError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'INVALID_DOCUMENT') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function detectFileMagic(
  buffer: Buffer,
  declaredMime: string,
  filename: string
): { mimeType: string; ext: string; kind: 'pdf' | 'image' | 'svg' } {
  if (!buffer || buffer.length === 0) {
    throw new DocumentValidationError('Uploaded file is empty.', 400, 'EMPTY_FILE');
  }
  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new DocumentValidationError('File exceeds maximum allowed size of 15 MB.', 413, 'FILE_TOO_LARGE');
  }

  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', ext: 'pdf', kind: 'pdf' };
  }

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg', kind: 'image' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { mimeType: 'image/png', ext: 'png', kind: 'image' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp', kind: 'image' };
  }

  // SVG (for built-in SVG sample receipt)
  const head = buffer.subarray(0, 300).toString('utf-8').trimStart();
  if (
    (declaredMime === 'image/svg+xml' || filename.toLowerCase().endsWith('.svg')) &&
    (head.startsWith('<svg') || head.startsWith('<?xml'))
  ) {
    return { mimeType: 'image/svg+xml', ext: 'svg', kind: 'svg' };
  }

  throw new DocumentValidationError(
    'Unsupported or invalid file format. Please upload a valid PDF, JPG, PNG, or WEBP document.',
    400,
    'UNSUPPORTED_FILE_TYPE'
  );
}

export function confineStoragePath(storeId: string, filename: string): string {
  const safeStore = storeId.replace(/[^a-zA-Z0-9_-]/g, '');
  const storeDir = path.resolve(UPLOAD_DIR, safeStore);
  if (!storeDir.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) {
    throw new DocumentValidationError('Invalid storage directory.', 400, 'INVALID_PATH');
  }
  if (!fs.existsSync(storeDir)) {
    fs.mkdirSync(storeDir, { recursive: true });
  }
  const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(storeDir, safeName);
  if (!resolved.startsWith(storeDir + path.sep)) {
    throw new DocumentValidationError('Invalid file path.', 400, 'INVALID_PATH');
  }
  return resolved;
}

class NodeCanvasFactory {
  create(width: number, height: number) {
    const canvas = createCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
    const context = canvas.getContext('2d');
    return { canvas, context };
  }
  reset(canvasAndContext: any, width: number, height: number) {
    canvasAndContext.canvas.width = Math.max(1, Math.ceil(width));
    canvasAndContext.canvas.height = Math.max(1, Math.ceil(height));
  }
  destroy(canvasAndContext: any) {
    canvasAndContext.canvas.width = 0;
    canvasAndContext.canvas.height = 0;
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

async function prepareImagePreview(imageBuffer: Buffer): Promise<{ previewDataUrl: string }> {
  const previewBuffer = await sharp(imageBuffer)
    .rotate()
    .resize({ width: 1280, withoutEnlargement: true })
    .jpeg({ quality: 84 })
    .toBuffer();

  return {
    previewDataUrl: `data:image/jpeg;base64,${previewBuffer.toString('base64')}`,
  };
}

async function preprocessImageForOcr(imageBuffer: Buffer): Promise<{ ocrBuffer: Buffer; previewDataUrl: string }> {
  // Auto-orient EXIF rotation, normalize contrast, grayscale & sharpen for clean OCR
  const oriented = sharp(imageBuffer).rotate();
  const meta = await oriented.metadata();
  const width = meta.width || 800;

  // Upscale small images for better Tesseract accuracy
  let pipeline = oriented;
  if (width < 1100) {
    pipeline = pipeline.resize({ width: 1400, withoutEnlargement: false });
  }

  const ocrBuffer = await pipeline
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();

  const { previewDataUrl } = await prepareImagePreview(imageBuffer);

  return {
    ocrBuffer,
    previewDataUrl,
  };
}

function normalizeUnitLabel(rawUnit: string | null | undefined): string | null {
  if (!rawUnit) return null;
  const u = rawUnit.trim().toLowerCase().replace(/\./g, '');
  if (!u) return null;
  if (['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms', 'किलो', 'किग्रा'].includes(u)) return 'kg';
  if (['g', 'gm', 'gms', 'gram', 'grams', 'ग्राम'].includes(u)) return 'gm';
  if (['l', 'lt', 'ltr', 'ltrs', 'liter', 'liters', 'litre', 'litres', 'लीटर'].includes(u)) return 'L';
  if (['ml', 'मिली'].includes(u)) return 'ml';
  if (['pc', 'pcs', 'pic', 'pics', 'pis', 'pce', 'piece', 'pieces', 'no', 'nos', 'पीस'].includes(u)) return 'pc';
  if (['pkt', 'pkts', 'pack', 'packs', 'packet', 'packets', 'pckt', 'पैकेट'].includes(u)) return 'pkt';
  if (['bag', 'bags', 'bori', 'बोरी'].includes(u)) return 'bag';
  if (['dz', 'doz', 'dozen', 'दर्जन'].includes(u)) return 'dz';
  if (['box', 'boxes', 'डिब्बा'].includes(u)) return 'box';
  return rawUnit.trim();
}

function formatReadableExtractionText(data: StructuredInvoiceData): string {
  const lines: string[] = [];
  if (data.customerName) lines.push(data.customerName);
  if (data.sellerName && data.sellerName !== data.customerName) lines.push(`From: ${data.sellerName}`);
  for (const it of data.items) {
    const qtyPart = it.quantity !== null && it.quantity !== undefined ? `${it.quantity}` : '';
    const unitPart = it.unit ? ` ${it.unit}` : '';
    const pricePart = it.total !== null && it.total !== undefined ? ` — ₹${it.total}` : ' (price missing)';
    lines.push(`${qtyPart}${unitPart} ${it.name}${pricePart}`.trim());
  }
  if (data.totalAmount !== null && data.totalAmount !== undefined) {
    lines.push(`Total: ₹${data.totalAmount}`);
  }
  if (data.notes) lines.push(`Note: ${data.notes}`);
  return lines.join('\n').trim();
}

function normalizeExtractedData(parsed: any): StructuredInvoiceData {
  const rawItems = Array.isArray(parsed?.items) ? parsed.items : [];
  const items: ExtractedLineItem[] = rawItems
    .filter((it: any) => it && typeof it.name === 'string' && it.name.trim())
    .map((it: any) => {
      const trimmedName = it.name.trim();
      const name =
        /^[a-z]/.test(trimmedName) && !trimmedName.includes('(')
          ? trimmedName.charAt(0).toUpperCase() + trimmedName.slice(1)
          : trimmedName;
      const quantity =
        typeof it.quantity === 'number' && Number.isFinite(it.quantity) && it.quantity > 0
          ? it.quantity
          : null;
      const unit = normalizeUnitLabel(it.unit);
      const totalRaw =
        typeof it.total === 'number' && Number.isFinite(it.total) && it.total > 0 ? it.total : null;
      const unitPriceRaw =
        typeof it.unitPrice === 'number' && Number.isFinite(it.unitPrice) && it.unitPrice > 0
          ? it.unitPrice
          : null;
      const total =
        totalRaw !== null
          ? totalRaw
          : unitPriceRaw !== null && quantity !== null
          ? Math.round(unitPriceRaw * quantity * 100) / 100
          : null;
      const unitPrice =
        unitPriceRaw !== null
          ? unitPriceRaw
          : total !== null && quantity !== null && quantity > 0
          ? Math.round((total / quantity) * 100) / 100
          : null;

      return {
        name,
        quantity,
        unit,
        unitPrice,
        discount: typeof it.discount === 'number' && Number.isFinite(it.discount) ? it.discount : null,
        taxRate: typeof it.taxRate === 'number' && Number.isFinite(it.taxRate) ? it.taxRate : null,
        cgst: typeof it.cgst === 'number' && Number.isFinite(it.cgst) ? it.cgst : null,
        sgst: typeof it.sgst === 'number' && Number.isFinite(it.sgst) ? it.sgst : null,
        igst: typeof it.igst === 'number' && Number.isFinite(it.igst) ? it.igst : null,
        total,
      };
    });

  const pricedItems = items.filter((it) => it.total !== null);
  const itemsSum =
    pricedItems.length > 0
      ? Math.round(pricedItems.reduce((sum, it) => sum + (it.total || 0), 0) * 100) / 100
      : null;

  const rawTotal =
    typeof parsed?.totalAmount === 'number' && Number.isFinite(parsed.totalAmount) && parsed.totalAmount > 0
      ? parsed.totalAmount
      : null;
  const totalAmount = rawTotal !== null ? rawTotal : itemsSum;

  const rawMethod =
    typeof parsed?.paymentMethod === 'string' && parsed.paymentMethod.trim()
      ? parsed.paymentMethod.trim().toLowerCase().replace(/\s+/g, '_')
      : null;
  const paymentMethod =
    rawMethod === 'gpay' || rawMethod === 'phonepe' || rawMethod === 'paytm'
      ? 'upi'
      : rawMethod;

  const rawAmountPaid =
    typeof parsed?.amountPaid === 'number' && Number.isFinite(parsed.amountPaid) && parsed.amountPaid > 0
      ? parsed.amountPaid
      : null;

  return {
    invoiceNumber: parsed?.invoiceNumber ?? null,
    invoiceDate: parsed?.invoiceDate ?? null,
    dueDate: parsed?.dueDate ?? null,
    sellerName: parsed?.sellerName ?? null,
    sellerGstin: parsed?.sellerGstin ?? null,
    customerName: parsed?.customerName ?? null,
    customerNameEnglish: parsed?.customerNameEnglish ?? null,
    customerPhone: parsed?.customerPhone ?? null,
    customerAddress: parsed?.customerAddress ?? null,
    customerGstin: parsed?.customerGstin ?? null,
    gstin: parsed?.gstin ?? parsed?.sellerGstin ?? parsed?.customerGstin ?? null,
    items,
    subtotal: typeof parsed?.subtotal === 'number' ? parsed.subtotal : null,
    discount: typeof parsed?.discount === 'number' ? parsed.discount : null,
    taxRate: typeof parsed?.taxRate === 'number' ? parsed.taxRate : null,
    cgst: typeof parsed?.cgst === 'number' ? parsed.cgst : null,
    sgst: typeof parsed?.sgst === 'number' ? parsed.sgst : null,
    igst: typeof parsed?.igst === 'number' ? parsed.igst : null,
    tax: typeof parsed?.tax === 'number' ? parsed.tax : null,
    totalAmount,
    amountPaid: rawAmountPaid,
    outstandingBalance: rawAmountPaid !== null && totalAmount !== null ? Math.max(0, totalAmount - rawAmountPaid) : null,
    paymentMethod,
    transactionTypeSuggestion: parsed?.transactionTypeSuggestion ?? 'sale',
    confidence: typeof parsed?.confidence === 'number' ? parsed.confidence : 0.9,
    supplier: parsed?.sellerName ?? null,
    billNumber: parsed?.invoiceNumber ?? null,
    date: parsed?.invoiceDate ?? null,
    notes: parsed?.notes ?? null,
  };
}

async function runTesseractOcr(imageBuffer: Buffer): Promise<string> {
  const { data } = await Tesseract.recognize(imageBuffer, 'eng', {
    logger: () => {
      // suppress verbose progress logs
    },
  });
  return (data?.text || '').trim();
}

async function extractFromPdfBuffer(pdfBuffer: Buffer): Promise<{
  pageCount: number;
  documentFormat: 'digital_pdf' | 'scanned_pdf' | 'mixed_pdf';
  pageTexts: PageTextInfo[];
  previewPages: string[];
}> {
  let pdfDoc: any;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(pdfBuffer),
      standardFontDataUrl,
      useSystemFonts: true,
      disableFontFace: true,
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    const name = String(err?.name || '');
    if (name === 'PasswordException' || msg.toLowerCase().includes('password')) {
      throw new DocumentValidationError(
        'This PDF is password-protected. Please unlock or export an unprotected copy before uploading.',
        422,
        'PDF_PASSWORD_PROTECTED'
      );
    }
    throw new DocumentValidationError(
      'Unable to read this PDF file. The document may be malformed or corrupted.',
      422,
      'PDF_MALFORMED'
    );
  }

  const totalPages = pdfDoc.numPages || 1;
  const pagesToProcess = Math.min(totalPages, MAX_PDF_PAGES_TO_RENDER);
  const pageTexts: PageTextInfo[] = [];
  const previewPages: string[] = [];
  let digitalPages = 0;
  let scannedPages = 0;

  const canvasFactory = new NodeCanvasFactory();

  for (let pageNum = 1; pageNum <= pagesToProcess; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);

    // 1. Attempt digital text extraction preserving line breaks by Y coordinate
    const textContent = await page.getTextContent();
    const linesMap = new Map<number, Array<{ x: number; str: string }>>();
    for (const item of textContent.items as any[]) {
      if (!item || typeof item.str !== 'string') continue;
      const str = item.str;
      if (!str.trim()) continue;
      const y = Math.round((item.transform?.[5] || 0) / 4) * 4;
      const x = item.transform?.[4] || 0;
      if (!linesMap.has(y)) linesMap.set(y, []);
      linesMap.get(y)!.push({ x, str });
    }
    const sortedYs = Array.from(linesMap.keys()).sort((a, b) => b - a);
    const digitalText = sortedYs
      .map((y) =>
        linesMap
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((i) => i.str)
          .join(' ')
          .replace(/\s{2,}/g, ' ')
          .trim()
      )
      .filter(Boolean)
      .join('\n')
      .trim();

    // 2. Render page to PNG for visual preview (and OCR if no usable digital text)
    const viewport = page.getViewport({ scale: 2.0 });
    const canvasAndContext = canvasFactory.create(viewport.width, viewport.height);
    await page.render({
      canvasContext: canvasAndContext.context as any,
      viewport,
      canvasFactory: canvasFactory as any,
    }).promise;

    const pagePngBuffer = canvasAndContext.canvas.toBuffer('image/png');
    canvasFactory.destroy(canvasAndContext);

    const previewDataUrl = `data:image/png;base64,${pagePngBuffer.toString('base64')}`;
    previewPages.push(previewDataUrl);

    if (digitalText.length >= 25) {
      digitalPages++;
      pageTexts.push({
        pageNumber: pageNum,
        method: 'pdf_text',
        text: digitalText,
        previewDataUrl,
      });
    } else {
      scannedPages++;
      const { ocrBuffer } = await preprocessImageForOcr(pagePngBuffer);
      const ocrText = await runTesseractOcr(ocrBuffer);
      pageTexts.push({
        pageNumber: pageNum,
        method: 'ocr',
        text: ocrText,
        previewDataUrl,
      });
    }
  }

  let documentFormat: 'digital_pdf' | 'scanned_pdf' | 'mixed_pdf' = 'digital_pdf';
  if (scannedPages > 0 && digitalPages > 0) {
    documentFormat = 'mixed_pdf';
  } else if (scannedPages > 0 && digitalPages === 0) {
    documentFormat = 'scanned_pdf';
  }

  return {
    pageCount: totalPages,
    documentFormat,
    pageTexts,
    previewPages,
  };
}

function extractTextFromSvg(svgBuffer: Buffer): string {
  const xml = svgBuffer.toString('utf-8');
  const textMatches = [...xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/gi)];
  const lines = textMatches
    .map((m) => m[1].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').trim())
    .filter(Boolean);
  return lines.join('\n');
}

const INVOICE_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    invoiceNumber: { type: ['string', 'null'] },
    invoiceDate: { type: ['string', 'null'], description: 'YYYY-MM-DD format if identifiable, else null' },
    dueDate: { type: ['string', 'null'], description: 'YYYY-MM-DD format if identifiable, else null' },
    sellerName: { type: ['string', 'null'] },
    sellerGstin: { type: ['string', 'null'] },
    customerName: { type: ['string', 'null'] },
    customerNameEnglish: { type: ['string', 'null'], description: 'Romanized English transliteration if customerName is written in Hindi/Devanagari (e.g. "सुरेश" -> "Suresh"), else null' },
    customerPhone: { type: ['string', 'null'] },
    customerAddress: { type: ['string', 'null'] },
    customerGstin: { type: ['string', 'null'] },
    gstin: { type: ['string', 'null'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          quantity: { type: ['number', 'null'] },
          unit: { type: ['string', 'null'], description: 'Unit such as kg, gm, L, pkt, bag, pc, dz if written, else null' },
          unitPrice: { type: ['number', 'null'] },
          discount: { type: ['number', 'null'] },
          taxRate: { type: ['number', 'null'] },
          cgst: { type: ['number', 'null'] },
          sgst: { type: ['number', 'null'] },
          igst: { type: ['number', 'null'] },
          total: { type: ['number', 'null'] },
        },
        required: ['name', 'quantity', 'unit', 'unitPrice', 'discount', 'taxRate', 'cgst', 'sgst', 'igst', 'total'],
      },
    },
    subtotal: { type: ['number', 'null'] },
    discount: { type: ['number', 'null'] },
    taxRate: { type: ['number', 'null'] },
    cgst: { type: ['number', 'null'] },
    sgst: { type: ['number', 'null'] },
    igst: { type: ['number', 'null'] },
    tax: { type: ['number', 'null'] },
    totalAmount: { type: ['number', 'null'] },
    amountPaid: { type: ['number', 'null'] },
    outstandingBalance: { type: ['number', 'null'] },
    paymentMethod: { type: ['string', 'null'] },
    notes: { type: ['string', 'null'], description: 'Short raw note summary for handwritten slips (e.g. "Paid UPI"), else null' },
    transactionTypeSuggestion: { type: ['string', 'null'], enum: ['sale', 'purchase', 'expense', null] },
    confidence: { type: 'number' },
  },
  required: [
    'invoiceNumber',
    'invoiceDate',
    'dueDate',
    'sellerName',
    'sellerGstin',
    'customerName',
    'customerNameEnglish',
    'customerPhone',
    'customerAddress',
    'customerGstin',
    'gstin',
    'items',
    'subtotal',
    'discount',
    'taxRate',
    'cgst',
    'sgst',
    'igst',
    'tax',
    'totalAmount',
    'amountPaid',
    'outstandingBalance',
    'paymentMethod',
    'notes',
    'transactionTypeSuggestion',
    'confidence',
  ],
};

function parseNumericDateToIso(rawDate: string | null): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // Handle DD-MMM-YYYY or DD/MM/YYYY
  const ddmmyyyy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (ddmmyyyy) {
    const day = ddmmyyyy[1].padStart(2, '0');
    const month = ddmmyyyy[2].padStart(2, '0');
    const year = ddmmyyyy[3].length === 2 ? `20${ddmmyyyy[3]}` : ddmmyyyy[3];
    return `${year}-${month}-${day}`;
  }

  const parsed = new Date(trimmed);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return null;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

function normalizeDevanagariDigits(text: string): string {
  return text.replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] || d);
}

/**
 * Deterministic parser operating strictly on the real extracted text.
 * Supports English, Hindi (Devanagari), and Hinglish handwritten slips.
 * Never fabricates missing fields: returns null whenever a field is absent.
 */
function parseStructuredFromRealText(rawText: string, storeName: string): StructuredInvoiceData {
  // Normalize Devanagari digits (०-९ -> 0-9), strip synthetic page headers and phone camera watermarks
  const cleanedRaw = normalizeDevanagariDigits(rawText)
    .replace(/^---\s*Page\s+\d+\s*\([^)]+\)\s*---\s*$/gim, '')
    .replace(/^(?:redmi|xiaomi|samsung|realme|vivo|oppo|oneplus|poco|iphone|shot on|galaxy)\b.*$/gim, '')
    .replace(/^\d{4}\.\d{2}\.\d{2}\s+\d{2}:\d{2}(?::\d{2})?\s*$/gim, '');
  const lines = cleanedRaw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const fullText = lines.join('\n');

  const invMatch =
    fullText.match(/(?:invoice|bill|receipt)[ \t]*(?:no\.?|number|#)[ \t]*[:#\-]?[ \t]*([A-Z0-9\-\/]{3,28})/i) ||
    fullText.match(/(?:invoice|bill|receipt)[ \t]*:[ \t]*([A-Z0-9\-\/]{3,28})/i) ||
    fullText.match(/#([A-Z]{2,6}-\d{2,8})/i);
  const invoiceNumber = invMatch ? invMatch[1].replace(/^#/, '').trim() : null;

  const dateMatch = fullText.match(
    /(?:invoice[ \t]*date|bill[ \t]*date|date)[ \t]*[:\-]?[ \t]*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-](?:\d{1,2}|[A-Za-z]{3,9})[\/\-]\d{2,4})/i
  );
  const invoiceDate = dateMatch ? parseNumericDateToIso(dateMatch[1]) : null;

  const dueMatch = fullText.match(
    /(?:due[ \t]*date|payment[ \t]*due)[ \t]*[:\-]?[ \t]*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/\-](?:\d{1,2}|[A-Za-z]{3,9})[\/\-]\d{2,4})/i
  );
  const dueDate = dueMatch ? parseNumericDateToIso(dueMatch[1]) : null;

  const gstinMatches = [...fullText.matchAll(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/g)].map(
    (m) => m[1]
  );

  // Seller name: look for explicit label or first prominent business header line
  let sellerName: string | null = null;
  const sellerLabel = fullText.match(/(?:seller|vendor|supplier|from|biller)[ \t]*[:\-][ \t]*([^\n]+)/i);
  if (sellerLabel) {
    sellerName = sellerLabel[1].trim();
  } else {
    const headerCandidate = lines.find(
      (l) =>
        !/^(tax\s*invoice|invoice|bill|receipt|gstin|page\s+\d+|bill\s*to)/i.test(l) &&
        l.replace(/[^A-Za-z]/g, '').length >= 4 &&
        (/\b(?:store|stores|traders|mart|kirana|general|shop|wholesale|enterprise|enterprises|dairy|medical|pharma|hardware|agency|foods|supermarket|bazaar|slip|pvt|ltd)\b/i.test(l) ||
          /^[A-Z0-9][A-Z0-9\s&.\-]{4,}$/.test(l))
    );
    if (headerCandidate) {
      sellerName = headerCandidate.replace(/[ \t]+(?:invoice|bill|gstin).*$/i, '').trim();
    }
  }
  if (sellerName && sellerName.length > 80) sellerName = sellerName.slice(0, 80);

  // Customer fields (support inline or next-line after "BILL TO:")
  let customerName: string | null = null;
  const custInline = fullText.match(
    /(?:customer[ \t]*name|customer|buyer|billed[ \t]*to|bill[ \t]*to|sold[ \t]*to|m\/s)[ \t]*[:\-][ \t]*([^\n]+)/i
  );
  if (custInline && custInline[1].trim()) {
    customerName = custInline[1].trim();
  } else {
    const billToIdx = lines.findIndex((l) => /^(?:bill\s*to|billed\s*to|sold\s*to|buyer)\s*:?$/i.test(l));
    if (billToIdx >= 0 && lines[billToIdx + 1]) {
      customerName = lines[billToIdx + 1].trim();
    }
  }

  const phoneMatch = fullText.match(/(?:\+91[\s\-]?)?[6-9]\d{4}[\s\-]?\d{5}/);
  const customerPhone = phoneMatch ? phoneMatch[0].trim() : null;

  const addrMatch = fullText.match(/(?:address|ship[ \t]*to|location)[ \t]*[:\-][ \t]*([^\n]+)/i);
  const customerAddress = addrMatch ? addrMatch[1].trim() : null;

  // Tax & summary amounts (restrict to same line via [ \t]*)
  const extractAmount = (pattern: RegExp): number | null => {
    const m = fullText.match(pattern);
    if (!m) return null;
    const val = parseFloat(m[1].replace(/,/g, ''));
    return Number.isFinite(val) ? val : null;
  };

  const subtotal = extractAmount(
    /(?:sub[ \t]*total|taxable[ \t]*(?:value|amount))[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const discount = extractAmount(
    /(?:^|\n)(?:discount|less)[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const cgst = extractAmount(
    /cgst(?:[ \t]*\([^)]*\)|[ \t]*@?[ \t]*\d+(?:\.\d+)?%?)?[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const sgst = extractAmount(
    /sgst(?:[ \t]*\([^)]*\)|[ \t]*@?[ \t]*\d+(?:\.\d+)?%?)?[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const igst = extractAmount(
    /igst(?:[ \t]*\([^)]*\)|[ \t]*@?[ \t]*\d+(?:\.\d+)?%?)?[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const taxDirect = extractAmount(
    /(?:total[ \t]*tax|gst[ \t]*amount)[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const totalAmount =
    extractAmount(
      /(?:grand[ \t]*total|net[ \t]*payable|invoice[ \t]*total|total[ \t]*amount)[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
    ) ??
    extractAmount(
      /(?:^|\n)total[ \t]*[:\-=]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
    );

  const amountPaid = extractAmount(
    /(?:amount[ \t]*paid|paid[ \t]*amount)[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );
  const outstandingBalance = extractAmount(
    /(?:balance[ \t]*due|outstanding[ \t]*balance|udhaar)[ \t]*[:\-]?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)/i
  );

  const methodMatch = fullText.match(
    /(?:payment[ \t]*mode|payment[ \t]*method|paid[ \t]*via|mode)[ \t]*[:\-]?[ \t]*(cash|upi|card|bank[ \t]*transfer|neft|rtgs|credit|gpay|phonepe|paytm|नकद|नगद|यूपीआई|ऑनलाइन|उधार)/i
  ) || fullText.match(
    /\b(?:paid[ \t]+)?(upi|gpay|phonepe|paytm|cash|card|neft|rtgs)\b/i
  ) || fullText.match(/(नकद|नगद|यूपीआई|उधार|बाकी|जमा)/);
  const rawMethod = methodMatch ? methodMatch[1].toLowerCase().replace(/\s+/g, '_') : null;
  const paymentMethod =
    rawMethod === 'gpay' || rawMethod === 'phonepe' || rawMethod === 'paytm' || rawMethod === 'यूपीआई'
      ? 'upi'
      : rawMethod === 'neft' || rawMethod === 'rtgs'
      ? 'bank_transfer'
      : rawMethod === 'नकद' || rawMethod === 'नगद' || rawMethod === 'जमा'
      ? 'cash'
      : rawMethod === 'उधार' || rawMethod === 'बाकी'
      ? 'credit'
      : rawMethod;

  // Line items parsing: support single-space and multi-space tabular lines
  const items: ExtractedLineItem[] = [];
  const skipLineRe =
    /^(subtotal|sub\s*total|taxable|cgst|sgst|igst|total\s*tax|discount|total|grand\s*total|amount\s*paid|balance|invoice|bill|date|due|gstin|phone|address|thank|notes|terms|qty|item\b|description|s\.?no|payment|customer|tax\s*invoice)/i;

  for (const line of lines) {
    if (skipLineRe.test(line)) continue;

    // Pattern A: "Product Name  2  480.00  960.00" (works with 1+ spaces when followed by 3 numbers)
    const mCols = line.match(
      /^([A-Za-z][A-Za-z0-9\s\(\)\.\-\/&%]+?)[ \t]+(\d+(?:\.\d+)?)[ \t]+(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]+(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)$/i
    );
    if (mCols) {
      const qty = parseFloat(mCols[2]);
      const unitPrice = parseFloat(mCols[3].replace(/,/g, ''));
      const lineTotal = parseFloat(mCols[4].replace(/,/g, ''));
      if (qty > 0 && lineTotal > 0) {
        items.push({
          name: mCols[1].trim(),
          quantity: qty,
          unitPrice,
          discount: null,
          taxRate: null,
          cgst: null,
          sgst: null,
          igst: null,
          total: lineTotal,
        });
        continue;
      }
    }

    // Pattern B: "Basmati Rice Special (5kg) x2   960.00" or "Item x 3 - 90"
    const mCross = line.match(
      /^(.+?)[ \t]*[x×][ \t]*(\d+(?:\.\d+)?)[ \t]+(?:@?[ \t]*(?:₹|rs\.?)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]+)?(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)$/i
    );
    if (mCross) {
      const name = mCross[1].trim();
      const qty = parseFloat(mCross[2]);
      const total = parseFloat(mCross[4].replace(/,/g, ''));
      const unitPrice = mCross[3]
        ? parseFloat(mCross[3].replace(/,/g, ''))
        : qty > 0
        ? Math.round((total / qty) * 100) / 100
        : null;
      items.push({
        name,
        quantity: qty,
        unitPrice,
        discount: null,
        taxRate: null,
        cgst: null,
        sgst: null,
        igst: null,
        total,
      });
      continue;
    }

    // Pattern C: "1. Tata Salt (1kg)   5   30.00   150.00"
    const mNumbered = line.match(
      /^\d+[\.\)][ \t]+(.+?)[ \t]+(\d+(?:\.\d+)?)[ \t]+(?:pcs?|kg|bag|pouch|packet|box|ltr|l|nos)?[ \t]*(?:₹|rs\.?)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]+(?:₹|rs\.?)?[ \t]*([\d,]+(?:\.\d{1,2})?)$/i
    );
    if (mNumbered) {
      items.push({
        name: mNumbered[1].trim(),
        quantity: parseFloat(mNumbered[2]),
        unitPrice: parseFloat(mNumbered[3].replace(/,/g, '')),
        discount: null,
        taxRate: null,
        cgst: null,
        sgst: null,
        igst: null,
        total: parseFloat(mNumbered[4].replace(/,/g, '')),
      });
      continue;
    }

    // Pattern D0 (Local Indian notebook slip format):
    // Matches "5 kg Sugar 500rs", "10 kg flour 1000 rs", "1 pics Haldi 50rs", "5 kg Sugar" (missing price -> null)
    const mLocalQtyFirst = line.match(
      /^(\d+(?:\.\d+)?)[ \t]*(kgs?|kilos?|gms?|grams?|ltrs?|litres?|liters?|ml|l|pcs?|pics?|pis|pieces?|pkts?|packets?|bags?|dz|dozen|box|nos?)[ \t]+([A-Za-z\u0900-\u097F][A-Za-z\u0900-\u097F0-9\s\(\)\.\-\/]{1,40}?)(?:[ \t]+(?:[-:=]|—)?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]*(?:rs\.?|₹|\/-|rupees|inr)?)?$/i
    );
    if (mLocalQtyFirst) {
      const qty = parseFloat(mLocalQtyFirst[1]);
      const unit = normalizeUnitLabel(mLocalQtyFirst[2]);
      const rawName = mLocalQtyFirst[3].replace(/[ \t]+(?:rs\.?|₹|\/-)$/i, '').trim();
      const lineTotal = mLocalQtyFirst[4] ? parseFloat(mLocalQtyFirst[4].replace(/,/g, '')) : null;
      if (qty > 0 && rawName) {
        const name = /^[a-z]/.test(rawName) ? rawName.charAt(0).toUpperCase() + rawName.slice(1) : rawName;
        items.push({
          name,
          quantity: qty,
          unit,
          unitPrice:
            lineTotal !== null && Number.isFinite(lineTotal) && lineTotal > 0
              ? Math.round((lineTotal / qty) * 100) / 100
              : null,
          discount: null,
          taxRate: null,
          cgst: null,
          sgst: null,
          igst: null,
          total: lineTotal !== null && Number.isFinite(lineTotal) && lineTotal > 0 ? lineTotal : null,
        });
        continue;
      }
    }

    // Pattern D (Simple-first informal / photographed / handwritten receipt):
    // Matches "Tea Powder 120", "Sugar 2kg - Rs 90", "Milk: ₹68.00", "2 x Soap = 80"
    const simpleCross = line.match(
      /^(?:\d+[\.\)][ \t]+)?(.+?)[ \t]*[x×][ \t]*(\d+(?:\.\d+)?)[ \t]*(?:=|[-:])?[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]*(?:rs\.?|₹|\/-)?$/i
    );
    if (simpleCross) {
      const qty = parseFloat(simpleCross[2]);
      const lineTotal = parseFloat(simpleCross[3].replace(/,/g, ''));
      if (qty > 0 && lineTotal > 0 && !/phone|gstin|pin|code/i.test(simpleCross[1])) {
        items.push({
          name: simpleCross[1].trim(),
          quantity: qty,
          unitPrice: Math.round((lineTotal / qty) * 100) / 100,
          discount: null,
          taxRate: null,
          cgst: null,
          sgst: null,
          igst: null,
          total: lineTotal,
        });
        continue;
      }
    }

    const mSimplePrice = line.match(
      /^(?:\d+[\.\)][ \t]+)?([A-Za-z][A-Za-z0-9\s\(\)\.\-\/&%]{1,50}?)[ \t]*(?:[-:=]|—)[ \t]*(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]*(?:rs\.?|₹|\/-)?$|^(?:\d+[\.\)][ \t]+)?([A-Za-z][A-Za-z0-9\s\(\)\.\-\/&%]{1,50}?)[ \t]+(?:₹|rs\.?|inr)?[ \t]*([\d,]+(?:\.\d{1,2})?)[ \t]*(?:rs\.?|₹|\/-)?$/i
    );
    if (mSimplePrice) {
      const rawName = (mSimplePrice[1] || mSimplePrice[3] || '').trim();
      const rawAmt = (mSimplePrice[2] || mSimplePrice[4] || '').replace(/,/g, '');
      const lineTotal = parseFloat(rawAmt);
      if (
        rawName &&
        Number.isFinite(lineTotal) &&
        lineTotal > 0 &&
        lineTotal < 10000000 &&
        !/^(?:ph|phone|mob|mobile|tel|pin|pincode|gst|gstin|shop|plot|sector|page|no|bill|inv|invoice|order|ref|cash|upi|paid|due|date|qty|rate|amount)$/i.test(
          rawName
        ) &&
        !/(?:phone|mobile|gstin|sector|road|street|pincode|pin\s*code|account|ifsc)/i.test(rawName)
      ) {
        items.push({
          name: rawName,
          quantity: null,
          unitPrice: null,
          discount: null,
          taxRate: null,
          cgst: null,
          sgst: null,
          igst: null,
          total: lineTotal,
        });
      }
    }
  }

  const taxSum =
    cgst !== null || sgst !== null || igst !== null
      ? Math.round(((cgst || 0) + (sgst || 0) + (igst || 0)) * 100) / 100
      : taxDirect;

  const isSellerOurStore =
    sellerName && storeName && sellerName.toLowerCase().includes(storeName.toLowerCase().split(' ')[0]);

  const itemsWithPrices = items.filter((it) => it.total !== null && it.total !== undefined);
  const computedTotal =
    totalAmount !== null
      ? totalAmount
      : subtotal !== null
      ? Math.round((subtotal + (taxSum || 0) - (discount || 0)) * 100) / 100
      : itemsWithPrices.length > 0
      ? Math.round((itemsWithPrices.reduce((s, it) => s + (it.total || 0), 0) + (taxSum || 0) - (discount || 0)) * 100) / 100
      : null;

  const isInformalCustomerSlip =
    Boolean(customerName && !sellerName) || (!sellerName && gstinMatches.length === 0 && !invoiceNumber);

  const confidenceSignals = [
    invoiceNumber ? 0.2 : 0,
    invoiceDate ? 0.15 : 0,
    sellerName ? 0.15 : 0,
    items.length > 0 ? 0.25 : 0,
    computedTotal !== null ? 0.2 : 0,
  ].reduce((a, b) => a + b, 0);

  return {
    invoiceNumber,
    invoiceDate,
    dueDate,
    sellerName,
    sellerGstin: gstinMatches[0] || null,
    customerName,
    customerPhone,
    customerAddress,
    customerGstin: gstinMatches[1] || null,
    gstin: gstinMatches[0] || null,
    items,
    subtotal,
    discount,
    taxRate: null,
    cgst,
    sgst,
    igst,
    tax: taxSum,
    totalAmount: computedTotal,
    amountPaid,
    outstandingBalance,
    paymentMethod,
    transactionTypeSuggestion: isSellerOurStore || isInformalCustomerSlip ? 'sale' : 'purchase',
    confidence: Math.min(0.95, Math.max(0.15, confidenceSignals)),
    supplier: sellerName,
    billNumber: invoiceNumber,
    date: invoiceDate,
    notes: null,
  };
}

function classifyDocumentWorkflow(
  documentFormat: 'digital_pdf' | 'scanned_pdf' | 'mixed_pdf' | 'image',
  rawText: string,
  data: StructuredInvoiceData
): {
  recommendedWorkflow: 'simple' | 'advanced';
  documentQuality: 'structured_invoice' | 'receipt_or_scan' | 'handwritten_or_low_quality' | 'unreadable';
} {
  const cleanBody = rawText.replace(/^---\s*Page\s+\d+\s*\([^)]+\)\s*---\s*$/gim, '').trim();
  const hasAnyStructuredData =
    data.items.length > 0 || (data.totalAmount !== null && data.totalAmount > 0);

  if (cleanBody.length < 12 && !hasAnyStructuredData) {
    return {
      recommendedWorkflow: 'simple',
      documentQuality: 'unreadable',
    };
  }

  const structuredSignals = [
    Boolean(data.invoiceNumber),
    Boolean(data.gstin || data.sellerGstin),
    Boolean(data.cgst !== null || data.sgst !== null || data.igst !== null || data.tax !== null),
    Boolean(data.subtotal !== null),
    Boolean(data.dueDate),
  ].filter(Boolean).length;

  // Digital or mixed PDFs with clear invoice structure default to Advanced Invoice mode
  if (
    (documentFormat === 'digital_pdf' || documentFormat === 'mixed_pdf') &&
    cleanBody.length >= 100 &&
    structuredSignals >= 2
  ) {
    return {
      recommendedWorkflow: 'advanced',
      documentQuality: 'structured_invoice',
    };
  }

  // Scanned PDFs, photographed bills, receipts, and handwritten notes default to Simple Scan Entry
  if (!hasAnyStructuredData || (data.confidence < 0.45 && data.items.length === 0)) {
    return {
      recommendedWorkflow: 'simple',
      documentQuality: 'handwritten_or_low_quality',
    };
  }

  return {
    recommendedWorkflow: 'simple',
    documentQuality: 'receipt_or_scan',
  };
}

function buildValidationWarnings(
  data: StructuredInvoiceData,
  rawText: string,
  recommendedWorkflow: 'simple' | 'advanced',
  documentQuality: 'structured_invoice' | 'receipt_or_scan' | 'handwritten_or_low_quality' | 'unreadable'
): ExtractionWarning[] {
  const warnings: ExtractionWarning[] = [];

  if (documentQuality === 'unreadable') {
    warnings.push({
      code: 'UNREADABLE_DOCUMENT',
      severity: 'info',
      message:
        'Document text could not be read reliably. Enter the bill total or items manually while viewing the original image.',
    });
    return warnings;
  }

  if (recommendedWorkflow === 'simple') {
    if (data.items.length > 0 && data.items.some((it) => it.total === null) && data.totalAmount === null) {
      warnings.push({
        code: 'PRICE_MISSING',
        severity: 'info',
        message: 'Item(s) extracted without a price on the slip. Enter the amount before saving.',
      });
    } else if (data.items.length === 0 && data.totalAmount !== null) {
      warnings.push({
        code: 'TOTAL_ONLY',
        severity: 'info',
        message: 'Only the bill total was detected. You can add item rows or save with the overall total directly.',
      });
    } else if (data.items.length === 0 && data.totalAmount === null) {
      warnings.push({
        code: 'MANUAL_TOTAL_NEEDED',
        severity: 'info',
        message: 'Items could not be parsed cleanly. Enter the overall bill total or add items manually.',
      });
    }
    return warnings;
  }

  // Advanced invoice warnings
  if (!rawText || rawText.trim().length < 15) {
    warnings.push({
      code: 'LOW_TEXT',
      severity: 'warning',
      message: 'Very little readable text was detected in this document. Please verify all fields carefully.',
    });
  }
  if (!data.invoiceNumber) {
    warnings.push({
      code: 'MISSING_INVOICE_NUMBER',
      severity: 'warning',
      message: 'Invoice or bill number could not be identified (set to blank).',
    });
  }
  if (!data.invoiceDate) {
    warnings.push({
      code: 'MISSING_DATE',
      severity: 'info',
      message: 'Invoice date was not detected in the document.',
    });
  }
  if (!data.items || data.items.length === 0) {
    warnings.push({
      code: 'NO_LINE_ITEMS',
      severity: 'warning',
      message: 'No itemized product rows were extracted. You can add rows manually below.',
    });
  }
  if (data.items.length > 0 && data.totalAmount !== null) {
    const itemsSumPaise = data.items.reduce((acc, it) => acc + toPaise(it.total || 0), 0);
    const taxPaise = toPaise(data.tax || (data.cgst || 0) + (data.sgst || 0) + (data.igst || 0));
    const discPaise = toPaise(data.discount || 0);
    const expectedTotalPaise = itemsSumPaise + taxPaise - discPaise;
    const extractedTotalPaise = toPaise(data.totalAmount);
    if (Math.abs(expectedTotalPaise - extractedTotalPaise) > 200) {
      warnings.push({
        code: 'TOTAL_MISMATCH',
        severity: 'warning',
        message: `Extracted line items + tax - discount (₹${(expectedTotalPaise / 100).toFixed(2)}) differs from extracted total (₹${(extractedTotalPaise / 100).toFixed(2)}).`,
      });
    }
  }
  if (data.confidence < 0.6) {
    warnings.push({
      code: 'LOW_CONFIDENCE',
      severity: 'warning',
      message: 'Extraction confidence is moderate. Please double-check quantities and amounts before confirming.',
    });
  }
  return warnings;
}

function checkDuplicateInvoice(
  storeId: string,
  sha256Hash: string,
  invoiceNumber: string | null,
  totalAmount: number | null
): DuplicateWarning {
  if (invoiceNumber) {
    const refNorm = invoiceNumber.trim().toLowerCase();
    const existingTx = db
      .prepare(
        `SELECT id, reference_number, total_paise
         FROM transactions
         WHERE store_id = ? AND is_archived = 0 AND lower(reference_number) = ?
         LIMIT 1`
      )
      .get(storeId, refNorm) as { id: string; reference_number: string; total_paise: number } | undefined;

    if (existingTx) {
      return {
        isDuplicate: true,
        reason: `Invoice #${existingTx.reference_number} already exists in your ledger (₹${(existingTx.total_paise / 100).toLocaleString('en-IN')}).`,
        matchingTransactionId: existingTx.id,
        matchingReferenceNumber: existingTx.reference_number,
      };
    }
  }

  const existingDoc = db
    .prepare(
      `SELECT d.id, t.id as tx_id, t.reference_number
       FROM documents d
       LEFT JOIN transactions t ON t.document_id = d.id AND t.is_archived = 0
       WHERE d.store_id = ? AND d.sha256_hash = ?
       LIMIT 1`
    )
    .get(storeId, sha256Hash) as { id: string; tx_id?: string; reference_number?: string } | undefined;

  if (existingDoc && existingDoc.tx_id) {
    return {
      isDuplicate: true,
      reason: `This exact file was previously uploaded and saved as #${existingDoc.reference_number || existingDoc.tx_id}.`,
      matchingDocumentId: existingDoc.id,
      matchingTransactionId: existingDoc.tx_id,
      matchingReferenceNumber: existingDoc.reference_number,
    };
  }

  if (totalAmount !== null && totalAmount > 0 && invoiceNumber) {
    const totalP = toPaise(totalAmount);
    const sameAmtTx = db
      .prepare(
        `SELECT id, reference_number FROM transactions
         WHERE store_id = ? AND is_archived = 0 AND total_paise = ? AND lower(reference_number) = ?
         LIMIT 1`
      )
      .get(storeId, totalP, invoiceNumber.toLowerCase()) as { id: string; reference_number: string } | undefined;
    if (sameAmtTx) {
      return {
        isDuplicate: true,
        reason: `Matching invoice #${sameAmtTx.reference_number} for ₹${totalAmount} already recorded.`,
        matchingTransactionId: sameAmtTx.id,
      };
    }
  }

  return { isDuplicate: false, reason: null };
}

function matchExistingParty(
  storeId: string,
  extracted: StructuredInvoiceData
): { id: string; name: string; phone: string; gstin?: string } | null {
  const parties = db
    .prepare(
      `SELECT id, name, phone, gstin FROM parties WHERE store_id = ? AND is_archived = 0`
    )
    .all(storeId) as Array<{ id: string; name: string; phone: string; gstin: string }>;

  const candidateGstin = (extracted.customerGstin || extracted.sellerGstin || extracted.gstin || '').trim().toUpperCase();
  if (candidateGstin) {
    const byGstin = parties.find((p) => p.gstin && p.gstin.trim().toUpperCase() === candidateGstin);
    if (byGstin) return byGstin;
  }

  const candidatePhone = (extracted.customerPhone || '').replace(/\D/g, '').slice(-10);
  if (candidatePhone.length === 10) {
    const byPhone = parties.find((p) => p.phone.replace(/\D/g, '').slice(-10) === candidatePhone);
    if (byPhone) return byPhone;
  }

  const namesToTry = [extracted.customerName, extracted.sellerName].filter(Boolean) as string[];
  for (const cand of namesToTry) {
    const norm = cand.trim().toLowerCase();
    const exact = parties.find((p) => p.name.trim().toLowerCase() === norm);
    if (exact) return exact;
    const partial = parties.find(
      (p) => p.name.toLowerCase().includes(norm) || norm.includes(p.name.toLowerCase())
    );
    if (partial) return partial;
  }

  return null;
}

export function lookupLastItemPrice(
  storeId: string,
  rawName: string,
  preferredPartyId?: string
): SuggestedItemPrice | null {
  const cleaned = rawName
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  const pattern = `%${cleaned}%`;

  if (preferredPartyId) {
    const custRow = db
      .prepare(
        `SELECT ti.unit_price_paise, ti.line_total_paise, ti.quantity_milli, t.date
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         WHERE t.store_id = ? AND t.party_id = ? AND t.is_archived = 0
           AND lower(ti.name) LIKE ?
           AND (ti.unit_price_paise > 0 OR ti.line_total_paise > 0)
         ORDER BY datetime(t.date) DESC
         LIMIT 1`
      )
      .get(storeId, preferredPartyId, pattern) as any;
    if (custRow) {
      const qty = (Number(custRow.quantity_milli) || 1000) / 1000;
      const unitP =
        Number(custRow.unit_price_paise) > 0
          ? fromPaise(custRow.unit_price_paise)
          : qty > 0
          ? Number((fromPaise(custRow.line_total_paise) / qty).toFixed(2))
          : 0;
      if (unitP > 0) {
        return { unitPrice: unitP, lastDate: String(custRow.date).slice(0, 10), source: 'customer_history' };
      }
    }
  }

  const storeRow = db
    .prepare(
      `SELECT ti.unit_price_paise, ti.line_total_paise, ti.quantity_milli, t.date
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.store_id = ? AND t.is_archived = 0
         AND lower(ti.name) LIKE ?
         AND (ti.unit_price_paise > 0 OR ti.line_total_paise > 0)
       ORDER BY datetime(t.date) DESC
       LIMIT 1`
    )
    .get(storeId, pattern) as any;
  if (storeRow) {
    const qty = (Number(storeRow.quantity_milli) || 1000) / 1000;
    const unitP =
      Number(storeRow.unit_price_paise) > 0
        ? fromPaise(storeRow.unit_price_paise)
        : qty > 0
        ? Number((fromPaise(storeRow.line_total_paise) / qty).toFixed(2))
        : 0;
    if (unitP > 0) {
      return { unitPrice: unitP, lastDate: String(storeRow.date).slice(0, 10), source: 'store_history' };
    }
  }

  const prodRow = db
    .prepare(
      `SELECT default_price_paise, unit, updated_at FROM products
       WHERE store_id = ? AND lower(name) LIKE ? AND default_price_paise > 0
       LIMIT 1`
    )
    .get(storeId, pattern) as any;
  if (prodRow && Number(prodRow.default_price_paise) > 0) {
    return {
      unitPrice: fromPaise(prodRow.default_price_paise),
      lastDate: String(prodRow.updated_at || '').slice(0, 10),
      source: 'catalog',
      unit: prodRow.unit || null,
    };
  }

  return null;
}

export async function runDocumentExtractionPipeline(params: {
  storeId: string;
  userId: string;
  storeName: string;
  preselectedPartyId?: string;
  files: Array<{ buffer: Buffer; originalname: string; mimetype: string }>;
}): Promise<ExtractionPipelineOutput> {
  const { storeId, userId, storeName, preselectedPartyId, files } = params;
  if (!files || files.length === 0) {
    throw new DocumentValidationError('No document file provided.', 400, 'MISSING_FILE');
  }

  const primaryFile = files[0];
  const magic = detectFileMagic(primaryFile.buffer, primaryFile.mimetype, primaryFile.originalname);
  const sha256 = crypto.createHash('sha256').update(primaryFile.buffer).digest('hex');
  const documentId = `doc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const storagePath = confineStoragePath(storeId, `${documentId}.${magic.ext}`);
  fs.writeFileSync(storagePath, primaryFile.buffer);

  let pageCount = 1;
  let documentFormat: 'digital_pdf' | 'scanned_pdf' | 'mixed_pdf' | 'image' = 'image';
  const pageTexts: PageTextInfo[] = [];
  const previewPages: string[] = [];

  const ai = getAiClient();
  const isImageUpload = magic.kind === 'image';
  const preparedOcrBuffers: Buffer[] = [];

  if (magic.kind === 'pdf') {
    const pdfRes = await extractFromPdfBuffer(primaryFile.buffer);
    pageCount = pdfRes.pageCount;
    documentFormat = pdfRes.documentFormat;
    pageTexts.push(...pdfRes.pageTexts);
    previewPages.push(...pdfRes.previewPages);
  } else if (magic.kind === 'svg') {
    const svgText = extractTextFromSvg(primaryFile.buffer);
    let previewDataUrl = `data:image/svg+xml;base64,${primaryFile.buffer.toString('base64')}`;
    try {
      const pngBuf = await sharp(primaryFile.buffer).png().toBuffer();
      previewDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;
    } catch {
      // keep svg data url
    }
    pageTexts.push({
      pageNumber: 1,
      method: 'svg_text',
      text: svgText,
      previewDataUrl,
    });
    previewPages.push(previewDataUrl);
  } else {
    // Support single or multiple uploaded images — use fast compressed JPEG previews.
    // Skip slow, noisy Tesseract when Gemini Vision AI is available; only run it on fallback.
    pageCount = files.length;
    for (let i = 0; i < files.length; i++) {
      const imgFile = files[i];
      const imgMagic = detectFileMagic(imgFile.buffer, imgFile.mimetype, imgFile.originalname);
      if (imgMagic.kind !== 'image') {
        throw new DocumentValidationError('All files in a multi-image upload must be valid images.', 400);
      }
      if (ai) {
        const { previewDataUrl } = await prepareImagePreview(imgFile.buffer);
        pageTexts.push({
          pageNumber: i + 1,
          method: 'ocr',
          text: '',
          previewDataUrl,
        });
        previewPages.push(previewDataUrl);
        preparedOcrBuffers.push(imgFile.buffer);
      } else {
        const { ocrBuffer, previewDataUrl } = await preprocessImageForOcr(imgFile.buffer);
        const ocrText = await runTesseractOcr(ocrBuffer);
        pageTexts.push({
          pageNumber: i + 1,
          method: 'ocr',
          text: ocrText,
          previewDataUrl,
        });
        previewPages.push(previewDataUrl);
      }
    }
  }

  let rawText = pageTexts
    .filter((p) => p.text.trim().length > 0)
    .map((p) => `--- Page ${p.pageNumber} (${p.method}) ---\n${p.text}`)
    .join('\n\n')
    .trim();

  // Stage D: Structured AI Extraction via Gemini Interactions API
  // Use fast gemini-3.5-flash-lite (minimal thinking) first (~1.5-2s on handwritten bills),
  // falling back to gemini-helium (low thinking) only if needed.
  let structured: StructuredInvoiceData | null = null;
  let extractionSource = 'ocr-structured-parser';
  let lastAiError: string | null = null;

  if (ai) {
    const systemInstruction = `You are a precision Indian retail/kirana bill, receipt, and handwritten notebook extraction engine specializing in Hindi (Devanagari), Hinglish, and English.
Convert the provided visual page image(s) (and any digital text) into structured JSON matching the schema.
CRITICAL RULES:
1. NEVER invent, guess, or fabricate missing fields. Return null whenever a field cannot be clearly read.
2. Read handwritten Hindi (Devanagari), Hinglish, and English directly from the FULL-COLOR image even over lined/ruled notebook paper.
3. Convert ALL Devanagari digits (०१२३४५६७८९) into standard Arabic digits (0-9).
4. IGNORE camera/phone watermarks and photo timestamps (e.g., "REDMI Note 15 Pro 5G", "Shot on ...", "2026.09.16 13:17"). Do NOT put them in sellerName, customerName, items, or invoiceDate.
5. Local handwritten bill patterns (VERY COMMON):
   - Customer name written alone at the top (e.g. "Suresh" or "सुरेश").
   - Lines formatted as "<qty> <unit> <item> <price>rs" (e.g. "5 kg Sugar 500rs", "10 kg flour 1000rs", "1 pics Haldi 50rs").
   - Normalize misspellings of units: "pics"/"pis"/"pcs"/"no" -> "pc", "kilo"/"kgs" -> "kg", "gms"/"g" -> "gm", "ltr"/"litre" -> "L", "pkt"/"packet" -> "pkt", "bori" -> "bag".
   - If the price is written right before/after "rs", "₹", or "/-" (e.g. "500rs", "1000rs"), parse the number as that line's total (e.g. 500, 1000) and compute unitPrice = total / quantity when quantity > 0.
   - If no total line is written on the slip, set totalAmount to the sum of the line item totals.
   - Leave unitPrice and total as null if NO price is written for that item (NEVER output 0 when missing).
6. Hindi/Hinglish status words (put in notes or paymentMethod, never invent amountPaid):
   - उधार/बाकी/लेना = due/credit; जमा/नगद/नकद/पेड/मिला = paid/cash; यूपीआई/GPay/PhonePe/Paytm = upi.
   - If neither paid nor due is written, leave paymentMethod and amountPaid as null.
7. Leave invoiceNumber, gstin, taxes, discounts, and invoiceDate as null unless explicitly written. Convert explicit dates to YYYY-MM-DD.
8. For transactionTypeSuggestion: return "sale" for customer slips or when "${storeName}" is the seller/issuer, "purchase" when buying inventory from a vendor/wholesaler, or "expense" for utility/rent receipts.`;

    const inputBlocks: any[] = [];
    for (const pUrl of previewPages.slice(0, 3)) {
      const match = pUrl.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
      if (match && match[1] !== 'image/svg+xml') {
        inputBlocks.push({
          type: 'image',
          mime_type: match[1],
          data: match[2],
        });
      }
    }
    inputBlocks.push({
      type: 'text',
      text: rawText
        ? `Store context: "${storeName}".\n\nExtracted Document Text (${pageCount} page(s), format=${documentFormat}):\n${rawText}`
        : `Store context: "${storeName}". Read the handwritten bill/slip directly from the attached image(s) (${pageCount} page(s)).`,
    });

    const attempts: Array<{ model: string; thinkingLevel: 'minimal' | 'low' }> = [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
      { model: 'gemini-helium', thinkingLevel: 'low' },
    ];

    for (const attempt of attempts) {
      try {
        const interaction = await ai.interactions.create({
          model: attempt.model,
          system_instruction: systemInstruction,
          input: inputBlocks,
          store: false,
          generation_config: { thinking_level: attempt.thinkingLevel },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: INVOICE_EXTRACTION_SCHEMA as any,
          },
        });

        const outText = interaction.output_text?.trim();
        if (outText) {
          const parsed = JSON.parse(outText);
          structured = normalizeExtractedData(parsed);
          extractionSource = attempt.model;
          if (!rawText) {
            rawText = formatReadableExtractionText(structured);
            if (pageTexts[0]) {
              pageTexts[0].text = rawText;
            }
          }
          break;
        }
      } catch (geminiErr: any) {
        lastAiError = String(geminiErr?.message || geminiErr || 'AI request failed');
        console.warn(`Gemini extraction (${attempt.model}) failed:`, lastAiError);
      }
    }
  }

  // Only run offline Tesseract fallback if AI failed on an image upload where we skipped OCR
  if (!structured && isImageUpload && preparedOcrBuffers.length > 0) {
    for (let i = 0; i < preparedOcrBuffers.length; i++) {
      try {
        const { ocrBuffer } = await preprocessImageForOcr(preparedOcrBuffers[i]);
        const ocrText = await runTesseractOcr(ocrBuffer);
        if (pageTexts[i]) pageTexts[i].text = ocrText;
      } catch {
        // non-fatal fallback OCR error
      }
    }
    rawText = pageTexts
      .filter((p) => p.text.trim().length > 0)
      .map((p) => `--- Page ${p.pageNumber} (${p.method}) ---\n${p.text}`)
      .join('\n\n')
      .trim();
  }

  if (!structured) {
    structured = parseStructuredFromRealText(rawText, storeName);
  }

  const { recommendedWorkflow, documentQuality } = classifyDocumentWorkflow(
    documentFormat,
    rawText,
    structured
  );
  const aiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const warnings = buildValidationWarnings(structured, rawText, recommendedWorkflow, documentQuality);
  if (!aiConfigured && documentFormat === 'image' && (structured.items.length === 0 || structured.confidence < 0.4)) {
    warnings.unshift({
      code: 'AI_KEY_MISSING',
      severity: 'warning',
      message:
        'Handwriting reading requires GEMINI_API_KEY in Settings > Secrets. Offline OCR cannot reliably read handwritten slips over lined paper — enter items and price below while viewing the photo.',
    });
  } else if (aiConfigured && lastAiError && extractionSource === 'ocr-structured-parser') {
    warnings.unshift({
      code: 'AI_EXTRACTION_FAILED',
      severity: 'error',
      message: `Handwriting AI hit an error (${lastAiError.slice(0, 160)}). You can retry scanning or enter items manually while viewing the photo.`,
    });
  }
  const duplicateWarning = checkDuplicateInvoice(
    storeId,
    sha256,
    structured.invoiceNumber,
    structured.totalAmount
  );
  const matchedParty = matchExistingParty(storeId, structured);

  // Build real SQLite last-price hints for extracted items missing a price
  const suggestedPrices: Record<string, SuggestedItemPrice> = {};
  for (const it of structured.items) {
    if (it.name && (it.total === null || it.unitPrice === null)) {
      const hint = lookupLastItemPrice(storeId, it.name, preselectedPartyId || matchedParty?.id);
      if (hint) {
        suggestedPrices[it.name.trim().toLowerCase()] = hint;
      }
    }
  }

  // Store document record in SQLite
  db.prepare(
    `INSERT INTO documents (
      id, store_id, original_filename, mime_type, file_size, storage_path, sha256_hash,
      document_format, page_count, extraction_status, extraction_source, raw_text,
      page_texts_json, extracted_json, warnings_json, confidence, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'extracted', ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    documentId,
    storeId,
    primaryFile.originalname,
    magic.mimeType,
    primaryFile.buffer.length,
    storagePath,
    sha256,
    documentFormat,
    pageCount,
    extractionSource,
    rawText,
    JSON.stringify(pageTexts.map(({ pageNumber, method, text }) => ({ pageNumber, method, text }))),
    JSON.stringify(structured),
    JSON.stringify(warnings),
    structured.confidence,
    userId,
    new Date().toISOString()
  );

  return {
    documentId,
    originalFilename: primaryFile.originalname,
    mimeType: magic.mimeType,
    documentFormat,
    recommendedWorkflow,
    documentQuality,
    pageCount,
    extractionSource,
    aiConfigured,
    rawText,
    pageTexts,
    previewPages,
    extracted: structured,
    warnings,
    duplicateWarning,
    matchedParty,
    suggestedPrices,
  };
}

export async function parseVoiceTransaction(params: {
  storeId: string;
  transcript: string;
}) {
  const { storeId, transcript } = params;
  const cleanText = transcript.trim();
  const knownParties = db
    .prepare('SELECT id, name, phone FROM parties WHERE store_id = ? AND is_archived = 0')
    .all(storeId) as Array<{ id: string; name: string; phone: string }>;
  const knownProducts = db
    .prepare('SELECT name, default_price_paise FROM products WHERE store_id = ?')
    .all(storeId) as Array<{ name: string; default_price_paise: number | null }>;

  const ai = getAiClient();
  if (ai) {
    try {
      const voiceSchema = {
        type: 'object',
        properties: {
          customerName: { type: ['string', 'null'] },
          type: {
            type: 'string',
            enum: ['sale', 'purchase', 'payment_received', 'payment_made', 'credit', 'debit', 'expense', 'income', 'return'],
          },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                quantity: { type: 'number' },
                unitPrice: { type: 'number' },
                total: { type: 'number' },
              },
              required: ['name', 'quantity', 'unitPrice', 'total'],
            },
          },
          totalAmount: { type: 'number' },
          paidAmount: { type: 'number' },
          udhaarAmount: { type: 'number' },
          confidence: { type: 'number' },
        },
        required: ['customerName', 'type', 'items', 'totalAmount', 'paidAmount', 'udhaarAmount', 'confidence'],
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        system_instruction: `You parse English, Hindi, or Hinglish retail/kirana voice instructions into a proposed business ledger transaction. Never invent customer names or items not present in the transcript.`,
        input: `Voice transcript: "${cleanText}"\nKnown parties: ${knownParties.map((p) => p.name).join(', ')}\nKnown products: ${knownProducts.map((p) => p.name).join(', ')}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: voiceSchema as any,
        },
      });

      const outText = interaction.output_text?.trim();
      if (outText) {
        const parsed = JSON.parse(outText);
        return {
          source: 'gemini-4-hydrogen',
          data: {
            ...parsed,
            rawTranscript: cleanText,
          },
        };
      }
    } catch (err: any) {
      console.warn('Gemini voice parse error, using deterministic parser:', err?.message);
    }
  }

  // Deterministic English & Hinglish parser over actual transcript
  const lower = cleanText.toLowerCase();
  let type = 'sale';
  if (lower.includes('paid to') || lower.includes('payment made') || lower.includes('diye')) {
    type = 'payment_made';
  } else if (lower.includes('paid') || lower.includes('payment') || lower.includes('jama') || lower.includes('diya') || lower.includes('received')) {
    type = 'payment_received';
  } else if (lower.includes('expense') || lower.includes('kharcha') || lower.includes('rent') || lower.includes('electricity')) {
    type = 'expense';
  } else if (lower.includes('purchase') || lower.includes('kharida') || lower.includes('bought')) {
    type = 'purchase';
  } else if (lower.includes('credit note') || lower.includes('return') || lower.includes('wapas')) {
    type = 'credit';
  } else if (lower.includes('debit note')) {
    type = 'debit';
  }

  let totalAmount = 0;
  const explicitAmountMatch =
    lower.match(/(?:for|worth|total|amount|₹|rs\.?|inr)\s*(\d+(?:,\d+)*(?:\.\d+)?)/i) ||
    lower.match(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:₹|rs\.?|rupees|inr|rupya|rupaye)/i);

  if (explicitAmountMatch) {
    totalAmount = parseFloat((explicitAmountMatch[1] || explicitAmountMatch[2] || '0').replace(/,/g, ''));
  } else {
    const allNumbers = [...lower.matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((m) => parseFloat(m[1]));
    if (allNumbers.length > 0) {
      totalAmount = allNumbers[allNumbers.length - 1];
    }
  }

  let detectedCustomer = '';
  for (const c of knownParties) {
    if (lower.includes(c.name.toLowerCase())) {
      detectedCustomer = c.name;
      break;
    }
  }
  if (!detectedCustomer) {
    const nameMatch = cleanText.match(/(?:to|from|for|by|se|ne|ko)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)/);
    if (nameMatch && !['sale', 'cash', 'upi', 'bill', 'rupees', 'rs'].includes(nameMatch[1].toLowerCase())) {
      detectedCustomer = nameMatch[1].trim();
    }
  }

  let detectedProduct = '';
  let qty = 1;
  const qtyMatch = lower.match(/(\d+)\s*(?:packets?|kg|litres?|pcs?|units?|box)?\s+([a-zA-Z\s]+)/i);
  if (qtyMatch && parseInt(qtyMatch[1], 10) > 0) {
    qty = parseInt(qtyMatch[1], 10);
  }

  const sortedProducts = [...knownProducts].sort((a, b) => b.name.length - a.name.length);
  for (const p of sortedProducts) {
    const pNameLower = p.name.toLowerCase();
    const baseName = pNameLower.replace(/\s*\(.*?\)/, '').trim();
    if (lower.includes(baseName) || lower.includes(pNameLower)) {
      detectedProduct = p.name;
      break;
    }
  }

  if (!detectedProduct && type !== 'payment_received' && type !== 'payment_made') {
    detectedProduct = qtyMatch ? qtyMatch[2].split(/\s+(?:to|for|from)\s+/i)[0].trim() || 'Item' : 'General Item';
  }

  const unitPrice = qty > 0 && totalAmount > 0 ? Math.round((totalAmount / qty) * 100) / 100 : 0;
  const isUdhaar = lower.includes('udhaar') || lower.includes('credit') || lower.includes('baaki');

  return {
    source: 'transcript-parser',
    data: {
      customerName: detectedCustomer || null,
      type,
      items:
        type === 'payment_received' || type === 'payment_made'
          ? []
          : [
              {
                name: detectedProduct,
                quantity: qty,
                unitPrice,
                total: totalAmount,
              },
            ],
      totalAmount,
      paidAmount: isUdhaar ? 0 : totalAmount,
      udhaarAmount: isUdhaar ? totalAmount : 0,
      confidence: 0.9,
      rawTranscript: cleanText,
    },
  };
}
