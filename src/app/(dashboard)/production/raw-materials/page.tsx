'use client';

import React, { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { format } from 'date-fns';
import {
  useCollection,
  useFirestore,
  useMemoFirebase,
  useUser,
} from '@/firebase';
import {
  collection,
  query,
  getDocs,
  writeBatch,
  doc,
  where,
} from '@/firebase/firestore-override';
import { useSeason } from '@/contexts/SeasonContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Search,
  X,
  Download,
  Plus,
  Eye,
  MoreHorizontal,
  Edit,
  Trash2,
  Scale,
  FileText,
  Printer,
  FileSpreadsheet,
  Columns,
  List,
  Maximize2,
  Minimize2,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  generateRawMaterialDetailPDF,
  generateRawMaterialSupplierPDF,
} from '@/lib/export-raw-material-detail-pdf';
import {
  exportRawMaterialsExcel,
  printRawMaterialsPDF,
  type RawMaterialExportRow,
} from '@/lib/export-raw-materials';
import { checkPalletsConsumedOrStocked } from '@/lib/raw-material-logic';
import { usePermissions } from '@/hooks/use-permissions';
import { cn } from '@/lib/utils';

const SHIFT_OPTIONS = ['Shift 1', 'Shift 2'];

export default function RawMaterialsPage() {
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const { canAdd, canUpdate, canDelete } = usePermissions('production.raw-materials');

  // Tabs: matching Screenshot 1 order, with 'raw' active by default
  const [activeTab, setActiveTab] = useState<'date-location' | 'location' | 'raw'>('raw');

  // Filter Bar State (6 filters matching Screenshot 1)
  const [filterSupplier, setFilterSupplier] = useState('all');
  const [filterDateStart, setFilterDateStart] = useState('');
  const [filterDateEnd, setFilterDateEnd] = useState('');
  const [filterLocation, setFilterLocation] = useState('all');
  const [filterShift, setFilterShift] = useState('all');
  const [filterProduct, setFilterProduct] = useState('all');

  // Table Toolbar State
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [density, setDensity] = useState<'compact' | 'normal' | 'tall'>('normal');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [sortField, setSortField] = useState<string>('dateTime');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [refreshKey, setRefreshKey] = useState(0);

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; lotNumber: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Column Visibility
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    actions: true,
    lotNumber: true,
    product: true,
    location: true,
    dateTime: true,
    supplier: true,
    note: true,
    blNetWeight: true,
    netWeight: true,
    gradeABlNetWeight: true,
    gradeBBlNetWeight: true,
    weightDifference: true,
    decision: true,
    shiftDate: false,
    shift: false,
    plateNumber: false,
  });

  const columnLabels: Record<string, string> = {
    actions: 'Actions',
    lotNumber: 'Lot Number',
    product: 'Product',
    location: 'Location',
    dateTime: 'Date Time',
    supplier: 'Supplier',
    note: 'Note',
    blNetWeight: 'BL Net Weight',
    netWeight: 'Net Weight',
    gradeABlNetWeight: 'Grade A BL Net Weight',
    gradeBBlNetWeight: 'Grade B BL Net Weight',
    weightDifference: 'Weight Difference',
    decision: 'Decision',
    shiftDate: 'Shift Date',
    shift: 'Shift',
    plateNumber: 'Plate Number',
  };

  // Season context
  const { currentSeason } = useSeason();
  const seasonsQuery = useMemoFirebase(() => {
    if (!db) return null;
    return collection(db, 'seasons');
  }, [db]);
  const { data: seasons } = useCollection(seasonsQuery);

  const allowedSeasonIds = useMemo(() => {
    if (!seasons || !currentSeason) return [];
    const sorted = [...seasons].sort((a: any, b: any) => {
      const aStart = a.start_date || a.start || '';
      const bStart = b.start_date || b.start || '';
      return aStart.localeCompare(bStart);
    });
    const currentIndex = sorted.findIndex((s: any) => s.id === currentSeason.id);
    if (currentIndex === -1) return [currentSeason.id];
    return sorted.slice(0, currentIndex + 1).map((s: any) => s.id);
  }, [seasons, currentSeason]);

  const defaultSeason = useMemo(() => seasons?.find((s: any) => s.isDefault), [seasons]);

  // Firestore Collections (avoid composite index requirement by sorting/filtering client-side)
  const rawMaterialsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'raw_materials');
  }, [db, user, refreshKey]);

  const suppliersQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'procurement_suppliers');
  }, [db, user]);

  const processingLinesQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'processing_lines');
  }, [db, user]);

  const productsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'products');
  }, [db, user]);

  const { data: rawMaterials, isLoading } = useCollection(rawMaterialsQuery);
  const { data: suppliers } = useCollection(suppliersQuery);
  const { data: locations } = useCollection(processingLinesQuery);
  const { data: products } = useCollection(productsQuery);

  const getLocName = (id: string) =>
    locations?.find((l: any) => l.id === id)?.title || id || '—';

  const getSupplierName = (id: string) => {
    const s = suppliers?.find((sup: any) => sup.id === id);
    if (!s) return id || '—';
    return s.name || s.supplierName || id || '—';
  };

  const getProductLabel = (rm: any) => {
    if (rm.productName) return rm.productName;
    if (rm.product) return rm.product;
    if (rm.productId && products) {
      const found = products.find((p: any) => p.id === rm.productId);
      if (found) return found.name || found.productName || found.category || rm.productFamily || '—';
    }
    return rm.productFamily || '—';
  };

  const productFilterOptions = useMemo(() => {
    const names = new Set<string>();
    (products || []).forEach((p: any) => {
      const n = (p.name || p.productName || p.category || '').trim();
      if (n) names.add(n);
    });
    (rawMaterials || []).forEach((rm: any) => {
      const n = getProductLabel(rm);
      if (n && n !== '—') names.add(n);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [products, rawMaterials]);

  const shiftFilterOptions = useMemo(() => {
    const set = new Set<string>(SHIFT_OPTIONS);
    (rawMaterials || []).forEach((rm: any) => {
      if (rm.shift?.trim()) set.add(rm.shift.trim());
    });
    return Array.from(set);
  }, [rawMaterials]);

  // Season + Filter + Search + Sort
  const filteredMaterials = useMemo(() => {
    if (!rawMaterials) return [];

    const list = rawMaterials.filter((rm: any) => {
      // Strict active season filter (allow legacy records without season_id only on default season)
      if (currentSeason?.id) {
        if (rm.season_id) {
          if (rm.season_id !== currentSeason.id) return false;
        } else if (defaultSeason?.id && currentSeason.id !== defaultSeason.id) {
          return false;
        }
      }

      if (filterSupplier !== 'all' && rm.supplierId !== filterSupplier) {
        return false;
      }

      if (filterLocation !== 'all' && rm.locationId !== filterLocation) {
        return false;
      }

      if (filterShift !== 'all') {
        const rmShift = (rm.shift || '').toLowerCase();
        if (rmShift !== filterShift.toLowerCase()) return false;
      }

      if (filterProduct !== 'all') {
        const prodLabel = getProductLabel(rm).toLowerCase();
        if (!prodLabel.includes(filterProduct.toLowerCase())) return false;
      }

      // Filter dates by operational shiftDate (fallback to date / dateTime prefix)
      const rawShiftDate = (
        rm.shiftDate ||
        rm.date ||
        (rm.dateTime ? String(rm.dateTime).substring(0, 10) : '')
      ).trim();
      if (filterDateStart && rawShiftDate && rawShiftDate < filterDateStart) return false;
      if (filterDateEnd && rawShiftDate && rawShiftDate > filterDateEnd) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const hay = [
          rm.lotNumber,
          getProductLabel(rm),
          getLocName(rm.locationId),
          getSupplierName(rm.supplierId),
          rm.note,
          rm.remarks,
          rm.plateNumber,
          rm.decision || rm.status,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    list.sort((a: any, b: any) => {
      let valA: any = '';
      let valB: any = '';

      switch (sortField) {
        case 'lotNumber':
          valA = a.lotNumber || '';
          valB = b.lotNumber || '';
          break;
        case 'product':
          valA = getProductLabel(a);
          valB = getProductLabel(b);
          break;
        case 'location':
          valA = getLocName(a.locationId);
          valB = getLocName(b.locationId);
          break;
        case 'supplier':
          valA = getSupplierName(a.supplierId);
          valB = getSupplierName(b.supplierId);
          break;
        case 'note':
          valA = a.note || a.remarks || '';
          valB = b.note || b.remarks || '';
          break;
        case 'blNetWeight':
          valA = Number(a.blNetWeight || 0);
          valB = Number(b.blNetWeight || 0);
          break;
        case 'netWeight':
          valA = Number(a.totalNetWeight || 0);
          valB = Number(b.totalNetWeight || 0);
          break;
        case 'gradeABlNetWeight':
          valA = Number(a.gradeABlNetWeight || 0);
          valB = Number(b.gradeABlNetWeight || 0);
          break;
        case 'gradeBBlNetWeight':
          valA = Number(a.gradeBBlNetWeight || 0);
          valB = Number(b.gradeBBlNetWeight || 0);
          break;
        case 'weightDifference':
          valA =
            a.weightDifference !== undefined
              ? Number(a.weightDifference)
              : Number(a.blNetWeight || 0) - Number(a.totalNetWeight || 0);
          valB =
            b.weightDifference !== undefined
              ? Number(b.weightDifference)
              : Number(b.blNetWeight || 0) - Number(b.totalNetWeight || 0);
          break;
        case 'decision':
          valA = a.decision || a.status || '';
          valB = b.decision || b.status || '';
          break;
        case 'dateTime':
        default:
          valA = a.dateTime ? new Date(a.dateTime).getTime() || 0 : a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0;
          valB = b.dateTime ? new Date(b.dateTime).getTime() || 0 : b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0;
          break;
      }

      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortDirection === 'asc' ? valA - valB : valB - valA;
      }

      const strA = String(valA).toLowerCase();
      const strB = String(valB).toLowerCase();
      if (strA < strB) return sortDirection === 'asc' ? -1 : 1;
      if (strA > strB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [
    rawMaterials,
    currentSeason,
    defaultSeason,
    filterSupplier,
    filterLocation,
    filterShift,
    filterProduct,
    filterDateStart,
    filterDateEnd,
    searchQuery,
    sortField,
    sortDirection,
    locations,
    suppliers,
    products,
  ]);

  // Pagination
  const totalRows = filteredMaterials.length;
  const totalPages = Math.ceil(totalRows / rowsPerPage) || 1;
  const paginatedMaterials = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredMaterials.slice(start, start + rowsPerPage);
  }, [filteredMaterials, currentPage, rowsPerPage]);

  const startIndex = totalRows === 0 ? 0 : (currentPage - 1) * rowsPerPage + 1;
  const endIndex = Math.min(currentPage * rowsPerPage, totalRows);

  // KPI Calculations
  const kpis = useMemo(() => {
    let totalNetWeight = 0;
    let totalBLNetWeight = 0;
    let totalGradeABL = 0;

    filteredMaterials.forEach((rm: any) => {
      const isCurrent =
        !currentSeason ||
        !rm.season_id ||
        rm.season_id === currentSeason?.id ||
        (!rm.season_id && currentSeason?.id === defaultSeason?.id);
      if (isCurrent) {
        totalNetWeight += Number(rm.totalNetWeight || 0);
        totalBLNetWeight += Number(rm.blNetWeight || 0);
        totalGradeABL += Number(rm.gradeABlNetWeight || 0);
      }
    });

    return {
      totalNetWeight,
      totalBLNetWeight,
      totalGradeABL,
    };
  }, [filteredMaterials, currentSeason, defaultSeason]);

  // Group By Location
  const groupByLocationData = useMemo(() => {
    const map: Record<
      string,
      {
        locationId: string;
        locationName: string;
        blNetWeight: number;
        netWeight: number;
        gradeABlNetWeight: number;
        count: number;
      }
    > = {};

    filteredMaterials.forEach((rm: any) => {
      const locId = rm.locationId || 'unknown';
      const locName = getLocName(rm.locationId);
      if (!map[locId]) {
        map[locId] = {
          locationId: locId,
          locationName: locName,
          blNetWeight: 0,
          netWeight: 0,
          gradeABlNetWeight: 0,
          count: 0,
        };
      }
      map[locId].blNetWeight += Number(rm.blNetWeight || 0);
      map[locId].netWeight += Number(rm.totalNetWeight || 0);
      map[locId].gradeABlNetWeight += Number(rm.gradeABlNetWeight || 0);
      map[locId].count += 1;
    });

    return Object.values(map).sort((a, b) => b.netWeight - a.netWeight);
  }, [filteredMaterials, locations]);

  // Group By Shift Date & Location
  const groupByShiftDateAndLocationData = useMemo(() => {
    const map: Record<
      string,
      {
        shiftDate: string;
        locationId: string;
        locationName: string;
        blNetWeight: number;
        netWeight: number;
        gradeABlNetWeight: number;
        count: number;
      }
    > = {};

    filteredMaterials.forEach((rm: any) => {
      const shiftDate =
        rm.shiftDate ||
        rm.date ||
        (rm.dateTime ? String(rm.dateTime).substring(0, 10) : 'No Date');
      const locId = rm.locationId || 'unknown';
      const locName = getLocName(rm.locationId);
      const key = `${shiftDate}__${locId}`;

      if (!map[key]) {
        map[key] = {
          shiftDate,
          locationId: locId,
          locationName: locName,
          blNetWeight: 0,
          netWeight: 0,
          gradeABlNetWeight: 0,
          count: 0,
        };
      }

      map[key].blNetWeight += Number(rm.blNetWeight || 0);
      map[key].netWeight += Number(rm.totalNetWeight || 0);
      map[key].gradeABlNetWeight += Number(rm.gradeABlNetWeight || 0);
      map[key].count += 1;
    });

    return Object.values(map).sort((a, b) => {
      if (b.shiftDate !== a.shiftDate) return b.shiftDate.localeCompare(a.shiftDate);
      return b.netWeight - a.netWeight;
    });
  }, [filteredMaterials, locations]);

  // Delete Raw Material + associated pallets (with Production Feed & RM Stock guard)
  const confirmDeleteRawMaterial = async () => {
    if (!deleteTarget || !db) return;
    setIsDeleting(true);
    try {
      const palletsQuery = query(
        collection(db, 'palletizations'),
        where('rawMaterialId', '==', deleteTarget.id)
      );
      const palletsSnap = await getDocs(palletsQuery);
      const palletRefs = palletsSnap.docs.map((p: any) => ({
        id: p.id,
        barcode: p.data()?.barcode || '',
      }));

      // Guard: block deletion if any pallet is already consumed in Production Feed or held in RM Stock
      const blocks = await checkPalletsConsumedOrStocked(db, palletRefs);
      if (blocks.length > 0) {
        const preview = blocks
          .slice(0, 3)
          .map((b) => `${b.barcode} (${b.usedIn})`)
          .join(', ');
        toast({
          title: 'Cannot Delete Raw Material',
          description: `Lot "${deleteTarget.lotNumber}" has pallet(s) already in use: ${preview}${blocks.length > 3 ? ` +${blocks.length - 3} more` : ''}. Remove them from Production Feed / RM Stock first.`,
          variant: 'destructive',
        });
        setIsDeleting(false);
        return;
      }

      const batch = writeBatch(db);
      palletsSnap.forEach((p: any) => batch.delete(p.ref));
      batch.delete(doc(db, 'raw_materials', deleteTarget.id));
      await batch.commit();
      toast({
        title: 'Record Deleted',
        description: `Lot "${deleteTarget.lotNumber}" and its pallets were removed.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err.message || 'Could not delete raw material record.',
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Export Helpers (16-column Frozen Fruits Excel & Print PDF with signed weight difference)
  const buildExportRows = (): RawMaterialExportRow[] => {
    return filteredMaterials.map((rm: any) => {
      const blNW = Number(rm.blNetWeight || 0);
      const blGW = Number(rm.blGrossWeight || 0);
      const netNW = Number(rm.totalNetWeight || 0);
      const gradeANW =
        rm.gradeABlNetWeight !== undefined && Number(rm.gradeABlNetWeight) > 0
          ? Number(rm.gradeABlNetWeight)
          : Number(rm.gradeANetWeight || 0);
      const gradeBNW =
        rm.gradeBBlNetWeight !== undefined && Number(rm.gradeBBlNetWeight) > 0
          ? Number(rm.gradeBBlNetWeight)
          : Number(rm.gradeBNetWeight || 0);
      const signedDiff =
        rm.weightDifference !== undefined
          ? Number(rm.weightDifference)
          : Math.round((blNW - netNW) * 100) / 100;

      let dateStr = '';
      try {
        dateStr = rm.dateTime ? format(new Date(rm.dateTime), 'yyyy-MM-dd HH:mm:ss') : '';
      } catch {
        dateStr = String(rm.dateTime || '');
      }
      return {
        lotNumber: rm.lotNumber || '',
        productName: getProductLabel(rm),
        locationName: getLocName(rm.locationId),
        dateTime: dateStr,
        supplierName: getSupplierName(rm.supplierId),
        note: rm.note || '',
        plateNumber: rm.plateNumber || '',
        blNetWeight: blNW,
        netWeight: netNW,
        gradeANetWeight: gradeANW,
        gradeBNetWeight: gradeBNW,
        weightDifference: signedDiff,
        blGrossWeight: blGW,
        driverName: rm.driverName || '',
        shiftDate:
          rm.shiftDate ||
          rm.date ||
          (rm.dateTime ? String(rm.dateTime).substring(0, 10) : ''),
        farmName: rm.farmName || '',
        boxesIn: Number(rm.boxesIn || 0),
      };
    });
  };

  const handleExportExcel = () => exportRawMaterialsExcel(buildExportRows());
  const handleExportPDF = () => printRawMaterialsPDF(buildExportRows(), '/FFI_main.png');

  const buildRowPdfPayload = async (rm: any) => {
    const palletQuery = query(
      collection(db!, 'palletizations'),
      where('rawMaterialId', '==', rm.id)
    );
    const palletSnap = await getDocs(palletQuery);
    const pallets = palletSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    const supplierName = getSupplierName(rm.supplierId);
    const locationName = getLocName(rm.locationId);
    const totalBoxes = pallets.reduce((sum: number, p: any) => sum + (Number(p.boxes) || 0), 0);
    const emptyBoxes =
      rm.emptyBoxes !== undefined ? rm.emptyBoxes : Math.max(0, Number(rm.boxesIn || 0) - totalBoxes);
    const signedDiff =
      rm.weightDifference !== undefined
        ? Number(rm.weightDifference)
        : Number(rm.blNetWeight || 0) - Number(rm.totalNetWeight || 0);

    return {
      ...rm,
      productFamily: getProductLabel(rm),
      supplierName,
      locationName,
      emptyBoxes,
      totalNetWeight: rm.totalNetWeight || 0,
      blNetWeight: rm.blNetWeight || 0,
      blGrossWeight: rm.blGrossWeight || 0,
      boxesIn: rm.boxesIn || 0,
      boxesOut: rm.boxesOut || 0,
      products: products || [],
      pallets,
      blWeights: rm.blWeights || [],
      qualityChecks: rm.qualityChecks || [],
      weightDifference: signedDiff,
    };
  };

  const handlePrintSingleRow = async (rm: any) => {
    try {
      toast({ title: 'Generating PDF', description: 'Please wait...' });
      const payload = await buildRowPdfPayload(rm);
      await generateRawMaterialDetailPDF(payload);
    } catch (err) {
      console.error(err);
      toast({ title: 'Error', description: 'Failed to generate PDF', variant: 'destructive' });
    }
  };

  const handlePrintSupplierCopy = async (rm: any) => {
    try {
      toast({ title: 'Generating RM Supplier PDF', description: 'Please wait...' });
      const payload = await buildRowPdfPayload(rm);
      await generateRawMaterialSupplierPDF(payload);
    } catch (err) {
      console.error(err);
      toast({ title: 'Error', description: 'Failed to generate Supplier PDF', variant: 'destructive' });
    }
  };

  const handlePrintLotInfo = async (rm: any) => {
    try {
      toast({ title: 'Generating Lot Info PDF', description: 'Please wait...' });
      const { generateLotInfoPDF } = await import('@/lib/export-lot-info-pdf');
      const payload = await buildRowPdfPayload(rm);
      await generateLotInfoPDF(payload);
    } catch (err) {
      console.error(err);
      toast({ title: 'Error', description: 'Failed to generate Lot Info PDF', variant: 'destructive' });
    }
  };

  const handlePrintRawMaterialQuality = async (rm: any) => {
    try {
      toast({ title: 'Generating RM Quality PDF', description: 'Please wait...' });
      const { generateRawMaterialQualityPDF } = await import(
        '@/lib/export-raw-material-quality-pdf'
      );
      const payload = await buildRowPdfPayload(rm);
      await generateRawMaterialQualityPDF(payload);
    } catch (err) {
      console.error(err);
      toast({ title: 'Error', description: 'Failed to generate RM Quality PDF', variant: 'destructive' });
    }
  };

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  const handleResetFilters = () => {
    setFilterSupplier('all');
    setFilterDateStart('');
    setFilterDateEnd('');
    setFilterLocation('all');
    setFilterShift('all');
    setFilterProduct('all');
    setSearchQuery('');
    setCurrentPage(1);
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const densityPadding = {
    compact: 'py-2 px-3 text-xs',
    normal: 'py-3.5 px-4 text-xs',
    tall: 'py-5 px-5 text-sm',
  }[density];

  const formatDateTimeCell = (val: any) => {
    if (!val) return '—';
    try {
      const d = val?.seconds ? val.toDate() : new Date(val);
      if (isNaN(d.getTime())) return String(val);
      return format(d, 'yyyy-MM-dd HH:mm:ss');
    } catch {
      return String(val);
    }
  };

  const renderSortHeader = (label: string, field: string) => {
    const isActive = sortField === field;
    return (
      <TableHead className="text-xs font-semibold text-slate-700 py-3.5 whitespace-nowrap">
        <button
          type="button"
          onClick={() => handleSort(field)}
          className="inline-flex items-center gap-1.5 hover:text-[#193A7B] transition-colors cursor-pointer"
        >
          <span>{label}</span>
          <ArrowUpDown
            className={cn(
              'size-3.5 transition-opacity',
              isActive ? 'text-[#193A7B] opacity-100' : 'text-slate-400 opacity-50'
            )}
          />
        </button>
      </TableHead>
    );
  };

  const visibleColCount = Object.values(visibleColumns).filter(Boolean).length || 1;

  return (
    <div
      className={cn(
        'w-full p-6 md:p-8 space-y-6 animate-in fade-in duration-300 max-w-[1600px] mx-auto',
        isFullscreen && 'fixed inset-0 z-50 bg-[#F8FAFC] overflow-y-auto max-w-none'
      )}
    >
      {/* 1. Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Raw Materials</h1>
          <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
            <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
              Profile
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-700">Raw Materials Listing</span>
          </nav>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          {canAdd && (
            <Button
              asChild
              className="h-10 px-4 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2 cursor-pointer"
              title="Add Raw Material"
            >
              <Link href="/production/raw-materials/add">
                <Plus className="size-4 stroke-[2.5]" />
                <span>Add Raw Material</span>
              </Link>
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                disabled={filteredMaterials.length === 0}
                className="h-10 px-3.5 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white hover:text-white border-none font-semibold text-xs shadow-sm gap-2 cursor-pointer"
                title="Export Raw Materials"
              >
                <Download className="size-4" />
                <span className="hidden sm:inline">Export</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 rounded-xl shadow-lg border-slate-200 bg-white">
              <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-500">
                Export ({filteredMaterials.length})
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleExportExcel}
                className="gap-2 text-xs font-medium py-2 cursor-pointer"
              >
                <FileSpreadsheet className="size-4 text-emerald-600" />
                Download Excel (.xlsx)
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={handleExportPDF}
                className="gap-2 text-xs font-medium py-2 cursor-pointer"
              >
                <Printer className="size-4 text-[#0284C7]" />
                Print / Save as PDF
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* 2. Filter Bar (6 filters matching Screenshot 1) */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
          {/* Select Supplier */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Select Supplier:</Label>
            <Select
              value={filterSupplier}
              onValueChange={(v) => {
                setFilterSupplier(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All Suppliers</SelectItem>
                {suppliers?.map((s: any) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name || s.supplierName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Start Date */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Start Date:</Label>
            <Input
              type="date"
              value={filterDateStart}
              onChange={(e) => {
                setFilterDateStart(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium"
            />
          </div>

          {/* End Date */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">End Date:</Label>
            <Input
              type="date"
              value={filterDateEnd}
              onChange={(e) => {
                setFilterDateEnd(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium"
            />
          </div>

          {/* Location */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Location:</Label>
            <Select
              value={filterLocation}
              onValueChange={(v) => {
                setFilterLocation(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All Locations</SelectItem>
                {locations?.map((l: any) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Select Shift */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Select Shift:</Label>
            <Select
              value={filterShift}
              onValueChange={(v) => {
                setFilterShift(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="Select" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Shifts</SelectItem>
                {shiftFilterOptions.map((shift) => (
                  <SelectItem key={shift} value={shift}>
                    {shift}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Select Product */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Select Product:</Label>
            <Select
              value={filterProduct}
              onValueChange={(v) => {
                setFilterProduct(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="Select" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All Products</SelectItem>
                {productFilterOptions.map((prod) => (
                  <SelectItem key={prod} value={prod}>
                    {prod}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            onClick={() => setCurrentPage(1)}
            className="h-9 px-5 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold cursor-pointer"
          >
            Filter
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleResetFilters}
            className="h-9 w-9 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white hover:text-white border-none cursor-pointer"
            title="Clear Filters"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* 3. KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Total Net Weight</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">
            {kpis.totalNetWeight.toFixed(2)}KG
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Total BL Net weight</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">
            {kpis.totalBLNetWeight.toFixed(2)}KG
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Grade A BL Net Weight</p>
          <p className="text-xl font-bold text-[#193A7B] tabular-nums">
            {kpis.totalGradeABL.toFixed(2)}KG
          </p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1.5">Total Receptions</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">{filteredMaterials.length}</p>
        </div>
      </div>

      {/* 4. Tabs & Table Card */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'date-location' | 'location' | 'raw')}
          className="w-full"
        >
          <div className="px-4 pt-3 border-b border-slate-200 bg-white">
            <TabsList className="bg-transparent h-auto p-0 gap-1 flex-wrap justify-start">
              <TabsTrigger
                value="date-location"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-[#193A7B] data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Raw Material Group by Shift date and Location
              </TabsTrigger>
              <TabsTrigger
                value="location"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-[#193A7B] data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Raw Material Group by Location
              </TabsTrigger>
              <TabsTrigger
                value="raw"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-[#193A7B] data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Raw materials
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Toolbar */}
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-white">
            <button
              type="button"
              onClick={() => setRefreshKey((k) => k + 1)}
              className="p-1.5 text-slate-500 hover:text-[#193A7B] hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
              title="Refresh"
            >
              <RotateCcw className="size-4" />
            </button>

            <div className="flex items-center gap-1.5">
              {showSearchInput ? (
                <div className="relative flex items-center">
                  <Search className="size-3.5 text-slate-400 absolute left-2.5" />
                  <Input
                    type="text"
                    placeholder="Search lot, supplier, product..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="h-8 w-60 text-xs pl-8 pr-7 rounded-md border-slate-200"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setShowSearchInput(false);
                    }}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowSearchInput(true)}
                  className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                  title="Search"
                >
                  <Search className="size-4" />
                </button>
              )}

              {activeTab === 'raw' && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                      title="Columns"
                    >
                      <Columns className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-56 p-2 rounded-xl shadow-lg border-slate-200 bg-white max-h-80 overflow-y-auto"
                  >
                    <div className="text-xs font-semibold text-slate-700 px-2 py-1">
                      Toggle Columns
                    </div>
                    <DropdownMenuSeparator className="my-1" />
                    {Object.keys(visibleColumns).map((col) => (
                      <DropdownMenuCheckboxItem
                        key={col}
                        checked={visibleColumns[col]}
                        onCheckedChange={(checked) =>
                          setVisibleColumns((prev) => ({ ...prev, [col]: Boolean(checked) }))
                        }
                        className="text-xs font-medium rounded-lg cursor-pointer py-1.5"
                      >
                        {columnLabels[col] || col}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                    title="Density"
                  >
                    <List className="size-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-36 p-1 rounded-xl shadow-lg border-slate-200 bg-white"
                >
                  {(['compact', 'normal', 'tall'] as const).map((d) => (
                    <DropdownMenuItem
                      key={d}
                      onClick={() => setDensity(d)}
                      className={cn(
                        'text-xs font-medium capitalize cursor-pointer py-1.5 px-2.5 rounded-md',
                        density === d && 'bg-slate-100 font-bold text-[#193A7B]'
                      )}
                    >
                      {d}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <button
                type="button"
                onClick={toggleFullscreen}
                className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                title="Toggle Fullscreen"
              >
                {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
              </button>
            </div>
          </div>

          {/* Tab 3: Raw Materials Listing */}
          {activeTab === 'raw' && (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-50/70 border-b border-slate-200/80">
                    <TableRow className="hover:bg-transparent">
                      {visibleColumns.actions && (
                        <TableHead className="w-[72px] text-xs font-semibold text-slate-700 py-3.5 pl-6">
                          Actions
                        </TableHead>
                      )}
                      {visibleColumns.lotNumber && renderSortHeader('Lot Number', 'lotNumber')}
                      {visibleColumns.product && renderSortHeader('Product', 'product')}
                      {visibleColumns.location && renderSortHeader('Location', 'location')}
                      {visibleColumns.dateTime && renderSortHeader('Date Time', 'dateTime')}
                      {visibleColumns.supplier && renderSortHeader('Supplier', 'supplier')}
                      {visibleColumns.note && renderSortHeader('Note', 'note')}
                      {visibleColumns.blNetWeight &&
                        renderSortHeader('BL Net Weight', 'blNetWeight')}
                      {visibleColumns.netWeight && renderSortHeader('Net Weight', 'netWeight')}
                      {visibleColumns.gradeABlNetWeight &&
                        renderSortHeader('Grade A BL Net Weight', 'gradeABlNetWeight')}
                      {visibleColumns.gradeBBlNetWeight &&
                        renderSortHeader('Grade B BL Net Weight', 'gradeBBlNetWeight')}
                      {visibleColumns.weightDifference &&
                        renderSortHeader('Weight Diff', 'weightDifference')}
                      {visibleColumns.decision && renderSortHeader('Decision', 'decision')}
                      {visibleColumns.shiftDate && (
                        <TableHead className="text-xs font-semibold text-slate-700 py-3.5 whitespace-nowrap">
                          Shift Date
                        </TableHead>
                      )}
                      {visibleColumns.shift && (
                        <TableHead className="text-xs font-semibold text-slate-700 py-3.5 whitespace-nowrap">
                          Shift
                        </TableHead>
                      )}
                      {visibleColumns.plateNumber && (
                        <TableHead className="text-xs font-semibold text-slate-700 py-3.5 whitespace-nowrap">
                          Plate Number
                        </TableHead>
                      )}
                    </TableRow>
                  </TableHeader>

                  <TableBody className="divide-y divide-slate-100">
                    {isLoading ? (
                      Array.from({ length: 5 }).map((_, i) => (
                        <TableRow key={i}>
                          <TableCell colSpan={visibleColCount} className="py-4 px-6">
                            <Skeleton className="h-7 w-full rounded-md" />
                          </TableCell>
                        </TableRow>
                      ))
                    ) : paginatedMaterials.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={visibleColCount} className="h-56 text-center text-slate-400">
                          <div className="flex flex-col items-center justify-center gap-2">
                            <Scale className="size-10 text-slate-300" />
                            <p className="text-sm font-medium">No raw material receptions found.</p>
                            {canAdd && (
                              <Link
                                href="/production/raw-materials/add"
                                className="text-xs font-semibold text-[#0284C7] hover:underline"
                              >
                                Add a new raw material reception
                              </Link>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : (
                      paginatedMaterials.map((rm: any) => {
                        const decisionVal = rm.decision || rm.status || 'Accepted';
                        const isRejected =
                          decisionVal.toLowerCase().includes('not') ||
                          decisionVal.toLowerCase().includes('rejet');

                        return (
                          <TableRow key={rm.id} className="hover:bg-slate-50/70 transition-colors">
                            {visibleColumns.actions && (
                              <TableCell className={cn('pl-6 pr-2', densityPadding)}>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                                    >
                                      <MoreHorizontal className="size-4" />
                                    </button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent
                                    align="start"
                                    className="w-52 p-1.5 rounded-xl shadow-lg border-slate-200 bg-white"
                                  >
                                    <DropdownMenuItem
                                      onClick={() => router.push(`/production/raw-materials/${rm.id}`)}
                                      className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                    >
                                      <Eye className="size-3.5 text-slate-500" /> View Details
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handlePrintSingleRow(rm)}
                                      className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                    >
                                      <Printer className="size-3.5 text-[#193A7B]" /> Print Raw Material
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handlePrintSupplierCopy(rm)}
                                      className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                    >
                                      <FileText className="size-3.5 text-indigo-600" /> RM Supplier
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handlePrintLotInfo(rm)}
                                      className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                    >
                                      <FileText className="size-3.5 text-[#0284C7]" /> Print Lot Info
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      onClick={() => handlePrintRawMaterialQuality(rm)}
                                      className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                    >
                                      <FileText className="size-3.5 text-emerald-600" /> Print RM Quality
                                    </DropdownMenuItem>
                                    {canUpdate && (
                                      <DropdownMenuItem
                                        onClick={() =>
                                          router.push(`/production/raw-materials/${rm.id}/edit`)
                                        }
                                        className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                      >
                                        <Edit className="size-3.5 text-amber-600" /> Edit
                                      </DropdownMenuItem>
                                    )}
                                    {canDelete && (
                                      <>
                                        <DropdownMenuSeparator className="my-1" />
                                        <DropdownMenuItem
                                          onClick={() =>
                                            setDeleteTarget({
                                              id: rm.id,
                                              lotNumber: rm.lotNumber || rm.id,
                                            })
                                          }
                                          className="py-2 px-3 text-xs font-medium text-rose-600 focus:text-rose-700 focus:bg-rose-50 gap-2 cursor-pointer rounded-lg"
                                        >
                                          <Trash2 className="size-3.5 text-rose-500" /> Delete
                                        </DropdownMenuItem>
                                      </>
                                    )}
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </TableCell>
                            )}

                            {visibleColumns.lotNumber && (
                              <TableCell className={cn('whitespace-nowrap', densityPadding)}>
                                <Link
                                  href={`/production/raw-materials/${rm.id}`}
                                  className="font-semibold text-[#193A7B] hover:text-[#0284C7] hover:underline"
                                >
                                  {rm.lotNumber || '—'}
                                </Link>
                              </TableCell>
                            )}

                            {visibleColumns.product && (
                              <TableCell
                                className={cn('text-slate-700 whitespace-nowrap font-medium', densityPadding)}
                              >
                                {getProductLabel(rm)}
                              </TableCell>
                            )}

                            {visibleColumns.location && (
                              <TableCell className={cn('text-slate-700 whitespace-nowrap', densityPadding)}>
                                {getLocName(rm.locationId)}
                              </TableCell>
                            )}

                            {visibleColumns.dateTime && (
                              <TableCell
                                className={cn(
                                  'text-slate-600 whitespace-nowrap tabular-nums',
                                  densityPadding
                                )}
                              >
                                {formatDateTimeCell(rm.dateTime)}
                              </TableCell>
                            )}

                            {visibleColumns.supplier && (
                              <TableCell
                                className={cn('text-slate-700 whitespace-nowrap font-medium', densityPadding)}
                              >
                                {getSupplierName(rm.supplierId)}
                              </TableCell>
                            )}

                            {visibleColumns.note && (
                              <TableCell className={cn('text-slate-600 max-w-[180px] truncate', densityPadding)}>
                                {rm.note || rm.remarks || '—'}
                              </TableCell>
                            )}

                            {visibleColumns.blNetWeight && (
                              <TableCell
                                className={cn(
                                  'text-slate-800 whitespace-nowrap tabular-nums font-medium',
                                  densityPadding
                                )}
                              >
                                {Number(rm.blNetWeight || 0).toFixed(2)} (KG)
                              </TableCell>
                            )}

                            {visibleColumns.netWeight && (
                              <TableCell
                                className={cn(
                                  'text-slate-900 whitespace-nowrap tabular-nums font-semibold',
                                  densityPadding
                                )}
                              >
                                {Number(rm.totalNetWeight || 0).toFixed(2)} (KG)
                              </TableCell>
                            )}

                            {visibleColumns.gradeABlNetWeight && (
                              <TableCell
                                className={cn(
                                  'text-slate-700 whitespace-nowrap tabular-nums',
                                  densityPadding
                                )}
                              >
                                {Number(rm.gradeABlNetWeight || 0).toFixed(2)} (KG)
                              </TableCell>
                            )}

                            {visibleColumns.gradeBBlNetWeight && (
                              <TableCell
                                className={cn(
                                  'text-slate-700 whitespace-nowrap tabular-nums',
                                  densityPadding
                                )}
                              >
                                {Number(rm.gradeBBlNetWeight || 0).toFixed(2)} (KG)
                              </TableCell>
                            )}

                            {visibleColumns.weightDifference && (() => {
                              const diff =
                                rm.weightDifference !== undefined
                                  ? Number(rm.weightDifference)
                                  : Number(rm.blNetWeight || 0) - Number(rm.totalNetWeight || 0);
                              return (
                                <TableCell
                                  className={cn(
                                    'whitespace-nowrap tabular-nums font-semibold',
                                    diff > 0
                                      ? 'text-amber-700'
                                      : diff < 0
                                        ? 'text-emerald-700'
                                        : 'text-slate-600',
                                    densityPadding
                                  )}
                                >
                                  {diff > 0 ? '+' : ''}
                                  {diff.toFixed(2)} (KG)
                                </TableCell>
                              );
                            })()}

                            {visibleColumns.decision && (
                              <TableCell className={cn('whitespace-nowrap', densityPadding)}>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'text-[11px] font-semibold',
                                    isRejected
                                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  )}
                                >
                                  {decisionVal}
                                </Badge>
                              </TableCell>
                            )}

                            {visibleColumns.shiftDate && (
                              <TableCell className={cn('text-slate-600 whitespace-nowrap tabular-nums', densityPadding)}>
                                {rm.shiftDate || rm.date || (rm.dateTime ? String(rm.dateTime).substring(0, 10) : '—')}
                              </TableCell>
                            )}

                            {visibleColumns.shift && (
                              <TableCell className={cn('text-slate-600 whitespace-nowrap', densityPadding)}>
                                {rm.shift || '—'}
                              </TableCell>
                            )}

                            {visibleColumns.plateNumber && (
                              <TableCell
                                className={cn('text-slate-600 whitespace-nowrap font-mono', densityPadding)}
                              >
                                {rm.plateNumber || '—'}
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              {/* Pagination Footer */}
              <div className="px-5 py-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 bg-slate-50/40">
                <div className="flex items-center gap-3">
                  <span>
                    Showing {startIndex} to {endIndex} of {totalRows} entries
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>Rows per page:</span>
                    <select
                      value={rowsPerPage}
                      onChange={(e) => {
                        setRowsPerPage(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="h-7 px-2 border border-slate-200 rounded-md bg-white text-slate-700 text-xs cursor-pointer"
                    >
                      <option value={10}>10</option>
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2.5 rounded-lg border-slate-200 text-slate-600 cursor-pointer"
                  >
                    <ChevronLeft className="size-3.5 mr-1" />
                    Previous
                  </Button>
                  <span className="px-3 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg tabular-nums">
                    {currentPage} / {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={currentPage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 px-2.5 rounded-lg border-slate-200 text-slate-600 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="size-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            </>
          )}

          {/* Tab 2: Group By Location */}
          {activeTab === 'location' && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/70 border-b border-slate-200/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 pl-6">
                      Location
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      BL Net Weight
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Net Weight
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Grade A BL Net Weight
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right pr-6">
                      No. of Receptions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100">
                  {groupByLocationData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-44 text-center text-slate-400">
                        No location data available.
                      </TableCell>
                    </TableRow>
                  ) : (
                    groupByLocationData.map((item) => (
                      <TableRow key={item.locationId} className="hover:bg-slate-50/70">
                        <TableCell className={cn('pl-6 font-semibold', densityPadding)}>
                          <Link
                            href={`/production/raw-materials/group-by-location/${encodeURIComponent(item.locationId)}`}
                            className="text-[#193A7B] hover:text-[#0284C7] hover:underline"
                          >
                            {item.locationName}
                          </Link>
                        </TableCell>
                        <TableCell className={cn('text-right tabular-nums', densityPadding)}>
                          {item.blNetWeight.toFixed(2)} (KG)
                        </TableCell>
                        <TableCell className={cn('text-right font-semibold tabular-nums', densityPadding)}>
                          {item.netWeight.toFixed(2)} (KG)
                        </TableCell>
                        <TableCell className={cn('text-right tabular-nums', densityPadding)}>
                          {item.gradeABlNetWeight.toFixed(2)} (KG)
                        </TableCell>
                        <TableCell className={cn('pr-6 text-right font-semibold tabular-nums', densityPadding)}>
                          {item.count}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Tab 1: Group By Shift Date & Location */}
          {activeTab === 'date-location' && (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/70 border-b border-slate-200/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 pl-6">
                      Shift Date
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                      Location
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      BL Net Weight
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Net Weight
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Grade A BL Net Weight
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right pr-6">
                      No. of Receptions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100">
                  {groupByShiftDateAndLocationData.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="h-44 text-center text-slate-400">
                        No shift date &amp; location data available.
                      </TableCell>
                    </TableRow>
                  ) : (
                    groupByShiftDateAndLocationData.map((item) => (
                      <TableRow
                        key={`${item.shiftDate}__${item.locationId}`}
                        className="hover:bg-slate-50/70"
                      >
                        <TableCell className={cn('pl-6 font-medium tabular-nums', densityPadding)}>
                          {item.shiftDate}
                        </TableCell>
                        <TableCell className={cn('font-semibold', densityPadding)}>
                          <Link
                            href={`/production/raw-materials/group-by-shift-date-and-location/${encodeURIComponent(`${item.shiftDate}__${item.locationId}`)}`}
                            className="text-[#193A7B] hover:text-[#0284C7] hover:underline"
                          >
                            {item.locationName}
                          </Link>
                        </TableCell>
                        <TableCell className={cn('text-right tabular-nums', densityPadding)}>
                          {item.blNetWeight.toFixed(2)} (KG)
                        </TableCell>
                        <TableCell className={cn('text-right font-semibold tabular-nums', densityPadding)}>
                          {item.netWeight.toFixed(2)} (KG)
                        </TableCell>
                        <TableCell className={cn('text-right tabular-nums', densityPadding)}>
                          {item.gradeABlNetWeight.toFixed(2)} (KG)
                        </TableCell>
                        <TableCell className={cn('pr-6 text-right font-semibold tabular-nums', densityPadding)}>
                          {item.count}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </Tabs>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl max-w-md bg-white border border-slate-200 p-6 shadow-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-slate-900">
              Delete Raw Material Reception?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-500 mt-1">
              Are you sure you want to delete lot{' '}
              <span className="font-bold text-slate-800">{deleteTarget?.lotNumber}</span> and all
              associated pallets? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-5 flex items-center gap-2">
            <AlertDialogCancel disabled={isDeleting} className="rounded-lg text-xs font-semibold">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDeleteRawMaterial();
              }}
              disabled={isDeleting}
              className="rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white gap-2"
            >
              {isDeleting && <Loader2 className="size-3.5 animate-spin" />}
              {isDeleting ? 'Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
