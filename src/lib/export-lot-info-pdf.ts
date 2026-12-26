import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import {
  cleanLotCodeForPrint,
  computeReceptionAggregates,
} from '@/lib/raw-material-logic';

export interface LotInfoData {
  lotNumber: string;
  dateTime: string;
  shift?: string;
  shiftDate?: string;
  locationName: string;
  driverName: string;
  plateNumber: string;
  productFamily: string;
  supplierName: string;
  boxesIn: number;
  emptyBoxes: number;
  blNetWeight: number;
  blGrossWeight: number;
  totalNetWeight: number;
  weightDifference?: number;
  calibreDominant?: string;
  petitCalibre?: number;
  dechet?: number;
  status?: string;
  remarks?: string;
  pallets?: any[];
  qualityChecks?: any[];
}

export async function generateLotInfoPDF(data: LotInfoData) {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();

  // 1. Header (Logo & Title)
  try {
    const response = await fetch('/FFI_main.png');
    if (response.ok) {
      const blob = await response.blob();
      const logoDataUrl: string = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
      if (logoDataUrl) {
        doc.addImage(logoDataUrl, 'PNG', 14, 10, 34, 16, '', 'FAST');
      }
    }
  } catch (e) {
    console.error('Failed to load logo', e);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(25, 58, 123);
  doc.text('Raw Material — Lot Info', pageWidth / 2, 20, { align: 'center' });
  doc.setTextColor(0, 0, 0);

  doc.setLineWidth(0.5);
  doc.line(14, 30, pageWidth - 14, 30);

  // 2. General Information
  doc.setFontSize(9.5);
  let currentY = 38;
  const lineSpacing = 7;
  const col1X = 14;
  const col1ValX = 58;
  const col2X = 110;
  const col2ValX = 152;

  const fmtDate = (d: string) => {
    try {
      if (!d) return '-';
      if (d.includes('T')) return d.replace('T', ' ');
      return format(new Date(d), 'yyyy-MM-dd HH:mm:ss');
    } catch {
      return d;
    }
  };

  const safeNum = (val: any) => Number(val) || 0;
  const formatKg = (val: any) =>
    `${safeNum(val).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG`;

  const cleanLot = cleanLotCodeForPrint(data.lotNumber) || data.lotNumber || '-';
  const weightDiff =
    data.weightDifference !== undefined
      ? safeNum(data.weightDifference)
      : safeNum(data.blNetWeight) - safeNum(data.totalNetWeight);
  const totalBoxes =
    (data.pallets || []).reduce((sum, p) => sum + safeNum(p.boxes), 0) ||
    safeNum(data.boxesIn);

  // Left Column
  doc.setFont('helvetica', 'bold');
  doc.text('Lot Number:', col1X, currentY);
  doc.text('Date & Time:', col1X, currentY + lineSpacing);
  doc.text('Shift / Shift Date:', col1X, currentY + lineSpacing * 2);
  doc.text('Location:', col1X, currentY + lineSpacing * 3);
  doc.text('Driver Name:', col1X, currentY + lineSpacing * 4);
  doc.text('Plate Number:', col1X, currentY + lineSpacing * 5);
  doc.text('BL Net Weight:', col1X, currentY + lineSpacing * 6);
  doc.text('BL Gross Weight:', col1X, currentY + lineSpacing * 7);

  doc.setFont('helvetica', 'normal');
  doc.text(cleanLot, col1ValX, currentY);
  doc.text(fmtDate(data.dateTime), col1ValX, currentY + lineSpacing);
  doc.text(
    [data.shift, data.shiftDate].filter(Boolean).join(' • ') || '-',
    col1ValX,
    currentY + lineSpacing * 2
  );
  doc.text(data.locationName || '-', col1ValX, currentY + lineSpacing * 3);
  doc.text(data.driverName || '-', col1ValX, currentY + lineSpacing * 4);
  doc.text(data.plateNumber || '-', col1ValX, currentY + lineSpacing * 5);
  doc.text(formatKg(data.blNetWeight), col1ValX, currentY + lineSpacing * 6);
  doc.text(formatKg(data.blGrossWeight), col1ValX, currentY + lineSpacing * 7);

  // Right Column
  doc.setFont('helvetica', 'bold');
  doc.text('Product Name:', col2X, currentY);
  doc.text('Supplier Name:', col2X, currentY + lineSpacing);
  doc.text('Nombre de caisse:', col2X, currentY + lineSpacing * 2);
  doc.text('Caisses vides:', col2X, currentY + lineSpacing * 3);
  doc.text('Total Net Weight:', col2X, currentY + lineSpacing * 4);
  doc.text('Weight Difference:', col2X, currentY + lineSpacing * 5);
  doc.text('Overall Decision:', col2X, currentY + lineSpacing * 6);

  doc.setFont('helvetica', 'normal');
  doc.text(data.productFamily || '-', col2ValX, currentY);
  doc.text(data.supplierName || '-', col2ValX, currentY + lineSpacing);
  doc.text(String(totalBoxes), col2ValX, currentY + lineSpacing * 2);
  doc.text(String(data.emptyBoxes || 0), col2ValX, currentY + lineSpacing * 3);
  doc.text(formatKg(data.totalNetWeight), col2ValX, currentY + lineSpacing * 4);
  doc.text(
    `${weightDiff > 0 ? '+' : ''}${formatKg(weightDiff)}`,
    col2ValX,
    currentY + lineSpacing * 5
  );
  doc.text(data.status || 'Accepted', col2ValX, currentY + lineSpacing * 6);

  currentY += lineSpacing * 8 + 8;
  doc.setLineWidth(0.4);
  doc.line(14, currentY - 4, pageWidth - 14, currentY - 4);

  // 3. Quality Check Samples Table
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(25, 58, 123);
  doc.text('Quality Check', 14, currentY + 2);
  doc.setTextColor(0, 0, 0);
  currentY += 6;

  const qcRows = data.qualityChecks || [];
  if (qcRows.length > 0) {
    const agg = computeReceptionAggregates([], [], qcRows);
    const body = qcRows.map((q, idx) => [
      String(q.sampleNumber || idx + 1),
      `${safeNum(q.sampleSize)} g`,
      `${safeNum(q.unripeFruits).toFixed(2)}`,
      `${safeNum(q.ripeFruits).toFixed(2)}`,
      `${safeNum(q.deformedFruits).toFixed(2)}`,
      q.decision || 'Accepted',
      q.remarks || '-',
    ]);

    body.push([
      'Total / Avg',
      `${agg.qc.sampleSizeSum} g`,
      `${agg.qc.unripeAvg.toFixed(2)}`,
      `${agg.qc.ripeAvg.toFixed(2)}`,
      `${agg.qc.deformedAvg.toFixed(2)}`,
      agg.qc.overallDecision,
      '',
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [
        [
          'Sample #',
          'Sample Size (g)',
          'Unripe Fruits',
          'Ripe Fruits',
          'Deformed Fruits',
          'Decision',
          'Remarks',
        ],
      ],
      body,
      theme: 'grid',
      headStyles: {
        fillColor: [25, 58, 123],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        halign: 'center',
        fontSize: 8.5,
      },
      styles: { fontSize: 8.5, cellPadding: 2 },
      columnStyles: {
        0: { halign: 'center' },
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right' },
        4: { halign: 'right' },
        5: { halign: 'center' },
      },
      willDrawCell: (hookData: any) => {
        if (hookData.row.index === body.length - 1 && hookData.section === 'body') {
          doc.setFillColor(219, 234, 254);
          doc.setFont('helvetica', 'bold');
        }
      },
    });
  } else {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Decision: ${data.status || 'Accepted'}`, 14, currentY + 5);
    if (data.remarks) {
      const remarksText = doc.splitTextToSize(`Remarks: ${data.remarks}`, 180);
      doc.text(remarksText, 14, currentY + 12);
    }
  }

  doc.save(`${cleanLot}-Raw_material_Lot_Info.pdf`);
}
