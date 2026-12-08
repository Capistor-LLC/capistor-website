import { localeTag, useLocale } from "../i18n/locale";

export function useCalendarLanguage() {
  const { lang } = useLocale();
  const locale = localeTag(lang);
  const text = (en: string, ar: string) => lang === "ar" ? ar : en;
  return { locale, text, rtl: lang === "ar" };
}
