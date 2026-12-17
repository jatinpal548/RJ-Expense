'use client';
import { use } from 'react';
import { RecordDetail } from '@/components/RecordDetail';
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <RecordDetail id={id} owner={false} />;
}
