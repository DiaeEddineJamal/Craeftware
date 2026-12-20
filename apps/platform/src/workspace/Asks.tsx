/*
 * When the AI needs the person (DECISIONS.md D116), as Claude's desktop app does: a question from
 * ask_person in beUI's Approval Card (its options, or their own words), and a permission request
 * from Claude Code in beUI's Tool Approval. The answer goes back to the waiting AI; the run goes on.
 */
import { useState } from 'react';
import { ApprovalCard, type ApprovalCardAnswers } from '@frescokit/ui/agents/approval-card';
import { ToolApproval, type ToolApprovalStatus } from '@frescokit/ui/agents/tool-approval';
import { api } from '@/api';
import { useI18n } from '@/i18n/i18n';

export type Ask = { id: string; action: 'ask' | 'approve'; args: Record<string, unknown>; agent: string };

const answer = (projectId: string, id: string, body: object) =>
  api(`/api/projects/${projectId}/browser/results/${id}`, { body }).catch(() => {});

function Question({ projectId, ask, onDone }: { projectId: string; ask: Ask; onDone(): void }) {
  const { t } = useI18n();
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
        void answer(projectId, ask.id, { ok: true, data: text || '(no answer)' });
        onDone();
      }}
      onDismiss={() => {
        void answer(projectId, ask.id, {
          ok: false,
          error: 'The person chose not to answer: carry on with your best judgment.',
        });
        onDone();
      }}
    />
  );
}

function Permission({ projectId, ask, onDone }: { projectId: string; ask: Ask; onDone(): void }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<ToolApprovalStatus>('pending');
  const input = (ask.args.input ?? {}) as Record<string, unknown>;
  const decide = (allow: boolean) => {
    setStatus(allow ? 'approved' : 'denied');
    void answer(
      projectId,
      ask.id,
      allow ? { ok: true, data: { allow: true } } : { ok: false, error: 'The person denied it.' },
    );
    window.setTimeout(onDone, 600);
  };
  return (
    <ToolApproval
      tool={String(ask.args.tool_name ?? '')}
      title={t('ask_permission', { name: ask.agent })}
      parameters={Object.entries(input)
        .slice(0, 6)
        .map(([k, v]) => ({ id: k, label: k, value: typeof v === 'string' ? v : JSON.stringify(v) }))}
      status={status}
      defaultOpen
      onApprove={() => decide(true)}
      onDeny={() => decide(false)}
    />
  );
}

/** The questions and permissions waiting, in the thread. */
export function Asks({ projectId, asks, onDone }: { projectId: string; asks: Ask[]; onDone(id: string): void }) {
  if (!asks.length) return null;
  return (
    <div className="grid gap-3">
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
