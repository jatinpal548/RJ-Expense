import React from 'react';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../../components/ui';
import { tabScreenOptions } from '../../../components/tabs';

export default function OwnerTabs() {
  const { t } = useTranslation();
  return (
    <Tabs screenOptions={tabScreenOptions}>
      <Tabs.Screen name="home" options={{ title: t('tabs.home'), tabBarIcon: ({ color }) => <Icon name="view-dashboard-outline" color={String(color)} /> }} />
      <Tabs.Screen name="sites" options={{ title: t('tabs.sites'), tabBarIcon: ({ color }) => <Icon name="map-marker-radius-outline" color={String(color)} /> }} />
      <Tabs.Screen name="workers" options={{ title: t('tabs.workers'), tabBarIcon: ({ color }) => <Icon name="account-group-outline" color={String(color)} /> }} />
      <Tabs.Screen name="records" options={{ title: t('tabs.records'), tabBarIcon: ({ color }) => <Icon name="format-list-bulleted" color={String(color)} /> }} />
    </Tabs>
  );
}
