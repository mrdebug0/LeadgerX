import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  Plus,
  Receipt,
  Archive,
  CreditCard,
  ShoppingCart,
  ShoppingBag,
  TrendingDown,
  Edit2,
  Download,
  FileText,
  FileSpreadsheet,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import { Customer, Transaction, TransactionType } from '../../types';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { api } from '../../api/client';

interface EntriesViewProps {
  transactions: Transaction[];
  customers?: Customer[];
  onOpenAddEntry: (type?: TransactionType) => void;
  onEditTransaction?: (tx: Transaction) => void;
  onRefresh: () => void;
}

export const EntriesView: React.FC<EntriesViewProps> = ({
  transactions: initialTransactions,
  customers = [],
  onOpenAddEntry,
  onEditTransaction,
  onRefresh,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [customerFilter, setCustomerFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const [filteredTxs, setFilteredTxs] = useState<Transaction[]>(initialTransactions);
  const [loadingList, setLoadingList] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Archive Confirmation Modal state
  const [archiveTarget, setArchiveTarget] = useState<Transaction | null>(null);
  const [archiving, setArchiving] = useState(false);

  // Linked Source Document preview modal
  const [docModalData, setDocModalData] = useState<{
    id: string;
    originalFilename: string;
    mimeType: string;
    rawText: string;
    documentFormat: string;
  } | null>(null);
  const [loadingDoc, setLoadingDoc] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchFiltered = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await api.getTransactions({
        type: typeFilter !== 'all' ? typeFilter : undefined,
        customerId: customerFilter || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: debouncedSearch || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setFilteredTxs(list);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to filter transactions');
    } finally {
      setLoadingList(false);
    }
  }, [typeFilter, customerFilter, statusFilter, debouncedSearch, startDate, endDate]);

  useEffect(() => {
    fetchFiltered();
  }, [fetchFiltered, initialTransactions.length]);

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    setActionError(null);
    try {
      await api.archiveTransaction(archiveTarget.id);
      setArchiveTarget(null);
      onRefresh();
      fetchFiltered();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to archive transaction');
    } finally {
      setArchiving(false);
    }
  };

  const handleViewDocument = async (documentId: string) => {
    setLoadingDoc(true);
    setActionError(null);
    try {
      const doc = await api.getDocument(documentId);
      setDocModalData({
        id: doc.id,
        originalFilename: doc.originalFilename,
        mimeType: doc.mimeType,
        rawText: doc.rawText,
        documentFormat: doc.documentFormat,
      });
    } catch (err: any) {
      setActionError(err?.message || 'Could not load source document');
    } finally {
      setLoadingDoc(false);
    }
  };

  const handleDownloadInvoice = async (tx: Transaction) => {
    setActionError(null);
    try {
      await api.downloadTransactionInvoicePdf(tx.id, tx.billNumber);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to download invoice PDF');
    }
  };

  const filterParams = {
    type: typeFilter !== 'all' ? typeFilter : undefined,
    customerId: customerFilter || undefined,
    status: statusFilter !== 'all' ? statusFilter : undefined,
    search: debouncedSearch || undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
  };

  const filterTabs = [
    { id: 'all', label: 'All' },
    { id: 'sale', label: 'Sales' },
    { id: 'purchase', label: 'Purchases' },
    { id: 'payment', label: 'Payments' },
    { id: 'credit', label: 'Credit' },
    { id: 'debit', label: 'Debit' },
    { id: 'expense', label: 'Expenses' },
  ];

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Business Entries & Ledger
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {filteredTxs.length} matching records · Search, filter, edit, download PDFs, or export CSV
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => api.downloadTransactionsCsv(filterParams)}
            icon={<FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />}
          >
            Export CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => api.downloadTransactionReportPdf(filterParams)}
            icon={<Download className="w-3.5 h-3.5 text-blue-600" />}
          >
            Report PDF
          </Button>
          <Button onClick={() => onOpenAddEntry('sale')} icon={<Plus className="w-4 h-4" />}>
            New Entry
          </Button>
        </div>
      </div>

      {actionError && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-center justify-between">
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Multi-Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative grow">
            <Search className="w-4 h-4 absolute left-3.5 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by invoice #, party, description, or item name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-slate-50 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0 overflow-x-auto">
            {filterTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  typeFilter === tab.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1 text-xs">
          <select
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            aria-label="Filter by customer"
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="">All Customers & Suppliers</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by payment status"
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700"
          >
            <option value="all">All Payment Statuses</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="unpaid">Unpaid / Credit</option>
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Start date"
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
          />

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="End date"
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
            />
            {(customerFilter || statusFilter !== 'all' || startDate || endDate || typeFilter !== 'all' || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setCustomerFilter('');
                  setStatusFilter('all');
                  setStartDate('');
                  setEndDate('');
                  setTypeFilter('all');
                  setSearchTerm('');
                }}
                className="text-xs font-semibold text-blue-600 hover:underline shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Transaction List */}
      {loadingList && filteredTxs.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-500">Loading transactions...</div>
      ) : filteredTxs.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No matching transactions"
          description="Adjust your search or date/status filters, or record a new transaction."
          actionLabel="Create Entry"
          onAction={() => onOpenAddEntry('sale')}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {filteredTxs.map((t) => {
            const isSale = t.type === 'sale';
            const isPayment = t.type === 'payment' || t.type === 'payment_received' || t.type === 'payment_made';
            const isExpense = t.type === 'expense';

            return (
              <div
                key={t.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 ${
                      isPayment
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                        : isSale
                        ? 'bg-blue-50 text-blue-700 border border-blue-100'
                        : isExpense
                        ? 'bg-rose-50 text-rose-700 border border-rose-100'
                        : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                    }`}
                  >
                    {isPayment ? (
                      <CreditCard className="w-5 h-5" />
                    ) : isSale ? (
                      <ShoppingCart className="w-5 h-5" />
                    ) : isExpense ? (
                      <TrendingDown className="w-5 h-5" />
                    ) : (
                      <ShoppingBag className="w-5 h-5" />
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        {t.type.replace('_', ' ')}
                      </span>
                      <span className="text-xs font-mono font-medium text-slate-600">
                        #{t.billNumber}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs font-bold text-slate-900">
                        {t.customerName || 'Direct Counter'}
                      </span>
                      {t.paymentStatus && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`text-[11px] font-semibold capitalize ${
                              t.paymentStatus === 'paid'
                                ? 'text-emerald-700'
                                : t.paymentStatus === 'partial'
                                ? 'text-amber-700'
                                : 'text-rose-600'
                            }`}
                          >
                            {t.paymentStatus}
                          </span>
                        </>
                      )}
                    </div>

                    {t.items && t.items.length > 0 ? (
                      <p className="text-xs text-slate-500 mt-1 truncate">
                        {t.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </p>
                    ) : t.description || t.notes ? (
                      <p className="text-xs text-slate-500 mt-1 truncate">{t.description || t.notes}</p>
                    ) : null}

                    <p className="text-[11px] text-slate-400 mt-1">
                      {new Date(t.date).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                      {t.dueDate ? ` · Due ${t.dueDate}` : ''}
                      {(t.taxAmount || 0) > 0 ? ` · Tax ₹${t.taxAmount?.toLocaleString('en-IN')}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 shrink-0">
                  <div className="text-right mr-1">
                    <p className="text-base font-bold text-slate-900 tabular-nums">
                      ₹{t.totalAmount.toLocaleString('en-IN')}
                    </p>
                    {t.udhaarAmount > 0 ? (
                      <p className="text-[10px] text-rose-600 font-bold tabular-nums">
                        ₹{t.udhaarAmount.toLocaleString('en-IN')} Balance
                      </p>
                    ) : (
                      <p className="text-[10px] text-emerald-700 font-semibold capitalize">
                        {t.paymentMode?.replace('_', ' ') || 'paid'}
                      </p>
                    )}
                  </div>

                  {t.documentId && (
                    <button
                      type="button"
                      onClick={() => handleViewDocument(t.documentId!)}
                      disabled={loadingDoc}
                      className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                      title="View Linked Source Document"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleDownloadInvoice(t)}
                    className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                    title="Download Invoice PDF"
                  >
                    <FileText className="w-4 h-4" />
                  </button>

                  {onEditTransaction && (
                    <button
                      type="button"
                      onClick={() => onEditTransaction(t)}
                      className="p-2 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                      title="Edit Transaction"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setArchiveTarget(t)}
                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    title="Archive Transaction"
                  >
                    <Archive className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Archive Confirmation Modal */}
      {archiveTarget && (
        <Modal
          isOpen={Boolean(archiveTarget)}
          onClose={() => setArchiveTarget(null)}
          title="Archive Transaction"
          subtitle="Customer and store balances will recalculate automatically"
          maxWidth="sm"
        >
          <div className="space-y-4">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Are you sure you want to archive <strong>#{archiveTarget.billNumber}</strong> (₹
                {archiveTarget.totalAmount.toLocaleString('en-IN')}) for{' '}
                <strong>{archiveTarget.customerName || 'Direct Counter'}</strong>?
              </span>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setArchiveTarget(null)}>
                Cancel
              </Button>
              <Button variant="danger" loading={archiving} onClick={confirmArchive}>
                Archive & Recalculate
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Linked Source Document Modal */}
      {docModalData && (
        <Modal
          isOpen={Boolean(docModalData)}
          onClose={() => setDocModalData(null)}
          title={`Source Document: ${docModalData.originalFilename}`}
          subtitle={`Format: ${docModalData.documentFormat.replace('_', ' ').toUpperCase()}`}
          maxWidth="lg"
        >
          <div className="space-y-4">
            {docModalData.mimeType === 'application/pdf' ? (
              <object
                data={api.getDocumentFileUrl(docModalData.id)}
                type="application/pdf"
                className="w-full h-96 rounded-xl border border-slate-200"
              >
                <p className="p-4 text-xs text-slate-500">PDF preview unavailable; inspect extracted text below.</p>
              </object>
            ) : (
              <div className="bg-slate-900 rounded-xl p-3 flex justify-center max-h-96 overflow-auto">
                <img
                  src={api.getDocumentFileUrl(docModalData.id)}
                  alt={docModalData.originalFilename}
                  className="max-h-88 w-auto object-contain rounded"
                />
              </div>
            )}

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Extracted Raw Text
              </p>
              <pre className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-700 max-h-40 overflow-auto whitespace-pre-wrap">
                {docModalData.rawText || 'No raw text stored.'}
              </pre>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
