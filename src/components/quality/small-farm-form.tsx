'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  updateDoc,
} from '@/firebase/firestore-override';
import { useFirestore, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Save,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

const smallFarmSchema = z.object({
  name: z.string().min(2, 'Farm name is required'),
  farmerName: z.string().min(2, 'Farmer name is required'),
  region: z.string().min(2, 'Region is required'),
  phone: z.string().min(5, 'Phone number is required'),
  ggnNumber: z.string().min(2, 'GGN Number is required'),
  gpsLocation: z.string().optional().default(''),
  farmCodification: z.string().min(2, 'Farm codification is required'),
});

type SmallFarmFormValues = z.infer<typeof smallFarmSchema>;

interface SmallFarmFormProps {
  mode: 'add' | 'edit';
  farmId?: string;
}

export function SmallFarmForm({ mode, farmId }: SmallFarmFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(mode === 'edit');

  const form = useForm<SmallFarmFormValues>({
    resolver: zodResolver(smallFarmSchema),
    defaultValues: {
      name: '',
      farmerName: '',
      region: '',
      phone: '',
      ggnNumber: '',
      gpsLocation: '',
      farmCodification: '',
    },
  });

  useEffect(() => {
    if (mode !== 'edit' || !db || !farmId) return;

    let active = true;
    const fetchFarm = async () => {
      setFetching(true);
      try {
        const snap = await getDoc(doc(db, 'small_farms', farmId));
        if (!active) return;

        if (snap.exists()) {
          const data = snap.data();
          form.reset({
            name: data.name || '',
            farmerName: data.farmerName || '',
            region: data.region || '',
            phone: data.phone || '',
            ggnNumber: data.ggnNumber || '',
            gpsLocation: data.gpsLocation || '',
            farmCodification: data.farmCodification || '',
          });
        } else {
          toast({
            variant: 'destructive',
            title: 'Not Found',
            description: 'Small farm record could not be found.',
          });
          router.push('/quality/small-farms');
        }
      } catch (err: any) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: err?.message || 'Failed to load small farm details.',
        });
      } finally {
        if (active) setFetching(false);
      }
    };

    fetchFarm();
    return () => {
      active = false;
    };
  }, [mode, db, farmId, form, router, toast]);

  const onSubmit = async (values: SmallFarmFormValues) => {
    if (!db || !user) {
      toast({
        variant: 'destructive',
        title: 'Authentication Required',
        description: 'Please sign in to save producer details.',
      });
      return;
    }

    setLoading(true);
    try {
      const displayName = user.displayName || user.email || 'Unknown User';

      if (mode === 'edit' && farmId) {
        await updateDoc(doc(db, 'small_farms', farmId), {
          ...values,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
          updatedByDisplayName: displayName,
        });
        toast({
          title: 'Producer Updated',
          description: `Changes to "${values.name}" have been saved.`,
        });
        router.push(`/quality/small-farms/${farmId}`);
      } else {
        await addDoc(collection(db, 'small_farms'), {
          ...values,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
          createdByDisplayName: displayName,
        });
        toast({
          title: 'Producer Registered',
          description: 'Small farm has been created successfully.',
        });
        router.push('/quality/small-farms');
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error?.message || 'Failed to save small farm.',
      });
    } finally {
      setLoading(false);
    }
  };

  if (fetching) {
    return (
      <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-12 w-72 rounded-xl" />
        <Skeleton className="h-[440px] w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6 animate-in fade-in duration-300">
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
        {/* Top Action Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => router.back()}
              className="h-10 w-10 rounded-xl border-slate-200 bg-white text-slate-600 hover:text-[#193A7B] hover:bg-slate-50 shrink-0"
              aria-label="Go back"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <div>
              <nav
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-0.5"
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
                <span className="text-[#0284C7]">
                  {mode === 'edit' ? 'Edit Small Farm' : 'Add Small Farm'}
                </span>
              </nav>
              <h1 className="text-2xl font-bold text-[#193A7B] tracking-tight">
                {mode === 'edit' ? 'Edit Small Farm' : 'Register Small Farm'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.back()}
              className="h-10 px-4 rounded-xl border-slate-200 bg-white text-slate-600 font-semibold text-xs hover:bg-slate-50"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading}
              className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2"
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="size-4" />
                  <span>{mode === 'edit' ? 'Save Changes' : 'Register Producer'}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Unified Card */}
        <Card className="border border-slate-200/80 shadow-sm rounded-2xl bg-white overflow-hidden">
          <CardContent className="p-6 md:p-8 space-y-8">
            {/* Section 1 */}
            <section className="space-y-5">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#193A7B] text-white text-xs font-bold">
                  1
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Producer &amp; Farm Identity
                  </h2>
                  <p className="text-xs text-slate-500">
                    Farm name, producer contact person, region, and phone number.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="text-xs font-semibold text-slate-700">
                    Farm Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="name"
                    {...form.register('name')}
                    error={!!form.formState.errors.name}
                    placeholder="e.g. Green Valley"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.name?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="farmerName" className="text-xs font-semibold text-slate-700">
                    Farmer Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="farmerName"
                    {...form.register('farmerName')}
                    error={!!form.formState.errors.farmerName}
                    placeholder="Full name"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.farmerName?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="region" className="text-xs font-semibold text-slate-700">
                    Region <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="region"
                    {...form.register('region')}
                    error={!!form.formState.errors.region}
                    placeholder="Region / Area"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.region?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs font-semibold text-slate-700">
                    Phone Number <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="phone"
                    {...form.register('phone')}
                    error={!!form.formState.errors.phone}
                    placeholder="+212 600-000000"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20 tabular-nums"
                  />
                  <FieldError message={form.formState.errors.phone?.message} />
                </div>
              </div>
            </section>

            {/* Section 2 */}
            <section className="space-y-5">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0284C7] text-white text-xs font-bold">
                  2
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Compliance &amp; Geolocation
                  </h2>
                  <p className="text-xs text-slate-500">
                    GGN certification number, farm codification, and optional GPS coordinates.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="space-y-1.5">
                  <Label htmlFor="ggnNumber" className="text-xs font-semibold text-slate-700">
                    GGN Number <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="ggnNumber"
                    {...form.register('ggnNumber')}
                    error={!!form.formState.errors.ggnNumber}
                    placeholder="e.g. 4050373881920"
                    className="h-10 rounded-xl border-slate-200 bg-white tabular-nums focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.ggnNumber?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="farmCodification"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Farm Codification <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="farmCodification"
                    {...form.register('farmCodification')}
                    error={!!form.formState.errors.farmCodification}
                    placeholder="e.g. SF-01"
                    className="h-10 rounded-xl border-slate-200 bg-white uppercase focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.farmCodification?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="gpsLocation" className="text-xs font-semibold text-slate-700">
                    GPS Location
                  </Label>
                  <Input
                    id="gpsLocation"
                    {...form.register('gpsLocation')}
                    placeholder="e.g. 30.4278, -9.5981"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                </div>
              </div>
            </section>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
