'use client';

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  collection,
  getDocs,
  deleteDoc,
  doc,
} from '@/firebase/firestore-override';
import { useFirestore } from '@/firebase';
import { useSeason } from '@/contexts/SeasonContext';
import { usePermissions } from '@/hooks/use-permissions';
import { useToast } from '@/hooks/use-toast';
import {
  buildUnifiedRmStock,
  computeRmStockKpis,
  type RmStockItem,
} from '@/lib/rm-stock-logic';
import { exportRmStockExcel } from '@/lib/export-rm-stock';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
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
  ChevronLeft,
  Download,
  Trash2,
  Loader2,
  ArrowUpRight,
} from 'lucide-react';
import { cn } from '@/lib/utils';

function RmStockGroupContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const db = useFirestore();
  const { currentSeason } = useSeason();
  const { toast } = useToast();
  const { canList, canDelete } = usePermissions('production.rm-stock');

  const dateParam = searchParams?.get('date') || '';
  const locationIdParam = searchParams?.get('locationId') || '';
  const shiftParam = searchParams?.get('shift') || '';

  const [loading, setLoading] = useState(true);
  const [groupItems, setGroupItems] = useState<RmStockItem[]>([]);
  const [locationTitle, setLocationTitle] = useState('');
  const [itemToDelete, setItemToDelete] = useState<RmStockItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const loadGroup = useCallback(async () => {
    if (!db) return;
    setLoading(true);
    try {
      const [stockSnap, palletsSnap, rmSnap, feedsSnap, locSnap] = await Promise.all([
        getDocs(collection(db, 'raw_materials_stocks')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'palletizations')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'raw_materials')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'production_feeds')).catch(() => ({ docs: [] as any[] })),
        getDocs(collection(db, 'processing_lines')).catch(() => ({ docs: [] as any[] })),
      ]);

      const locList = locSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const matchedLoc = locList.find((l: any) => l.id === locationIdParam) as any;
      setLocationTitle(matchedLoc?.title || matchedLoc?.name || locationIdParam || 'All Stations');

      const unified = buildUnifiedRmStock({
        manualStockDocs: stockSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        palletizationDocs: palletsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        rawMaterialDocs: rmSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        feedDocs: feedsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
        locations: locList,
        includeAutoStock: true,
      });

      const filtered = unified.filter((it) => {
        if (dateParam && dateParam !== '—' && it.shiftDate !== dateParam) return false;
        if (locationIdParam && it.locationId !== locationIdParam) return false;
        if (shiftParam && String(it.shift) !== shiftParam) return false;
        return true;
      });

      setGroupItems(filtered);
    } catch (err) {
      console.error('Error loading RM Stock group:', err);
      toast({
        variant: 'destructive',
        title: 'Load Failed',
        description: 'Could not load RM Stock group details.',
      });
    } finally {
      setLoading(false);
    }
  }, [db, dateParam, locationIdParam, shiftParam, toast]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup, currentSeason?.id]);

  const kpis = useMemo(() => computeRmStockKpis(groupItems), [groupItems]);

  const handleConfirmDelete = async () => {
    if (!db || !itemToDelete?.stockDocId || itemToDelete.stockSource !== 'manual') return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'raw_materials_stocks', itemToDelete.stockDocId));
      toast({
        title: 'Removed from Manual RM Stock',
        description: `Pallet ${itemToDelete.barcode} removed.`,
      });
      setItemToDelete(null);
      await loadGroup();
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not remove RM Stock record.',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const label = `${locationTitle} — ${dateParam || 'All Dates'} — Shift ${shiftParam || 'All'}`;
      await exportRmStockExcel(groupItems, label);
    } finally {
      setIsExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (!canList) {
    return (
      <div className="p-8 max-w-2xl mx-auto text-center space-y-3">
        <h1 className="text-xl font-bold text-[#0F172A]">Access Restricted</h1>
        <p className="text-sm text-[#64748B]">
          You do not have permission to view Raw Material Stock.
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
              <span className="font-semibold text-[#193A7B]">Group Details</span>
            </nav>
            <h1 className="text-2xl font-bold text-[#0F172A] tracking-tight">
              {locationTitle} — {dateParam || 'All Dates'}
              {shiftParam ? ` (Shift ${shiftParam})` : ''}
            </h1>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={handleExport}
          disabled={isExporting || groupItems.length === 0}
          className="h-10 px-4 rounded-xl border-[#E2E8F0] bg-white text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-2 cursor-pointer self-start sm:self-auto"
        >
          {isExporting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Download className="size-4" />
          )}
          Export Group Excel
        </Button>
      </div>

      {/* Group Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Pallets
          </div>
          <div className="text-xl font-bold text-[#0F172A] mt-1 tabular-nums">
            {kpis.totalPallets}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Total Stock
          </div>
          <div className="text-xl font-bold text-[#193A7B] mt-1 tabular-nums">
            {kpis.totalNetWeight.toFixed(2)} KG
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Grade A
          </div>
          <div className="text-xl font-bold text-[#0F172A] mt-1 tabular-nums">
            {kpis.gradeANetWeight.toFixed(2)} KG
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Grade B
          </div>
          <div className="text-xl font-bold text-[#64748B] mt-1 tabular-nums">
            {kpis.gradeBNetWeight.toFixed(2)} KG
          </div>
        </div>
      </div>

      {/* Pallets Table */}
      <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
        <div className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0]">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#193A7B]">
            Pallets in Group ({groupItems.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[840px]">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                <th className="py-3 pl-6 pr-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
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
                  Supplier
                </th>
                <th className="py-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  Source
                </th>
                <th className="py-3 pl-3 pr-6 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]/70 bg-white text-xs">
              {groupItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#64748B]">
                    No active pallets remain in this RM Stock group.
                  </td>
                </tr>
              ) : (
                groupItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FAFC]/70 transition-colors">
                    <td className="py-3 pl-6 pr-3 font-mono font-semibold text-[#193A7B]">
                      {item.barcode}
                    </td>
                    <td className="py-3 px-3 font-mono text-[#0F172A]">
                      {item.lotNumber}
                    </td>
                    <td className="py-3 px-3 text-[#0F172A]">{item.productName}</td>
                    <td className="py-3 px-3">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[11px] font-semibold',
                          item.productType === 'Grade A' || item.productType === 'Grade A+'
                            ? 'bg-[#193A7B]/10 text-[#193A7B] border-[#193A7B]/25'
                            : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                        )}
                      >
                        {item.productType}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 text-right font-semibold text-[#0F172A] tabular-nums">
                      {item.netWeight.toFixed(2)}
                    </td>
                    <td className="py-3 px-3 text-[#64748B]">{item.supplierName}</td>
                    <td className="py-3 px-3">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[10px] font-semibold',
                          item.stockSource === 'manual'
                            ? 'bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/25'
                            : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                        )}
                      >
                        {item.stockSource === 'manual' ? 'Scanned' : 'Auto'}
                      </Badge>
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right">
                      <div className="inline-flex items-center gap-1">
                        {item.rawMaterialId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              router.push(`/production/raw-materials/${item.rawMaterialId}`)
                            }
                            className="h-8 px-2 rounded-lg text-[#0284C7] hover:bg-[#F8FAFC] text-xs font-semibold gap-1 cursor-pointer"
                          >
                            RM <ArrowUpRight className="size-3.5" />
                          </Button>
                        )}
                        {canDelete && item.stockSource === 'manual' && item.stockDocId && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setItemToDelete(item)}
                            title="Remove from Manual RM Stock"
                            className="h-8 w-8 rounded-lg text-[#64748B] hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AlertDialog
        open={!!itemToDelete}
        onOpenChange={(open) => !open && setItemToDelete(null)}
      >
        <AlertDialogContent className="rounded-2xl border-[#E2E8F0] bg-white">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[#0F172A]">
              Remove Manual RM Stock Record?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-[#64748B]">
              Remove manual scan record for pallet{' '}
              <strong className="text-[#0F172A] font-mono">
                {itemToDelete?.barcode}
              </strong>
              ?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl border-[#E2E8F0] text-xs font-semibold">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="rounded-xl bg-destructive hover:bg-destructive/90 text-white text-xs font-semibold"
            >
              {isDeleting ? 'Removing...' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function RmStockGroupPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6">
          <Skeleton className="h-10 w-64 rounded-xl" />
          <Skeleton className="h-80 w-full rounded-2xl" />
        </div>
      }
    >
      <RmStockGroupContent />
    </Suspense>
  );
}
