/*
 * The right panel as tabs (DECISIONS.md D203), as in Claude's desktop app: the browser, the files, a terminal, a side
 * chat, the background tasks, the AI's changes and the activity each open as a tab at the top of the window. The
 * panel's button in the bar opens the choice when nothing is open, and hides or shows the panel otherwise; the +
 * beside the tabs opens another. A tab that is not in front, or a panel that is hidden, goes on with what it does.
 */
import {
  ArrowsIn,
  ArrowsOut,
  Browsers,
  ChatTeardropText,
  FileCode,
  GitDiff,
  ListChecks,
  Plus,
  Pulse,
  SidebarSimple,
  TerminalWindow,
  X,
  type Icon,
} from '@phosphor-icons/react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { buttonClass } from '@craeftware/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@craeftware/ui/dropdown-menu';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';
import type { MessageKey } from '@/i18n/messages';

export type PanelKind = 'browser' | 'files' | 'terminal' | 'side' | 'tasks' | 'changes' | 'activity';
export type PanelTab = {
  id: string;
  kind: PanelKind;
  /** What it shows, once it knows: an address, a folder. */
  label?: string;
  /** Its terminal, which goes on while the page is away. */
  terminal?: string;
};
/** Each with its icon and its name, in the order of the menu. */
const KINDS: [PanelKind, Icon, MessageKey][] = [
  ['browser', Browsers, 'br_title'],
  ['files', FileCode, 'files_title'],
  ['terminal', TerminalWindow, 'term_title'],
  ['side', ChatTeardropText, 'side_title'],
  ['tasks', ListChecks, 'tasks_title'],
  ['changes', GitDiff, 'changes_title'],
  ['activity', Pulse, 'act_title'],
];
const of = (kind: PanelKind) => KINDS.find(([k]) => k === kind)!;
/** Those there can be several of. */
const MANY = new Set<PanelKind>(['browser', 'terminal', 'side']);
/** Kept for next time: the others belong to one conversation. */
const KEPT = new Set<PanelKind>(['browser', 'files', 'terminal', 'tasks']);
/** Each project has its own: its terminals and its files are not another's. */
export const panelKey = (projectId: string) => `fk-sinopis-panel:${projectId}`;

type State = {
  tabs: PanelTab[];
  front: string | null;
  open: boolean;
  /** The browser that was in front last: links open there. */
  browser?: string;
  /** The one the AI drives, from its first command until that tab closes, whatever the person looks at. */
  driven?: string;
};
const newId = () => Math.random().toString(36).slice(2, 10);

function kept(projectId: string): State {
  try {
    const s = JSON.parse(localStorage.getItem(panelKey(projectId)) ?? '') as State;
    const tabs = s.tabs.filter((x) => KEPT.has(x.kind) && typeof x.id === 'string');
    const front = tabs.some((x) => x.id === s.front) ? s.front : (tabs[0]?.id ?? null);
    return { tabs, front, open: s.open === true && tabs.length > 0, browser: s.browser };
  } catch {
    return { tabs: [], front: null, open: false };
  }
}

/** The panel's tabs, which is in front, and whether the panel shows; for one project, which does not change. */
export function usePanel(projectId: string) {
  const [state, setState] = useState<State>(() => kept(projectId));
  const change = useCallback(
    (to: (s: State) => State) =>
      setState((s) => {
        const next = to(s);
        if (next.open && next.tabs.find((x) => x.id === next.front)?.kind === 'browser') next.browser = next.front!;
        localStorage.setItem(panelKey(projectId), JSON.stringify(next));
        return next;
      }),
    [projectId],
  );
  const actions = useMemo(() => {
    const add = (s: State, kind: PanelKind): State => {
      const tab = { id: newId(), kind };
      return { ...s, tabs: [...s.tabs, tab], front: tab.id, open: true };
    };
    /** Without some tabs: the neighbour of the one in front comes in front, as in a browser. */
    const without = (s: State, gone: (x: PanelTab) => boolean): State => {
      const at = s.tabs.findIndex((x) => x.id === s.front);
      const tabs = s.tabs.filter((x) => !gone(x));
      const front = tabs.some((x) => x.id === s.front) ? s.front : (tabs[Math.min(at, tabs.length - 1)]?.id ?? null);
      return { ...s, tabs, front, open: s.open && tabs.length > 0 };
    };
    const last = (s: State, kind: PanelKind) =>
      s.tabs.find((x) => x.id === s.front && x.kind === kind) ??
      (kind === 'browser' ? s.tabs.find((x) => x.id === s.browser) : undefined) ??
      s.tabs.findLast((x) => x.kind === kind);
    return {
      /** Another of its kind when there can be several; otherwise the one there is, in front. */
      add: (kind: PanelKind) =>
        change((s) => {
          const there = MANY.has(kind) ? undefined : s.tabs.find((x) => x.kind === kind);
          return there ? { ...s, front: there.id, open: true } : add(s, kind);
        }),
      /** The one of its kind that was in front last, or a first one. */
      show: (kind: PanelKind) =>
        change((s) => {
          const there = last(s, kind);
          return there ? { ...s, front: there.id, open: true } : add(s, kind);
        }),
      /** The AI acts in a browser: always the same one; `bring` puts it in front of the person. */
      drive: (bring: boolean) =>
        change((s) => {
          const there = s.tabs.find((x) => x.id === s.driven) ?? last(s, 'browser');
          const next = there ? s : add(s, 'browser');
          const id = there?.id ?? next.front!;
          return bring
            ? { ...next, driven: id, front: id, open: true }
            : { ...next, driven: id, front: s.front ?? id, open: s.open };
        }),
      bring: (id: string) => change((s) => ({ ...s, front: id })),
      close: (id: string) => change((s) => without(s, (x) => x.id === id)),
      closeKind: (kind: PanelKind) => change((s) => without(s, (x) => x.kind === kind)),
      know: (id: string, more: Pick<PanelTab, 'label' | 'terminal'>) =>
        change((s) => {
          const was = s.tabs.find((x) => x.id === id);
          if (!was || Object.entries(more).every(([k, v]) => was[k as 'label'] === v)) return s;
          return { ...s, tabs: s.tabs.map((x) => (x.id === id ? { ...x, ...more } : x)) };
        }),
      flip: () => change((s) => ({ ...s, open: !s.open && s.tabs.length > 0 })),
      /** Out of the way of the conversation; not what the person chose, so it is not kept for next time. */
      yield: () => setState((s) => (s.open ? { ...s, open: false } : s)),
    };
  }, [change]);
  return { ...state, ...actions };
}
export type Panel = ReturnType<typeof usePanel>;

/** For the conversation beside it: where the changes are drawn, and the way to open and close them. */
export const ChangesCtx = createContext<{ host: HTMLElement | null; show(): void; close(): void } | null>(null);
export const useChangesTab = () => useContext(ChangesCtx);

/** The focus goes on from where it was when what held it is gone: the tab in front, or the panel's button. */
function refocus(button = false) {
  setTimeout(() => {
    if (!button && document.activeElement && document.activeElement !== document.body) return;
    const seen = (q: string) =>
      [...document.querySelectorAll<HTMLElement>(q)].find((x) => !x.closest('.hidden, .invisible'));
    const at = seen('[data-panel-button]');
    (button ? at : (seen('[role="tab"][id^="panel-tab-"][aria-selected="true"]') ?? at))?.focus();
  }, 30);
}

const barButton = (more = '') => buttonClass('ghost', 'icon-sm', cn('shrink-0 text-muted-foreground', more));

/** What can be opened, from the bar's button or the + beside the tabs. */
function Choice({ panel, children }: { panel: Panel; children: ReactElement }) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        {KINDS.map(([kind, Icon, name]) => (
          <DropdownMenuItem
            key={kind}
            onSelect={() => {
              panel.add(kind);
              // the button that opened this may be gone with the empty panel
              refocus();
            }}
          >
            <Icon />
            {t(name)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The panel's button, always at the end of the bar. */
export function PanelButton({ panel }: { panel: Panel }) {
  const { t } = useI18n();
  const button = (
    <button
      type="button"
      data-panel-button
      aria-label={t('panel_button')}
      title={t('panel_button')}
      {...(panel.tabs.length ? { 'aria-pressed': panel.open, onClick: () => (panel.flip(), refocus(true)) } : {})}
      className={barButton()}
    >
      <SidebarSimple className="-scale-x-100 rtl:scale-x-100" />
    </button>
  );
  return panel.tabs.length ? button : <Choice panel={panel}>{button}</Choice>;
}

export function PanelTabs({
  panel,
  onClose,
  wide,
  onWide,
}: {
  panel: Panel;
  onClose(tab: PanelTab): void;
  /** Whether it takes the whole window; without `onWide` it does already, for lack of room. */
  wide: boolean;
  onWide?(): void;
}) {
  const { t } = useI18n();
  /** A second of a kind with nothing of its own to say is numbered. */
  const nameOf = (tab: PanelTab) => {
    if (tab.label) return tab.label;
    const same = panel.tabs.filter((x) => x.kind === tab.kind && !x.label);
    const n = same.indexOf(tab) + 1;
    return n > 1 ? `${t(of(tab.kind)[2])} ${n}` : t(of(tab.kind)[2]);
  };
  // the one in front is always in view, however many there are
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.parentElement?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
  }, [panel.front, panel.tabs.length, panel.open]);
  const move = (e: React.KeyboardEvent, at: number) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const rtl = document.documentElement.dir === 'rtl' ? -1 : 1;
    const to = step ? at + step * rtl : e.key === 'Home' ? 0 : e.key === 'End' ? panel.tabs.length - 1 : -1;
    if (!panel.tabs[to] || to === at) return;
    e.preventDefault();
    panel.bring(panel.tabs[to].id);
    requestAnimationFrame(() => document.getElementById(`panel-tab-${panel.tabs[to]!.id}`)?.focus());
  };
  const shut = (tab: PanelTab) => {
    onClose(tab);
    refocus();
  };
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b ps-[calc(0.5rem+var(--bar-start,0px))] pe-[calc(0.5rem+var(--bar-end,0px))]">
      {/* the list has its tabs and nothing else: the × at the end of each is no tab */}
      <div
        role="tablist"
        aria-label={t('panel_tabs')}
        aria-owns={panel.tabs.map((x) => `panel-tab-${x.id}`).join(' ')}
        className="sr-only"
      />
      <div ref={list} className="flex min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {panel.tabs.map((tab, at) => {
          const on = tab.id === panel.front;
          const Icon = of(tab.kind)[1];
          return (
            <span
              key={tab.id}
              className={cn(
                'group/tab flex h-8 max-w-52 shrink items-center rounded-lg border border-transparent text-[13px] text-muted-foreground transition-colors',
                // many of them: those behind shrink to their icon and the room of their ×
                on
                  ? 'min-w-32 border-border bg-accent/60 text-foreground'
                  : 'min-w-16 hover:bg-accent/60 hover:text-foreground',
              )}
              // the middle button closes it, as in a browser
              onAuxClick={(e) => e.button === 1 && shut(tab)}
            >
              <button
                type="button"
                role="tab"
                id={`panel-tab-${tab.id}`}
                aria-selected={on}
                aria-controls={`panel-body-${tab.id}`}
                tabIndex={on ? 0 : -1}
                title={nameOf(tab)}
                onClick={() => panel.bring(tab.id)}
                onKeyDown={(e) => (e.key === 'Delete' ? shut(tab) : move(e, at))}
                className="flex h-full min-w-0 flex-1 items-center gap-2 overflow-hidden rounded-lg ps-2.5 pe-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon aria-hidden className="size-4 shrink-0" />
                <bdi className="truncate">{nameOf(tab)}</bdi>
              </button>
              {/* at the end of each: in view on the one in front, and on another under the pointer. There it is not one
                  more stop of the Tab key, as Delete closes a tab */}
              <button
                type="button"
                aria-label={t('panel_close_tab', { name: nameOf(tab) })}
                tabIndex={on ? 0 : -1}
                onClick={() => shut(tab)}
                className={cn(
                  'me-1 grid size-5 shrink-0 place-items-center rounded-md outline-none hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring',
                  !on &&
                    'pointer-events-none opacity-0 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 focus-visible:opacity-100',
                )}
              >
                <X aria-hidden className="size-3" />
              </button>
            </span>
          );
        })}
      </div>
      <Choice panel={panel}>
        <button type="button" aria-label={t('panel_add')} title={t('panel_add')} className={barButton()}>
          <Plus />
        </button>
      </Choice>
      <span className="min-w-2 flex-1 self-stretch" />
      {onWide ? (
        <button
          type="button"
          aria-label={t(wide ? 'br_shrink' : 'br_expand')}
          title={t(wide ? 'br_shrink' : 'br_expand')}
          onClick={onWide}
          className={barButton()}
        >
          {wide ? <ArrowsIn /> : <ArrowsOut />}
        </button>
      ) : null}
      <PanelButton panel={panel} />
    </div>
  );
}

/** What a tab shows; kept as it is while another is in front. */
export function PanelBody({ panel, tab, children }: { panel: Panel; tab: PanelTab; children: ReactNode }) {
  const front = tab.id === panel.front;
  return (
    <div
      role="tabpanel"
      id={`panel-body-${tab.id}`}
      aria-labelledby={`panel-tab-${tab.id}`}
      className={cn(
        'flex min-h-0 flex-1 flex-col',
        // the page the AI looks at keeps its size behind another tab: with none, it would have nothing to see
        !front && (tab.id === panel.driven ? 'invisible absolute inset-x-0 top-12 bottom-0 -z-10' : 'hidden'),
      )}
    >
      {children}
    </div>
  );
}
