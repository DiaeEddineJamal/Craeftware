/*
 * A form built from fields (BRIEF §3: the back office builds its forms from the schema). Values are
 * the document in the language being edited (DECISIONS.md D17); `hint` is the same document in the
 * default language, shown in empty translations.
 */
import { Translate } from '@phosphor-icons/react';
import { Fragment, useId, useRef } from 'react';
import type { Field } from '@craeftware/schema';
import { useI18n } from '@/i18n/i18n';
import { Tooltip, TooltipContent, TooltipTrigger } from '@craeftware/ui/tooltip';
import { cn } from '@craeftware/ui/lib/utils';
import { useEdit, useLocalized } from './context';
import { FieldEditor } from './FieldEditor';
import { FieldPath, useFieldPath, useRevealField } from './reveal';

type Data = Record<string, any>;

export function FieldsForm({
  fields,
  value,
  onChange,
  hint,
  className,
}: {
  fields: readonly Field[];
  value: Data | undefined;
  onChange(next: Data): void;
  hint?: Data;
  className?: string;
}) {
  const { label } = useI18n();
  const data = value ?? {};
  const part = (f?: Field) => (f?.part ? label(f.part) : '');
  // two columns where the form itself has room: a side panel or an item of a list may have none
  return (
    <div className={cn('@container', className)}>
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @sm:grid-cols-2">
        {fields.map((field, i) => (
          <Fragment key={field.name}>
            {part(field) && part(field) !== part(fields[i - 1]) ? (
              <h3
                className={cn('col-span-full text-xs font-medium text-muted-foreground', i > 0 && 'mt-2 border-t pt-5')}
              >
                {part(field)}
              </h3>
            ) : null}
            <FieldRow
              field={field}
              value={data[field.name]}
              hint={hint?.[field.name]}
              onChange={(v) => onChange({ ...data, [field.name]: v })}
            />
          </Fragment>
        ))}
      </div>
    </div>
  );
}

function FieldRow({ field, value, hint, onChange }: { field: Field; value: any; hint: any; onChange(v: any): void }) {
  const id = useId();
  const { label } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const path = useFieldPath() + field.name;
  useRevealField(path, row);
  const localized = useLocalized(field);
  const wide = !field.half || field.type === 'group' || field.type === 'list';
  // groups and lists have their own frame and title; a switch carries its label beside it
  const fieldset = field.type === 'group' || field.type === 'list';
  return (
    <div ref={row} className={cn('flex min-w-0 scroll-mt-32 flex-col gap-1.5', wide && 'col-span-full')}>
      {fieldset || field.type === 'boolean' ? null : (
        <FieldLabel htmlFor={id} text={label(field.label)} localized={localized} />
      )}
      <FieldPath value={`${path}.`}>
        <FieldEditor id={id} field={field} value={value} hint={hint} onChange={onChange} />
      </FieldPath>
      {field.help ? (
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          {label(field.help)}
        </p>
      ) : null}
    </div>
  );
}

export function FieldLabel({ htmlFor, text, localized }: { htmlFor?: string; text: string; localized: boolean }) {
  const { t } = useI18n();
  const { locale } = useEdit();
  return (
    <div className="flex items-center gap-1.5">
      <label htmlFor={htmlFor} id={htmlFor ? `${htmlFor}-label` : undefined} className="text-sm font-medium">
        {text}
      </label>
      {localized ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className="inline-flex h-4 items-center gap-0.5 rounded-[4px] border px-1 font-mono text-[10px] uppercase text-foreground-subtle"
              aria-label={t('per_language')}
            >
              <Translate className="size-3" />
              {locale.code}
            </span>
          </TooltipTrigger>
          <TooltipContent>{t('per_language')}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}
