'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useFieldArray, useForm } from 'react-hook-form';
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
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { useFirestore, useStorage, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

const certificateSchema = z.object({
  fileName: z.string().optional().default(''),
  fileUrl: z.string().optional().default(''),
  fileType: z.string().optional().default('Global GAP'),
  fileExtension: z.string().optional().default(''),
  expiryDate: z.string().optional().default(''),
  note: z.string().optional().default(''),
});

const mainFarmSchema = z.object({
  name: z.string().min(1, 'Farm name is required'),
  farmTag: z.string().max(10, 'Farm tag must be 10 chars or less').optional().default(''),
  locationTag: z.string().max(10, 'Location tag must be 10 chars or less').optional().default(''),
  gpsLocation: z.string().optional().default(''),
  ggnNumber: z.string().optional().default(''),
  farmSize: z.coerce.number().optional().default(0),
  estimatedCrops: z.coerce.number().optional().default(0),
  farmCodification: z.string().optional().default(''),
  certificates: z.array(certificateSchema).default([]),
});

type MainFarmFormValues = z.infer<typeof mainFarmSchema>;

interface MainFarmFormProps {
  mode: 'add' | 'edit';
  farmId?: string;
}

const CERTIFICATE_TYPES = [
  'Global GAP',
  'GRASP',
  'SPRING',
  'Organic',
  'SMETA',
  'BRC',
  'COC',
  'Certificate of Conformity',
  'Other document',
];

export function MainFarmForm({ mode, farmId }: MainFarmFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const storage = useStorage();
  const { user } = useUser();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(mode === 'edit');
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);

  const form = useForm<MainFarmFormValues>({
    resolver: zodResolver(mainFarmSchema),
    defaultValues: {
      name: '',
      farmTag: '',
      locationTag: '',
      gpsLocation: '',
      ggnNumber: '',
      farmSize: undefined,
      estimatedCrops: undefined,
      farmCodification: '',
      certificates: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'certificates',
  });

  useEffect(() => {
    if (mode !== 'edit' || !db || !farmId) return;

    let active = true;
    const fetchFarm = async () => {
      setFetching(true);
      try {
        const snap = await getDoc(doc(db, 'main_farms', farmId));
        if (!active) return;

        if (snap.exists()) {
          const data = snap.data();
          form.reset({
            name: data.name || '',
            farmTag: data.farmTag === '-' ? '' : data.farmTag || '',
            locationTag: data.locationTag === '-' ? '' : data.locationTag || '',
            gpsLocation: data.gpsLocation === '-' ? '' : data.gpsLocation || '',
            ggnNumber: data.ggnNumber === '-' ? '' : data.ggnNumber || '',
            farmSize: data.farmSize || undefined,
            estimatedCrops: data.estimatedCrops || undefined,
            farmCodification:
              data.farmCodification === '-' ? '' : data.farmCodification || '',
            certificates: data.certificates || [],
          });
        } else {
          toast({
            variant: 'destructive',
            title: 'Not Found',
            description: 'Main farm document could not be located.',
          });
          router.push('/quality/main-farms');
        }
      } catch (e: any) {
        toast({
          variant: 'destructive',
          title: 'Fetch Error',
          description: e.message || 'Failed to load farm details.',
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

  const uploadFile = async (file: File, index: number) => {
    setUploadingIndex(index);
    try {
      const ext = file.name.split('.').pop() || '';
      const baseName = file.name.substring(0, file.name.lastIndexOf('.')) || file.name;

      let downloadUrl = '';
      if (storage) {
        try {
          const path = `main_farms/certificates/${Date.now()}_${file.name}`;
          const fileRef = ref(storage, path);
          downloadUrl = await Promise.race([
            uploadBytes(fileRef, file).then((res) => getDownloadURL(res.ref)),
            new Promise<string>((_, reject) =>
              setTimeout(() => reject(new Error('Upload timeout')), 10000)
            ),
          ]);
        } catch (storageErr) {
          console.warn('Storage upload failed, falling back to data URL:', storageErr);
        }
      }

      if (!downloadUrl) {
        downloadUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string) || '');
          reader.readAsDataURL(file);
        });
      }

      form.setValue(`certificates.${index}.fileUrl`, downloadUrl);
      form.setValue(`certificates.${index}.fileExtension`, ext);

      if (!form.getValues(`certificates.${index}.fileName`)) {
        form.setValue(`certificates.${index}.fileName`, baseName);
      }

      toast({
        title: 'File Attached',
        description: `Successfully attached ${file.name}`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Upload Error',
        description: error.message || 'Failed to process file.',
      });
    } finally {
      setUploadingIndex(null);
    }
  };

  const onSubmit = async (values: MainFarmFormValues) => {
    if (!db || !user) {
      toast({
        variant: 'destructive',
        title: 'Authentication Required',
        description: 'Please sign in to save farm details.',
      });
      return;
    }

    setLoading(true);
    try {
      const cleanCertificates = (values.certificates || []).filter(
        (c) => c.fileName || c.fileUrl || c.fileType || c.expiryDate || c.note
      );

      const displayName = user.displayName || user.email || 'User';

      const normalizedFarmTag = (values.farmTag || '').trim().toUpperCase();
      const normalizedLocationTag = (values.locationTag || '').trim().toUpperCase();
      const payload = {
        name: values.name,
        farmTag: normalizedFarmTag,
        locationTag: normalizedLocationTag,
        gpsLocation: values.gpsLocation || '-',
        ggnNumber: values.ggnNumber || '-',
        farmSize: Number(values.farmSize) || 0,
        estimatedCrops: Number(values.estimatedCrops) || 0,
        farmCodification: values.farmCodification || normalizedFarmTag || '-',
        certificates: cleanCertificates,
      };

      if (mode === 'edit' && farmId) {
        await updateDoc(doc(db, 'main_farms', farmId), {
          ...payload,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
          updatedByDisplayName: displayName,
        });
        toast({
          title: 'Farm Updated',
          description: `Changes to "${values.name}" have been saved.`,
        });
        router.push(`/quality/main-farms/${farmId}`);
      } else {
        await addDoc(collection(db, 'main_farms'), {
          ...payload,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
          createdByDisplayName: displayName,
          updatedBy: '',
          updatedByDisplayName: '',
        });
        toast({
          title: 'Farm Registered',
          description: `Farm "${values.name}" has been added.`,
        });
        router.push('/quality/main-farms');
      }
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: error.message || 'An unexpected error occurred.',
      });
    } finally {
      setLoading(false);
    }
  };

  if (fetching) {
    return (
      <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-12 w-72 rounded-xl" />
        <Skeleton className="h-[520px] w-full rounded-2xl" />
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
                  href="/quality/main-farms"
                  className="hover:text-[#193A7B] transition-colors"
                >
                  Main Farms
                </Link>
                <ChevronRight className="size-3" />
                <span className="text-[#0284C7]">
                  {mode === 'edit' ? 'Edit Main Farm' : 'Add Main Farm'}
                </span>
              </nav>
              <h1 className="text-2xl font-bold text-[#193A7B] tracking-tight">
                {mode === 'edit' ? 'Edit Main Farm' : 'Register Main Farm'}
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
                  <span>{mode === 'edit' ? 'Save Changes' : 'Register Farm'}</span>
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Main Card */}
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
                    Farm Identity &amp; Location
                  </h2>
                  <p className="text-xs text-slate-500">
                    Primary farm name, GGN compliance ID, and GPS coordinates.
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
                    placeholder="e.g. Domaine Atlas Nord"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.name?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ggnNumber" className="text-xs font-semibold text-slate-700">
                    GGN Number
                  </Label>
                  <Input
                    id="ggnNumber"
                    {...form.register('ggnNumber')}
                    placeholder="e.g. 4050373881920"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20 tabular-nums"
                  />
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

                <div className="space-y-1.5">
                  <Label
                    htmlFor="farmTag"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Farm Tag
                  </Label>
                  <Input
                    id="farmTag"
                    {...form.register('farmTag')}
                    error={!!form.formState.errors.farmTag}
                    placeholder="e.g. A01"
                    className="h-10 rounded-xl border-slate-200 bg-white uppercase font-semibold focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <p className="text-[11px] text-slate-400">
                    Short code used in Raw Material Lot Numbers (e.g. A01).
                  </p>
                  <FieldError message={form.formState.errors.farmTag?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="locationTag"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Location Tag
                  </Label>
                  <Input
                    id="locationTag"
                    {...form.register('locationTag')}
                    error={!!form.formState.errors.locationTag}
                    placeholder="e.g. BFY, MB"
                    className="h-10 rounded-xl border-slate-200 bg-white uppercase font-semibold focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <p className="text-[11px] text-slate-400">
                    Optional location tag associated with this farm (e.g. BFY, MB).
                  </p>
                  <FieldError message={form.formState.errors.locationTag?.message} />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="farmCodification"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Farm Codification
                  </Label>
                  <Input
                    id="farmCodification"
                    {...form.register('farmCodification')}
                    placeholder="e.g. FRM-01"
                    className="h-10 rounded-xl border-slate-200 bg-white uppercase focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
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
                    Production Area &amp; Capacity
                  </h2>
                  <p className="text-xs text-slate-500">
                    Total surface area in hectares and estimated seasonal yield.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label htmlFor="farmSize" className="text-xs font-semibold text-slate-700">
                    Farm Size (Hectares)
                  </Label>
                  <Input
                    id="farmSize"
                    type="number"
                    step="0.01"
                    min="0"
                    {...form.register('farmSize')}
                    placeholder="e.g. 45.5"
                    className="h-10 rounded-xl border-slate-200 bg-white tabular-nums focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="estimatedCrops"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Estimated Crops (Tonnes)
                  </Label>
                  <Input
                    id="estimatedCrops"
                    type="number"
                    step="0.01"
                    min="0"
                    {...form.register('estimatedCrops')}
                    placeholder="e.g. 1200"
                    className="h-10 rounded-xl border-slate-200 bg-white tabular-nums focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                </div>
              </div>
            </section>

            {/* Section 3: Certificates */}
            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white text-xs font-bold">
                    3
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Compliance Certificates
                    </h2>
                    <p className="text-xs text-slate-500">
                      Attach Global GAP, GRASP, Organic, or other quality documents.
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    append({
                      fileName: '',
                      fileUrl: '',
                      fileType: 'Global GAP',
                      fileExtension: '',
                      expiryDate: '',
                      note: '',
                    })
                  }
                  className="h-9 px-3.5 rounded-xl border-[#193A7B]/20 text-[#193A7B] hover:bg-[#193A7B]/5 text-xs font-semibold gap-1.5 self-start sm:self-auto"
                >
                  <Plus className="size-3.5" /> Add Certificate
                </Button>
              </div>

              {fields.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="p-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          File
                        </th>
                        <th className="p-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Document Name
                        </th>
                        <th className="p-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Type
                        </th>
                        <th className="p-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Expiry Date
                        </th>
                        <th className="p-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Note
                        </th>
                        <th className="p-3 text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-center">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fields.map((field, index) => {
                        const isUploaded = Boolean(
                          form.watch(`certificates.${index}.fileUrl`)
                        );
                        return (
                          <tr key={field.id} className="hover:bg-slate-50/50">
                            <td className="p-3 w-[135px]">
                              <input
                                type="file"
                                className="hidden"
                                id={`farm-cert-file-${index}`}
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) uploadFile(file, index);
                                }}
                              />
                              <label
                                htmlFor={`farm-cert-file-${index}`}
                                className={`flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-dashed cursor-pointer text-xs font-semibold transition-colors ${
                                  isUploaded
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                    : 'bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {uploadingIndex === index ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : isUploaded ? (
                                  <CheckCircle2 className="size-3.5" />
                                ) : (
                                  <Upload className="size-3.5" />
                                )}
                                <span>{isUploaded ? 'Uploaded' : 'Upload'}</span>
                              </label>
                            </td>
                            <td className="p-3 min-w-[160px]">
                              <Input
                                {...form.register(`certificates.${index}.fileName`)}
                                placeholder="Document name"
                                className="h-9 rounded-lg border-slate-200"
                              />
                            </td>
                            <td className="p-3 min-w-[150px]">
                              <Select
                                defaultValue={field.fileType || 'Global GAP'}
                                onValueChange={(val) =>
                                  form.setValue(`certificates.${index}.fileType`, val)
                                }
                              >
                                <SelectTrigger className="h-9 rounded-lg border-slate-200">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {CERTIFICATE_TYPES.map((type) => (
                                    <SelectItem key={type} value={type}>
                                      {type}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </td>
                            <td className="p-3 min-w-[145px]">
                              <Input
                                type="date"
                                {...form.register(`certificates.${index}.expiryDate`)}
                                className="h-9 rounded-lg border-slate-200"
                              />
                            </td>
                            <td className="p-3 min-w-[150px]">
                              <Input
                                {...form.register(`certificates.${index}.note`)}
                                placeholder="Optional note..."
                                className="h-9 rounded-lg border-slate-200"
                              />
                            </td>
                            <td className="p-3 text-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => remove(index)}
                                className="h-8 w-8 text-rose-500 hover:bg-rose-50 rounded-lg"
                                aria-label="Remove certificate"
                              >
                                <Trash2 className="size-4" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
