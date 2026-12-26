import {
  collection,
  doc,
  getDocs,
  runTransaction,
  type Firestore,
} from '@/firebase/firestore-override';
import ExcelJS from 'exceljs';
import { format } from 'date-fns';

export type OrderStatus = 'Confirmed' | 'In Process' | 'Finished' | 'Draft' | 'Cancelled';

export const ORDER_STATUS_LIST: OrderStatus[] = [
  'Confirmed',
  'In Process',
  'Finished',
  'Draft',
  'Cancelled',
];

export interface OrderCurrencyInfo {
  code: string;
  symbol: string;
}

export interface OrderLineItemInput {
  id?: string;
  productId?: string;
  productName?: string;
  calibre?: string;
  packagingTypeId?: string;
  packagingTypeName?: string;
  palletTypeId?: string;
  palletTypeName?: string;
  palletNumber?: number | string;
  pallets?: number | string;
  numberOfBoxes?: number | string;
  price?: number | string;
}

export interface OrderFinalPalletRow {
  productionOutputId: string;
  barcode: string;
  shiftDate: string;
  shift: string;
  locationName: string;
  productName: string;
  calibre: string;
  numberOfBoxes: number;
  grossWeight: number;
  netWeight: number;
  lotNumber: string;
}

export interface OrderProductionFulfillment {
  producedPallets: number;
  producedBoxes: number;
  producedNetWeight: number;
  orderedQuantity: number;
  remainingToProduce: number;
  fulfillmentPct: number;
  finalPallets: OrderFinalPalletRow[];
}

export interface OrderDownstreamReference {
  module: 'Production Output' | 'Packing Lists' | 'Loadings' | 'Invoices';
  count: number;
}

/**
 * Normalizes order status strings or legacy Laravel numeric IDs (1..5) to canonical OrderStatus.
 */
export function normalizeOrderStatus(raw: unknown): OrderStatus {
  if (raw === 1 || raw === '1') return 'Confirmed';
  if (raw === 2 || raw === '2') return 'Finished';
  if (raw === 3 || raw === '3') return 'In Process';
  if (raw === 4 || raw === '4') return 'Draft';
  if (raw === 5 || raw === '5') return 'Cancelled';
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'confirmed') return 'Confirmed';
  if (s === 'finished') return 'Finished';
  if (s === 'in process' || s === 'in-process' || s === 'in production') return 'In Process';
  if (s === 'cancelled' || s === 'canceled') return 'Cancelled';
  return 'Draft';
}

/**
 * Open orders are active commercial orders eligible for production/shipping (`Confirmed` or `In Process`).
 */
export function isOpenOrderStatus(status: unknown): boolean {
  const s = normalizeOrderStatus(status);
  return s === 'Confirmed' || s === 'In Process';
}

export function filterOpenOrders<T extends { status?: unknown }>(orders: T[]): T[] {
  return orders.filter((o) => isOpenOrderStatus(o.status));
}

/**
 * Resolves customer primary currency safely with `'EUR'` (`€`) fallback (fixes reference null crash).
 */
export function resolveCustomerCurrency(customer?: Record<string, any> | null): OrderCurrencyInfo {
  const raw = String(
    customer?.companyPrimaryCurrency ??
      customer?.company_primary_currency ??
      customer?.currency ??
      customer?.currencyCode ??
      'EUR'
  )
    .trim()
    .toUpperCase();

  if (raw === 'USD' || raw === '$') return { code: 'USD', symbol: '$' };
  if (raw === 'MAD' || raw === 'DH' || raw === 'DHS') return { code: 'MAD', symbol: 'MAD' };
  if (raw === 'GBP' || raw === '£') return { code: 'GBP', symbol: '£' };
  return { code: 'EUR', symbol: '€' };
}

/**
 * Canonical order line item total formula:
 * `item_total = pallet_number * price * number_of_boxes` (or `pallet_number * price` when boxes=0/omitted).
 */
export function computeOrderItemTotal(
  palletNumber: number | string,
  price: number | string,
  numberOfBoxes?: number | string
): number {
  const pallets = Number(palletNumber) || 0;
  const unitPrice = Number(price) || 0;
  const boxes = numberOfBoxes === undefined || numberOfBoxes === '' ? 1 : Number(numberOfBoxes) || 0;
  if (pallets <= 0 || unitPrice <= 0 || boxes <= 0) return 0;
  return Number((pallets * unitPrice * boxes).toFixed(2));
}

/**
 * Computes order-level total amount & pallet count across line items or single-product contract fields.
 */
export function computeOrderTotals(
  items?: OrderLineItemInput[] | null,
  fallbackQuantity?: number | string,
  fallbackPrice?: number | string
): { totalAmount: number; totalPallets: number } {
  if (Array.isArray(items) && items.length > 0) {
    let totalAmount = 0;
    let totalPallets = 0;
    for (const it of items) {
      const pallets = Number(it.palletNumber ?? it.pallets ?? 0) || 0;
      totalPallets += pallets;
      totalAmount += computeOrderItemTotal(pallets, it.price ?? 0, it.numberOfBoxes);
    }
    return {
      totalAmount: Number(totalAmount.toFixed(2)),
      totalPallets,
    };
  }

  const qty = Number(fallbackQuantity) || 0;
  const prc = Number(fallbackPrice) || 0;
  return {
    totalAmount: Number((qty * prc).toFixed(2)),
    totalPallets: qty,
  };
}

/**
 * Builds the status update payload, enforcing the Supply Chain Reset Guard:
 * reverting an order back to `Confirmed` automatically clears stale
 * `loadingDate`, `containerNumber`, and `etaDate`.
 */
export function buildOrderStatusUpdatePayload(nextStatus: OrderStatus): Record<string, any> {
  const canonical = normalizeOrderStatus(nextStatus);
  if (canonical === 'Confirmed') {
    return {
      status: canonical,
      loadingDate: null,
      containerNumber: '',
      etaDate: null,
    };
  }
  return {
    status: canonical,
  };
}

/**
 * Extracts numeric sequence from a PO number matching `PO{YY}{NNNNN}` (e.g. `PO2600012` -> `12`).
 */
export function parsePoSequence(poNumber: string, yearPrefix2: string): number {
  const m = String(poNumber || '')
    .trim()
    .toUpperCase()
    .match(new RegExp(`^PO${yearPrefix2}(\\d+)$`));
  return m ? Number(m[1]) || 0 : 0;
}

/**
 * Atomically allocates the next sequential PO Number (`PO{YY}00001`) using a Firestore transaction
 * on `metadata/order_po_counter` (fixes reference non-atomic PO collision bug).
 */
export async function allocateNextOrderPoNumber(
  db: Firestore,
  nowDate: Date = new Date()
): Promise<string> {
  const yy = String(nowDate.getFullYear()).slice(-2);
  const counterRef = doc(db, 'metadata', `order_po_counter_${yy}`);

  // Seed hint from existing orders in active season if counter doesn't exist yet
  let existingMax = 0;
  try {
    const snap = await getDocs(collection(db, 'orders'));
    snap.docs.forEach((d) => {
      const data = d.data();
      const seq1 = parsePoSequence(data.poNumber || '', yy);
      const seq2 = parsePoSequence(data.contractNumber || '', yy);
      existingMax = Math.max(existingMax, seq1, seq2);
    });
  } catch {
    // Non-fatal; transaction will still increment safely
  }

  const nextSeq = await runTransaction(db as any, async (tx: any) => {
    const counterSnap = await tx.get(counterRef);
    const current = counterSnap.exists() ? Number(counterSnap.data()?.lastSeq || 0) : 0;
    const next = Math.max(current, existingMax) + 1;
    tx.set(counterRef, { lastSeq: next, year: yy, updatedAt: new Date().toISOString() }, { merge: true });
    return next;
  });

  return `PO${yy}${String(nextSeq).padStart(5, '0')}`;
}

/**
 * Pre-delete integrity guard: checks whether an order is referenced by
 * `production_output`, `packing_lists`, `loadings`, or `invoices`.
 */
export async function checkOrderLinkedDownstream(
  db: Firestore,
  orderId: string,
  poNumber?: string
): Promise<OrderDownstreamReference[]> {
  const normalizedPo = String(poNumber || '').trim().toUpperCase();

  const [poSnap, plSnap, loadSnap, invSnap] = await Promise.all([
    getDocs(collection(db, 'production_output')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'packing_lists')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'loadings')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'invoices')).catch(() => ({ docs: [] as any[] })),
  ]);

  const matchesOrder = (d: Record<string, any>): boolean => {
    if (!d) return false;
    const idCandidates = [d.orderPoId, d.orderId, d.contractId];
    if (idCandidates.some((v) => String(v || '') === orderId)) return true;
    if (Array.isArray(d.orderIds) && d.orderIds.includes(orderId)) return true;
    if (normalizedPo) {
      const poCandidates = [d.orderPoNumber, d.poNumber, d.contractNumber];
      if (poCandidates.some((v) => String(v || '').trim().toUpperCase() === normalizedPo)) {
        return true;
      }
    }
    return false;
  };

  const refs: OrderDownstreamReference[] = [];
  const poCount = poSnap.docs.filter((docSnap) => matchesOrder(docSnap.data())).length;
  if (poCount > 0) refs.push({ module: 'Production Output', count: poCount });

  const plCount = plSnap.docs.filter((docSnap) => matchesOrder(docSnap.data())).length;
  if (plCount > 0) refs.push({ module: 'Packing Lists', count: plCount });

  const loadCount = loadSnap.docs.filter((docSnap) => matchesOrder(docSnap.data())).length;
  if (loadCount > 0) refs.push({ module: 'Loadings', count: loadCount });

  const invCount = invSnap.docs.filter((docSnap) => matchesOrder(docSnap.data())).length;
  if (invCount > 0) refs.push({ module: 'Invoices', count: invCount });

  return refs;
}

/**
 * Aggregates live Finished `production_output` pallets linked to a given order
 * (`orderPoId === order.id` or matching `orderPoNumber`), sorted ascending by `calibre`.
 */
export function computeOrderProductionFulfillment(
  order: { id: string; poNumber?: string; contractNumber?: string; quantity?: number | string },
  productionOutputDocs: Array<{ id: string; [k: string]: any }>
): OrderProductionFulfillment {
  const normalizedPo = String(order.poNumber || order.contractNumber || '')
    .trim()
    .toUpperCase();

  const finalPallets: OrderFinalPalletRow[] = [];
  let producedPallets = 0;
  let producedBoxes = 0;
  let producedNetWeight = 0;

  for (const po of productionOutputDocs) {
    const matchesId = String(po.orderPoId || po.orderId || '') === order.id;
    const matchesPo =
      normalizedPo &&
      String(po.orderPoNumber || po.poNumber || '').trim().toUpperCase() === normalizedPo;

    if (!matchesId && !matchesPo) continue;

    // Only count Finished pallets (exclude Semi Finished)
    const stageStr = String(po.totalOutputType || po.outputType || po.palletisationType || '')
      .trim()
      .toLowerCase();
    if (stageStr.includes('semi') || stageStr === 'return') continue;

    producedPallets += 1;

    if (Array.isArray(po.items) && po.items.length > 0) {
      for (const it of po.items) {
        const itemStage = String(it.outputType || stageStr).trim().toLowerCase();
        if (itemStage.includes('semi') || itemStage === 'return') continue;

        const boxes = Number(it.numberOfBoxes ?? it.boxes ?? 0) || 0;
        const gross = Number(it.grossWeight ?? 0) || 0;
        const net = Number(it.netWeight ?? 0) || 0;

        producedBoxes += boxes;
        producedNetWeight += net;

        finalPallets.push({
          productionOutputId: po.id,
          barcode: String(po.barcode || po.barcodeNumber || po.id),
          shiftDate: String(po.shiftDate || ''),
          shift: String(po.shift || '1'),
          locationName: String(po.locationName || '—'),
          productName: String(it.productName || po.productNameSummary || '—'),
          calibre: String(it.calibre || it.caliber || po.grade || '—'),
          numberOfBoxes: boxes,
          grossWeight: Number(gross.toFixed(2)),
          netWeight: Number(net.toFixed(2)),
          lotNumber: String(it.lotNumber || po.lotNumber || '—'),
        });
      }
    } else {
      const boxes = Number(po.totalNumberOfBoxes ?? po.numberOfBoxes ?? 0) || 0;
      const gross = Number(po.totalGrossWeight ?? po.grossWeight ?? 0) || 0;
      const net = Number(po.totalNetWeight ?? po.netWeight ?? 0) || 0;
      producedBoxes += boxes;
      producedNetWeight += net;
      finalPallets.push({
        productionOutputId: po.id,
        barcode: String(po.barcode || po.barcodeNumber || po.id),
        shiftDate: String(po.shiftDate || ''),
        shift: String(po.shift || '1'),
        locationName: String(po.locationName || '—'),
        productName: String(po.productNameSummary || po.productName || '—'),
        calibre: String(po.grade || '—'),
        numberOfBoxes: boxes,
        grossWeight: Number(gross.toFixed(2)),
        netWeight: Number(net.toFixed(2)),
        lotNumber: String(po.lotNumber || '—'),
      });
    }
  }

  // Sort ascending by calibre (matching reference OrdersController::view)
  finalPallets.sort((a, b) => a.calibre.localeCompare(b.calibre) || a.barcode.localeCompare(b.barcode));

  const orderedQuantity = Number(order.quantity) || 0;
  const roundedNet = Number(producedNetWeight.toFixed(2));
  const remainingToProduce = Math.max(0, Number((orderedQuantity - roundedNet).toFixed(2)));
  const fulfillmentPct =
    orderedQuantity > 0 ? Math.min(100, Number(((roundedNet / orderedQuantity) * 100).toFixed(1))) : 0;

  return {
    producedPallets,
    producedBoxes,
    producedNetWeight: roundedNet,
    orderedQuantity,
    remainingToProduce,
    fulfillmentPct,
    finalPallets,
  };
}

/**
 * Exports Finished Production Output pallets linked to an order to Landscape A4 Excel
 * (`FINAL_PALLETS_{poNumber}_{YYYYMMDD}.xlsx`).
 */
export async function exportOrderFinalPalletsExcel(
  orderLabel: string,
  customerName: string,
  pallets: OrderFinalPalletRow[]
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Final Pallets', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  ws.mergeCells('A1:I1');
  const titleCell = ws.getCell('A1');
  titleCell.value = `FINAL PALLETS — ${orderLabel} (${customerName})`;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF193A7B' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  const headers = [
    'Barcode',
    'Shift Date',
    'Shift',
    'Station',
    'Product',
    'Calibre / Grade',
    'RM Lot Number',
    'Boxes',
    'Net Weight (KG)',
  ];
  const headerRow = ws.getRow(2);
  headerRow.height = 24;
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF193A7B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  let totalBoxes = 0;
  let totalNet = 0;
  pallets.forEach((p, idx) => {
    totalBoxes += p.numberOfBoxes;
    totalNet += p.netWeight;
    const row = ws.getRow(3 + idx);
    row.height = 20;
    const vals = [
      p.barcode,
      p.shiftDate || '—',
      `Shift ${p.shift}`,
      p.locationName,
      p.productName,
      p.calibre,
      p.lotNumber,
      p.numberOfBoxes,
      p.netWeight,
    ];
    vals.forEach((v, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      cell.value = v;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        horizontal: cIdx >= 7 ? 'right' : cIdx <= 2 ? 'center' : 'left',
        vertical: 'middle',
      };
      if (cIdx === 8) cell.numFmt = '#,##0.00';
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
  });

  const totalRow = ws.getRow(3 + pallets.length);
  totalRow.height = 24;
  totalRow.getCell(1).value = `TOTAL (${pallets.length} Pallets)`;
  totalRow.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF193A7B' } };
  totalRow.getCell(8).value = totalBoxes;
  totalRow.getCell(8).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF193A7B' } };
  totalRow.getCell(8).alignment = { horizontal: 'right', vertical: 'middle' };
  totalRow.getCell(9).value = Number(totalNet.toFixed(2));
  totalRow.getCell(9).numFmt = '#,##0.00';
  totalRow.getCell(9).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF193A7B' } };
  totalRow.getCell(9).alignment = { horizontal: 'right', vertical: 'middle' };

  [18, 13, 10, 20, 26, 16, 22, 10, 16].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `FINAL_PALLETS_${orderLabel.replace(/[^A-Za-z0-9_-]/g, '_')}_${format(new Date(), 'yyyyMMdd')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
