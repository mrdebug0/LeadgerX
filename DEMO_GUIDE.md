# LeadgerX — Portfolio Video & Live Demo Guide

This guide walks through a complete end-to-end showcase of **LeadgerX** using real SQLite persistence, real multi-format document extraction (PDF text layer + OCR + Gemini structured extraction), unified customer receivables/payables, and binary PDF exports.

---

## 1. Quick Demo Credentials

- **Demo Owner Email**: `owner@leadgerx.com`
- **Demo Owner Password**: `password123`
- **Demo Staff Email** (RBAC restricted): `staff@leadgerx.com`
- **Demo Staff Password**: `password123`
- **One-Click Option**: Click **Explore Instant Demo** on the landing page or **Launch Interactive Demo Store** on the Sign In page.

> Note: A clear **Demo Workspace** banner appears across the top whenever exploring the sample store (`Sharma General & Kirana Store`). Click **Exit Demo & Create Account** at any time to register a fresh, empty private store database.

---

## 2. Included Showcase Sample Documents (`/samples/`)

Three real documents are generated automatically on startup in `/samples/` (and also accessible inside the Scan/Upload modal):

1. `/samples/sample_digital_invoice.pdf` — Multi-line GST tax invoice (`INV-2026-4471` from Gupta Wholesale Traders) with native text layer, CGST/SGST breakdown, and partial payment.
2. `/samples/sample_scanned_invoice.pdf` — Raster-only scanned PDF (zero embedded text layer) processed via `pdfjs-dist` -> `@napi-rs/canvas` -> `sharp` preprocessing -> `tesseract.js` OCR (`SCN-2026-3091`).
3. `/samples/sample_receipt_photo.png` — Raster receipt image (`REC-2026-8812`) for image OCR verification.

---

## 3. Recommended 5-Minute Walkthrough Script

### Scene 1: Landing Page & Isolated Fresh Store
1. Open the LeadgerX homepage (`/`), scroll through the feature workspace tabs and FAQ.
2. Click **Get Started Free**, create a fresh store, and show that a brand-new account starts at **₹0**, **0 bills recorded**, and **0 customers with dues** (zero fake metrics).
3. Refresh the browser to verify persistent SQLite session storage, then sign out and click **Explore Instant Demo**.

### Scene 2: Executive Dashboard & Unified Financial KPIs
1. Highlight the 5 KPI cards: **Total Sales**, **Purchases**, **Receivables**, **Payables**, and **Parties**.
2. Switch timeframes (`Today`, `7 Days`, `30 Days`, `All Time`) and inspect the **6-Month Financial Activity** chart and **Outstanding Balances** list.
3. Click **Dashboard PDF** to download a live generated `pdfkit` business summary report.

### Scene 3: Simple-First & Advanced Document Extraction (Core Showcase)
1. Click **Scan Bill** or **Upload Bill** on the Dashboard.
2. Upload `/samples/sample_receipt_photo.png` (or click **Sample Receipt PNG**, or upload any photographed/handwritten receipt) to see **Simple Scan Entry** open by default:
   - Edit item names/prices, add or remove items, or enter an overall total directly without being blocked by GSTIN or invoice metadata.
   - Explicitly pick **Due (Credit)** or **Paid (Settled)** — payment status is never guessed automatically.
3. Open **Sample Digital PDF** (`/samples/sample_digital_invoice.pdf`) to showcase **Advanced Invoice** mode opening automatically with full GSTIN, CGST/SGST, unit prices, and seamless switching to **Simple Scan Entry** anytime:
   - Inspect the rendered document preview on the left (zoom in/out, switch pages, or toggle **Extracted Text** to view raw page-tagged OCR/PDF text).
   - Edit an extracted field or create a new party inline via **Create New Customer / Party**.
   - Click **Confirm & Save Transaction** — proving zero ledger mutations occur prior to explicit confirmation.
4. Re-open **Upload Bill** and click **Sample Scanned PDF** to demonstrate real raster PDF OCR (`tesseract.js` + `sharp` preprocessing) and duplicate-invoice warning detection if the same invoice is uploaded twice.

### Scene 4: Voice Entry & Manual Billing
1. Click **Speak**, run `"Sold 3 Tata Salt to Rahul for 90 rupees"`, review the captured transcript, click **Structure with AI**, edit if needed, and click **Save Record**.
2. Click **Add Entry**, type `Amul Milk (1L)` (auto-prefills `₹68`), add a custom item (price remains blank `""`, never `0`), test `Partial Paid`, and save.

### Scene 5: Customer Ledger, Chat Timeline & Overpayment Advance
1. Open **Customers**, search, filter (`Receivables`, `Payables`, `Settled`, `Archived`), and open a customer's conversational ledger.
2. Demonstrate **Edit Customer Details**, **Archive Customer** (safe archival preserving accounting history), and **Statement PDF** export with custom date range.
3. Record a payment larger than current dues to show negative balance handled accurately as **Advance Credit** (never masked with `Math.max`).

### Scene 6: Entries, Reports & RBAC Security
1. Open **Entries**, filter by type/customer/date/status, view a linked source document, edit or archive a transaction, and download an **Invoice PDF**.
2. Open **Reports**, switch date ranges, and click **Export CSV**, **Transaction Report PDF**, and **Dashboard Summary PDF**.
3. Open **Settings → Audit Logs** (available to `owner`/`admin`, blocked `403` for `staff`) to show full tamper-visible activity history.
