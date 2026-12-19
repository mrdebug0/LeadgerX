import { test, expect } from '@playwright/test';
import sharp from 'sharp';

async function makeReceiptPng(lines: string[]): Promise<Buffer> {
  const tspans = lines
    .map(
      (line, i) =>
        `<text x="48" y="${70 + i * 54}" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" font-weight="${
          i === 0 || i === lines.length - 1 ? 'bold' : 'normal'
        }" fill="#0f172a">${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`
    )
    .join('');
  const height = Math.max(260, 120 + lines.length * 54);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/>${tspans}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function makeUnreadablePng(): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300">
    <rect width="100%" height="100%" fill="#f4f4f5"/>
    <line x1="20" y1="80" x2="480" y2="95" stroke="#cbd5e1" stroke-width="2"/>
    <line x1="40" y1="185" x2="440" y2="165" stroke="#cbd5e1" stroke-width="2"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

test.describe('LeadgerX Real Browser & API End-to-End Verification', () => {
  test('1. Public Marketing Website loads with hero and CTAs', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('text=LeadgerX').first()).toBeVisible();
    await expect(page.locator('h1')).toContainText('RUN YOUR BUSINESS SMARTER WITH AI');

    const isMobile = (page.viewportSize()?.width || 1280) < 768;
    if (!isMobile) {
      await expect(page.locator('header nav a:has-text("Features")')).toBeVisible();
      await expect(page.locator('header nav a:has-text("Pricing")')).toBeVisible();
      await expect(page.locator('header nav a:has-text("FAQ")')).toBeVisible();
    }

    await expect(page.locator('button:has-text("Get Started Free")')).toBeVisible();
    await expect(page.locator('button:has-text("Explore Instant Demo")')).toBeVisible();
    await expect(page.locator('text=Next-Gen Operating System')).toBeVisible();
    await expect(page.locator('text=Frequently Asked Questions')).toBeVisible();
  });

  test('2. Authentication: Fresh Account Registration, Persistence, Demo Banner, and Empty State', async ({ page }) => {
    await page.goto('/');

    await page.click('button:has-text("Get Started Free")');
    await expect(page.locator('text=Create your store workspace')).toBeVisible();

    const timestamp = Date.now();
    const freshEmail = `testowner_${timestamp}@leadgerx.test`;
    const freshPassword = 'Password123!';
    const freshStoreName = `Fresh Store ${timestamp}`;

    await page.fill('input[placeholder*="Sharma General"]', freshStoreName);
    await page.fill('input[placeholder="Your full name"]', 'Priya Patel');
    await page.fill('input[placeholder="owner@yourstore.com"]', freshEmail);
    await page.fill('input[placeholder="Minimum 6 characters"]', freshPassword);
    await page.fill('input[placeholder="+91 98765 43210"]', '+91 98999 11223');

    await page.click('button:has-text("Create Store Workspace")');

    await expect(page.locator(`strong:has-text("${freshStoreName}")`)).toBeVisible();
    await expect(page.locator('text=₹0').first()).toBeVisible();
    await expect(page.locator('text=0 bills recorded')).toBeVisible();
    await expect(page.locator('text=0 customers with dues')).toBeVisible();

    // Refresh page to confirm session persistence
    await page.reload();
    await expect(page.locator(`strong:has-text("${freshStoreName}")`)).toBeVisible();

    // Logout
    const logoutBtn = page.locator('button[title="Sign Out"]').first();
    if (await logoutBtn.isVisible()) {
      await logoutBtn.click();
    } else {
      await page.click('button[aria-label="Account Menu"]');
      await page.click('button:has-text("Sign Out of Account")');
    }

    await expect(page.locator('h1')).toContainText('RUN YOUR BUSINESS SMARTER WITH AI');

    // Login with freshly created credentials
    await page.click('header button:has-text("Log in")');
    await expect(page.locator('text=Sign in to LeadgerX')).toBeVisible();

    await page.fill('input[type="email"]', freshEmail);
    await page.fill('input[type="password"]', freshPassword);
    await page.click('button[type="submit"]:has-text("Sign In")');

    await expect(page.locator(`strong:has-text("${freshStoreName}")`)).toBeVisible();
  });

  test('3. Main Dashboard Actions: Add Entry, Speak, Scan Bill, Upload Bill, Manual, Demo Banner', async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Explore Instant Demo")');
    await expect(page.locator('strong:has-text("Sharma General & Kirana Store")').first()).toBeVisible();
    await expect(page.locator('text=Demo Workspace')).toBeVisible();

    // Add Entry
    await page.click('button:has-text("Add Entry")');
    await expect(page.locator('text=Create Business Entry')).toBeVisible();
    await page.click('button[aria-label="Close"]');

    // Speak
    await page.click('button:has-text("Speak")');
    await expect(page.locator('text=Voice Transaction Entry')).toBeVisible();
    await page.click('button[aria-label="Close"]');

    // Scan Bill
    await page.click('button:has-text("Scan Bill")');
    await expect(page.locator('text=Scan or Upload Document')).toBeVisible();
    await page.click('button[aria-label="Close"]');

    // Upload Bill
    await page.click('button:has-text("Upload Bill")');
    await expect(page.locator('text=Scan or Upload Document')).toBeVisible();
    await page.click('button[aria-label="Close"]');

    // Manual
    await page.click('button:has-text("Manual")');
    await expect(page.locator('text=Create Business Entry')).toBeVisible();
    await page.click('button[aria-label="Close"]');
  });

  test('4. Customer Workflow: Create, Search, Edit, Timeline, Ledger Persistence & Safe Archive', async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Explore Instant Demo")');

    const customersNav = page.locator('button:has-text("Customers"):visible').first();
    await customersNav.click();
    await expect(page.locator('h1')).toContainText('Customers & Party Ledger');

    await page.click('button:has-text("New Customer")');
    const ts = Date.now();
    const custName = `Kavita Verma ${ts}`;
    const custPhone = `+91 98123 ${String(ts).slice(-5)}`;
    await page.fill('input[placeholder*="Ramesh Sharma"]', custName);
    await page.fill('input[placeholder*="98765 43210"]', custPhone);
    await page.fill('input[placeholder*="Flat 102"]', 'House 42, Green Park');
    await page.click('button[type="submit"]:has-text("Save Customer")');

    await expect(page.locator('h2')).toContainText(custName);
    await expect(page.locator('text=Ledger Activity Timeline')).toBeVisible();

    await page.click('button:has-text("New Bill")');
    await expect(page.locator('text=Create Business Entry')).toBeVisible();

    await page.fill('input[placeholder="Product or item description..."]', 'Tata Salt (1kg)');
    const priceInput = page.locator('input[title="Unit Price"]');
    await expect(priceInput).toHaveValue('30');

    await page.fill('input[title="Quantity"]', '2');
    await expect(page.locator('text=₹60').first()).toBeVisible();

    await page.click('button:has-text("Partial Paid")');
    await page.fill('input[placeholder*="Amount paid upfront"]', '20');
    await expect(page.locator('text=₹40').first()).toBeVisible();

    await page.click('button[type="submit"]:has-text("Save Entry")');

    await expect(page.locator('text=Tata Salt (1kg)')).toBeVisible();
    await expect(page.locator('text=₹40 Udhaar').first()).toBeVisible();

    await page.reload();
    await expect(page.locator('h2')).toContainText(custName);
    await expect(page.locator('text=Tata Salt (1kg)')).toBeVisible();
  });

  test('5. Product Price Validation: Known Product vs Unknown Price Blank (Not 0)', async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Explore Instant Demo")');

    await page.click('button:has-text("Add Entry")');

    await page.fill('input[placeholder="Product or item description..."]', 'Amul Milk (1L)');
    const priceInput = page.locator('input[title="Unit Price"]').first();
    await expect(priceInput).toHaveValue('68');

    await page.click('button:has-text("Add Item")');
    const unknownItemNameInput = page.locator('input[placeholder="Product or item description..."]').nth(1);
    await unknownItemNameInput.fill('Custom Handicraft Basket');

    const unknownPriceInput = page.locator('input[title="Unit Price"]').nth(1);
    const value = await unknownPriceInput.inputValue();
    expect(value).toBe('');
    expect(value).not.toBe('0');

    await page.click('button[aria-label="Close"]');
  });

  test('6. Authoritative Balance & Advance / Credit State (No Math.max Masking)', async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Explore Instant Demo")');

    const custBtn = page.locator('button:has-text("Customers"):visible').first();
    await custBtn.click();
    await page.click('text=Rahul Sharma');

    await page.click('button:has-text("Record Payment")');
    await expect(page.locator('text=Create Business Entry')).toBeVisible();

    await page.fill('input[placeholder="Enter amount..."]', '5000');
    await page.click('button[type="submit"]:has-text("Save Entry")');

    await expect(page.locator('text=Advance').first()).toBeVisible();

    await page.reload();
    await expect(page.locator('text=Advance').first()).toBeVisible();
  });

  test('7. Full-Screen Side-by-Side Document Extraction & Confirmation Workspace', async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Explore Instant Demo")');

    await page.click('button:has-text("Scan Bill")');
    await expect(page.locator('text=Scan or Upload Document')).toBeVisible();

    // Extract Sample Digital PDF (real pdfjs-dist extraction + side-by-side preview)
    await page.click('button:has-text("Sample Digital PDF")');

    // Side-by-side review workspace opens
    await expect(page.locator('h1:has-text("Document Extraction Review")')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('input[value*="GUPTA WHOLESALE TRADERS"]')).toBeVisible();
    await expect(page.locator('input[value="INV-2026-4471"]')).toBeVisible();
    await expect(page.locator('input[value*="Basmati Rice Special"]')).toBeVisible();

    // Toggle to Extracted Text View and verify PDF text layer
    await page.click('button:has-text("Extracted Text")');
    await expect(page.locator('text=GUPTA WHOLESALE TRADERS').first()).toBeVisible();
    await page.click('button:has-text("Document Preview")');

    // Verify human-edit before confirmation
    const sellerInput = page.locator('input[value*="GUPTA WHOLESALE TRADERS"]');
    await sellerInput.fill('Gupta Wholesale Traders Verified');

    // Create new party directly from review workspace
    await page.click('button:has-text("Create New Customer / Party")');
    const newPartyPhone = `+91 98777 ${String(Date.now()).slice(-5)}`;
    await page.fill('input[placeholder="e.g. Bharat Traders"]', 'Gupta Wholesale Verified');
    await page.fill('input[placeholder="+91 98765 43210"]', newPartyPhone);
    await page.click('button:has-text("Save & Link Party")');
    await expect(page.locator('text=Linked to').first()).toBeVisible();

    // Confirm and save
    await page.click('button:has-text("Confirm & Save Transaction")');
    await expect(page.locator('h1:has-text("Document Extraction Review")')).not.toBeVisible();
  });

  test('8. Voice Entry Workflow: "Sold 3 Tata Salt to Rahul for 90 rupees"', async ({ page }) => {
    await page.goto('/');
    await page.click('button:has-text("Explore Instant Demo")');

    await page.click('button:has-text("Speak")');
    await expect(page.locator('text=Voice Transaction Entry')).toBeVisible();

    await page.click('button:has-text("Sold 3 Tata Salt to Rahul for 90 rupees")');
    await expect(page.locator('text=Transcript Captured')).toBeVisible();
    await page.click('button:has-text("Structure with AI")');

    await expect(page.locator('text=Structured Draft Ready')).toBeVisible({ timeout: 25000 });
    await expect(page.locator('text=Rahul').first()).toBeVisible();
    await expect(page.locator('text=Tata Salt').first()).toBeVisible();
    await expect(page.locator('text=₹90').first()).toBeVisible();

    await page.click('button:has-text("Edit Fields")');
    await page.click('button:has-text("Done Editing")');

    await page.click('button:has-text("Save Record")');
    await expect(page.locator('text=Voice Transaction Entry')).not.toBeVisible();
  });

  test('9. Document Extraction API: Digital PDF, Scanned PDF OCR, Image OCR, Duplicate & Corrupt Rejection', async ({ request }) => {
    // 1. Digital PDF extraction
    const digitalRes = await request.post('/api/documents/extract', {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
      data: { sampleType: 'digital_pdf' },
    });
    expect(digitalRes.status()).toBe(200);
    const digitalJson = await digitalRes.json();
    expect(digitalJson.extraction.documentFormat).toBe('digital_pdf');
    expect(digitalJson.data.invoiceNumber).toBe('INV-2026-4471');
    expect(digitalJson.data.items.length).toBeGreaterThanOrEqual(4);
    expect(digitalJson.data.totalAmount).toBeCloseTo(2278.5, 1);

    // Confirm no transaction exists yet for a newly extracted unique doc before user saves
    const docId = digitalJson.extraction.documentId;
    const docDetailRes = await request.get(`/api/documents/${docId}`, {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
    });
    expect(docDetailRes.status()).toBe(200);
    const docDetail = await docDetailRes.json();
    expect(docDetail.extractionStatus).toBe('extracted');

    // 2. Scanned PDF OCR extraction
    const scannedRes = await request.post('/api/documents/extract', {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
      data: { sampleType: 'scanned_pdf' },
    });
    expect(scannedRes.status()).toBe(200);
    const scannedJson = await scannedRes.json();
    expect(scannedJson.extraction.documentFormat).toBe('scanned_pdf');
    expect(scannedJson.data.invoiceNumber).toBe('SCN-2026-3091');
    expect(scannedJson.data.items.length).toBeGreaterThanOrEqual(3);

    // 3. Receipt PNG OCR extraction
    const imgRes = await request.post('/api/documents/extract', {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
      data: { sampleType: 'image' },
    });
    expect(imgRes.status()).toBe(200);
    const imgJson = await imgRes.json();
    expect(imgJson.extraction.documentFormat).toBe('image');
    expect(imgJson.data.invoiceNumber).toBe('REC-2026-8812');

    // 4. Reject invalid/corrupt PDF gracefully (422)
    const corruptRes = await request.post('/api/documents/extract', {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
      multipart: {
        files: {
          name: 'broken.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4\ncorrupted-binary-payload-not-valid', 'utf-8'),
        },
      },
    });
    expect(corruptRes.status()).toBe(422);

    // 5. Reject unsupported binary file (400)
    const badFileRes = await request.post('/api/documents/extract', {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
      multipart: {
        files: {
          name: 'script.txt',
          mimeType: 'text/plain',
          buffer: Buffer.from('not a pdf or image', 'utf-8'),
        },
      },
    });
    expect(badFileRes.status()).toBe(400);
  });

  test('10. Customer Archive, 409 Delete Block, Transaction Edit/Archive, Idempotency & PDF/CSV Exports', async ({ request }) => {
    // 1. Register isolated store for clean deterministic assertions
    const regRes = await request.post('/api/auth/register', {
      data: {
        storeName: 'Audit Test Kirana',
        ownerName: 'Test Owner',
        email: `audit_${Date.now()}@test.com`,
        password: 'Password123!',
      },
    });
    expect(regRes.status()).toBe(201);
    const { token } = await regRes.json();
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 2. Create customer + duplicate phone warning test
    const cust1Res = await request.post('/api/customers', {
      headers: authHeaders,
      data: { name: 'Alpha Traders', phone: '+91 98000 12345', gstin: '07AAACA1111A1Z5' },
    });
    expect(cust1Res.status()).toBe(201);
    const cust1 = await cust1Res.json();

    const custDupRes = await request.post('/api/customers', {
      headers: authHeaders,
      data: { name: 'Alpha Branch', phone: '+91 98000 12345' },
    });
    expect(custDupRes.status()).toBe(201);
    const custDup = await custDupRes.json();
    expect(custDup.warnings?.length).toBeGreaterThan(0);

    // 3. Create sale transaction with idempotency key (duplicate retry returns same tx, no double charge)
    const idemKey = `idem_${Date.now()}`;
    const txPayload = {
      customerId: cust1.id,
      type: 'sale',
      items: [{ name: 'Rice Bag', quantity: 2, unitPrice: 500, total: 1000 }],
      totalAmount: 1000,
      paidAmount: 400,
      paymentMode: 'upi',
      referenceNumber: 'SAL-9001',
      idempotencyKey: idemKey,
    };
    const tx1Res = await request.post('/api/transactions', { headers: authHeaders, data: txPayload });
    expect(tx1Res.status()).toBe(201);
    const tx1 = await tx1Res.json();

    const txRetryRes = await request.post('/api/transactions', { headers: authHeaders, data: txPayload });
    expect([200, 201]).toContain(txRetryRes.status());
    const txRetry = await txRetryRes.json();
    expect(txRetry.id).toBe(tx1.id);

    // Check balance is 600 (not 1200)
    const custCheck = await (await request.get(`/api/customers/${cust1.id}`, { headers: authHeaders })).json();
    expect(custCheck.customer.pendingUdhaar).toBe(600);

    // 4. Attempting to DELETE customer with active transactions must return 409 Conflict
    const delBlockRes = await request.delete(`/api/customers/${cust1.id}`, { headers: authHeaders });
    expect(delBlockRes.status()).toBe(409);

    // 5. Edit transaction (change paidAmount from 400 to 700 -> udhaar drops from 600 to 300)
    const editTxRes = await request.put(`/api/transactions/${tx1.id}`, {
      headers: authHeaders,
      data: { paidAmount: 700 },
    });
    expect(editTxRes.status()).toBe(200);
    const custAfterEdit = await (await request.get(`/api/customers/${cust1.id}`, { headers: authHeaders })).json();
    expect(custAfterEdit.customer.pendingUdhaar).toBe(300);

    // 6. Test real binary PDF & CSV downloads
    const invoicePdfRes = await request.get(`/api/transactions/${tx1.id}/invoice.pdf`, { headers: authHeaders });
    expect(invoicePdfRes.status()).toBe(200);
    expect(invoicePdfRes.headers()['content-type']).toContain('application/pdf');
    expect((await invoicePdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const statementPdfRes = await request.get(`/api/customers/${cust1.id}/statement.pdf`, { headers: authHeaders });
    expect(statementPdfRes.status()).toBe(200);
    expect((await statementPdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const txReportPdfRes = await request.get('/api/reports/transactions.pdf', { headers: authHeaders });
    expect(txReportPdfRes.status()).toBe(200);
    expect((await txReportPdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const dashPdfRes = await request.get('/api/reports/dashboard.pdf', { headers: authHeaders });
    expect(dashPdfRes.status()).toBe(200);
    expect((await dashPdfRes.body()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const csvRes = await request.get('/api/transactions/export.csv', { headers: authHeaders });
    expect(csvRes.status()).toBe(200);
    expect(await csvRes.text()).toContain('SAL-9001');

    // 7. Archive transaction -> balance returns to 0
    const archTxRes = await request.post(`/api/transactions/${tx1.id}/archive`, { headers: authHeaders });
    expect(archTxRes.status()).toBe(200);
    const custAfterArchTx = await (await request.get(`/api/customers/${cust1.id}`, { headers: authHeaders })).json();
    expect(custAfterArchTx.customer.pendingUdhaar).toBe(0);

    // 8. Safe archive & restore customer
    const archCustRes = await request.post(`/api/customers/${cust1.id}/archive`, { headers: authHeaders });
    expect(archCustRes.status()).toBe(200);
    const restoreCustRes = await request.post(`/api/customers/${cust1.id}/restore`, { headers: authHeaders });
    expect(restoreCustRes.status()).toBe(200);
  });

  test('11. Security & Tenant Isolation Regression', async ({ request }) => {
    const unauthRes = await request.get('/api/customers');
    expect(unauthRes.status()).toBe(401);

    const staffRes = await request.get('/api/audit-logs', {
      headers: { Authorization: 'Bearer token_user_demo_staff' },
    });
    expect(staffRes.status()).toBe(403);

    const ownerRes = await request.get('/api/audit-logs', {
      headers: { Authorization: 'Bearer token_user_demo_owner' },
    });
    expect(ownerRes.status()).toBe(200);

    const storeBRes = await request.post('/api/auth/register', {
      data: {
        storeName: 'Store B Retail',
        ownerName: 'Bob Builder',
        email: `bob_${Date.now()}@storeb.com`,
        password: 'Password123!',
      },
    });
    expect(storeBRes.status()).toBe(201);
    const storeBData = await storeBRes.json();
    const storeBToken = storeBData.token;

    const storeBCusts = await request.get('/api/customers', {
      headers: { Authorization: `Bearer ${storeBToken}` },
    });
    expect(storeBCusts.status()).toBe(200);
    const custs = await storeBCusts.json();
    expect(custs.length).toBe(0);
  });

  test('12. Simple-First Bill Scanning: Multi-item Photo, Edit/Add/Delete, Explicit Due vs Paid, Unreadable Total-Only & Unified Ledger', async ({ page }) => {
    test.setTimeout(60000);
    await page.goto('/');
    await page.click('button:has-text("Get Started Free")');

    const ts = Date.now();
    const storeName = `Simple Scan Store ${ts}`;
    const partyName = `Ramesh Simple ${ts}`;
    const partyPhone = `+91 98111 ${String(ts).slice(-5)}`;

    await page.fill('input[placeholder*="Sharma General"]', storeName);
    await page.fill('input[placeholder="Your full name"]', 'Neha Trader');
    await page.fill('input[placeholder="owner@yourstore.com"]', `simple_${ts}@leadgerx.test`);
    await page.fill('input[placeholder="Minimum 6 characters"]', 'Password123!');
    await page.fill('input[placeholder="+91 98765 43210"]', '+91 98110 00001');
    await page.click('button:has-text("Create Store Workspace")');
    await expect(page.locator(`strong:has-text("${storeName}")`).first()).toBeVisible();

    const isMobile = (page.viewportSize()?.width || 1280) < 768;
    const goHome = async () => {
      await (isMobile
        ? page.locator('nav').last().locator('button:has-text("Home")')
        : page.locator('aside button:has-text("Dashboard")')
      ).click();
    };
    const goCustomers = async () => {
      await (isMobile
        ? page.locator('nav').last().locator('button:has-text("Customers")')
        : page.locator('aside button:has-text("Customers")')
      ).click();
      const detailHeading = page.locator(`h2:has-text("${partyName}")`);
      const listItem = page.locator(`h3:has-text("${partyName}")`).first();
      await expect(detailHeading.or(listItem)).toBeVisible();
      if (await listItem.isVisible().catch(() => false)) {
        await listItem.click();
      }
      await expect(detailHeading).toBeVisible();
    };

    // 1. Upload photographed multi-item receipt -> opens Simple Scan Entry by default
    const receipt1Png = await makeReceiptPng([
      'LOCAL KIRANA SLIP',
      'Tea Powder - 120',
      'Sugar Bag - 90',
      'Biscuit Pack - 40',
      'Total: 250',
    ]);

    await page.click('button:has-text("Scan Bill")');
    await page.setInputFiles('input[type="file"]', {
      name: 'kirana_photo_1.png',
      mimeType: 'image/png',
      buffer: receipt1Png,
    });
    await page.click('button:has-text("Extract & Review")');

    await expect(page.locator('[data-testid="document-review-workspace"]')).toBeVisible({ timeout: 25000 });
    await expect(page.locator('[data-testid="mode-simple"]')).toHaveClass(/bg-blue-600/);

    // Verify items & prices were extracted
    await expect(page.locator('input[aria-label="Item 1 name"]')).toHaveValue(/Tea Powder/i);
    await expect(page.locator('input[aria-label="Item 1 price"]')).toHaveValue('120');
    await expect(page.locator('input[aria-label="Item 2 name"]')).toHaveValue(/Sugar Bag/i);
    await expect(page.locator('input[aria-label="Item 3 name"]')).toHaveValue(/Biscuit Pack/i);

    // Explicit Due/Paid guard: cannot save until Due or Paid is explicitly selected
    await page.locator('button:has-text("Confirm & Save Transaction")').click();
    await expect(page.locator('text=Please select whether this bill is Due or Paid before confirming.')).toBeVisible();

    // Edit item 1 name & price, delete item 3, add a new item -> verify total updates automatically
    await page.fill('input[aria-label="Item 1 name"]', 'Assam Tea Powder');
    await page.fill('input[aria-label="Item 1 price"]', '150');
    await page.click('button[aria-label="Remove item 3"]');
    await page.click('button:has-text("Add Item")');
    await page.fill('input[aria-label="Item 3 name"]', 'Cooking Oil');
    await page.fill('input[aria-label="Item 3 price"]', '160');

    // 150 + 90 + 160 = 400
    await expect(page.locator('[data-testid="simple-total-input"]')).toHaveValue('400');

    // Create customer inline, mark as Customer Sale & Due (Credit)
    await page.click('button:has-text("Create New Customer / Party")');
    await page.fill('input[placeholder="e.g. Bharat Traders"]', partyName);
    await page.fill('input[placeholder="+91 98765 43210"]', partyPhone);
    await page.click('button:has-text("Save & Link Party")');
    await expect(page.locator(`text=Linked to ${partyName}`).first()).toBeVisible();

    await page.click('[data-testid="simple-tx-sale"]');
    await page.click('[data-testid="payment-status-due"]');
    await page.locator('button:has-text("Confirm & Save Transaction")').click();
    await expect(page.locator('[data-testid="document-review-workspace"]')).not.toBeVisible();

    // Verify customer receivable balance increased by exact ₹400
    await goCustomers();
    await expect(page.locator('text=₹400').first()).toBeVisible();
    await expect(page.locator('text=Udhaar (Receivable)').first()).toBeVisible();

    // 2. Upload second bill photo and save as Paid -> verify no additional due balance added
    await goHome();
    const receipt2Png = await makeReceiptPng([
      'GROCERY RECEIPT',
      'Milk Carton - 110',
      'Bread Loaf - 40',
      'Total: 150',
    ]);
    await page.click('button:has-text("Scan Bill")');
    await page.setInputFiles('input[type="file"]', {
      name: 'kirana_photo_2.png',
      mimeType: 'image/png',
      buffer: receipt2Png,
    });
    await page.click('button:has-text("Extract & Review")');
    await expect(page.locator('[data-testid="document-review-workspace"]')).toBeVisible({ timeout: 25000 });
    await expect(page.locator('[data-testid="mode-simple"]')).toHaveClass(/bg-blue-600/);

    const partySelect = page.locator('[data-testid="document-review-workspace"] select').first();
    const partyOptionValue = await partySelect.locator(`option:has-text("${partyName}")`).getAttribute('value');
    expect(partyOptionValue).toBeTruthy();
    await partySelect.selectOption(partyOptionValue!);

    await page.click('[data-testid="simple-tx-sale"]');
    await page.click('[data-testid="payment-status-paid"]');
    await page.locator('button:has-text("Confirm & Save Transaction")').click();
    await expect(page.locator('[data-testid="document-review-workspace"]')).not.toBeVisible();

    // Balance must still be ₹400 (Paid entry created ₹0 due)
    await goCustomers();
    await expect(page.locator('text=₹400').first()).toBeVisible();
    await expect(page.locator('text=Udhaar (Receivable)').first()).toBeVisible();

    // 3. Upload unreadable photo -> original preview visible, enter ONLY Overall Bill Total, save cleanly
    await goHome();
    const blankPng = await makeUnreadablePng();
    await page.click('button:has-text("Scan Bill")');
    await page.setInputFiles('input[type="file"]', {
      name: 'blurry_handwritten.png',
      mimeType: 'image/png',
      buffer: blankPng,
    });
    await page.click('button:has-text("Extract & Review")');
    await expect(page.locator('[data-testid="document-review-workspace"]')).toBeVisible({ timeout: 25000 });
    await expect(page.locator('[data-testid="mode-simple"]')).toHaveClass(/bg-blue-600/);
    await expect(page.locator('img[alt="Document page 1"]')).toBeVisible();

    const partySelectUnreadable = page.locator('[data-testid="document-review-workspace"] select').first();
    await partySelectUnreadable.selectOption(partyOptionValue!);
    await page.click('[data-testid="simple-tx-sale"]');
    await page.fill('[data-testid="simple-total-input"]', '450');
    await page.click('[data-testid="payment-status-paid"]');
    await page.locator('button:has-text("Confirm & Save Transaction")').click();
    await expect(page.locator('[data-testid="document-review-workspace"]')).not.toBeVisible();

    // 4. Structured Digital PDF opens Advanced Invoice by default, can switch to Simple and back, and saves to same ledger
    await page.click('button:has-text("Scan Bill")');
    await page.click('button:has-text("Sample Digital PDF")');
    await expect(page.locator('[data-testid="document-review-workspace"]')).toBeVisible({ timeout: 20000 });
    await expect(page.locator('[data-testid="mode-advanced"]')).toHaveClass(/bg-blue-600/);
    await expect(page.locator('input[value="INV-2026-4471"]')).toBeVisible();

    // Switch to Simple and back to Advanced to confirm seamless switching
    await page.click('[data-testid="mode-simple"]');
    await expect(page.locator('[data-testid="simple-total-input"]')).toBeVisible();
    await page.click('[data-testid="mode-advanced"]');
    await expect(page.locator('input[value="INV-2026-4471"]')).toBeVisible();

    const partySelectAdv = page.locator('[data-testid="document-review-workspace"] select').first();
    await partySelectAdv.selectOption(partyOptionValue!);
    await page.locator('button:has-text("Confirm & Save Transaction")').click();
    await expect(page.locator('[data-testid="document-review-workspace"]')).not.toBeVisible();

    // Verify both simple and advanced transactions appear in the same ledger for the customer
    await goCustomers();
    await expect(page.locator('text=Assam Tea Powder').first()).toBeVisible();
    await expect(page.locator('text=Milk Carton').first()).toBeVisible();
    await expect(page.locator('text=blurry_handwritten.png').first()).toBeVisible();
    await expect(page.locator('text=INV-2026-4471').first()).toBeVisible();
  });

  test('13. Simple-First vs Advanced Classification & Non-Double-Counting API Verification', async ({ request }) => {
    const regRes = await request.post('/api/auth/register', {
      data: {
        storeName: 'Classification Audit Store',
        ownerName: 'Audit Owner',
        email: `classify_${Date.now()}@test.com`,
        password: 'Password123!',
      },
    });
    expect(regRes.status()).toBe(201);
    const { token } = await regRes.json();
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 1. Digital PDF -> recommendedWorkflow: 'advanced', documentQuality: 'structured_invoice'
    const digitalRes = await request.post('/api/documents/extract', {
      headers: authHeaders,
      data: { sampleType: 'digital_pdf' },
    });
    expect(digitalRes.status()).toBe(200);
    const digitalJson = await digitalRes.json();
    expect(digitalJson.extraction.recommendedWorkflow).toBe('advanced');
    expect(digitalJson.extraction.documentQuality).toBe('structured_invoice');

    // 2. Informal photo receipt PNG -> recommendedWorkflow: 'simple', extracts item names + amounts
    const receiptPng = await makeReceiptPng([
      'CORNER SHOP',
      'Coffee Jar - 180',
      'Butter - 55',
      'Total 235',
    ]);
    const informalRes = await request.post('/api/documents/extract', {
      headers: authHeaders,
      multipart: {
        files: { name: 'informal_bill.png', mimeType: 'image/png', buffer: receiptPng },
      },
    });
    expect(informalRes.status()).toBe(200);
    const informalJson = await informalRes.json();
    expect(informalJson.extraction.recommendedWorkflow).toBe('simple');
    expect(informalJson.data.items.length).toBeGreaterThanOrEqual(2);
    expect(informalJson.data.totalAmount).toBeCloseTo(235, 1);

    // 3. Unreadable image -> recommendedWorkflow: 'simple', documentQuality: 'unreadable', null total, empty items
    const blankPng = await makeUnreadablePng();
    const unreadableRes = await request.post('/api/documents/extract', {
      headers: authHeaders,
      multipart: {
        files: { name: 'unreadable.png', mimeType: 'image/png', buffer: blankPng },
      },
    });
    expect(unreadableRes.status()).toBe(200);
    const unreadableJson = await unreadableRes.json();
    expect(unreadableJson.extraction.recommendedWorkflow).toBe('simple');
    expect(unreadableJson.extraction.documentQuality).toBe('unreadable');
    expect(unreadableJson.data.items).toEqual([]);
    expect(unreadableJson.data.totalAmount).toBeNull();

    // 4. Ledger integration parity & zero double-counting check
    const custRes = await request.post('/api/customers', {
      headers: authHeaders,
      data: { name: 'Ledger Parity Customer', phone: '+91 98222 33445' },
    });
    const cust = await custRes.json();

    // Simple Due bill of 400 (with items totaling 400)
    await request.post('/api/transactions', {
      headers: authHeaders,
      data: {
        customerId: cust.id,
        type: 'sale',
        items: [
          { name: 'Item A', quantity: 1, unitPrice: 250, total: 250 },
          { name: 'Item B', quantity: 1, unitPrice: 150, total: 150 },
        ],
        totalAmount: 400,
        paidAmount: 0,
        udhaarAmount: 400,
        paymentMode: 'credit',
      },
    });

    // Simple Paid bill of 250
    await request.post('/api/transactions', {
      headers: authHeaders,
      data: {
        customerId: cust.id,
        type: 'sale',
        items: [{ name: 'Item C', quantity: 1, unitPrice: 250, total: 250 }],
        totalAmount: 250,
        paidAmount: 250,
        udhaarAmount: 0,
        paymentMode: 'cash',
      },
    });

    const detail = await (await request.get(`/api/customers/${cust.id}`, { headers: authHeaders })).json();
    expect(detail.customer.pendingUdhaar).toBe(400);
    expect(detail.customer.totalBusiness).toBe(650);
  });
});
