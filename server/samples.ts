import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { createCanvas } from '@napi-rs/canvas';
import { SAMPLES_DIR } from './db.ts';

function buildDigitalInvoicePdfBuffer(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(18).fillColor('#0F172A').text('GUPTA WHOLESALE TRADERS', 45, 45);
    doc.font('Helvetica').fontSize(9.5).fillColor('#475569');
    doc.text('Plot 21, Main Grain Mandi, Delhi 110006', 45, 68);
    doc.text('GSTIN: 07AAAPG1004P1Z5  |  Phone: +91 97654 32109', 45, 82);

    doc.font('Helvetica-Bold').fontSize(14).fillColor('#2563EB').text('TAX INVOICE', 400, 45, { align: 'right', width: 150 });
    doc.font('Helvetica').fontSize(9.5).fillColor('#0F172A');
    doc.text('Invoice No: INV-2026-4471', 380, 68, { align: 'right', width: 170 });
    doc.text('Invoice Date: 2026-12-10', 380, 82, { align: 'right', width: 170 });
    doc.text('Due Date: 2026-12-25', 380, 96, { align: 'right', width: 170 });

    doc.moveTo(45, 118).lineTo(550, 118).strokeColor('#CBD5E1').stroke();

    doc.font('Helvetica-Bold').fontSize(9).fillColor('#64748B').text('BILL TO:', 45, 130);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#0F172A').text('Sharma General & Kirana Store', 45, 144);
    doc.font('Helvetica').fontSize(9).fillColor('#475569').text('Shop 14, Main Market, Sector 12, Gurugram', 45, 158);
    doc.text('Customer Phone: +91 98765 43210', 45, 171);

    let y = 200;
    doc.rect(45, y, 505, 22).fill('#F1F5F9');
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9);
    doc.text('Description', 52, y + 6);
    doc.text('Qty', 310, y + 6, { width: 45, align: 'right' });
    doc.text('Rate', 370, y + 6, { width: 70, align: 'right' });
    doc.text('Total', 460, y + 6, { width: 82, align: 'right' });
    y += 28;

    const rows = [
      ['Basmati Rice Special (5kg)', '2', '480.00', '960.00'],
      ['Toor Dal Premium (1kg)', '3', '160.00', '480.00'],
      ['Fortune Sunlite Oil (1L)', '4', '145.00', '580.00'],
      ['Tata Salt (1kg)', '5', '30.00', '150.00'],
    ];

    doc.font('Helvetica').fontSize(9.5).fillColor('#0F172A');
    for (const r of rows) {
      doc.text(r[0], 52, y);
      doc.text(r[1], 310, y, { width: 45, align: 'right' });
      doc.text(r[2], 370, y, { width: 70, align: 'right' });
      doc.text(r[3], 460, y, { width: 82, align: 'right' });
      y += 22;
    }

    y += 12;
    doc.moveTo(330, y).lineTo(550, y).strokeColor('#CBD5E1').stroke();
    y += 10;
    doc.text('Subtotal:', 340, y, { width: 110, align: 'right' });
    doc.text('2170.00', 460, y, { width: 82, align: 'right' });
    y += 16;
    doc.text('CGST (2.5%):', 340, y, { width: 110, align: 'right' });
    doc.text('54.25', 460, y, { width: 82, align: 'right' });
    y += 16;
    doc.text('SGST (2.5%):', 340, y, { width: 110, align: 'right' });
    doc.text('54.25', 460, y, { width: 82, align: 'right' });
    y += 20;
    doc.font('Helvetica-Bold').fontSize(11);
    doc.text('Grand Total:', 340, y, { width: 110, align: 'right' });
    doc.text('INR 2278.50', 460, y, { width: 82, align: 'right' });
    y += 18;
    doc.font('Helvetica').fontSize(9).fillColor('#475569');
    doc.text('Payment Mode: Bank Transfer  |  Amount Paid: 1000.00  |  Balance Due: 1278.50', 45, y + 16);

    doc.end();
  });
}

function renderRasterReceiptPngBuffer(opts: { title: string; invoiceNo: string; date: string; customer: string }): Buffer {
  const canvas = createCanvas(900, 1180);
  const ctx = canvas.getContext('2d');

  // Off-white paper background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, 900, 1180);

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(36, 36, 828, 1108);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, 828, 1108);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(opts.title, 70, 105);

  ctx.fillStyle = '#334155';
  ctx.font = '22px sans-serif';
  ctx.fillText('GSTIN: 06AAACP9182F1Z2', 70, 145);
  ctx.fillText(`Invoice No: ${opts.invoiceNo}`, 70, 185);
  ctx.fillText(`Invoice Date: ${opts.date}`, 520, 185);
  ctx.fillText(`Customer: ${opts.customer}`, 70, 225);

  ctx.strokeStyle = '#94A3B8';
  ctx.beginPath();
  ctx.moveTo(70, 255);
  ctx.lineTo(830, 255);
  ctx.stroke();

  ctx.font = 'bold 24px sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.fillText('ITEM', 70, 295);
  ctx.fillText('QTY', 480, 295);
  ctx.fillText('RATE', 590, 295);
  ctx.fillText('TOTAL', 720, 295);

  const lines = [
    ['Aashirvaad Atta 5kg', '2', '310.00', '620.00'],
    ['Amul Milk 1L', '5', '68.00', '340.00'],
    ['Taj Mahal Tea 500g', '1', '320.00', '320.00'],
  ];

  ctx.font = '24px monospace';
  let y = 355;
  for (const [name, qty, rate, total] of lines) {
    ctx.fillText(name, 70, y);
    ctx.fillText(qty, 490, y);
    ctx.fillText(rate, 590, y);
    ctx.fillText(total, 720, y);
    y += 58;
  }

  ctx.beginPath();
  ctx.moveTo(70, 560);
  ctx.lineTo(830, 560);
  ctx.stroke();

  ctx.font = '24px sans-serif';
  ctx.fillText('Subtotal:', 470, 615);
  ctx.fillText('1280.00', 720, 615);

  ctx.fillText('CGST:', 470, 658);
  ctx.fillText('32.00', 720, 658);

  ctx.fillText('SGST:', 470, 701);
  ctx.fillText('32.00', 720, 701);

  ctx.font = 'bold 30px sans-serif';
  ctx.fillStyle = '#1D4ED8';
  ctx.fillText('Grand Total:', 440, 765);
  ctx.fillText('1344.00', 710, 765);

  ctx.fillStyle = '#334155';
  ctx.font = '22px sans-serif';
  ctx.fillText('Payment Mode: UPI', 70, 845);
  ctx.fillText('Amount Paid: 1344.00', 70, 885);

  return canvas.toBuffer('image/png');
}

function wrapImageAsScannedPdfBuffer(pngBuffer: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Embed ONLY the raster image (zero text layer -> true scanned PDF)
    doc.image(pngBuffer, 15, 15, { fit: [565, 810] });
    doc.end();
  });
}

export async function ensureShowcaseSampleFiles(): Promise<void> {
  if (!fs.existsSync(SAMPLES_DIR)) {
    fs.mkdirSync(SAMPLES_DIR, { recursive: true });
  }

  const digitalPath = path.join(SAMPLES_DIR, 'sample_digital_invoice.pdf');
  const scannedPath = path.join(SAMPLES_DIR, 'sample_scanned_invoice.pdf');
  const imagePath = path.join(SAMPLES_DIR, 'sample_receipt_photo.png');

  if (!fs.existsSync(digitalPath)) {
    const buf = await buildDigitalInvoicePdfBuffer();
    fs.writeFileSync(digitalPath, buf);
  }

  if (!fs.existsSync(imagePath)) {
    const pngBuf = renderRasterReceiptPngBuffer({
      title: 'SHARMA KIRANA RECEIPT',
      invoiceNo: 'REC-2026-8812',
      date: '2026-12-12',
      customer: 'Rahul Sharma',
    });
    fs.writeFileSync(imagePath, pngBuf);
  }

  if (!fs.existsSync(scannedPath)) {
    const scanPng = renderRasterReceiptPngBuffer({
      title: 'NEHA GENERAL WHOLESALE',
      invoiceNo: 'SCN-2026-3091',
      date: '2026-12-11',
      customer: 'Sharma General & Kirana Store',
    });
    const scannedPdf = await wrapImageAsScannedPdfBuffer(scanPng);
    fs.writeFileSync(scannedPath, scannedPdf);
  }

  const handwrittenPath = path.join(SAMPLES_DIR, 'sample_handwritten_slip.jpg');
  const attachedHandwrittenSrc = path.resolve(
    process.cwd(),
    'public/assets/aistudio/WhatsApp_Image_2026-09-16_at_1.17.32_PM_1bdb9358.jpeg'
  );
  if (!fs.existsSync(handwrittenPath) && fs.existsSync(attachedHandwrittenSrc)) {
    fs.copyFileSync(attachedHandwrittenSrc, handwrittenPath);
  }
}
