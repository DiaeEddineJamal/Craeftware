/*
 * What waits for the person (DECISIONS.md D207), over every project and the chats: questions, requests that did not get
 * to their end, changes to review, and pull requests to look at. A line opens its conversation, where the answer is
 * given with what was said in view: nothing is decided from the list.
 */
import { ChatCircleDots, GitPullRequest, Tray, WarningCircle } from '@phosphor-icons/react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAnimatedSidebar } from '@craeftware/ui/motion/animated-sidebar';
import { Popover, PopoverContent, PopoverTrigger } from '@craeftware/ui/popover';
import { useI18n } from '@/i18n/i18n';
import { convPath } from './chats';
import type { Waits } from './News';

/** Why it waits, in a few words. */
export function useWhyItWaits() {
  const { t } = useI18n();
  return ({ kind, c }: Waits) =>
    kind === 'asks'
      ? t('atelier_conv_asking')
      : kind === 'failed'
        ? t('atelier_conv_unread_failed')
        : kind === 'review'
          ? t('atelier_conv_review')
          : t('waiting_pull', { n: c.pull?.number ?? 0 });
}

const ICON = {
  asks: <ChatCircleDots aria-hidden weight="fill" className="size-4 shrink-0 text-warning" />,
  failed: <WarningCircle aria-hidden weight="fill" className="size-4 shrink-0 text-destructive" />,
  review: (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      <span className="size-2 rounded-full bg-primary" />
    </span>
  ),
  pull: <GitPullRequest aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
};

/** The row under the three places, only while something waits. */
export function WaitingRow({ list }: { list: Waits[] }) {
  const { t } = useI18n();
  const why = useWhyItWaits();
  const [open, setOpen] = useState(false);
  const { isMobile, setOpenMobile } = useAnimatedSidebar();
  if (!list.length) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent"
        >
          <Tray aria-hidden className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-start">{t('waiting_title')}</span>
          <span className="rounded-full bg-primary/15 px-1.5 text-xs font-medium text-primary-ink tabular-nums">
            {list.length}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="w-80 p-1">
        <ul aria-label={t('waiting_title')} className="grid max-h-96 grid-cols-[minmax(0,1fr)] overflow-y-auto">
          {list.map((x) => (
            <li key={x.key}>
              <Link
                to={convPath(x.project, x.c.id)}
                onClick={() => {
                  setOpen(false);
                  if (isMobile) setOpenMobile(false);
                }}
                className="flex items-center gap-2.5 rounded-md px-2 py-1.5 outline-none hover:bg-accent focus-visible:bg-accent"
              >
                {ICON[x.kind]}
                <span className="min-w-0 flex-1">
                  <bdi className="block truncate text-sm">{x.title}</bdi>
                  <span className="block truncate text-xs text-muted-foreground">
                    <bdi>{x.name}</bdi> · {why(x)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
