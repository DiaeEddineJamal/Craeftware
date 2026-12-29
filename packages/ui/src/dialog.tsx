/*
 * Dialogs and confirmations on beUI's center-morph modal (DECISIONS.md D36, D37): it unfolds
 * from its centre in under 300 ms, traps focus and closes on Escape. The visible title names
 * the dialog; a confirmation is an alertdialog with no close cross.
 */
import {
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useState,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
} from 'react';
import { cn } from '@craeftware/ui/lib/utils';
import {
  CenterMorphModal,
  CenterMorphModalClose,
  CenterMorphModalContent,
  CenterMorphModalTrigger,
} from '@craeftware/ui/motion/center-morph-modal';
import { Button, type ButtonProps } from '@craeftware/ui/button';

type Ids = { title: string; description: string; describe(on: boolean): void };
const IdsCtx = createContext<Ids | null>(null);
const useIds = () => useContext(IdsCtx);

export function Dialog({
  open,
  onOpenChange,
  children,
}: {
  open?: boolean;
  onOpenChange?(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <CenterMorphModal open={open} onOpenChange={onOpenChange}>
      {children}
    </CenterMorphModal>
  );
}

/** The element that opens the dialog (`asChild` is accepted for the old call sites). */
export function DialogTrigger({ children }: { asChild?: boolean; children: ReactElement }) {
  return <CenterMorphModalTrigger>{children}</CenterMorphModalTrigger>;
}

export function DialogClose({ children }: { asChild?: boolean; children: ReactElement }) {
  return <CenterMorphModalClose>{children}</CenterMorphModalClose>;
}

function Content({
  role,
  className,
  children,
  showCloseButton,
}: {
  role: 'dialog' | 'alertdialog';
  className?: string;
  children: ReactNode;
  showCloseButton: boolean;
}) {
  const id = useId();
  const [described, describe] = useState(false);
  const ids: Ids = { title: `${id}-title`, description: `${id}-description`, describe };
  return (
    <IdsCtx.Provider value={ids}>
      <CenterMorphModalContent
        role={role}
        ariaLabelledBy={ids.title}
        ariaDescribedBy={described ? ids.description : undefined}
        showCloseButton={showCloseButton}
        className={cn('grid max-w-[34rem] gap-4 p-6 text-sm shadow-lg', className)}
      >
        {children}
      </CenterMorphModalContent>
    </IdsCtx.Provider>
  );
}

export function DialogContent({
  className,
  children,
  showCloseButton = true,
}: {
  className?: string;
  children: ReactNode;
  showCloseButton?: boolean;
}) {
  return (
    <Content role="dialog" className={className} showCloseButton={showCloseButton}>
      {children}
    </Content>
  );
}

export function DialogHeader({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  // room at the inline end for the close cross
  return <div className={cn('flex flex-col gap-1.5 pe-8 text-start', className)} {...rest} />;
}

export function DialogFooter({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...rest} />;
}

export function DialogTitle({ className, ...rest }: HTMLAttributes<HTMLHeadingElement>) {
  const ids = useIds();
  return <h2 id={ids?.title} className={cn('text-base leading-snug font-medium', className)} {...rest} />;
}

export function DialogDescription({ className, ...rest }: HTMLAttributes<HTMLParagraphElement>) {
  const ids = useIds();
  const describe = ids?.describe;
  useLayoutEffect(() => {
    describe?.(true);
    return () => describe?.(false);
  }, [describe]);
  return <p id={ids?.description} className={cn('text-muted-foreground', className)} {...rest} />;
}

/* Confirmations: the same modal as an alertdialog. */

export const AlertDialog = Dialog;
export const AlertDialogTrigger = DialogTrigger;
export const AlertDialogHeader = ({ className, ...rest }: HTMLAttributes<HTMLDivElement>) => (
  <DialogHeader className={cn('pe-0', className)} {...rest} />
);
export const AlertDialogFooter = DialogFooter;
export const AlertDialogTitle = DialogTitle;
export const AlertDialogDescription = DialogDescription;

export function AlertDialogContent({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Content role="alertdialog" className={className} showCloseButton={false}>
      {children}
    </Content>
  );
}

export function AlertDialogCancel({ variant = 'outline', ...rest }: ButtonProps) {
  return (
    <CenterMorphModalClose>
      <Button variant={variant} {...rest} />
    </CenterMorphModalClose>
  );
}

/** The confirming button: runs its onClick, then closes the dialog. */
export function AlertDialogAction(props: ButtonProps) {
  return (
    <CenterMorphModalClose>
      <Button {...props} />
    </CenterMorphModalClose>
  );
}
