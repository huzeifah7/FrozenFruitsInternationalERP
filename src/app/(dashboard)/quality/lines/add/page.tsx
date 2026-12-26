'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm, useFieldArray } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  collection,
  addDoc,
  serverTimestamp,
} from '@/firebase/firestore-override';
import {
  ref,
  uploadBytes,
  getDownloadURL,
} from 'firebase/storage';
import {
  useFirestore,
  useStorage,
  useUser,
} from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { FieldError } from '@/components/ui/field-error';
import {
  Plus,
  Trash2,
  Upload,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

const certificateSchema = z.object({
  fileName: z.string().min(1, 'File name is required'),
  fileUrl: z.string().min(1, 'File upload is required'),
  fileType: z.enum([
    'Bill Of Lading',
    'Phyto',
    'Eur1',
    'Invoice',
    'Certificate of Conformity',
    'Other document',
    'BRC',
    'Global GAP',
    'Organic',
    'SMETA',
    'COC',
    'SPRING',
    'GRASP',
  ]),
  fileExtension: z.string().optional(),
  expiryDate: z.string().min(1, 'Expiry date is required'),
  note: z.string().optional(),
});

const processingLineSchema = z.object({
  title: z.string().min(2, 'Title is required'),
  gpsLocation: z.string().min(2, 'GPS location is required'),
  stationNumber: z.coerce.number().min(1, 'Station number is required'),
  onssaNumber: z.string().optional(),
  exportatorNumber: z.string().optional(),
  locationTag: z.string().max(10, 'Tag must be 10 chars or less').optional(),
  farmTag: z.string().max(10, 'Tag must be 10 chars or less').optional(),
  description: z.string().optional(),
  certificates: z.array(certificateSchema).default([]),
});

type ProcessingLineFormValues = z.infer<typeof processingLineSchema>;

export default function AddProcessingLinePage() {
  const router = useRouter();
  const db = useFirestore();
  const storage = useStorage();
  const { user } = useUser();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);

  const form = useForm<ProcessingLineFormValues>({
    resolver: zodResolver(processingLineSchema),
    defaultValues: {
      title: '',
      gpsLocation: '',
      stationNumber: '' as unknown as number,
      onssaNumber: '',
      exportatorNumber: '',
      locationTag: '',
      farmTag: '',
      description: '',
      certificates: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'certificates',
  });

  const uploadFile = async (file: File, index: number) => {
    setUploadingIndex(index);
    try {
      const fileExtension = file.name.split('.').pop();
      const path = `processing_lines/certificates/${Date.now()}_${file.name}`;
      const fileRef = ref(storage, path);

      await uploadBytes(fileRef, file);
      const url = await getDownloadURL(fileRef);

      form.setValue(`certificates.${index}.fileUrl`, url, { shouldValidate: true });
      form.setValue(`certificates.${index}.fileExtension`, fileExtension);

      if (!form.getValues(`certificates.${index}.fileName`)) {
        form.setValue(`certificates.${index}.fileName`, file.name.split('.')[0], {
          shouldValidate: true,
        });
      }

      toast({
        title: 'File Uploaded',
        description: `Successfully uploaded ${file.name}`,
      });
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Upload Error',
        description: error.message || 'Failed to upload file.',
      });
    } finally {
      setUploadingIndex(null);
    }
  };

  const onInvalid = () => {
    toast({
      variant: 'destructive',
      title: 'Validation Error',
      description: 'Please fill in all required fields before submitting.',
    });
  };

  const onSubmit = async (values: ProcessingLineFormValues) => {
    if (!db || !user) {
      toast({
        variant: 'destructive',
        title: 'Not Ready',
        description: 'Database or user session is not ready yet. Please refresh and try again.',
      });
      return;
    }

    setLoading(true);
    try {
      const data = {
        ...values,
        locationTag: (values.locationTag || '').trim().toUpperCase(),
        farmTag: (values.farmTag || '').trim().toUpperCase(),
        createdAt: serverTimestamp(),
        createdBy: user.uid,
        createdByDisplayName: user.displayName || user.email || 'Unknown User',
      };

      await Promise.race([
        addDoc(collection(db, 'processing_lines'), data),
        new Promise((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'Connection to Firestore timed out. Please disable Brave Shields or your ad-blocker for localhost:9002 and try again.'
                )
              ),
            15000
          )
        ),
      ]);

      toast({
        title: 'Success',
        description: 'Processing line has been created successfully.',
      });
      router.push('/quality/lines');
    } catch (error: any) {
      console.warn('Failed to save processing line:', error?.message || error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description:
          error.message ||
          'Failed to save processing line. If Firestore is blocked by browser shields/ad-blocker, please disable shields for localhost.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 md:p-8 max-w-full mx-auto space-y-5 animate-in fade-in duration-500">
      {/* Header & Breadcrumb */}
      <div>
        <h1 className="text-2xl font-bold text-slate-800 tracking-tight">Processing Line</h1>
        <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-1" aria-label="Breadcrumb">
          <Link href="/overview" className="hover:text-primary transition-colors">
            Profile
          </Link>
          <span>/</span>
          <Link href="/quality/lines" className="hover:text-primary transition-colors font-medium text-slate-700">
            Processing Lines
          </Link>
          <span>/</span>
          <span className="text-slate-400">Add Processing Line</span>
        </nav>
      </div>

      {/* Form Card */}
      <form onSubmit={form.handleSubmit(onSubmit, onInvalid)}>
        <Card className="border border-slate-200/80 shadow-sm rounded-xl bg-white">
          <CardContent className="p-6 md:p-8 space-y-6">
            <div>
              <h2 className="text-base font-bold text-[#193A7B] mb-4">
                Processing Line Information
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                {/* Title */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Title</Label>
                  <Input
                    {...form.register('title')}
                    error={!!form.formState.errors.title}
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.title?.message} />
                </div>

                {/* GPS Location */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">GPS Location</Label>
                  <Input
                    {...form.register('gpsLocation')}
                    error={!!form.formState.errors.gpsLocation}
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.gpsLocation?.message} />
                </div>

                {/* Numero De Station */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Numero De Station</Label>
                  <Input
                    type="number"
                    min="1"
                    {...form.register('stationNumber')}
                    error={!!form.formState.errors.stationNumber}
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.stationNumber?.message} />
                </div>

                {/* N ONSSA */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">N ONSSA</Label>
                  <Input
                    {...form.register('onssaNumber')}
                    error={!!form.formState.errors.onssaNumber}
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.onssaNumber?.message} />
                </div>

                {/* N° Exportateur */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">N° Exportateur</Label>
                  <Input
                    {...form.register('exportatorNumber')}
                    error={!!form.formState.errors.exportatorNumber}
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20"
                  />
                  <FieldError message={form.formState.errors.exportatorNumber?.message} />
                </div>

                {/* Location Tag */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Location Tag</Label>
                  <Input
                    {...form.register('locationTag')}
                    error={!!form.formState.errors.locationTag}
                    placeholder="e.g. BFY, MB"
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20 uppercase font-semibold"
                  />
                  <p className="text-[11px] text-slate-400">
                    Short code used at the end of Raw Material Lot Numbers (e.g. -BFY, -MB).
                  </p>
                  <FieldError message={form.formState.errors.locationTag?.message} />
                </div>

                {/* Farm Tag */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Farm Tag</Label>
                  <Input
                    {...form.register('farmTag')}
                    error={!!form.formState.errors.farmTag}
                    placeholder="e.g. A01"
                    className="h-10 rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20 uppercase font-semibold"
                  />
                  <p className="text-[11px] text-slate-400">
                    Optional default farm tag associated with this processing line.
                  </p>
                  <FieldError message={form.formState.errors.farmTag?.message} />
                </div>

                {/* Description */}
                <div className="md:col-span-2 space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Description</Label>
                  <Textarea
                    {...form.register('description')}
                    className="min-h-[88px] rounded-lg border-slate-200 bg-white focus:border-[#193A7B] focus:ring-1 focus:ring-[#193A7B]/20"
                  />
                </div>
              </div>
            </div>

            {/* Add Certificates */}
            <div className="space-y-3 pt-1">
              <h2 className="text-base font-bold text-[#193A7B]">Add Certificates</h2>
              <Button
                type="button"
                size="icon"
                onClick={() =>
                  append({
                    fileName: '',
                    fileUrl: '',
                    fileType: 'Other document',
                    expiryDate: '',
                    note: '',
                  })
                }
                className="h-9 w-10 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-sm"
                title="Add Certificate"
              >
                <Plus className="h-4 w-4" />
              </Button>

              {fields.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg mt-3">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="p-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                          File Upload
                        </th>
                        <th className="p-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                          File Name
                        </th>
                        <th className="p-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                          Type
                        </th>
                        <th className="p-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                          Expiry Date
                        </th>
                        <th className="p-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider whitespace-nowrap">
                          Note
                        </th>
                        <th className="p-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-center">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fields.map((field, index) => (
                        <tr key={field.id} className="hover:bg-slate-50/50">
                          <td className="p-3">
                            <div className="flex flex-col gap-1 w-[140px]">
                              <input
                                type="file"
                                className="hidden"
                                id={`file-${index}`}
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) uploadFile(file, index);
                                }}
                              />
                              <label
                                htmlFor={`file-${index}`}
                                className={`flex items-center justify-center gap-2 h-9 px-3 rounded-md border border-dashed cursor-pointer text-xs font-semibold transition-colors ${
                                  form.watch(`certificates.${index}.fileUrl`)
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                    : 'bg-slate-50 border-slate-300 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {uploadingIndex === index ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : form.watch(`certificates.${index}.fileUrl`) ? (
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                ) : (
                                  <Upload className="h-3.5 w-3.5" />
                                )}
                                {form.watch(`certificates.${index}.fileUrl`) ? 'Uploaded' : 'Upload'}
                              </label>
                              <FieldError message={form.formState.errors.certificates?.[index]?.fileUrl?.message} />
                            </div>
                          </td>
                          <td className="p-3 min-w-[160px]">
                            <Input
                              {...form.register(`certificates.${index}.fileName`)}
                              placeholder="Doc Name"
                              className="h-9 rounded-md border-slate-200"
                            />
                            <FieldError message={form.formState.errors.certificates?.[index]?.fileName?.message} />
                          </td>
                          <td className="p-3 min-w-[150px]">
                            <Select
                              onValueChange={(val) =>
                                form.setValue(`certificates.${index}.fileType`, val as any)
                              }
                              defaultValue={field.fileType}
                            >
                              <SelectTrigger className="h-9 rounded-md border-slate-200">
                                <SelectValue placeholder="Type" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="Bill Of Lading">Bill Of Lading</SelectItem>
                                <SelectItem value="Phyto">Phyto</SelectItem>
                                <SelectItem value="Eur1">Eur1</SelectItem>
                                <SelectItem value="Invoice">Invoice</SelectItem>
                                <SelectItem value="Certificate of Conformity">Certificate of Conformity</SelectItem>
                                <SelectItem value="Other document">Other document</SelectItem>
                                <SelectItem value="BRC">BRC</SelectItem>
                                <SelectItem value="Global GAP">Global GAP</SelectItem>
                                <SelectItem value="Organic">Organic</SelectItem>
                                <SelectItem value="SMETA">SMETA</SelectItem>
                                <SelectItem value="COC">COC</SelectItem>
                                <SelectItem value="SPRING">SPRING</SelectItem>
                                <SelectItem value="GRASP">GRASP</SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="p-3 min-w-[150px]">
                            <Input
                              type="date"
                              {...form.register(`certificates.${index}.expiryDate`)}
                              className="h-9 rounded-md border-slate-200"
                            />
                            <FieldError message={form.formState.errors.certificates?.[index]?.expiryDate?.message} />
                          </td>
                          <td className="p-3 min-w-[160px]">
                            <Input
                              {...form.register(`certificates.${index}.note`)}
                              placeholder="Optional note..."
                              className="h-9 rounded-md border-slate-200"
                            />
                          </td>
                          <td className="p-3 text-center">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => remove(index)}
                              className="h-8 w-8 text-rose-500 hover:bg-rose-50 rounded-md"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Submit Button */}
            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                disabled={loading}
                className="h-10 px-5 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm flex items-center gap-2"
              >
                {loading && <Loader2 className="h-4 w-4 animate-spin" />}
                {loading ? 'Saving...' : 'Add Location'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
