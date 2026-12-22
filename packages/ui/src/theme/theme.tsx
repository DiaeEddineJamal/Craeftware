/* Light, dark or the system's choice (BRIEF §4.2: dark mode from day one), plus the brand accent. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { applyBrand } from './brand';

export type ThemeMode = 'system' | 'light' | 'dark';

type Theme = { mode: ThemeMode; dark: boolean; setMode(m: ThemeMode): void; setBrand(primary?: string): void };
const Ctx = createContext<Theme | null>(null);

const systemDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;

/**
 * `storageKey`: where the choice is kept, one per app (`fk-admin-theme`, `fk-platform-theme`).
 * `defaultMode`: the theme of someone who has not chosen one (a client may prefer light or dark).
 * `accent`: the colour used until `setBrand` gives one (the platform's own; the back office waits for the client's).
 */
export function ThemeProvider({
  storageKey,
  accent,
  defaultMode = 'system',
  children,
}: {
  storageKey: string;
  defaultMode?: ThemeMode;
  accent?: string;
  children: ReactNode;
}) {
  const [mode, setModeState] = useState<ThemeMode>(
    () => (localStorage.getItem(storageKey) as ThemeMode | null) ?? defaultMode,
  );
  const [system, setSystem] = useState(systemDark);
  const [brand, setBrand] = useState<string | undefined>(accent);
  const dark = mode === 'dark' || (mode === 'system' && system);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setSystem(mq.matches);
    mq?.addEventListener('change', on);
    return () => mq?.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    applyBrand(brand, dark);
  }, [dark, brand]);

  const value = useMemo<Theme>(
    () => ({
      mode,
      dark,
      setMode: (m) => {
        localStorage.setItem(storageKey, m);
        setModeState(m);
      },
      setBrand,
    }),
    [mode, dark, storageKey],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): Theme {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside <ThemeProvider>');
  return v;
}
