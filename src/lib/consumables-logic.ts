import ExcelJS from 'exceljs';
import { format } from 'date-fns';
import {
  collection,
  getDocs,
  type Firestore,
} from '@/firebase/firestore-override';

export const CONSUMABLE_UNITS = ['PCS', 'Carton', 'Box', 'Roll', 'KG', 'Pallet'] as const;
export type ConsumableUnit = (typeof CONSUMABLE_UNITS)[number];

export const DAILY_REPORT_SLOTS = [
  { value: 'cellophane', label: 'Film Alimentaire / Cellophane' },
  { value: 'scotch', label: 'Scotch' },
  { value: 'pl_10_kg', label: 'PL 10 KG' },
  { value: 'pl_20_kg', label: 'PL 20 KG' },
  { value: 'carton_10_kg', label: 'Carton 10 KG' },
  { value: 'carton_20_kg', label: 'Carton 20 KG' },
] as const;

export type DailyReportSlot = (typeof DAILY_REPORT_SLOTS)[number]['value'];

export function getDailyReportSlotLabel(slot?: string | null): string {
  if (!slot) return '';
  return DAILY_REPORT_SLOTS.find((s) => s.value === slot)?.label || slot;
}

export function normalizeConsumableName(name?: string | null): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function validateThresholdLevels(
  criticalLevel: number,
  averageLevel: number
): { valid: boolean; message?: string } {
  const crit = Number(criticalLevel) || 0;
  const avg = Number(averageLevel) || 0;
  if (crit < 0 || avg < 0) {
    return { valid: false, message: 'Levels must be 0 or greater.' };
  }
  if (avg > 0 && avg < crit) {
    return {
      valid: false,
      message: 'Average Level must be greater than or equal to Critical Level.',
    };
  }
  return { valid: true };
}

/**
 * Checks case-insensitive uniqueness against ALL documents in `consumables`
 * (including legacy records that were created without `normalizedName`).
 */
export async function checkConsumableDuplicate(
  db: Firestore,
  name: string,
  excludeId?: string
): Promise<boolean> {
  const target = normalizeConsumableName(name);
  if (!target) return false;

  const snap = await getDocs(collection(db, 'consumables'));
  return snap.docs.some((d) => {
    if (excludeId && d.id === excludeId) return false;
    const data = d.data();
    const existingNorm =
      data.normalizedName || normalizeConsumableName(data.name || data.consumableName);
    return existingNorm === target;
  });
}

export interface ConsumableUsageBlock {
  module: 'Production Output' | 'Stock Situation' | 'Stock Inventories';
  count: number;
}

/**
 * Referential integrity guard before hard-deleting a consumable.
 * Checks `production_output`, `stock_situations`, and `stock_inventories`.
 */
export async function checkConsumableUsedDownstream(
  db: Firestore,
  consumableId: string
): Promise<ConsumableUsageBlock[]> {
  if (!consumableId) return [];

  const [outSnap, sitSnap, invSnap] = await Promise.all([
    getDocs(collection(db, 'production_output')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'stock_situations')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'stock_inventories')).catch(() => ({ docs: [] as any[] })),
  ]);

  let outputCount = 0;
  (outSnap as any).docs.forEach((d: any) => {
    const data = d.data();
    if (data.packagingTypeId === consumableId || data.packaging_type === consumableId) {
      outputCount += 1;
    }
  });

  let sitCount = 0;
  (sitSnap as any).docs.forEach((d: any) => {
    const items = Array.isArray(d.data()?.items) ? d.data().items : [];
    if (
      items.some(
        (it: any) => it.consumableId === consumableId || it.consomableId === consumableId
      )
    ) {
      sitCount += 1;
    }
  });

  let invCount = 0;
  (invSnap as any).docs.forEach((d: any) => {
    const data = d.data();
    if (data.consumableId === consumableId) {
      invCount += 1;
      return;
    }
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.some((it: any) => it.consumableId === consumableId)) {
      invCount += 1;
    }
  });

  const blocks: ConsumableUsageBlock[] = [];
  if (outputCount > 0) blocks.push({ module: 'Production Output', count: outputCount });
  if (sitCount > 0) blocks.push({ module: 'Stock Situation', count: sitCount });
  if (invCount > 0) blocks.push({ module: 'Stock Inventories', count: invCount });
  return blocks;
}

export interface ConsumableExportRow {
  name: string;
  isPackaging: boolean;
  weightPerUnit: number;
  emptyTareKg: number;
  unit: string;
  criticalLevel: number;
  averageLevel: number;
  feuillardPerPallet: number;
  dailyReportSlot: string;
  suppliers: string;
  description: string;
  status: string;
}

/**
 * Branded A4 Landscape Excel export for Supply Chain Consumables.
 */
export async function exportConsumablesExcel(rows: ConsumableExportRow[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Consumables', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  try {
    const response = await fetch('/FFI_main.png');
    if (response.ok) {
      const blob = await response.blob();
      const buffer = await blob.arrayBuffer();
      const imageId = wb.addImage({ buffer, extension: 'png' });
      ws.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 130, height: 58 } });
    }
  } catch (err) {
    console.warn('Logo failed in Consumables Excel export', err);
  }

  const titleRow = ws.getRow(1);
  titleRow.height = 46;
  ws.mergeCells('A1:L1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'SUPPLY CHAIN — CONSUMABLES';
  titleCell.font = { bold: true, size: 18, color: { argb: 'FF193A7B' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getRow(2).height = 8;

  ws.columns = [
    { key: 'name', width: 26 },
    { key: 'isPackaging', width: 13 },
    { key: 'weightPerUnit', width: 16 },
    { key: 'emptyTareKg', width: 15 },
    { key: 'unit', width: 10 },
    { key: 'criticalLevel', width: 14 },
    { key: 'averageLevel', width: 14 },
    { key: 'feuillardPerPallet', width: 16 },
    { key: 'dailyReportSlot', width: 22 },
    { key: 'suppliers', width: 26 },
    { key: 'description', width: 28 },
    { key: 'status', width: 12 },
  ];

  const headerRow = ws.getRow(3);
  headerRow.height = 32;
  headerRow.values = [
    'Consumable Name',
    'Packaging',
    'Net Capacity (KG)',
    'Empty Tare (KG)',
    'Unit',
    'Critical Level',
    'Average Level',
    'Feuillard / Pallet',
    'Daily Report Slot',
    'Associated Suppliers',
    'Description',
    'Status',
  ];

  for (let i = 1; i <= 12; i++) {
    const cell = headerRow.getCell(i);
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF193A7B' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF0F2552' } },
      left: { style: 'thin', color: { argb: 'FF0F2552' } },
      bottom: { style: 'thin', color: { argb: 'FF0F2552' } },
      right: { style: 'thin', color: { argb: 'FF0F2552' } },
    };
  }

  ws.views = [{ state: 'frozen', ySplit: 3 }];
  ws.autoFilter = { from: 'A3', to: 'L3' };

  rows.forEach((r, idx) => {
    const isAlt = idx % 2 === 1;
    const row = ws.addRow({
      name: r.name,
      isPackaging: r.isPackaging ? 'YES' : 'NO',
      weightPerUnit: r.weightPerUnit || 0,
      emptyTareKg: r.emptyTareKg || 0,
      unit: r.unit || 'PCS',
      criticalLevel: r.criticalLevel || 0,
      averageLevel: r.averageLevel || 0,
      feuillardPerPallet: r.feuillardPerPallet || 0,
      dailyReportSlot: r.dailyReportSlot || '—',
      suppliers: r.suppliers || '—',
      description: r.description || '',
      status: r.status || 'Active',
    });
    row.height = 22;

    for (let i = 1; i <= 12; i++) {
      const cell = row.getCell(i);
      cell.font = { size: 9 };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: isAlt ? 'FFEFF6FF' : 'FFFFFFFF' },
      };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };

      if ([3, 4, 8].includes(i)) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0.000';
      } else if ([6, 7].includes(i)) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0';
      } else if ([2, 5, 12].includes(i)) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CONSUMABLES_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
