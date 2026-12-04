import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Briefcase,
  Calendar,
  Check,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Landmark,
  Link2,
  MapPin,
  Phone,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Unlink,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AgentCommissionType,
  AgentHandoverRecord,
  BankAccount,
  FieldAgent,
  Invoice,
  ShopSettings,
} from '../types';
import { Language } from '../utils/i18n';
import {
  calculateAgentPerformanceReport,
  extractLocalDateString,
  formatIsoLocalDate,
} from '../utils/calculations';
import {
  formatCurrency,
  formatDateTime,
  getShopCountryLabels,
  sanitizePdfText,
} from '../utils/helpers';
import {
  findDuplicateFieldAgent,
  generateCollisionFreeId,
} from '../utils/dedupe';
import { exportWorkbookToExcel } from '../utils/excelExport';

async function loadLogoAsDataUrl(logoUrl?: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  const src = logoUrl && logoUrl.trim() ? logoUrl.trim() : '/logo.jpg';

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      const timeoutId = window.setTimeout(() => {
        resolve(
          src.startsWith('data:image/png') || src.startsWith('data:image/jpeg')
            ? src
            : null
        );
      }, 2000);
      img.onload = () => {
        window.clearTimeout(timeoutId);
        try {
          const canvas = document.createElement('canvas');
          const size = 240;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(src.startsWith('data:image/') ? src : null);
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, size, size);
          const scale = Math.min(
            size / (img.naturalWidth || size),
            size / (img.naturalHeight || size)
          );
          const w = (img.naturalWidth || size) * scale;
          const h = (img.naturalHeight || size) * scale;
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(src.startsWith('data:image/') ? src : null);
        }
      };
      img.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(src.startsWith('data:image/') ? src : null);
      };
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

const addDaysToIso = (isoDate: string, days: number): string => {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return formatIsoLocalDate(new Date());
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + days);
  return formatIsoLocalDate(d);
};

interface FieldSaleAgentsViewProps {
  fieldAgents: FieldAgent[];
  invoices: Invoice[];
  agentHandovers?: AgentHandoverRecord[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  language?: Language;
  onSaveAgent: (agent: FieldAgent) => Promise<void> | void;
  onDeleteAgent: (agentId: string) => Promise<void> | void;
  onSaveAgentHandover?: (handover: AgentHandoverRecord) => Promise<void> | void;
  onDeleteAgentHandover?: (handoverId: string) => Promise<void> | void;
  onAssignInvoiceAgent: (invoice: Invoice, agent: FieldAgent | null) => Promise<void> | void;
  onViewInvoice: (invoice: Invoice) => void;
  onStartNewSaleForAgent?: (agentId: string) => void;
  canDeleteRecords?: boolean;
}

type PeriodPreset = 'this_month' | 'today' | 'last_30' | 'all_time' | 'custom';

export const FieldSaleAgentsView: React.FC<FieldSaleAgentsViewProps> = ({
  fieldAgents = [],
  invoices = [],
  agentHandovers = [],
  bankAccounts = [],
  settings,
  language = 'en',
  onSaveAgent,
  onDeleteAgent,
  onSaveAgentHandover,
  onDeleteAgentHandover,
  onAssignInvoiceAgent,
  onViewInvoice,
  onStartNewSaleForAgent,
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const currency = settings.currency || 'BHD';
  const todayIso = useMemo(() => formatIsoLocalDate(new Date()), []);

  // Period filter state
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('this_month');
  const [customStartDate, setCustomStartDate] = useState<string>(
    () => `${todayIso.slice(0, 8)}01`
  );
  const [customEndDate, setCustomEndDate] = useState<string>(() => todayIso);

  const { activeStartDate, activeEndDate, periodLabel } = useMemo(() => {
    if (periodPreset === 'today') {
      return {
        activeStartDate: todayIso,
        activeEndDate: todayIso,
        periodLabel: isBn ? `আজ (${todayIso})` : `Today (${todayIso})`,
      };
    }
    if (periodPreset === 'last_30') {
      const start = addDaysToIso(todayIso, -29);
      return {
        activeStartDate: start,
        activeEndDate: todayIso,
        periodLabel: isBn ? `গত ৩০ দিন (${start} - ${todayIso})` : `Last 30 Days (${start} to ${todayIso})`,
      };
    }
    if (periodPreset === 'all_time') {
      return {
        activeStartDate: '',
        activeEndDate: '',
        periodLabel: isBn ? 'সর্বমোট (সব তারিখ)' : 'All Time',
      };
    }
    if (periodPreset === 'custom') {
      const s = customStartDate && customEndDate && customStartDate > customEndDate ? customEndDate : customStartDate;
      const e = customStartDate && customEndDate && customStartDate > customEndDate ? customStartDate : customEndDate;
      return {
        activeStartDate: s,
        activeEndDate: e,
        periodLabel: s && e ? `${s} to ${e}` : isBn ? 'কাস্টম তারিখ' : 'Custom Range',
      };
    }
    // this_month
    const monthStart = `${todayIso.slice(0, 8)}01`;
    return {
      activeStartDate: monthStart,
      activeEndDate: todayIso,
      periodLabel: isBn ? `চলতি মাস (${monthStart} - ${todayIso})` : `This Month (${monthStart} to ${todayIso})`,
    };
  }, [periodPreset, todayIso, customStartDate, customEndDate, isBn]);

  // Directory filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [historySearch, setHistorySearch] = useState('');

  // Add/Edit Agent Modal state
  const [isAgentModalOpen, setIsAgentModalOpen] = useState(false);
  const [editingAgent, setEditingAgent] = useState<FieldAgent | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formCprOrId, setFormCprOrId] = useState('');
  const [formRoleTitle, setFormRoleTitle] = useState('Field Sale Agent');
  const [formAreaOrRoute, setFormAreaOrRoute] = useState('');
  const [formJoinedDate, setFormJoinedDate] = useState(todayIso);
  const [formStatus, setFormStatus] = useState<'active' | 'inactive'>('active');
  const [formSalaryEnabled, setFormSalaryEnabled] = useState(false);
  const [formBaseSalary, setFormBaseSalary] = useState('');
  const [formCommissionEnabled, setFormCommissionEnabled] = useState(false);
  const [formCommissionType, setFormCommissionType] = useState<AgentCommissionType>('profit_target');
  const [formCommissionTargetAmount, setFormCommissionTargetAmount] = useState('10');
  const [formCommissionRate, setFormCommissionRate] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [isSavingAgent, setIsSavingAgent] = useState(false);
  // History mode & sub-tabs
  const [activeSubView, setActiveSubView] = useState<'directory' | 'handovers'>('directory');
  const [historyViewMode, setHistoryViewMode] = useState<'invoices' | 'items' | 'handovers'>('items');

  // Handover filters
  const [handoverSearch, setHandoverSearch] = useState('');
  const [handoverDestFilter, setHandoverDestFilter] = useState<'all' | 'cash_drawer' | 'bank'>('all');
  const [handoverAgentFilter, setHandoverAgentFilter] = useState<string>('all');

  // Delete Agent Confirm Modal state
  const [deleteTargetAgent, setDeleteTargetAgent] = useState<FieldAgent | null>(null);
  const [isDeletingAgent, setIsDeletingAgent] = useState(false);

  // Handover Cash Modal state
  const [isHandoverModalOpen, setIsHandoverModalOpen] = useState(false);
  const [editingHandover, setEditingHandover] = useState<AgentHandoverRecord | null>(null);
  const [handoverAgentId, setHandoverAgentId] = useState('');
  const [handoverDate, setHandoverDate] = useState(todayIso);
  const [handoverAmount, setHandoverAmount] = useState('');
  const [handoverDestination, setHandoverDestination] = useState<'cash_drawer' | 'bank'>('cash_drawer');
  const [handoverBankAccountId, setHandoverBankAccountId] = useState('');
  const [handoverReferenceNo, setHandoverReferenceNo] = useState('');
  const [handoverRecordedBy, setHandoverRecordedBy] = useState('Counter / Admin');
  const [handoverNote, setHandoverNote] = useState('');
  const [handoverError, setHandoverError] = useState('');
  const [isSavingHandover, setIsSavingHandover] = useState(false);
  const [deleteTargetHandover, setDeleteTargetHandover] = useState<AgentHandoverRecord | null>(null);
  const [isDeletingHandover, setIsDeletingHandover] = useState(false);

  // Assign Existing Invoices Modal state
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assignSearch, setAssignSearch] = useState('');
  const [assignShowAllInvoices, setAssignShowAllInvoices] = useState(false);
  const [assignBusyInvoiceId, setAssignBusyInvoiceId] = useState<string | null>(null);

  // PDF Export state
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((b) => b && b.status !== 'inactive'),
    [bankAccounts]
  );

  // Compute full performance report + live Hand Cash for active period
  const report = useMemo(
    () =>
      calculateAgentPerformanceReport({
        fieldAgents,
        invoices,
        agentHandovers,
        startDate: activeStartDate,
        endDate: activeEndDate,
      }),
    [fieldAgents, invoices, agentHandovers, activeStartDate, activeEndDate]
  );

  const filteredHandovers = useMemo(() => {
    const q = handoverSearch.trim().toLowerCase();
    return report.allHandoversInPeriod.filter((h) => {
      if (handoverDestFilter !== 'all' && h.destination !== handoverDestFilter) return false;
      if (handoverAgentFilter !== 'all' && h.agentId !== handoverAgentFilter) return false;
      if (!q) return true;
      return (
        h.id.toLowerCase().includes(q) ||
        (h.agentName || '').toLowerCase().includes(q) ||
        (h.bankName || '').toLowerCase().includes(q) ||
        (h.referenceNo || '').toLowerCase().includes(q) ||
        (h.note || '').toLowerCase().includes(q) ||
        (h.recordedBy || '').toLowerCase().includes(q)
      );
    });
  }, [report.allHandoversInPeriod, handoverSearch, handoverDestFilter, handoverAgentFilter]);

  // Filtered directory rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return report.rows.filter((row) => {
      if (statusFilter !== 'all' && row.agent.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.agent.name.toLowerCase().includes(q) ||
        (row.agent.phone || '').toLowerCase().includes(q) ||
        (row.agent.roleTitle || '').toLowerCase().includes(q) ||
        (row.agent.areaOrRoute || '').toLowerCase().includes(q) ||
        (row.agent.cprOrId || '').toLowerCase().includes(q)
      );
    });
  }, [report.rows, statusFilter, searchQuery]);

  // Selected agent row (falls back to first visible row)
  const selectedRow = useMemo(() => {
    if (selectedAgentId) {
      const exact = report.rows.find((r) => r.agent.id === selectedAgentId);
      if (exact) return exact;
    }
    return filteredRows[0] || report.rows[0] || null;
  }, [report.rows, filteredRows, selectedAgentId]);

  // Filtered sale history (by invoice) for selected agent
  const selectedAgentSales = useMemo(() => {
    if (!selectedRow) return [];
    const q = historySearch.trim().toLowerCase();
    if (!q) return selectedRow.sales;
    return selectedRow.sales.filter(
      (s) =>
        s.invoice.id.toLowerCase().includes(q) ||
        (s.invoice.customerName || '').toLowerCase().includes(q) ||
        (s.invoice.customerPhone || '').toLowerCase().includes(q) ||
        (s.invoice.items || []).some((it) =>
          (it.productName || '').toLowerCase().includes(q)
        )
    );
  }, [selectedRow, historySearch]);

  // Filtered item-wise breakdown for selected agent
  const selectedAgentItems = useMemo(() => {
    if (!selectedRow) return [];
    const q = historySearch.trim().toLowerCase();
    if (!q) return selectedRow.itemBreakdown;
    return selectedRow.itemBreakdown.filter(
      (it) =>
        it.invoiceId.toLowerCase().includes(q) ||
        it.productName.toLowerCase().includes(q) ||
        (it.customerName || '').toLowerCase().includes(q) ||
        (it.category || '').toLowerCase().includes(q)
    );
  }, [selectedRow, historySearch]);

  // Invoices eligible for assignment in modal
  const assignableInvoices = useMemo(() => {
    const q = assignSearch.trim().toLowerCase();
    return [...invoices]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .filter((inv) => {
        if (!assignShowAllInvoices && inv.agentId) return false;
        if (!q) return true;
        return (
          inv.id.toLowerCase().includes(q) ||
          (inv.customerName || '').toLowerCase().includes(q) ||
          (inv.customerPhone || '').toLowerCase().includes(q) ||
          (inv.agentName || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 60);
  }, [invoices, assignSearch, assignShowAllInvoices]);

  const openAddAgentModal = () => {
    setEditingAgent(null);
    setFormName('');
    setFormPhone('');
    setFormEmail('');
    setFormCprOrId('');
    setFormRoleTitle('Field Sale Agent');
    setFormAreaOrRoute('');
    setFormJoinedDate(todayIso);
    setFormStatus('active');
    setFormSalaryEnabled(false);
    setFormBaseSalary('');
    setFormCommissionEnabled(false);
    setFormCommissionType('profit_target');
    setFormCommissionTargetAmount('10');
    setFormCommissionRate('');
    setFormNotes('');
    setFormError('');
    setIsAgentModalOpen(true);
  };

  const openEditAgentModal = (agent: FieldAgent) => {
    setEditingAgent(agent);
    setFormName(agent.name || '');
    setFormPhone(agent.phone || '');
    setFormEmail(agent.email || '');
    setFormCprOrId(agent.cprOrId || '');
    setFormRoleTitle(agent.roleTitle || 'Field Sale Agent');
    setFormAreaOrRoute(agent.areaOrRoute || '');
    setFormJoinedDate(agent.joinedDate || todayIso);
    setFormStatus(agent.status || 'active');
    setFormSalaryEnabled(Boolean(agent.salaryEnabled));
    setFormBaseSalary(
      agent.salaryEnabled && typeof agent.baseSalary === 'number' && agent.baseSalary > 0
        ? String(agent.baseSalary)
        : ''
    );
    setFormCommissionEnabled(Boolean(agent.commissionEnabled));
    setFormCommissionType(
      agent.commissionType === 'fixed_per_sale' ||
        agent.commissionType === 'percentage' ||
        agent.commissionType === 'profit_percentage' ||
        agent.commissionType === 'profit_target'
        ? agent.commissionType
        : 'profit_target'
    );
    setFormCommissionTargetAmount(
      typeof agent.commissionTargetAmount === 'number' && agent.commissionTargetAmount > 0
        ? String(agent.commissionTargetAmount)
        : '10'
    );
    setFormCommissionRate(
      agent.commissionEnabled && typeof agent.commissionRate === 'number' && agent.commissionRate > 0
        ? String(agent.commissionRate)
        : ''
    );
    setFormNotes(agent.notes || '');
    setFormError('');
    setIsAgentModalOpen(true);
  };

  const handleSaveAgentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formName.trim();
    if (!cleanName) {
      setFormError(isBn ? 'অনুগ্রহ করে স্টাফ বা এজেন্টের নাম লিখুন।' : 'Please enter staff / agent name.');
      return;
    }

    const parsedSalary = formSalaryEnabled ? Math.max(0, Number(formBaseSalary) || 0) : 0;
    const parsedCommRate = formCommissionEnabled ? Math.max(0, Number(formCommissionRate) || 0) : 0;
    const parsedTargetAmount =
      formCommissionEnabled && formCommissionType === 'profit_target'
        ? Math.max(0, Number(formCommissionTargetAmount) || 0)
        : 0;

    if (formSalaryEnabled && (isNaN(Number(formBaseSalary)) || parsedSalary <= 0)) {
      setFormError(
        isBn
          ? 'বেতন চালু করলে ০-এর বেশি বেতন পরিমাণ লিখুন, অথবা বেতন অপশন বন্ধ রাখুন।'
          : 'Enter a base salary greater than 0, or turn off the optional salary toggle.'
      );
      return;
    }

    if (
      formCommissionEnabled &&
      formCommissionType === 'profit_target' &&
      (isNaN(Number(formCommissionTargetAmount)) || parsedTargetAmount <= 0)
    ) {
      setFormError(
        isBn
          ? 'লাভের টার্গেট পরিমাণ ০-এর বেশি লিখুন (যেমন: 10)।'
          : 'Enter a custom Profit Target amount greater than 0 (e.g. 10).'
      );
      return;
    }

    if (formCommissionEnabled && (isNaN(Number(formCommissionRate)) || parsedCommRate <= 0)) {
      setFormError(
        isBn
          ? 'কমিশন চালু করলে ০-এর বেশি কমিশন পরিমাণ/হার লিখুন, অথবা কমিশন অপশন বন্ধ রাখুন।'
          : 'Enter a commission rate/reward greater than 0, or turn off the optional commission toggle.'
      );
      return;
    }

    if (isSavingAgent) return;

    const duplicateAgent = findDuplicateFieldAgent(
      cleanName,
      formPhone,
      fieldAgents,
      editingAgent?.id
    );
    if (duplicateAgent) {
      setFormError(
        isBn
          ? `এই নাম বা ফোন নম্বর (${duplicateAgent.name}${duplicateAgent.phone ? ' - ' + duplicateAgent.phone : ''}) দিয়ে ইতিমধ্যেই একজন স্টাফ/এজেন্ট যুক্ত আছেন। ডুপ্লিকেট এন্ট্রি অনুমোদিত নয়।`
          : `An agent/staff member already exists with matching phone or name ("${duplicateAgent.name}"${duplicateAgent.phone ? ` - ${duplicateAgent.phone}` : ''}). Duplicate agents are not allowed.`
      );
      return;
    }

    setFormError('');
    setIsSavingAgent(true);
    try {
      const nowIso = new Date().toISOString();
      const agentRecord: FieldAgent = {
        id:
          editingAgent?.id ||
          generateCollisionFreeId(
            'AGT',
            fieldAgents.map((a) => a.id)
          ),
        name: cleanName,
        ...(formPhone.trim() ? { phone: formPhone.trim() } : {}),
        ...(formEmail.trim() ? { email: formEmail.trim() } : {}),
        ...(formCprOrId.trim() ? { cprOrId: formCprOrId.trim() } : {}),
        roleTitle: formRoleTitle.trim() || 'Field Sale Agent',
        ...(formAreaOrRoute.trim() ? { areaOrRoute: formAreaOrRoute.trim() } : {}),
        salaryEnabled: formSalaryEnabled,
        baseSalary: +parsedSalary.toFixed(3),
        commissionEnabled: formCommissionEnabled,
        commissionType: formCommissionEnabled ? formCommissionType : 'none',
        commissionRate: +parsedCommRate.toFixed(3),
        ...(formCommissionEnabled && formCommissionType === 'profit_target'
          ? { commissionTargetAmount: +parsedTargetAmount.toFixed(3) }
          : {}),
        status: formStatus,
        joinedDate: formJoinedDate || todayIso,
        ...(formNotes.trim() ? { notes: formNotes.trim() } : {}),
        createdAt: editingAgent?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSaveAgent(agentRecord);
      setSelectedAgentId(agentRecord.id);
      setIsAgentModalOpen(false);
    } finally {
      setIsSavingAgent(false);
    }
  };

  const handleConfirmDeleteAgent = async () => {
    if (!deleteTargetAgent) return;
    setIsDeletingAgent(true);
    try {
      const deletingId = deleteTargetAgent.id;
      await onDeleteAgent(deletingId);
      if (selectedAgentId === deletingId) {
        setSelectedAgentId('');
      }
      setDeleteTargetAgent(null);
    } finally {
      setIsDeletingAgent(false);
    }
  };

  const handleAssignOrUnassignInvoice = async (invoice: Invoice, agent: FieldAgent | null) => {
    setAssignBusyInvoiceId(invoice.id);
    try {
      await onAssignInvoiceAgent(invoice, agent);
    } finally {
      setAssignBusyInvoiceId(null);
    }
  };

  // Handover Modal & CRUD Handlers
  const openHandoverModal = (
    preferredAgentId?: string,
    existing?: AgentHandoverRecord
  ) => {
    const defaultBank =
      activeBankAccounts.find((b) => b.isDefault) || activeBankAccounts[0] || null;
    if (existing) {
      setEditingHandover(existing);
      setHandoverAgentId(existing.agentId);
      setHandoverDate(extractLocalDateString(existing.date) || todayIso);
      setHandoverAmount(String(existing.amount || ''));
      setHandoverDestination(existing.destination);
      setHandoverBankAccountId(existing.bankAccountId || defaultBank?.id || '');
      setHandoverReferenceNo(existing.referenceNo || '');
      setHandoverRecordedBy(existing.recordedBy || 'Counter / Admin');
      setHandoverNote(existing.note || '');
      setHandoverError('');
      setIsHandoverModalOpen(true);
      return;
    }

    const chosenId =
      preferredAgentId ||
      selectedRow?.agent.id ||
      report.rows.find((r) => r.handCashBalance > 0)?.agent.id ||
      fieldAgents[0]?.id ||
      '';
    const chosenRow = report.rows.find((r) => r.agent.id === chosenId);
    const suggestedAmt =
      chosenRow && chosenRow.handCashBalance > 0
        ? chosenRow.handCashBalance.toFixed(3)
        : '';

    setEditingHandover(null);
    setHandoverAgentId(chosenId);
    setHandoverDate(todayIso);
    setHandoverAmount(suggestedAmt);
    setHandoverDestination('cash_drawer');
    setHandoverBankAccountId(defaultBank?.id || '');
    setHandoverReferenceNo('');
    setHandoverRecordedBy('Counter / Admin');
    setHandoverNote('');
    setHandoverError('');
    setIsHandoverModalOpen(true);
  };

  const handleSaveHandoverSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveAgentHandover || isSavingHandover) return;

    const agent = fieldAgents.find((a) => a.id === handoverAgentId);
    if (!agent) {
      setHandoverError(
        isBn ? 'অনুগ্রহ করে একজন এজেন্ট বা স্টাফ নির্বাচন করুন।' : 'Please select an agent or staff member.'
      );
      return;
    }

    const amt = parseFloat(handoverAmount);
    if (isNaN(amt) || amt <= 0) {
      setHandoverError(
        isBn ? 'সঠিক হ্যান্ডওভার পরিমাণ (০-এর বেশি) লিখুন।' : 'Enter a valid handover amount greater than 0.'
      );
      return;
    }

    const pickedBank =
      handoverDestination === 'bank'
        ? activeBankAccounts.find((b) => b.id === handoverBankAccountId) ||
          bankAccounts.find((b) => b.id === handoverBankAccountId) ||
          null
        : null;

    if (
      handoverDestination === 'bank' &&
      activeBankAccounts.length > 0 &&
      !pickedBank
    ) {
      setHandoverError(
        isBn ? 'অনুগ্রহ করে কোন ব্যাংকে জমা দেবেন তা নির্বাচন করুন।' : 'Please select the destination Bank Account.'
      );
      return;
    }

    setHandoverError('');
    setIsSavingHandover(true);
    try {
      const nowIso = new Date().toISOString();
      const record: AgentHandoverRecord = {
        id:
          editingHandover?.id ||
          generateCollisionFreeId(
            'HOV',
            agentHandovers.map((h) => h.id)
          ),
        agentId: agent.id,
        agentName: agent.name,
        date: handoverDate || todayIso,
        amount: +amt.toFixed(3),
        destination: handoverDestination,
        ...(handoverDestination === 'bank' && pickedBank
          ? {
              bankAccountId: pickedBank.id,
              bankName: `${pickedBank.bankName}${pickedBank.accountName ? ` (${pickedBank.accountName})` : ''}`,
            }
          : handoverDestination === 'bank'
          ? { bankName: 'Shop Bank Account' }
          : {}),
        ...(handoverReferenceNo.trim() ? { referenceNo: handoverReferenceNo.trim() } : {}),
        ...(handoverRecordedBy.trim() ? { recordedBy: handoverRecordedBy.trim() } : {}),
        ...(handoverNote.trim() ? { note: handoverNote.trim() } : {}),
        createdAt: editingHandover?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      await onSaveAgentHandover(record);
      setIsHandoverModalOpen(false);
      setEditingHandover(null);
    } finally {
      setIsSavingHandover(false);
    }
  };

  const handleConfirmDeleteHandover = async () => {
    if (!deleteTargetHandover || !onDeleteAgentHandover || isDeletingHandover) return;
    setIsDeletingHandover(true);
    try {
      await onDeleteAgentHandover(deleteTargetHandover.id);
      setDeleteTargetHandover(null);
    } finally {
      setIsDeletingHandover(false);
    }
  };

  // Helper to format compensation rule label cleanly
  const formatSalaryLabel = (agent: FieldAgent): string => {
    if (!agent.salaryEnabled || !(agent.baseSalary && agent.baseSalary > 0)) {
      return isBn ? 'ঐচ্ছিক (চালু নেই)' : 'Optional (Off)';
    }
    return formatCurrency(agent.baseSalary, currency);
  };

  const formatCommissionRuleLabel = (agent: FieldAgent): string => {
    if (!agent.commissionEnabled || agent.commissionType === 'none' || !(agent.commissionRate && agent.commissionRate > 0)) {
      return isBn ? 'ঐচ্ছিক (চালু নেই)' : 'Optional (Off)';
    }
    if (agent.commissionType === 'profit_target') {
      const target = agent.commissionTargetAmount || 0;
      return isBn
        ? `প্রতি ${formatCurrency(target, currency)} লাভে ${formatCurrency(agent.commissionRate, currency)}`
        : `Every ${formatCurrency(target, currency)} Profit -> ${formatCurrency(agent.commissionRate, currency)}`;
    }
    if (agent.commissionType === 'profit_percentage') {
      return `${agent.commissionRate}% ${isBn ? 'লাভের উপর' : 'of Net Profit'}`;
    }
    if (agent.commissionType === 'percentage') {
      return `${agent.commissionRate}% ${isBn ? 'বিক্রয়ের উপর' : 'of Sale'}`;
    }
    return `${formatCurrency(agent.commissionRate, currency)} / ${isBn ? 'বিল' : 'bill'}`;
  };

  // PDF Export 1: Individual Staff / Field Agent Detailed Statement & Item-Wise Commission Breakdown
  const handleDownloadAgentPdf = async (row: NonNullable<typeof selectedRow>) => {
    setIsExportingPdf(true);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 12;
      const contentWidth = pageWidth - margin * 2;
      const clean = sanitizePdfText;
      const logoDataUrl = await loadLogoAsDataUrl(settings.logoUrl);

      // Navy Banner Header + Gold Accent Rule
      const bannerH = 38;
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, bannerH, 'F');
      doc.setFillColor(245, 158, 11);
      doc.rect(0, bannerH, pageWidth, 1.1, 'F');

      let infoX = margin;
      if (logoDataUrl) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(margin, 6, 26, 26, 2.5, 2.5, 'F');
          doc.addImage(logoDataUrl, 'PNG', margin + 1, 7, 24, 24);
          infoX = margin + 30;
        } catch {
          infoX = margin;
        }
      }

      const shopTitle = clean(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase();
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.text(shopTitle.slice(0, 36), infoX, 12.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(203, 213, 225);
      const countryLabels = getShopCountryLabels(settings);
      const regParts: string[] = [];
      if (settings.crNumber) regParts.push(`${countryLabels.regShort}: ${clean(settings.crNumber)}`);
      if (settings.enableVat && settings.vatAccountNumber) {
        regParts.push(`${countryLabels.taxShort}: ${clean(settings.vatAccountNumber)}`);
      }
      if (settings.phone) regParts.push(`Tel: ${clean(settings.phone)}`);
      doc.text(clean(regParts.join('  |  ')) || 'Authorized Shop Management', infoX, 18.5);

      const cleanAddress = clean(settings.address);
      if (cleanAddress) {
        const addrLines = doc.splitTextToSize(cleanAddress, pageWidth - infoX - 66);
        addrLines.slice(0, 2).forEach((line: string, idx: number) => {
          doc.text(line, infoX, 23.8 + idx * 4.2);
        });
      }
      const cleanEmail = clean(settings.email);
      if (cleanEmail) {
        doc.text(`Email: ${cleanEmail}`, infoX, 32.8);
      }

      // Right Badge
      doc.setTextColor(251, 191, 36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11.5);
      doc.text('FIELD AGENT REPORT', pageWidth - margin, 12.5, { align: 'right' });

      doc.setTextColor(226, 232, 240);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text('MAIN SALARY & COMMISSION STATEMENT', pageWidth - margin, 17.5, { align: 'right' });

      doc.setFontSize(7.8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        clean(`Period: ${activeStartDate && activeEndDate ? `${activeStartDate} to ${activeEndDate}` : 'All Time'}`),
        pageWidth - margin,
        24.5,
        { align: 'right' }
      );
      doc.text(
        clean(`Printed: ${formatDateTime(new Date().toISOString())}`),
        pageWidth - margin,
        29.5,
        { align: 'right' }
      );

      // Staff Profile Metadata Card
      const metaY = bannerH + 5;
      const metaH = 22;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.35);
      doc.roundedRect(margin, metaY, contentWidth, metaH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(71, 85, 105);
      doc.text('STAFF / AGENT NAME', margin + 4, metaY + 5.5);
      doc.text('ROLE & ROUTE / AREA', margin + 68, metaY + 5.5);
      doc.text('CONTACT / ID', margin + 132, metaY + 5.5);

      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(clean(row.agent.name).slice(0, 28), margin + 4, metaY + 11.2);
      doc.text(
        clean([row.agent.roleTitle || 'Field Sale Agent', row.agent.areaOrRoute].filter(Boolean).join(' - ')).slice(0, 30),
        margin + 68,
        metaY + 11.2
      );
      doc.text(
        clean(row.agent.phone || row.agent.cprOrId || 'N/A').slice(0, 24),
        margin + 132,
        metaY + 11.2
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      const salaryRuleText =
        row.agent.salaryEnabled && (row.agent.baseSalary || 0) > 0
          ? `Main Salary: ${formatCurrency(row.agent.baseSalary || 0, currency)}`
          : 'Main Salary: Not Enabled';
      let commRuleText = 'Commission: Not Enabled';
      if (row.agent.commissionEnabled && (row.agent.commissionRate || 0) > 0) {
        if (row.agent.commissionType === 'profit_target') {
          commRuleText = `Profit Target: Every ${formatCurrency(row.targetUnitAmount, currency)} Profit -> ${formatCurrency(row.agent.commissionRate || 0, currency)}`;
        } else if (row.agent.commissionType === 'profit_percentage') {
          commRuleText = `Commission: ${row.agent.commissionRate}% of Net Profit`;
        } else if (row.agent.commissionType === 'percentage') {
          commRuleText = `Commission: ${row.agent.commissionRate}% of Sale`;
        } else if (row.agent.commissionType === 'fixed_per_sale') {
          commRuleText = `Commission: ${formatCurrency(row.agent.commissionRate || 0, currency)} / bill`;
        }
      }
      doc.text(
        clean(`Status: ${row.agent.status.toUpperCase()}  |  ${salaryRuleText}  |  ${commRuleText}`),
        margin + 4,
        metaY + 17.8
      );

      // 4 Strictly Separated KPI Cards (Sales | Net Profit | Main Salary | Commission Earned)
      const kpiY = metaY + metaH + 4.5;
      const kpiGap = 3.2;
      const kpiW = (contentWidth - kpiGap * 3) / 4;
      const kpiH = 22;
      const cards: Array<{
        label: string;
        value: string;
        sub: string;
        bg: [number, number, number];
        border: [number, number, number];
        lc: [number, number, number];
        vc: [number, number, number];
        sc: [number, number, number];
      }> = [
        {
          label: 'TOTAL SALES',
          value: formatCurrency(row.totalSales, currency),
          sub: `${row.invoiceCount} bill(s) / ${row.itemsSoldCount} item(s)`,
          bg: [255, 255, 255],
          border: [203, 213, 225],
          lc: [100, 116, 139],
          vc: [15, 23, 42],
          sc: [100, 116, 139],
        },
        {
          label: 'TOTAL NET PROFIT',
          value: formatCurrency(row.totalProfit, currency),
          sub:
            row.agent.commissionType === 'profit_target' && row.targetUnitAmount > 0
              ? `Targets Hit: ${row.completedTargetsCount} x ${formatCurrency(row.targetUnitAmount, currency)}`
              : `Collected: ${formatCurrency(row.collectedAmount, currency)}`,
          bg: [236, 253, 245],
          border: [167, 243, 208],
          lc: [6, 95, 70],
          vc: [4, 120, 87],
          sc: [5, 150, 105],
        },
        {
          label: 'MAIN SALARY (BASE)',
          value: formatCurrency(row.salaryAmount, currency),
          sub: row.salaryAmount > 0 ? 'Fixed Staff Salary Only' : 'Salary Not Enabled',
          bg: [239, 246, 255],
          border: [191, 219, 254],
          lc: [30, 64, 175],
          vc: [29, 78, 216],
          sc: [59, 130, 246],
        },
        {
          label: 'COMMISSION EARNED',
          value: formatCurrency(row.commissionEarned, currency),
          sub:
            row.agent.commissionType === 'profit_target' && row.targetUnitAmount > 0
              ? `${row.completedTargetsCount} target(s) completed`
              : row.commissionEarned > 0
              ? 'Itemized Sales Commission'
              : 'Commission: 0.000 / Off',
          bg: [255, 251, 235],
          border: [253, 230, 138],
          lc: [146, 64, 14],
          vc: [180, 83, 9],
          sc: [146, 64, 14],
        },
      ];

      cards.forEach((card, idx) => {
        const cx = margin + idx * (kpiW + kpiGap);
        doc.setFillColor(...card.bg);
        doc.setDrawColor(...card.border);
        doc.setLineWidth(0.35);
        doc.roundedRect(cx, kpiY, kpiW, kpiH, 2, 2, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(...card.lc);
        doc.text(card.label, cx + 3.2, kpiY + 5.5);

        doc.setFontSize(10.2);
        doc.setTextColor(...card.vc);
        doc.text(card.value, cx + 3.2, kpiY + 13);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.setTextColor(...card.sc);
        doc.text(clean(card.sub), cx + 3.2, kpiY + 18.5);
      });

      // Clear Highlighted Payout Breakdown Strip (Main Salary vs Commission vs Total Payable)
      const payoutY = kpiY + kpiH + 4;
      const payoutH = row.agent.commissionType === 'profit_target' && row.targetUnitAmount > 0 ? 18 : 12;
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(margin, payoutY, contentWidth, payoutH, 2, 2, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(191, 219, 254);
      doc.text(`1. MAIN SALARY: ${formatCurrency(row.salaryAmount, currency)}`, margin + 4, payoutY + 7.5);

      doc.setTextColor(253, 230, 138);
      doc.text(`+  2. COMMISSION: ${formatCurrency(row.commissionEarned, currency)}`, margin + 66, payoutY + 7.5);

      doc.setTextColor(110, 231, 183);
      doc.setFontSize(9);
      doc.text(
        `= TOTAL PAYABLE: ${formatCurrency(row.totalPayable, currency)}`,
        pageWidth - margin - 4,
        payoutY + 7.5,
        { align: 'right' }
      );

      if (row.agent.commissionType === 'profit_target' && row.targetUnitAmount > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(226, 232, 240);
        doc.text(
          clean(
            `Profit Target Rule: Every ${formatCurrency(row.targetUnitAmount, currency)} Net Profit earns ${formatCurrency(
              row.agent.commissionRate || 0,
              currency
            )}  |  Completed: ${row.completedTargetsCount} target(s)  |  Toward Next Target: ${formatCurrency(
              row.remainingProfitToNextTarget,
              currency
            )} / ${formatCurrency(row.targetUnitAmount, currency)}`
          ),
          margin + 4,
          payoutY + 14.2
        );
      }

      // SECTION 1: Item-Wise Profit & Commission Breakdown (Shows exact commission per item!)
      const sec1TitleY = payoutY + payoutH + 6.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text(
        `1. ITEM-WISE PROFIT & COMMISSION BREAKDOWN (${row.itemBreakdown.length} Item(s))`,
        margin,
        sec1TitleY
      );

      const itemTableRows = row.itemBreakdown.map((it) => [
        clean(it.localDate),
        clean(it.invoiceId),
        clean(it.productName).slice(0, 42),
        String(it.quantity),
        formatCurrency(it.lineTotal, currency),
        formatCurrency(it.itemProfit, currency),
        formatCurrency(it.commission, currency),
      ]);

      autoTable(doc, {
        startY: sec1TitleY + 2.2,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: {
          fillColor: [30, 58, 138],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.7,
        },
        styles: { fontSize: 7.4, cellPadding: 2.1, overflow: 'linebreak' },
        columnStyles: {
          0: { cellWidth: 19 },
          1: { cellWidth: 25 },
          3: { halign: 'center', cellWidth: 11 },
          4: { halign: 'right', cellWidth: 22 },
          5: { halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87], cellWidth: 22 },
          6: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9], cellWidth: 24 },
        },
        head: [['Date', 'Invoice #', 'Item / Product Name', 'Qty', 'Sale Amt', 'Item Profit', 'Item Comm.']],
        body:
          itemTableRows.length > 0
            ? itemTableRows
            : [['-', '-', 'No items sold in this period', '0', formatCurrency(0, currency), formatCurrency(0, currency), formatCurrency(0, currency)]],
        foot: [
          [
            '',
            '',
            'ITEM TOTALS',
            String(row.itemsSoldCount),
            formatCurrency(row.itemBreakdown.reduce((s, it) => s + it.lineTotal, 0), currency),
            formatCurrency(row.totalProfit, currency),
            formatCurrency(row.commissionEarned, currency),
          ],
        ],
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 7.8,
        },
      });

      // SECTION 2: Invoice-Wise Sale History (By Bill)
      const afterItemsY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || sec1TitleY + 30) + 7;
      let billTitleY = afterItemsY;
      if (billTitleY > pageHeight - 40) {
        doc.addPage();
        billTitleY = 16;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text(`2. INVOICE SALE HISTORY BY BILL (${row.invoiceCount} Bill(s))`, margin, billTitleY);

      const saleRows = row.sales.map((s) => [
        clean(s.localDate || extractLocalDateString(s.invoice.date)),
        clean(s.invoice.id),
        clean(s.invoice.customerName || 'Walk-in Customer').slice(0, 28),
        clean(`${s.invoice.paymentMethod} (${s.invoice.paymentStatus})`),
        formatCurrency(s.saleTotal, currency),
        formatCurrency(s.profit, currency),
        formatCurrency(s.commission, currency),
      ]);

      autoTable(doc, {
        startY: billTitleY + 2.2,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: {
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.7,
        },
        styles: { fontSize: 7.4, cellPadding: 2.1, overflow: 'linebreak' },
        columnStyles: {
          0: { cellWidth: 20 },
          1: { cellWidth: 27 },
          4: { halign: 'right', fontStyle: 'bold', cellWidth: 23 },
          5: { halign: 'right', fontStyle: 'bold', textColor: [4, 120, 87], cellWidth: 23 },
          6: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9], cellWidth: 24 },
        },
        head: [['Date', 'Invoice #', 'Customer', 'Payment', 'Bill Total', 'Bill Profit', 'Commission']],
        body:
          saleRows.length > 0
            ? saleRows
            : [['-', '-', 'No bills attributed in this period', '-', formatCurrency(0, currency), formatCurrency(0, currency), formatCurrency(0, currency)]],
        foot: [
          [
            '',
            '',
            'BILL TOTALS',
            `${row.invoiceCount} bill(s)`,
            formatCurrency(row.totalSales, currency),
            formatCurrency(row.totalProfit, currency),
            formatCurrency(row.commissionEarned, currency),
          ],
        ],
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 7.8,
        },
      });

      // Section 3: Cash Handover History for this Agent
      const afterBillsForHandoverY =
        ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || billTitleY + 30) + 7;
      let handoverTitleY = afterBillsForHandoverY;
      if (handoverTitleY > pageHeight - 40) {
        doc.addPage();
        handoverTitleY = 16;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(15, 23, 42);
      doc.text(
        clean(
          `3. CASH HANDOVER HISTORY (${row.handoverRecords.length} Entry | Hand Cash Held: ${formatCurrency(
            row.handCashBalance,
            currency
          )})`
        ),
        margin,
        handoverTitleY
      );

      const handoverPdfRows = row.handoverRecords.map((h) => [
        clean(extractLocalDateString(h.date) || h.date.slice(0, 10)),
        clean(h.id),
        h.destination === 'cash_drawer' ? 'Shop Cash Drawer' : `Bank: ${clean(h.bankName || 'Bank Account')}`,
        clean([h.referenceNo, h.note].filter(Boolean).join(' - ') || h.recordedBy || '-').slice(0, 38),
        formatCurrency(h.amount, currency),
      ]);

      autoTable(doc, {
        startY: handoverTitleY + 2.2,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: {
          fillColor: [6, 95, 70],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.7,
        },
        styles: { fontSize: 7.4, cellPadding: 2.1, overflow: 'linebreak' },
        columnStyles: {
          0: { cellWidth: 20 },
          1: { cellWidth: 27 },
          4: { halign: 'right', fontStyle: 'bold', cellWidth: 25 },
        },
        head: [['Date', 'Voucher #', 'Destination', 'Ref / Note', 'Handed Over']],
        body:
          handoverPdfRows.length > 0
            ? handoverPdfRows
            : [['-', '-', 'No cash handovers recorded in this period', '-', formatCurrency(0, currency)]],
        foot: [
          [
            '',
            '',
            'ALL-TIME HAND CASH SUMMARY',
            clean(`Cash Collected: ${formatCurrency(row.cashCollectedAllTime, currency)} | Handed Over: ${formatCurrency(row.totalHandedOverAllTime, currency)}`),
            formatCurrency(row.handCashBalance, currency),
          ],
        ],
        footStyles: {
          fillColor: [236, 253, 245],
          textColor: [6, 95, 70],
          fontStyle: 'bold',
          fontSize: 7.7,
        },
      });

      // Signature Footer with safe page-break protection
      const afterBillsY =
        ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || handoverTitleY + 30) + 12;
      let signY = afterBillsY;
      if (signY > pageHeight - 24) {
        doc.addPage();
        signY = 24;
      }
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.line(margin, signY + 10, margin + 55, signY + 10);
      doc.line(pageWidth - margin - 55, signY + 10, pageWidth - margin, signY + 10);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text('Staff / Field Agent Signature', margin, signY + 14.5);
      doc.text('Authorized Manager / Owner', pageWidth - margin, signY + 14.5, { align: 'right' });

      const safeSlug = clean(row.agent.name).replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'agent';
      doc.save(`field-agent-${safeSlug}-${todayIso}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Excel Export 1: Individual Agent Multi-Sheet Workbook (.xlsx)
  const handleDownloadAgentExcel = (row: NonNullable<typeof selectedRow>) => {
    const safeSlug = sanitizePdfText(row.agent.name).replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'agent';
    exportWorkbookToExcel(`field-agent-${safeSlug}-${todayIso}`, [
      {
        name: 'Agent Summary',
        headers: ['Metric', 'Value'],
        rows: [
          ['Shop Name', settings.shopName || ''],
          ['Agent / Staff Name', row.agent.name],
          ['Role Title', row.agent.roleTitle || 'Field Sale Agent'],
          ['Area / Route', row.agent.areaOrRoute || ''],
          ['Phone', row.agent.phone || ''],
          ['Period', periodLabel],
          ['Invoices Count', row.invoiceCount],
          ['Items Sold Count', row.itemsSoldCount],
          [`Total Sales (${currency})`, +row.totalSales.toFixed(3)],
          [`Cash Sales Collected Period (${currency})`, +row.cashCollectedInPeriod.toFixed(3)],
          [`Bank/Digital Sales Period (${currency})`, +row.bankCollectedInPeriod.toFixed(3)],
          [`Total Net Profit (${currency})`, +row.totalProfit.toFixed(3)],
          [`Main Base Salary (${currency})`, +row.salaryAmount.toFixed(3)],
          [`Commission Earned (${currency})`, +row.commissionEarned.toFixed(3)],
          [`Total Payable (Salary + Comm) (${currency})`, +row.totalPayable.toFixed(3)],
          [`Cash Collected All-Time (${currency})`, +row.cashCollectedAllTime.toFixed(3)],
          [`Handed Over to Drawer All-Time (${currency})`, +row.handedOverToDrawerAllTime.toFixed(3)],
          [`Handed Over to Bank All-Time (${currency})`, +row.handedOverToBankAllTime.toFixed(3)],
          [`Live Hand Cash Balance (${currency})`, +row.handCashBalance.toFixed(3)],
        ],
      },
      {
        name: 'Item Commission',
        headers: ['Date', 'Invoice #', 'Item / Product', 'Customer', 'Category', 'Qty', `Sale Amt (${currency})`, `Item Profit (${currency})`, `Commission (${currency})`],
        rows: row.itemBreakdown.map((it) => [
          it.localDate,
          it.invoiceId,
          it.productName,
          it.customerName,
          it.category,
          it.quantity,
          +it.lineTotal.toFixed(3),
          +it.itemProfit.toFixed(3),
          +it.commission.toFixed(3),
        ]),
      },
      {
        name: 'Invoices',
        headers: ['Date', 'Invoice #', 'Customer', 'Phone', 'Payment Method', 'Status', `Bill Total (${currency})`, `Collected (${currency})`, `Due (${currency})`, `Profit (${currency})`, `Commission (${currency})`],
        rows: row.sales.map((s) => [
          s.localDate,
          s.invoice.id,
          s.invoice.customerName || 'Walk-in Customer',
          s.invoice.customerPhone || '',
          s.invoice.paymentMethod,
          s.invoice.paymentStatus,
          +s.saleTotal.toFixed(3),
          +s.paidAmount.toFixed(3),
          +s.dueAmount.toFixed(3),
          +s.profit.toFixed(3),
          +s.commission.toFixed(3),
        ]),
      },
      {
        name: 'Cash Handovers',
        headers: ['Date', 'Voucher #', 'Destination', 'Bank Account', `Amount (${currency})`, 'Reference No', 'Recorded By', 'Note'],
        rows: row.handoverRecords.map((h) => [
          extractLocalDateString(h.date) || h.date.slice(0, 10),
          h.id,
          h.destination === 'cash_drawer' ? 'Shop Cash Drawer' : 'Bank Account',
          h.bankName || '',
          +Number(h.amount || 0).toFixed(3),
          h.referenceNo || '',
          h.recordedBy || '',
          h.note || '',
        ]),
      },
    ]);
  };

  // PDF Export 2: All Field Sale Agents Summary Report (Landscape for Sales, Hand Cash, Handovers, Profit, Salary, Commission)
  const handleDownloadAllAgentsPdf = async () => {
    setIsExportingPdf(true);
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 12;
      const clean = sanitizePdfText;
      const logoDataUrl = await loadLogoAsDataUrl(settings.logoUrl);

      const bannerH = 34;
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, bannerH, 'F');
      doc.setFillColor(245, 158, 11);
      doc.rect(0, bannerH, pageWidth, 1.1, 'F');

      let infoX = margin;
      if (logoDataUrl) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(margin, 5, 24, 24, 2.5, 2.5, 'F');
          doc.addImage(logoDataUrl, 'PNG', margin + 1, 6, 22, 22);
          infoX = margin + 28;
        } catch {
          infoX = margin;
        }
      }

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.text(clean(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase().slice(0, 44), infoX, 12.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(203, 213, 225);
      const countryLabels = getShopCountryLabels(settings);
      const regLine = [
        settings.crNumber ? `${countryLabels.regShort}: ${clean(settings.crNumber)}` : '',
        settings.enableVat && settings.vatAccountNumber ? `${countryLabels.taxShort}: ${clean(settings.vatAccountNumber)}` : '',
        settings.phone ? `Tel: ${clean(settings.phone)}` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      doc.text(clean(regLine), infoX, 18.5);
      if (settings.address) {
        doc.text(clean(settings.address).slice(0, 80), infoX, 24);
      }

      doc.setTextColor(251, 191, 36);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.text('ALL FIELD AGENTS & HAND CASH REPORT', pageWidth - margin, 12.5, { align: 'right' });
      doc.setTextColor(226, 232, 240);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(
        clean(`Period: ${activeStartDate && activeEndDate ? `${activeStartDate} to ${activeEndDate}` : 'All Time'}`),
        pageWidth - margin,
        18.5,
        { align: 'right' }
      );
      doc.text(clean(`Generated: ${todayIso}`), pageWidth - margin, 24, { align: 'right' });

      const tableRows = filteredRows.map((r) => [
        clean(r.agent.name),
        clean([r.agent.roleTitle || 'Agent', r.agent.areaOrRoute].filter(Boolean).join(' / ')),
        String(r.invoiceCount),
        formatCurrency(r.totalSales, currency),
        formatCurrency(r.cashCollectedInPeriod, currency),
        formatCurrency(r.totalHandedOverAllTime, currency),
        formatCurrency(r.handCashBalance, currency),
        formatCurrency(r.totalProfit, currency),
        r.salaryAmount > 0 ? formatCurrency(r.salaryAmount, currency) : 'Off',
        formatCurrency(r.commissionEarned, currency),
        formatCurrency(r.totalPayable, currency),
      ]);

      autoTable(doc, {
        startY: bannerH + 6,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: {
          fillColor: [30, 58, 138],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.4,
        },
        styles: { fontSize: 7.3, cellPadding: 2 },
        columnStyles: {
          2: { halign: 'center' },
          3: { halign: 'right', fontStyle: 'bold' },
          4: { halign: 'right' },
          5: { halign: 'right', textColor: [6, 95, 70] },
          6: { halign: 'right', fontStyle: 'bold', textColor: [180, 83, 9] },
          7: { halign: 'right', textColor: [4, 120, 87] },
          8: { halign: 'right', textColor: [29, 78, 216] },
          9: { halign: 'right', textColor: [180, 83, 9] },
          10: { halign: 'right', fontStyle: 'bold' },
        },
        head: [['Agent / Staff', 'Role / Route', 'Bills', 'Total Sales', 'Cash Coll.', 'Handed Over', 'Hand Cash Held', 'Net Profit', 'Salary', 'Commission', 'Payable']],
        body:
          tableRows.length > 0
            ? tableRows
            : [['No field sale agents configured', '-', '0', formatCurrency(0, currency), formatCurrency(0, currency), formatCurrency(0, currency), formatCurrency(0, currency), formatCurrency(0, currency), '-', '-', formatCurrency(0, currency)]],
        foot: [
          [
            'TOTAL',
            `${filteredRows.length} agent(s)`,
            String(filteredRows.reduce((s, r) => s + r.invoiceCount, 0)),
            formatCurrency(filteredRows.reduce((s, r) => s + r.totalSales, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.cashCollectedInPeriod, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.totalHandedOverAllTime, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.handCashBalance, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.totalProfit, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.salaryAmount, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.commissionEarned, 0), currency),
            formatCurrency(filteredRows.reduce((s, r) => s + r.totalPayable, 0), currency),
          ],
        ],
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 7.5,
        },
      });

      if (filteredHandovers.length > 0) {
        const nextY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || 120) + 8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text(`CASH HANDOVER LOG (${filteredHandovers.length} Entry)`, margin, nextY);

        autoTable(doc, {
          startY: nextY + 2,
          margin: { left: margin, right: margin },
          theme: 'striped',
          headStyles: {
            fillColor: [6, 95, 70],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: 7.5,
          },
          styles: { fontSize: 7.3, cellPadding: 2 },
          columnStyles: { 5: { halign: 'right', fontStyle: 'bold' } },
          head: [['Date', 'Voucher #', 'Agent', 'Destination', 'Reference / Note', 'Amount']],
          body: filteredHandovers.slice(0, 120).map((h) => [
            clean(extractLocalDateString(h.date) || h.date.slice(0, 10)),
            clean(h.id),
            clean(h.agentName),
            h.destination === 'cash_drawer' ? 'Shop Cash Drawer' : `Bank: ${clean(h.bankName || 'Bank Account')}`,
            clean([h.referenceNo, h.note].filter(Boolean).join(' - ') || '-').slice(0, 50),
            formatCurrency(h.amount, currency),
          ]),
        });
      }

      doc.save(`field-sale-agents-summary-${todayIso}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Excel Export 2: All Field Agents & Cash Handovers Workbook (.xlsx)
  const handleDownloadAllAgentsExcel = () => {
    exportWorkbookToExcel(`field-sale-agents-${todayIso}`, [
      {
        name: 'Agents Summary',
        headers: [
          'Agent Name',
          'Role Title',
          'Route / Area',
          'Phone',
          'Status',
          'Bills',
          'Items Sold',
          `Total Sales (${currency})`,
          `Cash Collected Period (${currency})`,
          `Bank Collected Period (${currency})`,
          `Net Profit (${currency})`,
          `Main Salary (${currency})`,
          `Commission (${currency})`,
          `Total Payable (${currency})`,
          `Cash Coll. All-Time (${currency})`,
          `Handed Over All-Time (${currency})`,
          `Live Hand Cash Held (${currency})`,
        ],
        rows: filteredRows.map((r) => [
          r.agent.name,
          r.agent.roleTitle || 'Field Sale Agent',
          r.agent.areaOrRoute || '',
          r.agent.phone || '',
          r.agent.status,
          r.invoiceCount,
          r.itemsSoldCount,
          +r.totalSales.toFixed(3),
          +r.cashCollectedInPeriod.toFixed(3),
          +r.bankCollectedInPeriod.toFixed(3),
          +r.totalProfit.toFixed(3),
          +r.salaryAmount.toFixed(3),
          +r.commissionEarned.toFixed(3),
          +r.totalPayable.toFixed(3),
          +r.cashCollectedAllTime.toFixed(3),
          +r.totalHandedOverAllTime.toFixed(3),
          +r.handCashBalance.toFixed(3),
        ]),
      },
      {
        name: 'Cash Handover History',
        headers: [
          'Date',
          'Voucher #',
          'Agent Name',
          'Destination',
          'Bank Account',
          `Amount (${currency})`,
          'Reference No',
          'Recorded By',
          'Note',
        ],
        rows: filteredHandovers.map((h) => [
          extractLocalDateString(h.date) || h.date.slice(0, 10),
          h.id,
          h.agentName,
          h.destination === 'cash_drawer' ? 'Shop Cash Drawer' : 'Bank Account',
          h.bankName || '',
          +Number(h.amount || 0).toFixed(3),
          h.referenceNo || '',
          h.recordedBy || '',
          h.note || '',
        ]),
      },
    ]);
  };

  // PDF & Excel Export 3: Cash Handover History Standalone
  const handleDownloadHandoversPdf = async () => {
    setIsExportingPdf(true);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 12;
      const clean = sanitizePdfText;

      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 30, 'F');
      doc.setFillColor(16, 185, 129);
      doc.rect(0, 30, pageWidth, 1.2, 'F');

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text(clean(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase(), margin, 12);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(203, 213, 225);
      doc.text(clean(`Period: ${periodLabel}  |  Generated: ${todayIso}`), margin, 20);

      doc.setTextColor(110, 231, 183);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.text('AGENT CASH HANDOVER HISTORY', pageWidth - margin, 14, { align: 'right' });

      const drawerTotal = filteredHandovers
        .filter((h) => h.destination === 'cash_drawer')
        .reduce((s, h) => s + (Number(h.amount) || 0), 0);
      const bankTotal = filteredHandovers
        .filter((h) => h.destination === 'bank')
        .reduce((s, h) => s + (Number(h.amount) || 0), 0);

      autoTable(doc, {
        startY: 36,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.8 },
        styles: { fontSize: 7.5, cellPadding: 2.1 },
        columnStyles: { 6: { halign: 'right', fontStyle: 'bold' } },
        head: [['Date', 'Voucher #', 'Agent', 'Destination', 'Bank Account', 'Ref / Note', 'Amount']],
        body:
          filteredHandovers.length > 0
            ? filteredHandovers.map((h) => [
                clean(extractLocalDateString(h.date) || h.date.slice(0, 10)),
                clean(h.id),
                clean(h.agentName),
                h.destination === 'cash_drawer' ? 'Cash Drawer' : 'Bank Account',
                clean(h.bankName || '-'),
                clean([h.referenceNo, h.note].filter(Boolean).join(' - ') || h.recordedBy || '-').slice(0, 32),
                formatCurrency(h.amount, currency),
              ])
            : [['-', '-', 'No cash handovers in selected filter', '-', '-', '-', formatCurrency(0, currency)]],
        foot: [
          [
            'TOTAL',
            `${filteredHandovers.length} record(s)`,
            `Drawer: ${formatCurrency(drawerTotal, currency)}`,
            `Bank: ${formatCurrency(bankTotal, currency)}`,
            '',
            'Grand Total',
            formatCurrency(drawerTotal + bankTotal, currency),
          ],
        ],
        footStyles: { fillColor: [236, 253, 245], textColor: [6, 95, 70], fontStyle: 'bold', fontSize: 7.8 },
      });

      doc.save(`agent-cash-handovers-${todayIso}.pdf`);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadHandoversExcel = () => {
    exportWorkbookToExcel(`agent-cash-handovers-${todayIso}`, [
      {
        name: 'Cash Handover History',
        headers: [
          'Date',
          'Voucher #',
          'Agent Name',
          'Destination',
          'Bank Account',
          `Amount (${currency})`,
          'Reference No',
          'Recorded By',
          'Note',
        ],
        rows: filteredHandovers.map((h) => [
          extractLocalDateString(h.date) || h.date.slice(0, 10),
          h.id,
          h.agentName,
          h.destination === 'cash_drawer' ? 'Shop Cash Drawer' : 'Bank Account',
          h.bankName || '',
          +Number(h.amount || 0).toFixed(3),
          h.referenceNo || '',
          h.recordedBy || '',
          h.note || '',
        ]),
      },
    ]);
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Page Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-950 text-amber-300 flex items-center justify-center shrink-0">
            <Briefcase className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
              {isBn ? 'ফিল্ড সেলস এজেন্ট ও স্টাফ' : 'Field Sale Agents & Staff'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {isBn
                ? 'ফিল্ড সেলস স্টাফ হ্যান্ড ক্যাশ · ড্রয়ার/ব্যাংকে হ্যান্ডওভার · কমিশন · PDF ও Excel রিপোর্ট'
                : 'Live Hand Cash tracking · Drawer & Bank handovers · Sales commission · PDF & Excel exports'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadAllAgentsPdf}
            disabled={isExportingPdf || fieldAgents.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-blue-700" />
            <span>{isBn ? 'সকল এজেন্ট PDF' : 'All Agents PDF'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadAllAgentsExcel}
            disabled={fieldAgents.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-800 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>{isBn ? 'Excel (.xlsx)' : 'All Agents Excel'}</span>
          </button>

          {onSaveAgentHandover && fieldAgents.length > 0 && (
            <button
              type="button"
              onClick={() => openHandoverModal(selectedRow?.agent.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>{isBn ? 'ক্যাশ হ্যান্ডওভার করুন' : 'Handover Cash'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openAddAgentModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isBn ? '+ নতুন এজেন্ট / স্টাফ যোগ করুন' : '+ Add Agent / Staff'}</span>
          </button>
        </div>
      </div>

      {/* Period Filter & Search Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mr-1">
            <Calendar className="w-3.5 h-3.5 text-blue-700" />
            {isBn ? 'সময়কাল:' : 'Period:'}
          </span>
          {(
            [
              { id: 'this_month', en: 'This Month', bn: 'চলতি মাস' },
              { id: 'today', en: 'Today', bn: 'আজ' },
              { id: 'last_30', en: 'Last 30 Days', bn: 'গত ৩০ দিন' },
              { id: 'all_time', en: 'All Time', bn: 'সব সময়' },
              { id: 'custom', en: 'Custom Range', bn: 'কাস্টম' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodPreset(p.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                periodPreset === p.id
                  ? 'bg-blue-900 text-white border-blue-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {isBn ? p.bn : p.en}
            </button>
          ))}

          {periodPreset === 'custom' && (
            <div className="flex items-center gap-1.5 ml-1">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
              />
              <span className="text-xs text-slate-400">→</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-mono"
              />
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isBn ? 'এজেন্টের নাম, ফোন বা এরিয়া...' : 'Search agent, phone, area...'}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                { id: 'all', en: 'All', bn: 'সব' },
                { id: 'active', en: 'Active', bn: 'সক্রিয়' },
                { id: 'inactive', en: 'Inactive', bn: 'নিষ্ক্রিয়' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                  statusFilter === s.id
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {isBn ? s.bn : s.en}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 5 Summary KPI Cards (incl. Live Hand Cash Held) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
            <span>{isBn ? 'মোট স্টাফ / এজেন্ট' : 'Total Agents / Staff'}</span>
            <Users className="w-4 h-4 text-blue-700" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1.5 font-mono tabular-nums">
            {report.totalAgents}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {report.activeAgents} {isBn ? 'জন সক্রিয়' : 'active'} · {report.totalAgents - report.activeAgents} {isBn ? 'নিষ্ক্রিয়' : 'inactive'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
            <span>{isBn ? 'এজেন্টের মোট বিক্রয়' : 'Attributed Sales'}</span>
            <ShoppingCart className="w-4 h-4 text-emerald-700" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1.5 font-mono tabular-nums">
            {formatCurrency(report.totalAgentSales, currency)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            {report.totalInvoicesAttributed} {isBn ? 'বিল' : 'bills'} · Cash {formatCurrency(report.totalAgentCashCollectedPeriod, currency)}
          </div>
        </div>

        <div className="bg-amber-50/70 border border-amber-300 rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 flex items-center justify-between">
            <span>{isBn ? 'এজেন্টের হাতে নগদ (Hand Cash)' : 'Agents Hand Cash Held'}</span>
            <Wallet className="w-4 h-4 text-amber-700" />
          </div>
          <div className="text-2xl font-black text-amber-900 mt-1.5 font-mono tabular-nums">
            {formatCurrency(report.totalAgentHandCashHeld, currency)}
          </div>
          <div className="text-[11px] text-amber-800 mt-1 font-mono tabular-nums">
            {isBn ? 'জমা হয়েছে:' : 'Handed Over:'} {formatCurrency(report.totalAgentHandedOverPeriod, currency)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
            <span>{isBn ? 'মোট কমিশন (ঐচ্ছিক)' : 'Total Commission'}</span>
            <FileText className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-700 mt-1.5 font-mono tabular-nums">
            {formatCurrency(report.totalCommission, currency)}
          </div>
          <div className="text-xs text-slate-500 mt-1 truncate">
            {periodLabel}
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-900 rounded-2xl p-4 text-white">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center justify-between">
            <span>{isBn ? 'বেতন + কমিশন প্রদেয়' : 'Total Salary + Comm.'}</span>
            <UserCheck className="w-4 h-4 text-emerald-300" />
          </div>
          <div className="text-2xl font-black text-white mt-1.5 font-mono tabular-nums">
            {formatCurrency(report.totalPayable, currency)}
          </div>
          <div className="text-[11px] text-slate-300 mt-1 font-mono tabular-nums">
            {isBn ? 'বেতন' : 'Salary'}: {formatCurrency(report.totalSalary, currency)} · {isBn ? 'কমিশন' : 'Comm'}: {formatCurrency(report.totalCommission, currency)}
          </div>
        </div>
      </div>

      {/* Sub-view Switcher: Agents Directory vs Cash Handover History */}
      {fieldAgents.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveSubView('directory')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                activeSubView === 'directory'
                  ? 'bg-blue-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>{isBn ? `এজেন্ট তালিকা ও হ্যান্ড ক্যাশ (${filteredRows.length})` : `Agents & Hand Cash (${filteredRows.length})`}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubView('handovers')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                activeSubView === 'handovers'
                  ? 'bg-emerald-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>{isBn ? `ক্যাশ হ্যান্ডওভার ইতিহাস (${filteredHandovers.length})` : `Cash Handover History (${filteredHandovers.length})`}</span>
            </button>
          </div>
        </div>
      )}

      {/* Empty Onboarding State */}
      {fieldAgents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 text-blue-800 flex items-center justify-center mx-auto">
            <Briefcase className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h2 className="text-base font-extrabold text-slate-900">
              {isBn ? 'এখনো কোনো ফিল্ড সেলস এজেন্ট বা স্টাফ যোগ করা হয়নি' : 'No Field Sale Agents or Staff Yet'}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {isBn
                ? 'আপনার দোকানের ফিল্ড সেলস এজেন্ট বা স্টাফ যোগ করুন। বেতন এবং কমিশন সম্পূর্ণ ঐচ্ছিক—চাইলে শুধু নাম, অথবা বেতন, অথবা কমিশন, কিংবা উভয়ই চালু রাখতে পারেন।'
                : 'Add your field sales agents or shop staff to track their invoices, optional monthly salary, optional sales commission, full sale history, and downloadable PDF statements.'}
            </p>
          </div>
          <button
            type="button"
            onClick={openAddAgentModal}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isBn ? '+ প্রথম স্টাফ / এজেন্ট যোগ করুন' : '+ Add First Agent / Staff'}</span>
          </button>
        </div>
      ) : activeSubView === 'handovers' ? (
        /* STANDALONE CASH HANDOVER HISTORY VIEW */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-slate-50/70">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <History className="w-4 h-4 text-emerald-700" />
                <span>{isBn ? 'এজেন্ট ক্যাশ হ্যান্ডওভার ইতিহাস' : 'Agent Cash Handover History'}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {periodLabel} · {filteredHandovers.length} {isBn ? 'টি রেকর্ড' : 'handover(s)'} ·{' '}
                <span className="font-mono font-bold text-emerald-700">
                  {formatCurrency(
                    filteredHandovers.reduce((s, h) => s + (Number(h.amount) || 0), 0),
                    currency
                  )}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadHandoversPdf}
                disabled={isExportingPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-700" />
                <span>{isBn ? 'হ্যান্ডওভার PDF' : 'Handover PDF'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadHandoversExcel}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                <span>{isBn ? 'Excel (.xlsx)' : 'Handover Excel'}</span>
              </button>

              {onSaveAgentHandover && (
                <button
                  type="button"
                  onClick={() => openHandoverModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isBn ? 'নতুন হ্যান্ডওভার' : 'Record Handover'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="p-3.5 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={handoverSearch}
                onChange={(e) => setHandoverSearch(e.target.value)}
                placeholder={isBn ? 'এজেন্ট, ব্যাংক, ভাউচার নং বা নোট...' : 'Search agent, bank, voucher #, note...'}
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <select
              value={handoverAgentFilter}
              onChange={(e) => setHandoverAgentFilter(e.target.value)}
              className="text-xs px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              <option value="all">{isBn ? 'সকল এজেন্ট' : 'All Agents'}</option>
              {fieldAgents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            <select
              value={handoverDestFilter}
              onChange={(e) => setHandoverDestFilter(e.target.value as 'all' | 'cash_drawer' | 'bank')}
              className="text-xs px-3 py-1.5 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              <option value="all">{isBn ? 'সব মাধ্যম (ড্রয়ার + ব্যাংক)' : 'All Destinations'}</option>
              <option value="cash_drawer">{isBn ? 'দোকানের ক্যাশ ড্রয়ার' : 'Shop Cash Drawer'}</option>
              <option value="bank">{isBn ? 'ব্যাংক অ্যাকাউন্ট' : 'Bank Account'}</option>
            </select>
          </div>

          {filteredHandovers.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'এই সময়কাল ও ফিল্টারে কোনো ক্যাশ হ্যান্ডওভার রেকর্ড নেই।'
                  : 'No agent cash handovers recorded for this period and filter.'}
              </p>
              {onSaveAgentHandover && (
                <button
                  type="button"
                  onClick={() => openHandoverModal()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>{isBn ? 'প্রথম হ্যান্ডওভার রেকর্ড করুন' : 'Record First Handover'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase text-slate-500">
                    <th className="py-2.5 px-4">{isBn ? 'তারিখ ও ভাউচার' : 'Date & Voucher'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'এজেন্ট / স্টাফ' : 'Agent / Staff'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'কোথায় জমা হয়েছে' : 'Destination'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'রেফারেন্স / নোট' : 'Reference / Note'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHandovers.map((h) => (
                    <tr key={h.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{extractLocalDateString(h.date) || h.date.slice(0, 10)}</div>
                        <div className="text-[10.5px] font-mono text-slate-500">{h.id}</div>
                      </td>
                      <td className="py-2.5 px-4 font-bold text-slate-900">{h.agentName}</td>
                      <td className="py-2.5 px-4">
                        {h.destination === 'cash_drawer' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[11px]">
                            <Wallet className="w-3 h-3" />
                            {isBn ? 'দোকানের ক্যাশ ড্রয়ার' : 'Shop Cash Drawer'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-800 font-semibold text-[11px]">
                            <Landmark className="w-3 h-3" />
                            {h.bankName || (isBn ? 'ব্যাংক অ্যাকাউন্ট' : 'Bank Account')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        <div>{[h.referenceNo, h.note].filter(Boolean).join(' · ') || '—'}</div>
                        {h.recordedBy && (
                          <div className="text-[10.5px] text-slate-400">By: {h.recordedBy}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatCurrency(h.amount, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {onSaveAgentHandover && (
                            <button
                              type="button"
                              onClick={() => openHandoverModal(h.agentId, h)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                              title={isBn ? 'এডিট করুন' : 'Edit handover'}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canDeleteRecords && onDeleteAgentHandover && (
                            <button
                              type="button"
                              onClick={() => setDeleteTargetHandover(h)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                              title={isBn ? 'মুছে ফেলুন' : 'Delete handover'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Master-Detail Workspace */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Agents Directory List (5 cols) */}
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                {isBn ? 'এজেন্ট ও স্টাফ তালিকা' : 'Agents & Staff Directory'} ({filteredRows.length})
              </h2>
              <span className="text-[11px] text-slate-500">
                {isBn ? 'বিস্তারিত দেখতে ক্লিক করুন' : 'Select a row for history'}
              </span>
            </div>

            {filteredRows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                {isBn ? 'খুঁজে পাওয়া কোনো এজেন্ট নেই।' : 'No matching agents found.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
                {filteredRows.map((row) => {
                  const isSelected = selectedRow?.agent.id === row.agent.id;
                  return (
                    <div
                      key={row.agent.id}
                      onClick={() => setSelectedAgentId(row.agent.id)}
                      className={`p-3.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/80 ring-1 ring-inset ring-blue-300'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-extrabold text-slate-900 truncate">
                              {row.agent.name}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                row.agent.status === 'active'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-100 text-slate-600 border-slate-200'
                              }`}
                            >
                              {row.agent.status === 'active'
                                ? isBn
                                  ? 'সক্রিয়'
                                  : 'Active'
                                : isBn
                                ? 'নিষ্ক্রিয়'
                                : 'Inactive'}
                            </span>
                          </div>

                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {[
                              row.agent.roleTitle || 'Field Sale Agent',
                              row.agent.areaOrRoute,
                              row.agent.phone,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => openEditAgentModal(row.agent)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                            title={isBn ? 'তথ্য এডিট করুন' : 'Edit Agent'}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteTargetAgent(row.agent)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                              title={isBn ? 'মুছে ফেলুন' : 'Delete Agent'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                        <div>
                          <span className="text-slate-400 block text-[10px]">
                            {isBn ? 'বিক্রয়' : 'Sales'} ({row.invoiceCount})
                          </span>
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {formatCurrency(row.totalSales, currency)}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px]">
                            {isBn ? 'হাতে নগদ' : 'Hand Cash'}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              row.handCashBalance > 0.001
                                ? 'text-amber-700'
                                : row.handCashBalance < -0.001
                                ? 'text-rose-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {formatCurrency(row.handCashBalance, currency)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-400 block text-[10px]">
                            {isBn ? 'বেতন + কমিশন' : 'Payable'}
                          </span>
                          <span className="font-mono font-bold text-blue-800 tabular-nums">
                            {formatCurrency(row.totalPayable, currency)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* RIGHT: Selected Agent Report & Sale History (7 cols) */}
          <div className="xl:col-span-7 space-y-4">
            {selectedRow ? (
              <>
                {/* Agent Profile & Actions Card */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-extrabold text-slate-900">
                          {selectedRow.agent.name}
                        </h2>
                        <span
                          className={`text-[10.5px] font-bold px-2 py-0.5 rounded border ${
                            selectedRow.agent.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {selectedRow.agent.status === 'active'
                            ? isBn
                              ? 'সক্রিয়'
                              : 'Active'
                            : isBn
                            ? 'নিষ্ক্রিয়'
                            : 'Inactive'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                        <span>{selectedRow.agent.roleTitle || 'Field Sale Agent'}</span>
                        {selectedRow.agent.areaOrRoute && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {selectedRow.agent.areaOrRoute}
                          </span>
                        )}
                        {selectedRow.agent.phone && (
                          <span className="inline-flex items-center gap-1 font-mono">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {selectedRow.agent.phone}
                          </span>
                        )}
                        {selectedRow.agent.cprOrId && (
                          <span className="font-mono">ID: {selectedRow.agent.cprOrId}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {onStartNewSaleForAgent && (
                        <button
                          type="button"
                          onClick={() => onStartNewSaleForAgent(selectedRow.agent.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ShoppingCart className="w-3.5 h-3.5" />
                          <span>{isBn ? '+ নতুন বিক্রয়' : '+ New Sale'}</span>
                        </button>
                      )}

                      {onSaveAgentHandover && (
                        <button
                          type="button"
                          onClick={() => openHandoverModal(selectedRow.agent.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          <span>{isBn ? 'হ্যান্ডওভার দিন' : 'Handover Cash'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setAssignSearch('');
                          setIsAssignModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5 text-blue-700" />
                        <span>{isBn ? 'বিল যুক্ত করুন' : 'Assign Bill'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadAgentPdf(selectedRow)}
                        disabled={isExportingPdf}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-amber-300" />
                        <span>{isBn ? 'PDF' : 'Download PDF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadAgentExcel(selectedRow)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{isBn ? 'Excel' : 'Download Excel'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Live Hand Cash Balance & Handover Strip */}
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 text-xs">
                      <div>
                        <div className="text-[10px] font-bold uppercase text-amber-800">
                          {isBn ? 'হাতে থাকা ক্যাশ (Hand Cash)' : 'Live Hand Cash'}
                        </div>
                        <div className="text-base font-black font-mono tabular-nums text-amber-950 mt-0.5">
                          {formatCurrency(selectedRow.handCashBalance, currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500">
                          {isBn ? 'নগদ আদায় (সব)' : 'Cash Coll. (All-Time)'}
                        </div>
                        <div className="text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatCurrency(selectedRow.cashCollectedAllTime, currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500">
                          {isBn ? 'ড্রয়ার + ব্যাংক জমা' : 'Handed Over (Total)'}
                        </div>
                        <div className="text-sm font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                          {formatCurrency(selectedRow.totalHandedOverAllTime, currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold uppercase text-slate-500">
                          {isBn ? 'ডিজিটাল/ব্যাংক (সময়কাল)' : 'Bank Coll. (Period)'}
                        </div>
                        <div className="text-sm font-bold font-mono tabular-nums text-blue-700 mt-0.5">
                          {formatCurrency(selectedRow.bankCollectedInPeriod, currency)}
                        </div>
                      </div>
                    </div>

                    {onSaveAgentHandover && (
                      <button
                        type="button"
                        onClick={() => openHandoverModal(selectedRow.agent.id)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isBn ? 'ড্রয়ার/ব্যাংকে জমা নিন →' : 'Handover to Drawer / Bank →'}
                      </button>
                    )}
                  </div>

                  {/* Optional Salary & Commission Configuration Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-500 font-semibold">
                        {isBn ? 'মাসিক বেতন (ঐচ্ছিক):' : 'Monthly Salary (Optional):'}
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatSalaryLabel(selectedRow.agent)}
                      </span>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-500 font-semibold">
                        {isBn ? 'বিক্রয় কমিশন (ঐচ্ছিক):' : 'Commission Rule (Optional):'}
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatCommissionRuleLabel(selectedRow.agent)}
                      </span>
                    </div>
                  </div>

                  {/* Agent 4 Strictly Separated KPI Metrics + Payout Banner */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="border border-slate-200 rounded-xl p-3">
                      <div className="text-[10px] font-bold uppercase text-slate-500">
                        {isBn ? 'মোট বিক্রয় ও লাভ' : 'Sales & Net Profit'}
                      </div>
                      <div className="text-base font-black text-slate-900 font-mono tabular-nums mt-0.5">
                        {formatCurrency(selectedRow.totalSales, currency)}
                      </div>
                      <div className="text-[10.5px] font-bold text-emerald-700 font-mono mt-0.5">
                        {isBn ? 'লাভ:' : 'Profit:'} {formatCurrency(selectedRow.totalProfit, currency)}
                      </div>
                    </div>

                    <div className="border border-blue-200 bg-blue-50/50 rounded-xl p-3">
                      <div className="text-[10px] font-bold uppercase text-blue-800">
                        {isBn ? '১. মূল বেতন (Main Salary)' : '1. Main Salary (Base)'}
                      </div>
                      <div className="text-base font-black text-blue-900 font-mono tabular-nums mt-0.5">
                        {formatCurrency(selectedRow.salaryAmount, currency)}
                      </div>
                      <div className="text-[10.5px] text-blue-700 mt-0.5">
                        {selectedRow.salaryAmount > 0
                          ? isBn
                            ? 'স্থায়ী মাসিক বেতন'
                            : 'Fixed Base Salary'
                          : isBn
                          ? 'ঐচ্ছিক (চালু নেই)'
                          : 'Optional (Off)'}
                      </div>
                    </div>

                    <div className="border border-amber-200 bg-amber-50/60 rounded-xl p-3">
                      <div className="text-[10px] font-bold uppercase text-amber-800">
                        {isBn ? '২. অর্জিত কমিশন' : '2. Commission Earned'}
                      </div>
                      <div className="text-base font-black text-amber-800 font-mono tabular-nums mt-0.5">
                        {formatCurrency(selectedRow.commissionEarned, currency)}
                      </div>
                      <div className="text-[10.5px] text-amber-700 mt-0.5">
                        {selectedRow.invoiceCount} {isBn ? 'বিল' : 'bills'} · {selectedRow.itemsSoldCount} {isBn ? 'আইটেম' : 'items'}
                      </div>
                    </div>

                    <div className="border border-blue-900 bg-blue-950 text-white rounded-xl p-3">
                      <div className="text-[10px] font-bold uppercase text-emerald-300">
                        {isBn ? 'মোট প্রদেয় (বেতন + কমিশন)' : 'Total Payable (1 + 2)'}
                      </div>
                      <div className="text-base font-black text-white font-mono tabular-nums mt-0.5">
                        {formatCurrency(selectedRow.totalPayable, currency)}
                      </div>
                      <div className="text-[10.5px] text-rose-300 font-mono mt-0.5">
                        {isBn ? 'বাকি:' : 'Due Bills:'} {formatCurrency(selectedRow.dueAmount, currency)}
                      </div>
                    </div>
                  </div>

                  {/* Profit Target Progress Strip when profit_target rule is enabled */}
                  {selectedRow.agent.commissionEnabled &&
                    selectedRow.agent.commissionType === 'profit_target' &&
                    selectedRow.targetUnitAmount > 0 && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-extrabold text-emerald-900">
                            {isBn
                              ? `লাভ টার্গেট প্রগ্রেস (প্রতি ${formatCurrency(selectedRow.targetUnitAmount, currency)} লাভে ${formatCurrency(
                                  selectedRow.agent.commissionRate || 0,
                                  currency
                                )})`
                              : `Profit Target Progress (Every ${formatCurrency(selectedRow.targetUnitAmount, currency)} Profit → ${formatCurrency(
                                  selectedRow.agent.commissionRate || 0,
                                  currency
                                )})`}
                          </span>
                          <span className="font-mono font-bold text-emerald-800">
                            {selectedRow.completedTargetsCount}{' '}
                            {isBn ? 'টি টার্গেট পূর্ণ' : 'Target(s) Completed'} ·{' '}
                            {formatCurrency(selectedRow.commissionEarned, currency)}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-emerald-200/80 overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full transition-all"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.max(
                                  0,
                                  (selectedRow.remainingProfitToNextTarget / selectedRow.targetUnitAmount) * 100
                                )
                              )}%`,
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-800">
                          <span>
                            {isBn ? 'মোট অর্জিত লাভ:' : 'Total Profit Achieved:'}{' '}
                            <strong className="font-mono">{formatCurrency(selectedRow.totalProfit, currency)}</strong>
                          </span>
                          <span>
                            {isBn ? 'পরবর্তী টার্গেটের জন্য অগ্রগতি:' : 'Toward Next Target:'}{' '}
                            <strong className="font-mono">
                              {formatCurrency(selectedRow.remainingProfitToNextTarget, currency)} /{' '}
                              {formatCurrency(selectedRow.targetUnitAmount, currency)}
                            </strong>{' '}
                            ({isBn ? 'আরো দরকার' : 'need'}{' '}
                            <strong className="font-mono">{formatCurrency(selectedRow.neededForNextTarget, currency)}</strong>)
                          </span>
                        </div>
                      </div>
                    )}
                </div>

                {/* Sale History & Item-Wise Commission Breakdown Card */}
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div>
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                          {historyViewMode === 'items'
                            ? isBn
                              ? `কোন আইটেমে কত কমিশন (${selectedAgentItems.length})`
                              : `Item-Wise Commission (${selectedAgentItems.length})`
                            : isBn
                            ? `বিল অনুযায়ী বিক্রয় ইতিহাস (${selectedAgentSales.length})`
                            : `Sale History By Bill (${selectedAgentSales.length})`}
                        </h3>
                        <p className="text-[11px] text-slate-500">{periodLabel}</p>
                      </div>

                      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setHistoryViewMode('items')}
                          className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                            historyViewMode === 'items'
                              ? 'bg-blue-900 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {isBn ? 'আইটেম ভিত্তিক কমিশন' : 'By Item (Commission)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryViewMode('invoices')}
                          className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                            historyViewMode === 'invoices'
                              ? 'bg-blue-900 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {isBn ? 'বিল ভিত্তিক ইতিহাস' : 'By Invoice'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryViewMode('handovers')}
                          className={`px-2.5 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                            historyViewMode === 'handovers'
                              ? 'bg-emerald-700 text-white'
                              : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {isBn
                            ? `হ্যান্ডওভার (${selectedRow.handoverRecords.length})`
                            : `Handovers (${selectedRow.handoverRecords.length})`}
                        </button>
                      </div>
                    </div>

                    <div className="relative sm:w-56">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2 pointer-events-none" />
                      <input
                        type="text"
                        value={historySearch}
                        onChange={(e) => setHistorySearch(e.target.value)}
                        placeholder={isBn ? 'বিল নং, কাস্টমার বা পণ্য...' : 'Filter invoice, customer, item...'}
                        className="w-full pl-8 pr-3 py-1 text-xs bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {historyViewMode === 'handovers' ? (
                    selectedRow.handoverRecords.length === 0 ? (
                      <div className="p-8 text-center space-y-3">
                        <p className="text-xs text-slate-500">
                          {isBn
                            ? 'এই সময়কালে এই এজেন্টের কোনো ক্যাশ হ্যান্ডওভার রেকর্ড নেই।'
                            : 'No cash handovers recorded for this agent in the selected period.'}
                        </p>
                        {onSaveAgentHandover && (
                          <button
                            type="button"
                            onClick={() => openHandoverModal(selectedRow.agent.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            <span>{isBn ? 'হ্যান্ডওভার যুক্ত করুন' : 'Record Cash Handover'}</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase text-slate-500">
                              <th className="py-2.5 px-3">{isBn ? 'তারিখ ও ভাউচার' : 'Date & Voucher'}</th>
                              <th className="py-2.5 px-3">{isBn ? 'কোথায় জমা হয়েছে' : 'Destination'}</th>
                              <th className="py-2.5 px-3">{isBn ? 'রেফারেন্স / নোট' : 'Reference / Note'}</th>
                              <th className="py-2.5 px-3 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                              <th className="py-2.5 px-3 text-right">{isBn ? 'অ্যাকশন' : 'Action'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedRow.handoverRecords.map((h) => (
                              <tr key={h.id} className="hover:bg-slate-50/80 transition-colors">
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <div className="font-mono font-bold text-slate-900">
                                    {extractLocalDateString(h.date) || h.date.slice(0, 10)}
                                  </div>
                                  <div className="text-[10.5px] font-mono text-slate-500">{h.id}</div>
                                </td>
                                <td className="py-2.5 px-3">
                                  {h.destination === 'cash_drawer' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[11px]">
                                      <Wallet className="w-3 h-3" />
                                      {isBn ? 'দোকানের ক্যাশ ড্রয়ার' : 'Shop Cash Drawer'}
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-800 font-semibold text-[11px]">
                                      <Landmark className="w-3 h-3" />
                                      {h.bankName || 'Bank Account'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-slate-600">
                                  {[h.referenceNo, h.note].filter(Boolean).join(' · ') || h.recordedBy || '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                                  {formatCurrency(h.amount, currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    {onSaveAgentHandover && (
                                      <button
                                        type="button"
                                        onClick={() => openHandoverModal(h.agentId, h)}
                                        className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                                        title={isBn ? 'এডিট' : 'Edit'}
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {canDeleteRecords && onDeleteAgentHandover && (
                                      <button
                                        type="button"
                                        onClick={() => setDeleteTargetHandover(h)}
                                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                                        title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )
                  ) : selectedAgentSales.length === 0 ? (
                    <div className="p-8 text-center space-y-3">
                      <p className="text-xs text-slate-500">
                        {isBn
                          ? 'এই সময়কালে এই স্টাফ/এজেন্টের নামে কোনো বিক্রয় রেকর্ড নেই।'
                          : 'No sales attributed to this agent in the selected period.'}
                      </p>
                      <div className="flex items-center justify-center gap-2">
                        {onStartNewSaleForAgent && (
                          <button
                            type="button"
                            onClick={() => onStartNewSaleForAgent(selectedRow.agent.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isBn ? 'নতুন বিক্রয় করুন' : 'Create New Sale'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIsAssignModalOpen(true)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>{isBn ? 'আগের বিল যুক্ত করুন' : 'Assign Existing Bill'}</span>
                        </button>
                      </div>
                    </div>
                  ) : historyViewMode === 'items' ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase text-slate-500">
                            <th className="py-2.5 px-3">{isBn ? 'তারিখ ও বিল' : 'Date & Invoice'}</th>
                            <th className="py-2.5 px-3">{isBn ? 'আইটেম / পণ্যের নাম' : 'Item / Product'}</th>
                            <th className="py-2.5 px-3 text-center">{isBn ? 'সংখ্যা' : 'Qty'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'বিক্রয় মূল্য' : 'Sale Amt'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'আইটেম লাভ' : 'Item Profit'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'আইটেম কমিশন' : 'Item Comm.'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedAgentItems.map((itemRow, idx) => (
                            <tr key={`${itemRow.invoiceId}-${itemRow.productId}-${idx}`} className="hover:bg-slate-50/80 transition-colors">
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className="font-mono font-bold text-blue-900">{itemRow.invoiceId}</div>
                                <div className="text-[10.5px] text-slate-500 font-mono">{itemRow.localDate}</div>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-900">{itemRow.productName}</div>
                                <div className="text-[10.5px] text-slate-500">
                                  {itemRow.customerName} · {itemRow.category}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-700">
                                {itemRow.quantity}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                {formatCurrency(itemRow.lineTotal, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                                {formatCurrency(itemRow.itemProfit, currency)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-extrabold text-amber-700 tabular-nums whitespace-nowrap">
                                {formatCurrency(itemRow.commission, currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-slate-200 bg-slate-50 font-bold text-xs">
                            <td className="py-2.5 px-3" colSpan={2}>
                              {isBn ? 'মোট হিসাব' : 'ITEMIZED TOTALS'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono">
                              {selectedAgentItems.reduce((s, it) => s + it.quantity, 0)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {formatCurrency(selectedAgentItems.reduce((s, it) => s + it.lineTotal, 0), currency)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-emerald-700 tabular-nums">
                              {formatCurrency(selectedAgentItems.reduce((s, it) => s + it.itemProfit, 0), currency)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono text-amber-700 tabular-nums">
                              {formatCurrency(selectedAgentItems.reduce((s, it) => s + it.commission, 0), currency)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-[10.5px] font-bold uppercase text-slate-500">
                            <th className="py-2.5 px-3">{isBn ? 'তারিখ ও বিল' : 'Date & Invoice'}</th>
                            <th className="py-2.5 px-3">{isBn ? 'কাস্টমার' : 'Customer'}</th>
                            <th className="py-2.5 px-3">{isBn ? 'পণ্য সমূহ' : 'Items'}</th>
                            <th className="py-2.5 px-3">{isBn ? 'পেমেন্ট' : 'Payment'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'বিল মোট' : 'Total'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'লাভ' : 'Profit'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'কমিশন' : 'Comm.'}</th>
                            <th className="py-2.5 px-3 text-right">{isBn ? 'অ্যাকশন' : 'Action'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedAgentSales.map((rowItem) => {
                            const inv = rowItem.invoice;
                            const firstItem = inv.items?.[0]?.productName || '-';
                            const extraCount = (inv.items?.length || 0) - 1;
                            return (
                              <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <div className="font-mono font-bold text-blue-900">{inv.id}</div>
                                  <div className="text-[10.5px] text-slate-500 font-mono">
                                    {rowItem.localDate}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-semibold text-slate-900">
                                    {inv.customerName || 'Walk-in Customer'}
                                  </div>
                                  {inv.customerPhone && (
                                    <div className="text-[10.5px] text-slate-500 font-mono">
                                      {inv.customerPhone}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 max-w-[180px]">
                                  <div className="truncate text-slate-700 font-medium" title={firstItem}>
                                    {firstItem}
                                  </div>
                                  {extraCount > 0 && (
                                    <div className="text-[10.5px] text-slate-400">
                                      +{extraCount} {isBn ? 'আরো পণ্য' : 'more item(s)'}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap">
                                  <div className="text-slate-700 font-medium">{inv.paymentMethod}</div>
                                  <span
                                    className={`inline-block text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                                      inv.paymentStatus === 'Paid'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : inv.paymentStatus === 'Partial'
                                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                                        : 'bg-rose-50 text-rose-700 border-rose-200'
                                    }`}
                                  >
                                    {inv.paymentStatus}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                  {formatCurrency(rowItem.saleTotal, currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                                  {formatCurrency(rowItem.profit, currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-semibold text-amber-700 tabular-nums whitespace-nowrap">
                                  {formatCurrency(rowItem.commission, currency)}
                                </td>
                                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => onViewInvoice(inv)}
                                      className="p-1.5 rounded-lg text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                                      title={isBn ? 'ইনভয়েস দেখুন' : 'View Invoice'}
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleAssignOrUnassignInvoice(inv, null)}
                                      disabled={assignBusyInvoiceId === inv.id}
                                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                      title={isBn ? 'এজেন্ট থেকে সরান' : 'Remove from Agent'}
                                    >
                                      <Unlink className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* ADD / EDIT FIELD SALE AGENT MODAL */}
      {isAgentModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto overscroll-contain">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-xl w-full overflow-hidden my-auto">
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Briefcase className="w-5 h-5 text-amber-300" />
                <div>
                  <h3 className="text-sm font-extrabold">
                    {editingAgent
                      ? isBn
                        ? 'স্টাফ / এজেন্ট তথ্য এডিট'
                        : 'Edit Staff / Field Agent'
                      : isBn
                      ? 'নতুন স্টাফ / ফিল্ড সেলস এজেন্ট যোগ'
                      : 'Add Field Sale Agent / Staff'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {isBn
                      ? 'বেতন এবং কমিশন উভয়ই সম্পূর্ণ ঐচ্ছিক'
                      : 'Salary and Commission are both optional'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAgentModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAgentSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'এজেন্ট / স্টাফের নাম *' : 'Full Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={isBn ? 'যেমন: করিম আহমেদ' : 'e.g. Karim Ahmed'}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'মোবাইল নম্বর' : 'Phone Number'}
                  </label>
                  <input
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+973 ..."
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'পদবী / রোল' : 'Role Title'}
                  </label>
                  <input
                    type="text"
                    value={formRoleTitle}
                    onChange={(e) => setFormRoleTitle(e.target.value)}
                    placeholder="Field Sale Agent"
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'দায়িত্বপ্রাপ্ত এলাকা / রুট' : 'Assigned Area / Route'}
                  </label>
                  <input
                    type="text"
                    value={formAreaOrRoute}
                    onChange={(e) => setFormAreaOrRoute(e.target.value)}
                    placeholder={isBn ? 'যেমন: সিত্রা / মানামা' : 'e.g. Sitra / Manama'}
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {isBn ? 'আইডি / সিপিআর নম্বর' : 'CPR / ID Number'}
                  </label>
                  <input
                    type="text"
                    value={formCprOrId}
                    onChange={(e) => setFormCprOrId(e.target.value)}
                    placeholder="Optional"
                    className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 font-mono focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? 'যোগদানের তারিখ' : 'Joined Date'}
                    </label>
                    <input
                      type="date"
                      value={formJoinedDate}
                      onChange={(e) => setFormJoinedDate(e.target.value)}
                      className="w-full text-xs px-2.5 py-2 rounded-xl border border-slate-300 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? 'স্ট্যাটাস' : 'Status'}
                    </label>
                    <select
                      value={formStatus}
                      onChange={(e) => setFormStatus(e.target.value as 'active' | 'inactive')}
                      className="w-full text-xs px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                    >
                      <option value="active">{isBn ? 'সক্রিয়' : 'Active'}</option>
                      <option value="inactive">{isBn ? 'নিষ্ক্রিয়' : 'Inactive'}</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Optional Salary Block */}
              <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      {isBn ? 'মাসিক বেতন (ঐচ্ছিক)' : 'Monthly Base Salary (Optional)'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isBn
                        ? 'দরকার না হলে এটি বন্ধ রাখতে পারেন।'
                        : 'Leave disabled if this agent works without fixed salary.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormSalaryEnabled((prev) => !prev)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      formSalaryEnabled
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {formSalaryEnabled ? (isBn ? 'চালু' : 'Enabled') : isBn ? 'বন্ধ (ঐচ্ছিক)' : 'Off (Optional)'}
                  </button>
                </div>

                {formSalaryEnabled && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? `মাসিক বেতন (${currency})` : `Monthly Salary Amount (${currency})`}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={formBaseSalary}
                      onChange={(e) => setFormBaseSalary(e.target.value)}
                      placeholder="0.000"
                      className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono font-bold"
                    />
                  </div>
                )}
              </div>

              {/* Optional Commission Block */}
              <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-extrabold text-slate-900">
                      {isBn ? 'বিক্রয় কমিশন (ঐচ্ছিক)' : 'Sales Commission (Optional)'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isBn
                        ? 'শতাংশ (%) অথবা প্রতি বিলে নির্দিষ্ট টাকা দিতে পারেন, বা বন্ধ রাখতে পারেন।'
                        : 'Enable % of sale or fixed amount per invoice, or keep turned off.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormCommissionEnabled((prev) => !prev)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                      formCommissionEnabled
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {formCommissionEnabled ? (isBn ? 'চালু' : 'Enabled') : isBn ? 'বন্ধ (ঐচ্ছিক)' : 'Off (Optional)'}
                  </button>
                </div>

                {formCommissionEnabled && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        {isBn ? 'কমিশনের ধরন' : 'Commission Calculation Method'}
                      </label>
                      <select
                        value={formCommissionType}
                        onChange={(e) => {
                          const next = e.target.value as AgentCommissionType;
                          setFormCommissionType(next);
                        }}
                        className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                      >
                        <option value="profit_target">
                          {isBn
                            ? 'লাভের কাস্টম টার্গেট (যেমন: প্রতি ১০ BHD লাভে ০.৫০০ BHD)'
                            : `Custom Profit Target (Every X ${currency} Profit -> Y ${currency})`}
                        </option>
                        <option value="profit_percentage">
                          {isBn ? 'নেট লাভের শতাংশ (% of Net Profit)' : 'Percentage (%) of Net Profit'}
                        </option>
                        <option value="percentage">
                          {isBn ? 'মোট বিক্রয়ের % (Percentage of Sale)' : 'Percentage (%) of Bill Sale Total'}
                        </option>
                        <option value="fixed_per_sale">
                          {isBn ? `প্রতি বিলে নির্দিষ্ট (${currency})` : `Fixed Amount per Bill (${currency})`}
                        </option>
                      </select>
                    </div>

                    {formCommissionType === 'profit_target' ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {isBn
                                ? `প্রতি কত লাভের টার্গেট? (${currency})`
                                : `Profit Target Amount (${currency})`}
                            </label>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={formCommissionTargetAmount}
                              onChange={(e) => setFormCommissionTargetAmount(e.target.value)}
                              placeholder="10.000"
                              className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono font-bold"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-bold text-slate-700 mb-1">
                              {isBn
                                ? `টার্গেট পূর্ণ হলে কমিশন (${currency})`
                                : `Commission Per Completed Target (${currency})`}
                            </label>
                            <input
                              type="number"
                              step="0.001"
                              min="0"
                              value={formCommissionRate}
                              onChange={(e) => setFormCommissionRate(e.target.value)}
                              placeholder="0.500"
                              className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono font-bold"
                            />
                          </div>
                        </div>

                        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-900">
                          {isBn
                            ? `নিয়ম: এজেন্ট প্রতি ${Number(formCommissionTargetAmount) || 0} ${currency} নেট লাভ (Profit) সম্পূর্ণ করলে ${
                                Number(formCommissionRate) || 0
                              } ${currency} কমিশন পাবে।`
                            : `Rule Preview: Every completed ${Number(formCommissionTargetAmount) || 0} ${currency} in Net Profit earns ${
                                Number(formCommissionRate) || 0
                              } ${currency} commission.`}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {formCommissionType === 'profit_percentage'
                            ? isBn
                              ? 'নেট লাভের কমিশন হার (%)'
                              : 'Profit Commission Rate (%)'
                            : formCommissionType === 'percentage'
                            ? isBn
                              ? 'বিক্রয়ের উপর কমিশন হার (%)'
                              : 'Sale Commission Rate (%)'
                            : isBn
                            ? `প্রতি বিলে কমিশন (${currency})`
                            : `Fixed Per Sale (${currency})`}
                        </label>
                        <input
                          type="number"
                          step={formCommissionType === 'fixed_per_sale' ? '0.001' : '0.1'}
                          min="0"
                          value={formCommissionRate}
                          onChange={(e) => setFormCommissionRate(e.target.value)}
                          placeholder={formCommissionType === 'fixed_per_sale' ? '0.500' : 'e.g. 5'}
                          className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono font-bold"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Notes (Optional)'}
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder={isBn ? 'অতিরিক্ত তথ্য বা চুক্তির বিবরণ...' : 'Additional staff details or notes...'}
                  className="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsAgentModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingAgent}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSavingAgent
                      ? isBn
                        ? 'সংরক্ষণ হচ্ছে...'
                        : 'Saving...'
                      : editingAgent
                      ? isBn
                        ? 'আপডেট সংরক্ষণ'
                        : 'Save Changes'
                      : isBn
                      ? 'এজেন্ট সংরক্ষণ করুন'
                      : 'Save Agent'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ASSIGN EXISTING INVOICE MODAL */}
      {isAssignModalOpen && selectedRow && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold">
                  {isBn
                    ? `"${selectedRow.agent.name}"-এর নামে ইনভয়েস যুক্ত করুন`
                    : `Assign Existing Invoices to ${selectedRow.agent.name}`}
                </h3>
                <p className="text-[11px] text-slate-400">
                  {isBn
                    ? 'আগের করা যেকোনো ইনভয়েস এই এজেন্টের বিক্রয় ইতিহাসে যুক্ত করুন'
                    : 'Link existing sales invoices to include them in this agent’s report & history'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2.5 bg-slate-50">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={assignSearch}
                  onChange={(e) => setAssignSearch(e.target.value)}
                  placeholder={isBn ? 'বিল নম্বর, কাস্টমার নাম বা ফোন...' : 'Search invoice #, customer, phone...'}
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-xl"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={assignShowAllInvoices}
                  onChange={(e) => setAssignShowAllInvoices(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>{isBn ? 'অন্যান্য এজেন্টের বিলও দেখুন' : 'Show already assigned bills'}</span>
              </label>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {assignableInvoices.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {isBn
                    ? 'যুক্ত করার মতো কোনো আন-অ্যাসাইন্ড ইনভয়েস পাওয়া যায়নি।'
                    : 'No matching invoices available to assign.'}
                </div>
              ) : (
                assignableInvoices.map((inv) => {
                  const isAssignedHere = inv.agentId === selectedRow.agent.id;
                  return (
                    <div
                      key={inv.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-xs text-blue-900">{inv.id}</span>
                          <span className="text-[11px] text-slate-500 font-mono">
                            {extractLocalDateString(inv.date)}
                          </span>
                          {inv.agentName && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 text-slate-600">
                              {isBn ? 'বর্তমান:' : 'Current:'} {inv.agentName}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-700 font-medium truncate mt-0.5">
                          {inv.customerName || 'Walk-in Customer'} ·{' '}
                          <span className="font-mono font-bold">
                            {formatCurrency(inv.total, currency)}
                          </span>
                        </div>
                      </div>

                      {isAssignedHere ? (
                        <button
                          type="button"
                          onClick={() => handleAssignOrUnassignInvoice(inv, null)}
                          disabled={assignBusyInvoiceId === inv.id}
                          className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold cursor-pointer shrink-0"
                        >
                          {isBn ? 'সরান' : 'Unassign'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAssignOrUnassignInvoice(inv, selectedRow.agent)}
                          disabled={assignBusyInvoiceId === inv.id}
                          className="px-3 py-1.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold cursor-pointer shrink-0"
                        >
                          {isBn ? 'যুক্ত করুন' : 'Assign'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setIsAssignModalOpen(false)}
                className="px-4 py-1.5 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
              >
                {isBn ? 'বন্ধ করুন' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AGENT CASH HANDOVER MODAL */}
      {isHandoverModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden my-auto">
            <div className="px-5 py-4 bg-emerald-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ArrowRightLeft className="w-5 h-5 text-emerald-300" />
                <div>
                  <h3 className="text-sm font-extrabold">
                    {editingHandover
                      ? isBn
                        ? 'ক্যাশ হ্যান্ডওভার এডিট করুন'
                        : 'Edit Agent Cash Handover'
                      : isBn
                      ? 'এজেন্টের হাতে থাকা ক্যাশ জমা নিন'
                      : 'Record Agent Cash Handover'}
                  </h3>
                  <p className="text-[11px] text-emerald-200">
                    {isBn
                      ? 'এজেন্টের হ্যান্ড ক্যাশ দোকানের ড্রয়ার বা ব্যাংক অ্যাকাউন্টে জমা হবে'
                      : 'Moves cash from Agent Hand Cash into Shop Drawer or Bank Account'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsHandoverModalOpen(false)}
                className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveHandoverSubmit} className="p-5 space-y-4 text-xs">
              {handoverError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 font-semibold">
                  {handoverError}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'এজেন্ট / স্টাফ নির্বাচন করুন *' : 'Agent / Staff *'}
                </label>
                <select
                  value={handoverAgentId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setHandoverAgentId(nextId);
                    if (!editingHandover) {
                      const nextRow = report.rows.find((r) => r.agent.id === nextId);
                      setHandoverAmount(
                        nextRow && nextRow.handCashBalance > 0
                          ? nextRow.handCashBalance.toFixed(3)
                          : ''
                      );
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                >
                  {report.rows.map((r) => (
                    <option key={r.agent.id} value={r.agent.id}>
                      {r.agent.name} — Hand Cash: {formatCurrency(r.handCashBalance, currency)}
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const targetRow = report.rows.find((r) => r.agent.id === handoverAgentId);
                if (!targetRow) return null;
                const avail =
                  targetRow.handCashBalance +
                  (editingHandover && editingHandover.agentId === targetRow.agent.id
                    ? Number(editingHandover.amount) || 0
                    : 0);
                return (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-bold uppercase text-amber-800">
                        {isBn ? 'বর্তমান হ্যান্ড ক্যাশ ব্যালেন্স' : 'Available Hand Cash'}
                      </div>
                      <div className="text-sm font-black font-mono text-amber-950">
                        {formatCurrency(avail, currency)}
                      </div>
                    </div>
                    {avail > 0 && (
                      <button
                        type="button"
                        onClick={() => setHandoverAmount(avail.toFixed(3))}
                        className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {isBn ? 'সম্পূর্ণ বসিয়ে দিন' : 'Use Full Balance'}
                      </button>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? `হ্যান্ডওভার পরিমাণ (${currency}) *` : `Handover Amount (${currency}) *`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={handoverAmount}
                    onChange={(e) => setHandoverAmount(e.target.value)}
                    placeholder="0.000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-sm focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'তারিখ *' : 'Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={handoverDate}
                    onChange={(e) => setHandoverDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1.5">
                  {isBn ? 'জমা দেওয়ার স্থান *' : 'Deposit Destination *'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setHandoverDestination('cash_drawer')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                      handoverDestination === 'cash_drawer'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <Wallet className="w-4 h-4 text-emerald-700 shrink-0" />
                    <div>
                      <div className="font-bold">
                        {isBn ? 'দোকানের ক্যাশ ড্রয়ার' : 'Shop Cash Drawer'}
                      </div>
                      <div className="text-[10.5px] text-slate-500">
                        {isBn ? 'সরাসরি নগদ ড্রয়ারে যোগ' : 'Add to Main Cash Drawer'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setHandoverDestination('bank')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                      handoverDestination === 'bank'
                        ? 'border-blue-600 bg-blue-50 text-blue-950'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <Landmark className="w-4 h-4 text-blue-700 shrink-0" />
                    <div>
                      <div className="font-bold">
                        {isBn ? 'ব্যাংক অ্যাকাউন্ট' : 'Bank Account'}
                      </div>
                      <div className="text-[10.5px] text-slate-500">
                        {isBn ? 'ব্যাংকে সরাসরি জমা' : 'Deposit to Bank'}
                      </div>
                    </div>
                  </button>
                </div>
              </div>

              {handoverDestination === 'bank' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ব্যাংক অ্যাকাউন্ট নির্বাচন করুন' : 'Select Bank Account'}
                  </label>
                  {activeBankAccounts.length === 0 ? (
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-[11px]">
                      {isBn
                        ? 'কোনো আলাদা ব্যাংক অ্যাকাউন্ট যোগ করা নেই—সাধারণ ব্যাংক ব্যালেন্সে জমা হবে (Cash & Bank থেকে ব্যাংক অ্যাকাউন্ট যোগ করতে পারেন)।'
                        : 'No individual bank accounts added yet — deposit will post to general Shop Bank balance (add accounts in Cash & Bank).'}
                    </div>
                  ) : (
                    <select
                      value={handoverBankAccountId}
                      onChange={(e) => setHandoverBankAccountId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold"
                    >
                      {activeBankAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.bankName}
                          {acc.accountName ? ` (${acc.accountName})` : ''}
                          {acc.accountNumber ? ` - ${acc.accountNumber.slice(-4)}` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'স্লিপ / রেফারেন্স নং' : 'Reference / Slip No'}
                  </label>
                  <input
                    type="text"
                    value={handoverReferenceNo}
                    onChange={(e) => setHandoverReferenceNo(e.target.value)}
                    placeholder="e.g. SLIP-204"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'গ্রহণকারী (Received By)' : 'Received / Recorded By'}
                  </label>
                  <input
                    type="text"
                    value={handoverRecordedBy}
                    onChange={(e) => setHandoverRecordedBy(e.target.value)}
                    placeholder="Owner / Cashier"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={handoverNote}
                  onChange={(e) => setHandoverNote(e.target.value)}
                  placeholder={isBn ? 'যেমন: রাতের হিসাব হ্যান্ডওভার' : 'e.g. End of route cash handover'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsHandoverModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingHandover}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSavingHandover
                      ? isBn
                        ? 'সংরক্ষণ হচ্ছে...'
                        : 'Saving...'
                      : editingHandover
                      ? isBn
                        ? 'হ্যান্ডওভার আপডেট'
                        : 'Update Handover'
                      : isBn
                      ? 'হ্যান্ডওভার নিশ্চিত করুন'
                      : 'Confirm Handover'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE HANDOVER CONFIRM MODAL */}
      {deleteTargetHandover && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-sm w-full p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-slate-900">
                {isBn ? 'হ্যান্ডওভার মুছে ফেলুন?' : 'Delete Handover Record?'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isBn
                  ? `ভাউচার ${deleteTargetHandover.id} (${formatCurrency(
                      deleteTargetHandover.amount,
                      currency
                    )}) মুছে ফেললে এজেন্ট "${deleteTargetHandover.agentName}"-এর হ্যান্ড ক্যাশে টাকা ফেরত যাবে।`
                  : `Deleting voucher ${deleteTargetHandover.id} (${formatCurrency(
                      deleteTargetHandover.amount,
                      currency
                    )}) will restore this amount to ${deleteTargetHandover.agentName}'s Hand Cash balance.`}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetHandover(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteHandover}
                disabled={isDeletingHandover}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {isDeletingHandover ? (isBn ? 'মুছছে...' : 'Deleting...') : isBn ? 'হ্যাঁ, মুছুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE AGENT CONFIRM MODAL */}
      {deleteTargetAgent && (
        <div className="fixed inset-0 z-[80] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-sm w-full p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-extrabold text-slate-900">
                {isBn ? 'স্টাফ / এজেন্ট মুছে ফেলুন' : 'Delete Field Sale Agent'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isBn
                  ? `আপনি কি নিশ্চিত "${deleteTargetAgent.name}"-কে তালিকা থেকে মুছে ফেলতে চান? তার পূর্বের ইনভয়েসগুলো মুছে যাবে না।`
                  : `Are you sure you want to delete "${deleteTargetAgent.name}"? Existing invoices will remain safely in your sales records.`}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTargetAgent(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteAgent}
                disabled={isDeletingAgent}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                {isDeletingAgent ? (isBn ? 'মুছছে...' : 'Deleting...') : isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
