/*
 * The Atelier's choices for a request (DECISIONS.md D115): the model and its effort, per CLI and kept
 * for next time, and a skill picked from / in the message box. The server checks every choice
 * against the CLI's own lists before it reaches a command line.
 */
import { Brain, Lightning, Sparkle, X } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@frescokit/ui/dropdown-menu';
import { cn } from '@frescokit/ui/lib/utils';
import { api } from '@/api';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';

export type CliName = 'claude' | 'codex';
export type ModelChoice = { id: string; label: string; efforts: string[]; defaultEffort: string | null };
export type Skill = { name: string; description: string };
type Choice = { model?: string; effort?: string };

const KEY = 'fk-atelier-choice';

export const useModels = () =>
  useQuery({
    queryKey: ['ai-models'],
    queryFn: () => api<Record<CliName, ModelChoice[]>>('/api/ai/models'),
    staleTime: 5 * 60_000,
  });

export const useSkills = (projectId: string) =>
  useQuery({
    queryKey: ['ai-skills', projectId],
    queryFn: () => api<Record<CliName, Skill[]>>(`/api/projects/${projectId}/ai/skills`),
    staleTime: 60_000,
  });

/** The model and effort picked for each CLI, kept between visits. */
export function useAtelierChoice() {
  const [all, setAll] = useState<Partial<Record<CliName, Choice>>>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '{}');
    } catch {
      return {};
    }
  });
  const set = useCallback((cli: CliName, next: Choice) => {
    setAll((prev) => {
      const merged = { ...prev, [cli]: next };
      localStorage.setItem(KEY, JSON.stringify(merged));
      return merged;
    });
  }, []);
  return { all, set };
}

const pill =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring';

/**
 * The model and its effort in one menu, as Claude's desktop app shows them: "Opus · High".
 * "Default" leaves the choice to the CLI; the efforts are the model's own.
 */
export function ChoiceMenu({
  models,
  fallbackEfforts,
  value,
  onChange,
}: {
  models: ModelChoice[];
  fallbackEfforts: string[];
  value: { model?: string; effort?: string };
  onChange(next: { model?: string; effort?: string }): void;
}) {
  const { t } = useI18n();
  const current = models.find((m) => m.id === value.model);
  const efforts = current ? current.efforts : fallbackEfforts;
  const effortLabel = (e: string) => t(`ai_effort_${e}` as MessageKey);
  const label = [
    current?.label ?? t('ai_model_default'),
    value.effort && efforts.includes(value.effort) ? effortLabel(value.effort) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>
        <button type="button" className={pill} aria-label={t('ai_choose_model', { name: label })}>
          {value.effort === 'low' ? <Lightning className="size-4" /> : <Sparkle className="size-4" />}
          <span className="max-w-40 truncate">{label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuLabel>{t('ai_model_section')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value.model ?? ''}
          onValueChange={(v: string) => {
            const next = models.find((m) => m.id === v);
            // an effort the new model does not have goes back to the default
            onChange({
              model: v || undefined,
              effort: next && value.effort && !next.efforts.includes(value.effort) ? undefined : value.effort,
            });
          }}
        >
          <DropdownMenuRadioItem value="">{t('ai_model_default')}</DropdownMenuRadioItem>
          {models
            .filter((m) => m.id !== 'default')
            .map((m) => (
              <DropdownMenuRadioItem key={m.id} value={m.id}>
                {m.label}
              </DropdownMenuRadioItem>
            ))}
        </DropdownMenuRadioGroup>
        {efforts.length ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>
              <span className="flex items-center gap-1.5">
                <Brain className="size-3.5" />
                {t('ai_effort')}
              </span>
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={value.effort ?? ''}
              onValueChange={(v: string) => onChange({ model: value.model, effort: v || undefined })}
            >
              <DropdownMenuRadioItem value="">{t('ai_effort_default')}</DropdownMenuRadioItem>
              {efforts.map((e) => (
                <DropdownMenuRadioItem key={e} value={e}>
                  {effortLabel(e)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The skill picked, as a chip above the message box. */
export function SkillChip({ name, onRemove }: { name: string; onRemove(): void }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 font-mono text-xs">
      /{name}
      <button
        type="button"
        aria-label={t('ai_skill_remove', { name })}
        onClick={onRemove}
        className="-me-1 rounded-full p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

/**
 * The skills that match what follows a / at the start of the message, above the message box; the
 * arrow keys move, Enter or Tab picks, Escape closes.
 */
export function useSkillMenu(skills: Skill[], prompt: string, pick: (name: string) => void) {
  const query = /^\/([\w:.-]*)$/.exec(prompt)?.[1];
  const matches =
    query === undefined ? [] : skills.filter((s) => s.name.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const open = matches.length > 0 && !closed;
  const last = useRef(prompt);
  useEffect(() => {
    if (last.current !== prompt) {
      last.current = prompt;
      setActive(0);
      setClosed(false);
    }
  }, [prompt]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') setActive((a) => (a + 1) % matches.length);
    else if (e.key === 'ArrowUp') setActive((a) => (a - 1 + matches.length) % matches.length);
    else if (e.key === 'Enter' || e.key === 'Tab') pick(matches[active]!.name);
    else if (e.key === 'Escape') setClosed(true);
    else return;
    e.preventDefault();
  };
  return { open, matches, active, onKeyDown, pick };
}

export function SkillMenu({ menu }: { menu: ReturnType<typeof useSkillMenu> }) {
  const { t } = useI18n();
  if (!menu.open) return null;
  return (
    <div
      role="listbox"
      aria-label={t('ai_skills')}
      className="absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-xl border bg-popover p-1 shadow-lg"
    >
      {menu.matches.map((s, i) => (
        <button
          key={s.name}
          type="button"
          role="option"
          aria-selected={i === menu.active}
          onMouseDown={(e) => {
            e.preventDefault();
            menu.pick(s.name);
          }}
          className={cn(
            'grid w-full gap-0.5 rounded-lg px-3 py-2 text-start',
            i === menu.active ? 'bg-accent' : 'hover:bg-accent/60',
          )}
        >
          <span className="font-mono text-sm">/{s.name}</span>
          {s.description ? <span className="line-clamp-1 text-xs text-muted-foreground">{s.description}</span> : null}
        </button>
      ))}
    </div>
  );
}
