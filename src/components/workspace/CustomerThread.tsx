import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Camera,
  Upload,
  Mic,
  Plus,
  Send,
  MoreHorizontal,
  FileDown,
  FileSpreadsheet,
  Sparkles,
  Edit2,
  Archive,
  CreditCard,
  Receipt,
  FileText,
  X,
  AlertCircle,
  Loader2,
  AlertTriangle,
  BookOpen,
  ChevronRight,
} from 'lucide-react';
import { Customer, Transaction, TransactionType, LedgerAskResponse } from '../../types';
import { api } from '../../api/client';
import { CustomerSummaryFlyout } from './CustomerSummaryFlyout';

interface CustomerThreadProps {
  customerId: string;
  storeName: string;
  onBack?: () => void;
  onAddEntry: (type?: TransactionType) => void;
  onEditTransaction?: (tx: Transaction) => void;
  onOpenScanBill: (mode?: 'camera' | 'upload') => void;
  onOpenVoiceEntry: () => void;
  onRefreshParent?: () => void;
}

interface InlineAIMessage {
  id: string;
  question: string;
  response?: LedgerAskResponse;
  error?: string;
  createdAt: string;
}

export const CustomerThread: React.FC<CustomerThreadProps> = ({
  customerId,
  storeName,
  onBack,
  onAddEntry,
  onEditTransaction,
  onOpenScanBill,
  onOpenVoiceEntry,
  onRefreshParent,
}) => {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [timeline, setTimeline] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Composer state: switches smoothly between 'entry' and 'ai'
  const [composerMode, setComposerMode] = useState<'entry' | 'ai'>('entry');
  const [composerText, setComposerText] = useState('');
  const [isPosting, setIsPosting] = useState(false);
  const [isPlusOpen, setIsPlusOpen] = useState(false);
  const [inlineAIMessages, setInlineAIMessages] = useState<InlineAIMessage[]>([]);

  // Header three-dots menu
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  // Flyouts & modals
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);
  const [stmtStart, setStmtStart] = useState('');
  const [stmtEnd, setStmtEnd] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Edit contact modal (phone optional)
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Archive confirm modal
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const plusRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setInlineAIMessages([]);
    setComposerText('');
    setIsMenuOpen(false);
    setIsPlusOpen(false);
    loadConversation();
  }, [customerId]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIsMenuOpen(false);
      }
      if (plusRef.current && !plusRef.current.contains(e.target as Node)) {
        setIsPlusOpen(false);
      }
    }
    if (isMenuOpen || isPlusOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isMenuOpen, isPlusOpen]);

  const loadConversation = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getCustomer(customerId);
      setCustomer(data.customer);
      setTimeline(data.timeline || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load this customer.');
    } finally {
      setLoading(false);
    }
  };

  const scrollToBottom = () => {
    setTimeout(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    }, 80);
  };

  const handleSubmitComposer = async (e?: React.FormEvent, promptOverride?: string) => {
    if (e) e.preventDefault();
    const text = (promptOverride ?? composerText).trim();
    if (!text || isPosting || !customer) return;

    setActionError(null);

    if (composerMode === 'ai' || promptOverride) {
      setIsPosting(true);
      setComposerText('');
      const msgId = `ai_${Date.now()}`;
      try {
        const res = await api.askLedgerAI({ question: text, customerId: customer.id });
        setInlineAIMessages((prev) => [
          ...prev,
          { id: msgId, question: text, response: res, createdAt: new Date().toISOString() },
        ]);
      } catch (err: any) {
        setInlineAIMessages((prev) => [
          ...prev,
          {
            id: msgId,
            question: text,
            error: err?.message || 'AI could not answer right now.',
            createdAt: new Date().toISOString(),
          },
        ]);
      } finally {
        setIsPosting(false);
        scrollToBottom();
      }
      return;
    }

    // Entry / Note mode: recognize quick payments like "Received 500", "Paid 200 UPI", "Jama 300"
    setIsPosting(true);
    try {
      const lower = text.toLowerCase();
      const numMatch = text.match(/\d+(\.\d+)?/);
      const isPayment =
        lower.includes('received') ||
        lower.includes('jama') ||
        lower.includes('paid') ||
        lower.includes('payment') ||
        text.includes('जमा') ||
        text.includes('नकद') ||
        text.includes('मिला');

      if (numMatch && (isPayment || text.startsWith('₹'))) {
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
          setComposerText('');
          await loadConversation();
          if (onRefreshParent) onRefreshParent();
          scrollToBottom();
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
      setComposerText('');
      await loadConversation();
      if (onRefreshParent) onRefreshParent();
      scrollToBottom();
    } catch (err: any) {
      setActionError(err?.message || 'Unable to save entry.');
    } finally {
      setIsPosting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!customer) return;
    setDownloadingPdf(true);
    setActionError(null);
    try {
      await api.downloadCustomerStatementPdf(customer.id, customer.name, {
        startDate: stmtStart || undefined,
        endDate: stmtEnd || undefined,
      });
      setIsStatementModalOpen(false);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to download PDF statement.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadCsv = async () => {
    if (!customer) return;
    setDownloadingCsv(true);
    setActionError(null);
    setIsMenuOpen(false);
    try {
      const safeName = customer.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'customer';
      await api.downloadTransactionsCsv({ customerId: customer.id }, `khata_${safeName}.csv`);
    } catch (err: any) {
      setActionError(err?.message || 'Unable to download CSV.');
    } finally {
      setDownloadingCsv(false);
    }
  };

  const openEdit = () => {
    if (!customer) return;
    setEditName(customer.name);
    setEditPhone(customer.phone || '');
    setEditAddress(customer.address || '');
    setEditNotes(customer.notes || '');
    setEditError(null);
    setIsMenuOpen(false);
    setIsEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return;
    if (!editName.trim()) {
      setEditError('Name is required.');
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await api.updateCustomer(customer.id, {
        name: editName.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        notes: editNotes.trim(),
      });
      setCustomer(updated);
      setIsEditOpen(false);
      if (onRefreshParent) onRefreshParent();
    } catch (err: any) {
      setEditError(err?.message || 'Could not update contact.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleArchive = async () => {
    if (!customer) return;
    setArchiving(true);
    try {
      await api.archiveCustomer(customer.id);
      setIsArchiveOpen(false);
      if (onRefreshParent) onRefreshParent();
      if (onBack) onBack();
    } catch (err: any) {
      setActionError(err?.message || 'Could not archive contact.');
    } finally {
      setArchiving(false);
    }
  };

  if (loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center lx-chat-ambient">
        <Loader2 className="w-6 h-6 text-blue-600 animate-spin mb-2" />
        <p className="text-xs text-slate-600">Opening khata...</p>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center gap-3 lx-chat-ambient">
        <AlertCircle className="w-8 h-8 text-rose-500" />
        <p className="text-sm font-medium text-slate-900">{error || 'Customer not found'}</p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="px-5 py-2 rounded-full lx-liquid-blue text-white text-xs font-medium cursor-pointer"
          >
            Back to People
          </button>
        )}
      </div>
    );
  }

  const initial = customer.name.trim().charAt(0).toUpperCase() || '?';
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

  const groups: { day: string; items: Transaction[] }[] = [];
  for (const tx of chronological) {
    const day = getDayLabel(tx.date);
    const last = groups[groups.length - 1];
    if (last && last.day === day) {
      last.items.push(tx);
    } else {
      groups.push({ day, items: [tx] });
    }
  }

  const pendingAmt = Math.abs(customer.pendingUdhaar).toLocaleString('en-IN');

  return (
    <div className="relative h-full w-full flex flex-col overflow-hidden lx-chat-ambient">
      {/* Blurred luminous ambient orbs inside chat (works on both mobile & desktop) */}
      <div className="pointer-events-none absolute -top-20 -left-16 w-[380px] h-[380px] lx-ambient-orb-1 rounded-full z-0" aria-hidden="true" />
      <div className="pointer-events-none absolute top-1/3 -right-16 w-[340px] h-[340px] lx-ambient-orb-2 rounded-full z-0" aria-hidden="true" />
      <div className="pointer-events-none absolute -bottom-24 left-1/4 w-[380px] h-[380px] lx-ambient-orb-3 rounded-full z-0" aria-hidden="true" />

      {/* Subtle progressive top & bottom scrims so scrolling entries dissolve under floating Liquid Glass */}
      <div className="absolute top-0 left-0 right-0 h-28 lx-top-scrim z-20" aria-hidden="true" />
      <div className="absolute bottom-0 left-0 right-0 h-28 lx-bottom-scrim z-20" aria-hidden="true" />

      {/* 1. iOS 26 FLOATING LIQUID GLASS HEADER */}
      <header className="absolute top-3 left-3 right-3 z-30 flex items-start justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 min-w-[44px]">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to people"
              className="md:hidden w-11 h-11 rounded-full lx-liquid-btn text-slate-900 flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Center floating Avatar overlapping frosted capsule name pill */}
        <div className="pointer-events-auto flex flex-col items-center max-w-[66%] sm:max-w-md pt-0.5">
          <button
            type="button"
            onClick={() => setIsSummaryOpen(true)}
            className="flex flex-col items-center group cursor-pointer focus:outline-none"
            title="View summary & reminder"
          >
            <div
              className="w-11 h-11 rounded-full lx-liquid-blue text-white font-semibold text-sm flex items-center justify-center shrink-0 relative z-10 ring-2 ring-white/90 transition-transform group-hover:scale-105"
            >
              {initial}
            </div>
            <div className="-mt-2.5 px-3.5 py-1 rounded-full lx-liquid-capsule flex items-center gap-1 max-w-full">
              <span className="text-xs font-semibold text-slate-900 truncate leading-tight">
                {customer.name}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </div>
          </button>

          {/* Quiet unboxed balance metadata */}
          <p className="text-[11px] text-slate-600 truncate leading-tight mt-1 tabular-nums px-2 rounded-full">
            {customer.pendingUdhaar > 0 ? (
              <span className="font-semibold text-rose-600">₹{pendingAmt} Udhaar</span>
            ) : customer.pendingUdhaar < 0 ? (
              <span className="font-semibold text-emerald-600">₹{pendingAmt} Advance</span>
            ) : (
              <span className="font-medium text-emerald-600">Settled</span>
            )}
            <span className="hidden sm:inline" aria-hidden="true"> · </span>
            <span className="hidden sm:inline">Total ₹{customer.totalBusiness.toLocaleString('en-IN')}</span>
          </p>
        </div>

        {/* Right floating circular Liquid Glass controls (Quick Paid + Three Dots) */}
        <div className="pointer-events-auto flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onAddEntry('payment')}
            className="hidden sm:inline-flex items-center gap-1.5 h-11 px-4 rounded-full lx-liquid-btn text-emerald-700 text-xs font-semibold transition-transform active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Paid</span>
          </button>

          {/* THREE DOTS MENU (PDF / CSV / Summary / Edit / Archive) */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setIsMenuOpen((v) => !v)}
              title="More options"
              aria-label="More options"
              data-testid="customer-more-menu"
              className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0 ${
                isMenuOpen ? 'lx-liquid-blue text-white' : 'lx-liquid-btn text-slate-900'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" />
            </button>

            {isMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 lx-glass-flyout rounded-[24px] p-1.5 z-50 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsStatementModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-800 hover:bg-blue-50/90 hover:text-blue-700 rounded-2xl flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <FileDown className="w-4 h-4 text-blue-600" />
                  <span>Download PDF Statement</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingCsv}
                  onClick={handleDownloadCsv}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-800 hover:bg-emerald-50/90 hover:text-emerald-700 rounded-2xl flex items-center gap-2.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                  <span>{downloadingCsv ? 'Preparing CSV...' : 'Download CSV Ledger'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsSummaryOpen(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-800 hover:bg-indigo-50/90 hover:text-indigo-700 rounded-2xl flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  <span>Summary & Reminder</span>
                </button>

                <div className="my-1 border-t border-slate-900/8" />

                <button
                  type="button"
                  onClick={openEdit}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-900/6 rounded-2xl flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Edit2 className="w-4 h-4 text-slate-500" />
                  <span>Edit Contact</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    setIsArchiveOpen(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50/90 rounded-2xl flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Archive className="w-4 h-4" />
                  <span>Archive Person</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 2. SCROLLABLE TIMELINE (Apple Liquid Glass bubbles gliding over blurred blue/sky/indigo ambient background) */}
      <div
        ref={scrollRef}
        className="relative z-10 grow overflow-y-auto lx-scroll px-4 sm:px-6 pt-32 pb-32 space-y-5"
      >
        {actionError && (
          <div className="max-w-xl mx-auto px-4 py-2.5 rounded-2xl bg-rose-50/90 backdrop-blur-md text-rose-700 text-xs font-medium flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {groups.length === 0 && inlineAIMessages.length === 0 ? (
          <div className="py-16 text-center max-w-sm mx-auto">
            <div className="lx-bubble-glass rounded-[28px] p-7 space-y-3">
              <div className="w-12 h-12 rounded-2xl lx-liquid-blue text-white flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-900">No entries for {customer.name} yet</p>
              <p className="text-xs text-slate-600 leading-relaxed">
                Scan a handwritten slip, speak an entry, or type a quick payment like <span className="font-medium text-slate-900">"Paid 200 UPI"</span> below.
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenScanBill('camera')}
                  className="px-5 py-2.5 rounded-full lx-liquid-blue text-white text-xs font-semibold flex items-center gap-1.5 transition-transform active:scale-95 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Scan Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddEntry('sale')}
                  className="px-5 py-2.5 rounded-full lx-liquid-btn text-slate-800 text-xs font-semibold transition-transform active:scale-95 cursor-pointer"
                >
                  Add Manually
                </button>
              </div>
            </div>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.day} className="space-y-3 max-w-3xl mx-auto">
              <div className="flex items-center justify-center">
                <span className="text-[11px] font-medium text-slate-600 px-3 py-0.5 rounded-full bg-white/45 backdrop-blur-md">
                  {group.day}
                </span>
              </div>

              {group.items.map((tx) => {
                const isPayment =
                  tx.type === 'payment' ||
                  tx.type === 'payment_received' ||
                  tx.type === 'payment_made';
                const isNote = tx.type === 'note';
                const isUdhaar = !isNote && !isPayment && tx.udhaarAmount > 0;
                const timeStr = new Date(tx.date).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                if (isNote) {
                  return (
                    <div key={tx.id} className="flex justify-end">
                      <div className="max-w-md lx-bubble-right lx-liquid-blue text-white px-4 py-2.5 text-[13px] leading-relaxed">
                        <p className="whitespace-pre-wrap">{tx.notes}</p>
                        <p className="text-[10px] text-blue-100/80 mt-1 text-right tabular-nums">
                          Note · {timeStr}
                        </p>
                      </div>
                    </div>
                  );
                }

                if (isPayment) {
                  return (
                    <div key={tx.id} className="flex justify-end">
                      <div className="w-full max-w-sm lx-bubble-right lx-bubble-emerald text-slate-900 p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 text-emerald-700 min-w-0 truncate">
                            <span className="font-semibold">Payment Received</span>
                            {tx.paymentMode && tx.paymentMode !== 'credit' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="uppercase">{tx.paymentMode}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums text-slate-500">{timeStr}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => api.downloadTransactionInvoicePdf(tx.id, tx.billNumber)}
                              title="Download receipt PDF"
                              aria-label="Download receipt PDF"
                              className="p-1 rounded-full text-emerald-700/70 hover:text-emerald-800 hover:bg-emerald-600/10 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            {onEditTransaction && (
                              <button
                                type="button"
                                onClick={() => onEditTransaction(tx)}
                                title="Edit entry"
                                aria-label="Edit entry"
                                className="p-1 rounded-full text-emerald-700/70 hover:text-emerald-800 hover:bg-emerald-600/10 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex items-end justify-between gap-3">
                          <p className="text-xs text-slate-700 truncate">
                            {tx.notes || 'Payment recorded'}
                          </p>
                          <span className="text-base font-semibold text-emerald-700 tabular-nums shrink-0">
                            +₹{tx.paidAmount.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={tx.id} className="flex justify-start items-end gap-2">
                    <div className="relative w-full max-w-md lx-bubble-left lx-bubble-glass text-slate-900 overflow-hidden">
                      {/* Optional scanned slip photo edge-to-edge */}
                      {tx.documentId && (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(api.getDocumentFileUrl(tx.documentId!))}
                          className="block w-full bg-slate-100 cursor-pointer group overflow-hidden"
                        >
                          <img
                            src={api.getDocumentFileUrl(tx.documentId)}
                            alt="Scanned slip"
                            referrerPolicy="no-referrer"
                            className="w-full h-40 object-cover group-hover:scale-[1.02] transition-transform"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        </button>
                      )}

                      <div className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-3 text-[11px]">
                          <div className="flex items-center gap-1.5 text-slate-500 min-w-0 truncate">
                            <span
                              className={`font-semibold ${
                                isUdhaar ? 'text-rose-600' : 'text-blue-700'
                              }`}
                            >
                              {isUdhaar ? 'Udhaar' : 'Paid Bill'}
                            </span>
                            {tx.paymentMode && tx.paymentMode !== 'credit' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="uppercase">{tx.paymentMode}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{timeStr}</span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => api.downloadTransactionInvoicePdf(tx.id, tx.billNumber)}
                              title="Download receipt PDF"
                              aria-label="Download receipt PDF"
                              className="p-1 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-900/6 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            {onEditTransaction && (
                              <button
                                type="button"
                                onClick={() => onEditTransaction(tx)}
                                title="Edit entry"
                                aria-label="Edit entry"
                                className="p-1 rounded-full text-slate-500 hover:text-slate-900 hover:bg-slate-900/6 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {tx.items && tx.items.length > 0 && (
                          <div className="space-y-1.5 py-2 border-y border-slate-900/8">
                            {tx.items.map((it, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between gap-3 text-xs text-slate-700"
                              >
                                <span className="truncate">
                                  {it.quantity > 0 ? `${it.quantity} × ` : ''}
                                  <strong className="font-medium text-slate-900">{it.name}</strong>
                                </span>
                                <span className="font-semibold tabular-nums text-slate-900 shrink-0">
                                  {it.total > 0 ? `₹${it.total.toLocaleString('en-IN')}` : '—'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="flex items-end justify-between gap-3">
                          <div className="min-w-0">
                            {tx.notes && (
                              <p className="text-xs text-slate-600 leading-snug">{tx.notes}</p>
                            )}
                            {tx.paidAmount > 0 && tx.udhaarAmount > 0 && (
                              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                Bill ₹{tx.totalAmount.toLocaleString('en-IN')} · Paid ₹
                                {tx.paidAmount.toLocaleString('en-IN')}
                              </p>
                            )}
                          </div>

                          <div className="text-right shrink-0">
                            {isUdhaar ? (
                              <span className="text-base font-semibold text-rose-600 tabular-nums">
                                ₹{tx.udhaarAmount.toLocaleString('en-IN')}
                              </span>
                            ) : (
                              <span className="text-base font-semibold text-slate-900 tabular-nums">
                                ₹{tx.totalAmount.toLocaleString('en-IN')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}

        {/* Inline Khata AI Responses (frosted luminous blue glass!) */}
        {inlineAIMessages.length > 0 && (
          <div className="max-w-3xl mx-auto space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-600">
                AI answers about {customer.name}
              </span>
              <button
                type="button"
                onClick={() => setInlineAIMessages([])}
                className="text-[11px] font-medium text-blue-600 hover:underline cursor-pointer"
              >
                Clear
              </button>
            </div>

            {inlineAIMessages.map((m) => (
              <div key={m.id} className="space-y-2">
                <div className="flex justify-end">
                  <div className="max-w-md px-4 py-2.5 lx-bubble-right lx-liquid-blue text-white text-xs font-medium">
                    {m.question}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="w-full max-w-lg lx-bubble-left lx-bubble-ai text-slate-900 p-4 space-y-2.5 text-xs">
                    <div className="flex items-center gap-1.5 text-blue-600 text-[11px] font-semibold">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Khata AI</span>
                    </div>
                    {m.error ? (
                      <p className="text-rose-600">{m.error}</p>
                    ) : (
                      <>
                        {m.response?.notice && (
                          <p className="text-[11px] text-slate-600 bg-white/60 px-3 py-1.5 rounded-xl">
                            {m.response.notice}
                          </p>
                        )}
                        <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-slate-900">
                          {m.response?.answer}
                        </p>
                        {m.response?.highlights && m.response.highlights.length > 0 && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-blue-500/12">
                            {m.response.highlights.map((h) => (
                              <div key={h.label}>
                                <span className="text-[10px] text-slate-500 block">{h.label}</span>
                                <span className="text-xs font-semibold tabular-nums text-slate-900">{h.value}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. iOS 26 FLOATING LIQUID GLASS COMPOSER */}
      <div className="absolute bottom-3.5 left-3 right-3 z-30 pb-safe">
        <div className="max-w-3xl mx-auto space-y-2">
          {composerMode === 'ai' && (
            <div className="flex items-center gap-1.5 overflow-x-auto lx-scroll pb-0.5 px-1">
              {[
                `How much Udhaar does ${customer.name} have?`,
                'What items did he buy?',
                'Summarize this account',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSubmitComposer(undefined, prompt)}
                  className="px-3.5 py-1.5 rounded-full lx-liquid-btn text-[11px] font-medium text-slate-800 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          )}

          <div className="relative flex items-center gap-2.5">
            {isPlusOpen && (
              <div
                ref={plusRef}
                className="absolute bottom-14 left-0 w-60 lx-glass-flyout rounded-[24px] p-1.5 z-50 space-y-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsPlusOpen(false);
                    onOpenScanBill('camera');
                  }}
                  className="w-full px-3 py-2.5 text-xs font-medium text-slate-900 hover:bg-blue-50/90 hover:text-blue-700 rounded-2xl flex items-center gap-2.5 cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-blue-600" />
                  <span>Scan Handwritten Slip</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlusOpen(false);
                    onOpenScanBill('upload');
                  }}
                  className="w-full px-3 py-2.5 text-xs font-medium text-slate-900 hover:bg-slate-900/6 rounded-2xl flex items-center gap-2.5 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-slate-700" />
                  <span>Upload Bill Photo / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlusOpen(false);
                    onOpenVoiceEntry();
                  }}
                  className="w-full px-3 py-2.5 text-xs font-medium text-slate-900 hover:bg-slate-900/6 rounded-2xl flex items-center gap-2.5 cursor-pointer"
                >
                  <Mic className="w-4 h-4 text-indigo-600" />
                  <span>Voice Entry (Hindi / Eng)</span>
                </button>
                <div className="my-1 border-t border-slate-900/8" />
                <button
                  type="button"
                  onClick={() => {
                    setIsPlusOpen(false);
                    onAddEntry('sale');
                  }}
                  className="w-full px-3 py-2.5 text-xs font-medium text-slate-900 hover:bg-slate-900/6 rounded-2xl flex items-center gap-2.5 cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-slate-700" />
                  <span>Manual Bill Entry</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPlusOpen(false);
                    onAddEntry('payment');
                  }}
                  className="w-full px-3 py-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50/90 rounded-2xl flex items-center gap-2.5 cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Record Payment</span>
                </button>
              </div>
            )}

            {/* Detached Circular Liquid Glass + Button */}
            <button
              type="button"
              onClick={() => setIsPlusOpen((v) => !v)}
              aria-label="Add bill or payment"
              className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer ${
                isPlusOpen ? 'lx-liquid-blue text-white' : 'lx-liquid-btn text-slate-900'
              }`}
            >
              <Plus className={`w-5 h-5 transition-transform ${isPlusOpen ? 'rotate-45' : ''}`} />
            </button>

            {/* Floating Full-Capsule Liquid Glass Bar */}
            <form
              onSubmit={handleSubmitComposer}
              className="grow min-w-0 lx-liquid-capsule rounded-full p-1.5 flex items-center gap-1.5"
            >
              <div className="flex items-center p-0.5 bg-slate-900/6 rounded-full shrink-0">
                <button
                  type="button"
                  onClick={() => setComposerMode('entry')}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    composerMode === 'entry'
                      ? 'bg-white/95 text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Note
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMode('ai')}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-full flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                    composerMode === 'ai'
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-500 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>AI</span>
                </button>
              </div>

              <input
                type="text"
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                placeholder={
                  composerMode === 'ai'
                    ? `Ask about ${customer.name}...`
                    : `Note or "Paid 500 UPI"...`
                }
                className="grow min-w-0 bg-transparent px-2 py-1 text-xs sm:text-sm text-slate-900 placeholder:text-slate-500/80 focus:outline-none"
              />

              {composerText.trim() ? (
                <button
                  type="submit"
                  disabled={isPosting}
                  aria-label="Send"
                  className={`w-9 h-9 rounded-full text-white flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer disabled:opacity-50 ${
                    composerMode === 'ai'
                      ? 'bg-gradient-to-br from-blue-600 to-indigo-500 shadow-sm'
                      : 'lx-liquid-blue'
                  }`}
                >
                  {isPosting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenScanBill('camera')}
                  title="Scan handwritten slip"
                  aria-label="Scan handwritten slip"
                  className="w-9 h-9 rounded-full lx-liquid-blue text-white flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                </button>
              )}
            </form>
          </div>
        </div>
      </div>

      {/* Customer Summary & Reminder Flyout */}
      <CustomerSummaryFlyout
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        customer={customer}
        timeline={timeline}
        storeName={storeName}
        onDownloadPdf={() => {
          setIsSummaryOpen(false);
          setIsStatementModalOpen(true);
        }}
        onDownloadCsv={handleDownloadCsv}
      />

      {/* PDF Date Range Modal */}
      {isStatementModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-sm" onClick={() => setIsStatementModalOpen(false)} />
          <div className="relative w-full max-w-sm lx-glass-flyout rounded-[28px] p-5 z-10 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Download PDF Statement</h3>
                <p className="text-[11px] text-slate-500">{customer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setIsStatementModalOpen(false)}
                className="w-8 h-8 rounded-full lx-liquid-btn text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600">From (Optional)</span>
                <input
                  type="date"
                  value={stmtStart}
                  onChange={(e) => setStmtStart(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white/80 text-slate-900"
                  style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600">To (Optional)</span>
                <input
                  type="date"
                  value={stmtEnd}
                  onChange={(e) => setStmtEnd(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white/80 text-slate-900"
                  style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsStatementModalOpen(false)}
                className="px-4 py-2 rounded-full lx-liquid-btn text-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={handleDownloadPdf}
                className="px-5 py-2 rounded-full lx-liquid-blue text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {downloadingPdf ? 'Generating...' : 'Download PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Contact Modal (Phone optional) */}
      {isEditOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-sm" onClick={() => setIsEditOpen(false)} />
          <form onSubmit={handleSaveEdit} className="relative w-full max-w-sm lx-glass-flyout rounded-[28px] p-5 z-10 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Edit Contact</h3>
              <button type="button" onClick={() => setIsEditOpen(false)} className="w-8 h-8 rounded-full lx-liquid-btn text-slate-600 flex items-center justify-center cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {editError && <p className="text-xs text-rose-700 bg-rose-50/90 px-3 py-2 rounded-xl">{editError}</p>}
            <label className="block space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Name *</span>
              <input
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white/80 text-slate-900"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Phone (Optional)</span>
              <input
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 rounded-xl bg-white/80 text-slate-900"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Address / Area (Optional)</span>
              <input
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white/80 text-slate-900"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-700 font-medium">Notes / English Alias (Optional)</span>
              <input
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder="e.g. Suresh"
                className="w-full px-3 py-2 rounded-xl bg-white/80 text-slate-900"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setIsEditOpen(false)} className="px-4 py-2 rounded-full lx-liquid-btn text-slate-700 text-xs font-medium cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={savingEdit} className="px-5 py-2 rounded-full lx-liquid-blue text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                {savingEdit ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive Confirm Modal */}
      {isArchiveOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/25 backdrop-blur-sm" onClick={() => setIsArchiveOpen(false)} />
          <div className="relative w-full max-w-sm lx-glass-flyout rounded-[28px] p-5 z-10 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Archive {customer.name}?</h3>
                <p className="text-xs text-slate-600 mt-1">
                  All saved slips and payment history stay safely preserved.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setIsArchiveOpen(false)} className="px-4 py-2 rounded-full lx-liquid-btn text-slate-700 text-xs font-medium cursor-pointer">
                Cancel
              </button>
              <button type="button" disabled={archiving} onClick={handleArchive} className="px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50">
                {archiving ? 'Archiving...' : 'Archive'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center hover:bg-white/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Full scanned slip"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-2xl shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
