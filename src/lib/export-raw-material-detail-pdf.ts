import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format } from 'date-fns';
import {
  cleanLotCodeForPrint,
  computeReceptionAggregates,
  getProductDisplayName,
} from '@/lib/raw-material-logic';

export interface RawMaterialDetailData {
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
  boxesOut?: number;
  emptyBoxes: number;
  blNetWeight: number;
  blGrossWeight: number;
  totalNetWeight: number;
  status: string;
  calibreDominant?: string;
  petitCalibre?: number;
  dechet?: number;
  remarks?: string;
  note?: string;
  pallets: any[];
  products: any[];
  blWeights?: any[];
  qualityChecks?: any[];
  weightDifference?: number;
}

async function loadLogoDataUrl(): Promise<string> {
  try {
    const response = await fetch('/FFI_main.png');
    if (!response.ok) return '';
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

function fmtDate(d?: string): string {
  if (!d) return '-';
  try {
    if (d.includes('T')) return d.replace('T', ' ');
    return format(new Date(d), 'yyyy-MM-dd HH:mm:ss');
  } catch {
    return d;
  }
}

const safeNum = (val: any) => Number(val) || 0;
const formatKg = (val: any) =>
  `${safeNum(val).toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} KG`;

function resolvePalletProductLabel(p: any, products: any[]): string {
  if (p.product && String(p.product).trim()) return String(p.product).trim();
  const prod = (products || []).find((pr) => pr.id === p.productId);
  return getProductDisplayName(prod) || '—';
}

function renderPalletGradeTable(
  doc: jsPDF,
  title: string,
  items: any[],
  products: any[],
  startY: number
): number {
  if (items.length === 0) return startY;

  let currentY = startY;
  if (currentY > doc.internal.pageSize.getHeight() - 45) {
    doc.addPage();
    currentY = 20;
  }

  const totalNet = items.reduce((sum, p) => sum + safeNum(p.netWeight), 0);
  const totalGross = items.reduce((sum, p) => sum + safeNum(p.grossWeight), 0);
  const totalBoxes = items.reduce((sum, p) => sum + safeNum(p.boxes), 0);

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(25, 58, 123);
  doc.text(`${title} — ${formatKg(totalNet)}`, 14, currentY);
  doc.setTextColor(0, 0, 0);
  currentY += 4;

  const tableData = items.map((p) => [
    p.barcode || '-',
    resolvePalletProductLabel(p, products),
    p.boxes || '0',
    formatKg(p.grossWeight),
    formatKg(p.boxesWeight),
    formatKg(p.palletWeight),
    formatKg(p.netWeight),
  ]);

  tableData.push([
    'TOTAL',
    `${items.length} pallet(s)`,
    String(totalBoxes),
    formatKg(totalGross),
    '',
    '',
    formatKg(totalNet),
  ]);

  autoTable(doc, {
    startY: currentY,
    head: [
      [
        'Code-Barre',
        'Produit',
        'Caisses',
        'Poids Brut',
        'Poids Caisse',
        'Poids Palette',
        'Poids Net',
      ],
    ],
    body: tableData,
    theme: 'grid',
    headStyles: {
      fillColor: [25, 58, 123],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
      fontSize: 8.5,
    },
    styles: { fontSize: 8.5, cellPadding: 2, textColor: [15, 23, 42] },
    columnStyles: {
      0: { halign: 'center' },
      1: { halign: 'left' },
      2: { halign: 'center' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
    willDrawCell: (hookData: any) => {
      if (hookData.row.index === tableData.length - 1 && hookData.section === 'body') {
        doc.setFillColor(219, 234, 254);
        doc.setFont('helvetica', 'bold');
      }
    },
  });

  return ((doc as any).lastAutoTable?.finalY || currentY + 20) + 8;
}

async function renderReceptionHeader(
  doc: jsPDF,
  data: RawMaterialDetailData,
  subtitle?: string
): Promise<number> {
  const pageWidth = doc.internal.pageSize.getWidth();
  const logoDataUrl = await loadLogoDataUrl();
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', 14, 10, 34, 16, '', 'FAST');
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(25, 58, 123);
  doc.text('Fiche de reception - Matière première', pageWidth / 2, 18, { align: 'center' });

  if (subtitle) {
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(subtitle, pageWidth / 2, 24, { align: 'center' });
  }

  doc.setTextColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(14, 30, pageWidth - 14, 30);

  doc.setFontSize(9.5);
  const startY = 38;
  const lineSpacing = 6;
  const col1X = 14;
  const col1ValX = 54;
  const col2X = 110;
  const col2ValX = 148;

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
  doc.text('Numéro de Lot:', col1X, startY);
  doc.text('Heure et Date:', col1X, startY + lineSpacing);
  doc.text('Station:', col1X, startY + lineSpacing * 2);
  doc.text('Nom du Chauffeur:', col1X, startY + lineSpacing * 3);
  doc.text('Matricule:', col1X, startY + lineSpacing * 4);
  doc.text('Poids net BL:', col1X, startY + lineSpacing * 5);
  doc.text('Poids Brut BL:', col1X, startY + lineSpacing * 6);

  doc.setFont('helvetica', 'normal');
  doc.text(cleanLot, col1ValX, startY);
  doc.text(fmtDate(data.dateTime), col1ValX, startY + lineSpacing);
  doc.text(data.locationName || '-', col1ValX, startY + lineSpacing * 2);
  doc.text(data.driverName || '-', col1ValX, startY + lineSpacing * 3);
  doc.text(data.plateNumber || '-', col1ValX, startY + lineSpacing * 4);
  doc.text(formatKg(data.blNetWeight), col1ValX, startY + lineSpacing * 5);
  doc.text(formatKg(data.blGrossWeight), col1ValX, startY + lineSpacing * 6);

  // Right Column
  doc.setFont('helvetica', 'bold');
  doc.text('Produit:', col2X, startY);
  doc.text('Fournisseur:', col2X, startY + lineSpacing);
  doc.text('Nombre de caisse:', col2X, startY + lineSpacing * 2);
  doc.text('Caisses vides:', col2X, startY + lineSpacing * 3);
  doc.text('Poids Net Total:', col2X, startY + lineSpacing * 4);
  doc.text('Ecart de poids:', col2X, startY + lineSpacing * 5);
  doc.text('Shift / Date:', col2X, startY + lineSpacing * 6);

  doc.setFont('helvetica', 'normal');
  doc.text(data.productFamily || '-', col2ValX, startY);
  doc.text(data.supplierName || '-', col2ValX, startY + lineSpacing);
  doc.text(String(totalBoxes), col2ValX, startY + lineSpacing * 2);
  doc.text(String(data.emptyBoxes || 0), col2ValX, startY + lineSpacing * 3);
  doc.text(formatKg(data.totalNetWeight), col2ValX, startY + lineSpacing * 4);
  doc.text(`${weightDiff > 0 ? '+' : ''}${formatKg(weightDiff)}`, col2ValX, startY + lineSpacing * 5);
  doc.text(
    [data.shift, data.shiftDate].filter(Boolean).join(' • ') || '-',
    col2ValX,
    startY + lineSpacing * 6
  );

  return startY + lineSpacing * 7 + 5;
}

/**
 * Full French Reception Sheet (Print Raw Material):
 * Header + Grade A Pallets + Grade B Pallets + BL Weight + Contrôle de Qualité
 */
export async function generateRawMaterialDetailPDF(data: RawMaterialDetailData) {
  const doc = new jsPDF('p', 'mm', 'a4');
  let currentY = await renderReceptionHeader(doc, data);

  const pallets = data.pallets || [];
  const gradeAPallets = pallets.filter((p) => p.type !== 'Grade B');
  const gradeBPallets = pallets.filter((p) => p.type === 'Grade B');

  currentY = renderPalletGradeTable(
    doc,
    'Palettisation — Grade A',
    gradeAPallets,
    data.products || [],
    currentY
  );
  currentY = renderPalletGradeTable(
    doc,
    'Palettisation — Grade B',
    gradeBPallets,
    data.products || [],
    currentY
  );

  // BL Weight Table
  const blRows = data.blWeights || [];
  if (blRows.length > 0) {
    if (currentY > doc.internal.pageSize.getHeight() - 45) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(25, 58, 123);
    doc.text('Poids BL (Bon de Livraison)', 14, currentY);
    doc.setTextColor(0, 0, 0);
    currentY += 4;

    const blBody = blRows.map((b) => [
      resolvePalletProductLabel(b, data.products || []),
      b.type || 'Grade A',
      formatKg(b.grossWeight),
      formatKg(b.netWeight),
    ]);
    blBody.push([
      'TOTAL',
      '',
      formatKg(blRows.reduce((s, b) => s + safeNum(b.grossWeight), 0)),
      formatKg(blRows.reduce((s, b) => s + safeNum(b.netWeight), 0)),
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [['Produit', 'Grade', 'Poids Brut BL', 'Poids Net BL']],
      body: blBody,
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
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold' },
      },
      willDrawCell: (hookData: any) => {
        if (hookData.row.index === blBody.length - 1 && hookData.section === 'body') {
          doc.setFillColor(219, 234, 254);
          doc.setFont('helvetica', 'bold');
        }
      },
    });

    currentY = ((doc as any).lastAutoTable?.finalY || currentY + 20) + 8;
  }

  // Quality Control Table (Frozen Fruits samples + averages)
  if (currentY > doc.internal.pageSize.getHeight() - 55) {
    doc.addPage();
    currentY = 20;
  }

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(25, 58, 123);
  doc.text('Contrôle de Qualité', 14, currentY);
  doc.setTextColor(0, 0, 0);
  currentY += 4;

  const qcRows = data.qualityChecks || [];
  if (qcRows.length > 0) {
    const agg = computeReceptionAggregates([], [], qcRows);
    const qcBody = qcRows.map((q, idx) => [
      String(q.sampleNumber || idx + 1),
      `${safeNum(q.sampleSize)} g`,
      `${safeNum(q.unripeFruits).toFixed(2)}%`,
      `${safeNum(q.ripeFruits).toFixed(2)}%`,
      `${safeNum(q.deformedFruits).toFixed(2)}%`,
      q.decision || 'Accepted',
      q.remarks || '-',
    ]);

    qcBody.push([
      'Total / Moy.',
      `${agg.qc.sampleSizeSum} g`,
      `${agg.qc.unripeAvg.toFixed(2)}%`,
      `${agg.qc.ripeAvg.toFixed(2)}%`,
      `${agg.qc.deformedAvg.toFixed(2)}%`,
      agg.qc.overallDecision,
      '',
    ]);

    autoTable(doc, {
      startY: currentY,
      head: [
        [
          'Échantillon',
          'Poids (g)',
          'Non mûrs %',
          'Mûrs %',
          'Déformés %',
          'Décision',
          'Remarques',
        ],
      ],
      body: qcBody,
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
        if (hookData.row.index === qcBody.length - 1 && hookData.section === 'body') {
          doc.setFillColor(219, 234, 254);
          doc.setFont('helvetica', 'bold');
        }
      },
    });
  } else {
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.text(`Décision: ${data.status || 'Accepted'}`, 14, currentY + 4);
    if (data.remarks) {
      doc.text(`Remarques: ${data.remarks}`, 14, currentY + 10);
    }
  }

  const cleanLot = cleanLotCodeForPrint(data.lotNumber) || data.lotNumber || 'raw_material';
  doc.save(`${cleanLot}-raw_material.pdf`);
}

/**
 * Simplified Supplier Reception PDF (RM Supplier):
 * Header + Grade A & Grade B Pallet Tables only (omits BL Weight & Quality Check details).
 */
export async function generateRawMaterialSupplierPDF(data: RawMaterialDetailData) {
  const doc = new jsPDF('p', 'mm', 'a4');
  let currentY = await renderReceptionHeader(doc, data, 'Copie Fournisseur');

  const pallets = data.pallets || [];
  const gradeAPallets = pallets.filter((p) => p.type !== 'Grade B');
  const gradeBPallets = pallets.filter((p) => p.type === 'Grade B');

  currentY = renderPalletGradeTable(
    doc,
    'Palettisation — Grade A',
    gradeAPallets,
    data.products || [],
    currentY
  );
  renderPalletGradeTable(
    doc,
    'Palettisation — Grade B',
    gradeBPallets,
    data.products || [],
    currentY
  );

  const cleanLot = cleanLotCodeForPrint(data.lotNumber) || data.lotNumber || 'rm_supplier';
  doc.save(`${cleanLot}-RM_Supplier.pdf`);
}
