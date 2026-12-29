/*
 * Submissions received from the public site (lifted from Legacy's server.ts, submissions.ts, forms.ts).
 *
 * Two ways in:
 * - `POST /api/public/submissions/:type`: a form the site codes itself, of a type declared in the
 *   site definition (`forms`: contact, newsletter…). Shape and size limits apply; `uniqueBy`
 *   records an answer once (a newsletter e-mail), `emailFields` must be valid e-mails.
 * - `POST /api/public/forms/:block`: a form block placed in the page builder. The form is looked
 *   up on the page it is on: only a form that is on the site can receive answers, and only with
 *   the fields it has now. Stored as type `form`, with the field labels in `_fields`.
 *
 * Both: per-IP and global flood limits, and a honeypot field (`website`): a bot that fills it gets
 * a success answer and nothing is stored.
 */
import crypto from 'node:crypto';
import { Router, type Request } from 'express';
import { checkForm, findVisibleBlock, formFields, type CPSection } from '@craeftware/schema';
import type { BlockStore } from './custom-pages.js';
import { body, contentLocale, csv, fail, messageLocale, need, param, sendError, type Ctx } from '../http.js';
import {
  BUILDER_FORM,
  consentProof,
  formNotice,
  formPrivacy,
  newUnsubscribeToken,
  retainUntilAtCreation,
  subjectOf,
} from '../privacy.js';
import { settleRetention } from '../purge.js';
import { subjectHash } from './privacy.js';
import { t } from '../messages.js';
import { clientIp, plain } from '../security/audit.js';
import { submissionProblem } from '../security/rate-limit.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const newRef = (prefix: string) =>
  prefix.slice(0, 3).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();

export function publicSubmissionRoutes(ctx: Ctx, blocks: BlockStore): Router {
  const r = Router();
  const { db, site } = ctx;
  const allowed = (req: Request) => ctx.submissionLimiter.allow(clientIp(req));

  /** What a form must show before it is sent (law 09-08 art. 5). `form`: the page builder's forms. */
  r.get('/forms/:type/notice', (req, res) => {
    const p = formPrivacy(site, param(req, 'type')) ?? fail(404, 'type_unknown');
    res.json(formNotice(site, p, contentLocale(site, req)));
  });

  r.post('/submissions/:type', async (req, res) => {
    const def = site.form(param(req, 'type')) ?? fail(400, 'type_unknown');
    if (!allowed(req)) fail(429, 'too_many_submissions');
    const raw = req.body;
    if (raw && typeof raw === 'object' && raw.website) return res.json({ ok: true }); // honeypot
    const problem = submissionProblem(raw);
    if (problem) fail(400, problem);

    // keep only the declared fields: nothing else is collected (art. 3)
    const msg = messageLocale(site, req);
    const data: Record<string, unknown> = {};
    const errors: Record<string, string> = {};
    for (const fd of def.fields) {
      const v = raw[fd.name];
      const value = typeof v === 'string' ? v.trim() : v;
      if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) {
        if (fd.required) errors[fd.name] = t('field_required', msg);
        continue;
      }
      data[fd.name] = value;
    }
    for (const k of def.emailFields ?? []) {
      if (data[k] === undefined) continue;
      const v = String(data[k]);
      if (!EMAIL.test(v)) fail(400, 'email_invalid', {}, { field: k });
      data[k] = v.toLowerCase();
    }
    const notice = formNotice(site, def, contentLocale(site, req));
    if (notice.consentRequired && raw.consent !== true) errors.consent = t('consent_required', msg);
    if (Object.keys(errors).length) return sendError(ctx, req, res, 400, 'form_check_fields', {}, { fields: errors });
    if (typeof raw.consentVersion === 'string' && raw.consentVersion !== notice.version)
      fail(409, 'consent_changed', {}, { code: 'consent_changed', version: notice.version });

    if (def.uniqueBy) {
      const v = String(data[def.uniqueBy] ?? '').toLowerCase();
      const dup =
        v &&
        (await db.one('SELECT id FROM submissions WHERE type = $1 AND lower(data->>$2) = $3', [
          def.type,
          def.uniqueBy,
          v,
        ]));
      if (dup) return res.json({ ok: true });
    }
    // the client's hook may adjust the answer or refuse it (custom/hooks.ts)
    const hooked =
      (await ctx.hooks.before('submission.beforeSave', { type: def.type, data, locale: notice.locale, user: null })) ??
      data;
    const ref = newRef(def.type);
    const subject = subjectOf(hooked, def.emailFields ?? []);
    const marketing = def.marketingText && raw.marketing === true ? consentProof(notice, notice.marketingText) : null;
    // subscribing again with consent lifts an earlier unsubscribe
    if (def.unsubscribe && subject)
      await db.q('DELETE FROM suppressions WHERE type = $1 AND subject_hash = $2', [def.type, subjectHash(subject)]);
    const row = await db.one<{ id: number }>(
      `INSERT INTO submissions (type, data, locale, subject, consent, marketing, retain_until, unsubscribe_token)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [
        def.type,
        JSON.stringify({ ...hooked, _ref: ref }),
        notice.locale,
        subject,
        notice.consentRequired ? JSON.stringify(consentProof(notice, notice.consentText)) : null,
        marketing && JSON.stringify(marketing),
        retainUntilAtCreation(def),
        def.unsubscribe || marketing ? newUnsubscribeToken() : null,
      ],
    );
    res.json({ ok: true, id: row?.id, ref });
    ctx.hooks.after('submission.afterSave', {
      type: def.type,
      id: row!.id,
      ref,
      data: { ...hooked, _ref: ref },
      locale: notice.locale,
      user: null,
    });
  });

  /** Sections of the page a builder form lives on, and its public address. */
  async function formPage(where: string): Promise<{ sections: CPSection[]; route: string; locale: string } | null> {
    // blocks added to a site page: `page:<slug>:<locale>`
    const m = /^page:([^:]+):([^:]+)$/.exec(where);
    if (m) {
      const def = site.page(m[1]!);
      const sections = def && site.locale(m[2]!) ? await blocks.pageBlocks(def.slug, m[2]!) : [];
      return def && sections.length ? { sections, route: def.route.split('?')[0]!, locale: m[2]! } : null;
    }
    const route = site.builder.normalizeRoute(where);
    const p = route ? await blocks.publishedPage(route) : null;
    return p ? { sections: p.doc.sections, route: p.route, locale: p.locale } : null;
  }

  r.post('/forms/:block', async (req, res) => {
    if (!allowed(req)) fail(429, 'too_many_submissions');
    const b = body(req);
    if (b.website) return res.json({ ok: true }); // honeypot

    const page = await formPage(String(b.page ?? '').slice(0, 300));
    const block = page ? findVisibleBlock(page.sections, param(req, 'block').slice(0, 40)) : null;
    if (!page || block?.type !== 'form') fail(404, 'form_gone');

    const privacy = formPrivacy(site, BUILDER_FORM) ?? fail(404, 'form_gone');
    const locale = messageLocale(site, req);
    const fields = formFields(block!.data);
    const { values, errors } = checkForm(fields, b.values, locale);
    const notice = formNotice(site, privacy, page!.locale);
    const needConsent = notice.consentRequired || !!block!.data?.consent;
    if (needConsent && b.consent !== true) errors._consent = t('consent_required', locale);
    if (Object.keys(errors).length) return sendError(ctx, req, res, 400, 'form_check_fields', {}, { fields: errors });

    const ref = newRef('FRM');
    const answer = {
      form: plain(block!.data?.name || block!.data?.title || t('form_default_name', page!.locale), 120),
      page: page!.route,
      locale: page!.locale,
      ...values,
      _fields: Object.fromEntries(fields.map((f) => [f.key, f.label])),
    };
    const hooked =
      (await ctx.hooks.before('submission.beforeSave', {
        type: BUILDER_FORM,
        data: answer,
        locale: page!.locale,
        user: null,
      })) ?? answer;
    const data = { ...hooked, _ref: ref };
    const consentText = String(block!.data?.consentText ?? '').trim() || notice.consentText;
    const emailKeys = fields.filter((f) => f.type === 'email').map((f) => f.key);
    const row = await db.one<{ id: number }>(
      `INSERT INTO submissions (type, data, locale, subject, consent, retain_until)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [
        BUILDER_FORM,
        JSON.stringify(data),
        page!.locale,
        subjectOf(hooked, emailKeys),
        needConsent ? JSON.stringify(consentProof(notice, consentText)) : null,
        retainUntilAtCreation(privacy),
      ],
    );
    res.json({ ok: true, id: row?.id, ref });
    ctx.hooks.after('submission.afterSave', {
      type: BUILDER_FORM,
      id: row!.id,
      ref,
      data,
      locale: page!.locale,
      user: null,
    });
  });

  return r;
}

/** Who sent a form, for log labels: the form's `senderFields`, else the usual name fields. */
const senderOf = (site: Ctx['site'], s: any) => {
  const d = s?.data ?? {};
  const own = (site.form(s?.type)?.senderFields ?? [])
    .map((k) => (typeof d[k] === 'string' ? d[k].trim() : ''))
    .filter(Boolean)
    .join(' ');
  return plain(
    own || d.name || [d.firstName, d.lastName].filter(Boolean).join(' ') || d.company || d.email || `#${s?.id}`,
  );
};

export function adminSubmissionRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, audit } = ctx;
  r.use(['/submissions', '/submissions.csv'], need(ctx, 'submissions'));
  const subId = (req: Request) => Number(param(req, 'id')) || 0;

  r.get('/submissions', async (req, res) => {
    const type = String(req.query.type ?? '');
    res.json(
      type
        ? await db.q('SELECT * FROM submissions WHERE type = $1 ORDER BY created_at DESC', [type])
        : await db.q('SELECT * FROM submissions ORDER BY created_at DESC'),
    );
  });
  /**
   * Correct a person's answers (law 09-08 art. 8): only the form's own fields, e-mails checked.
   * Values are not logged, only which fields changed.
   */
  async function rectify(req: Request, prev: any, incoming: unknown) {
    if (prev.anonymised_at) fail(409, 'submission_held');
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) fail(400, 'form_invalid');
    const def = ctx.site.form(prev.type);
    const keys = def ? def.fields.map((f) => f.name) : Object.keys(prev.data?._fields ?? {});
    const emails = new Set(def?.emailFields ?? []);
    const next = { ...prev.data };
    const changed: string[] = [];
    let subject: string | null = prev.subject;
    for (const k of keys) {
      if (!(k in (incoming as object))) continue;
      let v = (incoming as Record<string, unknown>)[k];
      if (typeof v === 'string') v = v.trim();
      if (v !== null && !['string', 'number', 'boolean'].includes(typeof v))
        fail(400, 'form_invalid', {}, { field: k });
      if (typeof v === 'string' && v.length > 5000) fail(400, 'form_field_too_long', {}, { field: k });
      const wasSubject = typeof next[k] === 'string' && next[k].toLowerCase() === prev.subject;
      if (emails.has(k) || wasSubject) {
        if (v && !EMAIL.test(String(v))) fail(400, 'email_invalid', {}, { field: k });
        if (v) v = String(v).toLowerCase();
      }
      if (JSON.stringify(next[k] ?? null) === JSON.stringify(v ?? null)) continue;
      if (v === '' || v === null) delete next[k];
      else next[k] = v;
      changed.push(k);
      if (wasSubject) subject = (v as string) || null;
    }
    if (def) subject = subjectOf(next, def.emailFields ?? []);
    if (!changed.length) return;
    await db.q('UPDATE submissions SET data = $1, subject = $2, updated_at = now() WHERE id = $3', [
      JSON.stringify(next),
      subject,
      prev.id,
    ]);
    await settleRetention(db, ctx.site, prev.id, prev.type);
    audit(req, req.admin, {
      action: 'submission.edit',
      section: 'submissions',
      targetId: prev.id,
      targetLabel: senderOf(ctx.site, { ...prev, data: next }),
      details: { type: prev.type, fields: changed },
    });
  }

  r.patch('/submissions/:id', async (req, res) => {
    const prev = (await db.one<any>('SELECT * FROM submissions WHERE id = $1', [subId(req)])) ?? fail(404, 'not_found');
    const b = body(req);
    if (b.data !== undefined) await rectify(req, prev, b.data);
    const status = String(b.status ?? prev.status).slice(0, 40);
    if (status !== prev.status) {
      // a new status is a new exchange: it may start or move the retention clock
      await db.q('UPDATE submissions SET status = $1, status_at = now(), updated_at = now() WHERE id = $2', [
        status,
        prev.id,
      ]);
      await settleRetention(db, ctx.site, prev.id, prev.type);
    }
    const row = await db.one<any>('SELECT * FROM submissions WHERE id = $1', [prev.id]);
    if (prev.status !== row.status)
      audit(req, req.admin, {
        action: 'submission.status',
        section: 'submissions',
        targetId: row.id,
        targetLabel: senderOf(ctx.site, row),
        details: { type: row.type, from: prev.status, to: row.status },
      });
    res.json(row);
  });
  r.delete('/submissions/:id', async (req, res) => {
    const prev = await db.one<any>('SELECT * FROM submissions WHERE id = $1', [subId(req)]);
    if (prev) {
      await db.q('DELETE FROM submissions WHERE id = $1', [prev.id]);
      audit(req, req.admin, {
        action: 'submission.delete',
        section: 'submissions',
        targetId: prev.id,
        targetLabel: senderOf(ctx.site, prev),
        details: { type: prev.type, ref: prev.data?._ref },
      });
    }
    res.json({ ok: true });
  });
  r.get('/submissions.csv', async (req, res) => {
    const type = String(req.query.type ?? '');
    if (!type) fail(400, 'type_unknown');
    const rows = await db.q<any>('SELECT * FROM submissions WHERE type = $1 ORDER BY created_at DESC', [type]);
    // `_fields` (builder forms) gives the label of each answer: used as column title
    const keys = Array.from(new Set(rows.flatMap((x) => Object.keys(x.data ?? {})))).filter((k) => k !== '_fields');
    const labels: Record<string, string> = Object.assign({}, ...rows.map((x) => x.data?._fields ?? {}));
    const flat = (v: any) =>
      Array.isArray(v) && v.every((x) => x === null || typeof x !== 'object') ? v.join(', ') : v;
    const l = messageLocale(ctx.site, req);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${type.replace(/[^\w-]/g, '')}.csv"`);
    audit(req, req.admin, {
      action: 'submission.export',
      section: 'submissions',
      targetLabel: type,
      details: { type, count: rows.length },
    });
    res.send(
      csv([
        [t('csv_date', l), t('csv_status', l), ...keys.map((k) => labels[k] || k)],
        ...rows.map((x) => [x.created_at, x.status, ...keys.map((k) => flat(x.data?.[k]))]),
      ]),
    );
  });

  return r;
}
