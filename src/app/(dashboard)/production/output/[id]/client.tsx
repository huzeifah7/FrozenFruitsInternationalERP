'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useFirestore } from '@/firebase';
import { collection, doc, getDoc, getDocs } from '@/firebase/firestore-override';
import { usePermissions } from '@/hooks/use-permissions';
import {
  getProductDisplayName,
  isFinishedOutput,
  isSemiFinishedOutput,
  printProductionOutputThermalLabel,
  resolveOutputStage,
} from '@/lib/production-output-logic';
import { generateProductionOutputPDF } from '@/lib/export-production-output-pdf';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
  AlertCircle,
  ChevronLeft,
  Download,
  Edit2,
  Package,
  Printer,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

export default function ViewProductionOutputPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id || '';
  const db = useFirestore();
  const { canUpdate } = usePermissions('production.output');
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [outputData, setOutputData] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [locationObj, setLocationObj] = useState<any>(null);

  useEffect(() => {
    if (!db || !id) return;
    let active = true;

    const loadData = async () => {
      try {
        const [docSnap, productsSnap, locSnap] = await Promise.all([
          getDoc(doc(db, 'production_output', id)),
          getDocs(collection(db, 'products')),
          getDocs(collection(db, 'processing_lines')),
        ]);

        if (!active) return;
        setProducts(productsSnap.docs.map((d) => ({ id: d.id, ...d.data() })));

        if (docSnap.exists()) {
          const data: any = { id: docSnap.id, ...docSnap.data() };
          setOutputData(data);
          const matchedLoc = locSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .find((l: any) => l.id === data.locationId);
          setLocationObj(matchedLoc || null);
        } else {
          toast({ variant: 'destructive', title: 'Not Found', description: 'Record not found.' });
          router.push('/production/output');
        }
      } catch (err) {
        console.error(err);
        toast({ variant: 'destructive', title: 'Error', description: 'Failed to load pallet.' });
      } finally {
        if (active) setLoading(false);
      }
    };

    loadData();
    return () => {
      active = false;
    };
  }, [db, id, router, toast]);

  const buildPrintData = () => {
    const processedItems = (outputData?.items || []).map((item: any) => {
      const p = products.find((prod) => prod.id === item.productId);
      return {
        ...item,
        productName: item.productName || getProductDisplayName(p) || '—',
      };
    });

    return {
      ...outputData,
      locationName: locationObj?.title || outputData?.locationName || '—',
      stationNumber: outputData?.stationNumber || locationObj?.stationNumber || '',
      onssaNumber: outputData?.onssaNumber || locationObj?.onssaNumber || '',
      exportatorNumber: outputData?.exportatorNumber || locationObj?.exportatorNumber || '',
      items: processedItems,
    };
  };

  const handleDownloadPDF = async () => {
    if (!outputData) return;
    try {
      await generateProductionOutputPDF(buildPrintData());
    } catch (error) {
      console.error('PDF generation error:', error);
      toast({ variant: 'destructive', title: 'Error', description: 'Failed to generate PDF.' });
    }
  };

  const handlePrintThermal = async () => {
    if (!outputData) return;
    const ok = await printProductionOutputThermalLabel(buildPrintData());
    if (!ok) {
      toast({
        variant: 'destructive',
        title: 'Popup Blocked',
        description: 'Please allow popups to print the thermal label.',
      });
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (!outputData) {
    return (
      <div className="p-12 max-w-md mx-auto text-center space-y-4 bg-white rounded-2xl border border-slate-200 mt-12">
        <AlertCircle className="size-12 text-slate-300 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Production Output Not Found</h2>
        <Button onClick={() => router.push('/production/output')} variant="outline">
          Back to Production Output
        </Button>
      </div>
    );
  }

  const stage = resolveOutputStage(outputData);
  const isSemi = isSemiFinishedOutput(outputData);
  const isFinished = isFinishedOutput(outputData);
  const items = Array.isArray(outputData.items) ? outputData.items : [];
  const totalBoxes =
    outputData.totalNumberOfBoxes ??
    items.reduce((s: number, it: any) => s + (Number(it.numberOfBoxes) || 0), 0);
  const totalGross =
    outputData.totalGrossWeight ??
    items.reduce((s: number, it: any) => s + (Number(it.grossWeight) || 0), 0);
  const totalNet =
    outputData.totalNetWeight ??
    items.reduce((s: number, it: any) => s + (Number(it.netWeight) || 0), 0);

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/production/output')}
            className="h-10 w-10 rounded-xl border-slate-200 bg-white cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div>
            <nav className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
              <Link href="/production/output" className="hover:text-[#193A7B]">
                Production Output
              </Link>
              <span>/</span>
              <span className="font-semibold text-[#0284C7]">Pallet Details</span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-[#193A7B] tracking-tight font-mono flex items-center gap-2">
                <Package className="size-5 text-[#0284C7]" />
                {outputData.barcode || outputData.id?.slice(-6).toUpperCase()}
              </h1>
              <Badge
                variant="outline"
                className={cn(
                  'text-xs font-semibold',
                  isSemi && !isFinished
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                )}
              >
                {stage}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSemi && (
            <Button
              type="button"
              variant="outline"
              onClick={handlePrintThermal}
              className="h-10 px-4 rounded-xl border-[#0284C7]/30 text-[#0284C7] hover:bg-sky-50 text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Printer className="size-4" /> Print Thermal Label
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={handleDownloadPDF}
            className="h-10 px-4 rounded-xl border-slate-200 bg-white text-slate-700 hover:text-[#193A7B] text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <Download className="size-4" /> Download PDF
          </Button>
          {canUpdate && (
            <Button
              type="button"
              onClick={() => router.push(`/production/output/${outputData.id}/edit`)}
              className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Edit2 className="size-3.5" /> Edit Pallet
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Net Weight</p>
          <p className="text-xl font-bold text-emerald-700 tabular-nums">
            {Number(totalNet).toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Gross Weight</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">
            {Number(totalGross).toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Boxes</p>
          <p className="text-xl font-bold text-[#193A7B] tabular-nums">{totalBoxes}</p>
        </div>
      </div>

      {/* Info Card */}
      <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <CardTitle className="text-sm font-bold text-[#193A7B]">Pallet Information</CardTitle>
        </CardHeader>
        <CardContent className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
          <div>
            <p className="text-slate-400 font-medium">Location / Station</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {locationObj?.title || outputData.locationName || '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Date Time</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
              {outputData.dateTime ? String(outputData.dateTime).replace('T', ' ') : '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Shift &amp; Shift Date</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
              Shift {outputData.shift || '—'} • {outputData.shiftDate || '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">RM Lot Number</p>
            <p className="text-sm font-mono font-semibold text-[#193A7B] mt-0.5">
              {outputData.lotNumber || outputData.rawMaterialLotNumber || '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Supplier</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {outputData.supplierName || '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-400 font-medium">Packaging Type</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {outputData.packagingTypeName || '—'}
              {outputData.packagingWeightKg ? ` (${outputData.packagingWeightKg} KG/box)` : ''}
            </p>
          </div>

          {outputData.orderPoNumber && (
            <div>
              <p className="text-slate-400 font-medium">Linked Order PO</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {outputData.orderPoNumber}
              </p>
            </div>
          )}

          {isFinished && (locationObj?.stationNumber || locationObj?.onssaNumber || locationObj?.exportatorNumber) && (
            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-6 pt-3 border-t border-slate-100">
              {locationObj?.exportatorNumber && (
                <div>
                  <p className="text-slate-400 font-medium">N° Exportateur</p>
                  <p className="text-sm font-semibold text-slate-900">{locationObj.exportatorNumber}</p>
                </div>
              )}
              {locationObj?.stationNumber && (
                <div>
                  <p className="text-slate-400 font-medium">N° Station</p>
                  <p className="text-sm font-semibold text-slate-900">{locationObj.stationNumber}</p>
                </div>
              )}
              {locationObj?.onssaNumber && (
                <div>
                  <p className="text-slate-400 font-medium">N° ONSSA</p>
                  <p className="text-sm font-semibold text-slate-900">{locationObj.onssaNumber}</p>
                </div>
              )}
            </div>
          )}

          <div>
            <p className="text-slate-400 font-medium">Created By</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {outputData.createdByDisplayName || outputData.createdBy || '—'}
            </p>
          </div>
          {outputData.updatedBy && (
            <div>
              <p className="text-slate-400 font-medium">Updated By</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {outputData.updatedByDisplayName || outputData.updatedBy}
              </p>
            </div>
          )}
          <div className="sm:col-span-2 lg:col-span-3">
            <p className="text-slate-400 font-medium mb-1">Remark</p>
            <p className="text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100 min-h-[42px]">
              {outputData.remark || '—'}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Items Table */}
      <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white overflow-hidden">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <CardTitle className="text-sm font-bold text-[#193A7B]">
            Production Items ({items.length})
          </CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-[#0068B5]">
              <TableRow className="hover:bg-[#0068B5] border-none">
                <TableHead className="text-white text-xs font-semibold py-3 pl-6">Product</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3">Output Type</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">Boxes</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">Gross (KG)</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">Box Wt (KG)</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">Pallet Wt (KG)</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 pr-6 text-right">Net (KG)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100 text-xs">
              {items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-slate-400">
                    No items recorded.
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item: any, idx: number) => {
                  const p = products.find((pr) => pr.id === item.productId);
                  const prodLabel = item.productName || getProductDisplayName(p) || '—';
                  const itemStage = item.outputType || stage;

                  return (
                    <TableRow key={idx} className="hover:bg-slate-50/60">
                      <TableCell className="pl-6 py-3 font-semibold text-slate-900">
                        {prodLabel}
                      </TableCell>
                      <TableCell className="py-3">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[11px] font-semibold',
                            String(itemStage).toLowerCase().includes('semi')
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          )}
                        >
                          {itemStage}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums font-medium">
                        {item.numberOfBoxes ?? 0}
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums">
                        {Number(item.grossWeight || 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums text-slate-600">
                        {Number(item.boxWeight || 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="py-3 text-right tabular-nums text-slate-600">
                        {Number(item.palletWeight || 0).toFixed(2)}
                      </TableCell>
                      <TableCell className="py-3 pr-6 text-right tabular-nums font-bold text-emerald-700">
                        {Number(item.netWeight || 0).toFixed(2)} KG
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
