/*
 * Page-builder documents (lifted from Legacy's custom-pages.ts).
 *
 * A custom page is a hero (page header), then sections. A section has a column layout and holds
 * blocks in each column. Blocks are described with the same Field schema as the rest of the
 * content, so the back office edits them with the generic form editor.
 *
 * The same sections can be added to the site's existing pages, where each one has a spot
 * (`place`): under the page header ('top'), after one of the page's own sections
 * ('after:<key of that section>'), or at the end of the page (the default).
 */
import type { Field, ImageValue, Label, VideoValue } from '../fields.js';

export type CPBlock = { id: string; type: string; data: Record<string, any>; hidden?: boolean };

export type CPSection = {
  id: string;
  layout: string;
  /** One of the builder's `sectionBackgrounds`. */
  bg: string;
  /** One of the builder's `sectionSpacing`. */
  space: string;
  width: 'wide' | 'narrow';
  valign: 'top' | 'center';
  anchor?: string;
  hidden?: boolean;
  /** Only for sections added to an existing page: 'top', 'after:<key>', or nothing (at its end). */
  place?: string;
  columns: CPBlock[][];
};

export type CPHero = {
  /** One of the builder's `heroStyles`. */
  style: string;
  eyebrow: string;
  title: string;
  lead: string;
  image: ImageValue;
  /** Shown in place of the image, which stays its still picture. Absent when the header has none. */
  video?: VideoValue;
  crumbs: boolean;
  buttons: { label: string; href: string }[];
  /** How the header looks, when an editor chose it; absent, the site's design decides. */
  align?: 'start' | 'center';
  height?: 'sm' | 'md' | 'full';
  overlay?: 'none' | 'light' | 'strong';
};

export type CPSeo = { title: string; description: string; image: ImageValue; noindex: boolean };

export type CPDoc = { hero: CPHero; sections: CPSection[]; seo: CPSeo };

/** Where links to a custom page appear: a main-menu group, a footer column, or a "see also" band on another page. */
export type CPPlacement =
  | {
      id: string;
      kind: 'header';
      group: string;
      groupLabel?: string;
      label: string;
      small?: string;
      position: 'start' | 'end';
    }
  | { id: string; kind: 'footer'; column: string; label: string; position: 'start' | 'end' }
  | { id: string; kind: 'page'; route: string; label: string; text?: string };

/**
 * A custom page. Each language version is its own page with its own route; the versions of one
 * page share a `translationGroup` (DECISIONS.md D7).
 */
export type CustomPage = {
  id: number;
  locale: string;
  translationGroup: string;
  route: string;
  title: string;
  published: boolean;
  doc: CPDoc;
  placements: CPPlacement[];
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
};

export type Option = { value: string; label: Label };
export type ColorOption = Option & { swatch?: string };
export type LayoutDef = { key: string; label: Label; cols: number[] };

export type BlockDef = {
  type: string;
  label: Label;
  description?: Label;
  /** One of the builder's `categories`. */
  category: string;
  /** Phosphor icon name, mapped in the back office. */
  icon?: string;
  fields: Field[];
  defaults: Record<string, any>;
};

export type TextStylePart = 'font' | 'size' | 'weight' | 'color' | 'align' | 'italic' | 'upper';
export type TextStyle = {
  font?: string;
  weight?: string;
  color?: string;
  custom?: string;
  align?: string;
  italic?: boolean;
  upper?: boolean;
};

export type TextStyleConfig = {
  /** Which settings each block type offers in the "text style" panel. */
  parts: Record<string, TextStylePart[]>;
  fonts: (Option & { css: string })[];
  sizes: Option[];
  weights: Option[];
  aligns: Option[];
  /** The site's colours. Value '' means automatic. */
  colors: (Option & { hex: string })[];
};
