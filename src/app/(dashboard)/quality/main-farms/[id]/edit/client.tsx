'use client';

import { useParams } from 'next/navigation';
import { MainFarmForm } from '@/components/quality/main-farm-form';

export default function EditMainFarmPage() {
  const params = useParams<{ id: string }>();
  const farmId = params?.id;

  return <MainFarmForm mode="edit" farmId={farmId} />;
}
