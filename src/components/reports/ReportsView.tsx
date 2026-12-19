import React, { useState, useEffect } from 'react';
import {
  Download,
  FileSpreadsheet,
  FileText,
  TrendingUp,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { ReportsSummary } from '../../types';
import { api } from '../../api/client';

export const ReportsView: React.FC = () => {
  const [timeframe, setTimeframe] = useState<'today' | '7days' | '30days' | 'all'>('30days');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [summary, setSummary] = useState<ReportsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  useEffect(() => {
    loadReports();
  }, [timeframe, startDate, endDate]);

  const loadReports = async () => {
    setLoading(true);
    try {
      const data = await api.getReportsSummary(
        timeframe,
        startDate || undefined,
        endDate || undefined
      );
      setSummary(data);
    } catch (err) {
      console.error('Failed to load reports:', err);
    } finally {
      setLoading(false);
    }
  };

  const runExport = async (key: string, fn: () => Promise<void>) => {
    setExportError(null);
    setExportingKey(key);
    try {
      await fn();
    } catch (err: any) {
      setExportError(err?.message || 'Export failed');
    } finally {
      setExportingKey(null);
    }
  };

  const monthlySeries = summary?.monthlySeries || [];
  const maxBar = Math.max(
    1,
    ...monthlySeries.map((m) => Math.max(m.sales, m.purchases, m.expenses))
  );

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Business Financial Reports & PDF Exports
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Authoritative revenue, purchases, receivables, payables, and audit-ready PDF/CSV exports
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            loading={exportingKey === 'csv'}
            onClick={() =>
              runExport('csv', () =>
                api.downloadTransactionsCsv({
                  startDate: startDate || undefined,
                  endDate: endDate || undefined,
                })
              )
            }
            icon={<FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />}
          >
            Export CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={exportingKey === 'txpdf'}
            onClick={() =>
              runExport('txpdf', () =>
                api.downloadTransactionReportPdf({
                  startDate: startDate || undefined,
                  endDate: endDate || undefined,
                })
              )
            }
            icon={<FileText className="w-3.5 h-3.5 text-indigo-600" />}
          >
            Transaction Report PDF
          </Button>
          <Button
            size="sm"
            loading={exportingKey === 'dashpdf'}
            onClick={() =>
              runExport('dashpdf', () =>
                api.downloadDashboardReportPdf(
                  timeframe,
                  startDate || undefined,
                  endDate || undefined
                )
              )
            }
            icon={<Download className="w-3.5 h-3.5" />}
          >
            Dashboard Summary PDF
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {(['today', '7days', '30days', 'all'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTimeframe(t);
                setStartDate('');
                setEndDate('');
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer capitalize ${
                timeframe === t && !startDate && !endDate
                  ? 'bg-white text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t === '7days' ? 'Last 7 Days' : t === '30days' ? 'Last 30 Days' : t}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Report start date"
            className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="Report end date"
            className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg"
          />
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className="text-blue-600 font-semibold hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {exportError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-medium">
          {exportError}
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-xs text-slate-500">
          Calculating financial summaries...
        </div>
      ) : summary ? (
        <div className="space-y-6">
          {/* Top 5 KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Gross Sales</span>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                ₹{summary.totalSales.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">{summary.salesCount} sale invoices</p>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Total Purchases</span>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                ₹{summary.totalPurchases.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Wholesale & inventory bills</p>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Payments Collected</span>
              <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                ₹{summary.totalPaymentsReceived.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-emerald-700 mt-1 font-medium">Cash, UPI & bank receipts</p>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Receivables</span>
              <p className="text-2xl font-bold text-rose-600 mt-1 tabular-nums">
                ₹{summary.totalReceivables.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-rose-600 mt-1 font-medium">
                {summary.customersWithUdhaarCount} customers due
              </p>
            </div>

            <div className="p-5 bg-white rounded-2xl border border-slate-200">
              <span className="text-xs font-semibold text-slate-500">Payables</span>
              <p className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">
                ₹{summary.totalPayables.toLocaleString('en-IN')}
              </p>
              <p className="text-[11px] text-slate-400 mt-1">Supplier dues & advances</p>
            </div>
          </div>

          {/* 6-Month Chart + Cashflow Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 p-6 bg-white rounded-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                    6-Month Cashflow Trend
                  </h3>
                  <p className="text-xs text-slate-500">Sales vs Purchases vs Operating Expenses</p>
                </div>
                <div className="flex items-center gap-3 text-[11px] font-medium text-slate-600">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 inline-block" /> Sales
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Purchases
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> Expenses
                  </span>
                </div>
              </div>

              {monthlySeries.every((m) => m.sales === 0 && m.purchases === 0 && m.expenses === 0) ? (
                <div className="py-10 text-center text-slate-400">
                  <TrendingUp className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p className="text-xs font-semibold text-slate-600">No monthly data in selected store</p>
                </div>
              ) : (
                <div className="grid grid-cols-6 gap-3 items-end h-44 pt-4">
                  {monthlySeries.map((pt) => (
                    <div key={pt.month} className="flex flex-col items-center h-full justify-end gap-1.5">
                      <div className="w-full flex items-end justify-center gap-1 h-32">
                        <div
                          title={`Sales (${pt.label}): ₹${pt.sales.toLocaleString('en-IN')}`}
                          style={{ height: `${Math.max(pt.sales > 0 ? 6 : 2, Math.round((pt.sales / maxBar) * 100))}%` }}
                          className={`w-2.5 sm:w-3 rounded-t ${pt.sales > 0 ? 'bg-blue-600' : 'bg-slate-100'}`}
                        />
                        <div
                          title={`Purchases (${pt.label}): ₹${pt.purchases.toLocaleString('en-IN')}`}
                          style={{ height: `${Math.max(pt.purchases > 0 ? 6 : 2, Math.round((pt.purchases / maxBar) * 100))}%` }}
                          className={`w-2.5 sm:w-3 rounded-t ${pt.purchases > 0 ? 'bg-amber-500' : 'bg-slate-100'}`}
                        />
                        <div
                          title={`Expenses (${pt.label}): ₹${pt.expenses.toLocaleString('en-IN')}`}
                          style={{ height: `${Math.max(pt.expenses > 0 ? 6 : 2, Math.round((pt.expenses / maxBar) * 100))}%` }}
                          className={`w-2.5 sm:w-3 rounded-t ${pt.expenses > 0 ? 'bg-rose-500' : 'bg-slate-100'}`}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">{pt.label}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 p-6 bg-white rounded-2xl border border-slate-200 space-y-4">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                Cashflow & Balance Breakdown
              </h3>

              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100">
                  <span className="text-slate-600">Gross Revenue (Sales)</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    ₹{summary.totalSales.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100">
                  <span className="text-slate-600">Restock & Purchases</span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    -₹{summary.totalPurchases.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100">
                  <span className="text-slate-600">Operating Expenses</span>
                  <span className="font-bold text-rose-600 tabular-nums">
                    -₹{summary.totalExpenses.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs py-2 border-b border-slate-100">
                  <span className="text-slate-600">Payments Made to Suppliers</span>
                  <span className="font-bold text-slate-700 tabular-nums">
                    ₹{summary.totalPaymentsMade.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm py-2 pt-2 font-bold text-slate-900">
                  <span>Net Operational Margin</span>
                  <span
                    className={`text-base tabular-nums ${
                      summary.totalSales - summary.totalExpenses - summary.totalPurchases >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                    }`}
                  >
                    ₹{(summary.totalSales - summary.totalExpenses - summary.totalPurchases).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Outstanding Parties Table */}
          {summary.outstandingParties && summary.outstandingParties.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                Outstanding Receivables & Payables Register ({summary.outstandingParties.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-semibold">Party</th>
                      <th className="py-2 px-3 font-semibold">Phone</th>
                      <th className="py-2 px-3 font-semibold">Classification</th>
                      <th className="py-2 pl-3 font-semibold text-right">Net Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {summary.outstandingParties.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 pr-4 font-bold text-slate-900">{p.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{p.phone}</td>
                        <td className="py-2.5 px-3">
                          {p.pendingUdhaar > 0 ? (
                            <span className="text-rose-600 font-semibold">Receivable (Customer Owes)</span>
                          ) : (
                            <span className="text-amber-700 font-semibold">Payable / Advance Credit</span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 pl-3 text-right font-bold tabular-nums ${
                            p.pendingUdhaar > 0 ? 'text-rose-600' : 'text-amber-700'
                          }`}
                        >
                          ₹{Math.abs(p.pendingUdhaar).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
