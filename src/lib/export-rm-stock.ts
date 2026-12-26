import ExcelJS from 'exceljs';
import { format } from 'date-fns';
import type { RmStockItem } from '@/lib/rm-stock-logic';

/**
 * Exports active RM Stock items to Landscape A4 Excel (`RAW_MATERIAL_STOCKS_YYYYMMDD.xlsx`).
 * Worksheet is properly named `Raw Material Stock` (fixes reference repo Bug #9) and uses
 * the exact unified dataset displayed in the UI.
 */
export async function exportRmStockExcel(
  items: RmStockItem[],
  subtitle?: string
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FFIERP';
  wb.created = new Date();

  const ws = wb.addWorksheet('Raw Material Stock', {
    pageSetup: {
      orientation: 'landscape',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  // Try embedding FFI logo in A1
  try {
    const res = await fetch('/logo.png');
    if (res.ok) {
      const buf = await res.arrayBuffer();
      const imgId = wb.addImage({ buffer: buf, extension: 'png' });
      ws.addImage(imgId, {
        tl: { col: 0, row: 0 },
        ext: { width: 120, height: 42 },
      });
    }
  } catch {
    // Non-fatal if logo asset unavailable
  }

  ws.getRow(1).height = 24;
  ws.getRow(2).height = 28;

  // Title Row (merged C2:H2 matching spec)
  ws.mergeCells('C2:H2');
  const titleCell = ws.getCell('C2');
  titleCell.value = subtitle
    ? `RAW MATERIAL STOCK — ${subtitle}`
    : 'RAW MATERIAL STOCK';
  titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FF193A7B' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  // Header Row (Row 3) — 8 canonical columns matching spec
  const headers = [
    'Product',
    'Location',
    'Shift Date',
    'Shift',
    'Product Type',
    'Net Weight (KG)',
    'Palletisation Barcode',
    'Raw Material Lot Number',
  ];

  const headerRow = ws.getRow(3);
  headerRow.height = 24;
  headers.forEach((h, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.value = h;
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF193A7B' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
  });

  // Data rows
  let totalNet = 0;
  items.forEach((item, index) => {
    totalNet += item.netWeight;
    const row = ws.getRow(4 + index);
    row.height = 20;
    const values = [
      item.productName || '—',
      item.locationName || '—',
      item.shiftDate || '—',
      `Shift ${item.shift}`,
      item.productType,
      Number(item.netWeight.toFixed(2)),
      item.barcode,
      item.lotNumber || '—',
    ];

    values.forEach((val, colIdx) => {
      const cell = row.getCell(colIdx + 1);
      cell.value = val;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        horizontal: colIdx === 5 ? 'right' : colIdx === 2 || colIdx === 3 || colIdx === 4 ? 'center' : 'left',
        vertical: 'middle',
      };
      if (colIdx === 5) {
        cell.numFmt = '#,##0.00';
      }
      if (index % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  // Total summary row
  const totalRow = ws.getRow(4 + items.length);
  totalRow.height = 24;
  totalRow.getCell(1).value = `TOTAL (${items.length} Pallets)`;
  totalRow.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF193A7B' } };
  totalRow.getCell(6).value = Number(totalNet.toFixed(2));
  totalRow.getCell(6).numFmt = '#,##0.00';
  totalRow.getCell(6).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF193A7B' } };
  totalRow.getCell(6).alignment = { horizontal: 'right', vertical: 'middle' };

  for (let c = 1; c <= 8; c++) {
    const cell = totalRow.getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF8FAFC' },
    };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF193A7B' } },
      bottom: { style: 'medium', color: { argb: 'FF193A7B' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
  }

  // Column widths
  const widths = [24, 22, 14, 10, 14, 18, 22, 24];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RAW_MATERIAL_STOCKS_${format(new Date(), 'yyyyMMdd')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
