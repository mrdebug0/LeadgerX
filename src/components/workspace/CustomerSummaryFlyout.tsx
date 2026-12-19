import React, { useMemo, useState } from 'react';
import { X, Copy, Check, FileDown, FileSpreadsheet, MessageCircle, ShoppingBag } from 'lucide-react';
import { Customer, Transaction } from '../../types';

interface CustomerSummaryFlyoutProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer;
  timeline: Transaction[];
  storeName: string;
  onDownloadPdf: () => void;
  onDownloadCsv: () => void;
}

export const CustomerSummaryFlyout: React.FC<CustomerSummaryFlyoutProps> = ({
  isOpen,
  onClose,
  customer,
  timeline,
  storeName,
  onDownloadPdf,
  onDownloadCsv,
}) => {
  const [reminderLang, setReminderLang] = useState<'english' | 'hinglish'>('hinglish');
  const [copied, setCopied] = useState(false);

  const summary = useMemo(() => {
    const itemMap = new Map<string, { name: string; qty: number; total: number }>();
    let lastPayment: Transaction | null = null;
    let totalPaid = 0;

    for (const tx of timeline) {
      if (tx.items && tx.items.length > 0) {
        for (const it of tx.items) {
          const key = (it.name || '').trim().toLowerCase();
          if (!key) continue;
          const prev = itemMap.get(key) || { name: it.name.trim(), qty: 0, total: 0 };
          prev.qty += Number(it.quantity) || 1;
          prev.total += Number(it.total) || 0;
          itemMap.set(key, prev);
        }
      }
      if (tx.paidAmount > 0) {
        totalPaid += tx.paidAmount;
        if (
          !lastPayment ||
          new Date(tx.date).getTime() > new Date(lastPayment.date).getTime()
        ) {
          lastPayment = tx;
        }
      }
    }

    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 12);

    return { topItems, lastPayment, totalPaid };
  }, [timeline]);

  if (!isOpen) return null;

  const amt = Math.abs(customer.pendingUdhaar).toLocaleString('en-IN');
  const reminderMessage =
    customer.pendingUdhaar > 0
      ? reminderLang === 'hinglish'
        ? `Namaste ${customer.name} ji, ${storeName} ke hisaab mein aapka ₹${amt} udhaar baaki hai. Kripya samay milte hi payment kar dein. Dhanyavaad!`
        : `Hello ${customer.name}, a friendly reminder from ${storeName} that your pending balance is ₹${amt}. Please settle when convenient. Thank you!`
      : `Hello ${customer.name}, your account with ${storeName} is completely settled (₹0 pending). Thank you for your business!`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reminderMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored in restricted clipboard contexts
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-slate-900/20 backdrop-blur-[4px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-label={`Summary for ${customer.name}`}
        className="relative w-full max-w-sm h-full lx-glass-flyout flex flex-col z-10 overflow-hidden"
      >
        <div className="px-5 py-4 flex items-center justify-between border-b border-slate-900/6 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 truncate">{customer.name}</h2>
            <p className="text-[11px] text-slate-500 truncate">
              {customer.phone || 'Local contact'} · Summary
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close summary"
            className="w-9 h-9 rounded-full lx-liquid-btn text-slate-700 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grow overflow-y-auto lx-scroll p-5 space-y-6">
          {/* Balance Snapshot */}
          <div
            className={`rounded-[24px] p-4 backdrop-blur-xl ring-1 ${
              customer.pendingUdhaar > 0
                ? 'bg-rose-50/80 ring-rose-200/70 text-slate-900'
                : 'bg-emerald-50/80 ring-emerald-200/70 text-slate-900'
            }`}
          >
            <p className="text-xs text-slate-600">
              {customer.pendingUdhaar > 0
                ? 'Pending Udhaar'
                : customer.pendingUdhaar < 0
                ? 'Advance Credit'
                : 'Account Status'}
            </p>
            <p
              className={`text-2xl font-semibold tabular-nums mt-0.5 ${
                customer.pendingUdhaar > 0 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {customer.pendingUdhaar === 0 ? 'Settled' : `₹${amt}`}
            </p>
            <div className="flex items-center gap-3 mt-3 pt-3 border-t border-slate-900/8 text-xs text-slate-700">
              <span>
                Total <strong className="tabular-nums text-slate-900">₹{customer.totalBusiness.toLocaleString('en-IN')}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Paid <strong className="tabular-nums text-slate-900">₹{summary.totalPaid.toLocaleString('en-IN')}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                <strong className="tabular-nums text-slate-900">{timeline.length}</strong> entries
              </span>
            </div>
            {summary.lastPayment && (
              <p className="text-[11px] text-slate-600 mt-2">
                Last payment: ₹{summary.lastPayment.paidAmount.toLocaleString('en-IN')} on{' '}
                {new Date(summary.lastPayment.date).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </p>
            )}
          </div>

          {/* Items Bought */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
              <ShoppingBag className="w-3.5 h-3.5 text-blue-600" />
              <span>Items Bought</span>
            </div>
            {summary.topItems.length === 0 ? (
              <p className="text-xs text-slate-500">No itemized products recorded yet.</p>
            ) : (
              <div className="lx-bubble-glass rounded-[22px] divide-y divide-slate-900/6">
                {summary.topItems.map((it) => (
                  <div key={it.name} className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{it.name}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">Qty {Number(it.qty.toFixed(2))}</p>
                    </div>
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                      {it.total > 0 ? `₹${it.total.toLocaleString('en-IN')}` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* WhatsApp Reminder Copy */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                <span>Reminder Message</span>
              </div>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-900/6 rounded-full">
                <button
                  type="button"
                  onClick={() => setReminderLang('hinglish')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full cursor-pointer transition-all ${
                    reminderLang === 'hinglish'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hinglish
                </button>
                <button
                  type="button"
                  onClick={() => setReminderLang('english')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-full cursor-pointer transition-all ${
                    reminderLang === 'english'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            <div className="lx-bubble-glass rounded-[22px] p-3.5 space-y-3">
              <p className="text-xs text-slate-700 leading-relaxed">{reminderMessage}</p>
              <button
                type="button"
                onClick={handleCopy}
                className="w-full py-2.5 px-4 rounded-full lx-liquid-blue text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-transform active:scale-[0.98] cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Message'}</span>
              </button>
            </div>
          </div>

          {/* Exports */}
          <div className="space-y-2 pt-2 border-t border-slate-900/6">
            <p className="text-xs font-semibold text-slate-900">Export {customer.name}</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onDownloadPdf}
                className="py-2.5 px-3 rounded-full lx-liquid-btn text-xs font-medium text-slate-900 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5 text-rose-600" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={onDownloadCsv}
                className="py-2.5 px-3 rounded-full lx-liquid-btn text-xs font-medium text-slate-900 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>CSV</span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
