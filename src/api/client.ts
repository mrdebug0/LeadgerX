import {
  User,
  Store,
  Customer,
  PaginatedResult,
  Transaction,
  Product,
  AppNotification,
  AuditLog,
  ExtractionPipelineOutput,
  StructuredInvoiceData,
  VoiceParseResult,
  ReportsSummary,
  LedgerAskResponse,
} from '../types';

const TOKEN_KEY = 'leadgerx_auth_token';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

function resolveUrl(endpoint: string): string {
  return endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function removeStoredToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(resolveUrl(endpoint), {
    ...options,
    headers,
  });

  if (!response.ok) {
    let errorMsg = `Request failed (${response.status})`;
    try {
      const errorData = await response.json();
      errorMsg = errorData.error || errorData.message || errorMsg;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }

  return response.json();
}

async function downloadAuthenticatedBlob(endpoint: string, filename: string): Promise<void> {
  const token = getStoredToken();
  const headers = new Headers();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const response = await fetch(resolveUrl(endpoint), { headers });
  if (!response.ok) {
    let errorMsg = `Download failed (${response.status})`;
    try {
      const data = await response.json();
      errorMsg = data.error || errorMsg;
    } catch {
      // ignore
    }
    throw new Error(errorMsg);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export const api = {
  // Auth
  async login(email: string, password: string): Promise<{ token: string; user: User; store: Store }> {
    const data = await request<{ token: string; user: User; store: Store }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(data.token);
    return data;
  },

  async register(params: {
    storeName: string;
    businessType: string;
    ownerName: string;
    email: string;
    password: string;
    phone?: string;
  }): Promise<{ token: string; user: User; store: Store }> {
    const data = await request<{ token: string; user: User; store: Store }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    setStoredToken(data.token);
    return data;
  },

  async demoLogin(): Promise<{ token: string; user: User; store: Store }> {
    const data = await request<{ token: string; user: User; store: Store }>('/api/auth/demo', {
      method: 'POST',
    });
    setStoredToken(data.token);
    return data;
  },

  async getCurrentUser(): Promise<{ user: User; store: Store }> {
    return request<{ user: User; store: Store }>('/api/auth/me');
  },

  async logoutServer(): Promise<void> {
    const token = getStoredToken();
    if (token) {
      try {
        await request('/api/auth/logout', { method: 'POST' });
      } catch {
        // Ignore network errors during logout
      }
    }
    removeStoredToken();
  },

  logout(): void {
    removeStoredToken();
  },

  // Store
  async getStore(): Promise<Store> {
    return request<Store>('/api/store');
  },

  async updateStore(storeData: Partial<Store>): Promise<Store> {
    return request<Store>('/api/store', {
      method: 'PUT',
      body: JSON.stringify(storeData),
    });
  },

  // Customers / Parties
  async getCustomers(params?: {
    search?: string;
    filter?: string;
    sort?: string;
  }): Promise<Customer[]> {
    const searchParams = new URLSearchParams();
    if (params?.search) searchParams.set('search', params.search);
    if (params?.filter) searchParams.set('filter', params.filter);
    if (params?.sort) searchParams.set('sort', params.sort);
    const query = searchParams.toString() ? `?${searchParams.toString()}` : '';
    return request<Customer[]>(`/api/customers${query}`);
  },

  async getCustomersPaginated(params?: {
    search?: string;
    filter?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }): Promise<PaginatedResult<Customer>> {
    const searchParams = new URLSearchParams({ paginated: '1' });
    if (params?.search) searchParams.set('search', params.search);
    if (params?.filter) searchParams.set('filter', params.filter);
    if (params?.sort) searchParams.set('sort', params.sort);
    if (params?.page) searchParams.set('page', String(params.page));
    if (params?.limit) searchParams.set('limit', String(params.limit));
    return request<PaginatedResult<Customer>>(`/api/customers?${searchParams.toString()}`);
  },

  async getCustomer(id: string): Promise<{ customer: Customer; timeline: Transaction[]; paymentHistory: Transaction[] }> {
    return request<{ customer: Customer; timeline: Transaction[]; paymentHistory: Transaction[] }>(`/api/customers/${id}`);
  },

  async createCustomer(customer: {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    gstin?: string;
    notes?: string;
  }): Promise<Customer> {
    return request<Customer>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(customer),
    });
  },

  async updateCustomer(id: string, data: Partial<Customer>): Promise<Customer> {
    return request<Customer>(`/api/customers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },

  async archiveCustomer(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/customers/${id}/archive`, {
      method: 'POST',
    });
  },

  async restoreCustomer(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/customers/${id}/restore`, {
      method: 'POST',
    });
  },

  async deleteCustomer(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/customers/${id}`, {
      method: 'DELETE',
    });
  },

  async downloadCustomerStatementPdf(
    id: string,
    customerName: string,
    params?: { startDate?: string; endDate?: string }
  ): Promise<void> {
    const searchParams = new URLSearchParams();
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);
    const q = searchParams.toString() ? `?${searchParams.toString()}` : '';
    const safeName = customerName.replace(/[^a-zA-Z0-9_-]/g, '_');
    await downloadAuthenticatedBlob(`/api/customers/${id}/statement.pdf${q}`, `statement_${safeName}.pdf`);
  },

  // Transactions
  async getTransactions(params?: {
    type?: string;
    customerId?: string;
    status?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    includeArchived?: boolean;
    limit?: number;
  }): Promise<Transaction[]> {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set('type', params.type);
    if (params?.customerId) searchParams.set('customerId', params.customerId);
    if (params?.status) searchParams.set('status', params.status);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);
    if (params?.includeArchived) searchParams.set('includeArchived', '1');
    if (params?.limit) searchParams.set('limit', params.limit.toString());
    const query = searchParams.toString() ? `?${searchParams.toString()}` : '';
    return request<Transaction[]>(`/api/transactions${query}`);
  },

  async createTransaction(transaction: Partial<Transaction> & { idempotencyKey?: string }): Promise<Transaction> {
    return request<Transaction>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(transaction),
    });
  },

  async updateTransaction(id: string, transaction: Partial<Transaction>): Promise<Transaction> {
    return request<Transaction>(`/api/transactions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(transaction),
    });
  },

  async archiveTransaction(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/transactions/${id}/archive`, {
      method: 'POST',
    });
  },

  async deleteTransaction(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/transactions/${id}`, {
      method: 'DELETE',
    });
  },

  async downloadTransactionInvoicePdf(id: string, referenceNumber?: string): Promise<void> {
    const safeRef = (referenceNumber || id).replace(/[^a-zA-Z0-9_-]/g, '_');
    await downloadAuthenticatedBlob(`/api/transactions/${id}/invoice.pdf`, `invoice_${safeRef}.pdf`);
  },

  async downloadTransactionsCsv(
    params?: {
      type?: string;
      customerId?: string;
      status?: string;
      search?: string;
      startDate?: string;
      endDate?: string;
    },
    customFilename?: string
  ): Promise<void> {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set('type', params.type);
    if (params?.customerId) searchParams.set('customerId', params.customerId);
    if (params?.status) searchParams.set('status', params.status);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);
    const q = searchParams.toString() ? `?${searchParams.toString()}` : '';
    await downloadAuthenticatedBlob(
      `/api/transactions/export.csv${q}`,
      customFilename || 'leadgerx_transactions.csv'
    );
  },

  // Products
  async getProducts(search?: string): Promise<Product[]> {
    const query = search ? `?search=${encodeURIComponent(search)}` : '';
    return request<Product[]>(`/api/products${query}`);
  },

  async createProduct(product: Partial<Product>): Promise<Product> {
    return request<Product>('/api/products', {
      method: 'POST',
      body: JSON.stringify(product),
    });
  },

  // Reports & PDF Exports
  async getReportsSummary(
    timeframe: 'today' | '7days' | '30days' | 'all' = 'today',
    startDate?: string,
    endDate?: string
  ): Promise<ReportsSummary> {
    const searchParams = new URLSearchParams({ timeframe });
    if (startDate) searchParams.set('startDate', startDate);
    if (endDate) searchParams.set('endDate', endDate);
    return request<ReportsSummary>(`/api/reports/summary?${searchParams.toString()}`);
  },

  async downloadTransactionReportPdf(params?: {
    type?: string;
    customerId?: string;
    status?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<void> {
    const searchParams = new URLSearchParams();
    if (params?.type) searchParams.set('type', params.type);
    if (params?.customerId) searchParams.set('customerId', params.customerId);
    if (params?.status) searchParams.set('status', params.status);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.startDate) searchParams.set('startDate', params.startDate);
    if (params?.endDate) searchParams.set('endDate', params.endDate);
    const q = searchParams.toString() ? `?${searchParams.toString()}` : '';
    await downloadAuthenticatedBlob(`/api/reports/transactions.pdf${q}`, 'leadgerx_transaction_report.pdf');
  },

  async downloadDashboardReportPdf(
    timeframe: 'today' | '7days' | '30days' | 'all' = 'all',
    startDate?: string,
    endDate?: string
  ): Promise<void> {
    const searchParams = new URLSearchParams({ timeframe });
    if (startDate) searchParams.set('startDate', startDate);
    if (endDate) searchParams.set('endDate', endDate);
    await downloadAuthenticatedBlob(
      `/api/reports/dashboard.pdf?${searchParams.toString()}`,
      `leadgerx_dashboard_${timeframe}.pdf`
    );
  },

  // Notifications
  async getNotifications(): Promise<AppNotification[]> {
    return request<AppNotification[]>('/api/notifications');
  },

  async markNotificationRead(id: string): Promise<{ success: boolean }> {
    return request<{ success: boolean }>(`/api/notifications/${id}/read`, {
      method: 'POST',
    });
  },

  async markAllNotificationsRead(): Promise<{ success: boolean }> {
    return request<{ success: boolean }>('/api/notifications/read-all', {
      method: 'POST',
    });
  },

  // Audit Logs
  async getAuditLogs(): Promise<AuditLog[]> {
    return request<AuditLog[]>('/api/audit-logs');
  },

  // Document Extraction Pipeline
  async extractDocuments(params: {
    files?: File[];
    sampleType?: 'digital_pdf' | 'scanned_pdf' | 'image' | 'handwritten';
    preselectedCustomerId?: string;
  }): Promise<{
    success: boolean;
    source: string;
    data: StructuredInvoiceData;
    extraction: ExtractionPipelineOutput;
  }> {
    if (params.files && params.files.length > 0) {
      const formData = new FormData();
      params.files.forEach((f) => formData.append('files', f));
      if (params.preselectedCustomerId) {
        formData.append('preselectedCustomerId', params.preselectedCustomerId);
      }
      return request('/api/documents/extract', {
        method: 'POST',
        body: formData,
      });
    }
    return request('/api/documents/extract', {
      method: 'POST',
      body: JSON.stringify({
        sampleType: params.sampleType,
        preselectedCustomerId: params.preselectedCustomerId,
      }),
    });
  },

  async getLastItemPrice(
    name: string,
    customerId?: string
  ): Promise<{ suggestion: { unitPrice: number; lastDate: string; source: string; unit?: string | null } | null }> {
    const sp = new URLSearchParams({ name });
    if (customerId) sp.set('customerId', customerId);
    return request(`/api/items/last-price?${sp.toString()}`);
  },

  async getDocument(id: string): Promise<{
    id: string;
    originalFilename: string;
    mimeType: string;
    fileSize: number;
    documentFormat: string;
    pageCount: number;
    extractionStatus: string;
    extractionSource: string;
    rawText: string;
    pageTexts: { pageNumber: number; method: string; text: string; previewDataUrl?: string }[];
    extracted: StructuredInvoiceData;
    warnings: { code: string; severity: string; message: string }[];
    confidence: number;
    createdAt: string;
  }> {
    return request(`/api/documents/${id}`);
  },

  getDocumentFileUrl(id: string): string {
    const token = getStoredToken();
    return token ? `/api/documents/${id}/file?token=${encodeURIComponent(token)}` : `/api/documents/${id}/file`;
  },

  // AI OCR Bill Scan (legacy wrapper)
  async scanBill(imageBase64: string, mimeType: string = 'image/jpeg'): Promise<{
    success: boolean;
    source: string;
    data: StructuredInvoiceData;
    extraction: ExtractionPipelineOutput;
  }> {
    return request('/api/ai/scan-bill', {
      method: 'POST',
      body: JSON.stringify({ imageBase64, mimeType }),
    });
  },

  // AI Voice Parse
  async parseVoice(transcript: string): Promise<{
    success: boolean;
    source: string;
    data: VoiceParseResult;
  }> {
    return request('/api/ai/voice-parse', {
      method: 'POST',
      body: JSON.stringify({ transcript }),
    });
  },

  // Khata AI Assistant (shop-wide or per-customer)
  async askLedgerAI(params: { question: string; customerId?: string }): Promise<LedgerAskResponse> {
    return request<LedgerAskResponse>('/api/ai/ask', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },
};
