'use client';

import { useParams } from 'next/navigation';
import { ConsumableForm } from '@/components/supply-chain/consumable-form';

export default function EditConsumablePage() {
  const params = useParams<{ id: string }>();
  return <ConsumableForm mode="edit" recordId={params?.id} />;
}
