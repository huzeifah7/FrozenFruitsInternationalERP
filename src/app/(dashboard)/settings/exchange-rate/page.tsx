'use client';

import React, { useMemo, useState } from 'react';
import {
  collection,
  query,
  orderBy,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} from '@/firebase/firestore-override';
import { useFirestore, useCollection, useMemoFirebase, useUser } from '@/firebase';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import {
  ArrowLeftRight,
  Calendar,
  Edit2,
  Loader2,
  MoreVertical,
  Plus,
  Search,
  Trash2,
  User,
} from 'lucide-react';

interface ExchangeRateRecord {
  id: string;
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  effectiveDate: string;
  note?: string;
  createdBy?: string;
  createdAt?: { seconds: number };
}

const CURRENCIES = ['EUR', 'USD', 'GBP', 'MAD'];

const emptyForm = {
  fromCurrency: 'EUR',
  toCurrency: 'MAD',
  rate: '',
  effectiveDate: new Date().toISOString().split('T')[0],
  note: '',
};

export default function ExchangeRatePage() {
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const ratesQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'exchange_rates'), orderBy('effectiveDate', 'desc'));
  }, [db, user]);

  const { data: rates, isLoading } = useCollection<ExchangeRateRecord>(ratesQuery);

  const filteredRates = useMemo(() => {
    if (!rates) return [];
    const term = searchTerm.trim().toLowerCase();
    if (!term) return rates;
    return rates.filter((r) =>
      `${r.fromCurrency} ${r.toCurrency} ${r.effectiveDate} ${r.note || ''}`
        .toLowerCase()
        .includes(term)
    );
  }, [rates, searchTerm]);

  const openCreateDialog = () => {
    setEditingId(null);
    setForm({
      ...emptyForm,
      effectiveDate: new Date().toISOString().split('T')[0],
    });
    setDialogOpen(true);
  };

  const openEditDialog = (record: ExchangeRateRecord) => {
    setEditingId(record.id);
    setForm({
      fromCurrency: record.fromCurrency || 'EUR',
      toCurrency: record.toCurrency || 'MAD',
      rate: String(record.rate ?? ''),
      effectiveDate: record.effectiveDate || new Date().toISOString().split('T')[0],
      note: record.note || '',
    });
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db) return;

    const numericRate = Number(form.rate);
    if (!numericRate || numericRate <= 0) {
      toast({
        title: 'Invalid Rate',
        description: 'Exchange rate must be greater than 0.',
        variant: 'destructive',
      });
      return;
    }

    if (form.fromCurrency === form.toCurrency) {
      toast({
        title: 'Invalid Pair',
        description: 'Source and target currencies must be different.',
        variant: 'destructive',
      });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        fromCurrency: form.fromCurrency,
        toCurrency: form.toCurrency,
        rate: numericRate,
        effectiveDate: form.effectiveDate,
        note: form.note.trim(),
        updatedAt: serverTimestamp(),
      };

      if (editingId) {
        await updateDoc(doc(db, 'exchange_rates', editingId), payload);
        toast({
          title: 'Exchange Rate Updated',
          description: `${form.fromCurrency}/${form.toCurrency} updated to ${numericRate}.`,
        });
      } else {
        await addDoc(collection(db, 'exchange_rates'), {
          ...payload,
          createdBy: user?.email || 'System',
          createdAt: serverTimestamp(),
        });
        toast({
          title: 'Exchange Rate Added',
          description: `${form.fromCurrency}/${form.toCurrency} saved at ${numericRate}.`,
        });
      }

      setDialogOpen(false);
    } catch (error) {
      console.error('Error saving exchange rate:', error);
      toast({
        title: 'Error',
        description: 'Failed to save exchange rate.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!db || !confirm('Are you sure you want to delete this exchange rate?')) return;
    try {
      await deleteDoc(doc(db, 'exchange_rates', id));
      toast({
        title: 'Exchange Rate Deleted',
        description: 'The exchange rate entry has been removed.',
      });
    } catch (error) {
      console.error('Error deleting exchange rate:', error);
      toast({
        title: 'Error',
        description: 'Failed to delete exchange rate.',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="p-8 space-y-8 animate-in fade-in duration-500 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-widest mb-1">
            <span>Profile</span>
            <span className="opacity-40">/</span>
            <span className="text-primary">Exchange Rate</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-primary uppercase">Exchange Rate</h1>
          <p className="text-muted-foreground font-medium">
            Configure currency conversion rates and effective dates across ERP operations.
          </p>
        </div>

        <Button
          onClick={openCreateDialog}
          className="gap-2 bg-primary hover:bg-primary/90 shadow-lg shadow-primary/20 h-12 px-8 rounded-xl font-bold uppercase tracking-widest transition-all"
        >
          <Plus size={18} /> Add Exchange Rate
        </Button>
      </div>

      <Card className="border-none shadow-xl rounded-2xl bg-white overflow-hidden">
        <CardHeader className="p-6 border-b bg-muted/30 flex flex-row items-center justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="text-lg font-bold text-primary flex items-center gap-2 uppercase tracking-tighter">
              <ArrowLeftRight className="size-5" /> Exchange Rates Registry
            </CardTitle>
            <CardDescription className="text-xs">
              Active and historical conversion rates configured in settings.
            </CardDescription>
          </div>
          <div className="relative w-72 group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground group-focus-within:text-primary transition-colors h-4 w-4" />
            <Input
              placeholder="Search currency or date..."
              className="pl-10 h-11 border-primary/10 bg-white/50 focus:bg-white transition-all focus:ring-primary/20"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <Table>
            <TableHeader className="bg-primary/5">
              <TableRow className="hover:bg-transparent border-none">
                <TableHead className="text-[10px] font-bold uppercase tracking-widest text-primary/70 py-4">
                  Currency Pair
                </TableHead>
                <TableHead className="text-[10px] font-bold uppercase tracking-widest text-primary/70 py-4 text-center">
                  Rate
                </TableHead>
                <TableHead className="text-[10px] font-bold uppercase tracking-widest text-primary/70 py-4">
                  Effective Date
                </TableHead>
                <TableHead className="text-[10px] font-bold uppercase tracking-widest text-primary/70 py-4">
                  Notes
                </TableHead>
                <TableHead className="text-[10px] font-bold uppercase tracking-widest text-primary/70 py-4">
                  Created By
                </TableHead>
                <TableHead className="py-4 text-right" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i} className="border-none">
                    <TableCell colSpan={6} className="py-6">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredRates.length === 0 ? (
                <TableRow className="border-none">
                  <TableCell colSpan={6} className="h-56 text-center text-muted-foreground font-medium italic opacity-60">
                    <div className="flex flex-col items-center gap-3">
                      <ArrowLeftRight className="h-10 w-10 opacity-15" />
                      <span>No exchange rates configured yet. Click &quot;Add Exchange Rate&quot; to create one.</span>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredRates.map((item) => (
                  <TableRow key={item.id} className="hover:bg-primary/[0.02] transition-colors border-b border-muted/20">
                    <TableCell className="font-bold text-sm text-primary">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="bg-primary/5 text-primary border-primary/15 font-black">
                          1 {item.fromCurrency}
                        </Badge>
                        <span className="text-muted-foreground text-xs">→</span>
                        <Badge variant="outline" className="bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/20 font-black">
                          {item.toCurrency}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="text-center font-black text-sm text-slate-800">
                      {Number(item.rate).toFixed(4)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                        <Calendar size={12} className="opacity-50" />
                        {item.effectiveDate || '-'}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                      {item.note || '-'}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <User size={12} className="opacity-50" />
                        {item.createdBy?.split('@')[0] || 'System'}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-full"
                          >
                            <MoreVertical size={16} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40 p-1 rounded-xl shadow-2xl border-primary/10">
                          <DropdownMenuItem
                            className="gap-2 cursor-pointer py-2 font-bold text-xs uppercase text-primary"
                            onClick={() => openEditDialog(item)}
                          >
                            <Edit2 size={14} /> Edit Rate
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="gap-2 cursor-pointer py-2 font-bold text-xs uppercase text-destructive focus:text-destructive"
                            onClick={() => handleDelete(item.id)}
                          >
                            <Trash2 size={14} /> Delete Rate
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-primary font-black uppercase tracking-tight">
              {editingId ? 'Edit Exchange Rate' : 'Add Exchange Rate'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Enter the conversion rate and effective date.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-600">From Currency</Label>
                <Select
                  value={form.fromCurrency}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, fromCurrency: value }))}
                >
                  <SelectTrigger className="h-10 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((cur) => (
                      <SelectItem key={cur} value={cur}>
                        {cur}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-600">To Currency</Label>
                <Select
                  value={form.toCurrency}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, toCurrency: value }))}
                >
                  <SelectTrigger className="h-10 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((cur) => (
                      <SelectItem key={cur} value={cur}>
                        {cur}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-600">Exchange Rate</Label>
                <Input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  required
                  placeholder="e.g. 10.8500"
                  value={form.rate}
                  onChange={(e) => setForm((prev) => ({ ...prev, rate: e.target.value }))}
                  className="h-10 rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-bold text-slate-600">Effective Date</Label>
                <Input
                  type="date"
                  required
                  value={form.effectiveDate}
                  onChange={(e) => setForm((prev) => ({ ...prev, effectiveDate: e.target.value }))}
                  className="h-10 rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold text-slate-600">Notes (Optional)</Label>
              <Input
                placeholder="Optional note or source..."
                value={form.note}
                onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                className="h-10 rounded-xl"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} className="rounded-xl">
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="rounded-xl bg-primary hover:bg-primary/90 gap-2">
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingId ? 'Save Changes' : 'Create Rate'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
