'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCollection, useFirestore, useMemoFirebase, useUser } from '@/firebase';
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
import { generateProductionOutputPDF } from '@/lib/export-production-output-pdf';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
  Building2,
  Calendar,
  ChevronLeft,
  Download,
  Edit2,
  Eye,
  Loader2,
  MoreHorizontal,
  Printer,
  Trash2,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

function ProductionOutputGroupByContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const db = useFirestore();
  const { user } = useUser();
  const { currentSeason } = useSeason();
  const { canUpdate, canDelete } = usePermissions('production.output');
  const { toast } = useToast();

  const shiftDateParam = searchParams?.get('date') || '';
  const locationIdParam = searchParams?.get('locationId') || '';
  const [deletingId, setDeletingId] = useState<string | null>(null);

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

  const { data: outputs, isLoading } = useCollection(outputQuery);
  const { data: locations } = useCollection(locationsQuery);
  const { data: products } = useCollection(productsQuery);

  const locationObj = useMemo(
    () => locations?.find((l: any) => l.id === locationIdParam),
    [locations, locationIdParam]
  );

  const matchingOutputs = useMemo(() => {
    if (!outputs) return [];
    return outputs
      .filter((o: any) => {
        const docSeason = o.season_id || o.seasonId;
        if (currentSeason?.id && docSeason && docSeason !== currentSeason.id) return false;
        const sDate = o.shiftDate || (o.dateTime ? String(o.dateTime).substring(0, 10) : '');
        if (shiftDateParam && sDate !== shiftDateParam) return false;
        if (locationIdParam && o.locationId !== locationIdParam) return false;
        return true;
      })
      .sort((a: any, b: any) => String(b.dateTime || '').localeCompare(String(a.dateTime || '')));
  }, [outputs, currentSeason, shiftDateParam, locationIdParam]);

  const summary = useMemo(() => {
    let finishedKg = 0;
    let semiKg = 0;
    let boxes = 0;

    matchingOutputs.forEach((o: any) => {
      const b =
        o.totalNumberOfBoxes !== undefined
          ? Number(o.totalNumberOfBoxes) || 0
          : (o.items || []).reduce((s: number, i: any) => s + (Number(i.numberOfBoxes) || 0), 0);
      boxes += b;

      if (Array.isArray(o.items) && o.items.length > 0) {
        o.items.forEach((it: any) => {
          const w = Number(it.netWeight) || 0;
          const st = (it.outputType || resolveOutputStage(o)).toLowerCase();
          if (st.includes('semi')) semiKg += w;
          else finishedKg += w;
        });
      }
    });

    return { totalPallets: matchingOutputs.length, finishedKg, semiKg, boxes };
  }, [matchingOutputs]);

  const handleDelete = async (o: any) => {
    if (!db || !canDelete) return;
    if (!window.confirm(`Delete pallet ${o.barcode || o.id}?`)) return;
    setDeletingId(o.id);
    try {
      const block = await checkOutputPalletUsedDownstream(db, o.id, o.barcode);
      if (block) {
        toast({
          variant: 'destructive',
          title: 'Cannot Delete',
          description: `Already linked to ${block.usedIn} (${block.reference}).`,
        });
        return;
      }

      const ref = doc(db, 'production_output', o.id);
      const snap = await getDoc(ref);
      const locId = snap.exists() ? snap.data().locationId : null;

      const stockQ = query(
        collection(db, 'stock_situations'),
        where('sourceId', '==', o.id),
        where('sourceType', '==', 'production_consumption')
      );
      const stockDocs = await getDocs(stockQ);
      for (const d of stockDocs.docs) {
        await deleteDoc(doc(db, 'stock_situations', d.id));
      }

      await deleteDoc(ref);
      if (locId) {
        const { recalculateStockCounters } = await import('@/lib/stock-situation-utils');
        await recalculateStockCounters(db, locId);
      }
      toast({ title: 'Deleted', description: `Pallet ${o.barcode} deleted.` });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Error', description: err?.message || 'Delete failed.' });
    } finally {
      setDeletingId(null);
    }
  };

  const getProdSummary = (o: any) => {
    if (o.productNameSummary) return o.productNameSummary;
    if (Array.isArray(o.items)) {
      return o.items
        .map((it: any) => {
          const p = products?.find((pr: any) => pr.id === it.productId);
          return it.productName || getProductDisplayName(p) || '';
        })
        .filter(Boolean)
        .join(' | ');
    }
    return '—';
  };

  return (
    <div className="p-6 md:p-8 max-w-[1500px] mx-auto space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => router.push('/production/output')}
          className="h-9 w-9 rounded-lg border-slate-200 bg-white cursor-pointer"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Production Output — Shift Date &amp; Location
          </h1>
          <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
            <Link href="/production/output" className="hover:text-[#193A7B]">
              Production Output
            </Link>
            <span>/</span>
            <span className="font-semibold text-slate-700">Group Details</span>
          </nav>
        </div>
      </div>

      {/* Group Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="p-4 rounded-xl border-slate-200/80 shadow-2xs flex items-center gap-3">
          <Calendar className="size-5 text-[#0284C7]" />
          <div>
            <p className="text-[11px] font-medium text-slate-500">Shift Date</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{shiftDateParam || 'All'}</p>
          </div>
        </Card>
        <Card className="p-4 rounded-xl border-slate-200/80 shadow-2xs flex items-center gap-3">
          <Building2 className="size-5 text-[#193A7B]" />
          <div>
            <p className="text-[11px] font-medium text-slate-500">Location</p>
            <p className="text-sm font-bold text-slate-900">
              {locationObj?.title || locationIdParam || 'All'}
            </p>
          </div>
        </Card>
        <Card className="p-4 rounded-xl border-slate-200/80 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Finished (KG)</p>
          <p className="text-lg font-bold text-emerald-700 tabular-nums">
            {summary.finishedKg.toFixed(2)} KG
          </p>
        </Card>
        <Card className="p-4 rounded-xl border-slate-200/80 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Semi Finished (KG)</p>
          <p className="text-lg font-bold text-amber-700 tabular-nums">
            {summary.semiKg.toFixed(2)} KG
          </p>
        </Card>
        <Card className="p-4 rounded-xl border-slate-200/80 shadow-2xs">
          <p className="text-[11px] font-medium text-slate-500">Pallets / Boxes</p>
          <p className="text-lg font-bold text-[#193A7B] tabular-nums">
            {summary.totalPallets} / {summary.boxes}
          </p>
        </Card>
      </div>

      {/* Pallets Table */}
      <Card className="rounded-xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-6 py-3.5 text-xs font-semibold text-slate-700">Actions</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700">Barcode</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700">Output Type</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700">Product</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700">RM Lot</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700">Supplier</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700">Shift</TableHead>
                <TableHead className="py-3.5 text-xs font-semibold text-slate-700 text-right">Boxes</TableHead>
                <TableHead className="py-3.5 pr-6 text-xs font-semibold text-slate-700 text-right">Net (KG)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100 text-xs">
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-40 text-center">
                    <Loader2 className="size-6 animate-spin text-[#193A7B] mx-auto" />
                  </TableCell>
                </TableRow>
              ) : matchingOutputs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-40 text-center text-slate-400">
                    No pallets found for this shift date and location.
                  </TableCell>
                </TableRow>
              ) : (
                matchingOutputs.map((o: any) => {
                  const stage = resolveOutputStage(o);
                  const isSemi = isSemiFinishedOutput(o);
                  const boxes =
                    o.totalNumberOfBoxes ??
                    (o.items || []).reduce((s: number, i: any) => s + (Number(i.numberOfBoxes) || 0), 0);
                  const net =
                    o.totalNetWeight ??
                    (o.items || []).reduce((s: number, i: any) => s + (Number(i.netWeight) || 0), 0);

                  return (
                    <TableRow key={o.id} className="hover:bg-slate-50/70">
                      <TableCell className="pl-6 py-3">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              disabled={deletingId === o.id}
                              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              <MoreHorizontal className="size-4" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="w-48 rounded-xl bg-white shadow-lg">
                            <DropdownMenuItem
                              onClick={() => router.push(`/production/output/${o.id}`)}
                              className="text-xs font-medium gap-2 cursor-pointer"
                            >
                              <Eye className="size-3.5" /> View Details
                            </DropdownMenuItem>
                            {isSemi && !isFinishedOutput(o) ? (
                              <DropdownMenuItem
                                onClick={() => printProductionOutputThermalLabel(o)}
                                className="text-xs font-medium gap-2 cursor-pointer"
                              >
                                <Printer className="size-3.5 text-[#0284C7]" /> Print Thermal Label
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem
                                onClick={() =>
                                  generateProductionOutputPDF({
                                    ...o,
                                    stationNumber: o.stationNumber || locationObj?.stationNumber,
                                    onssaNumber: o.onssaNumber || locationObj?.onssaNumber,
                                    exportatorNumber:
                                      o.exportatorNumber || locationObj?.exportatorNumber,
                                  })
                                }
                                className="text-xs font-medium gap-2 cursor-pointer"
                              >
                                <Download className="size-3.5 text-indigo-600" /> Download PDF
                              </DropdownMenuItem>
                            )}
                            {canUpdate && (
                              <DropdownMenuItem
                                onClick={() => router.push(`/production/output/${o.id}/edit`)}
                                className="text-xs font-medium gap-2 cursor-pointer"
                              >
                                <Edit2 className="size-3.5 text-amber-600" /> Edit
                              </DropdownMenuItem>
                            )}
                            {canDelete && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => handleDelete(o)}
                                  className="text-xs font-medium text-rose-600 gap-2 cursor-pointer"
                                >
                                  <Trash2 className="size-3.5" /> Delete
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                      <TableCell className="py-3 font-mono font-bold">
                        <Link
                          href={`/production/output/${o.id}`}
                          className="text-[#193A7B] hover:underline"
                        >
                          {o.barcode || o.id}
                        </Link>
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[11px] font-semibold',
                            isSemi && !isFinishedOutput(o)
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          )}
                        >
                          {stage}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 font-medium text-slate-800">
                        {getProdSummary(o)}
                      </TableCell>
                      <TableCell className="py-3 font-mono text-slate-700">
                        {o.lotNumber || o.rawMaterialLotNumber || '—'}
                      </TableCell>
                      <TableCell className="py-3 text-slate-700">{o.supplierName || '—'}</TableCell>
                      <TableCell className="py-3">Shift {o.shift || '—'}</TableCell>
                      <TableCell className="py-3 text-right tabular-nums">{boxes}</TableCell>
                      <TableCell className="py-3 pr-6 text-right tabular-nums font-bold">
                        {Number(net || 0).toFixed(2)} KG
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

export default function ProductionOutputGroupByPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[60vh] items-center justify-center">
          <Loader2 className="size-8 animate-spin text-[#193A7B]" />
        </div>
      }
    >
      <ProductionOutputGroupByContent />
    </Suspense>
  );
}
