'use client';

import React from 'react';
import { useRouter, useParams } from 'next/navigation';
import { 
  useDoc, 
  useFirestore, 
  useCollection, 
  useMemoFirebase,
  useUser 
} from '@/firebase';
import { doc, collection } from '@/firebase/firestore-override';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { 
  ChevronLeft, 
  Edit2, 
  Package, 
  Truck, 
  MapPin, 
  Calendar,
  Layers,
  Clock,
  FileText,
  Download,
  DollarSign,
  Boxes
} from 'lucide-react';
import Link from 'next/link';
import { FinalisedPallets } from '@/components/erp/FinalisedPallets';
import {
  computeOrderProductionFulfillment,
  exportOrderFinalPalletsExcel,
} from '@/lib/orders-logic';
import { cn } from '@/lib/utils';
import { UserDisplayName } from '@/components/dashboard/user-display-name';

const formatDateFull = (dateInput: any) => {
  if (!dateInput) return '—';
  try {
    const date = dateInput?.toDate ? dateInput.toDate() : new Date(dateInput);
    if (isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('en-GB', { 
      day: '2-digit', 
      month: 'short', 
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '—';
  }
};

export default function ContractDetailsPage() {
  const params = useParams();
  const contractId = (params?.id as string) || '';
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();

  const contractRef = useMemoFirebase(() => {
    if (!db || !contractId) return null;
    return doc(db, 'orders', contractId);
  }, [db, contractId]);

  const { data: contract, isLoading: isContractLoading } = useDoc(contractRef);

  const productsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'products');
  }, [db, user]);

  const { data: products } = useCollection(productsQuery);

  const productionOutputQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return collection(db, 'production_output');
  }, [db, user]);

  const { data: productionOutputs } = useCollection(productionOutputQuery);

  const getStatusDisplay = (status: string) => {
    const s = (status || 'Draft').toLowerCase();

    let badgeClass = "bg-slate-200 text-slate-800";
    if (s === 'confirmed') {
      badgeClass = "bg-yellow-400 text-black";
    } else if (s === 'finished') {
      badgeClass = "bg-blue-600 text-white";
    } else if (s === 'in process' || s === 'in-process') {
      badgeClass = "bg-amber-400 text-black";
    } else if (s === 'cancelled' || s === 'canceled') {
      badgeClass = "bg-rose-500 text-white";
    } else if (s === 'draft') {
      badgeClass = "bg-slate-200 text-slate-800";
    }

    return (
      <span className={cn("inline-flex items-center px-3.5 py-1 rounded-md text-xs font-bold", badgeClass)}>
        {status || 'Draft'}
      </span>
    );
  };

  if (isContractLoading) {
    return (
      <div className="p-8 space-y-6 max-w-7xl mx-auto">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-48 w-full rounded-2xl" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (!contract) {
    return (
      <div className="p-8 flex flex-col items-center justify-center min-h-[60vh] text-center">
        <div className="bg-muted p-6 rounded-full mb-4">
          <FileText className="h-12 w-12 text-muted-foreground opacity-20" />
        </div>
        <h2 className="text-2xl font-bold text-[#101b38]">Contract Not Found</h2>
        <p className="text-muted-foreground mt-2">The contract record you are looking for might have been deleted.</p>
        <Button asChild variant="link" className="mt-4 text-blue-600 font-bold">
          <Link href="/sales/orders">Return to Contracts</Link>
        </Button>
      </div>
    );
  }

  const contractNumber = contract.contractNumber || contract.poNumber || 'Contract';
  const customerName = contract.customerName || contract.customer || '—';
  const productName = contract.productName || contract.product || '—';
  const price = contract.price ?? '—';
  const quantity = Number(contract.quantity) || 0;
  const quantityLoaded = Number(contract.quantityLoaded) || 0;
  const remainingQuantity = contract.remainingQuantity !== undefined 
    ? Number(contract.remainingQuantity) 
    : Math.max(0, quantity - quantityLoaded);
  const progressPercent = quantity > 0 
    ? Math.min(100, Math.round((quantityLoaded / quantity) * 100)) 
    : 0;

  const fulfillment = computeOrderProductionFulfillment(
    {
      id: contractId,
      poNumber: contract.poNumber,
      contractNumber: contract.contractNumber,
      quantity: contract.quantity,
    },
    productionOutputs || []
  );

  return (
    <div className="p-6 md:p-8 space-y-6 animate-in fade-in duration-300 max-w-7xl mx-auto">
      
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={() => router.push('/sales/orders')} 
            className="rounded-lg h-9 w-9 text-slate-500 hover:text-slate-800 hover:bg-slate-100"
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
              <Link href="/profile" className="hover:text-slate-600">Profile</Link>
              <span>/</span>
              <Link href="/sales/orders" className="hover:text-slate-600">Contracts</Link>
              <span>/</span>
              <span className="text-slate-500 font-semibold">{contractNumber}</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-800 tracking-tight mt-0.5">{contractNumber}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {contract.pdfUrl && (
            <Button 
              asChild
              variant="outline"
              className="gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-100 text-xs font-semibold h-10 px-4 rounded-lg"
            >
              <a href={contract.pdfUrl} target="_blank" rel="noreferrer">
                <Download size={15} /> Download PDF
              </a>
            </Button>
          )}

          <Button 
            asChild 
            className="gap-2 bg-[#101b38] hover:bg-[#182346] text-white h-10 px-5 rounded-lg text-xs font-bold shadow-sm transition-all"
          >
            <Link href={`/sales/orders/${contractId}/edit`}>
              <Edit2 size={15} /> Modify Contract
            </Link>
          </Button>
        </div>
      </div>

      {/* Top Metrics Cards matching Screenshot 1 & 2 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <Card className="bg-white border-slate-200/90 shadow-2xs p-4 rounded-xl">
          <span className="text-[11px] font-medium text-slate-500 block">Status</span>
          <div className="mt-2">{getStatusDisplay(contract.status)}</div>
        </Card>

        <Card className="bg-white border-slate-200/90 shadow-2xs p-4 rounded-xl">
          <span className="text-[11px] font-medium text-slate-500 block">Price</span>
          <p className="mt-1 text-lg font-bold text-slate-800">{price}</p>
        </Card>

        <Card className="bg-white border-slate-200/90 shadow-2xs p-4 rounded-xl">
          <span className="text-[11px] font-medium text-slate-500 block">Total Quantity</span>
          <p className="mt-1 text-lg font-bold text-slate-800">{quantity.toLocaleString()}</p>
        </Card>

        <Card className="bg-white border-slate-200/90 shadow-2xs p-4 rounded-xl">
          <span className="text-[11px] font-medium text-slate-500 block">Quantity Loaded</span>
          <p className="mt-1 text-lg font-bold text-blue-600">{quantityLoaded.toLocaleString()}</p>
        </Card>

        <Card className="bg-white border-slate-200/90 shadow-2xs p-4 rounded-xl">
          <span className="text-[11px] font-medium text-slate-500 block">Remaining</span>
          <p className="mt-1 text-lg font-bold text-amber-600">{remainingQuantity.toLocaleString()}</p>
        </Card>

        <Card className="bg-white border-slate-200/90 shadow-2xs p-4 rounded-xl">
          <span className="text-[11px] font-medium text-slate-500 block">Progress</span>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-base font-bold text-slate-800">{progressPercent}%</span>
            <Progress value={progressPercent} className="h-2 flex-1" />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Details */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="border border-slate-200/90 shadow-2xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="bg-slate-50/70 border-b border-slate-200/80 p-5">
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <FileText className="size-4 text-blue-600" /> Contract Details
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Contract Number</span>
                  <p className="font-bold text-slate-800 text-base">{contractNumber}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Customer</span>
                  <p className="font-bold text-slate-800 text-base">{customerName}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Product</span>
                  <p className="font-bold text-slate-800 text-base">{productName}</p>
                </div>
                <div className="space-y-1">
                  <span className="text-xs font-medium text-slate-500">Price</span>
                  <p className="font-bold text-slate-800 text-base">{price}</p>
                </div>
              </div>

              {contract.pdfUrl && (
                <>
                  <Separator className="bg-slate-100" />
                  <div className="flex items-center justify-between p-3.5 bg-slate-50 rounded-lg border border-slate-200/60">
                    <div className="flex items-center gap-2.5">
                      <FileText className="w-5 h-5 text-blue-600" />
                      <div>
                        <p className="text-xs font-semibold text-slate-700">{contract.fileName || 'Contract Document'}</p>
                        <p className="text-[10px] text-slate-400">PDF Document attached to contract</p>
                      </div>
                    </div>
                    <Button asChild size="sm" variant="outline" className="text-xs h-8">
                      <a href={contract.pdfUrl} target="_blank" rel="noreferrer">
                        View / Download
                      </a>
                    </Button>
                  </div>
                </>
              )}

              {/* Legacy Line Items if available */}
              {contract.items && contract.items.length > 0 && (
                <>
                  <Separator className="bg-slate-100" />
                  <div className="space-y-3">
                    <h4 className="text-sm font-bold text-slate-800">
                      Line Items ({contract.items.length})
                    </h4>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                          <tr>
                            <th className="px-3 py-2.5">Pallets</th>
                            <th className="px-3 py-2.5">Product</th>
                            <th className="px-3 py-2.5">Caliber</th>
                            <th className="px-3 py-2.5">Packaging</th>
                            <th className="px-3 py-2.5">Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {contract.items.map((item: any, idx: number) => (
                            <tr key={idx} className="hover:bg-slate-50/50">
                              <td className="px-3 py-2 font-bold">{item.pallets}</td>
                              <td className="px-3 py-2">{item.productName || item.productId}</td>
                              <td className="px-3 py-2">{item.caliber}</td>
                              <td className="px-3 py-2">{item.packagingType}</td>
                              <td className="px-3 py-2 font-semibold">{item.price ? `${item.price}€` : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {/* Live Production Output Fulfillment (Finished Pallets linked by orderPoId) */}
              <Separator className="bg-[#E2E8F0]" />
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#193A7B] flex items-center gap-2">
                      <Package className="size-4 text-[#0284C7]" />
                      Production Output Fulfillment ({fulfillment.producedPallets} Pallets • {fulfillment.producedNetWeight.toFixed(2)} KG)
                    </h4>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Finished pallets linked to this order ({fulfillment.fulfillmentPct}% of target quantity)
                    </p>
                  </div>
                  {fulfillment.finalPallets.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        exportOrderFinalPalletsExcel(
                          contractNumber,
                          customerName,
                          fulfillment.finalPallets
                        )
                      }
                      className="h-8 px-3 rounded-lg border-[#E2E8F0] bg-white text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 cursor-pointer"
                    >
                      <Download className="size-3.5" /> Final Pallets Excel
                    </Button>
                  )}
                </div>

                {fulfillment.finalPallets.length === 0 ? (
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
                    No Finished Production Output pallets linked to this order yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-[#E2E8F0] rounded-xl">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] font-semibold text-[#64748B]">
                        <tr>
                          <th className="px-3 py-2.5">Barcode</th>
                          <th className="px-3 py-2.5">Product</th>
                          <th className="px-3 py-2.5">Calibre</th>
                          <th className="px-3 py-2.5">Station</th>
                          <th className="px-3 py-2.5 text-right">Boxes</th>
                          <th className="px-3 py-2.5 text-right">Net (KG)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]/70 text-[#0F172A]">
                        {fulfillment.finalPallets.map((p, idx) => (
                          <tr key={`${p.productionOutputId}-${idx}`} className="hover:bg-[#F8FAFC]">
                            <td className="px-3 py-2 font-mono font-semibold text-[#193A7B]">
                              <Link
                                href={`/production/output/${p.productionOutputId}`}
                                className="hover:underline"
                              >
                                {p.barcode}
                              </Link>
                            </td>
                            <td className="px-3 py-2">{p.productName}</td>
                            <td className="px-3 py-2 text-[#64748B]">{p.calibre}</td>
                            <td className="px-3 py-2 text-[#64748B]">{p.locationName}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{p.numberOfBoxes}</td>
                            <td className="px-3 py-2 text-right font-semibold text-[#193A7B] tabular-nums">
                              {p.netWeight.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Finalised Pallets Component if PO exists */}
              {contractNumber && <FinalisedPallets poNumber={contractNumber} />}
            </CardContent>
          </Card>
        </div>

        {/* Sidebar Cards */}
        <div className="space-y-6">
          {/* Audit Trail Card */}
          <Card className="border border-slate-200/90 shadow-2xs rounded-xl bg-white overflow-hidden">
            <CardHeader className="bg-slate-50/70 border-b border-slate-200/80 p-4">
              <CardTitle className="text-xs font-bold text-slate-800 flex items-center gap-2">
                <Clock className="size-4 text-slate-500" /> Audit Trail
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Created At</span>
                <span className="font-semibold text-slate-800">{formatDateFull(contract.createdAt)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Created By</span>
                <span className="font-semibold text-slate-800">
                  <UserDisplayName uid={contract.createdBy || ''} fallbackName={contract.createdByDisplayName || 'Admin'} />
                </span>
              </div>
              <Separator className="bg-slate-100 my-1" />
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Updated At</span>
                <span className="font-semibold text-slate-800">{formatDateFull(contract.updatedAt)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Updated By</span>
                <span className="font-semibold text-slate-800">
                  <UserDisplayName uid={contract.updatedBy || ''} fallbackName={contract.updatedByDisplayName || 'Admin'} />
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
