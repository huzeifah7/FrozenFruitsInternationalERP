'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { useFirestore, useUser } from '@/firebase';
import { useAuthContext } from '@/components/auth-provider';
import { useSeason } from '@/contexts/SeasonContext';
import { usePermissions } from '@/hooks/use-permissions';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from '@/firebase/firestore-override';
import {
  allocateNextOutputBarcode,
  computeOperationalShift,
  computeOutputHeaderRollup,
  computePalletNetWeight,
  extractPackagingWeightKg,
  getProductDisplayName,
  isSemiFinishedOutput,
  printProductionOutputThermalLabel,
  type OutputStageType,
} from '@/lib/production-output-logic';
import { generateProductionOutputPDF } from '@/lib/export-production-output-pdf';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  ChevronLeft,
  Download,
  Loader2,
  Lock,
  Package,
  Plus,
  Printer,
  Save,
  Trash2,
} from 'lucide-react';

interface OutputItemRow {
  id: string;
  productId: string;
  outputType: OutputStageType;
  numberOfBoxes: string;
  grossWeight: string;
  boxWeight: string;
  palletWeight: string;
  netWeight: string;
  caliber?: string;
}

interface ProductionOutputFormProps {
  mode: 'add' | 'edit';
  recordId?: string;
}

const makeRowId = () => `poi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function ProductionOutputForm({ mode, recordId }: ProductionOutputFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { profile } = useAuthContext();
  const { currentSeason } = useSeason();
  const { canAdd, canUpdate } = usePermissions('production.output');
  const { toast } = useToast();

  // Reference Collections
  const [locations, setLocations] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [consumables, setConsumables] = useState<any[]>([]);
  const [rawMaterials, setRawMaterials] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Header State
  const initialNow = useMemo(() => format(new Date(), "yyyy-MM-dd'T'HH:mm"), []);
  const initialShiftInfo = useMemo(() => computeOperationalShift(initialNow), [initialNow]);

  const [existingBarcode, setExistingBarcode] = useState('');
  const [oldLocationId, setOldLocationId] = useState('');
  const [dateTime, setDateTime] = useState(initialNow);
  const [shift, setShift] = useState<'1' | '2'>(String(initialShiftInfo.shiftNumber) as '1' | '2');
  const [shiftDate, setShiftDate] = useState(initialShiftInfo.shiftDate);
  const [locationId, setLocationId] = useState('');
  const [packagingTypeId, setPackagingTypeId] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [rawMaterialId, setRawMaterialId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [orderPoId, setOrderPoId] = useState('');
  const [remark, setRemark] = useState('');

  // RM Lot Autocomplete state
  const [showLotSuggestions, setShowLotSuggestions] = useState(false);
  const lotBlurTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Items State
  const [items, setItems] = useState<OutputItemRow[]>([
    {
      id: makeRowId(),
      productId: '',
      outputType: 'Semi Finished',
      numberOfBoxes: '',
      grossWeight: '',
      boxWeight: '0',
      palletWeight: '0',
      netWeight: '0',
    },
  ]);

  const [errors, setErrors] = useState<Record<string, string>>({});

  // Role-based Location Lock on Add for non-admin station operators
  const isLocationLocked = useMemo(() => {
    if (mode === 'edit') return false;
    const roleStr = String(profile?.role || '').toLowerCase();
    const isAdminOrManager =
      !roleStr ||
      roleStr.includes('admin') ||
      roleStr.includes('manager') ||
      roleStr.includes('director') ||
      roleStr.includes('super');
    return !isAdminOrManager && Boolean(profile?.locationId);
  }, [mode, profile]);

  const selectableLocations = useMemo(() => {
    if (isLocationLocked && profile?.locationId) {
      const matched = locations.filter((l) => l.id === profile.locationId);
      if (matched.length > 0) return matched;
    }
    return locations;
  }, [locations, isLocationLocked, profile]);

  // Packaging consumables (prefer is_packaging === true)
  const packagingOptions = useMemo(() => {
    const flagged = consumables.filter((c) => c.is_packaging === true);
    const source = flagged.length > 0 ? flagged : consumables;
    return source
      .map((c) => {
        const kg = extractPackagingWeightKg(c);
        const name = c.name || c.consumableName || c.id;
        return {
          id: c.id,
          name,
          kg,
          label: kg > 0 ? `${name} (${kg} KG)` : name,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [consumables]);

  // Active-season Orders filtered by Confirmed or In Process
  const eligibleOrders = useMemo(() => {
    return orders.filter((o) => {
      if (o.id === orderPoId) return true;
      const st = String(o.status || '').toLowerCase();
      return st === 'confirmed' || st === 'in process' || st === 'in-production';
    });
  }, [orders, orderPoId]);

  // Load reference collections & existing doc (on edit)
  useEffect(() => {
    if (!db) return;
    let active = true;

    const loadAll = async () => {
      setLoadingInit(true);
      try {
        const [locSnap, prodSnap, consSnap, rmSnap, supSnap, ordSnap] = await Promise.all([
          getDocs(collection(db, 'processing_lines')),
          getDocs(collection(db, 'products')),
          getDocs(collection(db, 'consumables')),
          getDocs(collection(db, 'raw_materials')),
          getDocs(collection(db, 'procurement_suppliers')),
          getDocs(collection(db, 'orders')),
        ]);

        if (!active) return;

        const locList = locSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) => (a.title || '').localeCompare(b.title || ''));
        const prodList = prodSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) =>
            getProductDisplayName(a).localeCompare(getProductDisplayName(b))
          );
        const consList = consSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
        const supList = supSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

        const activeSeasonId =
          currentSeason?.id ||
          (typeof window !== 'undefined' ? localStorage.getItem('season_id') : null);

        const rmList = rmSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r: any) => !activeSeasonId || !r.season_id || r.season_id === activeSeasonId)
          .sort((a: any, b: any) => String(b.dateTime || '').localeCompare(String(a.dateTime || '')));

        const ordList = ordSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((o: any) => !activeSeasonId || !o.season_id || o.season_id === activeSeasonId);

        setLocations(locList);
        setProducts(prodList);
        setConsumables(consList);
        setSuppliers(supList);
        setRawMaterials(rmList);
        setOrders(ordList);

        if (mode === 'edit' && recordId) {
          const outSnap = await getDoc(doc(db, 'production_output', recordId));
          if (!outSnap.exists()) {
            toast({
              variant: 'destructive',
              title: 'Not Found',
              description: 'Production output record not found.',
            });
            router.push('/production/output');
            return;
          }

          if (!active) return;
          const d = outSnap.data();
          const dt = d.dateTime || initialNow;
          const shiftInfo = computeOperationalShift(dt);

          setExistingBarcode(d.barcode || '');
          setOldLocationId(d.locationId || '');
          setDateTime(dt);
          setShift(String(d.shift || shiftInfo.shiftNumber).includes('2') ? '2' : '1');
          setShiftDate(d.shiftDate || shiftInfo.shiftDate);
          setLocationId(d.locationId || '');
          setPackagingTypeId(d.packagingTypeId || '');
          setLotNumber(
            d.lotNumber ||
              d.rawMaterialLotNumber ||
              d.items?.[0]?.rawMaterialLotNumber ||
              d.items?.[0]?.lotNumber ||
              ''
          );
          setRawMaterialId(d.rawMaterialId || '');
          setSupplierId(d.supplierId || '');
          setSupplierName(d.supplierName || '');
          setOrderPoId(d.orderPoId || '');
          setRemark(d.remark || '');

          if (Array.isArray(d.items) && d.items.length > 0) {
            const defaultStage: OutputStageType = isSemiFinishedOutput(d)
              ? 'Semi Finished'
              : 'Finished';
            setItems(
              d.items.map((it: any) => ({
                id: it.id || makeRowId(),
                productId: it.productId || '',
                outputType:
                  it.outputType === 'Semi Finished' || it.outputType === 'Finished'
                    ? it.outputType
                    : defaultStage,
                numberOfBoxes: it.numberOfBoxes != null ? String(it.numberOfBoxes) : '',
                grossWeight: it.grossWeight != null ? String(it.grossWeight) : '',
                boxWeight: it.boxWeight != null ? String(it.boxWeight) : '0',
                palletWeight: it.palletWeight != null ? String(it.palletWeight) : '0',
                netWeight: it.netWeight != null ? String(it.netWeight) : '0',
                caliber: it.caliber || '',
              }))
            );
          }
        } else if (mode === 'add') {
          if (locList.length > 0) {
            const profLoc = locList.find(
              (l: any) =>
                l.id === profile?.locationId ||
                l.title === profile?.location ||
                l.name === profile?.location
            );
            setLocationId((profLoc || locList[0]).id);
          }
        }
      } catch (err) {
        console.error('Error initializing ProductionOutputForm:', err);
      } finally {
        if (active) setLoadingInit(false);
      }
    };

    loadAll();
    return () => {
      active = false;
    };
  }, [db, mode, recordId, profile, currentSeason, router, toast, initialNow]);

  // Continuous zero-gap shift calculation on DateTime change (07:30-19:30 S1, 19:31-07:29 S2)
  const handleDateTimeChange = (newDt: string) => {
    setDateTime(newDt);
    if (newDt) {
      const info = computeOperationalShift(newDt);
      setShift(String(info.shiftNumber) as '1' | '2');
      setShiftDate(info.shiftDate);
    }
  };

  // Resolve supplier name helper from RM record
  const resolveSupplierFromRm = (rm: any) => {
    if (!rm) return { id: '', name: '' };
    const sup = suppliers.find((s) => s.id === rm.supplierId);
    const name = sup ? sup.name || sup.supplierName || '' : rm.supplierName || '';
    return { id: rm.supplierId || '', name };
  };

  // Filtered RM Lot Number suggestions
  const lotSuggestions = useMemo(() => {
    const q = lotNumber.trim().replace(/\./g, '-').toLowerCase();
    if (!q) return rawMaterials.slice(0, 12);
    return rawMaterials
      .filter((rm) => String(rm.lotNumber || '').toLowerCase().includes(q))
      .slice(0, 15);
  }, [rawMaterials, lotNumber]);

  const handleLotInputChange = (val: string) => {
    const normalized = val.replace(/\./g, '-').toUpperCase();
    setLotNumber(normalized);
    setShowLotSuggestions(true);
    if (!normalized.trim()) {
      setRawMaterialId('');
      setSupplierId('');
      setSupplierName('');
    }
  };

  const handleSelectLotSuggestion = (rm: any) => {
    setLotNumber(String(rm.lotNumber || '').toUpperCase());
    setRawMaterialId(rm.id);
    const sup = resolveSupplierFromRm(rm);
    setSupplierId(sup.id);
    setSupplierName(sup.name);
    setShowLotSuggestions(false);
    setErrors((prev) => {
      const next = { ...prev };
      delete next.lotNumber;
      delete next.supplier;
      return next;
    });
  };

  const handleLotBlur = () => {
    lotBlurTimeoutRef.current = setTimeout(() => {
      setShowLotSuggestions(false);
      const q = lotNumber.trim().replace(/\./g, '-').toLowerCase();
      if (q.length >= 3) {
        const exact = rawMaterials.find(
          (rm) => String(rm.lotNumber || '').toLowerCase() === q
        );
        if (exact) {
          setRawMaterialId(exact.id);
          const sup = resolveSupplierFromRm(exact);
          setSupplierId(sup.id);
          setSupplierName(sup.name);
        }
      }
    }, 200);
  };

  // Item Row Handlers
  const addItemRow = () => {
    const first = items[0];
    setItems((prev) => [
      ...prev,
      {
        id: makeRowId(),
        productId: first?.productId || '',
        outputType: first?.outputType || 'Semi Finished',
        numberOfBoxes: '',
        grossWeight: '',
        boxWeight: first?.boxWeight || '0',
        palletWeight: first?.palletWeight || '0',
        netWeight: '0',
      },
    ]);
  };

  const removeItemRow = (rowId: string) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.id !== rowId)));
  };

  const updateItemRow = (rowId: string, field: keyof OutputItemRow, value: string) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const next: OutputItemRow = { ...row, [field]: value } as OutputItemRow;

        if (
          field === 'numberOfBoxes' ||
          field === 'grossWeight' ||
          field === 'boxWeight' ||
          field === 'palletWeight'
        ) {
          next.netWeight = computePalletNetWeight(
            next.grossWeight,
            next.numberOfBoxes,
            next.boxWeight,
            next.palletWeight
          );
        }

        return next;
      })
    );
  };

  // Live header totals
  const liveRollup = useMemo(
    () =>
      computeOutputHeaderRollup(
        items.map((it) => ({
          ...it,
          lotNumber: lotNumber.trim(),
          rawMaterialLotNumber: lotNumber.trim(),
        })),
        products
      ),
    [items, products, lotNumber]
  );

  // Sync FEUILLARD auto-consumption in stock_situations
  const syncFeuillardConsumption = async (
    outputDocId: string,
    targetLocationId: string,
    targetLocationName: string,
    targetDateTime: string,
    seasonId: string | null,
    isUpdate: boolean
  ) => {
    if (!db || !user) return;
    try {
      const { isFeuillard, recalculateStockCounters } = await import(
        '@/lib/stock-situation-utils'
      );

      if (isUpdate) {
        const stockQ = query(
          collection(db, 'stock_situations'),
          where('sourceId', '==', outputDocId),
          where('sourceType', '==', 'production_consumption')
        );
        const existingDocs = await getDocs(stockQ);
        for (const d of existingDocs.docs) {
          await deleteDoc(doc(db, 'stock_situations', d.id));
        }
      }

      const feuillardConsumable = consumables.find((c) => isFeuillard(c.name || ''));
      const consumptionPerPallet = Number(
        feuillardConsumable?.feuillardConsumptionPerPallet || 0
      );

      if (feuillardConsumable && consumptionPerPallet > 0) {
        await addDoc(collection(db, 'stock_situations'), {
          ...(seasonId ? { season_id: seasonId, seasonId } : {}),
          locationId: targetLocationId,
          locationName: targetLocationName,
          date: targetDateTime,
          sourceType: 'production_consumption',
          sourceId: outputDocId,
          items: [
            {
              consumableId: feuillardConsumable.id,
              consumableName: feuillardConsumable.name,
              operation: 'OUT',
              quantity: consumptionPerPallet,
              note: isUpdate
                ? 'Auto FEUILLARD consumption from production output (Updated)'
                : 'Auto FEUILLARD consumption from production output',
            },
          ],
          createdAt: serverTimestamp(),
          createdBy: user.email,
          updatedAt: serverTimestamp(),
          updatedBy: user.email,
        });
      }

      if (targetLocationId) {
        await recalculateStockCounters(db, targetLocationId);
      }
      if (isUpdate && oldLocationId && oldLocationId !== targetLocationId) {
        await recalculateStockCounters(db, oldLocationId);
      }
    } catch (err) {
      console.warn('FEUILLARD stock situation sync warning:', err);
    }
  };

  // Validate header & items
  const validateForm = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (!dateTime) nextErrors.dateTime = 'Date Time is required';
    if (!shift) nextErrors.shift = 'Shift is required';
    if (!shiftDate) nextErrors.shiftDate = 'Shift Date is required';
    if (!locationId) nextErrors.locationId = 'Location is required';
    if (!packagingTypeId) nextErrors.packagingTypeId = 'Packaging Type is required';
    if (!lotNumber.trim()) nextErrors.lotNumber = 'RM Lot Number is required';

    if (items.length === 0) {
      nextErrors.items = 'At least one production item is required';
    } else {
      items.forEach((it, idx) => {
        if (!it.productId) nextErrors[`item_${idx}_productId`] = 'Required';
        if (!it.numberOfBoxes || Number(it.numberOfBoxes) <= 0) {
          nextErrors[`item_${idx}_boxes`] = 'Required';
        }
        if (it.grossWeight === '' || Number(it.grossWeight) <= 0) {
          nextErrors[`item_${idx}_gross`] = 'Required';
        }
        if (it.netWeight === '' || Number(it.netWeight) <= 0) {
          nextErrors[`item_${idx}_net`] = 'Required';
        }
      });
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please complete all required fields before saving.',
      });
      return false;
    }
    return true;
  };

  // Reset form for rapid back-to-back line production (keeps locationId & packagingTypeId)
  const resetForNextPallet = () => {
    const freshNow = format(new Date(), "yyyy-MM-dd'T'HH:mm");
    const freshShift = computeOperationalShift(freshNow);
    setDateTime(freshNow);
    setShift(String(freshShift.shiftNumber) as '1' | '2');
    setShiftDate(freshShift.shiftDate);
    setRemark('');
    setErrors({});
    setItems((prev) => [
      {
        id: makeRowId(),
        productId: prev[0]?.productId || '',
        outputType: prev[0]?.outputType || 'Semi Finished',
        numberOfBoxes: '',
        grossWeight: '',
        boxWeight: prev[0]?.boxWeight || '0',
        palletWeight: prev[0]?.palletWeight || '0',
        netWeight: '0',
      },
    ]);
  };

  // Core Save
  const performSave = async (options?: { quickPrintAndContinue?: boolean }) => {
    if (!db || !user) return;
    if (mode === 'add' && !canAdd) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to add production output.',
      });
      return;
    }
    if (mode === 'edit' && !canUpdate) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to edit production output.',
      });
      return;
    }
    if (!validateForm()) return;

    setIsSubmitting(true);
    try {
      const selectedLocation = locations.find((l) => l.id === locationId);
      const selectedPkg = packagingOptions.find((p) => p.id === packagingTypeId);
      const selectedOrder = orders.find((o) => o.id === orderPoId);

      let finalRmId = rawMaterialId;
      let finalSupId = supplierId;
      let finalSupName = supplierName;
      if (!finalRmId && lotNumber.trim()) {
        const matchedRm = rawMaterials.find(
          (r) => String(r.lotNumber || '').toLowerCase() === lotNumber.trim().toLowerCase()
        );
        if (matchedRm) {
          finalRmId = matchedRm.id;
          const sup = resolveSupplierFromRm(matchedRm);
          finalSupId = sup.id;
          finalSupName = sup.name;
        }
      }

      const rollup = computeOutputHeaderRollup(
        items.map((it) => ({
          ...it,
          lotNumber: lotNumber.trim().toUpperCase(),
          rawMaterialLotNumber: lotNumber.trim().toUpperCase(),
        })),
        products
      );

      const activeSeasonId =
        currentSeason?.id ||
        (typeof window !== 'undefined' ? localStorage.getItem('season_id') : null) ||
        null;

      const shiftNumber: 1 | 2 = shift === '2' ? 2 : 1;

      const basePayload: Record<string, any> = {
        dateTime,
        shift,
        shiftNumber,
        shiftDate,
        locationId,
        locationName: selectedLocation?.title || '',
        stationNumber: selectedLocation?.stationNumber ?? '',
        onssaNumber: selectedLocation?.onssaNumber ?? '',
        exportatorNumber: selectedLocation?.exportatorNumber ?? '',
        packagingTypeId,
        packagingTypeName: selectedPkg?.name || '',
        packagingWeightKg: selectedPkg?.kg || 0,
        rawMaterialId: finalRmId || '',
        lotNumber: lotNumber.trim().toUpperCase(),
        rawMaterialLotNumber: lotNumber.trim().toUpperCase(),
        supplierId: finalSupId || '',
        supplierName: finalSupName || '',
        orderPoId: orderPoId || '',
        orderPoNumber: selectedOrder?.poNumber || selectedOrder?.contractNumber || '',
        remark: remark.trim(),
        items: rollup.normalizedItems,
        totalNumberOfBoxes: rollup.totalNumberOfBoxes,
        totalGrossWeight: rollup.totalGrossWeight,
        totalNetWeight: rollup.totalNetWeight,
        totalOutputType: rollup.totalOutputType,
        productNameSummary: rollup.productNameSummary,
        baseProductName: rollup.baseProductName,
        baseProductNames: rollup.baseProductNames,
        grade: rollup.grade,
        palletisationType: rollup.legacyPalletisationType,
        updatedAt: serverTimestamp(),
        updatedBy: user.email || user.uid,
        updatedByDisplayName: user.displayName || user.email?.split('@')[0] || '',
      };

      let savedBarcode = existingBarcode;
      let savedDocId = recordId || '';

      if (mode === 'edit' && recordId) {
        await updateDoc(doc(db, 'production_output', recordId), basePayload);
        await syncFeuillardConsumption(
          recordId,
          locationId,
          selectedLocation?.title || '',
          dateTime,
          activeSeasonId,
          true
        );
      } else {
        savedBarcode = await allocateNextOutputBarcode(db, new Date());
        const createPayload = {
          ...basePayload,
          barcode: savedBarcode,
          ...(activeSeasonId ? { season_id: activeSeasonId, seasonId: activeSeasonId } : {}),
          createdAt: serverTimestamp(),
          createdBy: user.email || user.uid,
          createdByDisplayName: user.displayName || user.email?.split('@')[0] || '',
        };
        const createdRef = await addDoc(collection(db, 'production_output'), createPayload);
        savedDocId = createdRef.id;
        await syncFeuillardConsumption(
          savedDocId,
          locationId,
          selectedLocation?.title || '',
          dateTime,
          activeSeasonId,
          false
        );
      }

      const printData = {
        ...basePayload,
        id: savedDocId,
        barcode: savedBarcode,
      };

      if (isSemiFinishedOutput(printData) && (mode === 'add' || options?.quickPrintAndContinue)) {
        await printProductionOutputThermalLabel(printData);
      }
      if (mode === 'add' || options?.quickPrintAndContinue) {
        try {
          await generateProductionOutputPDF(printData);
        } catch (pdfErr) {
          console.error('PDF generation error:', pdfErr);
        }
      }

      toast({
        title: mode === 'edit' ? 'Production Output Updated' : 'Production Output Recorded',
        description: `Pallet ${savedBarcode} (${rollup.totalOutputType}) saved successfully.`,
      });

      if (options?.quickPrintAndContinue && mode === 'add') {
        resetForNextPallet();
      } else {
        router.push('/production/output');
      }
    } catch (err: any) {
      console.error('Error saving production output:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err?.message || 'Could not save production output.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Inline Quick Print button handler on Semi Finished rows
  const handleSemiFinishedQuickPrint = async (rowIndex: number) => {
    const row = items[rowIndex];
    if (!row?.productId) {
      toast({
        variant: 'destructive',
        title: 'Missing Product',
        description: 'Please select a product first.',
      });
      return;
    }
    if (!row.numberOfBoxes || Number(row.numberOfBoxes) <= 0) {
      toast({
        variant: 'destructive',
        title: 'Missing Boxes',
        description: 'Please enter number of boxes.',
      });
      return;
    }
    if (!row.grossWeight || Number(row.grossWeight) <= 0) {
      toast({
        variant: 'destructive',
        title: 'Missing Gross Weight',
        description: 'Please enter gross weight.',
      });
      return;
    }
    if (
      !window.confirm(
        'Submit this Semi-Finished production output and print its barcode label?'
      )
    ) {
      return;
    }
    await performSave({ quickPrintAndContinue: mode === 'add' });
  };

  const handleDownloadCurrentPDF = async () => {
    const selectedLocation = locations.find((l) => l.id === locationId);
    const selectedPkg = packagingOptions.find((p) => p.id === packagingTypeId);
    const selectedOrder = orders.find((o) => o.id === orderPoId);
    await generateProductionOutputPDF({
      barcode: existingBarcode || 'PREVIEW',
      dateTime,
      shift,
      shiftDate,
      locationName: selectedLocation?.title || '',
      stationNumber: selectedLocation?.stationNumber,
      onssaNumber: selectedLocation?.onssaNumber,
      exportatorNumber: selectedLocation?.exportatorNumber,
      packagingTypeName: selectedPkg?.name || '',
      lotNumber,
      supplierName,
      orderPoNumber: selectedOrder?.poNumber || '',
      remark,
      totalOutputType: liveRollup.totalOutputType,
      items: liveRollup.normalizedItems,
    });
  };

  if (loadingInit) {
    return (
      <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-56 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-[1400px] mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/production/output')}
            className="h-10 w-10 rounded-xl border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#193A7B] hover:bg-[#F8FAFC] shrink-0 cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div>
            <nav className="flex items-center gap-1.5 text-xs text-[#64748B] mb-0.5">
              <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
                Profile
              </Link>
              <span className="opacity-40">/</span>
              <Link
                href="/production/output"
                className="hover:text-[#193A7B] transition-colors font-medium"
              >
                Production Output
              </Link>
              <span className="opacity-40">/</span>
              <span className="font-semibold text-[#193A7B]">
                {mode === 'edit' ? 'Edit Production Output' : 'Add Production Output'}
              </span>
            </nav>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-[#0F172A] tracking-tight">
                {mode === 'edit' ? 'Edit Production Output' : 'Add Production Output'}
              </h1>
              {existingBarcode && (
                <Badge
                  variant="outline"
                  className="font-mono text-xs font-semibold bg-[#F8FAFC] text-[#193A7B] border-[#E2E8F0] gap-1.5 px-2.5 py-0.5"
                >
                  <Package className="size-3.5 text-[#0284C7]" />
                  {existingBarcode}
                </Badge>
              )}
            </div>
          </div>
        </div>

        {mode === 'edit' && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {isSemiFinishedOutput({ totalOutputType: liveRollup.totalOutputType }) && (
              <Button
                type="button"
                variant="outline"
                onClick={() =>
                  printProductionOutputThermalLabel({
                    barcode: existingBarcode,
                    dateTime,
                    shift,
                    shiftDate,
                    locationName: locations.find((l) => l.id === locationId)?.title || '',
                    lotNumber,
                    supplierName,
                    packagingTypeName:
                      packagingOptions.find((p) => p.id === packagingTypeId)?.name || '',
                    totalOutputType: liveRollup.totalOutputType,
                    items: liveRollup.normalizedItems,
                  })
                }
                className="h-9 px-3.5 rounded-lg border-[#E2E8F0] bg-white text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 cursor-pointer"
              >
                <Printer className="size-3.5 text-[#0284C7]" /> Print Label
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleDownloadCurrentPDF}
              className="h-9 px-3.5 rounded-lg border-[#E2E8F0] bg-white text-[#193A7B] hover:bg-[#F8FAFC] text-xs font-semibold gap-1.5 cursor-pointer"
            >
              <Download className="size-3.5" /> Download PDF
            </Button>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          performSave();
        }}
        className="space-y-6 pb-10"
      >
        {/* ── CARD 1: Production Output Information (Balanced 2-Column Grid matching previous layout) ── */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#193A7B]">
              Production Output Information
            </h2>
            <div className="flex items-center gap-2 text-xs text-[#64748B] bg-white border border-[#E2E8F0] rounded-lg px-3 py-1 tabular-nums">
              <span>
                Shift <strong className="text-[#193A7B]">{shift}</strong>
              </span>
              <span className="text-[#E2E8F0]">|</span>
              <span className="font-medium text-[#0F172A]">{shiftDate}</span>
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
            {/* Left Column (4 balanced rows) */}
            <div className="space-y-5">
              {/* 1. Date Time */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Date Time <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="datetime-local"
                  value={dateTime}
                  onChange={(e) => handleDateTimeChange(e.target.value)}
                  error={!!errors.dateTime}
                  className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] focus-visible:ring-[#193A7B]/20"
                />
                <FieldError message={errors.dateTime} />
              </div>

              {/* 2. Location / Station */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-[#64748B]">
                    Location / Station <span className="text-destructive">*</span>
                  </Label>
                  {isLocationLocked && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
                      <Lock className="size-3 text-[#0284C7]" /> Assigned Station
                    </span>
                  )}
                </div>
                <Select
                  value={locationId}
                  onValueChange={setLocationId}
                  disabled={isLocationLocked}
                >
                  <SelectTrigger
                    error={!!errors.locationId}
                    className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] focus:ring-[#193A7B]/20"
                  >
                    <SelectValue placeholder="Select Station" />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {selectableLocations.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.title}
                        {l.locationTag ? ` (${l.locationTag})` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldError message={errors.locationId} />
              </div>

              {/* 3. RM Lot Number Autocomplete */}
              <div className="space-y-1.5 relative">
                <Label className="text-xs font-semibold text-[#64748B]">
                  RM Lot Number <span className="text-destructive">*</span>
                </Label>
                <Input
                  autoComplete="off"
                  value={lotNumber}
                  onFocus={() => setShowLotSuggestions(true)}
                  onBlur={handleLotBlur}
                  onChange={(e) => handleLotInputChange(e.target.value)}
                  placeholder="Search Raw Material lot number..."
                  error={!!errors.lotNumber}
                  className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] uppercase focus-visible:ring-[#193A7B]/20"
                />
                {showLotSuggestions && lotSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-[68px] z-30 bg-white border border-[#E2E8F0] rounded-lg shadow-lg max-h-56 overflow-y-auto divide-y divide-[#E2E8F0]/60">
                    {lotSuggestions.map((rm) => {
                      const sup = resolveSupplierFromRm(rm);
                      return (
                        <button
                          key={rm.id}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            if (lotBlurTimeoutRef.current) {
                              clearTimeout(lotBlurTimeoutRef.current);
                            }
                            handleSelectLotSuggestion(rm);
                          }}
                          className="w-full text-left px-3 py-2.5 hover:bg-[#F8FAFC] transition-colors flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <span className="font-mono font-semibold text-[#193A7B]">
                            {rm.lotNumber}
                          </span>
                          <span className="text-[11px] text-[#64748B] truncate">
                            {rm.productName || rm.productFamily || ''}
                            {sup.name ? ` • ${sup.name}` : ''}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <FieldError message={errors.lotNumber} />
              </div>

              {/* 4. Order PO (Optional) */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Order PO <span className="font-normal text-[#64748B]/70">(Optional)</span>
                </Label>
                <Select
                  value={orderPoId || '__none__'}
                  onValueChange={(v) => setOrderPoId(v === '__none__' ? '' : v)}
                >
                  <SelectTrigger className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] focus:ring-[#193A7B]/20">
                    <SelectValue placeholder="None (Stock / Semi-Finished)" />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    <SelectItem value="__none__">None (Stock / Semi-Finished)</SelectItem>
                    {eligibleOrders.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.poNumber || o.contractNumber || o.id}
                        {o.customerName ? ` — ${o.customerName}` : ''} ({o.status})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Right Column (4 balanced rows) */}
            <div className="space-y-5">
              {/* 1. Shift */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Shift <span className="text-destructive">*</span>
                </Label>
                <Select value={shift} onValueChange={(v) => setShift(v as '1' | '2')}>
                  <SelectTrigger
                    error={!!errors.shift}
                    className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] focus:ring-[#193A7B]/20"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Shift 1 (07:30 – 19:30)</SelectItem>
                    <SelectItem value="2">Shift 2 (19:31 – 07:29)</SelectItem>
                  </SelectContent>
                </Select>
                <FieldError message={errors.shift} />
              </div>

              {/* 2. Shift Date */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Shift Date <span className="text-destructive">*</span>
                </Label>
                <Input
                  type="date"
                  value={shiftDate}
                  onChange={(e) => setShiftDate(e.target.value)}
                  error={!!errors.shiftDate}
                  className="h-10 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] tabular-nums focus-visible:ring-[#193A7B]/20"
                />
                <FieldError message={errors.shiftDate} />
              </div>

              {/* 3. Packaging Type */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Packaging Type <span className="text-destructive">*</span>
                </Label>
                <SearchableSelect
                  value={packagingTypeId}
                  onValueChange={setPackagingTypeId}
                  options={packagingOptions.map((p) => ({
                    value: p.id,
                    label: p.label,
                  }))}
                  placeholder="Select Packaging Type"
                  triggerClassName={cn(
                    'h-10 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] px-3',
                    errors.packagingTypeId && 'border-destructive'
                  )}
                />
                <FieldError message={errors.packagingTypeId} />
              </div>

              {/* 4. Supplier (Auto-filled from RM Lot) */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-[#64748B]">
                  Supplier <span className="font-normal text-[#64748B]/70">(Auto-filled from RM Lot)</span>
                </Label>
                <Input
                  readOnly
                  value={supplierName}
                  placeholder="Select a Raw Material Lot Number"
                  className="h-10 rounded-lg border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#0F172A]"
                />
              </div>
            </div>

            {/* Full-Width Remark Row (matches previous layout) */}
            <div className="md:col-span-2 space-y-1.5 pt-1">
              <Label className="text-xs font-semibold text-[#64748B]">Remark</Label>
              <Textarea
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                placeholder="Enter production remarks or special instructions..."
                className="min-h-[84px] rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] resize-y focus-visible:ring-[#193A7B]/20"
              />
            </div>
          </div>
        </section>

        {/* ── CARD 2: Production Items (Clean FFI Palette Table) ── */}
        <section className="bg-white rounded-2xl border border-[#E2E8F0] shadow-xs overflow-hidden">
          <div className="px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#193A7B]">
                Production Items
              </h2>
              <span className="text-[11px] text-[#64748B]">
                Net = Gross − ((Boxes × Box Weight) + Pallet Weight)
              </span>
            </div>
            <Button
              type="button"
              onClick={addItemRow}
              className="h-9 px-3.5 rounded-lg bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-1.5 shadow-2xs cursor-pointer"
            >
              <Plus className="size-3.5 stroke-[2.5]" /> Add Item
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[960px]">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                  <th className="py-3 pl-6 pr-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] min-w-[230px]">
                    Product <span className="text-destructive">*</span>
                  </th>
                  <th className="py-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] w-[90px]">
                    Boxes <span className="text-destructive">*</span>
                  </th>
                  <th className="py-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] w-[108px]">
                    Gross (KG) <span className="text-destructive">*</span>
                  </th>
                  <th className="py-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] w-[96px]">
                    Box Wt (KG)
                  </th>
                  <th className="py-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] w-[104px]">
                    Pallet Wt (KG)
                  </th>
                  <th className="py-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] w-[108px]">
                    Net (KG) <span className="text-destructive">*</span>
                  </th>
                  <th className="py-3 px-2 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] w-[180px]">
                    Output Type <span className="text-destructive">*</span>
                  </th>
                  <th className="py-3 pl-2 pr-6 text-[11px] font-semibold uppercase tracking-wider text-[#64748B] text-center w-[64px]">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]/70 bg-white">
                {items.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-[#F8FAFC]/60 transition-colors">
                    <td className="py-3 pl-6 pr-2 align-top">
                      <SearchableSelect
                        value={row.productId}
                        onValueChange={(v) => updateItemRow(row.id, 'productId', v)}
                        options={products.map((p) => ({
                          value: p.id,
                          label: getProductDisplayName(p),
                        }))}
                        placeholder="Select Product"
                        triggerClassName={cn(
                          'h-9 rounded-lg border border-[#E2E8F0] bg-white hover:bg-[#F8FAFC] text-xs font-medium text-[#0F172A] px-3',
                          errors[`item_${idx}_productId`] && 'border-destructive'
                        )}
                      />
                      <FieldError message={errors[`item_${idx}_productId`]} />
                    </td>
                    <td className="py-3 px-2 align-top">
                      <Input
                        type="number"
                        min="0"
                        step="1"
                        value={row.numberOfBoxes}
                        onChange={(e) =>
                          updateItemRow(row.id, 'numberOfBoxes', e.target.value)
                        }
                        placeholder="0"
                        error={!!errors[`item_${idx}_boxes`]}
                        className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] tabular-nums"
                      />
                      <FieldError message={errors[`item_${idx}_boxes`]} />
                    </td>
                    <td className="py-3 px-2 align-top">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.grossWeight}
                        onChange={(e) =>
                          updateItemRow(row.id, 'grossWeight', e.target.value)
                        }
                        placeholder="0.0"
                        error={!!errors[`item_${idx}_gross`]}
                        className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] tabular-nums"
                      />
                      <FieldError message={errors[`item_${idx}_gross`]} />
                    </td>
                    <td className="py-3 px-2 align-top">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.boxWeight}
                        onChange={(e) => updateItemRow(row.id, 'boxWeight', e.target.value)}
                        className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] tabular-nums"
                      />
                    </td>
                    <td className="py-3 px-2 align-top">
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.palletWeight}
                        onChange={(e) =>
                          updateItemRow(row.id, 'palletWeight', e.target.value)
                        }
                        className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A] tabular-nums"
                      />
                    </td>
                    <td className="py-3 px-2 align-top">
                      <Input
                        type="number"
                        step="0.1"
                        value={row.netWeight}
                        onChange={(e) => updateItemRow(row.id, 'netWeight', e.target.value)}
                        error={!!errors[`item_${idx}_net`]}
                        className="h-9 rounded-lg border-[#E2E8F0] bg-[#F8FAFC] text-xs font-bold text-[#193A7B] tabular-nums"
                      />
                      <FieldError message={errors[`item_${idx}_net`]} />
                    </td>
                    <td className="py-3 px-2 align-top">
                      <div className="flex items-center gap-1.5">
                        <Select
                          value={row.outputType}
                          onValueChange={(v) =>
                            updateItemRow(row.id, 'outputType', v as OutputStageType)
                          }
                        >
                          <SelectTrigger className="h-9 rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#0F172A]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Semi Finished">Semi Finished</SelectItem>
                            <SelectItem value="Finished">Finished</SelectItem>
                          </SelectContent>
                        </Select>
                        {row.outputType === 'Semi Finished' && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isSubmitting}
                            onClick={() => handleSemiFinishedQuickPrint(idx)}
                            className="h-9 w-9 p-0 shrink-0 rounded-lg border-[#0284C7]/30 bg-white text-[#0284C7] hover:bg-[#0284C7] hover:text-white transition-colors cursor-pointer"
                            title="Submit & Print Semi-Finished Barcode Label"
                          >
                            <Printer className="size-4" />
                          </Button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pl-2 pr-6 align-top text-center">
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={items.length <= 1}
                        onClick={() => removeItemRow(row.id)}
                        className="h-9 w-9 p-0 rounded-lg text-[#64748B] hover:text-destructive hover:bg-destructive/10 disabled:opacity-30 cursor-pointer"
                        title="Remove Item"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Clean FFI Summary Footer */}
          <div className="px-6 py-3.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-4 text-xs tabular-nums">
            <div className="flex items-center gap-2 text-[#64748B] font-medium">
              <span>Output Stage:</span>
              <Badge
                variant="outline"
                className={cn(
                  'text-[11px] font-semibold px-2.5 py-0.5',
                  liveRollup.totalOutputType.includes('Semi')
                    ? 'bg-[#0284C7]/10 text-[#0284C7] border-[#0284C7]/25'
                    : 'bg-[#193A7B]/10 text-[#193A7B] border-[#193A7B]/25'
                )}
              >
                {liveRollup.totalOutputType}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-[#64748B]">
              <span>
                Total Boxes:{' '}
                <strong className="text-[#0F172A]">{liveRollup.totalNumberOfBoxes}</strong>
              </span>
              <span>
                Total Gross:{' '}
                <strong className="text-[#0F172A]">
                  {liveRollup.totalGrossWeight.toFixed(2)} KG
                </strong>
              </span>
              <span>
                Total Net:{' '}
                <strong className="text-[#193A7B]">
                  {liveRollup.totalNetWeight.toFixed(2)} KG
                </strong>
              </span>
            </div>
          </div>
        </section>

        {/* Bottom Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push('/production/output')}
            className="h-11 px-6 rounded-xl border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] text-xs font-semibold cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            className="h-11 px-7 rounded-xl bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-semibold gap-2 shadow-sm cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="size-4" />
                {mode === 'edit' ? 'Save Changes' : 'Add Production Output'}
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
