import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  UserPlus,
  Users,
  ChevronRight,
  ChevronLeft,
  Archive,
  RotateCcw,
  Edit2,
  AlertTriangle,
} from 'lucide-react';
import { Customer, PaginatedResult } from '../../types';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { api } from '../../api/client';

interface CustomersViewProps {
  customers: Customer[];
  onSelectCustomer: (customerId: string) => void;
  onRefresh: () => void;
}

export const CustomersView: React.FC<CustomersViewProps> = ({
  customers,
  onSelectCustomer,
  onRefresh,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'udhaar' | 'payables' | 'nodues' | 'archived'>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'name_asc' | 'name_desc' | 'balance_desc' | 'balance_asc' | 'created_desc'>('recent');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [paginatedData, setPaginatedData] = useState<PaginatedResult<Customer> | null>(null);
  const [loadingList, setLoadingList] = useState(false);

  // Add / Edit Customer modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formGstin, setFormGstin] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [loadingSave, setLoadingSave] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dupWarnings, setDupWarnings] = useState<string[]>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchPaged = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await api.getCustomersPaginated({
        search: debouncedSearch || undefined,
        filter: activeFilter,
        sort: sortBy,
        page,
        limit: pageSize,
      });
      setPaginatedData(res);
    } catch (err) {
      console.error('Failed to load paginated customers:', err);
    } finally {
      setLoadingList(false);
    }
  }, [debouncedSearch, activeFilter, sortBy, page]);

  useEffect(() => {
    fetchPaged();
  }, [fetchPaged, customers.length]);

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormName('');
    setFormPhone('');
    setFormEmail('');
    setFormAddress('');
    setFormGstin('');
    setFormNotes('');
    setErrorMsg(null);
    setIsAddModalOpen(true);
  };

  const openEditModal = (cust: Customer, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingCustomer(cust);
    setFormName(cust.name);
    setFormPhone(cust.phone);
    setFormEmail(cust.email || '');
    setFormAddress(cust.address || '');
    setFormGstin(cust.gstin || '');
    setFormNotes(cust.notes || '');
    setErrorMsg(null);
    setIsAddModalOpen(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!formName.trim() || !formPhone.trim()) {
      setErrorMsg('Customer name and phone number are required.');
      return;
    }

    setLoadingSave(true);
    try {
      if (editingCustomer) {
        await api.updateCustomer(editingCustomer.id, {
          name: formName.trim(),
          phone: formPhone.trim(),
          email: formEmail.trim(),
          address: formAddress.trim(),
          gstin: formGstin.trim().toUpperCase(),
          notes: formNotes.trim(),
        });
        setIsAddModalOpen(false);
        onRefresh();
        fetchPaged();
      } else {
        const created = await api.createCustomer({
          name: formName.trim(),
          phone: formPhone.trim(),
          email: formEmail.trim() || undefined,
          address: formAddress.trim() || undefined,
          gstin: formGstin.trim().toUpperCase() || undefined,
          notes: formNotes.trim() || undefined,
        });
        setIsAddModalOpen(false);
        if (created.warnings && created.warnings.length > 0) {
          setDupWarnings(created.warnings);
        }
        onRefresh();
        onSelectCustomer(created.id);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save customer');
    } finally {
      setLoadingSave(false);
    }
  };

  const handleArchiveToggle = async (cust: Customer, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (cust.isArchived) {
        await api.restoreCustomer(cust.id);
      } else {
        await api.archiveCustomer(cust.id);
      }
      onRefresh();
      fetchPaged();
    } catch (err) {
      console.error('Archive toggle error:', err);
    }
  };

  const displayList = paginatedData?.items ?? customers;
  const totalCount = paginatedData?.total ?? displayList.length;
  const totalPages = paginatedData?.totalPages ?? 1;

  const totalReceivables = customers.reduce((sum, c) => sum + (c.pendingUdhaar > 0 ? c.pendingUdhaar : 0), 0);
  const totalPayables = customers.reduce((sum, c) => sum + (c.pendingUdhaar < 0 ? Math.abs(c.pendingUdhaar) : 0), 0);
  const udhaarCount = customers.filter((c) => c.pendingUdhaar > 0).length;

  return (
    <div className="space-y-5 max-w-6xl mx-auto pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Customers & Party Ledgers
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {customers.length} active parties ·{' '}
            <span className="text-rose-600 font-semibold tabular-nums">
              ₹{totalReceivables.toLocaleString('en-IN')} receivables
            </span>{' '}
            ({udhaarCount} accounts) ·{' '}
            <span className="text-amber-700 font-semibold tabular-nums">
              ₹{totalPayables.toLocaleString('en-IN')} payables/advances
            </span>
          </p>
        </div>

        <Button onClick={openAddModal} icon={<UserPlus className="w-4 h-4" />}>
          New Customer
        </Button>
      </div>

      {dupWarnings.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              {dupWarnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDupWarnings([])}
            className="text-xs font-bold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Search, Filter & Sort Controls */}
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="relative grow">
          <Search className="w-4 h-4 absolute left-3.5 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search by name, phone, email, or GSTIN..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm bg-white rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'udhaar', label: 'Receivables' },
                { id: 'payables', label: 'Payables' },
                { id: 'nodues', label: 'Settled' },
                { id: 'archived', label: 'Archived' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveFilter(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                  activeFilter === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as any);
              setPage(1);
            }}
            aria-label="Sort customers"
            className="px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-xl text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <option value="recent">Sort: Recent Activity</option>
            <option value="name_asc">Sort: Name (A–Z)</option>
            <option value="name_desc">Sort: Name (Z–A)</option>
            <option value="balance_desc">Sort: Highest Receivable</option>
            <option value="balance_asc">Sort: Highest Payable</option>
            <option value="created_desc">Sort: Newest Added</option>
          </select>
        </div>
      </div>

      {/* Customer List */}
      {loadingList && displayList.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-500">Loading customer accounts...</div>
      ) : displayList.length === 0 ? (
        <EmptyState
          icon={Users}
          title={searchTerm ? 'No matching customers found' : activeFilter === 'archived' ? 'No archived customers' : 'No customers in your store yet'}
          description={
            searchTerm
              ? `No customer records matched "${searchTerm}".`
              : activeFilter === 'archived'
              ? 'Archived parties appear here while preserving all historical financial records.'
              : 'Add your first customer to start tracking bills, payment history, and Udhaar.'
          }
          actionLabel={activeFilter === 'archived' ? undefined : 'Add Customer'}
          onAction={activeFilter === 'archived' ? undefined : openAddModal}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {displayList.map((cust) => {
            const initial = cust.name.charAt(0).toUpperCase();
            const hasUdhaar = cust.pendingUdhaar > 0;
            const hasPayable = cust.pendingUdhaar < 0;

            return (
              <div
                key={cust.id}
                onClick={() => onSelectCustomer(cust.id)}
                className="p-4 sm:p-5 flex items-center justify-between hover:bg-slate-50 transition-colors cursor-pointer group gap-3"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center font-bold text-base shrink-0 ${
                      hasUdhaar
                        ? 'bg-rose-50 text-rose-700 border border-rose-100'
                        : hasPayable
                        ? 'bg-amber-50 text-amber-700 border border-amber-100'
                        : 'bg-blue-50 text-blue-700 border border-blue-100'
                    }`}
                  >
                    {initial}
                  </div>

                  <div className="min-w-0">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                      {cust.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                      <span>{cust.phone}</span>
                      {cust.gstin && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-[11px]">{cust.gstin}</span>
                        </>
                      )}
                      {cust.email && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[160px]">{cust.email}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">
                        {cust.lastTransactionType
                          ? `${cust.lastTransactionType.replace('_', ' ')}${
                              cust.lastTransactionAt
                                ? ' · ' +
                                  new Date(cust.lastTransactionAt).toLocaleDateString('en-IN', {
                                    month: 'short',
                                    day: 'numeric',
                                  })
                                : ''
                            }`
                          : 'No entries yet'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  <div className="text-right">
                    {hasUdhaar ? (
                      <>
                        <p className="text-sm sm:text-base font-bold text-rose-600 tabular-nums">
                          ₹{cust.pendingUdhaar.toLocaleString('en-IN')}
                        </p>
                        <span className="text-[10px] font-bold text-rose-600">Receivable</span>
                      </>
                    ) : hasPayable ? (
                      <>
                        <p className="text-sm sm:text-base font-bold text-emerald-700 tabular-nums">
                          ₹{Math.abs(cust.pendingUdhaar).toLocaleString('en-IN')}
                        </p>
                        <span className="text-[10px] font-bold text-emerald-700">Advance / Payable</span>
                      </>
                    ) : (
                      <>
                        <p className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">₹0</p>
                        <span className="text-[10px] font-semibold text-slate-400">No dues</span>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => openEditModal(cust, e)}
                    title="Edit customer"
                    className="p-2 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleArchiveToggle(cust, e)}
                    title={cust.isArchived ? 'Restore customer' : 'Archive customer'}
                    className="p-2 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                  >
                    {cust.isArchived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
                  </button>

                  <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-blue-600 transition-colors" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
          <span>
            Showing page <strong>{page}</strong> of <strong>{totalPages}</strong> ({totalCount} parties)
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              icon={<ChevronLeft className="w-3.5 h-3.5" />}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title={editingCustomer ? `Edit ${editingCustomer.name}` : 'Add Customer Profile'}
        subtitle="Manage party contact info, GSTIN, and ledger notes"
      >
        <form onSubmit={handleSaveCustomer} className="space-y-4">
          {errorMsg && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-medium">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Customer / Party Name *"
              type="text"
              placeholder="e.g. Ramesh Sharma"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              required
            />
            <Input
              label="Phone Number *"
              type="tel"
              placeholder="+91 98765 43210"
              value={formPhone}
              onChange={(e) => setFormPhone(e.target.value)}
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Email (Optional)"
              type="email"
              placeholder="billing@party.com"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
            />
            <Input
              label="GSTIN (Optional)"
              type="text"
              placeholder="07AAAPG1004P1Z5"
              value={formGstin}
              onChange={(e) => setFormGstin(e.target.value.toUpperCase())}
            />
          </div>

          <Input
            label="Address / Area (Optional)"
            type="text"
            placeholder="e.g. Flat 102, Block B, Main Market"
            value={formAddress}
            onChange={(e) => setFormAddress(e.target.value)}
          />

          <Input
            label="Notes (Optional)"
            type="text"
            placeholder="Credit limit, payment terms, or store notes..."
            value={formNotes}
            onChange={(e) => setFormNotes(e.target.value)}
          />

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <Button type="button" variant="secondary" onClick={() => setIsAddModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={loadingSave}>
              {editingCustomer ? 'Update Customer' : 'Save Customer'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
