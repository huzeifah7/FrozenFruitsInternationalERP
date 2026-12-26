'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
} from '@/firebase/firestore-override';
import { useFirestore } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card } from '@/components/ui/card';
import { UserDisplayName } from '@/components/dashboard/user-display-name';
import { Skeleton } from '@/components/ui/skeleton';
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
  ChevronRight,
  Edit,
  Eye,
  Filter,
  Fingerprint,
  Map,
  MoreVertical,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sprout,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface SmallFarm {
  id: string;
  name: string;
  farmerName: string;
  region: string;
  phone?: string;
  ggnNumber: string;
  farmCodification?: string;
  createdBy: string;
  createdByDisplayName?: string;
  createdAt: any;
}

export default function SmallFarmsPage() {
  const router = useRouter();
  const db = useFirestore();
  const { toast } = useToast();
  const { canList, canAdd, canUpdate, canDelete } = usePermissions('quality.small-farms');

  const [farms, setFarms] = useState<SmallFarm[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [regionFilter, setRegionFilter] = useState<string>('all');

  useEffect(() => {
    if (!db) return;

    const q = query(collection(db, 'small_farms'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const farmData = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as SmallFarm[];
        setFarms(farmData);
        setLoading(false);
      },
      (error) => {
        console.warn('Error fetching small farms:', error?.message || error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [db]);

  const handleDelete = async (id: string, name: string) => {
    if (!db || !window.confirm(`Are you sure you want to delete "${name}"?`)) return;
    try {
      await deleteDoc(doc(db, 'small_farms', id));
      toast({
        title: 'Producer Deleted',
        description: `"${name}" was removed successfully.`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Failed to delete small farm.',
      });
    }
  };

  const uniqueRegions = useMemo(() => {
    const regions = new Set<string>();
    farms.forEach((f) => {
      if (f.region?.trim()) regions.add(f.region.trim());
    });
    return Array.from(regions).sort();
  }, [farms]);

  const filteredFarms = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return farms.filter((farm) => {
      const matchesSearch =
        !term ||
        [farm.name, farm.farmerName, farm.region, farm.ggnNumber, farm.farmCodification]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term));

      const matchesRegion =
        regionFilter === 'all' || (farm.region || '').trim() === regionFilter;

      return matchesSearch && matchesRegion;
    });
  }, [farms, searchTerm, regionFilter]);

  const ggnCount = useMemo(
    () => farms.filter((f) => f.ggnNumber && f.ggnNumber !== '-').length,
    [farms]
  );

  if (!canList && !loading) {
    return (
      <div className="p-8 text-center text-slate-500 font-semibold">
        You do not have permission to view this module.
      </div>
    );
  }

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
            <span className="text-[#0284C7]">Small Farms</span>
          </nav>
          <h1 className="text-2xl md:text-3xl font-bold text-[#193A7B] tracking-tight">
            Small Farms Network
          </h1>
          <p className="text-xs md:text-sm text-slate-500 mt-0.5">
            Monitor individual producer compliance, regional coverage, and GGN records.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowFilters((v) => !v)}
            className={cn(
              'h-10 px-4 rounded-xl border-slate-200 bg-white text-slate-700 font-semibold text-xs gap-2 hover:bg-slate-50',
              (showFilters || regionFilter !== 'all') &&
                'border-[#193A7B]/30 bg-[#193A7B]/5 text-[#193A7B]'
            )}
          >
            <Filter className="size-3.5" />
            <span>Filters</span>
            {regionFilter !== 'all' && (
              <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0284C7] px-1 text-[10px] font-bold text-white">
                1
              </span>
            )}
          </Button>

          {canAdd && (
            <Button
              type="button"
              onClick={() => router.push('/quality/small-farms/add')}
              className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2"
            >
              <Plus className="size-4" />
              <span>Register Producer</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          title="Total Producers"
          value={farms.length}
          subtitle="Registered small farms"
          icon={<Sprout className="size-5 text-[#193A7B]" />}
          iconBg="bg-[#193A7B]/10"
        />
        <MetricCard
          title="Regions Covered"
          value={uniqueRegions.length}
          subtitle="Operating areas"
          icon={<Map className="size-5 text-emerald-600" />}
          iconBg="bg-emerald-500/10"
        />
        <MetricCard
          title="GGN Certified"
          value={ggnCount}
          subtitle="With valid GGN"
          icon={<ShieldCheck className="size-5 text-[#0284C7]" />}
          iconBg="bg-[#0284C7]/10"
        />
        <MetricCard
          title="Codified Farms"
          value={farms.filter((f) => Boolean(f.farmCodification)).length}
          subtitle="Traceability codes"
          icon={<Fingerprint className="size-5 text-amber-600" />}
          iconBg="bg-amber-500/10"
        />
      </div>

      {/* Main Table Card */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl overflow-hidden bg-white">
        <div className="p-4 md:p-5 border-b border-slate-100 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
              <Input
                placeholder="Search by farm, farmer, region, or GGN..."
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
                {filteredFarms.length} of {farms.length}
              </Badge>
              <span>producers</span>
            </div>
          </div>

          {showFilters && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
              <div className="w-52">
                <Select value={regionFilter} onValueChange={setRegionFilter}>
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="Filter by Region" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Regions</SelectItem>
                    {uniqueRegions.map((reg) => (
                      <SelectItem key={reg} value={reg}>
                        {reg}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {(regionFilter !== 'all' || searchTerm) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchTerm('');
                    setRegionFilter('all');
                  }}
                  className="h-9 px-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg"
                >
                  Clear Filters
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent border-none">
                <TableHead className="px-6 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Farm Name
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Producer / Phone
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Region
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  GGN / Code
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Registered By
                </TableHead>
                <TableHead className="px-6 py-3.5 text-right font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i} className="border-b border-slate-100">
                    <TableCell className="px-6 py-4">
                      <Skeleton className="h-9 w-44 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-8 w-36 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-6 w-24 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-7 w-28 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-6 w-24 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-6 py-4">
                      <Skeleton className="h-8 w-8 rounded-lg ml-auto" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredFarms.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="h-56 text-center">
                    <div className="flex flex-col items-center justify-center gap-3 py-6">
                      <div className="h-12 w-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                        <Sprout className="size-6" />
                      </div>
                      <p className="font-semibold text-sm text-slate-700">
                        {farms.length === 0
                          ? 'No small farms registered yet'
                          : 'No producers match your current filters'}
                      </p>
                      {farms.length === 0 && canAdd && (
                        <Button
                          type="button"
                          onClick={() => router.push('/quality/small-farms/add')}
                          className="h-9 px-4 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-1.5"
                        >
                          <Plus className="size-3.5" /> Register Producer
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredFarms.map((farm) => (
                  <TableRow
                    key={farm.id}
                    className="group border-b border-slate-100 last:border-0 hover:bg-slate-50/80 transition-colors"
                  >
                    <TableCell className="px-6 py-4">
                      <button
                        type="button"
                        onClick={() => router.push(`/quality/small-farms/${farm.id}`)}
                        className="font-bold text-sm text-slate-900 hover:text-[#0284C7] transition-colors text-left"
                      >
                        {farm.name}
                      </button>
                    </TableCell>

                    <TableCell className="px-4 py-4">
                      <div className="flex flex-col gap-0.5 text-xs">
                        <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                          <User className="size-3.5 text-slate-400" />
                          {farm.farmerName}
                        </span>
                        {farm.phone && (
                          <span className="text-[11px] text-slate-400 flex items-center gap-1.5 tabular-nums">
                            <Phone className="size-3" /> {farm.phone}
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="px-4 py-4">
                      <Badge
                        variant="outline"
                        className="bg-slate-50 text-slate-700 border-slate-200 text-xs font-medium"
                      >
                        {farm.region}
                      </Badge>
                    </TableCell>

                    <TableCell className="px-4 py-4">
                      <div className="flex flex-col gap-0.5 text-xs">
                        <span className="font-semibold text-[#193A7B] tabular-nums">
                          {farm.ggnNumber || '—'}
                        </span>
                        {farm.farmCodification && (
                          <span className="text-[11px] text-slate-400 uppercase">
                            {farm.farmCodification}
                          </span>
                        )}
                      </div>
                    </TableCell>

                    <TableCell className="px-4 py-4 text-xs text-slate-600">
                      <UserDisplayName
                        uid={farm.createdBy}
                        fallbackName={farm.createdByDisplayName}
                      />
                    </TableCell>

                    <TableCell className="px-6 py-4 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 rounded-lg text-slate-400 hover:text-[#193A7B] hover:bg-slate-100"
                            aria-label={`Actions for ${farm.name}`}
                          >
                            <MoreVertical className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="w-40 rounded-xl border-slate-200 shadow-lg p-1"
                        >
                          <DropdownMenuItem
                            onClick={() => router.push(`/quality/small-farms/${farm.id}`)}
                            className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                          >
                            <Eye className="size-3.5 text-emerald-600" /> View Details
                          </DropdownMenuItem>
                          {canUpdate && (
                            <DropdownMenuItem
                              onClick={() => router.push(`/quality/small-farms/${farm.id}/edit`)}
                              className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                            >
                              <Edit className="size-3.5 text-[#0284C7]" /> Edit Producer
                            </DropdownMenuItem>
                          )}
                          {canDelete && (
                            <>
                              <DropdownMenuSeparator className="my-1" />
                              <DropdownMenuItem
                                onClick={() => handleDelete(farm.id, farm.name)}
                                className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 text-rose-600 focus:text-rose-600 focus:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="size-3.5" /> Delete
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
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
