import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  RotateCcw,
  Check,
  AlertTriangle,
  Plus,
  Trash2,
  UserPlus,
  ZoomIn,
  ZoomOut,
  Eye,
  FileText,
  ChevronLeft,
  ChevronRight,
  Copy,
  AlertCircle,
  Loader2,
  Tag,
} from 'lucide-react';
import {
  Customer,
  ExtractionPipelineOutput,
  ExtractedLineItem,
  SuggestedItemPrice,
  TransactionType,
} from '../../types';
import { api } from '../../api/client';

interface DocumentReviewWorkspaceProps {
  extraction: ExtractionPipelineOutput;
  customers: Customer[];
  preselectedCustomerId?: string;
  onCancel: () => void;
  onRetry: () => void;
  onSuccess: (customerId?: string) => void;
  onCustomerCreated?: () => void;
}

function toInputDate(val: string | null | undefined): string {
  if (!val) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) return val;
  const parsed = new Date(val);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }
  return '';
}

function numOrBlank(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '';
  return String(val);
}

const UNIT_OPTIONS = ['', 'kg', 'gm', 'L', 'ml', 'pkt', 'bag', 'pc', 'dz', 'box'];

export const DocumentReviewWorkspace: React.FC<DocumentReviewWorkspaceProps> = ({
  extraction,
  customers,
  preselectedCustomerId,
  onCancel,
  onRetry,
  onSuccess,
  onCustomerCreated,
}) => {
  const initialData = extraction.extracted;

  // Simple slip mode by default; advanced invoice tucked cleanly behind toggle
  const [workflowMode, setWorkflowMode] = useState<'simple' | 'advanced'>(
    extraction.recommendedWorkflow || 'simple'
  );

  // Preview pane
  const [activePage, setActivePage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [previewMode, setPreviewMode] = useState<'visual' | 'text'>('visual');

  // Local customer list
  const [localCustomers, setLocalCustomers] = useState<Customer[]>(customers);
  useEffect(() => {
    setLocalCustomers(customers);
  }, [customers]);

  // Context-aware customer state
  const [selectedPartyId, setSelectedPartyId] = useState<string>(
    preselectedCustomerId || extraction.matchedParty?.id || ''
  );
  const [showPartyPicker, setShowPartyPicker] = useState<boolean>(!preselectedCustomerId);
  const [partySearch, setPartySearch] = useState('');
  const [showCreateParty, setShowCreateParty] = useState(false);
  const [newPartyName, setNewPartyName] = useState<string>(
    initialData.customerName || initialData.sellerName || ''
  );
  const [newPartyPhone, setNewPartyPhone] = useState<string>(initialData.customerPhone || '');
  const [creatingParty, setCreatingParty] = useState(false);
  const [partyError, setPartyError] = useState<string | null>(null);

  // Explicit payment status — NEVER auto-guessed
  const [simplePaymentStatus, setSimplePaymentStatus] = useState<'due' | 'paid' | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>(
    initialData.paymentMethod && initialData.paymentMethod !== 'credit'
      ? initialData.paymentMethod
      : 'cash'
  );

  // Items — start with extracted items, or one ready blank row when OCR found 0 items on a slip
  const [items, setItems] = useState<ExtractedLineItem[]>(() => {
    if (initialData.items && initialData.items.length > 0) {
      return initialData.items;
    }
    return [];
  });

  // Real SQLite last-price hints (initial from extraction + live lookup when user adds/edits item names)
  const [priceHints, setPriceHints] = useState<Record<string, SuggestedItemPrice>>(
    extraction.suggestedPrices || {}
  );

  // Totals & notes
  const [totalAmountStr, setTotalAmountStr] = useState<string>(numOrBlank(initialData.totalAmount));
  const [notes, setNotes] = useState<string>(initialData.notes || '');

  // Advanced-only fields (only shown when user clicks "Full invoice")
  const [txType, setTxType] = useState<TransactionType>(
    preselectedCustomerId ? 'sale' : initialData.transactionTypeSuggestion || 'sale'
  );
  const [invoiceNumber, setInvoiceNumber] = useState<string>(initialData.invoiceNumber || '');
  const [invoiceDate, setInvoiceDate] = useState<string>(toInputDate(initialData.invoiceDate));
  const [dueDate, setDueDate] = useState<string>(toInputDate(initialData.dueDate));
  const [sellerName, setSellerName] = useState<string>(initialData.sellerName || '');
  const [sellerGstin, setSellerGstin] = useState<string>(
    initialData.sellerGstin || initialData.gstin || ''
  );
  const [subtotalStr, setSubtotalStr] = useState<string>(numOrBlank(initialData.subtotal));
  const [discountStr, setDiscountStr] = useState<string>(numOrBlank(initialData.discount));
  const [cgstStr, setCgstStr] = useState<string>(numOrBlank(initialData.cgst));
  const [sgstStr, setSgstStr] = useState<string>(numOrBlank(initialData.sgst));
  const [igstStr, setIgstStr] = useState<string>(numOrBlank(initialData.igst));
  const [amountPaidStr, setAmountPaidStr] = useState<string>(numOrBlank(initialData.amountPaid));

  // Save state
  const idempotencyKey = useMemo(
    () => `doc_${extraction.documentId}_${Date.now()}`,
    [extraction.documentId]
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const selectedParty = useMemo(
    () => localCustomers.find((c) => c.id === selectedPartyId) || null,
    [localCustomers, selectedPartyId]
  );

  // Detect if the slip mentions a DIFFERENT person than the open chat customer
  const mismatchName = useMemo(() => {
    if (!preselectedCustomerId || !selectedParty) return null;
    const rawSlipName = (initialData.customerName || '').trim();
    const engSlipName = (initialData.customerNameEnglish || '').trim();
    if (!rawSlipName) return null;
    const selLower = selectedParty.name.toLowerCase();
    const matchesRaw =
      selLower.includes(rawSlipName.toLowerCase()) || rawSlipName.toLowerCase().includes(selLower);
    const matchesEng =
      engSlipName &&
      (selLower.includes(engSlipName.toLowerCase()) || engSlipName.toLowerCase().includes(selLower));
    if (matchesRaw || matchesEng) return null;
    return rawSlipName;
  }, [preselectedCustomerId, selectedParty, initialData.customerName, initialData.customerNameEnglish]);

  const missingKeyWarning = extraction.warnings?.find((w) => w.code === 'AI_KEY_MISSING');
  const aiFailedWarning = extraction.warnings?.find((w) => w.code === 'AI_EXTRACTION_FAILED');

  const itemsMissingPriceCount = useMemo(
    () => items.filter((it) => it.name.trim() && (it.total === null || it.total === undefined)).length,
    [items]
  );

  const totalNum = parseFloat(totalAmountStr || '0') || 0;
  const paidNum =
    workflowMode === 'simple'
      ? simplePaymentStatus === 'paid'
        ? totalNum
        : 0
      : parseFloat(amountPaidStr || '0') || 0;
  const outstandingNum = Math.max(0, Number((totalNum - paidNum).toFixed(2)));

  const filteredParties = useMemo(() => {
    const q = partySearch.trim().toLowerCase();
    if (!q) return localCustomers;
    return localCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.notes || '').toLowerCase().includes(q)
    );
  }, [localCustomers, partySearch]);

  const recalcSimpleTotal = (nextItems: ExtractedLineItem[]) => {
    const priced = nextItems.filter((it) => it.total !== null && it.total !== undefined);
    if (priced.length > 0) {
      const sum = priced.reduce((s, it) => s + (it.total || 0), 0);
      setTotalAmountStr(String(Number(sum.toFixed(2))));
    }
  };

  const handleLookupPrice = async (itemName: string) => {
    const key = itemName.trim().toLowerCase();
    if (!key || key.length < 2 || priceHints[key]) return;
    try {
      const res = await api.getLastItemPrice(itemName.trim(), selectedPartyId || undefined);
      if (res.suggestion) {
        setPriceHints((prev) => ({
          ...prev,
          [key]: res.suggestion as SuggestedItemPrice,
        }));
      }
    } catch {
      // non-fatal hint lookup
    }
  };

  const handleSimpleItemChange = (
    idx: number,
    field: 'name' | 'quantity' | 'unit' | 'total',
    rawVal: string
  ) => {
    const next = [...items];
    const row = { ...next[idx] };
    if (field === 'name') {
      row.name = rawVal;
    } else if (field === 'unit') {
      row.unit = rawVal || null;
    } else if (field === 'quantity') {
      const parsed = rawVal === '' ? null : Number(rawVal);
      row.quantity = parsed !== null && !Number.isNaN(parsed) ? parsed : null;
      if (row.quantity && row.total !== null) {
        row.unitPrice = Number((row.total / row.quantity).toFixed(2));
      }
    } else if (field === 'total') {
      const parsed = rawVal === '' ? null : Number(rawVal);
      row.total = parsed !== null && !Number.isNaN(parsed) ? Math.max(0, parsed) : null;
      if (row.total !== null && row.quantity && row.quantity > 0) {
        row.unitPrice = Number((row.total / row.quantity).toFixed(2));
      } else {
        row.unitPrice = row.total;
      }
    }
    next[idx] = row;
    setItems(next);
    if (field === 'total') {
      recalcSimpleTotal(next);
    }
  };

  const handleApplyHint = (idx: number, hint: SuggestedItemPrice) => {
    const next = [...items];
    const row = { ...next[idx] };
    const qty = row.quantity && row.quantity > 0 ? row.quantity : 1;
    const computed = Number((hint.unitPrice * qty).toFixed(2));
    row.unitPrice = hint.unitPrice;
    row.total = computed;
    if (!row.unit && hint.unit) row.unit = hint.unit;
    next[idx] = row;
    setItems(next);
    recalcSimpleTotal(next);
  };

  const handleAddLine = () => {
    setItems((prev) => [
      ...prev,
      {
        name: '',
        quantity: null,
        unit: null,
        unitPrice: null,
        discount: null,
        taxRate: null,
        cgst: null,
        sgst: null,
        igst: null,
        total: null,
      },
    ]);
  };

  const handleRemoveLine = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    setItems(next);
    recalcSimpleTotal(next);
  };

  const handleSwitchToMismatchName = () => {
    if (!mismatchName) return;
    const match = localCustomers.find(
      (c) =>
        c.name.toLowerCase() === mismatchName.toLowerCase() ||
        (initialData.customerNameEnglish &&
          c.name.toLowerCase() === initialData.customerNameEnglish.toLowerCase())
    );
    if (match) {
      setSelectedPartyId(match.id);
      setShowPartyPicker(false);
    } else {
      setNewPartyName(mismatchName);
      setShowPartyPicker(true);
      setShowCreateParty(true);
    }
  };

  const handleCreateParty = async () => {
    setPartyError(null);
    if (!newPartyName.trim()) {
      setPartyError('Enter a name first.');
      return;
    }
    setCreatingParty(true);
    try {
      const notesAlias =
        initialData.customerNameEnglish &&
        initialData.customerNameEnglish.toLowerCase() !== newPartyName.trim().toLowerCase()
          ? `Alias: ${initialData.customerNameEnglish}`
          : undefined;
      const created = await api.createCustomer({
        name: newPartyName.trim(),
        phone: newPartyPhone.trim() || undefined,
        notes: notesAlias,
      });
      setLocalCustomers((prev) => [created, ...prev]);
      setSelectedPartyId(created.id);
      setShowCreateParty(false);
      setShowPartyPicker(false);
      if (onCustomerCreated) onCustomerCreated();
    } catch (err: any) {
      setPartyError(err?.message || 'Could not create person.');
    } finally {
      setCreatingParty(false);
    }
  };

  const handleConfirmAndSave = async () => {
    setSaveError(null);

    if (workflowMode === 'simple' && !simplePaymentStatus) {
      setSaveError('Choose Udhaar or Paid before saving.');
      return;
    }

    if (!totalAmountStr || Number(totalAmountStr) <= 0) {
      setSaveError(
        itemsMissingPriceCount > 0
          ? 'Enter a price for the item(s) above or type the overall bill total.'
          : 'Enter the bill total (₹) before saving.'
      );
      return;
    }

    if (workflowMode === 'simple' && simplePaymentStatus === 'due' && !selectedPartyId) {
      setSaveError('Pick or add who this Udhaar is for.');
      setShowPartyPicker(true);
      return;
    }

    const validItems = items
      .filter((it) => it.name.trim())
      .map((it, idx) => {
        const qty = it.quantity && it.quantity > 0 ? it.quantity : 1;
        const unitLabel = (it.unit || '').trim();
        const baseName = it.name.trim();
        // Keep unit visible in item name (e.g. "Sugar (kg)") without losing "5" quantity
        const displayName =
          unitLabel && !baseName.toLowerCase().includes(unitLabel.toLowerCase())
            ? `${baseName} (${unitLabel})`
            : baseName;
        const total =
          it.total !== null && it.total !== undefined
            ? it.total
            : it.unitPrice !== null && it.unitPrice !== undefined
            ? Number((qty * it.unitPrice - (it.discount || 0)).toFixed(2))
            : 0;
        const unitP =
          it.unitPrice !== null && it.unitPrice !== undefined
            ? it.unitPrice
            : qty > 0 && total > 0
            ? Number((total / qty).toFixed(2))
            : total;
        return {
          id: `ext_${idx}`,
          name: displayName,
          quantity: qty,
          unitPrice: unitP,
          discount: workflowMode === 'simple' ? 0 : it.discount || 0,
          taxRate: workflowMode === 'simple' ? 0 : it.taxRate || 0,
          cgst: workflowMode === 'simple' ? 0 : it.cgst || 0,
          sgst: workflowMode === 'simple' ? 0 : it.sgst || 0,
          igst: workflowMode === 'simple' ? 0 : it.igst || 0,
          total,
        };
      });

    setIsSaving(true);
    try {
      const isSimple = workflowMode === 'simple';
      const effectivePaid = isSimple ? (simplePaymentStatus === 'paid' ? totalNum : 0) : paidNum;
      const effectiveUdhaar = isSimple ? (simplePaymentStatus === 'due' ? totalNum : 0) : outstandingNum;
      const effectiveMethod = isSimple
        ? simplePaymentStatus === 'due'
          ? 'credit'
          : paymentMethod || 'cash'
        : effectiveUdhaar > 0 && effectivePaid === 0
        ? 'credit'
        : paymentMethod || 'bank_transfer';

      const cgstNum = isSimple ? 0 : parseFloat(cgstStr || '0') || 0;
      const sgstNum = isSimple ? 0 : parseFloat(sgstStr || '0') || 0;
      const igstNum = isSimple ? 0 : parseFloat(igstStr || '0') || 0;
      const discNum = isSimple ? 0 : parseFloat(discountStr || '0') || 0;
      const subNum = isSimple ? totalNum : parseFloat(subtotalStr || '') || totalNum;

      const resolvedPartyName =
        selectedParty?.name ||
        initialData.customerName ||
        sellerName ||
        'Counter Sale';

      await api.createTransaction({
        customerId: selectedPartyId || undefined,
        customerName: resolvedPartyName,
        documentId: extraction.documentId,
        type: isSimple ? 'sale' : txType,
        items: validItems,
        subtotal: subNum,
        discountAmount: discNum,
        cgstAmount: cgstNum,
        sgstAmount: sgstNum,
        igstAmount: igstNum,
        taxAmount: cgstNum + sgstNum + igstNum,
        totalAmount: totalNum,
        paidAmount: effectivePaid,
        udhaarAmount: effectiveUdhaar,
        paymentMode: effectiveMethod,
        billNumber: invoiceNumber.trim() || undefined,
        date: invoiceDate ? new Date(invoiceDate).toISOString() : new Date().toISOString(),
        dueDate: dueDate ? new Date(dueDate).toISOString() : undefined,
        notes: notes.trim() || undefined,
        idempotencyKey,
      });

      onSuccess(selectedPartyId || undefined);
    } catch (err: any) {
      setSaveError(err?.message || 'Unable to save entry.');
    } finally {
      setIsSaving(false);
    }
  };

  const previewImage = extraction.previewPages?.[activePage] || null;
  const pageCount = extraction.previewPages?.length || 0;

  return (
    <div className="fixed inset-0 z-50 lx-chat-ambient flex flex-col overflow-hidden">
      {/* Soft blurred ambient orbs behind the review cards */}
      <div
        className="lx-ambient-orb-1 w-96 h-96 rounded-full absolute -top-24 right-10 pointer-events-none opacity-75"
        aria-hidden="true"
      />
      <div
        className="lx-ambient-orb-2 w-80 h-80 rounded-full absolute bottom-0 right-1/3 pointer-events-none opacity-70"
        aria-hidden="true"
      />

      {/* Frosted Liquid Glass Top Bar */}
      <header className="relative z-20 px-4 py-3 bg-white/58 backdrop-blur-2xl border-b border-white/75 flex items-center justify-between gap-3 shrink-0 shadow-[0_4px_20px_-10px_rgba(15,23,42,0.12)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel review"
            className="w-9 h-9 rounded-full lx-liquid-btn text-slate-700 hover:text-slate-900 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 truncate">Review Slip</h1>
            <p className="text-[11px] text-slate-500 truncate">
              {workflowMode === 'simple' ? 'Quick entry' : 'Full invoice'} · Check details before saving
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setWorkflowMode((m) => (m === 'simple' ? 'advanced' : 'simple'))}
            className="hidden sm:inline-flex px-3 py-1.5 rounded-full text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-white/60 cursor-pointer whitespace-nowrap transition-colors"
          >
            {workflowMode === 'simple' ? 'Full invoice' : 'Simple slip'}
          </button>
          <button
            type="button"
            onClick={onRetry}
            title="Scan another photo"
            className="px-3.5 py-2 rounded-full lx-liquid-btn text-slate-800 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Retry</span>
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={handleConfirmAndSave}
            data-testid="confirm-save-btn"
            className="px-4 py-2 rounded-full lx-liquid-blue text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-transform active:scale-95"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="relative z-10 grow overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT: Original Slip Preview */}
        <section className="lg:col-span-5 h-56 lg:h-full bg-slate-900/92 backdrop-blur-xl flex flex-col overflow-hidden relative shrink-0 border-r border-white/20">
          <div className="px-3.5 py-2 flex items-center justify-between text-slate-200 text-xs border-b border-white/10 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-white/10 backdrop-blur-md rounded-full">
              <button
                type="button"
                onClick={() => setPreviewMode('visual')}
                className={`px-3 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                  previewMode === 'visual' ? 'bg-white text-slate-900' : 'text-white/75 hover:text-white'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Photo</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('text')}
                className={`px-3 py-1 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                  previewMode === 'text' ? 'bg-white text-slate-900' : 'text-white/75 hover:text-white'
                }`}
              >
                <FileText className="w-3 h-3" />
                <span>Text</span>
              </button>
            </div>

            {previewMode === 'visual' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.75, z - 0.25))}
                  aria-label="Zoom out"
                  className="p-1.5 rounded-full hover:bg-white/15 cursor-pointer transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] tabular-nums w-9 text-center">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))}
                  aria-label="Zoom in"
                  className="p-1.5 rounded-full hover:bg-white/15 cursor-pointer transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="grow overflow-auto p-4 flex items-center justify-center">
            {previewMode === 'visual' && previewImage ? (
              <img
                src={previewImage}
                alt="Scanned slip"
                referrerPolicy="no-referrer"
                className="rounded-2xl shadow-2xl object-contain transition-transform origin-center"
                style={{ transform: `scale(${zoom})`, maxHeight: '100%', maxWidth: '100%' }}
              />
            ) : (
              <pre className="w-full h-full overflow-auto text-xs font-mono text-slate-100/90 bg-white/8 rounded-2xl p-3 whitespace-pre-wrap ring-1 ring-white/10">
                {extraction.rawText || '(No text extracted)'}
              </pre>
            )}
          </div>

          {pageCount > 1 && previewMode === 'visual' && (
            <div className="px-3 py-2 flex items-center justify-center gap-3 text-xs text-white/80 border-t border-white/10 shrink-0">
              <button
                type="button"
                disabled={activePage === 0}
                onClick={() => setActivePage((p) => Math.max(0, p - 1))}
                className="p-1 rounded-full hover:bg-white/15 disabled:opacity-30 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="tabular-nums">
                Page {activePage + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={activePage >= pageCount - 1}
                onClick={() => setActivePage((p) => Math.min(pageCount - 1, p + 1))}
                className="p-1 rounded-full hover:bg-white/15 disabled:opacity-30 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>

        {/* RIGHT: Clean Liquid Glass Slip Review Form */}
        <section className="lg:col-span-7 overflow-y-auto lx-scroll p-4 sm:p-6 pb-28">
          <div className="max-w-xl mx-auto space-y-5">
            {/* Honest Missing GEMINI_API_KEY Notice */}
            {missingKeyWarning && (
              <div className="p-3.5 rounded-[22px] bg-rose-50/85 backdrop-blur-xl ring-1 ring-rose-200/80 text-rose-700 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <div className="space-y-0.5">
                  <p className="font-semibold">Handwriting AI not connected yet</p>
                  <p className="text-slate-700 leading-relaxed">
                    Add <span className="font-mono text-[11px]">GEMINI_API_KEY</span> in <strong>Settings &gt; Secrets</strong> to automatically read Hindi &amp; English handwriting. You can still log the item and price below while looking at the photo.
                  </p>
                </div>
              </div>
            )}

            {/* Honest AI Extraction Failure Notice */}
            {aiFailedWarning && (
              <div className="p-3.5 rounded-[22px] bg-amber-50/90 backdrop-blur-xl ring-1 ring-amber-200/80 text-amber-800 text-xs flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <div className="space-y-0.5">
                  <p className="font-semibold">Could not auto-read this photo</p>
                  <p className="text-slate-700 leading-relaxed">{aiFailedWarning.message}</p>
                </div>
              </div>
            )}

            {/* Duplicate Warning */}
            {extraction.duplicateWarning?.isDuplicate && (
              <div className="p-3 rounded-[20px] bg-amber-50/85 backdrop-blur-xl ring-1 ring-amber-200/80 text-amber-800 text-xs flex items-start gap-2">
                <Copy className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>{extraction.duplicateWarning.reason}</span>
              </div>
            )}

            {/* Save Error */}
            {saveError && (
              <div className="p-3 rounded-[20px] bg-rose-50/90 backdrop-blur-xl ring-1 ring-rose-200/80 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{saveError}</span>
              </div>
            )}

            {/* 1. CONTEXT-AWARE PERSON HEADER (No bloat inside a customer's chat!) */}
            {!showPartyPicker && selectedParty ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-[22px] lx-bubble-glass">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-full lx-liquid-blue text-white text-xs font-semibold flex items-center justify-center shrink-0">
                      {selectedParty.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-500">Adding to</p>
                      <p className="text-sm font-semibold text-slate-900 truncate">{selectedParty.name}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPartyPicker(true)}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 px-3 py-1.5 rounded-full hover:bg-blue-50/70 cursor-pointer shrink-0 transition-colors"
                  >
                    Change
                  </button>
                </div>

                {/* Mismatch Guard when slip says someone else (e.g. Suresh inside Rahul's chat!) */}
                {mismatchName && (
                  <div className="px-4 py-2.5 rounded-[20px] bg-rose-50/85 backdrop-blur-xl ring-1 ring-rose-200/80 text-slate-800 text-xs flex items-center justify-between gap-3">
                    <span>
                      Slip mentions <strong>"{mismatchName}"</strong>
                      {initialData.customerNameEnglish && initialData.customerNameEnglish !== mismatchName
                        ? ` (${initialData.customerNameEnglish})`
                        : ''}
                    </span>
                    <button
                      type="button"
                      onClick={handleSwitchToMismatchName}
                      className="font-semibold text-rose-600 hover:text-rose-700 underline shrink-0 cursor-pointer"
                    >
                      Switch to {mismatchName}?
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="lx-bubble-glass rounded-[24px] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-900">Who is this for?</label>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateParty((v) => !v);
                      setPartyError(null);
                    }}
                    className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{showCreateParty ? 'Pick existing' : 'New person'}</span>
                  </button>
                </div>

                {!showCreateParty ? (
                  <div className="space-y-2">
                    <input
                      type="search"
                      value={partySearch}
                      onChange={(e) => setPartySearch(e.target.value)}
                      placeholder="Search name..."
                      className="w-full px-3.5 py-2 rounded-xl bg-white/75 text-xs text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                    />
                    <select
                      value={selectedPartyId}
                      onChange={(e) => {
                        setSelectedPartyId(e.target.value);
                        if (e.target.value && preselectedCustomerId) setShowPartyPicker(false);
                      }}
                      className="w-full px-3.5 py-2 rounded-xl bg-white/85 text-xs font-medium text-slate-900 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                    >
                      <option value="">Select a person...</option>
                      {filteredParties.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.phone ? ` · ${c.phone}` : ''}
                        </option>
                      ))}
                    </select>
                    {!selectedPartyId && initialData.customerName && (
                      <div className="flex items-center justify-between text-xs text-blue-700 pt-1">
                        <span>
                          Detected: <strong>{initialData.customerName}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewPartyName(initialData.customerName || '');
                            setShowCreateParty(true);
                          }}
                          className="font-semibold underline cursor-pointer"
                        >
                          Add "{initialData.customerName}"
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {partyError && <p className="text-xs text-rose-600 font-medium">{partyError}</p>}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={newPartyName}
                        onChange={(e) => setNewPartyName(e.target.value)}
                        placeholder="Name * (e.g. Suresh / सुरेश)"
                        className="px-3.5 py-2 rounded-xl bg-white/80 text-xs font-medium text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                      />
                      <input
                        type="text"
                        value={newPartyPhone}
                        onChange={(e) => setNewPartyPhone(e.target.value)}
                        placeholder="Phone (Optional)"
                        className="px-3.5 py-2 rounded-xl bg-white/80 text-xs text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCreateParty(false)}
                        className="px-3.5 py-1.5 rounded-full lx-liquid-btn text-xs text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={creatingParty}
                        onClick={handleCreateParty}
                        className="px-4 py-1.5 rounded-full lx-liquid-blue text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {creatingParty ? 'Adding...' : 'Add & Select'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 2. ITEMS & PRICES (Qty + Unit + Missing Price Prompt + Last Price Hint!) */}
            <div className="lx-bubble-glass rounded-[24px] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-xs font-semibold text-slate-900">Items &amp; Prices</h2>
                  {itemsMissingPriceCount > 0 && (
                    <span className="text-[11px] font-medium text-rose-600">
                      · Add price for {itemsMissingPriceCount}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add item</span>
                </button>
              </div>

              {items.length === 0 ? (
                <div className="py-5 text-center space-y-2.5 rounded-2xl bg-white/50 ring-1 ring-white/70">
                  <p className="text-xs text-slate-500">
                    No items found on the photo yet.
                  </p>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="px-3.5 py-2 rounded-full lx-liquid-blue text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add item (e.g. Sugar 5 kg)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((it, idx) => {
                    const priceMissing =
                      it.name.trim().length > 0 && (it.total === null || it.total === undefined);
                    const hint = priceHints[it.name.trim().toLowerCase()];
                    const qtyForHint = it.quantity && it.quantity > 0 ? it.quantity : 1;
                    const suggestedTotal = hint ? Number((hint.unitPrice * qtyForHint).toFixed(2)) : 0;

                    return (
                      <div key={idx} className="space-y-1.5 pb-2.5 border-b border-slate-900/6 last:border-b-0 last:pb-0">
                        <div className="grid grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={it.name}
                            onChange={(e) => handleSimpleItemChange(idx, 'name', e.target.value)}
                            onBlur={(e) => handleLookupPrice(e.target.value)}
                            placeholder="Item (e.g. Sugar)"
                            className="col-span-5 px-3 py-2 rounded-xl bg-white/80 text-xs font-medium text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                          />
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={it.quantity ?? ''}
                            onChange={(e) => handleSimpleItemChange(idx, 'quantity', e.target.value)}
                            placeholder="Qty"
                            className="col-span-2 px-2 py-2 rounded-xl bg-white/80 text-xs text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                          />
                          <select
                            value={it.unit || ''}
                            onChange={(e) => handleSimpleItemChange(idx, 'unit', e.target.value)}
                            className="col-span-2 px-1.5 py-2 rounded-xl bg-white/80 text-xs text-slate-700 ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
                          >
                            <option value="">unit</option>
                            {UNIT_OPTIONS.filter(Boolean).map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                          <div className="col-span-2 relative">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              value={it.total ?? ''}
                              onChange={(e) => handleSimpleItemChange(idx, 'total', e.target.value)}
                              placeholder="₹ Add"
                              className={`w-full px-2 py-2 rounded-xl text-xs font-semibold tabular-nums focus:outline-none ${
                                priceMissing
                                  ? 'bg-rose-50/90 text-rose-700 placeholder:text-rose-500 ring-1 ring-rose-300'
                                  : 'bg-white/80 text-slate-900 ring-1 ring-slate-900/8 focus:ring-2 focus:ring-blue-500/35'
                              }`}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(idx)}
                            aria-label="Remove item"
                            className="col-span-1 flex items-center justify-center p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* One-tap last recorded price hint when missing */}
                        {priceMissing && hint && (
                          <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-emerald-50/85 ring-1 ring-emerald-200/70 text-[11px] text-emerald-700">
                            <span className="flex items-center gap-1">
                              <Tag className="w-3 h-3 shrink-0" />
                              <span>
                                Last price: ₹{hint.unitPrice}
                                {it.unit ? `/${it.unit}` : ''}
                                {hint.lastDate ? ` (${hint.lastDate})` : ''}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleApplyHint(idx, hint)}
                              className="font-semibold underline cursor-pointer shrink-0 hover:text-emerald-800"
                            >
                              Use ₹{suggestedTotal}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. TOTAL (₹) */}
            <div className="lx-bubble-glass rounded-[24px] p-4 flex items-center justify-between gap-4">
              <div>
                <label htmlFor="slip-total-input" className="text-xs font-semibold text-slate-900 block">
                  Bill Total (₹)
                </label>
                <span className="text-[11px] text-slate-500">
                  {itemsMissingPriceCount > 0 && !totalAmountStr
                    ? 'Enter item price above or total here'
                    : 'Auto-sums from item prices'}
                </span>
              </div>
              <div className="relative w-36 shrink-0">
                <span className="absolute left-3 top-2.5 text-sm font-semibold text-slate-500">₹</span>
                <input
                  id="slip-total-input"
                  type="number"
                  step="any"
                  min="0"
                  value={totalAmountStr}
                  onChange={(e) => setTotalAmountStr(e.target.value)}
                  placeholder="0"
                  className="w-full pl-7 pr-3 py-2 rounded-xl bg-white/85 text-right text-base font-semibold text-slate-900 tabular-nums ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>
            </div>

            {/* 4. UDHAAR OR PAID? */}
            <div className="lx-bubble-glass rounded-[24px] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-900">Payment Status</span>
                {initialData.paymentMethod && (
                  <span className="text-[11px] text-slate-500">
                    Detected: <strong className="uppercase text-slate-900">{initialData.paymentMethod}</strong>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSimplePaymentStatus('due')}
                  className={`py-3 px-4 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                    simplePaymentStatus === 'due'
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-600/25'
                      : 'bg-white/70 text-slate-800 ring-1 ring-slate-900/8 hover:bg-rose-50/80 hover:text-rose-700'
                  }`}
                >
                  Udhaar (Due)
                </button>
                <button
                  type="button"
                  onClick={() => setSimplePaymentStatus('paid')}
                  className={`py-3 px-4 rounded-2xl text-xs font-semibold transition-all cursor-pointer ${
                    simplePaymentStatus === 'paid'
                      ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
                      : 'bg-white/70 text-slate-800 ring-1 ring-slate-900/8 hover:bg-emerald-50/80 hover:text-emerald-700'
                  }`}
                >
                  Paid
                </button>
              </div>

              {simplePaymentStatus === 'paid' && (
                <div className="flex items-center gap-1.5 pt-1">
                  {(['cash', 'upi', 'card', 'bank_transfer'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`flex-1 py-1.5 text-[11px] font-medium rounded-full cursor-pointer transition-all ${
                        paymentMethod === m
                          ? 'lx-liquid-blue text-white'
                          : 'bg-white/70 text-slate-600 ring-1 ring-slate-900/6 hover:text-slate-900'
                      }`}
                    >
                      {m === 'bank_transfer' ? 'Bank' : m === 'upi' ? 'UPI' : m.charAt(0).toUpperCase() + m.slice(1)}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* 5. OPTIONAL NOTE */}
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note (e.g. Paid UPI, sent by Raju)"
              className="w-full px-4 py-3 rounded-[20px] lx-bubble-glass text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/35"
            />

            {/* OPTIONAL ADVANCED INVOICE DETAILS (only when toggled) */}
            {workflowMode === 'advanced' && (
              <div className="lx-bubble-glass rounded-[24px] p-4 space-y-3 text-xs">
                <h3 className="font-semibold text-slate-900">Full Invoice Details</h3>
                <div className="flex items-center gap-1.5">
                  {(['sale', 'purchase', 'expense'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTxType(t)}
                      className={`flex-1 py-1.5 rounded-full capitalize font-medium cursor-pointer transition-all ${
                        txType === t
                          ? 'lx-liquid-blue text-white'
                          : 'bg-white/70 text-slate-600 ring-1 ring-slate-900/6'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="Invoice #" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input value={sellerName} onChange={(e) => setSellerName(e.target.value)} placeholder="Seller Name" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input value={sellerGstin} onChange={(e) => setSellerGstin(e.target.value)} placeholder="GSTIN" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 uppercase font-mono ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="number" value={subtotalStr} onChange={(e) => setSubtotalStr(e.target.value)} placeholder="Subtotal" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="number" value={discountStr} onChange={(e) => setDiscountStr(e.target.value)} placeholder="Discount" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="number" value={cgstStr} onChange={(e) => setCgstStr(e.target.value)} placeholder="CGST" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="number" value={sgstStr} onChange={(e) => setSgstStr(e.target.value)} placeholder="SGST" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="number" value={igstStr} onChange={(e) => setIgstStr(e.target.value)} placeholder="IGST" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="number" value={amountPaidStr} onChange={(e) => setAmountPaidStr(e.target.value)} placeholder="Amount Paid" className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 tabular-nums ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="px-3 py-2 rounded-xl bg-white/80 text-slate-900 ring-1 ring-slate-900/8 focus:outline-none focus:ring-2 focus:ring-blue-500/35" />
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
