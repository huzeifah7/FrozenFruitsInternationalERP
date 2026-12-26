'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';

interface ProcurementSupplierFormProps {
  mode: 'add' | 'edit';
  supplierId?: string;
}

const SUPPLIER_TYPES = ['Trader', 'Farmer'] as const;

export function ProcurementSupplierForm({
  mode,
  supplierId,
}: ProcurementSupplierFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [fetching, setFetching] = useState(mode === 'edit');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form fields matching Screenshot 2
  const [name, setName] = useState('');
  const [supplierType, setSupplierType] = useState('');
  const [currency, setCurrency] = useState('MAD');
  const [address, setAddress] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [bankNumber, setBankNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [ifNumber, setIfNumber] = useState('');
  const [iceNumber, setIceNumber] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (mode !== 'edit' || !db || !supplierId) return;
    let active = true;

    const loadSupplier = async () => {
      setFetching(true);
      try {
        const snap = await getDoc(doc(db, 'procurement_suppliers', supplierId));
        if (!active) return;

        if (snap.exists()) {
          const d = snap.data();
          setName(d.name || '');
          setSupplierType(d.supplier_type || '');
          setCurrency(d.currency || 'MAD');
          setAddress(d.address === '-' ? '' : d.address || '');
          setPhoneNumber(d.phone_number === '-' ? '' : d.phone_number || '');
          setContactPerson(d.contact_person === '-' ? '' : d.contact_person || '');
          setBankNumber(
            d.bank_number === '-' || d.bank_number === '0' ? '' : d.bank_number || ''
          );
          setBankName(d.bank_name === '-' ? '' : d.bank_name || '');
          setIfNumber(d.IF === '-' ? '' : d.IF || '');
          setIceNumber(d.ICE === '-' ? '' : d.ICE || '');
          setNote(d.note || '');
        } else {
          toast({
            variant: 'destructive',
            title: 'Not Found',
            description: 'Supplier record could not be found.',
          });
          router.push('/procurement/suppliers');
        }
      } catch (err: any) {
        console.error('Error loading supplier:', err);
        toast({
          variant: 'destructive',
          title: 'Load Error',
          description: err?.message || 'Failed to load supplier details.',
        });
      } finally {
        if (active) setFetching(false);
      }
    };

    loadSupplier();
    return () => {
      active = false;
    };
  }, [mode, db, supplierId, router, toast]);

  const validate = () => {
    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Name is required';
    if (!supplierType.trim()) nextErrors.supplierType = 'Supplier Type is required';
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !user) return;
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const actorIdentifier = user.email || user.uid || 'system';
      const actorDisplayName =
        user.displayName || user.email?.split('@')[0] || 'System';

      const basePayload = {
        name: name.trim(),
        supplier_type: supplierType.trim(),
        currency: currency.trim() || 'MAD',
        address: address.trim(),
        phone_number: phoneNumber.trim(),
        contact_person: contactPerson.trim(),
        bank_number: bankNumber.trim(),
        bank_name: bankName.trim(),
        IF: ifNumber.trim(),
        ICE: iceNumber.trim(),
        note: note.trim(),
        updated_at: serverTimestamp(),
        updated_by: actorIdentifier,
        updated_by_display_name: actorDisplayName,
      };

      if (mode === 'edit' && supplierId) {
        await updateDoc(doc(db, 'procurement_suppliers', supplierId), basePayload);
        toast({
          title: 'Supplier Updated',
          description: `"${name.trim()}" was updated successfully.`,
        });
      } else {
        await addDoc(collection(db, 'procurement_suppliers'), {
          ...basePayload,
          created_at: serverTimestamp(),
          created_by: actorIdentifier,
          created_by_display_name: actorDisplayName,
        });
        toast({
          title: 'Supplier Added',
          description: `"${name.trim()}" was created successfully.`,
        });
      }

      router.push('/procurement/suppliers');
    } catch (err: any) {
      console.error('Error saving supplier:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save supplier.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (fetching) {
    return (
      <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-5">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-[480px] w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-5 animate-in fade-in duration-300">
      {/* Header & Breadcrumb */}
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          Procurement Suppliers
        </h1>
        <nav
          className="flex items-center gap-1.5 text-xs text-slate-500 mt-1"
          aria-label="Breadcrumb"
        >
          <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
            Profile
          </Link>
          <span>/</span>
          <Link
            href="/procurement/suppliers"
            className="hover:text-[#193A7B] transition-colors font-medium text-slate-700"
          >
            Procurement Suppliers
          </Link>
          <span>/</span>
          <span className="text-slate-400">
            {mode === 'edit' ? 'Edit Supplier' : 'Add Supplier'}
          </span>
        </nav>
      </div>

      {/* Form Card */}
      <form onSubmit={handleSubmit}>
        <Card className="border border-slate-200/90 shadow-2xs rounded-xl bg-white overflow-hidden">
          <CardContent className="p-6 md:p-8 space-y-5">
            <h2 className="text-base font-bold text-[#193A7B]">Supplier Information</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
              {/* Name */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-name" className="text-xs font-medium text-slate-600">
                  Name <span className="text-rose-500">*</span>
                </Label>
                <Input
                  id="supplier-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  error={!!errors.name}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
                <FieldError message={errors.name} />
              </div>

              {/* Supplier Type */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-type" className="text-xs font-medium text-slate-600">
                  Supplier Type <span className="text-rose-500">*</span>
                </Label>
                <Select
                  value={supplierType || undefined}
                  onValueChange={(v) => setSupplierType(v)}
                >
                  <SelectTrigger
                    id="supplier-type"
                    error={!!errors.supplierType}
                    className="h-10 rounded-md border-slate-200 bg-white text-sm"
                  >
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {SUPPLIER_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={errors.supplierType} />
              </div>

              {/* Address (Full Width) */}
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="supplier-address" className="text-xs font-medium text-slate-600">
                  Address
                </Label>
                <Input
                  id="supplier-address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* Phone Number */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-phone" className="text-xs font-medium text-slate-600">
                  Phone Number
                </Label>
                <Input
                  id="supplier-phone"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* Contact Person */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-contact" className="text-xs font-medium text-slate-600">
                  Contact Person
                </Label>
                <Input
                  id="supplier-contact"
                  value={contactPerson}
                  onChange={(e) => setContactPerson(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* Bank Number */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-bank-num" className="text-xs font-medium text-slate-600">
                  Bank Number
                </Label>
                <Input
                  id="supplier-bank-num"
                  value={bankNumber}
                  onChange={(e) => setBankNumber(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm tabular-nums focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* Bank Name */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-bank-name" className="text-xs font-medium text-slate-600">
                  Bank Name
                </Label>
                <Input
                  id="supplier-bank-name"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* IF */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-if" className="text-xs font-medium text-slate-600">
                  IF
                </Label>
                <Input
                  id="supplier-if"
                  value={ifNumber}
                  onChange={(e) => setIfNumber(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm tabular-nums focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* ICE */}
              <div className="space-y-1.5">
                <Label htmlFor="supplier-ice" className="text-xs font-medium text-slate-600">
                  ICE
                </Label>
                <Input
                  id="supplier-ice"
                  value={iceNumber}
                  onChange={(e) => setIceNumber(e.target.value)}
                  className="h-10 rounded-md border-slate-200 bg-white text-sm tabular-nums focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>

              {/* Note (Full Width) */}
              <div className="md:col-span-2 space-y-1.5">
                <Label htmlFor="supplier-note" className="text-xs font-medium text-slate-600">
                  Note
                </Label>
                <Textarea
                  id="supplier-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="min-h-[82px] rounded-md border-slate-200 bg-white text-sm resize-y focus-visible:border-[#193A7B] focus-visible:ring-1 focus-visible:ring-[#193A7B]/20"
                />
              </div>
            </div>

            {/* Bottom-right Submit */}
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push('/procurement/suppliers')}
                className="h-9 px-4 rounded-md border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="h-9 px-5 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold shadow-2xs gap-2 cursor-pointer"
              >
                {isSubmitting && <Loader2 className="size-3.5 animate-spin" />}
                {isSubmitting
                  ? mode === 'edit'
                    ? 'Saving...'
                    : 'Adding...'
                  : mode === 'edit'
                    ? 'Update Supplier'
                    : 'Add Supplier'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
