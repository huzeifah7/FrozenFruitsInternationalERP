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
import { Skeleton } from '@/components/ui/skeleton';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit,
  ExternalLink,
  FileCode,
  Hash,
  Info,
  Map,
  MapPin,
  Phone,
  Sprout,
  Trash2,
  User,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface SmallFarm {
  id: string;
  name: string;
  farmerName: string;
  region: string;
  phone: string;
  ggnNumber: string;
  gpsLocation?: string;
  farmCodification: string;
  createdAt: any;
  createdBy: string;
  createdByDisplayName?: string;
  updatedByDisplayName?: string;
}

export default function ViewSmallFarmPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const db = useFirestore();
  const { toast } = useToast();

  const [data, setData] = useState<SmallFarm | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const farmId = params?.id;

  useEffect(() => {
    if (!db || !farmId) return;

    const unsubscribe = onSnapshot(
      doc(db, 'small_farms', farmId),
      (docSnap) => {
        if (docSnap.exists()) {
          setData({ id: docSnap.id, ...docSnap.data() } as SmallFarm);
          setError(null);
        } else {
          setError('Small farm not found.');
        }
        setLoading(false);
      },
      (err) => {
        console.warn('Error fetching small farm:', err?.message || err);
        setError('Failed to fetch small farm data.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [db, farmId]);

  const handleDelete = async () => {
    if (!db || !farmId) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'small_farms', farmId));
      toast({
        title: 'Producer Deleted',
        description: `"${data?.name || 'Small Farm'}" was removed.`,
      });
      router.push('/quality/small-farms');
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: err?.message || 'Could not delete small farm.',
      });
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-12 max-w-md mx-auto text-center space-y-4 bg-white rounded-2xl border border-slate-200/80 shadow-sm mt-12">
        <Info className="size-12 text-slate-300 mx-auto" />
        <h2 className="text-xl font-bold text-slate-900">{error || 'Small farm not found.'}</h2>
        <Button
          onClick={() => router.push('/quality/small-farms')}
          variant="outline"
          className="rounded-xl"
        >
          Back to Small Farms
        </Button>
      </div>
    );
  }

  const hasCoordinates = Boolean(data.gpsLocation && data.gpsLocation.includes(','));

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/quality/small-farms')}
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
                href="/quality/small-farms"
                className="hover:text-[#193A7B] transition-colors"
              >
                Small Farms
              </Link>
              <ChevronRight className="size-3" />
              <span className="text-[#0284C7]">View Details</span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl md:text-3xl font-bold text-[#193A7B] tracking-tight">
                {data.name}
              </h1>
              {data.farmCodification && (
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
            onClick={() => router.push(`/quality/small-farms/${data.id}/edit`)}
            className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2"
          >
            <Edit className="size-3.5" /> Edit Producer
          </Button>
        </div>
      </div>

      {/* Producer Details Card */}
      <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
        <CardHeader className="px-6 py-5 border-b border-slate-100 bg-slate-50/60">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#193A7B]/10 text-[#193A7B] flex items-center justify-center">
              <Sprout className="size-5" />
            </div>
            <div>
              <CardTitle className="text-base font-bold text-[#193A7B]">
                Producer Overview
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Contact information, regional zone, and GGN certification.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          <DetailItem
            label="Farmer Name"
            value={data.farmerName}
            icon={<User className="size-3.5 text-[#193A7B]" />}
          />
          <DetailItem
            label="Phone Number"
            value={data.phone}
            icon={<Phone className="size-3.5 text-[#0284C7]" />}
          />
          <DetailItem
            label="Region"
            value={data.region}
            icon={<Map className="size-3.5 text-emerald-600" />}
          />
          <DetailItem
            label="GGN Number"
            value={data.ggnNumber}
            icon={<Hash className="size-3.5 text-[#193A7B]" />}
          />
          <DetailItem
            label="Codification"
            value={data.farmCodification}
            icon={<FileCode className="size-3.5 text-[#0284C7]" />}
          />
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <MapPin className="size-3.5 text-[#193A7B]" />
              <span>GPS Location</span>
            </div>
            <div className="flex items-center gap-2">
              <p className="text-sm font-semibold text-slate-800">
                {data.gpsLocation || '—'}
              </p>
              {hasCoordinates && (
                <a
                  href={`https://maps.google.com/?q=${encodeURIComponent(data.gpsLocation || '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0284C7] hover:underline"
                >
                  Map <ExternalLink className="size-3" />
                </a>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Trail */}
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
                Registered by{' '}
                <span className="font-bold text-slate-800">
                  {data.createdByDisplayName || data.createdBy || 'System'}
                </span>
                {data.createdAt?.seconds &&
                  ` • ${new Date(data.createdAt.seconds * 1000).toLocaleDateString()}`}
              </p>
            </div>
          </div>
          {data.updatedByDisplayName && (
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <Calendar className="size-3.5" /> Last updated by {data.updatedByDisplayName}
            </span>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Small Farm?</AlertDialogTitle>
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
              {deleting ? 'Deleting...' : 'Delete Producer'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function DetailItem({
  label,
  value,
  icon,
}: {
  label: string;
  value?: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        {icon}
        <span>{label}</span>
      </div>
      <p className="text-sm font-semibold text-slate-800">{value || '—'}</p>
    </div>
  );
}
