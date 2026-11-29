import { BankAccount, PaymentMethod } from '../types';

export const getActiveBankAccounts = (bankAccounts: BankAccount[] = []): BankAccount[] =>
  bankAccounts.filter((b) => b && b.status !== 'inactive');

export const isBankLinkedPaymentMethod = (method?: PaymentMethod | string): boolean => {
  if (!method) return false;
  const lower = method.toLowerCase();
  return (
    lower === 'benefitpay' ||
    lower.includes('benefit') ||
    lower === 'card' ||
    lower.includes('card') ||
    lower === 'bank transfer' ||
    lower.includes('bank') ||
    lower === 'online'
  );
};

export const isBenefitPayPaymentMethod = (method?: PaymentMethod | string): boolean => {
  if (!method) return false;
  const lower = method.toLowerCase();
  return lower === 'benefitpay' || lower.includes('benefit');
};

export const isCardPaymentMethod = (method?: PaymentMethod | string): boolean => {
  if (!method) return false;
  const lower = method.toLowerCase();
  return lower === 'card' || lower.includes('card');
};

export const computeCardFeeAmount = (
  amount: number,
  enableCardFee?: boolean,
  cardFeePercent?: number
): number => {
  if (!enableCardFee) return 0;
  const pct = Number(cardFeePercent) || 0;
  const base = Number(amount) || 0;
  if (pct <= 0 || base <= 0) return 0;
  return +((base * pct) / 100).toFixed(3);
};

/**
 * Card / POS Terminal and Bank Transfer receipts remain in 'pending' settlement
 * until formally settled into a chosen Bank Account inside Cash & Bank,
 * UNLESS a Card Deposit Date / Card Fee is explicitly chosen at POS checkout.
 * BenefitPay is settled immediately on receipt into the selected receiving bank.
 */
export const isPendingSettlementPaymentMethod = (method?: PaymentMethod | string): boolean => {
  if (!method) return false;
  const lower = method.toLowerCase();
  return lower === 'card' || lower.includes('card') || lower === 'bank transfer' || lower.includes('bank transfer');
};

export const formatBankAccountLabel = (acc: BankAccount): string => {
  const parts = [acc.bankName, acc.accountName].filter((s) => Boolean(s && s.trim()));
  return parts.join(' · ') || 'Bank Account';
};

export const resolvePreferredBankForPayment = (
  bankAccounts: BankAccount[] = [],
  paymentMethod?: PaymentMethod | string,
  explicitBankId?: string
): BankAccount | undefined => {
  const active = getActiveBankAccounts(bankAccounts);
  const pool = active.length > 0 ? active : bankAccounts;
  if (pool.length === 0) return undefined;

  if (explicitBankId) {
    const exact = pool.find((b) => b.id === explicitBankId) || bankAccounts.find((b) => b.id === explicitBankId);
    if (exact) return exact;
  }

  const lower = (paymentMethod || '').toLowerCase();
  if (lower.includes('benefit')) {
    const benefitMatch =
      pool.find((b) => b.channelTag === 'BenefitPay') ||
      pool.find((b) => `${b.bankName} ${b.accountName}`.toLowerCase().includes('benefit'));
    if (benefitMatch) return benefitMatch;
  } else if (lower.includes('card')) {
    const cardMatch = pool.find((b) => b.channelTag === 'Card Settlement');
    if (cardMatch) return cardMatch;
  } else if (lower.includes('bank') || lower.includes('online')) {
    const bankMatch = pool.find((b) => b.channelTag === 'Bank Account');
    if (bankMatch) return bankMatch;
  }

  return pool.find((b) => b.isDefault) || pool[0];
};

export interface PaymentSettlementMetadata {
  bankAccountId?: string;
  bankName?: string;
  settlementStatus?: 'settled' | 'pending';
  settledDate?: string;
  settledBankAccountId?: string;
  settledBankName?: string;
  settlementFee?: number;
}

export const buildRecordPaymentFields = (params: {
  paymentMethod: PaymentMethod | string;
  paidAmount: number;
  bankAccounts?: BankAccount[];
  selectedBankId?: string;
  dateIso?: string;
  cardSettlementDate?: string;
  cardFeeAmount?: number;
}): PaymentSettlementMetadata => {
  const {
    paymentMethod,
    paidAmount,
    bankAccounts = [],
    selectedBankId,
    dateIso,
    cardSettlementDate,
    cardFeeAmount,
  } = params;
  if (paidAmount <= 0.0001 || !isBankLinkedPaymentMethod(paymentMethod)) {
    return {};
  }

  const chosenBank = resolvePreferredBankForPayment(bankAccounts, paymentMethod, selectedBankId);
  const resolvedBankName = chosenBank
    ? formatBankAccountLabel(chosenBank)
    : isBenefitPayPaymentMethod(paymentMethod)
    ? 'BenefitPay'
    : undefined;

  if (isBenefitPayPaymentMethod(paymentMethod)) {
    return {
      bankAccountId: chosenBank?.id,
      bankName: resolvedBankName,
      settlementStatus: 'settled',
      settledDate: dateIso || new Date().toISOString(),
      settledBankAccountId: chosenBank?.id,
      settledBankName: resolvedBankName,
    };
  }

  if (
    isCardPaymentMethod(paymentMethod) &&
    (Boolean((cardSettlementDate || '').trim()) || (Number(cardFeeAmount) || 0) > 0)
  ) {
    const cleanCardDate = (cardSettlementDate || '').trim();
    const settledIso = cleanCardDate
      ? cleanCardDate.length === 10
        ? `${cleanCardDate}T12:00:00`
        : cleanCardDate
      : dateIso || new Date().toISOString();
    const cleanFee = Math.max(0, +(Number(cardFeeAmount) || 0).toFixed(3));
    return {
      bankAccountId: chosenBank?.id,
      bankName: resolvedBankName,
      settlementStatus: 'settled',
      settledDate: settledIso,
      settledBankAccountId: chosenBank?.id,
      settledBankName: resolvedBankName,
      ...(cleanFee > 0 ? { settlementFee: cleanFee } : {}),
    };
  }

  if (isPendingSettlementPaymentMethod(paymentMethod)) {
    return {
      bankAccountId: chosenBank?.id,
      bankName: resolvedBankName,
      settlementStatus: 'pending',
    };
  }

  // 'Online' or generic digital bank method
  return {
    bankAccountId: chosenBank?.id,
    bankName: resolvedBankName,
    settlementStatus: 'settled',
  };
};
