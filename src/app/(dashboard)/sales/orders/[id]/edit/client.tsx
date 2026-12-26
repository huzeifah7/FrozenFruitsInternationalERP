'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { 
  collection, 
  doc, 
  getDoc, 
  updateDoc, 
  serverTimestamp,
  getDocs
} from '@/firebase/firestore-override';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { useFirestore, useStorage, useUser } from '@/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Select, 
  SelectContent, 
  SelectItem, 
  SelectTrigger, 
  SelectValue 
} from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { Loader2, FileText, ArrowLeft } from 'lucide-react';
import { CONTRACT_STATUS_OPTIONS } from '../../page';
import {
  buildOrderStatusUpdatePayload,
  computeOrderTotals,
  normalizeOrderStatus,
  resolveCustomerCurrency,
} from '@/lib/orders-logic';

export default function EditContractPage() {
  const router = useRouter();
  const params = useParams();
  const contractId = (params?.id as string) || '';

  const db = useFirestore();
  const storage = useStorage();
  const { user } = useUser();
  const { toast } = useToast();

  const [initialLoading, setInitialLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  const [formData, setFormData] = useState({
    contractNumber: '',
    customerId: '',
    customerName: '',
    productId: '',
    productName: '',
    price: '',
    quantity: '',
    status: 'Confirmed',
    quantityLoaded: 0,
    pdfUrl: '',
    fileName: '',
  });

  const [pdfFile, setPdfFile] = useState<File | null>(null);

  // Fetch contract data and dropdowns
  useEffect(() => {
    if (!db || !contractId) return;

    const loadData = async () => {
      try {
        setInitialLoading(true);

        const [contractDoc, customerSnap, productSnap] = await Promise.all([
          getDoc(doc(db, 'orders', contractId)),
          getDocs(collection(db, 'customers')),
          getDocs(collection(db, 'products'))
        ]);

        // Dropdowns
        const custList = customerSnap.docs.map(d => ({
          id: d.id,
          ...d.data()
        })).sort((a: any, b: any) => 
          (a.companyName || a.name || '').localeCompare(b.companyName || b.name || '')
        );
        setCustomers(custList);

        const prodList = productSnap.docs.map(d => {
          const data = d.data();
          const pName = data.productName || data.name || '';
          const pType = data.type || data.productType || '';
          const displayName = pType ? `${pName} - ${pType}` : pName;
          return {
            id: d.id,
            displayName: displayName || d.id,
            ...data
          };
        }).sort((a: any, b: any) => a.displayName.localeCompare(b.displayName));
        setProducts(prodList);

        // Contract Doc
        if (contractDoc.exists()) {
          const data = contractDoc.data();
          setFormData({
            contractNumber: data.contractNumber || data.poNumber || '',
            customerId: data.customerId || '',
            customerName: data.customerName || data.customer || '',
            productId: data.productId || '',
            productName: data.productName || data.product || '',
            price: data.price !== undefined ? String(data.price) : '',
            quantity: data.quantity !== undefined ? String(data.quantity) : '',
            status: data.status || 'Confirmed',
            quantityLoaded: Number(data.quantityLoaded) || 0,
            pdfUrl: data.pdfUrl || '',
            fileName: data.fileName || '',
          });
        } else {
          toast({ variant: "destructive", title: "Error", description: "Contract not found." });
          router.push('/sales/orders');
        }
      } catch (err: any) {
        console.error("Error loading contract details:", err);
        toast({ variant: "destructive", title: "Error", description: "Failed to load contract details." });
      } finally {
        setInitialLoading(false);
      }
    };

    loadData();
  }, [db, contractId, router, toast]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleCustomerChange = (customerId: string) => {
    const selected = customers.find(c => c.id === customerId);
    setFormData(prev => ({
      ...prev,
      customerId,
      customerName: selected ? (selected.companyName || selected.name || '') : ''
    }));
  };

  const handleProductChange = (productId: string) => {
    const selected = products.find(p => p.id === productId);
    setFormData(prev => ({
      ...prev,
      productId,
      productName: selected ? selected.displayName : ''
    }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setPdfFile(e.target.files[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !contractId) return;

    if (!formData.contractNumber.trim()) {
      toast({ variant: "destructive", title: "Validation Error", description: "Contract Number is required." });
      return;
    }
    if (!formData.customerId) {
      toast({ variant: "destructive", title: "Validation Error", description: "Please select a Customer." });
      return;
    }
    if (!formData.productId) {
      toast({ variant: "destructive", title: "Validation Error", description: "Please select a Product." });
      return;
    }
    if (!formData.price) {
      toast({ variant: "destructive", title: "Validation Error", description: "Price is required." });
      return;
    }
    if (!formData.quantity) {
      toast({ variant: "destructive", title: "Validation Error", description: "Quantity is required." });
      return;
    }

    setSubmitting(true);
    try {
      let pdfUrl = formData.pdfUrl;
      let fileName = formData.fileName;

      if (pdfFile && storage) {
        fileName = pdfFile.name;
        const storageRef = ref(storage, `contracts/pdfs/${Date.now()}_${fileName}`);
        const snapshot = await uploadBytes(storageRef, pdfFile);
        pdfUrl = await getDownloadURL(snapshot.ref);
      }

      const selectedCustomer = customers.find((c) => c.id === formData.customerId);
      const currencyInfo = resolveCustomerCurrency(selectedCustomer);
      const qty = Number(formData.quantity) || 0;
      const prc = Number(formData.price) || 0;
      const { totalAmount } = computeOrderTotals(null, qty, prc);
      const loaded = formData.quantityLoaded || 0;
      const remaining = Math.max(0, qty - loaded);
      const progress = qty > 0 ? `${((loaded / qty) * 100).toFixed(2)}%` : '0.00%';
      const canonicalStatus = normalizeOrderStatus(formData.status || 'Confirmed');
      const statusPayload = buildOrderStatusUpdatePayload(canonicalStatus);

      await updateDoc(doc(db, 'orders', contractId), {
        contractNumber: formData.contractNumber.trim(),
        poNumber: formData.contractNumber.trim(),
        customerId: formData.customerId,
        customerName: formData.customerName,
        customer: formData.customerName,
        currency: currencyInfo.code,
        currencySymbol: currencyInfo.symbol,
        productId: formData.productId,
        productName: formData.productName,
        product: formData.productName,
        price: prc,
        quantity: qty,
        totalAmount,
        remainingQuantity: remaining,
        progressStatus: progress,
        ...statusPayload,
        pdfUrl: pdfUrl,
        fileName: fileName,
        updatedAt: serverTimestamp(),
        updatedBy: user?.uid || 'Admin',
        updatedByDisplayName: user?.displayName || user?.email?.split('@')[0] || 'Admin',
      });

      toast({
        title: "Contract Updated",
        description: `Contract ${formData.contractNumber} has been updated successfully.`
      });

      router.push('/sales/orders');
    } catch (err: any) {
      console.error("Error updating contract:", err);
      toast({
        variant: "destructive",
        title: "Update Failed",
        description: err.message || "Failed to update contract."
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (initialLoading) {
    return (
      <div className="p-6 md:p-8 space-y-6 max-w-4xl">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 space-y-6 animate-in fade-in duration-300">
      
      {/* 1. HEADER & BREADCRUMBS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800 tracking-tight">
            Contracts
          </h1>
          <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium mt-1">
            <Link href="/profile" className="hover:text-slate-600 transition-colors">Profile</Link>
            <span>/</span>
            <Link href="/sales/orders" className="hover:text-slate-600 transition-colors">Contracts</Link>
            <span>/</span>
            <span className="text-slate-500 font-semibold">Edit Contract</span>
          </div>
        </div>

        <Button
          variant="outline"
          asChild
          className="text-xs h-9 gap-1.5 border-slate-200 text-slate-700 hover:bg-slate-100 self-start sm:self-auto cursor-pointer"
        >
          <Link href="/sales/orders">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Contracts
          </Link>
        </Button>
      </div>

      {/* 2. FORM CARD (MATCHING SCREENSHOT 3) */}
      <Card className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <CardContent className="p-6 md:p-8">
          <h2 className="text-lg font-bold text-[#101b38] mb-6">
            Edit Contract
          </h2>

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
              
              {/* Row 1, Col 1: Contract Number */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">Contract Number</Label>
                <Input
                  name="contractNumber"
                  value={formData.contractNumber}
                  onChange={handleInputChange}
                  placeholder="Enter Contract Number"
                  className="h-10 text-xs rounded-md border-slate-200 bg-white placeholder:text-slate-400 focus-visible:ring-[#101b38]"
                  required
                />
              </div>

              {/* Row 1, Col 2: Customer */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">Customer</Label>
                <Select value={formData.customerId} onValueChange={handleCustomerChange}>
                  <SelectTrigger className="h-10 text-xs rounded-md border-slate-200 bg-white placeholder:text-slate-400">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {customers.map(c => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.companyName || c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Row 2, Col 1: Product */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">Product</Label>
                <Select value={formData.productId} onValueChange={handleProductChange}>
                  <SelectTrigger className="h-10 text-xs rounded-md border-slate-200 bg-white placeholder:text-slate-400">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {products.map(p => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Row 2, Col 2: Price */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">Price</Label>
                <Input
                  name="price"
                  type="number"
                  step="0.01"
                  value={formData.price}
                  onChange={handleInputChange}
                  placeholder="0.00"
                  className="h-10 text-xs rounded-md border-slate-200 bg-white placeholder:text-slate-400 focus-visible:ring-[#101b38]"
                  required
                />
              </div>

              {/* Row 3, Col 1: Quantity */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">Quantity</Label>
                <Input
                  name="quantity"
                  type="number"
                  step="any"
                  value={formData.quantity}
                  onChange={handleInputChange}
                  placeholder="0"
                  className="h-10 text-xs rounded-md border-slate-200 bg-white placeholder:text-slate-400 focus-visible:ring-[#101b38]"
                  required
                />
              </div>

              {/* Row 3, Col 2: Status */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">Status</Label>
                <Select 
                  value={formData.status} 
                  onValueChange={(val) => setFormData(prev => ({ ...prev, status: val }))}
                >
                  <SelectTrigger className="h-10 text-xs rounded-md border-slate-200 bg-white">
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {CONTRACT_STATUS_OPTIONS.map(opt => (
                      <SelectItem key={opt} value={opt} className="text-xs">
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Row 4, Col 1: PDF File */}
              <div className="space-y-1.5">
                <Label className="text-xs font-normal text-slate-500">PDF</Label>
                <div className="border border-slate-200 rounded-md p-2 bg-white space-y-2">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx"
                    onChange={handleFileChange}
                    className="text-xs text-slate-600 file:mr-4 file:py-1.5 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
                  />
                  {formData.pdfUrl && (
                    <div className="flex items-center gap-2 pt-1 text-xs text-slate-500">
                      <FileText className="w-4 h-4 text-blue-600" />
                      <span>Current File:</span>
                      <a 
                        href={formData.pdfUrl} 
                        target="_blank" 
                        rel="noreferrer"
                        className="text-blue-600 font-semibold hover:underline truncate max-w-xs"
                      >
                        {formData.fileName || 'View uploaded PDF'}
                      </a>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Right Submit Button */}
            <div className="flex justify-end gap-3 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push('/sales/orders')}
                className="text-xs h-10 px-5 rounded-md border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="bg-[#101b38] hover:bg-[#182346] text-white px-6 h-10 rounded-md font-bold text-xs cursor-pointer shadow-sm transition-all"
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  "Update Contract"
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
