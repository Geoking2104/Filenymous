import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { catalogA } from "@/lib/talk/catalog-a";
import { catalogB } from "@/lib/talk/catalog-b";
import { catalogC } from "@/lib/talk/catalog-c";
import { catalogD } from "@/lib/talk/catalog-d";
import { catalogE } from "@/lib/talk/catalog-e";
import { intlOf, isLocale, LOCALES, type Locale } from "@/lib/talk/locales";
import { cn } from "@/lib/cn";

const LANG_KEY = "filenymous-talk-lang";
const MESSAGES: Record<string, Record<Locale, string>> = { ...catalogA, ...catalogB, ...catalogC, ...catalogD, ...catalogE };

type Vars = Record<string, string | number>;

function translate(locale: Locale, key: string, vars?: Vars) {
  const raw = MESSAGES[key]?.[locale] ?? MESSAGES[key]?.fr ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] == null ? "" : String(vars[name])));
}

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, vars?: Vars) => string;
  intl: string;
};

const Ctx = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("fr");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      if (isLocale(saved)) {
        setLocaleState(saved);
        return;
      }
      const nav = navigator.language.toLowerCase();
      const hit = LOCALES.find((item) => nav === item.id || nav.startsWith(`${item.id}-`));
      if (hit) setLocaleState(hit.id);
    } catch {
      /* keep French */
    }
  }, []);

  useEffect(() => {
    const found = LOCALES.find((item) => item.id === locale);
    document.documentElement.lang = intlOf(locale);
    document.documentElement.dir = found?.dir ?? "ltr";
    try {
      localStorage.setItem(LANG_KEY, locale);
    } catch {
      /* private mode */
    }
  }, [locale]);

  const setLocale = useCallback((next: Locale) => setLocaleState(next), []);
  const t = useCallback((key: string, vars?: Vars) => translate(locale, key, vars), [locale]);
  return <Ctx.Provider value={{ locale, setLocale, t, intl: intlOf(locale) }}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const value = useContext(Ctx);
  if (!value) throw new Error("i18n");
  return value;
}

export function systemText(body: string, t: I18nValue["t"]) {
  if (!body.startsWith("sys.")) return body;
  const [key, name = ""] = body.split("|");
  return t(key, { name });
}

export function personName(name: string, t: I18nValue["t"]) {
  if (name === "Invité") return t("guest");
  if (name === "Siège") return t("desk.seat");
  return name;
}

export function LanguageSelect({ names = false, className }: { names?: boolean; className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className={cn("flex min-h-11 items-center", className)}>
      <span className="sr-only">{t("lang")}</span>
      <select
        value={locale}
        aria-label={t("lang")}
        onChange={(event) => {
          const next = event.target.value;
          if (isLocale(next)) setLocale(next);
        }}
        className="bg-input text-fg h-11 w-full rounded-lg px-2 text-sm"
      >
        {LOCALES.map((item) => (
          <option key={item.id} value={item.id}>
            {names ? item.label : item.id.toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}
