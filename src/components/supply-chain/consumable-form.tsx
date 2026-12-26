'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from '@/firebase/firestore-override';
import { useFirestore, useUser } from '@/firebase';
import { usePermissions } from '@/hooks/use-permissions';
import {
  checkConsumableDuplicate,
  CONSUMABLE_UNITS,
  DAILY_REPORT_SLOTS,
  normalizeConsumableName,
  validateThresholdLevels,
  type ConsumableUnit,
} from '@/lib/consumables-logic';
import { isFeuillard } from '@/lib/stock-situation-utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MultiSelect } from '@/components/ui/multi-select';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  BarChart2,
  ChevronLeft,
  Loader2,
  Package2,
  Save,
  Users,
} from 'lucide-react';

interface ConsumableFormProps {
  mode: 'add' | 'edit';
  recordId?: string;
}

interface SupplierItem {
  id: string;
  name: string;
  source: 'supply_chain' | 'legacy';
}

export function ConsumableForm({ mode, recordId }: ConsumableFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { canAdd, canUpdate } = usePermissions('supply-chain.consumables');
  const { toast } = useToast();

  const [loadingInit, setLoadingInit] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [suppliersList, setSuppliersList] = useState<SupplierItem[]>([]);

  // Form fields
  const [name, setName] = useState('');
  const [isPackaging, setIsPackaging] = useState(false);
  const [weightPerUnit, setWeightPerUnit] = useState('');
  const [emptyTareKg, setEmptyTareKg] = useState('');
  const [feuillardPerPallet, setFeuillardPerPallet] = useState('');
  const [unit, setUnit] = useState<ConsumableUnit>('PCS');
  const [criticalLevel, setCriticalLevel] = useState('0');
  const [averageLevel, setAverageLevel] = useState('0');
  const [dailyReportSlot, setDailyReportSlot] = useState('');
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);

  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!db) return;
    let active = true;

    const loadAll = async () => {
      setLoadingInit(true);
      try {
        const [scSupSnap, legacySupSnap] = await Promise.all([
          getDocs(collection(db, 'supply_chain_suppliers')).catch(() => ({ docs: [] as any[] })),
          getDocs(collection(db, 'suppliers')).catch(() => ({ docs: [] as any[] })),
        ]);

        if (!active) return;

        // Primary source: supply_chain_suppliers; include legacy suppliers only if name not already present
        const byId = new Map<string, SupplierItem>();
        const seenNames = new Set<string>();

        (scSupSnap as any).docs.forEach((d: any) => {
          const data = d.data();
          const label = String(data.name || data.supplierName || '').trim();
          if (label) {
            byId.set(d.id, { id: d.id, name: label, source: 'supply_chain' });
            seenNames.add(label.toLowerCase());
          }
        });

        (legacySupSnap as any).docs.forEach((d: any) => {
          const data = d.data();
          const label = String(data.name || data.supplierName || '').trim();
          if (label && !seenNames.has(label.toLowerCase())) {
            byId.set(d.id, { id: d.id, name: label, source: 'legacy' });
            seenNames.add(label.toLowerCase());
          }
        });

        const sortedSuppliers = Array.from(byId.values()).sort((a, b) =>
          a.name.localeCompare(b.name)
        );
        setSuppliersList(sortedSuppliers);

        if (mode === 'edit' && recordId) {
          const snap = await getDoc(doc(db, 'consumables', recordId));
          if (!snap.exists()) {
            toast({
              variant: 'destructive',
              title: 'Not Found',
              description: 'Consumable record not found.',
            });
            router.push('/supply-chain/consumables');
            return;
          }

          if (!active) return;
          const d = snap.data();
          setName(d.name || '');
          setIsPackaging(Boolean(d.is_packaging));
          setWeightPerUnit(
            d.weight_per_unit !== undefined && d.weight_per_unit !== null
              ? String(d.weight_per_unit)
              : ''
          );
          setEmptyTareKg(
            d.emptyTareKg !== undefined && d.emptyTareKg !== null
              ? String(d.emptyTareKg)
              : ''
          );
          setFeuillardPerPallet(
            d.feuillardConsumptionPerPallet !== undefined &&
              d.feuillardConsumptionPerPallet !== null
              ? String(d.feuillardConsumptionPerPallet)
              : ''
          );
          setUnit((d.unit as ConsumableUnit) || 'PCS');
          setCriticalLevel(String(d.critical_level ?? 0));
          setAverageLevel(String(d.average_level ?? 0));
          setDailyReportSlot(d.dailyReportSlot || '');
          setDescription(d.description || '');
          setIsActive(d.isActive !== false);

          // Resolve selected supplier IDs (supports both new `supplierIds` and legacy name-based `suppliers`)
          if (Array.isArray(d.supplierIds) && d.supplierIds.length > 0) {
            setSelectedSupplierIds(d.supplierIds);
          } else if (Array.isArray(d.suppliers) && d.suppliers.length > 0) {
            const matchedIds: string[] = [];
            d.suppliers.forEach((rawName: string) => {
              const found = sortedSuppliers.find(
                (s) =>
                  s.id === rawName ||
                  s.name.toLowerCase() === String(rawName || '').trim().toLowerCase()
              );
              if (found) matchedIds.push(found.id);
            });
            setSelectedSupplierIds(matchedIds);
          }
        }
      } catch (err) {
        console.error('Error initializing ConsumableForm:', err);
      } finally {
        if (active) setLoadingInit(false);
      }
    };

    loadAll();
    return () => {
      active = false;
    };
  }, [db, mode, recordId, router, toast]);

  const supplierOptions = useMemo(
    () =>
      suppliersList.map((s) => ({
        value: s.id,
        label: s.name,
      })),
    [suppliersList]
  );

  const showFeuillardField = useMemo(() => isFeuillard(name), [name]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!db || !user) return;

    if (mode === 'add' && !canAdd) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to add consumables.',
      });
      return;
    }
    if (mode === 'edit' && !canUpdate) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to edit consumables.',
      });
      return;
    }

    const nextErrors: Record<string, string> = {};
    if (!name.trim()) nextErrors.name = 'Consumable Name is required';

    const crit = Number(criticalLevel || 0);
    const avg = Number(averageLevel || 0);
    const thresholdCheck = validateThresholdLevels(crit, avg);
    if (!thresholdCheck.valid) {
      nextErrors.average_level = thresholdCheck.message || 'Invalid level';
    }

    if (isPackaging && weightPerUnit !== '' && Number(weightPerUnit) < 0) {
      nextErrors.weight_per_unit = 'Net capacity must be >= 0';
    }
    if (isPackaging && emptyTareKg !== '' && Number(emptyTareKg) < 0) {
      nextErrors.emptyTareKg = 'Empty tare must be >= 0';
    }
    if (showFeuillardField && feuillardPerPallet !== '' && Number(feuillardPerPallet) < 0) {
      nextErrors.feuillard = 'Consumption must be >= 0';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please fix the highlighted fields.',
      });
      return;
    }

    setErrors({});
    setIsSubmitting(true);

    try {
      const isDuplicate = await checkConsumableDuplicate(
        db,
        name,
        mode === 'edit' ? recordId : undefined
      );
      if (isDuplicate) {
        setErrors({ name: 'A consumable with this name already exists.' });
        toast({
          variant: 'destructive',
          title: 'Duplicate Consumable',
          description: `"${name.trim()}" already exists in the catalog.`,
        });
        setIsSubmitting(false);
        return;
      }

      const resolvedSupplierNames = selectedSupplierIds
        .map((sid) => suppliersList.find((s) => s.id === sid)?.name || '')
        .filter(Boolean);

      const payload: Record<string, any> = {
        name: name.trim(),
        normalizedName: normalizeConsumableName(name),
        is_packaging: isPackaging,
        weight_per_unit: isPackaging ? Number(weightPerUnit || 0) : 0,
        emptyTareKg: isPackaging ? Number(emptyTareKg || 0) : 0,
        feuillardConsumptionPerPallet: showFeuillardField
          ? Number(feuillardPerPallet || 0)
          : 0,
        unit,
        critical_level: crit,
        average_level: avg,
        dailyReportSlot: dailyReportSlot || null,
        supplierIds: selectedSupplierIds,
        suppliers: resolvedSupplierNames, // cached display names for stock-situation compatibility
        description: description.trim(),
        isActive,
        updated_at: serverTimestamp(),
        updated_by: user.email || user.uid,
        updated_by_name: user.displayName || user.email?.split('@')[0] || '',
      };

      if (mode === 'edit' && recordId) {
        await updateDoc(doc(db, 'consumables', recordId), payload);
        toast({
          title: 'Consumable Updated',
          description: `"${name.trim()}" was updated successfully.`,
        });
      } else {
        await addDoc(collection(db, 'consumables'), {
          ...payload,
          created_at: serverTimestamp(),
          created_by: user.email || user.uid,
          created_by_name: user.displayName || user.email?.split('@')[0] || '',
        });
        toast({
          title: 'Consumable Added',
          description: `"${name.trim()}" was registered successfully.`,
        });
      }

      router.push('/supply-chain/consumables');
    } catch (err: any) {
      console.error('Error saving consumable:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save consumable.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loadingInit) {
    return (
      <div className="p-6 md:p-8 max-w-4xl mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-[460px] w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-4xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => router.push('/supply-chain/consumables')}
          className="h-9 w-9 rounded-lg border-slate-200 bg-white cursor-pointer"
        >
          <ChevronLeft className="size-4" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            {mode === 'edit' ? 'Edit Consumable' : 'Add Consumable'}
          </h1>
          <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
            <Link href="/overview" className="hover:text-[#193A7B]">
              Profile
            </Link>
            <span>/</span>
            <Link
              href="/supply-chain/consumables"
              className="hover:text-[#193A7B] font-medium text-slate-700"
            >
              Consumables
            </Link>
            <span>/</span>
            <span className="text-slate-400">{mode === 'edit' ? 'Edit' : 'Add'}</span>
          </nav>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        <Card className="border border-slate-200/90 shadow-2xs rounded-xl bg-white overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-[#193A7B]">Consumable Specifications</h2>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-200">
                <Checkbox
                  id="is_packaging"
                  checked={isPackaging}
                  onCheckedChange={(checked) => setIsPackaging(Boolean(checked))}
                />
                <Label
                  htmlFor="is_packaging"
                  className="text-xs font-semibold text-[#193A7B] cursor-pointer"
                >
                  Packaging Material (Production Output)
                </Label>
              </div>
              {mode === 'edit' && (
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-200">
                  <Checkbox
                    id="is_active"
                    checked={isActive}
                    onCheckedChange={(checked) => setIsActive(Boolean(checked))}
                  />
                  <Label htmlFor="is_active" className="text-xs font-semibold text-slate-700 cursor-pointer">
                    Active
                  </Label>
                </div>
              )}
            </div>
          </div>

          <CardContent className="p-6 md:p-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Name */}
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">
                  Consumable Name <span className="text-rose-500">*</span>
                </Label>
                <div className="relative">
                  <Package2 className="size-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    error={!!errors.name}
                    placeholder="e.g. Carton 10 KG, PL 20 KG, Film Alimentaire, FEUILLARD..."
                    className="h-10 pl-9 rounded-md border-slate-200 text-xs font-medium"
                  />
                </div>
                <FieldError message={errors.name} />
              </div>

              {/* Unit & Daily Report Slot */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Unit of Measure</Label>
                <Select value={unit} onValueChange={(v) => setUnit(v as ConsumableUnit)}>
                  <SelectTrigger className="h-10 rounded-md border-slate-200 text-xs font-medium">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONSUMABLE_UNITS.map((u) => (
                      <SelectItem key={u} value={u}>
                        {u}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">
                  Daily Report Section 6 Slot (Optional)
                </Label>
                <Select
                  value={dailyReportSlot || '__none__'}
                  onValueChange={(v) => setDailyReportSlot(v === '__none__' ? '' : v)}
                >
                  <SelectTrigger className="h-10 rounded-md border-slate-200 text-xs font-medium">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {DAILY_REPORT_SLOTS.map((slot) => (
                      <SelectItem key={slot.value} value={slot.value}>
                        {slot.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Packaging Weights (Clearly Separated Capacity vs Empty Tare!) */}
              {isPackaging && (
                <>
                  <div className="space-y-1.5 bg-sky-50/60 border border-sky-200/80 rounded-lg p-4">
                    <Label className="text-xs font-semibold text-[#193A7B]">
                      Standard Net Capacity (KG / Carton)
                    </Label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={weightPerUnit}
                      onChange={(e) => setWeightPerUnit(e.target.value)}
                      error={!!errors.weight_per_unit}
                      placeholder="e.g. 10 or 20"
                      className="h-10 rounded-md border-sky-200 bg-white text-xs font-bold tabular-nums"
                    />
                    <FieldError message={errors.weight_per_unit} />
                    <p className="text-[11px] text-slate-500">
                      Filled fruit capacity per carton (used in Daily Report Section 3: Boxes × KG).
                    </p>
                  </div>

                  <div className="space-y-1.5 bg-slate-50 border border-slate-200/80 rounded-lg p-4">
                    <Label className="text-xs font-semibold text-slate-700">
                      Empty Box Tare Weight (KG / Box — Optional)
                    </Label>
                    <Input
                      type="number"
                      step="0.001"
                      min="0"
                      value={emptyTareKg}
                      onChange={(e) => setEmptyTareKg(e.target.value)}
                      error={!!errors.emptyTareKg}
                      placeholder="e.g. 0.450"
                      className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium tabular-nums"
                    />
                    <FieldError message={errors.emptyTareKg} />
                    <p className="text-[11px] text-slate-500">
                      Weight of one empty carton/crate for weighing scale tare reference.
                    </p>
                  </div>
                </>
              )}

              {/* Feuillard Per Pallet */}
              {showFeuillardField && (
                <div className="md:col-span-2 space-y-1.5 bg-emerald-50/60 border border-emerald-200/80 rounded-lg p-4">
                  <Label className="text-xs font-semibold text-emerald-800">
                    Feuillard Consumption Per Pallet (KG)
                  </Label>
                  <Input
                    type="number"
                    step="0.001"
                    min="0"
                    value={feuillardPerPallet}
                    onChange={(e) => setFeuillardPerPallet(e.target.value)}
                    error={!!errors.feuillard}
                    placeholder="e.g. 0.207"
                    className="h-10 rounded-md border-emerald-200 bg-white text-xs font-bold text-emerald-800 tabular-nums"
                  />
                  <FieldError message={errors.feuillard} />
                  <p className="text-[11px] text-emerald-700/80">
                    Automatically logs an OUT movement in Supply Chain Stock Situation for every
                    Production Output pallet saved.
                  </p>
                </div>
              )}

              {/* Critical & Average Thresholds */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5 text-rose-500" /> Critical Level
                </Label>
                <Input
                  type="number"
                  min="0"
                  value={criticalLevel}
                  onChange={(e) => setCriticalLevel(e.target.value)}
                  className="h-10 rounded-md border-slate-200 text-xs font-medium tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                  <BarChart2 className="size-3.5 text-amber-500" /> Average Level (≥ Critical)
                </Label>
                <Input
                  type="number"
                  min="0"
                  value={averageLevel}
                  onChange={(e) => setAverageLevel(e.target.value)}
                  error={!!errors.average_level}
                  className="h-10 rounded-md border-slate-200 text-xs font-medium tabular-nums"
                />
                <FieldError message={errors.average_level} />
              </div>

              {/* Associated Supply Chain Suppliers */}
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                  <Users className="size-3.5 text-[#0284C7]" /> Associated Supply Chain Suppliers
                </Label>
                <MultiSelect
                  selected={selectedSupplierIds}
                  onChange={setSelectedSupplierIds}
                  options={supplierOptions}
                  placeholder="Select associated suppliers..."
                  searchPlaceholder="Search supply chain suppliers..."
                />
              </div>

              {/* Description */}
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-medium text-slate-600">Technical Description</Label>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Dimensions, material grade, usage notes..."
                  className="min-h-[96px] rounded-md border-slate-200 text-xs resize-y"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push('/supply-chain/consumables')}
                className="h-10 px-5 rounded-lg border-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="h-10 px-6 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-bold gap-2 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Save className="size-4" />
                    {mode === 'edit' ? 'Update Consumable' : 'Register Consumable'}
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
