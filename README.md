# LeadgerX — AI-Powered Business Ledger & Document Processing

A full-stack business management platform for retail shops and small businesses. LeadgerX combines customer and supplier ledgers, transaction tracking, and AI-assisted bill/invoice extraction in one workflow.

<p>
  <a href="https://mrdebug0.github.io/LeadgerX/">Project Site</a> ·
  <a href="https://github.com/mrdebug0/LeadgerX">Source Code</a> ·
  <a href="https://www.linkedin.com/in/prashant-menaria-43a7b4320/">LinkedIn</a> ·
  <a href="https://github.com/mrdebug0">GitHub Profile</a>
</p>

> **Project status:** Under active development. See the implementation details and setup instructions below.

---

LeadgerX is a full-stack business accounting, customer receivable/payable (Udhaar) ledger, and AI-powered document extraction platform designed for kirana stores, retail counters, and wholesalers.

---

## Key Capabilities

- **SQLite Ledger Database (`server/db.ts`)**:
  - Uses Node.js built-in `node:sqlite` (`DatabaseSync`) with foreign keys, composite indexes, and atomic `BEGIN IMMEDIATE` / `COMMIT` transactions.
  - All monetary values are stored in integer minor units (`*_paise`, 1 INR = 100 paise) and quantities in `*_milli` to prevent floating-point rounding errors.
  - Unified `parties` ledger tracking both customer receivables (`net_balance_paise > 0`) and supplier payables / advance credits (`net_balance_paise < 0`).
  - Idempotency key support on `POST /api/transactions` prevents duplicate ledger entries on retries.

- **Multi-Format Document Extraction Engine (`server/extraction.ts`)**:
  - Accepts **digital PDFs**, **scanned PDFs**, **JPG/JPEG**, **PNG**, and **WEBP** uploads (single or multi-page/multi-file, magic-byte validated up to 15 MB).
  - Extracts native text per page via `pdfjs-dist`, renders PDF pages via `@napi-rs/canvas`, preprocesses scanned/photo bills with `sharp` (EXIF auto-rotate, grayscale, normalize, sharpen), and runs OCR via `tesseract.js`.
  - Uses server-side `@google/genai` Interactions API (`gemini-4-hydrogen`) with strict JSON Schema validation and a deterministic real-text fallback parser when `GEMINI_API_KEY` is omitted.
  - Never invents missing fields (`null` when unidentifiable) and runs validation & duplicate-invoice checks.

- **Full-Screen Side-by-Side Document Review (`src/components/entries/DocumentReviewWorkspace.tsx`)**:
  - Left pane: multi-page original document preview with zoom controls + raw extracted OCR/PDF text toggle.
  - Right pane: editable party association (including inline **Create New Customer / Party**), invoice metadata, line-item editor, GST (CGST/SGST/IGST) breakdown, validation & duplicate warnings, and **Confirm & Save** / **Retry Extraction**.
  - No financial transactions are posted until explicit user confirmation.

- **Complete Customer & Transaction Management**:
  - Searchable, sortable, paginated customer & supplier directory with duplicate phone/GSTIN warnings, safe archiving/restoration, and `409 Conflict` delete protection when transactions exist.
  - Supports `sale`, `purchase`, `payment_received`, `payment_made`, `credit`, `debit`, `expense`, `income`, and `return`, plus full transaction editing, archiving, and balance recalculation.

- **Real Binary PDF & CSV Exports (`server/pdfGenerator.ts`)**:
  - Server-generated `pdfkit` PDFs for **Transaction Invoices**, **Customer Statements** (with date filters), **Transaction Reports**, and **Dashboard Financial Summaries**, alongside RFC-4180 CSV exports.

- **Multi-Tenant Security & RBAC**:
  - `scrypt` password hashing with random per-user salts and bearer session tokens stored in SQLite.
  - Strict store isolation (`store_id` scoping on all queries) and role-based access (`owner`, `admin`, `staff` with `403` protection on `/api/audit-logs`).

---

## Setup & Startup

### 1. Environment Variables
Copy `.env.example` to `.env`:
```bash
GEMINI_API_KEY=        # Optional: enables Gemini AI multimodal extraction & voice parsing
PORT=3000
NODE_ENV=development
```

### 2. Install Dependencies
```bash
npm install
```

### 3. Run Development Server (Express + Vite on Port 3000)
```bash
npm run dev
```

### 4. Production Build & Start
```bash
npm run build
npm start
```

### 5. Run Verification Checks
```bash
npm run lint
npx playwright test
```


---

## Author

**Prashant Menaria** · B.Tech Computer Science & Engineering (2027)

- GitHub: https://github.com/mrdebug0
- LinkedIn: https://www.linkedin.com/in/prashant-menaria-43a7b4320/
