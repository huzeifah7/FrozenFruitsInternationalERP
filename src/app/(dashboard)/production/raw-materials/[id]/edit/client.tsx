'use client';

import { useParams } from 'next/navigation';
import { RawMaterialForm } from '@/components/production/raw-material-form';

export default function EditRawMaterialPage() {
  const params = useParams<{ id: string }>();
  return <RawMaterialForm mode="edit" recordId={params?.id} />;
}
