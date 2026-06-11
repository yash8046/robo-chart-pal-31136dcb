import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { resources, SUPPORTED_LANGUAGES, type LangCode } from './translations';

export const LANG_STORAGE_KEY = 'algoinsight_lang';

const supportedCodes = SUPPORTED_LANGUAGES.map(l => l.code) as string[];

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: resources as any,
    fallbackLng: 'en',
    supportedLngs: supportedCodes,
    nonExplicitSupportedLngs: true, // pt-BR → pt, en-GB → en, etc.
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: LANG_STORAGE_KEY,
      caches: ['localStorage'],
    },
    returnEmptyString: false,
  });

/** Programmatically change UI language and persist it. */
export async function setAppLanguage(code: LangCode): Promise<void> {
  try { localStorage.setItem(LANG_STORAGE_KEY, code); } catch {}
  await i18n.changeLanguage(code);
  try { document.documentElement.lang = code; } catch {}
}

/** Current 2-letter language code (e.g. 'en', 'hi'). */
export function getCurrentLang(): LangCode {
  const raw = (i18n.resolvedLanguage || i18n.language || 'en').slice(0, 2).toLowerCase();
  return (supportedCodes.includes(raw) ? raw : 'en') as LangCode;
}

export default i18n;
export { SUPPORTED_LANGUAGES };
export type { LangCode };
