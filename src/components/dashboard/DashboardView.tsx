import React, { useState, useEffect } from 'react';
import {
  Plus,
  Mic,
  Camera,
  Upload,
  FileText,
  Search,
  Users,
  ChevronRight,
  Receipt,
  TrendingUp,
  ShoppingBag,
  ArrowDownLeft,
  ArrowUpRight,
  Download,
} from 'lucide-react';
import { Customer, ReportsSummary, Transaction } from '../../types';
import { api } from '../../api/client';

interface DashboardViewProps {
  storeName: string;
  userName: string;
  customers: Customer[];
  transactions: Transaction[];
  onOpenAddEntry: (defaultType?: any) => void;
  onOpenVoiceEntry: () => void;
  onOpenScanBill: (mode?: 'camera' | 'upload') => void;
  onSelectCustomer: (customerId: string) => void;
  onNavigateEntries: () => void;
  onNavigateCustomers: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  storeName,
  userName,
  customers,
  transactions,
  onOpenAddEntry,
  onOpenVoiceEntry,
  onOpenScanBill,
  onSelectCustomer,
  onNavigateEntries,
  onNavigateCustomers,
}) => {
  const [customerSearch, setCustomerSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'udhaar' | 'payables' | 'recent' | 'nodues'>('all');
  const [timeframe, setTimeframe] = useState<'today' | '7days' | '30days' | 'all'>('all');
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getReportsSummary(timeframe)
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch((err) => console.error('Dashboard summary error:', err));
    return () => {
      active = false;
    };
  }, [timeframe, transactions.length, customers.length]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // Live fallback calculations before/alongside summary fetch
  const saleTransactionsCount = transactions.filter((t) => t.type === 'sale').length;
  const customersWithUdhaarCount =
    summary?.customersWithUdhaarCount ?? customers.filter((c) => c.pendingUdhaar > 0).length;
  const totalReceivables =
    summary?.totalReceivables ??
    customers.reduce((sum, c) => sum + (c.pendingUdhaar > 0 ? c.pendingUdhaar : 0), 0);
  const totalPayables =
    summary?.totalPayables ??
    customers.reduce((sum, c) => sum + (c.pendingUdhaar < 0 ? Math.abs(c.pendingUdhaar) : 0), 0);
  const totalSales =
    summary?.totalSales ??
    transactions.filter((t) => t.type === 'sale').reduce((s, t) => s + t.totalAmount, 0);
  const totalPurchases =
    summary?.totalPurchases ??
    transactions.filter((t) => t.type === 'purchase').reduce((s, t) => s + t.totalAmount, 0);

  let filteredCusts = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase().trim()) ||
      c.phone.includes(customerSearch.trim())
  );

  if (filterMode === 'udhaar') {
    filteredCusts = filteredCusts.filter((c) => c.pendingUdhaar > 0);
  } else if (filterMode === 'payables') {
    filteredCusts = filteredCusts.filter((c) => c.pendingUdhaar < 0);
  } else if (filterMode === 'nodues') {
    filteredCusts = filteredCusts.filter((c) => c.pendingUdhaar === 0);
  } else if (filterMode === 'recent') {
    filteredCusts = [...filteredCusts].sort((a, b) => {
      const tA = a.lastTransactionAt ? new Date(a.lastTransactionAt).getTime() : 0;
      const tB = b.lastTransactionAt ? new Date(b.lastTransactionAt).getTime() : 0;
      return tB - tA;
    });
  }

  const monthlySeries = summary?.monthlySeries || [];
  const maxBarValue = Math.max(
    1,
    ...monthlySeries.map((m) => Math.max(m.sales, m.purchases, m.expenses))
  );
  const hasMonthlyActivity = monthlySeries.some(
    (m) => m.sales > 0 || m.purchases > 0 || m.expenses > 0
  );

  const handleDownloadDashboardPdf = async () => {
    setDownloadingPdf(true);
    try {
      await api.downloadDashboardReportPdf(timeframe);
    } catch (err) {
      console.error('Failed to download dashboard PDF:', err);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* 1. HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            {greeting}, {userName}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 font-medium">
            Store: <strong className="text-slate-800">{storeName}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white text-slate-700 text-xs font-semibold border border-slate-200">
            <span className="tabular-nums">
              {saleTransactionsCount} bills recorded · {customersWithUdhaarCount} customers with dues · ₹{totalReceivables.toLocaleString('en-IN')}
            </span>
          </div>
          <button
            type="button"
            onClick={handleDownloadDashboardPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5 text-blue-600" />
            <span>{downloadingPdf ? 'Generating...' : 'Dashboard PDF'}</span>
          </button>
        </div>
      </div>

      {/* 2. QUICK ACTIONS */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Quick Business Actions
          </span>
          <button
            type="button"
            className="text-xs text-blue-600 font-semibold cursor-pointer hover:underline"
            onClick={() => onOpenAddEntry('sale')}
          >
            All Entry Types →
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <button
            type="button"
            onClick={() => onOpenAddEntry('sale')}
            className="p-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white border border-blue-600 transition-all cursor-pointer flex flex-col items-center justify-center gap-2 text-center active:scale-95"
          >
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center text-white">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold leading-tight">Add Entry</p>
              <p className="text-[10px] text-blue-100 mt-0.5">Quick Bill</p>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenVoiceEntry}
            className="p-3.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 transition-all cursor-pointer flex flex-col items-center justify-center gap-2 text-center active:scale-95"
          >
            <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold leading-tight">Speak</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Voice Entry</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenScanBill('camera')}
            className="p-3.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 transition-all cursor-pointer flex flex-col items-center justify-center gap-2 text-center active:scale-95"
          >
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold leading-tight">Scan Bill</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Camera OCR</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenScanBill('upload')}
            className="p-3.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 transition-all cursor-pointer flex flex-col items-center justify-center gap-2 text-center active:scale-95"
          >
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold leading-tight">Upload Bill</p>
              <p className="text-[10px] text-slate-500 mt-0.5">PDF / Photo</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenAddEntry('sale')}
            className="p-3.5 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 transition-all cursor-pointer flex flex-col items-center justify-center gap-2 text-center col-span-2 sm:col-span-1 active:scale-95"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-bold leading-tight">Manual</p>
              <p className="text-[10px] text-slate-500 mt-0.5">Form Entry</p>
            </div>
          </button>
        </div>
      </div>

      {/* 3. AUTHORITATIVE FINANCIAL KPI STRIP */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Financial Overview
          </span>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl">
            {(['today', '7days', '30days', 'all'] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg transition-colors cursor-pointer ${
                  timeframe === tf
                    ? 'bg-white text-blue-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tf === '7days' ? '7 Days' : tf === '30days' ? '30 Days' : tf === 'today' ? 'Today' : 'All Time'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>Total Sales</span>
              <TrendingUp className="w-3.5 h-3.5 text-blue-600" />
            </div>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              ₹{totalSales.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {summary?.salesCount ?? saleTransactionsCount} sales
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>Purchases</span>
              <ShoppingBag className="w-3.5 h-3.5 text-indigo-600" />
            </div>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              ₹{totalPurchases.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">Stock & vendor bills</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>Receivables</span>
              <ArrowDownLeft className="w-3.5 h-3.5 text-rose-600" />
            </div>
            <p className="text-xl font-bold text-rose-600 mt-1 tabular-nums">
              ₹{totalReceivables.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {customersWithUdhaarCount} accounts due
            </p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>Payables</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-amber-600" />
            </div>
            <p className="text-xl font-bold text-amber-700 mt-1 tabular-nums">
              ₹{totalPayables.toLocaleString('en-IN')}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">Vendor dues / advances</p>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
              <span>Parties</span>
              <Users className="w-3.5 h-3.5 text-emerald-600" />
            </div>
            <p className="text-xl font-bold text-slate-900 mt-1 tabular-nums">
              {customers.length}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5">Active ledger accounts</p>
          </div>
        </div>
      </div>

      {/* 4. MONTHLY REVENUE VS PURCHASES CHART + OUTSTANDING PAYMENTS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Monthly Chart (7 cols) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">6-Month Financial Activity</h2>
              <p className="text-[11px] text-slate-400">Monthly Sales vs Purchases & Expenses</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block" /> Sales
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Purchases
              </span>
            </div>
          </div>

          {!hasMonthlyActivity ? (
            <div className="py-12 text-center text-slate-400">
              <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-30 text-blue-500" />
              <p className="text-xs font-semibold text-slate-600">No monthly financial trend yet</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Sales, purchases, and expenses will plot here automatically as you record transactions.
              </p>
            </div>
          ) : (
            <div className="pt-5">
              <div className="grid grid-cols-6 gap-2 sm:gap-4 items-end h-44 px-1">
                {monthlySeries.map((pt) => {
                  const saleH = Math.round((pt.sales / maxBarValue) * 100);
                  const purchH = Math.round((pt.purchases / maxBarValue) * 100);
                  return (
                    <div key={pt.month} className="flex flex-col items-center h-full justify-end gap-1.5">
                      <div className="w-full flex items-end justify-center gap-1 h-32">
                        <div
                          title={`Sales (${pt.label}): ₹${pt.sales.toLocaleString('en-IN')}`}
                          style={{ height: `${Math.max(pt.sales > 0 ? 6 : 2, saleH)}%` }}
                          className={`w-3 sm:w-4 rounded-t transition-all ${
                            pt.sales > 0 ? 'bg-blue-600' : 'bg-slate-100'
                          }`}
                        />
                        <div
                          title={`Purchases (${pt.label}): ₹${pt.purchases.toLocaleString('en-IN')}`}
                          style={{ height: `${Math.max(pt.purchases > 0 ? 6 : 2, purchH)}%` }}
                          className={`w-3 sm:w-4 rounded-t transition-all ${
                            pt.purchases > 0 ? 'bg-amber-500' : 'bg-slate-100'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">{pt.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Outstanding Receivables & Payables (5 cols) */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Outstanding Balances</h2>
              <p className="text-[11px] text-slate-400">Top receivables & supplier payables</p>
            </div>
            <button
              type="button"
              onClick={onNavigateCustomers}
              className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
            >
              All Parties →
            </button>
          </div>

          {customers.filter((c) => c.pendingUdhaar !== 0).length === 0 ? (
            <div className="py-10 text-center text-slate-400 my-auto">
              <Users className="w-8 h-8 mx-auto mb-2 opacity-30 text-emerald-500" />
              <p className="text-xs font-semibold text-slate-600">All balances settled</p>
              <p className="text-[11px] text-slate-400 mt-0.5">No pending receivables or payables right now.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 mt-2">
              {customers
                .filter((c) => c.pendingUdhaar !== 0)
                .sort((a, b) => Math.abs(b.pendingUdhaar) - Math.abs(a.pendingUdhaar))
                .slice(0, 5)
                .map((p) => (
                  <div
                    key={p.id}
                    onClick={() => onSelectCustomer(p.id)}
                    className="py-2.5 flex items-center justify-between hover:bg-slate-50 rounded-xl px-2 cursor-pointer"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="text-xs font-bold text-slate-900 truncate">{p.name}</p>
                      <p className="text-[10px] text-slate-400">{p.phone}</p>
                    </div>
                    <div className="text-right shrink-0">
                      {p.pendingUdhaar > 0 ? (
                        <>
                          <p className="text-xs font-bold text-rose-600 tabular-nums">
                            ₹{p.pendingUdhaar.toLocaleString('en-IN')}
                          </p>
                          <span className="text-[10px] text-rose-500 font-medium">Receivable</span>
                        </>
                      ) : (
                        <>
                          <p className="text-xs font-bold text-amber-700 tabular-nums">
                            ₹{Math.abs(p.pendingUdhaar).toLocaleString('en-IN')}
                          </p>
                          <span className="text-[10px] text-amber-600 font-medium">Payable / Adv</span>
                        </>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* 5. CUSTOMER CONVERSATIONS */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Customer & Supplier Conversations ({customers.length})
            </h2>
            <p className="text-xs text-slate-400 font-medium">Recent chats, activity & ledgers</p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative grow sm:w-56">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="search"
                placeholder="Search customer..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-xl shrink-0 overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'udhaar', label: 'Udhaar' },
                  { id: 'payables', label: 'Payables' },
                  { id: 'recent', label: 'Recent' },
                  { id: 'nodues', label: 'No Dues' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    filterMode === tab.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredCusts.length === 0 ? (
          <div className="py-10 text-center text-slate-400">
            <Users className="w-9 h-9 mx-auto mb-2 opacity-30 text-blue-500" />
            <p className="text-xs font-bold text-slate-700">
              {customerSearch ? 'No matching customer chats found' : 'No customer conversations yet'}
            </p>
            <p className="text-[11px] text-slate-400 mt-0.5 max-w-sm mx-auto">
              Add your first customer to start tracking bills, itemized sales, and chronological ledgers.
            </p>
            <button
              type="button"
              onClick={onNavigateCustomers}
              className="mt-3 text-xs font-bold text-blue-600 hover:text-blue-700 cursor-pointer"
            >
              + Create First Customer
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredCusts.slice(0, 7).map((c) => {
              const initial = c.name.charAt(0).toUpperCase();
              return (
                <div
                  key={c.id}
                  onClick={() => onSelectCustomer(c.id)}
                  className="py-3 px-2 flex items-center justify-between hover:bg-slate-50 rounded-xl transition-colors cursor-pointer group"
                >
                  <div className="flex items-center gap-3 min-w-0 pr-2">
                    <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                      {initial}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                        {c.name}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {c.lastTransactionType ? (
                          <span className="capitalize">Last activity: {c.lastTransactionType.replace('_', ' ')}</span>
                        ) : (
                          c.phone
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 text-right">
                    <div>
                      {c.pendingUdhaar > 0 ? (
                        <span className="text-xs font-bold text-rose-600 tabular-nums block">
                          ₹{c.pendingUdhaar.toLocaleString('en-IN')} Udhaar
                        </span>
                      ) : c.pendingUdhaar < 0 ? (
                        <span className="text-xs font-bold text-emerald-600 tabular-nums block">
                          Advance Credit: ₹{Math.abs(c.pendingUdhaar).toLocaleString('en-IN')}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-emerald-600 block">
                          No dues
                        </span>
                      )}
                      {c.lastTransactionAt && (
                        <span className="text-[10px] text-slate-400 block">
                          {new Date(c.lastTransactionAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                          })}
                        </span>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. RECENT STORE ACTIVITY */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
          <div>
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Recent Activity
            </h3>
            <p className="text-[11px] text-slate-400">Latest recorded business events</p>
          </div>
          <button
            type="button"
            onClick={onNavigateEntries}
            className="text-xs text-blue-600 font-semibold hover:text-blue-700 cursor-pointer"
          >
            All Entries ({transactions.length}) →
          </button>
        </div>

        {transactions.length === 0 ? (
          <div className="py-8 text-center text-slate-400">
            <Receipt className="w-8 h-8 mx-auto mb-2 opacity-30 text-blue-500" />
            <p className="text-xs font-semibold text-slate-600">No entries recorded yet.</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Record a sale bill or payment above to start your ledger.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {transactions.slice(0, 6).map((t) => {
              const isSale = t.type === 'sale';
              const isPayment = t.type === 'payment' || t.type === 'payment_received' || t.type === 'payment_made';
              const isNote = t.type === 'note';

              return (
                <div
                  key={t.id}
                  onClick={() => {
                    if (t.customerId) onSelectCustomer(t.customerId);
                    else onNavigateEntries();
                  }}
                  className="py-2.5 flex items-center justify-between hover:bg-slate-50 rounded-xl px-2 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 pr-2">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${
                        isPayment
                          ? 'bg-emerald-50 text-emerald-600'
                          : isSale
                          ? 'bg-blue-50 text-blue-600'
                          : isNote
                          ? 'bg-indigo-50 text-indigo-600'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {t.type.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{t.customerName}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {t.type.replace('_', ' ').toUpperCase()} · #{t.billNumber} ·{' '}
                        {new Date(t.date).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-slate-900 tabular-nums">
                      ₹{t.totalAmount.toLocaleString('en-IN')}
                    </p>
                    {t.udhaarAmount > 0 && (
                      <p className="text-[10px] text-rose-600 font-semibold tabular-nums">
                        ₹{t.udhaarAmount.toLocaleString('en-IN')} Udhaar
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
