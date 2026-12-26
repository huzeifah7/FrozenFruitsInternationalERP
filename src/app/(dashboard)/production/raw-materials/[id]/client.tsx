'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { format } from 'date-fns';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from '@/firebase/firestore-override';
import { useFirestore } from '@/firebase';
import {
  generateRawMaterialDetailPDF,
  generateRawMaterialSupplierPDF,
} from '@/lib/export-raw-material-detail-pdf';
import { generateLotInfoPDF } from '@/lib/export-lot-info-pdf';
import {
  cleanLotCodeForPrint,
  computeReceptionAggregates,
} from '@/lib/raw-material-logic';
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
  Calendar,
  ChevronLeft,
  ChevronRight,
  Edit,
  FileText,
  MapPin,
  Package,
  Printer,
  Scale,
  Tag,
  Truck,
  User,
} from 'lucide-react';
import { usePermissions } from '@/hooks/use-permissions';
import { cn } from '@/lib/utils';

export default function ViewRawMaterialPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const db = useFirestore();
  const { canUpdate } = usePermissions('production.raw-materials');

  const [rm, setRm] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  useEffect(() => {
    if (!db || !id) return;
    let active = true;

    const fetchData = async () => {
      try {
        const [locSnap, supSnap, prodSnap, docSnap, palletSnap] = await Promise.all([
          getDocs(collection(db, 'processing_lines')),
          getDocs(collection(db, 'procurement_suppliers')),
          getDocs(collection(db, 'products')),
          getDoc(doc(db, 'raw_materials', id)),
          getDocs(query(collection(db, 'palletizations'), where('rawMaterialId', '==', id))),
        ]);

        if (!active) return;

        setLocations(locSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setSuppliers(supSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        setProducts(prodSnap.docs.map((d) => ({ id: d.id, ...d.data() })));

        if (docSnap.exists()) {
          const pallets = palletSnap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a: any, b: any) => (a.barcode || '').localeCompare(b.barcode || ''));
          setRm({ id: docSnap.id, ...docSnap.data(), pallets });
        }
      } catch (err) {
        console.error('Error fetching raw material:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchData();
    return () => {
      active = false;
    };
  }, [db, id]);

  const getLocName = (locId: string) =>
    locations.find((l) => l.id === locId)?.title || rm?.locationName || locId || '—';

  const getSupName = (supId: string) => {
    const s = suppliers.find((sup) => sup.id === supId);
    if (s) return s.name || s.supplierName || '—';
    return rm?.supplierName || supId || '—';
  };

  const getProductLabel = (prodId?: string, fallback?: string) => {
    if (prodId) {
      const p = products.find((prod) => prod.id === prodId);
      if (p) return p.name || p.productName || p.category || fallback || '—';
    }
    return fallback || rm?.productName || rm?.productFamily || '—';
  };

  const formatDateTime = (val: any) => {
    if (!val) return '—';
    try {
      const d = val?.seconds ? val.toDate() : new Date(val);
      if (isNaN(d.getTime())) return String(val);
      return format(d, 'yyyy-MM-dd HH:mm');
    } catch {
      return String(val);
    }
  };

  const palletSummary = useMemo(() => {
    const list = rm?.pallets || [];
    let gradeABoxes = 0;
    let gradeBBoxes = 0;
    let totalBoxes = 0;
    let gradeAGross = 0;
    let gradeBGross = 0;
    let totalGross = 0;
    let gradeANet = 0;
    let gradeBNet = 0;
    let totalNet = 0;

    list.forEach((p: any) => {
      const bx = Number(p.boxes || 0);
      const gw = Number(p.grossWeight || 0);
      const nw = Number(p.netWeight || 0);
      totalBoxes += bx;
      totalGross += gw;
      totalNet += nw;
      if (p.type === 'Grade A') {
        gradeABoxes += bx;
        gradeAGross += gw;
        gradeANet += nw;
      } else if (p.type === 'Grade B') {
        gradeBBoxes += bx;
        gradeBGross += gw;
        gradeBNet += nw;
      }
    });

    return {
      gradeABoxes,
      gradeBBoxes,
      totalBoxes,
      gradeAGross: Math.round(gradeAGross * 100) / 100,
      gradeBGross: Math.round(gradeBGross * 100) / 100,
      totalGross: Math.round(totalGross * 100) / 100,
      gradeANet,
      gradeBNet,
      totalNet,
    };
  }, [rm]);

  const handlePrintPallet = (pallet: any) => {
    const printWindow = window.open('', '_blank', 'width=450,height=600');
    if (!printWindow) {
      alert('Please allow popups to print ticket.');
      return;
    }

    const supplierName = getSupName(rm.supplierId);
    const productName = getProductLabel(pallet.productId, pallet.product);
    const displayLot = cleanLotCodeForPrint(rm.lotNumber) || rm.lotNumber || '—';

    printWindow.document.write(`
      <html>
        <head>
          <title>Pallet Ticket ${pallet.barcode}</title>
          <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js"></script>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body {
              width: 80mm; margin: 0; padding: 4mm;
              font-family: 'Courier New', Courier, monospace;
              font-size: 12px; line-height: 1.4; color: #000; box-sizing: border-box;
            }
            .title {
              text-align: center; font-weight: bold; font-size: 15px;
              margin-bottom: 8px; text-transform: uppercase;
              border-bottom: 1px dashed #000; padding-bottom: 4px;
            }
            .row { display: flex; justify-content: space-between; margin-bottom: 3px; }
            .row-label { font-weight: bold; }
            .row-value { text-align: right; max-width: 58%; word-wrap: break-word; }
            .barcode-container {
              margin-top: 10px; display: flex; flex-direction: column;
              align-items: center; border-top: 1px dashed #000; padding-top: 6px;
            }
            #barcode { width: 100%; max-height: 55px; }
          </style>
        </head>
        <body>
          <div class="title">Palletization Ticket</div>
          <div class="row"><span class="row-label">Lot Number:</span><span class="row-value">${displayLot}</span></div>
          <div class="row"><span class="row-label">Date Time:</span><span class="row-value">${rm.dateTime ? String(rm.dateTime).replace('T', ' ') : '—'}</span></div>
          <div class="row"><span class="row-label">Supplier:</span><span class="row-value">${supplierName}</span></div>
          <div class="row"><span class="row-label">Product:</span><span class="row-value">${productName}</span></div>
          <div class="row"><span class="row-label">Type:</span><span class="row-value">${pallet.type || 'Grade A'}</span></div>
          <div class="row"><span class="row-label">Boxes:</span><span class="row-value">${pallet.boxes || 0}</span></div>
          <div class="row"><span class="row-label">Gross Weight:</span><span class="row-value">${pallet.grossWeight || 0} KG</span></div>
          <div class="row"><span class="row-label">Net Weight:</span><span class="row-value">${pallet.netWeight || 0} KG</span></div>
          <div class="barcode-container"><svg id="barcode"></svg></div>
          <script>
            window.onload = function() {
              try {
                JsBarcode("#barcode", "${pallet.barcode}", {
                  format: "CODE128", width: 2, height: 40, displayValue: true, fontSize: 11, margin: 0
                });
              } catch (e) {}
              setTimeout(function() { window.print(); window.close(); }, 400);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const buildDetailPdfPayload = () => {
    const supplierName = getSupName(rm.supplierId);
    const locationName = getLocName(rm.locationId);
    const totalBoxes = palletSummary.totalBoxes;
    const emptyBoxes =
      rm.emptyBoxes !== undefined ? rm.emptyBoxes : Math.max(0, Number(rm.boxesIn || 0) - totalBoxes);
    const signedDiff =
      rm.weightDifference !== undefined
        ? Number(rm.weightDifference)
        : Number(rm.blNetWeight || 0) - Number(rm.totalNetWeight || 0);

    return {
      ...rm,
      productFamily: getProductLabel(rm.productId),
      supplierName,
      locationName,
      emptyBoxes,
      totalNetWeight: rm.totalNetWeight || 0,
      blNetWeight: rm.blNetWeight || 0,
      blGrossWeight: rm.blGrossWeight || 0,
      weightDifference: signedDiff,
      boxesIn: rm.boxesIn || 0,
      boxesOut: rm.boxesOut || 0,
      products,
      pallets: rm.pallets || [],
      blWeights: rm.blWeights || [],
      qualityChecks: rm.qualityChecks || [],
    };
  };

  const handlePrintRawMaterial = async () => {
    if (!rm) return;
    await generateRawMaterialDetailPDF(buildDetailPdfPayload());
  };

  const handlePrintSupplierCopy = async () => {
    if (!rm) return;
    await generateRawMaterialSupplierPDF(buildDetailPdfPayload());
  };

  const handlePrintLotInfo = async () => {
    if (!rm) return;
    await generateLotInfoPDF(buildDetailPdfPayload());
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-80 w-full rounded-2xl" />
      </div>
    );
  }

  if (!rm) {
    return (
      <div className="p-12 max-w-md mx-auto text-center space-y-4 bg-white rounded-2xl border border-slate-200/80 shadow-xs mt-12">
        <AlertCircle className="size-12 text-slate-300 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Raw Material Lot Not Found</h2>
        <Button
          onClick={() => router.push('/production/raw-materials')}
          variant="outline"
          className="rounded-xl text-xs font-semibold"
        >
          Back to Raw Materials
        </Button>
      </div>
    );
  }

  const decisionVal = rm.decision || rm.status || 'Accepted';
  const isRejected =
    String(decisionVal).toLowerCase().includes('not') ||
    String(decisionVal).toLowerCase().includes('rejet');

  const blWeightRows: any[] =
    Array.isArray(rm.blWeights) && rm.blWeights.length > 0
      ? rm.blWeights
      : rm.blNetWeight || rm.blGrossWeight
        ? [
            {
              id: 'legacy-bl',
              productId: rm.productId,
              product: getProductLabel(rm.productId),
              type: Number(rm.gradeABlNetWeight || 0) > 0 ? 'Grade A' : '—',
              grossWeight: rm.blGrossWeight || 0,
              netWeight: rm.blNetWeight || 0,
            },
          ]
        : [];

  const qualityCheckRows: any[] = Array.isArray(rm.qualityChecks) ? rm.qualityChecks : [];
  const qcSummary = computeReceptionAggregates([], [], qualityCheckRows).qc;
  const signedWeightDiff =
    rm.weightDifference !== undefined
      ? Number(rm.weightDifference)
      : Number(rm.blNetWeight || 0) - Number(rm.totalNetWeight || 0);

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/production/raw-materials')}
            className="h-10 w-10 rounded-xl border-slate-200 bg-white text-slate-600 hover:text-[#193A7B] hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div>
            <nav className="flex items-center gap-1.5 text-xs text-slate-500 mb-1">
              <Link href="/production/raw-materials" className="hover:text-[#193A7B]">
                Raw Materials
              </Link>
              <ChevronRight className="size-3.5 text-slate-400" />
              <span className="font-semibold text-[#0284C7]">Lot Details</span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-[#193A7B] tracking-tight">
                {rm.lotNumber}
              </h1>
              <Badge
                variant="outline"
                className={cn(
                  'text-xs font-semibold',
                  isRejected
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                )}
              >
                {decisionVal}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={handlePrintRawMaterial}
            className="h-10 px-3.5 rounded-xl border-slate-200 bg-white text-slate-700 hover:text-[#193A7B] text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <Printer className="size-4" /> Print Raw Material
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handlePrintSupplierCopy}
            className="h-10 px-3.5 rounded-xl border-slate-200 bg-white text-slate-700 hover:text-[#193A7B] text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <FileText className="size-4" /> RM Supplier
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handlePrintLotInfo}
            className="h-10 px-3.5 rounded-xl border-slate-200 bg-white text-slate-700 hover:text-[#193A7B] text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <FileText className="size-4" /> Lot Info
          </Button>
          {canUpdate && (
            <Button
              type="button"
              onClick={() => router.push(`/production/raw-materials/${rm.id}/edit`)}
              className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold shadow-sm gap-2 cursor-pointer"
            >
              <Edit className="size-3.5" /> Edit Lot
            </Button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Net Weight</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">
            {Number(rm.totalNetWeight || 0).toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total BL Net Weight</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">
            {Number(rm.blNetWeight || 0).toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Weight Diff (BL − Net)</p>
          <p
            className={cn(
              'text-xl font-bold tabular-nums',
              signedWeightDiff > 0
                ? 'text-amber-700'
                : signedWeightDiff < 0
                  ? 'text-emerald-700'
                  : 'text-slate-900'
            )}
          >
            {signedWeightDiff > 0 ? '+' : ''}
            {signedWeightDiff.toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Grade A / B BL Weight</p>
          <p className="text-sm font-bold text-[#193A7B] tabular-nums mt-1">
            A: {Number(rm.gradeABlNetWeight || 0).toFixed(2)} KG
          </p>
          <p className="text-xs font-semibold text-amber-700 tabular-nums">
            B: {Number(rm.gradeBBlNetWeight || 0).toFixed(2)} KG
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-2xs">
          <p className="text-xs font-medium text-slate-500 mb-1">Total Boxes</p>
          <p className="text-xl font-bold text-slate-900 tabular-nums">
            {palletSummary.totalBoxes || Number(rm.boxesIn || 0)}
          </p>
        </div>
      </div>

      {/* Raw Material Info Card */}
      <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <CardTitle className="text-sm font-bold text-[#193A7B]">Raw Material Info</CardTitle>
        </CardHeader>
        <CardContent className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
          <div className="flex items-start gap-3">
            <Package className="size-4 text-[#0284C7] mt-0.5 shrink-0" />
            <div>
              <p className="text-slate-400 font-medium">Product</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {getProductLabel(rm.productId)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <User className="size-4 text-[#0284C7] mt-0.5 shrink-0" />
            <div>
              <p className="text-slate-400 font-medium">Supplier</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {getSupName(rm.supplierId)}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <MapPin className="size-4 text-[#0284C7] mt-0.5 shrink-0" />
            <div>
              <p className="text-slate-400 font-medium">Main Farm</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {rm.farmName || '—'}
                {(rm.farmTag || rm.farmCodification) && (
                  <span className="ml-1.5 text-xs font-mono text-[#0284C7]">
                    ({rm.farmTag || rm.farmCodification})
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Scale className="size-4 text-[#0284C7] mt-0.5 shrink-0" />
            <div>
              <p className="text-slate-400 font-medium">Location</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {getLocName(rm.locationId)}
                {rm.locationTag && (
                  <span className="ml-1.5 text-xs font-mono text-[#0284C7]">
                    ({rm.locationTag})
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Calendar className="size-4 text-[#0284C7] mt-0.5 shrink-0" />
            <div>
              <p className="text-slate-400 font-medium">Date Time &amp; Operational Shift</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                {formatDateTime(rm.dateTime)}
                {rm.shift ? ` • ${rm.shift}` : ''}
              </p>
              {rm.shiftDate && (
                <p className="text-[11px] font-medium text-slate-500 tabular-nums">
                  Shift Date: {rm.shiftDate}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Truck className="size-4 text-[#0284C7] mt-0.5 shrink-0" />
            <div>
              <p className="text-slate-400 font-medium">Driver &amp; Plate Number</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {rm.driverName || '—'}
                {rm.plateNumber ? ` • ${rm.plateNumber}` : ''}
              </p>
            </div>
          </div>

          <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
            <div>
              <p className="text-slate-400 font-medium mb-1">Note</p>
              <p className="text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100 min-h-[48px]">
                {rm.note || '—'}
              </p>
            </div>
            <div>
              <p className="text-slate-400 font-medium mb-1">Comment</p>
              <p className="text-slate-700 bg-slate-50 rounded-lg p-3 border border-slate-100 min-h-[48px]">
                {rm.comment || '—'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Palletization Breakdown Table */}
      <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white overflow-hidden">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <CardTitle className="text-sm font-bold text-[#193A7B]">
            Palletesation ({rm.pallets?.length || 0})
          </CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-[#0068B5]">
              <TableRow className="hover:bg-[#0068B5] border-none">
                <TableHead className="text-white text-xs font-semibold py-3 pl-6">
                  Barcode
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3">Product</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3">Type</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Number of Boxes
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Gross Weight
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Boxes Weight
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Pallet Weight
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Net Weight
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 pr-6 text-right">
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100">
              {!rm.pallets || rm.pallets.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="h-28 text-center text-xs text-slate-400">
                    No pallets recorded for this raw material reception.
                  </TableCell>
                </TableRow>
              ) : (
                rm.pallets.map((pallet: any) => (
                  <TableRow key={pallet.id} className="hover:bg-slate-50/60">
                    <TableCell className="pl-6 py-3">
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#193A7B] bg-slate-100 px-2.5 py-1 rounded-md">
                        <Tag className="size-3 text-[#0284C7]" />
                        {pallet.barcode}
                      </span>
                    </TableCell>
                    <TableCell className="py-3 text-xs font-medium text-slate-800">
                      {getProductLabel(pallet.productId, pallet.product)}
                    </TableCell>
                    <TableCell className="py-3 text-xs">
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[11px] font-semibold',
                          pallet.type === 'Grade B'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-sky-50 text-sky-700 border-sky-200'
                        )}
                      >
                        {pallet.type || 'Grade A'}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3 text-right text-xs tabular-nums font-medium">
                      {pallet.boxes || 0}
                    </TableCell>
                    <TableCell className="py-3 text-right text-xs tabular-nums">
                      {Number(pallet.grossWeight || 0).toFixed(2)} KG
                    </TableCell>
                    <TableCell className="py-3 text-right text-xs tabular-nums text-slate-600">
                      {Number(pallet.boxesWeight || 0).toFixed(2)} KG
                    </TableCell>
                    <TableCell className="py-3 text-right text-xs tabular-nums text-slate-600">
                      {Number(pallet.palletWeight || 0).toFixed(2)} KG
                    </TableCell>
                    <TableCell className="py-3 text-right text-xs tabular-nums font-semibold text-emerald-700">
                      {Number(pallet.netWeight || 0).toFixed(2)} KG
                    </TableCell>
                    <TableCell className="py-3 pr-6 text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handlePrintPallet(pallet)}
                        className="h-8 px-3 rounded-lg border-slate-200 text-xs font-semibold text-[#193A7B] hover:bg-slate-50 gap-1.5 cursor-pointer"
                      >
                        <Printer className="size-3.5" /> Print Label
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {rm.pallets && rm.pallets.length > 0 && (
          <div className="px-6 py-4 border-t-2 border-slate-800 bg-slate-50/40 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs text-slate-900 tabular-nums">
            <div className="space-y-1">
              <p className="font-bold">Total Number Of Boxes</p>
              <p className="font-semibold">Grade A: {palletSummary.gradeABoxes}</p>
              <p className="font-semibold">Grade B: {palletSummary.gradeBBoxes}</p>
              <p className="font-bold">Total: {palletSummary.totalBoxes}</p>
            </div>
            <div className="space-y-1">
              <p className="font-bold">Total Gross Weight</p>
              <p className="font-semibold">Grade A: {palletSummary.gradeAGross}</p>
              <p className="font-semibold">Grade B: {palletSummary.gradeBGross}</p>
              <p className="font-bold">Total: {palletSummary.totalGross}</p>
            </div>
            <div className="space-y-1">
              <p className="font-bold">Total Net Weight</p>
              <p className="font-semibold">
                Grade A: {palletSummary.gradeANet.toFixed(2)}
              </p>
              <p className="font-semibold">
                Grade B: {palletSummary.gradeBNet.toFixed(2)}
              </p>
              <p className="font-bold">Total: {palletSummary.totalNet.toFixed(2)}</p>
            </div>
          </div>
        )}
      </Card>

      {/* BL Weight Breakdown */}
      <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white overflow-hidden">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <CardTitle className="text-sm font-bold text-[#193A7B]">BL Weight</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-[#0068B5]">
              <TableRow className="hover:bg-[#0068B5] border-none">
                <TableHead className="text-white text-xs font-semibold py-3 pl-6">
                  Product
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3">Type</TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Gross Weight
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 pr-6 text-right">
                  Net Weight
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100">
              {blWeightRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="h-24 text-center text-xs text-slate-400">
                    No BL weight lines recorded.
                  </TableCell>
                </TableRow>
              ) : (
                blWeightRows.map((row: any, idx: number) => (
                  <TableRow key={row.id || idx} className="hover:bg-slate-50/60">
                    <TableCell className="pl-6 py-3 text-xs font-medium text-slate-800">
                      {getProductLabel(row.productId, row.product)}
                    </TableCell>
                    <TableCell className="py-3 text-xs font-semibold text-slate-700">
                      {row.type || '—'}
                    </TableCell>
                    <TableCell className="py-3 text-right text-xs tabular-nums">
                      {Number(row.grossWeight || 0).toFixed(2)} KG
                    </TableCell>
                    <TableCell className="py-3 pr-6 text-right text-xs font-semibold tabular-nums">
                      {Number(row.netWeight || 0).toFixed(2)} KG
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Quality Check Breakdown */}
      <Card className="border border-slate-200/80 shadow-2xs rounded-2xl bg-white overflow-hidden">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <CardTitle className="text-sm font-bold text-[#193A7B]">Quality Check</CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-[#0068B5]">
              <TableRow className="hover:bg-[#0068B5] border-none">
                <TableHead className="text-white text-xs font-semibold py-3 pl-6">
                  Sample Number
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Sample Size
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Unripe Fruits
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Ripe Fruits
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 text-right">
                  Deformed Fruits
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3">
                  Decision
                </TableHead>
                <TableHead className="text-white text-xs font-semibold py-3 pr-6">
                  Remarks
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-slate-100">
              {qualityCheckRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="h-24 text-center text-xs text-slate-400">
                    No quality check samples recorded.
                  </TableCell>
                </TableRow>
              ) : (
                qualityCheckRows.map((qc: any, idx: number) => {
                  const notAcc = String(qc.decision || '').toLowerCase().includes('not');
                  return (
                    <TableRow key={qc.id || idx} className="hover:bg-slate-50/60">
                      <TableCell className="pl-6 py-3 text-xs font-semibold tabular-nums">
                        {qc.sampleNumber || idx + 1}
                      </TableCell>
                      <TableCell className="py-3 text-right text-xs tabular-nums">
                        {qc.sampleSize ?? 0}
                      </TableCell>
                      <TableCell className="py-3 text-right text-xs tabular-nums">
                        {qc.unripeFruits ?? 0}
                      </TableCell>
                      <TableCell className="py-3 text-right text-xs tabular-nums">
                        {qc.ripeFruits ?? 0}
                      </TableCell>
                      <TableCell className="py-3 text-right text-xs tabular-nums">
                        {qc.deformedFruits ?? 0}
                      </TableCell>
                      <TableCell className="py-3 text-xs">
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[11px] font-semibold',
                            notAcc
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          )}
                        >
                          {qc.decision || 'Accepted'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-3 pr-6 text-xs text-slate-600">
                        {qc.remarks || '—'}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        {qualityCheckRows.length > 0 && (
          <div className="px-6 py-3.5 border-t-2 border-slate-800 bg-slate-50/40 flex flex-wrap items-center justify-between gap-4 text-xs font-semibold text-slate-800 tabular-nums">
            <span>Total Sample Weight: {qcSummary.sampleSizeSum} g</span>
            <span>Unripe Avg: {qcSummary.unripeAvg.toFixed(2)}%</span>
            <span>Ripe Avg: {qcSummary.ripeAvg.toFixed(2)}%</span>
            <span>Deformed Avg: {qcSummary.deformedAvg.toFixed(2)}%</span>
          </div>
        )}
      </Card>
    </div>
  );
}
