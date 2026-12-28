export const LOCALES = [
  { id: "fr", label: "Français", dir: "ltr" },
  { id: "en", label: "English", dir: "ltr" },
  { id: "de", label: "Deutsch", dir: "ltr" },
  { id: "it", label: "Italiano", dir: "ltr" },
  { id: "es", label: "Español", dir: "ltr" },
  { id: "ko", label: "한국어", dir: "ltr" },
  { id: "zh", label: "中文", dir: "ltr" },
  { id: "ar", label: "العربية", dir: "rtl" },
  { id: "ru", label: "Русский", dir: "ltr" },
  { id: "he", label: "עברית", dir: "rtl" },
] as const;

export type Locale = (typeof LOCALES)[number]["id"];

export function row(
  fr: string,
  en: string,
  de: string,
  it: string,
  es: string,
  ko: string,
  zh: string,
  ar: string,
  ru: string,
  he: string,
): Record<Locale, string> {
  return { fr, en, de, it, es, ko, zh, ar, ru, he };
}

export function intlOf(locale: Locale): string {
  const map: Record<Locale, string> = {
    fr: "fr-FR",
    en: "en-GB",
    de: "de-DE",
    it: "it-IT",
    es: "es-ES",
    ko: "ko-KR",
    zh: "zh-Hans",
    ar: "ar",
    ru: "ru-RU",
    he: "he-IL",
  };
  return map[locale];
}

export function isLocale(value: string | null): value is Locale {
  return LOCALES.some((item) => item.id === value);
}
