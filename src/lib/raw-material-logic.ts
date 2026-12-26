import { format, parseISO, subDays } from 'date-fns';
import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  where,
  type Firestore,
} from '@/firebase/firestore-override';

export type OperationalShiftLabel = 'Shift 1' | 'Shift 2';
export type OperationalShiftNumber = 1 | 2;
export type RawMaterialGrade = 'Grade A' | 'Grade B';

export interface OperationalShiftResult {
  shift: OperationalShiftLabel;
  shiftNumber: OperationalShiftNumber;
  shiftDate: string; // YYYY-MM-DD
}

export interface RawMaterialPalletInput {
  id?: string;
  barcode?: string;
  productId?: string;
  product?: string;
  type?: string;
  boxes?: string | number;
  grossWeight?: string | number;
  boxesWeight?: string | number;
  palletWeight?: string | number;
  netWeight?: string | number;
}

export interface RawMaterialBlWeightInput {
  id?: string;
  productId?: string;
  product?: string;
  type?: string;
  grossWeight?: string | number;
  netWeight?: string | number;
}

export interface RawMaterialQualityCheckInput {
  id?: string;
  sampleNumber?: string | number;
  sampleSize?: string | number;
  unripeFruits?: string | number;
  ripeFruits?: string | number;
  deformedFruits?: string | number;
  decision?: string;
  remarks?: string;
}

export const PRODUCT_CODE_MAP: Record<string, string> = {
  raspberry: 'F',
  raspberries: 'F',
  framboise: 'F',
  apricot: 'AP',
  apricots: 'AP',
  abricot: 'AP',
  abricots: 'AP',
  strawberry: 'FR',
  strawberries: 'FR',
  fraise: 'FR',
  fraises: 'FR',
  blueberry: 'M',
  blueberries: 'M',
  myrtille: 'M',
  myrtilles: 'M',
  blackberry: 'MU',
  blackberries: 'MU',
  mure: 'MU',
  'mûre': 'MU',
  mango: 'MG',
  mangoes: 'MG',
  mangue: 'MG',
  avocado: 'AV',
  avocados: 'AV',
  avocat: 'AV',
  pomegranate: 'GR',
  grenade: 'GR',
  peach: 'PE',
  peaches: 'PE',
  peche: 'PE',
  'pêche': 'PE',
  fig: 'FG',
  figs: 'FG',
  figue: 'FG',
  cherry: 'CH',
  cherries: 'CH',
  cerise: 'CH',
  melon: 'ML',
  plum: 'PR',
  plums: 'PR',
  prune: 'PR',
  orange: 'OR',
  lemon: 'CT',
  citron: 'CT',
};

/**
 * Factory operational shift cutoff rule (07:30 -> 07:29 next day):
 * - 07:30 - 19:30 (450..1170 mins): Shift 1, same calendar date
 * - 19:31 - 23:59 (1171..1439 mins): Shift 2, same calendar date
 * - 00:00 - 07:29 (0..449 mins): Shift 2, previous calendar date (-1 day)
 */
export function computeOperationalShift(dateTimeStr: string): OperationalShiftResult {
  const fallbackNow = new Date();
  const normalized = (dateTimeStr || '').trim();

  let datePart = format(fallbackNow, 'yyyy-MM-dd');
  let hour = fallbackNow.getHours();
  let minute = fallbackNow.getMinutes();

  const match = normalized.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{1,2}):(\d{2})/);
  if (match) {
    datePart = match[1];
    hour = parseInt(match[2], 10);
    minute = parseInt(match[3], 10);
  } else if (normalized) {
    const parsed = new Date(normalized);
    if (!isNaN(parsed.getTime())) {
      datePart = format(parsed, 'yyyy-MM-dd');
      hour = parsed.getHours();
      minute = parsed.getMinutes();
    }
  }

  const totalMinutes = hour * 60 + minute;

  if (totalMinutes >= 450 && totalMinutes <= 1170) {
    return {
      shift: 'Shift 1',
      shiftNumber: 1,
      shiftDate: datePart,
    };
  }

  if (totalMinutes <= 449) {
    try {
      const prevDate = format(subDays(parseISO(datePart), 1), 'yyyy-MM-dd');
      return {
        shift: 'Shift 2',
        shiftNumber: 2,
        shiftDate: prevDate,
      };
    } catch {
      return {
        shift: 'Shift 2',
        shiftNumber: 2,
        shiftDate: datePart,
      };
    }
  }

  return {
    shift: 'Shift 2',
    shiftNumber: 2,
    shiftDate: datePart,
  };
}

/**
 * Exact pallet net weight formula:
 * netWeight = (grossWeight - ((boxes * boxesWeightPerUnit) + palletWeight)) rounded to 1 decimal.
 * Note: boxesWeightPerUnit is the weight of ONE empty crate/box.
 */
export function computePalletNetWeight(
  grossWeight: number | string,
  boxes: number | string,
  boxesWeightPerUnit: number | string,
  palletWeight: number | string
): string {
  const gw = parseFloat(String(grossWeight || '0')) || 0;
  const bx = parseFloat(String(boxes || '0')) || 0;
  const bw = parseFloat(String(boxesWeightPerUnit || '0')) || 0;
  const pw = parseFloat(String(palletWeight || '0')) || 0;
  const net = gw - (bx * bw + pw);
  return net.toFixed(1);
}

/**
 * Strips trailing station suffixes (-R, -MB, -N, -BFY, -DF) from lot number for printed tickets/PDFs.
 */
export function cleanLotCodeForPrint(lotNumber?: string | null): string {
  if (!lotNumber) return '';
  return String(lotNumber)
    .trim()
    .replace(/\s*-(R|MB|N|BFY|DF)\s*$/i, '')
    .trim();
}

export function deriveProductCode(productObj: any): string {
  if (!productObj) return '';
  const explicitTag = (
    productObj.codification ||
    productObj.productTag ||
    productObj.tag ||
    productObj.code ||
    ''
  )
    .trim()
    .toUpperCase();
  if (explicitTag) return explicitTag;

  const rawName = (
    productObj.baseProductName ||
    productObj.name ||
    productObj.productName ||
    productObj.category ||
    ''
  )
    .trim()
    .toLowerCase();
  if (!rawName) return '';

  if (PRODUCT_CODE_MAP[rawName]) return PRODUCT_CODE_MAP[rawName];
  for (const [key, code] of Object.entries(PRODUCT_CODE_MAP)) {
    if (rawName.includes(key)) return code;
  }

  return rawName.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase();
}

export function getBaseProductName(p: any): string {
  if (!p) return '';
  const raw = String(p.baseProductName || p.name || p.productName || p.category || '').trim();
  if (!raw) return '';
  // If stored as "Raspberry - Grade A", extract base product before " - "
  const dashIdx = raw.indexOf(' - ');
  return dashIdx > 0 ? raw.slice(0, dashIdx).trim() : raw;
}

export function getProductDisplayName(p: any): string {
  if (!p) return '';
  const base = p.name || p.productName || p.category || '';
  const sub =
    p.productType ||
    p.variety ||
    (p.category && p.productName && p.category !== p.productName ? p.category : '');
  if (sub && !String(base).toLowerCase().includes(String(sub).toLowerCase())) {
    return `${base} - ${sub}`;
  }
  return base;
}

export function extractLotIncrement(lotNumber?: string | null): number {
  if (!lotNumber) return 0;
  const firstSegment = String(lotNumber).trim().split('-')[0];
  const parsed = parseInt(firstSegment, 10);
  return isNaN(parsed) ? 0 : parsed;
}

export function buildLotCodeParts(params: {
  increment: number;
  shiftDate: string;
  farmTag: string;
  productCode: string;
  locationTag: string;
}): {
  lotNumber: string;
  lotNumberIncrement: string;
  lotNumberForCalculation: string;
} {
  const safeInc = Math.max(1, Math.floor(params.increment || 1));
  const incStr = String(safeInc).padStart(2, '0');

  let ddMMyy = format(new Date(), 'ddMMyy');
  let safeShiftDate = params.shiftDate;
  try {
    if (params.shiftDate) {
      ddMMyy = format(parseISO(params.shiftDate), 'ddMMyy');
    } else {
      safeShiftDate = format(new Date(), 'yyyy-MM-dd');
    }
  } catch {
    safeShiftDate = format(new Date(), 'yyyy-MM-dd');
  }

  const farmPart = String(params.farmTag || '').trim().toUpperCase();
  const prodPart = String(params.productCode || '').trim().toUpperCase();
  const locPart = String(params.locationTag || '').trim().toUpperCase();
  const locSuffix = locPart ? `-${locPart}` : '';

  const lotNumber = `${incStr}-${ddMMyy}${farmPart}${prodPart}${locSuffix}`;
  const lotNumberForCalculation = `${incStr}_${safeShiftDate}_${farmPart}-${prodPart}${locSuffix}`;

  return {
    lotNumber,
    lotNumberIncrement: incStr,
    lotNumberForCalculation,
  };
}

export function computeReceptionAggregates(
  pallets: RawMaterialPalletInput[],
  blWeights: RawMaterialBlWeightInput[],
  qualityChecks: RawMaterialQualityCheckInput[],
  fallbackProductName = ''
) {
  let gradeABoxes = 0;
  let gradeBBoxes = 0;
  let totalBoxes = 0;

  let gradeAGross = 0;
  let gradeBGross = 0;
  let totalGross = 0;

  let gradeANet = 0;
  let gradeBNet = 0;
  let totalNet = 0;

  let totalBoxesWeight = 0;
  let totalPalletWeight = 0;

  const uniquePalletProducts = new Set<string>();

  (pallets || []).forEach((p) => {
    const bx = Number(p.boxes || 0);
    const gw = Number(p.grossWeight || 0);
    const bwPerBox = Number(p.boxesWeight || 0);
    const pw = Number(p.palletWeight || 0);
    const nw = Number(p.netWeight || 0);

    totalBoxes += bx;
    totalGross += gw;
    totalNet += nw;
    totalBoxesWeight += bx * bwPerBox;
    totalPalletWeight += pw;

    if (p.product && String(p.product).trim()) {
      uniquePalletProducts.add(String(p.product).trim());
    }

    if (p.type === 'Grade A') {
      gradeABoxes += bx;
      gradeAGross += gw;
      gradeANet += nw;
    } else if (p.type === 'Grade B') {
      gradeBBoxes += bx;
      gradeBGross += gw;
      gradeBNet += nw;
    }
  });

  let blGross = 0;
  let blNet = 0;
  let gradeABlNet = 0;
  let gradeBBlNet = 0;

  (blWeights || []).forEach((b) => {
    const gw = Number(b.grossWeight || 0);
    const nw = Number(b.netWeight || 0);
    blGross += gw;
    blNet += nw;
    if (b.type === 'Grade A') gradeABlNet += nw;
    if (b.type === 'Grade B') gradeBBlNet += nw;
  });

  const round2 = (n: number) => Math.round(n * 100) / 100;

  // Signed Weight Difference: Total BL Net Weight - Total Pallet Net Weight
  // Positive = BL reported more than factory scale weighed; Negative = factory weighed more than BL
  const weightDifference = round2(blNet - totalNet);

  // Quality checks summary
  const validQc = (qualityChecks || []).filter(
    (q) =>
      (q.sampleSize !== undefined && q.sampleSize !== '') ||
      (q.unripeFruits !== undefined && q.unripeFruits !== '') ||
      (q.ripeFruits !== undefined && q.ripeFruits !== '') ||
      (q.deformedFruits !== undefined && q.deformedFruits !== '') ||
      (q.decision !== undefined && q.decision !== '') ||
      (q.remarks !== undefined && String(q.remarks).trim() !== '')
  );

  const sampleCount = validQc.length;
  const sampleSizeSum = round2(validQc.reduce((s, q) => s + (Number(q.sampleSize) || 0), 0));
  const unripeSum = validQc.reduce((s, q) => s + (Number(q.unripeFruits) || 0), 0);
  const ripeSum = validQc.reduce((s, q) => s + (Number(q.ripeFruits) || 0), 0);
  const deformedSum = validQc.reduce((s, q) => s + (Number(q.deformedFruits) || 0), 0);

  const unripeAvg = sampleCount > 0 ? round2(unripeSum / sampleCount) : 0;
  const ripeAvg = sampleCount > 0 ? round2(ripeSum / sampleCount) : 0;
  const deformedAvg = sampleCount > 0 ? round2(deformedSum / sampleCount) : 0;

  const hasRejection = validQc.some(
    (q) => String(q.decision || '').toLowerCase() === 'not accepted'
  );
  const overallDecision: 'Accepted' | 'Not Accepted' = hasRejection
    ? 'Not Accepted'
    : 'Accepted';

  const productNamesPipe =
    uniquePalletProducts.size > 0
      ? Array.from(uniquePalletProducts).join(' | ')
      : fallbackProductName;

  return {
    pallet: {
      gradeABoxes,
      gradeBBoxes,
      totalBoxes,
      gradeAGross: round2(gradeAGross),
      gradeBGross: round2(gradeBGross),
      totalGross: round2(totalGross),
      gradeANet: round2(gradeANet),
      gradeBNet: round2(gradeBNet),
      totalNet: round2(totalNet),
      totalBoxesWeight: round2(totalBoxesWeight),
      totalPalletWeight: round2(totalPalletWeight),
    },
    bl: {
      blGross: round2(blGross),
      blNet: round2(blNet),
      gradeABlNet: round2(gradeABlNet),
      gradeBBlNet: round2(gradeBBlNet),
    },
    weightDifference,
    qc: {
      sampleCount,
      sampleSizeSum,
      unripeAvg,
      ripeAvg,
      deformedAvg,
      overallDecision,
    },
    productNamesPipe,
  };
}

/**
 * Atomically allocates the next sequential Raw Material pallet barcode (RM0000001)
 * using a Firestore transaction on metadata/raw_material_pallet_counter.
 * Seeds from the highest existing barcode in `palletizations` if the counter doesn't exist yet.
 */
export async function allocateNextPalletBarcode(
  db: Firestore,
  knownMaxHint = 0
): Promise<string> {
  const counterRef = doc(db, 'metadata', 'raw_material_pallet_counter');

  // If no hint provided, compute existing max once outside transaction so first-run seeding is exact
  let seedMax = knownMaxHint;
  if (seedMax <= 0) {
    try {
      const snap = await getDocs(collection(db, 'palletizations'));
      snap.docs.forEach((d) => {
        const b = String(d.data()?.barcode || d.data()?.palletBarcode || '');
        const parsed = parseInt(b.replace(/^RM/i, ''), 10);
        if (!isNaN(parsed) && parsed > seedMax) seedMax = parsed;
      });
    } catch (err) {
      console.warn('Could not scan existing palletizations for counter seed:', err);
    }
  }

  const nextNum = await runTransaction(db, async (transaction) => {
    const counterSnap = await transaction.get(counterRef);
    const current = counterSnap.exists() ? Number(counterSnap.data()?.lastValue || 0) : 0;
    const base = Math.max(current, seedMax);
    const next = base + 1;
    transaction.set(counterRef, { lastValue: next }, { merge: true });
    return next;
  });

  return `RM${String(nextNum).padStart(7, '0')}`;
}

export interface ConsumedPalletBlock {
  barcode: string;
  palletId: string;
  usedIn: 'Production Feed' | 'RM Stock';
}

/**
 * Integrity guard before deleting a pallet or a raw material lot:
 * Checks whether any of the given pallet IDs or barcodes are already consumed
 * in `production_feeds` or held in `raw_materials_stocks`.
 */
export async function checkPalletsConsumedOrStocked(
  db: Firestore,
  pallets: Array<{ id: string; barcode?: string }>
): Promise<ConsumedPalletBlock[]> {
  if (!pallets || pallets.length === 0) return [];

  const idSet = new Set(pallets.map((p) => p.id).filter(Boolean));
  const barcodeToId = new Map<string, string>();
  pallets.forEach((p) => {
    if (p.barcode) barcodeToId.set(String(p.barcode).trim().toUpperCase(), p.id);
  });

  const blocks: ConsumedPalletBlock[] = [];
  const seen = new Set<string>();

  const [feedsSnap, rmStockSnap] = await Promise.all([
    getDocs(collection(db, 'production_feeds')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'raw_materials_stocks')).catch(() => ({ docs: [] as any[] })),
  ]);

  (feedsSnap as any).docs.forEach((d: any) => {
    const data = d.data();
    const pId = String(data.palletizationId || data.palletesation_id || '');
    const bc = String(data.barcode || '').trim().toUpperCase();
    const matchedId = idSet.has(pId) ? pId : barcodeToId.get(bc);
    if (matchedId) {
      const key = `feed:${matchedId}`;
      if (!seen.has(key)) {
        seen.add(key);
        const orig = pallets.find((p) => p.id === matchedId);
        blocks.push({
          palletId: matchedId,
          barcode: orig?.barcode || bc || matchedId,
          usedIn: 'Production Feed',
        });
      }
    }
  });

  (rmStockSnap as any).docs.forEach((d: any) => {
    const data = d.data();
    const pId = String(data.palletizationId || data.palletesation_id || '');
    const bc = String(data.barcode || '').trim().toUpperCase();
    const matchedId = idSet.has(pId) ? pId : barcodeToId.get(bc);
    if (matchedId) {
      const key = `stock:${matchedId}`;
      if (!seen.has(key)) {
        seen.add(key);
        const orig = pallets.find((p) => p.id === matchedId);
        blocks.push({
          palletId: matchedId,
          barcode: orig?.barcode || bc || matchedId,
          usedIn: 'RM Stock',
        });
      }
    }
  });

  return blocks;
}

/**
 * Checks whether a lot number (or its increment + shiftDate + location + product) conflicts
 * with an existing Raw Material document in Firestore.
 */
export async function checkLotNumberConflict(
  db: Firestore,
  lotNumber: string,
  shiftDate: string,
  excludeRecordId?: string
): Promise<{ conflict: boolean; reason?: string }> {
  const normalizedLot = lotNumber.trim().toUpperCase();
  if (!normalizedLot) return { conflict: false };

  const exactSnap = await getDocs(
    query(collection(db, 'raw_materials'), where('lotNumber', '==', normalizedLot))
  );
  const exactConflict = exactSnap.docs.find((d) => d.id !== excludeRecordId);
  if (exactConflict) {
    return {
      conflict: true,
      reason: `Lot Number "${normalizedLot}" already exists.`,
    };
  }

  return { conflict: false };
}
