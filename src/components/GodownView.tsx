import React, { useMemo, useState } from 'react';
import {
  Warehouse,
  ArrowLeftRight,
  ArrowRight,
  Package,
  Plus,
  Edit2,
  Trash2,
  Search,
  Download,
  FileSpreadsheet,
  MapPin,
  Phone,
  User,
  CheckCircle2,
  AlertTriangle,
  Camera,
  X,
  Building2,
  History,
  Lock,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AppTab,
  Godown,
  InventoryItem,
  ShopSettings,
  StockTransferRecord,
} from '../types';
import { formatCurrency, formatDateTime, sanitizePdfText } from '../utils/helpers';
import { formatLocalDateIso } from '../utils/calculations';
import { exportWorkbookToExcel } from '../utils/excelExport';
import { Language } from '../utils/i18n';
import {
  MAIN_SHOWROOM_ID,
  MAIN_SHOWROOM_LABEL,
  generateNextGodownId,
  getItemGodownTotal,
  getItemLocationImeis,
  getItemLocationQty,
  getItemMainShowroomQty,
  getLocationLabel,
} from '../utils/godowns';
import { rsAlert, rsConfirm } from './RSDialog';
import { CameraBarcodeScannerModal } from './CameraBarcodeScannerModal';

interface GodownViewProps {
  inventory: InventoryItem[];
  godowns: Godown[];
  stockTransfers: StockTransferRecord[];
  settings: ShopSettings;
  language: Language;
  currentUserName?: string;
  canDeleteRecords?: boolean;
  canEditStock?: boolean;
  canViewProfitCost?: boolean;
  onSaveGodown: (godown: Godown) => Promise<void> | void;
  onDeleteGodown: (godownId: string) => Promise<void> | void;
  onExecuteStockTransfer: (params: {
    productId: string;
    fromLocationId: string;
    toLocationId: string;
    quantity: number;
    imeis?: string[];
    notes?: string;
    transferredBy?: string;
  }) => Promise<boolean> | boolean;
  onDeleteStockTransfer?: (transferId: string) => Promise<void> | void;
  onNavigateTab?: (tab: AppTab) => void;
}

export const GodownView: React.FC<GodownViewProps> = ({
  inventory,
  godowns,
  stockTransfers,
  settings,
  language,
  currentUserName = 'Admin',
  canDeleteRecords = true,
  canEditStock = true,
  canViewProfitCost = true,
  onSaveGodown,
  onDeleteGodown,
  onExecuteStockTransfer,
  onDeleteStockTransfer,
  onNavigateTab,
}) => {
  const isBn = language === 'bn';
  const cur = settings.currency || 'BHD';

  const [activeSubTab, setActiveSubTab] = useState<'stock' | 'transfer' | 'manage'>('stock');

  // Stock Matrix Filters
  const [stockSearch, setStockSearch] = useState('');
  const [locationFilter, setLocationFilter] = useState<string>('all');

  // Transfer History Search & Filter
  const [transferSearch, setTransferSearch] = useState('');
  const [transferTypeFilter, setTransferTypeFilter] = useState<
    'all' | 'main_to_godown' | 'godown_to_main' | 'godown_to_godown' | 'purchase_split'
  >('all');

  // Stock Transfer Form State
  const [transferProductId, setTransferProductId] = useState<string>('');
  const [transferProductSearch, setTransferProductSearch] = useState<string>('');
  const [fromLocationId, setFromLocationId] = useState<string>(MAIN_SHOWROOM_ID);
  const [toLocationId, setToLocationId] = useState<string>(() => godowns.find((g) => g.status === 'active')?.id || '');
  const [transferQty, setTransferQty] = useState<number>(1);
  const [selectedImeis, setSelectedImeis] = useState<string[]>([]);
  const [transferNotes, setTransferNotes] = useState<string>('');
  const [isTransferring, setIsTransferring] = useState<boolean>(false);
  const [isTransferCameraOpen, setIsTransferCameraOpen] = useState<boolean>(false);

  // Godown Create / Edit Modal
  const [isGodownModalOpen, setIsGodownModalOpen] = useState(false);
  const [editingGodown, setEditingGodown] = useState<Godown | null>(null);
  const [gName, setGName] = useState('');
  const [gCode, setGCode] = useState('');
  const [gLocation, setGLocation] = useState('');
  const [gManager, setGManager] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gStatus, setGStatus] = useState<'active' | 'inactive'>('active');
  const [gIsDefault, setGIsDefault] = useState(false);
  const [gNotes, setGNotes] = useState('');
  const [isSavingGodown, setIsSavingGodown] = useState(false);

  const activeGodowns = useMemo(
    () => godowns.filter((g) => g.status !== 'inactive'),
    [godowns]
  );

  // Aggregate KPI metrics
  const metrics = useMemo(() => {
    let totalMainUnits = 0;
    let totalMainCostVal = 0;
    let totalGodownUnits = 0;
    let totalGodownCostVal = 0;
    let outInMainInGodownCount = 0;

    inventory.forEach((item) => {
      const mQty = getItemMainShowroomQty(item);
      const gQty = getItemGodownTotal(item);
      const buy = Number(item.buyPrice) || 0;
      totalMainUnits += mQty;
      totalMainCostVal += mQty * buy;
      totalGodownUnits += gQty;
      totalGodownCostVal += gQty * buy;
      if (mQty === 0 && gQty > 0) {
        outInMainInGodownCount += 1;
      }
    });

    return {
      activeGodownCount: activeGodowns.length,
      totalMainUnits,
      totalMainCostVal,
      totalGodownUnits,
      totalGodownCostVal,
      outInMainInGodownCount,
    };
  }, [inventory, activeGodowns.length]);

  // Filtered Stock Matrix Rows
  const filteredStockItems = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return inventory.filter((item) => {
      if (q) {
        const hay = `${item.name} ${item.brand || ''} ${item.category} ${item.barcode || ''} ${(item.imeiList || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (locationFilter === 'out_main_in_godown') {
        return getItemMainShowroomQty(item) === 0 && getItemGodownTotal(item) > 0;
      }
      if (locationFilter === 'in_any_godown') {
        return getItemGodownTotal(item) > 0;
      }
      if (locationFilter === MAIN_SHOWROOM_ID) {
        return getItemMainShowroomQty(item) > 0;
      }
      if (locationFilter !== 'all') {
        return getItemLocationQty(item, locationFilter) > 0;
      }
      return true;
    });
  }, [inventory, stockSearch, locationFilter]);

  // Transfer Product Candidates
  const transferProductCandidates = useMemo(() => {
    const q = transferProductSearch.trim().toLowerCase();
    return inventory
      .filter((item) => {
        if (item.stockQuantity <= 0) return false;
        if (!q) return true;
        return `${item.name} ${item.brand || ''} ${item.barcode || ''} ${item.id} ${(item.imeiList || []).join(' ')}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 30);
  }, [inventory, transferProductSearch]);

  const selectedProduct = useMemo(
    () => inventory.find((i) => i.id === transferProductId) || null,
    [inventory, transferProductId]
  );

  const sourceAvailableQty = useMemo(() => {
    if (!selectedProduct) return 0;
    return getItemLocationQty(selectedProduct, fromLocationId);
  }, [selectedProduct, fromLocationId]);

  const destAvailableQty = useMemo(() => {
    if (!selectedProduct || !toLocationId) return 0;
    return getItemLocationQty(selectedProduct, toLocationId);
  }, [selectedProduct, toLocationId]);

  const sourceAvailableImeis = useMemo(() => {
    if (!selectedProduct) return [];
    return getItemLocationImeis(selectedProduct, fromLocationId);
  }, [selectedProduct, fromLocationId]);

  const allLocationOptions = useMemo(() => {
    return [
      { id: MAIN_SHOWROOM_ID, label: MAIN_SHOWROOM_LABEL },
      ...godowns.map((g) => ({
        id: g.id,
        label: g.status === 'inactive' ? `${g.name} (Inactive)` : g.name,
      })),
    ];
  }, [godowns]);

  // Quick-launch transfer from Stock Matrix row
  const openQuickTransfer = (
    item: InventoryItem,
    direction: 'to_godown' | 'to_main',
    specificGodownId?: string
  ) => {
    const defaultGodownId =
      specificGodownId ||
      godowns.find((g) => g.isDefault && g.status !== 'inactive')?.id ||
      activeGodowns[0]?.id ||
      '';

    if (!defaultGodownId && godowns.length === 0) {
      setActiveSubTab('manage');
      handleOpenCreateGodown();
      return;
    }

    setTransferProductId(item.id);
    setTransferProductSearch(item.name);
    setSelectedImeis([]);

    if (direction === 'to_godown') {
      setFromLocationId(MAIN_SHOWROOM_ID);
      setToLocationId(defaultGodownId);
      const maxM = getItemMainShowroomQty(item);
      setTransferQty(maxM > 0 ? Math.min(1, maxM) : 1);
    } else {
      // Pull from godown with highest qty
      const bestG =
        specificGodownId ||
        godowns.find((g) => getItemLocationQty(item, g.id) > 0)?.id ||
        defaultGodownId;
      setFromLocationId(bestG);
      setToLocationId(MAIN_SHOWROOM_ID);
      const maxG = getItemLocationQty(item, bestG);
      setTransferQty(maxG > 0 ? Math.min(1, maxG) : 1);
    }
    setActiveSubTab('transfer');
  };

  // Filtered Transfer History
  const filteredTransfers = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    return stockTransfers.filter((tr) => {
      if (transferTypeFilter !== 'all' && tr.transferType !== transferTypeFilter) {
        return false;
      }
      if (!q) return true;
      return `${tr.id} ${tr.productName} ${tr.fromLocationName} ${tr.toLocationName} ${tr.notes || ''} ${(tr.imeis || []).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [stockTransfers, transferSearch, transferTypeFilter]);

  const handleToggleImeiSelection = (imei: string) => {
    setSelectedImeis((prev) => {
      if (prev.includes(imei)) {
        return prev.filter((x) => x !== imei);
      }
      const next = [...prev, imei];
      if (next.length > transferQty) {
        setTransferQty(Math.min(sourceAvailableQty || next.length, next.length));
      }
      return next;
    });
  };

  const handleTransferCameraScan = (code: string) => {
    const clean = code.trim().toLowerCase();
    setIsTransferCameraOpen(false);
    if (!clean) return;

    // 1. Check if matches an IMEI on current selected product
    if (selectedProduct) {
      const matchedIm = sourceAvailableImeis.find((im) => im.toLowerCase() === clean);
      if (matchedIm) {
        if (!selectedImeis.includes(matchedIm)) {
          const next = [...selectedImeis, matchedIm];
          setSelectedImeis(next);
          if (next.length > transferQty) {
            setTransferQty(next.length);
          }
        }
        return;
      }
    }

    // 2. Otherwise search product by barcode / IMEI / ID
    const matchedProd = inventory.find(
      (it) =>
        (it.barcode || '').toLowerCase() === clean ||
        it.id.toLowerCase() === clean ||
        (it.imeiList || []).some((im) => im.toLowerCase() === clean)
    );
    if (matchedProd) {
      setTransferProductId(matchedProd.id);
      setTransferProductSearch(matchedProd.name);
      const imMatch = (matchedProd.imeiList || []).find((im) => im.toLowerCase() === clean);
      if (imMatch) {
        // Auto-detect which location holds that IMEI
        const locContaining = (matchedProd.godownImeis
          ? Object.entries(matchedProd.godownImeis).find(([, list]) =>
              Array.isArray(list) && list.some((im) => im.toLowerCase() === clean)
            )?.[0]
          : undefined) || MAIN_SHOWROOM_ID;
        setFromLocationId(locContaining);
        setSelectedImeis([imMatch]);
        setTransferQty(1);
      } else {
        setSelectedImeis([]);
      }
    } else {
      void rsAlert(
        isBn ? `"${code}" কোডের কোনো পণ্য পাওয়া যায়নি।` : `No product found matching "${code}".`,
        isBn ? 'পাওয়া যায়নি' : 'Not Found'
      );
    }
  };

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditStock) {
      void rsAlert(
        isBn ? 'আপনার স্টক ট্রান্সফার করার অনুমতি নেই।' : 'Permission denied: Your role cannot transfer stock.',
        'Permission Denied'
      );
      return;
    }
    if (!selectedProduct) {
      void rsAlert(isBn ? 'অনুগ্রহ করে একটি পণ্য নির্বাচন করুন।' : 'Please select a product to transfer.', 'Select Product');
      return;
    }
    if (!toLocationId) {
      void rsAlert(isBn ? 'অনুগ্রহ করে গন্তব্য লোকেশন নির্বাচন করুন।' : 'Please select a destination location.', 'Select Destination');
      return;
    }
    if (fromLocationId === toLocationId) {
      void rsAlert(
        isBn ? 'উৎস এবং গন্তব্য লোকেশন আলাদা হতে হবে।' : 'Source and destination locations must be different.',
        'Invalid Route'
      );
      return;
    }
    const qtyNum = Math.round(Number(transferQty) || 0);
    if (qtyNum <= 0) {
      void rsAlert(isBn ? 'ট্রান্সফার পরিমাণ কমপক্ষে ১ হতে হবে।' : 'Transfer quantity must be at least 1.', 'Invalid Quantity');
      return;
    }
    if (qtyNum > sourceAvailableQty) {
      void rsAlert(
        isBn
          ? `${getLocationLabel(fromLocationId, godowns)} এ মাত্র ${sourceAvailableQty} পিস স্টক আছে।`
          : `Only ${sourceAvailableQty} pcs available at ${getLocationLabel(fromLocationId, godowns)}.`,
        'Insufficient Stock'
      );
      return;
    }
    if (selectedImeis.length > qtyNum) {
      void rsAlert(
        isBn
          ? `আপনি ${selectedImeis.length}টি IMEI সিলেক্ট করেছেন, কিন্তু ট্রান্সফার পরিমাণ ${qtyNum} পিস।`
          : `You selected ${selectedImeis.length} IMEIs, which exceeds the transfer quantity (${qtyNum}).`,
        'IMEI Mismatch'
      );
      return;
    }

    setIsTransferring(true);
    try {
      const ok = await onExecuteStockTransfer({
        productId: selectedProduct.id,
        fromLocationId,
        toLocationId,
        quantity: qtyNum,
        imeis: selectedImeis.length > 0 ? selectedImeis : undefined,
        notes: transferNotes.trim() || undefined,
        transferredBy: currentUserName,
      });
      if (ok) {
        setSelectedImeis([]);
        setTransferQty(1);
        setTransferNotes('');
      }
    } finally {
      setIsTransferring(false);
    }
  };

  // Godown CRUD Handlers
  const handleOpenCreateGodown = () => {
    setEditingGodown(null);
    setGName('');
    setGCode(`GDW-${String(godowns.length + 1).padStart(2, '0')}`);
    setGLocation('');
    setGManager('');
    setGPhone('');
    setGStatus('active');
    setGIsDefault(godowns.length === 0);
    setGNotes('');
    setIsGodownModalOpen(true);
  };

  const handleOpenEditGodown = (g: Godown) => {
    setEditingGodown(g);
    setGName(g.name);
    setGCode(g.code || '');
    setGLocation(g.location || '');
    setGManager(g.managerName || '');
    setGPhone(g.phone || '');
    setGStatus(g.status || 'active');
    setGIsDefault(Boolean(g.isDefault));
    setGNotes(g.notes || '');
    setIsGodownModalOpen(true);
  };

  const handleSaveGodownSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingGodown) return;
    const trimmed = gName.trim();
    if (!trimmed) {
      void rsAlert(isBn ? 'গোডাউনের নাম লিখুন।' : 'Godown name is required.', 'Validation');
      return;
    }
    setIsSavingGodown(true);
    try {
      const nowIso = new Date().toISOString();
      const record: Godown = {
        id: editingGodown ? editingGodown.id : generateNextGodownId(godowns),
        name: trimmed,
        code: gCode.trim() || undefined,
        location: gLocation.trim() || undefined,
        managerName: gManager.trim() || undefined,
        phone: gPhone.trim() || undefined,
        status: gStatus,
        isDefault: gIsDefault,
        notes: gNotes.trim() || undefined,
        createdAt: editingGodown ? editingGodown.createdAt : nowIso,
        updatedAt: nowIso,
      };
      await onSaveGodown(record);
      setIsGodownModalOpen(false);
      if (!toLocationId) {
        setToLocationId(record.id);
      }
    } finally {
      setIsSavingGodown(false);
    }
  };

  const handleConfirmDeleteGodown = async (g: Godown) => {
    const unitsInside = inventory.reduce((sum, item) => sum + getItemLocationQty(item, g.id), 0);
    if (unitsInside > 0) {
      void rsAlert(
        isBn
          ? `"${g.name}" গোডাউনে এখনো ${unitsInside} পিস পণ্য মজুদ আছে। ডিলিট করার আগে স্টক Main Showroom বা অন্য গোডাউনে ট্রান্সফার করুন।`
          : `Cannot delete "${g.name}" because ${unitsInside} unit(s) of stock are still inside this Godown. Please transfer all stock to Main Showroom or another Godown first.`,
        isBn ? 'গোডাউনে স্টক রয়েছে' : 'Godown Not Empty'
      );
      return;
    }
    const confirmed = await rsConfirm(
      isBn
        ? `আপনি কি নিশ্চিত "${g.name}" গোডাউনটি ডিলিট করতে চান?`
        : `Delete Godown "${g.name}"?`,
      isBn ? 'গোডাউন ডিলিট' : 'Delete Godown',
      true
    );
    if (confirmed) {
      await onDeleteGodown(g.id);
    }
  };

  // Exports: Stock Matrix PDF + Excel
  const handleExportStockMatrixPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const todayIso = formatLocalDateIso(new Date());

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sanitizePdfText(settings.shopName || 'QUICK BILL-2').toUpperCase(), 14, 10);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('Main Showroom & Multi-Godown Stock Breakdown Report', 14, 17);
    doc.text(`Date: ${todayIso}`, pageWidth - 14, 17, { align: 'right' });

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      `Products: ${filteredStockItems.length}   |   Main Showroom Units: ${metrics.totalMainUnits}   |   Godown Units: ${metrics.totalGodownUnits}   |   Out in Main (In Godown): ${metrics.outInMainInGodownCount}`,
      14,
      31
    );

    const godownHeaders = godowns.map((g) => sanitizePdfText(g.name));
    autoTable(doc, {
      startY: 36,
      head: [
        [
          '#',
          'Product Name',
          'Brand / Cat',
          'Total Stock',
          'Main Showroom',
          ...godownHeaders,
          ...(canViewProfitCost ? [`Sell (${cur})`] : [`Sell (${cur})`]),
        ],
      ],
      body: filteredStockItems.map((it, idx) => [
        String(idx + 1),
        sanitizePdfText(it.name),
        sanitizePdfText(`${it.brand || ''} / ${it.category}`),
        String(it.stockQuantity),
        String(getItemMainShowroomQty(it)),
        ...godowns.map((g) => String(getItemLocationQty(it, g.id))),
        Number(it.sellPrice || 0).toFixed(3),
      ]),
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255] },
      margin: { left: 10, right: 10 },
    });

    doc.save(`Godown-Stock-Matrix-${todayIso}.pdf`);
  };

  const handleExportStockMatrixExcel = () => {
    const todayIso = formatLocalDateIso(new Date());
    exportWorkbookToExcel(`Godown-Stock-Matrix-${todayIso}`, [
      {
        name: 'Location Stock',
        title: `${settings.shopName || 'Shop'} — Main Showroom & Godown Stock Matrix`,
        subtitle: `Generated: ${todayIso} | Products: ${filteredStockItems.length}`,
        headers: [
          'Product ID',
          'Product Name',
          'Category',
          'Brand',
          'Barcode',
          'Total Stock',
          'Main Showroom',
          ...godowns.map((g) => g.name),
          ...(canViewProfitCost ? [`Buy Price (${cur})`] : []),
          `Sell Price (${cur})`,
        ],
        rows: filteredStockItems.map((it) => [
          it.id,
          it.name,
          it.category,
          it.brand || '',
          it.barcode || '',
          it.stockQuantity,
          getItemMainShowroomQty(it),
          ...godowns.map((g) => getItemLocationQty(it, g.id)),
          ...(canViewProfitCost ? [+Number(it.buyPrice || 0).toFixed(3)] : []),
          +Number(it.sellPrice || 0).toFixed(3),
        ]),
      },
      {
        name: 'Godowns Summary',
        headers: ['Godown ID', 'Name', 'Code', 'Location', 'Manager', 'Phone', 'Status', 'Total Units'],
        rows: godowns.map((g) => [
          g.id,
          g.name,
          g.code || '',
          g.location || '',
          g.managerName || '',
          g.phone || '',
          g.status,
          inventory.reduce((sum, it) => sum + getItemLocationQty(it, g.id), 0),
        ]),
      },
    ]);
  };

  // Exports: Transfer Ledger PDF + Excel
  const handleExportTransfersPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const todayIso = formatLocalDateIso(new Date());

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 24, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(sanitizePdfText(settings.shopName || 'QUICK BILL-2').toUpperCase(), 14, 10);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text('Godown & Main Showroom Stock Transfer Ledger', 14, 17);
    doc.text(`Date: ${todayIso}`, pageWidth - 14, 17, { align: 'right' });

    autoTable(doc, {
      startY: 30,
      head: [['Transfer ID', 'Date', 'Product', 'From', 'To', 'Qty', 'IMEIs / Serials', 'By', 'Notes']],
      body: filteredTransfers.map((tr) => [
        tr.id,
        formatDateTime(tr.date),
        sanitizePdfText(tr.productName),
        sanitizePdfText(tr.fromLocationName),
        sanitizePdfText(tr.toLocationName),
        String(tr.quantity),
        (tr.imeis || []).join(', ') || '-',
        sanitizePdfText(tr.transferredBy || '-'),
        sanitizePdfText(tr.notes || '-'),
      ]),
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      headStyles: { fillColor: [15, 118, 110], textColor: [255, 255, 255] },
      margin: { left: 10, right: 10 },
    });

    doc.save(`Stock-Transfers-Ledger-${todayIso}.pdf`);
  };

  const handleExportTransfersExcel = () => {
    const todayIso = formatLocalDateIso(new Date());
    exportWorkbookToExcel(`Stock-Transfers-Ledger-${todayIso}`, [
      {
        name: 'Stock Transfers',
        title: `${settings.shopName || 'Shop'} — Stock Transfers History`,
        subtitle: `Generated: ${todayIso} | Records: ${filteredTransfers.length}`,
        headers: [
          'Transfer ID',
          'Date',
          'Type',
          'Product ID',
          'Product Name',
          'From Location',
          'To Location',
          'Quantity',
          'IMEIs',
          'Transferred By',
          'Notes',
        ],
        rows: filteredTransfers.map((tr) => [
          tr.id,
          formatDateTime(tr.date),
          tr.transferType,
          tr.productId,
          tr.productName,
          tr.fromLocationName,
          tr.toLocationName,
          tr.quantity,
          (tr.imeis || []).join(', '),
          tr.transferredBy || '',
          tr.notes || '',
        ]),
      },
    ]);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* Top Header */}
      <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Warehouse className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                {isBn
                  ? 'মাল্টি-গোডাউন ও মেইন শোরুম স্টক ম্যানেজমেন্ট'
                  : 'Multi-Godown & Main Showroom Stock'}
              </h2>
              <p className="text-xs text-slate-500">
                {isBn
                  ? 'মেইন শোরুম ও একাধিক গোডাউনে পণ্য ভাগ করে রাখুন, দুই দিকেই স্টক ট্রান্সফার করুন এবং সেলস পয়েন্ট থেকে সরাসরি গোডাউন স্টক ট্র্যাক করুন।'
                  : 'Split purchased stock across Main Showroom & multiple Godowns, transfer items both ways, and fulfill sales directly from any Godown.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('purchases')}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5 text-emerald-600" />
                <span>{isBn ? 'নতুন ক্রয় / স্প্লিট স্টক' : 'Purchases (Split Stock)'}</span>
              </button>
            )}
            {canEditStock && (
              <button
                type="button"
                onClick={handleOpenCreateGodown}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/20 flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isBn ? 'নতুন গোডাউন তৈরি করুন' : 'Create New Godown'}</span>
              </button>
            )}
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5 pt-4 border-t border-slate-100">
          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/70">
            <div className="text-[11px] font-bold text-blue-800 uppercase tracking-wider">
              {isBn ? 'মেইন শোরুম স্টক' : 'Main Showroom Stock'}
            </div>
            <div className="text-2xl font-black text-blue-950 font-mono tabular-nums mt-0.5">
              {metrics.totalMainUnits} <span className="text-xs font-semibold">pcs</span>
            </div>
            {canViewProfitCost && (
              <div className="text-[11px] text-blue-700 font-mono tabular-nums mt-0.5">
                Cost: {formatCurrency(metrics.totalMainCostVal, cur)}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200/70">
            <div className="text-[11px] font-bold text-indigo-800 uppercase tracking-wider">
              {isBn ? `সব গোডাউনে স্টক (${metrics.activeGodownCount}টি)` : `Total In Godowns (${metrics.activeGodownCount})`}
            </div>
            <div className="text-2xl font-black text-indigo-950 font-mono tabular-nums mt-0.5">
              {metrics.totalGodownUnits} <span className="text-xs font-semibold">pcs</span>
            </div>
            {canViewProfitCost && (
              <div className="text-[11px] text-indigo-700 font-mono tabular-nums mt-0.5">
                Cost: {formatCurrency(metrics.totalGodownCostVal, cur)}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200/80">
            <div className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
              {isBn ? 'মেইন শোরুমে শেষ / গোডাউনে আছে' : 'Out in Main • In Godown'}
            </div>
            <div className="text-2xl font-black text-amber-950 font-mono tabular-nums mt-0.5">
              {metrics.outInMainInGodownCount} <span className="text-xs font-semibold">items</span>
            </div>
            <div className="text-[11px] text-amber-700 mt-0.5">
              {isBn ? 'সরাসরি সেল বা শোরুমে আনুন' : 'Ready to pull or sell direct'}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70">
            <div className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
              {isBn ? 'মোট ট্রান্সফার রেকর্ড' : 'Total Transfers'}
            </div>
            <div className="text-2xl font-black text-emerald-950 font-mono tabular-nums mt-0.5">
              {stockTransfers.length}
            </div>
            <div className="text-[11px] text-emerald-700 mt-0.5">
              {isBn ? 'পূর্ণাঙ্গ ইন-আউট লগ' : 'Full Two-Way Audit Trail'}
            </div>
          </div>
        </div>

        {/* Sub-Tabs Navigation */}
        <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-slate-100">
          <button
            type="button"
            onClick={() => setActiveSubTab('stock')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              activeSubTab === 'stock'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>{isBn ? 'লোকেশন অনুযায়ী স্টক' : 'Stock by Location'}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('transfer')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              activeSubTab === 'transfer'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>{isBn ? 'স্টক ট্রান্সফার ও ইতিহাস' : 'Transfer Stock & History'}</span>
            {stockTransfers.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-[10px] font-mono">
                {stockTransfers.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('manage')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              activeSubTab === 'manage'
                ? 'bg-emerald-700 text-white shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
            }`}
          >
            <Warehouse className="w-3.5 h-3.5" />
            <span>{isBn ? `গোডাউন সেটআপ (${godowns.length})` : `Manage Godowns (${godowns.length})`}</span>
          </button>
        </div>
      </div>

      {/* Onboarding Banner if no Godown exists yet */}
      {godowns.length === 0 && activeSubTab !== 'manage' && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <div className="font-bold text-amber-950">
                {isBn ? 'এখনো কোনো গোডাউন তৈরি করা হয়নি' : 'No Godowns Created Yet'}
              </div>
              <div className="text-amber-800 mt-0.5">
                {isBn
                  ? 'আপনার সমস্ত বর্তমান স্টক স্বয়ংক্রিয়ভাবে Main Showroom-এ রয়েছে। মেইন শোরুম ও গোডাউনে পণ্য ভাগ করতে প্রথমে একটি গোডাউন তৈরি করুন।'
                  : 'All existing inventory is safely accounted for in Main Showroom. Create your first Godown to split and transfer stock.'}
              </div>
            </div>
          </div>
          {canEditStock && (
            <button
              type="button"
              onClick={handleOpenCreateGodown}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              + {isBn ? 'প্রথম গোডাউন তৈরি করুন' : 'Create First Godown'}
            </button>
          )}
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 1: STOCK BY LOCATION MATRIX
          ===================================================================== */}
      {activeSubTab === 'stock' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  placeholder={isBn ? 'পণ্য, ব্র্যান্ড, বারকোড বা IMEI খুঁজুন...' : 'Search item, brand, barcode or IMEI...'}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>

              <select
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <option value="all">{isBn ? 'সব লোকেশন' : 'All Products'}</option>
                <option value="out_main_in_godown">
                  {isBn ? 'মেইন শোরুমে ০ — গোডাউনে আছে' : 'Out in Main — Available in Godown'}
                </option>
                <option value="in_any_godown">{isBn ? 'যে কোনো গোডাউনে আছে' : 'Stored in Any Godown'}</option>
                <option value={MAIN_SHOWROOM_ID}>{MAIN_SHOWROOM_LABEL} (&gt; 0)</option>
                {godowns.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} (&gt; 0)
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportStockMatrixPdf}
                className="px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportStockMatrixExcel}
                className="px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Excel</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">{isBn ? 'পণ্য ও ব্র্যান্ড' : 'Product'}</th>
                  <th className="px-3 py-3 text-center">{isBn ? 'মোট স্টক' : 'Total Stock'}</th>
                  <th className="px-3 py-3 text-center bg-blue-50/70 text-blue-900">
                    {isBn ? 'মেইন শোরুম' : 'Main Showroom'}
                  </th>
                  {godowns.map((g) => (
                    <th key={g.id} className="px-3 py-3 text-center bg-indigo-50/60 text-indigo-900">
                      <div>{g.name}</div>
                      {g.code && <div className="text-[9px] font-mono text-indigo-500">{g.code}</div>}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">{isBn ? 'দ্রুত ট্রান্সফার' : 'Quick Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStockItems.length === 0 ? (
                  <tr>
                    <td colSpan={4 + godowns.length} className="p-10 text-center text-slate-400">
                      {isBn ? 'কোনো পণ্য পাওয়া যায়নি।' : 'No matching inventory items found.'}
                    </td>
                  </tr>
                ) : (
                  filteredStockItems.map((item) => {
                    const mainQty = getItemMainShowroomQty(item);
                    const totalGodownQty = getItemGodownTotal(item);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-bold text-slate-900">{item.name}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                            <span>{item.brand || item.category}</span>
                            {item.barcode && <span className="font-mono text-slate-400">• {item.barcode}</span>}
                            <span className="font-mono text-blue-700 font-semibold">
                              • {formatCurrency(item.sellPrice, cur)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center font-mono tabular-nums font-black text-slate-900">
                          {item.stockQuantity}
                        </td>
                        <td className="px-3 py-3 text-center bg-blue-50/30 font-mono tabular-nums">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              mainQty === 0 && totalGodownQty > 0
                                ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                : mainQty === 0
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-blue-100 text-blue-900'
                            }`}
                          >
                            {mainQty}
                          </span>
                        </td>
                        {godowns.map((g) => {
                          const gq = getItemLocationQty(item, g.id);
                          return (
                            <td key={g.id} className="px-3 py-3 text-center bg-indigo-50/20 font-mono tabular-nums">
                              {gq > 0 ? (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 font-bold text-[11px]">
                                  {gq}
                                </span>
                              ) : (
                                <span className="text-slate-300">0</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3 text-right">
                          {canEditStock && item.stockQuantity > 0 && (
                            <div className="flex items-center justify-end gap-1.5">
                              {mainQty > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openQuickTransfer(item, 'to_godown')}
                                  className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold cursor-pointer"
                                  title={isBn ? 'মেইন শোরুম থেকে গোডাউনে পাঠান' : 'Send from Main Showroom to Godown'}
                                >
                                  {isBn ? '→ গোডাউনে' : '→ To Godown'}
                                </button>
                              )}
                              {totalGodownQty > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openQuickTransfer(item, 'to_main')}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold cursor-pointer"
                                  title={isBn ? 'গোডাউন থেকে মেইন শোরুমে আনুন' : 'Pull from Godown back to Main Showroom'}
                                >
                                  {isBn ? '← মেইন শোরুমে' : '← Pull to Main'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 2: TRANSFER FORM + HISTORY LEDGER
          ===================================================================== */}
      {activeSubTab === 'transfer' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Transfer Form (5 cols) */}
          <div className="xl:col-span-5 bg-white rounded-2xl p-5 shadow-sm border border-slate-200 space-y-4 h-fit">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-5 h-5 text-indigo-600" />
                <h3 className="font-bold text-sm text-slate-900">
                  {isBn ? 'স্টক ট্রান্সফার করুন' : 'Transfer Stock Between Locations'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsTransferCameraOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{isBn ? 'ক্যামেরা স্ক্যান' : 'Camera Scan'}</span>
              </button>
            </div>

            {!canEditStock ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-400" />
                <span>{isBn ? 'আপনার রোলে স্টক ট্রান্সফারের অনুমতি নেই।' : 'View-only role: Stock transfer requires inventory edit permission.'}</span>
              </div>
            ) : (
              <form onSubmit={handleSubmitTransfer} className="space-y-3.5 text-xs">
                {/* Product Search + Selector */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? '১. পণ্য নির্বাচন করুন *' : '1. Select Product *'}
                  </label>
                  <input
                    type="text"
                    value={transferProductSearch}
                    onChange={(e) => setTransferProductSearch(e.target.value)}
                    placeholder={isBn ? 'পণ্যের নাম, বারকোড বা IMEI লিখুন...' : 'Search product name, barcode or IMEI...'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 mb-1.5 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  <select
                    value={transferProductId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setTransferProductId(nextId);
                      setSelectedImeis([]);
                      const prod = inventory.find((i) => i.id === nextId);
                      if (prod) {
                        const avail = getItemLocationQty(prod, fromLocationId);
                        if (avail === 0) {
                          // Auto switch source to whichever location has stock
                          if (getItemMainShowroomQty(prod) > 0) {
                            setFromLocationId(MAIN_SHOWROOM_ID);
                          } else {
                            const gWithStock = godowns.find((g) => getItemLocationQty(prod, g.id) > 0);
                            if (gWithStock) {
                              setFromLocationId(gWithStock.id);
                              setToLocationId(MAIN_SHOWROOM_ID);
                            }
                          }
                        }
                        setTransferQty(1);
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white font-semibold text-slate-900 cursor-pointer"
                  >
                    <option value="">{isBn ? '-- পণ্য বেছে নিন --' : '-- Choose Product --'}</option>
                    {transferProductCandidates.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Total: {p.stockQuantity} | Main: {getItemMainShowroomQty(p)} | GDW: {getItemGodownTotal(p)})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Live Location Breakdown of selected product */}
                {selectedProduct && (
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap gap-2">
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-900 font-bold font-mono">
                      Main: {getItemMainShowroomQty(selectedProduct)}
                    </span>
                    {godowns.map((g) => {
                      const q = getItemLocationQty(selectedProduct, g.id);
                      return (
                        <span
                          key={g.id}
                          className={`px-2 py-0.5 rounded font-mono font-bold ${
                            q > 0 ? 'bg-indigo-100 text-indigo-900' : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {g.name}: {q}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* From / To Locations */}
                <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-end">
                  <div className="sm:col-span-5">
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn ? 'কোথা থেকে (From)' : 'From Location'}
                    </label>
                    <select
                      value={fromLocationId}
                      onChange={(e) => {
                        setFromLocationId(e.target.value);
                        setSelectedImeis([]);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-semibold text-slate-900 cursor-pointer"
                    >
                      {allLocationOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                          {selectedProduct ? ` (${getItemLocationQty(selectedProduct, opt.id)})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-1 flex justify-center pb-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const prevFrom = fromLocationId;
                        const prevTo = toLocationId || MAIN_SHOWROOM_ID;
                        setFromLocationId(prevTo);
                        setToLocationId(prevFrom);
                        setSelectedImeis([]);
                      }}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 cursor-pointer"
                      title="Swap From / To"
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block font-bold text-slate-700 mb-1">
                      {isBn ? 'কোথায় যাবে (To)' : 'To Location'}
                    </label>
                    <select
                      value={toLocationId}
                      onChange={(e) => setToLocationId(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-xl border border-slate-300 font-semibold text-slate-900 cursor-pointer"
                    >
                      <option value="">{isBn ? '-- গন্তব্য --' : '-- Destination --'}</option>
                      {allLocationOptions
                        .filter((opt) => opt.id !== fromLocationId)
                        .map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                            {selectedProduct ? ` (${getItemLocationQty(selectedProduct, opt.id)})` : ''}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                {selectedProduct && (
                  <div className="flex items-center justify-between text-[11px] bg-indigo-50/70 px-3 py-2 rounded-xl border border-indigo-200/70">
                    <span>
                      Source Avail: <strong className="font-mono text-indigo-950">{sourceAvailableQty} pcs</strong>
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-indigo-500" />
                    <span>
                      Dest Current: <strong className="font-mono text-indigo-950">{destAvailableQty} pcs</strong>
                    </span>
                  </div>
                )}

                {/* Quantity */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ট্রান্সফার পরিমাণ (Quantity) *' : 'Transfer Quantity *'}
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, sourceAvailableQty)}
                      value={transferQty}
                      onChange={(e) => setTransferQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono font-bold text-slate-900"
                    />
                    {sourceAvailableQty > 0 && (
                      <button
                        type="button"
                        onClick={() => setTransferQty(sourceAvailableQty)}
                        className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 shrink-0 cursor-pointer"
                      >
                        Max ({sourceAvailableQty})
                      </button>
                    )}
                  </div>
                </div>

                {/* Tracked IMEI Selection from Source */}
                {selectedProduct && sourceAvailableImeis.length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800">
                        {isBn ? 'নির্দিষ্ট IMEI বাছাই করুন (ঐচ্ছিক)' : 'Select Specific IMEIs at Source (Optional)'}
                      </span>
                      <span className="font-mono text-[11px] text-indigo-700 font-bold">
                        {selectedImeis.length} / {transferQty}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-slate-500">
                      {isBn
                        ? 'খালি রাখলে সিস্টেম অটোমেটিক উৎস লোকেশন থেকে প্রয়োজনীয় IMEI সরিয়ে নিবে।'
                        : 'Leave unchecked to auto-assign serialized IMEIs from source location.'}
                    </p>
                    <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                      {sourceAvailableImeis.map((im) => {
                        const checked = selectedImeis.includes(im);
                        return (
                          <label
                            key={im}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border cursor-pointer font-mono text-[11px] ${
                              checked
                                ? 'bg-indigo-50 border-indigo-400 text-indigo-950 font-bold'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleImeiSelection(im)}
                              className="accent-indigo-600"
                            />
                            <span>{im}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Notes */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'নোট / কারণ (ঐচ্ছিক)' : 'Notes / Reference (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={transferNotes}
                    onChange={(e) => setTransferNotes(e.target.value)}
                    placeholder={isBn ? 'যেমন: শোরুম ডিসপ্লের জন্য আনা হলো' : 'e.g. Moving display stock to Showroom'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isTransferring || !selectedProduct || sourceAvailableQty <= 0 || !toLocationId}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-bold shadow-md cursor-pointer transition-all"
                >
                  {isTransferring
                    ? isBn ? 'ট্রান্সফার হচ্ছে...' : 'Transferring...'
                    : isBn ? 'স্টক ট্রান্সফার সম্পন্ন করুন' : 'Confirm Stock Transfer'}
                </button>
              </form>
            )}
          </div>

          {/* Transfer History Ledger (7 cols) */}
          <div className="xl:col-span-7 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 flex-1 flex-wrap">
                <History className="w-4 h-4 text-slate-600" />
                <h3 className="font-bold text-sm text-slate-900">
                  {isBn ? 'ট্রান্সফার হিস্ট্রি' : 'Transfer History'}
                </h3>
                <input
                  type="text"
                  value={transferSearch}
                  onChange={(e) => setTransferSearch(e.target.value)}
                  placeholder={isBn ? 'সার্চ করুন...' : 'Search transfers...'}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs flex-1 min-w-[150px]"
                />
                <select
                  value={transferTypeFilter}
                  onChange={(e) => setTransferTypeFilter(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold cursor-pointer"
                >
                  <option value="all">{isBn ? 'সব ধরন' : 'All Types'}</option>
                  <option value="main_to_godown">Main → Godown</option>
                  <option value="godown_to_main">Godown → Main</option>
                  <option value="godown_to_godown">Godown → Godown</option>
                  <option value="purchase_split">Purchase Split</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportTransfersPdf}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportTransfersExcel}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">ID & Date</th>
                    <th className="px-3 py-3">{isBn ? 'পণ্য' : 'Product'}</th>
                    <th className="px-3 py-3">{isBn ? 'রুট' : 'From → To'}</th>
                    <th className="px-3 py-3 text-center">Qty</th>
                    <th className="px-3 py-3">{isBn ? 'নোট / বাই' : 'Notes'}</th>
                    {canDeleteRecords && onDeleteStockTransfer && (
                      <th className="px-3 py-3 text-right"></th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-10 text-center text-slate-400">
                        {isBn ? 'এখনো কোনো ট্রান্সফার রেকর্ড নেই।' : 'No stock transfer history recorded yet.'}
                      </td>
                    </tr>
                  ) : (
                    filteredTransfers.map((tr) => (
                      <tr key={tr.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-slate-800">{tr.id}</div>
                          <div className="text-[10.5px] text-slate-400">{formatDateTime(tr.date)}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-900">{tr.productName}</div>
                          {tr.imeis && tr.imeis.length > 0 && (
                            <div className="text-[10px] font-mono text-indigo-700 mt-0.5">
                              IMEI: {tr.imeis.slice(0, 2).join(', ')}
                              {tr.imeis.length > 2 ? ` +${tr.imeis.length - 2}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold text-[10.5px]">
                              {tr.fromLocationName}
                            </span>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-semibold text-[10.5px]">
                              {tr.toLocationName}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center font-mono tabular-nums font-black text-slate-900">
                          {tr.quantity}
                        </td>
                        <td className="px-3 py-3 text-[11px] text-slate-600">
                          <div>{tr.notes || '-'}</div>
                          {tr.transferredBy && (
                            <div className="text-[10px] text-slate-400">By: {tr.transferredBy}</div>
                          )}
                        </td>
                        {canDeleteRecords && onDeleteStockTransfer && (
                          <td className="px-3 py-3 text-right">
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await rsConfirm(
                                  isBn
                                    ? `ট্রান্সফার লগ ${tr.id} মুছবেন? (এটি শুধু ইতিহাস লগ মুছবে, বর্তমান স্টক লোকেশন পরিবর্তন হবে না)`
                                    : `Delete transfer log ${tr.id}? (Removes history log only without altering current stock locations)`,
                                  'Delete Log',
                                  true
                                );
                                if (ok) onDeleteStockTransfer(tr.id);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Delete Log"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SUB-TAB 3: MANAGE GODOWNS
          ===================================================================== */}
      {activeSubTab === 'manage' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Main Showroom Permanent Virtual Card */}
          <div className="bg-gradient-to-br from-blue-950 to-slate-900 text-white rounded-2xl p-5 shadow-md border border-blue-800 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <span className="px-2 py-0.5 rounded-full bg-blue-500/30 border border-blue-400/40 text-[10px] font-bold uppercase tracking-wider">
                  Default Primary Store
                </span>
                <Building2 className="w-5 h-5 text-blue-300" />
              </div>
              <h3 className="text-lg font-black mt-3">{MAIN_SHOWROOM_LABEL}</h3>
              <p className="text-xs text-blue-200 mt-1">
                {settings.address || (isBn ? 'প্রধান বিক্রয় শোরুম' : 'Primary Retail Sales Counter')}
              </p>
            </div>
            <div className="mt-5 pt-4 border-t border-blue-800/70 flex items-center justify-between text-xs">
              <div>
                <div className="text-blue-300 text-[10px] uppercase">Units Stored</div>
                <div className="text-xl font-black font-mono tabular-nums">{metrics.totalMainUnits} pcs</div>
              </div>
              {canViewProfitCost && (
                <div className="text-right">
                  <div className="text-blue-300 text-[10px] uppercase">Cost Value</div>
                  <div className="font-bold font-mono tabular-nums">
                    {formatCurrency(metrics.totalMainCostVal, cur)}
                  </div>
                </div>
              )}
            </div>
          </div>

          {godowns.map((g) => {
            const units = inventory.reduce((sum, it) => sum + getItemLocationQty(it, g.id), 0);
            const itemsCount = inventory.filter((it) => getItemLocationQty(it, g.id) > 0).length;
            const costVal = inventory.reduce(
              (sum, it) => sum + getItemLocationQty(it, g.id) * (Number(it.buyPrice) || 0),
              0
            );
            return (
              <div
                key={g.id}
                className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200 flex flex-col justify-between hover:border-indigo-300 transition-all"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[10.5px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded">
                        {g.code || g.id}
                      </span>
                      {g.isDefault && (
                        <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Default
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          g.status === 'active'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {g.status === 'active' ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {canEditStock && (
                        <button
                          type="button"
                          onClick={() => handleOpenEditGodown(g)}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                          title="Edit Godown"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDeleteRecords && (
                        <button
                          type="button"
                          onClick={() => handleConfirmDeleteGodown(g)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="Delete Godown"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="text-base font-black text-slate-900 mt-2.5">{g.name}</h3>
                  <div className="space-y-1 mt-2 text-xs text-slate-600">
                    {g.location && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{g.location}</span>
                      </div>
                    )}
                    {g.managerName && (
                      <div className="flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{g.managerName}</span>
                      </div>
                    )}
                    {g.phone && (
                      <div className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-mono">{g.phone}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                  <div>
                    <div className="text-slate-400 text-[10px] uppercase font-bold">
                      {itemsCount} SKUs • Units
                    </div>
                    <div className="text-lg font-black text-indigo-900 font-mono tabular-nums">
                      {units} pcs
                    </div>
                  </div>
                  {canViewProfitCost && (
                    <div className="text-right">
                      <div className="text-slate-400 text-[10px] uppercase font-bold">Stock Cost</div>
                      <div className="font-bold font-mono tabular-nums text-slate-800">
                        {formatCurrency(costVal, cur)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT GODOWN MODAL */}
      {isGodownModalOpen && (
        <div className="fixed inset-0 z-[85] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-indigo-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Warehouse className="w-5 h-5 text-indigo-300" />
                <h3 className="font-bold text-sm">
                  {editingGodown
                    ? isBn ? 'গোডাউন এডিট করুন' : 'Edit Godown'
                    : isBn ? 'নতুন গোডাউন তৈরি করুন' : 'Create New Godown'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsGodownModalOpen(false)}
                className="text-indigo-200 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGodownSubmit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'গোডাউনের নাম *' : 'Godown Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="e.g. Central Godown, Back Store"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'কোড' : 'Code'}
                  </label>
                  <input
                    type="text"
                    value={gCode}
                    onChange={(e) => setGCode(e.target.value)}
                    placeholder="GDW-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {isBn ? 'ঠিকানা / লোকেশন' : 'Address / Location'}
                </label>
                <input
                  type="text"
                  value={gLocation}
                  onChange={(e) => setGLocation(e.target.value)}
                  placeholder="e.g. Building 12, Floor 2, Sitra"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'দায়িত্বপ্রাপ্ত ব্যক্তি' : 'Manager / Keeper'}
                  </label>
                  <input
                    type="text"
                    value={gManager}
                    onChange={(e) => setGManager(e.target.value)}
                    placeholder="Name"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {isBn ? 'ফোন নম্বর' : 'Phone'}
                  </label>
                  <input
                    type="text"
                    value={gPhone}
                    onChange={(e) => setGPhone(e.target.value)}
                    placeholder="Phone"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-center">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={gStatus}
                    onChange={(e) => setGStatus(e.target.value as 'active' | 'inactive')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 cursor-pointer"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={gIsDefault}
                    onChange={(e) => setGIsDefault(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>{isBn ? 'ডিফল্ট গোডাউন' : 'Set as Default Godown'}</span>
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes</label>
                <input
                  type="text"
                  value={gNotes}
                  onChange={(e) => setGNotes(e.target.value)}
                  placeholder="Optional notes"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsGodownModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingGodown}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold cursor-pointer"
                >
                  {isSavingGodown
                    ? (isBn ? 'সেভ হচ্ছে...' : 'Saving...')
                    : editingGodown
                    ? (isBn ? 'আপডেট করুন' : 'Update Godown')
                    : (isBn ? 'সেভ করুন' : 'Create Godown')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Camera Scanner Modal for Transfer */}
      {isTransferCameraOpen && (
        <CameraBarcodeScannerModal
          isOpen={true}
          onClose={() => setIsTransferCameraOpen(false)}
          onScanSuccess={handleTransferCameraScan}
          title={isBn ? 'বারকোড বা IMEI স্ক্যান করুন' : 'Scan Product Barcode or IMEI to Transfer'}
        />
      )}
    </div>
  );
};
