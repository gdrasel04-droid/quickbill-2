import React, { useState, useMemo, useRef } from 'react';
import {
  Smartphone,
  PlusCircle,
  Search,
  Printer,
  Share2,
  Trash2,
  Edit,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  User,
  Phone,
  CreditCard,
  PackagePlus,
  X,
  Eye,
  Camera,
  Barcode,
  Sparkles,
} from 'lucide-react';
import {
  BankAccount,
  UsedPhonePurchase,
  ShopSettings,
  InventoryItem,
  PaymentMethod,
} from '../types';
import { formatCurrency, formatDate } from '../utils/helpers';
import { findDuplicateUsedPhoneImei, generateCollisionFreeId } from '../utils/dedupe';
import {
  formatBankAccountLabel,
  isBankLinkedPaymentMethod,
  resolvePreferredBankForPayment,
} from '../utils/paymentRouting';
import { BankRoutingSelector } from './BenefitPayAlertModal';
import { Language } from '../utils/i18n';
import { rsConfirm, rsAlert } from './RSDialog';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';

interface UsedPhoneBuyViewProps {
  usedPhones: UsedPhonePurchase[];
  inventory?: InventoryItem[];
  bankAccounts?: BankAccount[];
  settings: ShopSettings;
  language?: Language;
  onSaveUsedPhone: (
    record: UsedPhonePurchase,
    addToInventoryItem?: InventoryItem
  ) => void;
  onDeleteUsedPhone: (id: string) => void;
  onOpenImeiLookup?: (imei?: string) => void;
  canDeleteRecords?: boolean;
}

const BRAND_PRESETS = [
  'Apple',
  'Samsung',
  'Xiaomi',
  'Vivo',
  'Oppo',
  'Realme',
  'OnePlus',
  'Google Pixel',
  'Honor',
  'Infinix',
  'Tecno',
  'Other',
];

const STORAGE_PRESETS = ['32GB', '64GB', '128GB', '256GB', '512GB', '1TB'];

const NEW_PURCHASE_SOURCES = [
  'Sealed Box / Walk-in',
  'Dealer / Supplier Lot',
  'Telecom Contract (Batelco / Zain / STC)',
  'Gift / Unboxed',
  'Other',
];

export const UsedPhoneBuyView: React.FC<UsedPhoneBuyViewProps> = ({
  usedPhones,
  inventory = [],
  bankAccounts = [],
  settings,
  language = 'en',
  onSaveUsedPhone,
  onDeleteUsedPhone,
  onOpenImeiLookup,
  canDeleteRecords = true,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterBrand, setFilterBrand] = useState('all');
  const [filterCondition, setFilterCondition] = useState<'all' | 'new' | 'used'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'in_stock' | 'converted'>('all');

  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<UsedPhonePurchase | null>(null);
  const [viewingRecord, setViewingRecord] = useState<UsedPhonePurchase | null>(null);
  const [agreementPrintRecord, setAgreementPrintRecord] = useState<UsedPhonePurchase | null>(null);
  const [formError, setFormError] = useState<string>('');
  const [scanTargetField, setScanTargetField] = useState<'imei1' | 'imei2' | null>(null);
  const isSavingRef = useRef(false);

  // Form State
  const [phoneCondition, setPhoneCondition] = useState<'new' | 'used'>('new');
  const [purchaseSource, setPurchaseSource] = useState<string>('Sealed Box / Walk-in');
  const [sealedBox, setSealedBox] = useState<boolean>(true);
  const [warranty, setWarranty] = useState<string>(''); // Strictly optional — never auto-populated
  const [sellerName, setSellerName] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [sellerNidOrPassport, setSellerNidOrPassport] = useState('');
  const [sellerAddress, setSellerAddress] = useState('');
  const [brand, setBrand] = useState('Apple');
  const [model, setModel] = useState('');
  const [color, setColor] = useState('');
  const [storage, setStorage] = useState('128GB');
  const [imei1, setImei1] = useState('');
  const [imei2, setImei2] = useState('');
  const [buyPrice, setBuyPrice] = useState<number | ''>('');
  const [expectedSellPrice, setExpectedSellPrice] = useState<number | ''>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash');
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');
  const [paymentStatus, setPaymentStatus] = useState<'Paid' | 'Partial' | 'Due'>('Paid');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [notes, setNotes] = useState('');
  const [autoAddToInventory, setAutoAddToInventory] = useState(true);

  // Condition Checklist
  const [displayOriginal, setDisplayOriginal] = useState(true);
  const [touchWorking, setTouchWorking] = useState(true);
  const [batteryHealth, setBatteryHealth] = useState<number | ''>(100);
  const [faceOrFingerprintWorking, setFaceOrFingerprintWorking] = useState(true);
  const [cameraWorking, setCameraWorking] = useState(true);
  const [icloudOrGoogleSignedOut, setIcloudOrGoogleSignedOut] = useState(true);
  const [boxIncluded, setBoxIncluded] = useState(true);
  const [chargerIncluded, setChargerIncluded] = useState(true);
  const [originalMemoIncluded, setOriginalMemoIncluded] = useState(false);
  const [physicalConditionNotes, setPhysicalConditionNotes] = useState('');

  const isBn = language === 'bn';

  // Build live IMEI -> Inventory Stock / Sold status lookup
  const imeiLiveStatusMap = useMemo(() => {
    const map = new Map<
      string,
      { status: 'in_stock' | 'sold'; productName: string; invoiceId?: string }
    >();
    for (const inv of inventory) {
      for (const im of inv.imeiList || []) {
        const key = im.trim().toLowerCase();
        if (key) {
          map.set(key, { status: 'in_stock', productName: inv.name });
        }
      }
      for (const sold of inv.soldImeiList || []) {
        const key = sold.imei.trim().toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, {
            status: 'sold',
            productName: inv.name,
            invoiceId: sold.invoiceId,
          });
        }
      }
    }
    return map;
  }, [inventory]);

  // Stats
  const newPhonesCount = usedPhones.filter((u) => u.phoneCondition === 'new').length;
  const usedPhonesCount = usedPhones.filter((u) => u.phoneCondition !== 'new').length;
  const totalSpent = usedPhones.reduce((sum, u) => sum + (Number(u.buyPrice) || 0), 0);
  const inInventoryCount = usedPhones.filter((u) => u.addedToInventory).length;

  const filteredPhones = useMemo(() => {
    return usedPhones.filter((p) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        p.sellerName.toLowerCase().includes(q) ||
        p.sellerPhone.toLowerCase().includes(q) ||
        (p.sellerNidOrPassport || '').toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.model.toLowerCase().includes(q) ||
        p.imei1.toLowerCase().includes(q) ||
        (p.imei2 && p.imei2.toLowerCase().includes(q)) ||
        (p.purchaseSource && p.purchaseSource.toLowerCase().includes(q)) ||
        p.id.toLowerCase().includes(q);

      const matchesBrand = filterBrand === 'all' || p.brand.toLowerCase() === filterBrand.toLowerCase();
      const isNewRec = p.phoneCondition === 'new';
      const matchesCondition =
        filterCondition === 'all' ||
        (filterCondition === 'new' && isNewRec) ||
        (filterCondition === 'used' && !isNewRec);
      const matchesStatus =
        filterStatus === 'all' ||
        (filterStatus === 'in_stock' && !p.addedToInventory) ||
        (filterStatus === 'converted' && p.addedToInventory);

      return matchesSearch && matchesBrand && matchesCondition && matchesStatus;
    });
  }, [usedPhones, searchQuery, filterBrand, filterCondition, filterStatus]);

  const resetForm = (mode: 'new' | 'used' = 'new') => {
    setEditingRecord(null);
    setPhoneCondition(mode);
    setPurchaseSource(mode === 'new' ? 'Sealed Box / Walk-in' : '');
    setSealedBox(mode === 'new');
    setWarranty(''); // Strictly optional — blank by default
    setSellerName('');
    setSellerPhone('');
    setSellerNidOrPassport('');
    setSellerAddress('');
    setBrand('Apple');
    setModel('');
    setColor('');
    setStorage('128GB');
    setImei1('');
    setImei2('');
    setBuyPrice('');
    setExpectedSellPrice('');
    setPaymentMethod('Cash');
    setSelectedBankAccountId('');
    setPaymentStatus('Paid');
    setPaidAmount('');
    setNotes('');
    setAutoAddToInventory(true);
    setDisplayOriginal(true);
    setTouchWorking(true);
    setBatteryHealth(mode === 'new' ? 100 : 85);
    setFaceOrFingerprintWorking(true);
    setCameraWorking(true);
    setIcloudOrGoogleSignedOut(true);
    setBoxIncluded(true);
    setChargerIncluded(mode === 'new');
    setOriginalMemoIncluded(false);
    setPhysicalConditionNotes('');
    setFormError('');
  };

  const handleOpenAdd = (mode: 'new' | 'used' = 'new') => {
    resetForm(mode);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (rec: UsedPhonePurchase) => {
    const mode: 'new' | 'used' = rec.phoneCondition === 'new' ? 'new' : 'used';
    setFormError('');
    setEditingRecord(rec);
    setPhoneCondition(mode);
    setPurchaseSource(rec.purchaseSource || (mode === 'new' ? 'Sealed Box / Walk-in' : ''));
    setSealedBox(rec.sealedBox ?? mode === 'new');
    setWarranty(rec.warranty || '');
    setSellerName(rec.sellerName || '');
    setSellerPhone(rec.sellerPhone || '');
    setSellerNidOrPassport(rec.sellerNidOrPassport === 'N/A' ? '' : rec.sellerNidOrPassport || '');
    setSellerAddress(rec.sellerAddress || '');
    setBrand(rec.brand || 'Apple');
    setModel(rec.model || '');
    setColor(rec.color || '');
    setStorage(rec.storage || '128GB');
    setImei1(rec.imei1 || '');
    setImei2(rec.imei2 || '');
    setBuyPrice(rec.buyPrice || 0);
    setExpectedSellPrice(rec.expectedSellPrice || '');
    setPaymentMethod(rec.paymentMethod || 'Cash');
    setSelectedBankAccountId(rec.bankAccountId || '');
    setPaymentStatus(rec.paymentStatus || 'Paid');
    setPaidAmount(
      typeof rec.paidAmount === 'number'
        ? rec.paidAmount
        : rec.paymentStatus === 'Paid'
        ? rec.buyPrice || 0
        : 0
    );
    setNotes(rec.notes || '');
    setAutoAddToInventory(!rec.addedToInventory);

    setDisplayOriginal(rec.condition?.displayOriginal ?? true);
    setTouchWorking(rec.condition?.touchWorking ?? true);
    setBatteryHealth(rec.condition?.batteryHealthPercent ?? (mode === 'new' ? 100 : 85));
    setFaceOrFingerprintWorking(rec.condition?.faceOrFingerprintWorking ?? true);
    setCameraWorking(rec.condition?.cameraWorking ?? true);
    setIcloudOrGoogleSignedOut(rec.condition?.icloudOrGoogleSignedOut ?? true);
    setBoxIncluded(rec.condition?.boxIncluded ?? true);
    setChargerIncluded(rec.condition?.chargerIncluded ?? mode === 'new');
    setOriginalMemoIncluded(rec.condition?.originalMemoIncluded ?? false);
    setPhysicalConditionNotes(rec.condition?.physicalConditionNotes ?? '');

    setIsFormOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingRef.current) return;

    const isNewMode = phoneCondition === 'new';

    if (!sellerName.trim() || !sellerPhone.trim()) {
      const msg = isBn
        ? 'অনুগ্রহ করে বিক্রেতা / সাপ্লায়ারের নাম ও মোবাইল নম্বর দিন।'
        : 'Please enter seller / dealer name and phone number.';
      setFormError(msg);
      return;
    }

    if (!isNewMode && !sellerNidOrPassport.trim()) {
      const msg = isBn
        ? 'পুরাতন ফোনের জন্য বিক্রেতার NID / CPR / পাসপোর্ট নম্বর বাধ্যতামূলক।'
        : 'Seller NID / CPR / Passport is mandatory for Used Phone purchases.';
      setFormError(msg);
      return;
    }

    if (!brand.trim() || !model.trim() || !imei1.trim()) {
      const msg = isBn
        ? 'অনুগ্রহ করে ব্র্যান্ড, মডেল এবং IMEI নম্বর দিন।'
        : 'Please enter phone brand, model and IMEI 1.';
      setFormError(msg);
      return;
    }

    const cleanImei1 = imei1.trim();
    const cleanImei2 = imei2.trim();
    if (cleanImei2 && cleanImei1.toLowerCase() === cleanImei2.toLowerCase()) {
      setFormError(
        isBn
          ? 'IMEI 1 এবং IMEI 2 একই হতে পারবে না।'
          : 'IMEI 1 and IMEI 2 cannot be identical.'
      );
      return;
    }

    const filteredInvForEdit = editingRecord?.inventoryProductId
      ? inventory.filter((inv) => inv.id !== editingRecord.inventoryProductId)
      : inventory;

    const dup1 = findDuplicateUsedPhoneImei(
      cleanImei1,
      usedPhones,
      filteredInvForEdit,
      editingRecord?.id
    );
    if (dup1.usedMatch) {
      setFormError(
        isBn
          ? `IMEI ${cleanImei1} ইতিমধ্যেই মোবাইল ক্রয় খাতায় (#${dup1.usedMatch.id} - ${dup1.usedMatch.brand} ${dup1.usedMatch.model}) যুক্ত আছে। ডুপ্লিকেট এন্ট্রি অনুমোদিত নয়।`
          : `IMEI ${cleanImei1} already exists in Phone Buy records (#${dup1.usedMatch.id} - ${dup1.usedMatch.brand} ${dup1.usedMatch.model}). Duplicate IMEI is not allowed.`
      );
      return;
    }
    if (dup1.stockMatch) {
      setFormError(
        isBn
          ? `IMEI ${cleanImei1} ইতিমধ্যেই ইনভেন্টরিতে ("${dup1.stockMatch.name}") রয়েছে। ডুপ্লিকেট স্টক তৈরি করা যাবে না।`
          : `IMEI ${cleanImei1} already exists in Inventory ("${dup1.stockMatch.name}"). Duplicate IMEI cannot be added.`
      );
      return;
    }

    if (cleanImei2) {
      const dup2 = findDuplicateUsedPhoneImei(
        cleanImei2,
        usedPhones,
        filteredInvForEdit,
        editingRecord?.id
      );
      if (dup2.usedMatch || dup2.stockMatch) {
        setFormError(
          isBn
            ? `IMEI 2 (${cleanImei2}) ইতিমধ্যেই অন্য একটি রেকর্ডে যুক্ত আছে।`
            : `IMEI 2 (${cleanImei2}) already exists in another record or inventory.`
        );
        return;
      }
    }

    setFormError('');
    isSavingRef.current = true;
    try {
      const cleanBuyPrice = Number(buyPrice) || 0;
      const cleanSellPrice = Number(expectedSellPrice) || +(cleanBuyPrice * 1.15).toFixed(3);
      const cleanPaidAmount =
        paymentStatus === 'Paid'
          ? cleanBuyPrice
          : paymentStatus === 'Due'
          ? 0
          : Math.min(cleanBuyPrice, Math.max(0, Number(paidAmount) || 0));
      const cleanWarranty = warranty.trim();

      const recordId = editingRecord
        ? editingRecord.id
        : generateCollisionFreeId(
            isNewMode ? 'NPH' : 'UPH',
            usedPhones.map((u) => u.id)
          );
      const nowIso = new Date().toISOString();

      const chosenBank =
        cleanPaidAmount > 0 && isBankLinkedPaymentMethod(paymentMethod)
          ? resolvePreferredBankForPayment(bankAccounts, paymentMethod, selectedBankAccountId)
          : undefined;
      const usedPhoneData: UsedPhonePurchase = {
        id: recordId,
        phoneCondition,
        purchaseSource: isNewMode ? (purchaseSource || 'Sealed Box / Walk-in') : undefined,
        sealedBox: isNewMode ? sealedBox : undefined,
        warranty: cleanWarranty || undefined,
        date: editingRecord ? editingRecord.date : nowIso,
        sellerName: sellerName.trim(),
        sellerPhone: sellerPhone.trim(),
        sellerNidOrPassport: sellerNidOrPassport.trim() || (isNewMode ? 'N/A' : ''),
        sellerAddress: sellerAddress.trim(),
        brand: brand.trim(),
        model: model.trim(),
        color: color.trim(),
        storage: storage.trim(),
        imei1: cleanImei1,
        imei2: cleanImei2,
        condition: {
          displayOriginal: isNewMode ? true : displayOriginal,
          touchWorking: isNewMode ? true : touchWorking,
          batteryHealthPercent: isNewMode ? 100 : (batteryHealth !== '' ? Number(batteryHealth) : undefined),
          faceOrFingerprintWorking: isNewMode ? true : faceOrFingerprintWorking,
          cameraWorking: isNewMode ? true : cameraWorking,
          icloudOrGoogleSignedOut,
          boxIncluded: isNewMode ? true : boxIncluded,
          chargerIncluded,
          originalMemoIncluded,
          physicalConditionNotes: physicalConditionNotes.trim(),
        },
        buyPrice: cleanBuyPrice,
        expectedSellPrice: cleanSellPrice,
        paymentMethod,
        paymentStatus,
        paidAmount: cleanPaidAmount,
        ...(chosenBank
          ? { bankAccountId: chosenBank.id, bankName: formatBankAccountLabel(chosenBank) }
          : {}),
        notes: notes.trim(),
        addedToInventory: editingRecord?.addedToInventory || (autoAddToInventory ? true : false),
        inventoryProductId: editingRecord?.inventoryProductId,
        createdAt: editingRecord ? editingRecord.createdAt : nowIso,
        updatedAt: nowIso,
      };

      let inventoryItemToAdd: InventoryItem | undefined = undefined;

      // If auto add to inventory is checked and not already added
      if (autoAddToInventory && !editingRecord?.addedToInventory) {
        const baseName = `${brand.trim()} ${model.trim()}${storage ? ` ${storage}` : ''}${color ? ` (${color})` : ''}`;
        const prodName = isNewMode ? baseName : `[Used] ${baseName}`;
        inventoryItemToAdd = {
          id: generateCollisionFreeId(
            isNewMode ? 'PROD-NEW' : 'PROD-USED',
            inventory.map((inv) => inv.id)
          ),
          name: prodName,
          category: 'Smartphones',
          brand: brand.trim(),
          buyPrice: cleanBuyPrice,
          sellPrice: cleanSellPrice,
          stockQuantity: 1,
          costBatches: [
            {
              id: `BATCH-${isNewMode ? 'NPH' : 'UPH'}-${Date.now().toString(36)}`,
              date: nowIso,
              buyPrice: cleanBuyPrice,
              sellPrice: cleanSellPrice,
              initialQty: 1,
              remainingQty: 1,
              source: 'purchase',
              referenceId: recordId,
              note: `${isNewMode ? 'New Phone Buy' : 'Used Phone Trade-In'} ${recordId}`,
            },
          ],
          description: isNewMode ? cleanWarranty : '',
          barcode: cleanImei1,
          imeiList: [cleanImei1],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        usedPhoneData.inventoryProductId = inventoryItemToAdd.id;
        usedPhoneData.addedToInventory = true;
      }

      onSaveUsedPhone(usedPhoneData, inventoryItemToAdd);
      setIsFormOpen(false);
      resetForm(phoneCondition);
    } finally {
      setTimeout(() => {
        isSavingRef.current = false;
      }, 300);
    }
  };

  const handleManualAddStock = async (rec: UsedPhonePurchase) => {
    if (rec.addedToInventory) {
      await rsAlert(
        isBn ? 'এই ফোনটি ইতিপূর্বে ইনভেন্টরি স্টকে যুক্ত করা হয়েছে।' : 'This phone is already added to inventory.',
        'Already In Stock'
      );
      return;
    }

    const dupStock = findDuplicateUsedPhoneImei(rec.imei1, [], inventory);
    if (dupStock.stockMatch) {
      await rsAlert(
        isBn
          ? `IMEI ${rec.imei1} ইতিমধ্যেই ইনভেন্টরিতে ("${dupStock.stockMatch.name}") রয়েছে। ডুপ্লিকেট স্টক তৈরি করা যাবে না।`
          : `IMEI ${rec.imei1} already exists in Inventory ("${dupStock.stockMatch.name}"). Cannot create duplicate stock.`,
        'Duplicate IMEI'
      );
      return;
    }

    const confirmAdd = await rsConfirm(
      isBn
        ? `আপনি কি "${rec.brand} ${rec.model}" ফোনটি ইনভেন্টরি স্টকে যুক্ত করতে চান?\nIMEI: ${rec.imei1}\nক্রয়মূল্য: ${rec.buyPrice} ${settings.currency}`
        : `Add "${rec.brand} ${rec.model}" (IMEI: ${rec.imei1}) to inventory stock?`,
      'Add Mobile to Stock'
    );

    if (!confirmAdd) return;

    const nowIso = new Date().toISOString();
    const isNewMode = rec.phoneCondition === 'new';
    const baseName = `${rec.brand} ${rec.model}${rec.storage ? ` ${rec.storage}` : ''}${rec.color ? ` (${rec.color})` : ''}`;
    const prodName = isNewMode ? baseName : `[Used] ${baseName}`;
    const cleanSell = rec.expectedSellPrice || +(rec.buyPrice * 1.15).toFixed(3);

    const newProd: InventoryItem = {
      id: generateCollisionFreeId(
        isNewMode ? 'PROD-NEW' : 'PROD-USED',
        inventory.map((inv) => inv.id)
      ),
      name: prodName,
      category: 'Smartphones',
      brand: rec.brand,
      buyPrice: rec.buyPrice,
      sellPrice: cleanSell,
      stockQuantity: 1,
      costBatches: [
        {
          id: `BATCH-${isNewMode ? 'NPH' : 'UPH'}-${Date.now().toString(36)}`,
          date: nowIso,
          buyPrice: rec.buyPrice,
          sellPrice: cleanSell,
          initialQty: 1,
          remainingQty: 1,
          source: 'purchase',
          referenceId: rec.id,
          note: `${isNewMode ? 'New Phone Buy' : 'Used Phone Trade-In'} ${rec.id}`,
        },
      ],
      description: isNewMode ? (rec.warranty || '') : '',
      barcode: rec.imei1,
      imeiList: [rec.imei1],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const updatedRec: UsedPhonePurchase = {
      ...rec,
      addedToInventory: true,
      inventoryProductId: newProd.id,
      updatedAt: nowIso,
    };

    onSaveUsedPhone(updatedRec, newProd);
  };

  const handleShareWhatsApp = (rec: UsedPhonePurchase) => {
    const isNewRec = rec.phoneCondition === 'new';
    const slipTitle = isNewRec
      ? isBn ? 'নতুন মোবাইল ক্রয় ও IMEI রসিদ' : 'New Mobile Purchase & IMEI Slip'
      : isBn ? 'পুরাতন ফোন ক্রয় চুক্তি ও রসিদ' : 'Used Phone Purchase Agreement & Slip';

    const text = encodeURIComponent(
      `*${settings.shopName}*\n` +
      `*${slipTitle}*\n` +
      `-----------------------------------------\n` +
      `${isBn ? 'রসিদ নং:' : 'Slip No:'} #${rec.id}\n` +
      `${isBn ? 'তারিখ:' : 'Date:'} ${formatDate(rec.date)}\n` +
      `${isBn ? (isNewRec ? 'সাপ্লায়ার/বিক্রেতা:' : 'বিক্রেতা:') : (isNewRec ? 'From:' : 'Seller:')} ${rec.sellerName} (${rec.sellerPhone})\n` +
      (rec.sellerNidOrPassport && rec.sellerNidOrPassport !== 'N/A' ? `NID/Bill Ref: ${rec.sellerNidOrPassport}\n` : '') +
      (rec.purchaseSource ? `${isBn ? 'উৎস:' : 'Source:'} ${rec.purchaseSource}\n` : '') +
      `\n*${isBn ? 'ডিভাইস বিবরণ:' : 'Device Details:'}*\n` +
      `${isBn ? 'মডেল:' : 'Model:'} ${rec.brand} ${rec.model} ${rec.storage || ''} ${rec.color || ''}\n` +
      `IMEI 1: ${rec.imei1}\n` +
      (rec.imei2 ? `IMEI 2: ${rec.imei2}\n` : '') +
      (rec.warranty ? `${isBn ? 'ওয়ারেন্টি:' : 'Warranty:'} ${rec.warranty}\n` : '') +
      (!isNewRec
        ? `${isBn ? 'ব্যাটারি হেলথ:' : 'Battery Health:'} ${rec.condition.batteryHealthPercent ? `${rec.condition.batteryHealthPercent}%` : 'N/A'}\n`
        : `${isBn ? 'অবস্থা:' : 'Condition:'} ${rec.sealedBox ? 'Brand New Sealed Box' : 'Brand New Unboxed'}\n`) +
      `${isBn ? 'ক্রয়মূল্য:' : 'Buy Price:'} ${formatCurrency(rec.buyPrice, settings.currency)}\n` +
      `${isBn ? 'পরিশোধ:' : 'Payment:'} ${rec.paymentStatus} (${rec.paymentMethod})\n\n` +
      `${isBn ? 'ঠিকানা:' : 'Address:'} ${settings.address}\n` +
      `${isBn ? 'যোগাযোগ:' : 'Contact:'} ${settings.phone}`
    );

    const cleanPhone = rec.sellerPhone.replace(/[^0-9]/g, '');
    const url = cleanPhone ? `https://wa.me/${cleanPhone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, '_blank');
  };

  const handlePrintAgreement = (rec: UsedPhonePurchase) => {
    setAgreementPrintRecord(rec);
    setTimeout(() => {
      window.print();
    }, 200);
  };

  const isNewModeForm = phoneCondition === 'new';

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Card */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-emerald-500/10 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex items-center gap-1">
                <Barcode className="w-3.5 h-3.5" /> Full IMEI Tracking
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> Police & Legal Compliant
              </span>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-400/30">
                1-Click Stock Sync
              </span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Smartphone className="w-7 h-7 text-emerald-400" />
              {isBn ? 'নতুন ও পুরাতন মোবাইল ক্রয় (IMEI ট্র্যাকিং)' : 'New & Used Mobile Purchase (IMEI Registry)'}
            </h1>
            <p className="text-sm text-slate-300 mt-1 max-w-xl">
              {isBn
                ? 'নতুন বক্স মোবাইল কিংবা পুরাতন/এক্সচেঞ্জ ফোন IMEI স্ক্যান করে কিনুন — কেনা থেকে বিক্রি ও ওয়ারেন্টি পর্যন্ত সব IMEI ট্র্যাক করুন।'
                : 'Purchase brand new sealed or used mobiles with 15-digit IMEI scanning, instant inventory stock sync, and end-to-end IMEI lifecycle tracking.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onOpenImeiLookup && (
              <button
                type="button"
                onClick={() => onOpenImeiLookup('')}
                className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white font-semibold rounded-xl border border-white/20 flex items-center gap-2 transition-all cursor-pointer text-sm"
              >
                <Search className="w-4 h-4 text-emerald-300" />
                {isBn ? 'IMEI ট্র্যাক করুন' : 'Track Any IMEI'}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenAdd('new')}
              className="px-4 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-semibold rounded-xl shadow-lg shadow-emerald-600/30 flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer text-sm"
            >
              <PlusCircle className="w-4 h-4" />
              {isBn ? '+ নতুন মোবাইল ক্রয়' : '+ Buy New Mobile'}
            </button>
            <button
              type="button"
              onClick={() => handleOpenAdd('used')}
              className="px-4 py-2.5 bg-gradient-to-r from-indigo-500 to-blue-600 hover:from-indigo-600 hover:to-blue-700 text-white font-semibold rounded-xl shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition-all transform active:scale-95 cursor-pointer text-sm"
            >
              <PlusCircle className="w-4 h-4" />
              {isBn ? '+ পুরাতন ফোন ক্রয়' : '+ Buy Used Phone'}
            </button>
          </div>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-slate-800">
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'নতুন মোবাইল ক্রয়' : 'New Mobiles Bought'}</div>
            <div className="text-xl font-bold text-emerald-300 mt-0.5">
              {newPhonesCount} <span className="text-xs font-normal text-slate-400">{isBn ? 'টি' : 'units'}</span>
            </div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'পুরাতন ফোন ক্রয়' : 'Used Phones Bought'}</div>
            <div className="text-xl font-bold text-indigo-300 mt-0.5">
              {usedPhonesCount} <span className="text-xs font-normal text-slate-400">{isBn ? 'টি' : 'units'}</span>
            </div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'মোট ক্রয় ব্যয়' : 'Total Capital Invested'}</div>
            <div className="text-xl font-bold text-white mt-0.5">{formatCurrency(totalSpent, settings.currency)}</div>
          </div>
          <div className="bg-white/5 backdrop-blur-sm rounded-xl p-3 border border-white/10">
            <div className="text-xs text-slate-400">{isBn ? 'ইনভেন্টরিতে স্টক যুক্ত' : 'Synced to Stock'}</div>
            <div className="text-xl font-bold text-emerald-400 mt-0.5">
              {inInventoryCount} <span className="text-xs font-normal text-slate-400">{isBn ? 'টি স্টকে' : 'units'}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col lg:flex-row gap-3 items-center justify-between">
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {/* Condition Filter Pills */}
          <div className="inline-flex rounded-lg bg-slate-100 p-1 border border-slate-200">
            <button
              type="button"
              onClick={() => setFilterCondition('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                filterCondition === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'সব' : 'All'} ({usedPhones.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterCondition('new')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                filterCondition === 'new' ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'নতুন মোবাইল' : 'New Mobiles'} ({newPhonesCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterCondition('used')}
              className={`px-3 py-1.5 rounded-md text-xs font-bold cursor-pointer transition-colors ${
                filterCondition === 'used' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn ? 'পুরাতন ফোন' : 'Used Phones'} ({usedPhonesCount})
            </button>
          </div>

          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={isBn ? 'বিক্রেতা, মডেল বা IMEI খুঁজুন...' : 'Search seller, model or IMEI...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 w-full lg:w-auto overflow-x-auto pb-1 lg:pb-0">
          <select
            value={filterBrand}
            onChange={(e) => setFilterBrand(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">{isBn ? 'সব ব্র্যান্ড' : 'All Brands'}</option>
            {BRAND_PRESETS.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as any)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">{isBn ? 'সব অবস্থা' : 'All Status'}</option>
            <option value="in_stock">{isBn ? 'স্টকে যুক্ত হয়নি' : 'Pending Stock Add'}</option>
            <option value="converted">{isBn ? 'স্টকে যুক্ত হয়েছে' : 'Added in Inventory'}</option>
          </select>
        </div>
      </div>

      {/* Main Records List */}
      {filteredPhones.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center text-slate-500 shadow-sm">
          <Smartphone className="w-16 h-16 text-slate-300 mx-auto mb-3" />
          <h3 className="text-lg font-semibold text-slate-700">
            {isBn ? 'কোনো মোবাইল ক্রয় রেকর্ড পাওয়া যায়নি' : 'No mobile purchase records found'}
          </h3>
          <p className="text-sm text-slate-500 mt-1">
            {isBn
              ? 'নতুন মোবাইল কিনতে "+ নতুন মোবাইল ক্রয়" অথবা পুরাতন ফোনের জন্য "+ পুরাতন ফোন ক্রয়" বাটনে ক্লিক করুন।'
              : 'Click "+ Buy New Mobile" or "+ Buy Used Phone" to record a mobile purchase with IMEI tracking.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPhones.map((rec) => {
            const isNewRec = rec.phoneCondition === 'new';
            const liveStatus = imeiLiveStatusMap.get(rec.imei1.trim().toLowerCase());
            return (
              <div
                key={rec.id}
                className="bg-white rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-all overflow-hidden flex flex-col"
              >
                {/* Card Header */}
                <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span
                        className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${
                          isNewRec
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                            : 'bg-indigo-100 text-indigo-800 border-indigo-200'
                        }`}
                      >
                        {isNewRec ? (isBn ? 'নতুন মোবাইল' : 'NEW MOBILE') : (isBn ? 'পুরাতন ফোন' : 'USED PHONE')}
                      </span>
                      {liveStatus?.status === 'sold' ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                          {isBn ? 'বিক্রি হয়েছে' : 'Sold'} {liveStatus.invoiceId ? `· #${liveStatus.invoiceId}` : ''}
                        </span>
                      ) : liveStatus?.status === 'in_stock' ? (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {isBn ? 'স্টকে আছে' : 'In Stock'}
                        </span>
                      ) : (
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-semibold ${
                            rec.addedToInventory
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {rec.addedToInventory ? (isBn ? 'স্টকে যুক্ত' : 'Synced') : (isBn ? 'অপেক্ষমান' : 'Pending Stock')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 text-base">
                        {rec.brand} {rec.model}
                      </span>
                      {rec.storage && (
                        <span className="text-xs px-2 py-0.5 rounded bg-slate-200 text-slate-700 font-medium">
                          {rec.storage}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
                      <span>IMEI:</span>
                      <span className="font-mono font-bold text-blue-800">{rec.imei1}</span>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="text-base font-bold text-indigo-600">
                      {formatCurrency(rec.buyPrice, settings.currency)}
                    </div>
                    {rec.expectedSellPrice ? (
                      <div className="text-[10px] text-slate-400">
                        Sell: {formatCurrency(rec.expectedSellPrice, settings.currency)}
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-4 space-y-2.5 text-xs flex-1">
                  {/* Seller / Source info */}
                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 space-y-1">
                    <div className="flex items-center justify-between text-slate-600">
                      <span className="flex items-center gap-1 text-slate-700 font-medium">
                        <User className="w-3.5 h-3.5 text-slate-400" /> {rec.sellerName}
                      </span>
                      <span className="flex items-center gap-1 font-mono text-slate-600">
                        <Phone className="w-3 h-3 text-slate-400" /> {rec.sellerPhone}
                      </span>
                    </div>
                    {isNewRec ? (
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/60">
                        <span>{isBn ? 'উৎস:' : 'Source:'}</span>
                        <span className="font-medium text-emerald-700">
                          {rec.purchaseSource || 'Sealed Box'}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/60">
                        <span>NID / CPR:</span>
                        <span className="font-mono text-slate-700 font-medium">{rec.sellerNidOrPassport}</span>
                      </div>
                    )}
                  </div>

                  {/* Condition & Warranty tags */}
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {rec.warranty && (
                      <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[11px] font-semibold">
                        🛡️ {rec.warranty}
                      </span>
                    )}
                    {isNewRec ? (
                      <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded text-[11px]">
                        {rec.sealedBox ? '✨ Brand New Sealed' : '📦 Brand New Unboxed'}
                      </span>
                    ) : (
                      <>
                        {rec.condition?.batteryHealthPercent && (
                          <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[11px] font-medium">
                            🔋 {rec.condition.batteryHealthPercent}%
                          </span>
                        )}
                        {rec.condition?.icloudOrGoogleSignedOut ? (
                          <span className="px-2 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 rounded text-[11px]">
                            🔒 iCloud/Google Off
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-[11px] font-bold">
                            ⚠️ Lock Pending
                          </span>
                        )}
                      </>
                    )}
                    {rec.condition?.boxIncluded && (
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-[11px]">
                        📦 Box
                      </span>
                    )}
                  </div>

                  <div className="text-[11px] text-slate-400 flex items-center justify-between pt-1">
                    <span>{formatDate(rec.date)}</span>
                    <span>ID: {rec.id}</span>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="p-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setViewingRecord(rec)}
                      title={isBn ? 'বিস্তারিত দেখুন' : 'View Details'}
                      className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-white rounded border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
                    >
                      <Eye className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handlePrintAgreement(rec)}
                      title={isBn ? 'রসিদ প্রিন্ট' : 'Print Slip'}
                      className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-white rounded border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleShareWhatsApp(rec)}
                      title={isBn ? 'হোয়াটসঅ্যাপে পাঠান' : 'Share to WhatsApp'}
                      className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded border border-transparent hover:border-emerald-200 transition-colors cursor-pointer"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleOpenEdit(rec)}
                      title={isBn ? 'এডিট করুন' : 'Edit'}
                      className="p-1.5 text-slate-600 hover:text-indigo-600 hover:bg-white rounded border border-transparent hover:border-slate-200 transition-colors cursor-pointer"
                    >
                      <Edit className="w-4 h-4" />
                    </button>
                    {canDeleteRecords && (
                      <button
                        onClick={async () => {
                          const confirmed = await rsConfirm(
                            isBn ? 'আপনি কি নিশ্চিত এই রেকর্ডটি মুছে ফেলতে চান?' : 'Delete this record?',
                            'Delete Phone Purchase Record',
                            true
                          );
                          if (confirmed) {
                            onDeleteUsedPhone(rec.id);
                          }
                        }}
                        title={isBn ? 'মুছে ফেলুন' : 'Delete'}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded border border-transparent hover:border-rose-200 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {onOpenImeiLookup && (
                      <button
                        type="button"
                        onClick={() => onOpenImeiLookup(rec.imei1)}
                        className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer"
                        title="Track full IMEI lifecycle"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>{isBn ? 'ট্র্যাক' : 'Track'}</span>
                      </button>
                    )}
                    {!rec.addedToInventory && (
                      <button
                        onClick={() => handleManualAddStock(rec)}
                        className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-xs font-semibold flex items-center gap-1 shadow-sm transition-all cursor-pointer"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        {isBn ? '+স্টকে যোগ' : '+Stock'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ADD / EDIT MODAL */}
      {isFormOpen && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden my-6 border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="bg-slate-900 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-emerald-400" />
                  {editingRecord
                    ? isNewModeForm
                      ? (isBn ? 'নতুন মোবাইল ক্রয় এডিট' : 'Edit New Mobile Purchase')
                      : (isBn ? 'পুরাতন ফোন ক্রয় এডিট' : 'Edit Used Phone Record')
                    : isNewModeForm
                    ? (isBn ? 'নতুন মোবাইল ক্রয় ও IMEI রেজিস্ট্রি' : 'Buy Brand New Mobile (IMEI Tracked)')
                    : (isBn ? 'পুরাতন ফোন ক্রয় ও চুক্তিপত্র তৈরি' : 'Buy Used / Trade-In Phone')}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  {isNewModeForm
                    ? (isBn ? '১৫-ডিজিটের IMEI স্ক্যান করে নতুন মোবাইল স্টকে যুক্ত ও ট্র্যাক করুন।' : 'Scan 15-digit IMEI to sync new phone into stock & track full history.')
                    : (isBn ? 'বিক্রেতার বৈধ পরিচয় ও ফোনের আইএমইআই সংরক্ষণ বাধ্যতামূলক।' : 'Recording seller verification and IMEI is mandatory.')}
                </p>
              </div>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body Form */}
            <form onSubmit={handleSave} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Condition Switcher (New vs Used) */}
              <div className="bg-slate-100 p-1.5 rounded-xl border border-slate-200 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPhoneCondition('new');
                    if (!purchaseSource) setPurchaseSource('Sealed Box / Walk-in');
                    setSealedBox(true);
                    setChargerIncluded(true);
                  }}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    isNewModeForm
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isBn ? 'নতুন মোবাইল (Brand New Mobile)' : 'Brand New Mobile (IMEI)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPhoneCondition('used')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    !isNewModeForm
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{isBn ? 'পুরাতন / এক্সচেঞ্জ ফোন (Used)' : 'Used / Trade-In Phone'}</span>
                </button>
              </div>

              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2.5 text-xs text-rose-700">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span className="font-semibold">{formError}</span>
                </div>
              )}

              {/* SECTION 1: Seller / Source Verification */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  {isNewModeForm
                    ? (isBn ? '১. বিক্রেতা / ডিলার ও উৎসের তথ্য' : '1. Supplier / Walk-In Source Details')
                    : (isBn ? '১. বিক্রেতার জাতীয় পরিচয় ও তথ্য' : '1. Seller Details & Verification')}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isNewModeForm
                        ? (isBn ? 'বিক্রেতা / ডিলারের নাম *' : 'Seller / Dealer Name *')
                        : (isBn ? 'বিক্রেতার নাম *' : 'Seller Name *')}
                    </label>
                    <input
                      type="text"
                      required
                      value={sellerName}
                      onChange={(e) => setSellerName(e.target.value)}
                      placeholder={isNewModeForm ? 'e.g. Al-Manama Telecom / Walk-in' : 'e.g. Tariq Rahman / John Doe'}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'মোবাইল নম্বর *' : 'Phone Number *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={sellerPhone}
                      onChange={(e) => setSellerPhone(e.target.value)}
                      placeholder="e.g. 33000000"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isNewModeForm
                        ? (isBn ? 'বিল নং / NID / রেফারেন্স (ঐচ্ছিক)' : 'Bill No / CPR / Ref (Optional)')
                        : (isBn ? 'NID / CPR / পাসপোর্ট নম্বর *' : 'NID / CPR / Passport *')}
                    </label>
                    <input
                      type="text"
                      required={!isNewModeForm}
                      value={sellerNidOrPassport}
                      onChange={(e) => setSellerNidOrPassport(e.target.value)}
                      placeholder={isNewModeForm ? 'Optional bill ref or CPR' : 'e.g. 19941234567890'}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {isNewModeForm && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {isBn ? 'ফোনের উৎস / ক্রয়ের ধরণ' : 'Purchase Source / Type'}
                      </label>
                      <select
                        value={purchaseSource}
                        onChange={(e) => setPurchaseSource(e.target.value)}
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                      >
                        {NEW_PURCHASE_SOURCES.map((src) => (
                          <option key={src} value={src}>{src}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className={isNewModeForm ? '' : 'sm:col-span-2'}>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'ঠিকানা / নোট (ঐচ্ছিক)' : 'Seller Address (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={sellerAddress}
                      onChange={(e) => setSellerAddress(e.target.value)}
                      placeholder={isBn ? 'e.g. রোড ২, মানামা' : 'e.g. Road 2, Block 304, Manama'}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 2: Device Information + Camera IMEI Scan */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <Smartphone className="w-4 h-4 text-indigo-600" />
                  {isBn ? '২. মোবাইল ডিভাইস ও IMEI নম্বর' : '2. Phone Details & IMEI Numbers'}
                </h4>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'ব্র্যান্ড *' : 'Brand *'}
                    </label>
                    <select
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    >
                      {BRAND_PRESETS.map((b) => (
                        <option key={b} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'মডেল *' : 'Model *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="e.g. iPhone 16 Pro Max"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'স্টোরেজ' : 'Storage'}
                    </label>
                    <select
                      value={storage}
                      onChange={(e) => setStorage(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    >
                      {STORAGE_PRESETS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'কালার / রঙ' : 'Color'}
                    </label>
                    <input
                      type="text"
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      placeholder="e.g. Desert Titanium"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'প্রাথমিক IMEI 1 (১৫ ডিজিট) *' : 'Primary IMEI 1 (15 digits) *'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        required
                        value={imei1}
                        onChange={(e) => setImei1(e.target.value.replace(/[^0-9]/g, ''))}
                        maxLength={15}
                        placeholder="358912345678901"
                        className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setScanTargetField('imei1')}
                        className="px-2.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        title="Scan IMEI 1 using Camera"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{isBn ? 'স্ক্যান' : 'Scan'}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'IMEI 2 (ঐচ্ছিক)' : 'Secondary IMEI 2 (Optional)'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={imei2}
                        onChange={(e) => setImei2(e.target.value.replace(/[^0-9]/g, ''))}
                        maxLength={15}
                        placeholder="358912345678902"
                        className="flex-1 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setScanTargetField('imei2')}
                        className="px-2.5 py-2 bg-slate-700 hover:bg-slate-800 text-white rounded-lg text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                        title="Scan IMEI 2 using Camera"
                      >
                        <Camera className="w-4 h-4" />
                        <span>{isBn ? 'স্ক্যান' : 'Scan'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Optional Warranty (NO auto-warranty) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {isBn ? 'ওয়ারেন্টি তথ্য (ঐচ্ছিক — ফাঁকা রাখলে কোন ওয়ারেন্টি যুক্ত হবে না)' : 'Warranty Info (Optional — leave blank for No Warranty)'}
                  </label>
                  <input
                    type="text"
                    value={warranty}
                    onChange={(e) => setWarranty(e.target.value)}
                    placeholder={isBn ? 'যেমন: 1 Year Official Warranty (ফাঁকা রাখতে পারেন)' : 'e.g. 1 Year Apple Official Warranty (leave blank if none)'}
                    className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* SECTION 3: Device Checklist (Adapts for New Mobile vs Used Phone) */}
              {isNewModeForm ? (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {isBn ? '৩. নতুন বক্স ও আসল যাচাই চেকলিস্ট' : '3. New Box & Authenticity Checklist'}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sealedBox}
                        onChange={(e) => setSealedBox(e.target.checked)}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>{isBn ? 'ফ্যাক্টরি সিলড প্যাক বক্স (Brand New Sealed)' : 'Factory Sealed Pack Box (Unopened)'}</span>
                    </label>
                    <label className="flex items-center gap-2 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs font-bold text-blue-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={icloudOrGoogleSignedOut}
                        onChange={(e) => setIcloudOrGoogleSignedOut(e.target.checked)}
                        className="rounded text-blue-600 focus:ring-blue-500"
                      />
                      <span>{isBn ? '🔒 iCloud / MDM লক মুক্ত ও জেনুইন' : '🔒 iCloud / Carrier / MDM Clean'}</span>
                    </label>
                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={chargerIncluded}
                        onChange={(e) => setChargerIncluded(e.target.checked)}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>{isBn ? 'অরিজিনাল বক্স ও ক্যাবল/চার্জার আছে' : 'Original Box & Cable Included'}</span>
                    </label>
                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={originalMemoIncluded}
                        onChange={(e) => setOriginalMemoIncluded(e.target.checked)}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>{isBn ? 'আসল ক্রয় রসিদ / ওয়ারেন্টি কার্ড আছে' : 'Original Receipt / Warranty Card'}</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {isBn ? '৩. অবস্থা ও সিকিউরিটি চেকলিস্ট (Inspection & Security)' : '3. Security & Physical Checklist'}
                  </h4>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={displayOriginal}
                        onChange={(e) => setDisplayOriginal(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{isBn ? 'ডিসপ্লে অরিজিনাল' : 'Original Display'}</span>
                    </label>

                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={touchWorking}
                        onChange={(e) => setTouchWorking(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{isBn ? 'টাচ ঠিক আছে' : 'Touch Working'}</span>
                    </label>

                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={faceOrFingerprintWorking}
                        onChange={(e) => setFaceOrFingerprintWorking(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{isBn ? 'FaceID / ফিঙ্গার ঠিক' : 'Face / Touch ID OK'}</span>
                    </label>

                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cameraWorking}
                        onChange={(e) => setCameraWorking(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{isBn ? 'ক্যামেরা সম্পূর্ণ ঠিক' : 'Camera OK'}</span>
                    </label>

                    <label className="flex items-center gap-2 p-2.5 bg-blue-50 border border-blue-200 rounded-lg text-xs font-bold text-blue-900 cursor-pointer sm:col-span-2">
                      <input
                        type="checkbox"
                        checked={icloudOrGoogleSignedOut}
                        onChange={(e) => setIcloudOrGoogleSignedOut(e.target.checked)}
                        className="rounded text-blue-600 focus:ring-blue-500"
                      />
                      <span>{isBn ? '🔒 iCloud / Google অ্যাকাউন্ট রিমুভ ও রিসেট করা হয়েছে' : '🔒 iCloud / Google Signed Out & Reset'}</span>
                    </label>

                    <div className="flex items-center gap-2 p-1.5 bg-white border border-slate-200 rounded-lg">
                      <span className="text-xs font-semibold text-slate-700 pl-1">{isBn ? 'ব্যাটারি:' : 'Battery:'}</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={batteryHealth}
                        onChange={(e) => setBatteryHealth(e.target.value === '' ? '' : Number(e.target.value))}
                        placeholder="85"
                        className="w-16 px-2 py-1 border border-slate-200 rounded text-xs font-mono text-center"
                      />
                      <span className="text-xs text-slate-500">%</span>
                    </div>

                    <label className="flex items-center gap-2 p-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={boxIncluded}
                        onChange={(e) => setBoxIncluded(e.target.checked)}
                        className="rounded text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>{isBn ? 'অরিজিনাল বক্স আছে' : 'Box Included'}</span>
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-3 pt-1">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={chargerIncluded}
                        onChange={(e) => setChargerIncluded(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>{isBn ? 'চার্জার দেওয়া হয়েছে' : 'Original Charger'}</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={originalMemoIncluded}
                        onChange={(e) => setOriginalMemoIncluded(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>{isBn ? 'আগের ক্যাশ মেমো / রসিদ আছে' : 'Original Cash Memo'}</span>
                    </label>
                  </div>
                </div>
              )}

              {/* SECTION 4: Financials & Pricing */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  {isBn ? '৪. ক্রয়মূল্য ও পেমেন্ট (Financials & Payment)' : '4. Pricing & Payment'}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? `কেনা দাম (${settings.currency}) *` : `Buy Price (${settings.currency}) *`}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      required
                      min={0}
                      value={buyPrice}
                      onChange={(e) => setBuyPrice(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="0.000"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm font-bold text-indigo-600 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? `বিক্রয়মূল্য (${settings.currency})` : `Selling Price (${settings.currency})`}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      value={expectedSellPrice}
                      onChange={(e) => setExpectedSellPrice(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="e.g. 15% Profit"
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'পেমেন্ট মাধ্যম' : 'Payment Method'}
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    >
                      <option value="Cash">{isBn ? 'কাউন্টার ক্যাশ' : 'Cash'}</option>
                      <option value="BenefitPay">BenefitPay</option>
                      <option value="Bank Transfer">{isBn ? 'ব্যাংক ট্রান্সফার' : 'Bank Transfer'}</option>
                      <option value="Card">{isBn ? 'কার্ড' : 'Card'}</option>
                      <option value="Online">{isBn ? 'নতুন ফোনে এক্সচেঞ্জ' : 'Exchange Discount'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? 'পরিশোধ অবস্থা' : 'Payment Status'}
                    </label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value as any)}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    >
                      <option value="Paid">{isBn ? 'সম্পূর্ণ পরিশোধিত' : 'Paid'}</option>
                      <option value="Partial">{isBn ? 'আংশিক পরিশোধ' : 'Partial'}</option>
                      <option value="Due">{isBn ? 'বকেয়া আছে' : 'Due'}</option>
                    </select>
                  </div>
                </div>

                {paymentStatus !== 'Due' && isBankLinkedPaymentMethod(paymentMethod) && (
                  <BankRoutingSelector
                    paymentMethod={paymentMethod}
                    bankAccounts={bankAccounts}
                    selectedBankId={selectedBankAccountId}
                    onSelectBankId={setSelectedBankAccountId}
                    language={language}
                    compact
                  />
                )}

                {paymentStatus !== 'Paid' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {isBn ? `প্রদত্ত অর্থ (${settings.currency})` : `Paid Amount (${settings.currency})`}
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      value={paidAmount}
                      onChange={(e) => setPaidAmount(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="0.000"
                      className="w-48 px-3 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Automatic Add To Inventory Checkbox */}
              {!editingRecord?.addedToInventory && (
                <div className="bg-emerald-50 p-3.5 rounded-xl border border-emerald-200 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <PackagePlus className="w-5 h-5 text-emerald-600" />
                    <div>
                      <div className="text-sm font-bold text-emerald-900">
                        {isBn ? 'স্বয়ংক্রিয়ভাবে ইনভেন্টরি স্টকে যুক্ত করুন' : 'Automatically add to Inventory Stock'}
                      </div>
                      <div className="text-xs text-emerald-700">
                        {isNewModeForm
                          ? (isBn
                              ? 'সেভ করার সাথে সাথে ফোনটি "Smartphones" ক্যাটাগরিতে ([Used] ছাড়া) ১টি স্টক হিসেবে যুক্ত হবে ও IMEI সহ POS-এ বিক্রি করা যাবে।'
                              : 'Creates 1 unit under Smartphones (without [Used] tag) with its IMEI ready for POS sale & tracking.')
                          : (isBn
                              ? 'সেভ করার সাথে সাথে পণ্যটি "Smartphones" ক্যাটাগরিতে ১টি স্টক হিসেবে যুক্ত হবে ও POS-এ বিক্রি করা যাবে।'
                              : 'Creates 1 unit in inventory under Smartphones with its IMEI ready for sale in POS.')}
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoAddToInventory}
                    onChange={(e) => setAutoAddToInventory(e.target.checked)}
                    className="w-5 h-5 text-emerald-600 rounded focus:ring-emerald-500"
                  />
                </div>
              )}

              {/* Legal Declaration Box (Shown cleanly for Used Phone or optional confirmation) */}
              {!isNewModeForm && (
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5 text-amber-800">
                    <ShieldCheck className="w-4 h-4 text-amber-700" />
                    {isBn ? 'বিক্রেতার আইনগত প্রত্যয়নপত্র:' : 'Legal Anti-Theft Declaration:'}
                  </div>
                  <p className="text-[11px] leading-relaxed italic text-amber-800">
                    {isBn
                      ? '"আমি সজ্ঞানে ঘোষণা করিতেছি যে, উল্লেখিত মোবাইল ফোনটি সম্পূর্ণ আমার নিজস্ব ও বৈধ। ইহা কোনো চোরাই, অবৈধ বা অপরাধমূলক কার্যক্রমের সাথে যুক্ত নহে। ভবিষ্যতে এই ফোন সংক্রান্ত কোনো আইনগত জটিলতা দেখা দিলে আমি ব্যক্তিগতভাবে আইন ও পুলিশ প্রশাসনের নিকট সম্পূর্ণ দায়ী থাকিব।"'
                      : '"I solemnly declare that this mobile phone belongs legally to me and is not stolen or associated with illegal activities. I bear full legal responsibility."'}
                  </p>
                </div>
              )}

              {/* Modal Buttons */}
              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className={`px-6 py-2 text-white text-sm font-semibold rounded-lg shadow-md hover:shadow-lg transition-all cursor-pointer ${
                    isNewModeForm ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {editingRecord
                    ? (isBn ? 'আপডেট করুন' : 'Update Record')
                    : isNewModeForm
                    ? (isBn ? 'নতুন মোবাইল সংরক্ষণ করুন' : 'Save New Mobile & Sync Stock')
                    : (isBn ? 'ক্রয় সংরক্ষণ করুন' : 'Save Used Phone Purchase')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Camera Scanner Modal for IMEI 1 / IMEI 2 */}
      <CameraBarcodeScannerModal
        isOpen={scanTargetField !== null}
        onClose={() => setScanTargetField(null)}
        onScanSuccess={(scanned) => {
          const digitsOnly = scanned.replace(/[^0-9]/g, '') || scanned.trim();
          if (scanTargetField === 'imei1') {
            setImei1(digitsOnly.slice(0, 15));
          } else if (scanTargetField === 'imei2') {
            setImei2(digitsOnly.slice(0, 15));
          }
          setScanTargetField(null);
        }}
        title={scanTargetField === 'imei2' ? 'Scan IMEI 2 Barcode' : 'Scan IMEI 1 Barcode'}
        subtitle="Point camera at the 15-digit IMEI barcode on the phone box or screen"
        autoCloseOnSuccess={true}
        language={language}
      />

      {/* VIEW DETAILS MODAL */}
      {viewingRecord && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 overflow-y-auto overflow-x-hidden">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl p-6 border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">
                    {viewingRecord.brand} {viewingRecord.model}
                  </h3>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                      viewingRecord.phoneCondition === 'new'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-indigo-100 text-indigo-800'
                    }`}
                  >
                    {viewingRecord.phoneCondition === 'new' ? 'New Mobile' : 'Used Phone'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setViewingRecord(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 space-y-1 text-xs">
                <div className="font-bold text-slate-700">
                  {viewingRecord.phoneCondition === 'new'
                    ? (isBn ? 'সাপ্লায়ার / বিক্রেতার বিবরণ:' : 'Supplier / Seller Details:')
                    : (isBn ? 'বিক্রেতার বিবরণ:' : 'Seller Details:')}
                </div>
                <div>{isBn ? 'নাম:' : 'Name:'} <span className="font-medium text-slate-900">{viewingRecord.sellerName}</span></div>
                <div>{isBn ? 'মোবাইল:' : 'Phone:'} <span className="font-mono text-slate-900">{viewingRecord.sellerPhone}</span></div>
                {viewingRecord.purchaseSource && (
                  <div>{isBn ? 'উৎস:' : 'Source:'} <span className="font-semibold text-emerald-700">{viewingRecord.purchaseSource}</span></div>
                )}
                {viewingRecord.sellerNidOrPassport && viewingRecord.sellerNidOrPassport !== 'N/A' && (
                  <div>NID / Bill Ref: <span className="font-mono text-slate-900 font-bold">{viewingRecord.sellerNidOrPassport}</span></div>
                )}
                {viewingRecord.sellerAddress && <div>{isBn ? 'ঠিকানা:' : 'Address:'} <span className="text-slate-700">{viewingRecord.sellerAddress}</span></div>}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 bg-slate-50 rounded-lg">
                  <span className="text-slate-500">IMEI 1:</span>
                  <div className="font-mono font-bold text-slate-800">{viewingRecord.imei1}</div>
                </div>
                {viewingRecord.imei2 && (
                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <span className="text-slate-500">IMEI 2:</span>
                    <div className="font-mono font-bold text-slate-800">{viewingRecord.imei2}</div>
                  </div>
                )}
                <div className="p-2.5 bg-slate-50 rounded-lg">
                  <span className="text-slate-500">{isBn ? 'ক্রয়মূল্য:' : 'Buy Price:'}</span>
                  <div className="font-bold text-indigo-600">{formatCurrency(viewingRecord.buyPrice, settings.currency)}</div>
                </div>
                {viewingRecord.warranty ? (
                  <div className="p-2.5 bg-emerald-50 rounded-lg">
                    <span className="text-emerald-700">{isBn ? 'ওয়ারেন্টি:' : 'Warranty:'}</span>
                    <div className="font-bold text-emerald-800">{viewingRecord.warranty}</div>
                  </div>
                ) : (
                  <div className="p-2.5 bg-slate-50 rounded-lg">
                    <span className="text-slate-500">{isBn ? 'ব্যাটারি হেলথ:' : 'Battery Health:'}</span>
                    <div className="font-bold text-emerald-600">
                      {viewingRecord.condition?.batteryHealthPercent ? `${viewingRecord.condition.batteryHealthPercent}%` : 'N/A'}
                    </div>
                  </div>
                )}
              </div>

              <div className="text-xs text-slate-600 space-y-1">
                <div>iCloud / Google Lock: <span className="font-semibold text-blue-600">{viewingRecord.condition?.icloudOrGoogleSignedOut ? 'Signed Out (Clean)' : 'Pending'}</span></div>
                {viewingRecord.phoneCondition !== 'new' && (
                  <div>Display: <span className="font-semibold">{viewingRecord.condition?.displayOriginal ? 'Original' : 'Replaced/Aftermarket'}</span></div>
                )}
                <div>Accessories: <span className="font-semibold">{viewingRecord.condition?.boxIncluded ? 'Box ' : ''}{viewingRecord.condition?.chargerIncluded ? 'Charger ' : ''}{viewingRecord.condition?.originalMemoIncluded ? 'Memo/Receipt' : ''}</span></div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              {onOpenImeiLookup && (
                <button
                  type="button"
                  onClick={() => {
                    const im = viewingRecord.imei1;
                    setViewingRecord(null);
                    onOpenImeiLookup(im);
                  }}
                  className="px-4 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  {isBn ? 'IMEI ইতিহাস দেখুন' : 'Track IMEI History'}
                </button>
              )}
              <button
                onClick={() => {
                  handlePrintAgreement(viewingRecord);
                }}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                {isBn ? 'রসিদ প্রিন্ট' : 'Print Slip'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINTABLE PURCHASE & IMEI SLIP (Rendered for window.print()) */}
      {agreementPrintRecord && (
        <div className="print-only hidden p-8 max-w-3xl mx-auto text-slate-900 bg-white">
          {/* Shop Header */}
          <div className="text-center border-b-2 border-slate-900 pb-4 mb-4">
            <h1 className="text-2xl font-black uppercase tracking-wide">{settings.shopName}</h1>
            <p className="text-xs text-slate-600 mt-1">{settings.address} | Phone: {settings.phone}</p>
            {settings.crNumber && <p className="text-xs text-slate-600">CR / Reg No: {settings.crNumber}</p>}
            <div className="inline-block px-4 py-1 bg-slate-900 text-white text-xs font-bold uppercase tracking-widest mt-2 rounded">
              {agreementPrintRecord.phoneCondition === 'new'
                ? (isBn ? 'নতুন মোবাইল ক্রয় ও IMEI রেজিস্ট্রি রসিদ' : 'NEW MOBILE PURCHASE & IMEI SLIP')
                : (isBn ? 'পুরাতন মোবাইল ক্রয় চুক্তিপত্র ও রসিদ' : 'USED PHONE PURCHASE AGREEMENT & SLIP')}
            </div>
          </div>

          <div className="flex justify-between text-xs mb-4">
            <div><strong>{isBn ? 'রসিদ নং:' : 'Slip No:'}</strong> #{agreementPrintRecord.id}</div>
            <div><strong>{isBn ? 'তারিখ:' : 'Date:'}</strong> {formatDate(agreementPrintRecord.date)}</div>
          </div>

          {/* Seller / Source Information Table */}
          <div className="border border-slate-300 rounded p-3 mb-4 bg-slate-50 text-xs space-y-1.5">
            <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1">
              {agreementPrintRecord.phoneCondition === 'new'
                ? (isBn ? '১. সাপ্লায়ার / বিক্রেতার বিবরণ' : '1. Supplier / Seller Information')
                : (isBn ? '১. বিক্রেতার ব্যক্তিগত বিবরণ' : '1. Seller Information')}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div><strong>{isBn ? 'নাম:' : 'Name:'}</strong> {agreementPrintRecord.sellerName}</div>
              <div><strong>{isBn ? 'মোবাইল নম্বর:' : 'Phone Number:'}</strong> {agreementPrintRecord.sellerPhone}</div>
              {agreementPrintRecord.purchaseSource && (
                <div><strong>{isBn ? 'ক্রয়ের উৎস:' : 'Source:'}</strong> {agreementPrintRecord.purchaseSource}</div>
              )}
              {agreementPrintRecord.sellerNidOrPassport && agreementPrintRecord.sellerNidOrPassport !== 'N/A' && (
                <div><strong>NID / Bill Ref:</strong> <span className="font-mono font-bold">{agreementPrintRecord.sellerNidOrPassport}</span></div>
              )}
              <div><strong>{isBn ? 'ঠিকানা:' : 'Address:'}</strong> {agreementPrintRecord.sellerAddress || 'N/A'}</div>
            </div>
          </div>

          {/* Device Information Table */}
          <div className="border border-slate-300 rounded p-3 mb-4 bg-slate-50 text-xs space-y-1.5">
            <div className="font-bold text-slate-800 uppercase tracking-wider text-[11px] border-b border-slate-200 pb-1">
              {isBn ? '২. ক্রয়কৃত মোবাইল ডিভাইস ও IMEI বিবরণ' : '2. Device & IMEI Details'}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div><strong>{isBn ? 'ব্র্যান্ড ও মডেল:' : 'Brand & Model:'}</strong> {agreementPrintRecord.brand} {agreementPrintRecord.model}</div>
              <div><strong>{isBn ? 'স্টোরেজ ও রঙ:' : 'Storage & Color:'}</strong> {agreementPrintRecord.storage || 'N/A'} | {agreementPrintRecord.color || 'N/A'}</div>
              <div><strong>IMEI 1:</strong> <span className="font-mono font-bold">{agreementPrintRecord.imei1}</span></div>
              {agreementPrintRecord.imei2 && <div><strong>IMEI 2:</strong> <span className="font-mono">{agreementPrintRecord.imei2}</span></div>}
              {agreementPrintRecord.warranty && (
                <div><strong>{isBn ? 'ওয়ারেন্টি:' : 'Warranty:'}</strong> {agreementPrintRecord.warranty}</div>
              )}
              <div>
                <strong>{isBn ? 'অবস্থা:' : 'Condition:'}</strong>{' '}
                {agreementPrintRecord.phoneCondition === 'new'
                  ? (agreementPrintRecord.sealedBox ? 'Brand New Sealed Box' : 'Brand New Unboxed')
                  : `Used (${agreementPrintRecord.condition?.batteryHealthPercent ? `${agreementPrintRecord.condition.batteryHealthPercent}% Battery` : 'Tested'})`}
              </div>
              <div><strong>{isBn ? 'ক্রয়মূল্য:' : 'Buy Price:'}</strong> <span className="font-bold text-sm">{formatCurrency(agreementPrintRecord.buyPrice, settings.currency)}</span></div>
              <div><strong>{isBn ? 'পরিশোধ মাধ্যম:' : 'Payment Method:'}</strong> {agreementPrintRecord.paymentMethod} ({agreementPrintRecord.paymentStatus})</div>
            </div>
          </div>

          {/* Declaration Box */}
          {agreementPrintRecord.phoneCondition !== 'new' && (
            <div className="border-2 border-slate-800 rounded p-3 mb-6 text-xs text-slate-800 bg-slate-50 space-y-1.5">
              <div className="font-black uppercase tracking-wider text-[11px]">
                {isBn
                  ? 'বিক্রেতার আইনগত প্রত্যয়ন ও পুলিশ কমপ্লায়েন্স অঙ্গীকারনামা:'
                  : 'Seller Legal Anti-Theft & Law Enforcement Compliance Declaration:'}
              </div>
              <p className="text-[11px] leading-relaxed text-justify">
                {isBn
                  ? `"আমি সজ্ঞানে ও স্বেচ্ছায় প্রত্যয়ন করিতেছি যে, উল্লেখিত মোবাইল ফোনটি সম্পূর্ণ আমার নিজস্ব কেনা ও বৈধ সম্পত্তি। ইহা কোনো চোরাই, ছিনতাইকৃত বা কোনো অপরাধের সাথে সংশ্লিষ্ট নহে। উক্ত ফোনের সমস্ত পূর্ববর্তী অ্যাকাউন্ট (iCloud/Google) আমি নিজ দায়িত্বে অপসারন করিয়াছি। পরবর্তীতে উল্লেখিত ফোন বা এর IMEI সংক্রান্ত যেকোনো ফৌজদারি, দেওয়ানি বা পুলিশি আইনগত জটিলতা দেখা দিলে উহার সম্পূর্ণ দায়িত্ব এককভাবে আমার নিজের ওপর বর্তাবে এবং ${settings.shopName} কর্তৃপক্ষ সম্পূর্ণ দায়মুক্ত থাকিবে।"`
                  : `"I hereby willfully and consciously declare that the described mobile phone is solely my legal and legitimate personal property. It is not stolen, snatched, or involved in any criminal activity. All linked accounts (iCloud / Google) have been removed by me. Should any legal, criminal, or law enforcement dispute arise concerning this phone or its IMEI, full responsibility rests solely with me, and ${settings.shopName} shall remain completely exempt and indemnified from all liabilities."`}
              </p>
            </div>
          )}

          {/* Signatures */}
          <div className="grid grid-cols-2 gap-12 pt-10 text-center text-xs">
            <div>
              <div className="border-t-2 border-slate-800 pt-2 font-bold">
                {isBn ? 'বিক্রেতা / সাপ্লায়ার স্বাক্ষর' : 'Seller / Supplier Signature'}
              </div>
              <div className="text-[10px] text-slate-500">{isBn ? 'নাম:' : 'Name:'} {agreementPrintRecord.sellerName}</div>
            </div>
            <div>
              <div className="border-t-2 border-slate-800 pt-2 font-bold">
                {isBn ? 'ক্রেতা / শপ সিল ও স্বাক্ষর' : 'Buyer / Shop Stamp & Authorized Signature'}
              </div>
              <div className="text-[10px] text-slate-500">{isBn ? 'অনুমোদিত প্রতিনিধি' : 'Authorized Representative'}, {settings.shopName}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
