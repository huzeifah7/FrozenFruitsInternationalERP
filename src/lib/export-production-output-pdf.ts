import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import ExcelJS from 'exceljs';
import { format } from 'date-fns';
import {
  isFinishedOutput,
  renderCode128DataUrl,
  resolveOutputStage,
} from '@/lib/production-output-logic';

async function loadLogoAsDataUrl(): Promise<string | null> {
  try {
    const response = await fetch('/FFI_main.png');
    if (!response.ok) return null;
    const blob = await response.blob();
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/**
 * Generates the A4 Production Output PDF matching Frozen Fruits spec:
 * - Logo + embedded CODE128 barcode
 * - Conditional station regulatory IDs (N° Exportateur, N° Station, N° ONSSA) when Finished
 * - Full item table with Boxes, Gross, Box Weight, Pallet Weight, Net Weight, Output Type + Totals row
 */
export async function generateProductionOutputPDF(data: any): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = 210;
  let currentY = 12;

  // 1. Header (Logo + Title + CODE128 Barcode)
  const [logoDataUrl, barcodeDataUrl] = await Promise.all([
    loadLogoAsDataUrl(),
    data.barcode
      ? renderCode128DataUrl(String(data.barcode), { width: 2.5, height: 55, fontSize: 14 })
      : Promise.resolve(null),
  ]);

  if (logoDataUrl) {
    try {
      const imgProps = doc.getImageProperties(logoDataUrl);
      const ratio = imgProps.width / imgProps.height;
      const logoH = 22;
      doc.addImage(logoDataUrl, 'PNG', 14, currentY, logoH * ratio, logoH, '', 'FAST');
    } catch {
      doc.addImage(logoDataUrl, 'PNG', 14, currentY, 34, 22, '', 'FAST');
    }
  }

  if (barcodeDataUrl) {
    doc.addImage(barcodeDataUrl, 'PNG', pageW - 64, currentY - 1, 50, 22, '', 'FAST');
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(25, 58, 123);
  doc.text('PRODUCTION OUTPUT', pageW / 2, currentY + 11, { align: 'center' });

  const stageLabel = resolveOutputStage(data);
  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(stageLabel.toUpperCase(), pageW / 2, currentY + 17, { align: 'center' });
  doc.setTextColor(0, 0, 0);

  currentY += 28;

  // 2. Details Table (with conditional station regulatory numbers for Finished output)
  const isFinished = isFinishedOutput(data);
  const infoRows: string[][] = [
    ['Barcode', data.barcode || '—'],
    ['Date Time', data.dateTime ? String(data.dateTime).replace('T', ' ') : '—'],
    ['Shift', String(data.shift || '—')],
    ['Shift Date', data.shiftDate || '—'],
    ['Location / Station', data.locationName || '—'],
  ];

  if (isFinished) {
    if (data.exportatorNumber || data.nExportateur) {
      infoRows.push(['N° Exportateur', String(data.exportatorNumber || data.nExportateur)]);
    }
    if (data.stationNumber || data.numeroDeStation) {
      infoRows.push(['N° Station', String(data.stationNumber || data.numeroDeStation)]);
    }
    if (data.onssaNumber || data.nOnssa) {
      infoRows.push(['N° ONSSA', String(data.onssaNumber || data.nOnssa)]);
    }
  }

  infoRows.push(
    ['Packaging Type', data.packagingTypeName || '—'],
    ['RM Lot Number', data.lotNumber || data.rawMaterialLotNumber || '—'],
    ['Supplier', data.supplierName || '—']
  );

  if (data.orderPoNumber) {
    infoRows.push(['Order PO', String(data.orderPoNumber)]);
  }
  if (data.remark) {
    infoRows.push(['Remark', String(data.remark)]);
  }

  autoTable(doc, {
    startY: currentY,
    body: infoRows,
    theme: 'grid',
    styles: {
      fontSize: 9.5,
      textColor: [15, 23, 42],
      cellPadding: 2.5,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 48, fillColor: [248, 250, 252] },
      1: { fontStyle: 'normal' },
    },
    margin: { left: 14, right: 14 },
    showHead: 'never',
  });

  currentY = ((doc as any).lastAutoTable?.finalY || currentY + 40) + 10;

  // 3. Production Items Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(25, 58, 123);
  doc.text('Production Items', 14, currentY);
  doc.setTextColor(0, 0, 0);
  currentY += 4;

  const items = Array.isArray(data.items) ? data.items : [];
  let sumBoxes = 0;
  let sumGross = 0;
  let sumNet = 0;

  const itemRows = items.map((item: any) => {
    const boxes = Number(item.numberOfBoxes) || 0;
    const gross = Number(item.grossWeight) || 0;
    const boxWt = Number(item.boxWeight) || 0;
    const palletWt = Number(item.palletWeight) || 0;
    const net = Number(item.netWeight) || 0;
    sumBoxes += boxes;
    sumGross += gross;
    sumNet += net;

    const prodLabel =
      item.productName ||
      [item.category || item.variety, item.type].filter(Boolean).join(' - ') ||
      '—';
    const itemStage = item.outputType || stageLabel;

    return [
      prodLabel,
      String(boxes),
      `${gross.toFixed(2)} KG`,
      `${boxWt.toFixed(2)} KG`,
      `${palletWt.toFixed(2)} KG`,
      `${net.toFixed(2)} KG`,
      itemStage,
    ];
  });

  itemRows.push([
    'TOTAL',
    String(sumBoxes),
    `${sumGross.toFixed(2)} KG`,
    '',
    '',
    `${sumNet.toFixed(2)} KG`,
    '',
  ]);

  autoTable(doc, {
    startY: currentY,
    head: [
      [
        'Product',
        'Boxes',
        'Gross Weight',
        'Box Weight',
        'Pallet Weight',
        'Net Weight',
        'Output Type',
      ],
    ],
    body: itemRows,
    theme: 'grid',
    headStyles: {
      fillColor: [25, 58, 123],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'center',
    },
    styles: {
      fontSize: 8.5,
      textColor: [15, 23, 42],
      cellPadding: 2.5,
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { halign: 'left' },
      1: { halign: 'center' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'center' },
    },
    willDrawCell: (hookData: any) => {
      if (hookData.row.index === itemRows.length - 1 && hookData.section === 'body') {
        doc.setFillColor(219, 234, 254);
        doc.setFont('helvetica', 'bold');
      }
    },
    margin: { left: 14, right: 14 },
  });

  const fileName = `Pallet_Label-${data.barcode || 'ProductionOutput'}.pdf`;
  doc.save(fileName);
}

export interface ProductionOutputExportRow {
  barcode: string;
  lotNumber: string;
  supplierName: string;
  productName: string;
  outputType: string;
  dateTime: string;
  shift: string;
  shiftDate: string;
  netWeight: number;
  numberOfBoxes: number;
  packagingTypeName: string;
  locationName: string;
}

/**
 * Branded 12-Column Frozen Fruits Production Output Excel Export (Landscape A4).
 */
export async function exportProductionOutputExcel(
  rows: ProductionOutputExportRow[]
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Production Output', {
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });

  // Logo
  try {
    const response = await fetch('/FFI_main.png');
    if (response.ok) {
      const blob = await response.blob();
      const buffer = await blob.arrayBuffer();
      const imageId = wb.addImage({ buffer, extension: 'png' });
      ws.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 130, height: 58 } });
    }
  } catch (err) {
    console.warn('Logo failed in Excel export', err);
  }

  // Title Row
  const titleRow = ws.getRow(1);
  titleRow.height = 46;
  ws.mergeCells('A1:L1');
  const titleCell = ws.getCell('A1');
  titleCell.value = 'PRODUCTION OUTPUT';
  titleCell.font = { bold: true, size: 19, color: { argb: 'FF193A7B' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  ws.getRow(2).height = 8;

  ws.columns = [
    { key: 'barcode', width: 20 },
    { key: 'lotNumber', width: 22 },
    { key: 'supplierName', width: 22 },
    { key: 'productName', width: 28 },
    { key: 'outputType', width: 16 },
    { key: 'dateTime', width: 20 },
    { key: 'shift', width: 10 },
    { key: 'shiftDate', width: 14 },
    { key: 'netWeight', width: 15 },
    { key: 'numberOfBoxes', width: 14 },
    { key: 'packagingTypeName', width: 24 },
    { key: 'locationName', width: 20 },
  ];

  const headerRow = ws.getRow(3);
  headerRow.height = 32;
  headerRow.values = [
    'Barcode Number',
    'Lot Number',
    'Supplier',
    'Product',
    'Output Type',
    'Date Time',
    'Shift',
    'Shift Date',
    'Net Weight (KG)',
    'Number Of Boxes',
    'Package Type',
    'Location',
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
      barcode: r.barcode || '',
      lotNumber: r.lotNumber || '',
      supplierName: r.supplierName || '',
      productName: r.productName || '',
      outputType: r.outputType || '',
      dateTime: r.dateTime || '',
      shift: r.shift || '',
      shiftDate: r.shiftDate || '',
      netWeight: Number(r.netWeight) || 0,
      numberOfBoxes: Number(r.numberOfBoxes) || 0,
      packagingTypeName: r.packagingTypeName || '',
      locationName: r.locationName || '',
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

      if (i === 9) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0.00';
      } else if (i === 10) {
        cell.alignment = { horizontal: 'right', vertical: 'middle' };
        cell.numFmt = '#,##0';
      } else if (i === 5 || i === 7 || i === 8) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }
  });

  // Totals row
  const totalNet = rows.reduce((s, r) => s + (Number(r.netWeight) || 0), 0);
  const totalBoxes = rows.reduce((s, r) => s + (Number(r.numberOfBoxes) || 0), 0);

  const totalRow = ws.addRow([
    'TOTAL',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totalNet,
    totalBoxes,
    '',
    '',
  ]);
  totalRow.height = 26;
  ws.mergeCells(`A${totalRow.number}:H${totalRow.number}`);
  ws.mergeCells(`K${totalRow.number}:L${totalRow.number}`);

  for (let i = 1; i <= 12; i++) {
    const cell = totalRow.getCell(i);
    cell.font = { bold: true, size: 10, color: { argb: 'FF0F2552' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
    cell.border = {
      top: { style: 'medium', color: { argb: 'FF193A7B' } },
      left: { style: 'thin', color: { argb: 'FF94A3B8' } },
      bottom: { style: 'medium', color: { argb: 'FF193A7B' } },
      right: { style: 'thin', color: { argb: 'FF94A3B8' } },
    };
    if (i === 9) {
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      cell.numFmt = '#,##0.00';
    } else if (i === 10) {
      cell.alignment = { horizontal: 'right', vertical: 'middle' };
      cell.numFmt = '#,##0';
    } else {
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PRODUCTION_OUTPUT_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
