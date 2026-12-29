/* The identity the API wrote into the page (packages/api/src/brand.ts), read once. */
import type { BrandLook } from '@craeftware/schema';

export type Look = Omit<BrandLook, 'font'> & { font: { family: string } };

let read: Look | null | undefined;
/** The identity the page came with, if it did. */
export function pageLook(): Look | undefined {
  if (read === undefined)
    try {
      read = JSON.parse(document.getElementById('fk-brand')?.textContent || 'null') as Look | null;
    } catch {
      read = null;
    }
  return read ?? undefined;
}
