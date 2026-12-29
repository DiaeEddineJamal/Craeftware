/*
 * What changed between two versions, in words: the API names keys (`hero.title`, `__seo.title`,
 * `sections`), the back office says "Bandeau › Titre".
 */
import type { Field, Label } from '@craeftware/schema';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';

export type Named = {
  /** A page's sections, whose fields are one level down. */
  sections?: readonly { key: string; label: Label; fields: readonly Field[] }[];
  /** A flat document's fields. */
  fields?: readonly Field[];
};

export function useChanges(named: Named) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const nameOf = (path: string): string => {
    const [head = '', ...rest] = path.split('.');
    const inner = rest[0];
    const field = (fields: readonly Field[] | undefined, name?: string) => {
      const f = fields?.find((x) => x.name === name);
      return f ? label(f.label) : (name ?? '');
    };
    if (head === '__seo') return `${t('seo')} › ${field(schema?.builder.seoFields, inner)}`;
    if (head === 'sections') return t('change_sections');
    if (head === 'placements') return t('page_links');
    const section = named.sections?.find((s) => s.key === head);
    if (section) {
      if (!inner) return label(section.label);
      return `${label(section.label)} › ${inner === '_hidden' ? t('change_visibility') : field(section.fields, inner)}`;
    }
    if (named.fields?.some((f) => f.name === head)) return field(named.fields, head);
    if (head === 'hero')
      return inner === 'style'
        ? `${t('page_header')} › ${t('layout')}`
        : `${t('page_header')}${inner ? ` › ${field(schema?.builder.heroFields, inner)}` : ''}`;
    if (head === 'title') return t('page_title');
    if (head === 'route') return t('page_address');
    return path;
  };
  /** "Bandeau › Titre, Référencement › Titre et 2 de plus" */
  return (paths: readonly string[] | null | undefined, max = 3): string => {
    const names = [...new Set((paths ?? []).map(nameOf))].filter(Boolean);
    const list = names.slice(0, max).join(t('comma'));
    return names.length > max ? t('version_and_more', { list, n: names.length - max }) : list;
  };
}
