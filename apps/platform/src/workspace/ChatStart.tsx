/* A chat before its first message (DECISIONS.md D198). */
import { Ghost } from '@phosphor-icons/react';
import { Button } from '@craeftware/ui/button';
import { useI18n } from '@/i18n/i18n';

const STARTERS = ['write', 'explain', 'make', 'plan'] as const;
/** Before the first message: what a chat can begin with. */
export function ChatStart({ isPrivate, onPick }: { isPrivate: boolean; onPick(text: string): void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-center gap-6 pt-[12vh] text-center">
      <div className="grid justify-items-center gap-2">
        {isPrivate ? <Ghost aria-hidden className="size-8 text-muted-foreground" /> : null}
        <h2 className="text-2xl font-medium tracking-tight text-balance">
          {t(isPrivate ? 'chat_private_title' : 'chat_start')}
        </h2>
        <p className="max-w-md text-pretty text-muted-foreground">
          {t(isPrivate ? 'chat_private_lead' : 'chat_start_lead')}
        </p>
      </div>
      {isPrivate ? null : (
        <div className="flex flex-wrap justify-center gap-2">
          {STARTERS.map((s) => (
            <Button key={s} variant="outline" size="sm" onClick={() => onPick(t(`chat_go_${s}_text`))}>
              {t(`chat_go_${s}`)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
