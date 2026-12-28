/*
 * When the AI needs the person (DECISIONS.md D116), as Claude's desktop app does: a question from
 * ask_person in beUI's Approval Card (its options, or their own words), and a permission request
 * from Claude Code in beUI's Tool Approval. The answer goes back to the waiting AI; the run goes on.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApprovalCard, type ApprovalCardAnswers } from '@frescokit/ui/agents/approval-card';
import { ToolApproval, type ToolApprovalStatus } from '@frescokit/ui/agents/tool-approval';
import { toast } from '@frescokit/ui/toast';
import { api, errorKey, PlatformError } from '@/api';
import { useI18n } from '@/i18n/i18n';

export type Ask = {
  id: string;
  action: 'ask' | 'approve';
  args: Record<string, unknown>;
  agent: string;
  /** The conversation it belongs to (D139): shown there only. */
  conversation?: string | null;
};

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
            title: t('ask_run_title', { name: ask.agent }),
            description: t('ask_run_lead'),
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

/** The questions and permissions waiting, in the thread. */
export function Asks({ projectId, asks, onDone }: { projectId: string; asks: Ask[]; onDone(id: string): void }) {
  if (!asks.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3">
      {asks.map((a) =>
        a.action === 'ask' ? (
          <Question key={a.id} projectId={projectId} ask={a} onDone={() => onDone(a.id)} />
        ) : (
          <Permission key={a.id} projectId={projectId} ask={a} onDone={() => onDone(a.id)} />
        ),
      )}
    </div>
  );
}
