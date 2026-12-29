/*
 * Page-builder document operations, as pure functions over the sections of a page (Legacy's
 * Builder.tsx helpers, generic): the canvases and the live-canvas messages all go through these.
 * New sections and blocks take their defaults from the site's builder config (/api/admin/schema).
 */
import { sectionZone, uid, zonePlace, type CPBlock, type CPSection } from '@craeftware/schema';
import type { AdminSchema } from '@/api/schema';

export type Sections = CPSection[];
export type Sel = { kind: 'block' | 'section'; id: string } | { kind: 'hero' | 'seo' | 'links' } | null;
export type BlockTarget = { sid: string; col: number; index: number };

const clone = <T>(v: T): T => structuredClone(v);

export function newSection(schema: AdminSchema, layout?: string, place?: string): CPSection {
  const b = schema.builder;
  const l = b.layouts.find((x) => x.key === layout) ?? b.layouts[0]!;
  return {
    id: uid('s'),
    layout: l.key,
    bg: b.sectionBackgrounds[0]?.value ?? 'white',
    space: b.sectionSpacing[0]?.value ?? 'md',
    width: 'wide',
    valign: 'top',
    ...(zonePlace(place) ? { place: zonePlace(place) } : {}),
    columns: l.cols.map(() => []),
  };
}

export function newBlock(schema: AdminSchema, type: string): CPBlock {
  const def = schema.builder.blocks.find((x) => x.type === type);
  return { id: uid('b'), type, data: clone(def?.defaults ?? {}) };
}

export function locate(sections: Sections, blockId: string) {
  for (let si = 0; si < sections.length; si++)
    for (let ci = 0; ci < sections[si]!.columns.length; ci++) {
      const bi = sections[si]!.columns[ci]!.findIndex((b) => b.id === blockId);
      if (bi >= 0) return { si, ci, bi, block: sections[si]!.columns[ci]![bi]! };
    }
  return null;
}

const mapSection = (sections: Sections, id: string, fn: (s: CPSection) => CPSection) =>
  sections.map((s) => (s.id === id ? fn(s) : s));

export function insertBlock(sections: Sections, to: BlockTarget, block: CPBlock): Sections {
  return mapSection(sections, to.sid, (s) => ({
    ...s,
    columns: s.columns.map((c, i) => {
      if (i !== Math.min(to.col, s.columns.length - 1)) return c;
      const n = c.slice();
      n.splice(Math.max(0, Math.min(to.index, n.length)), 0, block);
      return n;
    }),
  }));
}

export function removeBlock(sections: Sections, id: string): Sections {
  return sections.map((s) => ({ ...s, columns: s.columns.map((c) => c.filter((b) => b.id !== id)) }));
}

export function updateBlock(sections: Sections, block: CPBlock): Sections {
  return sections.map((s) => ({ ...s, columns: s.columns.map((c) => c.map((b) => (b.id === block.id ? block : b))) }));
}

/** Moves a block to a column and position (an index counted as if the block were not there). */
export function moveBlock(sections: Sections, id: string, to: BlockTarget): Sections {
  const at = locate(sections, id);
  if (!at) return sections;
  let index = to.index;
  if (sections[at.si]!.id === to.sid && at.ci === to.col && at.bi < index) index--;
  return insertBlock(removeBlock(sections, id), { ...to, index }, at.block);
}

/** One step up or down in its column, or into the previous / next section when at the edge. */
export function stepBlock(sections: Sections, id: string, dir: -1 | 1): Sections {
  const at = locate(sections, id);
  if (!at) return sections;
  const col = sections[at.si]!.columns[at.ci]!;
  if (at.bi + dir >= 0 && at.bi + dir < col.length)
    return moveBlock(sections, id, { sid: sections[at.si]!.id, col: at.ci, index: at.bi + (dir > 0 ? 2 : -1) });
  const other = sections[at.si + dir];
  if (!other) return sections;
  const c = Math.min(at.ci, other.columns.length - 1);
  return moveBlock(sections, id, { sid: other.id, col: c, index: dir > 0 ? 0 : other.columns[c]!.length });
}

export function duplicateBlock(sections: Sections, id: string): [Sections, string] {
  const at = locate(sections, id);
  if (!at) return [sections, id];
  const copy = { ...clone(at.block), id: uid('b') };
  return [insertBlock(sections, { sid: sections[at.si]!.id, col: at.ci, index: at.bi + 1 }, copy), copy.id];
}

export function updateSection(sections: Sections, section: CPSection): Sections {
  return mapSection(sections, section.id, () => section);
}

/** A new layout; blocks of columns that no longer exist go to the last column. */
export function withLayout(schema: AdminSchema, s: CPSection, layout: string): CPSection {
  const l = schema.builder.layouts.find((x) => x.key === layout);
  if (!l) return s;
  const n = l.cols.length;
  const cols = s.columns.slice(0, n).map((c) => c.slice());
  while (cols.length < n) cols.push([]);
  s.columns.slice(n).forEach((extra) => cols[n - 1]!.push(...extra));
  return { ...s, layout: l.key, columns: cols };
}

/** Index of the section among those of the same zone (page blocks), or overall (custom pages). */
export function zoneOf(s: CPSection) {
  return sectionZone(s);
}

/** Moves a section to a position among the sections of a zone. */
export function moveSection(sections: Sections, id: string, index: number, zone?: string): Sections {
  const s = sections.find((x) => x.id === id);
  if (!s) return sections;
  const rest = sections.filter((x) => x.id !== id);
  const moved: CPSection = zone === undefined ? s : { ...s, place: zonePlace(zone) };
  if (zone === undefined) {
    const out = rest.slice();
    out.splice(Math.max(0, Math.min(index, out.length)), 0, moved);
    return out;
  }
  // insert before the index-th section of that zone, or after its last one
  const inZone = rest.filter((x) => sectionZone(x) === sectionZone(moved));
  const anchor = inZone[index];
  const at = anchor ? rest.indexOf(anchor) : inZone.length ? rest.indexOf(inZone.at(-1)!) + 1 : rest.length;
  const out = rest.slice();
  out.splice(at, 0, moved);
  return out;
}

export function stepSection(sections: Sections, id: string, dir: -1 | 1): Sections {
  const s = sections.find((x) => x.id === id);
  if (!s) return sections;
  const zone = sectionZone(s);
  const same = sections.filter((x) => sectionZone(x) === zone);
  const i = same.indexOf(s);
  if (i + dir < 0 || i + dir >= same.length) return sections;
  return moveSection(sections, id, i + dir + (dir > 0 ? 0 : 0), zone);
}

export function duplicateSection(sections: Sections, id: string): [Sections, string] {
  const i = sections.findIndex((x) => x.id === id);
  if (i < 0) return [sections, id];
  const copy = clone(sections[i]!);
  copy.id = uid('s');
  copy.columns = copy.columns.map((c) => c.map((b) => ({ ...b, id: uid('b') })));
  const out = sections.slice();
  out.splice(i + 1, 0, copy);
  return [out, copy.id];
}

export const removeSection = (sections: Sections, id: string) => sections.filter((x) => x.id !== id);
