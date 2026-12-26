'use client';

import { useParams } from 'next/navigation';
import { SmallFarmForm } from '@/components/quality/small-farm-form';

export default function EditSmallFarmPage() {
  const params = useParams<{ id: string }>();
  const farmId = params?.id;

  return <SmallFarmForm mode="edit" farmId={farmId} />;
}
