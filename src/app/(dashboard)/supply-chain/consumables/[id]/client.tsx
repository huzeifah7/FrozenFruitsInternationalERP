'use client';

import React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { collection, doc } from '@/firebase/firestore-override';
import { useCollection, useDoc, useFirestore, useMemoFirebase } from '@/firebase';
import { usePermissions } from '@/hooks/use-permissions';
import { getDailyReportSlotLabel } from '@/lib/consumables-logic';
import { isFeuillard } from '@/lib/stock-situation-utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  BarChart2,
  Calendar,
  ChevronLeft,
  Edit,
  FileText,
  Package2,
  User,
  Users,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export default function ViewConsumablePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id || '';
  const db = useFirestore();
  const { canUpdate } = usePermissions('supply-chain.consumables');

  const consumableRef = useMemoFirebase(
    () => (db && id ? doc(db, 'consumables', id) : null),
    [db, id]
  );
  const scSuppliersQuery = useMemoFirebase(
    () => (db ? collection(db, 'supply_chain_suppliers') : null),
    [db]
  );

  const { data: consumable, isLoading } = useDoc(consumableRef);
  const { data: scSuppliers } = useCollection(scSuppliersQuery);

  if (isLoading) {
    return (
      <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  if (!consumable) {
    return (
      <div className="p-12 max-w-md mx-auto text-center space-y-4 bg-white rounded-2xl border border-slate-200 mt-12">
        <AlertCircle className="size-12 text-slate-300 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Consumable Not Found</h2>
        <Button onClick={() => router.push('/supply-chain/consumables')} variant="outline">
          Back to Consumables
        </Button>
      </div>
    );
  }

  const resolvedSuppliers: string[] = (() => {
    if (Array.isArray(consumable.supplierIds) && consumable.supplierIds.length > 0 && scSuppliers) {
      const names = consumable.supplierIds
        .map((sid: string) => {
          const found = scSuppliers.find((s: any) => s.id === sid);
          return found?.name || found?.supplierName || '';
        })
        .filter(Boolean);
      if (names.length > 0) return names;
    }
    return Array.isArray(consumable.suppliers) ? consumable.suppliers.filter(Boolean) : [];
  })();

  const active = consumable.isActive !== false;
  const showFeuillard =
    isFeuillard(consumable.name || '') || Number(consumable.feuillardConsumptionPerPallet || 0) > 0;
  const slotLabel = getDailyReportSlotLabel(consumable.dailyReportSlot);

  const formatTs = (ts: any) => {
    if (!ts) return '—';
    try {
      const d = ts?.toDate ? ts.toDate() : new Date(ts);
      return isNaN(d.getTime()) ? '—' : format(d, 'dd MMM yyyy HH:mm');
    } catch {
      return '—';
    }
  };

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/supply-chain/consumables')}
            className="h-10 w-10 rounded-xl border-slate-200 bg-white cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div>
            <nav className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
              <Link href="/supply-chain/consumables" className="hover:text-[#193A7B]">
                Consumables
              </Link>
              <span>/</span>
              <span className="font-semibold text-[#0284C7]">Details</span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-[#193A7B] tracking-tight">
                {consumable.name}
              </h1>
              {consumable.is_packaging && (
                <Badge
                  variant="outline"
                  className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-semibold gap-1"
                >
                  <BadgeCheck className="size-3.5" /> Packaging Material
                </Badge>
              )}
              <Badge
                variant="outline"
                className={cn(
                  'text-xs font-semibold',
                  active
                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                )}
              >
                {active ? 'Active' : 'Archived'}
              </Badge>
            </div>
          </div>
        </div>

        {canUpdate && (
          <Button
            type="button"
            onClick={() => router.push(`/supply-chain/consumables/${id}/edit`)}
            className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-2 cursor-pointer"
          >
            <Edit className="size-3.5" /> Edit Consumable
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white">
            <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <CardTitle className="text-sm font-bold text-[#193A7B]">
                Technical Specifications
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
              <div>
                <p className="text-slate-400 font-medium flex items-center gap-1.5">
                  <Package2 className="size-3.5 text-[#0284C7]" /> Consumable Name
                </p>
                <p className="text-sm font-semibold text-slate-900 mt-1">{consumable.name}</p>
              </div>
              <div>
                <p className="text-slate-400 font-medium">Unit of Measure</p>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {consumable.unit || 'PCS'}
                </p>
              </div>

              {consumable.is_packaging && (
                <>
                  <div>
                    <p className="text-slate-400 font-medium">Standard Net Capacity (KG / Carton)</p>
                    <p className="text-sm font-bold text-emerald-700 mt-1 tabular-nums">
                      {Number(consumable.weight_per_unit || 0).toFixed(2)} KG
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400 font-medium">Empty Box Tare (KG)</p>
                    <p className="text-sm font-semibold text-slate-900 mt-1 tabular-nums">
                      {Number(consumable.emptyTareKg || 0).toFixed(3)} KG
                    </p>
                  </div>
                </>
              )}

              {showFeuillard && (
                <div className="sm:col-span-2 bg-emerald-50/70 border border-emerald-200/80 rounded-lg p-3.5">
                  <p className="text-emerald-800 font-semibold">
                    Feuillard Consumption Per Pallet:{' '}
                    <span className="tabular-nums">
                      {Number(consumable.feuillardConsumptionPerPallet || 0).toFixed(3)} KG
                    </span>
                  </p>
                  <p className="text-[11px] text-emerald-700/80 mt-0.5">
                    Auto-deducted in Stock Situation on every Production Output pallet.
                  </p>
                </div>
              )}

              <div>
                <p className="text-slate-400 font-medium flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 text-rose-500" /> Critical Level
                </p>
                <p className="text-sm font-bold text-rose-600 mt-1 tabular-nums">
                  {consumable.critical_level ?? 0}
                </p>
              </div>
              <div>
                <p className="text-slate-400 font-medium flex items-center gap-1.5">
                  <BarChart2 className="size-3.5 text-amber-500" /> Average Level
                </p>
                <p className="text-sm font-bold text-amber-600 mt-1 tabular-nums">
                  {consumable.average_level ?? 0}
                </p>
              </div>

              <div>
                <p className="text-slate-400 font-medium">Daily Report Slot (Sec 6)</p>
                <p className="text-sm font-semibold text-slate-900 mt-1">{slotLabel || '—'}</p>
              </div>
              <div>
                <p className="text-slate-400 font-medium flex items-center gap-1.5">
                  <Users className="size-3.5 text-[#0284C7]" /> Associated Suppliers
                </p>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {resolvedSuppliers.length > 0 ? resolvedSuppliers.join(', ') : '—'}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white">
            <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <CardTitle className="text-sm font-bold text-[#193A7B] flex items-center gap-2">
                <FileText className="size-4" /> Technical Description
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
              {consumable.description || 'No technical description provided.'}
            </CardContent>
          </Card>
        </div>

        {/* Audit Sidebar */}
        <div className="space-y-4">
          <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white">
            <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <CardTitle className="text-sm font-bold text-[#193A7B]">Audit Trail</CardTitle>
            </CardHeader>
            <CardContent className="p-5 space-y-4 text-xs">
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <p className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <User className="size-3.5" /> Registered By
                </p>
                <p className="font-bold text-slate-900">
                  {consumable.created_by_name || consumable.created_by || '—'}
                </p>
                <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <Calendar className="size-3" /> {formatTs(consumable.created_at)}
                </p>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <p className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
                  <User className="size-3.5" /> Last Updated By
                </p>
                <p className="font-bold text-slate-900">
                  {consumable.updated_by_name || consumable.updated_by || '—'}
                </p>
                <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                  <Calendar className="size-3" /> {formatTs(consumable.updated_at)}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
