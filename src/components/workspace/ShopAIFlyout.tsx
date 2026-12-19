import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, ArrowUpRight, AlertCircle, Loader2 } from 'lucide-react';
import { LedgerAskResponse } from '../../types';
import { api } from '../../api/client';

interface ShopAIFlyoutProps {
  isOpen: boolean;
  onClose: () => void;
  storeName: string;
  initialPrompt?: string;
  onSelectCustomer: (customerId: string) => void;
}

interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: LedgerAskResponse;
  error?: string;
}

const SUGGESTED_PROMPTS = [
  'Who owes me the most Udhaar?',
  'Summarize this week',
  'How much total Udhaar is pending?',
  'Aaj kitna kaam hua?',
];

export const ShopAIFlyout: React.FC<ShopAIFlyoutProps> = ({
  isOpen,
  onClose,
  storeName,
  initialPrompt,
  onSelectCustomer,
}) => {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const consumedInitial = useRef<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 120);
      if (initialPrompt && initialPrompt.trim() && consumedInitial.current !== initialPrompt) {
        consumedInitial.current = initialPrompt;
        handleAsk(initialPrompt.trim());
      }
    } else {
      consumedInitial.current = null;
    }
  }, [isOpen, initialPrompt]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const handleAsk = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || loading) return;

    const userMsg: AIMessage = { id: `u_${Date.now()}`, role: 'user', text: q };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await api.askLedgerAI({ question: q });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          response: res,
        },
      ]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          text: '',
          error: err?.message || 'Unable to answer right now.',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-slate-900/20 backdrop-blur-[4px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-label="Khata AI Assistant"
        className="relative w-full max-w-md h-full lx-chat-ambient flex flex-col z-10 overflow-hidden shadow-2xl border-l border-white/70"
      >
        {/* Blurred ambient orbs behind the glass flyout */}
        <div
          className="lx-ambient-orb-1 w-72 h-72 rounded-full absolute -top-16 -right-12 pointer-events-none opacity-80"
          aria-hidden="true"
        />
        <div
          className="lx-ambient-orb-3 w-64 h-64 rounded-full absolute bottom-12 -left-16 pointer-events-none opacity-75"
          aria-hidden="true"
        />

        {/* Frosted Liquid Glass Header */}
        <div className="relative z-10 px-5 py-4 flex items-center justify-between shrink-0 bg-white/55 backdrop-blur-2xl border-b border-white/70">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-600 to-indigo-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-blue-600/25">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-slate-900 tracking-tight truncate">Khata AI</h2>
              <p className="text-[11px] text-slate-500 truncate">{storeName} · English, Hindi & Hinglish</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI flyout"
            className="w-9 h-9 rounded-full lx-liquid-btn text-slate-700 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Messages */}
        <div ref={scrollRef} className="relative z-10 grow overflow-y-auto lx-scroll px-5 py-5 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-5 pt-2">
              <div className="space-y-1.5">
                <p className="text-base font-semibold text-slate-900 tracking-tight">
                  Ask anything about your notebook.
                </p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Answers come directly from your saved customers, items, Udhaar balances, and payments.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-500">Try asking</p>
                <div className="flex flex-col gap-2">
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => handleAsk(prompt)}
                      className="text-left px-4 py-2.5 rounded-full lx-liquid-btn text-xs font-medium text-slate-800 hover:text-blue-700 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span>{prompt}</span>
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-blue-600/70" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
                {msg.role === 'user' ? (
                  <div className="max-w-[85%] px-4 py-2.5 lx-bubble-right lx-liquid-blue text-white text-xs font-medium leading-relaxed">
                    {msg.text}
                  </div>
                ) : msg.error ? (
                  <div className="max-w-[92%] px-4 py-3 lx-bubble-left bg-rose-50/85 backdrop-blur-xl text-rose-700 text-xs flex items-start gap-2 ring-1 ring-rose-200/80">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{msg.error}</span>
                  </div>
                ) : (
                  <div className="w-full lx-bubble-ai lx-bubble-left p-4 space-y-3">
                    {msg.response?.notice && (
                      <p className="text-[11px] text-amber-800 bg-amber-50/85 backdrop-blur-md px-3 py-1.5 rounded-xl leading-snug ring-1 ring-amber-200/70">
                        {msg.response.notice}
                      </p>
                    )}

                    <p className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </p>

                    {msg.response?.highlights && msg.response.highlights.length > 0 && (
                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-900/6">
                        {msg.response.highlights.map((h) => (
                          <div key={h.label} className="bg-white/65 backdrop-blur-md rounded-2xl px-3 py-2 ring-1 ring-white/80">
                            <span className="text-[11px] text-slate-500 block">{h.label}</span>
                            <span className="text-sm font-semibold text-slate-900 tabular-nums">{h.value}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.response?.relatedCustomers && msg.response.relatedCustomers.length > 0 && (
                      <div className="pt-2 border-t border-slate-900/6 space-y-1">
                        <p className="text-[11px] font-medium text-slate-500">Jump to customer</p>
                        {msg.response.relatedCustomers.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              onSelectCustomer(c.id);
                              onClose();
                            }}
                            className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl hover:bg-white/70 transition-colors cursor-pointer text-xs"
                          >
                            <span className="font-medium text-slate-900 truncate">{c.name}</span>
                            <span
                              className={`tabular-nums font-semibold shrink-0 ${
                                c.pendingUdhaar > 0 ? 'text-rose-600' : 'text-emerald-600'
                              }`}
                            >
                              {c.pendingUdhaar > 0 ? `₹${c.pendingUdhaar.toLocaleString('en-IN')} Udhaar` : 'Settled'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-600 px-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              <span>Checking your ledger...</span>
            </div>
          )}
        </div>

        {/* Floating Liquid Glass Capsule Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="relative z-10 p-4 shrink-0 pb-safe"
        >
          <div className="flex items-center gap-2 lx-liquid-capsule rounded-full pl-4 pr-1.5 py-1.5">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask e.g. Who owes the most?"
              className="grow bg-transparent text-xs sm:text-sm text-slate-900 placeholder:text-slate-500/80 focus:outline-none py-1"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send question"
              className="w-9 h-9 rounded-full lx-liquid-blue text-white flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer disabled:opacity-40"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
};
