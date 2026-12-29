/*
 * A reference to items of another collection, stored by slug (one, or a list for `multiple`).
 * beUI's combobox (one) or multi-select (a list): type to search that collection's items. A
 * stored slug that no longer exists stays visible, named as unknown.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@craeftware/ui/motion/combobox';
import {
  MultiSelect,
  MultiSelectContent,
  MultiSelectEmpty,
  MultiSelectInput,
  MultiSelectItem,
  MultiSelectList,
  MultiSelectTrigger,
  MultiSelectValue,
} from '@craeftware/ui/motion/multi-select';
import type { EditorProps } from './FieldEditor';

type Entry = { id: number; slug?: string; [k: string]: any };

export function useCollectionItems(name: string) {
  return useQuery({
    queryKey: ['collection', name, 'options'],
    queryFn: () => api<Entry[]>(`/api/admin/collections/${encodeURIComponent(name)}`),
    staleTime: 60_000,
  });
}

// our density and radius on beUI's fields
const FIELD = 'min-h-8 min-w-0 rounded-md px-2.5';

export function ReferenceEditor({ id, field, value, onChange }: EditorProps<string | string[] | undefined>) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const collection = field.type === 'reference' ? field.collection : '';
  const items = useCollectionItems(collection);
  if (field.type !== 'reference') return null;
  const def = schema?.collections.find((c) => c.name === collection);
  const multiple = !!field.multiple;
  const selected = (multiple ? (Array.isArray(value) ? value : []) : value ? [String(value)] : []).filter(Boolean);
  const keyOf = (e: Entry) => String(e.slug ?? e.id);
  const titleOf = (e: Entry) => {
    const v = def ? e[def.titleField] : undefined;
    return String((typeof v === 'object' && v ? Object.values(v)[0] : v) || keyOf(e));
  };
  const options = (items.data ?? []).map((e) => ({ key: keyOf(e), title: titleOf(e) }));
  // stored keys the collection no longer has stay choosable, so they show and can be removed
  const missing = items.isPending ? [] : selected.filter((k) => !options.some((o) => o.key === k));
  const all = [...options, ...missing.map((k) => ({ key: k, title: t('unknown_item', { id: k }) }))];
  const placeholder = t('search_in', { name: def ? label(def.label) : collection });
  const rows = all.map((o) =>
    multiple ? (
      <MultiSelectItem key={o.key} value={o.key} textValue={o.title} keywords={[o.key]}>
        {o.title}
      </MultiSelectItem>
    ) : (
      <ComboboxItem key={o.key} value={o.key} textValue={o.title} keywords={[o.key]}>
        {o.title}
      </ComboboxItem>
    ),
  );

  if (multiple)
    return (
      <MultiSelect value={selected} onValueChange={onChange}>
        <MultiSelectTrigger className={`${FIELD} py-1`}>
          <MultiSelectValue placeholder={t('choose')} chipClassName="h-6 rounded-md" />
          <MultiSelectInput id={id} placeholder={placeholder} />
        </MultiSelectTrigger>
        <MultiSelectContent>
          <MultiSelectList>
            {rows}
            <MultiSelectEmpty>{t('palette_none')}</MultiSelectEmpty>
          </MultiSelectList>
        </MultiSelectContent>
      </MultiSelect>
    );

  return (
    <Combobox value={selected[0] ?? ''} onValueChange={(k) => onChange(k === value ? '' : k)}>
      <ComboboxTrigger className={FIELD}>
        <ComboboxInput id={id} placeholder={selected.length ? undefined : t('choose')} className="h-8" />
      </ComboboxTrigger>
      <ComboboxContent>
        <ComboboxList>
          {rows}
          <ComboboxEmpty>{t('palette_none')}</ComboboxEmpty>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
