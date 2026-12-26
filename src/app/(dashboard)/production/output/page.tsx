'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useCollection,
  useFirestore,
  useMemoFirebase,
  useUser,
} from '@/firebase';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from '@/firebase/firestore-override';
import { useSeason } from '@/contexts/SeasonContext';
import { usePermissions } from '@/hooks/use-permissions';
import {
  checkOutputPalletUsedDownstream,
  getProductDisplayName,
  isFinishedOutput,
  isSemiFinishedOutput,
  printProductionOutputThermalLabel,
  resolveOutputStage,
} from '@/lib/production-output-logic';
import {
  exportProductionOutputExcel,
  generateProductionOutputPDF,
  type ProductionOutputExportRow,
} from '@/lib/export-production-output-pdf';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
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
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  Eye,
  FileSpreadsheet,
  Loader2,
  MapPin,
  MoreHorizontal,
  Package,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

type TabKey = 'group-by' | 'all' | 'finished' | 'semi-finished';

const STORAGE_KEY = 'ffi_prod_output_table_state_v1';

export default function ProductionOutputPage() {
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const { currentSeason } = useSeason();
  const { canAdd, canUpdate, canDelete } = usePermissions('production.output');

  // Persistent Table & Filter State
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [locationFilter, setLocationFilter] = useState('all');
  const [shiftFilter, setShiftFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [sortField, setSortField] = useState<'createdAt' | 'shiftDate' | 'barcode' | 'netWeight'>('createdAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [hydrated, setHydrated] = useState(false);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; barcode: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Restore saved table state from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.activeTab) setActiveTab(parsed.activeTab);
        if (parsed.rowsPerPage) setRowsPerPage(Number(parsed.rowsPerPage) || 25);
        if (parsed.sortField) setSortField(parsed.sortField);
        if (parsed.sortDirection) setSortDirection(parsed.sortDirection);
        if (parsed.locationFilter) setLocationFilter(parsed.locationFilter);
        if (parsed.shiftFilter) setShiftFilter(parsed.shiftFilter);
        if (parsed.productFilter) setProductFilter(parsed.productFilter);
        if (parsed.startDate) setStartDate(parsed.startDate);
        if (parsed.endDate) setEndDate(parsed.endDate);
      }
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          activeTab,
          rowsPerPage,
          sortField,
          sortDirection,
          locationFilter,
          shiftFilter,
          productFilter,
          startDate,
          endDate,
        })
      );
    } catch {
      // ignore
    }
  }, [
    hydrated,
    activeTab,
    rowsPerPage,
    sortField,
    sortDirection,
    locationFilter,
    shiftFilter,
    productFilter,
    startDate,
    endDate,
  ]);

  // Firestore Collections
  const seasonsQuery = useMemoFirebase(() => (db ? collection(db, 'seasons') : null), [db]);
  const outputQuery = useMemoFirebase(
    () => (db && user ? collection(db, 'production_output') : null),
    [db, user]
  );
  const locationsQuery = useMemoFirebase(
    () => (db && user ? collection(db, 'processing_lines') : null),
    [db, user]
  );
  const productsQuery = useMemoFirebase(
    () => (db && user ? collection(db, 'products') : null),
    [db, user]
  );

  const { data: seasons } = useCollection(seasonsQuery);
  const { data: outputs, isLoading } = useCollection(outputQuery);
  const { data: locations } = useCollection(locationsQuery);
  const { data: products } = useCollection(productsQuery);

  const defaultSeason = useMemo(() => seasons?.find((s: any) => s.isDefault), [seasons]);

  const getLocObj = (id: string) => locations?.find((l: any) => l.id === id);
  const getLocName = (output: any) =>
    getLocObj(output.locationId)?.title || output.locationName || '—';

  const getOutputProductSummary = (output: any): string => {
    if (output.productNameSummary) return output.productNameSummary;
    if (Array.isArray(output.items) && output.items.length > 0) {
      const unique = Array.from(
        new Set(
          output.items
            .map((it: any) => {
              const p = products?.find((pr: any) => pr.id === it.productId);
              return it.productName || getProductDisplayName(p) || '';
            })
            .filter(Boolean)
        )
      );
      if (unique.length > 0) return unique.join(' | ');
    }
    return '—';
  };

  const getOutputNetWeight = (output: any): number => {
    if (output.totalNetWeight !== undefined && output.totalNetWeight !== null) {
      return Number(output.totalNetWeight) || 0;
    }
    if (Array.isArray(output.items)) {
      return output.items.reduce((s: number, i: any) => s + (Number(i.netWeight) || 0), 0);
    }
    return 0;
  };

  const getOutputGrossWeight = (output: any): number => {
    if (output.totalGrossWeight !== undefined && output.totalGrossWeight !== null) {
      return Number(output.totalGrossWeight) || 0;
    }
    if (Array.isArray(output.items)) {
      return output.items.reduce((s: number, i: any) => s + (Number(i.grossWeight) || 0), 0);
    }
    return 0;
  };

  const getOutputBoxes = (output: any): number => {
    if (output.totalNumberOfBoxes !== undefined && output.totalNumberOfBoxes !== null) {
      return Number(output.totalNumberOfBoxes) || 0;
    }
    if (Array.isArray(output.items)) {
      return output.items.reduce((s: number, i: any) => s + (Number(i.numberOfBoxes) || 0), 0);
    }
    return 0;
  };

  // Product Filter options
  const productFilterOptions = useMemo(() => {
    const set = new Set<string>();
    (products || []).forEach((p: any) => {
      const label = getProductDisplayName(p);
      if (label) set.add(label);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  // Season + Filter + Search + Sort
  const filteredOutputs = useMemo(() => {
    if (!outputs) return [];

    const list = outputs.filter((item: any) => {
      // Strict active season filter
      const docSeasonId = item.season_id || item.seasonId;
      if (currentSeason?.id) {
        if (docSeasonId) {
          if (docSeasonId !== currentSeason.id) return false;
        } else if (defaultSeason?.id && currentSeason.id !== defaultSeason.id) {
          return false;
        }
      }

      if (locationFilter !== 'all' && item.locationId !== locationFilter) return false;

      if (shiftFilter !== 'all') {
        const normalizedShift = String(item.shift || '').replace(/[^0-9]/g, '');
        if (normalizedShift !== shiftFilter) return false;
      }

      const sDate =
        item.shiftDate || (item.dateTime ? String(item.dateTime).substring(0, 10) : '');
      if (startDate && sDate && sDate < startDate) return false;
      if (endDate && sDate && sDate > endDate) return false;

      const prodSummary = getOutputProductSummary(item);
      if (productFilter !== 'all') {
        if (!prodSummary.toLowerCase().includes(productFilter.toLowerCase())) return false;
      }

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const hay = [
          item.barcode,
          item.lotNumber,
          item.rawMaterialLotNumber,
          item.supplierName,
          prodSummary,
          getLocName(item),
          item.packagingTypeName,
          item.orderPoNumber,
          resolveOutputStage(item),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    const getTimestamp = (item: any) => {
      if (item?.createdAt?.toMillis) return item.createdAt.toMillis();
      if (item?.createdAt?.seconds) return item.createdAt.seconds * 1000;
      if (item?.dateTime) {
        const t = new Date(item.dateTime).getTime();
        if (!isNaN(t)) return t;
      }
      return 0;
    };

    list.sort((a: any, b: any) => {
      let cmp = 0;
      switch (sortField) {
        case 'barcode':
          cmp = String(a.barcode || '').localeCompare(String(b.barcode || ''));
          break;
        case 'shiftDate':
          cmp = String(a.shiftDate || '').localeCompare(String(b.shiftDate || ''));
          break;
        case 'netWeight':
          cmp = getOutputNetWeight(a) - getOutputNetWeight(b);
          break;
        case 'createdAt':
        default:
          cmp = getTimestamp(a) - getTimestamp(b);
          break;
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [
    outputs,
    currentSeason,
    defaultSeason,
    locationFilter,
    shiftFilter,
    startDate,
    endDate,
    productFilter,
    searchTerm,
    sortField,
    sortDirection,
    locations,
    products,
  ]);

  // Tab subsets
  const finishedOutputs = useMemo(
    () => filteredOutputs.filter((o: any) => isFinishedOutput(o)),
    [filteredOutputs]
  );

  const semiFinishedOutputs = useMemo(
    () => filteredOutputs.filter((o: any) => isSemiFinishedOutput(o)),
    [filteredOutputs]
  );

  // Tab 1: Group By Shift Date & Location
  const groupedByShiftLocation = useMemo(() => {
    const map: Record<
      string,
      {
        shiftDate: string;
        locationId: string;
        locationName: string;
        totalPallets: number;
        totalBoxes: number;
        finishedNetWeight: number;
        semiFinishedNetWeight: number;
        totalNetWeight: number;
      }
    > = {};

    filteredOutputs.forEach((output: any) => {
      const sDate =
        output.shiftDate ||
        (output.dateTime ? String(output.dateTime).substring(0, 10) : 'No Date');
      const locId = output.locationId || 'unknown';
      const locName = getLocName(output);
      const key = `${sDate}__${locId}`;

      if (!map[key]) {
        map[key] = {
          shiftDate: sDate,
          locationId: locId,
          locationName: locName,
          totalPallets: 0,
          totalBoxes: 0,
          finishedNetWeight: 0,
          semiFinishedNetWeight: 0,
          totalNetWeight: 0,
        };
      }

      const net = getOutputNetWeight(output);
      map[key].totalPallets += 1;
      map[key].totalBoxes += getOutputBoxes(output);
      map[key].totalNetWeight += net;

      if (isSemiFinishedOutput(output) && !isFinishedOutput(output)) {
        map[key].semiFinishedNetWeight += net;
      } else if (isFinishedOutput(output) && !isSemiFinishedOutput(output)) {
        map[key].finishedNetWeight += net;
      } else if (Array.isArray(output.items)) {
        output.items.forEach((it: any) => {
          const w = Number(it.netWeight) || 0;
          if (String(it.outputType || '').toLowerCase().includes('semi')) {
            map[key].semiFinishedNetWeight += w;
          } else {
            map[key].finishedNetWeight += w;
          }
        });
      }
    });

    return Object.values(map).sort((a, b) => {
      if (b.shiftDate !== a.shiftDate) return b.shiftDate.localeCompare(a.shiftDate);
      return b.totalNetWeight - a.totalNetWeight;
    });
  }, [filteredOutputs, locations]);

  // KPIs
  const kpis = useMemo(() => {
    let finishedKg = 0;
    let semiFinishedKg = 0;
    let totalBoxes = 0;

    filteredOutputs.forEach((o: any) => {
      totalBoxes += getOutputBoxes(o);
      if (Array.isArray(o.items) && o.items.length > 0) {
        o.items.forEach((it: any) => {
          const w = Number(it.netWeight) || 0;
          const stage = it.outputType
            ? String(it.outputType).toLowerCase()
            : resolveOutputStage(o).toLowerCase();
          if (stage.includes('semi')) semiFinishedKg += w;
          else finishedKg += w;
        });
      } else {
        const w = getOutputNetWeight(o);
        if (isSemiFinishedOutput(o)) semiFinishedKg += w;
        else finishedKg += w;
      }
    });

    return {
      totalPallets: filteredOutputs.length,
      finishedKg,
      semiFinishedKg,
      totalBoxes,
    };
  }, [filteredOutputs]);

  // Active tab list & pagination
  const activeTabList = useMemo(() => {
    if (activeTab === 'finished') return finishedOutputs;
    if (activeTab === 'semi-finished') return semiFinishedOutputs;
    return filteredOutputs;
  }, [activeTab, filteredOutputs, finishedOutputs, semiFinishedOutputs]);

  const totalRows = activeTabList.length;
  const totalPages = Math.ceil(totalRows / rowsPerPage) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return activeTabList.slice(start, start + rowsPerPage);
  }, [activeTabList, safePage, rowsPerPage]);

  // Delete with downstream consumption/shipment guard + FEUILLARD cleanup
  const confirmDelete = async () => {
    if (!deleteTarget || !db) return;
    setIsDeleting(true);
    try {
      const block = await checkOutputPalletUsedDownstream(
        db,
        deleteTarget.id,
        deleteTarget.barcode
      );
      if (block) {
        toast({
          variant: 'destructive',
          title: 'Cannot Delete Output Pallet',
          description: `Pallet ${deleteTarget.barcode} is already linked to ${block.usedIn} (${block.reference}). Remove it there first.`,
        });
        setIsDeleting(false);
        return;
      }

      const docRef = doc(db, 'production_output', deleteTarget.id);
      const snap = await getDoc(docRef);
      const locationId = snap.exists() ? snap.data().locationId : null;

      // Remove associated FEUILLARD consumption record
      const stockQ = query(
        collection(db, 'stock_situations'),
        where('sourceId', '==', deleteTarget.id),
        where('sourceType', '==', 'production_consumption')
      );
      const stockDocs = await getDocs(stockQ);
      for (const d of stockDocs.docs) {
        await deleteDoc(doc(db, 'stock_situations', d.id));
      }

      await deleteDoc(docRef);

      if (locationId) {
        const { recalculateStockCounters } = await import('@/lib/stock-situation-utils');
        await recalculateStockCounters(db, locationId);
      }

      toast({
        title: 'Deleted',
        description: `Pallet ${deleteTarget.barcode} deleted successfully.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete production output.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Enrich output object with station regulatory numbers for PDF
  const buildOutputForPrint = (output: any) => {
    const loc = getLocObj(output.locationId);
    const processedItems = (output.items || []).map((it: any) => {
      const p = products?.find((pr: any) => pr.id === it.productId);
      return {
        ...it,
        productName: it.productName || getProductDisplayName(p) || '—',
      };
    });

    return {
      ...output,
      locationName: getLocName(output),
      stationNumber: output.stationNumber || loc?.stationNumber || '',
      onssaNumber: output.onssaNumber || loc?.onssaNumber || '',
      exportatorNumber: output.exportatorNumber || loc?.exportatorNumber || '',
      items: processedItems,
    };
  };

  const handlePrintPalletLabel = async (output: any) => {
    const enriched = buildOutputForPrint(output);
    if (isSemiFinishedOutput(enriched) && !isFinishedOutput(enriched)) {
      const ok = await printProductionOutputThermalLabel(enriched);
      if (!ok) {
        toast({
          variant: 'destructive',
          title: 'Popup Blocked',
          description: 'Please allow popups to print the thermal barcode label.',
        });
      }
    } else {
      await generateProductionOutputPDF(enriched);
    }
  };

  const handleDownloadPDF = async (output: any) => {
    try {
      await generateProductionOutputPDF(buildOutputForPrint(output));
    } catch (err) {
      console.error('PDF error:', err);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to generate PDF.' });
    }
  };

  const handleExportExcel = async () => {
    const source = activeTab === 'group-by' ? filteredOutputs : activeTabList;
    if (source.length === 0) {
      toast({ title: 'No Data', description: 'There are no rows to export.' });
      return;
    }

    const rows: ProductionOutputExportRow[] = source.map((o: any) => ({
      barcode: o.barcode || o.id?.slice(-6).toUpperCase() || '',
      lotNumber: o.lotNumber || o.rawMaterialLotNumber || o.items?.[0]?.lotNumber || '',
      supplierName: o.supplierName || '',
      productName: getOutputProductSummary(o),
      outputType: resolveOutputStage(o),
      dateTime: o.dateTime ? String(o.dateTime).replace('T', ' ') : '',
      shift: String(o.shift || ''),
      shiftDate: o.shiftDate || '',
      netWeight: getOutputNetWeight(o),
      numberOfBoxes: getOutputBoxes(o),
      packagingTypeName: o.packagingTypeName || '',
      locationName: getLocName(o),
    }));

    await exportProductionOutputExcel(rows);
  };

  const handleSort = (field: 'createdAt' | 'shiftDate' | 'barcode' | 'netWeight') => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
    setCurrentPage(1);
  };

  const resetFilters = () => {
    setSearchTerm('');
    setStartDate('');
    setEndDate('');
    setLocationFilter('all');
    setShiftFilter('all');
    setProductFilter('all');
    setCurrentPage(1);
  };

  const renderPalletTable = (rows: any[]) => (
    <>
      <div className="overflow-x-auto">
        <Table className="min-w-[1380px]">
          <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[70px] text-xs font-semibold text-slate-700 py-3.5 pl-6">
                Actions
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                <button
                  type="button"
                  onClick={() => handleSort('barcode')}
                  className="inline-flex items-center gap-1 hover:text-[#193A7B] cursor-pointer"
                >
                  Barcode <ArrowUpDown className="size-3.5 opacity-60" />
                </button>
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                Output Type
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                Product
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                RM Lot Number
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                Supplier
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                Location
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                <button
                  type="button"
                  onClick={() => handleSort('shiftDate')}
                  className="inline-flex items-center gap-1 hover:text-[#193A7B] cursor-pointer"
                >
                  Shift Date <ArrowUpDown className="size-3.5 opacity-60" />
                </button>
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">Shift</TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                Packaging
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                Boxes
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                Gross (KG)
              </TableHead>
              <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right pr-6">
                <button
                  type="button"
                  onClick={() => handleSort('netWeight')}
                  className="inline-flex items-center gap-1 hover:text-[#193A7B] cursor-pointer"
                >
                  Net (KG) <ArrowUpDown className="size-3.5 opacity-60" />
                </button>
              </TableHead>
            </TableRow>
          </TableHeader>

          <TableBody className="divide-y divide-slate-100">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={13} className="py-4 px-6">
                    <Skeleton className="h-7 w-full rounded-md" />
                  </TableCell>
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={13} className="h-52 text-center text-slate-400">
                  <div className="flex flex-col items-center justify-center gap-2">
                    <Package className="size-10 text-slate-300" />
                    <p className="text-sm font-medium">No production outputs found.</p>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((output: any) => {
                const stage = resolveOutputStage(output);
                const isSemi = isSemiFinishedOutput(output);
                const netKg = getOutputNetWeight(output);
                const grossKg = getOutputGrossWeight(output);
                const boxes = getOutputBoxes(output);

                return (
                  <TableRow key={output.id} className="hover:bg-slate-50/70 transition-colors text-xs">
                    <TableCell className="pl-6 py-3">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                          >
                            <MoreHorizontal className="size-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="start"
                          className="w-52 p-1.5 rounded-xl shadow-lg border-slate-200 bg-white"
                        >
                          <DropdownMenuItem
                            onClick={() => router.push(`/production/output/${output.id}`)}
                            className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                          >
                            <Eye className="size-3.5 text-slate-500" /> View Details
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => handlePrintPalletLabel(output)}
                            className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                          >
                            <Printer className="size-3.5 text-[#0284C7]" />
                            {isSemi && !isFinishedOutput(output)
                              ? 'Print Thermal Label'
                              : 'Print Pallet Label (PDF)'}
                          </DropdownMenuItem>
                          {isSemi && !isFinishedOutput(output) && (
                            <DropdownMenuItem
                              onClick={() => handleDownloadPDF(output)}
                              className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                            >
                              <Download className="size-3.5 text-indigo-600" /> Download PDF
                            </DropdownMenuItem>
                          )}
                          {canUpdate && (
                            <DropdownMenuItem
                              onClick={() => router.push(`/production/output/${output.id}/edit`)}
                              className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                            >
                              <Edit2 className="size-3.5 text-amber-600" /> Edit
                            </DropdownMenuItem>
                          )}
                          {canDelete && (
                            <>
                              <DropdownMenuSeparator className="my-1" />
                              <DropdownMenuItem
                                onClick={() =>
                                  setDeleteTarget({
                                    id: output.id,
                                    barcode: output.barcode || output.id,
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
                    <TableCell className="py-3 whitespace-nowrap">
                      <Link
                        href={`/production/output/${output.id}`}
                        className="font-mono font-bold text-[#193A7B] hover:text-[#0284C7] hover:underline"
                      >
                        {output.barcode || output.id?.slice(-6).toUpperCase()}
                      </Link>
                    </TableCell>
                    <TableCell className="py-3 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[11px] font-semibold',
                          isSemi && !isFinishedOutput(output)
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : isSemi && isFinishedOutput(output)
                              ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        )}
                      >
                        {stage}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3 font-medium text-slate-800 max-w-[240px] truncate">
                      {getOutputProductSummary(output)}
                    </TableCell>
                    <TableCell className="py-3 font-mono text-slate-700 whitespace-nowrap">
                      {output.lotNumber ||
                        output.rawMaterialLotNumber ||
                        output.items?.[0]?.lotNumber ||
                        '—'}
                    </TableCell>
                    <TableCell className="py-3 text-slate-700 whitespace-nowrap">
                      {output.supplierName || '—'}
                    </TableCell>
                    <TableCell className="py-3 text-slate-700 whitespace-nowrap font-medium">
                      {getLocName(output)}
                    </TableCell>
                    <TableCell className="py-3 text-slate-600 whitespace-nowrap tabular-nums">
                      {output.shiftDate || '—'}
                    </TableCell>
                    <TableCell className="py-3 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className="bg-slate-50 text-slate-700 border-slate-200 text-[11px] font-semibold"
                      >
                        Shift {output.shift || '—'}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3 text-slate-600 whitespace-nowrap max-w-[160px] truncate">
                      {output.packagingTypeName || '—'}
                    </TableCell>
                    <TableCell className="py-3 text-right tabular-nums font-medium">
                      {boxes}
                    </TableCell>
                    <TableCell className="py-3 text-right tabular-nums text-slate-600">
                      {grossKg.toFixed(2)}
                    </TableCell>
                    <TableCell className="py-3 pr-6 text-right tabular-nums font-bold text-slate-900">
                      {netKg.toFixed(2)} KG
                    </TableCell>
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
            Showing {totalRows === 0 ? 0 : (safePage - 1) * rowsPerPage + 1} to{' '}
            {Math.min(safePage * rowsPerPage, totalRows)} of {totalRows} pallets
          </span>
          <div className="flex items-center gap-1.5">
            <span>Rows:</span>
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
            disabled={safePage <= 1}
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            className="h-8 px-2.5 rounded-lg border-slate-200 text-slate-600 cursor-pointer"
          >
            <ChevronLeft className="size-3.5 mr-1" /> Previous
          </Button>
          <span className="px-3 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg tabular-nums">
            {safePage} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={safePage >= totalPages}
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            className="h-8 px-2.5 rounded-lg border-slate-200 text-slate-600 cursor-pointer"
          >
            Next <ChevronRight className="size-3.5 ml-1" />
          </Button>
        </div>
      </div>
    </>
  );

  return (
    <div className="w-full p-6 md:p-8 space-y-6 animate-in fade-in duration-300 max-w-[1600px] mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Production Output</h1>
          <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
            <Link href="/overview" className="hover:text-[#193A7B]">
              Profile
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-700">Production Output Listing</span>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportExcel}
            disabled={filteredOutputs.length === 0}
            className="h-10 px-4 rounded-lg border-slate-200 bg-white text-slate-700 hover:text-[#193A7B] font-semibold text-xs gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="size-4 text-emerald-600" />
            Export Excel
          </Button>
          {canAdd && (
            <Button
              asChild
              className="h-10 px-4 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2 cursor-pointer"
            >
              <Link href="/production/output/add">
                <Plus className="size-4 stroke-[2.5]" />
                Add Production Output
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Search</Label>
            <div className="relative">
              <Search className="size-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Barcode, Lot, Supplier..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-10 pl-8 rounded-lg border-slate-200 bg-white text-xs font-medium"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Start Date (Shift Date)</Label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">End Date (Shift Date)</Label>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setCurrentPage(1);
              }}
              className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Location</Label>
            <Select
              value={locationFilter}
              onValueChange={(v) => {
                setLocationFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="All Locations" />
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

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Shift</Label>
            <Select
              value={shiftFilter}
              onValueChange={(v) => {
                setShiftFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="All Shifts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Shifts</SelectItem>
                <SelectItem value="1">Shift 1</SelectItem>
                <SelectItem value="2">Shift 2</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Product</Label>
            <Select
              value={productFilter}
              onValueChange={(v) => {
                setProductFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 bg-white text-xs font-medium">
                <SelectValue placeholder="All Products" />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All Products</SelectItem>
                {productFilterOptions.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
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
            onClick={resetFilters}
            className="h-9 w-9 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white hover:text-white border-none cursor-pointer"
            title="Clear Filters"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Pallets</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">{kpis.totalPallets}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Finished Output (Net)</p>
          <p className="text-xl font-bold text-emerald-700 tabular-nums">
            {kpis.finishedKg.toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Semi Finished (Net)</p>
          <p className="text-xl font-bold text-amber-700 tabular-nums">
            {kpis.semiFinishedKg.toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Boxes</p>
          <p className="text-xl font-bold text-[#193A7B] tabular-nums">{kpis.totalBoxes}</p>
        </div>
      </div>

      {/* 4-Tab Card */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <Tabs
          value={activeTab}
          onValueChange={(v) => {
            setActiveTab(v as TabKey);
            setCurrentPage(1);
          }}
          className="w-full"
        >
          <div className="px-4 pt-3 border-b border-slate-200 bg-white">
            <TabsList className="bg-transparent h-auto p-0 gap-1 flex-wrap justify-start">
              <TabsTrigger
                value="group-by"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-[#193A7B] data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Group By Shift Date &amp; Location
              </TabsTrigger>
              <TabsTrigger
                value="all"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-[#193A7B] data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Productions Output ({filteredOutputs.length})
              </TabsTrigger>
              <TabsTrigger
                value="finished"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Finished Output ({finishedOutputs.length})
              </TabsTrigger>
              <TabsTrigger
                value="semi-finished"
                className="rounded-t-lg rounded-b-none border border-transparent data-[state=active]:border-slate-200 data-[state=active]:border-b-white data-[state=active]:bg-white data-[state=active]:text-amber-700 data-[state=active]:shadow-none px-4 py-2.5 text-xs font-semibold text-slate-500 -mb-px cursor-pointer"
              >
                Semi Finished Output ({semiFinishedOutputs.length})
              </TabsTrigger>
            </TabsList>
          </div>

          {activeTab === 'group-by' ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 pl-6">
                      Shift Date
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                      Location
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Pallets
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Total Boxes
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Finished (KG)
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                      Semi Finished (KG)
                    </TableHead>
                    <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right pr-6">
                      Total Net Weight (KG)
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100 text-xs">
                  {groupedByShiftLocation.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="h-44 text-center text-slate-400">
                        No shift date &amp; location groups found.
                      </TableCell>
                    </TableRow>
                  ) : (
                    groupedByShiftLocation.map((g) => {
                      const drillUrl = `/production/output/group-by?date=${encodeURIComponent(g.shiftDate)}&locationId=${encodeURIComponent(g.locationId)}`;
                      return (
                        <TableRow key={`${g.shiftDate}__${g.locationId}`} className="hover:bg-slate-50/70">
                          <TableCell className="pl-6 py-3.5 font-semibold tabular-nums">
                            <Link
                              href={drillUrl}
                              className="text-[#193A7B] hover:text-[#0284C7] hover:underline"
                            >
                              {g.shiftDate}
                            </Link>
                          </TableCell>
                          <TableCell className="py-3.5 font-semibold">
                            <Link
                              href={drillUrl}
                              className="inline-flex items-center gap-1.5 text-[#193A7B] hover:text-[#0284C7] hover:underline"
                            >
                              <MapPin className="size-3.5 text-[#0284C7]" />
                              {g.locationName}
                            </Link>
                          </TableCell>
                          <TableCell className="py-3.5 text-right font-semibold tabular-nums">
                            {g.totalPallets}
                          </TableCell>
                          <TableCell className="py-3.5 text-right tabular-nums">
                            {g.totalBoxes}
                          </TableCell>
                          <TableCell className="py-3.5 text-right tabular-nums font-semibold text-emerald-700">
                            {g.finishedNetWeight.toFixed(2)} KG
                          </TableCell>
                          <TableCell className="py-3.5 text-right tabular-nums font-semibold text-amber-700">
                            {g.semiFinishedNetWeight.toFixed(2)} KG
                          </TableCell>
                          <TableCell className="py-3.5 pr-6 text-right tabular-nums font-bold text-slate-900">
                            {g.totalNetWeight.toFixed(2)} KG
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          ) : (
            renderPalletTable(paginatedRows)
          )}
        </Tabs>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl max-w-md bg-white border border-slate-200 p-6 shadow-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-slate-900">
              Delete Production Output Pallet?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-500 mt-1">
              Are you sure you want to delete pallet{' '}
              <span className="font-mono font-bold text-slate-800">{deleteTarget?.barcode}</span>?
              This also removes its linked FEUILLARD consumption movement.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-5 flex items-center gap-2">
            <AlertDialogCancel disabled={isDeleting} className="rounded-lg text-xs font-semibold">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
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
