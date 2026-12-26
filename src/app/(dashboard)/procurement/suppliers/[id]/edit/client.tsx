'use client';

import { useParams } from 'next/navigation';
import { ProcurementSupplierForm } from '@/components/procurement/supplier-form';

export default function EditSupplierPage() {
  const params = useParams<{ id: string }>();
  return <ProcurementSupplierForm mode="edit" supplierId={params?.id} />;
}
