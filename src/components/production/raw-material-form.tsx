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
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@/firebase/firestore-override';
import {
  allocateNextPalletBarcode,
  buildLotCodeParts,
  checkLotNumberConflict,
  checkPalletsConsumedOrStocked,
  cleanLotCodeForPrint,
  computeOperationalShift,
  computePalletNetWeight,
  computeReceptionAggregates,
  deriveProductCode,
  extractLotIncrement,
  getBaseProductName,
  getProductDisplayName,
} from '@/lib/raw-material-logic';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { FieldError } from '@/components/ui/field-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';
import { generateRawMaterialDetailPDF } from '@/lib/export-raw-material-detail-pdf';
import { generateLotInfoPDF } from '@/lib/export-lot-info-pdf';
import {
  ChevronDown,
  ChevronLeft,
  FilePlus2,
  Loader2,
  Lock,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Save,
  X,
} from 'lucide-react';

export interface PalletRow {
  id: string;
  barcode: string;
  productId: string;
  product: string;
  type: '' | 'Grade A' | 'Grade B';
  boxes: string;
  grossWeight: string;
  boxesWeight: string;
  palletWeight: string;
  netWeight: string;
  isExisting?: boolean;
}

export interface BlWeightRow {
  id: string;
  productId: string;
  product: string;
  type: '' | 'Grade A' | 'Grade B';
  grossWeight: string;
  netWeight: string;
}

export interface QualityCheckRow {
  id: string;
  sampleNumber: string;
  sampleSize: string;
  unripeFruits: string;
  ripeFruits: string;
  deformedFruits: string;
  decision: '' | 'Accepted' | 'Not Accepted';
  remarks: string;
}

interface RawMaterialFormProps {
  mode: 'add' | 'edit';
  recordId?: string;
}

type SaveMode = 'close' | 'new' | 'print';

const makeId = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export function RawMaterialForm({ mode, recordId }: RawMaterialFormProps) {
  const router = useRouter();
  const db = useFirestore();
  const { user } = useUser();
  const { profile } = useAuthContext();
  const { currentSeason } = useSeason();
  const { canAdd, canUpdate } = usePermissions('production.raw-materials');
  const { toast } = useToast();

  // --- Reference Data ---
  const [farms, setFarms] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAllocatingBarcode, setIsAllocatingBarcode] = useState(false);

  // --- Section 1: Raw Material Info ---
  const initialNow = useMemo(() => format(new Date(), "yyyy-MM-dd'T'HH:mm"), []);
  const initialShiftInfo = useMemo(() => computeOperationalShift(initialNow), [initialNow]);

  const [dateTime, setDateTime] = useState(initialNow);
  const [shift, setShift] = useState<'Shift 1' | 'Shift 2'>(initialShiftInfo.shift);
  const [shiftDate, setShiftDate] = useState<string>(initialShiftInfo.shiftDate);
  const [farmId, setFarmId] = useState('');
  const [lotNumber, setLotNumber] = useState('');
  const [lotManuallyEdited, setLotManuallyEdited] = useState(mode === 'edit');
  const [driverName, setDriverName] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [locationId, setLocationId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [productId, setProductId] = useState('');
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');

  // Track original metadata on edit (for pricing preservation & increment stability)
  const existingRecordMetaRef = useRef<{
    shiftDate: string;
    locationId: string;
    productId: string;
    increment: number;
    gradeAPrice?: number | null;
    gradeBPrice?: number | null;
    currency?: string;
    season_id?: string;
  } | null>(null);

  // --- Section 2: Add Palletesation ---
  const [pallets, setPallets] = useState<PalletRow[]>([]);
  const [deletedPalletIds, setDeletedPalletIds] = useState<string[]>([]);
  const maxBarcodeNumRef = useRef(0);
  const [nextSequenceNumber, setNextSequenceNumber] = useState(1);

  // --- Section 3: BL Weight ---
  const [blWeights, setBlWeights] = useState<BlWeightRow[]>([
    {
      id: makeId('bl'),
      productId: '',
      product: '',
      type: '',
      grossWeight: '',
      netWeight: '',
    },
  ]);

  // --- Section 4: Quality Check ---
  const [qualityChecks, setQualityChecks] = useState<QualityCheckRow[]>([
    {
      id: makeId('qc'),
      sampleNumber: '1',
      sampleSize: '',
      unripeFruits: '',
      ripeFruits: '',
      deformedFruits: '',
      decision: '',
      remarks: '',
    },
  ]);

  const [errors, setErrors] = useState<Record<string, string>>({});

  // Role-based location lock on Add for non-admin station operators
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

  // 1. Load Reference Collections + Existing Record (if edit)
  useEffect(() => {
    if (!db) return;
    let active = true;

    const loadAll = async () => {
      setLoadingInit(true);
      try {
        const [farmSnap, locSnap, supSnap, prodSnap, palletSnap] = await Promise.all([
          getDocs(collection(db, 'main_farms')),
          getDocs(collection(db, 'processing_lines')),
          getDocs(collection(db, 'procurement_suppliers')),
          getDocs(collection(db, 'products')),
          getDocs(collection(db, 'palletizations')).catch(() => ({ docs: [] as any[] })),
        ]);

        if (!active) return;

        const farmList = farmSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) => (a.name || '').localeCompare(b.name || ''));
        const locList = locSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) => (a.title || '').localeCompare(b.title || ''));
        const supList = supSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) =>
            (a.name || a.supplierName || '').localeCompare(b.name || b.supplierName || '')
          );
        const prodList = prodSnap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a: any, b: any) =>
            getProductDisplayName(a).localeCompare(getProductDisplayName(b))
          );

        setFarms(farmList);
        setLocations(locList);
        setSuppliers(supList);
        setProducts(prodList);

        let maxNum = 0;
        (palletSnap as any).docs.forEach((d: any) => {
          const b = String(d.data()?.barcode || d.data()?.palletBarcode || '');
          const parsed = parseInt(b.replace(/^RM/i, ''), 10);
          if (!isNaN(parsed) && parsed > maxNum) maxNum = parsed;
        });
        maxBarcodeNumRef.current = maxNum;

        if (mode === 'edit' && recordId) {
          const rmSnap = await getDoc(doc(db, 'raw_materials', recordId));
          if (rmSnap.exists() && active) {
            const d = rmSnap.data();
            const dt = d.dateTime || format(new Date(), "yyyy-MM-dd'T'HH:mm");
            const derivedShift = computeOperationalShift(dt);

            setDateTime(dt);
            setShiftDate(d.shiftDate || derivedShift.shiftDate);
            setShift(
              d.shift === 'Shift 2' || d.shift === 2 || d.shift === '2'
                ? 'Shift 2'
                : d.shift === 'Shift 1' || d.shift === 1 || d.shift === '1'
                  ? 'Shift 1'
                  : derivedShift.shift
            );
            setFarmId(d.farmId || '');
            setLotNumber(d.lotNumber || '');
            setLotManuallyEdited(true);
            setDriverName(d.driverName || '');
            setPlateNumber(d.plateNumber || '');
            setLocationId(d.locationId || '');
            setSupplierId(d.supplierId || '');

            let matchedPid = d.productId || '';
            if (!matchedPid && (d.productName || d.productFamily)) {
              const target = (d.productName || d.productFamily || '').toLowerCase();
              const found = prodList.find(
                (p: any) =>
                  (p.name || p.productName || p.category || '').toLowerCase() === target
              );
              if (found) matchedPid = found.id;
            }
            setProductId(matchedPid);
            setNote(d.note || '');
            setComment(d.comment || '');

            existingRecordMetaRef.current = {
              shiftDate: d.shiftDate || derivedShift.shiftDate,
              locationId: d.locationId || '',
              productId: matchedPid,
              increment:
                Number(d.lotNumberIncrement || 0) || extractLotIncrement(d.lotNumber) || 1,
              gradeAPrice: d.gradeAPrice ?? null,
              gradeBPrice: d.gradeBPrice ?? null,
              currency: d.currency || 'MAD',
              season_id: d.season_id,
            };

            // Restore BL Weight rows
            if (Array.isArray(d.blWeights) && d.blWeights.length > 0) {
              setBlWeights(
                d.blWeights.map((bw: any) => ({
                  id: bw.id || makeId('bl'),
                  productId: bw.productId || matchedPid || '',
                  product: bw.product || '',
                  type: bw.type === 'Grade A' || bw.type === 'Grade B' ? bw.type : '',
                  grossWeight: bw.grossWeight != null ? String(bw.grossWeight) : '',
                  netWeight: bw.netWeight != null ? String(bw.netWeight) : '',
                }))
              );
            } else if (d.blNetWeight || d.blGrossWeight || d.gradeABlNetWeight) {
              setBlWeights([
                {
                  id: makeId('bl'),
                  productId: matchedPid || '',
                  product: d.productName || d.productFamily || '',
                  type: Number(d.gradeABlNetWeight || 0) > 0 ? 'Grade A' : '',
                  grossWeight: d.blGrossWeight != null ? String(d.blGrossWeight) : '',
                  netWeight: d.blNetWeight != null ? String(d.blNetWeight) : '',
                },
              ]);
            }

            // Restore Quality Check rows
            if (Array.isArray(d.qualityChecks) && d.qualityChecks.length > 0) {
              setQualityChecks(
                d.qualityChecks.map((qc: any, idx: number) => ({
                  id: qc.id || makeId('qc'),
                  sampleNumber:
                    qc.sampleNumber != null ? String(qc.sampleNumber) : String(idx + 1),
                  sampleSize: qc.sampleSize != null ? String(qc.sampleSize) : '',
                  unripeFruits: qc.unripeFruits != null ? String(qc.unripeFruits) : '',
                  ripeFruits: qc.ripeFruits != null ? String(qc.ripeFruits) : '',
                  deformedFruits: qc.deformedFruits != null ? String(qc.deformedFruits) : '',
                  decision:
                    qc.decision === 'Accepted' || qc.decision === 'Not Accepted'
                      ? qc.decision
                      : '',
                  remarks: qc.remarks || '',
                }))
              );
            } else if (d.decision || d.remarks) {
              const rawDec = String(d.decision || d.status || '');
              setQualityChecks([
                {
                  id: makeId('qc'),
                  sampleNumber: '1',
                  sampleSize: '',
                  unripeFruits: '',
                  ripeFruits: '',
                  deformedFruits: '',
                  decision: rawDec.toLowerCase().includes('not')
                    ? 'Not Accepted'
                    : rawDec.toLowerCase().includes('accept')
                      ? 'Accepted'
                      : '',
                  remarks: d.remarks || '',
                },
              ]);
            }

            // Load existing pallets (all active pallets linked to this reception)
            const pQuery = query(
              collection(db, 'palletizations'),
              where('rawMaterialId', '==', recordId)
            );
            const existingPalletsSnap = await getDocs(pQuery);
            const loadedPallets: PalletRow[] = existingPalletsSnap.docs
              .map((pd) => {
                const pData = pd.data();
                return {
                  id: pd.id,
                  barcode: pData.barcode || '',
                  productId: pData.productId || matchedPid || '',
                  product: pData.product || '',
                  type: (pData.type === 'Grade B'
                    ? 'Grade B'
                    : pData.type === 'Grade A'
                      ? 'Grade A'
                      : 'Grade A') as '' | 'Grade A' | 'Grade B',
                  boxes: pData.boxes != null ? String(pData.boxes) : '',
                  grossWeight: pData.grossWeight != null ? String(pData.grossWeight) : '0',
                  boxesWeight: pData.boxesWeight != null ? String(pData.boxesWeight) : '0',
                  palletWeight:
                    pData.palletWeight != null ? String(pData.palletWeight) : '0',
                  netWeight: pData.netWeight != null ? String(pData.netWeight) : '0',
                  isExisting: true,
                };
              })
              .sort((a, b) => a.barcode.localeCompare(b.barcode));

            setPallets(loadedPallets);
          }
        } else if (mode === 'add') {
          if (farmList.length > 0) {
            setFarmId(farmList[0].id);
          }
          if (locList.length > 0) {
            const profLoc = locList.find(
              (l: any) =>
                l.id === profile?.locationId ||
                l.title === profile?.location ||
                l.name === profile?.location
            );
            setLocationId((profLoc || locList[0]).id);
          }
          const initialProd = prodList[0];
          if (initialProd) {
            setProductId(initialProd.id);
          }

          // Atomically allocate the first RM barcode via transaction
          let initialBarcode: string;
          try {
            initialBarcode = await allocateNextPalletBarcode(db, maxNum);
            const parsedInit = parseInt(initialBarcode.replace(/^RM/i, ''), 10);
            if (!isNaN(parsedInit)) maxBarcodeNumRef.current = parsedInit;
          } catch {
            maxBarcodeNumRef.current += 1;
            initialBarcode = `RM${String(maxBarcodeNumRef.current).padStart(7, '0')}`;
          }

          if (!active) return;
          setPallets([
            {
              id: doc(collection(db, 'palletizations')).id,
              barcode: initialBarcode,
              productId: initialProd?.id || '',
              product: getProductDisplayName(initialProd),
              type: '',
              boxes: '',
              grossWeight: '0',
              boxesWeight: '0',
              palletWeight: '0',
              netWeight: '0',
              isExisting: false,
            },
          ]);
        }
      } catch (err) {
        console.error('Error initializing RawMaterialForm:', err);
      } finally {
        if (active) setLoadingInit(false);
      }
    };

    loadAll();
    return () => {
      active = false;
    };
  }, [db, mode, recordId, profile]);

  // 2. Recompute Operational Shift (07:30-19:30 / 19:31-07:29) when dateTime changes
  const handleDateTimeChange = (newDateTime: string) => {
    setDateTime(newDateTime);
    if (newDateTime) {
      const info = computeOperationalShift(newDateTime);
      setShift(info.shift);
      setShiftDate(info.shiftDate);
    }
  };

  const selectedFarm = useMemo(
    () => farms.find((f) => f.id === farmId),
    [farms, farmId]
  );
  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === locationId),
    [locations, locationId]
  );
  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId),
    [products, productId]
  );

  // 3. Compute Next Lot Sequence = MAX(lotNumberIncrement) + 1 scoped to (shiftDate, locationId, productId)
  useEffect(() => {
    if (!db || !shiftDate) return;
    let active = true;

    const computeNextSequence = async () => {
      // On edit: if (shiftDate, locationId, productId) matches the original record, preserve its increment!
      if (
        mode === 'edit' &&
        existingRecordMetaRef.current &&
        existingRecordMetaRef.current.shiftDate === shiftDate &&
        existingRecordMetaRef.current.locationId === locationId &&
        existingRecordMetaRef.current.productId === productId
      ) {
        if (active) setNextSequenceNumber(existingRecordMetaRef.current.increment);
        return;
      }

      try {
        const snap = await getDocs(
          query(collection(db, 'raw_materials'), where('shiftDate', '==', shiftDate))
        );
        if (!active) return;

        let maxInc = 0;
        const targetProdName = getBaseProductName(selectedProduct).toLowerCase();

        snap.docs.forEach((d) => {
          if (mode === 'edit' && recordId && d.id === recordId) return;
          const data = d.data();
          const sameLoc = !locationId || data.locationId === locationId;
          const docBaseProd = String(
            data.baseProductName || data.productFamily || data.productName || ''
          )
            .split('|')[0]
            .split(' - ')[0]
            .trim()
            .toLowerCase();
          const sameProd =
            !productId ||
            data.productId === productId ||
            (targetProdName && docBaseProd === targetProdName);

          if (sameLoc && sameProd) {
            const inc =
              Number(data.lotNumberIncrement || 0) ||
              extractLotIncrement(data.lotNumber);
            if (inc > maxInc) maxInc = inc;
          }
        });

        setNextSequenceNumber(maxInc + 1);
      } catch (err) {
        console.warn('Could not compute next lot increment:', err);
      }
    };

    computeNextSequence();
    return () => {
      active = false;
    };
  }, [db, shiftDate, locationId, productId, selectedProduct, mode, recordId]);

  // Build Lot Number: {NN}-{ddMMyy}{FarmTag}{ProductCode}-{LocationTag} using shiftDate!
  const buildGeneratedLotParts = (overrideIncrement?: number) => {
    const rawFarmTag =
      selectedFarm?.farmTag && selectedFarm.farmTag !== '-'
        ? selectedFarm.farmTag
        : selectedFarm?.farmCodification && selectedFarm.farmCodification !== '-'
          ? selectedFarm.farmCodification
          : selectedFarm?.name
            ? selectedFarm.name.slice(0, 3)
            : '';
    const rawLocTag =
      selectedLocation?.locationTag || selectedFarm?.locationTag || '';

    return buildLotCodeParts({
      increment: overrideIncrement ?? nextSequenceNumber,
      shiftDate,
      farmTag: String(rawFarmTag),
      productCode: deriveProductCode(selectedProduct),
      locationTag: String(rawLocTag),
    });
  };

  useEffect(() => {
    if (lotManuallyEdited) return;
    setLotNumber(buildGeneratedLotParts().lotNumber);
  }, [
    nextSequenceNumber,
    shiftDate,
    selectedFarm,
    selectedLocation,
    selectedProduct,
    lotManuallyEdited,
  ]);

  // ── Section 2: Palletization Handlers ──
  const addPalletRow = async () => {
    if (isAllocatingBarcode) return;
    setIsAllocatingBarcode(true);
    try {
      let barcode: string;
      if (db) {
        barcode = await allocateNextPalletBarcode(db, maxBarcodeNumRef.current);
        const parsed = parseInt(barcode.replace(/^RM/i, ''), 10);
        if (!isNaN(parsed)) maxBarcodeNumRef.current = parsed;
      } else {
        maxBarcodeNumRef.current += 1;
        barcode = `RM${String(maxBarcodeNumRef.current).padStart(7, '0')}`;
      }

      // First-row cloning convenience: clone type, product, boxes from pallets[0] if present
      const firstRow = pallets[0];
      const defaultProd = selectedProduct || products[0];

      const newRow: PalletRow = {
        id: db ? doc(collection(db, 'palletizations')).id : makeId('pallet'),
        barcode,
        productId: firstRow?.productId || defaultProd?.id || '',
        product: firstRow?.product || getProductDisplayName(defaultProd),
        type: firstRow?.type || '',
        boxes: firstRow?.boxes || '',
        grossWeight: '0',
        boxesWeight: '0',
        palletWeight: '0',
        netWeight: '0',
        isExisting: false,
      };

      setPallets((prev) => [...prev, newRow]);
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'Barcode Error',
        description: err?.message || 'Could not allocate next RM pallet barcode.',
      });
    } finally {
      // Brief cooldown matching reference 500ms guard against accidental double-clicks
      setTimeout(() => setIsAllocatingBarcode(false), 350);
    }
  };

  const updatePalletRow = (rowId: string, field: keyof PalletRow, value: string) => {
    setPallets((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const next: PalletRow = { ...row, [field]: value } as PalletRow;

        if (field === 'productId') {
          const prod = products.find((p) => p.id === value);
          next.product = getProductDisplayName(prod);
        }

        // Exact Frozen Fruits formula: gross - ((boxes * boxesWeightPerBox) + palletWeight) -> 1 decimal
        if (
          field === 'boxes' ||
          field === 'grossWeight' ||
          field === 'boxesWeight' ||
          field === 'palletWeight'
        ) {
          next.netWeight = computePalletNetWeight(
            next.grossWeight,
            next.boxes,
            next.boxesWeight,
            next.palletWeight
          );
        }

        return next;
      })
    );
  };

  const removePalletRow = async (row: PalletRow) => {
    if (row.isExisting && db) {
      const confirmed = window.confirm(
        `Are you sure you want to remove pallet "${row.barcode}"?`
      );
      if (!confirmed) return;

      try {
        const blocks = await checkPalletsConsumedOrStocked(db, [
          { id: row.id, barcode: row.barcode },
        ]);
        if (blocks.length > 0) {
          toast({
            variant: 'destructive',
            title: 'Cannot Remove Pallet',
            description: `Pallet ${row.barcode} is already recorded in ${blocks
              .map((b) => b.usedIn)
              .join(' / ')} and cannot be deleted.`,
          });
          return;
        }
      } catch (err) {
        console.warn('Could not verify pallet consumption status:', err);
      }

      setDeletedPalletIds((prev) => [...prev, row.id]);
    }
    setPallets((prev) => prev.filter((p) => p.id !== row.id));
  };

  // Aggregated totals via shared logic
  const aggregates = useMemo(
    () =>
      computeReceptionAggregates(
        pallets,
        blWeights,
        qualityChecks,
        getBaseProductName(selectedProduct)
      ),
    [pallets, blWeights, qualityChecks, selectedProduct]
  );

  const palletTotals = aggregates.pallet;
  const blTotals = aggregates.bl;

  // ── Section 3: BL Weight Handlers ──
  const addBlWeightRow = () => {
    const defaultProd = selectedProduct || products[0];
    setBlWeights((prev) => [
      ...prev,
      {
        id: makeId('bl'),
        productId: defaultProd?.id || '',
        product: getProductDisplayName(defaultProd),
        type: '',
        grossWeight: '',
        netWeight: '',
      },
    ]);
  };

  const updateBlWeightRow = (
    rowId: string,
    field: keyof BlWeightRow,
    value: string
  ) => {
    setBlWeights((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const next: BlWeightRow = { ...row, [field]: value } as BlWeightRow;
        if (field === 'productId') {
          const prod = products.find((p) => p.id === value);
          next.product = getProductDisplayName(prod);
        }
        return next;
      })
    );
  };

  const removeBlWeightRow = (rowId: string) => {
    setBlWeights((prev) => prev.filter((r) => r.id !== rowId));
  };

  // ── Section 4: Quality Check Handlers ──
  const addQualityCheckRow = () => {
    setQualityChecks((prev) => [
      ...prev,
      {
        id: makeId('qc'),
        sampleNumber: String(prev.length + 1),
        sampleSize: '',
        unripeFruits: '',
        ripeFruits: '',
        deformedFruits: '',
        decision: '',
        remarks: '',
      },
    ]);
  };

  const updateQualityCheckRow = (
    rowId: string,
    field: keyof QualityCheckRow,
    value: string
  ) => {
    setQualityChecks((prev) =>
      prev.map((row) => (row.id === rowId ? { ...row, [field]: value } : row))
    );
  };

  const removeQualityCheckRow = (rowId: string) => {
    setQualityChecks((prev) => prev.filter((r) => r.id !== rowId));
  };

  // Barcode Ticket Print (with clean lot code stripping station suffix)
  const handlePrintPalletTicket = (pallet: PalletRow) => {
    const printWindow = window.open('', '_blank', 'width=450,height=600');
    if (!printWindow) {
      toast({
        variant: 'destructive',
        title: 'Popup Blocked',
        description: 'Please allow popups to print the pallet ticket.',
      });
      return;
    }

    const sup = suppliers.find((s) => s.id === supplierId);
    const supplierName = sup ? sup.name || sup.supplierName : '—';
    const prod = products.find((p) => p.id === pallet.productId);
    const prodLabel = getProductDisplayName(prod) || pallet.product || '—';
    const displayLot = cleanLotCodeForPrint(lotNumber) || lotNumber || '—';

    printWindow.document.write(`
      <html>
        <head>
          <title>Pallet Ticket ${pallet.barcode}</title>
          <script src="https://cdn.jsdelivr.net/npm/jsbarcode@3.11.5/dist/JsBarcode.all.min.js"></script>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body {
              width: 80mm; margin: 0; padding: 4mm;
              font-family: 'Courier New', Courier, monospace;
              font-size: 12px; line-height: 1.4; color: #000; box-sizing: border-box;
            }
            .title {
              text-align: center; font-weight: bold; font-size: 15px;
              margin-bottom: 8px; text-transform: uppercase;
              border-bottom: 1px dashed #000; padding-bottom: 4px;
            }
            .row { display: flex; justify-content: space-between; margin-bottom: 3px; }
            .row-label { font-weight: bold; }
            .row-value { text-align: right; max-width: 58%; word-wrap: break-word; }
            .barcode-container {
              margin-top: 10px; display: flex; flex-direction: column;
              align-items: center; border-top: 1px dashed #000; padding-top: 6px;
            }
            #barcode { width: 100%; max-height: 55px; }
          </style>
        </head>
        <body>
          <div class="title">Palletization Ticket</div>
          <div class="row"><span class="row-label">Lot Number:</span><span class="row-value">${displayLot}</span></div>
          <div class="row"><span class="row-label">Date Time:</span><span class="row-value">${dateTime ? dateTime.replace('T', ' ') : '—'}</span></div>
          <div class="row"><span class="row-label">Supplier:</span><span class="row-value">${supplierName}</span></div>
          <div class="row"><span class="row-label">Product:</span><span class="row-value">${prodLabel}</span></div>
          <div class="row"><span class="row-label">Type:</span><span class="row-value">${pallet.type || 'Grade A'}</span></div>
          <div class="row"><span class="row-label">Boxes:</span><span class="row-value">${pallet.boxes || 0}</span></div>
          <div class="row"><span class="row-label">Gross Weight:</span><span class="row-value">${pallet.grossWeight || 0} KG</span></div>
          <div class="row"><span class="row-label">Net Weight:</span><span class="row-value">${pallet.netWeight || 0} KG</span></div>
          <div class="barcode-container"><svg id="barcode"></svg></div>
          <script>
            window.onload = function() {
              try {
                JsBarcode("#barcode", "${pallet.barcode}", {
                  format: "CODE128", width: 2, height: 42, displayValue: true, fontSize: 11, margin: 0
                });
              } catch (e) {}
              setTimeout(function() { window.print(); window.close(); }, 400);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  // Print Reception PDF & Lot Info PDF
  const buildPdfPayload = (overrideLot?: string) => {
    const sup = suppliers.find((s) => s.id === supplierId);
    const supplierName = sup ? sup.name || sup.supplierName : '—';
    const locationName = selectedLocation?.title || '—';
    const productName =
      aggregates.productNamesPipe || getProductDisplayName(selectedProduct) || '—';
    const combinedRemarks = qualityChecks
      .map((q) => q.remarks)
      .filter(Boolean)
      .join(' | ');

    return {
      lotNumber: overrideLot || lotNumber,
      dateTime,
      shift,
      shiftDate,
      supplierName,
      locationName,
      driverName,
      plateNumber,
      productFamily: productName,
      emptyBoxes: 0,
      totalNetWeight: palletTotals.totalNet,
      blNetWeight: blTotals.blNet,
      blGrossWeight: blTotals.blGross,
      weightDifference: aggregates.weightDifference,
      boxesIn: palletTotals.totalBoxes,
      status: aggregates.qc.overallDecision,
      calibreDominant: '',
      petitCalibre: 0,
      dechet: 0,
      remarks: combinedRemarks || note,
      products,
      pallets,
      blWeights,
      qualityChecks,
    };
  };

  const handlePrintReceptionPDF = async (overrideLot?: string) => {
    await generateRawMaterialDetailPDF(buildPdfPayload(overrideLot));
  };

  const handlePrintLotInfoAndReceptionPDFs = async (overrideLot?: string) => {
    const payload = buildPdfPayload(overrideLot);
    await generateLotInfoPDF(payload);
    await generateRawMaterialDetailPDF(payload);
  };

  // Reset form for Save & New
  const resetFormForNew = async () => {
    const nowStr = format(new Date(), "yyyy-MM-dd'T'HH:mm");
    const shiftInfo = computeOperationalShift(nowStr);
    setDateTime(nowStr);
    setShift(shiftInfo.shift);
    setShiftDate(shiftInfo.shiftDate);
    setLotManuallyEdited(false);
    setDriverName('');
    setPlateNumber('');
    setSupplierId('');
    setNote('');
    setComment('');
    setDeletedPalletIds([]);
    setErrors({});
    setBlWeights([
      {
        id: makeId('bl'),
        productId: productId || '',
        product: getProductDisplayName(selectedProduct),
        type: '',
        grossWeight: '',
        netWeight: '',
      },
    ]);
    setQualityChecks([
      {
        id: makeId('qc'),
        sampleNumber: '1',
        sampleSize: '',
        unripeFruits: '',
        ripeFruits: '',
        deformedFruits: '',
        decision: '',
        remarks: '',
      },
    ]);

    if (db) {
      const nextBarcode = await allocateNextPalletBarcode(db, maxBarcodeNumRef.current);
      const parsed = parseInt(nextBarcode.replace(/^RM/i, ''), 10);
      if (!isNaN(parsed)) maxBarcodeNumRef.current = parsed;

      setPallets([
        {
          id: doc(collection(db, 'palletizations')).id,
          barcode: nextBarcode,
          productId: productId || '',
          product: getProductDisplayName(selectedProduct),
          type: '',
          boxes: '',
          grossWeight: '0',
          boxesWeight: '0',
          palletWeight: '0',
          netWeight: '0',
          isExisting: false,
        },
      ]);
      setNextSequenceNumber((prev) => prev + 1);
    }
  };

  // Save Logic
  const saveRecord = async (saveMode: SaveMode = 'close') => {
    if (!db || !user) return;

    if (mode === 'add' && !canAdd) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to add raw materials.',
      });
      return;
    }
    if (mode === 'edit' && !canUpdate) {
      toast({
        variant: 'destructive',
        title: 'Permission Denied',
        description: 'You do not have permission to update raw materials.',
      });
      return;
    }

    const nextErrors: Record<string, string> = {};
    if (!dateTime) nextErrors.dateTime = 'Date Time is required';
    if (!farmId) nextErrors.farmId = 'Farm is required';
    if (!lotNumber.trim()) nextErrors.lotNumber = 'Lot Number is required';
    if (!locationId) nextErrors.locationId = 'Location is required';
    if (!supplierId) nextErrors.supplierId = 'Supplier is required';
    if (!productId) nextErrors.productId = 'Product is required';
    if (!driverName.trim()) nextErrors.driverName = 'Driver Name is required';
    if (!plateNumber.trim()) nextErrors.plateNumber = 'Plate Number is required';

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: 'Please fill in all required fields in Raw Material Info.',
      });
      return;
    }
    setErrors({});
    setIsSubmitting(true);

    try {
      const targetId =
        mode === 'edit' && recordId
          ? recordId
          : doc(collection(db, 'raw_materials')).id;

      let finalLot = lotNumber.trim().toUpperCase();
      let finalIncrement = extractLotIncrement(finalLot) || nextSequenceNumber;
      let finalCalcKey = buildGeneratedLotParts(finalIncrement).lotNumberForCalculation;

      if (mode === 'add' && !lotManuallyEdited) {
        let candidateInc = nextSequenceNumber;
        let check = await checkLotNumberConflict(db, finalLot, shiftDate);
        let guard = 0;
        while (check.conflict && guard < 100) {
          guard += 1;
          candidateInc += 1;
          const parts = buildGeneratedLotParts(candidateInc);
          finalLot = parts.lotNumber;
          finalIncrement = candidateInc;
          finalCalcKey = parts.lotNumberForCalculation;
          check = await checkLotNumberConflict(db, finalLot, shiftDate);
        }
      } else {
        const conflictCheck = await checkLotNumberConflict(
          db,
          finalLot,
          shiftDate,
          mode === 'edit' ? recordId : undefined
        );
        if (conflictCheck.conflict) {
          setErrors({ lotNumber: conflictCheck.reason || 'This Lot Number already exists' });
          toast({
            variant: 'destructive',
            title: 'Duplicate Lot Number',
            description: conflictCheck.reason || 'This Lot Number already exists.',
          });
          setIsSubmitting(false);
          return;
        }
      }

      const baseProdName = getBaseProductName(selectedProduct);
      const supObj = suppliers.find((s) => s.id === supplierId);
      const shiftNumber: 1 | 2 = shift === 'Shift 2' ? 2 : 1;

      const cleanBlWeights = blWeights
        .filter(
          (b) =>
            b.productId ||
            b.type ||
            Number(b.grossWeight || 0) > 0 ||
            Number(b.netWeight || 0) > 0
        )
        .map((b) => ({
          id: b.id,
          productId: b.productId || productId,
          product: b.product || baseProdName,
          type: b.type || 'Grade A',
          grossWeight: Number(b.grossWeight || 0),
          netWeight: Number(b.netWeight || 0),
        }));

      const cleanQualityChecks = qualityChecks
        .filter(
          (q) =>
            q.sampleSize !== '' ||
            q.unripeFruits !== '' ||
            q.ripeFruits !== '' ||
            q.deformedFruits !== '' ||
            q.decision !== '' ||
            q.remarks.trim() !== ''
        )
        .map((q, idx) => ({
          id: q.id,
          sampleNumber: q.sampleNumber || String(idx + 1),
          sampleSize: Number(q.sampleSize || 0),
          unripeFruits: Number(q.unripeFruits || 0),
          ripeFruits: Number(q.ripeFruits || 0),
          deformedFruits: Number(q.deformedFruits || 0),
          decision: q.decision || 'Accepted',
          remarks: q.remarks.trim(),
        }));

      const finalAgg = computeReceptionAggregates(
        pallets,
        cleanBlWeights,
        cleanQualityChecks,
        baseProdName
      );

      const combinedRemarks = cleanQualityChecks
        .map((q) => q.remarks)
        .filter(Boolean)
        .join(' | ');

      const activeSeasonId =
        currentSeason?.id ||
        (typeof window !== 'undefined' ? localStorage.getItem('season_id') : null) ||
        undefined;

      const rmPayload: Record<string, any> = {
        lotNumber: finalLot,
        lotNumberIncrement: String(finalIncrement).padStart(2, '0'),
        lotNumberForCalculation: finalCalcKey,
        dateTime,
        date: shiftDate,
        shiftDate,
        shift,
        shiftNumber,
        farmId,
        farmName: selectedFarm?.name || 'Unknown',
        farmTag: (selectedFarm?.farmTag || selectedFarm?.farmCodification || '').toUpperCase(),
        farmCodification:
          selectedFarm?.farmTag || selectedFarm?.farmCodification || 'EOF',
        locationId,
        locationName: selectedLocation?.title || '',
        locationTag: (selectedLocation?.locationTag || '').toUpperCase(),
        supplierId,
        supplierName: supObj ? supObj.name || supObj.supplierName || '' : '',
        productId,
        baseProductId: productId,
        baseProductName: baseProdName,
        productName: finalAgg.productNamesPipe || baseProdName,
        productFamily: baseProdName,
        driverName: driverName.trim(),
        plateNumber: plateNumber.trim().toUpperCase(),
        note: note.trim(),
        comment: comment.trim(),
        remarks: combinedRemarks,
        decision: finalAgg.qc.overallDecision,
        status: finalAgg.qc.overallDecision,
        boxesIn: finalAgg.pallet.totalBoxes,
        blWeights: cleanBlWeights,
        qualityChecks: cleanQualityChecks,
        qcSampleSizeSum: finalAgg.qc.sampleSizeSum,
        qcUnripeAvg: finalAgg.qc.unripeAvg,
        qcRipeAvg: finalAgg.qc.ripeAvg,
        qcDeformedAvg: finalAgg.qc.deformedAvg,
        blGrossWeight: finalAgg.bl.blGross,
        blNetWeight: finalAgg.bl.blNet,
        gradeABlNetWeight: finalAgg.bl.gradeABlNet,
        gradeBBlNetWeight: finalAgg.bl.gradeBBlNet,
        totalGrossWeight: finalAgg.pallet.totalGross,
        totalBoxesWeight: finalAgg.pallet.totalBoxesWeight,
        totalPalletWeight: finalAgg.pallet.totalPalletWeight,
        totalNetWeight: finalAgg.pallet.totalNet,
        gradeANetWeight: finalAgg.pallet.gradeANet,
        gradeBNetWeight: finalAgg.pallet.gradeBNet,
        gradeABoxes: finalAgg.pallet.gradeABoxes,
        gradeBBoxes: finalAgg.pallet.gradeBBoxes,
        weightDifference: finalAgg.weightDifference,
        totalDecayNetWeight: 0,
        updatedAt: serverTimestamp(),
        updatedBy: user.email || user.uid,
      };

      // Recalculate totalAmount if prices already exist on edit
      if (mode === 'edit' && existingRecordMetaRef.current) {
        const gAPrice = Number(existingRecordMetaRef.current.gradeAPrice || 0);
        const gBPrice = Number(existingRecordMetaRef.current.gradeBPrice || 0);
        if (gAPrice > 0 || gBPrice > 0) {
          const hasBl = finalAgg.bl.gradeABlNet > 0 || finalAgg.bl.gradeBBlNet > 0;
          const weightA = hasBl ? finalAgg.bl.gradeABlNet : finalAgg.pallet.gradeANet;
          const weightB = hasBl ? finalAgg.bl.gradeBBlNet : finalAgg.pallet.gradeBNet;
          rmPayload.totalAmount =
            Math.round((weightA * gAPrice + weightB * gBPrice) * 100) / 100;
        }
      }

      if (mode === 'edit' && recordId) {
        await updateDoc(doc(db, 'raw_materials', targetId), rmPayload);
      } else {
        await setDoc(doc(db, 'raw_materials', targetId), {
          ...rmPayload,
          currency: 'MAD',
          ...(activeSeasonId ? { season_id: activeSeasonId } : {}),
          createdAt: serverTimestamp(),
          createdBy: user.email || user.uid,
        });
      }

      // Sync palletization rows (explicitly write season_id, used=true, shift & location metadata)
      const batch = writeBatch(db);
      deletedPalletIds.forEach((delId) => {
        batch.delete(doc(db, 'palletizations', delId));
      });

      const palletSeasonId =
        mode === 'edit'
          ? existingRecordMetaRef.current?.season_id || activeSeasonId
          : activeSeasonId;

      pallets.forEach((p) => {
        const pRef = doc(db, 'palletizations', p.id);
        const palletProdObj = products.find((prod) => prod.id === (p.productId || productId));
        const palletBaseName = getBaseProductName(palletProdObj) || baseProdName;
        const palletDoc: Record<string, any> = {
          rawMaterialId: targetId,
          lotNumber: finalLot,
          barcode: p.barcode,
          productId: p.productId || productId,
          baseProductName: palletBaseName,
          product: p.product || baseProdName,
          type: p.type || 'Grade A',
          boxes: Number(p.boxes || 0),
          grossWeight: Number(p.grossWeight || 0),
          boxesWeight: Number(p.boxesWeight || 0),
          palletWeight: Number(p.palletWeight || 0),
          netWeight: Number(p.netWeight || 0),
          locationId,
          locationName: selectedLocation?.title || '',
          supplierId,
          shiftDate,
          shift,
          shiftNumber,
          used: true,
          updatedAt: serverTimestamp(),
        };
        if (!p.isExisting) {
          palletDoc.createdAt = serverTimestamp();
          palletDoc.createdBy = user.email || user.uid;
          if (palletSeasonId) palletDoc.season_id = palletSeasonId;
        }
        batch.set(pRef, palletDoc, { merge: true });
      });

      await batch.commit();

      if (saveMode === 'print') {
        await handlePrintLotInfoAndReceptionPDFs(finalLot);
      }

      toast({
        title: mode === 'edit' ? 'Raw Material Updated' : 'Raw Material Added',
        description: `Lot ${finalLot} saved successfully.`,
      });

      if (saveMode === 'new' && mode === 'add') {
        await resetFormForNew();
      } else {
        router.push('/production/raw-materials');
      }
    } catch (err: any) {
      console.error('Failed to save raw material:', err);
      toast({
        variant: 'destructive',
        title: 'Save Failed',
        description: err.message || 'Could not save raw material record.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveRecord('close');
  };

  if (loadingInit) {
    return (
      <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-6">
        <Skeleton className="h-10 w-64 rounded-xl" />
        <Skeleton className="h-[560px] w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 max-w-[1440px] mx-auto space-y-5 animate-in fade-in duration-300">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => router.push('/production/raw-materials')}
            className="h-9 w-9 rounded-lg border-slate-200 bg-white text-slate-600 hover:text-[#193A7B] hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Raw Material</h1>
            <nav className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5">
              <Link href="/overview" className="hover:text-[#193A7B] transition-colors">
                Profile
              </Link>
              <span>/</span>
              <Link
                href="/production/raw-materials"
                className="hover:text-[#193A7B] transition-colors font-medium text-slate-700"
              >
                Raw Material
              </Link>
              <span>/</span>
              <span className="text-slate-400">
                {mode === 'edit' ? 'Edit Raw Material' : 'Add Raw Material'}
              </span>
            </nav>
          </div>
        </div>

        {mode === 'edit' && (
          <Button
            type="button"
            variant="outline"
            onClick={() => handlePrintReceptionPDF()}
            className="h-9 px-4 rounded-lg border-[#193A7B]/20 text-[#193A7B] hover:bg-[#193A7B]/5 text-xs font-semibold gap-2 self-start sm:self-auto cursor-pointer"
          >
            <Printer className="size-4" />
            Print Raw Material
          </Button>
        )}
      </div>

      <form onSubmit={handleSubmit}>
        <Card className="border border-slate-200/90 shadow-2xs rounded-xl bg-white overflow-hidden">
          <CardContent className="p-6 md:p-8 space-y-8">
            {/* ── SECTION 1: Raw Material Info ── */}
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#193A7B]">Raw Material Info</h2>
                <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-1.5 tabular-nums">
                  <span>
                    Operational Shift:{' '}
                    <strong className="text-[#193A7B]">{shift}</strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    Shift Date:{' '}
                    <strong className="text-[#193A7B]">{shiftDate}</strong>
                  </span>
                  <span className="text-slate-400 hidden sm:inline">
                    (07:30–19:30 S1 / 19:31–07:29 S2)
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                {/* Date Time */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Date Time <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    type="datetime-local"
                    value={dateTime}
                    onChange={(e) => handleDateTimeChange(e.target.value)}
                    error={!!errors.dateTime}
                    className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium"
                  />
                  <FieldError message={errors.dateTime} />
                </div>

                {/* Select Farm */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Select Farm <span className="text-rose-500">*</span>
                  </Label>
                  <Select value={farmId} onValueChange={setFarmId}>
                    <SelectTrigger
                      error={!!errors.farmId}
                      className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium"
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {farms.map((f) => {
                        const tag =
                          f.farmTag && f.farmTag !== '-'
                            ? f.farmTag
                            : f.farmCodification && f.farmCodification !== '-'
                              ? f.farmCodification
                              : '';
                        return (
                          <SelectItem key={f.id} value={f.id}>
                            {f.name}
                            {tag ? ` (${tag})` : ''}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <FieldError message={errors.farmId} />
                </div>

                {/* Lot Number */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium text-slate-600">
                      Lot Number <span className="text-rose-500">*</span>
                    </Label>
                    <button
                      type="button"
                      onClick={() => {
                        setLotManuallyEdited(false);
                        setLotNumber(buildGeneratedLotParts().lotNumber);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0284C7] hover:underline cursor-pointer"
                      title="Regenerate Lot Number"
                    >
                      <RefreshCw className="size-3" /> Auto-generate
                    </button>
                  </div>
                  <Input
                    value={lotNumber}
                    onChange={(e) => {
                      setLotManuallyEdited(true);
                      setLotNumber(e.target.value.toUpperCase());
                    }}
                    error={!!errors.lotNumber}
                    placeholder="e.g. 01-241126A01AP-BFY"
                    className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium text-slate-900 uppercase"
                  />
                  <FieldError message={errors.lotNumber} />
                </div>

                {/* Driver Name */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Driver Name <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    error={!!errors.driverName}
                    className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium"
                  />
                  <FieldError message={errors.driverName} />
                </div>

                {/* Plate Number */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Plate Number <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    value={plateNumber}
                    onChange={(e) => setPlateNumber(e.target.value.toUpperCase())}
                    error={!!errors.plateNumber}
                    className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium uppercase"
                  />
                  <FieldError message={errors.plateNumber} />
                </div>

                {/* Location */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-medium text-slate-600">
                      Location <span className="text-rose-500">*</span>
                    </Label>
                    {isLocationLocked && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600">
                        <Lock className="size-3" /> Assigned Station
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
                      className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium"
                    >
                      <SelectValue placeholder="Select" />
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

                {/* Supplier Name */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Supplier Name <span className="text-rose-500">*</span>
                  </Label>
                  <SearchableSelect
                    value={supplierId}
                    onValueChange={setSupplierId}
                    options={suppliers.map((s) => ({
                      value: s.id,
                      label: s.name || s.supplierName || s.id,
                    }))}
                    placeholder="Select"
                    triggerClassName="h-10 rounded-md border-slate-200 bg-white text-xs font-medium"
                  />
                  <FieldError message={errors.supplierId} />
                </div>

                {/* Product */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Product <span className="text-rose-500">*</span>
                  </Label>
                  <Select value={productId} onValueChange={setProductId}>
                    <SelectTrigger
                      error={!!errors.productId}
                      className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium"
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {products.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {getProductDisplayName(p)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError message={errors.productId} />
                </div>

                {/* Shift & Shift Date */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-slate-600">Shift</Label>
                    <Select
                      value={shift}
                      onValueChange={(v) => setShift(v as 'Shift 1' | 'Shift 2')}
                    >
                      <SelectTrigger className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Shift 1">Shift 1 (07:30–19:30)</SelectItem>
                        <SelectItem value="Shift 2">Shift 2 (19:31–07:29)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-medium text-slate-600">Shift Date</Label>
                    <Input
                      type="date"
                      value={shiftDate}
                      onChange={(e) => setShiftDate(e.target.value)}
                      className="h-10 rounded-md border-slate-200 bg-white text-xs font-medium tabular-nums"
                    />
                  </div>
                </div>

                {/* Live Weight Variance Summary Pill */}
                <div className="flex items-end">
                  <div className="w-full h-10 px-3.5 rounded-md border border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs tabular-nums">
                    <span className="text-slate-500 font-medium">
                      Weight Variance (BL − Pallets):
                    </span>
                    <span
                      className={
                        aggregates.weightDifference === 0
                          ? 'font-bold text-slate-700'
                          : aggregates.weightDifference > 0
                            ? 'font-bold text-amber-700'
                            : 'font-bold text-emerald-700'
                      }
                    >
                      {aggregates.weightDifference > 0 ? '+' : ''}
                      {aggregates.weightDifference.toFixed(2)} KG
                    </span>
                  </div>
                </div>

                {/* Note */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">
                    Note (Type : Tout-venant , statistiques, A , A grade export ....)
                  </Label>
                  <Textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="min-h-[78px] rounded-md border-slate-200 bg-white text-xs resize-y"
                  />
                </div>

                {/* Comment */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium text-slate-600">Comment</Label>
                  <Textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    className="min-h-[78px] rounded-md border-slate-200 bg-white text-xs resize-y"
                  />
                </div>
              </div>
            </section>

            {/* ── SECTION 2: Add Palletesation ── */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#193A7B]">Add Palletesation</h2>
                <span className="text-[11px] text-slate-500">
                  Formula: Net = Gross − ((Boxes × Box Weight) + Pallet Weight)
                </span>
              </div>

              <div>
                <Button
                  type="button"
                  disabled={isAllocatingBarcode}
                  onClick={addPalletRow}
                  className="h-9 w-10 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-xs cursor-pointer"
                  title="Add Pallet Row"
                >
                  {isAllocatingBarcode ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Plus className="size-4 stroke-[2.5]" />
                  )}
                </Button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[1040px]">
                  <thead className="bg-[#0068B5] text-slate-950">
                    <tr>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        Barcode
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap min-w-[165px]">
                        Product
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap min-w-[140px]">
                        Type
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        Number of Boxes
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        Gross Weight
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        Box Weight (1 box)
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        Pallet Weight
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        Net Weight
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold text-white whitespace-nowrap">
                        ACTION
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {pallets.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-2">
                          <Input
                            readOnly
                            value={row.barcode}
                            className="h-9 w-[135px] rounded-md bg-slate-200/70 border-slate-300 font-mono text-xs font-medium text-slate-700"
                          />
                        </td>
                        <td className="p-2">
                          <Select
                            value={row.productId || undefined}
                            onValueChange={(v) => updatePalletRow(row.id, 'productId', v)}
                          >
                            <SelectTrigger className="h-9 rounded-md border-slate-300 bg-white text-xs">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {products.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {getProductDisplayName(p)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-2">
                          <Select
                            value={row.type || undefined}
                            onValueChange={(v) => updatePalletRow(row.id, 'type', v)}
                          >
                            <SelectTrigger className="h-9 rounded-md border-slate-300 bg-white text-xs">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Grade A">Grade A</SelectItem>
                              <SelectItem value="Grade B">Grade B</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            min="0"
                            step="1"
                            value={row.boxes}
                            onChange={(e) => updatePalletRow(row.id, 'boxes', e.target.value)}
                            placeholder="Boxes"
                            className="h-9 w-[105px] rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.grossWeight}
                            onChange={(e) =>
                              updatePalletRow(row.id, 'grossWeight', e.target.value)
                            }
                            className="h-9 w-[105px] rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.boxesWeight}
                            onChange={(e) =>
                              updatePalletRow(row.id, 'boxesWeight', e.target.value)
                            }
                            className="h-9 w-[105px] rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.palletWeight}
                            onChange={(e) =>
                              updatePalletRow(row.id, 'palletWeight', e.target.value)
                            }
                            className="h-9 w-[105px] rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.1"
                            value={row.netWeight}
                            onChange={(e) =>
                              updatePalletRow(row.id, 'netWeight', e.target.value)
                            }
                            className="h-9 w-[105px] rounded-md border-slate-300 bg-white text-xs tabular-nums font-semibold"
                          />
                        </td>
                        <td className="py-2.5 pl-2">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              onClick={() => handlePrintPalletTicket(row)}
                              className="h-9 w-9 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white cursor-pointer"
                              title="Print Barcode Ticket"
                            >
                              <Printer className="size-4" />
                            </Button>
                            <Button
                              type="button"
                              onClick={() => removePalletRow(row)}
                              className="h-9 w-9 p-0 rounded-md bg-[#DC3545] hover:bg-rose-700 text-white cursor-pointer"
                              title="Remove Pallet Row"
                            >
                              <Minus className="size-4 stroke-[2.5]" />
                            </Button>
                            <Button
                              type="button"
                              disabled={isAllocatingBarcode}
                              onClick={addPalletRow}
                              className="h-9 w-9 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white cursor-pointer"
                              title="Add Pallet Row"
                            >
                              <Plus className="size-4 stroke-[2.5]" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Palletization Grade A / Grade B / Total Summary */}
              <div className="border-t-2 border-slate-800 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs text-slate-900 tabular-nums">
                <div className="space-y-1.5">
                  <p className="font-bold">Total Number Of Boxes</p>
                  <p className="font-semibold">Grade A: {palletTotals.gradeABoxes}</p>
                  <p className="font-semibold">Grade B: {palletTotals.gradeBBoxes}</p>
                  <p className="font-bold">Total: {palletTotals.totalBoxes}</p>
                </div>

                <div className="space-y-1.5">
                  <p className="font-bold">Total Gross Weight</p>
                  <p className="font-semibold">Grade A: {palletTotals.gradeAGross.toFixed(2)}</p>
                  <p className="font-semibold">Grade B: {palletTotals.gradeBGross.toFixed(2)}</p>
                  <p className="font-bold">Total: {palletTotals.totalGross.toFixed(2)}</p>
                </div>

                <div className="space-y-1.5">
                  <p className="font-bold">Total Net Weight</p>
                  <p className="font-semibold">
                    Grade A: {palletTotals.gradeANet.toFixed(2)}
                  </p>
                  <p className="font-semibold">
                    Grade B: {palletTotals.gradeBNet.toFixed(2)}
                  </p>
                  <p className="font-bold">Total: {palletTotals.totalNet.toFixed(2)}</p>
                </div>
              </div>
            </section>

            {/* ── SECTION 3: BL Weight ── */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[#193A7B]">BL Weight</h2>
                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  Total BL Net: {blTotals.blNet.toFixed(2)} KG (A: {blTotals.gradeABlNet.toFixed(2)} | B:{' '}
                  {blTotals.gradeBBlNet.toFixed(2)})
                </span>
              </div>

              <div>
                <Button
                  type="button"
                  onClick={addBlWeightRow}
                  className="h-9 w-10 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-xs cursor-pointer"
                  title="Add BL Weight Row"
                >
                  <Plus className="size-4 stroke-[2.5]" />
                </Button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[780px]">
                  <thead className="bg-[#0068B5] text-white">
                    <tr>
                      <th className="py-2.5 px-3 text-[11px] font-semibold w-1/4">Product</th>
                      <th className="py-2.5 px-3 text-[11px] font-semibold w-1/4">Type</th>
                      <th className="py-2.5 px-3 text-[11px] font-semibold w-1/4">
                        Gross Weight
                      </th>
                      <th className="py-2.5 px-3 text-[11px] font-semibold w-1/4">
                        Net Weight
                      </th>
                      <th className="py-2.5 px-2 w-[48px]" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {blWeights.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-2">
                          <Select
                            value={row.productId || undefined}
                            onValueChange={(v) => updateBlWeightRow(row.id, 'productId', v)}
                          >
                            <SelectTrigger className="h-9 rounded-md border-slate-300 bg-white text-xs">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {products.map((p) => (
                                <SelectItem key={p.id} value={p.id}>
                                  {getProductDisplayName(p)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-2">
                          <Select
                            value={row.type || undefined}
                            onValueChange={(v) => updateBlWeightRow(row.id, 'type', v)}
                          >
                            <SelectTrigger className="h-9 rounded-md border-slate-300 bg-white text-xs">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Grade A">Grade A</SelectItem>
                              <SelectItem value="Grade B">Grade B</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.grossWeight}
                            onChange={(e) =>
                              updateBlWeightRow(row.id, 'grossWeight', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.netWeight}
                            onChange={(e) =>
                              updateBlWeightRow(row.id, 'netWeight', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <Button
                            type="button"
                            onClick={() => removeBlWeightRow(row.id)}
                            className="h-9 w-9 p-0 rounded-md bg-[#DC3545] hover:bg-rose-700 text-white cursor-pointer"
                            title="Remove BL Weight Row"
                          >
                            <Minus className="size-4 stroke-[2.5]" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* ── SECTION 4: Quality Check ── */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#193A7B]">Quality Check</h2>
                {aggregates.qc.sampleCount > 0 && (
                  <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 tabular-nums">
                    <span>Samples: {aggregates.qc.sampleSizeSum} g</span>
                    <span>Unripe Avg: {aggregates.qc.unripeAvg.toFixed(2)}%</span>
                    <span>Ripe Avg: {aggregates.qc.ripeAvg.toFixed(2)}%</span>
                    <span>Deformed Avg: {aggregates.qc.deformedAvg.toFixed(2)}%</span>
                  </div>
                )}
              </div>

              <div>
                <Button
                  type="button"
                  onClick={addQualityCheckRow}
                  className="h-9 w-10 p-0 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white shadow-xs cursor-pointer"
                  title="Add Quality Check Sample"
                >
                  <Plus className="size-4 stroke-[2.5]" />
                </Button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[980px]">
                  <thead className="bg-[#0068B5] text-white">
                    <tr>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap">
                        Sample Number
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap">
                        Sample Size (g)
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap">
                        Unripe Fruits
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap">
                        Ripe Fruits
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap">
                        Deformed Fruits
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap min-w-[145px]">
                        Decision
                      </th>
                      <th className="py-2.5 px-2.5 text-[11px] font-semibold whitespace-nowrap min-w-[150px]">
                        Remarks
                      </th>
                      <th className="py-2.5 px-2 w-[48px]" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {qualityChecks.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2.5 pr-2">
                          <Input
                            value={row.sampleNumber}
                            onChange={(e) =>
                              updateQualityCheckRow(row.id, 'sampleNumber', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.sampleSize}
                            onChange={(e) =>
                              updateQualityCheckRow(row.id, 'sampleSize', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.unripeFruits}
                            onChange={(e) =>
                              updateQualityCheckRow(row.id, 'unripeFruits', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.ripeFruits}
                            onChange={(e) =>
                              updateQualityCheckRow(row.id, 'ripeFruits', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            value={row.deformedFruits}
                            onChange={(e) =>
                              updateQualityCheckRow(row.id, 'deformedFruits', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <Select
                            value={row.decision || undefined}
                            onValueChange={(v) =>
                              updateQualityCheckRow(row.id, 'decision', v)
                            }
                          >
                            <SelectTrigger className="h-9 rounded-md border-slate-300 bg-white text-xs">
                              <SelectValue placeholder="Select" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Accepted">Accepted</SelectItem>
                              <SelectItem value="Not Accepted">Not Accepted</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="p-2">
                          <Input
                            value={row.remarks}
                            onChange={(e) =>
                              updateQualityCheckRow(row.id, 'remarks', e.target.value)
                            }
                            className="h-9 rounded-md border-slate-300 bg-white text-xs"
                          />
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          <Button
                            type="button"
                            onClick={() => removeQualityCheckRow(row.id)}
                            className="h-9 w-9 p-0 rounded-md bg-[#DC3545] hover:bg-rose-700 text-white cursor-pointer"
                            title="Remove Sample Row"
                          >
                            <Minus className="size-4 stroke-[2.5]" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* ── Bottom-Right ACTION Dropdown & Save ── */}
            <div className="flex items-center justify-end gap-2.5 pt-4">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    disabled={isSubmitting}
                    className="h-10 px-5 rounded-md bg-[#193A7B] hover:bg-[#0F2552] text-white text-xs font-bold uppercase tracking-wider gap-1.5 shadow-sm cursor-pointer"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        ACTION
                        <ChevronDown className="size-3.5" />
                      </>
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="w-56 p-1.5 rounded-xl shadow-lg border-slate-200 bg-white"
                >
                  <DropdownMenuItem
                    onClick={() => saveRecord('close')}
                    className="py-2 px-3 text-xs font-semibold text-slate-800 gap-2 cursor-pointer rounded-lg"
                  >
                    <Save className="size-4 text-[#193A7B]" />
                    {mode === 'edit' ? 'Save Changes' : 'Save & Close'}
                  </DropdownMenuItem>
                  {mode === 'add' && (
                    <DropdownMenuItem
                      onClick={() => saveRecord('new')}
                      className="py-2 px-3 text-xs font-semibold text-slate-800 gap-2 cursor-pointer rounded-lg"
                    >
                      <FilePlus2 className="size-4 text-emerald-600" />
                      Save &amp; New
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() => saveRecord('print')}
                    className="py-2 px-3 text-xs font-semibold text-slate-800 gap-2 cursor-pointer rounded-lg"
                  >
                    <Printer className="size-4 text-[#0284C7]" />
                    Save &amp; Print PDFs
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="my-1" />
                  <DropdownMenuItem
                    onClick={() => router.push('/production/raw-materials')}
                    className="py-2 px-3 text-xs font-medium text-rose-600 focus:text-rose-700 focus:bg-rose-50 gap-2 cursor-pointer rounded-lg"
                  >
                    <X className="size-4" />
                    Cancel
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </CardContent>
        </Card>
      </form>
    </div>
  );
}
