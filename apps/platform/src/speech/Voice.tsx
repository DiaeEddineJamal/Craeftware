/*
 * Dictation in the message box (DECISIONS.md D193): the microphone beside Send, the embers while the person speaks, and
 * the words in the box as they come, to be read and changed before they are sent.
 */
import { Microphone, Stop } from '@phosphor-icons/react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button } from '@craeftware/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@craeftware/ui/dialog';
import { Spinner } from '@craeftware/ui/loader';
import { Segmented } from '@craeftware/ui/segmented';
import { SettingsGroup, SettingsRow } from '@craeftware/ui/settings-dialog';
import { cn } from '@craeftware/ui/lib/utils';
import { toast } from '@craeftware/ui/toast';
import { Tooltip } from '@craeftware/ui/motion/tooltip';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorKey } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { UI_LOCALES } from '@/i18n/messages';
import { updateDraft } from '@/workspace/drafts';
import { placed } from './phrases';
import { SpeechModels, useSpeech, type SpeechState } from './SpeechModels';
import { useDictation } from './useDictation';

// only once somebody speaks
const VoiceFrame = lazy(() => import('./VoiceFrame').then((m) => ({ default: m.VoiceFrame })));

type At = { draft: string; before: string; after: string };
export function useVoice({
  draft,
  box,
  max,
}: {
  draft: string;
  box: RefObject<HTMLTextAreaElement | null>;
  /** The longest message. */
  max: number;
}) {
  const { t } = useI18n();
  const speech = useSpeech();
  const [choosing, setChoosing] = useState(false);
  // where the words go: the text around the caret when the person began
  const [at, setAt] = useState<At | null>(null);
  const place = useRef<At | null>(null);
  // Send was pressed while the person spoke: the last words first
  const sending = useRef<((text: string) => void) | null>(null);
  const dict = useDictation({
    onEnd(words) {
      const p = place.current;
      const send = sending.current;
      sending.current = null;
      if (!p) return;
      const text = placed(p.before, words, p.after).slice(0, max);
      if (words) updateDraft(p.draft, () => ({ text }));
      if (send) return void (text.trim() && send(text));
      if (!words) return;
      const caret = Math.min(max, placed(p.before, words, '').length);
      requestAnimationFrame(() => {
        box.current?.focus();
        box.current?.setSelectionRange(caret, caret);
      });
    },
    onError(key) {
      if (key === 'error_speech_missing') setChoosing(true);
      else toast.error(t(key));
    },
  });
  const { leave, cancel } = dict;
  const finish = (send?: (text: string) => void) => {
    sending.current = send ?? null;
    dict.finish();
  };
  const on = dict.state !== 'off';
  // another conversation, or the page left: what was understood stays in this one's box
  useEffect(() => leave, [draft, leave]);
  // Escape gives it up, wherever the focus is, before anything else hears it
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
      box.current?.focus();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [on, cancel, box]);

  const start = () => {
    setChoosing(false);
    sending.current = null;
    const input = box.current;
    const text = input?.value ?? '';
    // a text brought back has its caret at the start, where nobody put it: after it, then
    const [from, to] = input?.selectionEnd ? [input.selectionStart, input.selectionEnd] : [text.length, text.length];
    place.current = { draft, before: text.slice(0, from), after: text.slice(to) };
    setAt(place.current);
    input?.focus();
    void dict.start();
  };
  const press = () => {
    if (speech.data && !speech.data.model) setChoosing(true);
    else start();
  };
  /** The box while the person speaks: what is understood, then what may still change, quieter. */
  let shown: { value: string; decorate(): ReactNode } | null = null;
  if (on && at) {
    const { sure, live } = dict.said;
    const value = placed(at.before, `${sure} ${live}`, at.after);
    const from = placed(at.before, sure, '').length;
    const to = placed(at.before, `${sure} ${live}`, '').length;
    shown = {
      value,
      decorate: () => (
        <>
          {value.slice(0, from)}
          <span className="text-muted-foreground">{value.slice(from, to)}</span>
          {value.slice(to)}
        </>
      ),
    };
  }
  return { on, state: dict.state, stream: dict.stream, shown, press, start, cancel, finish, choosing, setChoosing };
}
export type Voice = ReturnType<typeof useVoice>;

/** The microphone, which is the way to stop while it listens, as in Claude. The embers fly back into it. */
export function VoiceButton({ voice, place }: { voice: Voice; place: (el: HTMLElement | null) => void }) {
  const { t } = useI18n();
  const label = t(voice.on ? 'dict_stop' : 'dict_start');
  return (
    <span ref={place} className="flex shrink-0">
      <Tooltip content={label} side="top">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          disabled={voice.state === 'ending'}
          onClick={voice.on ? () => voice.finish() : voice.press}
          className={cn(
            'size-8 rounded-full',
            voice.on
              ? 'bg-primary/12 text-primary hover:bg-primary/20 hover:text-primary disabled:opacity-100'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {voice.state === 'ending' ? (
            <Spinner size={14} className="text-current" />
          ) : voice.on ? (
            <Stop className="size-3.5" weight="fill" />
          ) : (
            <Microphone className="size-[1.15rem]" />
          )}
        </Button>
      </Tooltip>
    </span>
  );
}

/** The embers over the box, drawn only from the first word on, and what is said of it to a screen reader. */
export function VoiceGlow({ voice, target }: { voice: Voice; target: HTMLElement | null }) {
  const { t } = useI18n();
  const [here, setHere] = useState(false);
  const active = voice.state === 'listening';
  if (active && !here) setHere(true);
  return (
    <>
      <span role="status" className="sr-only">
        {active ? t('dict_listening') : voice.state === 'ending' ? t('dict_ending') : ''}
      </span>
      {here ? (
        <Suspense fallback={null}>
          <VoiceFrame stream={voice.stream} active={active} target={target} onGone={() => setHere(false)} />
        </Suspense>
      ) : null}
    </>
  );
}

/** No model yet: the choice, from the microphone itself. */
export function VoiceDialog({ voice }: { voice: Voice }) {
  const { t } = useI18n();
  const speech = useSpeech(voice.choosing);
  return (
    <Dialog open={voice.choosing} onOpenChange={voice.setChoosing}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-4">
        <DialogHeader>
          <DialogTitle>{t('speech_title')}</DialogTitle>
          <DialogDescription>{t('speech_lead')}</DialogDescription>
        </DialogHeader>
        <div className="-mx-1 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto px-1">
          <SpeechModels onReady={voice.start} />
        </div>
        {speech.data?.model ? (
          <div className="flex justify-end">
            <Button onClick={voice.start}>
              <Microphone />
              {t('dict_start')}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Settings → Voice. */
export function VoiceSettings() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const speech = useSpeech();
  const language = speech.data?.language ?? 'auto';
  const pick = (value: string) =>
    void api<SpeechState>('/api/speech', { method: 'PUT', body: { language: value } })
      .then((s) => qc.setQueryData(['speech'], s))
      .catch((e) => toast.error(t(errorKey(e))));
  return (
    <>
      <SettingsGroup>
        <SettingsRow label={t('speech_language')} description={t('speech_language_lead')} stacked>
          <Segmented
            label={t('speech_language')}
            value={language}
            onChange={pick}
            options={[
              { value: 'auto', label: t('speech_auto') },
              ...UI_LOCALES.map((l) => ({ value: l.code as string, label: l.label, lang: l.code })),
            ]}
          />
        </SettingsRow>
      </SettingsGroup>
      <h4 className="mb-1 text-xs font-medium text-foreground-subtle">{t('speech_models')}</h4>
      <p className="mb-3 text-xs text-pretty text-muted-foreground">{t('speech_lead')}</p>
      <div className="grid gap-3">
        <SpeechModels />
      </div>
    </>
  );
}
