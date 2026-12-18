/* Breadcrumbs: each screen says where it is; the header shows it. */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Crumb = { label: string; to?: string };
const Ctx = createContext<{ crumbs: Crumb[]; set(c: Crumb[]): void } | null>(null);

export function CrumbsProvider({ children }: { children: ReactNode }) {
  const [crumbs, set] = useState<Crumb[]>([]);
  return <Ctx.Provider value={{ crumbs, set }}>{children}</Ctx.Provider>;
}

export const useCrumbList = () => useContext(Ctx)?.crumbs ?? [];

/** Called by a screen with its trail, e.g. [{ label: 'Pages', to: '/pages' }, { label: 'Accueil' }]. */
export function useCrumbs(crumbs: Crumb[]) {
  const set = useContext(Ctx)?.set; // a state setter: stable across renders
  const key = JSON.stringify(crumbs);
  useEffect(() => {
    set?.(JSON.parse(key) as Crumb[]);
  }, [set, key]);
}
