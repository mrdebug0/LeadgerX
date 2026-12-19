import express, { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import {
  db,
  SAMPLES_DIR,
  DEFAULT_PRODUCTS,
  toPaise,
  fromPaise,
  toMilli,
  hashPassword,
  verifyPassword,
  runInTransaction,
  computeBalanceDeltaPaise,
  computePaymentStatus,
  recalculatePartyBalance,
  mapStoreRow,
  mapPartyRow,
  mapTransactionRow,
} from './server/db.ts';
import {
  runDocumentExtractionPipeline,
  parseVoiceTransaction,
  lookupLastItemPrice,
  DocumentValidationError,
} from './server/extraction.ts';
import {
  generateInvoicePdf,
  generateCustomerStatementPdf,
  generateTransactionReportPdf,
  generateDashboardReportPdf,
} from './server/pdfGenerator.ts';
import { ensureShowcaseSampleFiles } from './server/samples.ts';
import { askLedgerAI } from './server/aiAssistant.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = parseInt(process.env.PORT || '3000', 10);
const isProd = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Rate limiters for auth & AI extraction endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please wait a moment and retry.' },
});

const aiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many document/AI requests. Please wait a moment and retry.' },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB per file
    files: 6,
  },
});

interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    storeId: string;
    name: string;
    email: string;
    role: 'owner' | 'admin' | 'staff';
    phone?: string;
  };
  authToken?: string;
}

function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.substring(7).trim() : null;
  if (!token && typeof req.query.token === 'string') {
    token = req.query.token.trim();
  }

  if (!token) {
    res.status(401).json({ error: 'Unauthorized. Please sign in to LeadgerX.' });
    return;
  }

  const session = db
    .prepare(
      `SELECT s.token, s.expires_at, u.id, u.store_id, u.name, u.email, u.role, u.phone
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token) as
    | {
        token: string;
        expires_at: string;
        id: string;
        store_id: string;
        name: string;
        email: string;
        role: 'owner' | 'admin' | 'staff';
        phone: string;
      }
    | undefined;

  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    res.status(401).json({ error: 'Session expired or invalid token.' });
    return;
  }

  req.user = {
    id: session.id,
    storeId: session.store_id,
    name: session.name,
    email: session.email,
    role: session.role,
    phone: session.phone,
  };
  req.authToken = session.token;
  next();
}

function requireRole(allowedRoles: string[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Forbidden. You do not have permissions for this action.' });
      return;
    }
    next();
  };
}

function createSessionForUser(userId: string, storeId: string): string {
  const token = `lx_${crypto.randomBytes(24).toString('hex')}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 86400000);
  db.prepare(
    `INSERT INTO sessions (token, user_id, store_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`
  ).run(token, userId, storeId, now.toISOString(), expires.toISOString());
  return token;
}

function writeAuditLog(storeId: string, userId: string, userName: string, action: string, details: string) {
  db.prepare(
    `INSERT INTO audit_logs (id, store_id, user_id, user_name, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(`audit_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`, storeId, userId, userName, action, details, new Date().toISOString());
}

function fetchTransactionWithItems(txId: string, storeId: string) {
  const row = db
    .prepare(`SELECT * FROM transactions WHERE id = ? AND store_id = ?`)
    .get(txId, storeId) as any;
  if (!row) return null;
  const items = db
    .prepare(`SELECT * FROM transaction_items WHERE transaction_id = ?`)
    .all(txId);
  return mapTransactionRow(row, items);
}

// -------------------------------------------------------------
// HEALTHCHECK
// -------------------------------------------------------------
app.get('/api/health', (_req: Request, res: Response) => {
  const row = db.prepare('SELECT 1 as ok').get() as { ok: number };
  res.json({ status: 'ok', database: row?.ok === 1 ? 'connected' : 'error' });
});

// -------------------------------------------------------------
// AUTH ROUTES
// -------------------------------------------------------------
app.post('/api/auth/register', authLimiter, (req: Request, res: Response) => {
  const { storeName, businessType, ownerName, email, password, phone } = req.body || {};

  if (!storeName || !ownerName || !email || !password) {
    res.status(400).json({ error: 'Store name, owner name, email, and password are required.' });
    return;
  }
  if (String(password).length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    return;
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(normalizedEmail);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const result = runInTransaction(() => {
    const storeId = `store_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const userId = `user_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO stores (id, name, tagline, owner_id, business_type, phone, email, address, gstin, currency, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 'INR', 0, ?)`
    ).run(
      storeId,
      String(storeName).trim(),
      'Modern Retail & Business Ledger',
      userId,
      businessType || 'kirana',
      phone ? String(phone).trim() : '',
      normalizedEmail,
      'Store Address',
      nowIso
    );

    const passwordHash = hashPassword(String(password));
    db.prepare(
      `INSERT INTO users (id, store_id, name, email, password_hash, role, phone, created_at)
       VALUES (?, ?, ?, ?, ?, 'owner', ?, ?)`
    ).run(userId, storeId, String(ownerName).trim(), normalizedEmail, passwordHash, phone ? String(phone).trim() : '', nowIso);

    const prodStmt = db.prepare(
      `INSERT INTO products (id, store_id, name, category, unit, default_price_paise, purchase_price_paise, stock_quantity, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    );
    DEFAULT_PRODUCTS.forEach((p, idx) => {
      prodStmt.run(
        `prod_${Date.now()}_${idx}`,
        storeId,
        p.name,
        p.category,
        p.unit,
        toPaise(p.defaultPrice),
        toPaise(p.purchasePrice),
        nowIso
      );
    });

    db.prepare(
      `INSERT INTO notifications (id, store_id, title, message, type, read, created_at)
       VALUES (?, ?, ?, ?, 'system', 0, ?)`
    ).run(
      `notif_${Date.now()}`,
      storeId,
      'Welcome to LeadgerX',
      `Welcome ${String(ownerName).trim()}! Your business workspace for ${String(storeName).trim()} is ready.`,
      nowIso
    );

    writeAuditLog(storeId, userId, String(ownerName).trim(), 'STORE_REGISTER', `Created new business store ${String(storeName).trim()}`);

    const token = createSessionForUser(userId, storeId);
    const storeRow = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    return {
      token,
      user: {
        id: userId,
        storeId,
        name: String(ownerName).trim(),
        email: normalizedEmail,
        role: 'owner' as const,
        phone: phone ? String(phone).trim() : '',
      },
      store: mapStoreRow(storeRow),
    };
  });

  res.status(201).json(result);
});

app.post('/api/auth/login', authLimiter, (req: Request, res: Response) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const userRow = db
    .prepare('SELECT * FROM users WHERE lower(email) = ?')
    .get(normalizedEmail) as any;

  if (!userRow || !verifyPassword(String(password), userRow.password_hash)) {
    res.status(401).json({ error: 'Email or password is incorrect.' });
    return;
  }

  const storeRow = db.prepare('SELECT * FROM stores WHERE id = ?').get(userRow.store_id);
  const token = createSessionForUser(userRow.id, userRow.store_id);

  res.json({
    token,
    user: {
      id: userRow.id,
      storeId: userRow.store_id,
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
      phone: userRow.phone,
    },
    store: mapStoreRow(storeRow),
  });
});

app.post('/api/auth/demo', authLimiter, (_req: Request, res: Response) => {
  const ownerRow = db
    .prepare(`SELECT u.* FROM users u JOIN stores s ON s.id = u.store_id WHERE s.is_demo = 1 AND u.role = 'owner' LIMIT 1`)
    .get() as any;

  if (!ownerRow) {
    res.status(404).json({ error: 'Demo workspace unavailable.' });
    return;
  }
  const storeRow = db.prepare('SELECT * FROM stores WHERE id = ?').get(ownerRow.store_id);
  const token = createSessionForUser(ownerRow.id, ownerRow.store_id);

  res.json({
    token,
    user: {
      id: ownerRow.id,
      storeId: ownerRow.store_id,
      name: ownerRow.name,
      email: ownerRow.email,
      role: ownerRow.role,
      phone: ownerRow.phone,
    },
    store: mapStoreRow(storeRow),
  });
});

app.post('/api/auth/logout', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  if (req.authToken && !req.authToken.startsWith('token_user_demo_')) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.authToken);
  }
  res.json({ success: true });
});

app.get('/api/auth/me', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeRow = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.user!.storeId);
  res.json({
    user: req.user,
    store: mapStoreRow(storeRow),
  });
});

// -------------------------------------------------------------
// STORE SETTINGS ROUTES
// -------------------------------------------------------------
app.get('/api/store', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeRow = db.prepare('SELECT * FROM stores WHERE id = ?').get(req.user!.storeId);
  if (!storeRow) {
    res.status(404).json({ error: 'Store not found' });
    return;
  }
  res.json(mapStoreRow(storeRow));
});

app.put('/api/store', authMiddleware, requireRole(['owner', 'admin']), (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const storeRow = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId) as any;
  if (!storeRow) {
    res.status(404).json({ error: 'Store not found' });
    return;
  }

  const { name, tagline, businessType, phone, address, gstin, currency } = req.body || {};
  db.prepare(
    `UPDATE stores
     SET name = ?, tagline = ?, business_type = ?, phone = ?, address = ?, gstin = ?, currency = ?
     WHERE id = ?`
  ).run(
    name ? String(name).trim() : storeRow.name,
    tagline !== undefined ? String(tagline).trim() : storeRow.tagline,
    businessType || storeRow.business_type,
    phone !== undefined ? String(phone).trim() : storeRow.phone,
    address !== undefined ? String(address).trim() : storeRow.address,
    gstin !== undefined ? String(gstin).trim().toUpperCase() : storeRow.gstin,
    currency ? String(currency).trim() : storeRow.currency,
    storeId
  );

  writeAuditLog(storeId, req.user!.id, req.user!.name, 'STORE_UPDATE', 'Updated store profile details');
  const updated = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
  res.json(mapStoreRow(updated));
});

// -------------------------------------------------------------
// CUSTOMERS / PARTIES ROUTES
// -------------------------------------------------------------
app.get('/api/customers', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
  const sort = typeof req.query.sort === 'string' ? req.query.sort : 'recent';
  const paginated = req.query.paginated === '1' || req.query.paginated === 'true';
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));

  const conditions: string[] = ['store_id = ?'];
  const params: any[] = [storeId];

  if (filter === 'archived') {
    conditions.push('is_archived = 1');
  } else {
    conditions.push('is_archived = 0');
  }

  if (search) {
    conditions.push('(lower(name) LIKE ? OR phone LIKE ? OR lower(email) LIKE ? OR lower(gstin) LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }

  if (filter === 'udhaar' || filter === 'receivables') {
    conditions.push('net_balance_paise > 0');
  } else if (filter === 'payables') {
    conditions.push('net_balance_paise < 0');
  } else if (filter === 'nodues') {
    conditions.push('net_balance_paise = 0');
  }

  let orderBy = 'COALESCE(last_transaction_at, created_at) DESC';
  if (sort === 'name_asc') orderBy = 'lower(name) ASC';
  else if (sort === 'name_desc') orderBy = 'lower(name) DESC';
  else if (sort === 'balance_desc') orderBy = 'net_balance_paise DESC';
  else if (sort === 'balance_asc') orderBy = 'net_balance_paise ASC';
  else if (sort === 'created_desc') orderBy = 'created_at DESC';

  const whereClause = conditions.join(' AND ');

  if (paginated) {
    const countRow = db
      .prepare(`SELECT COUNT(*) as total FROM parties WHERE ${whereClause}`)
      .get(...params) as { total: number };
    const offset = (page - 1) * pageSize;
    const rows = db
      .prepare(`SELECT * FROM parties WHERE ${whereClause} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
      .all(...params, pageSize, offset);

    res.json({
      items: rows.map(mapPartyRow),
      total: countRow.total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(countRow.total / pageSize)),
    });
    return;
  }

  const rows = db
    .prepare(`SELECT * FROM parties WHERE ${whereClause} ORDER BY ${orderBy}`)
    .all(...params);
  res.json(rows.map(mapPartyRow));
});

app.post('/api/customers', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const { name, phone, email, address, gstin, notes } = req.body || {};

  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }

  const cleanName = String(name).trim();
  const cleanPhone = phone ? String(phone).trim() : '';
  const cleanEmail = email ? String(email).trim() : '';
  const cleanAddress = address ? String(address).trim() : '';
  const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : '';
  const cleanNotes = notes ? String(notes).trim() : '';

  if (cleanGstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)) {
    res.status(400).json({ error: 'Invalid GSTIN format. Expected 15-character alphanumeric GSTIN.' });
    return;
  }

  // Check duplicate warnings (phone or GSTIN)
  const phoneDigits = cleanPhone.replace(/\D/g, '').slice(-10);
  const warnings: string[] = [];
  if (phoneDigits.length >= 10) {
    const existingByPhone = db
      .prepare(`SELECT id, name, phone FROM parties WHERE store_id = ? AND is_archived = 0`)
      .all(storeId) as Array<{ id: string; name: string; phone: string }>;
    const dupPhone = existingByPhone.find((p) => p.phone.replace(/\D/g, '').slice(-10) === phoneDigits);
    if (dupPhone) {
      warnings.push(`Another active customer (${dupPhone.name}) already uses phone ${dupPhone.phone}.`);
    }
  }
  if (cleanGstin) {
    const dupGst = db
      .prepare(`SELECT id, name FROM parties WHERE store_id = ? AND is_archived = 0 AND upper(gstin) = ?`)
      .get(storeId, cleanGstin) as { id: string; name: string } | undefined;
    if (dupGst) {
      warnings.push(`GSTIN ${cleanGstin} is already registered on ${dupGst.name}.`);
    }
  }

  const id = `cust_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO parties (
      id, store_id, name, phone, email, address, gstin, notes, is_archived, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, storeId, cleanName, cleanPhone, cleanEmail, cleanAddress, cleanGstin, cleanNotes, nowIso);

  writeAuditLog(storeId, req.user!.id, req.user!.name, 'PARTY_CREATE', `Created party ${cleanName}`);

  const created = mapPartyRow(db.prepare('SELECT * FROM parties WHERE id = ?').get(id));
  res.status(201).json({
    ...created,
    warnings,
  });
});

app.get('/api/customers/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const partyId = String(req.params.id);

  const partyRow = db
    .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId) as any;

  if (!partyRow) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }

  recalculatePartyBalance(storeId, partyId);
  const refreshedParty = db
    .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId);

  const txRows = db
    .prepare(
      `SELECT * FROM transactions
       WHERE store_id = ? AND party_id = ? AND is_archived = 0
       ORDER BY datetime(date) DESC, datetime(created_at) DESC`
    )
    .all(storeId, partyId) as any[];

  const timeline = txRows.map((tx) => {
    const items = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(tx.id);
    return mapTransactionRow(tx, items);
  });

  const paymentHistory = timeline.filter(
    (t: any) => t.type === 'payment' || t.type === 'payment_received' || t.type === 'payment_made' || t.paidAmount > 0
  );

  res.json({
    customer: mapPartyRow(refreshedParty),
    timeline,
    paymentHistory,
  });
});

app.put('/api/customers/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const partyId = String(req.params.id);
  const existing = db
    .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId) as any;

  if (!existing) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }

  const { name, phone, email, address, gstin, notes } = req.body || {};
  const nextName = name !== undefined ? String(name).trim() : existing.name;
  const nextPhone = phone !== undefined ? String(phone).trim() : existing.phone;
  const nextEmail = email !== undefined ? String(email).trim() : existing.email;
  const nextAddress = address !== undefined ? String(address).trim() : existing.address;
  const nextGstin = gstin !== undefined ? String(gstin).trim().toUpperCase() : existing.gstin;
  const nextNotes = notes !== undefined ? String(notes).trim() : existing.notes;

  if (!nextName) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }

  if (nextGstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(nextGstin)) {
    res.status(400).json({ error: 'Invalid GSTIN format.' });
    return;
  }

  runInTransaction(() => {
    db.prepare(
      `UPDATE parties SET name = ?, phone = ?, email = ?, address = ?, gstin = ?, notes = ? WHERE id = ? AND store_id = ?`
    ).run(nextName, nextPhone, nextEmail, nextAddress, nextGstin, nextNotes, partyId, storeId);

    // Keep cached party_name in sync on transactions
    db.prepare(`UPDATE transactions SET party_name = ? WHERE party_id = ? AND store_id = ?`).run(
      nextName,
      partyId,
      storeId
    );
  });

  writeAuditLog(storeId, req.user!.id, req.user!.name, 'PARTY_UPDATE', `Updated party ${nextName}`);
  const updated = db.prepare('SELECT * FROM parties WHERE id = ?').get(partyId);
  res.json(mapPartyRow(updated));
});

app.post('/api/customers/:id/archive', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const partyId = String(req.params.id);
  const existing = db
    .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId) as any;

  if (!existing) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }

  db.prepare('UPDATE parties SET is_archived = 1 WHERE id = ? AND store_id = ?').run(partyId, storeId);
  writeAuditLog(storeId, req.user!.id, req.user!.name, 'PARTY_ARCHIVE', `Archived party ${existing.name}`);
  res.json({ success: true, archived: true });
});

app.post('/api/customers/:id/restore', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const partyId = String(req.params.id);
  const existing = db
    .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId) as any;

  if (!existing) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }

  db.prepare('UPDATE parties SET is_archived = 0 WHERE id = ? AND store_id = ?').run(partyId, storeId);
  recalculatePartyBalance(storeId, partyId);
  res.json({ success: true, archived: false });
});

app.delete('/api/customers/:id', authMiddleware, requireRole(['owner', 'admin']), (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const partyId = String(req.params.id);
  const existing = db
    .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
    .get(partyId, storeId) as any;

  if (!existing) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }

  const txCount = db
    .prepare('SELECT COUNT(*) as cnt FROM transactions WHERE store_id = ? AND party_id = ? AND is_archived = 0')
    .get(storeId, partyId) as { cnt: number };

  if (txCount.cnt > 0) {
    res.status(409).json({
      error: `Cannot permanently delete ${existing.name} because ${txCount.cnt} ledger transaction(s) depend on this account. Archive the customer instead to preserve financial history.`,
      requiresArchive: true,
    });
    return;
  }

  db.prepare('DELETE FROM parties WHERE id = ? AND store_id = ?').run(partyId, storeId);
  writeAuditLog(storeId, req.user!.id, req.user!.name, 'PARTY_DELETE', `Deleted party ${existing.name}`);
  res.json({ success: true, message: 'Customer removed' });
});

app.get('/api/customers/:id/statement.pdf', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const storeId = req.user!.storeId;
    const partyId = String(req.params.id);
    const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : undefined;

    const store = mapStoreRow(db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId));
    const party = db.prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?').get(partyId, storeId) as any;
    if (!store || !party) {
      res.status(404).json({ error: 'Customer or store not found' });
      return;
    }

    const allTxs = db
      .prepare(
        `SELECT * FROM transactions
         WHERE store_id = ? AND party_id = ? AND is_archived = 0
         ORDER BY datetime(date) ASC, datetime(created_at) ASC`
      )
      .all(storeId, partyId) as any[];

    let openingBalancePaise = 0;
    const periodTxs: any[] = [];
    const startTs = startDate ? new Date(`${startDate}T00:00:00.000Z`).getTime() : null;
    const endTs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : null;

    for (const tx of allTxs) {
      const tTs = new Date(tx.date).getTime();
      const delta = computeBalanceDeltaPaise(tx.type, tx.total_paise, tx.paid_paise);
      if (startTs && tTs < startTs) {
        openingBalancePaise += delta;
      } else if ((!startTs || tTs >= startTs) && (!endTs || tTs <= endTs)) {
        periodTxs.push(tx);
      }
    }

    let closingBalancePaise = openingBalancePaise;
    for (const tx of periodTxs) {
      closingBalancePaise += computeBalanceDeltaPaise(tx.type, tx.total_paise, tx.paid_paise);
    }

    const pdfBuf = await generateCustomerStatementPdf({
      store,
      party,
      transactions: periodTxs,
      openingBalancePaise,
      closingBalancePaise,
      startDate,
      endDate,
    });

    const safeName = party.name.replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="statement_${safeName}.pdf"`);
    res.send(pdfBuf);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to generate customer statement PDF', details: err?.message });
  }
});

// -------------------------------------------------------------
// TRANSACTIONS / ENTRIES ROUTES
// -------------------------------------------------------------
function buildTransactionFilterQuery(storeId: string, query: any) {
  const conditions: string[] = ['t.store_id = ?'];
  const params: any[] = [storeId];

  const includeArchived = query.includeArchived === '1' || query.includeArchived === 'true';
  if (!includeArchived) {
    conditions.push('t.is_archived = 0');
  }

  if (query.type && typeof query.type === 'string' && query.type !== 'all') {
    if (query.type === 'payment') {
      conditions.push(`t.type IN ('payment', 'payment_received', 'payment_made')`);
    } else {
      conditions.push('t.type = ?');
      params.push(query.type);
    }
  }

  if (query.customerId && typeof query.customerId === 'string') {
    conditions.push('t.party_id = ?');
    params.push(query.customerId);
  }

  if (query.status && typeof query.status === 'string' && query.status !== 'all') {
    conditions.push('t.payment_status = ?');
    params.push(query.status);
  }

  if (query.startDate && typeof query.startDate === 'string') {
    conditions.push('datetime(t.date) >= datetime(?)');
    params.push(`${query.startDate}T00:00:00.000Z`);
  }

  if (query.endDate && typeof query.endDate === 'string') {
    conditions.push('datetime(t.date) <= datetime(?)');
    params.push(`${query.endDate}T23:59:59.999Z`);
  }

  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const q = `%${query.search.trim().toLowerCase()}%`;
    conditions.push(
      `(lower(t.party_name) LIKE ? OR lower(t.reference_number) LIKE ? OR lower(t.description) LIKE ? OR lower(t.notes) LIKE ? OR EXISTS (SELECT 1 FROM transaction_items ti WHERE ti.transaction_id = t.id AND lower(ti.name) LIKE ?))`
    );
    params.push(q, q, q, q, q);
  }

  return { whereSql: conditions.join(' AND '), params };
}

app.get('/api/transactions', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const { whereSql, params } = buildTransactionFilterQuery(storeId, req.query);
  const paginated = req.query.paginated === '1' || req.query.paginated === 'true';
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = req.query.limit ? Math.min(200, Math.max(1, parseInt(String(req.query.limit), 10) || 50)) : 50;

  if (paginated) {
    const countRow = db
      .prepare(`SELECT COUNT(*) as total FROM transactions t WHERE ${whereSql}`)
      .get(...params) as { total: number };
    const offset = (page - 1) * limit;
    const rows = db
      .prepare(`SELECT t.* FROM transactions t WHERE ${whereSql} ORDER BY datetime(t.date) DESC, datetime(t.created_at) DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as any[];
    const result = rows.map((r) => {
      const items = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(r.id);
      return mapTransactionRow(r, items);
    });
    res.json({
      items: result,
      total: countRow.total,
      page,
      pageSize: limit,
      totalPages: Math.max(1, Math.ceil(countRow.total / limit)),
    });
    return;
  }

  const limitSql = req.query.limit ? `LIMIT ${limit}` : '';
  const rows = db
    .prepare(`SELECT t.* FROM transactions t WHERE ${whereSql} ORDER BY datetime(t.date) DESC, datetime(t.created_at) DESC ${limitSql}`)
    .all(...params) as any[];

  const result = rows.map((r) => {
    const items = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(r.id);
    return mapTransactionRow(r, items);
  });
  res.json(result);
});

app.post('/api/transactions', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const body = req.body || {};
  const {
    customerId,
    customerName,
    documentId,
    type,
    items,
    subtotal,
    discountAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    taxAmount,
    totalAmount,
    paidAmount,
    udhaarAmount,
    paymentMode,
    billNumber,
    referenceNumber,
    dueDate,
    description,
    notes,
    date,
    idempotencyKey,
  } = body;

  if (!type) {
    res.status(400).json({ error: 'Transaction type is required.' });
    return;
  }

  // Idempotency protection: prevent duplicate transactions from retries
  const resolvedIdemKey = idempotencyKey || req.headers['idempotency-key'] ? String(idempotencyKey || req.headers['idempotency-key']) : null;
  if (resolvedIdemKey) {
    const existingIdem = db
      .prepare('SELECT id FROM transactions WHERE store_id = ? AND idempotency_key = ?')
      .get(storeId, resolvedIdemKey) as { id: string } | undefined;
    if (existingIdem) {
      res.status(200).json(fetchTransactionWithItems(existingIdem.id, storeId));
      return;
    }
  }

  try {
    const createdTx = runInTransaction(() => {
      let resolvedCustomerName = customerName ? String(customerName).trim() : '';
      let validPartyId: string | null = null;

      if (customerId) {
        const cust = db
          .prepare('SELECT id, name FROM parties WHERE id = ? AND store_id = ? AND is_archived = 0')
          .get(customerId, storeId) as { id: string; name: string } | undefined;
        if (!cust) {
          throw new DocumentValidationError('Selected customer not found in your store.', 400, 'INVALID_PARTY');
        }
        validPartyId = cust.id;
        resolvedCustomerName = cust.name;
      }

      if (documentId) {
        const docRow = db
          .prepare('SELECT id FROM documents WHERE id = ? AND store_id = ?')
          .get(documentId, storeId);
        if (!docRow) {
          throw new DocumentValidationError('Linked source document not found in your store.', 400, 'INVALID_DOCUMENT');
        }
      }

      const totalPaise = toPaise(totalAmount);
      let paidPaise = toPaise(paidAmount);
      let udhaarPaise = toPaise(udhaarAmount);

      if (type === 'sale' || type === 'purchase') {
        if (udhaarPaise === 0 && paidPaise < totalPaise) {
          udhaarPaise = totalPaise - paidPaise;
        }
      } else if (type === 'payment' || type === 'payment_received' || type === 'payment_made') {
        if (paidPaise === 0 && totalPaise > 0) {
          paidPaise = totalPaise;
        }
        udhaarPaise = 0;
      }

      const subtotalPaise = subtotal !== undefined ? toPaise(subtotal) : totalPaise;
      const discountPaise = toPaise(discountAmount);
      const cgstPaise = toPaise(cgstAmount);
      const sgstPaise = toPaise(sgstAmount);
      const igstPaise = toPaise(igstAmount);
      const taxPaise = taxAmount !== undefined ? toPaise(taxAmount) : cgstPaise + sgstPaise + igstPaise;

      const deltaPaise = computeBalanceDeltaPaise(type, totalPaise, paidPaise);
      const paymentStatus = computePaymentStatus(type, totalPaise, paidPaise);
      const rawRef = referenceNumber || billNumber;
      const refNum = rawRef
        ? String(rawRef).trim()
        : `${type === 'purchase' ? 'PUR' : type === 'payment' || type === 'payment_received' ? 'REC' : type === 'payment_made' ? 'PAY' : 'BILL'}-${Math.floor(1000 + Math.random() * 9000)}`;

      const txId = `tx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const txDateIso = date ? new Date(date).toISOString() : new Date().toISOString();
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO transactions (
          id, store_id, party_id, party_name, document_id, type, reference_number, date, due_date,
          description, subtotal_paise, discount_paise, cgst_paise, sgst_paise, igst_paise, tax_paise,
          total_paise, paid_paise, balance_delta_paise, udhaar_paise, payment_status, payment_method,
          notes, idempotency_key, is_archived, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      ).run(
        txId,
        storeId,
        validPartyId,
        resolvedCustomerName || (type === 'payment' || type === 'payment_received' ? 'Payment' : 'Direct Sale'),
        documentId || null,
        type,
        refNum,
        txDateIso,
        dueDate || null,
        description ? String(description).trim() : '',
        subtotalPaise,
        discountPaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        taxPaise,
        totalPaise,
        paidPaise,
        deltaPaise,
        udhaarPaise,
        paymentStatus,
        paymentMode || 'cash',
        notes ? String(notes).trim() : '',
        resolvedIdemKey,
        req.user!.id,
        nowIso,
        nowIso
      );

      if (Array.isArray(items) && items.length > 0) {
        const itemStmt = db.prepare(
          `INSERT INTO transaction_items (
            id, transaction_id, product_id, name, quantity_milli, unit_price_paise, discount_paise,
            tax_rate_bps, cgst_paise, sgst_paise, igst_paise, line_total_paise
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        items.forEach((it: any, idx: number) => {
          if (!it || !String(it.name || '').trim()) return;
          const qtyMilli = toMilli(it.quantity ?? 1);
          const unitPriceP = toPaise(it.unitPrice ?? 0);
          const lineDiscP = toPaise(it.discount ?? 0);
          const lineTotalP =
            it.total !== undefined
              ? toPaise(it.total)
              : Math.round((qtyMilli / 1000) * unitPriceP) - lineDiscP;
          itemStmt.run(
            `txi_${Date.now()}_${idx}_${crypto.randomBytes(2).toString('hex')}`,
            txId,
            it.productId || null,
            String(it.name).trim(),
            qtyMilli,
            unitPriceP,
            lineDiscP,
            Math.round(Number(it.taxRate || 0) * 100),
            toPaise(it.cgst || 0),
            toPaise(it.sgst || 0),
            toPaise(it.igst || 0),
            lineTotalP
          );

          // Update inventory stock on matched products
          if (type === 'sale' || type === 'purchase' || type === 'return' || type === 'credit') {
            const prod = db
              .prepare('SELECT id, stock_quantity FROM products WHERE store_id = ? AND lower(name) = ?')
              .get(storeId, String(it.name).trim().toLowerCase()) as
              | { id: string; stock_quantity: number }
              | undefined;
            if (prod) {
              const qtyNum = Number(it.quantity || 1);
              const nextStock =
                type === 'sale' ? Math.max(0, prod.stock_quantity - qtyNum) : prod.stock_quantity + qtyNum;
              db.prepare('UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?').run(
                Math.round(nextStock),
                nowIso,
                prod.id
              );
            }
          }
        });
      }

      if (documentId) {
        db.prepare(`UPDATE documents SET extraction_status = 'confirmed' WHERE id = ? AND store_id = ?`).run(
          documentId,
          storeId
        );
      }

      if (validPartyId) {
        recalculatePartyBalance(storeId, validPartyId);
      }

      // Generate notification for payment or udhaar
      if ((type === 'payment' || type === 'payment_received') && paidPaise > 0) {
        db.prepare(
          `INSERT INTO notifications (id, store_id, title, message, type, read, created_at)
           VALUES (?, ?, 'Payment Received', ?, 'payment', 0, ?)`
        ).run(
          `notif_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          storeId,
          `Received ₹${fromPaise(paidPaise).toLocaleString('en-IN')} from ${resolvedCustomerName || 'Customer'}.`,
          nowIso
        );
      } else if (type === 'sale' && udhaarPaise > 0) {
        db.prepare(
          `INSERT INTO notifications (id, store_id, title, message, type, read, created_at)
           VALUES (?, ?, 'New Receivable Entry', ?, 'udhaar', 0, ?)`
        ).run(
          `notif_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          storeId,
          `Added ₹${fromPaise(udhaarPaise).toLocaleString('en-IN')} receivable for ${resolvedCustomerName || 'Customer'}.`,
          nowIso
        );
      }

      writeAuditLog(
        storeId,
        req.user!.id,
        req.user!.name,
        `TX_${String(type).toUpperCase()}`,
        `Created ${type} entry ${refNum} for ₹${fromPaise(totalPaise)}`
      );

      return fetchTransactionWithItems(txId, storeId);
    });

    res.status(201).json(createdTx);
  } catch (err: any) {
    if (err instanceof DocumentValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err?.message || 'Failed to save transaction' });
  }
});

app.put('/api/transactions/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const txId = String(req.params.id);
  const existing = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND store_id = ?')
    .get(txId, storeId) as any;

  if (!existing) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }

  const body = req.body || {};
  try {
    const updatedTx = runInTransaction(() => {
      const nextType = body.type || existing.type;
      const nextPartyId = body.customerId !== undefined ? body.customerId || null : existing.party_id;
      let nextPartyName = body.customerName !== undefined ? String(body.customerName).trim() : existing.party_name;

      if (nextPartyId) {
        const p = db
          .prepare('SELECT id, name FROM parties WHERE id = ? AND store_id = ?')
          .get(nextPartyId, storeId) as { id: string; name: string } | undefined;
        if (!p) throw new DocumentValidationError('Selected customer not found.', 400);
        nextPartyName = p.name;
      }

      const totalPaise = body.totalAmount !== undefined ? toPaise(body.totalAmount) : existing.total_paise;
      let paidPaise = body.paidAmount !== undefined ? toPaise(body.paidAmount) : existing.paid_paise;
      if (nextType === 'payment' || nextType === 'payment_received' || nextType === 'payment_made') {
        paidPaise = totalPaise;
      }
      const udhaarPaise =
        nextType === 'sale' || nextType === 'purchase' ? Math.max(0, totalPaise - paidPaise) : 0;

      const subtotalPaise = body.subtotal !== undefined ? toPaise(body.subtotal) : totalPaise;
      const discountPaise = body.discountAmount !== undefined ? toPaise(body.discountAmount) : existing.discount_paise;
      const cgstPaise = body.cgstAmount !== undefined ? toPaise(body.cgstAmount) : existing.cgst_paise;
      const sgstPaise = body.sgstAmount !== undefined ? toPaise(body.sgstAmount) : existing.sgst_paise;
      const igstPaise = body.igstAmount !== undefined ? toPaise(body.igstAmount) : existing.igst_paise;
      const taxPaise =
        body.taxAmount !== undefined ? toPaise(body.taxAmount) : cgstPaise + sgstPaise + igstPaise;

      const deltaPaise = computeBalanceDeltaPaise(nextType, totalPaise, paidPaise);
      const status = computePaymentStatus(nextType, totalPaise, paidPaise);
      const nowIso = new Date().toISOString();

      db.prepare(
        `UPDATE transactions
         SET party_id = ?, party_name = ?, type = ?, reference_number = ?, date = ?, due_date = ?,
             description = ?, subtotal_paise = ?, discount_paise = ?, cgst_paise = ?, sgst_paise = ?,
             igst_paise = ?, tax_paise = ?, total_paise = ?, paid_paise = ?, balance_delta_paise = ?,
             udhaar_paise = ?, payment_status = ?, payment_method = ?, notes = ?, updated_at = ?
         WHERE id = ? AND store_id = ?`
      ).run(
        nextPartyId,
        nextPartyName,
        nextType,
        (body.referenceNumber ?? body.billNumber) !== undefined
          ? String(body.referenceNumber ?? body.billNumber).trim()
          : existing.reference_number,
        body.date ? new Date(body.date).toISOString() : existing.date,
        body.dueDate !== undefined ? body.dueDate || null : existing.due_date,
        body.description !== undefined ? String(body.description).trim() : existing.description,
        subtotalPaise,
        discountPaise,
        cgstPaise,
        sgstPaise,
        igstPaise,
        taxPaise,
        totalPaise,
        paidPaise,
        deltaPaise,
        udhaarPaise,
        status,
        body.paymentMode || existing.payment_method,
        body.notes !== undefined ? String(body.notes).trim() : existing.notes,
        nowIso,
        txId,
        storeId
      );

      if (Array.isArray(body.items)) {
        db.prepare('DELETE FROM transaction_items WHERE transaction_id = ?').run(txId);
        const itemStmt = db.prepare(
          `INSERT INTO transaction_items (
            id, transaction_id, product_id, name, quantity_milli, unit_price_paise, discount_paise,
            tax_rate_bps, cgst_paise, sgst_paise, igst_paise, line_total_paise
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        body.items.forEach((it: any, idx: number) => {
          if (!it || !String(it.name || '').trim()) return;
          const qtyMilli = toMilli(it.quantity ?? 1);
          const unitPriceP = toPaise(it.unitPrice ?? 0);
          const lineTotalP =
            it.total !== undefined ? toPaise(it.total) : Math.round((qtyMilli / 1000) * unitPriceP);
          itemStmt.run(
            `txi_${Date.now()}_${idx}_${crypto.randomBytes(2).toString('hex')}`,
            txId,
            it.productId || null,
            String(it.name).trim(),
            qtyMilli,
            unitPriceP,
            toPaise(it.discount ?? 0),
            Math.round(Number(it.taxRate || 0) * 100),
            toPaise(it.cgst || 0),
            toPaise(it.sgst || 0),
            toPaise(it.igst || 0),
            lineTotalP
          );
        });
      }

      if (existing.party_id) recalculatePartyBalance(storeId, existing.party_id);
      if (nextPartyId && nextPartyId !== existing.party_id) recalculatePartyBalance(storeId, nextPartyId);

      writeAuditLog(
        storeId,
        req.user!.id,
        req.user!.name,
        'TX_UPDATE',
        `Updated transaction ${existing.reference_number} (₹${fromPaise(totalPaise)})`
      );

      return fetchTransactionWithItems(txId, storeId);
    });

    res.json(updatedTx);
  } catch (err: any) {
    if (err instanceof DocumentValidationError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err?.message || 'Failed to update transaction' });
  }
});

app.post('/api/transactions/:id/archive', authMiddleware, requireRole(['owner', 'admin']), (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const txId = String(req.params.id);
  const existing = db
    .prepare('SELECT id, party_id, reference_number FROM transactions WHERE id = ? AND store_id = ?')
    .get(txId, storeId) as { id: string; party_id: string | null; reference_number: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }

  runInTransaction(() => {
    db.prepare('UPDATE transactions SET is_archived = 1, updated_at = ? WHERE id = ? AND store_id = ?').run(
      new Date().toISOString(),
      txId,
      storeId
    );
    if (existing.party_id) {
      recalculatePartyBalance(storeId, existing.party_id);
    }
    writeAuditLog(storeId, req.user!.id, req.user!.name, 'TX_ARCHIVE', `Archived transaction ${existing.reference_number}`);
  });

  res.json({ success: true, message: 'Transaction archived and balance reconciled.' });
});

app.delete('/api/transactions/:id', authMiddleware, requireRole(['owner', 'admin']), (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const txId = String(req.params.id);
  const existing = db
    .prepare('SELECT id, party_id, reference_number FROM transactions WHERE id = ? AND store_id = ?')
    .get(txId, storeId) as { id: string; party_id: string | null; reference_number: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Transaction not found' });
    return;
  }

  runInTransaction(() => {
    db.prepare('UPDATE transactions SET is_archived = 1, updated_at = ? WHERE id = ? AND store_id = ?').run(
      new Date().toISOString(),
      txId,
      storeId
    );
    if (existing.party_id) {
      recalculatePartyBalance(storeId, existing.party_id);
    }
    writeAuditLog(storeId, req.user!.id, req.user!.name, 'TX_ARCHIVE', `Archived transaction ${existing.reference_number}`);
  });

  res.json({ success: true, message: 'Transaction archived and customer balance updated.' });
});

app.get('/api/transactions/:id/invoice.pdf', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const storeId = req.user!.storeId;
    const txId = String(req.params.id);
    const store = mapStoreRow(db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId));
    const txRow = db.prepare('SELECT * FROM transactions WHERE id = ? AND store_id = ?').get(txId, storeId) as any;
    if (!store || !txRow) {
      res.status(404).json({ error: 'Invoice transaction not found' });
      return;
    }

    const itemsRaw = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(txId) as any[];
    const mapped = mapTransactionRow(txRow, itemsRaw);
    const party = txRow.party_id
      ? db.prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?').get(txRow.party_id, storeId)
      : null;

    const pdfBuf = await generateInvoicePdf({
      store,
      transaction: { ...txRow, items: mapped?.items || [] },
      party,
    });

    const safeRef = String(txRow.reference_number || txId).replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice_${safeRef}.pdf"`);
    res.send(pdfBuf);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to generate invoice PDF', details: err?.message });
  }
});

app.get('/api/transactions/export.csv', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const { whereSql, params } = buildTransactionFilterQuery(storeId, req.query);
  const rows = db
    .prepare(`SELECT t.* FROM transactions t WHERE ${whereSql} ORDER BY datetime(t.date) DESC`)
    .all(...params) as any[];

  const csvCell = (val: any) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const headers = [
    'ID',
    'Date',
    'Reference Number',
    'Party Name',
    'Type',
    'Payment Status',
    'Payment Method',
    'Subtotal',
    'Tax',
    'Total Amount',
    'Paid Amount',
    'Balance / Udhaar',
    'Notes',
  ];
  const lines = [
    headers.join(','),
    ...rows.map((r) =>
      [
        csvCell(r.id),
        csvCell(r.date),
        csvCell(r.reference_number),
        csvCell(r.party_name),
        csvCell(r.type),
        csvCell(r.payment_status),
        csvCell(r.payment_method),
        fromPaise(r.subtotal_paise).toFixed(2),
        fromPaise(r.tax_paise).toFixed(2),
        fromPaise(r.total_paise).toFixed(2),
        fromPaise(r.paid_paise).toFixed(2),
        fromPaise(r.udhaar_paise).toFixed(2),
        csvCell(r.notes),
      ].join(',')
    ),
  ];

  let filename = 'leadgerx_transactions.csv';
  if (typeof req.query.customerId === 'string' && req.query.customerId.trim()) {
    const p = db
      .prepare('SELECT name FROM parties WHERE id = ? AND store_id = ?')
      .get(req.query.customerId.trim(), storeId) as { name: string } | undefined;
    if (p?.name) {
      const safe = p.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'customer';
      filename = `khata_${safe}.csv`;
    }
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(lines.join('\n'));
});

// -------------------------------------------------------------
// PRODUCTS ROUTES
// -------------------------------------------------------------
app.get('/api/products', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const rows = search
    ? db
        .prepare(
          `SELECT * FROM products WHERE store_id = ? AND (lower(name) LIKE ? OR lower(category) LIKE ?) ORDER BY name ASC`
        )
        .all(storeId, `%${search}%`, `%${search}%`)
    : db.prepare(`SELECT * FROM products WHERE store_id = ? ORDER BY name ASC`).all(storeId);

  res.json(
    (rows as any[]).map((p) => ({
      id: p.id,
      storeId: p.store_id,
      name: p.name,
      category: p.category,
      unit: p.unit,
      defaultPrice: p.default_price_paise !== null ? fromPaise(p.default_price_paise) : undefined,
      purchasePrice: p.purchase_price_paise !== null ? fromPaise(p.purchase_price_paise) : undefined,
      stockQuantity: p.stock_quantity,
      updatedAt: p.updated_at,
    }))
  );
});

app.post('/api/products', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const { name, category, unit, defaultPrice, purchasePrice, stockQuantity } = req.body || {};
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Product name is required.' });
    return;
  }

  const id = `prod_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const nowIso = new Date().toISOString();
  const defP = defaultPrice !== undefined && defaultPrice !== '' ? toPaise(defaultPrice) : null;
  const purP = purchasePrice !== undefined && purchasePrice !== '' ? toPaise(purchasePrice) : null;

  db.prepare(
    `INSERT INTO products (id, store_id, name, category, unit, default_price_paise, purchase_price_paise, stock_quantity, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, storeId, String(name).trim(), category || 'General', unit || 'pc', defP, purP, Number(stockQuantity || 0), nowIso);

  res.status(201).json({
    id,
    storeId,
    name: String(name).trim(),
    category: category || 'General',
    unit: unit || 'pc',
    defaultPrice: defP !== null ? fromPaise(defP) : undefined,
    purchasePrice: purP !== null ? fromPaise(purP) : undefined,
    stockQuantity: Number(stockQuantity || 0),
    updatedAt: nowIso,
  });
});

// -------------------------------------------------------------
// REPORTS & DASHBOARD SUMMARY + PDF REPORTS
// -------------------------------------------------------------
function computeStoreSummary(storeId: string, timeframe: string, startDate?: string, endDate?: string) {
  const now = Date.now();
  let startIso: string | null = null;
  let endIso: string | null = null;

  if (startDate) {
    startIso = `${startDate}T00:00:00.000Z`;
  } else if (timeframe === 'today') {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    startIso = startOfToday.toISOString();
  } else if (timeframe === '7days') {
    startIso = new Date(now - 7 * 86400000).toISOString();
  } else if (timeframe === '30days') {
    startIso = new Date(now - 30 * 86400000).toISOString();
  }

  if (endDate) {
    endIso = `${endDate}T23:59:59.999Z`;
  }

  const txs = db
    .prepare(
      `SELECT * FROM transactions
       WHERE store_id = ? AND is_archived = 0
       ORDER BY datetime(date) DESC, datetime(created_at) DESC`
    )
    .all(storeId) as any[];

  const filteredTxs = txs.filter((t) => {
    const ts = new Date(t.date).getTime();
    if (startIso && ts < new Date(startIso).getTime()) return false;
    if (endIso && ts > new Date(endIso).getTime()) return false;
    return true;
  });

  let totalSalesPaise = 0;
  let totalPurchasesPaise = 0;
  let totalExpensesPaise = 0;
  let totalPaymentsReceivedPaise = 0;
  let totalPaymentsMadePaise = 0;
  let salesCount = 0;

  for (const t of filteredTxs) {
    if (t.type === 'sale') {
      totalSalesPaise += t.total_paise;
      salesCount++;
    } else if (t.type === 'purchase') {
      totalPurchasesPaise += t.total_paise;
    } else if (t.type === 'expense') {
      totalExpensesPaise += t.total_paise;
    } else if (t.type === 'payment' || t.type === 'payment_received') {
      totalPaymentsReceivedPaise += t.paid_paise;
    } else if (t.type === 'payment_made') {
      totalPaymentsMadePaise += t.paid_paise;
    }
  }

  const parties = db
    .prepare('SELECT * FROM parties WHERE store_id = ? AND is_archived = 0 ORDER BY abs(net_balance_paise) DESC')
    .all(storeId) as any[];

  const totalReceivablesPaise = parties.reduce((sum, p) => sum + (p.receivable_paise || 0), 0);
  const totalPayablesPaise = parties.reduce((sum, p) => sum + (p.payable_paise || 0), 0);
  const customersWithUdhaarCount = parties.filter((p) => (p.receivable_paise || 0) > 0).length;

  // Build 6-month series for real monthly charts
  const monthBuckets = new Map<string, { label: string; salesPaise: number; purchasesPaise: number; expensesPaise: number }>();
  const refDate = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(refDate.getFullYear(), refDate.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
    monthBuckets.set(key, { label, salesPaise: 0, purchasesPaise: 0, expensesPaise: 0 });
  }

  for (const t of txs) {
    const d = new Date(t.date);
    if (isNaN(d.getTime())) continue;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const bucket = monthBuckets.get(key);
    if (!bucket) continue;
    if (t.type === 'sale') bucket.salesPaise += t.total_paise;
    else if (t.type === 'purchase') bucket.purchasesPaise += t.total_paise;
    else if (t.type === 'expense') bucket.expensesPaise += t.total_paise;
  }

  const monthlySeries = Array.from(monthBuckets.entries()).map(([month, b]) => ({
    month,
    label: b.label,
    sales: fromPaise(b.salesPaise),
    purchases: fromPaise(b.purchasesPaise),
    expenses: fromPaise(b.expensesPaise),
  }));

  const recentTransactions = filteredTxs.slice(0, 10).map((r) => {
    const items = db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ?').all(r.id);
    return mapTransactionRow(r, items);
  });

  return {
    totalSalesPaise,
    totalPurchasesPaise,
    totalReceivablesPaise,
    totalPayablesPaise,
    totalExpensesPaise,
    totalPaymentsReceivedPaise,
    totalPaymentsMadePaise,
    salesCount,
    totalCustomersCount: parties.length,
    customersWithUdhaarCount,
    parties,
    filteredTxs,
    monthlySeries,
    recentTransactions,
  };
}

app.get('/api/reports/summary', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : 'all';
  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

  const s = computeStoreSummary(storeId, timeframe, startDate, endDate);

  res.json({
    totalSales: fromPaise(s.totalSalesPaise),
    totalPurchases: fromPaise(s.totalPurchasesPaise),
    totalExpenses: fromPaise(s.totalExpensesPaise),
    totalPaymentsReceived: fromPaise(s.totalPaymentsReceivedPaise),
    totalPaymentsMade: fromPaise(s.totalPaymentsMadePaise),
    totalReceivables: fromPaise(s.totalReceivablesPaise),
    totalPayables: fromPaise(s.totalPayablesPaise),
    totalOutstandingUdhaar: fromPaise(s.totalReceivablesPaise),
    customersWithUdhaarCount: s.customersWithUdhaarCount,
    salesCount: s.salesCount,
    totalCustomersCount: s.totalCustomersCount,
    monthlySeries: s.monthlySeries,
    outstandingParties: s.parties.filter((p) => p.net_balance_paise !== 0).map(mapPartyRow),
    recentTransactions: s.recentTransactions,
  });
});

app.get('/api/reports/transactions.pdf', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const storeId = req.user!.storeId;
    const store = mapStoreRow(db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId));
    const { whereSql, params } = buildTransactionFilterQuery(storeId, req.query);
    const rows = db
      .prepare(`SELECT t.* FROM transactions t WHERE ${whereSql} ORDER BY datetime(t.date) DESC`)
      .all(...params) as any[];

    const pdfBuf = await generateTransactionReportPdf({
      store,
      transactions: rows,
      startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
      endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
      typeFilter: typeof req.query.type === 'string' ? req.query.type : 'all',
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="leadgerx_transaction_report.pdf"');
    res.send(pdfBuf);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to generate transaction report PDF', details: err?.message });
  }
});

app.get('/api/reports/dashboard.pdf', authMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const storeId = req.user!.storeId;
    const store = mapStoreRow(db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId));
    const timeframe = typeof req.query.timeframe === 'string' ? req.query.timeframe : 'all';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    const s = computeStoreSummary(storeId, timeframe, startDate, endDate);
    const timeframeLabel = startDate || endDate ? `${startDate || 'Start'} to ${endDate || 'Today'}` : timeframe.toUpperCase();

    const pdfBuf = await generateDashboardReportPdf({
      store,
      summary: s,
      parties: s.parties,
      timeframeLabel,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="leadgerx_dashboard_${timeframe}.pdf"`);
    res.send(pdfBuf);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to generate dashboard report PDF', details: err?.message });
  }
});

// -------------------------------------------------------------
// DOCUMENT EXTRACTION ENGINE ROUTES + SAMPLES
// -------------------------------------------------------------
app.get('/api/samples/:name', (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.name));
  const allowed = new Set([
    'sample_digital_invoice.pdf',
    'sample_scanned_invoice.pdf',
    'sample_receipt_photo.png',
    'sample_handwritten_slip.jpg',
  ]);
  if (!allowed.has(safeName)) {
    res.status(404).json({ error: 'Sample file not found.' });
    return;
  }
  const resolved = path.resolve(SAMPLES_DIR, safeName);
  if (!resolved.startsWith(path.resolve(SAMPLES_DIR) + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Sample file not found.' });
    return;
  }
  res.sendFile(resolved);
});

app.post(
  '/api/documents/extract',
  authMiddleware,
  aiLimiter,
  upload.array('files', 6),
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const storeId = req.user!.storeId;
      const store = db.prepare('SELECT name FROM stores WHERE id = ?').get(storeId) as { name: string } | undefined;
      const storeName = store?.name || 'My Store';

      let filesToProcess: Array<{ buffer: Buffer; originalname: string; mimetype: string }> = [];

      const uploaded = req.files as Express.Multer.File[] | undefined;
      if (uploaded && uploaded.length > 0) {
        filesToProcess = uploaded.map((f) => ({
          buffer: f.buffer,
          originalname: f.originalname,
          mimetype: f.mimetype,
        }));
      } else if (req.body?.sampleType) {
        const mapSample: Record<string, { file: string; mime: string }> = {
          digital_pdf: { file: 'sample_digital_invoice.pdf', mime: 'application/pdf' },
          scanned_pdf: { file: 'sample_scanned_invoice.pdf', mime: 'application/pdf' },
          image: { file: 'sample_receipt_photo.png', mime: 'image/png' },
          handwritten: { file: 'sample_handwritten_slip.jpg', mime: 'image/jpeg' },
        };
        const chosen = mapSample[String(req.body.sampleType)];
        if (!chosen) {
          res.status(400).json({ error: 'Invalid sample type.' });
          return;
        }
        const resolved = path.resolve(SAMPLES_DIR, chosen.file);
        const buf = fs.readFileSync(resolved);
        filesToProcess = [{ buffer: buf, originalname: chosen.file, mimetype: chosen.mime }];
      } else if (req.body?.imageBase64) {
        const rawB64 = String(req.body.imageBase64);
        const mime = String(req.body.mimeType || 'image/jpeg');
        let buffer: Buffer;
        if (rawB64.startsWith('data:image/svg+xml;utf8,')) {
          buffer = Buffer.from(decodeURIComponent(rawB64.replace('data:image/svg+xml;utf8,', '')), 'utf-8');
        } else {
          const clean = rawB64.replace(/^data:[^;]+;base64,/, '');
          buffer = Buffer.from(clean, 'base64');
        }
        filesToProcess = [
          {
            buffer,
            originalname: String(req.body.filename || (mime === 'application/pdf' ? 'document.pdf' : 'captured_bill.jpg')),
            mimetype: mime,
          },
        ];
      }

      const preselectedPartyId =
        typeof req.body?.preselectedCustomerId === 'string' && req.body.preselectedCustomerId.trim()
          ? req.body.preselectedCustomerId.trim()
          : undefined;

      const output = await runDocumentExtractionPipeline({
        storeId,
        userId: req.user!.id,
        storeName,
        preselectedPartyId,
        files: filesToProcess,
      });

      res.json({
        success: true,
        source: output.extractionSource,
        data: output.extracted,
        extraction: output,
      });
    } catch (err: any) {
      if (err instanceof DocumentValidationError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      res.status(500).json({
        error: err?.message || 'Document extraction failed.',
      });
    }
  }
);

app.get('/api/documents/:id', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const docRow = db
    .prepare('SELECT * FROM documents WHERE id = ? AND store_id = ?')
    .get(String(req.params.id), storeId) as any;

  if (!docRow) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }

  res.json({
    id: docRow.id,
    originalFilename: docRow.original_filename,
    mimeType: docRow.mime_type,
    fileSize: docRow.file_size,
    documentFormat: docRow.document_format,
    pageCount: docRow.page_count,
    extractionStatus: docRow.extraction_status,
    extractionSource: docRow.extraction_source,
    rawText: docRow.raw_text,
    pageTexts: JSON.parse(docRow.page_texts_json || '[]'),
    extracted: JSON.parse(docRow.extracted_json || '{}'),
    warnings: JSON.parse(docRow.warnings_json || '[]'),
    confidence: docRow.confidence,
    createdAt: docRow.created_at,
  });
});

app.get('/api/documents/:id/file', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const storeId = req.user!.storeId;
  const docRow = db
    .prepare('SELECT storage_path, mime_type, original_filename FROM documents WHERE id = ? AND store_id = ?')
    .get(String(req.params.id), storeId) as any;

  if (!docRow || !docRow.storage_path || !fs.existsSync(docRow.storage_path)) {
    res.status(404).json({ error: 'Original document file not found.' });
    return;
  }

  res.setHeader('Content-Type', docRow.mime_type);
  res.setHeader('Content-Disposition', `inline; filename="${path.basename(docRow.original_filename)}"`);
  res.sendFile(path.resolve(docRow.storage_path));
});

// Legacy-compatible endpoint for BillScanModal
app.post('/api/ai/scan-bill', authMiddleware, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const storeId = req.user!.storeId;
    const { imageBase64, mimeType } = req.body || {};
    if (!imageBase64) {
      res.status(400).json({ error: 'Image or document data is required.' });
      return;
    }

    const store = db.prepare('SELECT name FROM stores WHERE id = ?').get(storeId) as { name: string } | undefined;
    const rawB64 = String(imageBase64);
    const mime = String(mimeType || 'image/jpeg');
    let buffer: Buffer;
    if (rawB64.startsWith('data:image/svg+xml;utf8,')) {
      buffer = Buffer.from(decodeURIComponent(rawB64.replace('data:image/svg+xml;utf8,', '')), 'utf-8');
    } else {
      buffer = Buffer.from(rawB64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    }

    const output = await runDocumentExtractionPipeline({
      storeId,
      userId: req.user!.id,
      storeName: store?.name || 'My Store',
      files: [{ buffer, originalname: mime === 'application/pdf' ? 'bill.pdf' : 'bill.png', mimetype: mime }],
    });

    res.json({
      success: true,
      source: output.extractionSource,
      data: output.extracted,
      extraction: output,
    });
  } catch (err: any) {
    if (err instanceof DocumentValidationError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    res.status(500).json({ error: err?.message || 'Bill extraction failed.' });
  }
});

app.post('/api/ai/voice-parse', authMiddleware, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { transcript } = req.body || {};
    if (!transcript || typeof transcript !== 'string') {
      res.status(400).json({ error: 'Voice transcript is required.' });
      return;
    }

    const parsed = await parseVoiceTransaction({
      storeId: req.user!.storeId,
      transcript,
    });

    res.json({
      success: true,
      source: parsed.source,
      data: parsed.data,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Unable to parse voice entry.' });
  }
});

app.get('/api/items/last-price', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const customerId =
    typeof req.query.customerId === 'string' && req.query.customerId.trim()
      ? req.query.customerId.trim()
      : undefined;
  if (!name) {
    res.json({ suggestion: null });
    return;
  }
  const suggestion = lookupLastItemPrice(req.user!.storeId, name, customerId);
  res.json({ suggestion });
});

app.post('/api/ai/ask', authMiddleware, aiLimiter, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { question, customerId } = req.body || {};
    if (!question || typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'Please type a question about your ledger.' });
      return;
    }
    const store = db.prepare('SELECT name FROM stores WHERE id = ?').get(req.user!.storeId) as
      | { name: string }
      | undefined;

    const result = await askLedgerAI({
      storeId: req.user!.storeId,
      storeName: store?.name || 'My Store',
      question: question.trim(),
      customerId: typeof customerId === 'string' && customerId.trim() ? customerId.trim() : undefined,
    });
    res.json({ success: true, ...result });
  } catch (err: any) {
    console.error('Khata AI error:', err);
    res.status(500).json({ error: err?.message || 'Unable to answer right now. Please try again.' });
  }
});

// -------------------------------------------------------------
// NOTIFICATIONS & AUDIT LOGS
// -------------------------------------------------------------
app.get('/api/notifications', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  const list = db
    .prepare('SELECT * FROM notifications WHERE store_id = ? ORDER BY datetime(created_at) DESC')
    .all(req.user!.storeId) as any[];
  res.json(
    list.map((n) => ({
      id: n.id,
      storeId: n.store_id,
      title: n.title,
      message: n.message,
      type: n.type,
      read: Boolean(n.read),
      createdAt: n.created_at,
    }))
  );
});

app.post('/api/notifications/:id/read', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND store_id = ?').run(
    String(req.params.id),
    req.user!.storeId
  );
  res.json({ success: true });
});

app.post('/api/notifications/read-all', authMiddleware, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE store_id = ?').run(req.user!.storeId);
  res.json({ success: true });
});

app.get('/api/audit-logs', authMiddleware, requireRole(['owner', 'admin']), (req: AuthenticatedRequest, res: Response) => {
  const logs = db
    .prepare('SELECT * FROM audit_logs WHERE store_id = ? ORDER BY datetime(created_at) DESC LIMIT 200')
    .all(req.user!.storeId) as any[];
  res.json(
    logs.map((l) => ({
      id: l.id,
      storeId: l.store_id,
      userId: l.user_id,
      userName: l.user_name,
      action: l.action,
      details: l.details,
      createdAt: l.created_at,
    }))
  );
});

// Error middleware for multer / JSON size errors
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    res.status(400).json({ error: `Upload error: ${err.message}` });
    return;
  }
  if (err?.type === 'entity.too.large') {
    res.status(413).json({ error: 'Uploaded payload exceeds maximum size limit.' });
    return;
  }
  next(err);
});

async function startServer() {
  await ensureShowcaseSampleFiles();

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LeadgerX server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start LeadgerX server:', err);
});
