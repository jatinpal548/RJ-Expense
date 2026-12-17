import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { resources, type Lang } from '@rjps/translations';
import { prefs } from './secureStorage';

i18n.use(initReactI18next).init({
  resources,
  lng: 'hi',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnNull: false,
});

export async function loadSavedLanguage(): Promise<Lang | null> {
  const saved = (await prefs.get('lang')) as Lang | null;
  if (saved === 'hi' || saved === 'en') {
    await i18n.changeLanguage(saved);
    return saved;
  }
  return null;
}

export async function setLanguage(lang: Lang) {
  await prefs.set('lang', lang);
  await i18n.changeLanguage(lang);
}

export const currentLang = (): Lang => (i18n.language === 'en' ? 'en' : 'hi');
export default i18n;
