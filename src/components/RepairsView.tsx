import React, { useState, useMemo, useRef } from 'react';
import {
  Wrench,
  PlusCircle,
  Search,
  Printer,
  Smartphone,
  Phone,
  CheckCircle2,
  X,
  Edit2,
  Trash2,
  Lock,
  Filter,
  MessageCircle,
  FileText,
  Receipt,
  EyeOff,
  Zap,
  MessageSquare,
  ExternalLink,
  Copy,
  Check,
  Download,
  Image as ImageIcon,
} from 'lucide-react';
import {
  BankAccount,
  Invoice,
  PaymentMethod,
  RepairJob,
  RepairStatus,
  ShopSettings,
} from '../types';
import {
  PaymentSettlementMetadata,
  buildRecordPaymentFields,
  isBankLinkedPaymentMethod,
  isBenefitPayPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector, BenefitPayConfirmModal } from './BenefitPayAlertModal';
import { formatCurrency, formatDate, generateWhatsAppRepairText } from '../utils/helpers';
import {
  findDuplicateRepairForImei,
  generateUniqueRepairTokenId,
} from '../utils/dedupe';
import { Language } from '../utils/i18n';
import {
  generateInlineBarcodeSvg,
  isDesktopApp,
} from '../utils/thermalReceiptPrinter';
import { printThermalRepairTicketSmart } from '../utils/silentPrintBridge';
import { rsAlert, rsConfirm } from './RSDialog';
import { sendRepairViaWhatsAppBackend } from '../utils/whatsappBackendClient';
import { getActiveStorageShopId } from '../utils/storage';
import { DEFAULT_MAIN_SHOP_ID } from '../utils/rbac';
import {
  copyRepairTicketPngToClipboard,
  dispatchWhatsAppRepairTicket,
  generateRepairTicketPngBlob,
} from '../utils/whatsappDispatch';
import { triggerBlobDownload } from '../utils/invoicePdfShare';

export interface RepairCompletionPayload extends PaymentSettlementMetadata {
  totalBill: number;
  partsCost: number;
  serviceCharge: number;
  paidAmount: number;
  paymentMethod: PaymentMethod;
  notes?: string;
}

interface RepairsViewProps {
  repairs: RepairJob[];
  invoices?: Invoice[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  onSaveRepair: (repair: RepairJob) => void;
  onDeleteRepair: (repairId: string) => void;
  onCompleteRepairToInvoice?: (
    repair: RepairJob,
    settlement: RepairCompletionPayload
  ) => Promise<Invoice | void> | void;
  onViewInvoice?: (invoice: Invoice) => void;
  language?: Language;
  canDeleteRecords?: boolean;
}

const FAULT_OPTIONS_EN = [
  'Display / Broken Screen',
  'Battery Replacement',
  'Charging Port / Not Charging',
  'Water Damage / Liquid Issue',
  'Speaker / Mic / Audio Problem',
  'Dead / Motherboard IC Issue',
  'Camera Problem',
  'Software / FRP / Flashing',
  'Body / Housing / Back Glass',
  'Other / Custom Service',
];

const FAULT_OPTIONS_BN = [
  'ডিসপ্লে সমস্যা / স্ক্রিন ভাঙা',
  'ব্যাটারি পরিবর্তন',
  'চার্জিং পোর্ট / চার্জ সমস্যা',
  'পানিতে পড়া / লিকুইড ড্যামেজ',
  'স্পিকার / মাইক / অডিও সমস্যা',
  'মাদারবোর্ড / ডেড সমস্যা',
  'ক্যামেরা সমস্যা',
  'সফটওয়্যার / এফআরপি লক',
  'বডি / ব্যাক গ্লাস পরিবর্তন',
  'অন্যান্য সার্ভিসিং কাজ',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'BenefitPay',
  'Card',
  'Bank Transfer',
  'Credit / Due',
];

export const RepairsView: React.FC<RepairsViewProps> = ({
  repairs,
  invoices = [],
  bankAccounts = [],
  settings,
  onSaveRepair,
  onDeleteRepair,
  onCompleteRepairToInvoice,
  onViewInvoice,
  language = 'en',
  canDeleteRecords = true,
}) => {
  const isBn = language === 'bn';
  const FAULT_OPTIONS = isBn ? FAULT_OPTIONS_BN : FAULT_OPTIONS_EN;
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRepair, setEditingRepair] = useState<RepairJob | null>(null);
  const [printingRepair, setPrintingRepair] = useState<RepairJob | null>(null);

  // Complete -> Invoice Modal State
  const [completingRepair, setCompletingRepair] = useState<RepairJob | null>(null);
  const [completeData, setCompleteData] = useState<{
    totalBill: number;
    partsCost: number;
    serviceCharge: number;
    paidAmount: number;
    paymentMethod: PaymentMethod;
    bankAccountId?: string;
    notes: string;
  }>({
    totalBill: 0,
    partsCost: 0,
    serviceCharge: 0,
    paidAmount: 0,
    paymentMethod: 'Cash',
    bankAccountId: '',
    notes: '',
  });
  const [isSubmittingComplete, setIsSubmittingComplete] = useState(false);
  const [benefitPayConfirm, setBenefitPayConfirm] = useState<{
    amount: number;
    initialBankId?: string;
    target: { kind: 'repair_form'; printAfterSave: boolean } | { kind: 'complete_invoice' };
  } | null>(null);
  const [repairNotification, setRepairNotification] = useState<string | null>(null);
  const [whatsAppModalRepair, setWhatsAppModalRepair] = useState<RepairJob | null>(null);
  const [waTargetPhone, setWaTargetPhone] = useState('');
  const [waPhoneWarning, setWaPhoneWarning] = useState('');
  const [waTextCopied, setWaTextCopied] = useState(false);
  const [waPngCopied, setWaPngCopied] = useState(false);

  // Form State
  const [formData, setFormData] = useState<{
    id?: string;
    customerName: string;
    customerPhone: string;
    deviceModel: string;
    imeiOrSerial: string;
    problemDescription: string;
    faultCategory: string;
    securityLockNote: string;
    estimatedCost: number;
    partsCost: number;
    serviceCharge: number;
    advancePaid: number;
    paymentMethod: PaymentMethod;
    bankAccountId?: string;
    status: RepairStatus;
    technicianName: string;
    deliveryDate: string;
    notes: string;
  }>({
    customerName: '',
    customerPhone: '',
    deviceModel: '',
    imeiOrSerial: '',
    problemDescription: '',
    faultCategory: FAULT_OPTIONS[0],
    securityLockNote: '',
    estimatedCost: 0,
    partsCost: 0,
    serviceCharge: 0,
    advancePaid: 0,
    paymentMethod: 'Cash',
    status: 'Received',
    technicianName: '',
    deliveryDate: '',
    notes: '',
  });

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const isSavingRepairRef = useRef(false);

  // Map invoiceId -> Invoice for instant lookup
  const invoiceMap = useMemo(() => {
    const map = new Map<string, Invoice>();
    invoices.forEach((inv) => {
      if (inv && inv.id) map.set(inv.id, inv);
    });
    return map;
  }, [invoices]);

  // Summary Metrics
  const metrics = useMemo(() => {
    let pending = 0;
    let ready = 0;
    let delivered = 0;
    let totalEstimated = 0;
    let totalAdvance = 0;
    let totalDue = 0;

    repairs.forEach((r) => {
      if (r.status === 'Delivered') {
        delivered++;
      } else if (r.status === 'Ready') {
        ready++;
      } else if (r.status !== 'Cancelled') {
        pending++;
      }

      if (r.status !== 'Cancelled') {
        totalEstimated += r.estimatedCost || 0;
        totalAdvance += r.advancePaid || 0;
        totalDue += r.dueAmount || 0;
      }
    });

    return {
      totalCount: repairs.length,
      pending,
      ready,
      delivered,
      totalEstimated: +totalEstimated.toFixed(3),
      totalAdvance: +totalAdvance.toFixed(3),
      totalDue: +totalDue.toFixed(3),
    };
  }, [repairs]);

  // Filtered List
  const filteredRepairs = useMemo(() => {
    return repairs.filter((r) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        r.id.toLowerCase().includes(q) ||
        r.customerName.toLowerCase().includes(q) ||
        r.customerPhone.includes(q) ||
        r.deviceModel.toLowerCase().includes(q) ||
        (r.imeiOrSerial && r.imeiOrSerial.toLowerCase().includes(q)) ||
        (r.invoiceId && r.invoiceId.toLowerCase().includes(q)) ||
        r.problemDescription.toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'all' || r.status === statusFilter;

      return matchesSearch && matchesStatus;
    });
  }, [repairs, searchQuery, statusFilter]);

  const handleOpenAdd = () => {
    setEditingRepair(null);
    const autoId = generateUniqueRepairTokenId(repairs);
    setFormData({
      id: autoId,
      customerName: '',
      customerPhone: '',
      deviceModel: '',
      imeiOrSerial: '',
      problemDescription: '',
      faultCategory: FAULT_OPTIONS[0],
      securityLockNote: '',
      estimatedCost: 0,
      partsCost: 0,
      serviceCharge: 0,
      advancePaid: 0,
      paymentMethod: 'Cash',
      bankAccountId: '',
      status: 'Received',
      technicianName: '',
      deliveryDate: '',
      notes: '',
    });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleOpenEdit = (repair: RepairJob) => {
    setEditingRepair(repair);
    const pCost = Number(repair.partsCost ?? repair.actualCost) || 0;
    const est = Number(repair.estimatedCost) || 0;
    const svc =
      typeof repair.serviceCharge === 'number'
        ? repair.serviceCharge
        : Math.max(0, +(est - pCost).toFixed(3));

    setFormData({
      id: repair.id,
      customerName: repair.customerName,
      customerPhone: repair.customerPhone || '',
      deviceModel: repair.deviceModel,
      imeiOrSerial: repair.imeiOrSerial || '',
      problemDescription: repair.problemDescription,
      faultCategory: repair.faultCategory || FAULT_OPTIONS[0],
      securityLockNote: repair.securityLockNote || '',
      estimatedCost: est,
      partsCost: pCost,
      serviceCharge: svc,
      advancePaid: repair.advancePaid,
      paymentMethod: repair.paymentMethod || 'Cash',
      bankAccountId: repair.bankAccountId || '',
      status: repair.status,
      technicianName: repair.technicianName || '',
      deliveryDate: repair.deliveryDate || '',
      notes: repair.notes || '',
    });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const handleQuickStatusChange = (repair: RepairJob, newStatus: RepairStatus) => {
    const updated: RepairJob = {
      ...repair,
      status: newStatus,
      updatedAt: new Date().toISOString(),
    };
    onSaveRepair(updated);
  };

  // Two-way billing helpers inside Add/Edit modal
  const handleFormPartsCostChange = (val: number) => {
    const parts = Math.max(0, Number(val) || 0);
    const nextTotal = +(parts + (formData.serviceCharge || 0)).toFixed(3);
    setFormData((prev) => ({
      ...prev,
      partsCost: parts,
      estimatedCost: nextTotal,
    }));
  };

  const handleFormServiceChargeChange = (val: number) => {
    const svc = Math.max(0, Number(val) || 0);
    const nextTotal = +((formData.partsCost || 0) + svc).toFixed(3);
    setFormData((prev) => ({
      ...prev,
      serviceCharge: svc,
      estimatedCost: nextTotal,
    }));
  };

  const handleFormTotalBillChange = (val: number) => {
    const total = Math.max(0, Number(val) || 0);
    const nextService = Math.max(0, +(total - (formData.partsCost || 0)).toFixed(3));
    setFormData((prev) => ({
      ...prev,
      estimatedCost: total,
      serviceCharge: nextService,
    }));
  };

  const submitForm = (printAfterSave: boolean, confirmedBankId?: string) => {
    if (isSavingRepairRef.current) return;
    const errors: Record<string, string> = {};

    if (!formData.customerName.trim()) {
      errors.customerName = isBn ? 'গ্রাহকের নাম আবশ্যক' : 'Customer Name is required';
    }
    if (!formData.customerPhone.trim()) {
      errors.customerPhone = isBn ? 'গ্রাহকের ফোন নম্বর আবশ্যক' : 'Customer Phone is required';
    }
    if (!formData.deviceModel.trim()) {
      errors.deviceModel = isBn ? 'ডিভাইসের মডেল আবশ্যক' : 'Device Brand & Model is required';
    }
    if (!formData.problemDescription.trim()) {
      errors.problemDescription = isBn ? 'সমস্যার বিবরণ লিখুন' : 'Please describe the fault';
    }
    if (formData.estimatedCost < 0) {
      errors.estimatedCost = isBn ? 'সঠিক বিল দিন' : 'Invalid total bill';
    }
    if (formData.advancePaid < 0) {
      errors.advancePaid = isBn ? 'সঠিক অগ্রিম দিন' : 'Invalid advance payment';
    }

    // Prevent duplicate active repair tickets for the exact same non-empty IMEI / Serial
    if (
      formData.imeiOrSerial.trim() &&
      formData.status !== 'Delivered' &&
      formData.status !== 'Cancelled'
    ) {
      const dupRepair = findDuplicateRepairForImei(
        formData.imeiOrSerial,
        repairs,
        editingRepair?.id
      );
      if (dupRepair) {
        errors.imeiOrSerial = isBn
          ? `এই IMEI/সিরিয়ালের জন্য ইতিমধ্যে সক্রিয় টিকিট (${dupRepair.id} - ${dupRepair.customerName}) চালু আছে।`
          : `An active repair ticket (${dupRepair.id} for ${dupRepair.customerName}) already exists with this IMEI/Serial.`;
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    const advPaidPreview = +Math.max(0, Number(formData.advancePaid) || 0).toFixed(3);
    if (
      confirmedBankId === undefined &&
      isBenefitPayPaymentMethod(formData.paymentMethod) &&
      advPaidPreview > 0.0001
    ) {
      setBenefitPayConfirm({
        amount: advPaidPreview,
        initialBankId:
          formData.bankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        target: { kind: 'repair_form', printAfterSave },
      });
      return;
    }

    isSavingRepairRef.current = true;
    try {
      const partsCost = +Math.max(0, Number(formData.partsCost) || 0).toFixed(3);
      const serviceCharge = +Math.max(0, Number(formData.serviceCharge) || 0).toFixed(3);
      const estCost = +Math.max(0, Number(formData.estimatedCost) || 0).toFixed(3);
      const advPaid = advPaidPreview;
      const dueAmount = Math.max(0, +(estCost - advPaid).toFixed(3));
      const nowIso = new Date().toISOString();

      const resolvedId = editingRepair
        ? editingRepair.id
        : formData.id && !repairs.some((r) => r.id === formData.id)
        ? formData.id
        : generateUniqueRepairTokenId(repairs);

      const settlementMeta = buildRecordPaymentFields({
        paymentMethod: formData.paymentMethod,
        paidAmount: advPaid,
        bankAccounts,
        selectedBankId: confirmedBankId ?? formData.bankAccountId,
        dateIso: editingRepair ? editingRepair.receivedDate : nowIso,
      });

      const finalRepair: RepairJob = {
        id: resolvedId,
        customerName: formData.customerName.trim(),
        customerPhone: formData.customerPhone.trim(),
        deviceModel: formData.deviceModel.trim(),
        imeiOrSerial: formData.imeiOrSerial.trim() || undefined,
        problemDescription: formData.problemDescription.trim(),
        faultCategory: formData.faultCategory,
        securityLockNote: formData.securityLockNote.trim() || undefined,
        estimatedCost: estCost,
        partsCost,
        serviceCharge,
        actualCost: partsCost,
        advancePaid: advPaid,
        dueAmount,
        paymentMethod: formData.paymentMethod,
        ...settlementMeta,
        status: formData.status,
        technicianName: formData.technicianName.trim() || undefined,
        receivedDate: editingRepair ? editingRepair.receivedDate : nowIso,
        deliveryDate: formData.deliveryDate || undefined,
        completedAt: editingRepair?.completedAt,
        invoiceId: editingRepair?.invoiceId,
        notes: formData.notes.trim() || undefined,
        createdAt: editingRepair ? editingRepair.createdAt : nowIso,
        updatedAt: nowIso,
      };

      onSaveRepair(finalRepair);
      setIsModalOpen(false);
      if (printAfterSave) {
        void printThermalRepairTicketSmart(finalRepair, settings, '80mm', false).then(
          (res) => {
            if (!res.printed) {
              void rsAlert(
                res.error || 'Silent thermal printer unavailable. Check Printer Settings.',
                isBn ? 'প্রিন্টার সতর্কতা' : 'Printer Warning'
              );
            }
          }
        );
      }
    } finally {
      setTimeout(() => {
        isSavingRepairRef.current = false;
      }, 250);
    }
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    submitForm(false);
  };

  // Open Complete Repair -> Invoice Modal
  const handleOpenCompleteModal = (repair: RepairJob) => {
    const pCost = +Math.max(0, Number(repair.partsCost ?? repair.actualCost) || 0).toFixed(3);
    const total = +Math.max(0, Number(repair.estimatedCost) || 0).toFixed(3);
    const svc =
      typeof repair.serviceCharge === 'number'
        ? +Math.max(0, repair.serviceCharge).toFixed(3)
        : Math.max(0, +(total - pCost).toFixed(3));

    setCompletingRepair(repair);
    setCompleteData({
      totalBill: total,
      partsCost: pCost,
      serviceCharge: svc,
      paidAmount: total, // Default to full collection on completion
      paymentMethod: repair.paymentMethod || 'Cash',
      bankAccountId: repair.bankAccountId || '',
      notes: repair.notes || '',
    });
  };

  const executeCompleteToInvoice = async (confirmedBankId?: string) => {
    if (!completingRepair || !onCompleteRepairToInvoice || isSubmittingComplete) return;

    setIsSubmittingComplete(true);
    try {
      const paidVal = +Math.max(0, Number(completeData.paidAmount) || 0).toFixed(3);
      const settlementMeta = buildRecordPaymentFields({
        paymentMethod: completeData.paymentMethod,
        paidAmount: paidVal,
        bankAccounts,
        selectedBankId: confirmedBankId ?? completeData.bankAccountId,
        dateIso: new Date().toISOString(),
      });
      await onCompleteRepairToInvoice(completingRepair, {
        totalBill: +Math.max(0, Number(completeData.totalBill) || 0).toFixed(3),
        partsCost: +Math.max(0, Number(completeData.partsCost) || 0).toFixed(3),
        serviceCharge: +Math.max(0, Number(completeData.serviceCharge) || 0).toFixed(3),
        paidAmount: paidVal,
        paymentMethod: completeData.paymentMethod,
        ...settlementMeta,
        notes: completeData.notes.trim() || undefined,
      });
      setCompletingRepair(null);
    } finally {
      setIsSubmittingComplete(false);
    }
  };

  const handleConfirmCompleteToInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingRepair || !onCompleteRepairToInvoice || isSubmittingComplete) return;
    const paidVal = +Math.max(0, Number(completeData.paidAmount) || 0).toFixed(3);
    if (isBenefitPayPaymentMethod(completeData.paymentMethod) && paidVal > 0.0001) {
      setBenefitPayConfirm({
        amount: paidVal,
        initialBankId:
          completeData.bankAccountId ||
          resolvePreferredBankForPayment(bankAccounts, 'BenefitPay')?.id,
        target: { kind: 'complete_invoice' },
      });
      return;
    }
    await executeCompleteToInvoice();
  };

  const getStatusBadge = (status: RepairStatus) => {
    switch (status) {
      case 'Received':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 border border-blue-200">
            {isBn ? 'রিসিভড' : 'Received'}
          </span>
        );
      case 'Diagnosing':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
            {isBn ? 'চেকিং' : 'Diagnosing'}
          </span>
        );
      case 'Waiting for Parts':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-purple-100 text-purple-800 border border-purple-200">
            {isBn ? 'পার্টসের অপেক্ষা' : 'Waiting for Parts'}
          </span>
        );
      case 'Ready':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
            {isBn ? 'ডেলিভারির জন্য প্রস্তুত' : 'Ready for Delivery'}
          </span>
        );
      case 'Delivered':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800 border border-slate-300">
            {isBn ? 'সম্পন্ন / ডেলিভার্ড' : 'Completed / Delivered'}
          </span>
        );
      case 'Cancelled':
        return (
          <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
            {isBn ? 'বাতিল' : 'Cancelled'}
          </span>
        );
    }
  };

  const formEstimatedProfit = Math.max(
    0,
    +((formData.estimatedCost || 0) - (formData.partsCost || 0)).toFixed(3)
  );
  const completeEstimatedProfit = Math.max(
    0,
    +((completeData.totalBill || 0) - (completeData.partsCost || 0)).toFixed(3)
  );

  const handleOpenRepairWhatsAppModal = (repair: RepairJob) => {
    setWhatsAppModalRepair(repair);
    setWaTargetPhone(repair.customerPhone || '');
    setWaPhoneWarning('');
    setWaTextCopied(false);
    setWaPngCopied(false);
  };

  const handleSendRepairWhatsApp = async (mode: 'desktop' | 'web') => {
    if (!whatsAppModalRepair) return;
    if (!waTargetPhone.trim()) {
      setWaPhoneWarning(isBn ? 'গ্রাহকের WhatsApp নম্বর দিন' : 'Customer phone number is required');
      return;
    }
    const targetRepair = whatsAppModalRepair;
    const phone = waTargetPhone.trim();
    setWhatsAppModalRepair(null);

    const res = await dispatchWhatsAppRepairTicket(targetRepair, settings, phone, mode);
    setRepairNotification(
      res.copiedToClipboard
        ? isBn
          ? `Repair Token #${targetRepair.id} WhatsApp-এ পাঠানো হয়েছে! Repair Ticket PNG ক্লিপবোর্ডে কপি আছে — চ্যাটে Ctrl+V / Paste করুন।`
          : `Repair Token #${targetRepair.id} dispatched to WhatsApp! Repair Ticket PNG copied to clipboard — press Ctrl+V (PC) or Paste (Mobile) in chat to attach.`
        : isBn
        ? `Repair Token #${targetRepair.id} WhatsApp-এ ওপেন হয়েছে।`
        : `Repair Token #${targetRepair.id} opened in WhatsApp.`
    );
    setTimeout(() => setRepairNotification(null), 6500);
  };

  const handleCopyRepairSummaryText = () => {
    if (!whatsAppModalRepair) return;
    const text = generateWhatsAppRepairText(whatsAppModalRepair, settings);
    void navigator.clipboard.writeText(text).then(() => {
      setWaTextCopied(true);
      setTimeout(() => setWaTextCopied(false), 3000);
    });
  };

  const handleCopyRepairPngOnly = async () => {
    if (!whatsAppModalRepair) return;
    const res = await copyRepairTicketPngToClipboard(whatsAppModalRepair, settings);
    if (res.copied) {
      setWaPngCopied(true);
      setTimeout(() => setWaPngCopied(false), 3500);
    } else if (res.blob) {
      triggerBlobDownload(res.blob, `Repair-Ticket-${whatsAppModalRepair.id}.png`);
    }
  };

  const handleDownloadRepairPngOnly = async () => {
    if (!whatsAppModalRepair) return;
    const blob = await generateRepairTicketPngBlob(whatsAppModalRepair, settings);
    if (blob) {
      triggerBlobDownload(blob, `Repair-Ticket-${whatsAppModalRepair.id}.png`);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {repairNotification && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-between gap-3 shadow-sm animate-in fade-in">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>{repairNotification}</span>
          </div>
          <button
            type="button"
            onClick={() => setRepairNotification(null)}
            className="text-emerald-600 hover:text-emerald-800 text-xs font-bold cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Header & Metrics */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-blue-100 text-blue-700">
                <Wrench className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  {isBn ? 'সার্ভিসিং ও মেরামত খাতা' : 'Mobile Servicing & Repairs'}
                </h1>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'টোটাল বিল, স্পেয়ার পার্টস খরচ ও সার্ভিস চার্জ সেট করুন, থার্মাল টিকিট প্রিন্ট করুন এবং সম্পন্ন হলে এক ক্লিকে ইনভয়েস ও ডেইলি সেলে যোগ করুন।'
                    : 'Track total bill, spare parts cost & service charge, print clean thermal customer tickets & convert completed repairs straight to Invoice & Daily Sales.'}
                </p>
              </div>
            </div>
          </div>
          <button
            onClick={handleOpenAdd}
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl font-semibold text-sm transition-all shadow-sm hover:shadow-md cursor-pointer self-start md:self-auto"
          >
            <PlusCircle className="w-4 h-4" />
            {isBn ? '+ নতুন মেরামত টোকেন' : '+ New Repair Job'}
          </button>
        </div>

        {/* 4 Quick Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-100">
            <div className="text-xs font-semibold text-blue-700 uppercase tracking-wider">
              {isBn ? 'মোট কাজ' : 'Total Jobs'}
            </div>
            <div className="text-2xl font-bold text-blue-950 mt-1">{metrics.totalCount}</div>
            <div className="text-[11px] text-blue-600 mt-0.5">
              {metrics.delivered} {isBn ? 'কাজ সম্পন্ন' : 'jobs completed'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-100">
            <div className="text-xs font-semibold text-amber-700 uppercase tracking-wider">
              {isBn ? 'চলমান' : 'In Progress'}
            </div>
            <div className="text-2xl font-bold text-amber-950 mt-1">{metrics.pending}</div>
            <div className="text-[11px] text-amber-600 mt-0.5">
              {isBn ? 'চেকিং বা পার্টসের অপেক্ষা' : 'Diagnosing or waiting for parts'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-100">
            <div className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">
              {isBn ? 'ডেলিভারির জন্য প্রস্তুত' : 'Ready for Delivery'}
            </div>
            <div className="text-2xl font-bold text-emerald-950 mt-1">{metrics.ready}</div>
            <div className="text-[11px] text-emerald-600 mt-0.5">
              {isBn ? 'গ্রাহক ডেলিভারির অপেক্ষায়' : 'Awaiting customer pickup'}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-rose-50/70 border border-rose-100">
            <div className="text-xs font-semibold text-rose-700 uppercase tracking-wider">
              {isBn ? 'বকেয়া' : 'Pending Due'}
            </div>
            <div className="text-2xl font-bold text-rose-950 mt-1">
              {formatCurrency(metrics.totalDue, settings.currency)}
            </div>
            <div className="text-[11px] text-rose-600 mt-0.5">
              {isBn ? 'অগ্রিম গ্রহণ: ' : 'Advance collected: '}{' '}
              {formatCurrency(metrics.totalAdvance, settings.currency)}
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by Customer, Phone, Model, Token #, Invoice #, or IMEI..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Filter className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="all">{isBn ? 'সব অবস্থা' : 'All Statuses'}</option>
              <option value="Received">{isBn ? 'রিসিভড' : 'Received'}</option>
              <option value="Diagnosing">{isBn ? 'চেকিং' : 'Diagnosing'}</option>
              <option value="Waiting for Parts">{isBn ? 'পার্টসের অপেক্ষা' : 'Waiting for Parts'}</option>
              <option value="Ready">{isBn ? 'ডেলিভারির জন্য প্রস্তুত' : 'Ready for Delivery'}</option>
              <option value="Delivered">{isBn ? 'ডেলিভার্ড' : 'Delivered'}</option>
              <option value="Cancelled">{isBn ? 'বাতিল' : 'Cancelled'}</option>
            </select>
          </div>
        </div>
      </div>

      {/* Repairs Table / Card List */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        {filteredRepairs.length === 0 ? (
          <div className="text-center py-16 px-4">
            <div className="w-16 h-16 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
              <Wrench className="w-8 h-8" />
            </div>
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'কোনো মেরামত কাজ পাওয়া যায়নি' : 'No repair jobs found'}
            </h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
              {isBn
                ? 'গ্রাহকের ডিভাইস মেরামত, স্পেয়ার পার্টস খরচ এবং ইনভয়েস ট্র্যাক করতে নতুন টোকেন যোগ করুন।'
                : 'Issue your first repair token to track device servicing, spare parts cost, thermal tickets, and invoice completion.'}
            </p>
            <button
              onClick={handleOpenAdd}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-semibold hover:bg-blue-700 transition cursor-pointer"
            >
              <PlusCircle className="w-4 h-4" />
              {isBn ? '+ নতুন মেরামত কাজ' : '+ Add Repair Job'}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4">{isBn ? 'টোকেন ও তারিখ' : 'Token & Date'}</th>
                  <th className="py-3 px-4">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                  <th className="py-3 px-4">{isBn ? 'ডিভাইস ও সমস্যা' : 'Device & Fault'}</th>
                  <th className="py-3 px-4">{isBn ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3 px-4">{isBn ? 'বিল ও খরচ (দোকান)' : 'Bill & Cost (Shop)'}</th>
                  <th className="py-3 px-4">{isBn ? 'বকেয়া' : 'Due'}</th>
                  <th className="py-3 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRepairs.map((r) => {
                  const cleanPhone = r.customerPhone.replace(/[^0-9]/g, '');
                  const partsCost = Number(r.partsCost ?? r.actualCost) || 0;
                  const shopProfit = Math.max(0, +((Number(r.estimatedCost) || 0) - partsCost).toFixed(3));
                  const linkedInvoice = r.invoiceId ? invoiceMap.get(r.invoiceId) : undefined;
                  const canComplete = r.status !== 'Cancelled' && !r.invoiceId;

                  return (
                    <tr key={r.id} className="hover:bg-slate-50/60 transition-colors">
                      {/* Token & Date */}
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-blue-700">{r.id}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {formatDate(r.receivedDate)}
                        </div>
                        {r.invoiceId && (
                          <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[10px] font-bold">
                            <FileText className="w-2.5 h-2.5" />
                            {r.invoiceId}
                          </div>
                        )}
                      </td>

                      {/* Customer */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{r.customerName}</div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <a
                            href={`tel:${r.customerPhone}`}
                            className="text-[11px] text-slate-600 hover:text-blue-600 flex items-center gap-1 font-mono"
                          >
                            <Phone className="w-3 h-3 text-emerald-600" />
                            {r.customerPhone}
                          </a>
                          {cleanPhone && (
                            <button
                              type="button"
                              onClick={() => {
                                const activeSid =
                                  (getActiveStorageShopId() || DEFAULT_MAIN_SHOP_ID).trim() ||
                                  DEFAULT_MAIN_SHOP_ID;
                                void sendRepairViaWhatsAppBackend({
                                  shopId: activeSid,
                                  repair: r,
                                  settings,
                                });
                              }}
                              className="px-1.5 py-0.5 rounded bg-teal-600 hover:bg-teal-500 text-white font-bold text-[10px] inline-flex items-center gap-0.5 cursor-pointer"
                              title={
                                isBn
                                  ? 'Repair Ticket PNG-সহ ব্যাকএন্ড WhatsApp পাঠান'
                                  : 'Send Repair Ticket PNG via Backend WhatsApp'
                              }
                            >
                              <Zap className="w-2.5 h-2.5" />
                              <span>Fast Sent</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenRepairWhatsAppModal(r)}
                            className="text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 p-1 rounded cursor-pointer transition-colors"
                            title={
                              isBn
                                ? 'WhatsApp-এ পাঠান (PNG ক্লিপবোর্ড কপি / Ctrl+V সহ)'
                                : 'Send via WhatsApp (Copies Repair Ticket PNG for Ctrl+V / Paste)'
                            }
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      {/* Device & Fault */}
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <Smartphone className="w-3.5 h-3.5 text-blue-500" />
                          {r.deviceModel}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                          {r.problemDescription}
                        </div>
                        {r.securityLockNote && (
                          <div className="text-[10px] text-amber-700 font-mono mt-0.5 flex items-center gap-1">
                            <Lock className="w-3 h-3 text-amber-600" />
                            Lock: {r.securityLockNote}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3.5 px-4">
                        <div className="space-y-1">
                          <div>{getStatusBadge(r.status)}</div>
                          {!r.invoiceId && (
                            <select
                              value={r.status}
                              onChange={(e) =>
                                handleQuickStatusChange(r, e.target.value as RepairStatus)
                              }
                              className="text-[10px] bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-slate-700 cursor-pointer block"
                            >
                              <option value="Received">Change: Received</option>
                              <option value="Diagnosing">Change: Diagnosing</option>
                              <option value="Waiting for Parts">Change: Waiting Parts</option>
                              <option value="Ready">Change: Ready</option>
                              <option value="Delivered">Change: Delivered</option>
                              <option value="Cancelled">Change: Cancelled</option>
                            </select>
                          )}
                        </div>
                      </td>

                      {/* Bill & Shop Breakdown */}
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-slate-900">
                          {formatCurrency(r.estimatedCost, settings.currency)}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                          Parts: {formatCurrency(partsCost, settings.currency)} ·{' '}
                          <span className="text-emerald-700 font-semibold">
                            Profit: {formatCurrency(shopProfit, settings.currency)}
                          </span>
                        </div>
                        {r.advancePaid > 0 && (
                          <div className="text-[10px] text-blue-600 font-mono">
                            Paid/Adv: {formatCurrency(r.advancePaid, settings.currency)}
                          </div>
                        )}
                      </td>

                      {/* Due */}
                      <td className="py-3.5 px-4">
                        {r.dueAmount > 0.001 ? (
                          <span className="font-mono font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                            {formatCurrency(r.dueAmount, settings.currency)}
                          </span>
                        ) : (
                          <span className="font-mono text-emerald-600 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            Paid
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {canComplete && onCompleteRepairToInvoice && (
                            <button
                              onClick={() => handleOpenCompleteModal(r)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold shadow-xs transition cursor-pointer"
                              title={
                                isBn
                                  ? 'মেরামত সম্পন্ন করে ইনভয়েস ও ডেইলি সেলে পাঠান'
                                  : 'Complete repair & generate Invoice + Daily Sale'
                              }
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{isBn ? 'সম্পন্ন / বিল' : 'Complete'}</span>
                            </button>
                          )}

                          {linkedInvoice && onViewInvoice && (
                            <button
                              onClick={() => onViewInvoice(linkedInvoice)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold shadow-xs transition cursor-pointer"
                              title={
                                isBn
                                  ? 'কাস্টমার ইনভয়েস দেখুন / প্রিন্ট করুন'
                                  : 'Open / Print Customer Invoice'
                              }
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              <span>{isBn ? 'ইনভয়েস' : 'Invoice'}</span>
                            </button>
                          )}

                          <button
                            onClick={() => setPrintingRepair(r)}
                            className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                            title={
                              isBn
                                ? 'কাস্টমার থার্মাল টিকিট প্রিন্ট'
                                : 'Print Customer Thermal Ticket'
                            }
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => handleOpenEdit(r)}
                            className="p-1.5 text-slate-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer"
                            title="Edit Job Details"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>

                          {canDeleteRecords && (
                            <button
                              onClick={async () => {
                                const confirmed = await rsConfirm(
                                  `Delete repair job ${r.id}? This will be permanently erased.`,
                                  'Delete Repair Job',
                                  true
                                );
                                if (confirmed) {
                                  onDeleteRepair(r.id);
                                }
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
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

      {/* Modal: New / Edit Repair Job */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
            <div className="px-6 py-4 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wrench className="w-5 h-5 text-blue-300" />
                <h3 className="font-bold text-base">
                  {editingRepair
                    ? isBn
                      ? `মেরামত কাজ এডিট (${editingRepair.id})`
                      : `Edit Repair Job (${editingRepair.id})`
                    : isBn
                    ? 'নতুন মোবাইল সার্ভিসিং টোকেন'
                    : 'New Mobile Repair Job'}
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-blue-200 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'গ্রাহকের নাম' : 'Customer Name'}{' '}
                    <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={formData.customerName}
                    onChange={(e) => setFormData({ ...formData, customerName: e.target.value })}
                    placeholder="e.g. Md. Rafiqul Islam"
                    className={`w-full px-3 py-2 rounded-xl border text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      formErrors.customerName ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                    }`}
                  />
                  {formErrors.customerName && (
                    <p className="text-[10px] text-rose-600 mt-0.5">{formErrors.customerName}</p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'গ্রাহকের মোবাইল' : 'Customer Phone'}{' '}
                    <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={formData.customerPhone}
                    onChange={(e) => setFormData({ ...formData, customerPhone: e.target.value })}
                    placeholder="e.g. +973 34567890"
                    className={`w-full px-3 py-2 rounded-xl border text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      formErrors.customerPhone ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                    }`}
                  />
                  {formErrors.customerPhone && (
                    <p className="text-[10px] text-rose-600 mt-0.5">{formErrors.customerPhone}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ডিভাইসের ব্র্যান্ড ও মডেল' : 'Device Brand & Model'}{' '}
                    <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={formData.deviceModel}
                    onChange={(e) => setFormData({ ...formData, deviceModel: e.target.value })}
                    placeholder="e.g. iPhone 13 Pro Max, Samsung A54"
                    className={`w-full px-3 py-2 rounded-xl border text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                      formErrors.deviceModel ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                    }`}
                  />
                  {formErrors.deviceModel && (
                    <p className="text-[10px] text-rose-600 mt-0.5">{formErrors.deviceModel}</p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'IMEI / সিরিয়াল (ঐচ্ছিক)' : 'Device IMEI / Serial (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={formData.imeiOrSerial}
                    onChange={(e) => {
                      setFormData({ ...formData, imeiOrSerial: e.target.value });
                      if (formErrors.imeiOrSerial) {
                        setFormErrors((prev) => {
                          const next = { ...prev };
                          delete next.imeiOrSerial;
                          return next;
                        });
                      }
                    }}
                    placeholder="e.g. 354892091234567"
                    className={`w-full px-3 py-2 rounded-xl border text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono ${
                      formErrors.imeiOrSerial ? 'border-rose-400 bg-rose-50' : 'border-slate-300'
                    }`}
                  />
                  {formErrors.imeiOrSerial && (
                    <p className="text-[10px] text-rose-600 mt-0.5 font-semibold">
                      {formErrors.imeiOrSerial}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'সমস্যার ধরন' : 'Fault Category'}
                  </label>
                  <select
                    value={formData.faultCategory}
                    onChange={(e) => setFormData({ ...formData, faultCategory: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                  >
                    {FAULT_OPTIONS.map((opt, i) => (
                      <option key={i} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'কাজের অবস্থা' : 'Status'}
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData({ ...formData, status: e.target.value as RepairStatus })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold cursor-pointer"
                  >
                    <option value="Received">Received</option>
                    <option value="Diagnosing">Diagnosing</option>
                    <option value="Waiting for Parts">Waiting for Parts</option>
                    <option value="Ready">Ready for Delivery</option>
                    <option value="Delivered">Delivered</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'সমস্যার বিস্তারিত' : 'Fault / Problem Details'}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <textarea
                  rows={2}
                  value={formData.problemDescription}
                  onChange={(e) =>
                    setFormData({ ...formData, problemDescription: e.target.value })
                  }
                  placeholder="Describe the issue (e.g. Display broken, battery weak, charging port loose)..."
                  className={`w-full px-3 py-2 rounded-xl border text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                    formErrors.problemDescription
                      ? 'border-rose-400 bg-rose-50'
                      : 'border-slate-300'
                  }`}
                />
                {formErrors.problemDescription && (
                  <p className="text-[10px] text-rose-600 mt-0.5">
                    {formErrors.problemDescription}
                  </p>
                )}
              </div>

              {/* Billing Breakdown Box: Spare Parts Cost, Service Charge & Total Bill */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-bold text-blue-950 text-xs">
                    {isBn
                      ? 'বিল ও খরচ হিসাব (টোটাল বিল, স্পেয়ার পার্টস, সার্ভিস চার্জ)'
                      : 'Billing & Cost Breakdown'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-full">
                    <EyeOff className="w-3 h-3" />
                    {isBn
                      ? 'পার্টস/সার্ভিস খরচ কাস্টমার টিকিট বা ইনভয়েসে দেখাবে না'
                      : 'Parts & Service breakdown hidden on customer ticket/invoice'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn
                        ? `স্পেয়ার পার্টস খরচ (${settings.currency})`
                        : `Spare Parts Cost (${settings.currency})`}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={formData.partsCost || ''}
                      onChange={(e) =>
                        handleFormPartsCostChange(parseFloat(e.target.value) || 0)
                      }
                      placeholder="0.000"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn
                        ? `সার্ভিস চার্জ (${settings.currency})`
                        : `Service Charge (${settings.currency})`}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={formData.serviceCharge || ''}
                      onChange={(e) =>
                        handleFormServiceChargeChange(parseFloat(e.target.value) || 0)
                      }
                      placeholder="0.000"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-blue-900 mb-1">
                      {isBn
                        ? `মোট কাস্টমার বিল (${settings.currency})`
                        : `Total Customer Bill (${settings.currency})`}{' '}
                      <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      value={formData.estimatedCost || ''}
                      onChange={(e) =>
                        handleFormTotalBillChange(parseFloat(e.target.value) || 0)
                      }
                      placeholder="0.000"
                      className="w-full px-3 py-2 rounded-xl border-2 border-blue-400 bg-white text-blue-950 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-extrabold"
                    />
                  </div>
                </div>

                {/* Live Internal Profit Summary Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-blue-200/70 text-[11px]">
                  <span className="text-slate-600">
                    {isBn ? 'টোটাল সেল:' : 'Total Sale:'}{' '}
                    <strong className="font-mono text-slate-900">
                      {formatCurrency(formData.estimatedCost || 0, settings.currency)}
                    </strong>
                  </span>
                  <span className="text-slate-600">
                    {isBn ? 'পার্টস খরচ:' : 'Parts Cost:'}{' '}
                    <strong className="font-mono text-rose-700">
                      {formatCurrency(formData.partsCost || 0, settings.currency)}
                    </strong>
                  </span>
                  <span className="text-emerald-800 bg-emerald-100/80 border border-emerald-200 px-2 py-0.5 rounded-lg font-bold">
                    {isBn ? 'দোকানের লাভ:' : 'Shop Profit:'}{' '}
                    <span className="font-mono">
                      {formatCurrency(formEstimatedProfit, settings.currency)}
                    </span>
                  </span>
                </div>
              </div>

              {/* Advance Paid & Payment Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn
                      ? `অগ্রিম পেমেন্ট (${settings.currency})`
                      : `Advance Paid (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={formData.advancePaid || ''}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        advancePaid: parseFloat(e.target.value) || 0,
                      })
                    }
                    placeholder="0.000"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono text-emerald-700 font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                  </label>
                  <select
                    value={formData.paymentMethod}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        paymentMethod: e.target.value as PaymentMethod,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold cursor-pointer"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isBankLinkedPaymentMethod(formData.paymentMethod) && (
                <BankRoutingSelector
                  paymentMethod={formData.paymentMethod}
                  bankAccounts={bankAccounts}
                  selectedBankId={formData.bankAccountId || ''}
                  onSelectBankId={(bankId) =>
                    setFormData((prev) => ({ ...prev, bankAccountId: bankId }))
                  }
                  language={language}
                  compact
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Lock Screen Passcode / Pattern Note
                  </label>
                  <input
                    type="text"
                    value={formData.securityLockNote}
                    onChange={(e) =>
                      setFormData({ ...formData, securityLockNote: e.target.value })
                    }
                    placeholder="e.g. 1234 or L-Shape pattern"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Expected Delivery Date
                  </label>
                  <input
                    type="date"
                    value={formData.deliveryDate}
                    onChange={(e) => setFormData({ ...formData, deliveryDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-700">
                  {isBn ? 'বকেয়া বিল:' : 'Remaining Balance Due:'}
                </span>
                <span className="font-mono font-bold text-sm text-rose-600">
                  {formatCurrency(
                    Math.max(0, (formData.estimatedCost || 0) - (formData.advancePaid || 0)),
                    settings.currency
                  )}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => submitForm(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-semibold transition cursor-pointer shadow-sm"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {isBn ? 'সেভ ও থার্মাল প্রিন্ট' : 'Save & Thermal Print'}
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold transition cursor-pointer shadow-sm"
                >
                  {editingRepair
                    ? isBn
                      ? 'আপডেট করুন'
                      : 'Update Job'
                    : isBn
                    ? 'টোকেন ইস্যু করুন'
                    : 'Issue Repair Token'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Complete Repair & Generate Official Invoice */}
      {completingRepair && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
            <div className="px-6 py-4 bg-gradient-to-r from-emerald-700 to-teal-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-200" />
                <div>
                  <h3 className="font-bold text-base">
                    {isBn ? 'মেরামত সম্পন্ন ও ইনভয়েস তৈরি' : 'Complete Repair & Create Invoice'}
                  </h3>
                  <p className="text-[11px] text-emerald-100 font-mono">
                    {completingRepair.id} · {completingRepair.deviceModel}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setCompletingRepair(null)}
                className="text-emerald-100 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCompleteToInvoice} className="p-6 space-y-4 text-xs">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between">
                <div>
                  <div className="font-bold text-slate-900">{completingRepair.customerName}</div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    {completingRepair.customerPhone}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-500 uppercase font-semibold">
                    {isBn ? 'আগে অগ্রিম' : 'Prior Advance'}
                  </div>
                  <div className="font-mono font-bold text-blue-700">
                    {formatCurrency(completingRepair.advancePaid || 0, settings.currency)}
                  </div>
                </div>
              </div>

              {/* Confirm / Adjust Final Numbers */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn
                      ? `স্পেয়ার পার্টস (${settings.currency})`
                      : `Parts Cost (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={completeData.partsCost || ''}
                    onChange={(e) => {
                      const parts = Math.max(0, parseFloat(e.target.value) || 0);
                      const nextTotal = +(parts + (completeData.serviceCharge || 0)).toFixed(3);
                      setCompleteData((prev) => ({
                        ...prev,
                        partsCost: parts,
                        totalBill: nextTotal,
                        paidAmount:
                          prev.paidAmount === prev.totalBill ? nextTotal : prev.paidAmount,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn
                      ? `সার্ভিস চার্জ (${settings.currency})`
                      : `Service Charge (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={completeData.serviceCharge || ''}
                    onChange={(e) => {
                      const svc = Math.max(0, parseFloat(e.target.value) || 0);
                      const nextTotal = +((completeData.partsCost || 0) + svc).toFixed(3);
                      setCompleteData((prev) => ({
                        ...prev,
                        serviceCharge: svc,
                        totalBill: nextTotal,
                        paidAmount:
                          prev.paidAmount === prev.totalBill ? nextTotal : prev.paidAmount,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-bold text-emerald-900 mb-1">
                    {isBn
                      ? `মোট বিল (${settings.currency})`
                      : `Total Bill (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={completeData.totalBill || ''}
                    onChange={(e) => {
                      const total = Math.max(0, parseFloat(e.target.value) || 0);
                      const nextSvc = Math.max(
                        0,
                        +(total - (completeData.partsCost || 0)).toFixed(3)
                      );
                      setCompleteData((prev) => ({
                        ...prev,
                        totalBill: total,
                        serviceCharge: nextSvc,
                        paidAmount:
                          prev.paidAmount === prev.totalBill ? total : prev.paidAmount,
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border-2 border-emerald-500 font-mono font-extrabold text-emerald-950"
                  />
                </div>
              </div>

              {/* Payment Collection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn
                      ? `মোট পরিশোধিত (${settings.currency})`
                      : `Total Paid by Customer (${settings.currency})`}
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={completeData.paidAmount}
                    onChange={(e) =>
                      setCompleteData((prev) => ({
                        ...prev,
                        paidAmount: Math.max(0, parseFloat(e.target.value) || 0),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-blue-800"
                  />
                  <div className="flex items-center gap-1.5 mt-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setCompleteData((prev) => ({ ...prev, paidAmount: prev.totalBill }))
                      }
                      className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold hover:bg-emerald-100 cursor-pointer"
                    >
                      Full Paid
                    </button>
                    {completingRepair.advancePaid > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setCompleteData((prev) => ({
                            ...prev,
                            paidAmount: completingRepair.advancePaid,
                          }))
                        }
                        className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold hover:bg-blue-100 cursor-pointer"
                      >
                        Adv Only
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setCompleteData((prev) => ({
                          ...prev,
                          paidAmount: 0,
                          paymentMethod: 'Credit / Due',
                        }))
                      }
                      className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold hover:bg-rose-100 cursor-pointer"
                    >
                      Credit / Due
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                  </label>
                  <select
                    value={completeData.paymentMethod}
                    onChange={(e) =>
                      setCompleteData((prev) => ({
                        ...prev,
                        paymentMethod: e.target.value as PaymentMethod,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-semibold text-slate-900 cursor-pointer"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {isBankLinkedPaymentMethod(completeData.paymentMethod) && (
                <BankRoutingSelector
                  paymentMethod={completeData.paymentMethod}
                  bankAccounts={bankAccounts}
                  selectedBankId={completeData.bankAccountId || ''}
                  onSelectBankId={(bankId) =>
                    setCompleteData((prev) => ({ ...prev, bankAccountId: bankId }))
                  }
                  language={language}
                  compact
                />
              )}

              {/* Live Accounting Impact Summary */}
              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-1.5">
                <div className="font-bold text-emerald-950 flex items-center justify-between">
                  <span>
                    {isBn
                      ? 'অটোমেটিক ডেইলি সেল ও ইনভয়েস আপডেট'
                      : 'Automatic Daily Accounting & Invoice Impact'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center pt-1">
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-[10px] text-slate-500">
                      {isBn ? 'মোট সেল' : 'Total Sale'}
                    </div>
                    <div className="font-mono font-bold text-slate-900">
                      {formatCurrency(completeData.totalBill, settings.currency)}
                    </div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-[10px] text-slate-500">
                      {isBn ? 'পার্টস খরচ' : 'Parts Cost'}
                    </div>
                    <div className="font-mono font-bold text-rose-700">
                      {formatCurrency(completeData.partsCost, settings.currency)}
                    </div>
                  </div>
                  <div className="bg-white rounded-lg p-2 border border-emerald-100">
                    <div className="text-[10px] text-slate-500">
                      {isBn ? 'লাভ' : 'Net Profit'}
                    </div>
                    <div className="font-mono font-bold text-emerald-700">
                      {formatCurrency(completeEstimatedProfit, settings.currency)}
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-emerald-800 pt-1">
                  {isBn
                    ? 'নোট: কাস্টমারের ইনভয়েসে শুধুমাত্র মোট বিল দেখাবে — স্পেয়ার পার্টস বা সার্ভিস চার্জ আলাদা দেখাবে না।'
                    : 'Customer invoice shows ONLY Total Bill — internal parts cost & service charge stay private.'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setCompletingRepair(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingComplete}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {isSubmittingComplete
                    ? isBn
                      ? 'তৈরি হচ্ছে...'
                      : 'Processing...'
                    : isBn
                    ? 'সম্পন্ন করুন ও ইনভয়েস খুলুন'
                    : 'Complete & Open Invoice'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Repair Token Slip Modal (Customer-Safe: NO Parts Cost or Service Charge Breakdown) */}
      {printingRepair && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150 my-auto">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-2 no-print flex-wrap">
              <span className="font-bold text-sm">
                {isBn ? 'কাস্টমার রিপেয়ার টিকিট' : 'Customer Repair Ticket'}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={async () => {
                    const res = await printThermalRepairTicketSmart(printingRepair, settings, '80mm', false);
                    if (!res.printed) {
                      void rsAlert(
                        res.error || 'Silent thermal printer unavailable. Check Printer Settings.',
                        isBn ? 'প্রিন্টার সতর্কতা' : 'Printer Warning'
                      );
                    }
                  }}
                  className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                  title="Print clean 80mm thermal customer ticket"
                >
                  <Printer className="w-3.5 h-3.5" />
                  80mm
                </button>
                <button
                  onClick={async () => {
                    const res = await printThermalRepairTicketSmart(printingRepair, settings, '58mm', false);
                    if (!res.printed) {
                      void rsAlert(
                        res.error || 'Silent thermal printer unavailable. Check Printer Settings.',
                        isBn ? 'প্রিন্টার সতর্কতা' : 'Printer Warning'
                      );
                    }
                  }}
                  className="px-2.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                  title="Print clean 58mm thermal customer ticket"
                >
                  <Printer className="w-3.5 h-3.5" />
                  58mm
                </button>
                <button
                  onClick={() => window.print()}
                  className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  title="Standard browser print"
                >
                  <Printer className="w-3.5 h-3.5" />
                  A4
                </button>
                <button
                  onClick={() => setPrintingRepair(null)}
                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Customer-Safe Ticket Paper Preview */}
            <div className="p-6 bg-white text-slate-900 space-y-4 print:p-0 print:m-0" id="repair-slip-print">
              {/* Header */}
              <div className="text-center border-b pb-3 border-slate-200">
                {settings.paymentQrUrl && settings.paymentQrUrl.trim() ? (
                  <div className="flex items-start justify-center gap-3 mb-2">
                    <div className="flex flex-col items-center shrink-0">
                      <img
                        src={settings.paymentQrUrl}
                        alt="Payment QR"
                        style={{
                          width: `${Math.max(36, Math.min(120, Number(settings.paymentQrSizePx) || 64))}px`,
                          height: `${Math.max(36, Math.min(120, Number(settings.paymentQrSizePx) || 64))}px`,
                          imageRendering: 'pixelated',
                        }}
                        className="object-contain bg-white"
                      />
                      <span className="text-[10px] font-black text-slate-900 mt-0.5 text-center">
                        {settings.paymentQrLabel?.trim() || 'Scan To Pay'}
                      </span>
                    </div>
                    {settings.logoUrl && (
                      <img
                        src={settings.logoUrl}
                        alt={settings.shopName}
                        style={{
                          width: `${Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48))}px`,
                          height: `${Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48))}px`,
                        }}
                        className="object-contain rounded-md bg-white shrink-0"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    )}
                  </div>
                ) : (
                  settings.logoUrl && (
                    <img
                      src={settings.logoUrl}
                      alt={settings.shopName}
                      style={{
                        width: `${Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48))}px`,
                        height: `${Math.max(24, Math.min(120, Number(settings.logoSizePx) || 48))}px`,
                      }}
                      className="object-contain mx-auto mb-1.5 rounded-md"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  )
                )}
                <h2 className="text-base font-bold uppercase tracking-wide">
                  {settings.shopName}
                </h2>
                <p className="text-[11px] text-slate-500">{settings.address}</p>
                <p className="text-[11px] text-slate-500 font-mono">Tel: {settings.phone}</p>
                {settings.crNumber && (
                  <p className="text-[10px] text-slate-400">CR No: {settings.crNumber}</p>
                )}
                <div className="mt-2 inline-block bg-blue-50 text-blue-900 border border-blue-200 font-bold px-3 py-1 rounded text-xs">
                  {isBn ? 'সার্ভিসিং স্লিপ (টোকেন)' : 'REPAIR & SERVICE TICKET'}
                </div>
              </div>

              {/* Token Info */}
              <div className="grid grid-cols-2 text-xs gap-2 py-2 border-b border-slate-100">
                <div>
                  <span className="text-slate-500 text-[10px] block">TOKEN / JOB NO</span>
                  <span className="font-mono font-bold text-blue-700">{printingRepair.id}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 text-[10px] block">RECEIVED DATE</span>
                  <span className="font-mono">{formatDate(printingRepair.receivedDate)}</span>
                </div>
              </div>

              {/* Customer & Device */}
              <div className="space-y-1.5 text-xs py-1 border-b border-slate-100">
                <div className="flex justify-between">
                  <span className="text-slate-500">Customer:</span>
                  <span className="font-bold">{printingRepair.customerName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Contact:</span>
                  <span className="font-mono">{printingRepair.customerPhone}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Device:</span>
                  <span className="font-bold text-blue-900">{printingRepair.deviceModel}</span>
                </div>
                {printingRepair.imeiOrSerial && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">IMEI:</span>
                    <span className="font-mono text-[11px]">{printingRepair.imeiOrSerial}</span>
                  </div>
                )}
                <div>
                  <span className="text-slate-500 block">Fault Description:</span>
                  <span className="font-medium text-slate-800 text-[11px] bg-slate-50 p-1.5 rounded block mt-0.5">
                    {printingRepair.problemDescription}
                  </span>
                </div>
              </div>

              {/* Customer-Only Financials (NO spare parts cost / service charge shown) */}
              <div className="space-y-1 text-xs py-2 border-b border-slate-200">
                <div className="flex justify-between">
                  <span className="text-slate-700 font-bold">Total Bill:</span>
                  <span className="font-mono font-extrabold text-slate-950">
                    {formatCurrency(printingRepair.estimatedCost, settings.currency)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Advance Paid:</span>
                  <span className="font-mono font-bold">
                    {formatCurrency(printingRepair.advancePaid, settings.currency)}
                  </span>
                </div>
                <div className="flex justify-between text-rose-700 pt-1 border-t border-dashed border-slate-200 text-sm font-bold">
                  <span>Balance Due:</span>
                  <span className="font-mono">
                    {formatCurrency(printingRepair.dueAmount, settings.currency)}
                  </span>
                </div>
              </div>

              {/* Inline Vector Barcode */}
              <div className="flex flex-col items-center justify-center py-1">
                <div
                  className="max-w-[180px] w-full flex justify-center"
                  dangerouslySetInnerHTML={{
                    __html: generateInlineBarcodeSvg(printingRepair.id, 1.3, 28),
                  }}
                />
                <div className="font-mono text-[10px] font-bold tracking-widest text-slate-700 mt-0.5">
                  {printingRepair.id}
                </div>
              </div>

              {/* Terms & Footer */}
              <div className="text-[10px] text-slate-500 space-y-1">
                <p>• Please bring this token slip to claim your device.</p>
                <p>• Shop is not responsible for data loss. Backup your device data.</p>
                <p>• Unclaimed items over 30 days are subject to disposal.</p>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-between text-[10px] text-slate-400">
                <span>Customer Signature</span>
                <span>Authorized Shop Signature</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Repair Ticket WhatsApp Dispatch Modal (Copies PNG to Clipboard for Ctrl+V / Mobile Paste) */}
      {whatsAppModalRepair && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-bold text-sm text-slate-900">
                    {isBn ? 'WhatsApp-এ রিপেয়ার টিকিট পাঠান' : 'Send Repair Ticket via WhatsApp'}
                  </h4>
                  <p className="text-xs text-slate-500">
                    Token #{whatsAppModalRepair.id} • {whatsAppModalRepair.deviceModel} •{' '}
                    {formatCurrency(whatsAppModalRepair.estimatedCost, settings.currency)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWhatsAppModalRepair(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                  <span>{isBn ? 'গ্রাহকের WhatsApp মোবাইল নম্বর:' : 'Customer WhatsApp Mobile Number:'}</span>
                  <span className="text-[10px] text-slate-400">Bahrain (+973) / BD (+880)</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={waTargetPhone}
                    onChange={(e) => {
                      setWaTargetPhone(e.target.value);
                      if (waPhoneWarning) setWaPhoneWarning('');
                    }}
                    placeholder={isBn ? 'যেমন: 33782356 বা +973 33782356' : 'e.g. 33782356 or +973 33782356'}
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white transition-all text-slate-900"
                  />
                </div>
                {waPhoneWarning && (
                  <p className="text-[11px] text-rose-600 font-semibold mt-1">{waPhoneWarning}</p>
                )}
              </div>

              <div className="bg-emerald-50/80 border border-emerald-200/80 rounded-xl p-3 text-[11px] text-emerald-900">
                <div className="font-bold flex items-center gap-1.5 mb-1">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {isBn ? 'গ্রাহক:' : 'Customer:'} {whatsAppModalRepair.customerName}
                  </span>
                </div>
                <p className="text-[11px] text-emerald-800">
                  {isBn
                    ? 'পাঠালে Repair Ticket PNG স্বয়ংক্রিয়ভাবে ক্লিপবোর্ডে কপি হয়ে যাবে। চ্যাটে Ctrl+V (PC) বা Paste (Mobile) চাপলেই ছবি অ্যাটাচ হবে।'
                    : 'Sending automatically copies the Repair Ticket PNG to your clipboard. Press Ctrl+V (PC) or Paste (Mobile) inside WhatsApp chat to attach.'}
                </p>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleSendRepairWhatsApp('desktop')}
                  className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>
                    {isBn
                      ? '📱 WhatsApp অ্যাপে পাঠান (PNG ক্লিপবোর্ড সহ)'
                      : '📱 Send via WhatsApp App (Copies PNG for Paste)'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleSendRepairWhatsApp('web')}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-all"
                >
                  <ExternalLink className="w-4 h-4 text-emerald-600" />
                  <span>
                    {isBn ? '🌐 WhatsApp Web-এ পাঠান (ব্রাউজার)' : '🌐 Send via WhatsApp Web (Browser)'}
                  </span>
                </button>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyRepairPngOnly()}
                    className="py-2 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all border border-blue-200"
                  >
                    {waPngCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700 font-bold">{isBn ? 'কপি!' : 'Copied!'}</span>
                      </>
                    ) : (
                      <>
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>{isBn ? 'PNG কপি' : 'Copy PNG'}</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDownloadRepairPngOnly()}
                    className="py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isBn ? 'PNG সেভ' : 'Save PNG'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyRepairSummaryText}
                    className="py-2 px-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] flex items-center justify-center gap-1 cursor-pointer transition-all"
                  >
                    {waTextCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700 font-bold">{isBn ? 'কপি!' : 'Copied!'}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{isBn ? 'টেক্সট' : 'Copy Text'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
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
        contextLabel={isBn ? 'সার্ভিসিং BenefitPay জমা' : 'Repair Payment BenefitPay Deposit'}
        language={language}
        onCancel={() => setBenefitPayConfirm(null)}
        onConfirm={(chosenBankId) => {
          const pending = benefitPayConfirm;
          setBenefitPayConfirm(null);
          if (!pending) return;
          if (pending.target.kind === 'repair_form') {
            setFormData((prev) => ({ ...prev, bankAccountId: chosenBankId }));
            submitForm(pending.target.printAfterSave, chosenBankId);
          } else {
            setCompleteData((prev) => ({ ...prev, bankAccountId: chosenBankId }));
            void executeCompleteToInvoice(chosenBankId);
          }
        }}
      />
    </div>
  );
};
