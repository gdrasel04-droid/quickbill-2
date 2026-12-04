import React, { useState, useMemo, useRef } from 'react';
import {
  Package,
  PlusCircle,
  Search,
  Printer,
  Trash2,
  Edit,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FileText,
  User,
  Phone,
  CreditCard,
  X,
  Eye,
  Calendar,
  Lock,
  ArrowRight,
  TrendingUp,
  DollarSign,
  RotateCcw,
  Clock,
  Sparkles,
  HelpCircle,
  Smartphone,
  Tag,
  Check,
  Headphones,
  Watch,
  Barcode as BarcodeIcon,
  Layers,
  Box,
  RefreshCw,
  Download,
  FileSpreadsheet,
  Users,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  BankAccount,
  ConsignmentItem,
  ConsignmentStatus,
  ConsignmentCommissionType,
  ShopSettings,
  InventoryItem,
  PaymentMethod,
  PartySupplierRecord,
} from '../types';
import { formatCurrency, formatDate, formatDateTime, formatWhatsAppPhoneNumber, openWhatsAppLink, sanitizeItemWarranty, sanitizePdfText } from '../utils/helpers';
import { formatLocalDateIso, getConsignmentTotals, isBankPaymentMethod } from '../utils/calculations';
import { exportWorkbookToExcel } from '../utils/excelExport';
import {
  findDuplicateConsignmentImei,
  generateCollisionFreeId,
  generateNextSequentialId,
  generateUniqueBarcodeCode,
  getShopFirstNameCodePrefix,
} from '../utils/dedupe';
import { Language } from '../utils/i18n';
import { rsAlert } from './RSDialog';

interface SupplierConsignmentSummary {
  key: string;
  name: string;
  phone: string;
  idNumber?: string;
  address?: string;
  partyId?: string;
  items: ConsignmentItem[];
  itemCount: number;
  totalReceivedQty: number;
  totalSoldQty: number;
  totalRemainingQty: number;
  totalReturnedQty: number;
  totalAgreedValue: number;
  totalSoldPayable: number;
  totalAdvancePaid: number;
  totalSettledPaid: number;
  pendingPayable: number;
  totalSoldRevenue: number;
  totalShopProfit: number;
  lastActivityDate: string;
}

const loadLogoAsDataUrl = (logoUrl?: string): Promise<string | null> => {
  return new Promise((resolve) => {
    const src = (logoUrl && logoUrl.trim()) || '/logo.jpg';
    const timer = setTimeout(() => resolve(null), 1800);
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        clearTimeout(timer);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 200;
          canvas.height = img.naturalHeight || 200;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
};

interface ConsignmentViewProps {
  consignments: ConsignmentItem[];
  inventory: InventoryItem[];
  parties?: PartySupplierRecord[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  language?: Language;
  onSaveConsignment: (
    item: ConsignmentItem,
    addedToInventoryItem?: InventoryItem
  ) => void;
  onDeleteConsignment: (id: string) => void;
  onSaveParty?: (party: PartySupplierRecord) => void;
  canDeleteRecords?: boolean;
  canViewProfitCost?: boolean;
}

const PHONE_BRAND_PRESETS = [
  'Apple',
  'Samsung',
  'Xiaomi',
  'Vivo',
  'Oppo',
  'Realme',
  'OnePlus',
  'Google Pixel',
  'Honor',
  'Huawei',
  'Other',
];

const ACCESSORY_BRAND_PRESETS = [
  'Anker',
  'Apple',
  'Samsung',
  'Joyroom',
  'Baseus',
  'Oraimo',
  'Remax',
  'JBL',
  'Sony',
  'WiWU',
  'Havit',
  'LDNIO',
  'Realme',
  'Xiaomi',
  'Other',
];

const ACCESSORY_TYPE_PRESETS = [
  'AirPods / TWS Earbuds',
  '20W/25W Fast Charger',
  'Type-C / Lightning Cable',
  'Power Bank (10000/20000mAh)',
  'Smart Watch / Band',
  'Phone Case / Cover',
  'Screen Protector Glass',
  'Bluetooth Speaker',
  'Car Charger / Mount',
  'Handsfree / Earphone',
  'Camera Lens Protector',
  'OTG / Multi Adapter',
];

const ALL_BRAND_PRESETS = Array.from(new Set([...PHONE_BRAND_PRESETS, ...ACCESSORY_BRAND_PRESETS]));
const BRAND_PRESETS = ALL_BRAND_PRESETS;

const STORAGE_PRESETS = ['64GB', '128GB', '256GB', '512GB', '1TB'];

export const ConsignmentView: React.FC<ConsignmentViewProps> = ({
  consignments = [],
  inventory = [],
  parties = [],
  bankAccounts = [],
  settings,
  language = 'en',
  onSaveConsignment,
  onDeleteConsignment,
  onSaveParty,
  canDeleteRecords = true,
  canViewProfitCost = true,
}) => {
  const isBn = language === 'bn';

  const activeBankAccounts = useMemo(
    () => bankAccounts.filter((b) => b && b.status !== 'inactive'),
    [bankAccounts]
  );
  const defaultBankAccount = useMemo(
    () => activeBankAccounts.find((b) => b.isDefault) || activeBankAccounts[0],
    [activeBankAccounts]
  );

  // Filters & State
  const [viewMode, setViewMode] = useState<'items' | 'suppliers'>('items');
  const [supplierFilter, setSupplierFilter] = useState<string>('all');
  const [supplierSearchTerm, setSupplierSearchTerm] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ConsignmentStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'Smartphones' | 'Accessories' | 'Other'>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');

  // Modals
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ConsignmentItem | null>(null);
  const [statementSupplierKey, setStatementSupplierKey] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const isSavingEntryRef = useRef(false);

  // Action modals
  const [selectedVoucherItem, setSelectedVoucherItem] = useState<ConsignmentItem | null>(null);
  const [voucherType, setVoucherType] = useState<'intake' | 'settlement' | 'return'>('intake');
  const [sellingItem, setSellingItem] = useState<ConsignmentItem | null>(null);
  const [settlingItem, setSettlingItem] = useState<ConsignmentItem | null>(null);
  const [returningItem, setReturningItem] = useState<ConsignmentItem | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Form states for New / Edit Consignment
  const [consignorPartyId, setConsignorPartyId] = useState('');
  const [consignorName, setConsignorName] = useState('');
  const [consignorPhone, setConsignorPhone] = useState('');
  const [consignorIdNumber, setConsignorIdNumber] = useState('');
  const [consignorAddress, setConsignorAddress] = useState('');

  const [category, setCategory] = useState<'Smartphones' | 'Feature Phones' | 'Tablets' | 'Accessories' | 'Laptops & Watch' | 'Other'>('Smartphones');
  const [brand, setBrand] = useState('Apple');
  const [model, setModel] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [barcode, setBarcode] = useState('');
  const [color, setColor] = useState('');
  const [storage, setStorage] = useState('128GB');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [batteryHealth, setBatteryHealth] = useState<number | ''>(85);
  const [condition, setCondition] = useState<ConsignmentItem['condition']>('Used - Good');
  const [accessoriesIncluded, setAccessoriesIncluded] = useState('Box, Original Cable');
  const [securityLockStatus, setSecurityLockStatus] = useState<ConsignmentItem['securityLockStatus']>('Checked & Clean');

  const [agreedPayoutPrice, setAgreedPayoutPrice] = useState<number | ''>('');
  const [targetSellingPrice, setTargetSellingPrice] = useState<number | ''>('');
  const [commissionType, setCommissionType] = useState<ConsignmentCommissionType>('markup');
  const [advancePaidToConsignor, setAdvancePaidToConsignor] = useState<number | ''>(0);
  const [advancePaymentMethod, setAdvancePaymentMethod] = useState<PaymentMethod>('Cash');
  const [advanceBankAccountId, setAdvanceBankAccountId] = useState<string>('');
  const [returnDeadlineDays, setReturnDeadlineDays] = useState<number>(30);
  const [warrantyNote, setWarrantyNote] = useState('');
  const [notes, setNotes] = useState('');
  const [autoAddInventory, setAutoAddInventory] = useState(true);

  // Form states for Mark as Sold
  const [soldQuantityInput, setSoldQuantityInput] = useState<number>(1);
  const [soldPrice, setSoldPrice] = useState<number | ''>('');
  const [soldCustomerName, setSoldCustomerName] = useState('');
  const [soldCustomerPhone, setSoldCustomerPhone] = useState('');
  const [soldPaymentMethod, setSoldPaymentMethod] = useState<PaymentMethod>('Cash');

  // Form states for Settle / Payout
  const [settleAmount, setSettleAmount] = useState<number | ''>('');
  const [settlePaymentMethod, setSettlePaymentMethod] = useState<PaymentMethod>('Cash');
  const [settleBankAccountId, setSettleBankAccountId] = useState<string>('');
  const [settleReceiptNo, setSettleReceiptNo] = useState('');
  const [settleNotes, setSettleNotes] = useState('');

  // Form states for Return Unsold
  const [returnReason, setReturnReason] = useState('Consignor requested return');
  const [returnNotes, setReturnNotes] = useState('');

  // Reset entry form
  const resetForm = () => {
    setEditingItem(null);
    setConsignorPartyId('');
    setConsignorName('');
    setConsignorPhone('');
    setConsignorIdNumber('');
    setConsignorAddress('');
    setCategory('Smartphones');
    setBrand('Apple');
    setModel('');
    setQuantity(1);
    setBarcode('');
    setColor('');
    setStorage('128GB');
    setImei1('');
    setImei2('');
    setBatteryHealth(85);
    setCondition('Used - Good');
    setAccessoriesIncluded('Box, Original Cable');
    setSecurityLockStatus('Checked & Clean');
    setAgreedPayoutPrice('');
    setTargetSellingPrice('');
    setCommissionType('markup');
    setAdvancePaidToConsignor(0);
    setAdvancePaymentMethod('Cash');
    setAdvanceBankAccountId(defaultBankAccount?.id || '');
    setReturnDeadlineDays(30);
    setWarrantyNote('');
    setNotes('');
    setAutoAddInventory(true);
  };

  const openNewEntryModal = () => {
    resetForm();
    setIsEntryModalOpen(true);
  };

  const openEditModal = (item: ConsignmentItem) => {
    setEditingItem(item);
    setConsignorPartyId(item.consignorPartyId || '');
    setConsignorName(item.consignorName);
    setConsignorPhone(item.consignorPhone);
    setConsignorIdNumber(item.consignorIdNumber || '');
    setConsignorAddress(item.consignorAddress || '');
    setCategory(item.category || 'Smartphones');
    setBrand(item.brand);
    setModel(item.model);
    setQuantity(item.quantity || 1);
    setBarcode(item.barcode || '');
    setColor(item.color || '');
    setStorage(item.storage || '128GB');
    setImei1(item.imei1);
    setImei2(item.imei2 || '');
    setBatteryHealth(item.batteryHealth ?? '');
    setCondition(item.condition);
    setAccessoriesIncluded(item.accessoriesIncluded || '');
    setSecurityLockStatus(item.securityLockStatus || 'N/A');
    setAgreedPayoutPrice(item.agreedPayoutPrice);
    setTargetSellingPrice(item.targetSellingPrice);
    setCommissionType(item.commissionType);
    setAdvancePaidToConsignor(item.advancePaidToConsignor || 0);
    setAdvancePaymentMethod(item.advancePaymentMethod || 'Cash');
    setAdvanceBankAccountId(item.advanceBankAccountId || defaultBankAccount?.id || '');
    if (!item.returnDeadline || item.returnDeadline.trim().toLowerCase() === 'none') {
      setReturnDeadlineDays(0);
    } else {
      setReturnDeadlineDays(-1);
    }
    const linkedInv = item.inventoryItemId
      ? inventory.find((inv) => inv.id === item.inventoryItemId)
      : undefined;
    setWarrantyNote(sanitizeItemWarranty(item.warrantyNote || linkedInv?.description || ''));
    setNotes(item.notes || '');
    setAutoAddInventory(false);
    setIsEntryModalOpen(true);
  };

  // Save or Update Consignment Item
  const handleSaveEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingEntryRef.current) return;
    if (!consignorName.trim()) {
      void rsAlert(isBn ? 'অনুগ্রহ করে পার্টির নাম লিখুন।' : 'Please enter consignor name.', isBn ? 'তথ্য প্রয়োজন' : 'Missing Consignor');
      return;
    }
    const isAccessory = category === 'Accessories';
    if (!model.trim()) {
      void rsAlert(
        isBn
          ? isAccessory
            ? 'অনুগ্রহ করে এক্সেসরিজ বা পণ্যের বিবরণ লিখুন।'
            : 'অনুগ্রহ করে ফোনের মডেল লিখুন।'
          : isAccessory
          ? 'Please enter accessory / item name.'
          : 'Please enter phone model.',
        isBn ? 'তথ্য প্রয়োজন' : 'Missing Model'
      );
      return;
    }
    if (!isAccessory && !imei1.trim()) {
      void rsAlert(isBn ? 'অনুগ্রহ করে IMEI / সিরিয়াল নম্বর লিখুন।' : 'Please enter IMEI or Serial Number.', isBn ? 'IMEI প্রয়োজন' : 'Missing IMEI');
      return;
    }

    const qty = isAccessory ? Math.max(1, Number(quantity) || 1) : 1;
    const finalImei = isAccessory
      ? imei1.trim() ||
        barcode.trim() ||
        generateUniqueBarcodeCode(
          inventory,
          getShopFirstNameCodePrefix(settings?.shopName, 'ACC'),
          settings?.shopName
        )
      : imei1.trim();
    const finalBarcode = barcode.trim() || (isAccessory ? finalImei : undefined);

    if (!isAccessory || imei1.trim() || barcode.trim()) {
      const checkCode = imei1.trim() || barcode.trim();
      const dupCheck = findDuplicateConsignmentImei(
        checkCode,
        consignments,
        inventory,
        editingItem?.id
      );
      if (dupCheck.consignmentMatch) {
        void rsAlert(
          isBn
            ? `IMEI/Serial "${checkCode}" ইতিমধ্যেই কনসাইনমেন্টে (#${dupCheck.consignmentMatch.voucherNo} - ${dupCheck.consignmentMatch.brand} ${dupCheck.consignmentMatch.model}) রয়েছে। ডুপ্লিকেট এন্ট্রি অনুমোদিত নয়।`
            : `IMEI/Serial "${checkCode}" already exists in Consignment (#${dupCheck.consignmentMatch.voucherNo} - ${dupCheck.consignmentMatch.brand} ${dupCheck.consignmentMatch.model}). Duplicate entry is not allowed.`,
          isBn ? 'ডুপ্লিকেট IMEI' : 'Duplicate IMEI'
        );
        return;
      }
      if (dupCheck.stockMatch) {
        void rsAlert(
          isBn
            ? `IMEI/Serial "${checkCode}" ইতিমধ্যেই ইনভেন্টরি স্টকে ("${dupCheck.stockMatch.name}") রয়েছে। ডুপ্লিকেট স্টক তৈরি করা যাবে না।`
            : `IMEI/Serial "${checkCode}" already exists in Inventory ("${dupCheck.stockMatch.name}"). Duplicate stock cannot be added.`,
          isBn ? 'ডুপ্লিকেট স্টক' : 'Duplicate Stock'
        );
        return;
      }
    }

    isSavingEntryRef.current = true;
    try {
      const payout = Number(agreedPayoutPrice) || 0;
      const target = Number(targetSellingPrice) || payout;
      const advance = Number(advancePaidToConsignor) || 0;

      const now = new Date();
      let resolvedReturnDeadline = '';
      if (returnDeadlineDays === 0) {
        resolvedReturnDeadline = '';
      } else if (returnDeadlineDays === -1 && editingItem) {
        resolvedReturnDeadline = editingItem.returnDeadline || '';
      } else {
        const deadlineDate = new Date(now);
        deadlineDate.setDate(now.getDate() + (returnDeadlineDays || 30));
        resolvedReturnDeadline = formatLocalDateIso(deadlineDate);
      }

      const id = editingItem
        ? editingItem.id
        : generateCollisionFreeId(
            'CSG',
            consignments.map((c) => c.id)
          );
      const voucherNo = editingItem
        ? editingItem.voucherNo
        : generateNextSequentialId(
            `CSG-${now.getFullYear().toString().slice(-2)}`,
            consignments.map((c) => c.voucherNo || ''),
            4
          );

      const trimmedName = consignorName.trim();
      const matchedParty = parties.find(
        (p) =>
          (consignorPartyId && p.id === consignorPartyId) ||
          p.name.toLowerCase().trim() === trimmedName.toLowerCase()
      );
      let resolvedPartyId = matchedParty?.id || consignorPartyId || undefined;
      if (!matchedParty && onSaveParty && trimmedName) {
        const newPartyId = generateCollisionFreeId(
          'SUP-CSG',
          parties.map((p) => p.id)
        );
        resolvedPartyId = newPartyId;
        onSaveParty({
          id: newPartyId,
          name: trimmedName,
          phone: consignorPhone.trim(),
          crNumber: consignorIdNumber.trim() || undefined,
          address: consignorAddress.trim() || undefined,
          category: 'Consignment Supplier',
          paymentTerms: 'Pay on Sale',
          openingPayable: 0,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        });
      }

      const existingTotals = editingItem ? getConsignmentTotals(editingItem) : null;
      const soldAlready = existingTotals ? existingTotals.soldQty : 0;
      const returnedAlready = existingTotals ? existingTotals.returnedQty : 0;
      const effectiveQty = Math.max(qty, soldAlready + returnedAlready);
      const remainingQty = Math.max(0, effectiveQty - soldAlready - returnedAlready);

      let inventoryItemToSync: InventoryItem | undefined;
      const existingInvItem = editingItem?.inventoryItemId
        ? inventory.find((inv) => inv.id === editingItem.inventoryItemId)
        : undefined;

      const cleanWarranty = sanitizeItemWarranty(warrantyNote);

      if (autoAddInventory && !editingItem) {
        // Create new inventory item in stock; description holds ONLY explicit warranty (never internal consignment origin text)
        inventoryItemToSync = {
          id: generateCollisionFreeId(
            'PROD-CSG',
            inventory.map((inv) => inv.id)
          ),
          name: isAccessory
            ? `${brand} ${model}`
            : `${brand} ${model}`,
          category: category as any,
          brand: brand,
          buyPrice: payout,
          sellPrice: target,
          stockQuantity: effectiveQty,
          description: cleanWarranty,
          barcode: finalBarcode,
          imeiList: isAccessory ? [] : [finalImei],
          isConsignment: true,
          consignmentId: id,
          consignorName: trimmedName,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        };
    } else if (editingItem && existingInvItem) {
      inventoryItemToSync = {
        ...existingInvItem,
        name: isAccessory
          ? `${brand} ${model}`
          : `${brand} ${model}`,
        category: category as any,
        brand,
        buyPrice: payout,
        sellPrice: target,
        stockQuantity: remainingQty,
        description: cleanWarranty,
        barcode: finalBarcode,
        imeiList: isAccessory ? [] : remainingQty > 0 ? [finalImei] : [],
        isConsignment: true,
        consignmentId: id,
        consignorName: trimmedName,
        updatedAt: now.toISOString(),
      };
    }

    const updatedNetPayable =
      soldAlready > 0
        ? Math.max(0, +(payout * soldAlready - advance).toFixed(3))
        : editingItem?.netPayableToConsignor;
    const updatedShopProfit =
      soldAlready > 0
        ? Math.max(0, +((existingTotals?.soldRevenue || 0) - payout * soldAlready).toFixed(3))
        : editingItem?.shopProfitEarned;

      const advBankUsed = advance > 0 && isBankPaymentMethod(advancePaymentMethod);
      const advBankObj = advBankUsed
        ? activeBankAccounts.find((b) => b.id === advanceBankAccountId) || defaultBankAccount
        : undefined;

      const consignmentRecord: ConsignmentItem = {
      ...(editingItem || {}),
      id,
      voucherNo,
      date: editingItem ? editingItem.date : now.toISOString(),
      consignorPartyId: resolvedPartyId,
      consignorName: trimmedName,
      consignorPhone: consignorPhone.trim(),
      consignorIdNumber: consignorIdNumber.trim() || undefined,
      consignorAddress: consignorAddress.trim() || undefined,
      category,
      brand,
      model: model.trim(),
      quantity: effectiveQty,
      imei1: finalImei,
      imei2: !isAccessory && imei2.trim() ? imei2.trim() : undefined,
      barcode: finalBarcode,
      color: color.trim() || undefined,
      storage: !isAccessory && storage.trim() ? storage.trim() : undefined,
      batteryHealth: !isAccessory && batteryHealth !== '' ? Number(batteryHealth) : undefined,
      condition,
      accessoriesIncluded: accessoriesIncluded.trim() || undefined,
      securityLockStatus: isAccessory ? 'N/A' : securityLockStatus,
      agreedPayoutPrice: payout,
      targetSellingPrice: target,
      commissionType,
      commissionValue: Math.max(0, target - payout),
      advancePaidToConsignor: advance,
      advancePaymentMethod: advance > 0 ? advancePaymentMethod : undefined,
      advanceBankAccountId: advBankUsed && advBankObj ? advBankObj.id : undefined,
      advanceBankName: advBankUsed && advBankObj ? advBankObj.bankName : undefined,
      returnDeadline: resolvedReturnDeadline,
      status: editingItem ? editingItem.status : 'in_stock',
      ...(soldAlready > 0 ? { netPayableToConsignor: updatedNetPayable, shopProfitEarned: updatedShopProfit } : {}),
      addedToInventory: editingItem ? editingItem.addedToInventory : autoAddInventory,
      inventoryItemId: inventoryItemToSync ? inventoryItemToSync.id : editingItem?.inventoryItemId,
      warrantyNote: cleanWarranty || undefined,
      notes: notes.trim() || undefined,
      createdAt: editingItem ? editingItem.createdAt : now.toISOString(),
      updatedAt: now.toISOString(),
    };

      onSaveConsignment(consignmentRecord, inventoryItemToSync);
      setIsEntryModalOpen(false);
      resetForm();

      // Prompt to view / print voucher
      setSelectedVoucherItem(consignmentRecord);
      setVoucherType('intake');
    } finally {
      setTimeout(() => {
        isSavingEntryRef.current = false;
      }, 300);
    }
  };

  // Mark as Sold Handler
  const handleConfirmSold = () => {
    if (!sellingItem) return;
    const totals = getConsignmentTotals(sellingItem);
    const maxSellable = Math.max(1, totals.remainingQty);
    const qtyToSell = Math.min(maxSellable, Math.max(1, Math.floor(Number(soldQuantityInput) || maxSellable)));
    const defaultRetail = sellingItem.targetSellingPrice * qtyToSell;
    const saleAmountNow = soldPrice !== '' && !isNaN(Number(soldPrice)) ? Number(soldPrice) : defaultRetail;

    const newSoldQty = totals.soldQty + qtyToSell;
    const newSoldRevenue = +(totals.soldRevenue + saleAmountNow).toFixed(3);
    const totalSoldPayout = +(sellingItem.agreedPayoutPrice * newSoldQty).toFixed(3);
    const newShopProfit = Math.max(0, +(newSoldRevenue - totalSoldPayout).toFixed(3));
    const newNetPayable = Math.max(0, +(totalSoldPayout - (sellingItem.advancePaidToConsignor || 0)).toFixed(3));
    const newRemaining = Math.max(0, totals.totalQty - newSoldQty - totals.returnedQty);

    const newStatus: ConsignmentStatus =
      newRemaining > 0
        ? 'in_stock'
        : totals.settledPaid >= newNetPayable - 0.001 && newNetPayable > 0
        ? 'settled'
        : 'sold';

    const updated: ConsignmentItem = {
      ...sellingItem,
      status: newStatus,
      soldDate: new Date().toISOString(),
      soldQuantity: newSoldQty,
      soldPrice: newSoldRevenue,
      soldToCustomerName: soldCustomerName.trim() || sellingItem.soldToCustomerName || undefined,
      soldToCustomerPhone: soldCustomerPhone.trim() || sellingItem.soldToCustomerPhone || undefined,
      shopProfitEarned: newShopProfit,
      netPayableToConsignor: newNetPayable,
      updatedAt: new Date().toISOString(),
    };

    let updatedInventoryItem: InventoryItem | undefined;
    if (sellingItem.inventoryItemId) {
      const linkedInv = inventory.find((inv) => inv.id === sellingItem.inventoryItemId);
      if (linkedInv) {
        updatedInventoryItem = {
          ...linkedInv,
          stockQuantity: Math.max(0, linkedInv.stockQuantity - qtyToSell),
          imeiList:
            newRemaining <= 0
              ? (linkedInv.imeiList || []).filter((im) => im !== sellingItem.imei1)
              : linkedInv.imeiList || [],
          isConsignment: true,
          consignmentId: sellingItem.id,
          consignorName: sellingItem.consignorName,
          updatedAt: new Date().toISOString(),
        };
      }
    }

    onSaveConsignment(updated, updatedInventoryItem);
    setSellingItem(null);
    setSoldQuantityInput(1);
    setSoldPrice('');
    setSoldCustomerName('');
    setSoldCustomerPhone('');
  };

  // Settle / Payout Handler
  const handleConfirmSettlement = () => {
    if (!settlingItem) return;
    const totals = getConsignmentTotals(settlingItem);
    const payNow = Number(settleAmount) > 0 ? Number(settleAmount) : totals.pendingPayable;
    const newSettledTotal = +(totals.settledPaid + payNow).toFixed(3);
    const remainingPending = Math.max(0, +(totals.grossPayableForSold - newSettledTotal).toFixed(3));
    const isFullySettled = totals.remainingQty === 0 && remainingPending <= 0.001;

    const settleBankUsed = isBankPaymentMethod(settlePaymentMethod);
    const settleBankObj = settleBankUsed
      ? activeBankAccounts.find((b) => b.id === settleBankAccountId) || defaultBankAccount
      : undefined;

    const updated: ConsignmentItem = {
      ...settlingItem,
      status: isFullySettled ? 'settled' : settlingItem.status,
      settlementDate: new Date().toISOString(),
      settledAmount: newSettledTotal,
      settlementPaymentMethod: settlePaymentMethod,
      settlementBankAccountId: settleBankUsed && settleBankObj ? settleBankObj.id : undefined,
      settlementBankName: settleBankUsed && settleBankObj ? settleBankObj.bankName : undefined,
      settlementReceiptNo:
        settleReceiptNo.trim() ||
        settlingItem.settlementReceiptNo ||
        generateCollisionFreeId(
          'SETTLE',
          consignments.map((c) => c.settlementReceiptNo || '')
        ),
      settlementNotes: settleNotes.trim() || settlingItem.settlementNotes || undefined,
      updatedAt: new Date().toISOString(),
    };

    onSaveConsignment(updated);
    setSettlingItem(null);
    setSettleAmount('');
    setSettleBankAccountId('');
    setSettleReceiptNo('');
    setSettleNotes('');

    setSelectedVoucherItem(updated);
    setVoucherType('settlement');
  };

  // Return Unsold Handler
  const handleConfirmReturn = () => {
    if (!returningItem) return;
    const totals = getConsignmentTotals(returningItem);
    const qtyReturning = totals.remainingQty > 0 ? totals.remainingQty : (totals.soldQty === 0 ? totals.totalQty : 0);
    const newReturnedQty = totals.returnedQty + qtyReturning;
    const hasSoldUnits = totals.soldQty > 0;
    const nextStatus: ConsignmentStatus = hasSoldUnits
      ? (totals.pendingPayable <= 0.001 ? 'settled' : 'sold')
      : 'returned';

    const updated: ConsignmentItem = {
      ...returningItem,
      status: nextStatus,
      returnedQuantity: newReturnedQty,
      returnDate: new Date().toISOString(),
      returnReason: returnReason.trim() || 'Unsold / Consignor requested return',
      returnNotes: returnNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    let updatedInventoryItem: InventoryItem | undefined;
    if (returningItem.inventoryItemId) {
      const linkedInv = inventory.find((inv) => inv.id === returningItem.inventoryItemId);
      if (linkedInv) {
        updatedInventoryItem = {
          ...linkedInv,
          stockQuantity: 0,
          imeiList: [],
          isConsignment: true,
          consignmentId: returningItem.id,
          consignorName: returningItem.consignorName,
          updatedAt: new Date().toISOString(),
        };
      }
    }

    onSaveConsignment(updated, updatedInventoryItem);
    setReturningItem(null);
    setReturnReason('');
    setReturnNotes('');

    setSelectedVoucherItem(updated);
    setVoucherType('return');
  };

  // KPI Calculations
  const metrics = useMemo(() => {
    let inStockCount = 0;
    let soldCount = 0;
    let settledCount = 0;
    let returnedCount = 0;
    let inStockPayoutValue = 0;
    let inStockTargetValue = 0;
    let pendingPayoutToConsignors = 0;
    let totalProfitEarned = 0;
    let totalSettledPaid = 0;

    consignments.forEach((c) => {
      const t = getConsignmentTotals(c);
      if (t.remainingQty > 0) inStockCount += 1;
      if (t.pendingPayable > 0.001 || c.status === 'sold') soldCount += 1;
      if (c.status === 'settled') settledCount += 1;
      if (c.status === 'returned' && t.soldQty === 0) returnedCount += 1;

      inStockPayoutValue += t.inStockPayoutValue;
      inStockTargetValue += t.inStockTargetValue;
      pendingPayoutToConsignors += t.pendingPayable;
      totalProfitEarned += t.shopProfitEarned;
      totalSettledPaid += t.settledPaid;
    });

    return {
      total: consignments.length,
      inStockCount,
      inStockPayoutValue: +inStockPayoutValue.toFixed(3),
      inStockTargetValue: +inStockTargetValue.toFixed(3),
      soldCount,
      pendingPayoutToConsignors: +pendingPayoutToConsignors.toFixed(3),
      settledCount,
      totalSettledPaid: +totalSettledPaid.toFixed(3),
      returnedCount,
      totalProfitEarned: +totalProfitEarned.toFixed(3),
    };
  }, [consignments]);

  // Per-Supplier Aggregation (Individual Consignor Statements & Balances)
  const supplierSummaries = useMemo<SupplierConsignmentSummary[]>(() => {
    const map = new Map<string, SupplierConsignmentSummary>();

    consignments.forEach((c) => {
      const displayName = (c.consignorName || 'Unknown Supplier').trim();
      const key = displayName.toLowerCase();
      const t = getConsignmentTotals(c);

      if (!map.has(key)) {
        const matchedParty = parties.find(
          (p) =>
            (c.consignorPartyId && p.id === c.consignorPartyId) ||
            p.name.toLowerCase().trim() === key
        );
        map.set(key, {
          key,
          name: matchedParty?.name || displayName,
          phone: c.consignorPhone || matchedParty?.phone || '',
          idNumber: c.consignorIdNumber || matchedParty?.crNumber,
          address: c.consignorAddress || matchedParty?.address,
          partyId: matchedParty?.id || c.consignorPartyId,
          items: [],
          itemCount: 0,
          totalReceivedQty: 0,
          totalSoldQty: 0,
          totalRemainingQty: 0,
          totalReturnedQty: 0,
          totalAgreedValue: 0,
          totalSoldPayable: 0,
          totalAdvancePaid: 0,
          totalSettledPaid: 0,
          pendingPayable: 0,
          totalSoldRevenue: 0,
          totalShopProfit: 0,
          lastActivityDate: c.settlementDate || c.soldDate || c.date || c.createdAt,
        });
      }

      const entry = map.get(key)!;
      entry.items.push(c);
      entry.itemCount += 1;
      if (!entry.phone && c.consignorPhone) entry.phone = c.consignorPhone;
      if (!entry.idNumber && c.consignorIdNumber) entry.idNumber = c.consignorIdNumber;
      if (!entry.address && c.consignorAddress) entry.address = c.consignorAddress;

      entry.totalReceivedQty += t.totalQty;
      entry.totalSoldQty += t.soldQty;
      entry.totalRemainingQty += t.remainingQty;
      entry.totalReturnedQty += t.returnedQty;
      entry.totalAgreedValue = +(entry.totalAgreedValue + t.unitPayout * t.totalQty).toFixed(3);
      entry.totalSoldPayable = +(entry.totalSoldPayable + t.soldPayoutTotal).toFixed(3);
      entry.totalAdvancePaid = +(entry.totalAdvancePaid + t.advancePaid).toFixed(3);
      entry.totalSettledPaid = +(entry.totalSettledPaid + t.settledPaid).toFixed(3);
      entry.pendingPayable = +(entry.pendingPayable + t.pendingPayable).toFixed(3);
      entry.totalSoldRevenue = +(entry.totalSoldRevenue + t.soldRevenue).toFixed(3);
      entry.totalShopProfit = +(entry.totalShopProfit + t.shopProfitEarned).toFixed(3);

      const candidateDate = c.settlementDate || c.soldDate || c.date || c.createdAt;
      if (new Date(candidateDate).getTime() > new Date(entry.lastActivityDate).getTime()) {
        entry.lastActivityDate = candidateDate;
      }
    });

    const list = Array.from(map.values());
    list.sort((a, b) => {
      if (Math.abs(b.pendingPayable - a.pendingPayable) > 0.001) {
        return b.pendingPayable - a.pendingPayable;
      }
      if (b.totalRemainingQty !== a.totalRemainingQty) {
        return b.totalRemainingQty - a.totalRemainingQty;
      }
      return new Date(b.lastActivityDate).getTime() - new Date(a.lastActivityDate).getTime();
    });
    return list;
  }, [consignments, parties]);

  const filteredSuppliers = useMemo(() => {
    if (!supplierSearchTerm.trim()) return supplierSummaries;
    const q = supplierSearchTerm.toLowerCase().trim();
    return supplierSummaries.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        (s.idNumber || '').toLowerCase().includes(q)
    );
  }, [supplierSummaries, supplierSearchTerm]);

  const activeSupplierSummary = useMemo(() => {
    if (supplierFilter === 'all') return null;
    return supplierSummaries.find((s) => s.key === supplierFilter) || null;
  }, [supplierSummaries, supplierFilter]);

  const statementSupplier = useMemo(() => {
    if (!statementSupplierKey) return null;
    return supplierSummaries.find((s) => s.key === statementSupplierKey) || null;
  }, [supplierSummaries, statementSupplierKey]);

  // Filtered list
  const filteredItems = useMemo(() => {
    return consignments.filter((item) => {
      // Supplier filter
      if (supplierFilter !== 'all') {
        const key = (item.consignorName || 'Unknown Supplier').trim().toLowerCase();
        if (key !== supplierFilter) return false;
      }

      // Status filter
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;

      // Category filter
      if (categoryFilter !== 'all') {
        if (categoryFilter === 'Smartphones') {
          if (item.category !== 'Smartphones' && item.category !== 'Feature Phones') return false;
        } else if (categoryFilter === 'Accessories') {
          if (item.category !== 'Accessories') return false;
        } else {
          if (item.category === 'Smartphones' || item.category === 'Feature Phones' || item.category === 'Accessories') return false;
        }
      }

      // Brand filter
      if (brandFilter !== 'all' && item.brand.toLowerCase() !== brandFilter.toLowerCase()) return false;

      // Search term
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesImei = (item.imei1 || '').toLowerCase().includes(q) || (item.imei2 || '').toLowerCase().includes(q) || (item.barcode || '').toLowerCase().includes(q);
        const matchesModel = (item.model || '').toLowerCase().includes(q) || (item.brand || '').toLowerCase().includes(q);
        const matchesConsignor = (item.consignorName || '').toLowerCase().includes(q) || (item.consignorPhone || '').toLowerCase().includes(q);
        const matchesVoucher = (item.voucherNo || '').toLowerCase().includes(q);
        return matchesImei || matchesModel || matchesConsignor || matchesVoucher;
      }
      return true;
    });
  }, [consignments, supplierFilter, statusFilter, categoryFilter, brandFilter, searchTerm]);

  // Download Branded A4 PDF Report for an Individual Supplier (Usable Before & After Settlement)
  const handleDownloadSupplierPdf = async (supplier: SupplierConsignmentSummary) => {
    setIsGeneratingPdf(true);
    try {
      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const cur = settings.currency || 'BHD';
      const logoDataUrl = await loadLogoAsDataUrl(settings.logoUrl);

      // Navy Header Banner
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 32, 'F');
      doc.setFillColor(79, 70, 229); // indigo-600 stripe
      doc.rect(0, 0, pageWidth, 2.5, 'F');

      // Shop Logo (top left)
      let textStartX = 14;
      if (logoDataUrl) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(14, 5.5, 21, 21, 2, 2, 'F');
          doc.addImage(logoDataUrl, 'PNG', 15, 6.5, 19, 19);
          textStartX = 39;
        } catch {
          textStartX = 14;
        }
      }

      // Shop Name & Contact Details
      const cleanShopName = sanitizePdfText(settings.shopName || 'QUICK LINE PHONE ACCESSORIES').toUpperCase() || 'QUICK LINE PHONE ACCESSORIES';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13.5);
      doc.setTextColor(255, 255, 255);
      doc.text(cleanShopName, textStartX, 11.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      const shopDetailLine = [
        settings.crNumber ? `CR: ${sanitizePdfText(settings.crNumber)}` : 'CR: 94103-1',
        settings.vatAccountNumber ? `VAT TRN: ${sanitizePdfText(settings.vatAccountNumber)}` : '',
        settings.phone ? `Tel / WhatsApp: ${sanitizePdfText(settings.phone)}` : '',
        settings.email ? `Email: ${sanitizePdfText(settings.email)}` : '',
      ]
        .filter(Boolean)
        .join('  |  ');
      doc.text(shopDetailLine, textStartX, 17);

      const cleanAddress = sanitizePdfText(settings.address);
      if (cleanAddress) {
        doc.setFontSize(7.5);
        doc.setTextColor(148, 163, 184);
        const addrLines = doc.splitTextToSize(cleanAddress, pageWidth - textStartX - 70);
        doc.text(addrLines[0] || cleanAddress, textStartX, 21.5);
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(129, 140, 248);
      doc.text('SUPPLIER CONSIGNMENT INVENTORY & SETTLEMENT STATEMENT', textStartX, 27.5);

      // Right Metadata inside Header
      const todayStr = formatLocalDateIso(new Date());
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      doc.text(`Statement Date: ${todayStr}`, pageWidth - 14, 11.5, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(203, 213, 225);
      doc.text(`Generated: ${sanitizePdfText(new Date().toLocaleString())}`, pageWidth - 14, 17, { align: 'right' });

      const statusLabel =
        supplier.pendingPayable <= 0.001 && supplier.totalSettledPaid > 0
          ? 'STATUS: SETTLED IN FULL'
          : supplier.pendingPayable > 0.001
          ? `PAYABLE DUE: ${supplier.pendingPayable.toFixed(3)} ${cur}`
          : 'STATUS: ACTIVE IN STOCK';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(
        supplier.pendingPayable <= 0.001 && supplier.totalSettledPaid > 0 ? 52 : supplier.pendingPayable > 0.001 ? 251 : 96,
        supplier.pendingPayable <= 0.001 && supplier.totalSettledPaid > 0 ? 211 : supplier.pendingPayable > 0.001 ? 191 : 165,
        supplier.pendingPayable <= 0.001 && supplier.totalSettledPaid > 0 ? 153 : supplier.pendingPayable > 0.001 ? 36 : 250
      );
      doc.text(statusLabel, pageWidth - 14, 27.5, { align: 'right' });

      // Supplier Information Strip
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(14, 35, pageWidth - 28, 13, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      const cleanSupplierName = sanitizePdfText(supplier.name) || 'Supplier';
      doc.text(`Supplier / Consignor: ${cleanSupplierName}`, 18, 40.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      const supplierMeta = [
        `Phone: ${sanitizePdfText(supplier.phone) || 'N/A'}`,
        supplier.idNumber ? `ID / CR: ${sanitizePdfText(supplier.idNumber)}` : '',
        supplier.address ? `Address: ${sanitizePdfText(supplier.address)}` : '',
        `Total Entries: ${supplier.itemCount}`,
      ]
        .filter(Boolean)
        .join('   |   ');
      doc.text(supplierMeta, 18, 45.2);

      // Summary KPI Cards Row (Stock Pcs & Financials)
      const kpiY = 51;
      const gap = 2.5;
      const boxW = (pageWidth - 28 - gap * 5) / 6;
      const boxH = 14.5;
      const cards = [
        {
          label: 'TOTAL RECEIVED',
          val: `${supplier.totalReceivedQty} pcs`,
          sub: `${supplier.itemCount} voucher(s)`,
          bg: [248, 250, 252],
          border: [203, 213, 225],
          text: [15, 23, 42],
        },
        {
          label: 'TOTAL SOLD',
          val: `${supplier.totalSoldQty} pcs`,
          sub: 'Delivered / Sold',
          bg: [236, 253, 245],
          border: [167, 243, 208],
          text: [6, 95, 70],
        },
        {
          label: 'LEFT IN STOCK',
          val: `${supplier.totalRemainingQty} pcs`,
          sub: `Ret: ${supplier.totalReturnedQty} pcs`,
          bg: [239, 246, 255],
          border: [191, 219, 254],
          text: [30, 64, 175],
        },
        {
          label: 'SOLD PAYABLE',
          val: `${supplier.totalSoldPayable.toFixed(3)} ${cur}`,
          sub: `Adv: ${supplier.totalAdvancePaid.toFixed(3)} ${cur}`,
          bg: [245, 243, 255],
          border: [221, 214, 254],
          text: [67, 56, 202],
        },
        {
          label: 'SETTLED / PAID',
          val: `${supplier.totalSettledPaid.toFixed(3)} ${cur}`,
          sub: 'Disbursed to Party',
          bg: [240, 253, 244],
          border: [187, 247, 208],
          text: [21, 128, 61],
        },
        {
          label: 'BALANCE PAYABLE',
          val: `${supplier.pendingPayable.toFixed(3)} ${cur}`,
          sub: supplier.pendingPayable <= 0.001 ? 'Cleared / Settled' : 'Pending Payout',
          bg: supplier.pendingPayable > 0.001 ? [255, 241, 242] : [240, 253, 244],
          border: supplier.pendingPayable > 0.001 ? [254, 205, 211] : [187, 247, 208],
          text: supplier.pendingPayable > 0.001 ? [190, 18, 60] : [21, 128, 61],
        },
      ];

      cards.forEach((c, idx) => {
        const x = 14 + idx * (boxW + gap);
        doc.setFillColor(c.bg[0], c.bg[1], c.bg[2]);
        doc.setDrawColor(c.border[0], c.border[1], c.border[2]);
        doc.roundedRect(x, kpiY, boxW, boxH, 1.5, 1.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(c.label, x + 2.5, kpiY + 4.2);
        doc.setFontSize(9.5);
        doc.setTextColor(c.text[0], c.text[1], c.text[2]);
        doc.text(c.val, x + 2.5, kpiY + 9.2);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.2);
        doc.setTextColor(100, 116, 139);
        doc.text(c.sub, x + 2.5, kpiY + 12.8);
      });

      // Per-Item Detailed Table
      const sortedItems = [...supplier.items].sort(
        (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
      );

      const tableRows = sortedItems.map((item, idx) => {
        const t = getConsignmentTotals(item);
        const deadlineLabel = item.returnDeadline ? `DL: ${sanitizePdfText(item.returnDeadline)}` : 'DL: None';
        const codeText =
          item.category === 'Accessories'
            ? `SKU: ${sanitizePdfText(item.barcode || item.imei1) || 'N/A'}`
            : `IMEI: ${sanitizePdfText(item.imei1) || 'N/A'}`;
        const specText = [sanitizePdfText(item.storage), sanitizePdfText(item.color)].filter(Boolean).join(' | ');
        const statusStr =
          item.status === 'settled'
            ? `Settled (${item.settlementDate ? sanitizePdfText(formatDate(item.settlementDate)) : 'Paid'})`
            : t.remainingQty > 0 && t.soldQty > 0
            ? 'Partial Sold'
            : item.status === 'sold'
            ? 'Sold (Unpaid)'
            : item.status === 'returned'
            ? 'Returned'
            : 'In Stock';

        return [
          String(idx + 1),
          `${sanitizePdfText(item.voucherNo)}\n${sanitizePdfText(formatDate(item.date))}\n${deadlineLabel}`,
          `${sanitizePdfText(item.brand)} ${sanitizePdfText(item.model)}\n${codeText}${specText ? `\n${specText}` : ''}`,
          String(t.totalQty),
          String(t.soldQty),
          String(t.returnedQty),
          String(t.remainingQty),
          t.unitPayout.toFixed(3),
          t.grossPayableForSold.toFixed(3),
          t.settledPaid.toFixed(3),
          t.pendingPayable.toFixed(3),
          statusStr,
        ];
      });

      const totalsFoot = [
        '',
        'TOTALS',
        `${supplier.itemCount} item(s)`,
        String(supplier.totalReceivedQty),
        String(supplier.totalSoldQty),
        String(supplier.totalReturnedQty),
        String(supplier.totalRemainingQty),
        '-',
        sortedItems.reduce((s, it) => s + getConsignmentTotals(it).grossPayableForSold, 0).toFixed(3),
        supplier.totalSettledPaid.toFixed(3),
        supplier.pendingPayable.toFixed(3),
        supplier.pendingPayable <= 0.001 && supplier.totalSettledPaid > 0 ? 'SETTLED' : '',
      ];

      autoTable(doc, {
        startY: 68.5,
        head: [[
          '#',
          'Voucher / Date',
          'Item / IMEI / Barcode',
          'Rcvd',
          'Sold',
          'Ret',
          'Left',
          `Rate (${cur})`,
          `Payable (${cur})`,
          `Paid (${cur})`,
          `Due (${cur})`,
          'Status',
        ]],
        body: tableRows,
        foot: [totalsFoot],
        theme: 'striped',
        styles: {
          fontSize: 7.2,
          cellPadding: 1.8,
          textColor: [30, 41, 59],
          valign: 'middle',
        },
        headStyles: {
          fillColor: [30, 41, 59],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.2,
        },
        footStyles: {
          fillColor: [241, 245, 249],
          textColor: [15, 23, 42],
          fontStyle: 'bold',
          fontSize: 7.5,
        },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 30 },
          2: { cellWidth: 'auto' },
          3: { cellWidth: 12, halign: 'center' },
          4: { cellWidth: 12, halign: 'center', fontStyle: 'bold', textColor: [5, 150, 105] },
          5: { cellWidth: 11, halign: 'center' },
          6: { cellWidth: 12, halign: 'center', fontStyle: 'bold', textColor: [29, 78, 216] },
          7: { cellWidth: 20, halign: 'right' },
          8: { cellWidth: 22, halign: 'right' },
          9: { cellWidth: 22, halign: 'right', textColor: [21, 128, 61] },
          10: { cellWidth: 22, halign: 'right', fontStyle: 'bold' },
          11: { cellWidth: 28, halign: 'center' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 10) {
            const val = parseFloat(String(data.cell.raw || '0'));
            data.cell.styles.textColor = val > 0.001 ? [190, 18, 60] : [21, 128, 61];
          }
        },
        margin: { top: 20, right: 14, bottom: 22, left: 14 },
      });

      // Settlement & Advance Payment History Table (so post-settlement PDF acts as payment receipt statement)
      const paymentEntries = sortedItems
        .map((item) => ({ item, t: getConsignmentTotals(item) }))
        .filter(({ t }) => t.settledPaid > 0 || t.advancePaid > 0);

      let finalY = (doc as any).lastAutoTable?.finalY || 120;
      if (paymentEntries.length > 0) {
        if (finalY > pageHeight - 50) {
          doc.addPage();
          finalY = 18;
        } else {
          finalY += 6;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text('SETTLEMENT & ADVANCE PAYMENT HISTORY', 14, finalY);

        autoTable(doc, {
          startY: finalY + 2.5,
          head: [[
            'Voucher No',
            'Item',
            'Settlement Date',
            'Method',
            'Receipt / Ref No',
            `Advance (${cur})`,
            `Settled Paid (${cur})`,
            'Notes',
          ]],
          body: paymentEntries.map(({ item, t }) => [
            sanitizePdfText(item.voucherNo),
            `${sanitizePdfText(item.brand)} ${sanitizePdfText(item.model)}`,
            sanitizePdfText(item.settlementDate ? formatDateTime(item.settlementDate) : formatDate(item.date)),
            sanitizePdfText(item.settlementPaymentMethod || 'Cash'),
            sanitizePdfText(item.settlementReceiptNo) || '-',
            t.advancePaid.toFixed(3),
            t.settledPaid.toFixed(3),
            sanitizePdfText(item.settlementNotes) || (item.status === 'settled' ? 'Settled in full' : 'Partial payout'),
          ]),
          theme: 'grid',
          styles: { fontSize: 7, cellPadding: 1.6, textColor: [30, 41, 59] },
          headStyles: { fillColor: [21, 128, 61], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7 },
          columnStyles: {
            5: { halign: 'right' },
            6: { halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] },
          },
          margin: { right: 14, bottom: 22, left: 14 },
        });
        finalY = (doc as any).lastAutoTable?.finalY || finalY + 25;
      }

      // Signatures block on last page
      const sigY = Math.min(pageHeight - 20, Math.max(finalY + 12, pageHeight - 28));
      if (finalY > pageHeight - 30) {
        doc.addPage();
      }
      const drawSigY = finalY > pageHeight - 30 ? 35 : sigY;
      doc.setDrawColor(148, 163, 184);
      doc.line(18, drawSigY, 85, drawSigY);
      doc.line(pageWidth - 85, drawSigY, pageWidth - 18, drawSigY);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`Supplier / Consignor Signature (${cleanSupplierName})`, 18, drawSigY + 4);
      doc.text(`Authorized Shop Seal (${sanitizePdfText(settings.shopName || 'Quick Line Phone Accessories') || 'Quick Line Phone Accessories'})`, pageWidth - 18, drawSigY + 4, {
        align: 'right',
      });

      // Footer on all pages
      const pageCount = (doc as any).internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(148, 163, 184);
        doc.text(
          `${sanitizePdfText(settings.shopName || 'Quick Line Phone Accessories') || 'Quick Line Phone Accessories'} | CR: ${sanitizePdfText(settings.crNumber || '94103-1')} | Consignment Statement for ${cleanSupplierName}`,
          14,
          pageHeight - 6
        );
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 6, { align: 'right' });
      }

      const safeSupplierName = supplier.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'Supplier';
      doc.save(`Consignment-Statement-${safeSupplierName}-${todayStr}.pdf`);
    } catch (err) {
      console.error('[Supplier Consignment PDF Error]', err);
      void rsAlert(
        isBn ? 'PDF তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।' : 'Could not generate PDF. Please try again.',
        isBn ? 'PDF ত্রুটি' : 'PDF Error'
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadSupplierExcel = (supplier: SupplierConsignmentSummary) => {
    const cur = settings.currency || 'BHD';
    const todayStr = formatLocalDateIso(new Date());
    const safeSupplierName = supplier.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'Supplier';
    const sortedItems = [...supplier.items].sort(
      (a, b) => new Date(b.date || b.createdAt).getTime() - new Date(a.date || a.createdAt).getTime()
    );

    exportWorkbookToExcel(`Consignment-Statement-${safeSupplierName}-${todayStr}`, [
      {
        name: 'Supplier Summary',
        headers: ['Metric', 'Value'],
        rows: [
          ['Supplier / Consignor', supplier.name],
          ['Phone', supplier.phone || 'N/A'],
          ['ID / CR Number', supplier.idNumber || ''],
          ['Total Entries', supplier.itemCount],
          ['Total Received Qty', supplier.totalReceivedQty],
          ['Total Sold Qty', supplier.totalSoldQty],
          ['Total Returned Qty', supplier.totalReturnedQty],
          ['Left in Stock Qty', supplier.totalRemainingQty],
          [`Sold Payable (${cur})`, +supplier.totalSoldPayable.toFixed(3)],
          [`Advance Paid (${cur})`, +supplier.totalAdvancePaid.toFixed(3)],
          [`Settled Paid (${cur})`, +supplier.totalSettledPaid.toFixed(3)],
          [`Balance Payable Due (${cur})`, +supplier.pendingPayable.toFixed(3)],
          ...(canViewProfitCost ? [[`Shop Profit (${cur})`, +supplier.totalShopProfit.toFixed(3)]] : []),
        ],
      },
      {
        name: 'Consignment Items',
        headers: [
          'Voucher No',
          'Date',
          'Brand & Model',
          'Category',
          'IMEI / SKU',
          'Received Qty',
          'Sold Qty',
          'Returned Qty',
          'Left Qty',
          `Agreed Rate (${cur})`,
          `Gross Payable (${cur})`,
          `Advance Paid (${cur})`,
          'Advance Method',
          `Settled Paid (${cur})`,
          'Settlement Method',
          `Balance Due (${cur})`,
          'Status',
        ],
        rows: sortedItems.map((item) => {
          const t = getConsignmentTotals(item);
          return [
            item.voucherNo,
            (item.date || item.createdAt || '').slice(0, 10),
            `${item.brand} ${item.model}`,
            item.category || 'Smartphones',
            item.category === 'Accessories' ? item.barcode || item.imei1 : item.imei1,
            t.totalQty,
            t.soldQty,
            t.returnedQty,
            t.remainingQty,
            +t.unitPayout.toFixed(3),
            +t.grossPayableForSold.toFixed(3),
            +t.advancePaid.toFixed(3),
            item.advancePaymentMethod || 'Cash',
            +t.settledPaid.toFixed(3),
            item.settlementPaymentMethod || 'Cash',
            +t.pendingPayable.toFixed(3),
            item.status,
          ];
        }),
      },
    ]);
  };

  const handleDownloadAllExcel = () => {
    const cur = settings.currency || 'BHD';
    const todayStr = formatLocalDateIso(new Date());
    exportWorkbookToExcel(`Consignments-All-${todayStr}`, [
      {
        name: 'All Consignments',
        headers: [
          'Voucher No',
          'Date',
          'Supplier',
          'Supplier Phone',
          'Item',
          'IMEI / SKU',
          'Qty Rcvd',
          'Qty Sold',
          'Qty Left',
          `Payout Rate (${cur})`,
          `Advance (${cur})`,
          `Settled (${cur})`,
          `Due (${cur})`,
          ...(canViewProfitCost ? [`Shop Profit (${cur})`] : []),
          'Status',
        ],
        rows: filteredItems.map((item) => {
          const t = getConsignmentTotals(item);
          return [
            item.voucherNo,
            (item.date || item.createdAt || '').slice(0, 10),
            item.consignorName,
            item.consignorPhone || '',
            `${item.brand} ${item.model}`,
            item.category === 'Accessories' ? item.barcode || item.imei1 : item.imei1,
            t.totalQty,
            t.soldQty,
            t.remainingQty,
            +t.unitPayout.toFixed(3),
            +t.advancePaid.toFixed(3),
            +t.settledPaid.toFixed(3),
            +t.pendingPayable.toFixed(3),
            ...(canViewProfitCost ? [+t.shopProfitEarned.toFixed(3)] : []),
            item.status,
          ];
        }),
      },
    ]);
  };

  const sendSupplierWhatsAppSummary = (supplier: SupplierConsignmentSummary) => {
    if (!supplier.phone || !supplier.phone.trim()) {
      void rsAlert(
        isBn ? 'এই সাপ্লায়ারের ফোন নম্বর সংরক্ষিত নেই।' : 'No phone number saved for this supplier.',
        isBn ? 'ফোন নম্বর নেই' : 'Missing Phone Number'
      );
      return;
    }
    const cleanPhone = formatWhatsAppPhoneNumber(supplier.phone);
    const cur = settings.currency || 'BHD';
    const itemLines = supplier.items
      .slice(0, 12)
      .map((item, idx) => {
        const t = getConsignmentTotals(item);
        return `${idx + 1}. ${item.brand} ${item.model} | Sold: ${t.soldQty} | Left: ${t.remainingQty} | Due: ${formatCurrency(t.pendingPayable, cur)}`;
      })
      .join('\n');

    const msg =
      `*${settings.shopName || 'Quick Line Phone Accessories'}*\n` +
      `📋 *Consignment Statement — ${supplier.name}*\n` +
      `-----------------------------------\n` +
      `Total Received: ${supplier.totalReceivedQty} pcs\n` +
      `Total Sold: ${supplier.totalSoldQty} pcs\n` +
      `Remaining Left in Stock: ${supplier.totalRemainingQty} pcs\n` +
      (supplier.totalReturnedQty > 0 ? `Returned: ${supplier.totalReturnedQty} pcs\n` : '') +
      `-----------------------------------\n` +
      `Sold Payable: ${formatCurrency(supplier.totalSoldPayable, cur)}\n` +
      `Settled / Paid: ${formatCurrency(supplier.totalSettledPaid, cur)}\n` +
      `*Balance Payable: ${formatCurrency(supplier.pendingPayable, cur)}*` +
      `${supplier.pendingPayable <= 0.001 && supplier.totalSettledPaid > 0 ? ' (SETTLED)' : ''}\n` +
      `-----------------------------------\n` +
      itemLines +
      (supplier.items.length > 12 ? `\n...and ${supplier.items.length - 12} more item(s).` : '');

    const encoded = encodeURIComponent(msg);
    const isDesktop = settings.whatsAppTargetApp === 'desktop';
    const isMobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
    const url = isMobile
      ? `whatsapp://send?phone=${cleanPhone}&text=${encoded}`
      : isDesktop
      ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`
      : `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`;
    openWhatsAppLink(url);
  };

  // WhatsApp Sender Helper
  const sendWhatsAppVoucher = (item: ConsignmentItem, type: 'intake' | 'settlement' | 'return') => {
    if (!item.consignorPhone || !item.consignorPhone.trim()) {
      return;
    }
    const cleanPhone = formatWhatsAppPhoneNumber(item.consignorPhone);
    let message = '';

    const isAcc = item.category === 'Accessories';
    const isMultiQty = Boolean(item.quantity && item.quantity > 1);
    const qtyText = isMultiQty ? ` (${isBn ? `পরিমাণ: ${item.quantity} পিস` : `Qty: ${item.quantity} pcs`})` : '';
    const itemSpec = isAcc
      ? `${item.brand} ${item.model}${qtyText}`
      : `${item.brand} ${item.model} (${item.storage || ''})`;
    const codeLine = isAcc
      ? (isBn ? `বারকোড/SKU: ${item.barcode || item.imei1 || 'N/A'}` : `Barcode/SKU: ${item.barcode || item.imei1 || 'N/A'}`)
      : `IMEI: ${item.imei1}`;

    const totalPayout = isMultiQty
      ? item.agreedPayoutPrice * (item.quantity || 1)
      : item.agreedPayoutPrice;

    if (type === 'intake') {
      message = isBn
        ? `*${settings.shopName || 'Quick Line Phone Accessories'}* (CR: ${settings.crNumber || '94103-1'})\n` +
          `📌 *কনসাইনমেন্ট গ্রহণ রসিদ / Consignment Intake Receipt*\n` +
          `-----------------------------------\n` +
          `ভাউচার নং: ${item.voucherNo}\n` +
          `তারিখ: ${formatDate(item.date)}\n` +
          `পার্টির নাম: ${item.consignorName}\n` +
          `পণ্য/মডেল: ${itemSpec}\n` +
          `${codeLine}\n` +
          `কন্ডিশন: ${item.condition}\n` +
          (!isAcc && item.batteryHealth ? `ব্যাটারি হেলথ: ${item.batteryHealth}%\n` : '') +
          `নির্ধারিত পাওনা রেট: ${formatCurrency(item.agreedPayoutPrice, settings.currency)}${isMultiQty ? ` (মোট: ${formatCurrency(totalPayout, settings.currency)})` : ''}\n` +
          `প্রদত্ত অগ্রিম: ${formatCurrency(item.advancePaidToConsignor || 0, settings.currency)}\n` +
          `বকেয়া বিক্রির পর প্রদেয়: ${formatCurrency(Math.max(0, totalPayout - (item.advancePaidToConsignor || 0)), settings.currency)}\n` +
          `-----------------------------------\n` +
          (isAcc
            ? `পণ্য বিক্রি সম্পন্ন হলে বা ফেরত নিতে চাইলে রসিদটি সাথে রাখুন। ধন্যবাদ!`
            : `ফোন বিক্রি সম্পন্ন হলে বা নির্দিষ্ট সময়ের ভেতর অবিক্রীত থাকলে আপনাকে অবগত করা হবে। ধন্যবাদ!`)
        : `*${settings.shopName || 'Quick Line Phone Accessories'}* (CR: ${settings.crNumber || '94103-1'})\n` +
          `📌 *Consignment Intake Receipt*\n` +
          `-----------------------------------\n` +
          `Voucher No: ${item.voucherNo}\n` +
          `Date: ${formatDate(item.date)}\n` +
          `Consignor: ${item.consignorName}\n` +
          `Item: ${itemSpec}\n` +
          `${codeLine}\n` +
          `Condition: ${item.condition}\n` +
          `Agreed Payout: ${formatCurrency(item.agreedPayoutPrice, settings.currency)}${isMultiQty ? ` (Total: ${formatCurrency(totalPayout, settings.currency)})` : ''}\n` +
          `Advance Paid: ${formatCurrency(item.advancePaidToConsignor || 0, settings.currency)}\n` +
          `Payable on Sale: ${formatCurrency(Math.max(0, totalPayout - (item.advancePaidToConsignor || 0)), settings.currency)}\n` +
          `-----------------------------------\n` +
          `Thank you for trusting us with your inventory!`;
    } else if (type === 'settlement') {
      message = isBn
        ? `*${settings.shopName || 'Quick Line Phone Accessories'}*\n` +
          `✅ *কনসাইনমেন্ট মূল্য পরিশোধ / Settlement Voucher*\n` +
          `-----------------------------------\n` +
          `ভাউচার নং: ${item.voucherNo}\n` +
          `পার্টি: ${item.consignorName}\n` +
          `পণ্য: ${itemSpec}\n` +
          `${codeLine}\n` +
          `পরিশোধের তারিখ: ${formatDate(item.settlementDate || new Date().toISOString())}\n` +
          `পরিশোধিত অর্থ: ${formatCurrency(item.settledAmount || item.netPayableToConsignor || totalPayout, settings.currency)}\n` +
          `পেমেন্ট মাধ্যম: ${item.settlementPaymentMethod || 'Cash'}\n` +
          `রেফারেন্স নং: ${item.settlementReceiptNo || 'N/A'}\n` +
          `-----------------------------------\n` +
          `সম্পূর্ণ হিসাব পরিশোধ সম্পন্ন হয়েছে। আপনার সাথে কাজ করে আনন্দিত!`
        : `*${settings.shopName || 'Quick Line Phone Accessories'}*\n` +
          `✅ *Consignment Settlement Paid Confirmation*\n` +
          `-----------------------------------\n` +
          `Voucher: ${item.voucherNo}\n` +
          `Consignor: ${item.consignorName}\n` +
          `Item: ${itemSpec}\n` +
          `${codeLine}\n` +
          `Paid Amount: ${formatCurrency(item.settledAmount || item.netPayableToConsignor || totalPayout, settings.currency)}\n` +
          `Payment Method: ${item.settlementPaymentMethod || 'Cash'}\n` +
          `Date: ${formatDate(item.settlementDate || new Date().toISOString())}\n` +
          `-----------------------------------\n` +
          `Account settled in full. Thank you!`;
    } else {
      message = `*${settings.shopName || 'Quick Line Phone Accessories'}*\n` +
        `📦 *Consignment Item Return Memo*\n` +
        `Voucher: ${item.voucherNo}\n` +
        `Item: ${itemSpec} (${codeLine})\n` +
        `Returned to: ${item.consignorName}\n` +
        `Reason: ${item.returnReason || 'Unsold return'}\n` +
        `Date: ${formatDate(item.returnDate || new Date().toISOString())}`;
    }

    const encoded = encodeURIComponent(message);
    const isDesktop = settings.whatsAppTargetApp === 'desktop';
    const isMobile = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent);
    const url = isMobile
      ? `whatsapp://send?phone=${cleanPhone}&text=${encoded}`
      : isDesktop
      ? `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`
      : `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`;
    openWhatsAppLink(url);
  };

  return (
    <div className="space-y-5 animate-fade-in pb-16">
      {/* Top Header & Page Title */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-blue-500 text-white flex items-center justify-center shadow-md shadow-indigo-600/30">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                {isBn ? 'কনসাইনমেন্ট ও আমানত পণ্য খাতা' : 'Consignment & Stock on Return'}
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                  PARTY STOCK
                </span>
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                {isBn
                  ? 'গ্রাহক ও পার্টির আমানতি মোবাইল, এক্সেসরিজ মালামাল, IMEI/বারকোড ট্র্যাকিং, বিক্রয় কমিশন ও পাওনা পরিশোধের হিসাব'
                  : 'Manage third-party consignment phones, accessories, IMEI & barcode tracking, retail commission, and owner payouts'}
              </p>
            </div>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadAllExcel}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{isBn ? 'Excel ডাউনলোড' : 'Export Excel'}</span>
          </button>
          <button
            type="button"
            onClick={openNewEntryModal}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white font-bold text-xs shadow-md shadow-indigo-600/20 active:scale-95 transition-all cursor-pointer"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{isBn ? 'নতুন কনসাইনমেন্ট গ্রহণ' : 'New Consignment Intake'}</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {/* 1. In-Stock Items */}
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase">
              {isBn ? 'দোকানে মজুত' : 'In Stock'}
            </span>
            <span className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
              <Package className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-xl font-black text-blue-900">
              {metrics.inStockCount} <span className="text-xs text-slate-400 font-normal">items</span>
            </div>
            <div className="text-[11px] text-slate-500 truncate mt-0.5 font-semibold">
              Payout: {formatCurrency(metrics.inStockPayoutValue, settings.currency)}
            </div>
          </div>
        </div>

        {/* 2. Sold - Unsettled */}
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-amber-200 bg-amber-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-700 uppercase">
              {isBn ? 'বিক্রি (পাওনা বাকি)' : 'Sold (Pending Pay)'}
            </span>
            <span className="p-1.5 rounded-lg bg-amber-100 text-amber-700">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-xl font-black text-amber-800">
              {metrics.soldCount} <span className="text-xs text-amber-600/70 font-normal">items</span>
            </div>
            <div className="text-[11px] text-amber-700 truncate mt-0.5 font-bold">
              Payable: {formatCurrency(metrics.pendingPayoutToConsignors, settings.currency)}
            </div>
          </div>
        </div>

        {/* 3. Settled Paid */}
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-emerald-200 bg-emerald-50/20 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-700 uppercase">
              {isBn ? 'হিসাব পরিশোধিত' : 'Settled & Paid'}
            </span>
            <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-xl font-black text-emerald-900">
              {metrics.settledCount} <span className="text-xs text-emerald-600/70 font-normal">items</span>
            </div>
            <div className="text-[11px] text-emerald-700 truncate mt-0.5 font-semibold">
              Paid: {formatCurrency(metrics.totalSettledPaid, settings.currency)}
            </div>
          </div>
        </div>

        {/* 4. Total Shop Profit Earned */}
        {canViewProfitCost && (
          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-indigo-200 bg-indigo-50/20 shadow-xs flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-700 uppercase">
                {isBn ? 'দোকানের নিট লাভ' : 'Shop Profit'}
              </span>
              <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
                <TrendingUp className="w-4 h-4" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-lg sm:text-xl font-black text-indigo-950">
                {formatCurrency(metrics.totalProfitEarned, settings.currency)}
              </div>
              <div className="text-[11px] text-indigo-700 truncate mt-0.5 font-semibold">
                Commission Margin
              </div>
            </div>
          </div>
        )}

        {/* 5. Total Handled */}
        <div className="col-span-2 lg:col-span-1 bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase">
              {isBn ? 'মোট হ্যান্ডেল্ড' : 'Total Items'}
            </span>
            <span className="p-1.5 rounded-lg bg-slate-100 text-slate-600">
              <FileText className="w-4 h-4" />
            </span>
          </div>
          <div className="mt-2">
            <div className="text-lg sm:text-xl font-black text-slate-900">
              {metrics.total} <span className="text-xs text-slate-400 font-normal">total</span>
            </div>
            <div className="text-[11px] text-slate-500 truncate mt-0.5 font-semibold">
              {metrics.returnedCount} returned
            </div>
          </div>
        </div>
      </div>

      {/* View Mode Switcher: All Items vs Supplier-Wise Overview */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-xs gap-1">
          <button
            type="button"
            onClick={() => setViewMode('items')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'items'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>{isBn ? 'সকল পণ্য তালিকা' : 'Consignment Items'}</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${viewMode === 'items' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
              {filteredItems.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('suppliers')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'suppliers'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{isBn ? 'প্রতি সাপ্লায়ার আলাদা হিসাব ও PDF' : 'By Supplier & PDF Statements'}</span>
            <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${viewMode === 'suppliers' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
              {supplierSummaries.length}
            </span>
          </button>
        </div>

        {supplierFilter !== 'all' && activeSupplierSummary && (
          <div className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 px-3 py-1.5 rounded-xl text-xs">
            <span className="font-bold text-indigo-950">
              {isBn ? 'ফিল্টার:' : 'Supplier:'} {activeSupplierSummary.name}
            </span>
            <button
              type="button"
              onClick={() => setStatementSupplierKey(activeSupplierSummary.key)}
              className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <Eye className="w-3 h-3" />
              <span>{isBn ? 'রিপোর্ট দেখুন' : 'Statement'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadSupplierPdf(activeSupplierSummary)}
              disabled={isGeneratingPdf}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3 h-3" />
              <span>{isGeneratingPdf ? '...' : 'PDF'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadSupplierExcel(activeSupplierSummary)}
              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3 h-3" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => setSupplierFilter('all')}
              className="text-slate-500 hover:text-rose-600 p-0.5 cursor-pointer"
              title="Clear supplier filter"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* SUPPLIER-WISE VIEW */}
      {viewMode === 'suppliers' && (
        <div className="space-y-4">
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={supplierSearchTerm}
                onChange={(e) => setSupplierSearchTerm(e.target.value)}
                placeholder={isBn ? 'সাপ্লায়ারের নাম, ফোন বা আইডি দিয়ে খুঁজুন...' : 'Search supplier name, phone, or ID...'}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
              />
            </div>
            <div className="text-xs text-slate-500 font-semibold">
              {isBn
                ? `মোট ${filteredSuppliers.length} জন সাপ্লায়ারের কনসাইনমেন্ট হিসাব`
                : `Showing ${filteredSuppliers.length} supplier account(s)`}
            </div>
          </div>

          {filteredSuppliers.length === 0 ? (
            <div className="bg-white p-12 rounded-2xl border border-slate-200 text-center">
              <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700">
                {isBn ? 'কোনো সাপ্লায়ার পাওয়া যায়নি' : 'No consignment suppliers found'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredSuppliers.map((sup) => {
                const isSettledInFull = sup.pendingPayable <= 0.001 && sup.totalSettledPaid > 0;
                return (
                  <div
                    key={sup.key}
                    className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-3.5 hover:border-indigo-300 transition-all"
                  >
                    {/* Supplier Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center font-black text-sm shrink-0">
                            {sup.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-black text-slate-900 text-sm truncate">{sup.name}</h3>
                            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                              {sup.phone && (
                                <span className="flex items-center gap-1">
                                  <Phone className="w-3 h-3 text-slate-400" />
                                  {sup.phone}
                                </span>
                              )}
                              <span>• {sup.itemCount} {isBn ? 'টি এন্ট্রি' : 'entries'}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div>
                        {sup.pendingPayable > 0.001 ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                            {isBn ? 'বকেয়া পাওনা' : 'PAYABLE DUE'}
                          </span>
                        ) : isSettledInFull ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            {isBn ? 'পরিশোধিত' : 'SETTLED'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                            {isBn ? 'চলমান স্টক' : 'IN STOCK'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Quantity Breakdown Grid */}
                    <div className="grid grid-cols-4 gap-2 text-center">
                      <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">{isBn ? 'মোট নেওয়া' : 'Received'}</div>
                        <div className="text-sm font-black text-slate-900">{sup.totalReceivedQty} <span className="text-[10px] font-normal">pcs</span></div>
                      </div>
                      <div className="bg-emerald-50/70 p-2 rounded-xl border border-emerald-100">
                        <div className="text-[10px] font-bold text-emerald-700 uppercase">{isBn ? 'বিক্রি' : 'Sold'}</div>
                        <div className="text-sm font-black text-emerald-800">{sup.totalSoldQty} <span className="text-[10px] font-normal">pcs</span></div>
                      </div>
                      <div className="bg-blue-50/70 p-2 rounded-xl border border-blue-100">
                        <div className="text-[10px] font-bold text-blue-700 uppercase">{isBn ? 'বাকি / লেফট' : 'Left Stock'}</div>
                        <div className="text-sm font-black text-blue-800">{sup.totalRemainingQty} <span className="text-[10px] font-normal">pcs</span></div>
                      </div>
                      <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">{isBn ? 'ফেরত' : 'Returned'}</div>
                        <div className="text-sm font-black text-slate-700">{sup.totalReturnedQty} <span className="text-[10px] font-normal">pcs</span></div>
                      </div>
                    </div>

                    {/* Financial Summary */}
                    <div className="grid grid-cols-3 gap-2 bg-slate-50/80 p-2.5 rounded-xl border border-slate-200/70 text-xs">
                      <div>
                        <div className="text-[10px] text-slate-500 font-semibold">{isBn ? 'বিক্রিত পাওনা' : 'Sold Payable'}</div>
                        <div className="font-bold text-slate-900 font-mono">{formatCurrency(sup.totalSoldPayable, settings.currency)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-emerald-700 font-semibold">{isBn ? 'পরিশোধিত' : 'Settled Paid'}</div>
                        <div className="font-bold text-emerald-700 font-mono">{formatCurrency(sup.totalSettledPaid, settings.currency)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] text-rose-700 font-semibold">{isBn ? 'বাকি পাওনা' : 'Balance Due'}</div>
                        <div className={`font-black font-mono ${sup.pendingPayable > 0.001 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {formatCurrency(sup.pendingPayable, settings.currency)}
                        </div>
                      </div>
                    </div>

                    {/* Per-Item Mini Stock Snapshot */}
                    <div className="bg-white border border-slate-100 rounded-xl p-2 space-y-1 max-h-28 overflow-y-auto">
                      {sup.items.map((it) => {
                        const t = getConsignmentTotals(it);
                        return (
                          <div key={it.id} className="flex items-center justify-between text-[11px] py-0.5 border-b last:border-b-0 border-slate-50">
                            <span className="font-semibold text-slate-700 truncate pr-2">
                              {it.brand} {it.model}
                            </span>
                            <span className="shrink-0 font-mono text-[10.5px] text-slate-600">
                              Sold: <strong className="text-emerald-700">{t.soldQty}</strong> • Left: <strong className="text-blue-700">{t.remainingQty}</strong>
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Actions Footer */}
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSupplierFilter(sup.key);
                          setViewMode('items');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Package className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{isBn ? 'আইটেম দেখুন' : 'View Items'}</span>
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setStatementSupplierKey(sup.key)}
                          className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isBn ? 'স্টেটমেন্ট দেখুন' : 'Statement'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSupplierPdf(sup)}
                          disabled={isGeneratingPdf}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-60"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{isGeneratingPdf ? '...' : isBn ? 'PDF ডাউনলোড' : 'Download PDF'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadSupplierExcel(sup)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>{isBn ? 'Excel' : 'Excel'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ITEMS VIEW: Filter Tabs & Table */}
      {viewMode === 'items' && (
        <>
          {/* Selected Supplier Statement Action Banner */}
          {activeSupplierSummary && (
            <div className="bg-gradient-to-r from-indigo-900 to-slate-900 text-white p-4 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-indigo-300">
                    {isBn ? 'সাপ্লায়ার কনসাইনমেন্ট হিসাব' : 'Supplier Consignment Statement'}
                  </span>
                  {activeSupplierSummary.pendingPayable <= 0.001 && activeSupplierSummary.totalSettledPaid > 0 && (
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                      SETTLED IN FULL
                    </span>
                  )}
                </div>
                <div className="text-base font-black flex flex-wrap items-center gap-2">
                  <span>{activeSupplierSummary.name}</span>
                  {activeSupplierSummary.phone && (
                    <span className="text-xs font-normal text-slate-300">({activeSupplierSummary.phone})</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-slate-200 pt-0.5">
                  <span>Received: <strong>{activeSupplierSummary.totalReceivedQty} pcs</strong></span>
                  <span>• Sold: <strong className="text-emerald-300">{activeSupplierSummary.totalSoldQty} pcs</strong></span>
                  <span>• Left: <strong className="text-sky-300">{activeSupplierSummary.totalRemainingQty} pcs</strong></span>
                  <span>• Paid: <strong className="text-emerald-300">{formatCurrency(activeSupplierSummary.totalSettledPaid, settings.currency)}</strong></span>
                  <span>• Payable Due: <strong className="text-amber-300">{formatCurrency(activeSupplierSummary.pendingPayable, settings.currency)}</strong></span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStatementSupplierKey(activeSupplierSummary.key)}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isBn ? 'বিস্তারিত স্টেটমেন্ট' : 'View Statement'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSupplierPdf(activeSupplierSummary)}
                  disabled={isGeneratingPdf}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isGeneratingPdf ? '...' : isBn ? 'সাপ্লায়ার PDF ডাউনলোড' : 'Download Supplier PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSupplierExcel(activeSupplierSummary)}
                  className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{isBn ? 'Excel (.xlsx)' : 'Excel (.xlsx)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSupplierFilter('all')}
                  className="px-2.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
                >
                  {isBn ? 'সব দেখুন' : 'Show All'}
                </button>
              </div>
            </div>
          )}

          {/* Filter Tabs & Search Bar */}
          <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs space-y-3">
        {/* Status Filter Buttons */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
          {[
            { id: 'all', labelEn: 'All Consignments', labelBn: 'সবগুলো', count: consignments.length },
            { id: 'in_stock', labelEn: 'In Stock (For Sale)', labelBn: 'বিক্রির অপেক্ষায়', count: metrics.inStockCount, color: 'bg-blue-500' },
            { id: 'sold', labelEn: 'Sold (Unsettled)', labelBn: 'বিক্রি হয়েছে (পাওনা বাকি)', count: metrics.soldCount, color: 'bg-amber-500' },
            { id: 'settled', labelEn: 'Settled & Paid', labelBn: 'পরিশোধিত', count: metrics.settledCount, color: 'bg-emerald-500' },
            { id: 'returned', labelEn: 'Returned Unsold', labelBn: 'ফেরত দেওয়া', count: metrics.returnedCount, color: 'bg-slate-400' },
          ].map((tab) => {
            const isActive = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <span>{isBn ? tab.labelBn : tab.labelEn}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search, Supplier, Category & Brand Filter */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-4 relative">
            <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                isBn
                  ? 'IMEI/বারকোড, মডেল, পার্টি বা ভাউচার...'
                  : 'Search IMEI/Barcode, Model, Supplier...'
              }
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="sm:col-span-3">
            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold text-indigo-950 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">
                {isBn ? `সকল সাপ্লায়ার (${supplierSummaries.length})` : `All Suppliers (${supplierSummaries.length})`}
              </option>
              {supplierSummaries.map((sup) => (
                <option key={sup.key} value={sup.key}>
                  {sup.name} ({sup.totalRemainingQty} left / {sup.totalSoldQty} sold)
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as any)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">{isBn ? 'সকল পণ্য (ফোন ও এক্সেসরিজ)' : 'All Items (Phones & Accessories)'}</option>
              <option value="Smartphones">📱 {isBn ? 'স্মার্টফোন ও ফিচার ফোন' : 'Smartphones & Mobile'}</option>
              <option value="Accessories">🎧 {isBn ? 'এক্সেসরিজ ও গ্যাজেট' : 'Accessories & Gadgets'}</option>
              <option value="Other">⌚ {isBn ? 'স্মার্টওয়াচ, ট্যাব ও অন্যান্য' : 'Watch, Tablets & Other'}</option>
            </select>
          </div>

          <div className="sm:col-span-2 flex gap-2">
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">{isBn ? 'সকল ব্র্যান্ড' : 'All Brands'}</option>
              {ALL_BRAND_PRESETS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Content: Table on Desktop, Cards on Mobile */}
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200 overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="p-12 text-center">
            <div className="w-12 h-12 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center mx-auto mb-3">
              <Package className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-800">
              {isBn ? 'কোনো কনসাইনমেন্ট পাওয়া যায়নি' : 'No consignment records found'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {isBn
                ? 'নতুন আমানত মাল গ্রহণ করতে উপরের "নতুন কনসাইনমেন্ট গ্রহণ" বাটনে ক্লিক করুন।'
                : 'Click "New Consignment Intake" above to add new customer/party consignment items.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-100 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="px-4 py-3.5">Voucher & Date</th>
                    <th className="px-4 py-3.5">Consignor (Party)</th>
                    <th className="px-4 py-3.5">Device & IMEI</th>
                    <th className="px-4 py-3.5">Condition</th>
                    <th className="px-4 py-3.5">Agreed Payout</th>
                    <th className="px-4 py-3.5">Target / Sold</th>
                    {canViewProfitCost && <th className="px-4 py-3.5">Profit</th>}
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {filteredItems.map((item) => {
                    const isSold = item.status === 'sold';
                    const isSettled = item.status === 'settled';
                    const isReturned = item.status === 'returned';
                    const isInStock = item.status === 'in_stock';
                    const totals = getConsignmentTotals(item);

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        {/* Voucher & Date */}
                        <td className="px-4 py-3.5">
                          <div className="font-black text-indigo-950">{item.voucherNo}</div>
                          <div className="text-[11px] text-slate-400">{formatDate(item.date)}</div>
                          <div className="text-[10px] text-slate-500 font-medium mt-0.5">
                            {item.returnDeadline ? `DL: ${item.returnDeadline}` : (isBn ? 'মেয়াদ: নেই (None)' : 'Deadline: None')}
                          </div>
                        </td>

                        {/* Consignor */}
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => {
                              const k = (item.consignorName || 'Unknown Supplier').trim().toLowerCase();
                              setStatementSupplierKey(k);
                            }}
                            className="font-bold text-slate-800 hover:text-indigo-700 text-left cursor-pointer underline decoration-dotted underline-offset-2"
                            title={isBn ? 'সাপ্লায়ার স্টেটমেন্ট ও PDF দেখুন' : 'View Supplier Statement & PDF'}
                          >
                            {item.consignorName}
                          </button>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {item.consignorPhone}
                          </div>
                          {item.consignorIdNumber && (
                            <div className="text-[10px] text-slate-400">ID: {item.consignorIdNumber}</div>
                          )}
                        </td>

                        {/* Device / Accessory & Code */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-1.5 mb-1">
                            {item.category === 'Accessories' ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                                <Headphones className="w-2.5 h-2.5" />
                                {isBn ? 'এক্সেসরিজ' : 'Accessory'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                                <Smartphone className="w-2.5 h-2.5" />
                                {isBn ? 'মোবাইল' : 'Phone'}
                              </span>
                            )}
                            {totals.totalQty > 1 ? (
                              <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                {totals.remainingQty}/{totals.totalQty} {isBn ? 'বাকি' : 'left'}
                              </span>
                            ) : null}
                          </div>
                          <div className="font-bold text-slate-900">
                            {item.brand} {item.model}
                          </div>
                          {item.category === 'Accessories' ? (
                            <div className="text-[11px] text-purple-700 font-mono tracking-tight font-semibold">
                              SKU/Code: {item.barcode || item.imei1}
                            </div>
                          ) : (
                            <div className="text-[11px] text-indigo-700 font-mono tracking-tight font-semibold">
                              IMEI: {item.imei1}
                            </div>
                          )}
                          {item.storage && item.category !== 'Accessories' && (
                            <div className="text-[10px] text-slate-400">
                              {item.storage} {item.color ? `• ${item.color}` : ''}
                            </div>
                          )}
                          {item.color && item.category === 'Accessories' && (
                            <div className="text-[10px] text-slate-400">
                              {item.color}
                            </div>
                          )}
                        </td>

                        {/* Condition */}
                        <td className="px-4 py-3.5">
                          <div className="inline-block px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-slate-100 text-slate-700">
                            {item.condition}
                          </div>
                          {item.batteryHealth && item.category !== 'Accessories' ? (
                            <div className="text-[10px] text-emerald-600 font-bold mt-0.5">
                              🔋 {item.batteryHealth}% Battery
                            </div>
                          ) : null}
                        </td>

                        {/* Agreed Payout */}
                        <td className="px-4 py-3.5 font-bold text-slate-800">
                          {formatCurrency(item.agreedPayoutPrice, settings.currency)}
                          {totals.totalQty > 1 && (
                            <div className="text-[10px] text-indigo-600 font-bold">
                              Total: {formatCurrency(item.agreedPayoutPrice * totals.totalQty, settings.currency)}
                            </div>
                          )}
                          {totals.pendingPayable > 0.001 && (
                            <div className="text-[10px] text-rose-600 font-bold">
                              Due: {formatCurrency(totals.pendingPayable, settings.currency)}
                            </div>
                          )}
                          {item.advancePaidToConsignor ? (
                            <div className="text-[10px] text-amber-600 font-medium">
                              Adv: -{formatCurrency(item.advancePaidToConsignor, settings.currency)}
                            </div>
                          ) : null}
                        </td>

                        {/* Target / Sold */}
                        <td className="px-4 py-3.5">
                          {totals.soldQty > 0 ? (
                            <div>
                              <div className="font-bold text-emerald-700">
                                Sold{totals.totalQty > 1 ? ` (${totals.soldQty})` : ''}: {formatCurrency(totals.soldRevenue, settings.currency)}
                              </div>
                              {totals.remainingQty > 0 && (
                                <div className="text-[10px] text-slate-500">
                                  Target: {formatCurrency(item.targetSellingPrice, settings.currency)} × {totals.remainingQty}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div>
                              <div className="font-semibold text-slate-600">
                                Target: {formatCurrency(item.targetSellingPrice, settings.currency)}
                              </div>
                              {totals.totalQty > 1 && (
                                <div className="text-[10px] text-emerald-600 font-semibold">
                                  Total: {formatCurrency(item.targetSellingPrice * totals.totalQty, settings.currency)}
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Shop Profit */}
                        {canViewProfitCost && (
                          <td className="px-4 py-3.5">
                            {totals.soldQty > 0 ? (
                              <span className="font-black text-indigo-700">
                                +{formatCurrency(totals.shopProfitEarned, settings.currency)}
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-400 font-medium">
                                Est: +{formatCurrency(Math.max(0, (item.targetSellingPrice - item.agreedPayoutPrice) * totals.remainingQty), settings.currency)}
                              </span>
                            )}
                          </td>
                        )}

                        {/* Status */}
                        <td className="px-4 py-3.5">
                          {isInStock && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-black bg-blue-100 text-blue-800">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse"></span>
                              {totals.soldQty > 0
                                ? `${totals.soldQty}/${totals.totalQty} SOLD`
                                : isBn ? 'মজুত আছে' : 'IN STOCK'}
                            </span>
                          )}
                          {isSold && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-black bg-amber-100 text-amber-800">
                              <Clock className="w-3 h-3 text-amber-700" />
                              {isBn ? 'বিক্রি (পাওনা বাকি)' : 'SOLD (UNPAID)'}
                            </span>
                          )}
                          {isSettled && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-black bg-emerald-100 text-emerald-800">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                              {isBn ? 'পরিশোধিত' : 'SETTLED'}
                            </span>
                          )}
                          {isReturned && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-black bg-slate-100 text-slate-700">
                              <RotateCcw className="w-3 h-3 text-slate-500" />
                              {isBn ? 'ফেরত' : 'RETURNED'}
                            </span>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right space-x-1 whitespace-nowrap">
                          {/* Mark as Sold button */}
                          {totals.remainingQty > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSellingItem(item);
                                setSoldQuantityInput(totals.remainingQty);
                                setSoldPrice(+(item.targetSellingPrice * totals.remainingQty).toFixed(3));
                              }}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                              title="Mark as Sold"
                            >
                              {isBn ? 'বিক্রি' : 'Sold'}
                            </button>
                          )}

                          {/* Settle / Payout button */}
                          {totals.pendingPayable > 0.001 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettlingItem(item);
                                setSettleAmount(totals.pendingPayable);
                                setSettleBankAccountId(item.settlementBankAccountId || defaultBankAccount?.id || '');
                              }}
                              className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                              title="Pay Consignor"
                            >
                              {isBn ? 'পরিশোধ' : 'Settle'}
                            </button>
                          )}

                          {/* Return button */}
                          {totals.remainingQty > 0 && (
                            <button
                              type="button"
                              onClick={() => setReturningItem(item)}
                              className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-[11px] font-bold cursor-pointer transition-colors"
                              title="Return to Owner"
                            >
                              {isBn ? 'ফেরত' : 'Return'}
                            </button>
                          )}

                          {/* View Voucher button */}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedVoucherItem(item);
                              setVoucherType(item.status === 'settled' ? 'settlement' : item.status === 'returned' ? 'return' : 'intake');
                            }}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="View / Print Voucher"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          {/* WhatsApp button */}
                          <button
                            type="button"
                            onClick={() => sendWhatsAppVoucher(item, item.status === 'settled' ? 'settlement' : item.status === 'returned' ? 'return' : 'intake')}
                            className="p-1.5 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Send WhatsApp Voucher"
                          >
                            <Phone className="w-4 h-4" />
                          </button>

                          {/* Edit button */}
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                            title="Edit"
                          >
                            <Edit className="w-4 h-4" />
                          </button>

                          {/* Delete button */}
                          {canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(item.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List (block lg:hidden) */}
            <div className="block lg:hidden divide-y divide-slate-100">
              {filteredItems.map((item) => {
                const isSold = item.status === 'sold';
                const isSettled = item.status === 'settled';
                const isReturned = item.status === 'returned';
                const isInStock = item.status === 'in_stock';
                const totals = getConsignmentTotals(item);

                return (
                  <div key={item.id} className="p-3.5 space-y-2.5 hover:bg-slate-50/50">
                    {/* Header Row: Voucher & Status */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-black text-indigo-950 text-xs">
                          {item.voucherNo}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          • {formatDate(item.date)} • {item.returnDeadline ? `DL: ${item.returnDeadline}` : 'DL: None'}
                        </span>
                      </div>

                      <div>
                        {isInStock && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse"></span>
                            {totals.soldQty > 0 ? `${totals.soldQty}/${totals.totalQty} SOLD` : isBn ? 'মজুত' : 'IN STOCK'}
                          </span>
                        )}
                        {isSold && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-800">
                            <Clock className="w-2.5 h-2.5 text-amber-700" />
                            {isBn ? 'বিক্রি (বকেয়া)' : 'SOLD'}
                          </span>
                        )}
                        {isSettled && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                            {isBn ? 'পরিশোধিত' : 'SETTLED'}
                          </span>
                        )}
                        {isReturned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-slate-100 text-slate-700">
                            {isBn ? 'ফেরত' : 'RETURN'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Middle: Phone / Accessory & Party */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <div className="flex items-center gap-1 mb-1">
                          {item.category === 'Accessories' ? (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-md bg-purple-50 text-purple-700 border border-purple-200">
                              <Headphones className="w-2.5 h-2.5" />
                              {isBn ? 'এক্সেসরিজ' : 'Accessory'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                              <Smartphone className="w-2.5 h-2.5" />
                              {isBn ? 'মোবাইল' : 'Phone'}
                            </span>
                          )}
                          {totals.totalQty > 1 ? (
                            <span className="text-[9px] font-black px-1.5 py-0.2 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                              {totals.remainingQty}/{totals.totalQty} {isBn ? 'পিস' : 'left'}
                            </span>
                          ) : null}
                        </div>
                        <div className="font-bold text-slate-900 leading-tight">
                          {item.brand} {item.model}
                        </div>
                        {item.category === 'Accessories' ? (
                          <div className="text-[10.5px] font-mono text-purple-700 font-semibold mt-0.5">
                            SKU: {item.barcode || item.imei1}
                          </div>
                        ) : (
                          <div className="text-[10.5px] font-mono text-indigo-700 font-semibold mt-0.5">
                            IMEI: {item.imei1}
                          </div>
                        )}
                        <div className="text-[10.5px] text-slate-500">
                          {item.condition} {item.batteryHealth && item.category !== 'Accessories' ? `• 🔋${item.batteryHealth}%` : ''}
                        </div>
                      </div>

                      <div className="text-right">
                        <button
                          type="button"
                          onClick={() => setStatementSupplierKey((item.consignorName || 'Unknown Supplier').trim().toLowerCase())}
                          className="font-bold text-indigo-700 hover:underline truncate max-w-full cursor-pointer text-right"
                          title={isBn ? 'সাপ্লায়ার স্টেটমেন্ট ও PDF দেখুন' : 'View Supplier Statement & PDF'}
                        >
                          {item.consignorName}
                        </button>
                        <div className="text-[11px] text-slate-500">
                          {item.consignorPhone}
                        </div>
                        <div className="mt-1">
                          <span className="text-[11px] font-black text-slate-900">
                            Payout: {formatCurrency(item.agreedPayoutPrice, settings.currency)}
                          </span>
                          {totals.totalQty > 1 && (
                            <div className="text-[10px] text-indigo-600 font-bold">
                              Total: {formatCurrency(item.agreedPayoutPrice * totals.totalQty, settings.currency)}
                            </div>
                          )}
                          {totals.pendingPayable > 0.001 && (
                            <div className="text-[10px] text-rose-600 font-bold">
                              Due: {formatCurrency(totals.pendingPayable, settings.currency)}
                            </div>
                          )}
                          {canViewProfitCost && totals.soldQty > 0 ? (
                            <div className="text-[10.5px] text-emerald-700 font-bold">
                              Profit: +{formatCurrency(totals.shopProfitEarned, settings.currency)}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons Row */}
                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1">
                        {totals.remainingQty > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSellingItem(item);
                              setSoldQuantityInput(totals.remainingQty);
                              setSoldPrice(+(item.targetSellingPrice * totals.remainingQty).toFixed(3));
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
                          >
                            {isBn ? 'বিক্রি' : 'Sell'}
                          </button>
                        )}
                        {totals.pendingPayable > 0.001 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSettlingItem(item);
                              setSettleBankAccountId(item.settlementBankAccountId || defaultBankAccount?.id || '');
                              setSettleAmount(totals.pendingPayable);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold text-[11px] cursor-pointer"
                          >
                            {isBn ? 'পরিশোধ' : 'Settle'}
                          </button>
                        )}
                        {totals.remainingQty > 0 && (
                          <button
                            type="button"
                            onClick={() => setReturningItem(item)}
                            className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                          >
                            {isBn ? 'ফেরত' : 'Return'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedVoucherItem(item);
                            setVoucherType(item.status === 'settled' ? 'settlement' : item.status === 'returned' ? 'return' : 'intake');
                          }}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:text-blue-600 cursor-pointer"
                          title="Print / View"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => sendWhatsAppVoucher(item, item.status === 'settled' ? 'settlement' : item.status === 'returned' ? 'return' : 'intake')}
                          className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 cursor-pointer"
                          title="WhatsApp"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:text-amber-600 cursor-pointer"
                          title="Edit"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        {canDeleteRecords && (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(item.id)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600 cursor-pointer"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
        </>
      )}

      {/* =========================================================================
          MODAL 1: NEW / EDIT CONSIGNMENT INTAKE MODAL
          ========================================================================= */}
      {isEntryModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 my-8 space-y-4 max-h-[92vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-black text-slate-900">
                    {editingItem
                      ? isBn
                        ? 'কনসাইনমেন্ট এন্ট্রি সম্পাদনা'
                        : 'Edit Consignment Entry'
                      : isBn
                      ? 'নতুন কনসাইনমেন্ট গ্রহণ চুক্তিপত্র'
                      : 'New Consignment Intake Agreement'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isBn
                      ? 'পার্টির তথ্য, মোবাইল IMEI, পাওনা মূল্য ও কমিশন শর্ত পূরণ করুন'
                      : 'Enter consignor details, device specs, agreed payout, and commission'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEntryModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSaveEntry} className="space-y-4">
              {/* Section 1: Consignor (Party) Information */}
              <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-xs font-black uppercase text-indigo-900 tracking-wider flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-indigo-600" />
                    {isBn ? '১. পার্টি / মালিকের বিবরণ' : '1. Consignor Details'}
                  </h3>
                  {parties.length > 0 && (
                    <select
                      value={consignorPartyId}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        setConsignorPartyId(selectedId);
                        const p = parties.find((party) => party.id === selectedId);
                        if (p) {
                          setConsignorName(p.name);
                          setConsignorPhone(p.phone || '');
                          setConsignorAddress(p.address || '');
                          if (p.crNumber) setConsignorIdNumber(p.crNumber);
                        }
                      }}
                      className="text-[11px] px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-indigo-900 font-semibold cursor-pointer"
                    >
                      <option value="">
                        {isBn ? '-- সংরক্ষিত সাপ্লায়ার বাছাই --' : '-- Select Saved Supplier --'}
                      </option>
                      {parties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.phone ? `(${p.phone})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'পার্টির নাম *' : 'Party / Owner Name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={consignorName}
                      onChange={(e) => setConsignorName(e.target.value)}
                      placeholder="e.g. Mohammad Ali"
                      className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'মোবাইল / WhatsApp নং *' : 'Phone / WhatsApp *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={consignorPhone}
                      onChange={(e) => setConsignorPhone(e.target.value)}
                      placeholder="+973 3xxxxxxx"
                      className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'সিপিআর / জাতীয় পরিচয়পত্র' : 'CPR / National ID / QID'}
                    </label>
                    <input
                      type="text"
                      value={consignorIdNumber}
                      onChange={(e) => setConsignorIdNumber(e.target.value)}
                      placeholder="e.g. 980123456"
                      className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'ঠিকানা / এলাকা' : 'Address / Area'}
                    </label>
                    <input
                      type="text"
                      value={consignorAddress}
                      onChange={(e) => setConsignorAddress(e.target.value)}
                      placeholder="e.g. Sitra, Manama"
                      className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Device / Accessory Specifications */}
              <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/60 pb-2.5">
                  <h3 className="text-xs font-black uppercase text-indigo-900 tracking-wider flex items-center gap-1.5">
                    {category === 'Accessories' ? (
                      <Headphones className="w-3.5 h-3.5 text-purple-600" />
                    ) : (
                      <Smartphone className="w-3.5 h-3.5 text-indigo-600" />
                    )}
                    <span>
                      {isBn
                        ? category === 'Accessories'
                          ? '২. এক্সেসরিজ ও পণ্যের বিবরণ'
                          : '২. ডিভাইসের বিবরণ ও IMEI ট্র্যাকিং'
                        : category === 'Accessories'
                        ? '2. Accessory Specs & Stock'
                        : '2. Device Specs & IMEI'}
                    </span>
                  </h3>

                  {/* Category Switcher Tabs */}
                  <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => {
                        setCategory('Smartphones');
                        if (!PHONE_BRAND_PRESETS.includes(brand)) setBrand('Apple');
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        category === 'Smartphones' || category === 'Feature Phones'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Smartphone className="w-3 h-3" />
                      <span>{isBn ? 'মোবাইল / ফোন' : 'Smartphones'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCategory('Accessories');
                        if (!ACCESSORY_BRAND_PRESETS.includes(brand)) setBrand('Anker');
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        category === 'Accessories'
                          ? 'bg-purple-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Headphones className="w-3 h-3" />
                      <span>{isBn ? 'এক্সেসরিজ / গ্যাজেট' : 'Accessories'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCategory('Laptops & Watch');
                        if (!PHONE_BRAND_PRESETS.includes(brand)) setBrand('Apple');
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        category === 'Laptops & Watch' || category === 'Tablets' || category === 'Other'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Watch className="w-3 h-3" />
                      <span>{isBn ? 'অন্যান্য / ওয়াচ' : 'Watch & Other'}</span>
                    </button>
                  </div>
                </div>

                {/* ACCESSORIES MODE FIELDS */}
                {category === 'Accessories' ? (
                  <div className="space-y-3">
                    {/* Quick Accessory Presets */}
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-slate-700">
                        {isBn ? 'জনপ্রিয় এক্সেসরিজ টাইপ (ক্লিক করে দ্রুত বসান):' : 'Popular Accessory Types (Click to quick fill):'}
                      </label>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-1.5 bg-white rounded-lg border border-slate-200">
                        {ACCESSORY_TYPE_PRESETS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setModel(preset)}
                            className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium border cursor-pointer transition-all ${
                              model === preset
                                ? 'bg-purple-100 text-purple-900 border-purple-400 font-bold'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-purple-300'
                            }`}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      {/* Brand */}
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'ব্র্যান্ড' : 'Brand'}
                        </label>
                        <select
                          value={brand}
                          onChange={(e) => setBrand(e.target.value)}
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500 font-medium cursor-pointer"
                        >
                          {ACCESSORY_BRAND_PRESETS.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Model / Name */}
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'এক্সেসরিজের নাম / মডেল *' : 'Accessory Name / Model *'}
                        </label>
                        <input
                          type="text"
                          required
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                          placeholder="e.g. 20W PowerPort Charger / AirPods Pro"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500 font-medium"
                        />
                      </div>

                      {/* Quantity */}
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'পরিমাণ (পিস) *' : 'Quantity (Pcs) *'}
                        </label>
                        <input
                          type="number"
                          min="1"
                          required
                          value={quantity}
                          onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500 font-black text-purple-900"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Barcode / SKU / Serial with auto generator */}
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[11px] font-bold text-slate-700">
                            {isBn ? 'বারকোড / SKU / সিরিয়াল (ঐচ্ছিক)' : 'Barcode / SKU / Serial (Optional)'}
                          </label>
                          <button
                            type="button"
                            disabled={Boolean(imei1.trim() || barcode.trim())}
                            onClick={() => {
                              if (imei1.trim() || barcode.trim()) return;
                              const autoSku = generateUniqueBarcodeCode(
                                inventory,
                                getShopFirstNameCodePrefix(settings?.shopName, 'ACC'),
                                settings?.shopName
                              );
                              setImei1(autoSku);
                              setBarcode(autoSku);
                            }}
                            className={`text-[10px] font-bold flex items-center gap-1 ${
                              imei1.trim() || barcode.trim()
                                ? 'text-slate-400 cursor-not-allowed'
                                : 'text-purple-600 hover:text-purple-800 cursor-pointer'
                            }`}
                            title={
                              imei1.trim() || barcode.trim()
                                ? isBn
                                  ? 'বারকোড একবার সেট হয়ে গেছে (ম্যানুয়ালি বক্সে পরিবর্তন করতে পারবেন)'
                                  : 'Barcode already set (edit manually in box if needed)'
                                : isBn
                                ? 'অটো কোড তৈরি করুন'
                                : 'Generate Auto SKU'
                            }
                          >
                            {imei1.trim() || barcode.trim() ? (
                              <>
                                <Lock className="w-2.5 h-2.5" />
                                <span>{isBn ? 'সেট আছে' : 'Set'}</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>{isBn ? '🎲 কোড জেনারেট' : '🎲 Auto SKU'}</span>
                              </>
                            )}
                          </button>
                        </div>
                        <input
                          type="text"
                          value={imei1}
                          onChange={(e) => {
                            setImei1(e.target.value);
                            setBarcode(e.target.value);
                          }}
                          placeholder={isBn ? 'স্ক্যান বা টাইপ করুন (খালি রাখলে স্বয়ংক্রিয় কোড তৈরি হবে)' : 'Scan barcode or leave blank for auto SKU'}
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500 font-mono"
                        />
                      </div>

                      {/* Color or Spec */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'কালার / স্পেসিফিকেশন' : 'Color / Specs'}
                        </label>
                        <input
                          type="text"
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          placeholder="e.g. White, 20W Type-C / 10000mAh"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Condition */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'শারীরিক কন্ডিশন' : 'Condition'}
                        </label>
                        <select
                          value={condition}
                          onChange={(e) => setCondition(e.target.value as any)}
                          className="w-full text-xs px-2 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500 cursor-pointer"
                        >
                          <option value="Brand New">{isBn ? 'Brand New / Sealed (ইনট্যাক্ট)' : 'Brand New / Sealed'}</option>
                          <option value="Like New (99%)">{isBn ? 'Like New / Box Open (বক্স ওপেন)' : 'Like New / Box Open'}</option>
                          <option value="Used - Good">{isBn ? 'Used - Good (ব্যবহৃত - ভালো)' : 'Used - Good'}</option>
                          <option value="Fair">{isBn ? 'Fair (সাধারণ)' : 'Fair'}</option>
                        </select>
                      </div>

                      {/* Packaging / Included */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'প্যাকেজিং ও অতিরিক্ত সামগ্রী' : 'Packaging & Included'}
                        </label>
                        <input
                          type="text"
                          value={accessoriesIncluded}
                          onChange={(e) => setAccessoriesIncluded(e.target.value)}
                          placeholder="e.g. Original Box, Charging Cable"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-purple-500"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  /* PHONES / SMARTPHONES / WATCH MODE FIELDS */
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'ব্র্যান্ড' : 'Brand'}
                        </label>
                        <select
                          value={brand}
                          onChange={(e) => setBrand(e.target.value)}
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium cursor-pointer"
                        >
                          {PHONE_BRAND_PRESETS.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'মডেল নাম *' : 'Model Name *'}
                        </label>
                        <input
                          type="text"
                          required
                          value={model}
                          onChange={(e) => setModel(e.target.value)}
                          placeholder="e.g. iPhone 15 Pro Max 256GB"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'প্রাথমিক IMEI / সিরিয়াল নং *' : 'Primary IMEI 1 / Serial *'}
                        </label>
                        <input
                          type="text"
                          required
                          value={imei1}
                          onChange={(e) => setImei1(e.target.value)}
                          placeholder="15-digit IMEI"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-mono font-semibold"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'সেকেন্ডারি IMEI 2 (ঐচ্ছিক)' : 'Secondary IMEI 2 (Optional)'}
                        </label>
                        <input
                          type="text"
                          value={imei2}
                          onChange={(e) => setImei2(e.target.value)}
                          placeholder="Optional IMEI 2"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'স্টোরেজ' : 'Storage'}
                        </label>
                        <select
                          value={storage}
                          onChange={(e) => setStorage(e.target.value)}
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                        >
                          {STORAGE_PRESETS.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'কালার / রঙ' : 'Color'}
                        </label>
                        <input
                          type="text"
                          value={color}
                          onChange={(e) => setColor(e.target.value)}
                          placeholder="e.g. Natural Titanium"
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'ব্যাটারি হেলথ %' : 'Battery Health %'}
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={batteryHealth}
                          onChange={(e) => setBatteryHealth(e.target.value === '' ? '' : Number(e.target.value))}
                          placeholder="e.g. 91"
                          className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'শারীরিক কন্ডিশন' : 'Condition'}
                        </label>
                        <select
                          value={condition}
                          onChange={(e) => setCondition(e.target.value as any)}
                          className="w-full text-xs px-2 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                        >
                          <option value="Brand New">Brand New</option>
                          <option value="Like New (99%)">Like New (99%)</option>
                          <option value="Used - Good">Used - Good</option>
                          <option value="Fair">Fair</option>
                          <option value="Faulty / Parts">Faulty / Parts</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'বক্স ও আনুষঙ্গিক এক্সেসরিজ' : 'Included Accessories'}
                        </label>
                        <input
                          type="text"
                          value={accessoriesIncluded}
                          onChange={(e) => setAccessoriesIncluded(e.target.value)}
                          placeholder="e.g. Box, 20W Charger, Cable"
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-medium"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          {isBn ? 'আইক্লাউড / গুগল অ্যাকাউন্ট স্ট্যাটাস' : 'iCloud / Account Status'}
                        </label>
                        <select
                          value={securityLockStatus}
                          onChange={(e) => setSecurityLockStatus(e.target.value as any)}
                          className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer font-bold text-emerald-800"
                        >
                          <option value="Checked & Clean">✅ Checked & Clean (iCloud/Google Signed Out)</option>
                          <option value="iCloud/Google Removed">✅ Reset & Formatted</option>
                          <option value="N/A">N/A (Non-Smartphone)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Section 3: Financial & Commission Terms */}
              <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80 space-y-3">
                <h3 className="text-xs font-black uppercase text-indigo-900 tracking-wider flex items-center gap-1.5">
                  <DollarSign className="w-3.5 h-3.5 text-indigo-600" />
                  {isBn ? '৩. আর্থিক চুক্তি ও কমিশন' : '3. Financial Terms'}
                </h3>

                {/* Multi-piece Accessories calculation banner */}
                {category === 'Accessories' && quantity > 1 && (
                  <div className="bg-purple-50 p-2.5 rounded-lg border border-purple-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 text-purple-900 font-bold">
                      <Package className="w-3.5 h-3.5 text-purple-600" />
                      <span>{isBn ? `মোট সংখ্যা: ${quantity} পিস` : `Total Quantity: ${quantity} pcs`}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11.5px]">
                      <span className="text-slate-600">
                        {isBn ? 'মোট পাওনা:' : 'Total Payout:'}{' '}
                        <strong className="text-blue-900 font-bold">
                          {formatCurrency((Number(agreedPayoutPrice) || 0) * quantity, settings.currency)}
                        </strong>
                      </span>
                      <span className="text-slate-600">
                        {isBn ? 'মোট বিক্রয় প্রস্তাব:' : 'Total Retail:'}{' '}
                        <strong className="text-emerald-900 font-bold">
                          {formatCurrency((Number(targetSellingPrice) || 0) * quantity, settings.currency)}
                        </strong>
                      </span>
                      <span className="text-emerald-700 font-black">
                        {isBn ? 'মোট লাভ:' : 'Total Profit:'} +
                        {formatCurrency(
                          Math.max(0, ((Number(targetSellingPrice) || 0) - (Number(agreedPayoutPrice) || 0)) * quantity),
                          settings.currency
                        )}
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn
                        ? category === 'Accessories' && quantity > 1
                          ? 'প্রতি পিস পার্টির পাওনা রেট *'
                          : 'পার্টির পাওনা রেট *'
                        : category === 'Accessories' && quantity > 1
                        ? 'Agreed Payout per unit *'
                        : 'Agreed Consignor Payout *'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.001"
                        required
                        value={agreedPayoutPrice}
                        onChange={(e) => setAgreedPayoutPrice(e.target.value === '' ? '' : Number(e.target.value))}
                        placeholder="0.000"
                        className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-black text-blue-900"
                      />
                      <span className="absolute right-3 top-2 text-[10px] font-bold text-slate-400">
                        {settings.currency}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {isBn ? 'বিক্রি হলে পার্টি এই টাকা পাবে' : 'Amount owner receives upon sale'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn
                        ? category === 'Accessories' && quantity > 1
                          ? 'প্রতি পিস বিক্রয় প্রস্তাবিত মূল্য *'
                          : 'দোকানে বিক্রয় প্রস্তাবিত মূল্য *'
                        : category === 'Accessories' && quantity > 1
                        ? 'Target Retail Price per unit *'
                        : 'Target Retail Selling Price *'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.001"
                        required
                        value={targetSellingPrice}
                        onChange={(e) => setTargetSellingPrice(e.target.value === '' ? '' : Number(e.target.value))}
                        placeholder="0.000"
                        className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-black text-emerald-900"
                      />
                      <span className="absolute right-3 top-2 text-[10px] font-bold text-slate-400">
                        {settings.currency}
                      </span>
                    </div>
                    <span className="text-[10px] text-emerald-600 font-bold">
                      {isBn ? 'আনুমানিক লাভ (প্রতি পিস): +' : 'Est. Profit (per unit): +'}
                      {formatCurrency(
                        Math.max(0, (Number(targetSellingPrice) || 0) - (Number(agreedPayoutPrice) || 0)),
                        settings.currency
                      )}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'অগ্রিম প্রদান' : 'Advance Paid to Party'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.001"
                        value={advancePaidToConsignor}
                        onChange={(e) => setAdvancePaidToConsignor(e.target.value === '' ? '' : Number(e.target.value))}
                        placeholder="0.000"
                        className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 font-bold text-amber-900"
                      />
                      <span className="absolute right-3 top-2 text-[10px] font-bold text-slate-400">
                        {settings.currency}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400">
                      {isBn ? 'বিক্রির পর সমন্বয় করা হবে' : 'Deducted from final payout'}
                    </span>
                  </div>
                </div>

                {Number(advancePaidToConsignor) > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-amber-50/70 p-2.5 rounded-xl border border-amber-200/80">
                    <div>
                      <label className="block text-[11px] font-bold text-amber-950 mb-1">
                        {isBn ? 'অগ্রিম পেমেন্ট মাধ্যম' : 'Advance Payment Method'}
                      </label>
                      <select
                        value={advancePaymentMethod}
                        onChange={(e) => {
                          const m = e.target.value as PaymentMethod;
                          setAdvancePaymentMethod(m);
                          if (isBankPaymentMethod(m) && !advanceBankAccountId && defaultBankAccount) {
                            setAdvanceBankAccountId(defaultBankAccount.id);
                          }
                        }}
                        className="w-full text-xs px-2.5 py-2 bg-white border border-amber-200 rounded-lg cursor-pointer"
                      >
                        <option value="Cash">Cash (Shop Drawer)</option>
                        <option value="BenefitPay">BenefitPay (Bank)</option>
                        <option value="Card">Card</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Online">Online</option>
                      </select>
                    </div>
                    {isBankPaymentMethod(advancePaymentMethod) && activeBankAccounts.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-bold text-amber-950 mb-1">
                          {isBn ? 'ব্যাংক অ্যাকাউন্ট' : 'Paid From Bank Account'}
                        </label>
                        <select
                          value={advanceBankAccountId || defaultBankAccount?.id || ''}
                          onChange={(e) => setAdvanceBankAccountId(e.target.value)}
                          className="w-full text-xs px-2.5 py-2 bg-white border border-blue-200 rounded-lg font-semibold text-blue-950 cursor-pointer"
                        >
                          {activeBankAccounts.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.bankName}{b.accountNumber ? ` (${b.accountNumber})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'চুক্তির মেয়াদ / ফেরত সময়সীমা' : 'Agreement Return Deadline'}
                    </label>
                    <select
                      value={returnDeadlineDays}
                      onChange={(e) => setReturnDeadlineDays(Number(e.target.value))}
                      className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                    >
                      {editingItem && editingItem.returnDeadline && (
                        <option value={-1}>
                          {isBn ? `বর্তমান মেয়াদ (${editingItem.returnDeadline})` : `Keep Current (${editingItem.returnDeadline})`}
                        </option>
                      )}
                      <option value={0}>
                        {isBn ? 'None — কোনো সময়সীমা নেই (No Deadline)' : 'None (No Deadline)'}
                      </option>
                      <option value={15}>{isBn ? '১৫ দিন (15 Days)' : '15 Days'}</option>
                      <option value={30}>{isBn ? '৩০ দিন (30 Days - Standard)' : '30 Days'}</option>
                      <option value={60}>{isBn ? '৬০ দিন (60 Days)' : '60 Days'}</option>
                      <option value={90}>{isBn ? '৯০ দিন (90 Days)' : '90 Days'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      {isBn ? 'অতিরিক্ত মন্তব্য / নোট' : 'Special Notes / Terms'}
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={isBn ? 'যেমন: স্ক্রিনে হালকা দাগ আছে' : 'e.g. Minor hairline scratch on bezel'}
                      className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Optional Warranty Box (Printed on Customer Invoice ONLY If Entered) */}
                <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold text-emerald-950 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        {isBn
                          ? 'ওয়ারেন্টি (ঐচ্ছিক — দিলে ইনভয়েসে প্রিন্ট হবে, খালি রাখলে আসবে না)'
                          : 'Warranty (Optional — shown on invoice only if entered)'}
                      </span>
                    </label>
                    {warrantyNote.trim() && (
                      <button
                        type="button"
                        onClick={() => setWarrantyNote('')}
                        className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                      >
                        {isBn ? 'মুছুন / খালি রাখুন' : 'Clear'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={warrantyNote}
                    onChange={(e) => setWarrantyNote(e.target.value)}
                    placeholder={
                      isBn
                        ? 'ওয়ারেন্টি না থাকলে খালি রাখুন, অথবা লিখুন যেমন: 6 Months Shop Warranty'
                        : 'Leave blank for no warranty, or enter e.g. 6 Months Shop Warranty'
                    }
                    className="w-full text-xs px-3 py-2 bg-white border border-emerald-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500 font-medium text-slate-900"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold text-emerald-800">
                      {isBn ? 'দ্রুত বাছাই:' : 'Presets:'}
                    </span>
                    {[
                      '1 Year Official Warranty',
                      '6 Months Shop Warranty',
                      '3 Months Checking Warranty',
                      '7 Days Checking Warranty',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWarrantyNote(preset)}
                        className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                          warrantyNote === preset
                            ? 'bg-emerald-600 text-white border-emerald-600 font-bold'
                            : 'bg-white text-emerald-900 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setWarrantyNote('')}
                      className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                        !warrantyNote.trim()
                          ? 'bg-slate-700 text-white border-slate-700 font-bold'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {isBn ? 'কোনো ওয়ারেন্টি নেই' : 'No Warranty (Blank)'}
                    </button>
                  </div>
                </div>

                {/* Auto-Add to Inventory Checkbox */}
                {!editingItem && (
                  <div className="pt-2">
                    <label className="flex items-center gap-2 cursor-pointer bg-indigo-50/70 p-2.5 rounded-lg border border-indigo-200/60">
                      <input
                        type="checkbox"
                        checked={autoAddInventory}
                        onChange={(e) => setAutoAddInventory(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500 h-4 w-4 cursor-pointer"
                      />
                      <div className="text-xs">
                        <span className="font-bold text-indigo-950">
                          {isBn
                            ? 'দোকানের প্রধান স্টক ইনভেন্টরিতেও স্বয়ংক্রিয়ভাবে যুক্ত করুন'
                            : 'Automatically add this item to Shop Inventory stock for POS billing'}
                        </span>
                        <p className="text-[10px] text-indigo-700">
                          {isBn
                            ? 'স্টকে যুক্ত হলে পিওএস সেল স্ক্রিন থেকে সহজে বিক্রি ও ইনভয়েস কাটা যাবে।'
                            : 'Allows immediate selection and selling through the POS sales counter.'}
                        </p>
                      </div>
                    </label>
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEntryModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-bold shadow-md shadow-indigo-600/30 cursor-pointer"
                >
                  {editingItem
                    ? isBn
                      ? 'আপডেট সংরক্ষণ করুন'
                      : 'Save Changes'
                    : isBn
                    ? 'কনসাইনমেন্ট নিশ্চিত করুন'
                    : 'Confirm Intake Agreement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 2: MARK AS SOLD MODAL
          ========================================================================= */}
      {sellingItem && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {isBn
                      ? sellingItem.category === 'Accessories'
                        ? 'কনসাইনমেন্ট এক্সেসরিজ বিক্রি সম্পন্ন'
                        : 'কনসাইনমেন্ট ফোন বিক্রি সম্পন্ন'
                      : 'Mark Consignment Item as Sold'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {sellingItem.brand} {sellingItem.model}{' '}
                    {sellingItem.category === 'Accessories'
                      ? sellingItem.quantity && sellingItem.quantity > 1
                        ? `(${isBn ? `${sellingItem.quantity} পিস` : `Qty: ${sellingItem.quantity} pcs`})`
                        : `(SKU: ${sellingItem.barcode || sellingItem.imei1})`
                      : `(IMEI: ${sellingItem.imei1})`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSellingItem(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const totals = getConsignmentTotals(sellingItem);
              const maxSellable = Math.max(1, totals.remainingQty);
              const selectedQty = Math.min(maxSellable, Math.max(1, Math.floor(Number(soldQuantityInput) || maxSellable)));
              const batchAgreed = +(sellingItem.agreedPayoutPrice * selectedQty).toFixed(3);
              const totalCommittedPayout = +(sellingItem.agreedPayoutPrice * (totals.soldQty + selectedQty)).toFixed(3);
              const netPayableAfterSale = Math.max(0, +(totalCommittedPayout - totals.advancePaid).toFixed(3));
              const saleProfitPreview = Math.max(0, +((Number(soldPrice) || 0) - batchAgreed).toFixed(3));

              return (
                <div className="space-y-3">
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                    {totals.totalQty > 1 && (
                      <div className="flex justify-between text-slate-600">
                        <span>{isBn ? 'বিক্রয়ের জন্য বাকি:' : 'Available Stock:'}</span>
                        <span className="font-bold text-purple-900">{maxSellable} / {totals.totalQty} {isBn ? 'পিস' : 'pcs'}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        {isBn
                          ? maxSellable > 1
                            ? 'পার্টির পাওনা (এই বিক্রয়ে):'
                            : 'পার্টির পাওনা রেট:'
                          : maxSellable > 1
                          ? 'Supplier Cost (This Sale):'
                          : 'Consignor Agreed Payout:'}
                      </span>
                      <span className="font-bold text-slate-800">
                        {formatCurrency(batchAgreed, settings.currency)}
                        {selectedQty > 1 ? (
                          <span className="text-[10.5px] text-slate-400 font-normal">
                            {' '}({selectedQty} × {formatCurrency(sellingItem.agreedPayoutPrice, settings.currency)})
                          </span>
                        ) : null}
                      </span>
                    </div>
                    {totals.advancePaid > 0 ? (
                      <div className="flex justify-between text-amber-700">
                        <span>{isBn ? 'প্রদত্ত অগ্রিম (বাদ যাবে):' : 'Advance Paid (Deducted):'}</span>
                        <span className="font-bold">
                          -{formatCurrency(totals.advancePaid, settings.currency)}
                        </span>
                      </div>
                    ) : null}
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-bold text-indigo-900">
                      <span>{isBn ? 'পার্টিকে মোট নিট পাওনা:' : 'Total Net Payable to Supplier:'}</span>
                      <span>
                        {formatCurrency(netPayableAfterSale, settings.currency)}
                      </span>
                    </div>
                  </div>

                  {maxSellable > 1 && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        {isBn ? 'কত পিস বিক্রি হচ্ছে? *' : 'Quantity Being Sold *'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={maxSellable}
                        value={selectedQty}
                        onChange={(e) => {
                          const q = Math.min(maxSellable, Math.max(1, parseInt(e.target.value, 10) || 1));
                          setSoldQuantityInput(q);
                          setSoldPrice(+(sellingItem.targetSellingPrice * q).toFixed(3));
                        }}
                        className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {isBn ? 'প্রকৃত বিক্রয় মূল্য *' : 'Actual Selling Price *'}
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.001"
                        required
                        value={soldPrice}
                        onChange={(e) => setSoldPrice(e.target.value === '' ? '' : Number(e.target.value))}
                        className="w-full text-sm font-black px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500 text-emerald-950"
                      />
                      <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">
                        {settings.currency}
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-600 font-bold mt-1">
                      {isBn ? 'দোকানের নিট লাভ অর্জিত হবে: +' : 'Shop Profit Earned: +'}
                      {formatCurrency(saleProfitPreview, settings.currency)}
                    </div>
                  </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? 'ক্রেতার নাম (ঐচ্ছিক)' : 'Buyer Name'}
                  </label>
                  <input
                    type="text"
                    value={soldCustomerName}
                    onChange={(e) => setSoldCustomerName(e.target.value)}
                    placeholder="Customer Name"
                    className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? 'ক্রেতার ফোন' : 'Buyer Phone'}
                  </label>
                  <input
                    type="text"
                    value={soldCustomerPhone}
                    onChange={(e) => setSoldCustomerPhone(e.target.value)}
                    placeholder="+973 3xxxxxxx"
                    className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                </label>
                <select
                  value={soldPaymentMethod}
                  onChange={(e) => setSoldPaymentMethod(e.target.value as any)}
                  className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  <option value="Cash">Cash</option>
                  <option value="BenefitPay">BenefitPay</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Online">Online</option>
                </select>
              </div>
            </div>
          );
        })()}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSellingItem(null)}
                className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmSold}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg shadow-md cursor-pointer"
              >
                {isBn ? 'বিক্রি নিশ্চিত করুন' : 'Confirm Sale'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 3: SETTLEMENT / PAYOUT MODAL
          ========================================================================= */}
      {settlingItem && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {isBn ? 'পার্টিকে টাকা পরিশোধ ও হিসাব ক্লোজ' : 'Consignor Settlement Payout'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {settlingItem.consignorName} ({settlingItem.consignorPhone})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettlingItem(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
            {(() => {
              const totals = getConsignmentTotals(settlingItem);
              return (
                <div className="bg-indigo-50/50 p-3 rounded-xl border border-indigo-100 text-xs space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="text-indigo-900 font-bold">
                      {settlingItem.brand} {settlingItem.model}{' '}
                      {totals.soldQty > 1 ? `(${totals.soldQty} sold)` : ''}
                    </span>
                    {settlingItem.category === 'Accessories' ? (
                      <span className="text-purple-700 font-mono text-[11px]">
                        SKU: {settlingItem.barcode || settlingItem.imei1}
                      </span>
                    ) : (
                      <span className="text-indigo-700 font-mono text-[11px]">
                        IMEI: {settlingItem.imei1}
                      </span>
                    )}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{isBn ? 'বিক্রয় মূল্য:' : 'Sold Revenue:'}</span>
                    <span className="font-semibold text-slate-800">
                      {formatCurrency(totals.soldRevenue, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{isBn ? 'দোকানের কমিশন/লাভ:' : 'Shop Commission:'}</span>
                    <span className="font-bold text-emerald-700">
                      +{formatCurrency(totals.shopProfitEarned, settings.currency)}
                    </span>
                  </div>
                  {totals.settledPaid > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>{isBn ? 'পূর্বে পরিশোধিত:' : 'Already Paid:'}</span>
                      <span className="font-bold">
                        -{formatCurrency(totals.settledPaid, settings.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-indigo-200/80 pt-1 font-black text-indigo-950 text-sm">
                    <span>{isBn ? 'পার্টির বকেয়া পাওনা:' : 'Remaining Payable:'}</span>
                    <span>
                      {formatCurrency(totals.pendingPayable, settings.currency)}
                    </span>
                  </div>
                </div>
              );
            })()}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'পরিশোধিত অর্থের পরিমাণ *' : 'Settlement Paid Amount *'}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full text-sm font-black px-3 py-2 bg-white border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-indigo-500 text-indigo-950"
                  />
                  <span className="absolute right-3 top-2.5 text-xs font-bold text-slate-400">
                    {settings.currency}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? 'পেমেন্ট মেথড' : 'Payment Method'}
                  </label>
                  <select
                    value={settlePaymentMethod}
                    onChange={(e) => setSettlePaymentMethod(e.target.value as any)}
                    className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg cursor-pointer"
                  >
                    <option value="Cash">{isBn ? 'কাউন্টার ক্যাশ' : 'Cash'}</option>
                    <option value="BenefitPay">BenefitPay</option>
                    <option value="Card">Card</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Online">Online</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? 'রেফারেন্স / ট্রানজেকশন নং' : 'Txn / Ref No'}
                  </label>
                  <input
                    type="text"
                    value={settleReceiptNo}
                    onChange={(e) => setSettleReceiptNo(e.target.value)}
                    placeholder="e.g. BENEFIT-9921"
                    className="w-full text-xs px-2.5 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {isBankPaymentMethod(settlePaymentMethod) && activeBankAccounts.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {isBn ? 'কোন ব্যাংক অ্যাকাউন্ট থেকে পরিশোধ করা হলো?' : 'Paid From Bank Account'}
                  </label>
                  <select
                    value={settleBankAccountId || defaultBankAccount?.id || ''}
                    onChange={(e) => setSettleBankAccountId(e.target.value)}
                    className="w-full text-xs px-2.5 py-2 bg-blue-50/70 border border-blue-200 rounded-lg font-semibold text-blue-950 cursor-pointer"
                  >
                    {activeBankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName}{b.accountNumber ? ` (${b.accountNumber})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {isBn ? 'মন্তব্য' : 'Settlement Notes'}
                </label>
                <input
                  type="text"
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder={isBn ? 'হিসাব সম্পন্ন হয়েছে' : 'Full settlement completed'}
                  className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSettlingItem(null)}
                className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmSettlement}
                className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-500 rounded-lg shadow-md cursor-pointer"
              >
                {isBn ? 'পরিশোধ নিশ্চিত করুন' : 'Confirm Settlement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 4: RETURN UNSOLD ITEM MODAL
          ========================================================================= */}
      {returningItem && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-slate-100 text-slate-700">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    {isBn ? 'মাল ফেরত প্রদান' : 'Return Consignment to Consignor'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {returningItem.brand} {returningItem.model}{' '}
                    {returningItem.category === 'Accessories'
                      ? returningItem.quantity && returningItem.quantity > 1
                        ? `(${isBn ? `${returningItem.quantity} পিস` : `Qty: ${returningItem.quantity} pcs`} • SKU: ${returningItem.barcode || returningItem.imei1})`
                        : `(SKU: ${returningItem.barcode || returningItem.imei1})`
                      : `(IMEI: ${returningItem.imei1})`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReturningItem(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'ফেরত প্রদানের কারণ *' : 'Return Reason *'}
                </label>
                <select
                  value={returnReason}
                  onChange={(e) => setReturnReason(e.target.value)}
                  className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  <option value="Consignor requested return">
                    {isBn ? 'পার্টি অবিক্রীত মাল/এক্সেসরিজ ফেরত নিয়েছে' : 'Owner requested return'}
                  </option>
                  <option value="Agreement deadline expired">
                    {isBn ? 'চুক্তির সময়সীমা শেষ হয়েছে' : 'Deadline expired'}
                  </option>
                  <option value="Price renegotiation cancelled">
                    {isBn ? 'মূল্য সমঝোতা না হওয়ায় ফেরত' : 'Price disagreement'}
                  </option>
                  <option value="Device defective or parts issue">
                    {isBn ? 'পণ্যে ত্রুটি বা সমস্যা থাকায় ফেরত' : 'Defective product/accessory'}
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  {isBn ? 'অতিরিক্ত মন্তব্য' : 'Return Notes'}
                </label>
                <input
                  type="text"
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                  placeholder={isBn ? 'পার্টির উপস্থিতিতে মাল হস্তান্তর করা হলো' : 'Returned in original condition'}
                  className="w-full text-xs px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
              </div>

              {returningItem.advancePaidToConsignor ? (
                <div className="bg-amber-50 p-2.5 rounded-lg border border-amber-200 text-xs text-amber-800">
                  <div className="font-bold">{isBn ? '⚠️ অগ্রিম টাকা ফেরত সতর্কবার্তা:' : '⚠️ Advance Refund Notice:'}</div>
                  <div>
                    {isBn
                      ? `এই পার্টিকে পূর্বে ${formatCurrency(returningItem.advancePaidToConsignor, settings.currency)} অগ্রিম দেওয়া হয়েছিল। ফেরত নেওয়ার সময় এই অর্থ বুঝে নিন।`
                      : `This consignor was previously given ${formatCurrency(returningItem.advancePaidToConsignor, settings.currency)} advance. Please collect this amount before returning items.`}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReturningItem(null)}
                className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmReturn}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-700 rounded-lg shadow-md cursor-pointer"
              >
                {isBn ? 'ফেরত নিশ্চিত করুন' : 'Confirm Return'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 5: PRINTABLE VOUCHER / AGREEMENT MODAL
          ========================================================================= */}
      {selectedVoucherItem && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-white rounded-2xl max-w-xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 my-8 space-y-4 max-h-[92vh] overflow-y-auto">
            {/* Header / Actions */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 no-print">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  {voucherType === 'intake'
                    ? isBn
                      ? 'কনসাইনমেন্ট গ্রহণ ভাউচার ও চুক্তিপত্র'
                      : 'Consignment Intake Voucher'
                    : voucherType === 'settlement'
                    ? isBn
                      ? 'কনসাইনমেন্ট মূল্য পরিশোধ রসিদ'
                      : 'Consignment Settlement Receipt'
                    : isBn
                    ? 'কনসাইনমেন্ট ফেরত মেমো'
                    : 'Consignment Return Memo'}
                </h3>
                <span className="text-xs text-slate-400">
                  {selectedVoucherItem.voucherNo} • {formatDate(selectedVoucherItem.date)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => sendWhatsAppVoucher(selectedVoucherItem, voucherType)}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedVoucherItem(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Voucher Shell */}
            <div className="p-4 sm:p-6 bg-white border border-slate-200 rounded-xl space-y-4 text-slate-800 text-xs">
              {/* Shop Branding Header */}
              <div className="text-center border-b border-slate-200 pb-3 space-y-0.5">
                <h1 className="text-base sm:text-lg font-black uppercase text-blue-900 tracking-tight">
                  {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
                </h1>
                <div className="text-[11px] font-bold text-amber-700">
                  CR: {settings.crNumber || '94103-1'}
                </div>
                <div className="text-[10.5px] text-slate-500">
                  {settings.address || 'Shop #12, Building 45, Road 88, Block 604, Sitra, Kingdom of Bahrain'}
                </div>
                <div className="text-[10.5px] text-slate-600 font-semibold">
                  Phone / WhatsApp: {settings.phone || '+973 3901 8847'}
                </div>

                <div className="pt-2">
                  <span className="inline-block px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-slate-900 text-white">
                    {voucherType === 'intake'
                      ? (isBn ? 'CONSIGNMENT INTAKE AGREEMENT (আমানত গ্রহণপত্র)' : 'CONSIGNMENT INTAKE AGREEMENT')
                      : voucherType === 'settlement'
                      ? (isBn ? 'CONSIGNMENT SETTLEMENT RECEIPT (মূল্য পরিশোধ রসিদ)' : 'CONSIGNMENT SETTLEMENT RECEIPT')
                      : (isBn ? 'CONSIGNMENT RETURN MEMO (মাল ফেরত রসিদ)' : 'CONSIGNMENT RETURN MEMO')}
                  </span>
                </div>
              </div>

              {/* Voucher Meta Info */}
              <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-lg">
                <div>
                  <span className="text-slate-500 block">Voucher No:</span>
                  <span className="font-black text-slate-900 text-xs">{selectedVoucherItem.voucherNo}</span>
                </div>
                <div className="text-right">
                  <span className="text-slate-500 block">Date & Time:</span>
                  <span className="font-bold text-slate-800">{formatDate(selectedVoucherItem.date)}</span>
                </div>
              </div>

              {/* Consignor Profile */}
              <div className="border border-slate-200 rounded-lg p-2.5 space-y-1">
                <div className="text-[10px] font-black uppercase text-slate-400">Consignor / Owner Information</div>
                <div className="flex justify-between font-bold">
                  <span>Name: {selectedVoucherItem.consignorName}</span>
                  <span>Phone: {selectedVoucherItem.consignorPhone}</span>
                </div>
                {selectedVoucherItem.consignorIdNumber && (
                  <div className="text-[10.5px] text-slate-600">
                    CPR / ID Number: <span className="font-mono font-semibold">{selectedVoucherItem.consignorIdNumber}</span>
                  </div>
                )}
                {selectedVoucherItem.consignorAddress && (
                  <div className="text-[10.5px] text-slate-500">Address: {selectedVoucherItem.consignorAddress}</div>
                )}
              </div>

              {/* Device / Accessory Details Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="p-2">
                        {selectedVoucherItem.category === 'Accessories' ? 'Item / Accessory Description' : 'Device Description'}
                      </th>
                      <th className="p-2">
                        {selectedVoucherItem.category === 'Accessories' ? 'Barcode / SKU / Quantity' : 'IMEI / Serial'}
                      </th>
                      <th className="p-2">Condition</th>
                      <th className="p-2 text-right">Agreed Payout</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="p-2 font-bold">
                        {selectedVoucherItem.brand} {selectedVoucherItem.model}
                        {selectedVoucherItem.category === 'Accessories' ? (
                          <div className="text-[10px] text-purple-700 font-normal">
                            {selectedVoucherItem.color ? `Color/Specs: ${selectedVoucherItem.color}` : 'Category: Accessories'}
                          </div>
                        ) : (
                          <div className="text-[10px] text-slate-500 font-normal">
                            {selectedVoucherItem.storage} {selectedVoucherItem.color ? `• ${selectedVoucherItem.color}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="p-2 font-mono font-semibold text-blue-900">
                        {selectedVoucherItem.category === 'Accessories' ? (
                          <div>
                            <div>{selectedVoucherItem.barcode || selectedVoucherItem.imei1}</div>
                            {selectedVoucherItem.quantity && selectedVoucherItem.quantity > 1 ? (
                              <span className="inline-block mt-0.5 text-[10px] font-bold text-amber-700 font-sans bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                Quantity: {selectedVoucherItem.quantity} pcs
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <div>
                            {selectedVoucherItem.imei1}
                            {selectedVoucherItem.imei2 ? (
                              <div className="text-[9px] text-slate-400">IMEI 2: {selectedVoucherItem.imei2}</div>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="p-2">
                        <div>{selectedVoucherItem.condition}</div>
                        {selectedVoucherItem.batteryHealth && selectedVoucherItem.category !== 'Accessories' ? (
                          <div className="text-[10px] text-emerald-600 font-semibold">
                            Battery: {selectedVoucherItem.batteryHealth}%
                          </div>
                        ) : null}
                        {selectedVoucherItem.accessoriesIncluded ? (
                          <div className="text-[9.5px] text-slate-400">
                            Included: {selectedVoucherItem.accessoriesIncluded}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-2 text-right font-black text-slate-900">
                        <div>{formatCurrency(selectedVoucherItem.agreedPayoutPrice, settings.currency)}</div>
                        {selectedVoucherItem.quantity && selectedVoucherItem.quantity > 1 && (
                          <div className="text-[10px] font-bold text-indigo-600">
                            Total: {formatCurrency(selectedVoucherItem.agreedPayoutPrice * selectedVoucherItem.quantity, settings.currency)}
                          </div>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Settlement Info if applicable */}
              {voucherType === 'settlement' && (
                <div className="bg-emerald-50/70 border border-emerald-200 p-2.5 rounded-lg space-y-1 text-[11.5px]">
                  <div className="font-bold text-emerald-900">Settlement Payout Details:</div>
                  <div className="flex justify-between">
                    <span>Paid Amount:</span>
                    <span className="font-black text-emerald-900">
                      {formatCurrency(getConsignmentTotals(selectedVoucherItem).settledPaid, settings.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600 text-[10.5px]">
                    <span>Payment Method:</span>
                    <span>{selectedVoucherItem.settlementPaymentMethod || 'Cash'}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 text-[10.5px]">
                    <span>Settlement Date:</span>
                    <span>{formatDate(selectedVoucherItem.settlementDate || new Date().toISOString())}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 text-[10.5px]">
                    <span>Ref / Txn No:</span>
                    <span>{selectedVoucherItem.settlementReceiptNo || 'N/A'}</span>
                  </div>
                </div>
              )}

              {/* Return Info if applicable */}
              {voucherType === 'return' && (
                <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-lg space-y-1 text-[11.5px]">
                  <div className="font-bold text-slate-900">Consignment Return Confirmation:</div>
                  <div className="flex justify-between">
                    <span>Return Reason:</span>
                    <span className="font-bold">{selectedVoucherItem.returnReason}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 text-[10.5px]">
                    <span>Return Date:</span>
                    <span>{formatDate(selectedVoucherItem.returnDate || new Date().toISOString())}</span>
                  </div>
                </div>
              )}

              {/* Terms & Legal Disclaimer */}
              <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-[9.5px] text-slate-500 space-y-1 leading-relaxed">
                <div className="font-bold text-slate-700 uppercase">{isBn ? 'শর্তাবলী:' : 'Terms & Conditions:'}</div>
                <p>
                  1. The consignor declares that this item/device is legally owned with valid ownership rights and free of any disputes or finance claims.
                </p>
                {selectedVoucherItem.category !== 'Accessories' ? (
                  <p>
                    2. iCloud / Google Account has been removed and inspected prior to intake.
                  </p>
                ) : (
                  <p>
                    2. Accessories inspected and received in specified working condition with original/open packaging.
                  </p>
                )}
                <p>
                  {selectedVoucherItem.returnDeadline
                    ? `3. If the item remains unsold within ${selectedVoucherItem.returnDeadline}, the consignor may reclaim the item with this voucher.`
                    : '3. No fixed return deadline (open consignment agreement) — the consignor may reclaim unsold items upon mutual notice with this voucher.'}
                </p>
                <p>
                  4. The agreed payout will be disbursed immediately upon successful sale verification.
                </p>
              </div>

              {/* Signatures */}
              <div className="pt-6 grid grid-cols-2 gap-8 text-center text-[10.5px]">
                <div className="border-t border-slate-300 pt-1">
                  <span className="text-slate-400 block font-normal">Consignor / Owner Signature</span>
                  <span className="font-bold text-slate-700">{selectedVoucherItem.consignorName}</span>
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <span className="text-slate-400 block font-normal">Authorized Shop Signature / Seal</span>
                  <span className="font-bold text-slate-700">{settings.shopName || 'Quick Line Phone Accessories'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 6: DELETE CONFIRMATION MODAL
          ========================================================================= */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-base font-black text-slate-900">
              {isBn ? 'কনসাইনমেন্ট এন্ট্রি মুছে ফেলতে চান?' : 'Delete Consignment Record?'}
            </h3>
            <p className="text-xs text-slate-500">
              {isBn
                ? 'এই রেকর্ডটি স্থায়ীভাবে মুছে ফেলা হবে। আপনি কি নিশ্চিত?'
                : 'This consignment record will be permanently deleted. Are you sure?'}
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                {isBn ? 'না, বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteConsignment(deleteConfirmId);
                  setDeleteConfirmId(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-500 cursor-pointer"
              >
                {isBn ? 'হ্যাঁ, মুছুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL 7: SUPPLIER CONSIGNMENT STATEMENT & PDF REPORT PREVIEW
          ========================================================================= */}
      {statementSupplier && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto overscroll-contain modal-backdrop-print">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-4 sm:p-6 shadow-2xl border border-slate-200 my-6 space-y-4 max-h-[94vh] overflow-y-auto modal-card-print">
            {/* Top Modal Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 no-print">
              <div>
                <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                  <FileText className="w-5 h-5 text-indigo-600" />
                  <span>
                    {isBn
                      ? `সাপ্লায়ার স্টেটমেন্ট — ${statementSupplier.name}`
                      : `Supplier Statement — ${statementSupplier.name}`}
                  </span>
                </h3>
                <p className="text-xs text-slate-500">
                  {isBn
                    ? 'দোকানের লোগো ও বিস্তারিতসহ PDF ডাউনলোড করে সাপ্লায়ারকে পাঠান (সেটেলমেন্টের আগে বা পরে যেকোনো সময়)'
                    : 'Download branded PDF with Shop Logo, per-item pcs sold/left & settlement details to share with supplier'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {statementSupplier.phone && (
                  <button
                    type="button"
                    onClick={() => sendSupplierWhatsAppSummary(statementSupplier)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDownloadSupplierPdf(statementSupplier)}
                  disabled={isGeneratingPdf}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isGeneratingPdf ? '...' : isBn ? 'PDF ডাউনলোড করুন' : 'Download PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadSupplierExcel(statementSupplier)}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-sm cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{isBn ? 'Excel (.xlsx)' : 'Download Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatementSupplierKey(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Printable Statement Body */}
            <div className="p-4 sm:p-6 bg-white border border-slate-200 rounded-xl space-y-5 text-xs text-slate-800 print-container">
              {/* Shop Header with Logo & Details */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-slate-900 pb-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-16 h-16 rounded-xl border border-slate-200 bg-white flex items-center justify-center overflow-hidden shrink-0 p-1">
                    <img
                      src={settings.logoUrl || '/logo.jpg'}
                      alt={settings.shopName || 'Shop Logo'}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="space-y-0.5">
                    <h1 className="text-base sm:text-lg font-black uppercase text-slate-900 tracking-tight">
                      {settings.shopName || 'QUICK LINE PHONE ACCESSORIES'}
                    </h1>
                    <div className="text-[11px] font-bold text-indigo-800">
                      CR No: {settings.crNumber || '94103-1'}
                      {settings.vatAccountNumber ? ` • VAT TRN: ${settings.vatAccountNumber}` : ''}
                    </div>
                    {settings.address && (
                      <div className="text-[10.5px] text-slate-500">{settings.address}</div>
                    )}
                    <div className="text-[10.5px] font-semibold text-slate-700">
                      Tel / WhatsApp: {settings.phone}
                      {settings.email ? ` • Email: ${settings.email}` : ''}
                    </div>
                  </div>
                </div>

                <div className="sm:text-right space-y-1">
                  <span className="inline-block px-3 py-1 rounded-full text-[10.5px] font-black uppercase tracking-wider bg-indigo-950 text-white">
                    SUPPLIER CONSIGNMENT STATEMENT
                  </span>
                  <div className="text-[11px] text-slate-500 font-medium">
                    Date: {formatDate(new Date().toISOString())}
                  </div>
                  <div>
                    {statementSupplier.pendingPayable > 0.001 ? (
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                        PAYABLE DUE: {formatCurrency(statementSupplier.pendingPayable, settings.currency)}
                      </span>
                    ) : statementSupplier.totalSettledPaid > 0 ? (
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                        SETTLED IN FULL
                      </span>
                    ) : (
                      <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black bg-blue-100 text-blue-800">
                        ACTIVE IN STOCK
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Supplier Details Card */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-black uppercase text-slate-400">Supplier / Consignor Details</div>
                  <div className="text-sm font-black text-slate-900">{statementSupplier.name}</div>
                  <div className="text-[11px] text-slate-600 flex flex-wrap gap-3 mt-0.5">
                    <span>Phone: <strong>{statementSupplier.phone || 'N/A'}</strong></span>
                    {statementSupplier.idNumber && <span>ID/CR: <strong>{statementSupplier.idNumber}</strong></span>}
                    {statementSupplier.address && <span>Address: {statementSupplier.address}</span>}
                  </div>
                </div>
                <div className="text-[11px] text-slate-600 sm:text-right">
                  <div>Total Vouchers: <strong>{statementSupplier.itemCount}</strong></div>
                  <div>Total Agreed Stock Value: <strong>{formatCurrency(statementSupplier.totalAgreedValue, settings.currency)}</strong></div>
                </div>
              </div>

              {/* Stock & Payable KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold text-slate-500 uppercase">Received</div>
                  <div className="text-base font-black text-slate-900">{statementSupplier.totalReceivedQty} pcs</div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-bold text-emerald-700 uppercase">Total Sold</div>
                  <div className="text-base font-black text-emerald-800">{statementSupplier.totalSoldQty} pcs</div>
                </div>
                <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                  <div className="text-[10px] font-bold text-blue-700 uppercase">Left in Stock</div>
                  <div className="text-base font-black text-blue-800">{statementSupplier.totalRemainingQty} pcs</div>
                </div>
                <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-200">
                  <div className="text-[10px] font-bold text-indigo-700 uppercase">Sold Payable</div>
                  <div className="text-sm font-black text-indigo-900 font-mono">{formatCurrency(statementSupplier.totalSoldPayable, settings.currency)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-bold text-emerald-700 uppercase">Settled Paid</div>
                  <div className="text-sm font-black text-emerald-800 font-mono">{formatCurrency(statementSupplier.totalSettledPaid, settings.currency)}</div>
                </div>
                <div className={`p-2.5 rounded-xl border ${statementSupplier.pendingPayable > 0.001 ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'}`}>
                  <div className={`text-[10px] font-bold uppercase ${statementSupplier.pendingPayable > 0.001 ? 'text-rose-700' : 'text-emerald-700'}`}>Balance Due</div>
                  <div className={`text-sm font-black font-mono ${statementSupplier.pendingPayable > 0.001 ? 'text-rose-800' : 'text-emerald-800'}`}>
                    {formatCurrency(statementSupplier.pendingPayable, settings.currency)}
                  </div>
                </div>
              </div>

              {/* Per-Item Breakdown Table */}
              <div className="border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-900 text-white font-bold uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">#</th>
                      <th className="p-2.5">Voucher & Date</th>
                      <th className="p-2.5">Item & IMEI/SKU</th>
                      <th className="p-2.5 text-center">Rcvd</th>
                      <th className="p-2.5 text-center">Sold</th>
                      <th className="p-2.5 text-center">Ret</th>
                      <th className="p-2.5 text-center">Left</th>
                      <th className="p-2.5 text-right">Rate</th>
                      <th className="p-2.5 text-right">Payable</th>
                      <th className="p-2.5 text-right">Paid</th>
                      <th className="p-2.5 text-right">Due</th>
                      <th className="p-2.5 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {statementSupplier.items.map((item, idx) => {
                      const t = getConsignmentTotals(item);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="p-2 text-center font-bold text-slate-400">{idx + 1}</td>
                          <td className="p-2">
                            <div className="font-bold text-slate-900">{item.voucherNo}</div>
                            <div className="text-[10px] text-slate-500">{formatDate(item.date)}</div>
                            <div className="text-[9.5px] text-slate-400">
                              {item.returnDeadline ? `DL: ${item.returnDeadline}` : 'DL: None'}
                            </div>
                          </td>
                          <td className="p-2">
                            <div className="font-bold text-slate-900">{item.brand} {item.model}</div>
                            <div className="text-[10px] font-mono text-indigo-700">
                              {item.category === 'Accessories' ? `SKU: ${item.barcode || item.imei1}` : `IMEI: ${item.imei1}`}
                            </div>
                          </td>
                          <td className="p-2 text-center font-semibold">{t.totalQty}</td>
                          <td className="p-2 text-center font-bold text-emerald-700">{t.soldQty}</td>
                          <td className="p-2 text-center text-slate-500">{t.returnedQty}</td>
                          <td className="p-2 text-center font-black text-blue-700 bg-blue-50/50">{t.remainingQty}</td>
                          <td className="p-2 text-right font-mono">{t.unitPayout.toFixed(3)}</td>
                          <td className="p-2 text-right font-mono font-semibold">{t.grossPayableForSold.toFixed(3)}</td>
                          <td className="p-2 text-right font-mono font-bold text-emerald-700">{t.settledPaid.toFixed(3)}</td>
                          <td className={`p-2 text-right font-mono font-black ${t.pendingPayable > 0.001 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {t.pendingPayable.toFixed(3)}
                          </td>
                          <td className="p-2 text-center">
                            {item.status === 'settled' ? (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[9.5px]">Settled</span>
                            ) : item.status === 'sold' ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold text-[9.5px]">Sold</span>
                            ) : item.status === 'returned' ? (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[9.5px]">Returned</span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold text-[9.5px]">In Stock</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-100 font-black text-slate-900 border-t border-slate-200">
                    <tr>
                      <td className="p-2.5" colSpan={3}>TOTALS ({statementSupplier.itemCount} items)</td>
                      <td className="p-2.5 text-center">{statementSupplier.totalReceivedQty}</td>
                      <td className="p-2.5 text-center text-emerald-800">{statementSupplier.totalSoldQty}</td>
                      <td className="p-2.5 text-center">{statementSupplier.totalReturnedQty}</td>
                      <td className="p-2.5 text-center text-blue-800">{statementSupplier.totalRemainingQty}</td>
                      <td className="p-2.5 text-right">-</td>
                      <td className="p-2.5 text-right font-mono">
                        {statementSupplier.items.reduce((s, it) => s + getConsignmentTotals(it).grossPayableForSold, 0).toFixed(3)}
                      </td>
                      <td className="p-2.5 text-right font-mono text-emerald-800">
                        {statementSupplier.totalSettledPaid.toFixed(3)}
                      </td>
                      <td className={`p-2.5 text-right font-mono ${statementSupplier.pendingPayable > 0.001 ? 'text-rose-800' : 'text-emerald-800'}`}>
                        {statementSupplier.pendingPayable.toFixed(3)}
                      </td>
                      <td className="p-2.5 text-center">
                        {statementSupplier.pendingPayable <= 0.001 && statementSupplier.totalSettledPaid > 0 ? 'PAID' : ''}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Settlement / Payout Receipt History */}
              {statementSupplier.items.some((it) => {
                const t = getConsignmentTotals(it);
                return t.settledPaid > 0 || t.advancePaid > 0;
              }) && (
                <div className="space-y-2">
                  <div className="text-[11px] font-black uppercase text-emerald-900">
                    Settlement & Advance Payment History
                  </div>
                  <div className="border border-emerald-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-left text-[10.5px]">
                      <thead className="bg-emerald-50 text-emerald-900 font-bold border-b border-emerald-200">
                        <tr>
                          <th className="p-2">Voucher</th>
                          <th className="p-2">Item</th>
                          <th className="p-2">Date</th>
                          <th className="p-2">Method</th>
                          <th className="p-2">Receipt / Ref</th>
                          <th className="p-2 text-right">Advance</th>
                          <th className="p-2 text-right">Settled Paid</th>
                          <th className="p-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-100">
                        {statementSupplier.items
                          .filter((it) => {
                            const t = getConsignmentTotals(it);
                            return t.settledPaid > 0 || t.advancePaid > 0;
                          })
                          .map((it) => {
                            const t = getConsignmentTotals(it);
                            return (
                              <tr key={`pay-${it.id}`}>
                                <td className="p-2 font-bold">{it.voucherNo}</td>
                                <td className="p-2">{it.brand} {it.model}</td>
                                <td className="p-2">{it.settlementDate ? formatDateTime(it.settlementDate) : formatDate(it.date)}</td>
                                <td className="p-2">{it.settlementPaymentMethod || 'Cash'}</td>
                                <td className="p-2 font-mono">{it.settlementReceiptNo || '-'}</td>
                                <td className="p-2 text-right font-mono">{t.advancePaid.toFixed(3)}</td>
                                <td className="p-2 text-right font-mono font-black text-emerald-800">{t.settledPaid.toFixed(3)}</td>
                                <td className="p-2 text-slate-600">{it.settlementNotes || (it.status === 'settled' ? 'Settled in full' : 'Partial')}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Signatures */}
              <div className="pt-6 grid grid-cols-2 gap-8 text-center text-[10.5px]">
                <div className="border-t border-slate-300 pt-1">
                  <span className="text-slate-400 block font-normal">Supplier / Consignor Signature</span>
                  <span className="font-bold text-slate-700">{statementSupplier.name}</span>
                </div>
                <div className="border-t border-slate-300 pt-1">
                  <span className="text-slate-400 block font-normal">Authorized Shop Seal</span>
                  <span className="font-bold text-slate-700">{settings.shopName || 'Quick Line Phone Accessories'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
