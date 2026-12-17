# LeadgerX

<p align="center">
  <strong>AI-assisted business management for retail and kirana stores</strong><br/>
  Smart billing · Customer udhaar tracking · Inventory · Voice entry · Bill scanning
</p>

<p align="center">
  <a href="https://github.com/mrdebug0/LeadgerX-2.0"><img src="https://img.shields.io/badge/Project-LeadgerX-2563EB?style=for-the-badge" alt="LeadgerX"/></a>
  <img src="https://img.shields.io/badge/Frontend-React_19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19"/>
  <img src="https://img.shields.io/badge/Backend-Express-000000?style=for-the-badge&logo=express" alt="Express"/>
  <img src="https://img.shields.io/badge/Language-TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript"/>
  <img src="https://img.shields.io/badge/AI-Google_Gemini-8E75B2?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini"/>
</p>

LeadgerX is a full-stack retail business management application built to help small stores manage day-to-day operations from one workspace. It combines customer ledgers, sales and purchase records, inventory, financial summaries, and AI-assisted data entry.

> **Project status:** Active development. The repository includes a runnable demo workspace and Playwright end-to-end tests. Review the limitations and security notes before using it with real business data.

## Highlights

- **Business dashboard** — overview of store activity, customers, transactions, and quick actions.
- **Customer & udhaar ledger** — create and manage customer profiles, review transaction timelines, track outstanding balances, and record payments.
- **Transaction management** — record sales, payments, purchases, expenses, and returns with item-level details.
- **Product catalogue** — maintain products, categories, prices, and stock quantities; known product prices can prefill transaction forms.
- **AI bill scanning** — capture a bill with the camera or upload an image, extract supplier and line-item details, review/edit the draft, then save it as a transaction.
- **Voice transaction entry** — dictate a transaction in Hindi or English, convert the transcript into a structured draft, review it, and save.
- **Reports & CSV export** — view sales, purchases, expenses, collections, and outstanding udhaar over selectable time ranges; export recent transactions to CSV.
- **Store workspace & access roles** — registration/login, demo access, store-scoped records, and owner/admin/staff permissions.
- **Notifications & audit history** — review store notifications and access audit logs where permitted.

## Product workflow

~~~mermaid
flowchart TD
    A[Sign in or start demo] --> B[Business dashboard]
    B --> C[Choose an entry method]
    C --> D[Manual transaction]
    C --> E[Bill image capture or upload]
    C --> F[Voice input]
    D --> G[Review transaction]
    E --> H[Extract bill details]
    F --> I[Parse transcript]
    H --> J[Human review and correction]
    I --> J
    J --> G
    G --> K[Save to store ledger]
    K --> L[Customer balances and transaction history]
    K --> M[Dashboard and reports]
~~~

## Architecture

LeadgerX uses a React single-page frontend and an Express API server. The frontend communicates with authenticated REST endpoints through a shared API client. The server currently persists application data to a local JSON file.

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React 19, TypeScript, Vite | Dashboard, customer ledger, transaction forms, reports, and AI input flows |
| Styling & UI | Tailwind CSS 4, Lucide React, Motion | Responsive interface, icons, and UI animation |
| Backend | Node.js, Express, TypeScript (tsx) | REST API, authentication middleware, business rules, and data persistence |
| AI integration | Google GenAI SDK (Gemini) | Image-based bill extraction and natural-language transaction parsing |
| Persistence | JSON file (leadgerx_db.json) | Local/demo storage for stores, users, customers, products, transactions, notifications, and audit logs |
| Testing | Playwright | Browser-based end-to-end workflows |

### Request flow

1. A user signs in or starts the demo from the React interface.
2. The API client sends requests to the Express server with the session token.
3. The server applies authentication, store scoping, and role checks to protected routes.
4. Business records are read from or written to the JSON-backed data store.
5. For AI-assisted entry, the server calls Gemini when GEMINI_API_KEY is configured; fallback parsing is available for demonstration and resilience.
6. Users review extracted or parsed information before saving it as a transaction.

## Getting started

### Prerequisites

- Node.js 20 or later (recommended)
- npm
- A Google Gemini API key for live Gemini-powered extraction and parsing (optional; see AI behaviour below)

### 1. Clone the repository

~~~bash
git clone https://github.com/mrdebug0/LeadgerX-2.0.git
cd LeadgerX-2.0
~~~

### 2. Install dependencies

~~~bash
npm install
~~~

### 3. Configure environment variables

Create a .env file in the project root using .env.example:

~~~env
GEMINI_API_KEY=your_gemini_api_key
PORT=3000
NODE_ENV=development
~~~

The Gemini key is optional for starting the app. Without it, the AI endpoints use their built-in fallback behaviour rather than live Gemini inference.

### 4. Start the application

~~~bash
npm run dev
~~~

Open [http://localhost:3000](http://localhost:3000).

The dev script starts the Express server, which serves the Vite-powered application. On first run, the server initializes demo data if the local database file does not exist.

### Other scripts

| Command | Purpose |
|---|---|
| npm run build | Build the frontend for production |
| npm start | Start the Express server |
| npm run preview | Preview the Vite build |
| npm run lint | Run TypeScript type-checking |
| npm test | Run Playwright end-to-end tests |

Playwright is configured with desktop and mobile projects. Its current configuration specifies a local Chromium executable path; on another machine, you may need to install the Playwright browser and adjust playwright.config.ts.

## Try the demo

1. Start the app with npm run dev.
2. Open the local URL.
3. Select **Explore Instant Demo** on the landing page.
4. Explore the seeded store, customer balances, transaction history, and reports.
5. Try **Add Entry**, **Scan Bill**, and **Speak** to see the different transaction-entry workflows.

The bill-scanning modal includes a sample wholesale bill so the review-and-save flow can be demonstrated without preparing a physical receipt.

## AI behaviour and current limitations

- **Bill scanning currently accepts images.** The upload input is configured for image files and the API sends image data to Gemini Vision. Although some interface copy mentions invoice PDFs, direct PDF upload/parsing is not implemented in the current file-input flow.
- **Gemini is optional.** When GEMINI_API_KEY is absent or a Gemini request fails, the bill endpoint returns a predefined sample wholesale-bill result. This fallback demonstrates the review/save workflow; it is not OCR of the uploaded image.
- **Voice input depends on browser speech recognition support and microphone permission.** The recognized transcript is parsed by Gemini when configured; otherwise, a lightweight rule-based parser is used.
- **Human verification is part of the workflow.** Review extracted or parsed fields before saving business records.
- **Persistence is local JSON, not a production database.** The current server reads and writes leadgerx_db.json; concurrent writes, backups, and production scaling need a proper database strategy.
- **The included demo data is illustrative.** Do not treat seeded customer names, balances, or transactions as real business records.

## Security and production readiness

This repository is a development/demo implementation, not a production-ready financial system. In particular:

- User passwords are currently stored as plain text in the JSON data store.
- Session tokens are simple demo tokens rather than securely signed, expiring sessions.
- Replace the JSON store with a database, hash passwords, implement secure session/token handling, validate and rate-limit API requests, and configure HTTPS before any real deployment.
- Keep API keys in environment variables and never commit your .env file or real customer information.

## Repository structure

~~~text
LeadgerX-2.0/
├── src/
│   ├── api/                 # Frontend API client
│   ├── components/
│   │   ├── ai/              # AI assistant and business queries
│   │   ├── auth/            # Login and registration
│   │   ├── chat/            # Customer conversation view
│   │   ├── customers/       # Customer list and ledger timeline
│   │   ├── dashboard/       # Business dashboard
│   │   ├── entries/         # Manual, bill-scan, and voice entry
│   │   ├── layout/          # App navigation and layout
│   │   ├── reports/         # Financial summaries and CSV export
│   │   └── ...
│   ├── context/             # Authentication context
│   ├── types/               # Shared TypeScript types
│   ├── App.tsx
│   └── main.tsx
├── tests/                   # Playwright end-to-end tests
├── server.ts                # Express API and JSON persistence
├── leadgerx_db.json         # Local/demo data store
├── .env.example             # Environment variable template
├── package.json
└── vite.config.ts
~~~

## Built by

**Prashant Menaria** — B.Tech Computer Science & Engineering

- GitHub: [@mrdebug0](https://github.com/mrdebug0)
- LinkedIn: [Prashant Menaria](https://www.linkedin.com/in/prashant-menaria-43a7b4320/)

---

<p align="center">
  <sub>LeadgerX — bringing everyday retail operations into one smarter workspace.</sub>
</p>
