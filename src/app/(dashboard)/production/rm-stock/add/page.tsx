'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { collection, getDocs } from '@/firebase/firestore-override';
import { useFirestore, useUser } from '@/firebase';
import { useSeason } from '@/contexts/SeasonContext';
import { useAuthContext } from '@/components/auth-provider';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import { computeOperationalShift } from '@/lib/raw-material-logic';
import {
  buildRemainingPalletsForManualAdd,
  batchAddPalletsToRmStock,
  type RemainingPalletCandidate,
} from '@/lib/rm-stock-logic';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  ChevronLeft,
  Save,
  Loader2,
  Search,
  Package,
  CheckSquare,
  Square,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export default function AddRmStockPage() {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { profile } = useAuthContext();
  const { currentSeason } = useSeason();
  const { toast } = useToast();
  const { canAdd } = usePermissions('production.rm-stock');

  // Form header fields (auto-calculated shift & shiftDate using 07:30-19:30 / 19:31-07:29)
  const initialNow = useMemo(() => format(new Date(), "yyyy-MM-dd'T'HH:mm"), []);
  const initialShift = useMemo(() => computeOperationalShift(initialNow), [initialNow]);

  const [dateTime, setDateTime] = useState(initialNow);
  const [shift, setShift] = useState<'1' | '2'>(String(initialShift.shiftNumber) as '1' | '2');
  const [shiftDate, setShiftDate] = useState(initialShift.shiftDate);
  const [locationId, setLocationId] = useState('');
  const [productFilter, setProductFilter] = useState('all');
  const [palletSearch, setPalletSearch] = useState('');

  // Reference & candidate data
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [locations, setLocations] = useState<any[]>([]);
  const [rawCandidates, setRawCandidates] = useState<RemainingPalletCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const loadCandidates = useCallback(async () => {
    if (!db) return;
    setLoading(true);
    try {
      const [palletsSnap, rmSnap, stockSnap, feedsSnap, locSnap] = await Promise.all([
        getDocs(collection(db, 'palletizations')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'raw_materials')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'raw_materials_stocks')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'production_feeds')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'processing_lines')).catch(() => ({ docs: [] as any[] })),
      ]);

      const locList = locSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a: any, b: any) =>
          String(a.title || a.name || '').localeCompare(String(b.title || b.name || ''))
        );
      setLocations(locList);

      // Default station to user's assigned station if available
      if (profile && !locationId) {
        const userLoc = profile.locationId || profile.location;
        if (userLoc) {
          const matched = locList.find(
            (l: any) =>
              l.id === userLoc ||
              String(l.title || '').toLowerCase() === String(userLoc).toLowerCase()
          );
          if (matched) setLocationId(matched.id);
        }
      }

      const candidates = buildRemainingPalletsForManualAdd({
        palletizationDocs: palletsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        rawMaterialDocs: rmSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        manualStockDocs: stockSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        feedDocs: feedsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        locations: locList,
      });

      setRawCandidates(candidates);
    } catch (err) {
      console.error('Error loading remaining pallets:', err);
      toast({
        variant: 'destructive',
        title: 'Load Failed',
        description: 'Could not load remaining Raw Material pallets.',
      });
    } finally {
      setLoading(false);
    }
  }, [db, profile, locationId, toast]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates, currentSeason?.id]);

  const handleDateTimeChange = (val: string) => {
    setDateTime(val);
    if (val) {
      const op = computeOperationalShift(val);
      setShift(String(op.shiftNumber) as '1' | '2');
      setShiftDate(op.shiftDate);
    }
  };

  // Distinct product options from available candidates
  const productOptions = useMemo(() => {
    const set = new Set<string>();
    rawCandidates.forEach((c) => {
      if (c.productName && c.productName !== '—') set.add(c.productName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rawCandidates]);

  // Filtered remaining pallets matching selected location, product & search
  const visibleCandidates = useMemo(() => {
    const q = palletSearch.trim().toLowerCase();
    return rawCandidates.filter((c) => {
      if (locationId && c.locationId && c.locationId !== locationId) return false;
      if (productFilter !== 'all' && c.productName !== productFilter) return false;
      if (q) {
        const hay = `${c.barcode} ${c.lotNumber} ${c.productName} ${c.supplierName} ${c.productType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawCandidates, locationId, productFilter, palletSearch]);

  const toggleSelect = (pid: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      visibleCandidates.forEach((c) => next.add(c.palletizationId));
      return next;
    });
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
  };

  const selectedPallets = useMemo(
    () => rawCandidates.filter((c) => selectedIds.has(c.palletizationId)),
    [rawCandidates, selectedIds]
  );

  const selectedTotalKg = useMemo(
    () => selectedPallets.reduce((acc, p) => acc + p.netWeight, 0),
    [selectedPallets]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !user || !canAdd) return;

    if (!locationId) {
      toast({
        variant: 'destructive',
        title: 'Location Required',
        description: 'Please select a processing station / location.',
      });
      return;
    }
    if (!shiftDate || !shift) {
      toast({
        variant: 'destructive',
        title: 'Shift Required',
        description: 'Please verify Shift Date and Shift.',
      });
      return;
    }
    if (selectedPallets.length === 0) {
      toast({
        variant: 'destructive',
        title: 'No Pallets Selected',
        description: 'Please select at least one unconsumed Raw Material pallet.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const selectedLoc = locations.find((l) => l.id === locationId);
      const activeSeasonId =
        currentSeason?.id ||
        (typeof window !== 'undefined' ? localStorage.getItem('season_id') : null) ||
        null;

      const { addedCount, skippedBarcodes } = await batchAddPalletsToRmStock({
        db,
        pallets: selectedPallets,
        locationId,
        locationName: selectedLoc?.title || selectedLoc?.name || '',
        dateTime,
        shift: shift === '2' ? 2 : 1,
        shiftDate,
        userEmail: user.email || user.uid,
        userDisplayName: user.displayName || user.email?.split('@')[0],
        seasonId: activeSeasonId,
      });

      if (addedCount > 0) {
        toast({
          title: 'RM Stock Updated',
          description:
            skippedBarcodes.length > 0
              ? `Added ${addedCount} pallet(s). Skipped ${skippedBarcodes.length} already stocked/consumed.`
              : `Added ${addedCount} pallet(s) (${selectedTotalKg.toFixed(2)} KG) to RM Stock.`,
        });
        router.push('/production/rm-stock');
      } else {
        toast({
          variant: 'destructive',
          title: 'No Pallets Added',
          description:
            'All selected pallets were already consumed in Production Feed or already in RM Stock.',
        });
        await loadCandidates();
      }
    } catch (err: any) {
      console.error('Error saving RM Stock batch:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save RM Stock records.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (!canAdd) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center space-y-3">
        <h1 className="text-xl font-bold text-[#0F172A]">Access Restricted</h1>
        <p className="text-sm text-[#64748B]">
          You do not have permission to add Raw Material Stock records.
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex items-center gap-3.5">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => router.push('/production/rm-stock')}
          className="h-10 w-10 rounded-xl border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#193A7B] hover:bg-[#F8FAFC] shrink-0 cursor-pointer"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <div>
          <nav className="flex items-center gap-1.5 text-xs text-[#64748B] mb-0.5">
            <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
              Profile
            </Link>
            <span className="opacity-40">/</span>
            <Link
              href="/production/rm-stock"
              className="hover:text-[#193A7B] transition-colors font-medium"
            >
              RM Stock
            </Link>
            <span className="opacity-40">/</span>
            <span className="font-semibold text-[#193A7B]">Add RM Stock</span>
          </nav>
          <h1 className="text-2xl font-bold text-[#0F172A] tracking-tight">
            Add Raw Material Stock
          </h1>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 pb-10">
        {/* Card 1: RM Stock Information */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#193A7B]">
              RM Stock Information
            </h2>
            <div className="flex items-center gap-2 text-xs text-[#64748B] bg-white border border-[#E2E8F0] rounded-lg px-3 py-1 tabular-nums">
              <span>
                Shift <strong className="text-[#193A7B]">{shift}</strong>
              </span>
              <span className="text-[#E2E8F0]">|</span>
              <span className="font-medium text-[#0F172A]">{shiftDate}</span>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Date Time <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="datetime-local"
                  value={dateTime}
                  onChange={(e) => handleDateTimeChange(e.target.value)}
                  className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Location / Station <span className="text-destructive">*</span>
                </Label>
                <Select value={locationId} onValueChange={setLocationId}>
                  <SelectTrigger className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]">
                    <SelectValue placeholder="Select Station" />
                  </SelectTrigger>
                  <SelectContent>
                    {locations.map((loc) => (
                      <SelectItem key={loc.id} value={loc.id}>
                        {loc.title || loc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-[#64748B]">
                    Shift <span className="text-destructive">*</span>
                  </Label>
                  <Select value={shift} onValueChange={(v) => setShift(v as '1' | '2')}>
                    <SelectTrigger className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">Shift 1 (07:30–19:30)</SelectItem>
                      <SelectItem value="2">Shift 2 (19:31–07:29)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-[#64748B]">
                    Shift Date <span className="text-destructive">*</span>
                  </Label>
                  <Input
                    type="date"
                    value={shiftDate}
                    onChange={(e) => setShiftDate(e.target.value)}
                    className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Filter by Product
                </Label>
                <Select value={productFilter} onValueChange={setProductFilter}>
                  <SelectTrigger className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]">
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
            </div>
          </div>
        </section>

        {/* Card 2: Remaining Unconsumed Pallets Picker */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Package className="size-4 text-[#0284C7]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#193A7B]">
                Remaining Unconsumed RM Pallets ({visibleCandidates.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-64">
                <Search className="size-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={palletSearch}
                  onChange={(e) => setPalletSearch(e.target.value)}
                  placeholder="Search barcode or lot..."
                  className="h-9 pl-9 rounded-lg border-[#E2E8F0] bg-white text-xs text-[#0F172A]"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={selectAllVisible}
                disabled={visibleCandidates.length === 0}
                className="h-9 px-3 rounded-lg border-[#E2E8F0] bg-white text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 cursor-pointer"
              >
                <CheckSquare className="size-3.5" /> Select Visible
              </Button>
              {selectedIds.size > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={clearSelection}
                  className="h-9 px-3 rounded-lg border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A] text-xs font-semibold gap-1.5 cursor-pointer"
                >
                  <Square className="size-3.5" /> Clear ({selectedIds.size})
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead className="sticky top-0 z-10 bg-[#F8FAFC] border-b border-[#E2E8F0]">
                <tr>
                  <th className="py-3 pl-6 pr-2 w-[48px]" />
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Barcode
                  </th>
                  <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    RM Lot Number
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
                    Station
                  </th>
                  <th className="py-3 pl-3 pr-6 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Shift Date
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]/70 bg-white text-xs">
                {visibleCandidates.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-[#64748B]">
                      No remaining unstocked &amp; unconsumed RM pallets found for this filter.
                    </td>
                  </tr>
                ) : (
                  visibleCandidates.map((c) => {
                    const checked = selectedIds.has(c.palletizationId);
                    return (
                      <tr
                        key={c.palletizationId}
                        onClick={() => toggleSelect(c.palletizationId)}
                        className={cn(
                          'transition-colors cursor-pointer',
                          checked ? 'bg-[#193A7B]/[0.04]' : 'hover:bg-[#F8FAFC]'
                        )}
                      >
                        <td className="py-3 pl-6 pr-2">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleSelect(c.palletizationId)}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </td>
                        <td className="py-3 px-3 font-mono font-semibold text-[#193A7B]">
                          {c.barcode}
                        </td>
                        <td className="py-3 px-3 font-mono text-[#0F172A]">
                          {c.lotNumber}
                        </td>
                        <td className="py-3 px-3 text-[#0F172A]">{c.productName}</td>
                        <td className="py-3 px-3">
                          <Badge
                            variant="outline"
                            className={cn(
                              'text-[11px] font-semibold',
                              c.productType === 'Grade A' || c.productType === 'Grade A+'
                                ? 'bg-[#193A7B]/10 text-[#193A7B] border-[#193A7B]/25'
                                : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                            )}
                          >
                            {c.productType}
                          </Badge>
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                          {c.netWeight.toFixed(2)}
                        </td>
                        <td className="py-3 px-3 text-[#64748B]">{c.locationName}</td>
                        <td className="py-3 pl-3 pr-6 text-[#64748B] tabular-nums">
                          {c.shiftDate || '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="px-6 py-3.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4 text-xs tabular-nums text-[#64748B]">
            <span>
              Selected Pallets:{' '}
              <strong className="text-[#0F172A]">{selectedPallets.length}</strong>
            </span>
            <span>
              Selected Net Weight:{' '}
              <strong className="text-[#193A7B]">{selectedTotalKg.toFixed(2)} KG</strong>
            </span>
          </div>
        </section>

        {/* Bottom Actions */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push('/production/rm-stock')}
            className="h-11 px-6 rounded-xl border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] text-xs font-semibold cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting || selectedPallets.length === 0}
            className="h-11 px-7 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-2 shadow-sm cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="size-4" />
                Add to RM Stock ({selectedPallets.length})
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
