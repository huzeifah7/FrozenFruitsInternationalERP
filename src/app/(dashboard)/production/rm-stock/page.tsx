'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  collection,
  getDocs,
  deleteDoc,
  doc,
} from '@/firebase/firestore-override';
import { useFirestore, useUser } from '@/firebase';
import { useSeason } from '@/contexts/SeasonContext';
import { useAuthContext } from '@/components/auth-provider';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import { ScannerModal } from '@/components/scanner-modal';
import {
  buildUnifiedRmStock,
  groupRmStockByShiftAndLocation,
  computeRmStockKpis,
  scanBarcodeIntoRmStock,
  type RmStockItem,
  type RmStockGroupRow,
} from '@/lib/rm-stock-logic';
import { exportRmStockExcel } from '@/lib/export-rm-stock';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Plus,
  QrCode,
  Download,
  Search,
  RotateCcw,
  Eye,
  Trash2,
  Package,
  Scale,
  Layers,
  MapPin,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ArrowUpRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export default function RmStockPage() {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { profile } = useAuthContext();
  const { currentSeason } = useSeason();
  const { toast } = useToast();
  const { canList, canAdd, canDelete } = usePermissions('production.rm-stock');

  // Data state
  const [loading, setLoading] = useState(true);
  const [allItems, setAllItems] = useState<RmStockItem[]>([]);
  const [locations, setLocations] = useState<any[]>([]);

  // Active tab: 'stocks' | 'groupby' | `station:<locationId>`
  const [activeTab, setActiveTab] = useState<string>('stocks');
  const [hasInitializedTab, setHasInitializedTab] = useState(false);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [locationFilter, setLocationFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [shiftFilter, setShiftFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'manual' | 'auto'>('all');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 12;

  // Modals
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [selectedDetail, setSelectedDetail] = useState<RmStockItem | null>(null);
  const [itemToDelete, setItemToDelete] = useState<RmStockItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const loadData = useCallback(async () => {
    if (!db) return;
    setLoading(true);
    try {
      const [stockSnap, palletsSnap, rmSnap, feedsSnap, locSnap] = await Promise.all([
        getDocs(collection(db, 'raw_materials_stocks')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'palletizations')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'raw_materials')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'production_feeds')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'processing_lines')).catch(() => ({ docs: [] as any[] })),
      ]);

      const locList = locSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a: any, b: any) =>
          String(a.title || a.name || '').localeCompare(String(b.title || b.name || ''))
        );
      setLocations(locList);

      const unified = buildUnifiedRmStock({
        manualStockDocs: stockSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        palletizationDocs: palletsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        rawMaterialDocs: rmSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        feedDocs: feedsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        locations: locList,
        includeAutoStock: true,
      });

      setAllItems(unified);
    } catch (err) {
      console.error('Error loading RM Stock:', err);
      toast({
        variant: 'destructive',
        title: 'Load Failed',
        description: 'Could not load Raw Material Stock data.',
      });
    } finally {
      setLoading(false);
    }
  }, [db, toast]);

  useEffect(() => {
    loadData();
  }, [loadData, currentSeason?.id]);

  // Default to user's assigned station tab if present, otherwise 'stocks' (Fixes reference Bug #3)
  useEffect(() => {
    if (hasInitializedTab || locations.length === 0) return;
    const userLoc = profile?.locationId || profile?.location;
    if (userLoc) {
      const matched = locations.find(
        (l) =>
          l.id === userLoc ||
          String(l.title || '').toLowerCase() === String(userLoc).toLowerCase()
      );
      if (matched) {
        setActiveTab(`station:${matched.id}`);
      }
    }
    setHasInitializedTab(true);
  }, [locations, profile, hasInitializedTab]);

  // Distinct product list for filter dropdown
  const productOptions = useMemo(() => {
    const set = new Set<string>();
    allItems.forEach((it) => {
      if (it.productName && it.productName !== '—') set.add(it.productName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allItems]);

  // Filtered items
  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allItems.filter((item) => {
      if (startDate && item.shiftDate && item.shiftDate < startDate) return false;
      if (endDate && item.shiftDate && item.shiftDate > endDate) return false;
      if (locationFilter !== 'all' && item.locationId !== locationFilter) return false;
      if (productFilter !== 'all' && item.productName !== productFilter) return false;
      if (shiftFilter !== 'all' && String(item.shift) !== shiftFilter) return false;
      if (sourceFilter !== 'all' && item.stockSource !== sourceFilter) return false;
      if (q) {
        const hay = [
          item.barcode,
          item.lotNumber,
          item.productName,
          item.locationName,
          item.supplierName,
          item.productType,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allItems,
    searchTerm,
    startDate,
    endDate,
    locationFilter,
    productFilter,
    shiftFilter,
    sourceFilter,
  ]);

  // Active tab scoped items (for KPIs + Excel export)
  const activeTabItems = useMemo(() => {
    if (activeTab.startsWith('station:')) {
      const stationId = activeTab.replace('station:', '');
      return filteredItems.filter((it) => it.locationId === stationId);
    }
    return filteredItems;
  }, [activeTab, filteredItems]);

  const kpis = useMemo(() => computeRmStockKpis(activeTabItems), [activeTabItems]);

  const groupedRows = useMemo(
    () => groupRmStockByShiftAndLocation(activeTabItems),
    [activeTabItems]
  );

  // Pagination for flat table
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, startDate, endDate, locationFilter, productFilter, shiftFilter, sourceFilter, activeTab]);

  const totalPages = Math.max(1, Math.ceil(activeTabItems.length / itemsPerPage));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return activeTabItems.slice(start, start + itemsPerPage);
  }, [activeTabItems, currentPage]);

  // Scanner handler
  const handleBarcodeScan = useCallback(
    async (decodedText: string) => {
      if (!db || !user) {
        return { success: false, message: 'User session unavailable.' };
      }
      const activeSeasonId =
        currentSeason?.id ||
        (typeof window !== 'undefined' ? localStorage.getItem('season_id') : null) ||
        null;

      const result = await scanBarcodeIntoRmStock({
        db,
        barcode: decodedText,
        userEmail: user.email || user.uid,
        userDisplayName: user.displayName || user.email?.split('@')[0],
        seasonId: activeSeasonId,
        locations,
      });

      if (result.success) {
        toast({
          title: 'Pallet Scanned into RM Stock',
          description: result.message,
        });
        await loadData();
        return { success: true };
      }

      toast({
        variant: 'destructive',
        title: 'Scan Rejected',
        description: result.message,
      });
      return { success: false, message: result.message };
    },
    [db, user, currentSeason?.id, locations, toast, loadData]
  );

  // Delete manual stock row (never deletes auto-derived reception pallets)
  const handleConfirmDelete = async () => {
    if (!db || !itemToDelete?.stockDocId || itemToDelete.stockSource !== 'manual') return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'raw_materials_stocks', itemToDelete.stockDocId));
      toast({
        title: 'Removed from Manual RM Stock',
        description: `Pallet ${itemToDelete.barcode} removed from manual RM Stock records.`,
      });
      setItemToDelete(null);
      await loadData();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not remove RM Stock record.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const stationLabel = activeTab.startsWith('station:')
        ? locations.find((l) => l.id === activeTab.replace('station:', ''))?.title
        : undefined;
      await exportRmStockExcel(activeTabItems, stationLabel);
      toast({
        title: 'Excel Exported',
        description: `Exported ${activeTabItems.length} RM Stock pallet(s).`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Export Failed',
        description: err?.message || 'Could not generate Excel file.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const resetFilters = () => {
    setSearchTerm('');
    setStartDate('');
    setEndDate('');
    setLocationFilter('all');
    setProductFilter('all');
    setShiftFilter('all');
    setSourceFilter('all');
  };

  const hasActiveFilters = Boolean(
    searchTerm ||
      startDate ||
      endDate ||
      locationFilter !== 'all' ||
      productFilter !== 'all' ||
      shiftFilter !== 'all' ||
      sourceFilter !== 'all'
  );

  const openGroupDrilldown = (row: RmStockGroupRow) => {
    const params = new URLSearchParams({
      date: row.shiftDate,
      locationId: row.locationId,
      shift: String(row.shift),
    });
    router.push(`/production/rm-stock/group?${params.toString()}`);
  };

  if (!canList) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center space-y-3">
        <h1 className="text-xl font-bold text-[#0F172A]">Access Restricted</h1>
        <p className="text-sm text-[#64748B]">
          You do not have permission to view Raw Material Stock.
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <nav className="flex items-center gap-1.5 text-xs text-[#64748B] mb-1">
            <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
              Profile
            </Link>
            <span className="opacity-40">/</span>
            <span className="font-medium">Production</span>
            <span className="opacity-40">/</span>
            <span className="font-semibold text-[#193A7B]">RM Stock</span>
          </nav>
          <h1 className="text-2xl font-bold text-[#0F172A] tracking-tight">
            Raw Material Stock
          </h1>
          <p className="text-xs text-[#64748B] mt-0.5">
            Live unconsumed Raw Material pallets in storage — automatically deducted when fed into Production.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportExcel}
            disabled={isExporting || activeTabItems.length === 0}
            className="h-10 px-4 rounded-xl border-[#E2E8F0] bg-white text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-2 cursor-pointer"
          >
            {isExporting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Download className="size-4" />
            )}
            Export Excel
          </Button>

          {canAdd && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsScannerOpen(true)}
                className="h-10 px-4 rounded-xl border-[#0284C7]/35 bg-white text-[#0284C7] hover:bg-[#0284C7] hover:text-white text-xs font-semibold gap-2 transition-colors cursor-pointer"
              >
                <QrCode className="size-4" />
                Scan Barcode
              </Button>
              <Button
                type="button"
                onClick={() => router.push('/production/rm-stock/add')}
                className="h-10 px-4 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-2 shadow-xs cursor-pointer"
              >
                <Plus className="size-4" />
                Add RM Stock
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI Cards (Strict FFI Palette) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Pallets in Stock
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#193A7B]">
              <Package className="size-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">
            {kpis.totalPallets}
          </div>
          <p className="text-[11px] text-[#64748B] mt-1">
            {kpis.manualCount} scanned • {kpis.autoCount} auto reception
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Total Net Weight
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#193A7B]">
              <Scale className="size-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#193A7B] tabular-nums">
            {kpis.totalNetWeight.toLocaleString('en-US', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 2,
            })}{' '}
            <span className="text-xs font-semibold text-[#64748B]">KG</span>
          </div>
          <p className="text-[11px] text-[#64748B] mt-1">
            Active unconsumed inventory
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Grade A
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#0284C7]">
              <Layers className="size-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">
            {kpis.gradeANetWeight.toLocaleString('en-US', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 2,
            })}{' '}
            <span className="text-xs font-semibold text-[#64748B]">KG</span>
          </div>
          <p className="text-[11px] text-[#64748B] mt-1">
            {kpis.gradeAPlusNetWeight > 0
              ? `Grade A+: ${kpis.gradeAPlusNetWeight.toFixed(1)} KG`
              : kpis.totalNetWeight > 0
                ? `${((kpis.gradeANetWeight / kpis.totalNetWeight) * 100).toFixed(1)}% of stock`
                : '0% of stock'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-5 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Grade B
            </span>
            <div className="h-8 w-8 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#64748B]">
              <Layers className="size-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-[#0F172A] tabular-nums">
            {kpis.gradeBNetWeight.toLocaleString('en-US', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 2,
            })}{' '}
            <span className="text-xs font-semibold text-[#64748B]">KG</span>
          </div>
          <p className="text-[11px] text-[#64748B] mt-1">
            {kpis.totalNetWeight > 0
              ? `${((kpis.gradeBNetWeight / kpis.totalNetWeight) * 100).toFixed(1)}% of stock`
              : '0% of stock'}
          </p>
        </div>
      </div>

      {/* Filters Card */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div className="lg:col-span-2 space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Search
            </label>
            <div className="relative">
              <Search className="size-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Barcode, Lot, Product, Supplier..."
                className="h-9 pl-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              From Date
            </label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              To Date
            </label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Product
            </label>
            <Select value={productFilter} onValueChange={setProductFilter}>
              <SelectTrigger className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]">
                <SelectValue placeholder="All Products" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Products</SelectItem>
                {productOptions.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Shift
            </label>
            <Select value={shiftFilter} onValueChange={setShiftFilter}>
              <SelectTrigger className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]">
                <SelectValue placeholder="All Shifts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Shifts</SelectItem>
                <SelectItem value="1">Shift 1 (07:30–19:30)</SelectItem>
                <SelectItem value="2">Shift 2 (19:31–07:29)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Source
              </label>
              <Select
                value={sourceFilter}
                onValueChange={(v) => setSourceFilter(v as 'all' | 'manual' | 'auto')}
              >
                <SelectTrigger className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="manual">Scanned</SelectItem>
                  <SelectItem value="auto">Auto Reception</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={resetFilters}
                title="Reset Filters"
                className="h-9 w-9 rounded-lg border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#193A7B] shrink-0 cursor-pointer"
              >
                <RotateCcw className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      </section>

      {/* Dynamic Tabs + Table Card */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
        {/* Tabs Header */}
        <div className="px-4 pt-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('stocks')}
            className={cn(
              'px-4 py-2.5 text-xs font-semibold rounded-t-xl border-b-2 transition-colors whitespace-nowrap cursor-pointer',
              activeTab === 'stocks'
                ? 'border-[#193A7B] text-[#193A7B] bg-white'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            )}
          >
            All Pallets ({filteredItems.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('groupby')}
            className={cn(
              'px-4 py-2.5 text-xs font-semibold rounded-t-xl border-b-2 transition-colors whitespace-nowrap cursor-pointer',
              activeTab === 'groupby'
                ? 'border-[#193A7B] text-[#193A7B] bg-white'
                : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
            )}
          >
            Group By Shift Date &amp; Location
          </button>

          {locations.map((loc) => {
            const tabKey = `station:${loc.id}`;
            const count = filteredItems.filter((it) => it.locationId === loc.id).length;
            return (
              <button
                key={loc.id}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={cn(
                  'px-3.5 py-2.5 text-xs font-semibold rounded-t-xl border-b-2 transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer',
                  activeTab === tabKey
                    ? 'border-[#193A7B] text-[#193A7B] bg-white'
                    : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
                )}
              >
                <MapPin className="size-3" />
                {loc.title || loc.name}
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E2E8F0]/70 text-[#0F172A] tabular-nums">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Table Content */}
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <Skeleton key={i} className="h-11 w-full rounded-lg" />
            ))}
          </div>
        ) : activeTab === 'stocks' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[980px]">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                    <th className="py-3 pl-6 pr-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Barcode
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      RM Lot Number
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Location
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Product
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Grade
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                      Net Weight (KG)
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Shift Date
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Shift
                    </th>
                    <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Source
                    </th>
                    <th className="py-3 pl-3 pr-6 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]/70 bg-white text-xs">
                  {paginatedItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-12 text-center text-[#64748B]">
                        No Raw Material pallets currently in stock matching your filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedItems.map((item) => (
                      <tr
                        key={item.id}
                        className="hover:bg-[#F8FAFC]/70 transition-colors"
                      >
                        <td className="py-3 pl-6 pr-3 font-mono font-semibold text-[#193A7B]">
                          {item.barcode}
                        </td>
                        <td className="py-3 px-3 font-mono text-[#0F172A]">
                          {item.lotNumber}
                        </td>
                        <td className="py-3 px-3 text-[#0F172A] font-medium">
                          {item.locationName}
                        </td>
                        <td className="py-3 px-3 text-[#0F172A]">{item.productName}</td>
                        <td className="py-3 px-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[11px] font-semibold',
                              item.productType === 'Grade A' || item.productType === 'Grade A+'
                                ? 'bg-[#193A7B]/10 text-[#193A7B] border-[#193A7B]/25'
                                : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                            )}
                          >
                            {item.productType}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                          {item.netWeight.toLocaleString('en-US', {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="py-3 px-3 text-[#0F172A] tabular-nums">
                          {item.shiftDate || '—'}
                        </td>
                        <td className="py-3 px-3 text-[#64748B]">Shift {item.shift}</td>
                        <td className="py-3 px-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[10px] font-semibold',
                              item.stockSource === 'manual'
                                ? 'bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/25'
                                : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                            )}
                          >
                            {item.stockSource === 'manual' ? 'Scanned' : 'Auto'}
                          </Badge>
                        </td>
                        <td className="py-3 pl-3 pr-6 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setSelectedDetail(item)}
                              title="View Pallet Details"
                              className="h-8 w-8 rounded-lg text-[#64748B] hover:text-[#193A7B] hover:bg-[#F8FAFC] cursor-pointer"
                            >
                              <Eye className="size-4" />
                            </Button>
                            {canDelete && item.stockSource === 'manual' && item.stockDocId && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => setItemToDelete(item)}
                                title="Remove from Manual RM Stock"
                                className="h-8 w-8 rounded-lg text-[#64748B] hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {activeTabItems.length > itemsPerPage && (
              <div className="px-6 py-3.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                <span>
                  Showing {(currentPage - 1) * itemsPerPage + 1}–
                  {Math.min(currentPage * itemsPerPage, activeTabItems.length)} of{' '}
                  <strong className="text-[#0F172A]">{activeTabItems.length}</strong> pallets
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2.5 rounded-lg border-[#E2E8F0] bg-white text-[#0F172A] cursor-pointer"
                  >
                    <ChevronLeft className="size-4" />
                  </Button>
                  <span className="px-2 font-medium text-[#0F172A] tabular-nums">
                    {currentPage} / {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 px-2.5 rounded-lg border-[#E2E8F0] bg-white text-[#0F172A] cursor-pointer"
                  >
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          /* Group By Shift Date & Location (also used by every dynamic per-station tab) */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                  <th className="py-3 pl-6 pr-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Shift Date
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Location
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Shift
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                    Pallets
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                    Total Stock (KG)
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                    Grade A (KG)
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                    Grade B (KG)
                  </th>
                  <th className="py-3 pl-3 pr-6 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]/70 bg-white text-xs">
                {groupedRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#64748B]">
                      No RM Stock groups found for the current filters.
                    </td>
                  </tr>
                ) : (
                  groupedRows.map((row) => (
                    <tr
                      key={row.key}
                      onClick={() => openGroupDrilldown(row)}
                      className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 pl-6 pr-3 font-semibold text-[#0F172A] tabular-nums">
                        {row.shiftDate}
                      </td>
                      <td className="py-3.5 px-3 font-medium text-[#0F172A]">
                        {row.locationName}
                      </td>
                      <td className="py-3.5 px-3">
                        <Badge
                          variant="outline"
                          className="bg-[#F8FAFC] text-[#193A7B] border-[#E2E8F0] text-[11px] font-semibold"
                        >
                          Shift {row.shift}
                        </Badge>
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                        {row.palletCount}
                      </td>
                      <td className="py-3.5 px-3 text-right font-bold text-[#193A7B] tabular-nums">
                        {row.totalNetWeight.toLocaleString('en-US', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium text-[#0F172A] tabular-nums">
                        {row.gradeANetWeight.toLocaleString('en-US', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-3.5 px-3 text-right font-medium text-[#64748B] tabular-nums">
                        {row.gradeBNetWeight.toLocaleString('en-US', {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="py-3.5 pl-3 pr-6 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            openGroupDrilldown(row);
                          }}
                          className="h-8 px-2.5 rounded-lg text-[#0284C7] hover:bg-[#F8FAFC] text-xs font-semibold gap-1 cursor-pointer"
                        >
                          Open <ArrowUpRight className="size-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Camera Barcode Scanner Modal */}
      <ScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScan={handleBarcodeScan}
      />

      {/* RM Stock Pallet Detail Dialog (Replaces broken ViewRmstock.jsx) */}
      <Dialog
        open={!!selectedDetail}
        onOpenChange={(open) => !open && setSelectedDetail(null)}
      >
        <DialogContent className="sm:max-w-lg rounded-2xl border-[#E2E8F0] bg-white">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#193A7B] flex items-center gap-2">
              <Package className="size-4 text-[#0284C7]" />
              RM Stock Pallet Details
            </DialogTitle>
          </DialogHeader>
          {selectedDetail && (
            <div className="grid grid-cols-2 gap-4 pt-2 text-xs">
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Barcode</div>
                <div className="font-mono font-bold text-[#193A7B] mt-0.5">
                  {selectedDetail.barcode}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">RM Lot Number</div>
                <div className="font-mono font-semibold text-[#0F172A] mt-0.5">
                  {selectedDetail.lotNumber}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Product &amp; Grade</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {selectedDetail.productName} ({selectedDetail.productType})
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Net Weight / Boxes</div>
                <div className="font-bold text-[#193A7B] mt-0.5 tabular-nums">
                  {selectedDetail.netWeight.toFixed(2)} KG
                  {selectedDetail.boxes > 0 ? ` • ${selectedDetail.boxes} boxes` : ''}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Location / Station</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {selectedDetail.locationName}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Shift &amp; Shift Date</div>
                <div className="font-semibold text-[#0F172A] mt-0.5 tabular-nums">
                  Shift {selectedDetail.shift} • {selectedDetail.shiftDate || '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Supplier</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {selectedDetail.supplierName}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-[#E2E8F0]">
                <div className="text-[11px] font-semibold text-[#64748B]">Source / Recorded By</div>
                <div className="font-semibold text-[#0F172A] mt-0.5">
                  {selectedDetail.stockSource === 'manual' ? 'Manual Scan' : 'Auto Reception'} •{' '}
                  {selectedDetail.createdByDisplayName}
                </div>
              </div>
              {selectedDetail.rawMaterialId && (
                <div className="col-span-2 flex justify-end pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      router.push(`/production/raw-materials/${selectedDetail.rawMaterialId}`)
                    }
                    className="h-9 rounded-lg border-[#E2E8F0] text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 cursor-pointer"
                  >
                    Open Raw Material Reception <ArrowUpRight className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={!!itemToDelete}
        onOpenChange={(open) => !open && setItemToDelete(null)}
      >
        <AlertDialogContent className="rounded-2xl border-[#E2E8F0] bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F172A]">
              Remove Manual RM Stock Record?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-[#64748B]">
              This removes the manual scan record for pallet{' '}
              <strong className="text-[#0F172A] font-mono">
                {itemToDelete?.barcode}
              </strong>{' '}
              from <code className="font-mono">raw_materials_stocks</code>. The underlying
              Raw Material reception pallet is not deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-[#E2E8F0] text-xs font-semibold">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="rounded-xl bg-destructive hover:bg-destructive/90 text-white text-xs font-semibold"
            >
              {isDeleting ? 'Removing...' : 'Remove Record'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
