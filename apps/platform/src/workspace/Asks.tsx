/*
 * When the AI needs the person (DECISIONS.md D116), as Claude's desktop app does: a question from
 * ask_person in beUI's Approval Card (its options, or their own words), and a permission request
 * from Claude Code in beUI's Tool Approval. The answer goes back to the waiting AI; the run goes on.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { ApprovalCard, type ApprovalCardAnswers } from '@craeftware/ui/agents/approval-card';
import { ToolApproval, type ToolApprovalStatus } from '@craeftware/ui/agents/tool-approval';
import { Button } from '@craeftware/ui/button';
import { Input } from '@craeftware/ui/input';
import { Label } from '@craeftware/ui/label';
import { toast } from '@craeftware/ui/toast';
import { LockKey } from '@phosphor-icons/react';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';
import { CHATS, convPath } from './chats';
import { useForgeSettings } from './forge-settings';
import { notify } from './notify';

export type Ask = {
  id: string;
  action: 'ask' | 'approve' | 'secret';
  args: Record<string, unknown>;
  agent: string;
  /** The conversation it belongs to (D139): shown there only. */
  conversation?: string | null;
};

/**
 * The questions of the chats' AIs (D207), as they come and as they end: a project's come with what drives its browser
 * (AiPage). Those that wait are given again at each connection (D139).
 */
export function useChatAsks(): [Ask[], (id: string) => void] {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const on = useForgeSettings(null).effective.notifications;
  const say = useRef({ t, on, navigate });
  useEffect(() => {
    say.current = { t, on, navigate };
  });
  const [asks, setAsks] = useState<Ask[]>([]);
  useEffect(() => {
    const events = new EventSource(`/api/projects/${CHATS}/browser/commands`);
    events.onmessage = (m) => {
      const e = JSON.parse(m.data) as Ask | { type: 'asks'; asks: Ask[] } | { type: 'settled'; id: string };
      if (!('type' in e)) {
        setAsks((all) => [...all.filter((x) => x.id !== e.id), e]);
        const n = say.current;
        if (n.on)
          void notify({
            title: n.t('forge_notify_ask', { name: e.agent }),
            body: String(e.args.question ?? '').slice(0, 200),
            tag: `forge-ask-${e.id}`,
            open: () => e.conversation && void n.navigate(convPath(CHATS, e.conversation)),
          });
      } else if (e.type === 'asks') setAsks(e.asks);
      else setAsks((all) => all.filter((x) => x.id !== e.id));
      // its mark in the sidebar
      void qc.invalidateQueries({ queryKey: ['conversations', CHATS] });
    };
    return () => events.close();
  }, [qc]);
  return [asks, (id) => setAsks((all) => all.filter((x) => x.id !== id))];
}

/**
 * Sends the answer; the card goes once it arrived (D139). A question that no longer waits (the AI stopped,
 * or its time was up) says so and goes too; one the platform could not be asked about stays, to try again.
 */
function useAnswer(projectId: string, id: string, onDone: () => void) {
  const { t } = useI18n();
  return async (body: object) => {
    let said: object = {};
    try {
      said = await api<object>(`/api/projects/${projectId}/browser/results/${id}`, { body });
    } catch (e) {
      const over = e instanceof PlatformError && e.code === 'browser_command_unknown';
      toast.error(t(over ? 'ask_over' : errorKey(e)));
      if (!over) return false;
      said = { kept: [] };
    }
    onDone();
    return said;
  };
}

function Question({ projectId, ask, onDone }: { projectId: string; ask: Ask; onDone(): void }) {
  const { t } = useI18n();
  const answer = useAnswer(projectId, ask.id, onDone);
  const options = Array.isArray(ask.args.options) ? (ask.args.options as unknown[]).map(String).slice(0, 8) : [];
  return (
    <ApprovalCard
      title={t('ask_title', { name: ask.agent })}
      questions={[
        {
          id: 'q',
          title: String(ask.args.question ?? ''),
          options: options.map((o) => ({ value: o, label: o })),
          multiple: ask.args.multiple === true,
          allowCustom: true,
          customPlaceholder: t('ask_custom'),
        },
      ]}
      submitLabel={t('ask_send')}
      onSubmit={(answers: ApprovalCardAnswers) => {
        const a = answers.q;
        const text = [...(a?.selected ?? []), a?.custom?.trim()].filter(Boolean).join(', ');
        void answer({ ok: true, data: text || '(no answer)' });
      }}
      onDismiss={() => {
        void answer({ ok: false, error: 'The person chose not to answer: carry on with your best judgment.' });
      }}
    />
  );
}

function Permission({ projectId, ask, onDone }: { projectId: string; ask: Ask; onDone(): void }) {
  const { t } = useI18n();
  const answer = useAnswer(projectId, ask.id, onDone);
  const [status, setStatus] = useState<ToolApprovalStatus>('pending');
  const input = (ask.args.input ?? {}) as Record<string, unknown>;
  // the starts of commands a yes for good keeps for the project (D204); none when it is to be looked at each time
  const always = Array.isArray(ask.args.always) ? ask.args.always.map(String) : [];
  const qc = useQueryClient();
  const decide = (allow: boolean, forGood = false) => {
    setStatus(allow ? 'approved' : 'denied');
    const yes = { ok: true, data: { allow: true, ...(forGood ? { always: true } : {}) } };
    void answer(allow ? yes : { ok: false, error: 'The person denied it.' }).then((sent) => {
      if (!sent) return setStatus('pending');
      if (!forGood) return;
      if ((sent as { kept?: string[] }).kept) void qc.invalidateQueries({ queryKey: ['forge-settings'] });
      else toast.error(t('ask_always_full'));
    });
  };
  return (
    <ToolApproval
      // Sinopis's own request to start the project (D184), kept for the next times
      {...(ask.args.run === true
        ? {
            tool: t('ai_tool_terminal'),
            title: t(ask.args.own === true ? 'ask_try_title' : 'ask_run_title', { name: ask.agent }),
            description: t(ask.args.own === true ? 'ask_try_lead' : 'ask_run_lead'),
          }
        : { tool: String(ask.args.tool_name ?? ''), title: t('ask_permission', { name: ask.agent }) })}
      labels={{
        ...{ viewDetails: t('ask_details'), deny: t('ask_deny'), pending: t('ask_pending') },
        ...{ approved: t('ask_allowed'), denied: t('ask_denied') },
        allowOnce: t(ask.args.run === true ? 'ask_allow' : 'ask_allow_once'),
        alwaysAllow: t('ask_always', { commands: always.join(', ') }),
      }}
      parameters={Object.entries(input)
        .slice(0, 6)
        .map(([k, v]) => ({
          id: k,
          label: k === 'command' ? t('ask_command') : k,
          value: typeof v === 'string' ? v : JSON.stringify(v),
        }))}
      status={status}
      defaultOpen
      onApprove={() => decide(true)}
      onAlwaysAllow={always.length ? () => decide(true, true) : undefined}
      onDeny={() => decide(false)}
    />
  );
}

/** A password or a key the AI needs (D211): typed here, kept as a variable of the project, never told to the AI. */
function Secret({ projectId, ask, onDone }: { projectId: string; ask: Ask; onDone(): void }) {
  const { t } = useI18n();
  const answer = useAnswer(projectId, ask.id, onDone);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const name = String(ask.args.name ?? '');
  const send = (body: object) => {
    setBusy(true);
    void answer(body).then((sent) => !sent && setBusy(false));
  };
  return (
    <form
      aria-label={t('ask_secret_title', { name: ask.agent })}
      className="grid gap-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (value && !busy) send({ ok: true, data: { value } });
      }}
    >
      <p className="flex items-center gap-2 text-sm font-medium">
        <LockKey aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        {t('ask_secret_title', { name: ask.agent })}
      </p>
      <p dir="auto" className="text-sm text-pretty">
        {String(ask.args.why ?? '')}
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor={`secret-${ask.id}`} className="font-mono text-xs" dir="ltr">
          {name}
        </Label>
        <Input
          id={`secret-${ask.id}`}
          type="password"
          dir="ltr"
          autoComplete="off"
          maxLength={4000}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      {ask.args.exists === true ? <p className="text-xs text-warning">{t('secret_replaces')}</p> : null}
      <p className="text-xs text-pretty text-muted-foreground">{t('ask_secret_lead')}</p>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() =>
            send({ ok: false, error: 'The person did not give it: go on without it, and say what lacks.' })
          }
        >
          {t('ask_secret_no')}
        </Button>
        <Button type="submit" size="sm" disabled={!value || busy}>
          {t('ask_secret_yes')}
        </Button>
      </div>
    </form>
  );
}

/** The questions and permissions waiting, in the thread. */
export function Asks({ projectId, asks, onDone }: { projectId: string; asks: Ask[]; onDone(id: string): void }) {
  if (!asks.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3">
      {asks.map((a) =>
        a.action === 'ask' ? (
          <Question key={a.id} projectId={projectId} ask={a} onDone={() => onDone(a.id)} />
        ) : a.action === 'secret' ? (
          <Secret key={a.id} projectId={projectId} ask={a} onDone={() => onDone(a.id)} />
        ) : (
          <Permission key={a.id} projectId={projectId} ask={a} onDone={() => onDone(a.id)} />
        ),
      )}
    </div>
  );
}
