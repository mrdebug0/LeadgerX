import React, { useState, useMemo } from 'react';
import {
  Search,
  Camera,
  UserPlus,
  Sparkles,
  Settings,
  X,
  BookOpen,
} from 'lucide-react';
import { Customer, Store, Transaction, TransactionType, User } from '../../types';
import { CustomerThread } from './CustomerThread';
import { ShopAIFlyout } from './ShopAIFlyout';
import { SettingsFlyout } from './SettingsFlyout';
import { api } from '../../api/client';

interface LedgerWorkspaceProps {
  user: User;
  store: Store;
  customers: Customer[];
  selectedCustomerId: string | null;
  refreshKey: number;
  onSelectCustomer: (id: string | null) => void;
  onOpenAddEntry: (type?: TransactionType, customerId?: string) => void;
  onEditTransaction: (tx: Transaction) => void;
  onOpenScanBill: (mode?: 'camera' | 'upload', targetCustomerId?: string | null) => void;
  onOpenVoiceEntry: () => void;
  onRefresh: () => void;
  onStoreUpdated: () => void;
  onLogout: () => void;
}

export const LedgerWorkspace: React.FC<LedgerWorkspaceProps> = ({
  user,
  store,
  customers,
  selectedCustomerId,
  refreshKey,
  onSelectCustomer,
  onOpenAddEntry,
  onEditTransaction,
  onOpenScanBill,
  onOpenVoiceEntry,
  onRefresh,
  onStoreUpdated,
  onLogout,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'udhaar' | 'settled'>('all');

  // Flyouts & Modals
  const [isAIFlyoutOpen, setIsAIFlyoutOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | undefined>(undefined);
  const [sidebarAiInput, setSidebarAiInput] = useState('');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Quick Add Person modal (phone optional!)
  const [isNewPersonOpen, setIsNewPersonOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAlias, setNewAlias] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const totalPendingUdhaar = useMemo(
    () => customers.reduce((sum, c) => sum + (c.pendingUdhaar > 0 ? c.pendingUdhaar : 0), 0),
    [customers]
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = customers;
    if (q) {
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.notes || '').toLowerCase().includes(q)
      );
    }
    if (filterMode === 'udhaar') {
      list = list.filter((c) => c.pendingUdhaar > 0);
    } else if (filterMode === 'settled') {
      list = list.filter((c) => c.pendingUdhaar <= 0);
    }
    return list;
  }, [customers, searchQuery, filterMode]);

  const handleOpenShopAI = (prompt?: string) => {
    setAiInitialPrompt(prompt);
    setIsAIFlyoutOpen(true);
  };

  const handleSidebarAISubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = sidebarAiInput.trim();
    setSidebarAiInput('');
    handleOpenShopAI(q || undefined);
  };

  const handleCreatePerson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setCreateError('Please enter a name.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const created = await api.createCustomer({
        name: newName.trim(),
        phone: newPhone.trim() || undefined,
        notes: newAlias.trim() ? `Alias: ${newAlias.trim()}` : undefined,
      });
      setNewName('');
      setNewPhone('');
      setNewAlias('');
      setIsNewPersonOpen(false);
      await onRefresh();
      onSelectCustomer(created.id);
    } catch (err: any) {
      setCreateError(err?.message || 'Unable to add person.');
    } finally {
      setCreating(false);
    }
  };

  const renderSidebar = () => (
    <aside className="h-full flex flex-col lx-glass-rail md:rounded-[30px] overflow-hidden">
      {/* Brand Header matching MarketingPage (Blue LX mark) */}
      <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl lx-liquid-blue text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
            LX
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold text-slate-900 truncate leading-tight">
              {store.name}
            </h1>
            <p className="text-[11px] text-slate-500 truncate leading-tight tabular-nums">
              {totalPendingUdhaar > 0
                ? `₹${totalPendingUdhaar.toLocaleString('en-IN')} Udhaar due`
                : `${customers.length} ${customers.length === 1 ? 'person' : 'people'}`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsSettingsOpen(true)}
          title="Shop settings & sign out"
          aria-label="Shop settings"
          className="w-9 h-9 rounded-full lx-liquid-btn text-slate-700 hover:text-slate-900 flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Action Row: Scan Slip (Liquid Blue) + Add Person (Liquid Glass circle) */}
      <div className="px-4 pb-3 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onOpenScanBill('camera', null)}
          className="flex-1 py-2.5 px-4 rounded-full lx-liquid-blue hover:opacity-95 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>Scan Slip</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setIsNewPersonOpen(true);
          }}
          title="Add person"
          aria-label="Add person"
          className="w-10 h-10 rounded-full lx-liquid-btn text-slate-800 flex items-center justify-center transition-all active:scale-95 cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
        </button>
      </div>

      {/* Search (Liquid Glass capsule) & Segmented Filter */}
      <div className="px-4 pb-3 space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3.5 top-2.5 text-slate-400" />
          <input
            type="search"
            placeholder="Search name or Hindi alias..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 text-xs bg-white/55 focus:bg-white/85 backdrop-blur-md rounded-full text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 transition-all"
            style={{ boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 0 0 1px rgba(15,23,42,0.06)' }}
          />
        </div>

        <div
          className="flex items-center p-0.5 bg-slate-900/5 backdrop-blur-md rounded-full"
          style={{ boxShadow: 'inset 0 1px 2px rgba(15,23,42,0.06)' }}
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'udhaar', label: 'Udhaar' },
              { id: 'settled', label: 'Settled' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`flex-1 py-1.5 text-[11px] font-semibold rounded-full transition-all cursor-pointer whitespace-nowrap ${
                filterMode === tab.id
                  ? 'bg-white/90 text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* People List */}
      <div className="grow overflow-y-auto lx-scroll px-2.5 pb-2 space-y-1">
        {filteredCustomers.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-1.5">
            <p className="text-xs font-medium text-slate-900">No people found</p>
            <p className="text-[11px] text-slate-500">
              {searchQuery ? 'Try another search term.' : 'Scan a slip or tap + to add someone.'}
            </p>
          </div>
        ) : (
          filteredCustomers.map((c) => {
            const isSelected = selectedCustomerId === c.id;
            const initial = c.name.trim().charAt(0).toUpperCase() || '?';

            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onSelectCustomer(c.id)}
                className={`w-full text-left px-3 py-2.5 rounded-[20px] flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                  isSelected
                    ? 'lx-liquid-blue text-white'
                    : 'hover:bg-white/55 text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full font-semibold text-xs flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-white/22 text-white backdrop-blur-sm'
                        : c.pendingUdhaar > 0
                        ? 'bg-rose-500/12 text-rose-600'
                        : 'bg-blue-600/10 text-blue-700'
                    }`}
                  >
                    {initial}
                  </div>
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold truncate ${
                        isSelected ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {c.name}
                    </p>
                    <p
                      className={`text-[11px] truncate ${
                        isSelected ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {c.lastTransactionAt
                        ? new Date(c.lastTransactionAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                          })
                        : c.phone || 'Local contact'}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {c.pendingUdhaar > 0 ? (
                    <span
                      className={`text-xs font-semibold tabular-nums block ${
                        isSelected ? 'text-white' : 'text-rose-600'
                      }`}
                    >
                      ₹{c.pendingUdhaar.toLocaleString('en-IN')}
                    </span>
                  ) : c.pendingUdhaar < 0 ? (
                    <span
                      className={`text-[11px] font-medium block ${
                        isSelected ? 'text-blue-100' : 'text-emerald-600'
                      }`}
                    >
                      Advance
                    </span>
                  ) : (
                    <span
                      className={`text-[11px] font-medium block ${
                        isSelected ? 'text-blue-100' : 'text-emerald-600'
                      }`}
                    >
                      Settled
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Sleek Apple Liquid Glass Khata AI Capsule (replaces clunky dark block) */}
      <form onSubmit={handleSidebarAISubmit} className="p-3 shrink-0 pb-safe">
        <div className="flex items-center gap-2 pl-1.5 pr-1.5 py-1.5 rounded-full lx-liquid-capsule focus-within:ring-2 focus-within:ring-blue-500/25 transition-all">
          <div className="w-7 h-7 rounded-full bg-gradient-to-br from-blue-600 to-indigo-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <input
            type="text"
            value={sidebarAiInput}
            onChange={(e) => setSidebarAiInput(e.target.value)}
            placeholder="Ask Khata AI..."
            className="grow min-w-0 bg-transparent text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none py-0.5"
          />
          <button
            type="submit"
            className={`px-3 py-1.5 rounded-full text-[11px] font-semibold shrink-0 transition-all cursor-pointer ${
              sidebarAiInput.trim()
                ? 'lx-liquid-blue text-white'
                : 'bg-slate-900/6 hover:bg-blue-600/12 text-slate-700 hover:text-blue-700'
            }`}
          >
            Ask
          </button>
        </div>
      </form>
    </aside>
  );

  return (
    <div className="h-[100dvh] w-full lx-workspace-canvas overflow-hidden">
      {/* DESKTOP BORDERLESS TWO-PANE LAYOUT */}
      <div className="hidden md:flex h-full w-full p-3.5 gap-3.5">
        <div className="w-[316px] shrink-0 h-full">{renderSidebar()}</div>

        <main className="grow min-w-0 h-full rounded-[30px] overflow-hidden relative lx-chat-ambient">
          {/* Luminous blurred ambient orbs visible behind glass */}
          <div className="pointer-events-none absolute -top-24 -left-16 w-[440px] h-[440px] lx-ambient-orb-1 rounded-full" aria-hidden="true" />
          <div className="pointer-events-none absolute top-1/3 -right-20 w-[400px] h-[400px] lx-ambient-orb-2 rounded-full" aria-hidden="true" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 w-[420px] h-[420px] lx-ambient-orb-3 rounded-full" aria-hidden="true" />

          {selectedCustomerId ? (
            <CustomerThread
              key={`${selectedCustomerId}_${refreshKey}`}
              customerId={selectedCustomerId}
              storeName={store.name}
              onAddEntry={(type) => onOpenAddEntry(type, selectedCustomerId)}
              onEditTransaction={onEditTransaction}
              onOpenScanBill={(mode) => onOpenScanBill(mode, selectedCustomerId)}
              onOpenVoiceEntry={onOpenVoiceEntry}
              onRefreshParent={onRefresh}
            />
          ) : (
            <div className="relative z-10 h-full w-full flex items-center justify-center p-6">
              <div className="w-full max-w-lg lx-glass-flyout rounded-[32px] p-10 text-center space-y-5">
                <div className="w-14 h-14 rounded-2xl lx-liquid-blue text-white flex items-center justify-center mx-auto">
                  <BookOpen className="w-7 h-7" />
                </div>

                <div className="space-y-2">
                  <h2 className="font-display text-2xl font-bold text-slate-900 tracking-tight text-balance">
                    Your digital khata, built like a chat.
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Pick a customer on the left, or scan any handwritten Hindi or English slip to add it straight to their account.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenScanBill('camera', null)}
                    className="px-5 py-2.5 rounded-full lx-liquid-blue hover:opacity-95 text-white text-xs font-semibold flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Slip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenShopAI()}
                    className="px-5 py-2.5 rounded-full lx-liquid-btn text-slate-800 text-xs font-semibold flex items-center gap-2 transition-all active:scale-95 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-blue-600" />
                    <span>Ask Khata AI</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MOBILE FULL-SCREEN FLOW */}
      <div className="md:hidden h-full w-full">
        {selectedCustomerId ? (
          <CustomerThread
            key={`${selectedCustomerId}_${refreshKey}`}
            customerId={selectedCustomerId}
            storeName={store.name}
            onBack={() => onSelectCustomer(null)}
            onAddEntry={(type) => onOpenAddEntry(type, selectedCustomerId)}
            onEditTransaction={onEditTransaction}
            onOpenScanBill={(mode) => onOpenScanBill(mode, selectedCustomerId)}
            onOpenVoiceEntry={onOpenVoiceEntry}
            onRefreshParent={onRefresh}
          />
        ) : (
          renderSidebar()
        )}
      </div>

      {/* Shop-Wide AI Flyout */}
      <ShopAIFlyout
        isOpen={isAIFlyoutOpen}
        onClose={() => {
          setIsAIFlyoutOpen(false);
          setAiInitialPrompt(undefined);
        }}
        storeName={store.name}
        initialPrompt={aiInitialPrompt}
        onSelectCustomer={(id) => onSelectCustomer(id)}
      />

      {/* Compact Settings Flyout */}
      <SettingsFlyout
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        store={store}
        currentUser={user}
        onStoreUpdated={onStoreUpdated}
        onLogout={onLogout}
      />

      {/* Quick Add Person Modal (Phone Optional) */}
      {isNewPersonOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/25 backdrop-blur-sm"
            onClick={() => setIsNewPersonOpen(false)}
          />
          <form
            onSubmit={handleCreatePerson}
            className="relative w-full max-w-sm lx-glass-flyout rounded-[28px] p-5 z-10 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Add Person</h3>
                <p className="text-[11px] text-slate-500">Only a name is required</p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewPersonOpen(false)}
                className="w-8 h-8 rounded-full lx-liquid-btn text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <p className="text-xs text-rose-700 bg-rose-50/90 px-3 py-2 rounded-xl">{createError}</p>
            )}

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-700">Name *</span>
              <input
                type="text"
                required
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Suresh or सुरेश"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-700">Phone (Optional)</span>
              <input
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>

            <label className="block space-y-1 text-xs">
              <span className="font-medium text-slate-700">English / Nickname Alias (Optional)</span>
              <input
                type="text"
                value={newAlias}
                onChange={(e) => setNewAlias(e.target.value)}
                placeholder="Helps search Hindi names in English"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.10)' }}
              />
            </label>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsNewPersonOpen(false)}
                className="px-4 py-2 rounded-full lx-liquid-btn text-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 rounded-full lx-liquid-blue hover:opacity-95 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {creating ? 'Adding...' : 'Add Person'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
