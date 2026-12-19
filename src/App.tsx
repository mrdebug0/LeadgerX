import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { MarketingPage } from './components/marketing/MarketingPage';
import { AuthPages } from './components/auth/AuthPages';
import { LedgerWorkspace } from './components/workspace/LedgerWorkspace';
import { AddEntryModal, AddEntryDraftData } from './components/entries/AddEntryModal';
import { BillScanModal } from './components/entries/BillScanModal';
import { VoiceEntryModal } from './components/entries/VoiceEntryModal';
import { Customer, Transaction, TransactionType } from './types';
import { api } from './api/client';

function AppContent() {
  const { user, store, loading, logout, refreshStore, demoLogin } = useAuth();

  // Public routes remain untouched
  const [publicRoute, setPublicRoute] = useState<'marketing' | 'login' | 'signup'>('marketing');

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(() => {
    return localStorage.getItem('leadgerx_selected_customer_id');
  });
  const [refreshKey, setRefreshKey] = useState(0);

  // Data states
  const [customers, setCustomers] = useState<Customer[]>([]);

  // Modals
  const [isAddEntryOpen, setIsAddEntryOpen] = useState(false);
  const [addEntryType, setAddEntryType] = useState<TransactionType>('sale');
  const [addEntryCustomerId, setAddEntryCustomerId] = useState<string | undefined>(undefined);
  const [fallbackDraftData, setFallbackDraftData] = useState<AddEntryDraftData | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);

  const [isScanBillOpen, setIsScanBillOpen] = useState(false);
  const [scanBillMode, setScanBillMode] = useState<'camera' | 'upload'>('camera');
  const [isVoiceEntryOpen, setIsVoiceEntryOpen] = useState(false);

  useEffect(() => {
    if (user) {
      loadAppData();
    }
  }, [user]);

  const loadAppData = async () => {
    try {
      const cList = await api.getCustomers();
      setCustomers(cList);
      setSelectedCustomerId((prev) => {
        if (prev && cList.some((c) => c.id === prev)) return prev;
        if (typeof window !== 'undefined' && window.innerWidth >= 768 && cList.length > 0) {
          return cList[0].id;
        }
        return null;
      });
    } catch (err) {
      console.error('Failed to load customers:', err);
    }
  };

  const handleOpenAddEntry = (type: TransactionType = 'sale', customerId?: string) => {
    setFallbackDraftData(null);
    setEditingTransaction(null);
    setAddEntryType(type);
    setAddEntryCustomerId(customerId || selectedCustomerId || undefined);
    setIsAddEntryOpen(true);
  };

  const handleEditTransaction = (tx: Transaction) => {
    setFallbackDraftData(null);
    setEditingTransaction(tx);
    setAddEntryType(tx.type);
    setAddEntryCustomerId(tx.customerId || undefined);
    setIsAddEntryOpen(true);
  };

  const handleSelectCustomer = (id: string | null) => {
    setSelectedCustomerId(id);
    if (id) {
      localStorage.setItem('leadgerx_selected_customer_id', id);
    } else {
      localStorage.removeItem('leadgerx_selected_customer_id');
    }
  };

  const handleEntrySuccess = (customerId?: string) => {
    loadAppData();
    setRefreshKey((k) => k + 1);
    if (customerId) {
      handleSelectCustomer(customerId);
    }
  };

  // LeadgerX Blue/Slate Liquid Glass splash screen while checking session
  if (loading) {
    return (
      <div className="min-h-screen lx-chat-ambient flex items-center justify-center overflow-hidden relative">
        <div className="lx-ambient-orb-1 w-80 h-80 rounded-full absolute -top-20 -left-16 pointer-events-none" aria-hidden="true" />
        <div className="lx-ambient-orb-2 w-72 h-72 rounded-full absolute bottom-10 -right-12 pointer-events-none" aria-hidden="true" />
        <div className="relative z-10 flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl lx-liquid-blue text-white font-display font-bold text-xl flex items-center justify-center">
            LX
          </div>
          <p className="text-xs font-medium text-slate-600">Opening your khata...</p>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------
  // 1. PUBLIC EXPERIENCE: Kept untouched as requested
  // -----------------------------------------------------------------
  if (!user) {
    if (publicRoute === 'login') {
      return (
        <AuthPages
          initialMode="login"
          onNavigateHome={() => setPublicRoute('marketing')}
          onSuccess={() => {}}
        />
      );
    }

    if (publicRoute === 'signup') {
      return (
        <AuthPages
          initialMode="signup"
          onNavigateHome={() => setPublicRoute('marketing')}
          onSuccess={() => {}}
        />
      );
    }

    return (
      <MarketingPage
        onNavigateLogin={() => setPublicRoute('login')}
        onNavigateSignup={() => setPublicRoute('signup')}
        onStartDemo={async () => {
          try {
            await demoLogin();
          } catch (err) {
            console.error('Failed demo login:', err);
          }
        }}
      />
    );
  }

  // -----------------------------------------------------------------
  // 2. AUTHENTICATED WORKSPACE: LeadgerX Blue/Slate Apple Liquid Glass
  // -----------------------------------------------------------------
  return (
    <>
      <LedgerWorkspace
        user={user}
        store={
          store || {
            id: user.storeId,
            name: 'My Store',
            ownerId: user.id,
            businessType: 'kirana',
            phone: '',
            email: user.email,
            address: '',
            currency: 'INR',
            createdAt: new Date().toISOString(),
          }
        }
        customers={customers}
        selectedCustomerId={selectedCustomerId}
        refreshKey={refreshKey}
        onSelectCustomer={handleSelectCustomer}
        onOpenAddEntry={handleOpenAddEntry}
        onEditTransaction={handleEditTransaction}
        onOpenScanBill={(mode, targetCustomerId) => {
          setScanBillMode(mode || 'camera');
          setAddEntryCustomerId(targetCustomerId === null ? undefined : targetCustomerId || undefined);
          setIsScanBillOpen(true);
        }}
        onOpenVoiceEntry={() => {
          setAddEntryCustomerId(selectedCustomerId || undefined);
          setIsVoiceEntryOpen(true);
        }}
        onRefresh={() => {
          loadAppData();
          setRefreshKey((k) => k + 1);
        }}
        onStoreUpdated={() => {
          refreshStore();
          loadAppData();
        }}
        onLogout={() => {
          localStorage.removeItem('leadgerx_selected_customer_id');
          localStorage.removeItem('leadgerx_view');
          logout();
        }}
      />

      {/* Shared Entry / Scan / Voice Modals */}
      <AddEntryModal
        isOpen={isAddEntryOpen}
        onClose={() => {
          setIsAddEntryOpen(false);
          setFallbackDraftData(null);
          setEditingTransaction(null);
        }}
        onSuccess={(cId) =>
          handleEntrySuccess(cId || addEntryCustomerId || selectedCustomerId || undefined)
        }
        preselectedCustomerId={addEntryCustomerId || selectedCustomerId || undefined}
        preselectedType={addEntryType}
        initialDraftData={fallbackDraftData}
        editingTransaction={editingTransaction}
      />

      <BillScanModal
        isOpen={isScanBillOpen}
        onClose={() => setIsScanBillOpen(false)}
        onSuccess={(cId) =>
          handleEntrySuccess(cId || addEntryCustomerId || selectedCustomerId || undefined)
        }
        customers={customers}
        initialMode={scanBillMode}
        preselectedCustomerId={addEntryCustomerId || selectedCustomerId || undefined}
        onCustomerCreated={loadAppData}
        onFallbackToManual={(partial) => {
          setIsScanBillOpen(false);
          setFallbackDraftData(partial || null);
          setAddEntryType(partial?.type || 'sale');
          setAddEntryCustomerId(
            partial?.customerId || addEntryCustomerId || selectedCustomerId || undefined
          );
          setIsAddEntryOpen(true);
        }}
      />

      <VoiceEntryModal
        isOpen={isVoiceEntryOpen}
        onClose={() => setIsVoiceEntryOpen(false)}
        onSuccess={(cId) =>
          handleEntrySuccess(cId || addEntryCustomerId || selectedCustomerId || undefined)
        }
        customers={customers}
        preselectedCustomerId={addEntryCustomerId || selectedCustomerId || undefined}
        onFallbackToManual={(partial) => {
          setIsVoiceEntryOpen(false);
          setFallbackDraftData(partial || null);
          setAddEntryType(partial?.type || 'sale');
          setAddEntryCustomerId(
            partial?.customerId || addEntryCustomerId || selectedCustomerId || undefined
          );
          setIsAddEntryOpen(true);
        }}
      />
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
