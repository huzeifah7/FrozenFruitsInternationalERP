'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { 
  collection, 
  addDoc, 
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
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';
import { CONTRACT_STATUS_OPTIONS } from '../page';
import {
  allocateNextOrderPoNumber,
  computeOrderTotals,
  normalizeOrderStatus,
  resolveCustomerCurrency,
} from '@/lib/orders-logic';

export default function AddContractPage() {
  const router = useRouter();
  const db = useFirestore();
  const storage = useStorage();
  const { user } = useUser();
  const { toast } = useToast();

  const [loading, setLoading] = useState(false);
  const [customers, setCustomers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);

  // Form State matching Screenshot 3
  const [formData, setFormData] = useState({
    contractNumber: '',
    customerId: '',
    customerName: '',
    productId: '',
    productName: '',
    price: '',
    quantity: '',
    status: 'Confirmed',
  });

  const [pdfFile, setPdfFile] = useState<File | null>(null);

  // Fetch dynamic Customers and Products
  useEffect(() => {
    if (!db) return;

    const fetchDropdownData = async () => {
      try {
        const [customerSnap, productSnap] = await Promise.all([
          getDocs(collection(db, 'customers')),
          getDocs(collection(db, 'products'))
        ]);

        const custList = customerSnap.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        })).sort((a: any, b: any) => 
          (a.companyName || a.name || '').localeCompare(b.companyName || b.name || '')
        );
        setCustomers(custList);

        const prodList = productSnap.docs.map(doc => {
          const d = doc.data();
          const pName = d.productName || d.name || '';
          const pType = d.type || d.productType || '';
          const displayName = pType ? `${pName} - ${pType}` : pName;
          return {
            id: doc.id,
            displayName: displayName || doc.id,
            ...d
          };
        }).sort((a: any, b: any) => a.displayName.localeCompare(b.displayName));
        setProducts(prodList);
      } catch (err) {
        console.error("Error fetching customers/products:", err);
      }
    };

    fetchDropdownData();
  }, [db]);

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
    if (!db) return;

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

    setLoading(true);
    try {
      let pdfUrl = '';
      let fileName = '';

      if (pdfFile && storage) {
        fileName = pdfFile.name;
        const storageRef = ref(storage, `contracts/pdfs/${Date.now()}_${fileName}`);
        const snapshot = await uploadBytes(storageRef, pdfFile);
        pdfUrl = await getDownloadURL(snapshot.ref);
      }

      const finalPoNumber =
        formData.contractNumber.trim() || (await allocateNextOrderPoNumber(db));
      const selectedCustomer = customers.find((c) => c.id === formData.customerId);
      const currencyInfo = resolveCustomerCurrency(selectedCustomer);
      const qty = Number(formData.quantity) || 0;
      const prc = Number(formData.price) || 0;
      const { totalAmount } = computeOrderTotals(null, qty, prc);
      const canonicalStatus = normalizeOrderStatus(formData.status || 'Confirmed');

      await addDoc(collection(db, 'orders'), {
        contractNumber: finalPoNumber,
        poNumber: finalPoNumber,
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
        quantityLoaded: 0,
        remainingQuantity: qty,
        progressStatus: '0.00%',
        status: canonicalStatus,
        pdfUrl: pdfUrl,
        fileName: fileName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: user?.uid || 'Admin',
        createdByDisplayName: user?.displayName || user?.email?.split('@')[0] || 'Admin',
        updatedBy: user?.uid || 'Admin',
        updatedByDisplayName: user?.displayName || user?.email?.split('@')[0] || 'Admin',
      });

      toast({
        title: "Contract Added",
        description: `Order ${finalPoNumber} (${currencyInfo.code}) created successfully.`
      });

      router.push('/sales/orders');
    } catch (err: any) {
      console.error("Error creating contract:", err);
      toast({
        variant: "destructive",
        title: "Creation Failed",
        description: err.message || "Failed to save contract."
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-6 md:p-8 space-y-6 animate-in fade-in duration-300">
      
      {/* 1. HEADER & BREADCRUMBS (MATCHING SCREENSHOT 3) */}
      <div>
        <h1 className="text-2xl font-semibold text-slate-800 tracking-tight">
          Contracts
        </h1>
        <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium mt-1">
          <Link href="/profile" className="hover:text-slate-600 transition-colors">Profile</Link>
          <span>/</span>
          <Link href="/sales/orders" className="hover:text-slate-600 transition-colors">Contracts</Link>
          <span>/</span>
          <span className="text-slate-500 font-semibold">Add Contract</span>
        </div>
      </div>

      {/* 2. FORM CARD (MATCHING SCREENSHOT 3) */}
      <Card className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <CardContent className="p-6 md:p-8">
          <h2 className="text-lg font-bold text-[#101b38] mb-6">
            Add Contract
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
                <div className="border border-slate-200 rounded-md p-1 bg-white">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx"
                    onChange={handleFileChange}
                    className="text-xs text-slate-600 file:mr-4 file:py-1.5 file:px-3 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200 cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Bottom Right Submit Button */}
            <div className="flex justify-end pt-4">
              <Button
                type="submit"
                disabled={loading}
                className="bg-[#101b38] hover:bg-[#182346] text-white px-6 h-10 rounded-md font-bold text-xs cursor-pointer shadow-sm transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  "Add Contract"
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}