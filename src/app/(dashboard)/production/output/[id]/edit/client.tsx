'use client';

import { useParams } from 'next/navigation';
import { ProductionOutputForm } from '@/components/production/production-output-form';

export default function EditProductionOutputPage() {
  const params = useParams<{ id: string }>();
  return <ProductionOutputForm mode="edit" recordId={params?.id} />;
}
