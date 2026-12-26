'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { deleteDoc, doc, onSnapshot } from '@/firebase/firestore-override';
import { useFirestore } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Building2,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit,
  ExternalLink,
  FileText,
  Hash,
  MapPin,
  Scale,
  ShieldCheck,
  Tag,
  Trash2,
  UserCheck,
  Wheat,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface Certificate {
  fileName: string;
  fileUrl: string;
  fileType: string;
  fileExtension?: string;
  expiryDate: string;
  note?: string;
}

interface MainFarm {
  id: string;
  name: string;
  farmTag?: string;
  locationTag?: string;
  ggnNumber: string;
  gpsLocation: string;
  farmSize: number;
  estimatedCrops: number;
  farmCodification: string;
  certificates: Certificate[];
  createdAt: any;
  createdBy: string;
  createdByDisplayName?: string;
}

export default function ViewMainFarmPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const db = useFirestore();
  const { toast } = useToast();

  const [data, setData] = useState<MainFarm | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const farmId = params?.id;

  useEffect(() => {
    if (!db || !farmId) return;

    const unsubscribe = onSnapshot(
      doc(db, 'main_farms', farmId),
      (docSnap) => {
        if (docSnap.exists()) {
          setData({ id: docSnap.id, ...docSnap.data() } as MainFarm);
          setError(null);
        } else {
          setError('Main farm not found.');
        }
        setLoading(false);
      },
      (err) => {
        console.warn('Error fetching main farm:', err?.message || err);
        setError('Failed to fetch farm data.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [db, farmId]);

  const handleDownload = (url: string, fileName: string) => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'certificate.pdf';
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const copyGGN = (val: string) => {
    if (!val || val === '-') return;
    navigator.clipboard.writeText(val);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: 'Copied', description: 'GGN Number copied to clipboard.' });
  };

  const handleDelete = async () => {
    if (!db || !farmId) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'main_farms', farmId));
      toast({
        title: 'Farm Deleted',
        description: `"${data?.name || 'Main Farm'}" was removed.`,
      });
      router.push('/quality/main-farms');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete farm.',
      });
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 space-y-6 max-w-6xl mx-auto">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-12 max-w-md mx-auto text-center space-y-4 bg-white rounded-2xl border border-slate-200/80 shadow-sm mt-12">
        <Building2 className="size-12 text-slate-300 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900">{error || 'Farm not found.'}</h2>
        <Button
          onClick={() => router.push('/quality/main-farms')}
          variant="outline"
          className="rounded-xl"
        >
          Back to Main Farms
        </Button>
      </div>
    );
  }

  const hasCoordinates =
    Boolean(data.gpsLocation && data.gpsLocation !== '-' && data.gpsLocation.includes(','));

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/quality/main-farms')}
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
              <Link
                href="/quality/main-farms"
                className="hover:text-[#193A7B] transition-colors"
              >
                Main Farms
              </Link>
              <ChevronRight className="size-3" />
              <span className="text-[#0284C7]">View Details</span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl md:text-3xl font-bold text-[#193A7B] tracking-tight">
                {data.name}
              </h1>
              {data.farmCodification && data.farmCodification !== '-' && (
                <Badge
                  variant="outline"
                  className="bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/20 text-[11px] font-bold uppercase"
                >
                  {data.farmCodification}
                </Badge>
              )}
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
            onClick={() => router.push(`/quality/main-farms/${data.id}/edit`)}
            className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2"
          >
            <Edit className="size-3.5" /> Edit Farm
          </Button>
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Farm Size"
          value={`${Number(data.farmSize || 0).toLocaleString()} Ha`}
          icon={<Scale className="size-5 text-[#193A7B]" />}
          iconBg="bg-[#193A7B]/10"
        />
        <StatCard
          label="Estimated Crops"
          value={`${Number(data.estimatedCrops || 0).toLocaleString()} T`}
          icon={<Wheat className="size-5 text-emerald-600" />}
          iconBg="bg-emerald-500/10"
        />
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white">
          <CardContent className="p-5 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                GGN Number
              </p>
              <div className="flex items-center gap-1.5">
                <p className="text-lg font-bold text-[#193A7B] tabular-nums truncate">
                  {data.ggnNumber || '—'}
                </p>
                {data.ggnNumber && data.ggnNumber !== '-' && (
                  <button
                    type="button"
                    onClick={() => copyGGN(data.ggnNumber)}
                    className="p-1 rounded-md text-slate-400 hover:text-[#0284C7] hover:bg-slate-100"
                    title="Copy GGN"
                  >
                    {copied ? (
                      <Check className="size-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="size-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
            <div className="h-10 w-10 shrink-0 rounded-xl bg-[#0284C7]/10 text-[#0284C7] flex items-center justify-center">
              <Hash className="size-5" />
            </div>
          </CardContent>
        </Card>
        <StatCard
          label="Certificates"
          value={`${data.certificates?.length || 0} Docs`}
          icon={<ShieldCheck className="size-5 text-amber-600" />}
          iconBg="bg-amber-500/10"
        />
      </div>

      {/* Location & Metadata */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 border border-slate-200/80 shadow-sm rounded-2xl bg-white">
          <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/60">
            <CardTitle className="text-sm font-bold text-[#193A7B] flex items-center gap-2">
              <MapPin className="size-4 text-[#0284C7]" /> Location &amp; Registration
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                GPS Coordinates
              </p>
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-slate-800">
                  {data.gpsLocation || '—'}
                </p>
                {hasCoordinates && (
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(data.gpsLocation)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] hover:underline"
                  >
                    Map <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Tag className="size-3.5" /> Farm Codification
              </p>
              <p className="text-sm font-semibold text-slate-800 uppercase">
                {data.farmCodification || '—'}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Tag className="size-3.5" /> Farm Tag
              </p>
              <p className="text-sm font-semibold text-[#193A7B] uppercase">
                {data.farmTag || '—'}
              </p>
            </div>

            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Tag className="size-3.5" /> Location Tag
              </p>
              <p className="text-sm font-semibold text-[#0284C7] uppercase">
                {data.locationTag || '—'}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white">
          <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/60">
            <CardTitle className="text-sm font-bold text-[#193A7B] flex items-center gap-2">
              <UserCheck className="size-4 text-[#0284C7]" /> Registered By
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6 space-y-2">
            <p className="text-sm font-bold text-slate-800">
              {data.createdByDisplayName || data.createdBy || 'System'}
            </p>
            {data.createdAt?.seconds && (
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Calendar className="size-3.5 text-slate-400" />
                {new Date(data.createdAt.seconds * 1000).toLocaleDateString()}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Certificates Table */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="px-6 py-4 border-b border-slate-100 bg-slate-50/60 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-sm font-bold text-[#193A7B] flex items-center gap-2">
              <ShieldCheck className="size-4 text-emerald-600" /> Compliance Certificates
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Active quality and audit certifications attached to this farm.
            </CardDescription>
          </div>
          <Badge variant="secondary" className="bg-slate-100 text-[#193A7B] font-bold">
            {data.certificates?.length || 0} Documents
          </Badge>
        </CardHeader>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50/80 border-b border-slate-200/80">
              <TableRow className="hover:bg-transparent border-none">
                <TableHead className="px-6 py-3 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Document Name
                </TableHead>
                <TableHead className="px-4 py-3 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Type
                </TableHead>
                <TableHead className="px-4 py-3 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Expiry Date
                </TableHead>
                <TableHead className="px-4 py-3 font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Note
                </TableHead>
                <TableHead className="px-6 py-3 text-right font-semibold text-[11px] uppercase tracking-wider text-slate-500">
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!data.certificates || data.certificates.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="h-36 text-center text-xs text-slate-400">
                    No certificates attached to this farm yet.
                  </TableCell>
                </TableRow>
              ) : (
                data.certificates.map((cert, idx) => (
                  <TableRow
                    key={idx}
                    className="border-b border-slate-100 last:border-0 hover:bg-slate-50/80"
                  >
                    <TableCell className="px-6 py-3.5 font-semibold text-sm text-slate-800">
                      <div className="flex items-center gap-2.5">
                        <FileText className="size-4 text-[#0284C7] shrink-0" />
                        <span>{cert.fileName || 'Certificate'}</span>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-3.5">
                      <Badge
                        variant="outline"
                        className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[11px]"
                      >
                        {cert.fileType || 'Document'}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-xs font-medium text-slate-600 tabular-nums">
                      {cert.expiryDate || '—'}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-xs text-slate-500 max-w-xs truncate">
                      {cert.note || '—'}
                    </TableCell>
                    <TableCell className="px-6 py-3.5 text-right">
                      {cert.fileUrl ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleDownload(cert.fileUrl, cert.fileName)}
                          className="h-8 px-3 rounded-lg text-xs font-semibold gap-1.5"
                        >
                          <Download className="size-3.5" /> Download
                        </Button>
                      ) : (
                        <span className="text-xs text-slate-400">No file</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Main Farm?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete{' '}
              <span className="font-semibold text-slate-800">{data.name}</span>? This action
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleting}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white"
            >
              {deleting ? 'Deleting...' : 'Delete Farm'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
  iconBg,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  iconBg: string;
}) {
  return (
    <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white">
      <CardContent className="p-5 flex items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {label}
          </p>
          <p className="text-xl font-bold text-[#193A7B] tabular-nums truncate">{value}</p>
        </div>
        <div
          className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center ${iconBg}`}
        >
          {icon}
        </div>
      </CardContent>
    </Card>
  );
}
