import {
  collection,
  getDocs,
  addDoc,
  writeBatch,
  doc,
  serverTimestamp,
  type Firestore,
} from '@/firebase/firestore-override';
import { format } from 'date-fns';
import { computeOperationalShift } from '@/lib/raw-material-logic';

export type RmStockGrade = 'Grade A' | 'Grade B' | 'Grade A+' | 'Other';
export type RmStockSource = 'manual' | 'auto';

export interface RmStockItem {
  /** Firestore doc ID for manual rows, or `auto_<palletizationId>` for auto-derived reception pallets */
  id: string;
  /** Real Firestore doc ID in `raw_materials_stocks` when stockSource === 'manual' */
  stockDocId: string | null;
  stockSource: RmStockSource;
  palletizationId: string;
  rawMaterialId: string;
  barcode: string;
  lotNumber: string;
  feedType: 'raw';
  productId: string;
  productName: string;
  productType: RmStockGrade;
  netWeight: number;
  boxes: number;
  locationId: string;
  locationName: string;
  supplierName: string;
  dateTime: string;
  shift: 1 | 2;
  shiftDate: string;
  createdBy: string;
  createdByDisplayName: string;
  createdAt: any;
  seasonId: string;
}

export interface RmStockGroupRow {
  key: string;
  shiftDate: string;
  shift: 1 | 2;
  locationId: string;
  locationName: string;
  palletCount: number;
  totalNetWeight: number;
  gradeANetWeight: number;
  gradeBNetWeight: number;
  gradeAPlusNetWeight: number;
  manualCount: number;
  autoCount: number;
  items: RmStockItem[];
}

export interface RmStockKpis {
  totalPallets: number;
  totalNetWeight: number;
  gradeANetWeight: number;
  gradeBNetWeight: number;
  gradeAPlusNetWeight: number;
  manualCount: number;
  autoCount: number;
}

export interface RemainingPalletCandidate {
  palletizationId: string;
  rawMaterialId: string;
  barcode: string;
  lotNumber: string;
  productId: string;
  productName: string;
  productType: RmStockGrade;
  netWeight: number;
  boxes: number;
  locationId: string;
  locationName: string;
  supplierName: string;
  shiftDate: string;
  shift: 1 | 2;
  createdAtMs: number;
}

export interface ScanRmStockResult {
  success: boolean;
  message: string;
  item?: RmStockItem;
}

/**
 * Normalizes Raw Material pallet grade codes across Laravel legacy numeric codes
 * (`1`, `2`, `3`) and Firestore string labels (`Grade A`, `Grade B`, `Grade A+`).
 */
export function normalizeRmGrade(raw: unknown): RmStockGrade {
  if (raw === 1 || raw === '1') return 'Grade A';
  if (raw === 2 || raw === '2') return 'Grade B';
  if (raw === 3 || raw === '3') return 'Grade A+';
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'grade a+' || s === 'a+' || s === 'grade_a_plus') return 'Grade A+';
  if (s === 'grade a' || s === 'a' || s === 'grade_a') return 'Grade A';
  if (s === 'grade b' || s === 'b' || s === 'grade_b') return 'Grade B';
  return 'Other';
}

/**
 * Checks whether a production_feeds document represents consumption of a Raw Material pallet
 * (excluding Semi-Finished / Return re-feeds).
 */
export function isRawMaterialFeedDoc(feedData: Record<string, any>): boolean {
  const feedType = String(
    feedData.feedType ?? feedData.feed_type ?? ''
  )
    .trim()
    .toLowerCase();
  const sourceType = String(
    feedData.sourceType ?? feedData.source_type ?? ''
  )
    .trim()
    .toUpperCase();

  if (sourceType === 'RETURN' || sourceType === 'SEMI_FINISHED' || sourceType === 'SEMI FINISHED') {
    return false;
  }
  if (feedType === 'semi finished' || feedType === 'semi_finished' || feedType === 'return') {
    return false;
  }
  if (feedType === 'raw' || sourceType === 'RAW_MATERIAL') {
    return true;
  }
  // Fallback for legacy feed docs that only store palletizationId or RM barcode
  const bc = String(
    feedData.barcode ?? feedData.palletizationBarcode ?? feedData.palletisationBarcode ?? ''
  )
    .trim()
    .toUpperCase();
  if (bc.startsWith('RM')) return true;
  if (feedData.palletizationId || feedData.palletesation_id || feedData.sourceRawMaterialId) {
    return !feedData.sourceProductionOutputId;
  }
  return false;
}

/**
 * Builds lookup sets of consumed RM palletization IDs and uppercase barcodes from `production_feeds`.
 */
export function buildConsumedRmSets(feedDocs: Array<{ id?: string; [k: string]: any }>): {
  consumedIds: Set<string>;
  consumedBarcodes: Set<string>;
} {
  const consumedIds = new Set<string>();
  const consumedBarcodes = new Set<string>();

  for (const d of feedDocs) {
    if (!isRawMaterialFeedDoc(d)) continue;
    const pid = String(
      d.palletizationId ?? d.palletesation_id ?? d.palletisationId ?? ''
    ).trim();
    const bc = String(
      d.barcode ?? d.palletizationBarcode ?? d.palletisationBarcode ?? ''
    )
      .trim()
      .toUpperCase();

    if (pid) consumedIds.add(pid);
    if (bc) consumedBarcodes.add(bc);
  }

  return { consumedIds, consumedBarcodes };
}

/**
 * Builds lookup sets of pallets already explicitly scanned/added in `raw_materials_stocks`.
 */
export function buildManualStockSets(stockDocs: Array<{ id?: string; [k: string]: any }>): {
  stockedIds: Set<string>;
  stockedBarcodes: Set<string>;
} {
  const stockedIds = new Set<string>();
  const stockedBarcodes = new Set<string>();

  for (const d of stockDocs) {
    const pid = String(
      d.palletizationId ?? d.palletesation_id ?? d.palletisationId ?? ''
    ).trim();
    const bc = String(d.barcode ?? '').trim().toUpperCase();
    if (pid) stockedIds.add(pid);
    if (bc) stockedBarcodes.add(bc);
  }

  return { stockedIds, stockedBarcodes };
}

function toMillis(val: any): number {
  if (!val) return 0;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.toDate === 'function') return val.toDate().getTime();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  const parsed = new Date(val).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeShiftNumber(val: unknown, fallbackDateTime?: string): 1 | 2 {
  if (val === 2 || val === '2' || String(val).toLowerCase() === 'shift 2') return 2;
  if (val === 1 || val === '1' || String(val).toLowerCase() === 'shift 1') return 1;
  if (fallbackDateTime) {
    return computeOperationalShift(fallbackDateTime).shiftNumber;
  }
  return 1;
}

/**
 * Builds the unified, deduplicated active RM Stock dataset:
 * 1. Excludes ANY pallet consumed in `production_feeds` (non-destructive automatic deduction).
 * 2. Includes explicit `raw_materials_stocks` records (`stockSource: 'manual'`).
 * 3. Includes remaining unconsumed RM `palletizations` NOT already in `raw_materials_stocks`
 *    (`stockSource: 'auto'`), eliminating the reference repo's hybrid double-counting bug.
 */
export function buildUnifiedRmStock(params: {
  manualStockDocs: Array<{ id: string; [k: string]: any }>;
  palletizationDocs: Array<{ id: string; [k: string]: any }>;
  rawMaterialDocs: Array<{ id: string; [k: string]: any }>;
  feedDocs: Array<{ id: string; [k: string]: any }>;
  locations?: Array<{ id: string; title?: string; name?: string }>;
  includeAutoStock?: boolean;
}): RmStockItem[] {
  const {
    manualStockDocs,
    palletizationDocs,
    rawMaterialDocs,
    feedDocs,
    locations = [],
    includeAutoStock = true,
  } = params;

  const { consumedIds, consumedBarcodes } = buildConsumedRmSets(feedDocs);

  const rmMap = new Map<string, any>();
  for (const rm of rawMaterialDocs) {
    rmMap.set(rm.id, rm);
  }

  const palletMap = new Map<string, any>();
  const palletByBarcode = new Map<string, any>();
  for (const p of palletizationDocs) {
    palletMap.set(p.id, p);
    const bc = String(p.barcode ?? p.barcodeNumber ?? '').trim().toUpperCase();
    if (bc) palletByBarcode.set(bc, p);
  }

  const locNameMap = new Map<string, string>();
  for (const loc of locations) {
    locNameMap.set(loc.id, loc.title || loc.name || loc.id);
  }

  const seenPalletIds = new Set<string>();
  const seenBarcodes = new Set<string>();
  const items: RmStockItem[] = [];

  // 1. Explicit manual scan / batch-add rows from `raw_materials_stocks`
  for (const s of manualStockDocs) {
    const pid = String(s.palletizationId ?? s.palletesation_id ?? '').trim();
    const rawBc = String(s.barcode ?? '').trim().toUpperCase();

    const pDoc = (pid && palletMap.get(pid)) || (rawBc && palletByBarcode.get(rawBc)) || null;
    const resolvedPid = pid || pDoc?.id || '';
    const resolvedBc =
      rawBc || String(pDoc?.barcode ?? pDoc?.barcodeNumber ?? '').trim().toUpperCase();

    // Non-destructive dynamic deduction: exclude consumed pallets
    if (
      (resolvedPid && consumedIds.has(resolvedPid)) ||
      (resolvedBc && consumedBarcodes.has(resolvedBc))
    ) {
      continue;
    }

    // Guard against duplicate manual records for the same pallet
    if (
      (resolvedPid && seenPalletIds.has(resolvedPid)) ||
      (resolvedBc && seenBarcodes.has(resolvedBc))
    ) {
      continue;
    }

    if (resolvedPid) seenPalletIds.add(resolvedPid);
    if (resolvedBc) seenBarcodes.add(resolvedBc);

    const rmId = String(s.rawMaterialId || pDoc?.rawMaterialId || pDoc?.raw_material_id || '');
    const rmDoc = rmId ? rmMap.get(rmId) : null;

    const dateTime = String(s.dateTime ?? s.date_time ?? '');
    const computed = dateTime ? computeOperationalShift(dateTime) : null;
    const shiftDate = String(
      s.shiftDate ?? s.shift_date ?? computed?.shiftDate ?? rmDoc?.shiftDate ?? ''
    );
    const shift = normalizeShiftNumber(s.shift, dateTime);

    const locationId = String(s.locationId ?? s.location ?? rmDoc?.locationId ?? '');
    const locationName =
      String(s.locationName || '') ||
      (locationId ? locNameMap.get(locationId) || '' : '') ||
      String(rmDoc?.locationName || rmDoc?.location || '—');

    const netWeight = Number(
      s.netWeight ?? s.quantity_processed ?? pDoc?.netWeight ?? pDoc?.net_weight ?? 0
    );

    items.push({
      id: s.id,
      stockDocId: s.id,
      stockSource: 'manual',
      palletizationId: resolvedPid,
      rawMaterialId: rmId,
      barcode: resolvedBc || resolvedPid || s.id,
      lotNumber: String(s.lotNumber || pDoc?.lotNumber || rmDoc?.lotNumber || '—'),
      feedType: 'raw',
      productId: String(s.productId || pDoc?.productId || rmDoc?.baseProductId || rmDoc?.productId || ''),
      productName: String(
        s.productName || pDoc?.product || rmDoc?.baseProductName || rmDoc?.productName || rmDoc?.productFamily || '—'
      ),
      productType: normalizeRmGrade(s.productType ?? s.product_type ?? pDoc?.type),
      netWeight: Number.isFinite(netWeight) ? Number(netWeight.toFixed(2)) : 0,
      boxes: Number(s.boxes ?? pDoc?.boxes ?? 0) || 0,
      locationId,
      locationName,
      supplierName: String(s.supplierName || rmDoc?.supplierName || '—'),
      dateTime,
      shift,
      shiftDate,
      createdBy: String(s.createdBy || ''),
      createdByDisplayName: String(
        s.createdByDisplayName || (s.createdBy ? String(s.createdBy).split('@')[0] : '—')
      ),
      createdAt: s.createdAt ?? null,
      seasonId: String(s.season_id || s.seasonId || ''),
    });
  }

  // 2. Auto-derived unconsumed RM reception pallets (strictly deduplicated against manual rows!)
  if (includeAutoStock) {
    for (const p of palletizationDocs) {
      // Only RM pallets (skip non-RM legacy records if any)
      const pTypeStr = String(p.palletizationType ?? p.palletisationType ?? '').toLowerCase();
      if (pTypeStr === 'return' || pTypeStr === 'semi finished' || pTypeStr === 'finished') {
        continue;
      }

      const pid = p.id;
      const bc = String(p.barcode ?? p.barcodeNumber ?? '').trim().toUpperCase();
      if (bc && !bc.startsWith('RM')) continue;

      if (consumedIds.has(pid) || (bc && consumedBarcodes.has(bc))) continue;
      if (seenPalletIds.has(pid) || (bc && seenBarcodes.has(bc))) continue;

      seenPalletIds.add(pid);
      if (bc) seenBarcodes.add(bc);

      const rmId = String(p.rawMaterialId || p.raw_material_id || '');
      const rmDoc = rmId ? rmMap.get(rmId) : null;

      const dateTime = String(p.dateTime || rmDoc?.dateTime || '');
      const computed = dateTime ? computeOperationalShift(dateTime) : null;
      const shiftDate = String(
        p.shiftDate || rmDoc?.shiftDate || computed?.shiftDate || ''
      );
      const shift = normalizeShiftNumber(p.shift ?? rmDoc?.shift, dateTime);

      const locationId = String(p.locationId || rmDoc?.locationId || '');
      const locationName =
        String(p.locationName || rmDoc?.locationName || '') ||
        (locationId ? locNameMap.get(locationId) || '' : '') ||
        '—';

      const netWeight = Number(p.netWeight ?? p.net_weight ?? 0);

      items.push({
        id: `auto_${pid}`,
        stockDocId: null,
        stockSource: 'auto',
        palletizationId: pid,
        rawMaterialId: rmId,
        barcode: bc || pid,
        lotNumber: String(p.lotNumber || rmDoc?.lotNumber || '—'),
        feedType: 'raw',
        productId: String(p.productId || rmDoc?.baseProductId || rmDoc?.productId || ''),
        productName: String(
          p.product || rmDoc?.baseProductName || rmDoc?.productName || rmDoc?.productFamily || '—'
        ),
        productType: normalizeRmGrade(p.type ?? p.productType),
        netWeight: Number.isFinite(netWeight) ? Number(netWeight.toFixed(2)) : 0,
        boxes: Number(p.boxes ?? 0) || 0,
        locationId,
        locationName,
        supplierName: String(rmDoc?.supplierName || p.supplierName || '—'),
        dateTime,
        shift,
        shiftDate,
        createdBy: String(p.createdBy || rmDoc?.createdBy || ''),
        createdByDisplayName: String(
          p.createdByDisplayName ||
            rmDoc?.createdByDisplayName ||
            (p.createdBy ? String(p.createdBy).split('@')[0] : '—')
        ),
        createdAt: p.createdAt ?? rmDoc?.createdAt ?? null,
        seasonId: String(p.season_id || rmDoc?.season_id || ''),
      });
    }
  }

  // Sort descending by shiftDate, then createdAt/dateTime
  items.sort((a, b) => {
    const dateCmp = (b.shiftDate || '').localeCompare(a.shiftDate || '');
    if (dateCmp !== 0) return dateCmp;
    return toMillis(b.createdAt || b.dateTime) - toMillis(a.createdAt || a.dateTime);
  });

  return items;
}

/**
 * Lists unconsumed RM pallets that are NOT yet explicitly scanned into `raw_materials_stocks`,
 * used by the Manual Batch Add (`/production/rm-stock/add`) remaining-pallets picker.
 */
export function buildRemainingPalletsForManualAdd(params: {
  palletizationDocs: Array<{ id: string; [k: string]: any }>;
  rawMaterialDocs: Array<{ id: string; [k: string]: any }>;
  manualStockDocs: Array<{ id: string; [k: string]: any }>;
  feedDocs: Array<{ id: string; [k: string]: any }>;
  locations?: Array<{ id: string; title?: string; name?: string }>;
  locationIdFilter?: string;
  productNameFilter?: string;
}): RemainingPalletCandidate[] {
  const {
    palletizationDocs,
    rawMaterialDocs,
    manualStockDocs,
    feedDocs,
    locations = [],
    locationIdFilter,
    productNameFilter,
  } = params;

  const { consumedIds, consumedBarcodes } = buildConsumedRmSets(feedDocs);
  const { stockedIds, stockedBarcodes } = buildManualStockSets(manualStockDocs);

  const rmMap = new Map<string, any>();
  for (const rm of rawMaterialDocs) rmMap.set(rm.id, rm);

  const locNameMap = new Map<string, string>();
  for (const loc of locations) locNameMap.set(loc.id, loc.title || loc.name || loc.id);

  const targetProduct = (productNameFilter || '').trim().toLowerCase();
  const candidates: RemainingPalletCandidate[] = [];

  for (const p of palletizationDocs) {
    const pid = p.id;
    const bc = String(p.barcode ?? p.barcodeNumber ?? '').trim().toUpperCase();
    if (bc && !bc.startsWith('RM')) continue;

    if (consumedIds.has(pid) || (bc && consumedBarcodes.has(bc))) continue;
    if (stockedIds.has(pid) || (bc && stockedBarcodes.has(bc))) continue;

    const rmId = String(p.rawMaterialId || p.raw_material_id || '');
    const rmDoc = rmId ? rmMap.get(rmId) : null;

    const locId = String(p.locationId || rmDoc?.locationId || '');
    if (locationIdFilter && locationIdFilter !== 'all' && locId !== locationIdFilter) {
      continue;
    }

    const prodName = String(
      p.product || rmDoc?.baseProductName || rmDoc?.productName || rmDoc?.productFamily || ''
    );
    if (targetProduct && !prodName.toLowerCase().includes(targetProduct)) {
      continue;
    }

    const dateTime = String(p.dateTime || rmDoc?.dateTime || '');
    const computed = dateTime ? computeOperationalShift(dateTime) : null;

    candidates.push({
      palletizationId: pid,
      rawMaterialId: rmId,
      barcode: bc || pid,
      lotNumber: String(p.lotNumber || rmDoc?.lotNumber || '—'),
      productId: String(p.productId || rmDoc?.baseProductId || rmDoc?.productId || ''),
      productName: prodName || '—',
      productType: normalizeRmGrade(p.type ?? p.productType),
      netWeight: Number(Number(p.netWeight ?? p.net_weight ?? 0).toFixed(2)),
      boxes: Number(p.boxes ?? 0) || 0,
      locationId: locId,
      locationName:
        String(p.locationName || rmDoc?.locationName || '') ||
        (locId ? locNameMap.get(locId) || '' : '') ||
        '—',
      supplierName: String(rmDoc?.supplierName || '—'),
      shiftDate: String(p.shiftDate || rmDoc?.shiftDate || computed?.shiftDate || ''),
      shift: normalizeShiftNumber(p.shift ?? rmDoc?.shift, dateTime),
      createdAtMs: toMillis(p.createdAt ?? rmDoc?.createdAt ?? dateTime),
    });
  }

  candidates.sort((a, b) => b.createdAtMs - a.createdAtMs);
  return candidates;
}

/**
 * Aggregates RM Stock items by `(shiftDate, locationId, shift)` sorted by `shiftDate DESC`.
 */
export function groupRmStockByShiftAndLocation(items: RmStockItem[]): RmStockGroupRow[] {
  const map = new Map<string, RmStockGroupRow>();

  for (const item of items) {
    const key = `${item.shiftDate || 'unknown'}__${item.locationId || 'unknown'}__${item.shift}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        shiftDate: item.shiftDate || '—',
        shift: item.shift,
        locationId: item.locationId,
        locationName: item.locationName || '—',
        palletCount: 0,
        totalNetWeight: 0,
        gradeANetWeight: 0,
        gradeBNetWeight: 0,
        gradeAPlusNetWeight: 0,
        manualCount: 0,
        autoCount: 0,
        items: [],
      };
      map.set(key, group);
    }

    group.palletCount += 1;
    group.totalNetWeight = Number((group.totalNetWeight + item.netWeight).toFixed(2));
    if (item.productType === 'Grade A') {
      group.gradeANetWeight = Number((group.gradeANetWeight + item.netWeight).toFixed(2));
    } else if (item.productType === 'Grade B') {
      group.gradeBNetWeight = Number((group.gradeBNetWeight + item.netWeight).toFixed(2));
    } else if (item.productType === 'Grade A+') {
      group.gradeAPlusNetWeight = Number((group.gradeAPlusNetWeight + item.netWeight).toFixed(2));
    }
    if (item.stockSource === 'manual') group.manualCount += 1;
    else group.autoCount += 1;
    group.items.push(item);
  }

  return Array.from(map.values()).sort((a, b) => {
    const d = b.shiftDate.localeCompare(a.shiftDate);
    if (d !== 0) return d;
    const s = b.shift - a.shift;
    if (s !== 0) return s;
    return a.locationName.localeCompare(b.locationName);
  });
}

/**
 * Computes top-level KPI metrics for any filtered RM Stock slice.
 */
export function computeRmStockKpis(items: RmStockItem[]): RmStockKpis {
  let totalNetWeight = 0;
  let gradeANetWeight = 0;
  let gradeBNetWeight = 0;
  let gradeAPlusNetWeight = 0;
  let manualCount = 0;
  let autoCount = 0;

  for (const item of items) {
    totalNetWeight += item.netWeight;
    if (item.productType === 'Grade A') gradeANetWeight += item.netWeight;
    else if (item.productType === 'Grade B') gradeBNetWeight += item.netWeight;
    else if (item.productType === 'Grade A+') gradeAPlusNetWeight += item.netWeight;
    if (item.stockSource === 'manual') manualCount += 1;
    else autoCount += 1;
  }

  return {
    totalPallets: items.length,
    totalNetWeight: Number(totalNetWeight.toFixed(2)),
    gradeANetWeight: Number(gradeANetWeight.toFixed(2)),
    gradeBNetWeight: Number(gradeBNetWeight.toFixed(2)),
    gradeAPlusNetWeight: Number(gradeAPlusNetWeight.toFixed(2)),
    manualCount,
    autoCount,
  };
}

/**
 * Cross-module helper for Daily Production Report Section 1 (`Matière première en stock`).
 */
export function getDailyReportRmStockSummary(
  items: RmStockItem[],
  filter: { shiftDate?: string; shift?: 1 | 2; locationId?: string; productName?: string }
): { gradeA: number; gradeB: number; gradeAPlus: number; total: number; palletCount: number } {
  const filtered = items.filter((item) => {
    if (filter.shiftDate && item.shiftDate !== filter.shiftDate) return false;
    if (filter.shift && item.shift !== filter.shift) return false;
    if (filter.locationId && item.locationId !== filter.locationId) return false;
    if (
      filter.productName &&
      !item.productName.toLowerCase().includes(filter.productName.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const kpis = computeRmStockKpis(filtered);
  return {
    gradeA: kpis.gradeANetWeight,
    gradeB: kpis.gradeBNetWeight,
    gradeAPlus: kpis.gradeAPlusNetWeight,
    total: kpis.totalNetWeight,
    palletCount: kpis.totalPallets,
  };
}

/**
 * Validates and scans a single Raw Material barcode (`RM...`) into `raw_materials_stocks`.
 * Enforces the full 4-step validation chain:
 *  1. Strict `RM` prefix guard
 *  2. Existence guard in `palletizations`
 *  3. Already-consumed guard in `production_feeds`
 *  4. Already-in-stock guard in `raw_materials_stocks`
 */
export async function scanBarcodeIntoRmStock(params: {
  db: Firestore;
  barcode: string;
  userEmail: string;
  userDisplayName?: string;
  seasonId?: string | null;
  locations?: Array<{ id: string; title?: string; name?: string }>;
}): Promise<ScanRmStockResult> {
  const { db, userEmail, userDisplayName, seasonId, locations = [] } = params;
  const normalizedBarcode = String(params.barcode || '').trim().toUpperCase();

  // 1. Strict RM Prefix Guard
  if (!normalizedBarcode || !normalizedBarcode.startsWith('RM')) {
    return {
      success: false,
      message: 'Invalid barcode: Only Raw Material pallets (RM...) can be scanned into RM Stock.',
    };
  }

  // Fetch current collections (season-scoped automatically by firestore-override)
  const [palletsSnap, feedsSnap, stockSnap, rmSnap] = await Promise.all([
    getDocs(collection(db, 'palletizations')),
    getDocs(collection(db, 'production_feeds')),
    getDocs(collection(db, 'raw_materials_stocks')),
    getDocs(collection(db, 'raw_materials')),
  ]);

  const palletDoc = palletsSnap.docs.find((d) => {
    const data = d.data();
    const bc = String(data.barcode ?? data.barcodeNumber ?? '').trim().toUpperCase();
    return bc === normalizedBarcode;
  });

  // 2. Existence Guard
  if (!palletDoc) {
    return {
      success: false,
      message: `Pallet Not Existing (${normalizedBarcode}).`,
    };
  }

  const pData = palletDoc.data();
  const pid = palletDoc.id;

  // 3. Already-Consumed Guard
  const { consumedIds, consumedBarcodes } = buildConsumedRmSets(
    feedsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  );
  if (consumedIds.has(pid) || consumedBarcodes.has(normalizedBarcode)) {
    return {
      success: false,
      message: `Pallet Already Consumed in Production Feed (${normalizedBarcode}).`,
    };
  }

  // 4. Already-In-Stock Guard
  const { stockedIds, stockedBarcodes } = buildManualStockSets(
    stockSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  );
  if (stockedIds.has(pid) || stockedBarcodes.has(normalizedBarcode)) {
    return {
      success: false,
      message: `Pallet Already in RM Stock (${normalizedBarcode}).`,
    };
  }

  // 5. Auto-Populate & Persist
  const rmId = String(pData.rawMaterialId || pData.raw_material_id || '');
  const rmDoc = rmSnap.docs.find((d) => d.id === rmId)?.data() || null;

  const now = new Date();
  const dateTimeStr = format(now, "yyyy-MM-dd'T'HH:mm");
  const opShift = computeOperationalShift(dateTimeStr);

  const locationId = String(pData.locationId || rmDoc?.locationId || '');
  const matchedLoc = locations.find((l) => l.id === locationId);
  const locationName =
    String(pData.locationName || rmDoc?.locationName || '') ||
    matchedLoc?.title ||
    matchedLoc?.name ||
    '';

  const productType = normalizeRmGrade(pData.type ?? pData.productType);
  const netWeight = Number(Number(pData.netWeight ?? pData.net_weight ?? 0).toFixed(2));
  const boxes = Number(pData.boxes ?? 0) || 0;
  const productId = String(pData.productId || rmDoc?.baseProductId || rmDoc?.productId || '');
  const productName = String(
    pData.product || rmDoc?.baseProductName || rmDoc?.productName || rmDoc?.productFamily || ''
  );
  const lotNumber = String(pData.lotNumber || rmDoc?.lotNumber || '');
  const supplierName = String(rmDoc?.supplierName || '');

  const payload: Record<string, any> = {
    palletizationId: pid,
    rawMaterialId: rmId,
    barcode: normalizedBarcode,
    lotNumber,
    feedType: 'raw',
    productId,
    productName,
    productType,
    netWeight,
    boxes,
    locationId,
    locationName,
    supplierName,
    dateTime: dateTimeStr,
    shift: opShift.shiftNumber,
    shiftDate: opShift.shiftDate,
    ...(seasonId ? { season_id: seasonId, seasonId } : {}),
    createdBy: userEmail,
    createdByDisplayName: userDisplayName || userEmail.split('@')[0],
    updatedBy: userEmail,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const createdRef = await addDoc(collection(db, 'raw_materials_stocks'), payload);

  return {
    success: true,
    message: `Pallet ${normalizedBarcode} (${productType}, ${netWeight} KG) added to RM Stock.`,
    item: {
      id: createdRef.id,
      stockDocId: createdRef.id,
      stockSource: 'manual',
      palletizationId: pid,
      rawMaterialId: rmId,
      barcode: normalizedBarcode,
      lotNumber,
      feedType: 'raw',
      productId,
      productName,
      productType,
      netWeight,
      boxes,
      locationId,
      locationName,
      supplierName,
      dateTime: dateTimeStr,
      shift: opShift.shiftNumber,
      shiftDate: opShift.shiftDate,
      createdBy: userEmail,
      createdByDisplayName: userDisplayName || userEmail.split('@')[0],
      createdAt: now,
      seasonId: seasonId || '',
    },
  };
}

/**
 * Atomic batch-add of selected RM pallets into `raw_materials_stocks` with server-side
 * duplicate and already-consumed guards (fixes reference repo Bug #8).
 */
export async function batchAddPalletsToRmStock(params: {
  db: Firestore;
  pallets: RemainingPalletCandidate[];
  locationId: string;
  locationName: string;
  dateTime: string;
  shift: 1 | 2;
  shiftDate: string;
  userEmail: string;
  userDisplayName?: string;
  seasonId?: string | null;
}): Promise<{ addedCount: number; skippedBarcodes: string[] }> {
  const {
    db,
    pallets,
    locationId,
    locationName,
    dateTime,
    shift,
    shiftDate,
    userEmail,
    userDisplayName,
    seasonId,
  } = params;

  if (pallets.length === 0) {
    return { addedCount: 0, skippedBarcodes: [] };
  }

  // Fresh validation right before write to prevent race duplicates or consumed pallets
  const [feedsSnap, stockSnap] = await Promise.all([
    getDocs(collection(db, 'production_feeds')),
    getDocs(collection(db, 'raw_materials_stocks')),
  ]);

  const { consumedIds, consumedBarcodes } = buildConsumedRmSets(
    feedsSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  );
  const { stockedIds, stockedBarcodes } = buildManualStockSets(
    stockSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  );

  const batch = writeBatch(db);
  const skippedBarcodes: string[] = [];
  let addedCount = 0;

  for (const p of pallets) {
    const bc = p.barcode.trim().toUpperCase();
    if (
      consumedIds.has(p.palletizationId) ||
      consumedBarcodes.has(bc) ||
      stockedIds.has(p.palletizationId) ||
      stockedBarcodes.has(bc)
    ) {
      skippedBarcodes.push(bc);
      continue;
    }

    const newRef = doc(collection(db, 'raw_materials_stocks'));
    batch.set(newRef, {
      palletizationId: p.palletizationId,
      rawMaterialId: p.rawMaterialId,
      barcode: bc,
      lotNumber: p.lotNumber,
      feedType: 'raw',
      productId: p.productId,
      productName: p.productName,
      productType: p.productType,
      netWeight: p.netWeight,
      boxes: p.boxes,
      locationId: locationId || p.locationId,
      locationName: locationName || p.locationName,
      supplierName: p.supplierName,
      dateTime,
      shift,
      shiftDate,
      ...(seasonId ? { season_id: seasonId, seasonId } : {}),
      createdBy: userEmail,
      createdByDisplayName: userDisplayName || userEmail.split('@')[0],
      updatedBy: userEmail,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addedCount += 1;
  }

  if (addedCount > 0) {
    await batch.commit();
  }

  return { addedCount, skippedBarcodes };
}
