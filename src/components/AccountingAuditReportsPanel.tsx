import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Landmark,
  Layers,
  Package,
  Scale,
  Search,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AgentHandoverRecord,
  BalanceTransferPools,
  BalanceTransferRecord,
  BankAccount,
  CashBankEntry,
  ConsignmentItem,
  CreditDebitNote,
  CustomerAdvanceRecord,
  CustomerDueRecord,
  CustomerRecord,
  Godown,
  InventoryItem,
  Invoice,
  OwnerHandoverPurchase,
  OwnerHandoverRecord,
  PartyPaymentRecord,
  PartySupplierRecord,
  PdcChequeRecord,
  PurchaseRecord,
  RepairJob,
  ShopExpense,
  ShopSettings,
  UsedPhonePurchase,
} from '../types';
import { getShopCountryLabels } from '../utils/helpers';
import {
  DayBookEntryCategory,
  TrialBalanceAccountGroup,
  buildBalanceSheetReport,
  buildDayBookEntries,
  buildInventoryValuationAndDeadStockReport,
  buildPartyDirectory,
  buildPartyLedgerStatement,
  buildProfitAndLossReport,
  buildTrialBalanceReport,
} from '../utils/accountingReports';
import { formatIsoLocalDate } from '../utils/calculations';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { formatCurrency, sanitizePdfText } from '../utils/helpers';
import { Language } from '../utils/i18n';

export interface AccountingAuditReportsPanelProps {
  settings: ShopSettings;
  language?: Language;
  canViewProfitCost?: boolean;
  invoices: Invoice[];
  inventory: InventoryItem[];
  godowns: Godown[];
  purchases: PurchaseRecord[];
  usedPhones: UsedPhonePurchase[];
  repairs: RepairJob[];
  balanceTransfers: BalanceTransferRecord[];
  balancePools?: BalanceTransferPools;
  consignments: ConsignmentItem[];
  expenses: ShopExpense[];
  customerDues: CustomerDueRecord[];
  customerAdvances: CustomerAdvanceRecord[];
  customers: CustomerRecord[];
  parties: PartySupplierRecord[];
  ownerHandoverPurchases: OwnerHandoverPurchase[];
  ownerHandovers: OwnerHandoverRecord[];
  cashBankEntries: CashBankEntry[];
  bankAccounts: BankAccount[];
  agentHandovers: AgentHandoverRecord[];
  pdcCheques: PdcChequeRecord[];
  partyPayments?: PartyPaymentRecord[];
  creditDebitNotes?: CreditDebitNote[];
}

type AuditSubReport =
  | 'pnl'
  | 'balance_sheet'
  | 'trial_balance'
  | 'day_book'
  | 'party_ledger'
  | 'inventory_valuation';

const DAYBOOK_CATEGORY_OPTIONS: { id: 'all' | DayBookEntryCategory; label: string }[] = [
  { id: 'all', label: 'All Types' },
  { id: 'pos_sale', label: 'POS Sales' },
  { id: 'sale_refund', label: 'Returns / Refunds' },
  { id: 'due_collection', label: 'Due Collections' },
  { id: 'purchase', label: 'Stock Purchases' },
  { id: 'used_phone', label: 'Used Phone Buys' },
  { id: 'expense', label: 'Shop Expenses' },
  { id: 'balance_transfer', label: 'Balance Transfers' },
  { id: 'repair', label: 'Repairs' },
  { id: 'customer_advance', label: 'Customer Advances' },
  { id: 'consignment', label: 'Consignments' },
  { id: 'agent_handover', label: 'Agent Handovers' },
  { id: 'owner_handover', label: 'Owner Handovers' },
  { id: 'cash_bank_entry', label: 'Cash & Bank Transfers' },
  { id: 'settlement', label: 'Bank Settlements' },
  { id: 'pdc_cheque', label: 'PDC Cheques' },
  { id: 'party_payment', label: 'Payment In / Out' },
  { id: 'credit_debit_note', label: 'Credit / Debit Notes' },
];

export const AccountingAuditReportsPanel: React.FC<AccountingAuditReportsPanelProps> = ({
  settings,
  language = 'en',
  canViewProfitCost = true,
  invoices,
  inventory,
  godowns,
  purchases,
  usedPhones,
  repairs,
  balanceTransfers,
  balancePools,
  consignments,
  expenses,
  customerDues,
  customerAdvances,
  customers,
  parties,
  ownerHandoverPurchases,
  ownerHandovers,
  cashBankEntries,
  bankAccounts,
  agentHandovers,
  pdcCheques,
  partyPayments = [],
  creditDebitNotes = [],
}) => {
  const isBn = language === 'bn';
  const currency = settings.currency || 'BHD';
  const todayIso = useMemo(() => formatIsoLocalDate(new Date()), []);
  const monthStartIso = useMemo(() => `${todayIso.slice(0, 8)}01`, [todayIso]);

  const [activeTab, setActiveTab] = useState<AuditSubReport>(
    canViewProfitCost ? 'pnl' : 'day_book'
  );

  // 1. P&L Controls
  const [pnlStartDate, setPnlStartDate] = useState<string>(monthStartIso);
  const [pnlEndDate, setPnlEndDate] = useState<string>(todayIso);

  // 2. Balance Sheet Controls
  const [bsAsOfDate, setBsAsOfDate] = useState<string>(todayIso);

  // 2b. Trial Balance Controls
  const [tbAsOfDate, setTbAsOfDate] = useState<string>(todayIso);
  const [tbGroupFilter, setTbGroupFilter] = useState<'all' | TrialBalanceAccountGroup>('all');
  const [tbHideZeroRows, setTbHideZeroRows] = useState<boolean>(true);
  const [tbSearch, setTbSearch] = useState<string>('');

  // 3. Day Book Controls
  const [dbStartDate, setDbStartDate] = useState<string>(todayIso);
  const [dbEndDate, setDbEndDate] = useState<string>(todayIso);
  const [dbCategory, setDbCategory] = useState<'all' | DayBookEntryCategory>('all');
  const [dbChannel, setDbChannel] = useState<'all' | 'cash' | 'bank'>('all');
  const [dbSearch, setDbSearch] = useState<string>('');

  // 4. Party Ledger Controls
  const [partyTypeFilter, setPartyTypeFilter] = useState<'customer' | 'supplier'>('customer');
  const [selectedPartyKey, setSelectedPartyKey] = useState<string>('');
  const [partySearch, setPartySearch] = useState<string>('');
  const [plStartDate, setPlStartDate] = useState<string>('');
  const [plEndDate, setPlEndDate] = useState<string>('');

  // 5. Inventory Valuation & Dead Stock Controls
  const [deadDaysThreshold, setDeadDaysThreshold] = useState<number>(60);
  const [invHealthFilter, setInvHealthFilter] = useState<
    'all' | 'dead_stock' | 'slow_moving' | 'low_stock' | 'out_of_stock'
  >('all');
  const [invSearch, setInvSearch] = useState<string>('');

  // =========================================================================
  // REPORT COMPUTATIONS (LIVE DATABASE RECORDS ONLY)
  // =========================================================================
  const pnlReport = useMemo(
    () =>
      buildProfitAndLossReport({
        startDate: pnlStartDate,
        endDate: pnlEndDate,
        invoices,
        balanceTransfers,
        repairs,
        consignments,
        expenses,
        creditDebitNotes,
      }),
    [pnlStartDate, pnlEndDate, invoices, balanceTransfers, repairs, consignments, expenses, creditDebitNotes]
  );

  const balanceSheet = useMemo(
    () =>
      buildBalanceSheetReport({
        asOfDate: bsAsOfDate,
        settings,
        inventory,
        godowns,
        invoices,
        balanceTransfers,
        balancePools,
        repairs,
        customerDues,
        customerAdvances,
        customers,
        parties,
        purchases,
        usedPhones,
        consignments,
        expenses,
        cashBankEntries,
        bankAccounts,
        agentHandovers,
        ownerHandoverPurchases,
        ownerHandovers,
        pdcCheques,
        partyPayments,
        creditDebitNotes,
      }),
    [
      bsAsOfDate,
      settings,
      inventory,
      godowns,
      invoices,
      balanceTransfers,
      balancePools,
      repairs,
      customerDues,
      customerAdvances,
      customers,
      parties,
      purchases,
      usedPhones,
      consignments,
      expenses,
      cashBankEntries,
      bankAccounts,
      agentHandovers,
      ownerHandoverPurchases,
      ownerHandovers,
      pdcCheques,
      partyPayments,
      creditDebitNotes,
    ]
  );

  const trialBalance = useMemo(
    () =>
      buildTrialBalanceReport({
        asOfDate: tbAsOfDate,
        settings,
        inventory,
        godowns,
        invoices,
        balanceTransfers,
        balancePools,
        repairs,
        customerDues,
        customerAdvances,
        customers,
        parties,
        purchases,
        usedPhones,
        consignments,
        expenses,
        cashBankEntries,
        bankAccounts,
        agentHandovers,
        ownerHandoverPurchases,
        ownerHandovers,
        pdcCheques,
        partyPayments,
        creditDebitNotes,
      }),
    [
      tbAsOfDate,
      settings,
      inventory,
      godowns,
      invoices,
      balanceTransfers,
      balancePools,
      repairs,
      customerDues,
      customerAdvances,
      customers,
      parties,
      purchases,
      usedPhones,
      consignments,
      expenses,
      cashBankEntries,
      bankAccounts,
      agentHandovers,
      ownerHandoverPurchases,
      ownerHandovers,
      pdcCheques,
      partyPayments,
      creditDebitNotes,
    ]
  );

  const visibleTrialBalanceRows = useMemo(() => {
    const q = tbSearch.trim().toLowerCase();
    return trialBalance.rows.filter((r) => {
      if (tbHideZeroRows && r.debit === 0 && r.credit === 0) return false;
      if (tbGroupFilter !== 'all' && r.accountGroup !== tbGroupFilter) return false;
      if (q) {
        const hay = `${r.code} ${r.accountName} ${r.accountGroup} ${r.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [trialBalance.rows, tbHideZeroRows, tbGroupFilter, tbSearch]);

  const rawDayBookEntries = useMemo(
    () =>
      buildDayBookEntries({
        startDate: dbStartDate,
        endDate: dbEndDate,
        invoices,
        purchases,
        usedPhones,
        expenses,
        balanceTransfers,
        repairs,
        customerDues,
        customerAdvances,
        consignments,
        agentHandovers,
        ownerHandoverPurchases,
        ownerHandovers,
        cashBankEntries,
        bankAccounts,
        pdcCheques,
        partyPayments,
        creditDebitNotes,
      }),
    [
      dbStartDate,
      dbEndDate,
      invoices,
      purchases,
      usedPhones,
      expenses,
      balanceTransfers,
      repairs,
      customerDues,
      customerAdvances,
      consignments,
      agentHandovers,
      ownerHandoverPurchases,
      ownerHandovers,
      cashBankEntries,
      bankAccounts,
      pdcCheques,
      partyPayments,
      creditDebitNotes,
    ]
  );

  const visibleDayBookEntries = useMemo(() => {
    const q = dbSearch.trim().toLowerCase();
    return rawDayBookEntries.filter((e) => {
      if (dbCategory !== 'all' && e.category !== dbCategory) return false;
      if (dbChannel === 'cash' && e.cashIn === 0 && e.cashOut === 0) return false;
      if (dbChannel === 'bank' && e.bankIn === 0 && e.bankOut === 0) return false;
      if (q) {
        const hay = `${e.voucherNo} ${e.partyName} ${e.description} ${e.categoryLabel} ${e.paymentMethod} ${e.bankName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawDayBookEntries, dbCategory, dbChannel, dbSearch]);

  const dayBookTotals = useMemo(
    () =>
      visibleDayBookEntries.reduce(
        (acc, e) => ({
          cashIn: +(acc.cashIn + e.cashIn).toFixed(3),
          cashOut: +(acc.cashOut + e.cashOut).toFixed(3),
          bankIn: +(acc.bankIn + e.bankIn).toFixed(3),
          bankOut: +(acc.bankOut + e.bankOut).toFixed(3),
        }),
        { cashIn: 0, cashOut: 0, bankIn: 0, bankOut: 0 }
      ),
    [visibleDayBookEntries]
  );

  const partyDirectory = useMemo(
    () =>
      buildPartyDirectory({
        customers,
        parties,
        invoices,
        purchases,
        usedPhones,
        consignments,
        customerDues,
        balanceTransfers,
        repairs,
        customerAdvances,
        pdcCheques,
        partyPayments,
        creditDebitNotes,
      }),
    [
      customers,
      parties,
      invoices,
      purchases,
      usedPhones,
      consignments,
      customerDues,
      balanceTransfers,
      repairs,
      customerAdvances,
      pdcCheques,
      partyPayments,
      creditDebitNotes,
    ]
  );

  const filteredPartyOptions = useMemo(() => {
    const list =
      partyTypeFilter === 'customer' ? partyDirectory.customers : partyDirectory.suppliers;
    const q = partySearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) => p.name.toLowerCase().includes(q) || (p.phone || '').toLowerCase().includes(q)
    );
  }, [partyDirectory, partyTypeFilter, partySearch]);

  const activeParty = useMemo(() => {
    const list =
      partyTypeFilter === 'customer' ? partyDirectory.customers : partyDirectory.suppliers;
    return list.find((p) => p.key === selectedPartyKey) || filteredPartyOptions[0] || list[0] || null;
  }, [partyDirectory, partyTypeFilter, selectedPartyKey, filteredPartyOptions]);

  const partyLedger = useMemo(() => {
    if (!activeParty) return null;
    return buildPartyLedgerStatement({
      party: activeParty,
      startDate: plStartDate,
      endDate: plEndDate,
      customers,
      parties,
      invoices,
      purchases,
      usedPhones,
      consignments,
      customerDues,
      balanceTransfers,
      repairs,
      customerAdvances,
      pdcCheques,
      partyPayments,
      creditDebitNotes,
    });
  }, [
    activeParty,
    plStartDate,
    plEndDate,
    customers,
    parties,
    invoices,
    purchases,
    usedPhones,
    consignments,
    customerDues,
    balanceTransfers,
    repairs,
    customerAdvances,
    pdcCheques,
    partyPayments,
    creditDebitNotes,
  ]);

  const inventoryReport = useMemo(
    () =>
      buildInventoryValuationAndDeadStockReport({
        inventory,
        godowns,
        invoices,
        deadStockThresholdDays: deadDaysThreshold,
        lowStockThresholdUnits: 3,
      }),
    [inventory, godowns, invoices, deadDaysThreshold]
  );

  const visibleInventoryRows = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return inventoryReport.items.filter((row) => {
      if (invHealthFilter !== 'all' && row.stockHealth !== invHealthFilter) return false;
      if (q) {
        const hay = `${row.productName} ${row.brand} ${row.category} ${row.productId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inventoryReport.items, invHealthFilter, invSearch]);

  // =========================================================================
  // PDF & EXCEL EXPORTS FOR ALL 5 ACCOUNTING REPORTS
  // =========================================================================
  const buildPdfHeader = (doc: jsPDF, reportTitle: string, subtitle: string) => {
    const pw = doc.internal.pageSize.getWidth();
    const clean = sanitizePdfText;
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pw, 25, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(clean(settings.shopName || 'QUICK LINE PHONE ACCESSORIES'), 14, 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    const countryLabels = getShopCountryLabels(settings);
    const meta = [
      settings.crNumber ? `${countryLabels.regShort}: ${settings.crNumber}` : '',
      settings.enableVat && settings.vatAccountNumber
        ? `${countryLabels.taxShort}: ${settings.vatAccountNumber}`
        : '',
      settings.phone ? `Tel: ${settings.phone}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    doc.text(clean(meta), 14, 16);
    doc.text(clean(subtitle), 14, 21.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(251, 191, 36);
    doc.text(clean(reportTitle), pw - 14, 12, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(226, 232, 240);
    doc.text(`Generated: ${todayIso}`, pw - 14, 18.5, { align: 'right' });
  };

  // 1. P&L Export
  const exportPnlPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    buildPdfHeader(
      doc,
      'PROFIT & LOSS STATEMENT',
      `Period: ${pnlStartDate || 'Beginning'} to ${pnlEndDate || 'Today'}`
    );
    autoTable(doc, {
      startY: 31,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 2.6 },
      columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right', fontStyle: 'bold' } },
      head: [['Line Item', `Cost / Exp (${currency})`, `Amount (${currency})`]],
      body: [
        ['REVENUE & GROSS PROFIT', '', ''],
        ['Retail POS Sales (ex-VAT & ex-Consignment)', pnlReport.posFifoCogs.toFixed(3), pnlReport.posSalesRevenue.toFixed(3)],
        ['Invoiced Repair / Service Revenue', pnlReport.servicePartsCost.toFixed(3), pnlReport.serviceSalesRevenue.toFixed(3)],
        ['Completed Uninvoiced Repairs', pnlReport.uninvoicedRepairPartsCost.toFixed(3), pnlReport.uninvoicedRepairRevenue.toFixed(3)],
        ['Balance Transfer & Remittance Revenue', pnlReport.balanceTransferPoolCost.toFixed(3), pnlReport.balanceTransferRevenue.toFixed(3)],
        ['Consignment Commission Earned', '0.000', pnlReport.consignmentCommissionProfit.toFixed(3)],
        ['TOTAL REVENUE / TOTAL FIFO COGS', pnlReport.totalCogs.toFixed(3), pnlReport.totalRevenue.toFixed(3)],
        [`GROSS PROFIT (${pnlReport.grossMarginPercent}%)`, '', pnlReport.grossProfit.toFixed(3)],
        ['OPERATING EXPENSES', '', ''],
        ...pnlReport.operatingExpensesByCategory.map((e) => [
          `${e.category} (${e.count} entries)`,
          e.amount.toFixed(3),
          '',
        ]),
        ['TOTAL OPERATING EXPENSES', pnlReport.totalOperatingExpenses.toFixed(3), ''],
        [
          `NET OPERATING PROFIT (${pnlReport.netMarginPercent}%)`,
          '',
          pnlReport.netProfit.toFixed(3),
        ],
      ],
    });
    doc.save(`Profit-And-Loss-${pnlStartDate || 'all'}-to-${pnlEndDate || 'today'}.pdf`);
  };

  const exportPnlExcel = () => {
    exportWorkbookToExcel(`Profit-And-Loss-${pnlStartDate || 'all'}-to-${pnlEndDate || 'today'}`, [
      {
        name: 'Profit & Loss',
        title: `${settings.shopName || 'Quick Line Phone Accessories'} - Profit & Loss Statement`,
        subtitle: `Period: ${pnlStartDate || 'All'} to ${pnlEndDate || 'Today'}`,
        headers: ['Particulars', `Revenue (${currency})`, `FIFO COGS / Expense (${currency})`, `Net / Gross Profit (${currency})`],
        rows: [
          ['Retail POS Sales (FIFO)', +pnlReport.posSalesRevenue.toFixed(3), +pnlReport.posFifoCogs.toFixed(3), +pnlReport.posGrossProfit.toFixed(3)],
          ['Invoiced Services & Repairs', +pnlReport.serviceSalesRevenue.toFixed(3), +pnlReport.servicePartsCost.toFixed(3), +pnlReport.serviceGrossProfit.toFixed(3)],
          ['Uninvoiced Completed Repairs', +pnlReport.uninvoicedRepairRevenue.toFixed(3), +pnlReport.uninvoicedRepairPartsCost.toFixed(3), +pnlReport.uninvoicedRepairProfit.toFixed(3)],
          ['Balance Transfers & Remittance', +pnlReport.balanceTransferRevenue.toFixed(3), +pnlReport.balanceTransferPoolCost.toFixed(3), +pnlReport.balanceTransferProfit.toFixed(3)],
          ['Consignment Commissions', +pnlReport.consignmentCommissionProfit.toFixed(3), 0, +pnlReport.consignmentCommissionProfit.toFixed(3)],
          ['TOTAL GROSS PROFIT', +pnlReport.totalRevenue.toFixed(3), +pnlReport.totalCogs.toFixed(3), +pnlReport.grossProfit.toFixed(3)],
          ...pnlReport.operatingExpensesByCategory.map((e) => [
            `Expense: ${e.category} (${e.count})`,
            0,
            +e.amount.toFixed(3),
            -Number(e.amount.toFixed(3)),
          ]),
          ['TOTAL OPERATING EXPENSES', 0, +pnlReport.totalOperatingExpenses.toFixed(3), -Number(pnlReport.totalOperatingExpenses.toFixed(3))],
          ['NET PROFIT AFTER EXPENSES', +pnlReport.totalRevenue.toFixed(3), +(pnlReport.totalCogs + pnlReport.totalOperatingExpenses).toFixed(3), +pnlReport.netProfit.toFixed(3)],
        ],
      },
    ]);
  };

  // 2. Balance Sheet Export
  const exportBalanceSheetPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    buildPdfHeader(doc, 'BALANCE SHEET STATEMENT', `As Of Date: ${balanceSheet.asOfDate}`);
    const a = balanceSheet.assets;
    const l = balanceSheet.liabilities;
    const eq = balanceSheet.equity;
    autoTable(doc, {
      startY: 31,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 2.4 },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      head: [['ASSETS', `Amount (${currency})`]],
      body: [
        ['Cash in Shop Drawer', a.cashInDrawer.toFixed(3)],
        ['Bank & BenefitPay Balances Total', a.bankBalancesTotal.toFixed(3)],
        ...a.bankBreakdown.map((b) => [`  - ${sanitizePdfText(b.label)}`, b.amount.toFixed(3)]),
        ['Pending Card / Bank Transfer Settlements', a.pendingCardBankSettlements.toFixed(3)],
        ['PDC Cheques Receivable', a.pdcChequesReceivable.toFixed(3)],
        ['Field Agent Pending Cash', a.fieldAgentPendingCash.toFixed(3)],
        ['Customer Due Book & Invoice Receivables', a.customerDueReceivable.toFixed(3)],
        ['Balance Transfer / Remittance Pools', a.balanceTransferPools.toFixed(3)],
        ['Main Showroom Stock (FIFO Cost)', a.mainShowroomFifoStock.toFixed(3)],
        ['All Godowns Stock Total (FIFO Cost)', a.godownFifoStockTotal.toFixed(3)],
        ...(a.vatCreditReceivable > 0
          ? [['Recoverable VAT Credit Receivable', a.vatCreditReceivable.toFixed(3)]]
          : []),
        ['TOTAL ASSETS', a.totalAssets.toFixed(3)],
      ],
    });
    const y2 = ((doc as any).lastAutoTable?.finalY || 110) + 6;
    autoTable(doc, {
      startY: y2,
      theme: 'grid',
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8.5, cellPadding: 2.4 },
      columnStyles: { 1: { halign: 'right', fontStyle: 'bold' } },
      head: [['LIABILITIES & CAPITAL EQUITY', `Amount (${currency})`]],
      body: [
        ['Supplier Purchase Payables', l.supplierPurchasePayables.toFixed(3)],
        ['Used Phone Payables', l.usedPhonePayables.toFixed(3)],
        ['Supplier Opening Payables', l.supplierOpeningPayables.toFixed(3)],
        ['Consignment Vendor Payables', l.consignmentPayables.toFixed(3)],
        ['Customer Advances Held', l.customerAdvancesHeld.toFixed(3)],
        ['PDC Cheques Payable', l.pdcChequesPayable.toFixed(3)],
        ['Net VAT Payable / (Credit)', l.netVatPayable.toFixed(3)],
        ['TOTAL LIABILITIES', l.totalLiabilities.toFixed(3)],
        ['Opening Cash & Bank Capital', eq.openingCapitalAndReserves.toFixed(3)],
        ['Cumulative Net Profit', eq.cumulativeNetProfit.toFixed(3)],
        ['Owner Handover Withdrawals (-)', (-eq.ownerHandoverWithdrawals).toFixed(3)],
        ['Capital & Inventory Stock Balancing Reserves', eq.retainedBalanceAdjustment.toFixed(3)],
        ['TOTAL OWNER EQUITY', eq.totalEquity.toFixed(3)],
        ['TOTAL LIABILITIES + EQUITY', balanceSheet.totalLiabilitiesAndEquity.toFixed(3)],
      ],
    });
    doc.save(`Balance-Sheet-${balanceSheet.asOfDate}.pdf`);
  };

  const exportBalanceSheetExcel = () => {
    const a = balanceSheet.assets;
    const l = balanceSheet.liabilities;
    const eq = balanceSheet.equity;
    exportWorkbookToExcel(`Balance-Sheet-${balanceSheet.asOfDate}`, [
      {
        name: 'Balance Sheet',
        title: `${settings.shopName || 'Quick Line Phone Accessories'} - Balance Sheet`,
        subtitle: `As Of Date: ${balanceSheet.asOfDate}`,
        headers: ['Section', 'Account / Line Item', `Amount (${currency})`],
        rows: [
          ['ASSET', 'Cash in Shop Drawer', a.cashInDrawer],
          ['ASSET', 'Bank & BenefitPay Balances Total', a.bankBalancesTotal],
          ...a.bankBreakdown.map((b) => ['ASSET (Bank)', b.label, b.amount]),
          ['ASSET', 'Pending Card & Bank Settlements', a.pendingCardBankSettlements],
          ['ASSET', 'PDC Cheques Receivable', a.pdcChequesReceivable],
          ['ASSET', 'Field Agent Pending Cash', a.fieldAgentPendingCash],
          ['ASSET', 'Customer Due Receivable', a.customerDueReceivable],
          ['ASSET', 'Balance Transfer Pools', a.balanceTransferPools],
          ['ASSET', 'Main Showroom Stock (FIFO)', a.mainShowroomFifoStock],
          ...a.godownBreakdown.map((g) => ['ASSET (Godown)', g.label, g.amount]),
          ...(a.vatCreditReceivable > 0
            ? [['ASSET', 'Recoverable VAT Credit Receivable', a.vatCreditReceivable]]
            : []),
          ['TOTAL ASSETS', '', a.totalAssets],
          ['LIABILITY', 'Supplier Purchase Payables', l.supplierPurchasePayables],
          ['LIABILITY', 'Used Phone Payables', l.usedPhonePayables],
          ['LIABILITY', 'Supplier Opening Payables', l.supplierOpeningPayables],
          ['LIABILITY', 'Consignment Payables', l.consignmentPayables],
          ['LIABILITY', 'Customer Advances Held', l.customerAdvancesHeld],
          ['LIABILITY', 'PDC Cheques Payable', l.pdcChequesPayable],
          ['LIABILITY', 'Net VAT Payable', l.netVatPayable],
          ['TOTAL LIABILITIES', '', l.totalLiabilities],
          ['EQUITY', 'Opening Cash & Bank Capital', eq.openingCapitalAndReserves],
          ['EQUITY', 'Cumulative Net Profit', eq.cumulativeNetProfit],
          ['EQUITY', 'Owner Handover Withdrawals (-)', -eq.ownerHandoverWithdrawals],
          ['EQUITY', 'Stock & Capital Reserve Adjustment', eq.retainedBalanceAdjustment],
          ['TOTAL EQUITY', '', eq.totalEquity],
          ['TOTAL LIABILITIES + EQUITY', '', balanceSheet.totalLiabilitiesAndEquity],
        ],
      },
    ]);
  };

  // 2b. Trial Balance Export
  const exportTrialBalancePdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    buildPdfHeader(
      doc,
      'TRIAL BALANCE STATEMENT',
      `As Of Date: ${trialBalance.asOfDate} | Status: ${
        trialBalance.isBalanced ? 'BALANCED (DR = CR)' : `DIFF ${trialBalance.difference.toFixed(3)}`
      }`
    );
    const exportRows = visibleTrialBalanceRows.length > 0 ? visibleTrialBalanceRows : trialBalance.rows;
    autoTable(doc, {
      startY: 31,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2.3 },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        2: { cellWidth: 22 },
        3: { halign: 'right', fontStyle: 'bold' },
        4: { halign: 'right', fontStyle: 'bold' },
      },
      head: [['Code', 'Account Head / Ledger', 'Group', `Debit (${currency})`, `Credit (${currency})`]],
      body: [
        ...exportRows.map((r) => [
          r.code,
          sanitizePdfText(r.accountName),
          r.accountGroup,
          r.debit > 0 ? r.debit.toFixed(3) : '-',
          r.credit > 0 ? r.credit.toFixed(3) : '-',
        ]),
        [
          '',
          `GRAND TOTAL (${trialBalance.isBalanced ? 'BALANCED' : 'UNBALANCED'})`,
          '',
          trialBalance.totalDebit.toFixed(3),
          trialBalance.totalCredit.toFixed(3),
        ],
      ],
    });
    const y2 = ((doc as any).lastAutoTable?.finalY || 140) + 6;
    autoTable(doc, {
      startY: y2,
      theme: 'grid',
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.2 },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right', fontStyle: 'bold' },
        3: { halign: 'right', fontStyle: 'bold' },
      },
      head: [['Account Group', 'Active Heads', `Total Debit (${currency})`, `Total Credit (${currency})`]],
      body: trialBalance.groupSummaries.map((g) => [
        g.group,
        g.accountCount,
        g.debit.toFixed(3),
        g.credit.toFixed(3),
      ]),
    });
    doc.save(`Trial-Balance-${trialBalance.asOfDate}.pdf`);
  };

  const exportTrialBalanceExcel = () => {
    const exportRows = visibleTrialBalanceRows.length > 0 ? visibleTrialBalanceRows : trialBalance.rows;
    exportWorkbookToExcel(`Trial-Balance-${trialBalance.asOfDate}`, [
      {
        name: 'Trial Balance',
        title: `${settings.shopName || 'Quick Line Phone Accessories'} - Trial Balance Statement`,
        subtitle: `As Of Date: ${trialBalance.asOfDate} | Status: ${
          trialBalance.isBalanced ? 'BALANCED (DR = CR)' : 'UNBALANCED'
        }`,
        headers: ['Account Code', 'Account Head', 'Account Group', `Debit (${currency})`, `Credit (${currency})`, 'Notes'],
        rows: exportRows.map((r) => [
          r.code,
          r.accountName,
          r.accountGroup,
          r.debit,
          r.credit,
          r.note || '',
        ]),
        summaryRows: [
          ['', 'GRAND TOTAL (ALL ACCOUNTS)', '', trialBalance.totalDebit, trialBalance.totalCredit, trialBalance.isBalanced ? 'Balanced (DR = CR)' : `Diff: ${trialBalance.difference.toFixed(3)}`],
        ],
      },
      {
        name: 'Group Summary',
        title: `${settings.shopName || 'Quick Line Phone Accessories'} - Trial Balance Group Summary`,
        subtitle: `As Of Date: ${trialBalance.asOfDate}`,
        headers: ['Account Group', 'Active Accounts', `Total Debit (${currency})`, `Total Credit (${currency})`],
        rows: trialBalance.groupSummaries.map((g) => [
          g.group,
          g.accountCount,
          g.debit,
          g.credit,
        ]),
        summaryRows: [
          ['TOTAL', trialBalance.activeAccountCount, trialBalance.totalDebit, trialBalance.totalCredit],
        ],
      },
    ]);
  };

  // 3. Day Book Export
  const exportDayBookPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    buildPdfHeader(
      doc,
      'DAILY DAY BOOK REGISTER',
      `Period: ${dbStartDate || 'All'} to ${dbEndDate || 'Today'} | Entries: ${visibleDayBookEntries.length}`
    );
    autoTable(doc, {
      startY: 30,
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7.5, cellPadding: 2 },
      head: [['Date', 'Type', 'Voucher #', 'Party', 'Description', 'Method / Bank', `Bill (${currency})`, 'Cash In', 'Cash Out', 'Bank In', 'Bank Out']],
      body: visibleDayBookEntries.slice(0, 300).map((e) => [
        e.date,
        sanitizePdfText(e.categoryLabel),
        sanitizePdfText(e.voucherNo),
        sanitizePdfText(e.partyName).slice(0, 24),
        sanitizePdfText(e.description).slice(0, 42),
        sanitizePdfText([e.paymentMethod, e.bankName].filter(Boolean).join(' · ')),
        e.billAmount.toFixed(3),
        e.cashIn > 0 ? e.cashIn.toFixed(3) : '-',
        e.cashOut > 0 ? e.cashOut.toFixed(3) : '-',
        e.bankIn > 0 ? e.bankIn.toFixed(3) : '-',
        e.bankOut > 0 ? e.bankOut.toFixed(3) : '-',
      ]),
    });
    doc.save(`Day-Book-${dbStartDate || 'all'}-to-${dbEndDate || 'today'}.pdf`);
  };

  const exportDayBookExcel = () => {
    exportWorkbookToExcel(`Day-Book-${dbStartDate || 'all'}-to-${dbEndDate || 'today'}`, [
      {
        name: 'Day Book',
        title: `${settings.shopName || 'Quick Line Phone Accessories'} - Chronological Day Book`,
        subtitle: `Period: ${dbStartDate || 'All'} to ${dbEndDate || 'Today'}`,
        headers: [
          'Date',
          'Category',
          'Voucher #',
          'Party Name',
          'Description',
          'Payment Method',
          'Bank Name',
          `Face Value (${currency})`,
          `Cash In (${currency})`,
          `Cash Out (${currency})`,
          `Bank In (${currency})`,
          `Bank Out (${currency})`,
          'Status',
        ],
        rows: visibleDayBookEntries.map((e) => [
          e.date,
          e.categoryLabel,
          e.voucherNo,
          e.partyName,
          e.description,
          e.paymentMethod,
          e.bankName || '',
          e.billAmount,
          e.cashIn,
          e.cashOut,
          e.bankIn,
          e.bankOut,
          e.statusTag || '',
        ]),
        summaryRows: [
          ['TOTALS', '', '', '', '', '', '', '', dayBookTotals.cashIn, dayBookTotals.cashOut, dayBookTotals.bankIn, dayBookTotals.bankOut, ''],
        ],
      },
    ]);
  };

  // 4. Party Ledger Export
  const exportPartyLedgerPdf = () => {
    if (!partyLedger) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    buildPdfHeader(
      doc,
      'PARTY LEDGER STATEMENT',
      `${partyLedger.party.partyType.toUpperCase()}: ${partyLedger.party.name}${partyLedger.party.phone ? ` (${partyLedger.party.phone})` : ''}`
    );
    autoTable(doc, {
      startY: 31,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 8 },
      styles: { fontSize: 8, cellPadding: 2.2 },
      head: [['Date', 'Voucher #', 'Type', 'Description', 'Debit', 'Credit', 'Balance']],
      body: partyLedger.lines.map((l) => [
        l.date,
        sanitizePdfText(l.voucherNo),
        sanitizePdfText(l.type),
        sanitizePdfText(l.description).slice(0, 40),
        l.debit > 0 ? l.debit.toFixed(3) : '-',
        l.credit > 0 ? l.credit.toFixed(3) : '-',
        l.runningBalance.toFixed(3),
      ]),
    });
    doc.save(`Party-Ledger-${sanitizePdfText(partyLedger.party.name).replace(/\s+/g, '_')}-${todayIso}.pdf`);
  };

  const exportPartyLedgerExcel = () => {
    if (!partyLedger) return;
    exportWorkbookToExcel(
      `Party-Ledger-${partyLedger.party.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}-${todayIso}`,
      [
        {
          name: 'Party Statement',
          title: `${settings.shopName || 'Quick Line Phone Accessories'} - Party Ledger Statement`,
          subtitle: `${partyLedger.party.partyType.toUpperCase()}: ${partyLedger.party.name} (${partyLedger.party.phone || '-'}) | Closing: ${partyLedger.closingBalance.toFixed(3)} ${currency}`,
          headers: ['Date', 'Voucher #', 'Type', 'Description', 'Payment Method', `Debit (${currency})`, `Credit (${currency})`, `Running Balance (${currency})`, 'Status'],
          rows: partyLedger.lines.map((l) => [
            l.date,
            l.voucherNo,
            l.type,
            l.description,
            l.paymentMethod,
            l.debit,
            l.credit,
            l.runningBalance,
            l.statusTag || '',
          ]),
        },
      ]
    );
  };

  // 5. Inventory Valuation & Dead Stock Export
  const exportInvValPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    buildPdfHeader(
      doc,
      'INVENTORY VALUATION & DEAD STOCK',
      `Dead Stock Threshold: ${deadDaysThreshold} Days | SKUs: ${visibleInventoryRows.length}`
    );
    autoTable(doc, {
      startY: 30,
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold', fontSize: 7.5 },
      styles: { fontSize: 7.5, cellPadding: 2 },
      head: [
        [
          'Product',
          'Brand / Cat',
          'Showroom',
          'Godowns',
          'Total Qty',
          ...(canViewProfitCost ? ['Avg FIFO Cost', 'FIFO Value'] : []),
          'Sell Price',
          'Retail Value',
          'Sold Total',
          'Idle Days',
          'Status',
        ],
      ],
      body: visibleInventoryRows.slice(0, 250).map((r) => [
        sanitizePdfText(r.productName),
        sanitizePdfText(`${r.brand} / ${r.category}`),
        r.mainShowroomQty,
        r.godownQtyTotal,
        r.stockQty,
        ...(canViewProfitCost ? [r.unitFifoAvgCost.toFixed(3), r.fifoCostValue.toFixed(3)] : []),
        r.sellPrice.toFixed(3),
        r.retailValue.toFixed(3),
        r.unitsSoldTotal,
        r.daysIdle,
        r.stockHealth.replace('_', ' ').toUpperCase(),
      ]),
    });
    doc.save(`Inventory-Valuation-DeadStock-${todayIso}.pdf`);
  };

  const exportInvValExcel = () => {
    exportWorkbookToExcel(`Inventory-Valuation-DeadStock-${todayIso}`, [
      {
        name: 'Location Valuation',
        headers: ['Location', 'SKUs', 'Total Units', ...(canViewProfitCost ? [`FIFO Cost Value (${currency})`] : []), `Retail Value (${currency})`, ...(canViewProfitCost ? [`Potential Profit (${currency})`] : [])],
        rows: inventoryReport.locationSummaries.map((loc) => [
          loc.locationName,
          loc.skuCount,
          loc.totalUnits,
          ...(canViewProfitCost ? [loc.fifoCostValue] : []),
          loc.retailValue,
          ...(canViewProfitCost ? [loc.potentialProfit] : []),
        ]),
      },
      {
        name: 'SKU Aging & Dead Stock',
        headers: [
          'Product ID',
          'Product Name',
          'Brand',
          'Category',
          'Showroom Qty',
          'Godown Qty',
          'Total Stock Qty',
          ...(canViewProfitCost ? [`Unit FIFO Cost (${currency})`, `FIFO Cost Value (${currency})`] : []),
          `Sell Price (${currency})`,
          `Retail Value (${currency})`,
          ...(canViewProfitCost ? [`Potential Margin (${currency})`] : []),
          'Total Units Sold',
          'Last Sold Date',
          'Days Idle',
          'Health Status',
          'Consignment',
        ],
        rows: visibleInventoryRows.map((r) => [
          r.productId,
          r.productName,
          r.brand,
          r.category,
          r.mainShowroomQty,
          r.godownQtyTotal,
          r.stockQty,
          ...(canViewProfitCost ? [r.unitFifoAvgCost, r.fifoCostValue] : []),
          r.sellPrice,
          r.retailValue,
          ...(canViewProfitCost ? [r.potentialMargin] : []),
          r.unitsSoldTotal,
          r.lastSoldDate || 'Never Sold',
          r.daysIdle,
          r.stockHealth,
          r.isConsignment ? 'Yes' : 'No',
        ]),
      },
    ]);
  };

  return (
    <div className="space-y-5">
      {/* Sub-Report Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center gap-1.5">
        {(
          [
            ...(canViewProfitCost
              ? [
                  { id: 'pnl' as const, label: isBn ? 'লাভ-ক্ষতি (P&L)' : 'Profit & Loss Statement', icon: TrendingUp },
                  { id: 'balance_sheet' as const, label: isBn ? 'ব্যালেন্স শিট' : 'Balance Sheet', icon: Scale },
                  { id: 'trial_balance' as const, label: isBn ? 'ট্রায়াল ব্যালেন্স (রেওয়ামিল)' : 'Trial Balance', icon: ClipboardCheck },
                ]
              : []),
            { id: 'day_book' as const, label: isBn ? 'দৈনিক ডে-বুক' : 'Day Book', icon: BookOpen },
            { id: 'party_ledger' as const, label: isBn ? 'পার্টি লেজার (খতিয়ান)' : 'Party Ledger Statement', icon: Users },
            { id: 'inventory_valuation' as const, label: isBn ? 'স্টক ভ্যালুয়েশন ও ডেড স্টক' : 'Inventory Valuation & Dead Stock', icon: Layers },
          ]
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. PROFIT & LOSS STATEMENT */}
      {activeTab === 'pnl' && canViewProfitCost && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Profit &amp; Loss Statement (P&amp;L)
              </h3>
              <p className="text-xs text-slate-500">
                Live synced from POS Invoices (FIFO COGS), Repairs, Remittances, Consignments &amp; Shop Expenses (including settlement fees).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="date"
                  value={pnlStartDate}
                  onChange={(e) => setPnlStartDate(e.target.value)}
                  className="bg-transparent font-mono font-semibold"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  value={pnlEndDate}
                  onChange={(e) => setPnlEndDate(e.target.value)}
                  className="bg-transparent font-mono font-semibold"
                />
              </div>
              <button
                type="button"
                onClick={exportPnlPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={exportPnlExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-slate-500">Total Revenue (ex-VAT)</div>
              <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">
                {formatCurrency(pnlReport.totalRevenue, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {pnlReport.invoiceCount} invoices · {pnlReport.transferCount} transfers
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-slate-500">Gross Profit (after FIFO COGS)</div>
              <div className="mt-1.5 text-2xl font-black font-mono text-blue-700">
                {formatCurrency(pnlReport.grossProfit, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                COGS: {formatCurrency(pnlReport.totalCogs, currency)} ({pnlReport.grossMarginPercent}% margin)
              </div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-xs font-bold text-slate-500">Operating Expenses &amp; Fees</div>
              <div className="mt-1.5 text-2xl font-black font-mono text-rose-700">
                -{formatCurrency(pnlReport.totalOperatingExpenses, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {pnlReport.expenseCount} expense entries (Fees: {formatCurrency(pnlReport.settlementFeesTotal, currency)})
              </div>
            </div>
            <div
              className={`rounded-2xl border p-4 ${
                pnlReport.netProfit >= 0
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className="text-xs font-bold text-slate-700">Net Operating Profit</div>
              <div
                className={`mt-1.5 text-2xl font-black font-mono ${
                  pnlReport.netProfit >= 0 ? 'text-emerald-800' : 'text-rose-800'
                }`}
              >
                {pnlReport.netProfit >= 0 ? '+' : ''}
                {formatCurrency(pnlReport.netProfit, currency)}
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                Net Margin: {pnlReport.netMarginPercent}% · VAT Collected: {formatCurrency(pnlReport.totalVatCollected, currency)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[11px] uppercase">
                  <th className="py-3 px-4">Statement Line Item</th>
                  <th className="py-3 px-4 text-right">Revenue ({currency})</th>
                  <th className="py-3 px-4 text-right">FIFO Cost / Expense ({currency})</th>
                  <th className="py-3 px-4 text-right">Profit / Impact ({currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">Retail POS Product Sales</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatCurrency(pnlReport.posSalesRevenue, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-rose-700">{formatCurrency(pnlReport.posFifoCogs, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">{formatCurrency(pnlReport.posGrossProfit, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">Invoiced Repair &amp; Service Jobs</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatCurrency(pnlReport.serviceSalesRevenue, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-rose-700">{formatCurrency(pnlReport.servicePartsCost, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">{formatCurrency(pnlReport.serviceGrossProfit, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">Uninvoiced Workshop Repairs ({pnlReport.repairCount})</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatCurrency(pnlReport.uninvoicedRepairRevenue, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-rose-700">{formatCurrency(pnlReport.uninvoicedRepairPartsCost, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">{formatCurrency(pnlReport.uninvoicedRepairProfit, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">Balance Transfers &amp; Remittances</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatCurrency(pnlReport.balanceTransferRevenue, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono text-rose-700">{formatCurrency(pnlReport.balanceTransferPoolCost, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">{formatCurrency(pnlReport.balanceTransferProfit, currency)}</td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-semibold text-slate-900">Consignment Commission Profit</td>
                  <td className="py-2.5 px-4 text-right font-mono">{formatCurrency(pnlReport.consignmentCommissionProfit, currency)}</td>
                  <td className="py-2.5 px-4 text-right font-mono">-</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">{formatCurrency(pnlReport.consignmentCommissionProfit, currency)}</td>
                </tr>
                <tr className="bg-blue-50/70 font-bold text-slate-900">
                  <td className="py-3 px-4">GROSS PROFIT ({pnlReport.grossMarginPercent}%)</td>
                  <td className="py-3 px-4 text-right font-mono">{formatCurrency(pnlReport.totalRevenue, currency)}</td>
                  <td className="py-3 px-4 text-right font-mono text-rose-700">{formatCurrency(pnlReport.totalCogs, currency)}</td>
                  <td className="py-3 px-4 text-right font-mono text-blue-800">{formatCurrency(pnlReport.grossProfit, currency)}</td>
                </tr>
                {pnlReport.operatingExpensesByCategory.map((exp) => (
                  <tr key={exp.category}>
                    <td className="py-2 px-4 pl-8 text-slate-600">
                      Expense: {exp.category} ({exp.count})
                    </td>
                    <td className="py-2 px-4 text-right font-mono">-</td>
                    <td className="py-2 px-4 text-right font-mono text-rose-700">
                      {formatCurrency(exp.amount, currency)}
                    </td>
                    <td className="py-2 px-4 text-right font-mono text-rose-700">
                      -{formatCurrency(exp.amount, currency)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-900 text-white font-black text-sm">
                  <td className="py-3 px-4">NET PROFIT / (LOSS)</td>
                  <td className="py-3 px-4 text-right font-mono"></td>
                  <td className="py-3 px-4 text-right font-mono text-rose-300">
                    -{formatCurrency(pnlReport.totalOperatingExpenses, currency)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-emerald-300">
                    {pnlReport.netProfit >= 0 ? '+' : ''}
                    {formatCurrency(pnlReport.netProfit, currency)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. BALANCE SHEET */}
      {activeTab === 'balance_sheet' && canViewProfitCost && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Shop Balance Sheet (Live Financial Position)
              </h3>
              <p className="text-xs text-slate-500">
                Auto-linked to Cash Drawer, Bank Accounts, Pending Settlements, PDCs, Showroom &amp; Godown FIFO Stock, Dues, Payables &amp; Owner Handover.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-semibold text-slate-600">As Of Date:</label>
              <input
                type="date"
                value={bsAsOfDate}
                onChange={(e) => setBsAsOfDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono font-semibold"
              />
              <button
                type="button"
                onClick={exportBalanceSheetPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={exportBalanceSheetExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            {/* ASSETS */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
                <span className="font-bold text-sm">ASSETS</span>
                <span className="font-mono font-black text-emerald-300">
                  {formatCurrency(balanceSheet.assets.totalAssets, currency)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="px-5 py-2.5 flex justify-between">
                  <span className="font-semibold text-slate-700">Shop Cash Drawer</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.assets.cashInDrawer, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between bg-slate-50/70">
                  <span className="font-bold text-slate-900">Bank &amp; BenefitPay Balances</span>
                  <span className="font-mono font-bold text-blue-700">{formatCurrency(balanceSheet.assets.bankBalancesTotal, currency)}</span>
                </div>
                {balanceSheet.assets.bankBreakdown.map((b) => (
                  <div key={b.label} className="px-5 py-2 pl-9 flex justify-between text-slate-500">
                    <span>{b.label}</span>
                    <span className="font-mono">{formatCurrency(b.amount, currency)}</span>
                  </div>
                ))}
                <div className="px-5 py-2.5 flex justify-between">
                  <span className="font-semibold text-amber-800">Pending Card &amp; Bank Settlements</span>
                  <span className="font-mono font-bold text-amber-700">{formatCurrency(balanceSheet.assets.pendingCardBankSettlements, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span className="font-semibold text-slate-700">PDC Cheques Receivable</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.assets.pdcChequesReceivable, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span className="font-semibold text-slate-700">Field Agent Pending Hand Cash</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.assets.fieldAgentPendingCash, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span className="font-semibold text-slate-700">Customer Due Receivables</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.assets.customerDueReceivable, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span className="font-semibold text-slate-700">Remittance &amp; Balance Transfer Pools</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.assets.balanceTransferPools, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between bg-slate-50/70">
                  <span className="font-bold text-slate-900">Total Inventory FIFO Stock Value</span>
                  <span className="font-mono font-bold text-indigo-700">{formatCurrency(balanceSheet.assets.totalFifoInventoryValuation, currency)}</span>
                </div>
                <div className="px-5 py-2 pl-9 flex justify-between text-slate-600">
                  <span>Main Showroom Stock</span>
                  <span className="font-mono">{formatCurrency(balanceSheet.assets.mainShowroomFifoStock, currency)}</span>
                </div>
                {balanceSheet.assets.godownBreakdown.map((g) => (
                  <div key={g.label} className="px-5 py-2 pl-9 flex justify-between text-slate-500">
                    <span>{g.label}</span>
                    <span className="font-mono">{formatCurrency(g.amount, currency)}</span>
                  </div>
                ))}
                {balanceSheet.assets.vatCreditReceivable > 0 && (
                  <div className="px-5 py-2.5 flex justify-between">
                    <span className="font-semibold text-blue-800">Recoverable VAT Credit Receivable</span>
                    <span className="font-mono font-bold text-blue-700">
                      {formatCurrency(balanceSheet.assets.vatCreditReceivable, currency)}
                    </span>
                  </div>
                )}
                <div className="px-5 py-3 bg-emerald-50 flex justify-between font-black text-emerald-950 text-sm">
                  <span>TOTAL ASSETS</span>
                  <span className="font-mono">{formatCurrency(balanceSheet.assets.totalAssets, currency)}</span>
                </div>
              </div>
            </div>

            {/* LIABILITIES & EQUITY */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 bg-blue-900 text-white flex items-center justify-between">
                <span className="font-bold text-sm">LIABILITIES &amp; EQUITY</span>
                <span className="font-mono font-black text-amber-300">
                  {formatCurrency(balanceSheet.totalLiabilitiesAndEquity, currency)}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                <div className="px-5 py-2 bg-slate-50 font-bold text-slate-700 uppercase text-[11px]">
                  Liabilities (Payables)
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Supplier Purchase Payables</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.supplierPurchasePayables, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Used Phone Purchase Payables</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.usedPhonePayables, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Supplier Opening Payables</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.supplierOpeningPayables, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Consignment Vendor Payables</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.consignmentPayables, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Customer Advances Held</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.customerAdvancesHeld, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>PDC Cheques Issued (Payable)</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.pdcChequesPayable, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Net {getShopCountryLabels(settings).isBD ? 'Bangladesh' : 'Bahrain'} VAT Payable</span>
                  <span className="font-mono font-bold text-rose-700">{formatCurrency(balanceSheet.liabilities.netVatPayable, currency)}</span>
                </div>
                <div className="px-5 py-2.5 bg-rose-50/60 flex justify-between font-bold text-rose-900">
                  <span>TOTAL LIABILITIES</span>
                  <span className="font-mono">{formatCurrency(balanceSheet.liabilities.totalLiabilities, currency)}</span>
                </div>

                <div className="px-5 py-2 bg-slate-50 font-bold text-slate-700 uppercase text-[11px]">
                  Owner Capital &amp; Equity
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Opening Cash &amp; Bank Capital</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.equity.openingCapitalAndReserves, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Cumulative Net Profit</span>
                  <span className="font-mono font-bold text-emerald-700">{formatCurrency(balanceSheet.equity.cumulativeNetProfit, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Owner Handover Withdrawals (-)</span>
                  <span className="font-mono font-bold text-rose-700">-{formatCurrency(balanceSheet.equity.ownerHandoverWithdrawals, currency)}</span>
                </div>
                <div className="px-5 py-2.5 flex justify-between">
                  <span>Stock &amp; Opening Reserves Adjustment</span>
                  <span className="font-mono font-bold">{formatCurrency(balanceSheet.equity.retainedBalanceAdjustment, currency)}</span>
                </div>
                <div className="px-5 py-2.5 bg-slate-100 flex justify-between font-bold text-slate-900">
                  <span>TOTAL OWNER EQUITY</span>
                  <span className="font-mono">{formatCurrency(balanceSheet.equity.totalEquity, currency)}</span>
                </div>
                <div className="px-5 py-3 bg-blue-50 flex justify-between font-black text-blue-950 text-sm">
                  <span>TOTAL LIABILITIES + EQUITY</span>
                  <span className="font-mono">{formatCurrency(balanceSheet.totalLiabilitiesAndEquity, currency)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2b. TRIAL BALANCE (DEBIT / CREDIT AUDIT) */}
      {activeTab === 'trial_balance' && canViewProfitCost && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {isBn
                  ? 'ট্রায়াল ব্যালেন্স / রেওয়ামিল (Trial Balance Statement)'
                  : 'Trial Balance Statement (Debit & Credit Audit)'}
              </h3>
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'ক্যাশ, ব্যাংক, ইনভেন্টরি স্টক, বাকি-পাওনা, মূলধন, বিক্রি ও খরচের মোট ডেবিট এবং ক্রেডিট সমান আছে কিনা যাচাই করুন।'
                  : 'Verifies that total Debit balances equal total Credit balances across Cash, Banks, FIFO Stock, Receivables, Payables, Capital, Revenue, COGS & Expenses.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-semibold text-slate-600">
                {isBn ? 'তারিখ পর্যন্ত:' : 'As Of Date:'}
              </label>
              <input
                type="date"
                value={tbAsOfDate}
                onChange={(e) => setTbAsOfDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono font-semibold"
              />
              <button
                type="button"
                onClick={exportTrialBalancePdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={exportTrialBalanceExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          {/* KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="font-bold text-slate-500">
                {isBn ? 'মোট ডেবিট (Total Debit)' : 'Total Debit (DR)'}
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">
                {formatCurrency(trialBalance.totalDebit, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Assets · COGS · Expenses · Drawings
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="font-bold text-slate-500">
                {isBn ? 'মোট ক্রেডিট (Total Credit)' : 'Total Credit (CR)'}
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono text-blue-700">
                {formatCurrency(trialBalance.totalCredit, currency)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Liabilities · Capital · Reserves · Income
              </div>
            </div>

            <div
              className={`rounded-2xl border p-4 ${
                trialBalance.isBalanced
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-rose-50 border-rose-200'
              }`}
            >
              <div className="flex items-center justify-between font-bold text-slate-800">
                <span>{isBn ? 'ব্যালেন্স যাচাই' : 'Audit Balance Check'}</span>
                <CheckCircle2
                  className={`w-4 h-4 ${
                    trialBalance.isBalanced ? 'text-emerald-600' : 'text-rose-600'
                  }`}
                />
              </div>
              <div
                className={`mt-1.5 text-xl font-black font-mono ${
                  trialBalance.isBalanced ? 'text-emerald-800' : 'text-rose-800'
                }`}
              >
                {trialBalance.isBalanced
                  ? isBn
                    ? '১০০% সমান (DR = CR)'
                    : 'BALANCED (DR = CR)'
                  : `Diff: ${formatCurrency(trialBalance.difference, currency)}`}
              </div>
              <div className="text-[11px] text-slate-600 mt-1">
                Variance: {formatCurrency(trialBalance.difference, currency)}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="font-bold text-slate-500">
                {isBn ? 'সক্রিয় অ্যাকাউন্ট হেড' : 'Active Ledger Accounts'}
              </div>
              <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">
                {trialBalance.activeAccountCount}{' '}
                <span className="text-xs font-semibold text-slate-400">
                  / {trialBalance.rows.length}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Net P&amp;L:{' '}
                <span
                  className={`font-mono font-bold ${
                    trialBalance.netProfitLoss >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {trialBalance.netProfitLoss >= 0 ? '+' : ''}
                  {formatCurrency(trialBalance.netProfitLoss, currency)}
                </span>
              </div>
            </div>
          </div>

          {/* Group Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 text-xs">
            {trialBalance.groupSummaries.map((g) => (
              <button
                key={g.group}
                type="button"
                onClick={() =>
                  setTbGroupFilter((prev) => (prev === g.group ? 'all' : g.group))
                }
                className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                  tbGroupFilter === g.group
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{g.group}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded font-mono ${
                      tbGroupFilter === g.group
                        ? 'bg-white/15 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {g.accountCount}
                  </span>
                </div>
                <div className="mt-1.5 space-y-0.5 font-mono text-[11px]">
                  <div className="flex justify-between">
                    <span className={tbGroupFilter === g.group ? 'text-slate-300' : 'text-slate-500'}>
                      DR:
                    </span>
                    <span className="font-bold">{formatCurrency(g.debit, currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className={tbGroupFilter === g.group ? 'text-slate-300' : 'text-slate-500'}>
                      CR:
                    </span>
                    <span className="font-bold">{formatCurrency(g.credit, currency)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Trial Balance Ledger Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 bg-slate-50/70 border-b border-slate-100 flex flex-col md:flex-row gap-2.5 text-xs items-stretch md:items-center">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={tbSearch}
                  onChange={(e) => setTbSearch(e.target.value)}
                  placeholder="Search account code or ledger name..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl bg-white"
                />
              </div>
              <select
                value={tbGroupFilter}
                onChange={(e) => setTbGroupFilter(e.target.value as any)}
                className="px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
              >
                <option value="all">All Account Groups</option>
                <option value="Asset">Asset (1000s)</option>
                <option value="Liability">Liability (2000s)</option>
                <option value="Equity">Equity &amp; Reserves (3000s)</option>
                <option value="Income">Income / Revenue (4000s)</option>
                <option value="Expense">COGS &amp; Expenses (5000s)</option>
              </select>
              <button
                type="button"
                onClick={() => setTbHideZeroRows((v) => !v)}
                className={`px-3 py-2 rounded-xl border font-semibold cursor-pointer transition-colors ${
                  tbHideZeroRows
                    ? 'bg-blue-50 border-blue-200 text-blue-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {tbHideZeroRows
                  ? isBn
                    ? 'শূন্য ব্যালেন্স লুকানো'
                    : 'Non-Zero Only'
                  : isBn
                  ? 'সব অ্যাকাউন্ট দেখানো হচ্ছে'
                  : 'Showing All Accounts'}
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-900 text-white text-[11px] uppercase">
                    <th className="py-3 px-4 w-24">Code</th>
                    <th className="py-3 px-4">Account Head / General Ledger</th>
                    <th className="py-3 px-4 w-28">Group</th>
                    <th className="py-3 px-4 text-right w-40">Debit ({currency})</th>
                    <th className="py-3 px-4 text-right w-40">Credit ({currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleTrialBalanceRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-500">
                        No ledger accounts match the current filter.
                      </td>
                    </tr>
                  ) : (
                    visibleTrialBalanceRows.map((row) => (
                      <tr key={`${row.code}-${row.accountName}`} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-600">
                          {row.code}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900">{row.accountName}</div>
                          {row.note && (
                            <div className="text-[11px] text-slate-500">{row.note}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[10.5px] font-bold uppercase ${
                              row.accountGroup === 'Asset'
                                ? 'bg-blue-50 text-blue-700'
                                : row.accountGroup === 'Liability'
                                ? 'bg-rose-50 text-rose-700'
                                : row.accountGroup === 'Equity'
                                ? 'bg-purple-50 text-purple-700'
                                : row.accountGroup === 'Income'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {row.accountGroup}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900">
                          {row.debit > 0 ? formatCurrency(row.debit, currency) : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-blue-800">
                          {row.credit > 0 ? formatCurrency(row.credit, currency) : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  {(tbGroupFilter !== 'all' || tbSearch.trim() !== '') && (
                    <tr className="bg-slate-100 text-slate-800 font-bold border-t border-slate-200">
                      <td className="py-2.5 px-4" colSpan={3}>
                        FILTERED SUBTOTAL ({visibleTrialBalanceRows.length} accounts)
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        {formatCurrency(
                          visibleTrialBalanceRows.reduce((s, r) => s + r.debit, 0),
                          currency
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        {formatCurrency(
                          visibleTrialBalanceRows.reduce((s, r) => s + r.credit, 0),
                          currency
                        )}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-900 text-white font-black text-sm">
                    <td className="py-3.5 px-4" colSpan={3}>
                      GRAND TOTAL (AS OF {trialBalance.asOfDate}) ·{' '}
                      <span className={trialBalance.isBalanced ? 'text-emerald-300' : 'text-rose-300'}>
                        {trialBalance.isBalanced ? 'BALANCED (DR = CR)' : 'UNBALANCED'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-emerald-300">
                      {formatCurrency(trialBalance.totalDebit, currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-amber-300">
                      {formatCurrency(trialBalance.totalCredit, currency)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. DAY BOOK */}
      {activeTab === 'day_book' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Chronological Shop Day Book
              </h3>
              <p className="text-xs text-slate-500">
                Every sale, refund, purchase, due collection, expense, handover, bank transfer, settlement, and PDC event in one unified log.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="date"
                value={dbStartDate}
                onChange={(e) => setDbStartDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono font-semibold"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={dbEndDate}
                onChange={(e) => setDbEndDate(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl font-mono font-semibold"
              />
              <button
                type="button"
                onClick={() => {
                  setDbStartDate(todayIso);
                  setDbEndDate(todayIso);
                }}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 font-semibold cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={exportDayBookPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={exportDayBookExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5">
              <div className="font-bold text-emerald-800">Day Cash In (+)</div>
              <div className="text-lg font-black font-mono text-emerald-950 mt-1">
                +{formatCurrency(dayBookTotals.cashIn, currency)}
              </div>
            </div>
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5">
              <div className="font-bold text-rose-800">Day Cash Out (-)</div>
              <div className="text-lg font-black font-mono text-rose-950 mt-1">
                -{formatCurrency(dayBookTotals.cashOut, currency)}
              </div>
            </div>
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5">
              <div className="font-bold text-blue-800">Day Bank In (+)</div>
              <div className="text-lg font-black font-mono text-blue-950 mt-1">
                +{formatCurrency(dayBookTotals.bankIn, currency)}
              </div>
            </div>
            <div className="bg-slate-100 border border-slate-200 rounded-xl p-3.5">
              <div className="font-bold text-slate-700">Day Bank Out (-)</div>
              <div className="text-lg font-black font-mono text-slate-900 mt-1">
                -{formatCurrency(dayBookTotals.bankOut, currency)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 bg-slate-50/70 border-b border-slate-100 flex flex-col md:flex-row gap-2.5 text-xs">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={dbSearch}
                  onChange={(e) => setDbSearch(e.target.value)}
                  placeholder="Search voucher, customer/supplier, item, bank..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl bg-white"
                />
              </div>
              <select
                value={dbCategory}
                onChange={(e) => setDbCategory(e.target.value as any)}
                className="px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
              >
                {DAYBOOK_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                value={dbChannel}
                onChange={(e) => setDbChannel(e.target.value as any)}
                className="px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
              >
                <option value="all">All Channels</option>
                <option value="cash">Cash Movements Only</option>
                <option value="bank">Bank Movements Only</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Type &amp; Voucher</th>
                    <th className="py-2.5 px-3">Party &amp; Description</th>
                    <th className="py-2.5 px-3">Method / Bank</th>
                    <th className="py-2.5 px-3 text-right">Bill Value</th>
                    <th className="py-2.5 px-3 text-right">Cash (+/-)</th>
                    <th className="py-2.5 px-3 text-right">Bank (+/-)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleDayBookEntries.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        No Day Book entries match this period/filter.
                      </td>
                    </tr>
                  ) : (
                    visibleDayBookEntries.slice(0, 300).map((e) => (
                      <tr key={e.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {e.date}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{e.categoryLabel}</div>
                          <div className="text-[11px] font-mono text-slate-500">{e.voucherNo}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{e.partyName}</div>
                          <div className="text-[11px] text-slate-500">{e.description}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-700">{e.paymentMethod}</div>
                          {e.bankName && (
                            <div className="text-[10.5px] text-blue-700 font-semibold">{e.bankName}</div>
                          )}
                          {e.statusTag && (
                            <div className="text-[10px] text-amber-700 font-bold">{e.statusTag}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800">
                          {formatCurrency(e.billAmount, currency)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {e.cashIn > 0 && (
                            <span className="text-emerald-700">+{formatCurrency(e.cashIn, currency)}</span>
                          )}
                          {e.cashOut > 0 && (
                            <span className="text-rose-700">-{formatCurrency(e.cashOut, currency)}</span>
                          )}
                          {e.cashIn === 0 && e.cashOut === 0 && (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                          {e.bankIn > 0 && (
                            <span className="text-blue-700">+{formatCurrency(e.bankIn, currency)}</span>
                          )}
                          {e.bankOut > 0 && (
                            <span className="text-rose-700">-{formatCurrency(e.bankOut, currency)}</span>
                          )}
                          {e.bankIn === 0 && e.bankOut === 0 && (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. PARTY LEDGER STATEMENT */}
      {activeTab === 'party_ledger' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Party Ledger Statement (Customer &amp; Supplier Khata)
                </h3>
                <p className="text-xs text-slate-500">
                  View chronological invoices, purchases, payments, PDC cheques, and running receivable/payable balance for any party.
                </p>
              </div>
              {partyLedger && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={exportPartyLedgerPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-700" />
                    <span>PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportPartyLedgerExcel}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Excel</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-600 mb-1">Party Type</label>
                <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
                  {(['customer', 'supplier'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setPartyTypeFilter(t);
                        setSelectedPartyKey('');
                      }}
                      className={`py-1.5 rounded-lg font-bold capitalize cursor-pointer ${
                        partyTypeFilter === t
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {t}s ({t === 'customer' ? partyDirectory.customers.length : partyDirectory.suppliers.length})
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-600 mb-1">Filter Party Name/Phone</label>
                <input
                  type="text"
                  value={partySearch}
                  onChange={(e) => setPartySearch(e.target.value)}
                  placeholder="Type name or phone..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="md:col-span-3">
                <label className="block font-semibold text-slate-600 mb-1">Select Party *</label>
                <select
                  value={activeParty?.key || ''}
                  onChange={(e) => setSelectedPartyKey(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
                >
                  {filteredPartyOptions.length === 0 ? (
                    <option value="">No matching party</option>
                  ) : (
                    filteredPartyOptions.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name} {p.phone ? `(${p.phone})` : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="md:col-span-3 flex items-center gap-1.5">
                <input
                  type="date"
                  value={plStartDate}
                  onChange={(e) => setPlStartDate(e.target.value)}
                  className="w-full px-2 py-2 border border-slate-200 rounded-xl font-mono"
                />
                <input
                  type="date"
                  value={plEndDate}
                  onChange={(e) => setPlEndDate(e.target.value)}
                  className="w-full px-2 py-2 border border-slate-200 rounded-xl font-mono"
                />
              </div>
            </div>
          </div>

          {partyLedger ? (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-slate-500 font-semibold">Total Debits</div>
                  <div className="text-lg font-black font-mono text-slate-900 mt-1">
                    {formatCurrency(partyLedger.totalDebits, currency)}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-3.5">
                  <div className="text-slate-500 font-semibold">Total Credits</div>
                  <div className="text-lg font-black font-mono text-slate-900 mt-1">
                    {formatCurrency(partyLedger.totalCredits, currency)}
                  </div>
                </div>
                <div className="bg-blue-50 border border-blue-200 rounded-xl p-3.5">
                  <div className="text-blue-900 font-bold">
                    {partyLedger.party.partyType === 'customer'
                      ? 'Closing Net Receivable'
                      : 'Closing Net Payable'}
                  </div>
                  <div className="text-lg font-black font-mono text-blue-950 mt-1">
                    {formatCurrency(partyLedger.closingBalance, currency)}
                  </div>
                </div>
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5">
                  <div className="text-amber-900 font-bold">Pending PDC Cheques</div>
                  <div className="text-lg font-black font-mono text-amber-950 mt-1">
                    {formatCurrency(partyLedger.pendingPdcAmount, currency)}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Voucher #</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3">Description &amp; Method</th>
                        <th className="py-2.5 px-3 text-right">Debit</th>
                        <th className="py-2.5 px-3 text-right">Credit</th>
                        <th className="py-2.5 px-4 text-right">Running Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {partyLedger.lines.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-500">
                            No transactions recorded for this party yet.
                          </td>
                        </tr>
                      ) : (
                        partyLedger.lines.map((line) => (
                          <tr key={line.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                              {line.date}
                            </td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-800">
                              {line.voucherNo}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-700">
                              {line.type}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="text-slate-900">{line.description}</div>
                              <div className="text-[11px] text-slate-500">
                                {line.paymentMethod}
                                {line.statusTag ? ` · ${line.statusTag}` : ''}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                              {line.debit > 0 ? formatCurrency(line.debit, currency) : '-'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700">
                              {line.credit > 0 ? formatCurrency(line.credit, currency) : '-'}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-blue-900">
                              {formatCurrency(line.runningBalance, currency)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
              Select a customer or supplier above to generate their full Party Ledger Statement.
            </div>
          )}
        </div>
      )}

      {/* 5. INVENTORY VALUATION & DEAD STOCK REPORT */}
      {activeTab === 'inventory_valuation' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Multi-Godown Inventory Valuation &amp; Dead Stock Report
              </h3>
              <p className="text-xs text-slate-500">
                Live Showroom &amp; Godown FIFO cost valuation, retail potential, low stock, and slow/non-moving aging analysis.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="font-semibold text-slate-600">Dead Stock Idle ≥</label>
              <select
                value={deadDaysThreshold}
                onChange={(e) => setDeadDaysThreshold(Number(e.target.value))}
                className="px-2.5 py-1.5 border border-slate-200 rounded-xl bg-white font-semibold"
              >
                <option value={30}>30 Days</option>
                <option value={60}>60 Days</option>
                <option value={90}>90 Days</option>
                <option value={120}>120 Days</option>
              </select>
              <button
                type="button"
                onClick={exportInvValPdf}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={exportInvValExcel}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          {/* Location-Wise Stock Valuation Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {inventoryReport.locationSummaries.map((loc) => (
              <div key={loc.locationId} className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="flex items-center justify-between font-bold text-slate-800">
                  <span>{loc.locationName}</span>
                  <Package className="w-4 h-4 text-blue-600" />
                </div>
                <div className="mt-1.5 text-lg font-black font-mono text-slate-900">
                  {canViewProfitCost
                    ? formatCurrency(loc.fifoCostValue, currency)
                    : `${loc.totalUnits} pcs`}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {loc.skuCount} SKUs · {loc.totalUnits} units · Retail:{' '}
                  {formatCurrency(loc.retailValue, currency)}
                </div>
              </div>
            ))}
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-4">
              <div className="flex items-center justify-between font-bold text-rose-900">
                <span>Dead Stock ({inventoryReport.deadStockSkuCount} SKUs)</span>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
              </div>
              <div className="mt-1.5 text-lg font-black font-mono text-rose-950">
                {canViewProfitCost
                  ? formatCurrency(inventoryReport.deadStockLockedCapital, currency)
                  : `${inventoryReport.deadStockSkuCount} items`}
              </div>
              <div className="mt-1 text-[11px] text-rose-800">
                Low Stock: {inventoryReport.lowStockSkuCount} · Out of Stock: {inventoryReport.outOfStockSkuCount}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 bg-slate-50/70 border-b border-slate-100 flex flex-col sm:flex-row gap-2.5 text-xs">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder="Search product, brand, category..."
                  className="w-full pl-9 pr-3 py-2 border border-slate-200 rounded-xl bg-white"
                />
              </div>
              <select
                value={invHealthFilter}
                onChange={(e) => setInvHealthFilter(e.target.value as any)}
                className="px-3 py-2 border border-slate-200 rounded-xl bg-white font-semibold"
              >
                <option value="all">All Stock Health ({inventoryReport.items.length})</option>
                <option value="dead_stock">Dead Stock ({inventoryReport.deadStockSkuCount})</option>
                <option value="slow_moving">Slow Moving</option>
                <option value="low_stock">Low Stock ({inventoryReport.lowStockSkuCount})</option>
                <option value="out_of_stock">Out of Stock ({inventoryReport.outOfStockSkuCount})</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase">
                    <th className="py-2.5 px-3">Product &amp; Category</th>
                    <th className="py-2.5 px-3 text-right">Showroom</th>
                    <th className="py-2.5 px-3 text-right">Godowns</th>
                    <th className="py-2.5 px-3 text-right">Total Qty</th>
                    {canViewProfitCost && <th className="py-2.5 px-3 text-right">FIFO Cost Val</th>}
                    <th className="py-2.5 px-3 text-right">Retail Value</th>
                    <th className="py-2.5 px-3 text-right">Sold / Idle Days</th>
                    <th className="py-2.5 px-3">Health</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleInventoryRows.slice(0, 300).map((row) => (
                    <tr key={row.productId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">
                          {row.productName}
                          {row.isConsignment && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-purple-100 text-purple-800 text-[10px]">
                              Consignment
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {row.brand} · {row.category}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">{row.mainShowroomQty}</td>
                      <td className="py-2.5 px-3 text-right font-mono">{row.godownQtyTotal}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">{row.stockQty}</td>
                      {canViewProfitCost && (
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900">
                          {formatCurrency(row.fifoCostValue, currency)}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-right font-mono text-blue-800">
                        {formatCurrency(row.retailValue, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        <div>{row.unitsSoldTotal} sold</div>
                        <div className="text-[11px] text-slate-500">{row.daysIdle}d idle</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[10.5px] font-bold uppercase ${
                            row.stockHealth === 'dead_stock'
                              ? 'bg-rose-100 text-rose-800'
                              : row.stockHealth === 'slow_moving'
                              ? 'bg-amber-100 text-amber-800'
                              : row.stockHealth === 'low_stock'
                              ? 'bg-orange-100 text-orange-800'
                              : row.stockHealth === 'out_of_stock'
                              ? 'bg-slate-200 text-slate-700'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.stockHealth.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
