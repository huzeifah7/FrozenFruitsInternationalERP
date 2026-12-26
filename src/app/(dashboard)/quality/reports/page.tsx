'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  collection,
  deleteDoc,
  doc,
  query,
  serverTimestamp,
  updateDoc,
} from '@/firebase/firestore-override';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Download,
  Edit,
  Eye,
  FileText,
  Filter,
  Hash,
  MoreVertical,
  Package,
  Plus,
  Search,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { generateQualityReportPDF, getPalletImages } from '@/lib/export-quality-report-pdf';
import { usePermissions } from '@/hooks/use-permissions';
import { cn } from '@/lib/utils';

export default function QualityReportsPage() {
  const db = useFirestore();
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();
  const { canAdd, canUpdate, canDelete } = usePermissions('quality.reports');

  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filterCustomer, setFilterCustomer] = useState('all');
  const [filterOrder, setFilterOrder] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const reportsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'quality_reports'));
  }, [db, user]);

  const customersQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'customers');
  }, [db, user]);

  const ordersQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'orders'));
  }, [db, user]);

  const { data: reports, isLoading } = useCollection(reportsQuery);
  const { data: customers } = useCollection(customersQuery);
  const { data: orders } = useCollection(ordersQuery);

  const filteredReports = useMemo(() => {
    if (!reports) return [];
    const term = searchTerm.trim().toLowerCase();

    return reports.filter((r) => {
      const matchesCustomer =
        filterCustomer === 'all' || r.customerName === filterCustomer;
      const matchesOrder = filterOrder === 'all' || r.orderId === filterOrder;
      const status = (r.status || 'DRAFT').toUpperCase();
      const matchesStatus = filterStatus === 'all' || status === filterStatus;

      const matchesSearch =
        !term ||
        [
          r.poNumber,
          r.customerName,
          r.sender,
          r.transport,
          r.transportNumber,
          r.product,
          r.id,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(term));

      return matchesCustomer && matchesOrder && matchesStatus && matchesSearch;
    });
  }, [reports, filterCustomer, filterOrder, filterStatus, searchTerm]);

  const activeFilterCount =
    (filterCustomer !== 'all' ? 1 : 0) +
    (filterOrder !== 'all' ? 1 : 0) +
    (filterStatus !== 'all' ? 1 : 0);

  const stats = useMemo(() => {
    const list = reports || [];
    const uniqueCustomers = new Set(
      list.map((r) => r.customerName).filter(Boolean)
    ).size;
    const totalPallets = list.reduce((sum, r) => sum + (Number(r.totalPallets) || 0), 0);
    const now = new Date();
    const thisMonth = list.filter((r) => {
      const d = r.createdAt?.toDate?.();
      return (
        d &&
        d.getMonth() === now.getMonth() &&
        d.getFullYear() === now.getFullYear()
      );
    }).length;

    return {
      total: list.length,
      uniqueCustomers,
      totalPallets,
      thisMonth,
    };
  }, [reports]);

  const handleDelete = async (id: string) => {
    if (!db || !confirm('Delete this quality report?')) return;
    try {
      await deleteDoc(doc(db, 'quality_reports', id));
      toast({
        title: 'Report Deleted',
        description: 'Quality report removed successfully.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to delete report.',
      });
    }
  };

  const handleUpdateStatus = async (id: string, newStatus: string) => {
    if (!db) return;
    try {
      await updateDoc(doc(db, 'quality_reports', id), {
        status: newStatus,
        updatedAt: serverTimestamp(),
        updatedBy: user?.email || 'Unknown',
      });
      toast({
        title: 'Status Updated',
        description: `Report status changed to ${newStatus}.`,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to update status.',
      });
    }
  };

  const handleDownloadPDF = async (report: any) => {
    if (report.pallets) {
      for (let i = 0; i < report.pallets.length; i++) {
        const images = getPalletImages(report.pallets[i]);
        if (images.length !== 6) {
          toast({
            variant: 'destructive',
            title: 'Validation Error',
            description:
              'Each pallet must contain exactly 6 saved images before downloading the Quality Report.',
          });
          return;
        }
      }
    }

    setDownloadingId(report.id);
    try {
      await generateQualityReportPDF(report);
      toast({ title: 'Success', description: 'PDF generated successfully.' });
    } catch (error: any) {
      console.warn('PDF Generation Error:', error?.message || error);
      if (error.message === 'MISSING_IMAGES') {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description:
            'Each pallet must contain exactly 6 saved images before downloading the Quality Report.',
        });
      } else if (error.message === 'LOAD_ERROR') {
        toast({
          variant: 'destructive',
          title: 'Error',
          description:
            'Unable to load pallet images from Firebase Storage. Check saved image URLs.',
        });
      } else {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: 'Failed to generate PDF.',
        });
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const getStatusStyle = (status: string) => {
    switch (status?.toUpperCase()) {
      case 'FINALISED':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100';
      case 'APPROVED':
        return 'bg-sky-50 text-[#0284C7] border-sky-200 hover:bg-sky-100';
      case 'DRAFT':
      default:
        return 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100';
    }
  };

  const clearFilters = () => {
    setSearchTerm('');
    setFilterCustomer('all');
    setFilterOrder('all');
    setFilterStatus('all');
  };

  return (
    <div className="p-6 md:p-8 max-w-[1600px] mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <nav
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
            aria-label="Breadcrumb"
          >
            <span>Quality</span>
            <ChevronRight className="size-3" />
            <span className="text-[#0284C7]">Quality Reports</span>
          </nav>
          <h1 className="text-2xl md:text-3xl font-bold text-[#193A7B] tracking-tight">
            Quality Reports
          </h1>
          <p className="text-xs md:text-sm text-slate-500 mt-0.5">
            Track outbound quality inspections, pallet photo compliance, and approval status per shipment.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowFilters((v) => !v)}
            className={cn(
              'h-10 px-4 rounded-xl border-slate-200 bg-white text-slate-700 font-semibold text-xs gap-2 hover:bg-slate-50',
              (showFilters || activeFilterCount > 0) &&
                'border-[#193A7B]/30 bg-[#193A7B]/5 text-[#193A7B]'
            )}
          >
            <Filter className="size-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-bold text-white">
                {activeFilterCount}
              </span>
            )}
          </Button>

          {canAdd && (
            <Button
              type="button"
              onClick={() => router.push('/quality/reports/add')}
              className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2"
            >
              <Plus className="size-4" />
              <span>New Report</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          title="Total Reports"
          value={stats.total}
          subtitle="All inspections"
          icon={<FileText className="size-5 text-[#193A7B]" />}
          iconBg="bg-[#193A7B]/10"
        />
        <MetricCard
          title="Customers"
          value={stats.uniqueCustomers}
          subtitle="Active accounts"
          icon={<Users className="size-5 text-[#0284C7]" />}
          iconBg="bg-[#0284C7]/10"
        />
        <MetricCard
          title="Total Pallets"
          value={stats.totalPallets}
          subtitle="Inspected units"
          icon={<Package className="size-5 text-emerald-600" />}
          iconBg="bg-emerald-500/10"
        />
        <MetricCard
          title="This Month"
          value={stats.thisMonth}
          subtitle="Current cycle"
          icon={<Calendar className="size-5 text-amber-600" />}
          iconBg="bg-amber-500/10"
        />
      </div>

      {/* Unified Reports Card */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl overflow-hidden bg-white">
        {/* Toolbar */}
        <div className="p-4 md:p-5 border-b border-slate-100 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
              <Input
                placeholder="Search PO number, customer, product, or transport..."
                className="h-10 pl-10 pr-9 rounded-xl border-slate-200 bg-slate-50/70 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20 text-sm"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Showing</span>
              <Badge
                variant="secondary"
                className="bg-slate-100 text-[#193A7B] font-bold tabular-nums px-2.5 py-0.5 rounded-lg"
              >
                {filteredReports.length} of {reports?.length || 0}
              </Badge>
              <span>reports</span>
            </div>
          </div>

          {showFilters && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
              <div className="w-52">
                <Select value={filterCustomer} onValueChange={setFilterCustomer}>
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="All Customers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Customers</SelectItem>
                    {customers?.map((c) => (
                      <SelectItem key={c.id} value={c.companyName}>
                        {c.companyName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-56">
                <Select value={filterOrder} onValueChange={setFilterOrder}>
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="All Orders" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Orders</SelectItem>
                    {orders?.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.poNumber} — {o.customerName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-40">
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="All Statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Statuses</SelectItem>
                    <SelectItem value="DRAFT">Draft</SelectItem>
                    <SelectItem value="APPROVED">Approved</SelectItem>
                    <SelectItem value="FINALISED">Finalised</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {(activeFilterCount > 0 || searchTerm) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="h-9 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg"
                >
                  Clear Filters
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <Table className="min-w-[1200px]">
            <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent border-none">
                <TableHead className="px-6 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  PO Number
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Customer
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500 text-center">
                  Pallets
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Product
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Transport
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Sender
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Status
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Date
                </TableHead>
                <TableHead className="px-6 py-3.5 text-right font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i} className="border-b border-slate-100">
                    <TableCell colSpan={9} className="px-6 py-4">
                      <Skeleton className="h-9 w-full rounded-lg" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredReports.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-56 text-center">
                    <div className="flex flex-col items-center justify-center gap-3 py-6">
                      <div className="h-12 w-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                        <FileText className="size-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-semibold text-sm text-slate-700">
                          {reports?.length === 0
                            ? 'No quality reports created yet'
                            : 'No reports match your current filters'}
                        </p>
                        <p className="text-xs text-slate-400">
                          {reports?.length === 0
                            ? 'Create a new quality report to inspect pallets and export PDF certificates.'
                            : 'Try clearing filters or searching with another PO number.'}
                        </p>
                      </div>
                      {reports?.length === 0 && canAdd ? (
                        <Button
                          type="button"
                          onClick={() => router.push('/quality/reports/add')}
                          className="h-9 px-4 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-1.5"
                        >
                          <Plus className="size-3.5" /> New Report
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={clearFilters}
                          className="h-9 px-4 rounded-lg text-xs font-semibold"
                        >
                          Reset Filters
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredReports.map((report) => {
                  const status = (report.status || 'DRAFT').toUpperCase();
                  return (
                    <TableRow
                      key={report.id}
                      className="group border-b border-slate-100 last:border-0 hover:bg-slate-50/80 transition-colors"
                    >
                      <TableCell className="px-6 py-3.5">
                        <button
                          type="button"
                          onClick={() => router.push(`/quality/reports/${report.id}`)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#193A7B]/8 text-[#193A7B] hover:bg-[#193A7B] hover:text-white font-bold text-xs tabular-nums transition-colors"
                        >
                          {report.poNumber || '—'}
                        </button>
                      </TableCell>

                      <TableCell className="px-4 py-3.5 font-semibold text-sm text-slate-800">
                        {report.customerName || '—'}
                      </TableCell>

                      <TableCell className="px-4 py-3.5 text-center">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-[#0284C7]/10 text-[#0284C7] font-bold text-xs tabular-nums">
                          <Package className="size-3" />
                          {report.totalPallets || 0}
                        </span>
                      </TableCell>

                      <TableCell className="px-4 py-3.5 text-xs font-semibold text-slate-700">
                        {report.product || '—'}
                      </TableCell>

                      <TableCell className="px-4 py-3.5">
                        <div className="flex flex-col gap-0.5 text-xs">
                          <span className="font-medium text-slate-700 flex items-center gap-1.5">
                            <Truck className="size-3.5 text-slate-400" />
                            {report.transport || '—'}
                          </span>
                          {report.transportNumber && (
                            <span className="text-[11px] text-slate-400 flex items-center gap-1 tabular-nums">
                              <Hash className="size-3" />
                              {report.transportNumber}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="px-4 py-3.5 text-xs text-slate-600">
                        {report.sender || '—'}
                      </TableCell>

                      <TableCell className="px-4 py-3.5">
                        {canUpdate ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                className={cn(
                                  'px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border inline-flex items-center gap-1.5 transition-colors',
                                  getStatusStyle(status)
                                )}
                              >
                                {status} <ChevronDown className="size-3" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="center"
                              className="w-36 p-1 rounded-xl shadow-lg border-slate-200"
                            >
                              {['DRAFT', 'APPROVED', 'FINALISED'].map((st) => (
                                <DropdownMenuItem
                                  key={st}
                                  onClick={() => handleUpdateStatus(report.id, st)}
                                  className="text-xs font-semibold rounded-lg py-1.5 cursor-pointer"
                                >
                                  {st}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : (
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[10px] font-bold uppercase tracking-wider',
                              getStatusStyle(status)
                            )}
                          >
                            {status}
                          </Badge>
                        )}
                      </TableCell>

                      <TableCell className="px-4 py-3.5 text-xs text-slate-500 tabular-nums">
                        {report.date ||
                          (report.createdAt?.toDate
                            ? report.createdAt.toDate().toLocaleDateString()
                            : '—')}
                      </TableCell>

                      <TableCell className="px-6 py-3.5 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 rounded-lg text-slate-400 hover:text-[#193A7B] hover:bg-slate-100"
                              aria-label={`Actions for report ${report.poNumber || report.id}`}
                            >
                              <MoreVertical className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-44 rounded-xl border-slate-200 shadow-lg p-1"
                          >
                            <DropdownMenuItem
                              onClick={() => router.push(`/quality/reports/${report.id}`)}
                              className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                            >
                              <Eye className="size-3.5 text-emerald-600" /> View Report
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleDownloadPDF(report)}
                              disabled={downloadingId === report.id}
                              className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                            >
                              <Download className="size-3.5 text-[#193A7B]" />
                              {downloadingId === report.id ? 'Generating...' : 'Download PDF'}
                            </DropdownMenuItem>
                            {canUpdate && (
                              <DropdownMenuItem
                                onClick={() => router.push(`/quality/reports/${report.id}/edit`)}
                                className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                              >
                                <Edit className="size-3.5 text-[#0284C7]" /> Edit Report
                              </DropdownMenuItem>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator className="my-1" />
                                <DropdownMenuItem
                                  onClick={() => handleDelete(report.id)}
                                  className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 text-rose-600 focus:text-rose-600 focus:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="size-3.5" /> Delete Report
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}

function MetricCard({
  title,
  value,
  subtitle,
  icon,
  iconBg,
}: {
  title: string;
  value: string | number;
  subtitle: string;
  icon: React.ReactNode;
  iconBg: string;
}) {
  return (
    <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white">
      <div className="p-5 flex items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {title}
          </p>
          <p className="text-2xl font-bold text-[#193A7B] tracking-tight tabular-nums truncate">
            {value}
          </p>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className={cn('h-11 w-11 shrink-0 rounded-xl flex items-center justify-center', iconBg)}>
          {icon}
        </div>
      </div>
    </Card>
  );
}
