/*
 * A side panel on beUI's drawer: it slides in from the inline end (the left in Arabic), traps
 * focus, closes on Escape, the backdrop or a swipe, and is named by its visible title.
 */
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { cn } from '@frescokit/ui/lib/utils';
import { Drawer } from '@frescokit/ui/motion/drawer';

type Ctx = { open: boolean; onOpenChange(open: boolean): void };
const SheetCtx = createContext<Ctx | null>(null);
type Ids = { title: string; description: string; describe(on: boolean): void };
const IdsCtx = createContext<Ids | null>(null);

export function Sheet({ open, onOpenChange, children }: Ctx & { children: ReactNode }) {
  return <SheetCtx.Provider value={{ open, onOpenChange }}>{children}</SheetCtx.Provider>;
}

export function SheetContent({
  side = 'end',
  className,
  children,
}: {
  /** The old physical names are read as the inline end. */
  side?: 'start' | 'end' | 'right' | 'left';
  className?: string;
  children: ReactNode;
}) {
  const ctx = useContext(SheetCtx)!;
  const id = useId();
  const [described, describe] = useState(false);
  const ids: Ids = { title: `${id}-title`, description: `${id}-description`, describe };
  return (
    <IdsCtx.Provider value={ids}>
      <Drawer
        open={ctx.open}
        onOpenChange={ctx.onOpenChange}
        side={side === 'start' ? 'start' : 'end'}
        ariaLabelledBy={ids.title}
        ariaDescribedBy={described ? ids.description : undefined}
        className={cn('w-80 gap-4 rounded-none border-border p-6 text-sm sm:rounded-s-xl', className)}
      >
        {children}
      </Drawer>
    </IdsCtx.Provider>
  );
}

export function SheetHeader({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1.5 text-start', className)} {...rest} />;
}

export function SheetTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  const ids = useContext(IdsCtx);
  return <h2 id={ids?.title} className={cn('text-base font-semibold', className)} {...rest} />;
}

export function SheetDescription({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  const ids = useContext(IdsCtx);
  const describe = ids?.describe;
  useLayoutEffect(() => {
    describe?.(true);
    return () => describe?.(false);
  }, [describe]);
  return <p id={ids?.description} className={cn('text-muted-foreground', className)} {...rest} />;
}
