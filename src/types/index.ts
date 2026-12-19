export type UserRole = 'owner' | 'admin' | 'staff';

export interface User {
  id: string;
  storeId: string;
  name: string;
  email: string;
  role: UserRole;
  phone?: string;
  createdAt?: string;
}

export interface Store {
  id: string;
  name: string;
  tagline?: string;
  ownerId: string;
  businessType: 'kirana' | 'retail' | 'wholesale' | 'general' | 'other';
  phone: string;
  email: string;
  address: string;
  gstin?: string;
  currency: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface Customer {
  id: string;
  storeId: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  gstin?: string;
  totalBusiness: number; // authoritative total sales
  totalPurchases?: number;
  pendingUdhaar: number; // signed net balance: >0 receivable, <0 advance/payable
  receivableAmount?: number;
  payableAmount?: number;
  lastTransactionAt?: string;
  lastTransactionType?: string;
  totalTransactionsCount: number;
  notes?: string;
  isArchived?: boolean;
  warnings?: string[];
  createdAt: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export type TransactionType =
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

export type PaymentStatus = 'paid' | 'partial' | 'unpaid' | 'pending';

export interface LineItem {
  id: string;
  productId?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  taxRate?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  total: number;
}

export interface Transaction {
  id: string;
  storeId: string;
  customerId?: string;
  customerName?: string;
  documentId?: string;
  type: TransactionType;
  items: LineItem[];
  subtotal?: number;
  discountAmount?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  taxAmount?: number;
  totalAmount: number;
  paidAmount: number;
  udhaarAmount: number; // remaining unpaid credit
  balanceDelta?: number;
  paymentStatus?: PaymentStatus;
  paymentMode?: 'cash' | 'upi' | 'card' | 'credit' | 'bank_transfer' | string;
  billNumber?: string;
  dueDate?: string;
  description?: string;
  billImageUrl?: string;
  notes?: string;
  isArchived?: boolean;
  date: string;
  createdAt: string;
  createdBy: string;
}

export interface Product {
  id: string;
  storeId: string;
  name: string;
  category: string;
  unit: string; // kg, pc, litre, packet, box
  defaultPrice?: number;
  purchasePrice?: number;
  stockQuantity: number;
  minStockLevel?: number;
  barcode?: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  storeId: string;
  title: string;
  message: string;
  type: 'payment' | 'udhaar' | 'bill' | 'system' | 'stock';
  read: boolean;
  createdAt: string;
  link?: string;
}

export interface AuditLog {
  id: string;
  storeId: string;
  userId: string;
  userName: string;
  action: string;
  details: string;
  ip?: string;
  createdAt: string;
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
  supplier?: string | null;
  billNumber?: string | null;
  date?: string | null;
  notes?: string | null;
}

export interface PageTextInfo {
  pageNumber: number;
  method: 'pdf_text' | 'ocr' | 'svg_text';
  text: string;
  previewDataUrl?: string;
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
  aiConfigured?: boolean;
  rawText: string;
  pageTexts: PageTextInfo[];
  previewPages: string[];
  extracted: StructuredInvoiceData;
  warnings: ExtractionWarning[];
  duplicateWarning: DuplicateWarning;
  matchedParty: { id: string; name: string; phone: string; gstin?: string } | null;
  suggestedPrices?: Record<string, SuggestedItemPrice>;
}

export interface BillExtractionResult {
  supplier?: string;
  billNumber?: string;
  date?: string;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  subtotal: number;
  tax: number;
  totalAmount: number;
  confidence: number;
  notes?: string;
}

export interface VoiceParseResult {
  customerName?: string;
  type: TransactionType;
  items: {
    name: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }[];
  totalAmount: number;
  paidAmount: number;
  udhaarAmount: number;
  paymentMode?: string;
  confidence: number;
  rawTranscript: string;
}

export interface MonthlySeriesPoint {
  month: string;
  label: string;
  sales: number;
  purchases: number;
  expenses: number;
}

export interface ReportsSummary {
  totalSales: number;
  totalPurchases: number;
  totalExpenses: number;
  totalPaymentsReceived: number;
  totalPaymentsMade: number;
  totalReceivables: number;
  totalPayables: number;
  totalOutstandingUdhaar: number;
  customersWithUdhaarCount: number;
  salesCount: number;
  totalCustomersCount: number;
  monthlySeries: MonthlySeriesPoint[];
  outstandingParties: Customer[];
  recentTransactions: Transaction[];
}

export interface LedgerAskResponse {
  success: boolean;
  answer: string;
  aiConfigured: boolean;
  source: 'gemini-helium' | 'ledger-facts-only';
  notice?: string;
  highlights: { label: string; value: string }[];
  relatedCustomers: { id: string; name: string; pendingUdhaar: number }[];
  itemSummary?: { name: string; quantity: number; totalAmount: number }[];
}
