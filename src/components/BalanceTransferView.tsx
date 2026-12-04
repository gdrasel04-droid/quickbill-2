import React, { useState, useMemo, useEffect } from 'react';
import {
  Send,
  Smartphone,
  CreditCard,
  RefreshCw,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  User,
  Phone,
  CheckCircle,
  AlertTriangle,
  RotateCcw,
  Edit2,
  Trash2,
  Filter,
  Search,
  DollarSign,
  TrendingUp,
  Wallet,
  ShieldCheck,
  Check,
  X,
  Minus,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BalanceTransferRecord,
  BalanceTransferPools,
  BalanceTransferType,
  BankAccount,
  CashBankEntry,
  PaymentMethod,
  ShopSettings,
} from '../types';
import { formatCurrency, sanitizePdfText } from '../utils/helpers';
import { generateCollisionFreeId } from '../utils/dedupe';
import {
  calculateBalanceTransferDue,
  calculateBalanceTransferProfit,
  calculateBalanceTransferCost,
  extractLocalDateString,
  formatLocalDateIso,
} from '../utils/calculations';
import { exportWorkbookToExcel } from '../utils/excelExport';
import {
  buildRecordPaymentFields,
  getActiveBankAccounts,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector, BenefitPayConfirmModal } from './BenefitPayAlertModal';
import { rsAlert, rsConfirm } from './RSDialog';

interface BalanceTransferViewProps {
  records: BalanceTransferRecord[];
  pools: BalanceTransferPools;
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  onSaveRecord: (record: BalanceTransferRecord, updatedPools?: BalanceTransferPools) => Promise<void>;
  onDeleteRecord: (recordId: string, restoredPools?: BalanceTransferPools) => Promise<void>;
  onSavePools?: (pools: BalanceTransferPools) => Promise<void>;
  onUpdatePools?: (pools: BalanceTransferPools) => Promise<void>;
  onSaveCashBankEntry?: (entry: CashBankEntry) => Promise<void> | void;
  canDeleteRecords?: boolean;
  canViewProfitCost?: boolean;
}

export const BalanceTransferView: React.FC<BalanceTransferViewProps> = ({
  records,
  pools,
  bankAccounts = [],
  settings,
  onSaveRecord,
  onDeleteRecord,
  onSavePools,
  onUpdatePools,
  onSaveCashBankEntry,
  canDeleteRecords = true,
  canViewProfitCost = true,
}) => {
  // Compatibility helper to ensure saving pools never fails
  const savePools = onSavePools || onUpdatePools || (async () => {});

  // Navigation sub-tab
  const [activeTab, setActiveTab] = useState<'recharge' | 'remittance' | 'history' | 'dues'>('recharge');

  // Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'month'>('today');

  // Pool Balance Adjustment Modal (Top-Up / Deduct)
  const [poolModalType, setPoolModalType] = useState<'local' | 'bd' | null>(null);
  const [poolActionMode, setPoolActionMode] = useState<'add' | 'deduct'>('add');
  const [poolAdjustAmount, setPoolAdjustAmount] = useState('');
  const [poolCapitalSource, setPoolCapitalSource] = useState<'external' | 'cash_drawer' | 'bank'>('external');
  const [poolBankAccountId, setPoolBankAccountId] = useState('');
  const [isPoolSaving, setIsPoolSaving] = useState(false);

  const activeBankAccounts = useMemo(
    () => getActiveBankAccounts(bankAccounts),
    [bankAccounts]
  );
  const defaultBankAccount = useMemo(
    () => activeBankAccounts.find((b) => b.isDefault) || activeBankAccounts[0],
    [activeBankAccounts]
  );

  // Dynamic Dual Rates for BD Remittance (Cost Rate vs. Selling Rate per 1000 BDT)
  const defaultCostRate = pools.bdCostRate ?? 3.05;
  const defaultSellingRate = pools.bdSellingRate ?? pools.bdExchangeRate ?? 3.2;

  // Top Card Dual Rate Inline Editor
  const [isEditingRate, setIsEditingRate] = useState(false);
  const [tempCostRate, setTempCostRate] = useState(defaultCostRate.toString());
  const [tempSellingRate, setTempSellingRate] = useState(defaultSellingRate.toString());

  // Form State: Local Recharge
  const [localAmount, setLocalAmount] = useState('');
  const [localCustomerName, setLocalCustomerName] = useState('');
  const [localCustomerPhone, setLocalCustomerPhone] = useState('');
  const [localPaymentStatus, setLocalPaymentStatus] = useState<'Paid' | 'Partial' | 'Due'>('Paid');
  const [localPaymentMethod, setLocalPaymentMethod] = useState<PaymentMethod>('Cash');
  const [localBankAccountId, setLocalBankAccountId] = useState('');
  const [localPaidAmount, setLocalPaidAmount] = useState('');
  const [localNotes, setLocalNotes] = useState('');
  const [isSubmittingLocal, setIsSubmittingLocal] = useState(false);

  // Form State: bKash / BD Recharge
  const [bdType, setBdType] = useState<'bkash' | 'bd_recharge'>('bkash');
  const [bdCostRateInput, setBdCostRateInput] = useState(defaultCostRate.toString());
  const [bdSellingRateInput, setBdSellingRateInput] = useState(defaultSellingRate.toString());
  const [isSavingFormDefaults, setIsSavingFormDefaults] = useState(false);
  const [bdAmountBdt, setBdAmountBdt] = useState('');
  const [bdCustomerCharge, setBdCustomerCharge] = useState('');
  const [bdCustomerName, setBdCustomerName] = useState('');
  const [bdCustomerPhone, setBdCustomerPhone] = useState('');
  const [bdReceiverNumber, setBdReceiverNumber] = useState('');
  const [bdPaymentStatus, setBdPaymentStatus] = useState<'Paid' | 'Partial' | 'Due'>('Paid');
  const [bdPaymentMethod, setBdPaymentMethod] = useState<PaymentMethod>('Cash');
  const [bdBankAccountId, setBdBankAccountId] = useState('');
  const [bdPaidAmount, setBdPaidAmount] = useState('');
  const [bdNotes, setBdNotes] = useState('');
  const [isSubmittingBd, setIsSubmittingBd] = useState(false);

  // Synchronize rate defaults when pools change and form is idle
  useEffect(() => {
    if (!bdAmountBdt) {
      setBdCostRateInput((pools.bdCostRate ?? 3.05).toString());
      setBdSellingRateInput((pools.bdSellingRate ?? pools.bdExchangeRate ?? 3.2).toString());
      setTempCostRate((pools.bdCostRate ?? 3.05).toString());
      setTempSellingRate((pools.bdSellingRate ?? pools.bdExchangeRate ?? 3.2).toString());
    }
  }, [pools.bdCostRate, pools.bdSellingRate, pools.bdExchangeRate]);

  // Edit, Delete, and Due Collection Modals
  const [editingRecord, setEditingRecord] = useState<BalanceTransferRecord | null>(null);
  const [deleteConfirmRecord, setDeleteConfirmRecord] = useState<BalanceTransferRecord | null>(null);
  const [restorePoolOnDelete, setRestorePoolOnDelete] = useState(true);
  const [refundConfirmRecord, setRefundConfirmRecord] = useState<BalanceTransferRecord | null>(null);

  const [collectDueRecord, setCollectDueRecord] = useState<BalanceTransferRecord | null>(null);
  const [collectDueAmount, setCollectDueAmount] = useState('');
  const [collectDueMethod, setCollectDueMethod] = useState<PaymentMethod>('Cash');
  const [collectDueBankId, setCollectDueBankId] = useState('');
  const [isCollectingDue, setIsCollectingDue] = useState(false);
  const [benefitPayConfirm, setBenefitPayConfirm] = useState<{
    amount: number;
    initialBankId?: string;
    target: 'local' | 'bd' | 'due';
  } | null>(null);

  // Quick preset amounts for local recharge
  const localPresets = [0.5, 1.0, 1.5, 2.0, 3.0, 5.0, 8.5, 10.0];

  // Quick preset amounts for BD remittance (BDT)
  const bdPresets = [500, 1000, 1500, 2000, 2500, 3000, 5000, 10000];

  // Calculations for Local Recharge
  const localVal = parseFloat(localAmount) || 0;
  const localProfit = +(localVal * 0.025).toFixed(3); // Fixed 2.5% profit
  const localCost = +(localVal - localProfit).toFixed(3);

  // Active Rate calculations for BD Remittance
  const activeCostRate = parseFloat(bdCostRateInput) > 0 ? parseFloat(bdCostRateInput) : defaultCostRate;
  const activeSellingRate = parseFloat(bdSellingRateInput) > 0 ? parseFloat(bdSellingRateInput) : defaultSellingRate;

  // 1. Balance Pool Deduction (Cost Total) strictly based on Cost Rate:
  const bdtVal = parseFloat(bdAmountBdt) || 0;
  const calculatedBdCostBhd = bdtVal > 0 ? +((bdtVal / 1000) * activeCostRate).toFixed(3) : 0;

  // 2. Customer Billing (Selling Total) strictly based on Selling Rate:
  const calculatedBdSellingBhd = bdtVal > 0 ? +((bdtVal / 1000) * activeSellingRate).toFixed(3) : 0;

  // 3. Customer charge: user manual override or automatically calculated selling total
  const effectiveBdCharge = bdCustomerCharge !== ''
    ? parseFloat(bdCustomerCharge) || 0
    : calculatedBdSellingBhd;

  // 4. Net Profit: Customer Charge - Cost Total
  const calculatedBdProfit = bdtVal > 0 ? +(effectiveBdCharge - calculatedBdCostBhd).toFixed(3) : 0;

  // Margin spread per 1000 BDT
  const marginPer1000 = +(activeSellingRate - activeCostRate).toFixed(3);
  const marginPercent = activeCostRate > 0 ? +((marginPer1000 / activeCostRate) * 100).toFixed(1) : 0;

  // Save Exchange Rates from top card
  const handleSaveRate = async () => {
    const costNum = parseFloat(tempCostRate);
    const sellNum = parseFloat(tempSellingRate);
    if (isNaN(costNum) || costNum <= 0) {
      alert('Please enter a valid Cost Rate (e.g. 3.050)');
      return;
    }
    if (isNaN(sellNum) || sellNum <= 0) {
      alert('Please enter a valid Selling Rate (e.g. 3.200)');
      return;
    }
    if (sellNum < costNum) {
      if (!(await rsConfirm(`Notice: Selling Rate (${sellNum}) is less than Cost Rate (${costNum}), which will produce negative profit. Proceed anyway?`, 'Confirm Exchange Rate'))) {
        return;
      }
    }
    await savePools({
      ...pools,
      bdCostRate: costNum,
      bdSellingRate: sellNum,
      bdExchangeRate: sellNum,
      updatedAt: new Date().toISOString(),
    });
    setBdCostRateInput(costNum.toString());
    setBdSellingRateInput(sellNum.toString());
    setIsEditingRate(false);
  };

  // Save rates directly from the transaction form as new defaults
  const handleSaveFormRatesAsDefault = async () => {
    const costNum = parseFloat(bdCostRateInput);
    const sellNum = parseFloat(bdSellingRateInput);
    if (isNaN(costNum) || costNum <= 0 || isNaN(sellNum) || sellNum <= 0) {
      alert('Please enter valid Cost and Selling rates per 1000 BDT');
      return;
    }
    setIsSavingFormDefaults(true);
    try {
      await savePools({
        ...pools,
        bdCostRate: costNum,
        bdSellingRate: sellNum,
        bdExchangeRate: sellNum,
        updatedAt: new Date().toISOString(),
      });
      setTempCostRate(costNum.toString());
      setTempSellingRate(sellNum.toString());
      alert(`Default rates updated successfully!\n• Cost Rate: ${costNum.toFixed(3)} ${settings.currency} per 1k BDT\n• Selling Rate: ${sellNum.toFixed(3)} ${settings.currency} per 1k BDT\n• Profit Margin: +${(sellNum - costNum).toFixed(3)} ${settings.currency} per 1k BDT`);
    } catch (err) {
      alert('Failed to save default rates: ' + (err as Error).message);
    } finally {
      setIsSavingFormDefaults(false);
    }
  };

  // Add or Deduct Balance Pool (Custom amount / correction)
  const handlePoolAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(poolAdjustAmount);
    if (isNaN(amt) || amt <= 0) {
      await rsAlert('Please enter a valid positive numeric amount', 'Invalid Amount');
      return;
    }

    const currentBalance = poolModalType === 'local'
      ? (pools.localRechargeBalance || 0)
      : (pools.bdRemittanceBalance || 0);

    if (poolActionMode === 'deduct') {
      if (amt > currentBalance) {
        if (!(await rsConfirm(`Warning: Deduction amount (${formatCurrency(amt, settings.currency)}) exceeds current pool balance (${formatCurrency(currentBalance, settings.currency)}). This will result in a negative balance. Do you want to proceed?`, 'Low Pool Balance', true))) {
          return;
        }
      }
    }

    const newBalance = poolActionMode === 'add'
      ? +(currentBalance + amt).toFixed(3)
      : +(currentBalance - amt).toFixed(3);

    setIsPoolSaving(true);
    try {
      if (poolModalType === 'local') {
        const updatedPools: BalanceTransferPools = {
          ...pools,
          localRechargeBalance: newBalance,
          updatedAt: new Date().toISOString(),
        };
        await savePools(updatedPools);
      } else if (poolModalType === 'bd') {
        const updatedPools: BalanceTransferPools = {
          ...pools,
          bdRemittanceBalance: newBalance,
          updatedAt: new Date().toISOString(),
        };
        await savePools(updatedPools);
      }

      const poolName = poolModalType === 'local' ? 'Local Recharge' : 'BD & bKash Capital';

      // Deduct funding capital from Shop Cash Drawer or Bank Account when user chooses a cash/bank funding source
      if (poolActionMode === 'add' && poolCapitalSource !== 'external' && onSaveCashBankEntry) {
        const nowIso = new Date().toISOString();
        const chosenBank =
          poolCapitalSource === 'bank'
            ? activeBankAccounts.find((b) => b.id === poolBankAccountId) || defaultBankAccount
            : undefined;
        await onSaveCashBankEntry({
          id: `CB-POOL-${Date.now()}`,
          date: formatLocalDateIso(new Date()),
          entryType: poolCapitalSource === 'cash_drawer' ? 'cash_out' : 'bank_out',
          amount: +amt.toFixed(3),
          ...(poolCapitalSource === 'bank'
            ? {
                bankChannel:
                  chosenBank?.channelTag === 'BenefitPay'
                    ? 'BenefitPay'
                    : 'Bank Transfer',
                bankAccountId: chosenBank?.id,
                bankName: chosenBank?.bankName || 'General Bank',
              }
            : {}),
          note: `Top-Up ${poolName} Pool (Capital transferred into ${poolName})`,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }

      const actionLabel = poolActionMode === 'add' ? 'topped up by' : 'deducted by';
      await rsAlert(
        `Successfully ${actionLabel} ${poolName} Pool!\n• Adjusted Amount: ${poolActionMode === 'add' ? '+' : '-'}${formatCurrency(amt, settings.currency)}\n• New Pool Balance: ${formatCurrency(newBalance, settings.currency)}`,
        'Pool Balance Updated'
      );

      setPoolAdjustAmount('');
      setPoolCapitalSource('external');
      setPoolModalType(null);
    } catch (err) {
      await rsAlert('Failed to update pool balance: ' + (err as Error).message, 'Error');
    } finally {
      setIsPoolSaving(false);
    }
  };

  // Submit Local Recharge
  const executeLocalRecharge = async (confirmedBankId?: string) => {
    if (isSubmittingLocal) return;
    if (localVal <= 0) {
      alert('Please enter a valid recharge amount');
      return;
    }

    if (localCost > pools.localRechargeBalance) {
      if (!(await rsConfirm(`Warning: Recharge cost (${formatCurrency(localCost, settings.currency)}) exceeds current local pool balance (${formatCurrency(pools.localRechargeBalance, settings.currency)}). Proceed anyway?`, 'Low Pool Balance', true))) {
        return;
      }
    }

    if ((localPaymentStatus === 'Due' || localPaymentStatus === 'Partial') && !localCustomerName.trim()) {
      alert('Customer Name is required for Due or Partial recharge transactions!');
      return;
    }

    const paidVal = localPaymentStatus === 'Paid'
      ? localVal
      : localPaymentStatus === 'Due'
      ? 0
      : Math.max(0, parseFloat(localPaidAmount) || 0);
    const dueVal = Math.max(0, +(localVal - paidVal).toFixed(3));
    const nowIso = new Date().toISOString();
    const chosenMethod: PaymentMethod = localPaymentStatus === 'Due' ? 'Credit / Due' : localPaymentMethod;
    const settlementMeta = buildRecordPaymentFields({
      paymentMethod: chosenMethod,
      paidAmount: paidVal,
      bankAccounts,
      selectedBankId: confirmedBankId ?? localBankAccountId,
      dateIso: nowIso,
    });

    setIsSubmittingLocal(true);
    try {
      const recordId = generateCollisionFreeId('BT-LOC', records.map((r) => r.id));
      const record: BalanceTransferRecord = {
        id: recordId,
        type: 'local_recharge',
        date: nowIso,
        amountBhd: localVal,
        costBhd: localCost,
        profit: localProfit,
        paymentStatus: localPaymentStatus,
        paymentMethod: chosenMethod,
        ...settlementMeta,
        paidAmount: paidVal,
        dueAmount: dueVal,
        customerName: localCustomerName.trim() || (localPaymentStatus !== 'Paid' ? 'Due Customer' : undefined),
        customerPhone: localCustomerPhone.trim() || undefined,
        status: 'Completed',
        notes: localNotes.trim() || undefined,
        createdAt: nowIso,
      };

      const updatedPools: BalanceTransferPools = {
        ...pools,
        localRechargeBalance: +(pools.localRechargeBalance - localCost).toFixed(3),
        updatedAt: nowIso,
      };

      await onSaveRecord(record, updatedPools);
      setLocalAmount('');
      setLocalNotes('');
      setLocalCustomerName('');
      setLocalCustomerPhone('');
      setLocalPaymentStatus('Paid');
      setLocalPaidAmount('');
      alert(`Local Recharge of ${formatCurrency(localVal, settings.currency)} completed! Profit: +${formatCurrency(localProfit, settings.currency)}`);
    } catch (err) {
      alert('Error processing recharge: ' + (err as Error).message);
    } finally {
      setIsSubmittingLocal(false);
    }
  };

  const handleSubmitLocalRecharge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingLocal) return;
    if (localVal <= 0) {
      alert('Please enter a valid recharge amount');
      return;
    }
    const paidVal = localPaymentStatus === 'Paid'
      ? localVal
      : localPaymentStatus === 'Due'
      ? 0
      : Math.max(0, parseFloat(localPaidAmount) || 0);
    if (localPaymentStatus !== 'Due' && isBenefitPayPaymentMethod(localPaymentMethod) && paidVal > 0.0001) {
      setBenefitPayConfirm({
        amount: paidVal,
        initialBankId: localBankAccountId || resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        target: 'local',
      });
      return;
    }
    await executeLocalRecharge();
  };

  // Submit bKash / BD Remittance
  const executeBdRemittance = async (confirmedBankId?: string) => {
    if (isSubmittingBd) return;
    if (bdtVal <= 0) {
      alert('Please enter a valid BDT amount');
      return;
    }

    if (calculatedBdCostBhd > pools.bdRemittanceBalance) {
      if (!(await rsConfirm(`Warning: Cost (${formatCurrency(calculatedBdCostBhd, settings.currency)}) exceeds current BD Remittance pool (${formatCurrency(pools.bdRemittanceBalance, settings.currency)}). Proceed anyway?`, 'Low Pool Balance', true))) {
        return;
      }
    }

    if ((bdPaymentStatus === 'Due' || bdPaymentStatus === 'Partial') && !bdCustomerName.trim()) {
      alert('Customer Name is required for Due / Bakir Khata transactions!');
      return;
    }

    const paidVal = bdPaymentStatus === 'Paid'
      ? effectiveBdCharge
      : bdPaymentStatus === 'Due'
      ? 0
      : Math.max(0, parseFloat(bdPaidAmount) || 0);
    const dueVal = Math.max(0, +(effectiveBdCharge - paidVal).toFixed(3));
    const nowIso = new Date().toISOString();
    const chosenMethod: PaymentMethod = bdPaymentStatus === 'Due' ? 'Credit / Due' : bdPaymentMethod;
    const settlementMeta = buildRecordPaymentFields({
      paymentMethod: chosenMethod,
      paidAmount: paidVal,
      bankAccounts,
      selectedBankId: confirmedBankId ?? bdBankAccountId,
      dateIso: nowIso,
    });

    setIsSubmittingBd(true);
    try {
      const recordId = generateCollisionFreeId('BT-BD', records.map((r) => r.id));
      const fullNotes = [
        bdReceiverNumber.trim() ? `Receiver: ${bdReceiverNumber.trim()}` : null,
        bdNotes.trim() ? bdNotes.trim() : null,
      ]
        .filter(Boolean)
        .join(' • ');

      const record: BalanceTransferRecord = {
        id: recordId,
        type: bdType,
        date: nowIso,
        amountBhd: effectiveBdCharge, // Customer Billing (Selling Total)
        costBhd: calculatedBdCostBhd, // Balance Pool Deduction (Cost Total)
        profit: calculatedBdProfit, // Selling Total - Cost Total
        profitBhd: calculatedBdProfit,
        sendAmountBhd: effectiveBdCharge,
        amountBdt: bdtVal,
        costRatePer1000Bdt: activeCostRate,
        sellingRatePer1000Bdt: activeSellingRate,
        ratePer1000Bdt: activeSellingRate,
        customerChargeBhd: effectiveBdCharge,
        customerName: bdCustomerName.trim() || undefined,
        customerPhone: bdCustomerPhone.trim() || undefined,
        receiverNumber: bdReceiverNumber.trim() || undefined,
        paymentStatus: bdPaymentStatus,
        paymentMethod: chosenMethod,
        ...settlementMeta,
        paidAmount: paidVal,
        dueAmount: dueVal,
        status: 'Completed',
        notes: fullNotes || undefined,
        createdAt: nowIso,
      };

      const updatedPools: BalanceTransferPools = {
        ...pools,
        bdRemittanceBalance: +(pools.bdRemittanceBalance - calculatedBdCostBhd).toFixed(3),
        bdCostRate: activeCostRate,
        bdSellingRate: activeSellingRate,
        bdExchangeRate: activeSellingRate,
        updatedAt: nowIso,
      };

      await onSaveRecord(record, updatedPools);

      setBdAmountBdt('');
      setBdCustomerCharge('');
      setBdCustomerName('');
      setBdCustomerPhone('');
      setBdReceiverNumber('');
      setBdPaymentStatus('Paid');
      setBdPaidAmount('');
      setBdNotes('');

      alert(
        `${bdType === 'bkash' ? 'bKash Transfer' : 'BD Mobile Recharge'} (${bdtVal.toLocaleString()} BDT) processed successfully!\n` +
        `• Pool Deducted (Cost @ ${activeCostRate.toFixed(3)}): ${formatCurrency(calculatedBdCostBhd, settings.currency)}\n` +
        `• Customer Billed (Selling @ ${activeSellingRate.toFixed(3)}): ${formatCurrency(effectiveBdCharge, settings.currency)}\n` +
        `• Total Profit Generated: +${formatCurrency(calculatedBdProfit, settings.currency)}`
      );
    } catch (err) {
      alert('Error processing remittance: ' + (err as Error).message);
    } finally {
      setIsSubmittingBd(false);
    }
  };

  const handleSubmitBdRemittance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingBd) return;
    if (bdtVal <= 0) {
      alert('Please enter a valid BDT amount');
      return;
    }
    const paidVal = bdPaymentStatus === 'Paid'
      ? effectiveBdCharge
      : bdPaymentStatus === 'Due'
      ? 0
      : Math.max(0, parseFloat(bdPaidAmount) || 0);
    if (bdPaymentStatus !== 'Due' && isBenefitPayPaymentMethod(bdPaymentMethod) && paidVal > 0.0001) {
      setBenefitPayConfirm({
        amount: paidVal,
        initialBankId: bdBankAccountId || resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        target: 'bd',
      });
      return;
    }
    await executeBdRemittance();
  };

  // Return / Refund Transaction
  const handleConfirmRefund = async () => {
    if (!refundConfirmRecord) return;
    try {
      const rec = refundConfirmRecord;
      let restoredPools: BalanceTransferPools = { ...pools };

      // Restore balance back to pool
      if (rec.type === 'local_recharge') {
        restoredPools.localRechargeBalance = +(pools.localRechargeBalance + rec.costBhd).toFixed(3);
      } else {
        restoredPools.bdRemittanceBalance = +(pools.bdRemittanceBalance + rec.costBhd).toFixed(3);
      }

      // Mark status as Returned and clear remaining due
      const updatedRecord: BalanceTransferRecord = {
        ...rec,
        status: 'Returned',
        dueAmount: 0,
        returnedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await onSaveRecord(updatedRecord, restoredPools);
      setRefundConfirmRecord(null);
      alert('Transaction has been successfully refunded and balance restored to the pool.');
    } catch (err) {
      alert('Refund failed: ' + (err as Error).message);
    }
  };

  // Collect / Pay Dues
  const handleOpenCollectDue = (record: BalanceTransferRecord) => {
    const dueRemaining = calculateBalanceTransferDue(record);
    setCollectDueRecord(record);
    setCollectDueAmount(dueRemaining > 0 ? dueRemaining.toString() : record.amountBhd.toString());
    setCollectDueMethod('Cash');
    setCollectDueBankId('');
  };

  const executeCollectDue = async (confirmedBankId?: string) => {
    if (!collectDueRecord) return;
    const paying = parseFloat(collectDueAmount);
    if (isNaN(paying) || paying <= 0) {
      alert('Please enter a valid payment amount');
      return;
    }
    const nowIso = new Date().toISOString();
    const totalCharge = collectDueRecord.customerChargeBhd || collectDueRecord.amountBhd || 0;
    const currentPaid =
      collectDueRecord.paidAmount ?? (collectDueRecord.paymentStatus === 'Paid' ? totalCharge : 0);
    const newPaid = +(currentPaid + paying).toFixed(3);
    const newDue = Math.max(0, +(totalCharge - newPaid).toFixed(3));
    const newStatus: 'Paid' | 'Partial' | 'Due' = newDue <= 0.0001 ? 'Paid' : 'Partial';
    const settlementMeta = buildRecordPaymentFields({
      paymentMethod: collectDueMethod,
      paidAmount: paying,
      bankAccounts,
      selectedBankId: confirmedBankId ?? collectDueBankId,
      dateIso: nowIso,
    });
    const payLog = {
      id: `PAY-BT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      date: nowIso,
      amount: +paying.toFixed(3),
      paymentMethod: collectDueMethod,
      ...settlementMeta,
      notes: 'Transfer Due Collection',
    };

    setIsCollectingDue(true);
    try {
      const updated: BalanceTransferRecord = {
        ...collectDueRecord,
        paymentStatus: newStatus,
        paidAmount: newPaid,
        dueAmount: newDue,
        paymentHistory: [...(collectDueRecord.paymentHistory || []), payLog],
        updatedAt: nowIso,
      };
      await onSaveRecord(updated);
      setCollectDueRecord(null);
      setCollectDueAmount('');
      alert(`Payment of ${formatCurrency(paying, settings.currency)} recorded! Remaining due: ${formatCurrency(newDue, settings.currency)}`);
    } catch (err) {
      alert('Failed to update due payment: ' + (err as Error).message);
    } finally {
      setIsCollectingDue(false);
    }
  };

  const handleConfirmCollectDue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectDueRecord) return;
    const paying = parseFloat(collectDueAmount);
    if (isNaN(paying) || paying <= 0) {
      alert('Please enter a valid payment amount');
      return;
    }
    if (isBenefitPayPaymentMethod(collectDueMethod) && paying > 0.0001) {
      setBenefitPayConfirm({
        amount: paying,
        initialBankId: collectDueBankId || resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        target: 'due',
      });
      return;
    }
    await executeCollectDue();
  };

  // Toggle Due to Paid (full payment shortcut)
  const handleMarkAsPaid = async (record: BalanceTransferRecord) => {
    try {
      const nowIso = new Date().toISOString();
      const totalCharge = record.customerChargeBhd || record.amountBhd || 0;
      const dueRemaining = calculateBalanceTransferDue(record);
      const payLog = dueRemaining > 0.0001 ? [{
        id: `PAY-BT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
        date: nowIso,
        amount: +dueRemaining.toFixed(3),
        paymentMethod: 'Cash' as PaymentMethod,
        notes: 'Marked Paid',
      }] : [];
      const updated: BalanceTransferRecord = {
        ...record,
        paymentStatus: 'Paid',
        paidAmount: totalCharge,
        dueAmount: 0,
        paymentHistory: [...(record.paymentHistory || []), ...payLog],
        updatedAt: nowIso,
      };
      await onSaveRecord(updated);
    } catch (err) {
      alert('Failed to update status: ' + (err as Error).message);
    }
  };

  // Delete Record Confirmation Handler
  const handleConfirmDelete = async () => {
    if (!deleteConfirmRecord) return;
    try {
      let restoredPools: BalanceTransferPools | undefined;
      if (restorePoolOnDelete && deleteConfirmRecord.status !== 'Returned') {
        restoredPools = {
          ...pools,
          localRechargeBalance: deleteConfirmRecord.type === 'local_recharge'
            ? +(pools.localRechargeBalance + deleteConfirmRecord.costBhd).toFixed(3)
            : pools.localRechargeBalance,
          bdRemittanceBalance: deleteConfirmRecord.type !== 'local_recharge'
            ? +(pools.bdRemittanceBalance + deleteConfirmRecord.costBhd).toFixed(3)
            : pools.bdRemittanceBalance,
          updatedAt: new Date().toISOString(),
        };
      }
      await onDeleteRecord(deleteConfirmRecord.id, restoredPools);
      setDeleteConfirmRecord(null);
      alert('Transaction record deleted successfully!');
    } catch (err) {
      alert('Failed to delete transaction: ' + (err as Error).message);
    }
  };

  // Save Edited Record
  const handleSaveEditedRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord) return;
    try {
      const orig = records.find((r) => r.id === editingRecord.id);
      let updatedPools: BalanceTransferPools | undefined;
      if (orig && orig.status !== 'Returned' && editingRecord.status !== 'Returned') {
        const costDiff = +(editingRecord.costBhd - orig.costBhd).toFixed(3);
        if (Math.abs(costDiff) > 0.0001) {
          updatedPools = {
            ...pools,
            localRechargeBalance: editingRecord.type === 'local_recharge'
              ? +(pools.localRechargeBalance - costDiff).toFixed(3)
              : pools.localRechargeBalance,
            bdRemittanceBalance: editingRecord.type !== 'local_recharge'
              ? +(pools.bdRemittanceBalance - costDiff).toFixed(3)
              : pools.bdRemittanceBalance,
            updatedAt: new Date().toISOString(),
          };
        }
      }

      // Re-calculate due amount if partial or paid
      const paid = editingRecord.paymentStatus === 'Paid'
        ? editingRecord.amountBhd
        : editingRecord.paymentStatus === 'Due'
        ? 0
        : editingRecord.paidAmount || 0;
      const due = Math.max(0, +(editingRecord.amountBhd - paid).toFixed(3));

      const updatedRecord: BalanceTransferRecord = {
        ...editingRecord,
        paidAmount: paid,
        dueAmount: due,
        updatedAt: new Date().toISOString(),
      };

      await onSaveRecord(updatedRecord, updatedPools);
      setEditingRecord(null);
      alert('Transaction updated successfully!');
    } catch (err) {
      alert('Failed to save changes: ' + (err as Error).message);
    }
  };

  // Filtered Records
  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      // Tab filter
      if (activeTab === 'recharge' && r.type !== 'local_recharge') return false;
      if (activeTab === 'remittance' && r.type === 'local_recharge') return false;
      if (activeTab === 'dues') {
        if (r.status === 'Returned') return false;
        const due = calculateBalanceTransferDue(r);
        if (due <= 0.0001) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = r.customerName?.toLowerCase().includes(q);
        const matchesPhone = r.customerPhone?.toLowerCase().includes(q);
        const matchesNotes = r.notes?.toLowerCase().includes(q);
        const matchesId = r.id.toLowerCase().includes(q);
        if (!matchesName && !matchesPhone && !matchesNotes && !matchesId) return false;
      }

      // Date filter
      const recLocalDate = extractLocalDateString(r.date);
      if (dateFilter === 'today') {
        const todayStr = formatLocalDateIso(new Date());
        if (recLocalDate !== todayStr) return false;
      } else if (dateFilter === 'month') {
        const monthStr = formatLocalDateIso(new Date()).slice(0, 7);
        if (!recLocalDate.startsWith(monthStr)) return false;
      }

      return true;
    });
  }, [records, activeTab, searchQuery, dateFilter]);

  // Aggregate Metrics
  const metrics = useMemo(() => {
    let todayLocalProfit = 0;
    let todayLocalVolume = 0;
    let todayBdProfit = 0;
    let todayBdVolumeBhd = 0;
    let totalDuesBhd = 0;
    let duesCount = 0;

    const todayStr = formatLocalDateIso(new Date());

    records.forEach((r) => {
      if (r.status === 'Returned') return;

      const due = calculateBalanceTransferDue(r);
      if (due > 0.0001) {
        totalDuesBhd += due;
        duesCount += 1;
      }

      if (extractLocalDateString(r.date) === todayStr) {
        const realizedProfit = calculateBalanceTransferProfit(r);
        if (r.type === 'local_recharge') {
          todayLocalProfit += realizedProfit;
          todayLocalVolume += r.amountBhd;
        } else {
          todayBdProfit += realizedProfit;
          todayBdVolumeBhd += r.amountBhd;
        }
      }
    });

    return {
      todayLocalProfit,
      todayLocalVolume,
      todayBdProfit,
      todayBdVolumeBhd,
      totalDuesBhd,
      duesCount,
      todayTotalProfit: todayLocalProfit + todayBdProfit,
    };
  }, [records]);

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const cur = settings.currency || 'BHD';
    const todayIso = formatLocalDateIso(new Date());

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sanitizePdfText(settings.shopName || 'Quick Line Phone Accessories').toUpperCase(), 14, 11);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Balance Transfer & Remittance Report (${activeTab.toUpperCase()} | ${dateFilter.toUpperCase()})`, 14, 18);
    doc.text(`Date: ${todayIso}`, pageWidth - 14, 18, { align: 'right' });

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    const totalVol = filteredRecords.reduce((s, r) => s + (r.status !== 'Returned' ? Number(r.amountBhd || 0) : 0), 0);
    const totalProfit = filteredRecords.reduce((s, r) => s + (r.status !== 'Returned' ? calculateBalanceTransferProfit(r) : 0), 0);
    const totalDue = filteredRecords.reduce((s, r) => s + (r.status !== 'Returned' ? calculateBalanceTransferDue(r) : 0), 0);
    doc.text(
      `Local Pool: ${pools.localRechargeBalance.toFixed(3)} ${cur}  |  BD Pool: ${pools.bdRemittanceBalance.toFixed(3)} ${cur}  |  Volume: ${totalVol.toFixed(3)} ${cur}` +
        (canViewProfitCost ? `  |  Profit: +${totalProfit.toFixed(3)} ${cur}` : '') +
        `  |  Due: ${totalDue.toFixed(3)} ${cur}`,
      14,
      33
    );

    autoTable(doc, {
      startY: 38,
      head: [[
        'ID',
        'Date',
        'Service',
        'BDT',
        `Charge (${cur})`,
        ...(canViewProfitCost ? [`Cost (${cur})`, `Profit (${cur})`] : []),
        `Paid (${cur})`,
        `Due (${cur})`,
        'Customer',
        'Status',
      ]],
      body: filteredRecords.map((r) => [
        sanitizePdfText(r.id),
        extractLocalDateString(r.date),
        r.type === 'local_recharge' ? 'Local Recharge' : r.type === 'bkash' ? 'bKash' : 'BD Recharge',
        r.amountBdt ? r.amountBdt.toLocaleString() : '-',
        Number(r.amountBhd || 0).toFixed(3),
        ...(canViewProfitCost
          ? [Number(r.costBhd || 0).toFixed(3), calculateBalanceTransferProfit(r).toFixed(3)]
          : []),
        Number(r.paidAmount || 0).toFixed(3),
        calculateBalanceTransferDue(r).toFixed(3),
        sanitizePdfText(`${r.customerName || 'Walk-in'}${r.customerPhone ? ` (${r.customerPhone})` : ''}`),
        r.status === 'Returned' ? 'Returned' : r.paymentStatus,
      ]),
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255] },
      margin: { left: 14, right: 14 },
    });

    doc.save(`Balance-Transfers-${activeTab}-${todayIso}.pdf`);
  };

  const handleExportExcel = () => {
    const cur = settings.currency || 'BHD';
    const todayIso = formatLocalDateIso(new Date());
    exportWorkbookToExcel(`Balance-Transfers-${activeTab}-${todayIso}`, [
      {
        name: 'Transfers Ledger',
        headers: [
          'Record ID',
          'Date',
          'Service Type',
          'Amount BDT',
          `Charge (${cur})`,
          ...(canViewProfitCost ? [`Cost (${cur})`, `Profit (${cur})`] : []),
          `Paid (${cur})`,
          `Due (${cur})`,
          'Payment Status',
          'Record Status',
          'Customer Name',
          'Customer Phone',
          'Receiver Number',
          'Notes',
        ],
        rows: filteredRecords.map((r) => [
          r.id,
          extractLocalDateString(r.date),
          r.type === 'local_recharge' ? 'Local Recharge' : r.type === 'bkash' ? 'bKash' : 'BD Recharge',
          r.amountBdt ?? '',
          +Number(r.amountBhd || 0).toFixed(3),
          ...(canViewProfitCost
            ? [+Number(r.costBhd || 0).toFixed(3), +calculateBalanceTransferProfit(r).toFixed(3)]
            : []),
          +Number(r.paidAmount || 0).toFixed(3),
          +calculateBalanceTransferDue(r).toFixed(3),
          r.paymentStatus,
          r.status,
          r.customerName || 'Walk-in',
          r.customerPhone || '',
          r.receiverNumber || '',
          r.notes || '',
        ]),
      },
      {
        name: 'Pool Balances',
        headers: ['Pool', `Current Balance (${cur})`, 'Cost Rate / 1k BDT', 'Selling Rate / 1k BDT'],
        rows: [
          ['Local Recharge Pool', +Number(pools.localRechargeBalance || 0).toFixed(3), '-', '-'],
          ['BD & bKash Capital Pool', +Number(pools.bdRemittanceBalance || 0).toFixed(3), defaultCostRate, defaultSellingRate],
        ],
      },
    ]);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Top Pool Balances & Stats Header */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Local Recharge Pool Card */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Local Recharge Pool</span>
              <div className="text-2xl font-black text-slate-900 mt-1 font-mono">
                {formatCurrency(pools.localRechargeBalance, settings.currency)}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
              <Smartphone className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs gap-2 flex-wrap">
            {canViewProfitCost ? (
              <span className="text-emerald-600 font-bold">
                Today Profit: +{formatCurrency(metrics.todayLocalProfit, settings.currency)}
              </span>
            ) : (
              <span className="text-slate-400 font-medium">Local Recharge Pool</span>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPoolModalType('local');
                  setPoolActionMode('add');
                  setPoolAdjustAmount('');
                }}
                className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold flex items-center gap-1 transition-colors cursor-pointer text-xs"
                title="Top-Up / Add balance to Local Recharge Pool"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Top-Up</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPoolModalType('local');
                  setPoolActionMode('deduct');
                  setPoolAdjustAmount('');
                }}
                className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold flex items-center gap-1 transition-colors cursor-pointer text-xs"
                title="Deduct / Subtract balance (mistake correction)"
              >
                <Minus className="w-3.5 h-3.5" />
                <span>Deduct</span>
              </button>
            </div>
          </div>
        </div>

        {/* BD Remittance / bKash Pool Card */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">BD & bKash Capital Pool</span>
              <div className="text-2xl font-black text-slate-900 mt-1 font-mono">
                {formatCurrency(pools.bdRemittanceBalance, settings.currency)}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <Send className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs gap-2 flex-wrap">
            {canViewProfitCost ? (
              <span className="text-emerald-600 font-bold">
                Today Profit: +{formatCurrency(metrics.todayBdProfit, settings.currency)}
              </span>
            ) : (
              <span className="text-slate-400 font-medium">Remittance Pool</span>
            )}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPoolModalType('bd');
                  setPoolActionMode('add');
                  setPoolAdjustAmount('');
                }}
                className="px-2 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-700 font-bold flex items-center gap-1 transition-colors cursor-pointer text-xs"
                title="Top-Up / Add balance to BD & bKash Capital Pool"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Top-Up</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPoolModalType('bd');
                  setPoolActionMode('deduct');
                  setPoolAdjustAmount('');
                }}
                className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold flex items-center gap-1 transition-colors cursor-pointer text-xs"
                title="Deduct / Subtract balance (mistake correction)"
              >
                <Minus className="w-3.5 h-3.5" />
                <span>Deduct</span>
              </button>
            </div>
          </div>
        </div>

        {/* Dynamic Dual Exchange Rate Card */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div className="flex-1 pr-2">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">BD Remittance Rates</span>
              {isEditingRate ? (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[10px] font-bold text-rose-700 mb-0.5">Cost Rate (1k BDT)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={tempCostRate}
                        onChange={(e) => setTempCostRate(e.target.value)}
                        className="w-full px-2 py-1 text-xs font-mono font-bold border border-rose-300 rounded bg-rose-50/50 focus:outline-none focus:ring-1 focus:ring-rose-500"
                        placeholder="3.050"
                        autoFocus
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-700 mb-0.5">Sell Rate (1k BDT)</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={tempSellingRate}
                        onChange={(e) => setTempSellingRate(e.target.value)}
                        className="w-full px-2 py-1 text-xs font-mono font-bold border border-emerald-300 rounded bg-emerald-50/50 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        placeholder="3.200"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      onClick={handleSaveRate}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                      title="Save Both Rates"
                    >
                      <Check className="w-3 h-3" />
                      <span>Save</span>
                    </button>
                    <button
                      onClick={() => {
                        setTempCostRate(defaultCostRate.toString());
                        setTempSellingRate(defaultSellingRate.toString());
                        setIsEditingRate(false);
                      }}
                      className="px-2 py-1 rounded-lg bg-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-300 cursor-pointer"
                      title="Cancel"
                    >
                      <X className="w-3 h-3" />
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-500 text-[11px] font-sans">Cost Rate:</span>
                    <span className="font-bold text-slate-800 bg-rose-50 border border-rose-100 px-1.5 py-0.5 rounded text-[11px]">
                      {defaultCostRate.toFixed(3)} {settings.currency}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-500 text-[11px] font-sans">Selling Rate:</span>
                    <span className="font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded text-[11px]">
                      {defaultSellingRate.toFixed(3)} {settings.currency}
                    </span>
                  </div>
                </div>
              )}
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500 font-mono text-[11px]">
              Margin: <strong className="text-emerald-600 font-bold">+{(defaultSellingRate - defaultCostRate).toFixed(3)}</strong> / 1k BDT
            </span>
            {!isEditingRate && (
              <button
                onClick={() => {
                  setTempCostRate(defaultCostRate.toString());
                  setTempSellingRate(defaultSellingRate.toString());
                  setIsEditingRate(true);
                }}
                className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium flex items-center gap-1 cursor-pointer"
              >
                <Edit2 className="w-3 h-3" />
                <span>Adjust</span>
              </button>
            )}
          </div>
        </div>

        {/* Due / Bakir Khata Card */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">Due / Bakir Khata</span>
              <div className="text-2xl font-black text-amber-600 mt-1 font-mono">
                {formatCurrency(metrics.totalDuesBhd, settings.currency)}
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">{metrics.duesCount} Unpaid Customers</span>
            <button
              onClick={() => setActiveTab('dues')}
              className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold transition-colors cursor-pointer"
            >
              View Ledger
            </button>
          </div>
        </div>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab('recharge')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'recharge'
                ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Smartphone className="w-4 h-4" />
            <span>Local Mobile Recharge</span>
          </button>

          <button
            onClick={() => setActiveTab('remittance')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'remittance'
                ? 'bg-purple-600 text-white shadow-md shadow-purple-500/25'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Send className="w-4 h-4" />
            <span>bKash & BD Remittance</span>
          </button>

          <button
            onClick={() => setActiveTab('dues')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'dues'
                ? 'bg-amber-600 text-white shadow-md shadow-amber-500/25'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Due List ({metrics.duesCount})</span>
          </button>

          <button
            onClick={() => setActiveTab('history')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'history'
                ? 'bg-slate-800 text-white shadow-md shadow-slate-700/25'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <RefreshCw className="w-4 h-4" />
            <span>All History</span>
          </button>
        </div>

        {/* Date Filter & Export Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200 text-xs">
            <button
              onClick={() => setDateFilter('today')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                dateFilter === 'today' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Today
            </button>
            <button
              onClick={() => setDateFilter('month')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                dateFilter === 'month' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              This Month
            </button>
            <button
              onClick={() => setDateFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                dateFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              All
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Main Content Areas */}
      {activeTab === 'recharge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column (5 cols): Local Recharge Action Form */}
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handleSubmitLocalRecharge}
              className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                    <Smartphone className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">Send Local Mobile Recharge</h3>
                    <p className="text-[11px] text-slate-500">2.5% fixed profit automatically calculated</p>
                  </div>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                  +2.5% Profit
                </span>
              </div>

              {/* Amount Input */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Recharge Amount ({settings.currency})
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={localAmount}
                    onChange={(e) => setLocalAmount(e.target.value)}
                    placeholder="Enter any amount (e.g. 0.5, 1.0, 3.5, 8.5, 10.0)..."
                    className="w-full pl-4 pr-16 py-3 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono text-base font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    autoFocus
                  />
                  <span className="absolute right-3.5 top-3.5 text-xs font-mono font-bold text-slate-400">
                    {settings.currency}
                  </span>
                </div>
              </div>

              {/* Quick Presets */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1.5">Quick Presets:</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {localPresets.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setLocalAmount(amt.toString())}
                      className={`py-1.5 px-2 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                        localAmount === amt.toString()
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {amt.toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Calculation Preview */}
              {localVal > 0 && (
                <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-100 text-xs space-y-2">
                  <div className="flex justify-between text-slate-600">
                    <span>Recharge Face Value:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatCurrency(localVal, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-bold">
                    <span>Net Profit (2.5%):</span>
                    <span className="font-mono">+{formatCurrency(localProfit, settings.currency)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Deducted from Pool (Cost):</span>
                    <span className="font-mono text-slate-900 font-bold">
                      {formatCurrency(localCost, settings.currency)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-blue-200/60 flex justify-between text-[11px] text-slate-500">
                    <span>Remaining Local Pool Balance:</span>
                    <span className="font-mono font-bold text-slate-700">
                      {formatCurrency(pools.localRechargeBalance - localCost, settings.currency)}
                    </span>
                  </div>
                </div>
              )}

              {/* Customer Details & Payment Status */}
              <div className="pt-2 border-t border-slate-100 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">
                      Customer Name {(localPaymentStatus === 'Due' || localPaymentStatus === 'Partial') && <span className="text-rose-500">*</span>}
                    </label>
                    <input
                      type="text"
                      value={localCustomerName}
                      onChange={(e) => setLocalCustomerName(e.target.value)}
                      placeholder="e.g. Ali, Ahmed"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Customer Phone</label>
                    <input
                      type="text"
                      value={localCustomerPhone}
                      onChange={(e) => setLocalCustomerPhone(e.target.value)}
                      placeholder="e.g. 33123456"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Payment Status: Paid vs Partial vs Due */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Status</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setLocalPaymentStatus('Paid')}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        localPaymentStatus === 'Paid'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Full Cash</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalPaymentStatus('Partial')}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        localPaymentStatus === 'Partial'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Partial Paid</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLocalPaymentStatus('Due')}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        localPaymentStatus === 'Due'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Full Due</span>
                    </button>
                  </div>
                </div>

                {/* Partial Payment Amount Input */}
                {localPaymentStatus === 'Partial' && (
                  <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200 space-y-2">
                    <div className="flex justify-between items-center">
                      <label className="font-bold text-blue-900 text-xs">Customer Pays Now ({settings.currency})</label>
                      <span className="text-[11px] text-blue-700">Total: {formatCurrency(localVal, settings.currency)}</span>
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max={localVal}
                      value={localPaidAmount}
                      onChange={(e) => setLocalPaidAmount(e.target.value)}
                      placeholder="e.g. 1.000"
                      className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex justify-between text-[11px] text-slate-600 font-mono pt-1">
                      <span>Remaining Due / Baki:</span>
                      <strong className="text-amber-800 font-bold">
                        {formatCurrency(Math.max(0, +(localVal - (parseFloat(localPaidAmount) || 0)).toFixed(3)), settings.currency)}
                      </strong>
                    </div>
                  </div>
                )}

                {localPaymentStatus !== 'Due' && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Payment Method</label>
                      <select
                        value={localPaymentMethod}
                        onChange={(e) => setLocalPaymentMethod(e.target.value as PaymentMethod)}
                        className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                      >
                        <option value="Cash">Cash</option>
                        <option value="BenefitPay">BenefitPay</option>
                        <option value="Card">Card</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Online">Online</option>
                      </select>
                    </div>
                    {isBankLinkedPaymentMethod(localPaymentMethod) && (
                      <BankRoutingSelector
                        paymentMethod={localPaymentMethod}
                        bankAccounts={bankAccounts}
                        selectedBankId={localBankAccountId}
                        onSelectBankId={setLocalBankAccountId}
                        compact
                      />
                    )}
                  </div>
                )}

                {/* Optional Notes */}
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Optional Note / Number
                  </label>
                  <input
                    type="text"
                    value={localNotes}
                    onChange={(e) => setLocalNotes(e.target.value)}
                    placeholder="e.g. Batelco / Zain mobile number or note"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmittingLocal || localVal <= 0}
                className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md shadow-blue-600/30 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isSubmittingLocal ? (
                  <span>Processing...</span>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>Process Local Recharge ({formatCurrency(localVal || 0, settings.currency)})</span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right Column (7 cols): Recent Local Recharges */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Recent Local Recharges</h4>
              <span className="text-xs text-slate-500">{filteredRecords.length} records</span>
            </div>

            <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
              {filteredRecords.length === 0 ? (
                <div className="bg-white rounded-2xl p-8 text-center text-slate-400 text-xs border border-slate-200">
                  No local recharge records found for selected period.
                </div>
              ) : (
                filteredRecords.map((r) => (
                  <div
                    key={r.id}
                    className={`p-3.5 rounded-xl border bg-white shadow-2xs flex items-center justify-between gap-3 text-xs ${
                      r.status === 'Returned' ? 'opacity-60 bg-slate-50 border-dashed border-slate-300' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                        <Smartphone className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>Recharge: {formatCurrency(r.amountBhd, settings.currency)}</span>
                          {r.paymentStatus === 'Partial' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                              Partial (Due: {formatCurrency(calculateBalanceTransferDue(r), settings.currency)})
                            </span>
                          )}
                          {r.paymentStatus === 'Due' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                              DUE
                            </span>
                          )}
                          {r.status === 'Returned' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                              Returned / Refunded
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          <span>{new Date(r.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          {canViewProfitCost && (
                            <>
                              <span>•</span>
                              <span>Cost: {formatCurrency(r.costBhd, settings.currency)}</span>
                            </>
                          )}
                          {r.customerName && (
                            <>
                              <span>•</span>
                              <span className="font-semibold text-slate-700">{r.customerName}</span>
                            </>
                          )}
                          {r.customerPhone && <span>({r.customerPhone})</span>}
                          {r.notes && (
                            <>
                              <span>•</span>
                              <span className="truncate max-w-[140px] text-slate-600">{r.notes}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {canViewProfitCost && (
                        <div className="text-right mr-1">
                          <div className="font-mono font-bold text-emerald-600">
                            +{formatCurrency(calculateBalanceTransferProfit(r), settings.currency)}
                          </div>
                          <span className="text-[10px] text-slate-400">Profit</span>
                        </div>
                      )}

                      {/* Action buttons: Edit, Delete, Refund */}
                      <button
                        type="button"
                        onClick={() => setEditingRecord(r)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                        title="Edit transaction"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteConfirmRecord(r);
                            setRestorePoolOnDelete(r.status !== 'Returned');
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete transaction"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {r.status !== 'Returned' && (
                        <button
                          type="button"
                          onClick={() => setRefundConfirmRecord(r)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Refund recharge & restore pool balance"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'remittance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column (5 cols): bKash & BD Remittance Action Form */}
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handleSubmitBdRemittance}
              className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                    <Send className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">bKash & BD Mobile Recharge</h3>
                    <p className="text-[11px] text-slate-500">Dual Rate Remittance & Due Tracking</p>
                  </div>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[10px] text-slate-500">
                    Cost: <strong className="text-slate-800">{activeCostRate.toFixed(3)}</strong> | Sell: <strong className="text-emerald-700">{activeSellingRate.toFixed(3)}</strong>
                  </div>
                  <div className="text-[10px] text-emerald-600 font-bold">
                    Margin: +{marginPer1000.toFixed(3)} {settings.currency}/1k
                  </div>
                </div>
              </div>

              {/* Service Type Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Select Service</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBdType('bkash')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      bdType === 'bkash'
                        ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>bKash Transfer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBdType('bd_recharge')}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      bdType === 'bd_recharge'
                        ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>BD Mobile Recharge</span>
                  </button>
                </div>
              </div>

              {/* Dual Rate Input (Cost Rate vs. Selling Rate) */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <DollarSign className="w-3.5 h-3.5 text-purple-600" />
                    <span>Dual Exchange Rates (per 1,000 BDT)</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleSaveFormRatesAsDefault}
                    disabled={isSavingFormDefaults}
                    className="text-[11px] font-bold text-purple-700 hover:text-purple-800 bg-purple-50 hover:bg-purple-100 px-2.5 py-1 rounded-lg border border-purple-200 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1"
                    title="Save current rates as system default for future transactions"
                  >
                    <Check className="w-3 h-3" />
                    <span>{isSavingFormDefaults ? 'Saving...' : 'Set as Default'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {/* Cost Rate (Original Rate) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-slate-700">Cost Rate (Original)</label>
                      <span className="text-[9px] font-bold text-rose-700 bg-rose-50 border border-rose-100 px-1 py-0.2 rounded">
                        Pool Cost
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={bdCostRateInput}
                        onChange={(e) => {
                          setBdCostRateInput(e.target.value);
                          setBdCustomerCharge('');
                        }}
                        placeholder="e.g. 3.050"
                        className="w-full px-2.5 py-1.5 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                      <span className="absolute right-2 top-1.5 text-[10px] font-mono text-slate-400">
                        {settings.currency}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">Rate you get balance</p>
                  </div>

                  {/* Selling Rate (Customer Rate) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-slate-700">Selling Rate (Customer)</label>
                      <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 px-1 py-0.2 rounded">
                        Customer Bill
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={bdSellingRateInput}
                        onChange={(e) => {
                          setBdSellingRateInput(e.target.value);
                          setBdCustomerCharge('');
                        }}
                        placeholder="e.g. 3.200"
                        className="w-full px-2.5 py-1.5 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-purple-500"
                      />
                      <span className="absolute right-2 top-1.5 text-[10px] font-mono text-slate-400">
                        {settings.currency}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">Rate charged to customer</p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-200/70">
                  <span className="text-slate-500">Margin per 1,000 BDT:</span>
                  <span className={`font-mono font-bold ${marginPer1000 >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    +{marginPer1000.toFixed(3)} {settings.currency} ({marginPercent}%)
                  </span>
                </div>
              </div>

              {/* Amount in BDT */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Amount in BDT (Bangladeshi Taka)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={bdAmountBdt}
                    onChange={(e) => {
                      setBdAmountBdt(e.target.value);
                      // Clear manual charge override so it recomputes default
                      setBdCustomerCharge('');
                    }}
                    placeholder="Enter any BDT amount (e.g. 500, 1000, 2500, 5000)..."
                    className="w-full pl-4 pr-16 py-3 bg-slate-50 border border-slate-300 rounded-xl text-slate-900 font-mono text-base font-bold focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                    autoFocus
                  />
                  <span className="absolute right-3.5 top-3.5 text-xs font-mono font-bold text-slate-400">
                    BDT
                  </span>
                </div>
              </div>

              {/* Quick Presets */}
              <div>
                <div className="grid grid-cols-4 gap-1.5">
                  {bdPresets.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setBdAmountBdt(amt.toString());
                        setBdCustomerCharge('');
                      }}
                      className={`py-1.5 px-2 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
                        bdAmountBdt === amt.toString()
                          ? 'bg-purple-600 text-white border-purple-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {amt.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              {/* Automated Balance Deduction & Profit Calculation Box */}
              {bdtVal > 0 && (
                <div className="p-3.5 rounded-xl bg-purple-50/80 border border-purple-200 text-xs space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-purple-200/60 pb-2">
                    <span className="font-bold text-purple-950 flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5 text-purple-600" />
                      <span>Automated Profit & Cost Breakdown</span>
                    </span>
                    <span className="font-mono font-bold text-purple-900 bg-purple-100/80 px-2 py-0.5 rounded-md">
                      {bdtVal.toLocaleString()} BDT
                    </span>
                  </div>

                  {/* Balance Pool Deduction (Cost Total) */}
                  <div className="bg-white/90 p-2.5 rounded-lg border border-purple-100 space-y-1">
                    <div className="flex justify-between items-center text-slate-700">
                      <span className="flex items-center gap-1 font-medium">
                        <span>Balance Pool Deduction (Cost):</span>
                        <span className="text-[10px] text-slate-500">(@ {activeCostRate.toFixed(3)})</span>
                      </span>
                      <span className="font-mono font-bold text-rose-700 text-xs">
                        {formatCurrency(calculatedBdCostBhd, settings.currency)}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 flex justify-between">
                      <span>Formula: ({bdtVal.toLocaleString()} ÷ 1000) × {activeCostRate.toFixed(3)}</span>
                      <span className="text-purple-700 font-bold">Deducted from Pool</span>
                    </div>
                  </div>

                  {/* Customer Billing (Selling Total) */}
                  <div className="bg-white/90 p-2.5 rounded-lg border border-purple-100 space-y-1.5">
                    <div className="flex justify-between items-center text-slate-700">
                      <span className="flex items-center gap-1 font-medium">
                        <span>Customer Billing (Selling):</span>
                        <span className="text-[10px] text-slate-500">(@ {activeSellingRate.toFixed(3)})</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 text-xs">
                        {formatCurrency(calculatedBdSellingBhd, settings.currency)}
                      </span>
                    </div>

                    <div className="pt-1.5 border-t border-purple-100 flex items-center justify-between">
                      <div>
                        <span className="font-bold text-slate-800 text-xs">Customer Charge:</span>
                        <div className="text-[10px] text-slate-400">Can customize if needed</div>
                      </div>
                      <div className="relative w-28">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={bdCustomerCharge !== '' ? bdCustomerCharge : calculatedBdSellingBhd}
                          onChange={(e) => setBdCustomerCharge(e.target.value)}
                          className="w-full text-right pr-9 pl-2 py-1 bg-white border border-purple-300 rounded-lg text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-purple-500"
                        />
                        <span className="absolute right-2 top-1 text-[10px] font-mono text-slate-400">
                          {settings.currency}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Profit Generation Box */}
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-between text-emerald-800">
                    <div>
                      <div className="font-extrabold text-xs flex items-center gap-1">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Profit Generated:</span>
                      </div>
                      <div className="text-[10px] text-emerald-600 mt-0.5">
                        Added directly to Total Profit report
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm font-black text-emerald-700">
                        +{formatCurrency(calculatedBdProfit, settings.currency)}
                      </div>
                      <div className="text-[10px] text-emerald-600 font-mono">
                        {formatCurrency(effectiveBdCharge, settings.currency)} - {formatCurrency(calculatedBdCostBhd, settings.currency)}
                      </div>
                    </div>
                  </div>

                  {/* Remaining Pool Balance Preview */}
                  <div className="text-[11px] text-slate-600 bg-purple-100/50 p-2 rounded-lg flex items-center justify-between font-mono">
                    <span className="font-sans text-[11px]">BD Pool After Deduction:</span>
                    <span>
                      {formatCurrency(pools.bdRemittanceBalance, settings.currency)} →{' '}
                      <strong className={pools.bdRemittanceBalance - calculatedBdCostBhd < 0 ? 'text-rose-600 font-bold' : 'text-purple-900 font-bold'}>
                        {formatCurrency(Math.max(0, +(pools.bdRemittanceBalance - calculatedBdCostBhd).toFixed(3)), settings.currency)}
                      </strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Customer Details & Due Option */}
              <div className="pt-2 border-t border-slate-100 space-y-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Customer Name {(bdPaymentStatus === 'Due' || bdPaymentStatus === 'Partial') && <span className="text-rose-500">* (Required for Due)</span>}
                  </label>
                  <input
                    type="text"
                    value={bdCustomerName}
                    onChange={(e) => setBdCustomerName(e.target.value)}
                    placeholder="Customer Name (e.g. Rahim, Faruk)"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">Customer Phone</label>
                    <input
                      type="text"
                      value={bdCustomerPhone}
                      onChange={(e) => setBdCustomerPhone(e.target.value)}
                      placeholder="Local Phone (e.g. 33123456)"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-slate-600 mb-1">BD Receiver Number</label>
                    <input
                      type="text"
                      value={bdReceiverNumber}
                      onChange={(e) => setBdReceiverNumber(e.target.value)}
                      placeholder="e.g. 01712345678"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                  </div>
                </div>

                {/* Payment Status: Paid vs Partial vs Due */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Status</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBdPaymentStatus('Paid')}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        bdPaymentStatus === 'Paid'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      <span>Cash / Paid</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBdPaymentStatus('Partial')}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        bdPaymentStatus === 'Partial'
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <DollarSign className="w-3.5 h-3.5" />
                      <span>Partial Paid</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBdPaymentStatus('Due')}
                      className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        bdPaymentStatus === 'Due'
                          ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>Due (Baki)</span>
                    </button>
                  </div>
                </div>

                {/* Partial Payment Amount Input */}
                {bdPaymentStatus === 'Partial' && (
                  <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200 space-y-2">
                    <div className="flex justify-between items-center">
                      <label className="font-bold text-blue-900 text-xs">Customer Pays Now ({settings.currency})</label>
                      <span className="text-[11px] text-blue-700">Total: {formatCurrency(effectiveBdCharge, settings.currency)}</span>
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max={effectiveBdCharge}
                      value={bdPaidAmount}
                      onChange={(e) => setBdPaidAmount(e.target.value)}
                      placeholder="e.g. 1.500"
                      className="w-full px-3 py-2 bg-white border border-blue-300 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex justify-between text-[11px] text-slate-600 font-mono pt-1">
                      <span>Remaining Due / Baki:</span>
                      <strong className="text-amber-800 font-bold">
                        {formatCurrency(Math.max(0, +(effectiveBdCharge - (parseFloat(bdPaidAmount) || 0)).toFixed(3)), settings.currency)}
                      </strong>
                    </div>
                  </div>
                )}

                {bdPaymentStatus !== 'Due' && (
                  <div className="space-y-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Payment Method</label>
                      <select
                        value={bdPaymentMethod}
                        onChange={(e) => setBdPaymentMethod(e.target.value as PaymentMethod)}
                        className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-purple-500 cursor-pointer"
                      >
                        <option value="Cash">Cash</option>
                        <option value="BenefitPay">BenefitPay</option>
                        <option value="Card">Card</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Online">Online</option>
                      </select>
                    </div>
                    {isBankLinkedPaymentMethod(bdPaymentMethod) && (
                      <BankRoutingSelector
                        paymentMethod={bdPaymentMethod}
                        bankAccounts={bankAccounts}
                        selectedBankId={bdBankAccountId}
                        onSelectBankId={setBdBankAccountId}
                        compact
                      />
                    )}
                  </div>
                )}

                {/* Optional Note */}
                <div>
                  <label className="block font-medium text-slate-600 mb-1">Note / Reference</label>
                  <input
                    type="text"
                    value={bdNotes}
                    onChange={(e) => setBdNotes(e.target.value)}
                    placeholder="Optional transaction reference or note..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmittingBd || bdtVal <= 0}
                className="w-full py-3 px-4 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-600/30 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {isSubmittingBd ? (
                  <span>Processing Remittance...</span>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>
                      Record {bdType === 'bkash' ? 'bKash' : 'BD Recharge'} ({bdtVal.toLocaleString()} BDT)
                    </span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right Column (7 cols): Recent Remittances */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Recent bKash & BD Remittance Records</h4>
              <span className="text-xs text-slate-500">{filteredRecords.length} records</span>
            </div>

            <div className="space-y-2 max-h-[580px] overflow-y-auto pr-1">
              {filteredRecords.length === 0 ? (
                <div className="bg-white rounded-2xl p-8 text-center text-slate-400 text-xs border border-slate-200">
                  No remittance records found for selected period.
                </div>
              ) : (
                filteredRecords.map((r) => (
                  <div
                    key={r.id}
                    className={`p-3.5 rounded-xl border bg-white shadow-2xs flex items-center justify-between gap-3 text-xs ${
                      r.status === 'Returned'
                        ? 'opacity-60 bg-slate-50 border-dashed border-slate-300'
                        : r.paymentStatus === 'Due'
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                        <Send className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 flex items-center gap-2">
                          <span>
                            {r.type === 'bkash' ? 'bKash' : 'BD Recharge'}:{' '}
                            {r.amountBdt ? `${r.amountBdt.toLocaleString()} BDT` : ''} (
                            {formatCurrency(r.amountBhd, settings.currency)})
                          </span>
                          {r.paymentStatus === 'Partial' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                              Partial (Due: {formatCurrency(calculateBalanceTransferDue(r), settings.currency)})
                            </span>
                          )}
                          {r.paymentStatus === 'Due' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                              DUE / BAKI
                            </span>
                          )}
                          {r.status === 'Returned' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                              Returned / Refunded
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          <span>{new Date(r.date).toLocaleDateString()}</span>
                          {canViewProfitCost && (
                            <>
                              <span>•</span>
                              <span className="text-slate-600 font-mono">
                                Cost: {formatCurrency(r.costBhd, settings.currency)}
                              </span>
                            </>
                          )}
                          {r.costRatePer1000Bdt && (
                            <>
                              <span>•</span>
                              <span className="font-mono text-[10px] text-purple-700 bg-purple-50 px-1 py-0.2 rounded border border-purple-100">
                                Rates: {canViewProfitCost ? `${r.costRatePer1000Bdt.toFixed(2)} / ` : ''}{(r.sellingRatePer1000Bdt || r.ratePer1000Bdt)?.toFixed(2)}
                              </span>
                            </>
                          )}
                          {r.customerName && (
                            <>
                              <span>•</span>
                              <span className="font-semibold text-slate-700">{r.customerName}</span>
                            </>
                          )}
                          {r.customerPhone && <span>({r.customerPhone})</span>}
                          {r.notes && (
                            <>
                              <span>•</span>
                              <span className="truncate max-w-[130px] text-slate-500">{r.notes}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {canViewProfitCost && (
                        <div className="text-right mr-1">
                          <div className="font-mono font-bold text-emerald-600">
                            +{formatCurrency(calculateBalanceTransferProfit(r), settings.currency)}
                          </div>
                          <span className="text-[10px] text-slate-400">Profit</span>
                        </div>
                      )}

                      {/* Collect Due button if Partial or Due */}
                      {(r.paymentStatus === 'Due' || r.paymentStatus === 'Partial') && r.status !== 'Returned' && (
                        <button
                          type="button"
                          onClick={() => handleOpenCollectDue(r)}
                          className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer shadow-2xs"
                          title="Collect due payment"
                        >
                          <DollarSign className="w-3 h-3" />
                          <span>Collect</span>
                        </button>
                      )}

                      {/* Edit button */}
                      <button
                        type="button"
                        onClick={() => setEditingRecord(r)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 transition-colors cursor-pointer"
                        title="Edit remittance record"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {/* Delete button */}
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteConfirmRecord(r);
                            setRestorePoolOnDelete(r.status !== 'Returned');
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Delete remittance record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Refund button */}
                      {r.status !== 'Returned' && (
                        <button
                          type="button"
                          onClick={() => setRefundConfirmRecord(r)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Refund transaction & restore pool"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Due / Bakir Khata View */}
      {activeTab === 'dues' && (
        <div className="space-y-4">
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center font-bold">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-amber-950 text-sm">Customer Dues Ledger (Bakir Khata)</h3>
                <p className="text-xs text-amber-800">
                  Track unpaid remittance and recharge balances. Click 'Mark as Paid' when the customer settles the bill.
                </p>
              </div>
            </div>
            <div className="text-right">
              <span className="text-xs text-amber-700">Total Unpaid Dues</span>
              <div className="text-xl font-black text-amber-800 font-mono">
                {formatCurrency(metrics.totalDuesBhd, settings.currency)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div className="relative w-64">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search customer name or phone..."
                  className="w-full text-xs pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-amber-500"
                />
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              </div>
              <span className="text-xs text-slate-500">{filteredRecords.length} Customers with dues</span>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredRecords.length === 0 ? (
                <div className="p-8 text-center text-slate-400 text-xs">
                  All customer dues are cleared! No pending dues found.
                </div>
              ) : (
                filteredRecords.map((r) => (
                  <div key={r.id} className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50/50">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center font-bold text-xs">
                        <User className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-bold text-slate-900 text-sm flex items-center gap-2">
                          <span>{r.customerName || 'Customer'}</span>
                          {r.customerPhone && (
                            <span className="text-xs font-normal text-slate-500 font-mono">
                              ({r.customerPhone})
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                          <span>{new Date(r.date).toLocaleDateString()}</span>
                          <span>•</span>
                          <span>
                            {r.type === 'bkash' ? 'bKash' : 'BD Recharge'}:{' '}
                            {r.amountBdt ? `${r.amountBdt.toLocaleString()} BDT` : ''}
                          </span>
                          {r.notes && (
                            <>
                              <span>•</span>
                              <span className="text-slate-600">{r.notes}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <span className="text-[10px] text-amber-700 uppercase font-bold tracking-wider">Remaining Due</span>
                        <div className="font-mono font-black text-amber-800 text-base">
                          {formatCurrency(calculateBalanceTransferDue(r), settings.currency)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          Bill: {formatCurrency(r.amountBhd, settings.currency)} • Paid: {formatCurrency(r.paidAmount || 0, settings.currency)}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenCollectDue(r)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1"
                          title="Collect partial or full due payment"
                        >
                          <DollarSign className="w-3.5 h-3.5" />
                          <span>Collect</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMarkAsPaid(r)}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1"
                          title="Mark completely paid"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Full Paid</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRecord(r)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-purple-600 hover:bg-purple-50 transition-colors cursor-pointer"
                          title="Edit transaction"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteConfirmRecord(r);
                              setRestorePoolOnDelete(r.status !== 'Returned');
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete transaction"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* History Sub-Tab */}
      {activeTab === 'history' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="relative w-72">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by customer, note, or ID..."
                className="w-full text-xs pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2.5" />
            </div>

            <div className="text-xs text-slate-500 flex items-center gap-4">
              <span>Showing {filteredRecords.length} records</span>
              {canViewProfitCost && (
                <span className="font-bold text-emerald-600 font-mono">
                  Total Profit: +{formatCurrency(
                    filteredRecords.reduce((acc, r) => (r.status !== 'Returned' ? acc + r.profit : acc), 0),
                    settings.currency
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] tracking-wider border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Date & ID</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Amount (BDT / BHD)</th>
                  {canViewProfitCost && <th className="py-2.5 px-3">Cost</th>}
                  {canViewProfitCost && <th className="py-2.5 px-3">Profit</th>}
                  <th className="py-2.5 px-3">Customer / Details</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.length === 0 ? (
                  <tr>
                    <td colSpan={canViewProfitCost ? 8 : 6} className="py-8 text-center text-slate-400">
                      No records found
                    </td>
                  </tr>
                ) : (
                  filteredRecords.map((r) => (
                    <tr key={r.id} className={r.status === 'Returned' ? 'opacity-50 bg-slate-50/50' : 'hover:bg-slate-50/50'}>
                      <td className="py-3 px-3 font-mono">
                        <div className="font-bold text-slate-900">{new Date(r.date).toLocaleDateString()}</div>
                        <div className="text-[10px] text-slate-400">{new Date(r.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.type === 'local_recharge'
                              ? 'bg-blue-50 text-blue-700'
                              : r.type === 'bkash'
                              ? 'bg-purple-50 text-purple-700'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {r.type === 'local_recharge'
                            ? 'Local Recharge'
                            : r.type === 'bkash'
                            ? 'bKash'
                            : 'BD Recharge'}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        <div className="font-bold text-slate-900">{formatCurrency(r.amountBhd, settings.currency)}</div>
                        {r.amountBdt && <div className="text-[10px] text-slate-500">{r.amountBdt.toLocaleString()} BDT</div>}
                      </td>
                      {canViewProfitCost && (
                        <td className="py-3 px-3 font-mono text-slate-600">
                          {formatCurrency(r.costBhd, settings.currency)}
                        </td>
                      )}
                      {canViewProfitCost && (
                        <td className="py-3 px-3 font-mono font-bold text-emerald-600">
                          +{formatCurrency(r.profit, settings.currency)}
                        </td>
                      )}
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-800">{r.customerName || 'Walk-in'}</div>
                        <div className="text-[10px] text-slate-400">{r.customerPhone || r.notes || '-'}</div>
                      </td>
                      <td className="py-3 px-3">
                        {r.status === 'Returned' ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700">
                            Returned
                          </span>
                        ) : r.paymentStatus === 'Partial' ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                            Partial (Due: {formatCurrency(calculateBalanceTransferDue(r), settings.currency)})
                          </span>
                        ) : r.paymentStatus === 'Due' ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                            Due
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            Paid
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {(r.paymentStatus === 'Due' || r.paymentStatus === 'Partial') && r.status !== 'Returned' && (
                            <button
                              type="button"
                              onClick={() => handleOpenCollectDue(r)}
                              className="px-2 py-0.5 rounded bg-amber-500 hover:bg-amber-600 text-white font-bold text-[10px] flex items-center gap-1 cursor-pointer"
                              title="Collect due payment"
                            >
                              <DollarSign className="w-3 h-3" />
                              <span>Collect</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingRecord(r)}
                            className="p-1 rounded hover:bg-purple-50 text-slate-400 hover:text-purple-600 transition-colors cursor-pointer"
                            title="Edit transaction"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteConfirmRecord(r);
                                setRestorePoolOnDelete(r.status !== 'Returned');
                              }}
                              className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Delete transaction"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {r.status !== 'Returned' && (
                            <button
                              type="button"
                              onClick={() => setRefundConfirmRecord(r)}
                              className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              title="Return / Refund transaction"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pool Balance Adjustment Modal (Top-Up / Deduct) */}
      {poolModalType && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-5 space-y-4">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    poolActionMode === 'add'
                      ? poolModalType === 'local'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-purple-100 text-purple-700'
                      : 'bg-rose-100 text-rose-700'
                  }`}
                >
                  {poolActionMode === 'add' ? (
                    <Plus className="w-4 h-4" />
                  ) : (
                    <Minus className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {poolActionMode === 'add' ? 'Top-Up' : 'Deduct / Adjust'}{' '}
                    {poolModalType === 'local' ? 'Local Recharge' : 'BD & bKash Capital'} Pool
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {poolActionMode === 'add'
                      ? 'Add funds into your balance pool'
                      : 'Subtract balance if an entry was made by mistake or too much was added'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPoolModalType(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Action Segmented Switcher (Add vs Deduct) */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setPoolActionMode('add')}
                className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  poolActionMode === 'add'
                    ? poolModalType === 'local'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'bg-white text-purple-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add / Top-Up</span>
              </button>
              <button
                type="button"
                onClick={() => setPoolActionMode('deduct')}
                className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  poolActionMode === 'deduct'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Minus className="w-3.5 h-3.5" />
                <span>Deduct / Subtract</span>
              </button>
            </div>

            <form onSubmit={handlePoolAdjustSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {poolActionMode === 'add' ? 'Add Amount' : 'Deduct / Minus Amount'} ({settings.currency})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={poolAdjustAmount}
                  onChange={(e) => setPoolAdjustAmount(e.target.value)}
                  placeholder="e.g. 5, 10, 50, 100, 250.500..."
                  className={`w-full px-3 py-2 text-sm font-mono font-bold bg-slate-50 border rounded-xl focus:bg-white focus:outline-none focus:ring-2 ${
                    poolActionMode === 'add'
                      ? 'border-slate-300 focus:ring-blue-500'
                      : 'border-rose-300 focus:ring-rose-500'
                  }`}
                  autoFocus
                />
              </div>

              {/* Quick preset buttons */}
              <div className="space-y-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Quick Presets</span>
                <div className="flex flex-wrap gap-1.5">
                  {[5, 10, 20, 50, 100, 200, 500].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPoolAdjustAmount(preset.toString())}
                      className={`px-2 py-1 border rounded-lg text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                        poolActionMode === 'add'
                          ? 'bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 border-slate-200 text-slate-700'
                          : 'bg-rose-50/50 hover:bg-rose-100 hover:text-rose-800 hover:border-rose-300 border-rose-200 text-rose-700'
                      }`}
                    >
                      {poolActionMode === 'add' ? `+${preset}` : `-${preset}`}
                    </button>
                  ))}
                </div>
              </div>

              {poolActionMode === 'add' && (
                <div className="space-y-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Funding Source (Cash Flow Sync)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setPoolCapitalSource('external')}
                      className={`py-1.5 px-2 rounded-lg font-bold border cursor-pointer transition-colors ${
                        poolCapitalSource === 'external'
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Owner / External
                    </button>
                    <button
                      type="button"
                      onClick={() => setPoolCapitalSource('cash_drawer')}
                      className={`py-1.5 px-2 rounded-lg font-bold border cursor-pointer transition-colors ${
                        poolCapitalSource === 'cash_drawer'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Shop Cash Drawer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPoolCapitalSource('bank');
                        if (!poolBankAccountId && defaultBankAccount) {
                          setPoolBankAccountId(defaultBankAccount.id);
                        }
                      }}
                      className={`py-1.5 px-2 rounded-lg font-bold border cursor-pointer transition-colors ${
                        poolCapitalSource === 'bank'
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      Bank Account
                    </button>
                  </div>
                  {poolCapitalSource === 'bank' && activeBankAccounts.length > 0 && (
                    <select
                      value={poolBankAccountId || defaultBankAccount?.id || ''}
                      onChange={(e) => setPoolBankAccountId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-white border border-blue-200 rounded-lg font-semibold text-blue-950 cursor-pointer"
                    >
                      {activeBankAccounts.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bankName}{b.accountNumber ? ` (${b.accountNumber})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  <p className="text-[10px] text-slate-500">
                    {poolCapitalSource === 'external'
                      ? 'Adds capital directly without deducting Shop Cash Drawer or Bank.'
                      : poolCapitalSource === 'cash_drawer'
                      ? 'Also records a Cash Out entry from Shop Cash Drawer.'
                      : 'Also records a Bank Out deduction from the selected Bank Account.'}
                  </p>
                </div>
              )}

              {/* Pool Balance Impact Preview Box */}
              {(() => {
                const currentBalance =
                  poolModalType === 'local' ? pools.localRechargeBalance : pools.bdRemittanceBalance;
                const numAmount = parseFloat(poolAdjustAmount) || 0;
                const projectedBalance =
                  poolActionMode === 'add'
                    ? +(currentBalance + numAmount).toFixed(3)
                    : +(currentBalance - numAmount).toFixed(3);

                return (
                  <div
                    className={`p-3 rounded-xl border text-xs space-y-1.5 font-mono ${
                      poolActionMode === 'add'
                        ? 'bg-blue-50/60 border-blue-100 text-slate-700'
                        : 'bg-rose-50/60 border-rose-100 text-slate-700'
                    }`}
                  >
                    <div className="flex justify-between">
                      <span className="font-sans text-slate-500">Current Pool Balance:</span>
                      <strong className="text-slate-800">
                        {formatCurrency(currentBalance, settings.currency)}
                      </strong>
                    </div>
                    {numAmount > 0 && (
                      <>
                        <div className="flex justify-between">
                          <span className="font-sans text-slate-500">
                            {poolActionMode === 'add' ? 'Adding Balance:' : 'Deducting Balance:'}
                          </span>
                          <strong
                            className={
                              poolActionMode === 'add' ? 'text-emerald-700' : 'text-rose-700'
                            }
                          >
                            {poolActionMode === 'add' ? '+' : '-'}
                            {formatCurrency(numAmount, settings.currency)}
                          </strong>
                        </div>
                        <div
                          className={`flex justify-between pt-1 border-t ${
                            poolActionMode === 'add' ? 'border-blue-200' : 'border-rose-200'
                          }`}
                        >
                          <span className="font-sans font-bold text-slate-800">Projected Balance:</span>
                          <strong
                            className={`text-sm ${
                              projectedBalance < 0
                                ? 'text-rose-600'
                                : poolActionMode === 'add'
                                ? 'text-blue-900'
                                : 'text-slate-900'
                            }`}
                          >
                            {formatCurrency(projectedBalance, settings.currency)}
                          </strong>
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPoolModalType(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPoolSaving || !poolAdjustAmount || parseFloat(poolAdjustAmount) <= 0}
                  className={`flex-1 py-2 rounded-xl text-white font-bold text-xs shadow-md cursor-pointer disabled:opacity-50 transition-all ${
                    poolActionMode === 'add'
                      ? poolModalType === 'local'
                        ? 'bg-blue-600 hover:bg-blue-700 shadow-blue-600/30'
                        : 'bg-purple-600 hover:bg-purple-700 shadow-purple-600/30'
                      : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/30'
                  }`}
                >
                  {isPoolSaving
                    ? 'Saving...'
                    : poolActionMode === 'add'
                    ? 'Confirm Add (+)'
                    : 'Confirm Deduct (-)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Collect Due Payment Modal */}
      {collectDueRecord && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-amber-600" />
                <span>Collect Customer Due (Bakir Taka)</span>
              </h3>
              <button
                onClick={() => setCollectDueRecord(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCollectDue} className="space-y-3">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1.5 font-mono">
                <div className="flex justify-between text-slate-700">
                  <span className="font-sans">Customer:</span>
                  <span className="font-bold">{collectDueRecord.customerName || 'Walk-in'} {collectDueRecord.customerPhone ? `(${collectDueRecord.customerPhone})` : ''}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span className="font-sans">Total Bill:</span>
                  <span>{formatCurrency(collectDueRecord.amountBhd, settings.currency)}</span>
                </div>
                <div className="flex justify-between text-slate-700">
                  <span className="font-sans">Paid So Far:</span>
                  <span className="text-emerald-700 font-bold">{formatCurrency(collectDueRecord.paidAmount || 0, settings.currency)}</span>
                </div>
                <div className="flex justify-between text-amber-800 font-bold pt-1 border-t border-slate-200">
                  <span className="font-sans">Current Remaining Due:</span>
                  <span>{formatCurrency(calculateBalanceTransferDue(collectDueRecord), settings.currency)}</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700">
                    Payment Amount ({settings.currency})
                  </label>
                  <button
                    type="button"
                    onClick={() => setCollectDueAmount(calculateBalanceTransferDue(collectDueRecord).toString())}
                    className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Pay Full Due
                  </button>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  max={calculateBalanceTransferDue(collectDueRecord)}
                  value={collectDueAmount}
                  onChange={(e) => setCollectDueAmount(e.target.value)}
                  placeholder="Enter amount customer is paying now..."
                  className="w-full px-3 py-2 text-sm font-mono font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Payment Method</label>
                <select
                  value={collectDueMethod}
                  onChange={(e) => setCollectDueMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-xs font-bold bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 cursor-pointer"
                >
                  <option value="Cash">Cash</option>
                  <option value="BenefitPay">BenefitPay</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Online">Online</option>
                </select>
              </div>

              {isBankLinkedPaymentMethod(collectDueMethod) && (
                <BankRoutingSelector
                  paymentMethod={collectDueMethod}
                  bankAccounts={bankAccounts}
                  selectedBankId={collectDueBankId}
                  onSelectBankId={setCollectDueBankId}
                  compact
                />
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCollectDueRecord(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCollectingDue || !collectDueAmount || parseFloat(collectDueAmount) <= 0}
                  className="flex-1 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-md shadow-amber-600/30 cursor-pointer disabled:opacity-50"
                >
                  {isCollectingDue ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Record Modal */}
      {editingRecord && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto overscroll-contain">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-purple-600" />
                <span>Edit Transaction Record</span>
              </h3>
              <button
                onClick={() => setEditingRecord(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedRecord} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Customer Name</label>
                  <input
                    type="text"
                    value={editingRecord.customerName || ''}
                    onChange={(e) => setEditingRecord({ ...editingRecord, customerName: e.target.value })}
                    placeholder="Customer Name"
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Customer Phone</label>
                  <input
                    type="text"
                    value={editingRecord.customerPhone || ''}
                    onChange={(e) => setEditingRecord({ ...editingRecord, customerPhone: e.target.value })}
                    placeholder="Phone Number"
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-1 focus:ring-purple-500 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Selling ({settings.currency})</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editingRecord.amountBhd}
                    onChange={(e) => {
                      const newAmt = parseFloat(e.target.value) || 0;
                      const newCost = editingRecord.costBhd;
                      const newProfit = +(newAmt - newCost).toFixed(3);
                      setEditingRecord({ ...editingRecord, amountBhd: newAmt, profit: newProfit, profitBhd: newProfit });
                    }}
                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold focus:bg-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cost ({settings.currency})</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={editingRecord.costBhd}
                    onChange={(e) => {
                      const newCost = parseFloat(e.target.value) || 0;
                      const newAmt = editingRecord.amountBhd;
                      const newProfit = +(newAmt - newCost).toFixed(3);
                      setEditingRecord({ ...editingRecord, costBhd: newCost, profit: newProfit, profitBhd: newProfit });
                    }}
                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold focus:bg-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Profit ({settings.currency})</label>
                  <input
                    type="number"
                    step="any"
                    value={editingRecord.profit}
                    onChange={(e) => {
                      const p = parseFloat(e.target.value) || 0;
                      setEditingRecord({ ...editingRecord, profit: p, profitBhd: p });
                    }}
                    className="w-full px-2 py-1.5 bg-slate-50 border border-slate-300 rounded-lg font-mono font-bold text-emerald-700 focus:bg-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Payment Status</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['Paid', 'Partial', 'Due'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        const paid = st === 'Paid' ? editingRecord.amountBhd : st === 'Due' ? 0 : (editingRecord.paidAmount || 0);
                        const due = Math.max(0, +(editingRecord.amountBhd - paid).toFixed(3));
                        setEditingRecord({
                          ...editingRecord,
                          paymentStatus: st,
                          paidAmount: paid,
                          dueAmount: due,
                        });
                      }}
                      className={`py-1.5 px-2 rounded-lg font-bold border transition-all cursor-pointer text-center ${
                        editingRecord.paymentStatus === st
                          ? st === 'Paid'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : st === 'Partial'
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-amber-600 text-white border-amber-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {editingRecord.paymentStatus === 'Partial' && (
                <div className="p-2.5 bg-blue-50/80 rounded-xl border border-blue-200 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="font-bold text-blue-900">Paid Amount ({settings.currency})</label>
                    <span className="text-[10px] text-blue-700">Total: {formatCurrency(editingRecord.amountBhd, settings.currency)}</span>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max={editingRecord.amountBhd}
                    value={editingRecord.paidAmount ?? 0}
                    onChange={(e) => {
                      const p = parseFloat(e.target.value) || 0;
                      const d = Math.max(0, +(editingRecord.amountBhd - p).toFixed(3));
                      setEditingRecord({ ...editingRecord, paidAmount: p, dueAmount: d });
                    }}
                    className="w-full px-2 py-1 bg-white border border-blue-300 rounded-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                  <div className="flex justify-between text-[11px] text-slate-600 font-mono">
                    <span>Remaining Due:</span>
                    <strong className="text-amber-800">
                      {formatCurrency(Math.max(0, +(editingRecord.amountBhd - (editingRecord.paidAmount || 0)).toFixed(3)), settings.currency)}
                    </strong>
                  </div>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-600 mb-1">Notes / Reference</label>
                <input
                  type="text"
                  value={editingRecord.notes || ''}
                  onChange={(e) => setEditingRecord({ ...editingRecord, notes: e.target.value })}
                  placeholder="Optional notes..."
                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-1 focus:ring-purple-500"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRecord(null)}
                  className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shadow-md shadow-purple-600/30 cursor-pointer"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirmRecord && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Delete Transaction Record</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Are you sure you want to delete this record? This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5 font-mono">
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">ID:</span>
                <span className="font-bold">{deleteConfirmRecord.id}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">Amount:</span>
                <span className="font-bold">{formatCurrency(deleteConfirmRecord.amountBhd, settings.currency)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">Cost:</span>
                <span>{formatCurrency(deleteConfirmRecord.costBhd, settings.currency)}</span>
              </div>
            </div>

            {deleteConfirmRecord.status !== 'Returned' && (
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                <input
                  type="checkbox"
                  checked={restorePoolOnDelete}
                  onChange={(e) => setRestorePoolOnDelete(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                />
                <span>Restore deducted cost (+{formatCurrency(deleteConfirmRecord.costBhd, settings.currency)}) back to pool balance</span>
              </label>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmRecord(null)}
                className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/30 cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return / Refund Confirmation Modal */}
      {refundConfirmRecord && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Confirm Transaction Refund</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  This will return the transaction, restore the deducted cost back to your balance pool, and reverse the profit.
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5 font-mono">
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">Transaction:</span>
                <span className="font-bold">{refundConfirmRecord.id}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span className="font-sans">Amount:</span>
                <span className="font-bold">{formatCurrency(refundConfirmRecord.amountBhd, settings.currency)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-bold">
                <span className="font-sans">Pool Refund (Restored):</span>
                <span>+{formatCurrency(refundConfirmRecord.costBhd, settings.currency)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRefundConfirmRecord(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRefund}
                className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/30 cursor-pointer"
              >
                Yes, Refund & Restore
              </button>
            </div>
          </div>
        </div>
      )}

      <BenefitPayConfirmModal
        isOpen={Boolean(benefitPayConfirm)}
        amount={benefitPayConfirm?.amount || 0}
        currency={settings.currency || 'BHD'}
        bankAccounts={bankAccounts}
        initialBankId={benefitPayConfirm?.initialBankId}
        contextLabel="Balance Transfer / Recharge BenefitPay Deposit"
        onCancel={() => setBenefitPayConfirm(null)}
        onConfirm={(chosenBankId) => {
          const pending = benefitPayConfirm;
          setBenefitPayConfirm(null);
          if (!pending) return;
          if (pending.target === 'local') {
            setLocalBankAccountId(chosenBankId);
            void executeLocalRecharge(chosenBankId);
          } else if (pending.target === 'bd') {
            setBdBankAccountId(chosenBankId);
            void executeBdRemittance(chosenBankId);
          } else {
            setCollectDueBankId(chosenBankId);
            void executeCollectDue(chosenBankId);
          }
        }}
      />
    </div>
  );
};
