import {
  generateRawMaterialDetailPDF,
  type RawMaterialDetailData,
} from '@/lib/export-raw-material-detail-pdf';

export type RawMaterialQualityData = RawMaterialDetailData;

/**
 * Generates the Frozen Fruits Raw Material Quality & Reception PDF
 * using the unified Grade A / Grade B + Quality Check samples layout.
 */
export async function generateRawMaterialQualityPDF(data: RawMaterialQualityData) {
  await generateRawMaterialDetailPDF(data);
}
