'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { collection, deleteDoc, doc } from '@/firebase/firestore-override';
import { useCollection, useFirestore, useMemoFirebase } from '@/firebase';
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { usePermissions } from '@/hooks/use-permissions';
import { UserDisplayName } from '@/components/dashboard/user-display-name';
import { cn } from '@/lib/utils';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Columns,
  Download,
  Edit2,
  Filter,
  FilterX,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

function parseTimestamp(val: any): Date | null {
  if (!val) return null;
  try {
    if (typeof val?.toDate === 'function') return val.toDate();
    if (typeof val?.seconds === 'number') return new Date(val.seconds * 1000);
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  } catch {
    return null;
  }
}

function formatDateTimeCell(val: any): string {
  const d = parseTimestamp(val);
  if (!d) return '—';
  try {
    return format(d, 'yyyy-MM-dd HH:mm');
  } catch {
    return '—';
  }
}

export default function ProcurementSuppliersPage() {
  const router = useRouter();
  const db = useFirestore();
  const { toast } = useToast();
  const { canAdd, canUpdate, canDelete } = usePermissions('procurement.suppliers');

  // --- Delete Modal State ---
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [recordToDelete, setRecordToDelete] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // --- Table Configuration States ---
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearchInput, setShowSearchInput] = useState(false);
  const [sortField, setSortField] = useState<string>('created_at');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);
  const [density, setDensity] = useState<'compact' | 'normal' | 'tall'>('normal');
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    actions: true,
    name: true,
    supplierType: true,
    contactPerson: true,
    phoneNumber: true,
    bankNumber: true,
    bankName: true,
    IF: true,
    ICE: true,
    address: true,
    note: true,
    createdBy: true,
    updatedBy: true,
  });

  const columnLabels: Record<string, string> = {
    actions: 'Actions',
    name: 'Name',
    supplierType: 'Supplier Type',
    contactPerson: 'Contact Person',
    phoneNumber: 'Phone Number',
    bankNumber: 'Bank Number',
    bankName: 'Bank Name',
    IF: 'IF',
    ICE: 'ICE',
    address: 'Address',
    note: 'Note',
    createdBy: 'Created By',
    updatedBy: 'Updated By',
  };

  // --- Column Filters ---
  const [showFilters, setShowFilters] = useState(false);
  const [filterName, setFilterName] = useState('');
  const [filterSupplierType, setFilterSupplierType] = useState('');
  const [filterContactPerson, setFilterContactPerson] = useState('');
  const [filterPhoneNumber, setFilterPhoneNumber] = useState('');
  const [filterBankNumber, setFilterBankNumber] = useState('');
  const [filterBankName, setFilterBankName] = useState('');
  const [filterIF, setFilterIF] = useState('');
  const [filterICE, setFilterICE] = useState('');
  const [filterAddress, setFilterAddress] = useState('');
  const [filterNote, setFilterNote] = useState('');

  // --- Firestore Query (no composite orderBy so all documents load) ---
  const suppliersQuery = useMemoFirebase(() => {
    if (!db) return null;
    return collection(db, 'procurement_suppliers');
  }, [db]);

  const { data: suppliersList, isLoading } = useCollection(suppliersQuery);

  // --- Delete Handler ---
  const handleDelete = async () => {
    if (!db || !recordToDelete) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'procurement_suppliers', recordToDelete.id));
      toast({
        title: 'Supplier Deleted',
        description: `"${recordToDelete.name}" was removed successfully.`,
      });
      setIsDeleteConfirmOpen(false);
      setRecordToDelete(null);
    } catch (err: any) {
      console.error(err);
      toast({
        title: 'Delete Failed',
        description: err?.message || 'Failed to delete supplier.',
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // --- Filtering & Sorting ---
  const filteredList = useMemo(() => {
    if (!suppliersList) return [];
    let list = [...suppliersList];

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      list = list.filter((item) =>
        [
          item.name,
          item.supplier_type,
          item.contact_person,
          item.phone_number,
          item.bank_number,
          item.bank_name,
          item.IF,
          item.ICE,
          item.address,
          item.note,
          item.created_by,
          item.created_by_display_name,
          item.updated_by,
          item.updated_by_display_name,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(term))
      );
    }

    if (filterName.trim()) {
      const val = filterName.toLowerCase();
      list = list.filter((item) => (item.name || '').toLowerCase().includes(val));
    }
    if (filterSupplierType.trim()) {
      const val = filterSupplierType.toLowerCase();
      list = list.filter((item) =>
        (item.supplier_type || '').toLowerCase().includes(val)
      );
    }
    if (filterContactPerson.trim()) {
      const val = filterContactPerson.toLowerCase();
      list = list.filter((item) =>
        (item.contact_person || '').toLowerCase().includes(val)
      );
    }
    if (filterPhoneNumber.trim()) {
      const val = filterPhoneNumber.toLowerCase();
      list = list.filter((item) =>
        (item.phone_number || '').toLowerCase().includes(val)
      );
    }
    if (filterBankNumber.trim()) {
      const val = filterBankNumber.toLowerCase();
      list = list.filter((item) =>
        (item.bank_number || '').toLowerCase().includes(val)
      );
    }
    if (filterBankName.trim()) {
      const val = filterBankName.toLowerCase();
      list = list.filter((item) => (item.bank_name || '').toLowerCase().includes(val));
    }
    if (filterIF.trim()) {
      const val = filterIF.toLowerCase();
      list = list.filter((item) => (item.IF || '').toLowerCase().includes(val));
    }
    if (filterICE.trim()) {
      const val = filterICE.toLowerCase();
      list = list.filter((item) => (item.ICE || '').toLowerCase().includes(val));
    }
    if (filterAddress.trim()) {
      const val = filterAddress.toLowerCase();
      list = list.filter((item) => (item.address || '').toLowerCase().includes(val));
    }
    if (filterNote.trim()) {
      const val = filterNote.toLowerCase();
      list = list.filter((item) => (item.note || '').toLowerCase().includes(val));
    }

    if (sortField) {
      list.sort((a, b) => {
        if (sortField === 'created_at' || sortField === 'updated_at') {
          const fallbackField = sortField === 'created_at' ? 'createdAt' : 'updatedAt';
          const msA = parseTimestamp(a[sortField] || a[fallbackField])?.getTime() || 0;
          const msB = parseTimestamp(b[sortField] || b[fallbackField])?.getTime() || 0;
          return sortDirection === 'asc' ? msA - msB : msB - msA;
        }

        const valA = String(a[sortField] ?? '').toLowerCase();
        const valB = String(b[sortField] ?? '').toLowerCase();
        if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
        if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
        return 0;
      });
    }

    return list;
  }, [
    suppliersList,
    searchTerm,
    sortField,
    sortDirection,
    filterName,
    filterSupplierType,
    filterContactPerson,
    filterPhoneNumber,
    filterBankNumber,
    filterBankName,
    filterIF,
    filterICE,
    filterAddress,
    filterNote,
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    filterName,
    filterSupplierType,
    filterContactPerson,
    filterPhoneNumber,
    filterBankNumber,
    filterBankName,
    filterIF,
    filterICE,
    filterAddress,
    filterNote,
  ]);

  const totalRows = filteredList.length;
  const totalPages = Math.ceil(totalRows / itemsPerPage) || 1;
  const paginatedList = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredList.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredList, currentPage, itemsPerPage]);

  const startIndex = totalRows === 0 ? 0 : (currentPage - 1) * itemsPerPage + 1;
  const endIndex = Math.min(currentPage * itemsPerPage, totalRows);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setCurrentPage(1);
  };

  const handleExportCSV = () => {
    if (filteredList.length === 0) {
      toast({ title: 'No Data', description: 'No procurement suppliers to export.' });
      return;
    }

    const headers = [
      'Name',
      'Supplier Type',
      'Contact Person',
      'Phone Number',
      'Bank Number',
      'Bank Name',
      'IF',
      'ICE',
      'Address',
      'Note',
      'Created By',
      'Created At',
      'Updated By',
      'Updated At',
    ];

    const escape = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    const rows = filteredList.map((r) => [
      escape(r.name),
      escape(r.supplier_type),
      escape(r.contact_person),
      escape(r.phone_number),
      escape(r.bank_number),
      escape(r.bank_name),
      escape(r.IF),
      escape(r.ICE),
      escape(r.address),
      escape(r.note),
      escape(r.created_by_display_name || r.createdByDisplayName || r.created_by || r.createdBy),
      escape(formatDateTimeCell(r.created_at || r.createdAt)),
      escape(r.updated_by_display_name || r.updatedByDisplayName || r.updated_by || r.updatedBy),
      escape(formatDateTimeCell(r.updated_at || r.updatedAt)),
    ]);

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `procurement_suppliers_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({
      title: 'Export Successful',
      description: `Exported ${filteredList.length} supplier records.`,
    });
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

  const renderSortHeader = (label: string, field: string) => {
    const isActive = sortField === field;
    return (
      <TableHead className="py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
        <button
          type="button"
          onClick={() => handleSort(field)}
          className="inline-flex items-center gap-1.5 hover:text-[#193A7B] transition-colors cursor-pointer"
        >
          <span>{label}</span>
          <ArrowUpDown
            className={cn(
              'size-3.5 transition-opacity',
              isActive ? 'text-[#193A7B] opacity-100' : 'text-slate-400 opacity-45'
            )}
          />
        </button>
      </TableHead>
    );
  };

  const densityPaddingClass = {
    compact: 'py-2 px-4 text-xs',
    normal: 'py-3.5 px-4 text-xs',
    tall: 'py-5 px-5 text-sm',
  }[density];

  const visibleColCount = Object.values(visibleColumns).filter(Boolean).length || 1;

  return (
    <div
      className={cn(
        'w-full p-6 md:p-8 space-y-6 animate-in fade-in duration-300 max-w-[1600px] mx-auto',
        isFullscreen && 'fixed inset-0 z-50 bg-[#F8FAFC] overflow-y-auto max-w-none'
      )}
    >
      {/* 1. Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Procurement Suppliers
          </h1>
          <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
            <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
              Profile
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-700">Procurement Suppliers</span>
          </nav>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {canAdd && (
            <Button
              asChild
              className="h-9 w-9 md:h-10 md:w-10 p-0 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-sm flex items-center justify-center cursor-pointer transition-colors"
              title="Add Supplier"
            >
              <Link href="/procurement/suppliers/add">
                <Plus className="h-5 w-5 stroke-[2.5]" />
              </Link>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={handleExportCSV}
            disabled={filteredList.length === 0}
            className="h-9 w-9 md:h-10 md:w-10 p-0 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white hover:text-white border-none shadow-sm flex items-center justify-center cursor-pointer transition-colors"
            title="Download Suppliers"
          >
            <Download className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* 2. Table Card */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {/* Top Controls Bar */}
        <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-end gap-1.5 bg-white">
          {showSearchInput ? (
            <div className="relative flex items-center">
              <Search className="size-3.5 text-slate-400 absolute left-2.5" />
              <Input
                type="text"
                placeholder="Search suppliers..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-8 w-60 text-xs pl-8 pr-7 rounded-md border-slate-200"
                autoFocus
              />
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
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

          {/* Column Filter Toggle */}
          <button
            type="button"
            onClick={() => {
              if (showFilters) {
                setFilterName('');
                setFilterSupplierType('');
                setFilterContactPerson('');
                setFilterPhoneNumber('');
                setFilterBankNumber('');
                setFilterBankName('');
                setFilterIF('');
                setFilterICE('');
                setFilterAddress('');
                setFilterNote('');
              }
              setShowFilters((prev) => !prev);
            }}
            className={cn(
              'p-1.5 rounded-md transition-colors cursor-pointer',
              showFilters
                ? 'text-[#193A7B] bg-slate-100'
                : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'
            )}
            title={showFilters ? 'Clear Column Filters' : 'Toggle Column Filters'}
          >
            {showFilters ? <FilterX className="size-4" /> : <Filter className="size-4" />}
          </button>

          {/* Column Visibility */}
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
              className="w-52 p-2 rounded-xl shadow-lg border-slate-200 bg-white max-h-80 overflow-y-auto"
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

          {/* Density View */}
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

          {/* Fullscreen */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <Table className="w-full min-w-[1300px]">
            <TableHeader className="bg-slate-50/70 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent">
                {visibleColumns.actions && (
                  <TableHead className="w-[70px] text-xs font-semibold text-slate-700 py-3.5 pl-6">
                    Actions
                  </TableHead>
                )}
                {visibleColumns.name && renderSortHeader('Name', 'name')}
                {visibleColumns.supplierType &&
                  renderSortHeader('Supplier Type', 'supplier_type')}
                {visibleColumns.contactPerson &&
                  renderSortHeader('Contact Person', 'contact_person')}
                {visibleColumns.phoneNumber &&
                  renderSortHeader('Phone Number', 'phone_number')}
                {visibleColumns.bankNumber && renderSortHeader('Bank Number', 'bank_number')}
                {visibleColumns.bankName && renderSortHeader('Bank Name', 'bank_name')}
                {visibleColumns.IF && renderSortHeader('IF', 'IF')}
                {visibleColumns.ICE && renderSortHeader('ICE', 'ICE')}
                {visibleColumns.address && renderSortHeader('Address', 'address')}
                {visibleColumns.note && renderSortHeader('Note', 'note')}
                {visibleColumns.createdBy && renderSortHeader('Created By', 'created_at')}
                {visibleColumns.updatedBy && renderSortHeader('Updated By', 'updated_at')}
              </TableRow>

              {showFilters && (
                <TableRow className="bg-slate-50/40 hover:bg-transparent border-b border-slate-200/70">
                  {visibleColumns.actions && <TableHead className="pl-6 py-2" />}
                  {visibleColumns.name && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter name..."
                        value={filterName}
                        onChange={(e) => setFilterName(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.supplierType && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter type..."
                        value={filterSupplierType}
                        onChange={(e) => setFilterSupplierType(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.contactPerson && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter contact..."
                        value={filterContactPerson}
                        onChange={(e) => setFilterContactPerson(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.phoneNumber && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter phone..."
                        value={filterPhoneNumber}
                        onChange={(e) => setFilterPhoneNumber(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.bankNumber && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter bank no..."
                        value={filterBankNumber}
                        onChange={(e) => setFilterBankNumber(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.bankName && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter bank..."
                        value={filterBankName}
                        onChange={(e) => setFilterBankName(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.IF && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter IF..."
                        value={filterIF}
                        onChange={(e) => setFilterIF(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.ICE && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter ICE..."
                        value={filterICE}
                        onChange={(e) => setFilterICE(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.address && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter address..."
                        value={filterAddress}
                        onChange={(e) => setFilterAddress(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.note && (
                    <TableHead className="py-2 px-2">
                      <Input
                        placeholder="Filter note..."
                        value={filterNote}
                        onChange={(e) => setFilterNote(e.target.value)}
                        className="h-8 text-xs bg-white rounded-md border-slate-200"
                      />
                    </TableHead>
                  )}
                  {visibleColumns.createdBy && <TableHead className="py-2 px-2" />}
                  {visibleColumns.updatedBy && <TableHead className="py-2 px-2" />}
                </TableRow>
              )}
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
              ) : paginatedList.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={visibleColCount} className="h-52 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Search className="size-8 text-slate-300" />
                      <p className="text-sm font-medium">No procurement suppliers found.</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                paginatedList.map((record) => {
                  const createdByRaw = record.created_by || record.createdBy || '';
                  const createdByFallback =
                    record.created_by_display_name ||
                    record.createdByDisplayName ||
                    createdByRaw;
                  const createdAtVal = record.created_at || record.createdAt;

                  const updatedByRaw = record.updated_by || record.updatedBy || '';
                  const updatedByFallback =
                    record.updated_by_display_name ||
                    record.updatedByDisplayName ||
                    updatedByRaw;
                  const updatedAtVal = record.updated_at || record.updatedAt;

                  return (
                    <TableRow
                      key={record.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      {/* Actions */}
                      {visibleColumns.actions && (
                        <TableCell className={cn('pl-6 pr-2', densityPaddingClass)}>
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
                              className="w-36 p-1.5 rounded-xl shadow-lg border-slate-200 bg-white"
                            >
                              {canUpdate && (
                                <DropdownMenuItem
                                  onClick={() =>
                                    router.push(`/procurement/suppliers/${record.id}/edit`)
                                  }
                                  className="py-2 px-3 text-xs font-medium text-slate-700 gap-2 cursor-pointer rounded-lg"
                                >
                                  <Edit2 className="size-3.5 text-[#193A7B]" /> Edit
                                </DropdownMenuItem>
                              )}
                              {canDelete && (
                                <DropdownMenuItem
                                  onClick={() => {
                                    setRecordToDelete(record);
                                    setIsDeleteConfirmOpen(true);
                                  }}
                                  className="py-2 px-3 text-xs font-medium text-rose-600 focus:text-rose-700 focus:bg-rose-50 gap-2 cursor-pointer rounded-lg"
                                >
                                  <Trash2 className="size-3.5 text-rose-500" /> Delete
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      )}

                      {/* Name */}
                      {visibleColumns.name && (
                        <TableCell
                          className={cn(
                            'font-medium text-slate-900 whitespace-nowrap',
                            densityPaddingClass
                          )}
                        >
                          {record.name || '—'}
                        </TableCell>
                      )}

                      {/* Supplier Type */}
                      {visibleColumns.supplierType && (
                        <TableCell
                          className={cn('text-slate-700 whitespace-nowrap', densityPaddingClass)}
                        >
                          {record.supplier_type || '—'}
                        </TableCell>
                      )}

                      {/* Contact Person */}
                      {visibleColumns.contactPerson && (
                        <TableCell
                          className={cn('text-slate-700 whitespace-nowrap', densityPaddingClass)}
                        >
                          {record.contact_person || '—'}
                        </TableCell>
                      )}

                      {/* Phone Number */}
                      {visibleColumns.phoneNumber && (
                        <TableCell
                          className={cn(
                            'text-slate-700 whitespace-nowrap tabular-nums',
                            densityPaddingClass
                          )}
                        >
                          {record.phone_number || '—'}
                        </TableCell>
                      )}

                      {/* Bank Number */}
                      {visibleColumns.bankNumber && (
                        <TableCell
                          className={cn(
                            'text-slate-700 whitespace-nowrap tabular-nums',
                            densityPaddingClass
                          )}
                        >
                          {record.bank_number || '—'}
                        </TableCell>
                      )}

                      {/* Bank Name */}
                      {visibleColumns.bankName && (
                        <TableCell
                          className={cn('text-slate-700 whitespace-nowrap', densityPaddingClass)}
                        >
                          {record.bank_name || '—'}
                        </TableCell>
                      )}

                      {/* IF */}
                      {visibleColumns.IF && (
                        <TableCell
                          className={cn(
                            'text-slate-700 whitespace-nowrap tabular-nums',
                            densityPaddingClass
                          )}
                        >
                          {record.IF || '—'}
                        </TableCell>
                      )}

                      {/* ICE */}
                      {visibleColumns.ICE && (
                        <TableCell
                          className={cn(
                            'text-slate-700 whitespace-nowrap tabular-nums',
                            densityPaddingClass
                          )}
                        >
                          {record.ICE || '—'}
                        </TableCell>
                      )}

                      {/* Address */}
                      {visibleColumns.address && (
                        <TableCell
                          className={cn(
                            'text-slate-600 max-w-[240px] truncate',
                            densityPaddingClass
                          )}
                          title={record.address}
                        >
                          {record.address || '—'}
                        </TableCell>
                      )}

                      {/* Note */}
                      {visibleColumns.note && (
                        <TableCell
                          className={cn(
                            'text-slate-600 max-w-[220px] truncate',
                            densityPaddingClass
                          )}
                          title={record.note}
                        >
                          {record.note || '—'}
                        </TableCell>
                      )}

                      {/* Created By + Created At underneath */}
                      {visibleColumns.createdBy && (
                        <TableCell className={cn('whitespace-nowrap', densityPaddingClass)}>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-slate-800">
                              {createdByRaw ? (
                                <UserDisplayName
                                  uid={createdByRaw}
                                  fallbackName={createdByFallback}
                                />
                              ) : (
                                createdByFallback || '—'
                              )}
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateTimeCell(createdAtVal)}
                            </span>
                          </div>
                        </TableCell>
                      )}

                      {/* Updated By + Updated At underneath */}
                      {visibleColumns.updatedBy && (
                        <TableCell className={cn('pr-6 whitespace-nowrap', densityPaddingClass)}>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-slate-800">
                              {updatedByRaw ? (
                                <UserDisplayName
                                  uid={updatedByRaw}
                                  fallbackName={updatedByFallback}
                                />
                              ) : (
                                updatedByFallback || '—'
                              )}
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateTimeCell(updatedAtVal)}
                            </span>
                          </div>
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
        <div className="px-5 py-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-5 text-xs text-slate-600 bg-white">
          <div className="flex items-center gap-2">
            <span className="text-slate-500">Rows per page:</span>
            <select
              value={itemsPerPage}
              onChange={(e) => {
                setItemsPerPage(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="h-7 px-1.5 border border-slate-200 rounded-md bg-white text-slate-700 text-xs cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>

          <span className="tabular-nums font-medium">
            {startIndex}-{endIndex} of {totalRows}
          </span>

          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md text-slate-500 disabled:opacity-35 cursor-pointer"
              onClick={() => setCurrentPage(1)}
              disabled={currentPage <= 1}
              title="First Page"
            >
              <ChevronsLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md text-slate-500 disabled:opacity-35 cursor-pointer"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              title="Previous Page"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md text-slate-500 disabled:opacity-35 cursor-pointer"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              title="Next Page"
            >
              <ChevronRight className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 rounded-md text-slate-500 disabled:opacity-35 cursor-pointer"
              onClick={() => setCurrentPage(totalPages)}
              disabled={currentPage >= totalPages}
              title="Last Page"
            >
              <ChevronsRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={isDeleteConfirmOpen} onOpenChange={setIsDeleteConfirmOpen}>
        <AlertDialogContent className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-slate-900">
              Delete Supplier?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-500 mt-1">
              Are you sure you want to permanently delete supplier{' '}
              <span className="font-semibold text-slate-800">{recordToDelete?.name}</span>?
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-5 flex items-center gap-2">
            <AlertDialogCancel
              disabled={isDeleting}
              className="rounded-lg text-xs font-semibold"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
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
