'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { deleteDoc, doc, onSnapshot } from '@/firebase/firestore-override';
import { useFirestore } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
  Banknote,
  Beaker,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit,
  Factory,
  FileText,
  Info,
  MapPin,
  ShieldCheck,
  Sprout,
  Trash2,
} from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';

interface LabAnalysis {
  id: string;
  analysisName: string;
  labName: string;
  rmLotOrFarm: string;
  productName: string;
  productType?: string;
  farmName: string;
  processingLineName: string;
  date: string;
  price: string | number;
  currency?: string;
  note?: string;
  fileUrl?: string;
  fileName?: string;
  createdAt: any;
  createdByEmail?: string;
  createdByDisplayName?: string;
  updatedByEmail?: string;
  updatedByDisplayName?: string;
}

export default function ViewLabAnalysisPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const db = useFirestore();
  const { toast } = useToast();

  const [data, setData] = useState<LabAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const analysisId = params?.id;

  useEffect(() => {
    if (!db || !analysisId) return;

    const docRef = doc(db, 'lab_analysis', analysisId);
    const unsubscribe = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          setData({ id: docSnap.id, ...docSnap.data() } as LabAnalysis);
          setError(null);
        } else {
          setError('Analysis record not found.');
        }
        setLoading(false);
      },
      (err) => {
        console.warn('Error fetching lab analysis:', err?.message || err);
        setError('Failed to fetch analysis data.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [db, analysisId]);

  const handleDelete = async () => {
    if (!db || !analysisId) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'lab_analysis', analysisId));
      toast({
        title: 'Analysis Deleted',
        description: `"${data?.analysisName || 'Lab Analysis'}" was removed.`,
      });
      router.push('/quality/lab');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete lab analysis.',
      });
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-8 w-64" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Skeleton className="lg:col-span-2 h-[380px] rounded-2xl" />
          <Skeleton className="h-[380px] rounded-2xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4 p-6">
        <div className="h-14 w-14 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center">
          <Info className="size-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-800">
          {error || 'Something went wrong'}
        </h2>
        <Button
          onClick={() => router.push('/quality/lab')}
          variant="outline"
          className="rounded-xl border-slate-200"
        >
          Back to Lab Analyses
        </Button>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/quality/lab')}
            className="h-10 w-10 mt-0.5 rounded-xl border-slate-200 bg-white text-slate-600 hover:text-[#193A7B] hover:bg-slate-50 shrink-0"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div>
            <nav
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
              aria-label="Breadcrumb"
            >
              <span>Quality</span>
              <ChevronRight className="size-3" />
              <Link href="/quality/lab" className="hover:text-[#193A7B] transition-colors">
                Lab Analysis
              </Link>
              <ChevronRight className="size-3" />
              <span className="text-[#0284C7]">View Details</span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl md:text-3xl font-bold text-[#193A7B] tracking-tight">
                {data.analysisName}
              </h1>
              <Badge
                variant="outline"
                className="bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/20 text-[11px] font-semibold"
              >
                {data.productType || 'Finished Product'}
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleteOpen(true)}
            className="h-10 px-4 rounded-xl border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 font-semibold text-xs gap-2"
          >
            <Trash2 className="size-3.5" /> Delete
          </Button>
          <Button
            type="button"
            onClick={() => router.push(`/quality/lab/${data.id}/edit`)}
            className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2"
          >
            <Edit className="size-3.5" /> Edit Analysis
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns */}
        <div className="lg:col-span-2 space-y-6">
          <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
            <CardHeader className="px-6 py-5 border-b border-slate-100 bg-slate-50/60">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-[#193A7B]/10 text-[#193A7B] flex items-center justify-center">
                  <Beaker className="size-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-bold text-[#193A7B]">
                    Analysis Overview
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Laboratory specifications, product traceability, and billing.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <DataField
                  label="Laboratory"
                  value={data.labName}
                  icon={<Beaker className="size-3.5 text-[#193A7B]" />}
                />
                <DataField
                  label="Analysis Date"
                  value={data.date}
                  icon={<Calendar className="size-3.5 text-[#0284C7]" />}
                />
                <DataField
                  label="RM Lot or Farm"
                  value={data.rmLotOrFarm}
                  icon={<MapPin className="size-3.5 text-[#193A7B]" />}
                />
                <DataField
                  label="Product"
                  value={data.productName}
                  icon={<ShieldCheck className="size-3.5 text-emerald-600" />}
                />
                <DataField
                  label="Main Farm"
                  value={data.farmName}
                  icon={<Sprout className="size-3.5 text-emerald-600" />}
                />
                <DataField
                  label="Processing Line"
                  value={data.processingLineName}
                  icon={<Factory className="size-3.5 text-[#193A7B]" />}
                />
                <DataField
                  label="Cost (Price)"
                  value={`${Number(data.price || 0).toLocaleString()} ${data.currency || 'MAD'}`}
                  icon={<Banknote className="size-3.5 text-[#0284C7]" />}
                  highlight
                />
                <DataField
                  label="Product Type"
                  value={data.productType || 'Finished Product'}
                  icon={<Info className="size-3.5 text-slate-500" />}
                />
              </div>

              {data.note && (
                <div className="mt-6 pt-5 border-t border-slate-100">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Remarks &amp; Notes
                  </p>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                    {data.note}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Tracking Info */}
          <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white">
            <CardContent className="p-4 px-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
                  <Clock className="size-4" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Audit Trail
                  </p>
                  <p className="text-xs text-slate-600 font-medium">
                    Created by{' '}
                    <span className="font-bold text-slate-800">
                      {data.createdByDisplayName ||
                        data.createdByEmail?.split('@')[0] ||
                        'System'}
                    </span>
                    {data.createdAt?.seconds &&
                      ` • ${new Date(data.createdAt.seconds * 1000).toLocaleString()}`}
                  </p>
                </div>
              </div>
              {data.updatedByDisplayName && (
                <span className="text-xs text-slate-400">
                  Last updated by {data.updatedByDisplayName}
                </span>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Report File */}
        <div>
          <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white h-full flex flex-col overflow-hidden">
            <CardHeader className="px-6 py-5 border-b border-slate-100 bg-slate-50/60">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-[#0284C7]/10 text-[#0284C7] flex items-center justify-center">
                  <FileText className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-sm font-bold text-[#193A7B]">
                    Report File
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500">
                    Official lab certificate or attachment.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-6 flex-1 flex flex-col items-center justify-center text-center space-y-5">
              {data.fileUrl ? (
                <>
                  <div className="h-20 w-20 rounded-2xl bg-[#0284C7]/10 text-[#0284C7] flex items-center justify-center border border-[#0284C7]/20">
                    <FileText className="size-10" />
                  </div>
                  <div className="space-y-1 max-w-full">
                    <h3 className="font-bold text-slate-800 text-sm truncate max-w-[240px]">
                      {data.fileName || 'analysis_report.pdf'}
                    </h3>
                    <p className="text-xs text-slate-400">Official Lab Documentation</p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => window.open(data.fileUrl, '_blank')}
                    className="w-full h-10 rounded-xl bg-[#0284C7] hover:bg-[#0284C7]/90 text-white font-semibold text-xs gap-2 shadow-sm"
                  >
                    <Download className="size-4" /> Download / View Report
                  </Button>
                </>
              ) : (
                <>
                  <div className="h-20 w-20 rounded-2xl bg-slate-100 text-slate-300 flex items-center justify-center">
                    <FileText className="size-10" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-semibold text-slate-600 text-sm">
                      No File Attached
                    </h3>
                    <p className="text-xs text-slate-400">
                      No lab report document was uploaded for this analysis.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => router.push(`/quality/lab/${data.id}/edit`)}
                    className="h-9 px-4 rounded-xl border-slate-200 text-xs font-semibold gap-1.5"
                  >
                    <Edit className="size-3.5" /> Attach via Edit
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Delete Confirmation */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Lab Analysis?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{' '}
              <span className="font-semibold text-slate-800">{data.analysisName}</span>?
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white"
            >
              {deleting ? 'Deleting...' : 'Delete Analysis'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DataField({
  label,
  value,
  icon,
  highlight,
}: {
  label: string;
  value?: string | number;
  icon: React.ReactNode;
  highlight?: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        {icon}
        <span>{label}</span>
      </div>
      <p
        className={
          highlight
            ? 'text-lg font-bold text-[#193A7B] tabular-nums'
            : 'text-sm font-semibold text-slate-800'
        }
      >
        {value || '—'}
      </p>
    </div>
  );
}
