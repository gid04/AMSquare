// App language. English strings are the keys; French translations live in ./fr.ts.
// A string without a translation shows in English, so nothing ever renders blank.
import React, { createContext, useContext, useMemo } from 'react';
import { fr } from './fr';

export type Lang = 'en' | 'fr';

// The two languages AMSquare speaks, as stored on the user (users.language).
export const LANGUAGES: { value: string; label: string; lang: Lang }[] = [
  { value: 'English', label: 'English', lang: 'en' },
  { value: 'French', label: 'Français', lang: 'fr' },
];

const LANG_KEY = 'amsquare_lang';

export function langOf(language?: string | null): Lang {
  const v = String(language || '').toLowerCase();
  return v === 'french' || v === 'français' || v === 'francais' || v === 'fr' ? 'fr' : 'en';
}

// Before sign-in there is no account setting: use the last choice on this device, then the browser's.
export function deviceLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch { /* private mode */ }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export function rememberLang(lang: Lang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ }
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}

type Vars = Record<string, string | number>;

const EN: Record<string, string> = {
  'floating.hello': 'Hello{name}!\nI am {agent}, your acting Chief Financial Officer.',
  'floating.welcome': 'Hello! I am {agent}, your acting Chief Financial Officer.\nHow can I assist you today?',
  'agent.welcome': "Hello{name}! I'm {agent}, your financial agent. I can see this business's transactions, invoices, services and team in AMSquare. What would you like to look at?",
};

export function translate(lang: Lang, key: string, vars?: Vars): string {
  let s = (lang === 'fr' ? fr[key] : undefined) ?? EN[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

type Ctx = { lang: Lang; locale: string; t: (key: string, vars?: Vars) => string };

const I18nContext = createContext<Ctx>({ lang: 'en', locale: 'en-GB', t: (k, v) => translate('en', k, v) });

export const I18nProvider: React.FC<{ lang: Lang; children: React.ReactNode }> = ({ lang, children }) => {
  const value = useMemo<Ctx>(() => ({ lang, locale: lang === 'fr' ? 'fr-FR' : 'en-GB', t: (k, v) => translate(lang, k, v) }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export const useI18n = () => useContext(I18nContext);
