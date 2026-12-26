import { format } from 'date-fns';
import {
  collection,
  doc,
  getDocs,
  runTransaction,
  type Firestore,
} from '@/firebase/firestore-override';
import {
  computeOperationalShift,
  computePalletNetWeight,
  getBaseProductName,
  getProductDisplayName,
} from '@/lib/raw-material-logic';

export {
  computeOperationalShift,
  computePalletNetWeight,
  getBaseProductName,
  getProductDisplayName,
};

export type OutputStageType = 'Finished' | 'Semi Finished';

export interface ProductionOutputItemInput {
  id?: string;
  productId: string;
  productName?: string;
  baseProductName?: string;
  grade?: string;
  variety?: string;
  category?: string;
  type?: string;
  lotNumber?: string;
  rawMaterialLotNumber?: string;
  caliber?: string;
  numberOfBoxes: number | string;
  grossWeight: number | string;
  boxWeight?: number | string;
  palletWeight?: number | string;
  netWeight: number | string;
  outputType: OutputStageType;
}

/**
 * Resolves the canonical output stage ('Finished' | 'Semi Finished') for either
 * modern Frozen Fruits records (outputType / totalOutputType) or legacy records (palletisationType).
 */
export function resolveOutputStage(record: any): string {
  if (!record) return 'Finished';
  if (record.totalOutputType && String(record.totalOutputType).trim()) {
    return String(record.totalOutputType).trim();
  }
  if (record.outputType && String(record.outputType).trim()) {
    const raw = String(record.outputType).trim().toLowerCase();
    if (raw === '2' || raw.includes('semi')) return 'Semi Finished';
    return 'Finished';
  }
  if (Array.isArray(record.items) && record.items.length > 0) {
    const unique = Array.from(
      new Set(
        record.items
          .map((it: any) => {
            if (!it?.outputType) return null;
            const v = String(it.outputType).toLowerCase();
            return v === '2' || v.includes('semi') ? 'Semi Finished' : 'Finished';
          })
          .filter(Boolean)
      )
    );
    if (unique.length > 0) return unique.join(' | ');
  }
  const legacy = String(record.palletisationType || record.palletType || '').toLowerCase();
  if (legacy.includes('semi') || legacy.includes('return') || legacy.includes('reste')) {
    return 'Semi Finished';
  }
  return 'Finished';
}

export function isSemiFinishedOutput(record: any): boolean {
  return resolveOutputStage(record).toLowerCase().includes('semi');
}

export function isFinishedOutput(record: any): boolean {
  const stage = resolveOutputStage(record).toLowerCase();
  return stage === 'finished' || stage.split('|').some((s) => s.trim() === 'finished');
}

/**
 * Extracts standard carton weight (KG) from a packaging consumable doc.
 * Used by Daily Report Section 3 (SUM(boxes) * packagingWeightKg).
 */
export function extractPackagingWeightKg(consumable: any): number {
  if (!consumable) return 0;
  const numericFields = [
    consumable.kg,
    consumable.weight_per_unit,
    consumable.weightPerUnit,
    consumable.standardWeightPerUnitKg,
    consumable.weight,
  ];
  for (const val of numericFields) {
    const n = Number(val);
    if (!isNaN(n) && n > 0) return n;
  }

  const name = String(consumable.name || consumable.consumableName || consumable.displayName || '');
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*kg/i);
  if (match) {
    const parsed = parseFloat(match[1].replace(',', '.'));
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

/**
 * Extracts grade suffix ('Grade A', 'Grade B', 'Crumble', 'Puree', etc.) from product object or label.
 */
export function extractProductGrade(productObj: any, fallbackLabel = ''): string {
  const explicit = String(
    productObj?.productType || productObj?.type || productObj?.grade || ''
  ).trim();
  if (explicit) return explicit;

  const label = String(fallbackLabel || productObj?.name || productObj?.productName || '');
  const parts = label.split(' - ');
  if (parts.length >= 2) return parts[parts.length - 1].trim();
  return '';
}

/**
 * Computes header rollups for a Production Output pallet document.
 */
export function computeOutputHeaderRollup(
  items: ProductionOutputItemInput[],
  productsList: any[] = []
) {
  let totalNumberOfBoxes = 0;
  let totalGrossWeight = 0;
  let totalNetWeight = 0;

  const outputTypesSet = new Set<string>();
  const productLabelsSet = new Set<string>();
  const baseProductsSet = new Set<string>();
  const gradesSet = new Set<string>();

  const normalizedItems = (items || []).map((item) => {
    const prod = productsList.find((p) => p.id === item.productId);
    const displayLabel = getProductDisplayName(prod) || item.productName || 'Unknown';
    const baseName = getBaseProductName(prod) || item.baseProductName || displayLabel.split(' - ')[0].trim();
    const grade = extractProductGrade(prod, displayLabel) || item.grade || '';
    const stage: OutputStageType =
      String(item.outputType || '').toLowerCase().includes('semi') ||
      String(item.outputType) === '2'
        ? 'Semi Finished'
        : 'Finished';

    const boxes = Number(item.numberOfBoxes) || 0;
    const gross = Number(item.grossWeight) || 0;
    const boxWt = Number(item.boxWeight) || 0;
    const palletWt = Number(item.palletWeight) || 0;
    const net = Number(item.netWeight) || 0;

    totalNumberOfBoxes += boxes;
    totalGrossWeight += gross;
    totalNetWeight += net;

    outputTypesSet.add(stage);
    if (displayLabel) productLabelsSet.add(displayLabel);
    if (baseName) baseProductsSet.add(baseName);
    if (grade) gradesSet.add(grade);

    return {
      ...item,
      productName: displayLabel,
      baseProductName: baseName,
      grade,
      variety: prod?.variety || prod?.category || item.variety || '',
      category: prod?.category || item.category || '',
      type: prod?.type || prod?.productType || grade || item.type || '',
      numberOfBoxes: boxes,
      grossWeight: Math.round(gross * 100) / 100,
      boxWeight: Math.round(boxWt * 100) / 100,
      palletWeight: Math.round(palletWt * 100) / 100,
      netWeight: Math.round(net * 100) / 100,
      outputType: stage,
    };
  });

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const totalOutputType = Array.from(outputTypesSet).join(' | ') || 'Finished';
  const productNameSummary = Array.from(productLabelsSet).join(' | ');
  const baseProductNames = Array.from(baseProductsSet);
  const grades = Array.from(gradesSet);

  // Legacy compatibility mapping so older screens still categorize cleanly
  const legacyPalletisationType =
    totalOutputType === 'Semi Finished' ? 'Return' : 'Final product';

  return {
    normalizedItems,
    totalNumberOfBoxes,
    totalGrossWeight: round2(totalGrossWeight),
    totalNetWeight: round2(totalNetWeight),
    totalOutputType,
    productNameSummary,
    baseProductName: baseProductNames[0] || '',
    baseProductNames,
    grade: grades[0] || '',
    legacyPalletisationType,
  };
}

/**
 * Atomically allocates the next sequential Production Output barcode:
 * Format: PP{DDMMYYYY}-{NNNNN} (e.g., PP21122026-00001)
 * Date refreshes daily; numeric counter is globally continuous via transaction.
 */
export async function allocateNextOutputBarcode(
  db: Firestore,
  referenceDate: Date = new Date()
): Promise<string> {
  const validDate = isNaN(referenceDate.getTime()) ? new Date() : referenceDate;
  const dateStr = format(validDate, 'ddMMyyyy');
  const counterRef = doc(db, 'metadata', 'production_output_counter');

  const nextNum = await runTransaction(db, async (transaction) => {
    const counterSnap = await transaction.get(counterRef);
    const current = counterSnap.exists() ? Number(counterSnap.data()?.lastValue || 0) : 0;
    const next = current + 1;
    transaction.set(counterRef, { lastValue: next }, { merge: true });
    return next;
  });

  return `PP${dateStr}-${String(nextNum).padStart(5, '0')}`;
}

export interface DownstreamOutputBlock {
  usedIn: 'Production Feed' | 'Packing List';
  reference: string;
}

/**
 * Integrity guard before deleting a Production Output pallet:
 * - Blocks deleting a Semi-Finished pallet already consumed in `production_feeds`
 * - Blocks deleting a Finished pallet already loaded onto a Supply Chain `packingLists` document
 */
export async function checkOutputPalletUsedDownstream(
  db: Firestore,
  outputId: string,
  barcode?: string
): Promise<DownstreamOutputBlock | null> {
  const normBarcode = String(barcode || '').trim().toUpperCase();

  const [feedsSnap, packingSnap] = await Promise.all([
    getDocs(collection(db, 'production_feeds')).catch(() => ({ docs: [] as any[] })),
    getDocs(collection(db, 'packingLists')).catch(() => ({ docs: [] as any[] })),
  ]);

  for (const d of (feedsSnap as any).docs) {
    const data = d.data();
    const matchesId =
      data.sourceProductionOutputId === outputId ||
      data.palletizationId === outputId ||
      data.palletesation_id === outputId;
    const matchesBarcode =
      Boolean(normBarcode) &&
      String(data.barcode || '').trim().toUpperCase() === normBarcode;
    if (matchesId || matchesBarcode) {
      return {
        usedIn: 'Production Feed',
        reference: data.barcode || d.id,
      };
    }
  }

  for (const d of (packingSnap as any).docs) {
    const data = d.data();
    const items = Array.isArray(data.items) ? data.items : [];
    const hit = items.some((it: any) => {
      if (it.productionOutputPalletId === outputId || it.palletId === outputId) return true;
      if (
        normBarcode &&
        (String(it.pallet || '').trim().toUpperCase() === normBarcode ||
          String(it.barcode || '').trim().toUpperCase() === normBarcode)
      ) {
        return true;
      }
      return false;
    });
    if (hit) {
      return {
        usedIn: 'Packing List',
        reference: data.packingListNumber || data.reference || d.id,
      };
    }
  }

  return null;
}

/**
 * Generates a synchronous PNG Data URL for a CODE128 barcode using `jsbarcode` on an HTML canvas.
 * Eliminates async print race conditions and works offline in both thermal popups & jsPDF.
 */
export async function renderCode128DataUrl(
  barcodeText: string,
  options?: { width?: number; height?: number; fontSize?: number }
): Promise<string | null> {
  if (typeof window === 'undefined' || !barcodeText) return null;
  try {
    const JsBarcode = (await import('jsbarcode')).default;
    const canvas = document.createElement('canvas');
    JsBarcode(canvas, barcodeText, {
      format: 'CODE128',
      width: options?.width ?? 3,
      height: options?.height ?? 72,
      displayValue: true,
      fontSize: options?.fontSize ?? 16,
      margin: 8,
      background: '#ffffff',
      lineColor: '#000000',
    });
    return canvas.toDataURL('image/png');
  } catch (err) {
    console.error('Failed to render CODE128 barcode:', err);
    return null;
  }
}

/**
 * Opens a clean thermal barcode label popup for Semi-Finished (or any) Production Output pallets.
 * Uses synchronous canvas PNG barcode rendering so the barcode is guaranteed visible before window.print().
 */
export async function printProductionOutputThermalLabel(output: {
  barcode: string;
  dateTime?: string;
  shift?: string | number;
  shiftDate?: string;
  locationName?: string;
  lotNumber?: string;
  supplierName?: string;
  packagingTypeName?: string;
  totalOutputType?: string;
  items?: any[];
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const barcodeDataUrl = await renderCode128DataUrl(output.barcode, {
    width: 3,
    height: 75,
    fontSize: 16,
  });

  const printWindow = window.open('', '_blank', 'width=520,height=640');
  if (!printWindow) return false;

  const itemRowsHtml = (output.items || [])
    .map(
      (it) => `
      <tr>
        <td>${it.productName || '—'}</td>
        <td class="num">${it.numberOfBoxes ?? 0}</td>
        <td class="num">${Number(it.grossWeight || 0).toFixed(1)} KG</td>
        <td class="num"><strong>${Number(it.netWeight || 0).toFixed(1)} KG</strong></td>
      </tr>`
    )
    .join('');

  const heading = isSemiFinishedOutput(output)
    ? 'Semi Finished Output Label'
    : 'Production Output Label';

  printWindow.document.write(`<!DOCTYPE html>
<html>
  <head>
    <meta charset="UTF-8" />
    <title>${output.barcode}</title>
    <style>
      @page { size: 100mm auto; margin: 4mm; }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      body {
        font-family: Arial, Helvetica, sans-serif;
        color: #000;
        padding: 8px;
        font-size: 12px;
        line-height: 1.4;
      }
      .header {
        text-align: center;
        border-bottom: 2px solid #000;
        padding-bottom: 6px;
        margin-bottom: 8px;
      }
      .header h1 {
        font-size: 15px;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .meta {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 8px;
      }
      .meta td {
        padding: 3px 4px;
        border-bottom: 1px dashed #ccc;
        font-size: 11px;
      }
      .meta td.lbl { font-weight: bold; width: 38%; }
      .items {
        width: 100%;
        border-collapse: collapse;
        margin-bottom: 10px;
      }
      .items th, .items td {
        border: 1px solid #000;
        padding: 4px 5px;
        font-size: 11px;
      }
      .items th { background: #eee; text-align: left; }
      .items td.num, .items th.num { text-align: right; }
      .barcode-wrap {
        text-align: center;
        margin-top: 8px;
        padding-top: 8px;
        border-top: 2px solid #000;
      }
      .barcode-wrap img {
        max-width: 100%;
        height: auto;
      }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>${heading}</h1>
    </div>
    <table class="meta">
      <tr><td class="lbl">Barcode:</td><td><strong>${output.barcode}</strong></td></tr>
      <tr><td class="lbl">Date Time:</td><td>${(output.dateTime || '—').replace('T', ' ')}</td></tr>
      <tr><td class="lbl">Shift / Date:</td><td>Shift ${output.shift || '—'} • ${output.shiftDate || '—'}</td></tr>
      <tr><td class="lbl">Location:</td><td>${output.locationName || '—'}</td></tr>
      <tr><td class="lbl">RM Lot Number:</td><td>${output.lotNumber || '—'}</td></tr>
      <tr><td class="lbl">Supplier:</td><td>${output.supplierName || '—'}</td></tr>
      <tr><td class="lbl">Packaging:</td><td>${output.packagingTypeName || '—'}</td></tr>
    </table>
    <table class="items">
      <thead>
        <tr>
          <th>Product</th>
          <th class="num">Boxes</th>
          <th class="num">Gross</th>
          <th class="num">Net</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml || '<tr><td colspan="4" style="text-align:center">No items</td></tr>'}
      </tbody>
    </table>
    <div class="barcode-wrap">
      ${
        barcodeDataUrl
          ? `<img src="${barcodeDataUrl}" alt="${output.barcode}" />`
          : `<strong>${output.barcode}</strong>`
      }
    </div>
    <script>
      window.onload = function() {
        window.focus();
        setTimeout(function() {
          window.print();
          window.close();
        }, 200);
      };
    </script>
  </body>
</html>`);
  printWindow.document.close();
  return true;
}
