/*
 * Settings (D96), as in Claude's desktop app and Linear: a large dialog with the sections listed on
 * the start side and the chosen section on the end side, instead of theme and language radios mixed
 * into a navigation menu. Opened from the sidebar footer, the command palette and Ctrl+,.
 * Sections and their texts come from the app, so they go through its catalogue.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@craeftware/ui/dialog';
import { cn } from '@craeftware/ui/lib/utils';
import { BounceList } from '@craeftware/ui/rare/bounce-list';

export type SettingsSection = {
  id: string;
  label: string;
  icon: ReactNode;
  content: ReactNode;
};

export function SettingsDialog({
  open,
  onOpenChange,
  title,
  sections,
  section,
  onSectionChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: string;
  sections: SettingsSection[];
  /** The section shown; uncontrolled when left out. */
  section?: string;
  onSectionChange?(id: string): void;
}) {
  const [own, setOwn] = useState(sections[0]?.id);
  const current = section ?? own;
  const choose = (id: string) => {
    setOwn(id);
    onSectionChange?.(id);
  };
  const shown = sections.find((s) => s.id === current) ?? sections[0];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="block max-w-[56rem] gap-0 p-0">
        <div className="grid h-[min(40rem,84svh)] grid-cols-1 sm:grid-cols-[13rem_minmax(0,1fr)]">
          <nav aria-label={title} className="flex flex-col gap-0.5 border-b bg-sidebar p-2 sm:border-b-0 sm:border-e">
            <DialogTitle className="px-2 pb-2 pt-1.5 text-xs font-medium text-foreground-subtle">{title}</DialogTitle>
            {/* Rare UI's bounce sidebar (D100): a dot arcs to the chosen section */}
            <BounceList
              active={Math.max(
                0,
                sections.findIndex((x) => x.id === shown?.id),
              )}
              onSelect={(i) => choose(sections[i]!.id)}
              items={sections.map((x) => ({
                key: x.id,
                label: (
                  <>
                    {x.icon}
                    <span className="truncate">{x.label}</span>
                  </>
                ),
              }))}
            />
          </nav>
          <section className="flex min-h-0 min-w-0 flex-col" aria-label={shown?.label}>
            {/* the title and the close cross stay above what scrolls, so nothing passes under the cross */}
            <h3 className="shrink-0 px-6 pe-16 pt-5 pb-4 text-base font-medium">{shown?.label}</h3>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-px pb-6">{shown?.content}</div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A settings group: rows separated by hairlines inside one bordered panel (Supabase's pattern). */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="mb-6 last:mb-0">
      {title ? <h4 className="mb-2 text-xs font-medium text-foreground-subtle">{title}</h4> : null}
      <div className="divide-y rounded-xl border bg-card">{children}</div>
    </div>
  );
}

/** One setting: its label and explanation at the start, its control at the end (or under it). */
export function SettingsRow({
  label,
  description,
  children,
  stacked = false,
}: {
  label: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** The control under the label, for wide ones like the theme previews. */
  stacked?: boolean;
}) {
  return (
    <div className={cn('flex gap-4 px-4 py-3.5', stacked ? 'flex-col' : 'items-center justify-between')}>
      {/* a long path or address breaks anywhere, so it never pushes the control past the group's border */}
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="text-sm">{label}</div>
        {description ? <div className="mt-0.5 text-xs text-muted-foreground">{description}</div> : null}
      </div>
      {children ? <div className={cn('max-w-full shrink-0', stacked && 'w-full')}>{children}</div> : null}
    </div>
  );
}

/** Ctrl+, opens settings (as in most desktop apps); returns nothing. */
export function useSettingsShortcut(open: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [open]);
}
