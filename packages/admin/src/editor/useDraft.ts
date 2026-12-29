/*
 * What every editor does with its document: save a draft, publish, discard, take off the site, and
 * let the person choose when someone else saved first. The document itself stays with the editor
 * (a form's state, the builder's undo history); this keeps what was last saved and its `base`, the
 * fingerprint the API compares to know nobody saved in between (packages/api/src/drafts.ts).
 *
 * Nothing typed is ever replaced by an answer: what is typed while a save is on its way stays, and
 * is simply not saved yet.
 */
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/api/client';
import { useI18n } from '@/i18n/i18n';
import { toast } from '@craeftware/ui/toast';
import type { DocStatus } from './status';

export type Saved<V> = { value: V; base: string; status: DocStatus; warnings?: string[] };
export type Busy = 'save' | 'publish' | 'discard' | 'unpublish' | null;
export type Conflict = { by: string; at: string | null; changes: string[]; base: string; then: 'save' | 'publish' };

export type DraftRequests<V> = {
  save(value: V, base: string): Promise<Saved<V>>;
  publish(base: string): Promise<Saved<V>>;
  discard?(base: string): Promise<Saved<V>>;
  unpublish?(base: string): Promise<Saved<V>>;
  /** The document as it is now, for "take their version". */
  load(): Promise<Saved<V>>;
};

export function useDraft<V>({
  value,
  initial,
  replace,
  requests,
  onSaved,
}: {
  /** The document as it is on screen. */
  value: V;
  initial: Saved<V>;
  /** Puts a document in the editor: the answer of a save, a discarded draft, someone's version. */
  replace(value: V): void;
  requests: DraftRequests<V>;
  /** After anything was stored: refresh the lists that show it. */
  onSaved?(out: Saved<V>): void;
}) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(() => ({ ...initial, json: JSON.stringify(initial.value) }));
  const [busy, setBusy] = useState<Busy>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [warnings, setWarnings] = useState<string[]>(initial.warnings ?? []);
  const json = JSON.stringify(value);
  const dirty = json !== saved.json;
  const latest = useRef(json);
  useEffect(() => {
    latest.current = json;
  }, [json]);

  const fail = (e: unknown, then: Conflict['then']) => {
    if (e instanceof ApiError && e.code === 'edit_conflict') {
      const b = e.body as Partial<Conflict>;
      setConflict({ by: b.by ?? '', at: b.at ?? null, changes: b.changes ?? [], base: b.base ?? '', then });
    } else toast.error(e instanceof ApiError && e.message ? e.message : t('error_network'));
    return null;
  };
  /** Takes an answer in; the editor follows unless something was typed since it was sent. */
  const adopt = (out: Saved<V>, sent: string | null) => {
    const next = JSON.stringify(out.value);
    setSaved({ ...out, json: next });
    if (out.warnings) setWarnings(out.warnings);
    if (next !== latest.current && (sent === null || sent === latest.current)) {
      latest.current = next;
      replace(out.value);
    }
    onSaved?.(out);
    return out;
  };
  const run = async (kind: NonNullable<Busy>, then: Conflict['then'], fn: () => Promise<Saved<V> | null>) => {
    if (busy) return null;
    setBusy(kind);
    try {
      return await fn();
    } catch (e) {
      return fail(e, then);
    } finally {
      setBusy(null);
    }
  };
  const send = async (base: string) => adopt(await requests.save(value, base), json);

  const save = (o: { base?: string; quiet?: boolean } = {}) =>
    dirty || o.base
      ? run('save', 'save', async () => {
          const out = await send(o.base ?? saved.base);
          if (!o.quiet) toast.success(out.status.state === 'published' ? t('saved') : t('draft_saved'));
          return out;
        })
      : Promise.resolve(null);

  const publish = (o: { base?: string } = {}) =>
    run('publish', 'publish', async () => {
      const draft = dirty || o.base ? await send(o.base ?? saved.base) : null;
      const out = adopt(await requests.publish(draft?.base ?? saved.base), draft ? JSON.stringify(draft.value) : json);
      toast.success(t('published_now'));
      return out;
    });

  /** Back to what is online; with nothing saved to drop, back to what was saved. */
  const discard = () =>
    run('discard', 'save', async () => {
      const out =
        saved.status.state === 'changed' && requests.discard
          ? adopt(await requests.discard(saved.base), null)
          : (replace(JSON.parse(saved.json) as V), saved);
      toast.success(t('discarded'));
      return out;
    });
  const unpublish = () =>
    run('unpublish', 'save', async () => {
      const draft = dirty ? await send(saved.base) : null;
      const now = await requests.load();
      const out = adopt(await requests.unpublish!(now.base), draft ? JSON.stringify(draft.value) : json);
      toast.success(t('unpublished'));
      return out;
    });

  return {
    dirty,
    busy,
    /** What the API compares to know nobody saved in between. */
    base: saved.base,
    status: saved.status,
    warnings,
    conflict,
    save,
    publish,
    discard: requests.discard ? discard : undefined,
    unpublish: requests.unpublish ? unpublish : undefined,
    /** An answer from elsewhere (the page went back to its original content). */
    adopt: (out: Saved<V>) => adopt(out, null),
    closeConflict: () => setConflict(null),
    keepMine: () => {
      const c = conflict!;
      setConflict(null);
      return c.then === 'publish' ? publish({ base: c.base }) : save({ base: c.base });
    },
    takeTheirs: () => {
      setConflict(null);
      return run('save', 'save', async () => adopt(await requests.load(), null));
    },
  };
}
export type Draft = ReturnType<typeof useDraft<any>>;
