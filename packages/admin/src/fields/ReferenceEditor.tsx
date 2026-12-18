/*
 * A reference to items of another collection, stored by slug (one, or a list for `multiple`).
 * A searchable list of that collection's items; a stored slug that no longer exists stays visible.
 */
import { CaretUpDown, Check, X } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/api/client';
import { useSchema } from '@/api/schema';
import { useI18n } from '@/i18n/i18n';
import { Badge } from '@/ui/base/badge';
import { Button } from '@/ui/base/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/ui/base/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/base/popover';
import type { EditorProps } from './FieldEditor';

type Entry = { id: number; slug?: string; [k: string]: any };

export function useCollectionItems(name: string) {
  return useQuery({
    queryKey: ['collection', name, 'options'],
    queryFn: () => api<Entry[]>(`/api/admin/collections/${encodeURIComponent(name)}`),
    staleTime: 60_000,
  });
}

export function ReferenceEditor({ id, field, value, onChange }: EditorProps<string | string[] | undefined>) {
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const [open, setOpen] = useState(false);
  const collection = field.type === 'reference' ? field.collection : '';
  const items = useCollectionItems(collection);
  if (field.type !== 'reference') return null;
  const def = schema?.collections.find((c) => c.name === collection);
  const multiple = !!field.multiple;
  const selected = (multiple ? (Array.isArray(value) ? value : []) : value ? [String(value)] : []).filter(Boolean);
  const keyOf = (e: Entry) => String(e.slug ?? e.id);
  const titleOf = (k: string) => {
    const e = items.data?.find((x) => keyOf(x) === k);
    if (!e) return items.isPending ? k : t('unknown_item', { id: k });
    const v = def ? e[def.titleField] : undefined;
    return (typeof v === 'object' && v ? Object.values(v)[0] : v) || k;
  };
  const pick = (k: string) => {
    if (!multiple) {
      onChange(k === value ? '' : k);
      setOpen(false);
      return;
    }
    onChange(selected.includes(k) ? selected.filter((x) => x !== k) : [...selected, k]);
  };

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="justify-between"
          >
            <span className="truncate">
              {multiple
                ? selected.length
                  ? t('n_selected', { n: selected.length })
                  : t('choose')
                : selected[0]
                  ? String(titleOf(selected[0]))
                  : t('choose')}
            </span>
            <CaretUpDown className="opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
          <Command>
            <CommandInput placeholder={t('search_in', { name: def ? label(def.label) : collection })} />
            <CommandList>
              <CommandEmpty>{t('palette_none')}</CommandEmpty>
              {(items.data ?? []).map((e) => {
                const k = keyOf(e);
                return (
                  <CommandItem key={k} value={`${titleOf(k)} ${k}`} onSelect={() => pick(k)}>
                    <Check className={selected.includes(k) ? 'opacity-100' : 'opacity-0'} />
                    <span className="truncate">{String(titleOf(k))}</span>
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {multiple && selected.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {selected.map((k) => (
            <li key={k}>
              <Badge variant="secondary" className="gap-1 pe-1">
                <span className="max-w-56 truncate">{String(titleOf(k))}</span>
                <button
                  type="button"
                  onClick={() => pick(k)}
                  aria-label={`${t('remove')} ${String(titleOf(k))}`}
                  className="rounded-sm hover:bg-accent"
                >
                  <X className="size-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
