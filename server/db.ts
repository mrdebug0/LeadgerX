import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(__dirname, '..', 'leadgerx.sqlite');

export const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(__dirname, '..', 'uploads');

export const SAMPLES_DIR = path.join(__dirname, '..', 'samples');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}
if (!fs.existsSync(SAMPLES_DIR)) {
  fs.mkdirSync(SAMPLES_DIR, { recursive: true });
}

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
`);

// Minor-unit helpers (1 INR = 100 paise)
export function toPaise(amount: number | string | null | undefined): number {
  if (amount === null || amount === undefined || amount === '') return 0;
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromPaise(paise: number | null | undefined): number {
  if (!paise) return 0;
  return Math.round(Number(paise)) / 100;
}

export function toMilli(qty: number | string | null | undefined): number {
  if (qty === null || qty === undefined || qty === '') return 1000;
  const n = Number(qty);
  if (!Number.isFinite(n)) return 1000;
  return Math.round(n * 1000);
}

export function fromMilli(milli: number | null | undefined): number {
  if (!milli) return 0;
  return Math.round(Number(milli)) / 1000;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

let txDepth = 0;

export function runInTransaction<T>(fn: () => T): T {
  const isRoot = txDepth === 0;
  if (isRoot) {
    db.exec('BEGIN IMMEDIATE');
  }
  txDepth++;
  try {
    const result = fn();
    txDepth--;
    if (isRoot) {
      db.exec('COMMIT');
    }
    return result;
  } catch (err) {
    txDepth--;
    if (isRoot) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
    }
    throw err;
  }
}

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS stores (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tagline TEXT,
      owner_id TEXT NOT NULL,
      business_type TEXT NOT NULL DEFAULT 'kirana',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      gstin TEXT DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'INR',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      phone TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parties (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      gstin TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      is_archived INTEGER NOT NULL DEFAULT 0,
      total_sales_paise INTEGER NOT NULL DEFAULT 0,
      total_purchases_paise INTEGER NOT NULL DEFAULT 0,
      net_balance_paise INTEGER NOT NULL DEFAULT 0,
      receivable_paise INTEGER NOT NULL DEFAULT 0,
      payable_paise INTEGER NOT NULL DEFAULT 0,
      total_transactions_count INTEGER NOT NULL DEFAULT 0,
      last_transaction_at TEXT,
      last_transaction_type TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      original_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      storage_path TEXT NOT NULL,
      sha256_hash TEXT NOT NULL,
      document_format TEXT NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      extraction_status TEXT NOT NULL DEFAULT 'pending',
      extraction_source TEXT DEFAULT '',
      raw_text TEXT DEFAULT '',
      page_texts_json TEXT DEFAULT '[]',
      extracted_json TEXT DEFAULT '{}',
      warnings_json TEXT DEFAULT '[]',
      confidence REAL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      party_id TEXT REFERENCES parties(id) ON DELETE RESTRICT,
      party_name TEXT NOT NULL,
      document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
      type TEXT NOT NULL,
      reference_number TEXT NOT NULL,
      date TEXT NOT NULL,
      due_date TEXT,
      description TEXT DEFAULT '',
      subtotal_paise INTEGER NOT NULL DEFAULT 0,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      tax_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL DEFAULT 0,
      paid_paise INTEGER NOT NULL DEFAULT 0,
      balance_delta_paise INTEGER NOT NULL DEFAULT 0,
      udhaar_paise INTEGER NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'paid',
      payment_method TEXT NOT NULL DEFAULT 'cash',
      notes TEXT DEFAULT '',
      idempotency_key TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transaction_items (
      id TEXT PRIMARY KEY,
      transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
      product_id TEXT,
      name TEXT NOT NULL,
      quantity_milli INTEGER NOT NULL DEFAULT 1000,
      unit_price_paise INTEGER NOT NULL DEFAULT 0,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      line_total_paise INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'General',
      unit TEXT NOT NULL DEFAULT 'pc',
      default_price_paise INTEGER,
      purchase_price_paise INTEGER,
      stock_quantity INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'system',
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_store ON users(store_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_parties_store_archived ON parties(store_id, is_archived);
    CREATE INDEX IF NOT EXISTS idx_parties_store_phone ON parties(store_id, phone);
    CREATE INDEX IF NOT EXISTS idx_parties_store_gstin ON parties(store_id, gstin);
    CREATE INDEX IF NOT EXISTS idx_parties_store_name ON parties(store_id, name);
    CREATE INDEX IF NOT EXISTS idx_documents_store ON documents(store_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(store_id, sha256_hash);
    CREATE INDEX IF NOT EXISTS idx_tx_store_archived_date ON transactions(store_id, is_archived, date);
    CREATE INDEX IF NOT EXISTS idx_tx_store_party ON transactions(store_id, party_id, is_archived);
    CREATE INDEX IF NOT EXISTS idx_tx_store_type ON transactions(store_id, type);
    CREATE INDEX IF NOT EXISTS idx_tx_store_status ON transactions(store_id, payment_status);
    CREATE INDEX IF NOT EXISTS idx_tx_store_ref ON transactions(store_id, reference_number);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_store_idempotency ON transactions(store_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_tx_items_tx ON transaction_items(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_products_store ON products(store_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_store ON notifications(store_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_store ON audit_logs(store_id, created_at);
  `);
}

export const DEFAULT_PRODUCTS = [
  { name: 'Tata Salt (1kg)', category: 'Groceries', unit: 'packet', defaultPrice: 30, purchasePrice: 24, stockQuantity: 120 },
  { name: 'Aashirvaad Atta (5kg)', category: 'Flour & Grains', unit: 'bag', defaultPrice: 310, purchasePrice: 275, stockQuantity: 45 },
  { name: 'Amul Milk (1L)', category: 'Dairy', unit: 'packet', defaultPrice: 68, purchasePrice: 60, stockQuantity: 60 },
  { name: 'Fortune Sunlite Oil (1L)', category: 'Edible Oils', unit: 'pouch', defaultPrice: 145, purchasePrice: 125, stockQuantity: 40 },
  { name: 'Toor Dal Premium (1kg)', category: 'Pulses', unit: 'kg', defaultPrice: 160, purchasePrice: 135, stockQuantity: 85 },
  { name: 'Basmati Rice Special (5kg)', category: 'Flour & Grains', unit: 'bag', defaultPrice: 480, purchasePrice: 410, stockQuantity: 30 },
  { name: 'Maggi 2-Minute Noodles (4-pack)', category: 'Packaged Food', unit: 'packet', defaultPrice: 56, purchasePrice: 48, stockQuantity: 95 },
  { name: 'Surf Excel Detergent (1kg)', category: 'Household', unit: 'packet', defaultPrice: 140, purchasePrice: 118, stockQuantity: 50 },
  { name: 'Taj Mahal Tea (500g)', category: 'Beverages', unit: 'box', defaultPrice: 320, purchasePrice: 280, stockQuantity: 35 },
  { name: 'Dettol Soap (125g)', category: 'Personal Care', unit: 'pc', defaultPrice: 45, purchasePrice: 36, stockQuantity: 110 },
];

export type CanonicalTxType =
  | 'sale'
  | 'purchase'
  | 'credit'
  | 'debit'
  | 'payment_received'
  | 'payment_made'
  | 'payment'
  | 'expense'
  | 'income'
  | 'return'
  | 'note';

/**
 * Signed ledger balance calculation in integer paise:
 * Positive net_balance_paise => Party owes business (Receivable / Udhaar)
 * Negative net_balance_paise => Business owes party (Payable / Advance Credit)
 */
export function computeBalanceDeltaPaise(
  type: string,
  totalPaise: number,
  paidPaise: number
): number {
  switch (type) {
    case 'sale':
      return totalPaise - paidPaise;
    case 'debit':
      return totalPaise;
    case 'payment_received':
    case 'payment':
      return -paidPaise;
    case 'purchase':
      return -(totalPaise - paidPaise);
    case 'credit':
    case 'return':
      return -totalPaise;
    case 'payment_made':
      return paidPaise;
    case 'expense':
    case 'income':
    case 'note':
    default:
      return 0;
  }
}

export function computePaymentStatus(
  type: string,
  totalPaise: number,
  paidPaise: number
): 'paid' | 'partial' | 'unpaid' {
  if (type === 'note' || type === 'payment' || type === 'payment_received' || type === 'payment_made' || type === 'credit' || type === 'debit' || type === 'return') {
    return 'paid';
  }
  if (totalPaise <= 0) return 'paid';
  if (paidPaise >= totalPaise) return 'paid';
  if (paidPaise > 0) return 'partial';
  return 'unpaid';
}

export function recalculatePartyBalance(storeId: string, partyId: string): void {
  const party = db
    .prepare('SELECT id FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId) as { id: string } | undefined;
  if (!party) return;

  const txs = db
    .prepare(
      `SELECT id, type, total_paise, paid_paise, date
       FROM transactions
       WHERE store_id = ? AND party_id = ? AND is_archived = 0
       ORDER BY datetime(date) ASC, datetime(created_at) ASC`
    )
    .all(storeId, partyId) as Array<{
    id: string;
    type: string;
    total_paise: number;
    paid_paise: number;
    date: string;
  }>;

  let totalSalesPaise = 0;
  let totalPurchasesPaise = 0;
  let netBalancePaise = 0;

  for (const t of txs) {
    if (t.type === 'sale') {
      totalSalesPaise += t.total_paise;
    } else if (t.type === 'purchase') {
      totalPurchasesPaise += t.total_paise;
    }
    netBalancePaise += computeBalanceDeltaPaise(t.type, t.total_paise, t.paid_paise);
  }

  const receivablePaise = netBalancePaise > 0 ? netBalancePaise : 0;
  const payablePaise = netBalancePaise < 0 ? Math.abs(netBalancePaise) : 0;
  const latest = txs.length > 0 ? txs[txs.length - 1] : null;

  db.prepare(
    `UPDATE parties
     SET total_sales_paise = ?,
         total_purchases_paise = ?,
         net_balance_paise = ?,
         receivable_paise = ?,
         payable_paise = ?,
         total_transactions_count = ?,
         last_transaction_at = ?,
         last_transaction_type = ?
     WHERE id = ? AND store_id = ?`
  ).run(
    totalSalesPaise,
    totalPurchasesPaise,
    netBalancePaise,
    receivablePaise,
    payablePaise,
    txs.length,
    latest ? latest.date : null,
    latest ? latest.type : null,
    partyId,
    storeId
  );
}

export function recalculateAllPartyBalances(storeId: string): void {
  const parties = db
    .prepare('SELECT id FROM parties WHERE store_id = ?')
    .all(storeId) as Array<{ id: string }>;
  for (const p of parties) {
    recalculatePartyBalance(storeId, p.id);
  }
}

export function seedDemoStoreIfNeeded(): void {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM stores').get() as { cnt: number };
  if (existing.cnt > 0) return;

  runInTransaction(() => {
    const storeId = 'store_leadgerx_demo';
    const ownerId = 'user_demo_owner';
    const staffId = 'user_demo_staff';
    const now = Date.now();

    db.prepare(
      `INSERT INTO stores (id, name, tagline, owner_id, business_type, phone, email, address, gstin, currency, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      storeId,
      'Sharma General & Kirana Store',
      'Sample Demo Workspace · Daily Groceries & Essentials',
      ownerId,
      'kirana',
      '+91 98765 43210',
      'sharma.store@leadgerx.demo',
      'Shop 14, Main Market, Sector 12, Gurugram, HR 122001',
      '06AABCS1429B1ZS',
      'INR',
      1,
      new Date(now - 90 * 86400000).toISOString()
    );

    const ownerHash = hashPassword('password123');
    const staffHash = hashPassword('password123');

    db.prepare(
      `INSERT INTO users (id, store_id, name, email, password_hash, role, phone, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      ownerId,
      storeId,
      'Suresh Sharma',
      'owner@leadgerx.com',
      ownerHash,
      'owner',
      '+91 98765 43210',
      new Date(now - 90 * 86400000).toISOString()
    );

    db.prepare(
      `INSERT INTO users (id, store_id, name, email, password_hash, role, phone, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      staffId,
      storeId,
      'Vikram Singh',
      'staff@leadgerx.com',
      staffHash,
      'staff',
      '+91 98111 22334',
      new Date(now - 30 * 86400000).toISOString()
    );

    // Seed demo sessions so existing RBAC tokens work smoothly
    const farFuture = new Date(now + 365 * 86400000).toISOString();
    db.prepare(
      `INSERT INTO sessions (token, user_id, store_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`
    ).run('token_user_demo_owner', ownerId, storeId, new Date(now).toISOString(), farFuture);
    db.prepare(
      `INSERT INTO sessions (token, user_id, store_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`
    ).run('token_user_demo_staff', staffId, storeId, new Date(now).toISOString(), farFuture);

    // Seed default products
    const prodStmt = db.prepare(
      `INSERT INTO products (id, store_id, name, category, unit, default_price_paise, purchase_price_paise, stock_quantity, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    DEFAULT_PRODUCTS.forEach((p, idx) => {
      prodStmt.run(
        `prod_${idx + 1}`,
        storeId,
        p.name,
        p.category,
        p.unit,
        toPaise(p.defaultPrice),
        toPaise(p.purchasePrice),
        p.stockQuantity,
        new Date(now).toISOString()
      );
    });

    // Seed parties (customers + supplier)
    const partyStmt = db.prepare(
      `INSERT INTO parties (id, store_id, name, phone, email, address, gstin, notes, is_archived, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    );

    const demoParties = [
      {
        id: 'cust_1',
        name: 'Rahul Sharma',
        phone: '+91 98765 11223',
        email: 'rahul.sharma@example.in',
        address: 'House 42, Green Avenue, Sector 14',
        gstin: '',
        notes: 'Demo customer · Regular weekend UPI payer',
        created: new Date(now - 60 * 86400000).toISOString(),
      },
      {
        id: 'cust_2',
        name: 'Amit Kumar',
        phone: '+91 98123 45678',
        email: 'amit.kumar@example.in',
        address: 'Block C-12, Sector 15',
        gstin: '',
        notes: 'Demo customer · All bills cleared',
        created: new Date(now - 45 * 86400000).toISOString(),
      },
      {
        id: 'cust_3',
        name: 'Neha General Store',
        phone: '+91 99887 66554',
        email: 'orders@nehageneral.in',
        address: 'Shop 8, Mini Market',
        gstin: '06AAACP9182F1Z2',
        notes: 'Demo B2B customer · Semi-wholesale buyer',
        created: new Date(now - 50 * 86400000).toISOString(),
      },
      {
        id: 'cust_4',
        name: 'Suresh Patel',
        phone: '+91 98711 00229',
        email: 'suresh.patel@example.in',
        address: 'Pocket 3, Mayur Vihar',
        gstin: '',
        notes: 'Demo customer · Monthly grocery buyer',
        created: new Date(now - 30 * 86400000).toISOString(),
      },
      {
        id: 'cust_5',
        name: 'Gupta Wholesale Traders',
        phone: '+91 97654 32109',
        email: 'billing@guptawholesale.in',
        address: 'Plot 21, Main Grain Mandi, Delhi',
        gstin: '07AAAPG1004P1Z5',
        notes: 'Demo supplier · Wholesale grain & oil distributor',
        created: new Date(now - 40 * 86400000).toISOString(),
      },
    ];

    for (const p of demoParties) {
      partyStmt.run(p.id, storeId, p.name, p.phone, p.email, p.address, p.gstin, p.notes, p.created);
    }

    const txStmt = db.prepare(
      `INSERT INTO transactions (
        id, store_id, party_id, party_name, document_id, type, reference_number, date, due_date,
        description, subtotal_paise, discount_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
        total_paise, paid_paise, balance_delta_paise, udhaar_paise, payment_status, payment_method,
        notes, is_archived, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    );

    const itemStmt = db.prepare(
      `INSERT INTO transaction_items (
        id, transaction_id, product_id, name, quantity_milli, unit_price_paise, discount_paise,
        tax_rate_bps, cgst_paise, sgst_paise, igst_paise, line_total_paise
      ) VALUES (?, ?, NULL, ?, ?, ?, 0, ?, ?, ?, 0, ?)`
    );

    const seedTx = (tx: {
      id: string;
      partyId?: string;
      partyName: string;
      type: string;
      ref: string;
      daysAgo: number;
      hoursAgo?: number;
      desc: string;
      subtotal: number;
      tax?: number;
      total: number;
      paid: number;
      method: string;
      notes: string;
      items?: Array<{ name: string; qty: number; price: number; total: number }>;
    }) => {
      const dt = new Date(now - tx.daysAgo * 86400000 - (tx.hoursAgo || 0) * 3600000).toISOString();
      const due = new Date(now - (tx.daysAgo - 7) * 86400000).toISOString().split('T')[0];
      const totalP = toPaise(tx.total);
      const paidP = toPaise(tx.paid);
      const taxP = toPaise(tx.tax || 0);
      const subP = toPaise(tx.subtotal);
      const cgstP = Math.floor(taxP / 2);
      const sgstP = taxP - cgstP;
      const deltaP = computeBalanceDeltaPaise(tx.type, totalP, paidP);
      const udhaarP = tx.type === 'sale' ? Math.max(0, totalP - paidP) : 0;
      const status = computePaymentStatus(tx.type, totalP, paidP);

      txStmt.run(
        tx.id,
        storeId,
        tx.partyId || null,
        tx.partyName,
        tx.type,
        tx.ref,
        dt,
        due,
        tx.desc,
        subP,
        0,
        cgstP,
        sgstP,
        0,
        taxP,
        totalP,
        paidP,
        deltaP,
        udhaarP,
        status,
        tx.method,
        tx.notes,
        ownerId,
        dt,
        dt
      );

      if (tx.items) {
        tx.items.forEach((it, idx) => {
          itemStmt.run(
            `${tx.id}_item_${idx + 1}`,
            tx.id,
            it.name,
            toMilli(it.qty),
            toPaise(it.price),
            0,
            0,
            0,
            toPaise(it.total)
          );
        });
      }
    };

    // Transactions across last 60 days for rich charts, receivables, and payables
    seedTx({
      id: 'tx_1',
      partyId: 'cust_1',
      partyName: 'Rahul Sharma',
      type: 'sale',
      ref: 'BILL-1042',
      daysAgo: 0,
      hoursAgo: 2,
      desc: 'Grocery basket sale',
      subtotal: 850,
      total: 850,
      paid: 500,
      method: 'upi',
      notes: 'Demo: Paid ₹500 on UPI, balance ₹350 added to receivable',
      items: [
        { name: 'Tata Salt (1kg)', qty: 2, price: 30, total: 60 },
        { name: 'Aashirvaad Atta (5kg)', qty: 1, price: 310, total: 310 },
        { name: 'Basmati Rice Special (5kg)', qty: 1, price: 480, total: 480 },
      ],
    });

    seedTx({
      id: 'tx_2',
      partyId: 'cust_1',
      partyName: 'Rahul Sharma',
      type: 'payment_received',
      ref: 'REC-901',
      daysAgo: 0,
      hoursAgo: 3,
      desc: 'Cash receipt towards dues',
      subtotal: 500,
      total: 500,
      paid: 500,
      method: 'cash',
      notes: 'Demo: Received cash towards previous udhaar',
    });

    seedTx({
      id: 'tx_3',
      partyId: 'cust_1',
      partyName: 'Rahul Sharma',
      type: 'sale',
      ref: 'BILL-1028',
      daysAgo: 1,
      hoursAgo: 2,
      desc: 'Monthly staples on credit',
      subtotal: 1200,
      total: 1200,
      paid: 0,
      method: 'credit',
      notes: 'Demo: Full udhaar requested till weekend',
      items: [
        { name: 'Amul Milk (1L)', qty: 5, price: 68, total: 340 },
        { name: 'Fortune Sunlite Oil (1L)', qty: 2, price: 145, total: 290 },
        { name: 'Surf Excel Detergent (1kg)', qty: 4, price: 142.5, total: 570 },
      ],
    });

    seedTx({
      id: 'tx_4',
      partyId: 'cust_2',
      partyName: 'Amit Kumar',
      type: 'sale',
      ref: 'BILL-1015',
      daysAgo: 3,
      desc: 'Household order',
      subtotal: 1450,
      total: 1450,
      paid: 0,
      method: 'credit',
      notes: 'Demo: Monthly grocery order',
      items: [
        { name: 'Taj Mahal Tea (500g)', qty: 2, price: 320, total: 640 },
        { name: 'Basmati Rice Special (5kg)', qty: 1, price: 480, total: 480 },
        { name: 'Aashirvaad Atta (5kg)', qty: 1, price: 330, total: 330 },
      ],
    });

    seedTx({
      id: 'tx_5',
      partyId: 'cust_2',
      partyName: 'Amit Kumar',
      type: 'payment_received',
      ref: 'REC-899',
      daysAgo: 1,
      desc: 'UPI settlement',
      subtotal: 1450,
      total: 1450,
      paid: 1450,
      method: 'upi',
      notes: 'Demo: Full payment received. Account cleared.',
    });

    seedTx({
      id: 'tx_6',
      partyId: 'cust_3',
      partyName: 'Neha General Store',
      type: 'sale',
      ref: 'BILL-1011',
      daysAgo: 2,
      desc: 'B2B wholesale supply with GST',
      subtotal: 3742.86,
      tax: 187.14,
      total: 3930,
      paid: 510,
      method: 'cash',
      notes: 'Demo: Paid ₹510 cash, remaining ₹3,420 pending receivable',
      items: [
        { name: 'Aashirvaad Atta (5kg)', qty: 8, price: 310, total: 2480 },
        { name: 'Fortune Sunlite Oil (1L)', qty: 10, price: 145, total: 1450 },
      ],
    });

    seedTx({
      id: 'tx_7',
      partyId: 'cust_4',
      partyName: 'Suresh Patel',
      type: 'sale',
      ref: 'BILL-1008',
      daysAgo: 4,
      desc: 'Monthly groceries',
      subtotal: 780,
      total: 780,
      paid: 0,
      method: 'credit',
      notes: 'Demo: Credit bill due next week',
      items: [
        { name: 'Toor Dal Premium (1kg)', qty: 3, price: 160, total: 480 },
        { name: 'Tata Salt (1kg)', qty: 10, price: 30, total: 300 },
      ],
    });

    seedTx({
      id: 'tx_8',
      partyName: 'Direct Counter Sale',
      type: 'sale',
      ref: 'BILL-1043',
      daysAgo: 0,
      hoursAgo: 1,
      desc: 'Walk-in counter sale',
      subtotal: 304,
      total: 304,
      paid: 304,
      method: 'cash',
      notes: 'Demo: Instant cash payment at counter',
      items: [
        { name: 'Maggi 2-Minute Noodles (4-pack)', qty: 3, price: 56, total: 168 },
        { name: 'Amul Milk (1L)', qty: 2, price: 68, total: 136 },
      ],
    });

    seedTx({
      id: 'tx_9',
      partyName: 'Shop Rent & Electricity',
      type: 'expense',
      ref: 'EXP-402',
      daysAgo: 3,
      desc: 'Monthly electricity commercial bill',
      subtotal: 2450,
      total: 2450,
      paid: 2450,
      method: 'bank_transfer',
      notes: 'Demo: Monthly utility bill paid',
      items: [
        { name: 'Electricity Commercial Bill', qty: 1, price: 2450, total: 2450 },
      ],
    });

    seedTx({
      id: 'tx_10',
      partyId: 'cust_5',
      partyName: 'Gupta Wholesale Traders',
      type: 'purchase',
      ref: 'PUR-780',
      daysAgo: 5,
      desc: 'Wholesale grain restock (partial paid)',
      subtotal: 14238.1,
      tax: 711.9,
      total: 14950,
      paid: 10000,
      method: 'bank_transfer',
      notes: 'Demo: Restocked grains, ₹4,950 payable remaining',
      items: [
        { name: 'Toor Dal Premium (1kg)', qty: 50, price: 135, total: 6750 },
        { name: 'Basmati Rice Special (5kg)', qty: 20, price: 410, total: 8200 },
      ],
    });

    seedTx({
      id: 'tx_11',
      partyId: 'cust_5',
      partyName: 'Gupta Wholesale Traders',
      type: 'payment_made',
      ref: 'PAY-210',
      daysAgo: 2,
      desc: 'Partial vendor payout',
      subtotal: 2000,
      total: 2000,
      paid: 2000,
      method: 'bank_transfer',
      notes: 'Demo: Paid ₹2,000 towards wholesale invoice PUR-780',
    });

    // Previous month transactions for Monthly Chart richness
    seedTx({
      id: 'tx_12',
      partyId: 'cust_3',
      partyName: 'Neha General Store',
      type: 'sale',
      ref: 'BILL-0940',
      daysAgo: 32,
      desc: 'Last month wholesale supply',
      subtotal: 8400,
      total: 8400,
      paid: 8400,
      method: 'upi',
      notes: 'Demo: Settled invoice from last month',
      items: [
        { name: 'Basmati Rice Special (5kg)', qty: 10, price: 480, total: 4800 },
        { name: 'Taj Mahal Tea (500g)', qty: 10, price: 320, total: 3200 },
        { name: 'Dettol Soap (125g)', qty: 8, price: 50, total: 400 },
      ],
    });

    seedTx({
      id: 'tx_13',
      partyId: 'cust_5',
      partyName: 'Gupta Wholesale Traders',
      type: 'purchase',
      ref: 'PUR-690',
      daysAgo: 35,
      desc: 'Last month inventory purchase',
      subtotal: 6200,
      total: 6200,
      paid: 6200,
      method: 'bank_transfer',
      notes: 'Demo: Settled stock replenishment',
      items: [
        { name: 'Aashirvaad Atta (5kg)', qty: 20, price: 275, total: 5500 },
        { name: 'Tata Salt (1kg)', qty: 29, price: 24.14, total: 700 },
      ],
    });

    recalculateAllPartyBalances(storeId);

    // Seed notifications
    db.prepare(
      `INSERT INTO notifications (id, store_id, title, message, type, read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'notif_1',
      storeId,
      'Payment Received',
      'Amit Kumar paid ₹1,450 via UPI. Account now has zero dues.',
      'payment',
      0,
      new Date(now - 24 * 3600000).toISOString()
    );

    db.prepare(
      `INSERT INTO notifications (id, store_id, title, message, type, read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'notif_2',
      storeId,
      'Receivable Reminder',
      'Neha General Store has ₹3,420 pending for over 2 days.',
      'udhaar',
      0,
      new Date(now - 12 * 3600000).toISOString()
    );

    db.prepare(
      `INSERT INTO notifications (id, store_id, title, message, type, read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'notif_3',
      storeId,
      'Payable Due Reminder',
      'Gupta Wholesale Traders has ₹2,950 payable balance remaining.',
      'bill',
      1,
      new Date(now - 36 * 3600000).toISOString()
    );

    db.prepare(
      `INSERT INTO audit_logs (id, store_id, user_id, user_name, action, details, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'audit_1',
      storeId,
      ownerId,
      'Suresh Sharma',
      'SYSTEM_INIT',
      'Initialized LeadgerX Demo Workspace with SQLite relational ledger and sample showcase data',
      new Date(now - 90 * 86400000).toISOString()
    );
  });
}

initSchema();
seedDemoStoreIfNeeded();

// Format mappers for API responses
export function mapStoreRow(row: any) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline || '',
    ownerId: row.owner_id,
    businessType: row.business_type,
    phone: row.phone,
    email: row.email,
    address: row.address,
    gstin: row.gstin || '',
    currency: row.currency || 'INR',
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
  };
}

export function mapPartyRow(row: any) {
  if (!row) return null;
  const netRupees = fromPaise(row.net_balance_paise);
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    phone: row.phone,
    email: row.email || '',
    address: row.address || '',
    gstin: row.gstin || '',
    notes: row.notes || '',
    isArchived: Boolean(row.is_archived),
    totalBusiness: fromPaise(row.total_sales_paise),
    totalPurchases: fromPaise(row.total_purchases_paise),
    pendingUdhaar: netRupees,
    receivableAmount: fromPaise(row.receivable_paise),
    payableAmount: fromPaise(row.payable_paise),
    lastTransactionAt: row.last_transaction_at || undefined,
    lastTransactionType: row.last_transaction_type || undefined,
    totalTransactionsCount: row.total_transactions_count || 0,
    createdAt: row.created_at,
  };
}

export function mapTransactionRow(row: any, items: any[] = []) {
  if (!row) return null;
  return {
    id: row.id,
    storeId: row.store_id,
    customerId: row.party_id || undefined,
    customerName: row.party_name,
    documentId: row.document_id || undefined,
    type: row.type,
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id || undefined,
      name: it.name,
      quantity: fromMilli(it.quantity_milli),
      unitPrice: fromPaise(it.unit_price_paise),
      discount: fromPaise(it.discount_paise),
      taxRate: (it.tax_rate_bps || 0) / 100,
      cgst: fromPaise(it.cgst_paise),
      sgst: fromPaise(it.sgst_paise),
      igst: fromPaise(it.igst_paise),
      total: fromPaise(it.line_total_paise),
    })),
    subtotal: fromPaise(row.subtotal_paise),
    discountAmount: fromPaise(row.discount_paise),
    cgstAmount: fromPaise(row.cgst_paise),
    sgstAmount: fromPaise(row.sgst_paise),
    igstAmount: fromPaise(row.igst_paise),
    taxAmount: fromPaise(row.tax_paise),
    totalAmount: fromPaise(row.total_paise),
    paidAmount: fromPaise(row.paid_paise),
    udhaarAmount: fromPaise(row.udhaar_paise),
    balanceDelta: fromPaise(row.balance_delta_paise),
    paymentStatus: row.payment_status,
    paymentMode: row.payment_method,
    billNumber: row.reference_number,
    dueDate: row.due_date || undefined,
    description: row.description || '',
    notes: row.notes || '',
    isArchived: Boolean(row.is_archived),
    date: row.date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
  };
}
