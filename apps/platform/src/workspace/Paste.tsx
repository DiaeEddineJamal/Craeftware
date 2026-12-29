/*
 * A large text pasted in the message box (DECISIONS.md D152): it becomes an attached text file, so the box
 * stays readable and the AI reads the file only as far as it needs. Its card opens it; it can go back into
 * the message, or be removed.
 */
import { useQuery } from '@tanstack/react-query';
import { Button } from '@craeftware/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@craeftware/ui/dialog';
import { Loader } from '@craeftware/ui/loader';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';

/** The most characters in a message, here and on the server (ai.ts, MAX_PROMPT). */
export const MAX_MESSAGE = 20_000;
/** From this size a pasted text is attached instead. */
export const isLargePaste = (pasted: string) => pasted.length > 4000 || pasted.split('\n').length > 80;
/** The file a pasted text becomes. */
export const pasteFile = (pasted: string, n: number) =>
  new File([pasted], `pasted-text-${n}.txt`, { type: 'text/plain' });

export function PasteDialog({
  projectId,
  upload,
  name,
  room,
  onClose,
  onRemove,
  onText,
}: {
  projectId: string;
  upload: string;
  name: string;
  /** The characters the message can still take. */
  room: number;
  onClose(): void;
  onRemove(): void;
  onText(pasted: string): void;
}) {
  const { t, locale } = useI18n();
  const file = useQuery({
    queryKey: ['pasted', upload],
    queryFn: async () => (await api<{ text: string }>(`/api/projects/${projectId}/atelier/pasted/${upload}`)).text,
    staleTime: Infinity,
  });
  const fits = file.data !== undefined && file.data.length <= room;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('ai_paste_title')}</DialogTitle>
          <DialogDescription>
            {file.data === undefined || fits
              ? t('ai_paste_lead')
              : t('ai_paste_large', { n: new Intl.NumberFormat(locale).format(MAX_MESSAGE) })}
          </DialogDescription>
        </DialogHeader>
        {file.isPending ? <Loader /> : null}
        {file.error ? <p className="text-sm text-destructive">{t(errorKey(file.error))}</p> : null}
        {file.data !== undefined ? (
          <pre
            dir="auto"
            tabIndex={0}
            aria-label={name}
            className="max-h-[50svh] overflow-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs whitespace-pre-wrap break-words outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {file.data}
          </pre>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onRemove}>
            {t('br_attachment_remove')}
          </Button>
          <Button disabled={!fits} onClick={() => onText(file.data!)}>
            {t('ai_paste_back')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
