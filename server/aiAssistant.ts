import { GoogleGenAI } from '@google/genai';
import { db, fromPaise } from './db.ts';

let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI | null {
  if (!aiClient && process.env.GEMINI_API_KEY) {
    aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return aiClient;
}

export interface LedgerAskResponse {
  answer: string;
  aiConfigured: boolean;
  source: 'gemini-helium' | 'ledger-facts-only';
  notice?: string;
  highlights: { label: string; value: string }[];
  relatedCustomers: { id: string; name: string; pendingUdhaar: number }[];
  itemSummary?: { name: string; quantity: number; totalAmount: number }[];
}

export async function askLedgerAI(params: {
  storeId: string;
  storeName: string;
  question: string;
  customerId?: string;
}): Promise<LedgerAskResponse> {
  const { storeId, storeName, question, customerId } = params;
  const cleanQ = question.trim();

  if (customerId) {
    const party = db
      .prepare('SELECT * FROM parties WHERE id = ? AND store_id = ?')
      .get(customerId, storeId) as any;

    if (!party) {
      throw new Error('Customer not found in this store.');
    }

    const txRows = db
      .prepare(
        `SELECT * FROM transactions
         WHERE store_id = ? AND party_id = ? AND is_archived = 0
         ORDER BY datetime(date) DESC, datetime(created_at) DESC
         LIMIT 50`
      )
      .all(storeId, customerId) as any[];

    const itemMap = new Map<string, { name: string; quantity: number; totalPaise: number }>();
    const compactTxs: any[] = [];
    let totalSalesPaise = 0;
    let totalPaidPaise = 0;
    let lastPaymentDate: string | null = null;
    let lastPaymentPaise = 0;

    for (const tx of txRows) {
      const items = db
        .prepare('SELECT name, quantity_milli, line_total_paise FROM transaction_items WHERE transaction_id = ?')
        .all(tx.id) as any[];

      const mappedItems = items.map((it) => {
        const qty = (Number(it.quantity_milli) || 0) / 1000 || 1;
        const totP = Number(it.line_total_paise) || 0;
        const key = String(it.name || '').trim().toLowerCase();
        if (key) {
          const prev = itemMap.get(key) || { name: String(it.name).trim(), quantity: 0, totalPaise: 0 };
          prev.quantity += qty;
          prev.totalPaise += totP;
          itemMap.set(key, prev);
        }
        return {
          name: it.name,
          quantity: qty,
          total: fromPaise(totP),
        };
      });

      if (tx.type === 'sale') totalSalesPaise += Number(tx.total_paise) || 0;
      if (tx.type === 'payment' || tx.type === 'payment_received') {
        totalPaidPaise += Number(tx.paid_paise) || 0;
        if (!lastPaymentDate) {
          lastPaymentDate = tx.date;
          lastPaymentPaise = Number(tx.paid_paise) || 0;
        }
      } else if (Number(tx.paid_paise) > 0) {
        totalPaidPaise += Number(tx.paid_paise) || 0;
      }

      compactTxs.push({
        date: String(tx.date || '').slice(0, 10),
        type: tx.type,
        ref: tx.reference_number,
        total: fromPaise(tx.total_paise),
        paid: fromPaise(tx.paid_paise),
        udhaar: fromPaise(tx.udhaar_paise),
        paymentMethod: tx.payment_method,
        notes: tx.notes || null,
        items: mappedItems,
      });
    }

    const pendingUdhaar = fromPaise(party.net_balance_paise);
    const itemSummary = Array.from(itemMap.values())
      .sort((a, b) => b.totalPaise - a.totalPaise)
      .slice(0, 15)
      .map((i) => ({
        name: i.name,
        quantity: Number(i.quantity.toFixed(2)),
        totalAmount: fromPaise(i.totalPaise),
      }));

    const highlights = [
      {
        label: pendingUdhaar > 0 ? 'Pending Udhaar' : pendingUdhaar < 0 ? 'Advance Credit' : 'Balance',
        value: `₹${Math.abs(pendingUdhaar).toLocaleString('en-IN')}`,
      },
      { label: 'Total Business', value: `₹${fromPaise(totalSalesPaise).toLocaleString('en-IN')}` },
      { label: 'Total Paid', value: `₹${fromPaise(totalPaidPaise).toLocaleString('en-IN')}` },
      { label: 'Entries', value: String(txRows.length) },
    ];

    const ai = getAiClient();
    if (!ai) {
      const topItemsLine =
        itemSummary.length > 0
          ? itemSummary
              .slice(0, 5)
              .map((i) => `${i.name} (${i.quantity}×, ₹${i.totalAmount.toLocaleString('en-IN')})`)
              .join(', ')
          : 'No line items recorded yet.';
      return {
        answer:
          `${party.name} currently has ` +
          (pendingUdhaar > 0
            ? `₹${pendingUdhaar.toLocaleString('en-IN')} pending Udhaar.`
            : pendingUdhaar < 0
            ? `₹${Math.abs(pendingUdhaar).toLocaleString('en-IN')} advance credit.`
            : `no pending dues (settled).`) +
          ` Total recorded bills: ₹${fromPaise(totalSalesPaise).toLocaleString('en-IN')} across ${txRows.length} entries. ` +
          (lastPaymentDate
            ? `Last payment: ₹${fromPaise(lastPaymentPaise).toLocaleString('en-IN')} on ${String(lastPaymentDate).slice(0, 10)}. `
            : '') +
          `Items bought: ${topItemsLine}`,
        aiConfigured: false,
        source: 'ledger-facts-only',
        notice: 'Live Gemini answers need a GEMINI_API_KEY in Settings > Secrets. Showing direct totals from your SQLite ledger.',
        highlights,
        relatedCustomers: [{ id: party.id, name: party.name, pendingUdhaar }],
        itemSummary,
      };
    }

    const contextPayload = {
      storeName,
      customer: {
        name: party.name,
        phone: party.phone || null,
        pendingUdhaar,
        totalSales: fromPaise(totalSalesPaise),
        totalPaid: fromPaise(totalPaidPaise),
        lastPaymentDate: lastPaymentDate ? String(lastPaymentDate).slice(0, 10) : null,
        lastPaymentAmount: fromPaise(lastPaymentPaise),
        entryCount: txRows.length,
      },
      itemSummary,
      recentTransactions: compactTxs.slice(0, 25),
    };

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are Khata AI, a concise, helpful assistant embedded inside a local shopkeeper's ledger app ("${storeName}").
Answer strictly using the JSON ledger records provided. NEVER invent amounts, dates, or items not in the records.
Respond in the same language style as the user's question (English by default; Hindi or Hinglish if the user asks in Hindi/Hinglish).
Keep answers short, warm, and scannable (2-5 concise sentences or a tiny bullet list). Use ₹ with Indian formatting.`,
      input: `Question about customer "${party.name}": ${cleanQ}\n\nLedger data:\n${JSON.stringify(contextPayload)}`,
      store: false,
    });

    const out = interaction.output_text?.trim();
    if (!out) {
      throw new Error('AI returned an empty response. Please retry.');
    }

    return {
      answer: out,
      aiConfigured: true,
      source: 'gemini-helium',
      highlights,
      relatedCustomers: [{ id: party.id, name: party.name, pendingUdhaar }],
      itemSummary,
    };
  }

  // Shop-wide query across all customers & recent transactions
  const allParties = db
    .prepare('SELECT id, name, phone, net_balance_paise, total_sales_paise, last_transaction_at FROM parties WHERE store_id = ? AND is_archived = 0')
    .all(storeId) as any[];

  const debtors = allParties
    .filter((p) => Number(p.net_balance_paise) > 0)
    .sort((a, b) => Number(b.net_balance_paise) - Number(a.net_balance_paise));

  const totalUdhaarPaise = debtors.reduce((s, p) => s + Number(p.net_balance_paise), 0);

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const weekAgoIso = new Date(now.getTime() - 7 * 86400000).toISOString();

  const recentTxs = db
    .prepare(
      `SELECT id, party_id, party_name, type, total_paise, paid_paise, udhaar_paise, payment_method, date, notes
       FROM transactions
       WHERE store_id = ? AND is_archived = 0
       ORDER BY datetime(date) DESC, datetime(created_at) DESC
       LIMIT 60`
    )
    .all(storeId) as any[];

  let todaySalesPaise = 0;
  let weekSalesPaise = 0;
  let weekPaidPaise = 0;

  for (const tx of recentTxs) {
    const txDate = String(tx.date || '');
    if (tx.type === 'sale') {
      if (txDate.startsWith(todayStr)) todaySalesPaise += Number(tx.total_paise) || 0;
      if (txDate >= weekAgoIso) weekSalesPaise += Number(tx.total_paise) || 0;
    }
    if (txDate >= weekAgoIso && Number(tx.paid_paise) > 0) {
      weekPaidPaise += Number(tx.paid_paise) || 0;
    }
  }

  const highlights = [
    { label: 'Total Udhaar', value: `₹${fromPaise(totalUdhaarPaise).toLocaleString('en-IN')}` },
    { label: 'People with Dues', value: String(debtors.length) },
    { label: 'Sales (7 Days)', value: `₹${fromPaise(weekSalesPaise).toLocaleString('en-IN')}` },
    { label: 'Collected (7d)', value: `₹${fromPaise(weekPaidPaise).toLocaleString('en-IN')}` },
  ];

  const relatedCustomers = debtors.slice(0, 5).map((p) => ({
    id: p.id,
    name: p.name,
    pendingUdhaar: fromPaise(p.net_balance_paise),
  }));

  const ai = getAiClient();
  if (!ai) {
    const topLine =
      debtors.length > 0
        ? debtors
            .slice(0, 3)
            .map((d) => `${d.name} (₹${fromPaise(d.net_balance_paise).toLocaleString('en-IN')})`)
            .join(', ')
        : 'No pending Udhaar right now.';
    return {
      answer:
        `Total pending Udhaar is ₹${fromPaise(totalUdhaarPaise).toLocaleString('en-IN')} across ${debtors.length} ${debtors.length === 1 ? 'person' : 'people'}. ` +
        `Top pending: ${topLine} Today's sales: ₹${fromPaise(todaySalesPaise).toLocaleString('en-IN')}. ` +
        `Past 7 days collected: ₹${fromPaise(weekPaidPaise).toLocaleString('en-IN')}.`,
      aiConfigured: false,
      source: 'ledger-facts-only',
      notice: 'Live Gemini answers need a GEMINI_API_KEY in Settings > Secrets. Showing direct totals from your SQLite ledger.',
      highlights,
      relatedCustomers,
    };
  }

  // Enrich top 25 recent transactions with items
  const txWithItems = recentTxs.slice(0, 25).map((tx) => {
    const items = db
      .prepare('SELECT name, quantity_milli, line_total_paise FROM transaction_items WHERE transaction_id = ?')
      .all(tx.id) as any[];
    return {
      date: String(tx.date || '').slice(0, 10),
      customer: tx.party_name,
      type: tx.type,
      total: fromPaise(tx.total_paise),
      paid: fromPaise(tx.paid_paise),
      udhaar: fromPaise(tx.udhaar_paise),
      items: items.map((it) => `${((Number(it.quantity_milli) || 1000) / 1000)}x ${it.name} (₹${fromPaise(it.line_total_paise)})`),
      notes: tx.notes || null,
    };
  });

  const shopContext = {
    storeName,
    today: todayStr,
    summary: {
      totalCustomers: allParties.length,
      peopleWithUdhaar: debtors.length,
      totalPendingUdhaar: fromPaise(totalUdhaarPaise),
      todaySales: fromPaise(todaySalesPaise),
      last7DaysSales: fromPaise(weekSalesPaise),
      last7DaysCollected: fromPaise(weekPaidPaise),
    },
    customers: allParties.slice(0, 60).map((p) => ({
      name: p.name,
      pendingUdhaar: fromPaise(p.net_balance_paise),
      totalBusiness: fromPaise(p.total_sales_paise),
    })),
    recentTransactions: txWithItems,
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: `You are Khata AI, a concise, accurate business notebook assistant for "${storeName}".
Answer strictly from the provided JSON ledger data. Never invent customers, dates, items, or numbers.
Match the user's language (English by default; Hindi or Hinglish if asked in Hindi/Hinglish).
Be direct, calm, and clear (2-5 short sentences or compact bullets). Format rupees as ₹.`,
    input: `Shopkeeper question: ${cleanQ}\n\nShop ledger data:\n${JSON.stringify(shopContext)}`,
    store: false,
  });

  const out = interaction.output_text?.trim();
  if (!out) {
    throw new Error('AI returned an empty response. Please retry.');
  }

  return {
    answer: out,
    aiConfigured: true,
    source: 'gemini-helium',
    highlights,
    relatedCustomers,
  };
}
