/**
 * Raw Materials Export Utility (Frozen Fruits 16-Column Spec)
 * Supports: Branded Excel (.xlsx via ExcelJS) and A4 Landscape Print/PDF
 */

import ExcelJS from 'exceljs';
import { format } from 'date-fns';

export interface RawMaterialExportRow {
  lotNumber: string;
  productName: string;
  locationName: string;
  dateTime: string;
  supplierName: string;
  note: string;
  plateNumber: string;
  blNetWeight: number;
  netWeight: number;
  gradeANetWeight: number;
  gradeBNetWeight: number;
  weightDifference: number; // Signed: BL Net Weight - Pallet Net Weight
  blGrossWeight: number;
  driverName: string;
  shiftDate: string;
  farmName: string;
  boxesIn?: number;
}

// ─────────────────────────────────────────────
// EXCEL EXPORT (ExcelJS — 16 Reference Columns A..P)
// ─────────────────────────────────────────────
export async function exportRawMaterialsExcel(rows: RawMaterialExportRow[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Raw Materials', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  // 1. Insert Logo at A1
  try {
    const response = await fetch('/FFI_main.png');
    if (response.ok) {
      const blob = await response.blob();
      const arrayBuffer = await blob.arrayBuffer();
      const imageId = wb.addImage({
        buffer: arrayBuffer,
        extension: 'png',
      });
      ws.addImage(imageId, {
        tl: { col: 0, row: 0 },
        ext: { width: 130, height: 60 },
      });
    }
  } catch (err) {
    console.error('Failed to load logo for Excel export', err);
  }

  // 2. Title Row
  const titleRow = ws.getRow(1);
  titleRow.height = 46;
  ws.mergeCells('A1:P1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'RAW MATERIALS';
  titleCell.font = { bold: true, size: 20, color: { argb: 'FF193A7B' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getRow(2).height = 8;

  // 3. Columns & Header (16 columns matching Frozen Fruits reference)
  ws.columns = [
    { key: 'lotNumber', width: 22 },
    { key: 'productName', width: 18 },
    { key: 'locationName', width: 18 },
    { key: 'dateTime', width: 20 },
    { key: 'supplierName', width: 22 },
    { key: 'note', width: 18 },
    { key: 'plateNumber', width: 14 },
    { key: 'blNetWeight', width: 16 },
    { key: 'netWeight', width: 15 },
    { key: 'gradeANetWeight', width: 18 },
    { key: 'gradeBNetWeight', width: 18 },
    { key: 'weightDifference', width: 18 },
    { key: 'blGrossWeight', width: 16 },
    { key: 'driverName', width: 18 },
    { key: 'shiftDate', width: 13 },
    { key: 'farmName', width: 18 },
  ];

  const headerRow = ws.getRow(3);
  headerRow.height = 34;
  headerRow.values = [
    'Lot Number',
    'Product',
    'Location',
    'Date Time',
    'Supplier',
    'Note',
    'Plate Number',
    'BL Net Weight (KG)',
    'Net Weight (KG)',
    'Grade A Net Weight (KG)',
    'Grade B Net Weight (KG)',
    'Weight Difference (KG)',
    'BL Gross Weight (KG)',
    'Driver Name',
    'Shift Date',
    'Farm',
  ];

  for (let i = 1; i <= 16; i++) {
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
  ws.autoFilter = { from: 'A3', to: 'P3' };

  const numericCols = new Set([8, 9, 10, 11, 12, 13]);

  // 4. Data Rows
  rows.forEach((r, idx) => {
    const isAlt = idx % 2 === 1;
    const row = ws.addRow({
      lotNumber: r.lotNumber || '',
      productName: r.productName || '',
      locationName: r.locationName || '',
      dateTime: r.dateTime || '',
      supplierName: r.supplierName || '',
      note: r.note || '',
      plateNumber: r.plateNumber || '',
      blNetWeight: Number(r.blNetWeight) || 0,
      netWeight: Number(r.netWeight) || 0,
      gradeANetWeight: Number(r.gradeANetWeight) || 0,
      gradeBNetWeight: Number(r.gradeBNetWeight) || 0,
      weightDifference: Number(r.weightDifference) || 0,
      blGrossWeight: Number(r.blGrossWeight) || 0,
      driverName: r.driverName || '',
      shiftDate: r.shiftDate || '',
      farmName: r.farmName || '',
    });
    row.height = 22;

    for (let i = 1; i <= 16; i++) {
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

      if (numericCols.has(i)) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0.00';
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }
  });

  // 5. Totals Row
  const totalBL = rows.reduce((s, r) => s + Number(r.blNetWeight || 0), 0);
  const totalNet = rows.reduce((s, r) => s + Number(r.netWeight || 0), 0);
  const totalGradeA = rows.reduce((s, r) => s + Number(r.gradeANetWeight || 0), 0);
  const totalGradeB = rows.reduce((s, r) => s + Number(r.gradeBNetWeight || 0), 0);
  const totalDiff = rows.reduce((s, r) => s + Number(r.weightDifference || 0), 0);
  const totalBLGross = rows.reduce((s, r) => s + Number(r.blGrossWeight || 0), 0);

  const totalRow = ws.addRow([
    'TOTAL',
    '',
    '',
    '',
    '',
    '',
    '',
    totalBL,
    totalNet,
    totalGradeA,
    totalGradeB,
    totalDiff,
    totalBLGross,
    '',
    '',
    '',
  ]);
  totalRow.height = 28;
  ws.mergeCells(`A${totalRow.number}:G${totalRow.number}`);
  ws.mergeCells(`N${totalRow.number}:P${totalRow.number}`);

  for (let i = 1; i <= 16; i++) {
    const cell = totalRow.getCell(i);
    cell.font = { bold: true, size: 10, color: { argb: 'FF0F2552' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF193A7B' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF193A7B' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };

    if (numericCols.has(i)) {
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      cell.numFmt = '#,##0.00';
    } else {
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
  }

  // 6. Download
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RAW_MATERIALS_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

// ─────────────────────────────────────────────
// PDF / PRINT EXPORT (HTML popup -> window.print)
// ─────────────────────────────────────────────
export function printRawMaterialsPDF(
  rows: RawMaterialExportRow[],
  logoPath: string = '/FFI_main.png'
): void {
  const totalBL = rows.reduce((s, r) => s + Number(r.blNetWeight || 0), 0);
  const totalNet = rows.reduce((s, r) => s + Number(r.netWeight || 0), 0);
  const totalGradeA = rows.reduce((s, r) => s + Number(r.gradeANetWeight || 0), 0);
  const totalGradeB = rows.reduce((s, r) => s + Number(r.gradeBNetWeight || 0), 0);
  const totalDiff = rows.reduce((s, r) => s + Number(r.weightDifference || 0), 0);
  const totalBLGross = rows.reduce((s, r) => s + Number(r.blGrossWeight || 0), 0);

  const fmt = (n: number) =>
    n.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const diffClass = (v: number) => (v > 0 ? 'warn' : v < 0 ? 'pos' : '');

  const tableRows = rows
    .map(
      (r, i) => `
    <tr class="${i % 2 === 0 ? 'row-even' : 'row-odd'}">
      <td>${r.lotNumber || '-'}</td>
      <td>${r.productName || '-'}</td>
      <td>${r.locationName || '-'}</td>
      <td>${r.shiftDate || '-'}</td>
      <td>${r.supplierName || '-'}</td>
      <td>${r.note || '-'}</td>
      <td>${r.plateNumber || '-'}</td>
      <td class="num">${fmt(Number(r.blNetWeight || 0))}</td>
      <td class="num">${fmt(Number(r.netWeight || 0))}</td>
      <td class="num">${fmt(Number(r.gradeANetWeight || 0))}</td>
      <td class="num">${fmt(Number(r.gradeBNetWeight || 0))}</td>
      <td class="num ${diffClass(Number(r.weightDifference))}">${Number(r.weightDifference) > 0 ? '+' : ''}${fmt(Number(r.weightDifference || 0))}</td>
      <td class="num">${fmt(Number(r.blGrossWeight || 0))}</td>
    </tr>`
    )
    .join('\n');

  const now = new Date();
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Raw Materials Report</title>
  <style>
    @page { size: A4 landscape; margin: 10mm 8mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Calibri, Arial, sans-serif; font-size: 8.5px; color: #0f172a; background: #fff; }
    .page-header {
      display: flex; align-items: center; justify-content: space-between;
      padding-bottom: 8px; margin-bottom: 10px; border-bottom: 2.5px solid #193A7B;
    }
    .logo-wrap img { max-height: 52px; max-width: 140px; object-fit: contain; }
    .report-title-block { flex: 1; text-align: center; padding: 0 16px; }
    .report-title-block h1 { font-size: 19px; font-weight: 900; color: #193A7B; letter-spacing: 0.14em; text-transform: uppercase; }
    .report-title-block .sub { font-size: 8.5px; color: #64748b; margin-top: 3px; }
    .meta-block { font-size: 8px; color: #475569; text-align: right; white-space: nowrap; }
    .meta-block span { display: block; }
    table { width: 100%; border-collapse: collapse; }
    thead tr th {
      background: #193A7B; color: #fff; font-weight: 700; font-size: 7.5px;
      text-transform: uppercase; padding: 5px 4px; border: 1px solid #0f2552; text-align: center;
    }
    tbody tr td { padding: 4px; border: 1px solid #cbd5e1; font-size: 8px; vertical-align: middle; }
    tbody tr.row-even td { background: #ffffff; }
    tbody tr.row-odd td { background: #eff6ff; }
    td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    td.pos { color: #15803d; font-weight: 700; }
    td.warn { color: #b45309; font-weight: 700; }
    tfoot tr td {
      background: #dbeafe; font-weight: 800; font-size: 9px; color: #0f2552;
      padding: 5px 4px; border: 1px solid #94a3b8; border-top: 2px solid #193A7B;
    }
    tfoot td.num { text-align: right; }
    .page-footer { margin-top: 8px; font-size: 7.5px; color: #94a3b8; display: flex; justify-content: space-between; }
    @media print {
      html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      thead { display: table-header-group; }
      tfoot { display: table-footer-group; }
    }
  </style>
</head>
<body>
  <div class="page-header">
    <div class="logo-wrap"><img src="${logoPath}" alt="Company Logo" onerror="this.style.display='none'" /></div>
    <div class="report-title-block">
      <h1>RAW MATERIALS</h1>
      <div class="sub">Reception Report &mdash; ${format(now, 'MMMM dd, yyyy')}</div>
    </div>
    <div class="meta-block">
      <span><strong>Records:</strong> ${rows.length.toLocaleString()}</span>
      <span><strong>Generated:</strong> ${format(now, 'yyyy-MM-dd HH:mm')}</span>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Lot Number</th>
        <th>Product</th>
        <th>Location</th>
        <th>Shift Date</th>
        <th>Supplier</th>
        <th>Note</th>
        <th>Plate</th>
        <th>BL Net (KG)</th>
        <th>Net Wt (KG)</th>
        <th>Grade A (KG)</th>
        <th>Grade B (KG)</th>
        <th>Diff (KG)</th>
        <th>BL Gross (KG)</th>
      </tr>
    </thead>
    <tbody>
      ${tableRows || '<tr><td colspan="13" style="text-align:center;padding:20px;color:#999">No records found.</td></tr>'}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="7" style="text-align:center">TOTAL</td>
        <td class="num">${fmt(totalBL)}</td>
        <td class="num">${fmt(totalNet)}</td>
        <td class="num">${fmt(totalGradeA)}</td>
        <td class="num">${fmt(totalGradeB)}</td>
        <td class="num ${diffClass(totalDiff)}">${totalDiff > 0 ? '+' : ''}${fmt(totalDiff)}</td>
        <td class="num">${fmt(totalBLGross)}</td>
      </tr>
    </tfoot>
  </table>
  <div class="page-footer">
    <span>FFI ERP &mdash; Raw Materials Reception Report</span>
    <span>${format(now, 'yyyy-MM-dd HH:mm')}</span>
  </div>
  <script>
    window.onload = function() { setTimeout(function() { window.print(); }, 500); };
  </script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=1260,height=870');
  if (win) {
    win.document.write(html);
    win.document.close();
  }
}
