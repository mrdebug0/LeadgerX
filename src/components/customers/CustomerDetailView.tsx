import React from 'react';
import { CustomerConversation } from '../chat/CustomerConversation';
import { Transaction, TransactionType } from '../../types';

interface CustomerDetailViewProps {
  customerId: string;
  onBack: () => void;
  onAddEntryForCustomer: (customerId: string, defaultType?: 'sale' | 'payment') => void;
  onEditTransaction?: (tx: Transaction) => void;
  onOpenScanBillForCustomer?: (customerId: string) => void;
  onOpenVoiceEntryForCustomer?: (customerId: string) => void;
}

export const CustomerDetailView: React.FC<CustomerDetailViewProps> = ({
  customerId,
  onBack,
  onAddEntryForCustomer,
  onEditTransaction,
  onOpenScanBillForCustomer,
  onOpenVoiceEntryForCustomer,
}) => {
  return (
    <div className="h-[calc(100vh-8rem)] md:h-[calc(100vh-6rem)] max-w-4xl mx-auto">
      <CustomerConversation
        customerId={customerId}
        onBack={onBack}
        onAddEntry={(type?: TransactionType) => onAddEntryForCustomer(customerId, type as any || 'sale')}
        onEditTransaction={onEditTransaction}
        onOpenScanBill={() => onOpenScanBillForCustomer?.(customerId)}
        onOpenVoiceEntry={() => onOpenVoiceEntryForCustomer?.(customerId)}
        isTwoPanel={false}
      />
    </div>
  );
};
