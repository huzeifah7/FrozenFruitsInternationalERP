'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { 
  collection, 
  query, 
  orderBy, 
  onSnapshot,
  deleteDoc,
  doc,
  getDocs
} from '@/firebase/firestore-override';
import { useFirestore, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem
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
  MoreHorizontal, 
  Plus, 
  Search, 
  Download,
  Trash2,
  Eye,
  Edit,
  Columns,
  List,
  Maximize2,
  Minimize2,
  ArrowUpDown,
  Equal,
  MoreVertical,
  X,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  ShieldCheck,
  CalendarClock,
  Building2,
  FileText,
  Layers,
  Loader2
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { UserDisplayName } from '@/components/dashboard/user-display-name';
import { cn } from '@/lib/utils';

interface LabAnalysisRecord {
  id: string;
  analysisName?: string;
  labName?: string;
  rmLotOrFarm?: string;
  productId?: string;
  productName?: string;
  product?: string;
  productType?: string;
  farmId?: string;
  farmName?: string;
  farm?: string;
  processingLineId?: string;
  processingLineName?: string;
  processingLine?: string;
  date?: string;
  price?: number | string;
  currency?: string;
  fileUrl?: string;
  fileName?: string;
  note?: string;
  createdAt?: any;
  createdBy?: string;
  createdByEmail?: string;
  createdByDisplayName?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByEmail?: string;
  updatedByDisplayName?: string;
  updatedByName?: string;
}

export default function LabAnalysisPage() {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  // --- DYNAMIC DATA STATE (NO STATIC DATA) ---
  const [analyses, setAnalyses] = useState<LabAnalysisRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');

  // Table view state
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [density, setDensity] = useState<'compact' | 'normal' | 'tall'>('normal');
  const [sortField, setSortField] = useState<string>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Column visibility
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    actions: true,
    analysisName: true,
    labName: true,
    rmLotOrFarm: true,
    product: true,
    productType: true,
    farm: true,
    processingLine: true,
    date: true,
    file: true,
    price: true,
    createdBy: true,
    updatedBy: true,
  });

  const columnLabels: Record<string, string> = {
    actions: 'Actions',
    analysisName: 'Analysis name',
    labName: 'Lab Name',
    rmLotOrFarm: 'RM Lot or Farm',
    product: 'Product',
    productType: 'Product Type',
    farm: 'Farm',
    processingLine: 'Processing Line',
    date: 'Date',
    file: 'File',
    price: 'Price',
    createdBy: 'Created By',
    updatedBy: 'Updated By',
  };

  // --- 1. DYNAMIC DATA FETCHING FROM FIRESTORE ---
  useEffect(() => {
    if (!db) return;

    setLoading(true);

    const q = query(collection(db, 'lab_analysis'), orderBy('date', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const liveData: LabAnalysisRecord[] = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setAnalyses(liveData);
      setLoading(false);
    }, (error) => {
      console.warn("Retrying query without orderBy:", error);
      const fallbackQuery = collection(db, 'lab_analysis');
      getDocs(fallbackQuery).then(snap => {
        const fallbackData = snap.docs.map(d => ({ id: d.id, ...d.data() } as LabAnalysisRecord));
        setAnalyses(fallbackData);
        setLoading(false);
      }).catch(err => {
        console.error("Failed to fetch lab analyses:", err);
        setAnalyses([]);
        setLoading(false);
      });
    });

    return () => unsubscribe();
  }, [db]);

  // --- 2. DYNAMIC KPI METRICS (HR STYLE) ---
  const kpis = useMemo(() => {
    const now = new Date();
    const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    
    const total = analyses.length;
    const finishedCount = analyses.filter(a => (a.productType || 'Finished Product').toLowerCase().includes('finished')).length;
    const rawCount = analyses.filter(a => (a.productType || '').toLowerCase().includes('raw')).length;
    const thisMonthCount = analyses.filter(a => a.date?.startsWith(currentMonthStr)).length;
    const partnersCount = new Set(analyses.map(a => a.labName).filter(Boolean)).size;
    const filesCount = analyses.filter(a => Boolean(a.fileUrl)).length;

    return {
      total,
      finishedCount,
      rawCount,
      thisMonthCount,
      partnersCount,
      filesCount
    };
  }, [analyses]);

  // --- 3. FILTERING & SORTING LOGIC ---
  const filteredAndSortedAnalyses = useMemo(() => {
    let result = [...analyses];

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(item => 
        (item.analysisName || '').toLowerCase().includes(q) ||
        (item.labName || '').toLowerCase().includes(q) ||
        (item.rmLotOrFarm || '').toLowerCase().includes(q) ||
        (item.productName || item.product || '').toLowerCase().includes(q) ||
        (item.productType || '').toLowerCase().includes(q) ||
        (item.farmName || item.farm || '').toLowerCase().includes(q) ||
        (item.processingLineName || item.processingLine || '').toLowerCase().includes(q) ||
        (item.date || '').toLowerCase().includes(q) ||
        (item.createdByDisplayName || item.createdByName || item.createdByEmail || item.createdBy || '').toLowerCase().includes(q) ||
        (item.updatedByDisplayName || item.updatedByName || item.updatedByEmail || item.updatedBy || '').toLowerCase().includes(q)
      );
    }

    // Sort
    result.sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      switch (sortField) {
        case 'analysisName':
          valA = a.analysisName || '';
          valB = b.analysisName || '';
          break;
        case 'labName':
          valA = a.labName || '';
          valB = b.labName || '';
          break;
        case 'rmLotOrFarm':
          valA = a.rmLotOrFarm || '';
          valB = b.rmLotOrFarm || '';
          break;
        case 'product':
          valA = a.productName || a.product || '';
          valB = b.productName || b.product || '';
          break;
        case 'productType':
          valA = a.productType || 'Finished Product';
          valB = b.productType || 'Finished Product';
          break;
        case 'farm':
          valA = a.farmName || a.farm || '';
          valB = b.farmName || b.farm || '';
          break;
        case 'processingLine':
          valA = a.processingLineName || a.processingLine || '';
          valB = b.processingLineName || b.processingLine || '';
          break;
        case 'date':
          valA = a.date || '';
          valB = b.date || '';
          break;
        case 'price':
          valA = Number(a.price) || 0;
          valB = Number(b.price) || 0;
          break;
        case 'createdBy':
          valA = a.createdByDisplayName || a.createdByName || a.createdByEmail || a.createdBy || '';
          valB = b.createdByDisplayName || b.createdByName || b.createdByEmail || b.createdBy || '';
          break;
        case 'updatedBy':
          valA = a.updatedByDisplayName || a.updatedByName || a.updatedByEmail || a.updatedBy || '';
          valB = b.updatedByDisplayName || b.updatedByName || b.updatedByEmail || b.updatedBy || '';
          break;
        default:
          valA = (a as any)[sortField] || '';
          valB = (b as any)[sortField] || '';
      }

      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortDirection === 'asc' ? valA - valB : valB - valA;
      }

      valA = String(valA).toLowerCase();
      valB = String(valB).toLowerCase();

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [analyses, searchQuery, sortField, sortDirection]);

  // --- 4. PAGINATION ---
  const totalRows = filteredAndSortedAnalyses.length;
  const totalPages = Math.ceil(totalRows / rowsPerPage) || 1;
  const paginatedAnalyses = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredAndSortedAnalyses.slice(start, start + rowsPerPage);
  }, [filteredAndSortedAnalyses, currentPage, rowsPerPage]);

  const startIndex = totalRows === 0 ? 0 : (currentPage - 1) * rowsPerPage + 1;
  const endIndex = Math.min(currentPage * rowsPerPage, totalRows);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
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

  const handleDownload = (url?: string) => {
    if (!url) {
      toast({ title: "No file", description: "No report document attached to this analysis record." });
      return;
    }
    window.open(url, '_blank');
  };

  // --- 5. REAL FIRESTORE DELETE ---
  const confirmDeleteRecord = async () => {
    if (!deleteTarget || !db) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'lab_analysis', deleteTarget.id));
      toast({
        title: "Analysis Deleted",
        description: `Analysis "${deleteTarget.name}" was removed successfully.`
      });
      setDeleteTarget(null);
    } catch (err: any) {
      console.error("Delete error:", err);
      toast({
        variant: "destructive",
        title: "Delete Failed",
        description: err.message || "Failed to delete analysis record."
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const densityPaddingClass = {
    compact: 'py-2 px-3 text-xs',
    normal: 'py-3.5 px-4 text-xs',
    tall: 'py-5 px-5 text-sm'
  }[density];

  const getProductTypeBadge = (type?: string) => {
    const t = (type || 'Finished Product').toLowerCase();
    if (t.includes('finished')) {
      return (
        <Badge className="bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 border-emerald-200 text-[10px] font-bold">
          Finished Product
        </Badge>
      );
    }
    if (t.includes('raw')) {
      return (
        <Badge className="bg-blue-500/10 text-blue-600 hover:bg-blue-500/20 border-blue-200 text-[10px] font-bold">
          Raw Material
        </Badge>
      );
    }
    return (
      <Badge variant="outline" className="text-[10px] font-bold text-slate-600">
        {type || 'Other'}
      </Badge>
    );
  };

  const renderSortHeader = (label: string, field: string) => {
    const isActive = sortField === field;
    return (
      <TableHead className="text-xs font-semibold text-slate-700 py-3.5 whitespace-nowrap">
        <div 
          className="flex items-center gap-1.5 cursor-pointer select-none hover:text-blue-600 transition-colors"
          onClick={() => handleSort(field)}
        >
          <span>{label}</span>
          <ArrowUpDown className={cn("w-3 h-3 transition-opacity", isActive ? "text-blue-600 opacity-100" : "text-slate-400 opacity-40")} />
          <Equal className="w-3 h-3 text-slate-300" />
          <MoreVertical className="w-3 h-3 text-slate-300" />
        </div>
      </TableHead>
    );
  };

  return (
    <div className={cn(
      "min-h-screen bg-[#f8fafc] p-4 md:p-6 lg:p-8 space-y-6 animate-in fade-in duration-300",
      isFullscreen && "fixed inset-0 z-50 bg-[#f8fafc] overflow-y-auto"
    )}>
      
      {/* 1. HEADER (HR STYLE - NO EXPORT CSV) */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-400 uppercase tracking-widest mb-1.5">
            <Link href="/profile" className="hover:text-slate-600 transition-colors">Profile</Link>
            <span className="opacity-40">/</span>
            <span className="text-slate-400">Quality</span>
            <span className="opacity-40">/</span>
            <span className="text-[#193A7B] font-black uppercase">Lab Analysis</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight">
            Lab Analyses Dashboard
          </h1>
          <p className="text-sm text-slate-500 font-medium mt-1">
            Track certified laboratory testing, pesticide residues, microbial checks, and compliance documentation.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button 
            onClick={() => router.push('/quality/lab/add')}
            className="bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-md shadow-[#193A7B]/20 h-10 rounded-xl font-bold cursor-pointer transition-colors"
          >
            <Plus className="mr-2 h-4 w-4 stroke-[3]" /> Add Lab Analysis
          </Button>
        </div>
      </div>

      {/* 2. DYNAMIC KPI CARDS (HR STYLE) */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <KpiCard 
          title="Total Analyses" 
          value={kpis.total} 
          icon={<FlaskConical className="w-4 h-4" />} 
          color="text-blue-500" 
          bg="bg-blue-50" 
        />
        <KpiCard 
          title="Finished Product" 
          value={kpis.finishedCount} 
          icon={<ShieldCheck className="w-4 h-4" />} 
          color="text-emerald-500" 
          bg="bg-emerald-50" 
        />
        <KpiCard 
          title="Raw Material" 
          value={kpis.rawCount} 
          icon={<Layers className="w-4 h-4" />} 
          color="text-indigo-500" 
          bg="bg-indigo-50" 
        />
        <KpiCard 
          title="This Month" 
          value={kpis.thisMonthCount} 
          icon={<CalendarClock className="w-4 h-4" />} 
          color="text-orange-500" 
          bg="bg-orange-50" 
        />
        <KpiCard 
          title="Lab Partners" 
          value={kpis.partnersCount} 
          icon={<Building2 className="w-4 h-4" />} 
          color="text-purple-500" 
          bg="bg-purple-50" 
        />
        <KpiCard 
          title="Reports Attached" 
          value={kpis.filesCount} 
          icon={<FileText className="w-4 h-4" />} 
          color="text-teal-500" 
          bg="bg-teal-50" 
        />
      </div>

      {/* 3. MAIN TABLE CARD (HR STYLE - NO TABS & NO ADVANCED FILTERS) */}
      <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden flex flex-col">
        
        {/* TOOLBAR & SEARCH (CLEAN & DIRECT) */}
        <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 h-4 w-4" />
            <Input
              placeholder="Search by analysis, product, lab, farm, lot..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
              className="h-10 pl-10 pr-9 rounded-xl border-slate-200 bg-white focus-visible:ring-[#0284C7] text-sm w-full shadow-sm"
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery('')} 
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Quick Controls */}
          <div className="flex items-center gap-2 self-end md:self-auto flex-wrap">
            {/* Column Visibility */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="h-10 rounded-xl border-slate-200 bg-white font-bold text-slate-600 shadow-sm text-xs cursor-pointer"
                  title="Toggle Columns"
                >
                  <Columns size={14} className="mr-1.5" />
                  Columns
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52 p-2 rounded-xl shadow-lg border-slate-200 bg-white max-h-80 overflow-y-auto">
                <div className="text-xs font-semibold text-slate-700 px-2 py-1 mb-1">Toggle Columns</div>
                <DropdownMenuSeparator className="bg-slate-100 my-1" />
                {Object.keys(visibleColumns).map((col) => (
                  <DropdownMenuCheckboxItem
                    key={col}
                    checked={visibleColumns[col]}
                    onCheckedChange={(checked) => setVisibleColumns(prev => ({ ...prev, [col]: checked }))}
                    className="text-xs font-medium rounded-lg cursor-pointer py-1.5"
                  >
                    {columnLabels[col] || col}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Density View */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="h-10 rounded-xl border-slate-200 bg-white font-bold text-slate-600 shadow-sm text-xs cursor-pointer"
                  title="Density View"
                >
                  <List size={14} className="mr-1.5" />
                  <span className="capitalize">{density}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36 p-1 rounded-xl shadow-lg border-slate-200 bg-white">
                <DropdownMenuItem onClick={() => setDensity('compact')} className={cn("text-xs font-medium cursor-pointer py-1.5 px-2 rounded-md", density === 'compact' && "bg-slate-100 font-bold")}>
                  Compact
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDensity('normal')} className={cn("text-xs font-medium cursor-pointer py-1.5 px-2 rounded-md", density === 'normal' && "bg-slate-100 font-bold")}>
                  Normal
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDensity('tall')} className={cn("text-xs font-medium cursor-pointer py-1.5 px-2 rounded-md", density === 'tall' && "bg-slate-100 font-bold")}>
                  Tall
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Fullscreen Toggle */}
            <Button 
              variant="outline" 
              size="icon"
              onClick={toggleFullscreen}
              className="h-10 w-10 rounded-xl border-slate-200 bg-white text-slate-600 shadow-sm cursor-pointer"
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </Button>
          </div>
        </div>

        {/* 4. TABLE CONTENT */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50/70 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent border-none">
                {visibleColumns.actions && (
                  <TableHead className="w-[80px] text-xs font-semibold text-slate-700 py-3.5 pl-6">
                    Actions
                  </TableHead>
                )}

                {visibleColumns.analysisName && renderSortHeader('Analysis name', 'analysisName')}
                {visibleColumns.labName && renderSortHeader('Lab Name', 'labName')}
                {visibleColumns.rmLotOrFarm && renderSortHeader('RM Lot or Farm', 'rmLotOrFarm')}
                {visibleColumns.product && renderSortHeader('Product', 'product')}
                {visibleColumns.productType && renderSortHeader('Product Type', 'productType')}
                {visibleColumns.farm && renderSortHeader('Farm', 'farm')}
                {visibleColumns.processingLine && renderSortHeader('Processing Line', 'processingLine')}
                {visibleColumns.date && renderSortHeader('Date', 'date')}
                {visibleColumns.file && (
                  <TableHead className="text-xs font-semibold text-slate-700 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-1.5 select-none">
                      <span>File</span>
                      <ArrowUpDown className="w-3 h-3 text-slate-400 opacity-40" />
                      <Equal className="w-3 h-3 text-slate-300" />
                      <MoreVertical className="w-3 h-3 text-slate-300" />
                    </div>
                  </TableHead>
                )}
                {visibleColumns.price && renderSortHeader('Price', 'price')}
                {visibleColumns.createdBy && renderSortHeader('Created By', 'createdBy')}
                {visibleColumns.updatedBy && renderSortHeader('Updated By', 'updatedBy')}
              </TableRow>
            </TableHeader>

            <TableBody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i} className="border-none">
                    <TableCell colSpan={13} className="py-4 px-6">
                      <Skeleton className="h-6 w-full rounded-md" />
                    </TableCell>
                  </TableRow>
                ))
              ) : paginatedAnalyses.length === 0 ? (
                <TableRow className="hover:bg-transparent border-none">
                  <TableCell colSpan={13} className="h-72 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center p-8">
                      <div className="w-16 h-16 rounded-2xl bg-blue-50 flex items-center justify-center text-[#193A7B] mb-4 shadow-inner">
                        <FlaskConical className="w-8 h-8 stroke-[1.5]" />
                      </div>
                      <h3 className="text-base font-bold text-slate-800">No lab analyses recorded yet</h3>
                      <p className="text-xs text-slate-400 max-w-sm mt-1 mb-5">
                        {searchQuery 
                          ? "No analysis records match your search criteria."
                          : "Upload and organize certified laboratory tests, pesticide residue analysis, and quality compliance reports."}
                      </p>
                      {searchQuery ? (
                        <Button 
                          onClick={() => setSearchQuery('')}
                          variant="outline"
                          className="h-9 rounded-xl font-bold text-xs"
                        >
                          Clear Search
                        </Button>
                      ) : (
                        <Button 
                          onClick={() => router.push('/quality/lab/add')}
                          className="bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-md shadow-[#193A7B]/20 h-9 rounded-xl font-bold text-xs"
                        >
                          <Plus className="mr-1.5 h-4 w-4 stroke-[3]" /> Add Lab Analysis
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                paginatedAnalyses.map((analysis) => {
                  const productTypeDisplay = analysis.productType || 'Finished Product';
                  const productNameDisplay = analysis.productName || analysis.product || '-';
                  const farmNameDisplay = analysis.farmName || analysis.farm || '-';
                  const lineNameDisplay = analysis.processingLineName || analysis.processingLine || '-';
                  const priceNum = parseFloat(String(analysis.price || 0)) || 0;
                  const priceFormatted = `${priceNum.toFixed(2)}${analysis.currency === 'EUR' ? '€' : analysis.currency === 'USD' ? '$' : 'dh'}`;

                  return (
                    <TableRow 
                      key={analysis.id} 
                      className="hover:bg-slate-50/60 transition-colors border-b border-slate-100 group"
                    >
                      {/* Actions Column */}
                      {visibleColumns.actions && (
                        <TableCell className={cn("pl-6 pr-2", densityPaddingClass)}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors focus:outline-hidden cursor-pointer">
                                <MoreHorizontal className="w-4 h-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-44 p-1.5 rounded-xl shadow-lg border-slate-200 bg-white">
                              <DropdownMenuItem 
                                className="py-2 px-3 text-xs text-slate-700 cursor-pointer rounded-lg hover:bg-slate-100 transition-colors flex items-center gap-2"
                                onClick={() => router.push(`/quality/lab/${analysis.id}`)}
                              >
                                <Eye className="h-3.5 w-3.5 text-slate-500" /> View Details
                              </DropdownMenuItem>

                              <DropdownMenuItem 
                                className="py-2 px-3 text-xs text-slate-700 cursor-pointer rounded-lg hover:bg-slate-100 transition-colors flex items-center gap-2"
                                onClick={() => router.push(`/quality/lab/${analysis.id}/edit`)}
                              >
                                <Edit className="h-3.5 w-3.5 text-[#0284C7]" /> Edit Analysis
                              </DropdownMenuItem>

                              {analysis.fileUrl && (
                                <DropdownMenuItem 
                                  className="py-2 px-3 text-xs text-slate-700 cursor-pointer rounded-lg hover:bg-slate-100 transition-colors flex items-center gap-2"
                                  onClick={() => handleDownload(analysis.fileUrl)}
                                >
                                  <Download className="h-3.5 w-3.5 text-slate-500" /> Download Result
                                </DropdownMenuItem>
                              )}

                              <DropdownMenuSeparator className="bg-slate-100 my-1" />

                              <DropdownMenuItem 
                                className="py-2 px-3 text-xs text-rose-600 cursor-pointer rounded-lg hover:bg-rose-50 transition-colors flex items-center gap-2 focus:bg-rose-50 focus:text-rose-700"
                                onClick={() => setDeleteTarget({ id: analysis.id, name: analysis.analysisName || 'Lab Analysis' })}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-rose-500" /> Delete Record
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      )}

                      {/* Analysis Name Column */}
                      {visibleColumns.analysisName && (
                        <TableCell className={densityPaddingClass}>
                          <span 
                            className="text-[#1d4ed8] hover:text-[#1e40af] hover:underline cursor-pointer font-bold whitespace-nowrap text-xs"
                            onClick={() => router.push(`/quality/lab/${analysis.id}`)}
                          >
                            {analysis.analysisName || 'Untitled Analysis'}
                          </span>
                        </TableCell>
                      )}

                      {/* Lab Name Column */}
                      {visibleColumns.labName && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs font-medium", densityPaddingClass)}>
                          {analysis.labName || '—'}
                        </TableCell>
                      )}

                      {/* RM Lot or Farm Column */}
                      {visibleColumns.rmLotOrFarm && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs font-semibold", densityPaddingClass)}>
                          {analysis.rmLotOrFarm || '—'}
                        </TableCell>
                      )}

                      {/* Product Column */}
                      {visibleColumns.product && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs font-medium", densityPaddingClass)}>
                          {productNameDisplay}
                        </TableCell>
                      )}

                      {/* Product Type Column */}
                      {visibleColumns.productType && (
                        <TableCell className={cn("whitespace-nowrap", densityPaddingClass)}>
                          {getProductTypeBadge(productTypeDisplay)}
                        </TableCell>
                      )}

                      {/* Farm Column */}
                      {visibleColumns.farm && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs", densityPaddingClass)}>
                          {farmNameDisplay}
                        </TableCell>
                      )}

                      {/* Processing Line Column */}
                      {visibleColumns.processingLine && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs", densityPaddingClass)}>
                          {lineNameDisplay}
                        </TableCell>
                      )}

                      {/* Date Column */}
                      {visibleColumns.date && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs font-medium", densityPaddingClass)}>
                          {analysis.date || '—'}
                        </TableCell>
                      )}

                      {/* File Column */}
                      {visibleColumns.file && (
                        <TableCell className={cn("whitespace-nowrap", densityPaddingClass)}>
                          {analysis.fileUrl ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDownload(analysis.fileUrl)}
                              className="h-7 px-2.5 text-xs font-bold text-[#193A7B] border-[#193A7B]/30 hover:bg-[#193A7B] hover:text-white rounded-lg transition-all gap-1.5 shadow-2xs cursor-pointer"
                            >
                              <Download className="w-3 h-3" />
                              Download
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-300 font-semibold">—</span>
                          )}
                        </TableCell>
                      )}

                      {/* Price Column */}
                      {visibleColumns.price && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs font-semibold", densityPaddingClass)}>
                          {priceFormatted}
                        </TableCell>
                      )}

                      {/* Created By Column */}
                      {visibleColumns.createdBy && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs", densityPaddingClass)}>
                          {analysis.createdByDisplayName || analysis.createdByName ? (
                            <span className="font-medium text-slate-800">{analysis.createdByDisplayName || analysis.createdByName}</span>
                          ) : (
                            <UserDisplayName 
                              uid={analysis.createdBy || analysis.createdByEmail || ''} 
                              fallbackName={analysis.createdByEmail?.split('@')[0] || analysis.createdBy || 'Unknown'} 
                            />
                          )}
                        </TableCell>
                      )}

                      {/* Updated By Column */}
                      {visibleColumns.updatedBy && (
                        <TableCell className={cn("text-slate-700 whitespace-nowrap text-xs", densityPaddingClass)}>
                          {analysis.updatedByDisplayName || analysis.updatedByName ? (
                            <span className="font-medium text-slate-800">{analysis.updatedByDisplayName || analysis.updatedByName}</span>
                          ) : (
                            <UserDisplayName 
                              uid={analysis.updatedBy || analysis.updatedByEmail || analysis.createdBy || analysis.createdByEmail || ''} 
                              fallbackName={analysis.updatedByEmail?.split('@')[0] || analysis.createdByDisplayName || 'Unknown'} 
                            />
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* 5. PAGINATION & ROWS FOOTER (HR STYLE) */}
        <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 bg-slate-50/50">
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
                className="h-7 px-2 border border-slate-200 rounded-md bg-white text-slate-700 text-xs focus:ring-0 focus:border-slate-400 cursor-pointer"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              className="h-8 px-2.5 rounded-lg border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5 mr-1" />
              Previous
            </Button>
            <div className="px-3 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg">
              {currentPage} / {totalPages}
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              className="h-8 px-2.5 rounded-lg border-slate-200 text-slate-600 disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5 ml-1" />
            </Button>
          </div>
        </div>
      </div>

      {/* 6. DELETE CONFIRMATION DIALOG (HR STYLE) */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl max-w-md bg-white border border-slate-100 p-6 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-black text-slate-800">
              Delete Lab Analysis Record?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm font-medium text-slate-500 mt-1">
              Are you sure you want to delete <span className="font-bold text-slate-800">{deleteTarget?.name}</span>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 flex items-center gap-3">
            <AlertDialogCancel disabled={isDeleting} className="rounded-xl font-bold border-slate-200 cursor-pointer">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDeleteRecord();
              }}
              disabled={isDeleting}
              className="rounded-xl font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-2 cursor-pointer"
            >
              {isDeleting ? <Loader2 size={16} className="animate-spin" /> : null}
              {isDeleting ? "Deleting..." : "Delete Record"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// KPI Card Component (Matching HR Employees Page)
function KpiCard({ title, value, icon, color, bg }: { title: string, value: string | number, icon: React.ReactNode, color: string, bg: string }) {
  return (
    <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm flex flex-col justify-between group hover:border-slate-300 transition-colors">
      <div className="flex items-center gap-2 text-slate-500 mb-2">
        <div className={cn("p-1.5 rounded-lg", bg, color)}>{icon}</div>
        <span className="text-[10px] font-black uppercase tracking-widest">{title}</span>
      </div>
      <p className="text-2xl font-black text-slate-800 tracking-tight">{value}</p>
    </div>
  );
}
