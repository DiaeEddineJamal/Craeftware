/*
 * Retention (law 09-08 art. 3 and 55): data is kept no longer than declared to the CNDP. Run
 * `api.purge()` once a day (the starter's server does it on a timer).
 *
 * Each answer's deletion date follows its form's current rule, so a rule changed in the site
 * definition applies to answers already received. An answer under a legal hold loses everything
 * but its held fields at that date, and is deleted when the hold ends.
 */
import type { FormPrivacy, Site } from '@craeftware/schema';
import type { Db } from './db.js';
import { BUILDER_FORM, formPrivacy } from './privacy.js';

/**
 * The SQL that gives a submission's deletion date under a retention rule, with its parameters
 * numbered from `first`. Null: kept until a status is reached, or until the person unsubscribes.
 */
export function retentionExpr(rule: FormPrivacy['retention'], first: number): { sql: string; params: unknown[] } {
  if (rule.days === null) return { sql: 'NULL::timestamptz', params: [] };
  const span = `make_interval(days => $${first}::int)`;
  if (rule.from === 'updated') return { sql: `updated_at + ${span}`, params: [rule.days] };
  if (rule.from === 'status')
    return {
      sql: `CASE WHEN status = $${first + 1} THEN coalesce(status_at, updated_at) + ${span} END`,
      params: [rule.days, rule.status],
    };
  return { sql: `created_at + ${span}`, params: [rule.days] };
}

/** Set one answer's deletion date again, after its status or answers changed. */
export async function settleRetention(db: Db, site: Site, id: number, type: string) {
  const p = formPrivacy(site, type);
  if (!p) return;
  const e = retentionExpr(p.retention, 2);
  await db.q(`UPDATE submissions SET retain_until = ${e.sql} WHERE id = $1 AND anonymised_at IS NULL`, [
    id,
    ...e.params,
  ]);
}

export type PurgeResult = {
  /** Answers deleted, because their time was up or their legal hold ended. */
  deleted: number;
  /** Answers reduced to their held fields, for a legal hold. */
  anonymised: number;
  /** Activity-log rows that lost their IP and browser, and rows deleted. */
  logsAnonymised: number;
  logsDeleted: number;
};

export async function purge(db: Db, site: Site, now = new Date()): Promise<PurgeResult> {
  const out: PurgeResult = { deleted: 0, anonymised: 0, logsAnonymised: 0, logsDeleted: 0 };
  const types = [...site.forms.map((f) => f.type), ...(site.privacy?.builderForms ? [BUILDER_FORM] : [])];
  for (const type of types) {
    const p = formPrivacy(site, type)!;
    const e = retentionExpr(p.retention, 2);
    await db.q(
      `UPDATE submissions SET retain_until = ${e.sql}
        WHERE type = $1 AND anonymised_at IS NULL AND retain_until IS DISTINCT FROM ${e.sql}`,
      [type, ...e.params],
    );
    const hold = p.retention.legalHoldDays;
    if (hold) {
      // time is up but another law still needs part of it: keep the held fields only
      const held = ['_ref', ...(p.retention.heldFields ?? [])];
      const rows = await db.q(
        `UPDATE submissions
            SET data = (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
                          FROM jsonb_each(data) WHERE key = ANY($2::text[])),
                subject = NULL, consent = NULL, marketing = NULL, unsubscribe_token = NULL,
                anonymised_at = $4, retain_until = NULL,
                held_until = created_at + make_interval(days => $3::int)
          WHERE type = $1 AND anonymised_at IS NULL AND retain_until < $4
            AND created_at + make_interval(days => $3::int) > $4
          RETURNING id`,
        [type, held, hold, now],
      );
      out.anonymised += rows.length;
    }
  }
  out.deleted += (
    await db.q(
      'DELETE FROM submissions WHERE (retain_until < $1 AND anonymised_at IS NULL) OR held_until < $1 RETURNING id',
      [now],
    )
  ).length;

  const log = site.privacy?.activityLog ?? {};
  out.logsAnonymised = (
    await db.q(
      `UPDATE audit_logs SET ip = NULL, user_agent = NULL
        WHERE created_at < $1::timestamptz - make_interval(days => $2::int) AND (ip IS NOT NULL OR user_agent IS NOT NULL)
        RETURNING id`,
      [now, log.anonymiseAfterDays ?? 365],
    )
  ).length;
  out.logsDeleted = (
    await db.q(
      'DELETE FROM audit_logs WHERE created_at < $1::timestamptz - make_interval(days => $2::int) RETURNING id',
      [now, log.deleteAfterDays ?? 730],
    )
  ).length;
  // an invitation nobody answered: a month after it expired, the address has no reason to be here
  await db.q("DELETE FROM invitations WHERE expires_at < $1::timestamptz - interval '30 days'", [now]);
  return out;
}

/**
 * Erase answers now (an erasure request, art. 9): each is deleted, or reduced to its held fields
 * when a legal hold still runs. Activity-log rows about them lose the sender's name.
 */
export async function eraseSubmissions(db: Db, site: Site, ids: number[], now = new Date()) {
  let anonymised = 0;
  const rows = await db.q<{ id: number; type: string }>('SELECT id, type FROM submissions WHERE id = ANY($1)', [ids]);
  for (const type of new Set(rows.map((r) => r.type))) {
    const hold = formPrivacy(site, type)?.retention;
    if (!hold?.legalHoldDays) continue;
    anonymised += (
      await db.q(
        `UPDATE submissions
            SET data = (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
                          FROM jsonb_each(data) WHERE key = ANY($3::text[])),
                subject = NULL, consent = NULL, marketing = NULL, unsubscribe_token = NULL,
                anonymised_at = $5, retain_until = NULL,
                held_until = created_at + make_interval(days => $4::int)
          WHERE id = ANY($1) AND type = $2 AND created_at + make_interval(days => $4::int) > $5
          RETURNING id`,
        [ids, type, ['_ref', ...(hold.heldFields ?? [])], hold.legalHoldDays, now],
      )
    ).length;
  }
  const deleted = (
    await db.q('DELETE FROM submissions WHERE id = ANY($1) AND anonymised_at IS NULL RETURNING id', [ids])
  ).length;
  await db.q(
    "UPDATE audit_logs SET target_label = NULL WHERE section = 'submissions' AND target_id = ANY($1::text[])",
    [ids.map(String)],
  );
  return { deleted, anonymised };
}
