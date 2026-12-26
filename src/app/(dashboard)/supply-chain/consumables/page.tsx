'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from '@/firebase/firestore-override';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { usePermissions } from '@/hooks/use-permissions';
import {
  checkConsumableUsedDownstream,
  exportConsumablesExcel,
  getDailyReportSlotLabel,
  type ConsumableExportRow,
} from '@/lib/consumables-logic';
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
  Archive,
  BadgeCheck,
  Edit,
  Eye,
  FileSpreadsheet,
  Loader2,
  MoreHorizontal,
  Package2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

export default function ConsumablesListingPage() {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const { canAdd, canUpdate, canDelete } = usePermissions('supply-chain.consumables');

  // Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [packagingFilter, setPackagingFilter] = useState<'all' | 'packaging' | 'non-packaging'>('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Queries
  const consumablesQuery = useMemoFirebase(
    () => (db && user ? collection(db, 'consumables') : null),
    [db, user]
  );
  const scSuppliersQuery = useMemoFirebase(
    () => (db && user ? collection(db, 'supply_chain_suppliers') : null),
    [db, user]
  );

  const { data: consumables, isLoading } = useCollection(consumablesQuery);
  const { data: scSuppliers } = useCollection(scSuppliersQuery);

  // Resolve supplier display names for a consumable
  const getConsumableSupplierNames = (c: any): string[] => {
    if (Array.isArray(c.supplierIds) && c.supplierIds.length > 0 && scSuppliers) {
      const resolved = c.supplierIds
        .map((sid: string) => {
          const found = scSuppliers.find((s: any) => s.id === sid);
          return found?.name || found?.supplierName || '';
        })
        .filter(Boolean);
      if (resolved.length > 0) return resolved;
    }
    return Array.isArray(c.suppliers) ? c.suppliers.filter(Boolean) : [];
  };

  // Unique supplier options for filter dropdown
  const supplierFilterOptions = useMemo(() => {
    const names = new Set<string>();
    (scSuppliers || []).forEach((s: any) => {
      const n = String(s.name || s.supplierName || '').trim();
      if (n) names.add(n);
    });
    (consumables || []).forEach((c: any) => {
      getConsumableSupplierNames(c).forEach((n) => names.add(n));
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [scSuppliers, consumables]);

  // Filtered & sorted rows
  const filteredConsumables = useMemo(() => {
    if (!consumables) return [];
    return consumables
      .filter((c: any) => {
        const active = c.isActive !== false;
        if (statusFilter === 'active' && !active) return false;
        if (statusFilter === 'archived' && active) return false;

        if (packagingFilter === 'packaging' && !c.is_packaging) return false;
        if (packagingFilter === 'non-packaging' && c.is_packaging) return false;

        const supNames = getConsumableSupplierNames(c);
        if (supplierFilter !== 'all') {
          if (!supNames.some((n) => n.toLowerCase() === supplierFilter.toLowerCase())) {
            return false;
          }
        }

        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const hay = [
            c.name,
            c.description,
            c.unit,
            getDailyReportSlotLabel(c.dailyReportSlot),
            ...supNames,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a: any, b: any) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [consumables, statusFilter, packagingFilter, supplierFilter, searchQuery, scSuppliers]);

  // KPIs
  const kpis = useMemo(() => {
    const all = consumables || [];
    const activeCount = all.filter((c: any) => c.isActive !== false).length;
    const packagingCount = all.filter((c: any) => c.isActive !== false && c.is_packaging).length;
    const operationalCount = activeCount - packagingCount;
    const archivedCount = all.length - activeCount;
    return { total: all.length, activeCount, packagingCount, operationalCount, archivedCount };
  }, [consumables]);

  const handleToggleArchive = async (c: any) => {
    if (!db || !user || !canUpdate) return;
    const nextActive = c.isActive === false;
    try {
      await updateDoc(doc(db, 'consumables', c.id), {
        isActive: nextActive,
        updated_at: serverTimestamp(),
        updated_by: user.email || user.uid,
      });
      toast({
        title: nextActive ? 'Consumable Restored' : 'Consumable Archived',
        description: `"${c.name}" is now ${nextActive ? 'Active' : 'Archived'}.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Update Failed',
        description: err?.message || 'Could not update status.',
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !db || !canDelete) return;
    setIsDeleting(true);
    try {
      const blocks = await checkConsumableUsedDownstream(db, deleteTarget.id);
      if (blocks.length > 0) {
        const summary = blocks.map((b) => `${b.module} (${b.count})`).join(', ');
        toast({
          variant: 'destructive',
          title: 'Cannot Delete Consumable',
          description: `"${deleteTarget.name}" is referenced in ${summary}. Archive it instead to preserve historical records.`,
        });
        setIsDeleting(false);
        return;
      }

      await deleteDoc(doc(db, 'consumables', deleteTarget.id));
      toast({
        title: 'Deleted',
        description: `"${deleteTarget.name}" was deleted successfully.`,
      });
      setDeleteTarget(null);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete consumable.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportExcel = async () => {
    if (filteredConsumables.length === 0) {
      toast({ title: 'No Data', description: 'No consumables to export.' });
      return;
    }
    const rows: ConsumableExportRow[] = filteredConsumables.map((c: any) => ({
      name: c.name || '',
      isPackaging: Boolean(c.is_packaging),
      weightPerUnit: Number(c.weight_per_unit || 0),
      emptyTareKg: Number(c.emptyTareKg || 0),
      unit: c.unit || 'PCS',
      criticalLevel: Number(c.critical_level || 0),
      averageLevel: Number(c.average_level || 0),
      feuillardPerPallet: Number(c.feuillardConsumptionPerPallet || 0),
      dailyReportSlot: getDailyReportSlotLabel(c.dailyReportSlot),
      suppliers: getConsumableSupplierNames(c).join(', '),
      description: c.description || '',
      status: c.isActive === false ? 'Archived' : 'Active',
    }));
    await exportConsumablesExcel(rows);
  };

  const resetFilters = () => {
    setSearchQuery('');
    setPackagingFilter('all');
    setSupplierFilter('all');
    setStatusFilter('active');
  };

  return (
    <div className="w-full p-6 md:p-8 max-w-[1600px] mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Consumables</h1>
          <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
            <Link href="/overview" className="hover:text-[#193A7B]">
              Profile
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-700">Supply Chain Consumables</span>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportExcel}
            disabled={filteredConsumables.length === 0}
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
              <Link href="/supply-chain/consumables/add">
                <Plus className="size-4 stroke-[2.5]" />
                Add Consumable
              </Link>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Active Consumables</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">{kpis.activeCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Packaging Materials</p>
          <p className="text-xl font-bold text-emerald-700 tabular-nums">{kpis.packagingCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Operational Consumables</p>
          <p className="text-xl font-bold text-[#193A7B] tabular-nums">{kpis.operationalCount}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Archived</p>
          <p className="text-xl font-bold text-slate-500 tabular-nums">{kpis.archivedCount}</p>
        </div>
      </div>

      {/* Working Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end">
          <div className="lg:col-span-2 space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Search</Label>
            <div className="relative">
              <Search className="size-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search name, description, supplier..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-10 pl-8 rounded-lg border-slate-200 text-xs font-medium"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Category</Label>
            <Select
              value={packagingFilter}
              onValueChange={(v) => setPackagingFilter(v as any)}
            >
              <SelectTrigger className="h-10 rounded-lg border-slate-200 text-xs font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                <SelectItem value="packaging">Packaging Only</SelectItem>
                <SelectItem value="non-packaging">Non-Packaging Only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-medium text-slate-600">Supplier</Label>
            <Select value={supplierFilter} onValueChange={setSupplierFilter}>
              <SelectTrigger className="h-10 rounded-lg border-slate-200 text-xs font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                <SelectItem value="all">All Suppliers</SelectItem>
                {supplierFilterOptions.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label className="text-xs font-medium text-slate-600">Status</Label>
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
                <SelectTrigger className="h-10 rounded-lg border-slate-200 text-xs font-medium">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                  <SelectItem value="all">All</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={resetFilters}
              className="h-10 w-10 p-0 rounded-lg border-slate-200 text-slate-600 hover:text-rose-600 cursor-pointer"
              title="Reset Filters"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <Table className="min-w-[1150px]">
            <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-[70px] text-xs font-semibold text-slate-700 py-3.5 pl-6">
                  Actions
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                  Consumable Name
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                  Category
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                  Net Capacity (KG)
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5">Unit</TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5 text-right">
                  Critical / Avg
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                  Suppliers
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                  Daily Report Slot
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5">
                  Status
                </TableHead>
                <TableHead className="text-xs font-semibold text-slate-700 py-3.5 pr-6">
                  Updated By
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100 text-xs">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={10} className="py-4 px-6">
                      <Skeleton className="h-7 w-full rounded-md" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredConsumables.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-52 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Package2 className="size-10 text-slate-300" />
                      <p className="text-sm font-medium">No consumables match the current filters.</p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredConsumables.map((c: any) => {
                  const supNames = getConsumableSupplierNames(c);
                  const active = c.isActive !== false;
                  const slotLabel = getDailyReportSlotLabel(c.dailyReportSlot);

                  return (
                    <TableRow key={c.id} className="hover:bg-slate-50/70 transition-colors">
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
                            className="w-48 p-1.5 rounded-xl shadow-lg border-slate-200 bg-white"
                          >
                            <DropdownMenuItem
                              onClick={() => router.push(`/supply-chain/consumables/${c.id}`)}
                              className="py-2 px-3 text-xs font-medium gap-2 cursor-pointer rounded-lg"
                            >
                              <Eye className="size-3.5 text-slate-500" /> View Details
                            </DropdownMenuItem>
                            {canUpdate && (
                              <>
                                <DropdownMenuItem
                                  onClick={() =>
                                    router.push(`/supply-chain/consumables/${c.id}/edit`)
                                  }
                                  className="py-2 px-3 text-xs font-medium gap-2 cursor-pointer rounded-lg"
                                >
                                  <Edit className="size-3.5 text-amber-600" /> Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => handleToggleArchive(c)}
                                  className="py-2 px-3 text-xs font-medium gap-2 cursor-pointer rounded-lg"
                                >
                                  {active ? (
                                    <>
                                      <Archive className="size-3.5 text-slate-500" /> Archive
                                    </>
                                  ) : (
                                    <>
                                      <RotateCcw className="size-3.5 text-emerald-600" /> Restore
                                    </>
                                  )}
                                </DropdownMenuItem>
                              </>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator className="my-1" />
                                <DropdownMenuItem
                                  onClick={() => setDeleteTarget({ id: c.id, name: c.name || c.id })}
                                  className="py-2 px-3 text-xs font-medium text-rose-600 focus:bg-rose-50 gap-2 cursor-pointer rounded-lg"
                                >
                                  <Trash2 className="size-3.5 text-rose-500" /> Delete
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                      <TableCell className="py-3 font-semibold">
                        <Link
                          href={`/supply-chain/consumables/${c.id}`}
                          className="text-[#193A7B] hover:text-[#0284C7] hover:underline"
                        >
                          {c.name}
                        </Link>
                      </TableCell>
                      <TableCell className="py-3">
                        {c.is_packaging ? (
                          <Badge
                            variant="outline"
                            className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px] font-semibold gap-1"
                          >
                            <BadgeCheck className="size-3" /> Packaging
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="bg-slate-50 text-slate-600 border-slate-200 text-[11px] font-medium"
                          >
                            Operational
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums font-semibold text-slate-800">
                        {c.is_packaging && Number(c.weight_per_unit || 0) > 0
                          ? `${Number(c.weight_per_unit).toFixed(2)} KG`
                          : '—'}
                      </TableCell>
                      <TableCell className="py-3 text-slate-600 font-medium">
                        {c.unit || 'PCS'}
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums">
                        <span className="text-rose-600 font-semibold">{c.critical_level || 0}</span>
                        <span className="text-slate-300 mx-1">/</span>
                        <span className="text-amber-600 font-semibold">{c.average_level || 0}</span>
                      </TableCell>
                      <TableCell className="py-3 max-w-[200px] truncate text-slate-600">
                        {supNames.length > 0 ? supNames.join(', ') : '—'}
                      </TableCell>
                      <TableCell className="py-3 text-slate-600">
                        {slotLabel || '—'}
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[11px] font-semibold',
                            active
                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          )}
                        >
                          {active ? 'Active' : 'Archived'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 pr-6 text-slate-500">
                        {c.updated_by_name || c.updated_by || c.created_by || '—'}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-2xl max-w-md bg-white border border-slate-200 p-6 shadow-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-slate-900">
              Delete Consumable?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-slate-500 mt-1">
              Are you sure you want to permanently delete{' '}
              <span className="font-bold text-slate-800">{deleteTarget?.name}</span>? Deletion will
              be blocked automatically if it is referenced in Production Output, Stock Situation, or
              Stock Inventories.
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
              {isDeleting ? 'Checking & Deleting...' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
