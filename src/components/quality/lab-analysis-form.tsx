'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from '@/firebase/firestore-override';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useFirestore, useStorage, useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { FieldError } from '@/components/ui/field-error';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { cn, sortProducts } from '@/lib/utils';

interface LabAnalysisFormProps {
  mode: 'add' | 'edit';
  analysisId?: string;
}

const INITIAL_FORM = {
  analysisName: '',
  date: new Date().toISOString().split('T')[0],
  price: '',
  currency: 'MAD',
  labName: '',
  rmLotOrFarm: '',
  productId: '',
  productName: '',
  productType: 'Finished Product',
  farmId: '',
  farmName: '',
  processingLineId: '',
  processingLineName: '',
  note: '',
};

type FormErrors = Partial<Record<'analysisName' | 'labName' | 'date' | 'rmLotOrFarm' | 'price', string>>;

export function LabAnalysisForm({ mode, analysisId }: LabAnalysisFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const storage = useStorage();
  const { user } = useUser();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [fetchingRecord, setFetchingRecord] = useState(mode === 'edit');
  const [formData, setFormData] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isDragging, setIsDragging] = useState(false);

  const [products, setProducts] = useState<any[]>([]);
  const [farms, setFarms] = useState<any[]>([]);
  const [lines, setLines] = useState<any[]>([]);

  const [reportFile, setReportFile] = useState<File | null>(null);
  const [existingFile, setExistingFile] = useState<{
    fileUrl: string;
    fileName: string;
    fileExtension?: string;
  } | null>(null);

  useEffect(() => {
    if (!db) return;

    const fetchDependencies = async () => {
      try {
        const [prodSnap, farmSnap, lineSnap] = await Promise.all([
          getDocs(query(collection(db, 'products'), orderBy('productName'))),
          getDocs(query(collection(db, 'main_farms'), orderBy('name'))),
          getDocs(collection(db, 'processing_lines')),
        ]);

        setProducts(
          sortProducts(prodSnap.docs.map((d) => ({ id: d.id, ...d.data() })) as any[])
        );
        setFarms(farmSnap.docs.map((d) => ({ id: d.id, ...d.data() })));

        const fetchedLines = lineSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) =>
            (a.title || a.name || '').localeCompare(b.title || b.name || '')
          );
        setLines(fetchedLines);
      } catch (error) {
        console.warn('Error fetching lab analysis dependencies:', error);
      }
    };

    fetchDependencies();
  }, [db]);

  useEffect(() => {
    if (mode !== 'edit' || !db || !analysisId) return;

    let active = true;
    const fetchRecord = async () => {
      setFetchingRecord(true);
      try {
        const snap = await getDoc(doc(db, 'lab_analysis', analysisId));
        if (!active) return;

        if (!snap.exists()) {
          toast({
            variant: 'destructive',
            title: 'Not Found',
            description: 'Lab analysis record could not be found.',
          });
          router.push('/quality/lab');
          return;
        }

        const data = snap.data();
        setFormData({
          analysisName: data.analysisName || '',
          date: data.date || new Date().toISOString().split('T')[0],
          price: data.price !== undefined && data.price !== null ? String(data.price) : '',
          currency: data.currency || 'MAD',
          labName: data.labName || '',
          rmLotOrFarm: data.rmLotOrFarm || '',
          productId: data.productId || '',
          productName: data.productName || data.product || '',
          productType: data.productType || 'Finished Product',
          farmId: data.farmId || '',
          farmName: data.farmName || data.farm || '',
          processingLineId: data.processingLineId || '',
          processingLineName: data.processingLineName || data.processingLine || '',
          note: data.note || '',
        });

        if (data.fileUrl) {
          setExistingFile({
            fileUrl: data.fileUrl,
            fileName: data.fileName || 'analysis_report.pdf',
            fileExtension: data.fileExtension || '',
          });
        }
      } catch (error) {
        console.warn('Error loading lab analysis record:', error);
        toast({
          variant: 'destructive',
          title: 'Error',
          description: 'Failed to load lab analysis record.',
        });
      } finally {
        if (active) setFetchingRecord(false);
      }
    };

    fetchRecord();
    return () => {
      active = false;
    };
  }, [mode, db, analysisId, router, toast]);

  // Auto-select default farm in Add mode
  useEffect(() => {
    if (mode === 'add' && farms.length > 0 && !formData.farmId) {
      const defaultFarm =
        farms.find((f: any) => {
          const name = (f.name || '').toLowerCase();
          return (
            name.includes('frozen fruits') ||
            name.includes('export optimum') ||
            name.includes('e.o')
          );
        }) || farms[0];

      if (defaultFarm) {
        setFormData((prev) => ({
          ...prev,
          farmId: defaultFarm.id,
          farmName: defaultFarm.name || '',
        }));
      }
    }
  }, [mode, farms, formData.farmId]);

  // Auto-select default processing line in Add mode
  useEffect(() => {
    if (mode === 'add' && lines.length > 0 && !formData.processingLineId) {
      const defaultLine =
        lines.find((l: any) => {
          const name = (l.title || l.name || '').toLowerCase();
          return (
            name.includes('frozen fruits') ||
            name.includes('export optimum') ||
            name.includes('e.o')
          );
        }) || lines[0];

      if (defaultLine) {
        setFormData((prev) => ({
          ...prev,
          processingLineId: defaultLine.id,
          processingLineName: defaultLine.title || defaultLine.name || '',
        }));
      }
    }
  }, [mode, lines, formData.processingLineId]);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (name in errors) {
      setErrors((prev) => ({ ...prev, [name]: undefined }));
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) {
      setReportFile(e.target.files[0]);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setReportFile(file);
    }
  };

  const validate = (): boolean => {
    const next: FormErrors = {};
    if (!formData.analysisName.trim()) next.analysisName = 'Analysis name is required';
    if (!formData.labName.trim()) next.labName = 'Laboratory name is required';
    if (!formData.date) next.date = 'Analysis date is required';
    if (!formData.rmLotOrFarm.trim()) next.rmLotOrFarm = 'RM Lot or Farm is required';
    if (formData.price === '' || Number(formData.price) < 0) {
      next.price = 'Valid price is required';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const uploadReportWithTimeout = async (file: File) => {
    if (!storage) return null;
    const fileName = file.name;
    const fileExtension = fileName.split('.').pop() || '';
    const storageRef = ref(storage, `lab_analysis/documents/${Date.now()}_${fileName}`);

    const url = await Promise.race([
      uploadBytes(storageRef, file).then((snap) => getDownloadURL(snap.ref)),
      new Promise<string>((_, reject) =>
        setTimeout(() => reject(new Error('Storage upload timed out')), 15000)
      ),
    ]);

    return { fileUrl: url, fileName, fileExtension };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      toast({
        variant: 'destructive',
        title: 'Required Fields Missing',
        description: 'Please complete the highlighted fields before submitting.',
      });
      return;
    }

    if (!db || !user) {
      toast({
        variant: 'destructive',
        title: 'Not Ready',
        description: 'Database or user session is not ready. Please try again.',
      });
      return;
    }

    setLoading(true);
    try {
      let fileUrl = existingFile?.fileUrl || '';
      let fileName = existingFile?.fileName || '';
      let fileExtension = existingFile?.fileExtension || '';

      if (reportFile) {
        try {
          const uploaded = await uploadReportWithTimeout(reportFile);
          if (uploaded) {
            fileUrl = uploaded.fileUrl;
            fileName = uploaded.fileName;
            fileExtension = uploaded.fileExtension;
          }
        } catch (uploadErr: any) {
          console.warn('Lab report upload failed:', uploadErr?.message || uploadErr);
          toast({
            variant: 'destructive',
            title: 'File Upload Failed',
            description:
              'Could not upload attachment (ensure Firebase Storage is enabled). Saving record without the new file.',
          });
        }
      }

      const displayName = user.displayName || user.email?.split('@')[0] || 'User';

      const basePayload = {
        ...formData,
        price: parseFloat(formData.price) || 0,
        fileUrl,
        fileName,
        fileExtension,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
        updatedByEmail: user.email,
        updatedByDisplayName: displayName,
      };

      if (mode === 'edit' && analysisId) {
        await updateDoc(doc(db, 'lab_analysis', analysisId), basePayload);
        toast({
          title: 'Analysis Updated',
          description: 'Lab analysis changes have been saved.',
        });
        router.push(`/quality/lab/${analysisId}`);
      } else {
        await addDoc(collection(db, 'lab_analysis'), {
          ...basePayload,
          createdAt: serverTimestamp(),
          createdBy: user.uid,
          createdByEmail: user.email,
          createdByDisplayName: displayName,
        });
        toast({
          title: 'Success',
          description: 'Lab analysis saved successfully.',
        });
        router.push('/quality/lab');
      }
    } catch (error: any) {
      console.warn('Error saving lab analysis:', error?.message || error);
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error?.message || 'Failed to save lab analysis.',
      });
    } finally {
      setLoading(false);
    }
  };

  if (fetchingRecord) {
    return (
      <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
        <Skeleton className="h-12 w-72 rounded-xl" />
        <Skeleton className="h-[520px] w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6 animate-in fade-in duration-300">
      <form onSubmit={handleSubmit} noValidate className="space-y-6">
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
                <Link href="/quality/lab" className="hover:text-[#193A7B] transition-colors">
                  Lab Analysis
                </Link>
                <ChevronRight className="size-3" />
                <span className="text-[#0284C7]">
                  {mode === 'edit' ? 'Edit Analysis' : 'Add Lab Analysis'}
                </span>
              </nav>
              <h1 className="text-2xl font-bold text-[#193A7B] tracking-tight">
                {mode === 'edit' ? 'Edit Lab Analysis' : 'Add Lab Analysis'}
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
              className="h-10 px-5 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white font-semibold text-xs shadow-sm gap-2 transition-colors"
            >
              {loading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>{mode === 'edit' ? 'Saving...' : 'Publishing...'}</span>
                </>
              ) : (
                <>
                  <Save className="size-4" />
                  <span>{mode === 'edit' ? 'Save Changes' : 'Publish Analysis'}</span>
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
                    Test &amp; Billing Information
                  </h2>
                  <p className="text-xs text-slate-500">
                    Identify the analysis, laboratory, test date, and cost.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label htmlFor="analysisName" className="text-xs font-semibold text-slate-700">
                    Analysis Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="analysisName"
                    name="analysisName"
                    value={formData.analysisName}
                    onChange={handleInputChange}
                    error={!!errors.analysisName}
                    placeholder="e.g. Pesticide Residue Test"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={errors.analysisName} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="labName" className="text-xs font-semibold text-slate-700">
                    Laboratory Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="labName"
                    name="labName"
                    value={formData.labName}
                    onChange={handleInputChange}
                    error={!!errors.labName}
                    placeholder="e.g. Central Quality Labs"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={errors.labName} />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="space-y-1.5">
                  <Label htmlFor="date" className="text-xs font-semibold text-slate-700">
                    Analysis Date <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="date"
                    name="date"
                    type="date"
                    value={formData.date}
                    onChange={handleInputChange}
                    error={!!errors.date}
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={errors.date} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="rmLotOrFarm" className="text-xs font-semibold text-slate-700">
                    RM Lot or Farm <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    id="rmLotOrFarm"
                    name="rmLotOrFarm"
                    value={formData.rmLotOrFarm}
                    onChange={handleInputChange}
                    error={!!errors.rmLotOrFarm}
                    placeholder="e.g. Lot 5 / North Sector"
                    className="h-10 rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20"
                  />
                  <FieldError message={errors.rmLotOrFarm} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="price" className="text-xs font-semibold text-slate-700">
                    Cost (Price &amp; Currency) <span className="text-rose-500">*</span>
                  </Label>
                  <div className="flex">
                    <Input
                      id="price"
                      name="price"
                      type="number"
                      step="0.01"
                      min="0"
                      value={formData.price}
                      onChange={handleInputChange}
                      error={!!errors.price}
                      placeholder="0.00"
                      className="h-10 rounded-l-xl rounded-r-none border-slate-200 bg-white font-semibold tabular-nums focus-visible:ring-2 focus-visible:ring-[#193A7B]/20 focus-visible:z-10"
                    />
                    <Select
                      value={formData.currency}
                      onValueChange={(val) =>
                        setFormData((prev) => ({ ...prev, currency: val }))
                      }
                    >
                      <SelectTrigger className="h-10 w-24 shrink-0 rounded-l-none rounded-r-xl border-l-0 border-slate-200 bg-slate-50 font-semibold text-xs text-[#193A7B]">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        <SelectItem value="MAD">MAD</SelectItem>
                        <SelectItem value="EUR">EUR</SelectItem>
                        <SelectItem value="USD">USD</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <FieldError message={errors.price} />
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
                    Product &amp; Location Traceability
                  </h2>
                  <p className="text-xs text-slate-500">
                    Associate this test with a product, main farm, and processing line.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Product</Label>
                  <Select
                    value={formData.productId}
                    onValueChange={(val) => {
                      const selProd = products.find((p) => p.id === val);
                      setFormData((prev) => ({
                        ...prev,
                        productId: val,
                        productName: selProd
                          ? selProd.productName || selProd.name || ''
                          : '',
                        productType:
                          selProd?.type ||
                          selProd?.productType ||
                          prev.productType ||
                          'Finished Product',
                      }));
                    }}
                  >
                    <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white">
                      <SelectValue placeholder="Select Product" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {products.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.productName}
                          {p.category ? ` - ${p.category}` : ''}
                          {p.type ? ` - ${p.type}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Product Type</Label>
                  <Select
                    value={formData.productType}
                    onValueChange={(val) =>
                      setFormData((prev) => ({ ...prev, productType: val }))
                    }
                  >
                    <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white">
                      <SelectValue placeholder="Select Product Type" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      <SelectItem value="Finished Product">Finished Product</SelectItem>
                      <SelectItem value="Raw Material">Raw Material</SelectItem>
                      <SelectItem value="Semi-Finished">Semi-Finished</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Farm Selection</Label>
                  <Select
                    value={formData.farmId}
                    onValueChange={(val) => {
                      const selFarm = farms.find((f) => f.id === val);
                      setFormData((prev) => ({
                        ...prev,
                        farmId: val,
                        farmName: selFarm?.name || '',
                      }));
                    }}
                  >
                    <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white">
                      <SelectValue placeholder="Select Farm" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {farms.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">Processing Line</Label>
                  <Select
                    value={formData.processingLineId}
                    onValueChange={(val) => {
                      const selectedItem = lines.find((l) => l.id === val);
                      const lineName = selectedItem?.title || selectedItem?.name || '';
                      setFormData((prev) => ({
                        ...prev,
                        processingLineId: val,
                        processingLineName: lineName,
                      }));
                    }}
                  >
                    <SelectTrigger className="h-10 rounded-xl border-slate-200 bg-white">
                      <SelectValue placeholder="Select Processing Line" />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl">
                      {lines.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.title || l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </section>

            {/* Section 3 */}
            <section className="space-y-5">
              <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white text-xs font-bold">
                  3
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Report Document &amp; Remarks
                  </h2>
                  <p className="text-xs text-slate-500">
                    Attach the official certificate (drag &amp; drop) and add internal notes.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700">
                    Report Attachment
                  </Label>

                  {existingFile && !reportFile && (
                    <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 flex items-center justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {existingFile.fileName}
                        </p>
                        <p className="text-[11px] text-slate-400">Current attached report</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => window.open(existingFile.fileUrl, '_blank')}
                          className="h-8 w-8 rounded-lg text-[#0284C7] hover:bg-[#0284C7]/10"
                          title="Open current report"
                        >
                          <ExternalLink className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => setExistingFile(null)}
                          className="h-8 w-8 rounded-lg text-rose-500 hover:bg-rose-50"
                          title="Remove attachment"
                        >
                          <X className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  )}

                  {reportFile ? (
                    <div className="h-[108px] px-4 rounded-xl border border-emerald-200 bg-emerald-50/50 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 shrink-0 rounded-xl bg-emerald-500/15 text-emerald-700 flex items-center justify-center">
                          <FileText className="size-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">
                            {reportFile.name}
                          </p>
                          <p className="text-[11px] text-emerald-700 font-medium tabular-nums">
                            {(reportFile.size / 1024 / 1024).toFixed(2)} MB • Ready to upload
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setReportFile(null)}
                        className="h-8 px-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-lg gap-1 shrink-0"
                      >
                        <X className="size-3.5" /> Remove
                      </Button>
                    </div>
                  ) : (
                    <label
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={() => setIsDragging(false)}
                      onDrop={handleDrop}
                      className={cn(
                        'h-[108px] px-5 rounded-xl border-2 border-dashed flex items-center gap-4 cursor-pointer transition-colors',
                        isDragging
                          ? 'border-[#0284C7] bg-[#0284C7]/5'
                          : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 hover:border-[#0284C7]/50'
                      )}
                    >
                      <div className="h-10 w-10 shrink-0 rounded-xl bg-[#193A7B]/10 text-[#193A7B] flex items-center justify-center">
                        <Upload className="size-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-700">
                          {existingFile
                            ? 'Drop new file or click to replace'
                            : 'Drop lab report here or click to browse'}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          PDF, DOC, DOCX, PNG, JPG • Max 10MB
                        </p>
                      </div>
                      <input
                        type="file"
                        className="hidden"
                        onChange={handleFileChange}
                        accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
                      />
                    </label>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="note" className="text-xs font-semibold text-slate-700">
                    Remarks &amp; Internal Notes
                  </Label>
                  <Textarea
                    id="note"
                    name="note"
                    value={formData.note}
                    onChange={handleInputChange}
                    placeholder="Add any specific observations, lab thresholds, or internal remarks..."
                    className="h-[108px] resize-none rounded-xl border-slate-200 bg-white focus-visible:ring-2 focus-visible:ring-[#193A7B]/20 text-sm"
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
