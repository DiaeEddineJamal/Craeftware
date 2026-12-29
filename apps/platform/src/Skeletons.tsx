/*
 * A page while it loads (DECISIONS.md D193): its own outline, in the place of what is coming, with one soft light
 * crossing all of it. The round loader stays for small places, dialogs, and waits whose shape is not known.
 */
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import { useI18n } from '@/i18n/i18n';

/** One piece of the outline; the light is the page's, so every piece is lit in its turn (styles.css). */
export function Bone({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span aria-hidden className={cn('fk-bone block rounded-md', className)} style={style} />;
}

/** The outline is told as "Loading", once, and comes in after a moment: a quick page never flashes it. */
export function Bones({ className, children }: { className?: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('loading')} aria-busy className={cn('fk-bones', className)}>
      {children}
    </div>
  );
}

const many = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Lengths that look like words: the same ones each time, so nothing jumps between two draws. */
const LINES = ['72%', '88%', '54%', '80%', '36%', '66%', '92%', '48%', '76%', '60%', '84%', '42%'];
const line = (i: number): CSSProperties => ({ width: LINES[i % LINES.length] });

function Header({ actions = 2, mark = true }: { actions?: number; mark?: boolean }) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-3 border-b ps-[calc(1rem+var(--bar-start,0px))] pe-[calc(1rem+var(--bar-end,0px))] md:ps-[calc(1.5rem+var(--bar-start,0px))]">
      {mark ? <Bone className="size-6 rounded-md" /> : null}
      <Bone className="h-3.5 w-32" />
      <span className="ms-auto flex gap-2">
        {many(actions).map((i) => (
          <Bone key={i} className="h-7 w-20 max-sm:w-8" />
        ))}
      </span>
    </div>
  );
}

function ClientCards() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {many(3).map((i) => (
        <div key={i} className="rounded-xl border bg-card">
          {/* the project’s folder: its tab, then its front (placed without a transform: the light would miss it) */}
          <div className="flex h-52 items-center justify-center rounded-t-xl border-b bg-background-subtle">
            <div className="mt-4">
              <Bone className="h-5 w-28 rounded-t-xl rounded-b-none" />
              <Bone className="h-36 w-52 rounded-2xl rounded-ss-none" />
            </div>
          </div>
          <div className="grid gap-2.5 px-4 pt-4 pb-5">
            <Bone className="h-4 w-32" />
            <Bone className="h-3 w-52 max-w-full" />
            <Bone className="mt-2 h-3 w-40" />
          </div>
        </div>
      ))}
    </div>
  );
}
export const ClientsSkeleton = () => (
  <Bones>
    <ClientCards />
  </Bones>
);

function Thread() {
  return (
    <div className="mx-auto flex w-full max-w-[44rem] flex-1 flex-col gap-8 px-10 py-8">
      {[3, 4].map((lines, k) => (
        <div key={k} className="grid gap-5">
          {/* what the person said, then the answer */}
          <Bone className="h-10 w-3/5 justify-self-end rounded-2xl" />
          <div className="grid gap-2.5">
            {many(lines).map((i) => (
              <Bone key={i} className="h-3.5" style={line(i + k * 5)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
/** A conversation: what is around it is already there. */
export const ThreadSkeleton = () => (
  <Bones className="flex min-h-0 flex-1 flex-col overflow-hidden">
    <Thread />
  </Bones>
);

/** A conversation not begun: its welcome. */
function Welcome() {
  return (
    <div className="grid content-start justify-items-center gap-3 pt-14">
      <Bone className="mb-3 size-16 rounded-2xl" />
      <Bone className="h-5 w-40" />
      <Bone className="h-3.5 w-96 max-w-[80%]" />
      <Bone className="h-3.5 w-72 max-w-[60%]" />
    </div>
  );
}

function Sinopis({ begun }: { begun: boolean }) {
  return (
    <>
      <Header actions={0} />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{begun ? <Thread /> : <Welcome />}</div>
      <div className="mx-auto w-full max-w-[44rem] px-10 pb-12">
        <div className="grid gap-4 rounded-3xl border p-3">
          <Bone className="h-4 w-2/5" />
          <div className="flex items-center gap-2">
            <Bone className="size-7 rounded-full" />
            <Bone className="h-7 w-28 rounded-full" />
            <Bone className="ms-auto size-8 rounded-full" />
          </div>
        </div>
      </div>
    </>
  );
}
/** `begun`: a conversation is open, not a new one. */
export const SinopisSkeleton = ({ begun }: { begun: boolean }) => (
  <Bones className="flex h-svh w-full min-w-0 flex-col overflow-hidden">
    <Sinopis begun={begun} />
  </Bones>
);

function Map() {
  // the client's site as the canvas draws it: the core in the middle, its blocks around
  const blocks = ['start-[8%] top-[14%]', 'start-[8%] top-[46%]', 'end-[8%] top-[14%]', 'end-[8%] top-[46%]'];
  return (
    <div className="relative min-h-[28rem] flex-1 bg-background-subtle">
      {[...blocks, 'start-[36%] top-[28%]'].map((at, i) => (
        <div
          key={at}
          className={cn(
            'absolute grid gap-2.5 rounded-xl border bg-card p-4',
            i === 4 ? 'w-[28%]' : 'w-[22%] max-md:hidden',
            at,
          )}
        >
          <Bone className="h-3.5 w-1/2" />
          {many(i === 4 ? 5 : 3).map((n) => (
            <Bone key={n} className="h-3" style={line(n + i)} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Modules() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-6">
      <div className="flex items-end gap-3">
        <Bone className="h-4 max-w-md flex-1" />
        <Bone className="ms-auto h-8 w-32" />
        <Bone className="h-8 w-28" />
      </div>
      <Bone className="h-4 w-28" />
      <div className="grid gap-3 sm:grid-cols-2">
        {many(4).map((i) => (
          <div key={i} className="grid gap-3 rounded-lg border p-4">
            <Bone className="h-4 w-2/5" />
            <Bone className="h-3 w-3/5" />
            <div className="flex gap-1.5">
              <Bone className="h-5 w-16 rounded-full" />
              <Bone className="h-5 w-20 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="@container flex flex-1 flex-col">
      <div className="grid flex-1 @min-[45rem]:grid-cols-[20rem_minmax(0,1fr)] @min-[60rem]:grid-cols-[26rem_minmax(0,1fr)]">
        <div className="grid content-start gap-6 p-6 @min-[45rem]:border-e">
          {many(6).map((i) => (
            <div key={i} className="grid gap-2">
              <Bone className="h-3.5 w-24" />
              <Bone className="h-8" />
            </div>
          ))}
        </div>
        <div className="bg-background-subtle p-6 @max-[45rem]:hidden">
          <div className="grid h-full min-h-96 content-start gap-5 rounded-lg border bg-background p-6">
            <Bone className="h-5 w-32" />
            <Bone className="h-40 rounded-lg" />
            <Bone className="h-4 w-3/5" />
            <Bone className="h-4 w-2/5" />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Lines of code: indented as code is, read from the left in every language. */
function CodeLines({ n = 14 }: { n?: number }) {
  const indent = [0, 1, 1, 2, 2, 1, 0, 0, 1, 2, 3, 2, 1, 0];
  return (
    <div className="grid content-start gap-2.5 p-4" dir="ltr">
      {many(n).map((i) => (
        <div key={i} className="flex items-center gap-4">
          <Bone className="h-3 w-4 shrink-0" />
          <Bone
            className="h-3"
            style={{ marginInlineStart: `${indent[i % indent.length]! * 1.25}rem`, width: `${18 + ((i * 17) % 38)}%` }}
          />
        </div>
      ))}
    </div>
  );
}
/** A file being opened. */
export const FileSkeleton = () => (
  <Bones className="min-h-0 flex-1 overflow-hidden">
    <CodeLines />
  </Bones>
);

function Code() {
  return (
    <div className="flex min-h-[32rem] flex-1">
      <div className="grid w-64 shrink-0 content-start gap-3 border-e p-4" dir="ltr">
        {many(12).map((i) => (
          <div key={i} className="flex items-center gap-2" style={{ paddingInlineStart: i % 4 ? '1rem' : 0 }}>
            <Bone className="size-3.5 shrink-0 rounded-sm" />
            <Bone className="h-3" style={{ width: `${40 + ((i * 13) % 45)}%` }} />
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-11 items-center border-b px-3">
          <Bone className="h-3 w-48" />
        </div>
        <CodeLines />
      </div>
    </div>
  );
}

function Rows({ n = 6 }: { n?: number }) {
  return (
    <div className="divide-y rounded-xl border bg-card">
      {many(n).map((i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Bone className="h-3 w-14 shrink-0" />
          <span className="min-w-0 flex-1">
            <Bone className="h-3.5" style={line(i)} />
          </span>
          <Bone className="h-3 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}
function Activity() {
  return (
    <div className="mx-auto grid w-full max-w-4xl content-start gap-6 p-6">
      <Bone className="h-48 rounded-2xl" />
      <Bone className="h-4 w-32" />
      <Rows />
    </div>
  );
}
function Upgrades() {
  return (
    <div className="mx-auto grid w-full max-w-5xl content-start gap-6 p-6">
      <div className="flex items-center gap-3">
        <Bone className="h-6 w-64" />
        <Bone className="ms-auto h-8 w-28" />
      </div>
      <Bone className="h-4 w-24" />
      <Rows n={7} />
    </div>
  );
}

const TABS = { canvas: Map, modules: Modules, brand: Brand, code: Code, activity: Activity, upgrades: Upgrades };
export type TabName = keyof typeof TABS;
/** What a tab of the workspace is about to show. */
export function TabSkeleton({ tab }: { tab: string }) {
  const Shape = TABS[tab as TabName] ?? Map;
  return (
    <Bones className="flex min-h-0 flex-1 flex-col">
      <Shape />
    </Bones>
  );
}
/** The whole workspace: its header, then the tab the address asks for. */
export function WorkspaceSkeleton({ tab }: { tab: string }) {
  const Shape = TABS[tab as TabName] ?? Map;
  return (
    <Bones className="flex min-h-0 flex-1 flex-col">
      <Header actions={3} />
      <Shape />
    </Bones>
  );
}

function Picks() {
  return (
    <>
      <Header actions={0} />
      <div className="mx-auto grid w-full max-w-3xl gap-6 px-6 py-12">
        <div className="grid gap-2.5">
          <Bone className="h-6 w-56" />
          <Bone className="h-4 w-80 max-w-full" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {many(4).map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-lg border p-4">
              <Bone className="size-8 rounded-lg" />
              <div className="grid flex-1 gap-2">
                <Bone className="h-3.5 w-1/2" />
                <Bone className="h-3 w-4/5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
/** The choice of a project, in Sinopis. */
export const PicksSkeleton = () => (
  <Bones>
    <Picks />
  </Bones>
);

/** A project being created or installed, taken up again. */
export const SetupSkeleton = () => (
  <Bones className="grid gap-5">
    <Bone className="h-6 w-64 max-w-full" />
    <Bone className="h-4 w-96 max-w-full" />
    <div className="grid gap-4 rounded-xl border bg-card p-5">
      {many(4).map((i) => (
        <div key={i} className="flex items-center gap-3">
          <Bone className="size-5 shrink-0 rounded-full" />
          <span className="flex-1">
            <Bone className="h-3.5" style={line(i + 2)} />
          </span>
        </div>
      ))}
    </div>
  </Bones>
);

/** The speech models' list. */
export const SpeechSkeleton = () => (
  <Bones className="grid gap-2.5">
    {many(3).map((i) => (
      <div key={i} className="grid gap-4 rounded-xl border bg-card p-4">
        <div className="flex items-start gap-3">
          <div className="grid flex-1 gap-2">
            <Bone className="h-4 w-44" />
            <Bone className="h-3 w-64 max-w-full" />
          </div>
          <Bone className="h-8 w-24" />
        </div>
        <Bone className="h-3" style={line(i)} />
      </div>
    ))}
  </Bones>
);

/** The whole app, before it knows anything: the sidebar as wide as it was left, then the page the address asks for. */
export function AppSkeleton() {
  const path = window.location.pathname;
  const saved = Number(localStorage.getItem('fk-platform-sidebar-width'));
  const project = path.startsWith('/projects/');
  return (
    <Bones className="flex min-h-svh bg-background">
      {path === '/setup' ? null : (
        <div
          className="hidden shrink-0 flex-col gap-5 border-e p-3 md:flex"
          style={{ width: saved >= 200 && saved <= 360 ? saved : 240 }}
        >
          <Bone className="h-7 w-28" />
          <Bone className="h-9 rounded-lg" />
          <div className="grid gap-3 pt-1">
            {many(6).map((i) => (
              <div key={i} className="flex items-center gap-2.5">
                <Bone className="size-4 shrink-0 rounded" />
                <Bone className="h-3" style={{ width: `${45 + ((i * 11) % 35)}%` }} />
              </div>
            ))}
          </div>
          <Bone className="mt-auto h-8" />
        </div>
      )}
      <div className="flex h-svh min-w-0 flex-1 flex-col overflow-hidden">
        {path.startsWith('/atelier/') ? (
          <Sinopis begun={path.split('/').length > 3} />
        ) : path.startsWith('/atelier') ? (
          <Picks />
        ) : project ? (
          <>
            <Header actions={3} />
            <Map />
          </>
        ) : (
          <>
            <Header mark={false} />
            <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-6">
              <ClientCards />
            </div>
          </>
        )}
      </div>
    </Bones>
  );
}
