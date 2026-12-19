/*
 * The page header's content (D96): each screen says where it is (its breadcrumb, whose last step is
 * the page's h1) and puts its actions in the header's end slot, so title and actions sit in the same
 * row on every screen and no screen repeats its title under the header.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type Crumb = { label: string; to?: string };
type Header = {
  crumbs: Crumb[];
  set(c: Crumb[]): void;
  slot: HTMLElement | null;
  setSlot(el: HTMLElement | null): void;
};
const Ctx = createContext<Header | null>(null);

export function CrumbsProvider({ children }: { children: ReactNode }) {
  const [crumbs, set] = useState<Crumb[]>([]);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return <Ctx.Provider value={{ crumbs, set, slot, setSlot }}>{children}</Ctx.Provider>;
}

export const useCrumbList = () => useContext(Ctx)?.crumbs ?? [];

/** The header's action slot, for the shell to place. */
export const useActionSlot = () => useContext(Ctx)?.setSlot;

/** Called by a screen with its trail, e.g. [{ label: 'Pages', to: '/pages' }, { label: 'Accueil' }]. */
export function useCrumbs(crumbs: Crumb[]) {
  const set = useContext(Ctx)?.set; // a state setter: stable across renders
  const key = JSON.stringify(crumbs);
  useEffect(() => {
    set?.(JSON.parse(key) as Crumb[]);
  }, [set, key]);
}

/** A screen's actions, drawn at the end of the page header. Outside the shell (tests), in place. */
export function PageActions({ children }: { children: ReactNode }) {
  const ctx = useContext(Ctx);
  if (!ctx) return <>{children}</>;
  return ctx.slot ? createPortal(children, ctx.slot) : null;
}
