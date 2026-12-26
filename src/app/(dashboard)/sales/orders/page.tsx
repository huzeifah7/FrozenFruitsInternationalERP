'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  collection,
  deleteDoc,
  doc,
  updateDoc,
  onSnapshot,
  getDocs,
} from '@/firebase/firestore-override';
import { useFirestore, useUser } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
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
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import {
  Plus,
  Search,
  Filter,
  Download,
  Trash2,
  Eye,
  Edit,
  Columns,
  List,
  Maximize2,
  Minimize2,
  ArrowUpDown,
  MoreVertical,
  X,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Loader2,
  FileText,
  FileSpreadsheet,
} from 'lucide-react';
import { UserDisplayName } from '@/components/dashboard/user-display-name';
import { usePermissions } from '@/hooks/use-permissions';
import {
  buildOrderStatusUpdatePayload,
  checkOrderLinkedDownstream,
  filterOpenOrders,
  normalizeOrderStatus,
} from '@/lib/orders-logic';
import { cn } from '@/lib/utils';

export const CONTRACT_STATUS_OPTIONS = [
  'Confirmed',
  'Finished',
  'In Process',
  'Draft',
  'Cancelled',
];

const STATUS_TABS = [
  { label: 'All Orders', value: 'all' },
  { label: 'Confirmed', value: 'Confirmed' },
  { label: 'In Process', value: 'In Process' },
  { label: 'Finished', value: 'Finished' },
  { label: 'Draft', value: 'Draft' },
  { label: 'Cancelled', value: 'Cancelled' },
];

const STATUS_STYLES: Record<string, string> = {
  confirmed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'in process': 'bg-amber-50 text-amber-700 border-amber-200',
  'in-process': 'bg-amber-50 text-amber-700 border-amber-200',
  finished: 'bg-sky-50 text-sky-700 border-sky-200',
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
  canceled: 'bg-rose-50 text-rose-700 border-rose-200',
};

interface ContractRecord {
  id: string;
  contractNumber?: string;
  poNumber?: string;
  customerId?: string;
  customerName?: string;
  customer?: string;
  productId?: string;
  productName?: string;
  product?: string;
  price?: number | string;
  quantity?: number | string;
  quantityLoaded?: number | string;
  remainingQuantity?: number | string;
  progressStatus?: string;
  status?: string;
  pdfUrl?: string;
  fileName?: string;
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
  createdByDisplayName?: string;
  createdByName?: string;
  updatedBy?: string;
  updatedByDisplayName?: string;
  updatedByName?: string;
}

function formatDateTime(timestamp: any): string {
  if (!timestamp) return '—';
  try {
    const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
    if (isNaN(date.getTime())) return '—';
    const d = date.getDate().toString().padStart(2, '0');
    const m = (date.getMonth() + 1).toString().padStart(2, '0');
    const y = date.getFullYear();
    const hr = date.getHours().toString().padStart(2, '0');
    const min = date.getMinutes().toString().padStart(2, '0');
    return `${d}/${m}/${y} ${hr}:${min}`;
  } catch {
    return '—';
  }
}

export default function SalesOrdersPage() {
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const { canAdd, canUpdate, canDelete } = usePermissions('sales.orders');

  // Data state
  const [contracts, setContracts] = useState<ContractRecord[]>([]);
  const [customersList, setCustomersList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Filter state
  const [filterCustomer, setFilterCustomer] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Table Toolbar state
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [density, setDensity] = useState<'compact' | 'normal' | 'tall'>('normal');

  // Sorting state
  const [sortField, setSortField] = useState<string>('createdAt');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Deletion dialog state
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; number: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Column visibility
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    actions: true,
    contractNumber: true,
    customer: true,
    product: true,
    price: true,
    quantity: true,
    quantityLoaded: true,
    remainingQuantity: true,
    progressStatus: true,
    status: true,
    createdBy: true,
    updatedBy: true,
    updatedAt: true,
  });

  const columnLabels: Record<string, string> = {
    actions: 'Actions',
    contractNumber: 'Contract Number',
    customer: 'Customer',
    product: 'Product',
    price: 'Price',
    quantity: 'Quantity',
    quantityLoaded: 'Quantity Loaded',
    remainingQuantity: 'Remaining Quantity',
    progressStatus: 'Progress Status',
    status: 'Status',
    createdBy: 'Created By',
    updatedBy: 'Updated By',
    updatedAt: 'Updated At',
  };

  // --- 1. LIVE FIRESTORE DATA SUBSCRIPTION ---
  useEffect(() => {
    if (!db) return;

    setLoading(true);

    const q = collection(db, 'orders');
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const data: ContractRecord[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const quantity = Number(d.quantity) || 0;
          const quantityLoaded = Number(d.quantityLoaded || d.loadedQuantity || 0);
          const remainingQuantity = Math.max(0, quantity - quantityLoaded);
          const progressStatus =
            quantity > 0 ? ((quantityLoaded / quantity) * 100).toFixed(2) + '%' : '0.00%';

          return {
            id: docSnap.id,
            ...d,
            contractNumber: d.contractNumber || d.poNumber || docSnap.id.slice(0, 8),
            customerName: d.customerName || d.customer || '—',
            productName: d.productName || d.product || (d.items && d.items[0]?.productId) || '—',
            price: d.price ?? (d.items && d.items[0]?.price) ?? 0,
            quantity:
              quantity ||
              (d.items &&
                d.items.reduce((acc: number, it: any) => acc + (Number(it.pallets) || 0), 0)) ||
              0,
            quantityLoaded,
            remainingQuantity,
            progressStatus,
            status: d.status || 'Draft',
          };
        });

        setContracts(data);
        setLoading(false);
      },
      (error) => {
        console.error('Error fetching contracts:', error);
        setContracts([]);
        setLoading(false);
      }
    );

    getDocs(collection(db, 'customers'))
      .then((snap) => {
        const list = snap.docs
          .map((docSnap) => ({
            id: docSnap.id,
            ...docSnap.data(),
          }))
          .sort((a: any, b: any) =>
            (a.companyName || a.name || '').localeCompare(b.companyName || b.name || '')
          );
        setCustomersList(list);
      })
      .catch((err) => console.warn('Error fetching customers:', err));

    return () => unsubscribe();
  }, [db]);

  // --- 2. STATUS COUNTS ---
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    STATUS_TABS.forEach((tab) => {
      if (tab.value === 'all') {
        counts['all'] = contracts.length;
      } else {
        counts[tab.value] = contracts.filter(
          (c) => (c.status || '').toLowerCase() === tab.value.toLowerCase()
        ).length;
      }
    });
    return counts;
  }, [contracts]);

  // --- 3. STATUS UPDATE (with Supply Chain Reset Guard when reverting to Confirmed) ---
  const handleUpdateStatus = async (id: string, newStatus: string) => {
    if (!db || !canUpdate) return;
    setUpdatingId(id);
    try {
      const canonical = normalizeOrderStatus(newStatus);
      const statusPayload = buildOrderStatusUpdatePayload(canonical);
      const docRef = doc(db, 'orders', id);
      await updateDoc(docRef, {
        ...statusPayload,
        updatedAt: new Date().toISOString(),
        updatedBy: user?.uid || 'Admin',
        updatedByDisplayName: user?.displayName || user?.email?.split('@')[0] || 'Admin',
      });
      toast({
        title: 'Status Updated',
        description:
          canonical === 'Confirmed'
            ? 'Order reverted to Confirmed (stale loading/container/ETA dates cleared).'
            : `Order status changed to ${canonical}.`,
      });
    } catch (err: any) {
      console.error('Error updating contract status:', err);
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err.message || 'Could not update status.',
      });
    } finally {
      setUpdatingId(null);
    }
  };

  // --- 4. DELETE RECORD (with Pre-Delete Downstream Integrity Guard) ---
  const confirmDeleteContract = async () => {
    if (!deleteTarget || !db || !canDelete) return;
    setIsDeleting(true);
    try {
      const refs = await checkOrderLinkedDownstream(db, deleteTarget.id, deleteTarget.number);
      if (refs.length > 0) {
        const summary = refs.map((r) => `${r.module} (${r.count})`).join(', ');
        toast({
          variant: 'destructive',
          title: 'Cannot Delete Linked Order',
          description: `Order "${deleteTarget.number}" is referenced by: ${summary}.`,
        });
        setDeleteTarget(null);
        return;
      }

      await deleteDoc(doc(db, 'orders', deleteTarget.id));
      toast({
        title: 'Order Deleted',
        description: `Order "${deleteTarget.number}" removed.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      console.error('Error deleting contract:', err);
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err.message || 'Could not delete order.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // --- 5. FILTERING & SORTING LOGIC ---
  const filteredAndSortedContracts = useMemo(() => {
    let result = [...contracts];

    if (filterCustomer !== 'all') {
      result = result.filter(
        (c) => c.customerId === filterCustomer || c.customerName === filterCustomer
      );
    }

    if (filterStatus !== 'all') {
      result = result.filter(
        (c) => (c.status || '').toLowerCase() === filterStatus.toLowerCase()
      );
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (c) =>
          (c.contractNumber || '').toLowerCase().includes(q) ||
          (c.customerName || '').toLowerCase().includes(q) ||
          (c.productName || '').toLowerCase().includes(q) ||
          (c.status || '').toLowerCase().includes(q) ||
          (c.createdByDisplayName || c.createdByName || c.createdBy || '')
            .toLowerCase()
            .includes(q) ||
          (c.updatedByDisplayName || c.updatedByName || c.updatedBy || '')
            .toLowerCase()
            .includes(q)
      );
    }

    result.sort((a, b) => {
      let valA: any = '';
      let valB: any = '';

      switch (sortField) {
        case 'contractNumber':
          valA = a.contractNumber || '';
          valB = b.contractNumber || '';
          break;
        case 'customer':
          valA = a.customerName || '';
          valB = b.customerName || '';
          break;
        case 'product':
          valA = a.productName || '';
          valB = b.productName || '';
          break;
        case 'price':
          valA = Number(a.price) || 0;
          valB = Number(b.price) || 0;
          break;
        case 'quantity':
          valA = Number(a.quantity) || 0;
          valB = Number(b.quantity) || 0;
          break;
        case 'quantityLoaded':
          valA = Number(a.quantityLoaded) || 0;
          valB = Number(b.quantityLoaded) || 0;
          break;
        case 'remainingQuantity':
          valA = Number(a.remainingQuantity) || 0;
          valB = Number(b.remainingQuantity) || 0;
          break;
        case 'progressStatus':
          valA = parseFloat(a.progressStatus || '0') || 0;
          valB = parseFloat(b.progressStatus || '0') || 0;
          break;
        case 'status':
          valA = a.status || '';
          valB = b.status || '';
          break;
        case 'createdBy':
          valA = a.createdByDisplayName || a.createdByName || a.createdBy || '';
          valB = b.createdByDisplayName || b.createdByName || b.createdBy || '';
          break;
        case 'updatedBy':
          valA = a.updatedByDisplayName || a.updatedByName || a.updatedBy || '';
          valB = b.updatedByDisplayName || b.updatedByName || b.updatedBy || '';
          break;
        case 'updatedAt':
          valA = a.updatedAt?.seconds || new Date(a.updatedAt || 0).getTime();
          valB = b.updatedAt?.seconds || new Date(b.updatedAt || 0).getTime();
          break;
        default:
          valA = a.createdAt?.seconds || new Date(a.createdAt || 0).getTime();
          valB = b.createdAt?.seconds || new Date(b.createdAt || 0).getTime();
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
  }, [contracts, filterCustomer, filterStatus, searchQuery, sortField, sortDirection]);

  // --- 6. EXPORT TO CSV (All or Open Orders) ---
  const handleExportExcel = (onlyOpen = false) => {
    const sourceRows = onlyOpen
      ? filterOpenOrders(filteredAndSortedContracts)
      : filteredAndSortedContracts;

    if (sourceRows.length === 0) {
      toast({
        title: 'No Data',
        description: onlyOpen
          ? 'No open (Confirmed / In Process) orders to export.'
          : 'No sales orders to export.',
      });
      return;
    }
    const headers = [
      'Contract Number',
      'Customer',
      'Product',
      'Price',
      'Quantity',
      'Quantity Loaded',
      'Remaining Quantity',
      'Progress Status',
      'Status',
      'Created By',
      'Updated By',
      'Updated At',
    ];

    const rows = sourceRows.map((c) => [
      `"${(c.contractNumber || '').replace(/"/g, '""')}"`,
      `"${(c.customerName || '').replace(/"/g, '""')}"`,
      `"${(c.productName || '').replace(/"/g, '""')}"`,
      `"${c.price || 0}"`,
      `"${c.quantity || 0}"`,
      `"${c.quantityLoaded || 0}"`,
      `"${c.remainingQuantity || 0}"`,
      `"${c.progressStatus || '0.00%'}"`,
      `"${c.status || 'Draft'}"`,
      `"${(c.createdByDisplayName || c.createdByName || c.createdBy || '').replace(/"/g, '""')}"`,
      `"${(c.updatedByDisplayName || c.updatedByName || c.updatedBy || '').replace(/"/g, '""')}"`,
      `"${formatDateTime(c.updatedAt || c.createdAt)}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `${onlyOpen ? 'open_sales_orders' : 'sales_orders'}_export_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    toast({
      title: 'Export Successful',
      description: `Exported ${sourceRows.length} ${onlyOpen ? 'open ' : ''}sales order records.`,
    });
  };

  // --- 7. PAGINATION ---
  const totalRows = filteredAndSortedContracts.length;
  const totalPages = Math.ceil(totalRows / rowsPerPage) || 1;
  const paginatedContracts = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredAndSortedContracts.slice(start, start + rowsPerPage);
  }, [filteredAndSortedContracts, currentPage, rowsPerPage]);

  const startIndex = totalRows === 0 ? 0 : (currentPage - 1) * rowsPerPage + 1;
  const endIndex = Math.min(currentPage * rowsPerPage, totalRows);

  const handleResetFilters = () => {
    setFilterCustomer('all');
    setFilterStatus('all');
    setSearchQuery('');
    setCurrentPage(1);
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

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const densityPaddingClass = {
    compact: 'py-2.5 px-4',
    normal: 'py-4 px-4',
    tall: 'py-6 px-5',
  }[density];

  const renderStatusSelect = (status: string, contractId: string) => {
    const key = (status || 'Draft').toLowerCase();
    const currentStyle = STATUS_STYLES[key] || 'bg-slate-100 text-slate-700 border-slate-200';
    const isKnownOption = CONTRACT_STATUS_OPTIONS.some(
      (opt) => opt.toLowerCase() === key
    );

    return (
      <div className="relative">
        <Select
          value={status || 'Draft'}
          onValueChange={(val) => handleUpdateStatus(contractId, val)}
          disabled={updatingId === contractId || !canUpdate}
        >
          <SelectTrigger
            className={`h-9 border-2 font-black text-[10px] uppercase tracking-wider px-3 rounded-lg transition-all hover:scale-105 shadow-sm ${currentStyle} min-w-[140px]`}
          >
            {updatingId === contractId ? (
              <span className="flex items-center gap-2">
                <Loader2 className="h-3 w-3 animate-spin" /> Updating...
              </span>
            ) : (
              <SelectValue placeholder={status || 'Draft'} />
            )}
          </SelectTrigger>
          <SelectContent className="rounded-xl shadow-2xl">
            {CONTRACT_STATUS_OPTIONS.map((opt) => {
              const optStyle = STATUS_STYLES[opt.toLowerCase()] || '';
              return (
                <SelectItem
                  key={opt}
                  value={opt}
                  className={`font-bold text-[10px] uppercase ${optStyle.split(' ')[1] || ''}`}
                >
                  {opt}
                </SelectItem>
              );
            })}
            {!isKnownOption && status && (
              <SelectItem
                value={status}
                disabled
                className="opacity-60 font-bold text-[10px] uppercase italic"
              >
                {status}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
    );
  };

  const renderSortHeader = (label: string, field: string) => {
    const isActive = sortField === field;
    return (
      <TableHead className="text-[11px] font-black uppercase tracking-[0.2em] text-primary/80 py-6 whitespace-nowrap">
        <div
          className="flex items-center gap-1.5 cursor-pointer select-none hover:text-primary transition-colors"
          onClick={() => handleSort(field)}
        >
          <span>{label}</span>
          <ArrowUpDown
            className={cn(
              'w-3.5 h-3.5 transition-opacity',
              isActive ? 'text-primary opacity-100' : 'text-primary/40 opacity-50'
            )}
          />
        </div>
      </TableHead>
    );
  };

  const visibleColCount = Object.values(visibleColumns).filter(Boolean).length || 1;

  return (
    <div
      className={cn(
        'w-full p-8 space-y-10 animate-in fade-in duration-700 max-w-[1600px] mx-auto',
        isFullscreen && 'fixed inset-0 z-50 bg-[#f8fafc] overflow-y-auto max-w-none'
      )}
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-widest mb-1">
            <Link href="/profile" className="hover:text-primary transition-colors">
              Profile
            </Link>
            <span className="opacity-40">/</span>
            <span className="text-primary uppercase">Sales Orders</span>
          </div>
          <h1 className="text-3xl font-black tracking-tight text-primary uppercase">
            Sales Orders
          </h1>
          <p className="text-muted-foreground font-medium">
            Manage sales contracts, loading progress, and order fulfillment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            className="gap-2 border-primary/20 text-primary hover:bg-primary/5 h-12 px-5 rounded-xl font-bold transition-all cursor-pointer"
            onClick={() => handleExportExcel(true)}
          >
            <FileSpreadsheet size={18} /> OPEN ORDERS
          </Button>
          <Button
            variant="outline"
            className="gap-2 border-primary/20 text-primary hover:bg-primary/5 h-12 px-5 rounded-xl font-bold transition-all cursor-pointer"
            onClick={() => handleExportExcel(false)}
          >
            <FileSpreadsheet size={18} /> EXPORT ALL
          </Button>
          {canAdd && (
            <Button
              asChild
              className="gap-2 bg-primary hover:bg-primary/90 shadow-lg shadow-primary/20 h-12 px-8 rounded-xl font-bold uppercase tracking-widest transition-all cursor-pointer"
            >
              <Link href="/sales/orders/add">
                <Plus size={18} /> ADD ORDER
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card className="border-none shadow-xl rounded-3xl bg-white overflow-hidden ring-1 ring-primary/5">
        <CardHeader className="bg-gradient-to-r from-primary/10 via-primary/5 to-transparent pb-4 border-b border-primary/5">
          <CardTitle className="text-[11px] font-black text-primary flex items-center gap-2 uppercase tracking-widest opacity-80">
            <Filter size={14} className="text-primary" /> Filter Matrix
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="flex flex-wrap items-end gap-6">
            <div className="space-y-1.5 w-full sm:w-[260px]">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Search Orders
              </Label>
              <div className="relative">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
                <Input
                  type="text"
                  placeholder="Contract, customer, product..."
                  className="h-11 pl-10 rounded-xl bg-muted/30 border-none font-bold"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                />
              </div>
            </div>

            <div className="space-y-1.5 w-full sm:w-[240px]">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Customer
              </Label>
              <Select
                value={filterCustomer}
                onValueChange={(val) => {
                  setFilterCustomer(val);
                  setCurrentPage(1);
                }}
              >
                <SelectTrigger className="h-11 rounded-xl bg-muted/30 border-none font-bold">
                  <SelectValue placeholder="All Customers" />
                </SelectTrigger>
                <SelectContent className="max-h-64 rounded-xl">
                  <SelectItem value="all">All Customers</SelectItem>
                  {customersList.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.companyName || c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end gap-2 flex-grow sm:flex-grow-0">
              <Button
                onClick={() => setCurrentPage(1)}
                className="h-11 bg-primary hover:bg-primary/90 rounded-xl font-black uppercase tracking-widest gap-2 px-8 cursor-pointer"
              >
                <Search size={16} /> Filter
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-xl border-primary/10 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-colors cursor-pointer"
                onClick={handleResetFilters}
                title="Clear Filters"
              >
                <X size={18} />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabs & Table */}
      <Tabs
        value={filterStatus}
        className="w-full"
        onValueChange={(val) => {
          setFilterStatus(val);
          setCurrentPage(1);
        }}
      >
        <TabsList className="bg-primary/5 h-auto p-1.5 flex-wrap justify-start gap-2 mb-8 rounded-2xl border border-primary/5">
          {STATUS_TABS.map((tab) => (
            <TabsTrigger
              key={tab.value}
              value={tab.value}
              className="data-[state=active]:bg-primary data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:shadow-primary/20 rounded-xl px-6 py-2.5 font-black uppercase text-[10px] tracking-widest transition-all cursor-pointer"
            >
              {tab.label} {statusCounts[tab.value] !== undefined && `(${statusCounts[tab.value]})`}
            </TabsTrigger>
          ))}
        </TabsList>

        <Card className="border-none shadow-xl rounded-3xl bg-white overflow-hidden w-full">
          {/* Table Toolbar Controls */}
          <div className="px-6 py-3 border-b border-primary/5 flex items-center justify-between bg-white">
            <span className="text-[11px] font-black uppercase tracking-widest text-primary/60">
              {totalRows} {totalRows === 1 ? 'Order' : 'Orders'}
            </span>
            <div className="flex items-center gap-1.5">
              {/* Column Visibility */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors cursor-pointer"
                    title="Columns"
                  >
                    <Columns className="w-4 h-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-52 p-2 rounded-2xl shadow-xl border-primary/10 bg-white max-h-80 overflow-y-auto"
                >
                  <div className="text-[10px] font-black uppercase tracking-widest text-primary/70 px-2 py-1 mb-1">
                    Toggle Columns
                  </div>
                  <DropdownMenuSeparator className="bg-primary/5 my-1" />
                  {Object.keys(visibleColumns).map((col) => (
                    <DropdownMenuCheckboxItem
                      key={col}
                      checked={visibleColumns[col]}
                      onCheckedChange={(checked) =>
                        setVisibleColumns((prev) => ({ ...prev, [col]: checked }))
                      }
                      className="text-xs font-semibold rounded-lg cursor-pointer py-1.5"
                    >
                      {columnLabels[col] || col}
                    </DropdownMenuCheckboxItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Density View */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors cursor-pointer"
                    title="Density View"
                  >
                    <List className="w-4 h-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-36 p-1.5 rounded-2xl shadow-xl border-primary/10 bg-white"
                >
                  <DropdownMenuItem
                    onClick={() => setDensity('compact')}
                    className={cn(
                      'text-xs font-semibold cursor-pointer py-1.5 px-2.5 rounded-lg',
                      density === 'compact' && 'bg-primary/10 text-primary font-bold'
                    )}
                  >
                    Compact
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setDensity('normal')}
                    className={cn(
                      'text-xs font-semibold cursor-pointer py-1.5 px-2.5 rounded-lg',
                      density === 'normal' && 'bg-primary/10 text-primary font-bold'
                    )}
                  >
                    Normal
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setDensity('tall')}
                    className={cn(
                      'text-xs font-semibold cursor-pointer py-1.5 px-2.5 rounded-lg',
                      density === 'tall' && 'bg-primary/10 text-primary font-bold'
                    )}
                  >
                    Tall
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Fullscreen */}
              <button
                onClick={toggleFullscreen}
                className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors cursor-pointer"
                title="Toggle Fullscreen"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <div className="min-w-[1400px]">
              <Table>
                <TableHeader className="bg-primary/5">
                  <TableRow className="hover:bg-transparent border-none">
                    {visibleColumns.actions && (
                      <TableHead className="w-[70px] text-[11px] font-black uppercase tracking-[0.2em] text-primary/80 py-6 pl-8">
                        Actions
                      </TableHead>
                    )}
                    {visibleColumns.contractNumber &&
                      renderSortHeader('Contract No.', 'contractNumber')}
                    {visibleColumns.customer && renderSortHeader('Customer', 'customer')}
                    {visibleColumns.product && renderSortHeader('Product', 'product')}
                    {visibleColumns.price && renderSortHeader('Price', 'price')}
                    {visibleColumns.quantity && renderSortHeader('Quantity', 'quantity')}
                    {visibleColumns.quantityLoaded &&
                      renderSortHeader('Loaded', 'quantityLoaded')}
                    {visibleColumns.remainingQuantity &&
                      renderSortHeader('Remaining', 'remainingQuantity')}
                    {visibleColumns.progressStatus &&
                      renderSortHeader('Order Progress', 'progressStatus')}
                    {visibleColumns.status && renderSortHeader('Order Status', 'status')}
                    {visibleColumns.createdBy && renderSortHeader('Created By', 'createdBy')}
                    {visibleColumns.updatedBy && renderSortHeader('Updated By', 'updatedBy')}
                    {visibleColumns.updatedAt && (
                      <TableHead className="text-[11px] font-black uppercase tracking-[0.2em] text-primary/80 py-6 pr-8 whitespace-nowrap">
                        <div
                          className="flex items-center gap-1.5 cursor-pointer select-none hover:text-primary transition-colors"
                          onClick={() => handleSort('updatedAt')}
                        >
                          <span>Updated At</span>
                          <ArrowUpDown
                            className={cn(
                              'w-3.5 h-3.5 transition-opacity',
                              sortField === 'updatedAt'
                                ? 'text-primary opacity-100'
                                : 'text-primary/40 opacity-50'
                            )}
                          />
                        </div>
                      </TableHead>
                    )}
                  </TableRow>
                </TableHeader>

                <TableBody>
                  {loading ? (
                    Array.from({ length: 5 }).map((_, i) => (
                      <TableRow key={i} className="border-none">
                        <TableCell colSpan={visibleColCount} className="py-6 px-6">
                          <Skeleton className="h-12 w-full rounded-xl" />
                        </TableCell>
                      </TableRow>
                    ))
                  ) : paginatedContracts.length === 0 ? (
                    <TableRow className="border-none">
                      <TableCell
                        colSpan={visibleColCount}
                        className="h-64 text-center text-muted-foreground font-medium italic opacity-60"
                      >
                        <div className="flex flex-col items-center gap-3">
                          <FileText className="h-12 w-12 opacity-10" />
                          <p>No sales orders found.</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    paginatedContracts.map((contract) => {
                      const progressPct = Math.min(
                        parseFloat(contract.progressStatus || '0') || 0,
                        100
                      );

                      return (
                        <TableRow
                          key={contract.id}
                          className="hover:bg-primary/[0.03] transition-all border-b border-muted/20"
                        >
                          {/* Actions Column */}
                          {visibleColumns.actions && (
                            <TableCell className={cn('pl-8 pr-2', densityPaddingClass)}>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button className="p-2 text-primary/60 hover:text-primary rounded-xl hover:bg-primary/5 transition-colors focus:outline-hidden cursor-pointer">
                                    <MoreHorizontal className="w-4 h-4" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                  align="start"
                                  className="w-44 p-1.5 rounded-2xl shadow-xl border-primary/10 bg-white"
                                >
                                  <DropdownMenuItem
                                    className="py-2 px-3 text-xs font-semibold text-slate-700 cursor-pointer rounded-xl hover:bg-primary/5 transition-colors flex items-center gap-2"
                                    onClick={() => router.push(`/sales/orders/view/${contract.id}`)}
                                  >
                                    <Eye className="h-3.5 w-3.5 text-primary/70" /> View Details
                                  </DropdownMenuItem>

                                  <DropdownMenuItem
                                    className="py-2 px-3 text-xs font-semibold text-slate-700 cursor-pointer rounded-xl hover:bg-primary/5 transition-colors flex items-center gap-2"
                                    onClick={() => router.push(`/sales/orders/${contract.id}/edit`)}
                                  >
                                    <Edit className="h-3.5 w-3.5 text-primary/70" /> Edit Order
                                  </DropdownMenuItem>

                                  {contract.pdfUrl && (
                                    <DropdownMenuItem
                                      className="py-2 px-3 text-xs font-semibold text-slate-700 cursor-pointer rounded-xl hover:bg-primary/5 transition-colors flex items-center gap-2"
                                      onClick={() => window.open(contract.pdfUrl, '_blank')}
                                    >
                                      <Download className="h-3.5 w-3.5 text-primary/70" /> Download PDF
                                    </DropdownMenuItem>
                                  )}

                                  <DropdownMenuSeparator className="bg-primary/5 my-1" />

                                  <DropdownMenuItem
                                    className="py-2 px-3 text-xs font-semibold text-rose-600 cursor-pointer rounded-xl hover:bg-rose-50 transition-colors flex items-center gap-2 focus:bg-rose-50 focus:text-rose-700"
                                    onClick={() =>
                                      setDeleteTarget({
                                        id: contract.id,
                                        number: contract.contractNumber || 'Order',
                                      })
                                    }
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-rose-500" /> Delete Order
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </TableCell>
                          )}

                          {/* Contract Number */}
                          {visibleColumns.contractNumber && (
                            <TableCell className={densityPaddingClass}>
                              <Link href={`/sales/orders/view/${contract.id}`}>
                                <div className="bg-primary/5 hover:bg-primary/10 border border-primary/10 rounded-lg px-3 py-2 inline-block cursor-pointer transition-colors">
                                  <span className="font-black text-[11px] text-primary tracking-[0.1em] uppercase">
                                    {contract.contractNumber || 'N/A'}
                                  </span>
                                </div>
                              </Link>
                            </TableCell>
                          )}

                          {/* Customer */}
                          {visibleColumns.customer && (
                            <TableCell className={densityPaddingClass}>
                              <span className="font-black text-sm text-primary uppercase tracking-tight">
                                {contract.customerName || 'Unknown'}
                              </span>
                            </TableCell>
                          )}

                          {/* Product */}
                          {visibleColumns.product && (
                            <TableCell className={densityPaddingClass}>
                              <span className="font-bold text-xs text-slate-700">
                                {contract.productName || '—'}
                              </span>
                            </TableCell>
                          )}

                          {/* Price */}
                          {visibleColumns.price && (
                            <TableCell className={cn('tabular-nums font-bold text-xs text-slate-700', densityPaddingClass)}>
                              {contract.price ?? '0'}
                            </TableCell>
                          )}

                          {/* Quantity */}
                          {visibleColumns.quantity && (
                            <TableCell className={cn('tabular-nums font-bold text-xs text-slate-700', densityPaddingClass)}>
                              {contract.quantity ?? '0'}
                            </TableCell>
                          )}

                          {/* Quantity Loaded */}
                          {visibleColumns.quantityLoaded && (
                            <TableCell className={cn('tabular-nums font-bold text-xs text-emerald-700', densityPaddingClass)}>
                              {contract.quantityLoaded ?? '0'}
                            </TableCell>
                          )}

                          {/* Remaining Quantity */}
                          {visibleColumns.remainingQuantity && (
                            <TableCell className={cn('tabular-nums font-bold text-xs text-amber-700', densityPaddingClass)}>
                              {contract.remainingQuantity ?? '0'}
                            </TableCell>
                          )}

                          {/* Progress Status */}
                          {visibleColumns.progressStatus && (
                            <TableCell className={cn('w-[150px]', densityPaddingClass)}>
                              <div className="space-y-2">
                                <div className="flex items-center justify-between text-[10px] font-black text-primary/60 tabular-nums">
                                  <span>{contract.progressStatus || '0.00%'}</span>
                                </div>
                                <div className="h-2 w-full bg-primary/5 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-gradient-to-r from-primary to-primary/60 rounded-full transition-all duration-1000"
                                    style={{ width: `${progressPct}%` }}
                                  />
                                </div>
                              </div>
                            </TableCell>
                          )}

                          {/* Status */}
                          {visibleColumns.status && (
                            <TableCell className={cn('text-center', densityPaddingClass)}>
                              {renderStatusSelect(contract.status || 'Draft', contract.id)}
                            </TableCell>
                          )}

                          {/* Created By */}
                          {visibleColumns.createdBy && (
                            <TableCell className={densityPaddingClass}>
                              {contract.createdByDisplayName || contract.createdByName ? (
                                <span className="font-bold text-[10px] uppercase text-muted-foreground">
                                  {contract.createdByDisplayName || contract.createdByName}
                                </span>
                              ) : (
                                <span className="font-bold text-[10px] uppercase text-muted-foreground">
                                  <UserDisplayName
                                    uid={contract.createdBy || ''}
                                    fallbackName={contract.createdBy || 'Unknown'}
                                  />
                                </span>
                              )}
                            </TableCell>
                          )}

                          {/* Updated By */}
                          {visibleColumns.updatedBy && (
                            <TableCell className={densityPaddingClass}>
                              {contract.updatedByDisplayName || contract.updatedByName ? (
                                <span className="font-bold text-[10px] uppercase text-muted-foreground">
                                  {contract.updatedByDisplayName || contract.updatedByName}
                                </span>
                              ) : (
                                <span className="font-bold text-[10px] uppercase text-muted-foreground">
                                  <UserDisplayName
                                    uid={contract.updatedBy || contract.createdBy || ''}
                                    fallbackName={contract.updatedBy || 'Unknown'}
                                  />
                                </span>
                              )}
                            </TableCell>
                          )}

                          {/* Updated At */}
                          {visibleColumns.updatedAt && (
                            <TableCell className={cn('pr-8 tabular-nums font-bold text-[11px] text-muted-foreground whitespace-nowrap', densityPaddingClass)}>
                              {formatDateTime(contract.updatedAt || contract.createdAt)}
                            </TableCell>
                          )}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Pagination Footer */}
          <div className="px-6 py-4 border-t border-primary/5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground bg-primary/[0.02]">
            <div className="flex items-center gap-4">
              <span className="font-bold text-[11px] uppercase tracking-wider text-primary/70">
                Showing {startIndex} to {endIndex} of {totalRows} entries
              </span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Rows:
                </span>
                <select
                  value={rowsPerPage}
                  onChange={(e) => {
                    setRowsPerPage(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="h-8 px-2.5 border border-primary/10 rounded-lg bg-white text-primary font-bold text-xs focus:ring-0 focus:border-primary cursor-pointer"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                className="h-9 px-3 rounded-xl border-primary/10 text-primary font-bold disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 mr-1" />
                Previous
              </Button>
              <div className="px-3.5 py-1.5 text-xs font-black text-primary bg-primary/5 border border-primary/10 rounded-xl tabular-nums">
                {currentPage} / {totalPages}
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                className="h-9 px-3 rounded-xl border-primary/10 text-primary font-bold disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </div>
        </Card>
      </Tabs>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-3xl max-w-md bg-white border border-primary/10 p-6 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-black text-primary uppercase tracking-tight">
              Delete Order Record?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm font-medium text-muted-foreground mt-1">
              Are you sure you want to delete order{' '}
              <span className="font-bold text-primary">{deleteTarget?.number}</span>? This action
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 flex items-center gap-3">
            <AlertDialogCancel
              disabled={isDeleting}
              className="rounded-xl font-bold border-primary/10 cursor-pointer"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDeleteContract();
              }}
              disabled={isDeleting}
              className="rounded-xl font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-2 cursor-pointer"
            >
              {isDeleting ? <Loader2 size={16} className="animate-spin" /> : null}
              {isDeleting ? 'Deleting...' : 'Delete Order'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
