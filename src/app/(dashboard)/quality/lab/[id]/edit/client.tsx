'use client';

import { useParams } from 'next/navigation';
import { LabAnalysisForm } from '@/components/quality/lab-analysis-form';

export default function EditLabAnalysisPage() {
  const params = useParams<{ id: string }>();
  const analysisId = params?.id;

  return <LabAnalysisForm mode="edit" analysisId={analysisId} />;
}
