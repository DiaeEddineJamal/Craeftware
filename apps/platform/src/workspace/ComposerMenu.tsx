/*
 * The + of the Atelier's message box (DECISIONS.md D116), as in Claude's desktop app: add files or
 * photos (Ctrl+U), add a folder, slash commands, the connectors of this conversation, and what the AI
 * may do by itself. Connectors and permissions open beside the menu. Since D133 it sits in beUI's Prompt
 * Input, drawn as Prompt Input's own add button (a round ghost button whose plus turns into a cross while
 * the menu is open), keeping its own menu: beUI's flat add menu has no room for the connectors' switches
 * or the permission's choices beside it.
 */
import {
  ArrowUpRight,
  Brain,
  CaretRight,
  Check,
  FolderSimple,
  ListChecks,
  Palette,
  Paperclip,
  Plug,
  Plus,
  SealCheck,
  ShieldCheck,
  X,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';
import { Switch } from '@craeftware/ui/switch';
import { toast } from '@craeftware/ui/toast';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';
import { openSettingsAt } from '@/settings-link';
import { PERMISSION_ICONS, type Permission, type useAtelierPermission } from './Choices';
import { catalogOf, catalogOfFound, ServiceMark } from './ConnectorCatalog';
import { ConnectorDialog, type Managed } from './ConnectorDialog';
import { useFoundConnectors, type Connector, type useActiveConnectors } from './Connectors';

/** A connector's name in the menu, without the claude.ai prefix of the account's ones. */
const shown = (c: Connector) => c.name.replace(/^claude\.ai:/, '');
/** The catalogue entry of a connector in the menu: one of Cræftware's, or one of the claude.ai account. */
const markOf = (c: Connector) =>
  c.name.startsWith('claude.ai:')
    ? catalogOfFound({ name: shown(c), source: 'claude-account', target: c.url ?? '', state: 'connected' })
    : catalogOf(c.name);

/** Folders that are never worth sending: dependencies, builds, version control. */
const SKIP = /(^|\/)(node_modules|\.git|dist|build|\.next|target|\.turbo)(\/|$)/;

const row =
  'flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-start text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent';

/** A slash in a small square, drawn like the Phosphor icons beside it. */
function SlashIcon() {
  return (
    <span
      aria-hidden
      className="grid size-4 place-items-center rounded-[4px] border-[1.5px] border-current font-mono text-[9px] leading-none font-semibold"
    >
      /
    </span>
  );
}

export function ComposerMenu({
  onFiles,
  onSlash,
  connectors,
  permission,
  plan,
  look,
  until,
  memory,
}: {
  onFiles(files: File[]): void;
  onSlash(): void;
  connectors: ReturnType<typeof useActiveConnectors>;
  /** Neither is in a chat, whose tools are closed (D198). */
  permission?: ReturnType<typeof useAtelierPermission>;
  /** Whether the next request wants a plan first (D189). */
  plan?: { on: boolean; set(on: boolean): void };
  /** The client whose look a chat's documents take (D212): whether there is one, and how to pick it. */
  look?: { on: boolean; pick(): void };
  /** Whether requests go on until the project's checks pass (D209), where it has some. */
  until?: { on: boolean; set(on: boolean): void };
  /** Whether a chat that has not begun uses the memory (D198). */
  memory?: { on: boolean; set(on: boolean): void };
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<'connectors' | 'permission' | null>(null);
  /** The connector opened from the menu (D174). */
  const [managed, setManaged] = useState<Connector | null>(null);
  const found = useFoundConnectors();
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);

  // Ctrl+U adds files from anywhere in the Atelier, as in Claude
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        files.current?.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const close = () => {
    setOpen(false);
    setSide(null);
  };
  const off = connectors.all.length - connectors.names.length;
  const managedNow: Managed | null = !managed
    ? null
    : managed.name.startsWith('claude.ai:')
      ? {
          found: (found.data ?? []).find((f) => f.source === 'claude-account' && f.name === shown(managed)) ?? {
            name: shown(managed),
            source: 'claude-account',
            target: managed.url ?? '',
            state: 'unknown',
          },
        }
      : { saved: managed };
  const PermIcon = permission ? PERMISSION_ICONS[permission.permission] : ShieldCheck;

  return (
    <>
      <input
        ref={files}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          if (e.target.files?.length) onFiles(Array.from(e.target.files));
          e.target.value = '';
        }}
      />
      <input
        ref={folder}
        type="file"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        // a folder, as browsers let one be picked
        {...({ webkitdirectory: '' } as object)}
        onChange={(e) => {
          const all = Array.from(e.target.files ?? []);
          const picked = all.filter((f) => !SKIP.test(f.webkitRelativePath || f.name));
          if (picked.length) onFiles(picked);
          else if (all.length) toast(t('ai_folder_empty'));
          e.target.value = '';
        }}
      />
      <Popover open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={t('ai_add_menu')}
            title={t('ai_add_menu')}
            className={cn(
              'grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
              open && 'bg-foreground/[0.06] text-foreground',
            )}
          >
            {/* as beUI's: the plus turns a quarter into a cross while open (still under reduced motion) */}
            <Plus
              className={cn(
                'size-4 transition-transform duration-200 ease-out motion-reduce:transition-none',
                open && 'rotate-45',
              )}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" side="top" className="w-72 overflow-visible p-1.5">
          <div className="relative">
            <button
              type="button"
              className={row}
              onMouseEnter={() => setSide(null)}
              onClick={() => {
                close();
                files.current?.click();
              }}
            >
              <Paperclip aria-hidden className="size-4 text-muted-foreground" />
              {t('ai_add_files')}
              <kbd className="ms-auto font-mono text-[11px] text-foreground-subtle">Ctrl+U</kbd>
            </button>
            <button
              type="button"
              className={row}
              onMouseEnter={() => setSide(null)}
              onClick={() => {
                close();
                folder.current?.click();
              }}
            >
              <FolderSimple aria-hidden className="size-4 text-muted-foreground" />
              {t('ai_add_folder')}
            </button>
            <button
              type="button"
              className={row}
              onMouseEnter={() => setSide(null)}
              onClick={() => {
                close();
                onSlash();
              }}
            >
              <span className="text-muted-foreground">
                <SlashIcon />
              </span>
              {t('ai_slash_commands')}
            </button>
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              aria-expanded={side === 'connectors'}
              className={cn(row, side === 'connectors' && 'bg-accent')}
              onMouseEnter={() => setSide('connectors')}
              onClick={() => setSide((s) => (s === 'connectors' ? null : 'connectors'))}
            >
              <Plug aria-hidden className="size-4 text-muted-foreground" />
              {t('conn_title')}
              <span className="ms-auto text-xs text-foreground-subtle">
                {connectors.all.length ? t('ai_conn_on', { n: connectors.names.length }) : ''}
              </span>
              <CaretRight aria-hidden className="size-3 text-muted-foreground rtl:-scale-x-100" />
            </button>
            {memory ? (
              <label className={cn(row, 'cursor-pointer')} onMouseEnter={() => setSide(null)}>
                <Brain aria-hidden className="size-4 text-muted-foreground" />
                {t('chat_mem_here')}
                <Switch
                  className="ms-auto"
                  checked={memory.on}
                  onCheckedChange={(on) => memory.set(on)}
                  aria-label={t('chat_mem_here')}
                />
              </label>
            ) : null}
            {look ? (
              <button
                type="button"
                className={row}
                onMouseEnter={() => setSide(null)}
                onClick={() => {
                  close();
                  look.pick();
                }}
              >
                <Palette aria-hidden className="size-4 text-muted-foreground" />
                {t('look_title')}
                {look.on ? <Check aria-hidden className="ms-auto size-4 text-primary" /> : null}
              </button>
            ) : null}
            {plan ? (
              <label className={cn(row, 'cursor-pointer')} onMouseEnter={() => setSide(null)}>
                <ListChecks aria-hidden className="size-4 text-muted-foreground" />
                {t('plan_first')}
                <Switch
                  className="ms-auto"
                  checked={plan.on}
                  onCheckedChange={(on) => plan.set(on)}
                  aria-label={t('plan_first')}
                />
              </label>
            ) : null}
            {until ? (
              <label className={cn(row, 'cursor-pointer')} onMouseEnter={() => setSide(null)}>
                <SealCheck aria-hidden className="size-4 text-muted-foreground" />
                {t('until_checks')}
                <Switch
                  className="ms-auto"
                  checked={until.on}
                  onCheckedChange={(on) => until.set(on)}
                  aria-label={t('until_checks')}
                />
              </label>
            ) : null}
            {permission ? (
              <button
                type="button"
                aria-expanded={side === 'permission'}
                className={cn(row, side === 'permission' && 'bg-accent')}
                onMouseEnter={() => setSide('permission')}
                onClick={() => setSide((s) => (s === 'permission' ? null : 'permission'))}
              >
                <ShieldCheck aria-hidden className="size-4 text-muted-foreground" />
                {t('ai_permission_mode')}
                <span
                  className={cn(
                    'ms-auto truncate text-xs',
                    permission.permission === 'full' ? 'text-primary' : 'text-foreground-subtle',
                  )}
                >
                  {t(`ai_perm_${permission.permission}` as MessageKey)}
                </span>
                <CaretRight aria-hidden className="size-3 text-muted-foreground rtl:-scale-x-100" />
              </button>
            ) : null}

            {side === 'connectors' ? (
              <div className="absolute bottom-0 start-[calc(100%+0.75rem)] w-72 rounded-xl border bg-popover p-1.5 shadow-lg">
                <p className="px-2.5 pb-1.5 pt-1 text-xs text-muted-foreground">
                  {t(permission ? 'ai_conn_for_this' : 'ai_conn_for_chats')}
                </p>
                <div className="max-h-64 overflow-y-auto">
                  {connectors.all.length ? (
                    connectors.all.map((c) => (
                      <div
                        key={c.name}
                        className="flex h-9 items-center justify-between gap-2 rounded-md px-2.5 transition-colors hover:bg-accent"
                      >
                        {/* its name opens it: disconnect, another account (D174) */}
                        <button
                          type="button"
                          title={t('conn_open', { name: shown(c) })}
                          onClick={() => {
                            close();
                            setManaged(c);
                          }}
                          className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-sm text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <ServiceMark item={markOf(c)} name={shown(c)} target={c.url} className="size-5 rounded-md" />
                          <span className="truncate">{shown(c)}</span>
                          {c.name.startsWith('claude.ai:') ? (
                            <span className="shrink-0 text-[11px] text-foreground-subtle">
                              {t('ai_conn_claude_only')}
                            </span>
                          ) : null}
                        </button>
                        <Switch
                          checked={connectors.names.includes(c.name)}
                          onCheckedChange={() => connectors.toggle(c.name)}
                          aria-label={c.name}
                        />
                      </div>
                    ))
                  ) : (
                    <p className="px-2.5 py-3 text-sm text-muted-foreground">{t('conn_none')}</p>
                  )}
                </div>
                <div className="my-1 h-px bg-border" />
                <button
                  type="button"
                  className={row}
                  onClick={() => {
                    close();
                    openSettingsAt('connectors');
                  }}
                >
                  <Plug aria-hidden className="size-4 text-muted-foreground" />
                  {t('ai_conn_manage')}
                  <ArrowUpRight aria-hidden className="ms-auto size-3.5 text-muted-foreground rtl:-scale-x-100" />
                </button>
                {off > 0 ? <span className="sr-only">{t('ai_conn_off', { n: off })}</span> : null}
              </div>
            ) : null}

            {side === 'permission' && permission ? (
              <div
                role="radiogroup"
                aria-label={t('ai_permission_mode')}
                className="absolute bottom-0 start-[calc(100%+0.75rem)] w-80 rounded-xl border bg-popover p-1.5 shadow-lg"
              >
                {(Object.keys(PERMISSION_ICONS) as Permission[]).map((p) => {
                  const Icon = PERMISSION_ICONS[p];
                  const on = permission.permission === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => {
                        permission.set(p);
                        close();
                      }}
                      className={cn(
                        'flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-start outline-none transition-colors hover:bg-accent focus-visible:bg-accent',
                        on && 'bg-accent/70',
                      )}
                    >
                      <Icon
                        aria-hidden
                        className={cn('mt-0.5 size-4 shrink-0', on ? 'text-primary' : 'text-muted-foreground')}
                      />
                      <span className="grid gap-0.5">
                        <span className="text-sm">{t(`ai_perm_${p}` as MessageKey)}</span>
                        <span className="text-xs text-pretty text-muted-foreground">
                          {t(`ai_perm_${p}_desc` as MessageKey)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
      <ConnectorDialog shown={managedNow} onClose={() => setManaged(null)} />
      {plan?.on ? (
        <button
          type="button"
          title={t('plan_off')}
          aria-label={`${t('plan_first')} · ${t('plan_off')}`}
          onClick={() => plan.set(false)}
          className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-primary/12 px-2 text-xs text-primary outline-none hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ListChecks aria-hidden className="size-3.5" />
          {t('plan_label')}
          <X aria-hidden className="size-3" />
        </button>
      ) : null}
      {until?.on && !plan?.on ? (
        <button
          type="button"
          title={t('until_off')}
          aria-label={`${t('until_checks')} · ${t('until_off')}`}
          onClick={() => until.set(false)}
          className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-primary/12 px-2 text-xs text-primary outline-none hover:bg-primary/20 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <SealCheck aria-hidden className="size-3.5" />
          {t('until_label')}
          <X aria-hidden className="size-3" />
        </button>
      ) : null}
      {/* the permission, when it is not the usual one, stays in sight beside the +; a plan has its own */}
      {memory && !memory.on ? (
        <span className="flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground">
          <Brain aria-hidden className="size-3.5" />
          {t('chat_mem_off')}
        </span>
      ) : null}
      {permission && permission.permission !== 'edit' && !plan?.on ? (
        <span
          className={cn(
            'flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-xs',
            permission.permission === 'full' ? 'bg-primary/12 text-primary' : 'text-muted-foreground',
          )}
        >
          <PermIcon aria-hidden className="size-3.5" />
          {t(`ai_perm_${permission.permission}` as MessageKey)}
        </span>
      ) : null}
    </>
  );
}
