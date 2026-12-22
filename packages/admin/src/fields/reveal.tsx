/*
 * Going to one field of a form, by its path (`hero.title`, `slides.0.text`): what is folded opens,
 * then the field comes into view with the cursor in it.
 */
import { createContext, useContext, useEffect, type RefObject } from 'react';

/** Where a form or a field is inside the document, `hero.` for the fields of the section `hero`. */
const At = createContext('');
export const FieldPath = At.Provider;
export const useFieldPath = () => useContext(At);

/** A field to go to: a new object each time. */
export type Reveal = { path: string };
/** Those already gone to: folding a section and opening it again doesn't take the cursor back there. */
const reached = new WeakSet<Reveal>();
const Target = createContext<Reveal | null>(null);
export const RevealProvider = Target.Provider;

/** Calls `open` when the field to go to is under `path`. */
export function useRevealInside(path: string, open: (rest: string) => void) {
  const target = useContext(Target);
  useEffect(() => {
    if (target && !reached.has(target) && target.path.startsWith(path)) open(target.path.slice(path.length));
    // only a new target opens anything
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
}

const FIRST = 'input:not([type=hidden]):not([type=file]), textarea, [contenteditable="true"], button';

export function useRevealField(path: string, ref: RefObject<HTMLElement | null>) {
  const target = useContext(Target);
  useEffect(() => {
    if (!target || reached.has(target) || target.path !== path || !ref.current) return;
    reached.add(target);
    ref.current.scrollIntoView({ block: 'center' });
    ref.current.querySelector<HTMLElement>(FIRST)?.focus({ preventScroll: true });
  }, [target, path, ref]);
}
