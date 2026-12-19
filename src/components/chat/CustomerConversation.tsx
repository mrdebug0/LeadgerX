import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Plus,
  CreditCard,
  Send,
  Camera,
  Upload,
  Mic,
  Receipt,
  AlertCircle,
  Download,
  Edit2,
  Archive,
  FileText,
  AlertTriangle,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Customer, Transaction, TransactionType } from '../../types';
import { api } from '../../api/client';

interface CustomerConversationProps {
  customerId: string;
  onBack?: () => void;
  onAddEntry: (type?: TransactionType) => void;
  onEditTransaction?: (tx: Transaction) => void;
  onOpenScanBill: (mode?: 'camera' | 'upload') => void;
  onOpenVoiceEntry: () => void;
  onRefreshParent?: () => void;
  isTwoPanel?: boolean;
}

export const CustomerConversation: React.FC<CustomerConversationProps> = ({
  customerId,
  onBack,
  onAddEntry,
  onEditTransaction,
  onOpenScanBill,
  onOpenVoiceEntry,
  onRefreshParent,
}) => {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [timeline, setTimeline] = useState<Transaction[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<Transaction[]>([]);
  const [activeTab, setActiveTab] = useState<'timeline' | 'payments' | 'profile'>('timeline');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [postError, setPostError] = useState<string | null>(null);

  // Composer states
  const [messageText, setMessageText] = useState('');
  const [isPosting, setIsPosting] = useState(false);
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);

  // Statement PDF modal
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [stmtStartDate, setStmtStartDate] = useState('');
  const [stmtEndDate, setStmtEndDate] = useState('');
  const [downloadingStatement, setDownloadingStatement] = useState(false);

  // Edit Customer modal
  const [isEditCustomerOpen, setIsEditCustomerOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editGstin, setEditGstin] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [editCustomerError, setEditCustomerError] = useState<string | null>(null);

  // Archive Confirmation modal
  const [isArchiveConfirmOpen, setIsArchiveConfirmOpen] = useState(false);
  const [archivingCustomer, setArchivingCustomer] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const plusMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (plusMenuRef.current && !plusMenuRef.current.contains(event.target as Node)) {
        setIsPlusMenuOpen(false);
      }
    }
    if (isPlusMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isPlusMenuOpen]);

  useEffect(() => {
    loadConversation();
  }, [customerId]);

  const loadConversation = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getCustomer(customerId);
      setCustomer(data.customer);
      setTimeline(data.timeline || []);
      setPaymentHistory(data.paymentHistory || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load customer conversation');
    } finally {
      setLoading(false);
    }
  };

  const scrollToBottom = () => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = messageText.trim();
    if (!text || isPosting || !customer) return;

    setIsPosting(true);
    setPostError(null);
    try {
      const lower = text.toLowerCase();
      const numMatch = text.match(/\d+(\.\d+)?/);
      const isPaymentKeyword =
        lower.includes('received') ||
        lower.includes('jama') ||
        lower.includes('paid') ||
        lower.includes('payment');

      if (numMatch && (isPaymentKeyword || text.startsWith('₹'))) {
        const amount = parseFloat(numMatch[0]);
        if (amount > 0) {
          await api.createTransaction({
            customerId: customer.id,
            customerName: customer.name,
            type: 'payment_received',
            items: [],
            totalAmount: amount,
            paidAmount: amount,
            udhaarAmount: 0,
            paymentMode: lower.includes('upi') ? 'upi' : 'cash',
            billNumber: `REC-${Math.floor(100 + Math.random() * 900)}`,
            notes: text,
            date: new Date().toISOString(),
            idempotencyKey: `chat_${Date.now()}`,
          });
          setMessageText('');
          await loadConversation();
          if (onRefreshParent) onRefreshParent();
          setTimeout(scrollToBottom, 100);
          return;
        }
      }

      await api.createTransaction({
        customerId: customer.id,
        customerName: customer.name,
        type: 'note',
        items: [],
        totalAmount: 0,
        paidAmount: 0,
        udhaarAmount: 0,
        paymentMode: 'cash',
        billNumber: `NOTE-${Math.floor(100 + Math.random() * 900)}`,
        notes: text,
        date: new Date().toISOString(),
        idempotencyKey: `note_${Date.now()}`,
      });

      setMessageText('');
      await loadConversation();
      if (onRefreshParent) onRefreshParent();
      setTimeout(scrollToBottom, 100);
    } catch (err: any) {
      setPostError(err?.message || 'Failed to save message');
    } finally {
      setIsPosting(false);
    }
  };

  const openEditModal = () => {
    if (!customer) return;
    setEditName(customer.name);
    setEditPhone(customer.phone);
    setEditEmail(customer.email || '');
    setEditAddress(customer.address || '');
    setEditGstin(customer.gstin || '');
    setEditNotes(customer.notes || '');
    setEditCustomerError(null);
    setIsEditCustomerOpen(true);
  };

  const handleSaveCustomerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    setEditCustomerError(null);
    setSavingCustomer(true);
    try {
      const updated = await api.updateCustomer(customer.id, {
        name: editName.trim(),
        phone: editPhone.trim(),
        email: editEmail.trim(),
        address: editAddress.trim(),
        gstin: editGstin.trim().toUpperCase(),
        notes: editNotes.trim(),
      });
      setCustomer(updated);
      setIsEditCustomerOpen(false);
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      setEditCustomerError(err?.message || 'Unable to update customer profile');
    } finally {
      setSavingCustomer(false);
    }
  };

  const handleArchiveCustomer = async () => {
    if (!customer) return;
    setArchivingCustomer(true);
    try {
      await api.archiveCustomer(customer.id);
      setIsArchiveConfirmOpen(false);
      if (onRefreshParent) onRefreshParent();
      if (onBack) onBack();
    } catch (err: any) {
      setPostError(err?.message || 'Unable to archive customer');
    } finally {
      setArchivingCustomer(false);
    }
  };

  const handleDownloadStatement = async () => {
    if (!customer) return;
    setDownloadingStatement(true);
    try {
      await api.downloadCustomerStatementPdf(customer.id, customer.name, {
        startDate: stmtStartDate || undefined,
        endDate: stmtEndDate || undefined,
      });
      setIsStatementModalOpen(false);
    } catch (err: any) {
      setPostError(err?.message || 'Failed to generate customer statement PDF');
    } finally {
      setDownloadingStatement(false);
    }
  };

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-slate-200">
        <div className="w-8 h-8 rounded-full border-2 border-blue-600 border-t-transparent animate-spin mx-auto mb-3" />
        <p className="text-xs text-slate-500 font-medium">Opening customer ledger & timeline...</p>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-white rounded-2xl border border-slate-200">
        <AlertCircle className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <p className="text-sm text-rose-600 font-bold mb-3">{error || 'Customer not found'}</p>
        {onBack && (
          <Button onClick={onBack} size="sm">
            Back to Customers
          </Button>
        )}
      </div>
    );
  }

  const initial = customer.name.charAt(0).toUpperCase();
  const chronological = [...timeline].reverse();

  const getDayLabel = (dateStr: string) => {
    const d = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const groupedEvents: { [key: string]: Transaction[] } = {};
  for (const tx of chronological) {
    const day = getDayLabel(tx.date);
    if (!groupedEvents[day]) groupedEvents[day] = [];
    groupedEvents[day].push(tx);
  }

  return (
    <div className="h-full flex flex-col bg-slate-50/70 rounded-2xl border border-slate-200 overflow-hidden">
      {/* 1. HEADER */}
      <div className="bg-white px-4 py-3 sm:px-5 border-b border-slate-200 flex flex-wrap items-center justify-between shrink-0 gap-2">
        <div className="flex items-center gap-3 min-w-[160px] flex-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-1.5 -ml-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              title="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white font-display font-bold text-base flex items-center justify-center shrink-0">
            {initial}
          </div>

          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 truncate tracking-tight">
              {customer.name}
            </h2>
            <p className="text-[11px] text-slate-500 truncate font-medium">
              {customer.phone}
              {customer.gstin ? ` · GSTIN: ${customer.gstin}` : ''}
              {customer.address ? ` · ${customer.address}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsStatementModalOpen(true)}
            title="Download Customer Statement PDF"
            className="p-2 rounded-lg text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={openEditModal}
            title="Edit Customer Details"
            className="p-2 rounded-lg text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
          >
            <Edit2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsArchiveConfirmOpen(true)}
            title="Archive Customer"
            className="p-2 rounded-lg text-slate-500 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
          >
            <Archive className="w-4 h-4" />
          </button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onAddEntry('payment')}
            icon={<CreditCard className="w-3.5 h-3.5 text-emerald-600" />}
            className="hidden sm:inline-flex text-xs px-2.5 py-1.5"
          >
            Record Payment
          </Button>
          <Button
            size="sm"
            onClick={() => onAddEntry('sale')}
            icon={<Plus className="w-3.5 h-3.5" />}
            className="text-xs px-3 py-1.5"
          >
            New Bill
          </Button>
        </div>
      </div>

      {/* 2. PINNED FINANCIAL SUMMARY + SUB-TABS */}
      <div className="bg-white px-4 py-2.5 sm:px-5 border-b border-slate-200 shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-baseline gap-2">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Balance:</span>
            {customer.pendingUdhaar > 0 ? (
              <span className="text-sm sm:text-base font-bold text-rose-600 tabular-nums">
                ₹{customer.pendingUdhaar.toLocaleString('en-IN')}{' '}
                <span className="text-xs font-semibold text-rose-500">Udhaar (Receivable)</span>
              </span>
            ) : customer.pendingUdhaar < 0 ? (
              <span className="text-sm sm:text-base font-bold text-emerald-600 tabular-nums">
                ₹{Math.abs(customer.pendingUdhaar).toLocaleString('en-IN')}{' '}
                <span className="text-xs font-semibold text-emerald-600">Advance (Credit)</span>
              </span>
            ) : (
              <span className="text-sm sm:text-base font-bold text-emerald-600 tabular-nums">
                ₹0 <span className="text-xs font-semibold text-emerald-500">No dues</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs font-medium text-slate-500">
            <span>
              Total Sales:{' '}
              <strong className="text-slate-900 tabular-nums">
                ₹{customer.totalBusiness.toLocaleString('en-IN')}
              </strong>
            </span>
            <span className="hidden sm:inline text-slate-300">·</span>
            <span className="hidden sm:inline">
              Entries: <strong className="text-slate-900 tabular-nums">{timeline.length}</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'timeline', label: 'Ledger Timeline' },
                { id: 'payments', label: `Payments (${paymentHistory.length})` },
                { id: 'profile', label: 'Customer Profile' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsStatementModalOpen(true)}
            className="text-xs font-semibold text-blue-600 hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Statement PDF</span>
          </button>
        </div>
      </div>

      {postError && (
        <div className="mx-4 mt-3 p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center justify-between">
          <span>{postError}</span>
          <button type="button" onClick={() => setPostError(null)} className="font-bold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* 3. BODY BY TAB */}
      {activeTab === 'timeline' && (
        <div ref={scrollRef} className="grow overflow-y-auto px-4 py-4 sm:px-5 space-y-5">
          <div className="flex items-center justify-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-200/60 px-2.5 py-0.5 rounded-full">
              Ledger Activity Timeline
            </span>
          </div>

          {timeline.length === 0 ? (
            <div className="py-14 text-center text-slate-400 max-w-sm mx-auto">
              <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center mx-auto mb-3">
                <Receipt className="w-6 h-6 text-slate-400" />
              </div>
              <p className="text-xs font-bold text-slate-700">No transactions yet</p>
              <p className="text-[11px] text-slate-400 mt-1">
                Start billing or recording payments using the actions above or the composer below.
              </p>
            </div>
          ) : (
            Object.keys(groupedEvents).map((dayLabel) => (
              <div key={dayLabel} className="space-y-3">
                <div className="flex items-center justify-center my-2">
                  <span className="text-[11px] font-semibold text-slate-500 bg-white border border-slate-200 px-3 py-1 rounded-full">
                    {dayLabel}
                  </span>
                </div>

                {groupedEvents[dayLabel].map((tx) => {
                  const isSale = tx.type === 'sale';
                  const isPayment =
                    tx.type === 'payment' ||
                    tx.type === 'payment_received' ||
                    tx.type === 'payment_made';
                  const isNote = tx.type === 'note';

                  const timeStr = new Date(tx.date).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={tx.id}
                      className={`max-w-xl rounded-2xl p-3.5 sm:p-4 text-xs transition-all ${
                        isNote
                          ? 'ml-auto bg-blue-600 text-white border border-blue-600'
                          : isPayment
                          ? 'bg-emerald-50/80 border border-emerald-200 text-emerald-950 mr-auto'
                          : isSale && tx.udhaarAmount > 0
                          ? 'bg-white border border-rose-200 mr-auto'
                          : 'bg-white border border-slate-200 mr-auto'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 mb-1.5 pb-1.5 border-b border-black/5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-bold uppercase tracking-wider text-[10px] ${
                              isNote ? 'text-blue-100' : 'text-slate-600'
                            }`}
                          >
                            {isNote ? 'Internal Note' : tx.type.replace('_', ' ')}
                          </span>
                          {tx.billNumber && (
                            <span
                              className={`font-mono text-[10px] ${
                                isNote ? 'text-blue-200' : 'text-slate-400'
                              }`}
                            >
                              #{tx.billNumber}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {!isNote && (
                            <>
                              <button
                                type="button"
                                onClick={() => api.downloadTransactionInvoicePdf(tx.id, tx.billNumber)}
                                title="Download Invoice PDF"
                                className="text-slate-400 hover:text-blue-600 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                              {onEditTransaction && (
                                <button
                                  type="button"
                                  onClick={() => onEditTransaction(tx)}
                                  title="Edit Entry"
                                  className="text-slate-400 hover:text-blue-600 cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                          <span className={`text-[10px] ${isNote ? 'text-blue-200' : 'text-slate-400'}`}>
                            {timeStr}
                          </span>
                        </div>
                      </div>

                      {isNote && (
                        <p className="text-xs text-white leading-relaxed whitespace-pre-wrap">
                          {tx.notes}
                        </p>
                      )}

                      {tx.items && tx.items.length > 0 && (
                        <div className="my-2 space-y-1 bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                          {tx.items.map((it, idx) => (
                            <div key={idx} className="flex items-center justify-between text-slate-800 text-[11px]">
                              <span>
                                {it.quantity} × <strong className="font-semibold">{it.name}</strong>
                              </span>
                              <span className="font-bold tabular-nums">
                                ₹{it.total.toLocaleString('en-IN')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {!isNote && (
                        <div className="flex items-center justify-between pt-1 gap-2">
                          <div>
                            {isSale && (
                              <p className="text-[11px] text-slate-600">
                                Total: <strong className="text-slate-900 tabular-nums">₹{tx.totalAmount}</strong>
                                {tx.paidAmount > 0 && (
                                  <span>
                                    {' '}
                                    · Paid: <strong className="text-emerald-700 tabular-nums">₹{tx.paidAmount}</strong>
                                  </span>
                                )}
                              </p>
                            )}
                            {isPayment && (
                              <p className="text-[11px] text-emerald-800 font-semibold">
                                Payment settled ({tx.paymentMode || 'cash'})
                              </p>
                            )}
                            {tx.notes && (
                              <p className="text-[10px] text-slate-500 italic mt-0.5">"{tx.notes}"</p>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            {isPayment ? (
                              <span className="text-sm font-bold text-emerald-700 tabular-nums">
                                +₹{tx.paidAmount.toLocaleString('en-IN')}
                              </span>
                            ) : tx.udhaarAmount > 0 ? (
                              <span className="text-sm font-bold text-rose-600 tabular-nums">
                                ₹{tx.udhaarAmount.toLocaleString('en-IN')} Udhaar
                              </span>
                            ) : (
                              <span className="text-sm font-bold text-slate-900 tabular-nums">
                                ₹{tx.totalAmount.toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'payments' && (
        <div className="grow overflow-y-auto p-4 sm:p-5 space-y-3">
          {paymentHistory.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No payments recorded for {customer.name} yet.
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
              {paymentHistory.map((p) => (
                <div key={p.id} className="p-3.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-900 capitalize">
                      {p.type.replace('_', ' ')} · #{p.billNumber}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {new Date(p.date).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}{' '}
                      · {p.paymentMode?.toUpperCase() || 'CASH'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-emerald-700 tabular-nums">
                      ₹{p.paidAmount.toLocaleString('en-IN')}
                    </p>
                    <button
                      type="button"
                      onClick={() => api.downloadTransactionInvoicePdf(p.id, p.billNumber)}
                      className="text-[11px] text-blue-600 hover:underline cursor-pointer"
                    >
                      Receipt PDF
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'profile' && (
        <div className="grow overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="font-bold text-slate-900">Account Details</h3>
              <Button size="sm" variant="secondary" onClick={openEditModal} icon={<Edit2 className="w-3.5 h-3.5" />}>
                Edit Profile
              </Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="text-slate-400 block">Party Name</span>
                <strong className="text-slate-900">{customer.name}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Phone</span>
                <strong className="text-slate-900">{customer.phone}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Email</span>
                <strong className="text-slate-900">{customer.email || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">GSTIN</span>
                <strong className="text-slate-900 font-mono">{customer.gstin || '—'}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-400 block">Address</span>
                <strong className="text-slate-900">{customer.address || '—'}</strong>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-400 block">Notes</span>
                <strong className="text-slate-900">{customer.notes || '—'}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Created Date</span>
                <strong className="text-slate-900">
                  {new Date(customer.createdAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. CHAT COMPOSER */}
      <div className="p-3 sm:p-4 bg-white border-t border-slate-200 shrink-0 z-30 pb-safe">
        <div className="relative">
          {isPlusMenuOpen && (
            <div
              ref={plusMenuRef}
              className="absolute bottom-14 right-0 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-2 z-50 space-y-1"
            >
              <div className="px-2.5 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                Counter Actions for {customer.name}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsPlusMenuOpen(false);
                  onOpenScanBill('camera');
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl text-slate-800 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
              >
                <Camera className="w-4 h-4 text-indigo-600" />
                <span>Scan Bill (Camera OCR)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPlusMenuOpen(false);
                  onOpenScanBill('upload');
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl text-slate-800 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
              >
                <Upload className="w-4 h-4 text-sky-600" />
                <span>Upload Bill (PDF / Image)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPlusMenuOpen(false);
                  onOpenVoiceEntry();
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl text-slate-800 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
              >
                <Mic className="w-4 h-4 text-blue-600" />
                <span>Speak (Voice Entry)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPlusMenuOpen(false);
                  onAddEntry('sale');
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl text-slate-800 hover:bg-blue-50 hover:text-blue-700 flex items-center gap-2.5 cursor-pointer"
              >
                <Receipt className="w-4 h-4 text-emerald-600" />
                <span>Manual Entry (Sale Form)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsPlusMenuOpen(false);
                  onAddEntry('payment');
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl text-slate-800 hover:bg-emerald-50 hover:text-emerald-700 flex items-center gap-2.5 cursor-pointer"
              >
                <CreditCard className="w-4 h-4 text-emerald-700" />
                <span>Record Payment (Settle Udhaar)</span>
              </button>
            </div>
          )}

          <form
            onSubmit={handleSendMessage}
            className="flex items-center gap-2 bg-slate-100 focus-within:bg-white rounded-2xl border border-slate-200 focus-within:border-blue-500 p-1.5 transition-all"
          >
            <input
              type="text"
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder="Type internal note or 'Received 500'..."
              className="grow px-3 py-1.5 text-xs sm:text-sm bg-transparent focus:outline-none text-slate-900 placeholder:text-slate-400 font-medium"
            />

            {messageText.trim().length > 0 && (
              <button
                type="submit"
                disabled={isPosting}
                className="w-8 h-8 rounded-xl bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
                title="Send note or quick payment"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsPlusMenuOpen(!isPlusMenuOpen)}
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                isPlusMenuOpen
                  ? 'bg-blue-600 text-white'
                  : 'bg-white hover:bg-slate-200 text-slate-700 border border-slate-200'
              }`}
              title="Add attachment or start transaction"
              aria-label="Add transaction action"
            >
              <Plus className={`w-4 h-4 transition-transform ${isPlusMenuOpen ? 'rotate-45' : ''}`} />
            </button>
          </form>
        </div>
      </div>

      {/* Download Statement PDF Modal */}
      <Modal
        isOpen={isStatementModalOpen}
        onClose={() => setIsStatementModalOpen(false)}
        title="Download Customer Statement PDF"
        subtitle={`Authoritative account statement for ${customer.name}`}
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="From Date (Optional)"
              type="date"
              value={stmtStartDate}
              onChange={(e) => setStmtStartDate(e.target.value)}
            />
            <Input
              label="To Date (Optional)"
              type="date"
              value={stmtEndDate}
              onChange={(e) => setStmtEndDate(e.target.value)}
            />
          </div>
          <p className="text-xs text-slate-500">
            Leave dates blank to export the full chronological ledger with opening and closing balances.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIsStatementModalOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={downloadingStatement}
              onClick={handleDownloadStatement}
              icon={<Download className="w-3.5 h-3.5" />}
            >
              Download PDF
            </Button>
          </div>
        </div>
      </Modal>

      {/* Edit Customer Modal */}
      <Modal
        isOpen={isEditCustomerOpen}
        onClose={() => setIsEditCustomerOpen(false)}
        title={`Edit ${customer.name}`}
        subtitle="Update contact details, GSTIN, and account notes"
      >
        <form onSubmit={handleSaveCustomerEdit} className="space-y-3">
          {editCustomerError && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl">
              {editCustomerError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Name *" value={editName} onChange={(e) => setEditName(e.target.value)} required />
            <Input label="Phone *" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} required />
            <Input label="Email" type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
            <Input
              label="GSTIN"
              value={editGstin}
              onChange={(e) => setEditGstin(e.target.value.toUpperCase())}
            />
          </div>
          <Input label="Address" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} />
          <Input label="Notes" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setIsEditCustomerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingCustomer}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Archive Customer Modal */}
      <Modal
        isOpen={isArchiveConfirmOpen}
        onClose={() => setIsArchiveConfirmOpen(false)}
        title={`Archive ${customer.name}?`}
        subtitle="Financial history is safely preserved and can be restored anytime"
        maxWidth="sm"
      >
        <div className="space-y-4">
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Archiving hides <strong>{customer.name}</strong> from active lists without destroying historical bills, payments, or audit records.
            </span>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setIsArchiveConfirmOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={archivingCustomer} onClick={handleArchiveCustomer}>
              Archive Account
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
