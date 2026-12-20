import React, { createContext, useContext, useEffect, useState } from 'react';

export type AppLang = 'th' | 'en';

interface LangContextValue {
  lang: AppLang;
  setLang: (next: AppLang) => void;
  toggleLang: () => void;
  t: (th: string, en: string) => string;
}

const STORAGE_KEY = 'meovv_lang';

const LangContext = createContext<LangContextValue>({
  lang: 'th',
  setLang: () => {},
  toggleLang: () => {},
  t: (th) => th
});

export const LangProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLang>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'th';
    } catch {
      return 'th';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, lang);
      document.documentElement.lang = lang;
    } catch {}
  }, [lang]);

  const setLang = (next: AppLang) => setLangState(next);
  const toggleLang = () => setLangState((prev) => (prev === 'th' ? 'en' : 'th'));
  const t = (th: string, en: string) => (lang === 'en' ? en : th);

  return (
    <LangContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </LangContext.Provider>
  );
};

export function useLang() {
  return useContext(LangContext);
}
