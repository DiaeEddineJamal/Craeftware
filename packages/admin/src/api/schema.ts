/*
 * The site definition as the API sends it (GET /api/admin/schema): every screen is built from it,
 * so one back office serves every client (DECISIONS.md D27).
 */
import { useQuery } from '@tanstack/react-query';
import type { Brand, CollectionDef, Field, FormDef, Label, Locale, PageDef, SettingsDef } from '@craeftware/schema';
import { api } from './client';

export type Permission = { key: string; label: Label; group: Label; groupKey: string; description?: Label };

export type AdminSchema = {
  name: string;
  siteUrl: string | null;
  locales: Locale[];
  defaultLocale: string;
  localizeByDefault: boolean;
  pages: PageDef[];
  collections: CollectionDef[];
  settings: SettingsDef[];
  forms: FormDef[];
  brand: Brand;
  permissions: Permission[];
  builder: {
    blocks: {
      type: string;
      label: Label;
      description?: Label;
      icon?: string;
      category?: string;
      fields: Field[];
      defaults?: any;
    }[];
    categories: { value: string; label: Label }[];
    layouts: { key: string; label: Label; cols: number[] }[];
    sectionBackgrounds: { value: string; label: Label; dark?: boolean }[];
    sectionSpacing: { value: string; label: Label }[];
    heroStyles: { value: string; label: Label }[];
    textStyle: unknown;
    templates: {
      key: string;
      label: Label;
      description?: Label;
      /** Whether the page has a header, and the blocks of its sections' columns: enough to draw it. */
      header?: boolean;
      outline?: string[][][];
    }[];
    /** Where the site shows an unsaved new page: `<previewRoute>?t=<token>` (docs/preview-protocol.md). */
    previewRoute?: string;
    heroFields: Field[];
    seoFields: Field[];
  };
};

export function useSchema() {
  return useQuery({
    queryKey: ['schema'],
    queryFn: () => api<AdminSchema>('/api/admin/schema'),
    staleTime: Infinity,
  });
}
