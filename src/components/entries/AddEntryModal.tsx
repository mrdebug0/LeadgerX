import React, { useState, useEffect, useMemo } from 'react';
import {
  ShoppingCart,
  ShoppingBag,
  CreditCard,
  TrendingDown,
  TrendingUp,
  RotateCcw,
  Plus,
  Trash2,
  UserPlus,
  Search,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  FileMinus,
  FilePlus,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Customer, Product, Transaction, TransactionType } from '../../types';
import { api } from '../../api/client';

export interface AddEntryDraftData {
  customerId?: string;
  customerName?: string;
  type?: TransactionType;
  items?: Array<{ name: string; quantity: number; unitPrice: number | ''; total: number }>;
  totalAmount?: number;
  paidAmount?: number;
  udhaarAmount?: number;
  notes?: string;
  billNumber?: string;
  description?: string;
}

interface AddEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (customerId?: string) => void;
  preselectedCustomerId?: string;
  preselectedType?: TransactionType;
  initialDraftData?: AddEntryDraftData | null;
  editingTransaction?: Transaction | null;
}

interface EditableItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number | '';
  total: number;
}

export const AddEntryModal: React.FC<AddEntryModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  preselectedCustomerId,
  preselectedType = 'sale',
  initialDraftData,
  editingTransaction = null,
}) => {
  const [type, setType] = useState<TransactionType>(preselectedType);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(preselectedCustomerId || '');
  const [customerSearch, setCustomerSearch] = useState('');
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');

  // Items for itemized bills
  const [items, setItems] = useState<EditableItem[]>([
    { id: '1', name: '', quantity: 1, unitPrice: '', total: 0 },
  ]);

  // Direct payment or single-amount entry
  const [directAmount, setDirectAmount] = useState<number | ''>('');

  // Payment state for sale / purchase: 'full' | 'udhaar' | 'partial'
  const [paymentChoice, setPaymentChoice] = useState<'full' | 'udhaar' | 'partial'>('full');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [paymentMode, setPaymentMode] = useState<string>('cash');

  // More options: GST, discounts, due date, description, notes, reference #
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [notes, setNotes] = useState('');
  const [description, setDescription] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [dueDate, setDueDate] = useState('');
  const [discountAmount, setDiscountAmount] = useState<number | ''>('');
  const [cgstAmount, setCgstAmount] = useState<number | ''>('');
  const [sgstAmount, setSgstAmount] = useState<number | ''>('');
  const [igstAmount, setIgstAmount] = useState<number | ''>('');

  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const idempotencyKey = useMemo(
    () => `entry_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    [isOpen]
  );

  useEffect(() => {
    if (isOpen) {
      loadData();
      setError(null);
      setIsReviewOpen(false);

      if (editingTransaction) {
        setType(editingTransaction.type);
        setSelectedCustomerId(editingTransaction.customerId || '');
        setBillNumber(editingTransaction.billNumber || '');
        setNotes(editingTransaction.notes || '');
        setDescription(editingTransaction.description || '');
        setTxDate(
          editingTransaction.date
            ? new Date(editingTransaction.date).toISOString().split('T')[0]
            : new Date().toISOString().split('T')[0]
        );
        setDueDate(editingTransaction.dueDate || '');
        setPaymentMode(editingTransaction.paymentMode || 'cash');
        setDiscountAmount(editingTransaction.discountAmount || '');
        setCgstAmount(editingTransaction.cgstAmount || '');
        setSgstAmount(editingTransaction.sgstAmount || '');
        setIgstAmount(editingTransaction.igstAmount || '');

        if (editingTransaction.items && editingTransaction.items.length > 0) {
          setItems(
            editingTransaction.items.map((it, idx) => ({
              id: it.id || String(idx + 1),
              name: it.name,
              quantity: it.quantity || 1,
              unitPrice: it.unitPrice,
              total: it.total,
            }))
          );
          setDirectAmount('');
        } else {
          setItems([{ id: '1', name: '', quantity: 1, unitPrice: '', total: 0 }]);
          setDirectAmount(editingTransaction.totalAmount);
        }

        if (editingTransaction.udhaarAmount === 0) {
          setPaymentChoice('full');
          setPaidAmount(editingTransaction.paidAmount);
        } else if (editingTransaction.paidAmount === 0) {
          setPaymentChoice('udhaar');
          setPaidAmount(0);
        } else {
          setPaymentChoice('partial');
          setPaidAmount(editingTransaction.paidAmount);
        }
        setShowMoreOptions(true);
      } else if (initialDraftData) {
        if (initialDraftData.type) setType(initialDraftData.type);
        if (initialDraftData.customerId) setSelectedCustomerId(initialDraftData.customerId);
        if (initialDraftData.items && initialDraftData.items.length > 0) {
          setItems(
            initialDraftData.items.map((it, idx) => ({
              id: String(idx + 1),
              name: it.name,
              quantity: it.quantity || 1,
              unitPrice: it.unitPrice,
              total: it.total || (Number(it.quantity) || 1) * (Number(it.unitPrice) || 0),
            }))
          );
        }
        if (initialDraftData.totalAmount !== undefined) {
          setDirectAmount(initialDraftData.totalAmount);
        }
        if (initialDraftData.paidAmount !== undefined) {
          setPaidAmount(initialDraftData.paidAmount);
          if (initialDraftData.paidAmount === 0 && (initialDraftData.udhaarAmount || 0) > 0) {
            setPaymentChoice('udhaar');
          } else if (initialDraftData.udhaarAmount && initialDraftData.udhaarAmount > 0) {
            setPaymentChoice('partial');
          } else {
            setPaymentChoice('full');
          }
        }
        if (initialDraftData.notes) setNotes(initialDraftData.notes);
        if (initialDraftData.description) setDescription(initialDraftData.description);
        if (initialDraftData.billNumber) setBillNumber(initialDraftData.billNumber);
        setTxDate(new Date().toISOString().split('T')[0]);
      } else {
        setType(preselectedType);
        setSelectedCustomerId(preselectedCustomerId || '');
        setBillNumber(`BILL-${Math.floor(1000 + Math.random() * 9000)}`);
        setItems([{ id: '1', name: '', quantity: 1, unitPrice: '', total: 0 }]);
        setDirectAmount('');
        setPaidAmount('');
        setPaymentChoice('full');
        setPaymentMode('cash');
        setNotes('');
        setDescription('');
        setTxDate(new Date().toISOString().split('T')[0]);
        setDueDate('');
        setDiscountAmount('');
        setCgstAmount('');
        setSgstAmount('');
        setIgstAmount('');
        setShowMoreOptions(false);
      }
    }
  }, [isOpen, preselectedCustomerId, preselectedType, initialDraftData, editingTransaction]);

  const loadData = async () => {
    try {
      const [cList, pList] = await Promise.all([api.getCustomers(), api.getProducts()]);
      setCustomers(cList);
      setProducts(pList);
    } catch (err) {
      console.error('Failed to load customers or products:', err);
    }
  };

  const handleCreateCustomerInline = async () => {
    if (!newCustName.trim() || !newCustPhone.trim()) {
      setError('Please provide customer name and phone number');
      return;
    }
    try {
      const newC = await api.createCustomer({
        name: newCustName.trim(),
        phone: newCustPhone.trim(),
      });
      setCustomers((prev) => [newC, ...prev]);
      setSelectedCustomerId(newC.id);
      setIsCreatingCustomer(false);
      setNewCustName('');
      setNewCustPhone('');
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to create customer');
    }
  };

  const handleItemProductSelect = (index: number, productName: string) => {
    const foundProd = products.find((p) => p.name.toLowerCase() === productName.toLowerCase());
    const newItems = [...items];
    const qty = newItems[index].quantity || 1;

    if (foundProd && foundProd.defaultPrice !== undefined) {
      const price = foundProd.defaultPrice;
      newItems[index] = {
        ...newItems[index],
        name: foundProd.name,
        unitPrice: price,
        total: Math.round(qty * price * 100) / 100,
      };
    } else {
      const existingPrice = newItems[index].unitPrice !== undefined ? newItems[index].unitPrice : '';
      newItems[index] = {
        ...newItems[index],
        name: productName,
        unitPrice: existingPrice,
        total: typeof existingPrice === 'number' ? Math.round(qty * existingPrice * 100) / 100 : 0,
      };
    }
    setItems(newItems);
  };

  const handleItemChange = (index: number, field: 'name' | 'quantity' | 'unitPrice', val: any) => {
    const newItems = [...items];
    const current = newItems[index];

    if (field === 'quantity') {
      const qty = Math.max(1, Number(val) || 1);
      const price = typeof current.unitPrice === 'number' ? current.unitPrice : 0;
      newItems[index] = {
        ...current,
        quantity: qty,
        total: Math.round(qty * price * 100) / 100,
      };
    } else if (field === 'unitPrice') {
      const priceVal = val === '' ? '' : Math.max(0, Number(val));
      const qty = current.quantity || 1;
      const numPrice = typeof priceVal === 'number' ? priceVal : 0;
      newItems[index] = {
        ...current,
        unitPrice: priceVal,
        total: Math.round(qty * numPrice * 100) / 100,
      };
    } else if (field === 'name') {
      newItems[index] = {
        ...current,
        name: val,
      };
    }
    setItems(newItems);
  };

  const addItemRow = () => {
    setItems((prev) => [...prev, { id: String(Date.now()), name: '', quantity: 1, unitPrice: '', total: 0 }]);
  };

  const removeItemRow = (index: number) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  const isSingleAmountType =
    type === 'payment' ||
    type === 'payment_received' ||
    type === 'payment_made' ||
    type === 'expense' ||
    type === 'income' ||
    type === 'credit' ||
    type === 'debit';

  const lineItemsSubtotal = items.reduce((sum, item) => sum + (item.total || 0), 0);
  const discNum = typeof discountAmount === 'number' ? discountAmount : 0;
  const cgstNum = typeof cgstAmount === 'number' ? cgstAmount : 0;
  const sgstNum = typeof sgstAmount === 'number' ? sgstAmount : 0;
  const igstNum = typeof igstAmount === 'number' ? igstAmount : 0;
  const totalTaxNum = cgstNum + sgstNum + igstNum;

  const calculatedSubtotal = isSingleAmountType
    ? typeof directAmount === 'number'
      ? directAmount
      : 0
    : lineItemsSubtotal;

  const grandTotal = isSingleAmountType
    ? calculatedSubtotal
    : Math.max(0, Number((calculatedSubtotal - discNum + totalTaxNum).toFixed(2)));

  let effectivePaidAmount = grandTotal;
  let effectiveUdhaarAmount = 0;

  if (type === 'sale' || type === 'purchase') {
    if (paymentChoice === 'full') {
      effectivePaidAmount = grandTotal;
      effectiveUdhaarAmount = 0;
    } else if (paymentChoice === 'udhaar') {
      effectivePaidAmount = 0;
      effectiveUdhaarAmount = grandTotal;
    } else if (paymentChoice === 'partial') {
      const numPaid = typeof paidAmount === 'number' ? paidAmount : 0;
      effectivePaidAmount = numPaid;
      effectiveUdhaarAmount = Math.max(0, Number((grandTotal - numPaid).toFixed(2)));
    }
  } else if (type === 'payment' || type === 'payment_received' || type === 'payment_made') {
    effectivePaidAmount = grandTotal;
    effectiveUdhaarAmount = 0;
  }

  const selectedCust = customers.find((c) => c.id === selectedCustomerId);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);

    if (grandTotal <= 0) {
      setError('Please enter at least one item with a valid price or amount.');
      return;
    }

    if ((type === 'sale' || type === 'purchase') && !selectedCustomerId && effectiveUdhaarAmount > 0) {
      setError('A customer or supplier must be selected to record credit / Udhaar.');
      return;
    }

    setLoading(true);
    try {
      const cleanedItems = items
        .filter((it) => it.name.trim() !== '')
        .map((it) => ({
          id: it.id,
          name: it.name.trim(),
          quantity: it.quantity,
          unitPrice: typeof it.unitPrice === 'number' ? it.unitPrice : 0,
          total: it.total,
        }));

      const payload: Partial<Transaction> & { idempotencyKey?: string } = {
        customerId: selectedCustomerId || undefined,
        customerName:
          selectedCust
            ? selectedCust.name
            : type === 'payment' || type === 'payment_received'
            ? 'Payment Received'
            : type === 'payment_made'
            ? 'Payment Made'
            : 'Counter Sale',
        type,
        items: isSingleAmountType ? [] : cleanedItems,
        subtotal: calculatedSubtotal,
        discountAmount: discNum,
        cgstAmount: cgstNum,
        sgstAmount: sgstNum,
        igstAmount: igstNum,
        taxAmount: totalTaxNum,
        totalAmount: grandTotal,
        paidAmount: effectivePaidAmount,
        udhaarAmount: effectiveUdhaarAmount,
        paymentMode: effectiveUdhaarAmount > 0 && effectivePaidAmount === 0 ? 'credit' : paymentMode,
        billNumber: billNumber || `BILL-${Math.floor(1000 + Math.random() * 9000)}`,
        dueDate: dueDate || undefined,
        description: description.trim() || undefined,
        notes: notes.trim(),
        date: txDate ? new Date(`${txDate}T12:00:00Z`).toISOString() : new Date().toISOString(),
        idempotencyKey,
      };

      if (editingTransaction) {
        await api.updateTransaction(editingTransaction.id, payload);
      } else {
        await api.createTransaction(payload);
      }

      onSuccess(selectedCustomerId || preselectedCustomerId);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save entry');
    } finally {
      setLoading(false);
    }
  };

  const types: { id: TransactionType; label: string; icon: any }[] = [
    { id: 'sale', label: 'Sale', icon: ShoppingCart },
    { id: 'payment', label: 'Payment In', icon: CreditCard },
    { id: 'purchase', label: 'Purchase', icon: ShoppingBag },
    { id: 'payment_made', label: 'Payment Out', icon: CreditCard },
    { id: 'credit', label: 'Credit Note', icon: FileMinus },
    { id: 'debit', label: 'Debit Note', icon: FilePlus },
    { id: 'expense', label: 'Expense', icon: TrendingDown },
    { id: 'income', label: 'Income', icon: TrendingUp },
    { id: 'return', label: 'Return', icon: RotateCcw },
  ];

  const filteredCustomers = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
      c.phone.includes(customerSearch)
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editingTransaction ? `Edit Entry #${editingTransaction.billNumber}` : 'Create Business Entry'}
      subtitle="Fast ledger entry with instant receivable/payable calculation & GST fields"
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-medium">
            {error}
          </div>
        )}

        {/* STEP 1: TRANSACTION TYPE */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              1. Transaction Type
            </span>
            <span className="text-xs font-bold text-blue-600 capitalize">{type.replace('_', ' ')}</span>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {types.map((t) => {
              const Icon = t.icon;
              const isSelected =
                type === t.id || (t.id === 'payment' && type === 'payment_received');
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setType(t.id);
                    if (t.id === 'payment' || t.id === 'payment_made') {
                      setPaidAmount('');
                      setPaymentChoice('full');
                    }
                  }}
                  className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[11px] font-semibold leading-tight">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* STEP 2: PARTY / CUSTOMER */}
        {type !== 'expense' && type !== 'income' && (
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                2. Customer / Supplier Party
              </span>

              {!isCreatingCustomer && (
                <button
                  type="button"
                  onClick={() => setIsCreatingCustomer(true)}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ New Customer</span>
                </button>
              )}
            </div>

            {selectedCust ? (
              <div className="flex items-center justify-between p-2.5 bg-white rounded-xl border border-blue-200 text-xs">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-blue-100 text-blue-700 font-bold flex items-center justify-center text-[11px]">
                    {selectedCust.name.charAt(0)}
                  </div>
                  <div>
                    <span className="font-bold text-slate-900">{selectedCust.name}</span>
                    <span className="text-slate-500 ml-1.5 font-medium">({selectedCust.phone})</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selectedCust.pendingUdhaar > 0 && (
                    <span className="text-rose-600 font-bold tabular-nums">
                      ₹{selectedCust.pendingUdhaar} due
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId('')}
                    className="text-[11px] font-semibold text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              </div>
            ) : isCreatingCustomer ? (
              <div className="p-3 bg-white rounded-xl border border-blue-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">Add New Party</span>
                  <button
                    type="button"
                    onClick={() => setIsCreatingCustomer(false)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Name (e.g. Ramesh Sharma)"
                    value={newCustName}
                    onChange={(e) => setNewCustName(e.target.value)}
                    className="text-xs p-2 bg-slate-50 rounded-lg border border-slate-200 font-medium"
                  />
                  <input
                    type="tel"
                    inputMode="tel"
                    placeholder="Phone Number"
                    value={newCustPhone}
                    onChange={(e) => setNewCustPhone(e.target.value)}
                    className="text-xs p-2 bg-slate-50 rounded-lg border border-slate-200 font-medium"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCreatingCustomer(false)}
                    className="text-xs px-2.5 py-1 text-slate-500 hover:text-slate-700"
                  >
                    Cancel
                  </button>
                  <Button size="sm" type="button" onClick={handleCreateCustomerInline}>
                    Save Customer
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                  <input
                    type="search"
                    placeholder="Search customer or supplier by name or phone..."
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                <div className="max-h-32 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white">
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId('')}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-slate-50 cursor-pointer ${
                      selectedCustomerId === '' ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-600'
                    }`}
                  >
                    <span>Counter / Walk-in Party</span>
                    {selectedCustomerId === '' && <Check className="w-3.5 h-3.5" />}
                  </button>
                  {filteredCustomers.slice(0, 8).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCustomerId(c.id)}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-slate-50 cursor-pointer ${
                        selectedCustomerId === c.id ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-800'
                      }`}
                    >
                      <div>
                        <span className="font-medium">{c.name}</span>
                        <span className="text-slate-400 ml-1.5 text-[11px]">({c.phone})</span>
                      </div>
                      <div className="text-right">
                        {c.pendingUdhaar > 0 ? (
                          <span className="text-rose-600 font-bold tabular-nums text-[11px]">
                            ₹{c.pendingUdhaar} due
                          </span>
                        ) : c.pendingUdhaar < 0 ? (
                          <span className="text-amber-700 font-bold tabular-nums text-[11px]">
                            ₹{Math.abs(c.pendingUdhaar)} payable
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[11px]">No dues</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 3: AMOUNT OR LINE ITEMS */}
        {isSingleAmountType ? (
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider block">
              3. Enter Amount
            </span>
            <Input
              label={`${
                type === 'payment' || type === 'payment_received'
                  ? 'Payment Received'
                  : type === 'payment_made'
                  ? 'Payment Made'
                  : 'Amount'
              } (₹) *`}
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              placeholder="Enter amount..."
              value={directAmount}
              onChange={(e) => setDirectAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
              required
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[100, 200, 500, 1000, 2000, 5000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setDirectAmount(amt)}
                  className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-blue-50 cursor-pointer"
                >
                  ₹{amt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                3. Line Items
              </span>
              <button
                type="button"
                onClick={addItemRow}
                className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item</span>
              </button>
            </div>

            <div className="space-y-2">
              {items.map((item, idx) => (
                <div
                  key={item.id}
                  className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 flex flex-col sm:flex-row items-center gap-2"
                >
                  <div className="w-full sm:grow">
                    <input
                      type="text"
                      list="product-suggestions"
                      placeholder="Product or item description..."
                      value={item.name}
                      onChange={(e) => {
                        handleItemChange(idx, 'name', e.target.value);
                        handleItemProductSelect(idx, e.target.value);
                      }}
                      className="w-full text-xs p-2.5 bg-white rounded-xl border border-slate-200 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <div className="w-20">
                      <input
                        type="number"
                        inputMode="numeric"
                        min="1"
                        placeholder="Qty"
                        value={item.quantity}
                        onChange={(e) => handleItemChange(idx, 'quantity', e.target.value)}
                        className="w-full text-xs p-2.5 bg-white rounded-xl border border-slate-200 text-center font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        title="Quantity"
                      />
                    </div>

                    <div className="grow sm:w-28">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        placeholder="Price (₹)"
                        value={item.unitPrice}
                        onChange={(e) => handleItemChange(idx, 'unitPrice', e.target.value)}
                        className="w-full text-xs p-2.5 bg-white rounded-xl border border-slate-200 text-right font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        title="Unit Price"
                      />
                    </div>

                    <div className="text-right pr-1 min-w-[65px] shrink-0">
                      <span className="text-xs font-bold text-slate-900 tabular-nums">
                        ₹{item.total.toLocaleString('en-IN')}
                      </span>
                    </div>

                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeItemRow(idx)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg shrink-0 cursor-pointer"
                        title="Remove Item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <datalist id="product-suggestions">
              {products.map((p) => (
                <option key={p.id} value={p.name} />
              ))}
            </datalist>
          </div>
        )}

        {/* STEP 4: PAYMENT STATUS */}
        {(type === 'sale' || type === 'purchase') && (
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                4. Payment Status
              </span>
              <span className="font-bold text-slate-900 text-base tabular-nums">
                Total: ₹{grandTotal.toLocaleString('en-IN')}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentChoice('full');
                  setPaidAmount(grandTotal);
                }}
                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer font-bold text-xs ${
                  paymentChoice === 'full'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Paid in Full
              </button>

              <button
                type="button"
                onClick={() => {
                  setPaymentChoice('udhaar');
                  setPaidAmount(0);
                }}
                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer font-bold text-xs ${
                  paymentChoice === 'udhaar'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Udhaar (Credit)
              </button>

              <button
                type="button"
                onClick={() => {
                  setPaymentChoice('partial');
                  if (typeof paidAmount !== 'number' || paidAmount === 0 || paidAmount === grandTotal) {
                    setPaidAmount('');
                  }
                }}
                className={`p-2.5 rounded-xl border text-center transition-all cursor-pointer font-bold text-xs ${
                  paymentChoice === 'partial'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Partial Paid
              </button>
            </div>

            {paymentChoice === 'partial' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Amount Paid Upfront (₹)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    max={grandTotal}
                    step="any"
                    placeholder="Amount paid upfront (₹)..."
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                    className="w-full text-xs p-2.5 bg-white rounded-xl border border-slate-200 font-bold tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Remaining Credit (₹)
                  </label>
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-right">
                    <span className={`text-sm font-bold tabular-nums ${effectiveUdhaarAmount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                      ₹{effectiveUdhaarAmount.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* COLLAPSIBLE MORE OPTIONS: DATES, GST, DISCOUNTS, DESCRIPTION */}
        <div className="border border-slate-200/80 rounded-2xl overflow-hidden bg-white">
          <button
            type="button"
            onClick={() => setShowMoreOptions(!showMoreOptions)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <span>More options (Date, Due Date, GST, Discount, Bill #, Notes)</span>
            {showMoreOptions ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showMoreOptions && (
            <div className="p-4 pt-2 space-y-3 border-t border-slate-100 bg-slate-50/50 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Payment Mode</label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full bg-white text-slate-900 text-xs rounded-xl border border-slate-200 py-2 px-3"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI / QR Code</option>
                    <option value="card">Debit / Credit Card</option>
                    <option value="credit">Udhaar / Credit</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                </div>

                <Input
                  label="Transaction Date"
                  type="date"
                  value={txDate}
                  onChange={(e) => setTxDate(e.target.value)}
                />

                <Input
                  label="Due Date (Optional)"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Input
                  label="Discount (₹)"
                  type="number"
                  step="0.01"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                />
                <Input
                  label="CGST (₹)"
                  type="number"
                  step="0.01"
                  value={cgstAmount}
                  onChange={(e) => setCgstAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                />
                <Input
                  label="SGST (₹)"
                  type="number"
                  step="0.01"
                  value={sgstAmount}
                  onChange={(e) => setSgstAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                />
                <Input
                  label="IGST (₹)"
                  type="number"
                  step="0.01"
                  value={igstAmount}
                  onChange={(e) => setIgstAmount(e.target.value === '' ? '' : parseFloat(e.target.value))}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Reference / Invoice #"
                  type="text"
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                />
                <Input
                  label="Description (Optional)"
                  type="text"
                  placeholder="Summary description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <Input
                label="Notes"
                type="text"
                placeholder="Payment terms or delivery details..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          )}
        </div>

        {/* SUBMIT BAR */}
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
          <div className="text-xs text-slate-500 font-medium">
            <span>
              Total: <strong className="text-slate-900 tabular-nums">₹{grandTotal.toLocaleString('en-IN')}</strong> ·{' '}
              {effectiveUdhaarAmount > 0 ? (
                <span className="text-rose-600 font-bold tabular-nums">₹{effectiveUdhaarAmount.toLocaleString('en-IN')} Credit</span>
              ) : (
                <span className="text-emerald-600 font-bold">Paid in full</span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <button
              type="button"
              onClick={() => setIsReviewOpen(true)}
              className="px-3.5 py-2 text-xs font-bold rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Review
            </button>
            <Button type="submit" loading={loading}>
              {editingTransaction ? 'Update Entry' : 'Save Entry'}
            </Button>
          </div>
        </div>
      </form>

      {isReviewOpen && (
        <Modal
          isOpen={isReviewOpen}
          onClose={() => setIsReviewOpen(false)}
          title="Review Entry Summary"
          subtitle="Confirm details before updating authoritative ledger"
          maxWidth="sm"
        >
          <div className="space-y-4 pt-1">
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <span className="text-slate-500 font-medium">Transaction Type</span>
                <span className="font-bold uppercase text-blue-700">{type.replace('_', ' ')}</span>
              </div>
              <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                <span className="text-slate-500 font-medium">Party</span>
                <span className="font-bold text-slate-900">{selectedCust ? selectedCust.name : 'Counter / Direct'}</span>
              </div>
              <div className="flex items-center justify-between text-sm font-bold text-slate-900">
                <span>Total Amount</span>
                <span className="tabular-nums">₹{grandTotal.toLocaleString('en-IN')}</span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 pt-2">
              <Button type="button" variant="secondary" onClick={() => setIsReviewOpen(false)}>
                Edit
              </Button>
              <Button
                type="button"
                loading={loading}
                onClick={() => {
                  setIsReviewOpen(false);
                  handleSubmit();
                }}
              >
                Confirm & Save
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
};
