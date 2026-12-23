<div align="center">

# LeadgerX
### AI-Powered Business Ledger & Document Processing

**Turn bills into structured records. Track customers, transactions, and outstanding payments in one place.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Open-0F9D58?style=for-the-badge)](https://mrdebug0.github.io/LeadgerX/)
[![Source Code](https://img.shields.io/badge/Source-GitHub-181717?style=for-the-badge&logo=github)](https://github.com/mrdebug0/LeadgerX)

</div>

---

## Overview

LeadgerX is a business management and digital-ledger application designed for small retailers, shop owners, and wholesalers. It brings customer and supplier records, inventory, transactions, payment tracking, and AI-assisted bill extraction into a unified workflow.

The document workflow supports digital PDFs, scanned PDFs, and common image formats. Extracted details are presented for review before they are saved, keeping the user in control of financial records.

## Contents

- [Core Features](#-core-features)
- [Document Processing Workflow](#-document-processing-workflow)
- [Technology Stack](#-technology-stack)
- [Architecture Highlights](#-architecture-highlights)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Verification](#-verification)
- [Project Links](#-project-links)

## ✨ Core Features

| Area | Capabilities |
|---|---|
| **AI bill extraction** | Extract invoice details and line items from digital PDFs, scanned PDFs, JPG, PNG, and WEBP files. |
| **Review before saving** | Inspect source documents, edit extracted values, review warnings, and explicitly confirm entries. |
| **Customer & supplier ledger** | Maintain party records, balances, transaction history, and customer/supplier accounts. |
| **Transactions** | Record sales, purchases, payments, credits, debits, expenses, income, and returns. |
| **Inventory** | Track products and quantities as part of business operations. |
| **Reports & exports** | Generate PDF invoices, customer statements, transaction reports, dashboard summaries, and CSV exports. |
| **Access control** | Store-level data isolation, authenticated sessions, and role-based permissions. |

## 🔄 Document Processing Workflow

```text
Upload bill / invoice
        |
        v
PDF text extraction or image preprocessing + OCR
        |
        v
AI-assisted field and line-item extraction
        |
        v
Validation + duplicate checks
        |
        v
User reviews and edits extracted information
        |
        v
Confirm & Save
        |
        v
Ledger, customer history, balances and reports
```

**Important:** extraction does not directly post a financial transaction. The user reviews and confirms the data first.

## 🧰 Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Tailwind CSS, Vite |
| Backend | Node.js, Express |
| Database | SQLite using Node.js `node:sqlite` |
| Document processing | `pdfjs-dist`, `@napi-rs/canvas`, `sharp`, `tesseract.js` |
| AI integration | Google GenAI / Gemini |
| Exports | PDFKit, CSV |
| Testing & quality | ESLint, Playwright |

## 🏗️ Architecture Highlights

- **Reliable money representation:** monetary amounts are stored in integer paise to avoid floating-point rounding errors.
- **Transaction safety:** database transactions and idempotency support help prevent duplicate ledger writes.
- **Document validation:** extracted values are validated and missing values are not silently invented.
- **Review-first workflow:** financial entries are created only after explicit confirmation.
- **Store isolation:** database queries are scoped by store, with role-based access controls.

## 🚀 Getting Started

### Prerequisites

- Node.js and npm
- Git
- A Gemini API key for AI-assisted extraction (optional if using the deterministic fallback)

### 1. Clone the repository

```bash
git clone https://github.com/mrdebug0/LeadgerX.git
cd LeadgerX
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root:

```env
GEMINI_API_KEY=your_gemini_api_key
PORT=3000
NODE_ENV=development
```

### 4. Run the development server

```bash
npm run dev
```

### 5. Build and run production

```bash
npm run build
npm start
```

## 🧪 Verification

```bash
npm run lint
npx playwright test
```

## 🔗 Project Links

- **Live application:** https://mrdebug0.github.io/LeadgerX/
- **Source code:** https://github.com/mrdebug0/LeadgerX
- **Developer portfolio:** https://mrdebug0.github.io/Portfolio/

## Author

**Prashant Menaria** · B.Tech Computer Science Engineering · Expected 2027

[GitHub](https://github.com/mrdebug0) · [LinkedIn](https://www.linkedin.com/in/prashant-menaria-43a7b4320/) · [Portfolio](https://mrdebug0.github.io/Portfolio/)
