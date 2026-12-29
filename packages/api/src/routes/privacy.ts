/*
 * The rights of the people who send forms (law 09-08 art. 7-10, DECISIONS.md D21).
 *
 * Admin, with the `privacy` permission:
 * - `GET /privacy/subject?email=`: everything held about one person.
 * - `GET /privacy/subject/export?email=`: the same, as a file to send them (access, art. 7).
 * - `POST /privacy/subject/erase`: erase it (art. 9), keeping only what a legal hold requires.
 * Rectification (art. 8) is `PATCH /submissions/:id` with `data`.
 *
 * Public: `POST /unsubscribe/:token`, the link in every newsletter (art. 10, RFC 8058 one-click).
 */
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { labelText, type FormPrivacy, type Label } from '@craeftware/schema';
import { body, fail, messageLocale, need, type Ctx } from '../http.js';
import { t } from '../messages.js';
import { BUILDER_FORM, formNotice } from '../privacy.js';
import { eraseSubmissions } from '../purge.js';
import { maskEmail } from '../security/otp.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const subjectHash = (email: string) => crypto.createHash('sha256').update(email).digest('hex');

/** The e-mail a request is about, checked and lower-cased. */
function subjectParam(req: Request, value: unknown): string {
  const email = String(value ?? '')
    .trim()
    .toLowerCase();
  if (!EMAIL.test(email)) fail(400, 'email_invalid', {}, { field: 'email' });
  return email;
}

export function publicPrivacyRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, site } = ctx;

  /** Always answers ok: a second click, or an old link, is not an error for the person. */
  r.post('/unsubscribe/:token', async (req, res) => {
    const token = String(req.params.token ?? '').slice(0, 64);
    const row = await db.one<any>('SELECT id, type, subject FROM submissions WHERE unsubscribe_token = $1', [token]);
    if (row) {
      if (site.form(row.type)?.unsubscribe) {
        // a newsletter keeps the address only to send it: leaving deletes it
        await eraseSubmissions(db, site, [row.id]);
        if (row.subject)
          await db.q('INSERT INTO suppressions (type, subject_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
            row.type,
            subjectHash(row.subject),
          ]);
      } else {
        await db.q(
          'UPDATE submissions SET marketing = NULL, unsubscribe_token = NULL, updated_at = now() WHERE id = $1',
          [row.id],
        );
      }
    }
    res.json({ ok: true });
  });
  return r;
}

export function adminPrivacyRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, site, audit } = ctx;
  r.use('/privacy', need(ctx, 'privacy'));

  /** Answers about a person: by the e-mail they gave, also in forms that do not name it as theirs. */
  const answersOf = (email: string) =>
    db.q<any>(
      `SELECT * FROM submissions
        WHERE subject = $1
           OR (anonymised_at IS NULL AND EXISTS (SELECT 1 FROM jsonb_each_text(data) j WHERE lower(trim(j.value)) = $1))
        ORDER BY created_at DESC`,
      [email],
    );

  async function personFile(req: Request, email: string) {
    const locale = messageLocale(site, req);
    const answers = await answersOf(email);
    const suppressed = await db.q<{ type: string }>('SELECT type FROM suppressions WHERE subject_hash = $1', [
      subjectHash(email),
    ]);
    return {
      email,
      controller: site.privacy?.controller,
      generatedAt: new Date().toISOString(),
      submissions: answers.map((s) => {
        const def = site.form(s.type);
        const labels: Record<string, string> = def
          ? Object.fromEntries(def.fields.map((f) => [f.name, labelText(f.label, locale, site.defaultLocale)]))
          : (s.data?._fields ?? {});
        return {
          id: s.id,
          ref: s.data?._ref ?? null,
          type: s.type,
          form: def ? labelText(def.label, locale, site.defaultLocale) : (s.data?.form ?? s.type),
          receivedAt: s.created_at,
          updatedAt: s.updated_at,
          status: s.status,
          locale: s.locale,
          answers: Object.entries(s.data ?? {})
            .filter(([k]) => !k.startsWith('_'))
            .map(([key, value]) => ({ key, label: labels[key] ?? key, value })),
          consent: s.consent,
          marketing: s.marketing,
          deleteAfter: s.retain_until,
        };
      }),
      unsubscribedFrom: suppressed.map((x) => x.type),
      requests: (
        await db.q('SELECT * FROM privacy_requests WHERE subject = $1 ORDER BY received_at DESC', [email])
      ).map(requestOut),
    };
  }

  r.get('/privacy/subject', async (req, res) => {
    const email = subjectParam(req, req.query.email);
    const file = await personFile(req, email);
    audit(req, req.admin, {
      action: 'privacy.lookup',
      section: 'privacy',
      targetLabel: maskEmail(email),
      details: { found: file.submissions.length },
    });
    res.json(file);
  });

  r.get('/privacy/subject/export', async (req, res) => {
    const email = subjectParam(req, req.query.email);
    const file = await personFile(req, email);
    audit(req, req.admin, {
      action: 'privacy.export',
      section: 'privacy',
      targetLabel: maskEmail(email),
      details: { found: file.submissions.length },
    });
    res.setHeader('Content-Disposition', 'attachment; filename="personal-data.json"');
    res.json(file);
  });

  r.post('/privacy/subject/erase', async (req, res) => {
    const email = subjectParam(req, body(req).email);
    const ids = (await answersOf(email)).filter((s) => !s.anonymised_at).map((s) => s.id as number);
    await audit.flush(); // so that the log rows about these answers exist before their labels are removed
    const result = await eraseSubmissions(db, site, ids);
    audit(req, req.admin, {
      action: 'privacy.erase',
      section: 'privacy',
      targetLabel: maskEmail(email),
      details: result,
    });
    res.json(result);
  });

  // ---- the register of requests (who asked what, when, by when it is due, how it was answered).
  // Identity is checked by looking at a document, never by keeping a copy of it: there is no upload here.
  // TODO(craeftware): retention of closed requests, once a client's CNDP declaration says how long.
  const KINDS = ['access', 'rectification', 'opposition', 'erasure'] as const;
  const STATUSES = ['open', 'done', 'refused'];
  function requestOut(x: any) {
    return {
      id: x.id,
      kind: x.kind,
      email: x.subject,
      receivedAt: x.received_at,
      dueAt: x.due_at,
      status: x.status,
      overdue: x.status === 'open' && new Date(x.due_at) < new Date(),
      identityChecked: x.identity_checked,
      outcome: x.outcome,
      notes: x.notes,
      closedAt: x.closed_at,
      createdBy: x.created_by,
      updatedAt: x.updated_at,
      updatedBy: x.updated_by,
    };
  }
  const text = (v: unknown, max: number) => String(v ?? '').slice(0, max);

  r.get('/privacy/requests', async (req, res) => {
    const status = String(req.query.status ?? '');
    const rows = STATUSES.includes(status)
      ? await db.q('SELECT * FROM privacy_requests WHERE status = $1 ORDER BY due_at, id', [status])
      : await db.q("SELECT * FROM privacy_requests ORDER BY (status = 'open') DESC, due_at, id");
    res.json(rows.map(requestOut));
  });

  r.post('/privacy/requests', async (req, res) => {
    const b = body(req);
    const kind = KINDS.find((k) => k === b.kind) ?? fail(400, 'form_invalid', {}, { field: 'kind' });
    const email = subjectParam(req, b.email);
    const received = b.receivedAt ? new Date(String(b.receivedAt)) : new Date();
    if (Number.isNaN(received.getTime()) || received > new Date())
      fail(400, 'form_invalid', {}, { field: 'receivedAt' });
    const days = site.privacy?.requestDays?.[kind] ?? 10;
    const row = await db.one<any>(
      `INSERT INTO privacy_requests (kind, subject, received_at, due_at, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $3::timestamptz + make_interval(days => $4::int), $5, $6, $6) RETURNING *`,
      [kind, email, received, days, text(b.notes, 2000), req.admin?.email ?? null],
    );
    audit(req, req.admin, {
      action: 'privacy.request',
      section: 'privacy',
      targetId: row.id,
      targetLabel: maskEmail(email),
      details: { kind },
    });
    res.json(requestOut(row));
  });

  r.patch('/privacy/requests/:id', async (req, res) => {
    const prev =
      (await db.one<any>('SELECT * FROM privacy_requests WHERE id = $1', [Number(req.params.id) || 0])) ??
      fail(404, 'not_found');
    const b = body(req);
    const status = b.status === undefined ? prev.status : String(b.status);
    if (!STATUSES.includes(status)) fail(400, 'form_invalid', {}, { field: 'status' });
    const row = await db.one<any>(
      `UPDATE privacy_requests
          SET status = $2, identity_checked = $3, outcome = $4, notes = $5,
              closed_at = CASE WHEN $2 = 'open' THEN NULL ELSE coalesce(closed_at, now()) END,
              updated_at = now(), updated_by = $6
        WHERE id = $1 RETURNING *`,
      [
        prev.id,
        status,
        b.identityChecked === undefined ? prev.identity_checked : b.identityChecked === true,
        b.outcome === undefined ? prev.outcome : text(b.outcome, 2000),
        b.notes === undefined ? prev.notes : text(b.notes, 2000),
        req.admin?.email ?? null,
      ],
    );
    if (prev.status !== row.status)
      audit(req, req.admin, {
        action: 'privacy.request.status',
        section: 'privacy',
        targetId: row.id,
        targetLabel: maskEmail(row.subject),
        details: { kind: row.kind, from: prev.status, to: row.status },
      });
    res.json(requestOut(row));
  });

  /**
   * The processing register: every form, why and how its data is processed and kept, and how many
   * answers are held now. What the client declares to the CNDP and shows an inspector.
   */
  r.get('/privacy/register', async (req, res) => {
    const locale = messageLocale(site, req);
    const counts = new Map(
      (
        await db.q<any>(
          `SELECT type, count(*)::int AS held, count(*) FILTER (WHERE anonymised_at IS NOT NULL)::int AS "legalHold",
                  min(created_at) AS oldest
             FROM submissions GROUP BY type`,
        )
      ).map((c) => [c.type, c]),
    );
    const entry = (
      type: string,
      name: string,
      p: FormPrivacy,
      fields: { name: string; label: string; required: boolean }[],
    ) => {
      const n = formNotice(site, p, locale);
      return {
        type,
        name,
        purpose: n.purpose,
        legalBasis: n.legalBasis,
        legalBasisText: n.legalBasisText,
        recipients: n.recipients ?? null,
        retention: n.retention,
        retentionRule: p.retention,
        cndpReceipt: p.cndpReceipt ?? null,
        sensitive: p.sensitive ?? null,
        marketing: !!p.marketingText,
        unsubscribe: !!(p as { unsubscribe?: boolean }).unsubscribe,
        fields,
        held: counts.get(type)?.held ?? 0,
        legalHold: counts.get(type)?.legalHold ?? 0,
        oldest: counts.get(type)?.oldest ?? null,
      };
    };
    const text = (l: Label) => labelText(l, locale, site.defaultLocale);
    const builder = site.privacy?.builderForms;
    res.json({
      controller: site.privacy?.controller ?? null,
      rightsContact: site.privacy?.rightsContact ?? null,
      hosting: site.privacy?.hosting
        ? {
            country: site.privacy.hosting.country,
            processors: (site.privacy.hosting.processors ?? []).map((x) => ({ ...x, role: text(x.role) })),
          }
        : null,
      processings: [
        ...site.forms.map((f) =>
          entry(
            f.type,
            text(f.label),
            f,
            f.fields.map((x) => ({ name: x.name, label: text(x.label), required: !!x.required })),
          ),
        ),
        ...(builder ? [entry(BUILDER_FORM, t('register_builder_forms', locale), builder, [])] : []),
      ],
      activityLog: {
        anonymiseAfterDays: site.privacy?.activityLog?.anonymiseAfterDays ?? 365,
        deleteAfterDays: site.privacy?.activityLog?.deleteAfterDays ?? 730,
      },
    });
  });

  return r;
}
