import React, { useState, useEffect } from 'react';
import { X, LogOut, Save, CheckCircle2, Shield } from 'lucide-react';
import { Store, User, AuditLog } from '../../types';
import { api } from '../../api/client';

interface SettingsFlyoutProps {
  isOpen: boolean;
  onClose: () => void;
  store: Store;
  currentUser: User;
  onStoreUpdated: () => void;
  onLogout: () => void;
}

export const SettingsFlyout: React.FC<SettingsFlyoutProps> = ({
  isOpen,
  onClose,
  store,
  currentUser,
  onStoreUpdated,
  onLogout,
}) => {
  const [tab, setTab] = useState<'shop' | 'activity'>('shop');
  const [name, setName] = useState(store.name || '');
  const [phone, setPhone] = useState(store.phone || '');
  const [address, setAddress] = useState(store.address || '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);

  const isOwnerOrAdmin = currentUser.role === 'owner' || currentUser.role === 'admin';

  useEffect(() => {
    if (isOpen) {
      setName(store.name || '');
      setPhone(store.phone || '');
      setAddress(store.address || '');
      setSaved(false);
      setError(null);
      if (tab === 'activity' && isOwnerOrAdmin) {
        api.getAuditLogs().then(setLogs).catch(() => {});
      }
    }
  }, [isOpen, store, tab, isOwnerOrAdmin]);

  if (!isOpen) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await api.updateStore({ name: name.trim(), phone: phone.trim(), address: address.trim() });
      setSaved(true);
      onStoreUpdated();
      setTimeout(() => setSaved(false), 2500);
    } catch (err: any) {
      setError(err?.message || 'Unable to save shop details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-slate-900/25 backdrop-blur-[4px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-label="Shop Settings"
        className="relative w-full max-w-md lx-glass-flyout rounded-[28px] overflow-hidden z-10 flex flex-col max-h-[85vh]"
      >
        <div className="px-5 py-4 flex items-center justify-between border-b border-slate-900/6">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Shop & Account</h2>
            <p className="text-[11px] text-slate-500">
              {currentUser.name} · {currentUser.role}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 rounded-full lx-liquid-btn text-slate-700 hover:text-slate-900 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isOwnerOrAdmin && (
          <div className="px-5 pt-3 flex items-center gap-1">
            <div className="flex items-center gap-1 p-1 bg-slate-900/6 rounded-full">
              <button
                type="button"
                onClick={() => setTab('shop')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-full cursor-pointer transition-all ${
                  tab === 'shop'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Shop Profile
              </button>
              <button
                type="button"
                onClick={() => setTab('activity')}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-full cursor-pointer transition-all ${
                  tab === 'activity'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Activity Log
              </button>
            </div>
          </div>
        )}

        <div className="p-5 overflow-y-auto lx-scroll space-y-4">
          {tab === 'shop' ? (
            <form onSubmit={handleSave} className="space-y-3.5">
              {saved && (
                <div className="px-3.5 py-2 rounded-2xl bg-emerald-50/85 ring-1 ring-emerald-200/80 text-emerald-700 text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Shop details saved.</span>
                </div>
              )}
              {error && (
                <div className="px-3.5 py-2 rounded-2xl bg-rose-50/85 ring-1 ring-rose-200/80 text-rose-700 text-xs font-medium">
                  {error}
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Shop Name</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 text-sm text-slate-900 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Phone (Optional)</span>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 text-sm text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Address / Market (Optional)</span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Main Bazaar"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/80 text-sm text-slate-900 placeholder:text-slate-400 ring-1 ring-slate-900/10 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </label>

              <button
                type="submit"
                disabled={saving || !isOwnerOrAdmin}
                className="w-full py-2.5 px-4 rounded-full lx-liquid-blue text-white text-xs font-semibold flex items-center justify-center gap-2 transition-transform active:scale-[0.98] cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-2">
              {logs.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No recent activity logged yet.</p>
              ) : (
                logs.slice(0, 30).map((log) => (
                  <div key={log.id} className="lx-bubble-glass rounded-2xl px-3.5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <Shield className="w-3 h-3 text-blue-600" />
                        {log.action.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        {new Date(log.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-0.5">{log.details}</p>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-900/6">
            <button
              type="button"
              onClick={onLogout}
              className="w-full py-2.5 px-4 rounded-full bg-rose-50/85 hover:bg-rose-100/90 ring-1 ring-rose-200/80 text-rose-600 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
