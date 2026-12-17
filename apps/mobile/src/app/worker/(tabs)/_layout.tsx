import React from 'react';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../../components/ui';
import { tabScreenOptions } from '../../../components/tabs';

export default function WorkerTabs() {
  const { t } = useTranslation();
  return (
    <Tabs screenOptions={{ ...tabScreenOptions, tabBarStyle: { ...tabScreenOptions.tabBarStyle, minHeight: 70 }, tabBarLabelStyle: { ...tabScreenOptions.tabBarLabelStyle, fontSize: 14 } }}>
      <Tabs.Screen name="home" options={{ title: t('tabs.home'), tabBarIcon: ({ color }) => <Icon name="home-variant-outline" size={26} color={String(color)} /> }} />
      <Tabs.Screen name="records" options={{ title: t('tabs.records'), tabBarIcon: ({ color }) => <Icon name="notebook-outline" size={26} color={String(color)} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile'), tabBarIcon: ({ color }) => <Icon name="account-circle-outline" size={26} color={String(color)} /> }} />
    </Tabs>
  );
}
