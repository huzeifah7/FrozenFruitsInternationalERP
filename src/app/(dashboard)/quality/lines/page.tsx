'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  doc,
  deleteDoc,
} from '@/firebase/firestore-override';
import { useFirestore } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Plus,
  Search,
  MapPin,
  Hash,
  Activity,
  FileText,
  Filter,
  MoreVertical,
  Eye,
  Edit,
  Trash2,
  X,
  ShieldCheck,
  Clock,
  ChevronRight,
} from 'lucide-react';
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
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface ProcessingLine {
  id: string;
  title: string;
  stationNumber: number;
  locationTag?: string;
  onssaNumber?: string;
  exportatorNumber?: string;
  gpsLocation: string;
  description?: string;
  certificates?: Array<{ fileName?: string }>;
  createdBy: string;
  createdByDisplayName?: string;
  createdAt: any;
}

export default function ProcessingLinesPage() {
  const router = useRouter();
  const db = useFirestore();
  const { toast } = useToast();

  const [lines, setLines] = useState<ProcessingLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [certFilter, setCertFilter] = useState<'all' | 'with' | 'without'>('all');

  useEffect(() => {
    if (!db) return;

    const q = query(collection(db, 'processing_lines'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const lineData = snapshot.docs.map((d) => ({
          id: d.id,
          ...d.data(),
        })) as ProcessingLine[];
        setLines(lineData);
        setLoading(false);
      },
      (error) => {
        console.warn('Error fetching processing lines:', error?.message || error);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [db]);

  const handleDelete = async (id: string, title: string) => {
    if (!db || !window.confirm(`Are you sure you want to delete "${title}"?`)) return;

    try {
      await deleteDoc(doc(db, 'processing_lines', id));
      toast({
        title: 'Success',
        description: 'Processing line deleted successfully.',
      });
    } catch (error) {
      console.warn('Error deleting line:', error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: 'Failed to delete processing line.',
      });
    }
  };

  const uniqueTags = useMemo(() => {
    const tags = new Set<string>();
    lines.forEach((l) => {
      if (l.locationTag?.trim()) tags.add(l.locationTag.trim().toUpperCase());
    });
    return Array.from(tags).sort();
  }, [lines]);

  const filteredLines = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return lines.filter((line) => {
      const matchesSearch =
        !term ||
        [
          line.title,
          line.gpsLocation,
          line.locationTag,
          line.onssaNumber,
          line.exportatorNumber,
          String(line.stationNumber ?? ''),
          line.description,
        ]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(term));

      const matchesTag =
        tagFilter === 'all' ||
        (line.locationTag || '').trim().toUpperCase() === tagFilter;

      const certCount = line.certificates?.length || 0;
      const matchesCert =
        certFilter === 'all' ||
        (certFilter === 'with' && certCount > 0) ||
        (certFilter === 'without' && certCount === 0);

      return matchesSearch && matchesTag && matchesCert;
    });
  }, [lines, searchTerm, tagFilter, certFilter]);

  const activeFilterCount = (tagFilter !== 'all' ? 1 : 0) + (certFilter !== 'all' ? 1 : 0);

  const stats = useMemo(() => {
    const uniqueLocations = new Set(
      lines.map((l) => l.gpsLocation?.trim()).filter(Boolean)
    ).size;

    const avgStations = lines.length
      ? (
          lines.reduce((acc, curr) => acc + (Number(curr.stationNumber) || 0), 0) /
          lines.length
        ).toFixed(1)
      : '0.0';

    const recentAdditions = lines.filter((l) => {
      const date = l.createdAt?.toDate?.();
      if (!date) return false;
      return Date.now() - date.getTime() < 7 * 24 * 60 * 60 * 1000;
    }).length;

    return {
      total: lines.length,
      uniqueLocations,
      avgStations,
      recentAdditions,
    };
  }, [lines]);

  const clearAllFilters = () => {
    setSearchTerm('');
    setTagFilter('all');
    setCertFilter('all');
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
            <span className="text-[#0284C7]">Processing Lines</span>
          </nav>
          <h1 className="text-2xl md:text-3xl font-bold text-[#193A7B] tracking-tight">
            Processing Lines
          </h1>
          <p className="text-xs md:text-sm text-slate-500 mt-0.5">
            Monitor and manage technical configurations, ONSSA IDs, and certificates for production lines.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowFilters((v) => !v)}
            className={cn(
              'h-10 px-4 rounded-xl border-slate-200 bg-white text-slate-700 font-semibold text-xs gap-2 transition-colors hover:bg-slate-50',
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

          <Button
            type="button"
            onClick={() => router.push('/quality/lines/add')}
            className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm transition-colors flex items-center gap-2"
          >
            <Plus className="size-4" />
            <span>Add New Line</span>
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          title="Total Lines"
          value={stats.total}
          subtitle="Registered tracks"
          icon={<Activity className="size-5 text-[#193A7B]" />}
          iconBg="bg-[#193A7B]/10"
        />
        <MetricCard
          title="Active Locations"
          value={stats.uniqueLocations}
          subtitle="Distinct GPS sites"
          icon={<MapPin className="size-5 text-emerald-600" />}
          iconBg="bg-emerald-500/10"
        />
        <MetricCard
          title="Avg Stations"
          value={stats.avgStations}
          subtitle="Per line capacity"
          icon={<Hash className="size-5 text-[#0284C7]" />}
          iconBg="bg-[#0284C7]/10"
        />
        <MetricCard
          title="Recent Additions"
          value={stats.recentAdditions}
          subtitle="Last 7 days"
          icon={<Clock className="size-5 text-amber-600" />}
          iconBg="bg-amber-500/10"
        />
      </div>

      {/* Main Table Card */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl overflow-hidden bg-white">
        {/* Search & Toolbar */}
        <div className="p-4 md:p-5 border-b border-slate-100 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
              <Input
                placeholder="Search by title, station, tag, ONSSA, or location..."
                className="h-10 pl-10 pr-9 rounded-xl border-slate-200 bg-slate-50/70 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20 text-sm text-slate-800 placeholder:text-slate-400"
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
                {filteredLines.length} of {lines.length}
              </Badge>
              <span>lines</span>
            </div>
          </div>

          {/* Collapsible Filter Bar */}
          {showFilters && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-3">
              <div className="w-44">
                <Select value={tagFilter} onValueChange={setTagFilter}>
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="Location Tag" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Location Tags</SelectItem>
                    {uniqueTags.map((tag) => (
                      <SelectItem key={tag} value={tag}>
                        {tag}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="w-48">
                <Select
                  value={certFilter}
                  onValueChange={(v) => setCertFilter(v as 'all' | 'with' | 'without')}
                >
                  <SelectTrigger className="h-9 rounded-lg border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="Certificates" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Certificates</SelectItem>
                    <SelectItem value="with">With Certificates</SelectItem>
                    <SelectItem value="without">Without Certificates</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {(activeFilterCount > 0 || searchTerm) && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearAllFilters}
                  className="h-9 px-3 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg"
                >
                  Clear Filters
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent border-none">
                <TableHead className="px-6 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Line Information
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Station No.
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  ONSSA / Exportateur
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  GPS Location
                </TableHead>
                <TableHead className="px-4 py-3.5 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Certificates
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
                      <Skeleton className="h-10 w-52 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-7 w-20 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-7 w-28 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-6 w-32 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-6 w-20 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-4 py-4">
                      <Skeleton className="h-6 w-24 rounded-lg" />
                    </TableCell>
                    <TableCell className="px-6 py-4">
                      <Skeleton className="h-8 w-8 rounded-lg ml-auto" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredLines.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-64 text-center">
                    <div className="flex flex-col items-center justify-center gap-3 py-8">
                      <div className="h-12 w-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
                        <FileText className="size-6" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-semibold text-sm text-slate-700">
                          {lines.length === 0
                            ? 'No processing lines created yet'
                            : 'No lines match your current filters'}
                        </p>
                        <p className="text-xs text-slate-400">
                          {lines.length === 0
                            ? 'Add your first processing line to start tracking stations and certificates.'
                            : 'Try adjusting your search query or clearing active filters.'}
                        </p>
                      </div>
                      {lines.length === 0 ? (
                        <Button
                          type="button"
                          onClick={() => router.push('/quality/lines/add')}
                          className="mt-1 h-9 px-4 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-1.5"
                        >
                          <Plus className="size-3.5" /> Add Processing Line
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={clearAllFilters}
                          className="mt-1 h-9 px-4 rounded-lg text-xs font-semibold"
                        >
                          Reset Filters
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredLines.map((line) => {
                  const certCount = line.certificates?.length || 0;
                  return (
                    <TableRow
                      key={line.id}
                      className="group border-b border-slate-100 last:border-0 hover:bg-slate-50/80 transition-colors"
                    >
                      <TableCell className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 shrink-0 rounded-xl bg-[#193A7B]/8 text-[#193A7B] flex items-center justify-center group-hover:bg-[#193A7B] group-hover:text-white transition-colors">
                            <Activity className="size-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => router.push(`/quality/lines/${line.id}`)}
                                className="font-bold text-sm text-slate-900 hover:text-[#0284C7] transition-colors text-left truncate"
                              >
                                {line.title}
                              </button>
                              {line.locationTag && (
                                <Badge
                                  variant="outline"
                                  className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold uppercase px-1.5 py-0 h-5"
                                >
                                  {line.locationTag}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-slate-400 truncate max-w-[260px]">
                              {line.description?.trim() || 'Technical unit'}
                            </p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell className="px-4 py-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-[#193A7B] font-bold text-xs tabular-nums">
                          <Hash className="size-3 text-slate-400" />
                          {line.stationNumber}
                        </span>
                      </TableCell>

                      <TableCell className="px-4 py-4">
                        <div className="flex flex-col gap-0.5 text-xs">
                          <span className="font-semibold text-slate-700 tabular-nums">
                            {line.onssaNumber || '—'}
                          </span>
                          {line.exportatorNumber && (
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              Exp: {line.exportatorNumber}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      <TableCell className="px-4 py-4">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                          <MapPin className="size-3.5 text-[#0284C7] shrink-0" />
                          <span className="truncate max-w-[180px]">
                            {line.gpsLocation || '—'}
                          </span>
                        </div>
                      </TableCell>

                      <TableCell className="px-4 py-4">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[11px] font-semibold px-2 py-0.5 rounded-lg gap-1',
                            certCount > 0
                              ? 'bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/20'
                              : 'bg-slate-50 text-slate-400 border-slate-200'
                          )}
                        >
                          <ShieldCheck className="size-3" />
                          {certCount > 0 ? `${certCount} doc${certCount > 1 ? 's' : ''}` : 'None'}
                        </Badge>
                      </TableCell>

                      <TableCell className="px-4 py-4 text-xs text-slate-600">
                        <UserDisplayName
                          uid={line.createdBy}
                          fallbackName={line.createdByDisplayName}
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
                              aria-label={`Actions for ${line.title}`}
                            >
                              <MoreVertical className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            align="end"
                            className="w-40 rounded-xl border-slate-200 shadow-lg p-1"
                          >
                            <DropdownMenuItem
                              onClick={() => router.push(`/quality/lines/${line.id}`)}
                              className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                            >
                              <Eye className="size-3.5 text-emerald-600" /> View Details
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => router.push(`/quality/lines/${line.id}/edit`)}
                              className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 cursor-pointer"
                            >
                              <Edit className="size-3.5 text-[#0284C7]" /> Edit Line
                            </DropdownMenuItem>
                            <DropdownMenuSeparator className="my-1" />
                            <DropdownMenuItem
                              onClick={() => handleDelete(line.id, line.title)}
                              className="rounded-lg text-xs font-semibold py-2 flex items-center gap-2 text-rose-600 focus:text-rose-600 focus:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="size-3.5" /> Delete
                            </DropdownMenuItem>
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
    <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white hover:border-slate-300/80 transition-colors">
      <CardContentFallback title={title} value={value} subtitle={subtitle} icon={icon} iconBg={iconBg} />
    </Card>
  );
}

function CardContentFallback({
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
  );
}
