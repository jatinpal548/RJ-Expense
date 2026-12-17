import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuth } from '../../lib/auth';
import { colors } from '../../theme/tokens';

export default function WorkerLayout() {
  const { ready, session, profile } = useAuth();
  if (ready && (!session || (profile && profile.role !== 'worker'))) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }} />;
}
