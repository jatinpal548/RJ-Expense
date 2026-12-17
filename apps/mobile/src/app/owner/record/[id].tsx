import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { RecordDetail } from '../../../components/RecordDetail';

export default function OwnerRecordScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <RecordDetail id={id} owner />;
}
