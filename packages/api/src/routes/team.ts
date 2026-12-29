/*
 * The back-office team (users), roles and permissions, and the activity log: superadmin only.
 * Lifted from Legacy's server.ts.
 */
import bcrypt from 'bcryptjs';
import { Router, type Request } from 'express';
import { labelText } from '@craeftware/schema';
import { body, csv, fail, label, messageLocale, param, superOnly, type Ctx } from '../http.js';
import { t } from '../messages.js';
import { INVITATION_COOLDOWN_S, mayGive } from '../security/account-links.js';
import { passwordProblem } from '../security/passwords.js';
import { permissionsOf, SUPERADMIN } from '../security/rbac.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USER_COLS =
  'id, email, name, role, created_at, CASE WHEN locked_until > now() THEN locked_until END AS locked_until';
const LOG_COLS =
  'id, created_at, user_id, user_email, user_name, action, section, target_id, target_label, details, ip, user_agent';

/** WHERE clause for the log filters: user, section, action (exact or `prefix.`, several with commas), free text, dates. */
function logFilters(query: Request['query']) {
  const where: string[] = [];
  const params: unknown[] = [];
  const s = (k: string) => (typeof query[k] === 'string' ? (query[k] as string) : '');
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace('?', `$${params.length}`));
  };
  if (s('user')) add('lower(user_email) = lower(?)', s('user'));
  // `collection:` matches every collection, `auth.` every sign-in event
  const prefix = (col: string, v: string, end: string) =>
    v.endsWith(end) ? add(`${col} LIKE ?`, `${v.replace(/[%_\\]/g, (c) => '\\' + c)}%`) : add(`${col} = ?`, v);
  if (s('section')) prefix('section', s('section'), ':');
  if (s('action')) {
    // `page.,cpage.` is the actions on pages, whichever they are
    const some = s('action').split(',').filter(Boolean).slice(0, 10);
    params.push(
      some.filter((a) => !a.endsWith('.')),
      some.filter((a) => a.endsWith('.')).map((a) => `${a.replace(/[%_\\]/g, (c) => '\\' + c)}%`),
    );
    where.push(`(action = ANY($${params.length - 1}) OR action LIKE ANY($${params.length}))`);
  }
  if (s('q'))
    add(
      `(coalesce(target_label,'') || ' ' || coalesce(user_email,'') || ' ' || coalesce(user_name,'') || ' ' || details::text) ILIKE ?`,
      `%${s('q').replace(/[%_\\]/g, (c) => '\\' + c)}%`,
    );
  if (/^\d{4}-\d{2}-\d{2}$/.test(s('from'))) add('created_at >= (?::date)::timestamptz', s('from'));
  if (/^\d{4}-\d{2}-\d{2}$/.test(s('to'))) add('created_at < (?::date + 1)::timestamptz', s('to'));
  return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
}

export function teamRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, audit, lockout, sessions } = ctx;
  const checkPassword = (password: unknown, who: { email: string; name: string }) => {
    const problem = passwordProblem(String(password ?? ''), who);
    if (problem) fail(400, problem, {}, { field: 'password' });
  };
  r.use(['/users', '/invitations', '/roles', '/logs', '/logs.csv', '/logs-facets'], superOnly(ctx));
  // the log shows what was just done: lines still being written are waited for first
  r.use(['/logs', '/logs.csv', '/logs-facets'], async (_req, _res, next) => {
    await audit.flush();
    next();
  });

  const roleExists = async (key: unknown) =>
    !!(await db.one('SELECT key FROM roles WHERE key = $1', [String(key ?? '')]));
  const roleName = async (key: string) =>
    (await db.one<{ label: string }>('SELECT label FROM roles WHERE key = $1', [key]))?.label || key;
  const userId = (req: Request) => Number(param(req, 'id')) || 0;

  /* ---------- users */
  r.get('/users', async (_req, res) => {
    res.json(await db.q(`SELECT ${USER_COLS} FROM admins ORDER BY id`));
  });
  r.post('/users', async (req, res) => {
    const { email, name, password, role } = body(req);
    const mail = String(email ?? '')
      .trim()
      .toLowerCase();
    if (!EMAIL.test(mail)) fail(400, 'email_invalid');
    checkPassword(password, { email: mail, name: String(name ?? '') });
    if (!(await roleExists(role))) fail(400, 'role_unknown');
    if (await db.one('SELECT id FROM admins WHERE lower(email) = $1', [mail])) fail(400, 'email_exists');
    const u = await db.one<any>(
      `INSERT INTO admins (email, name, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING ${USER_COLS}`,
      [
        mail,
        String(name ?? '')
          .trim()
          .slice(0, 120),
        await bcrypt.hash(String(password), 10),
        role,
      ],
    );
    audit(req, req.admin, {
      action: 'user.create',
      section: 'team',
      targetId: u.id,
      targetLabel: u.email,
      details: { role: await roleName(u.role) },
    });
    res.json(u);
  });
  r.patch('/users/:id', async (req, res) => {
    const id = userId(req);
    const target =
      (await db.one<any>('SELECT id, email, name, role FROM admins WHERE id = $1', [id])) ?? fail(404, 'not_found');
    const { role, name, password, unlock } = body(req);
    const who = { section: 'team', targetId: id, targetLabel: target.email };
    // check everything before changing anything
    if (role !== undefined && role !== target.role) {
      // a superadmin cannot demote themself, so at least one superadmin always remains
      if (id === req.admin!.id) fail(400, 'own_role');
      if (!(await roleExists(role))) fail(400, 'role_unknown');
    }
    if (password !== undefined) checkPassword(password, { email: target.email, name: String(name ?? target.name) });

    if (unlock === true) {
      await lockout.reset(id);
      audit(req, req.admin, { action: 'user.unlock', ...who });
    }
    if (role !== undefined && role !== target.role) {
      await db.q('UPDATE admins SET role = $1 WHERE id = $2', [role, id]);
      audit(req, req.admin, {
        action: 'user.role',
        ...who,
        details: { from: await roleName(target.role), to: await roleName(role) },
      });
    }
    const newName = name === undefined ? undefined : String(name).trim().slice(0, 120);
    if (newName !== undefined && newName !== target.name) {
      await db.q('UPDATE admins SET name = $1 WHERE id = $2', [newName, id]);
      audit(req, req.admin, { action: 'user.rename', ...who, details: { from: target.name, to: newName } });
    }
    if (password !== undefined) {
      // every session of the person ends with the old password
      await sessions.changePassword(id, await bcrypt.hash(String(password), 10));
      await lockout.reset(id); // a fresh password also lifts a lock
      audit(req, req.admin, { action: 'user.password', ...who });
    }
    res.json(await db.one(`SELECT ${USER_COLS} FROM admins WHERE id = $1`, [id]));
  });
  r.delete('/users/:id', async (req, res) => {
    const id = userId(req);
    if (id === req.admin!.id) fail(400, 'own_account_delete');
    const prev = await db.one<any>('SELECT id, email, role FROM admins WHERE id = $1', [id]);
    if (prev) {
      await db.q('DELETE FROM admins WHERE id = $1', [id]);
      audit(req, req.admin, {
        action: 'user.delete',
        section: 'team',
        targetId: prev.id,
        targetLabel: prev.email,
        details: { role: await roleName(prev.role) },
      });
    }
    res.json({ ok: true });
  });

  /* ---------- invitations: the person chooses their own password */
  const invitationsOn = () => ctx.links.available || fail(503, 'invite_unavailable');
  /** The role, refused when it gives more than the person inviting has. */
  const roleToGive = async (req: Request, key: unknown) => {
    const role =
      (await db.one<{ key: string; permissions: unknown }>('SELECT key, permissions FROM roles WHERE key = $1', [
        String(key ?? ''),
      ])) ?? fail(400, 'role_unknown');
    if (!mayGive(req.admin!, role, ctx.permissionKeys)) fail(403, 'role_above');
    return role.key;
  };
  const mailed = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (e) {
      ctx.log.error('invitation mail failed:', (e as Error)?.message ?? e);
      return fail(502, 'invite_mail_failed');
    }
  };
  r.get('/invitations', async (_req, res) => {
    res.json({ available: ctx.links.available, items: await ctx.links.invitations.list() });
  });
  r.post('/invitations', async (req, res) => {
    invitationsOn();
    const email = String(body(req).email ?? '')
      .trim()
      .toLowerCase();
    if (!EMAIL.test(email) || email.length > 200) fail(400, 'email_invalid');
    const role = await roleToGive(req, body(req).role);
    if (await db.one('SELECT id FROM admins WHERE lower(email) = $1', [email])) fail(400, 'email_exists');
    const name = String(body(req).name ?? '')
      .trim()
      .slice(0, 120);
    const i =
      (await mailed(ctx.links.invitations.create({ email, name, role }, req.admin!, messageLocale(ctx.site, req)))) ??
      fail(400, 'invite_exists');
    audit(req, req.admin, {
      action: 'user.invite',
      section: 'team',
      targetId: i.id,
      targetLabel: email,
      details: { role: await roleName(role) },
    });
    res.json(i);
  });
  r.post('/invitations/:id/resend', async (req, res) => {
    invitationsOn();
    const i = (await ctx.links.invitations.get(userId(req))) ?? fail(404, 'not_found');
    await roleToGive(req, i.role);
    if (!(await mailed(ctx.links.invitations.resend(i.id, req.admin!, messageLocale(ctx.site, req)))))
      fail(429, 'invite_cooldown', { seconds: INVITATION_COOLDOWN_S });
    audit(req, req.admin, { action: 'user.invite_resent', section: 'team', targetId: i.id, targetLabel: i.email });
    res.json(await ctx.links.invitations.get(i.id));
  });
  r.delete('/invitations/:id', async (req, res) => {
    const i = await ctx.links.invitations.cancel(userId(req));
    if (i)
      audit(req, req.admin, {
        action: 'user.invite_cancelled',
        section: 'team',
        targetId: userId(req),
        targetLabel: i.email,
        details: { role: await roleName(i.role) },
      });
    res.json({ ok: true });
  });

  /* ---------- roles */
  r.get('/roles', async (req, res) => {
    const l = messageLocale(ctx.site, req);
    const rows = await db.q<any>(
      'SELECT r.*, (SELECT count(*)::int FROM admins a WHERE a.role = r.key) AS users FROM roles r ORDER BY rank, key',
    );
    res.json({
      roles: rows.map((x) => ({
        key: x.key,
        label: x.label,
        description: x.description,
        users: x.users,
        locked: x.key === SUPERADMIN,
        permissions: permissionsOf(x.key, x.permissions, ctx.permissionKeys),
        updatedAt: x.updated_at,
        updatedBy: x.updated_by,
      })),
      // labels in the request's language; `groupKey` groups them whatever the language
      permissions: ctx.permissions.map((p) => ({
        key: p.key,
        label: labelText(p.label, l),
        group: labelText(p.group, l),
        groupKey: p.groupKey,
        ...(p.description ? { description: labelText(p.description, l) } : {}),
      })),
    });
  });
  r.put('/roles/:key', async (req, res) => {
    const key = param(req, 'key');
    if (key === SUPERADMIN) fail(400, 'superadmin_all_perms');
    const prev =
      (await db.one<any>('SELECT label, permissions FROM roles WHERE key = $1', [key])) ?? fail(404, 'role_unknown');
    const wanted: unknown[] = Array.isArray(body(req).permissions) ? body(req).permissions : [];
    const permissions = ctx.permissionKeys.filter((k) => wanted.includes(k));
    const before = permissionsOf(key, prev.permissions, ctx.permissionKeys);
    await db.q('UPDATE roles SET permissions = $1, updated_at = now(), updated_by = $2 WHERE key = $3', [
      JSON.stringify(permissions),
      req.admin!.email,
      key,
    ]);
    const permLabel = (k: string) => label(ctx.site, ctx.permissions.find((p) => p.key === k)?.label) || k;
    const added = permissions.filter((k) => !before.includes(k)).map(permLabel);
    const removed = before.filter((k) => !permissions.includes(k)).map(permLabel);
    if (added.length || removed.length)
      audit(req, req.admin, {
        action: 'role.permissions',
        section: 'team',
        targetId: key,
        targetLabel: prev.label || key,
        details: { added, removed },
      });
    res.json({ ok: true, key, permissions });
  });

  /* ---------- activity log */
  r.get('/logs', async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const f = logFilters(req.query);
    const before = Number(req.query.before);
    if (before > 0) {
      f.params.push(before);
      f.where += (f.where ? ' AND ' : 'WHERE ') + `id < $${f.params.length}`;
    }
    f.params.push(limit + 1);
    const rows = await db.q(
      `SELECT ${LOG_COLS} FROM audit_logs ${f.where} ORDER BY id DESC LIMIT $${f.params.length}`,
      f.params,
    );
    res.json({ items: rows.slice(0, limit), hasMore: rows.length > limit });
  });
  r.get('/logs-facets', async (_req, res) => {
    const [users, total, today] = await Promise.all([
      db.q(`SELECT lower(l.user_email) AS email, max(l.user_name) AS name, count(*)::int AS n, (a.id IS NOT NULL) AS active
              FROM audit_logs l LEFT JOIN admins a ON lower(a.email) = lower(l.user_email)
             WHERE l.user_email IS NOT NULL AND l.user_email <> ''
             GROUP BY lower(l.user_email), a.id ORDER BY n DESC LIMIT 200`),
      db.one<{ n: number }>('SELECT count(*)::int AS n FROM audit_logs'),
      db.one<{ n: number; failed: number }>(
        `SELECT count(*)::int AS n, count(*) FILTER (WHERE action = 'auth.login_failed')::int AS failed
           FROM audit_logs WHERE created_at >= date_trunc('day', now())`,
      ),
    ]);
    res.json({ users, total: total?.n ?? 0, today: today?.n ?? 0, failedToday: today?.failed ?? 0 });
  });
  r.get('/logs.csv', async (req, res) => {
    const f = logFilters(req.query);
    const rows = await db.q<any>(
      `SELECT ${LOG_COLS} FROM audit_logs ${f.where} ORDER BY id DESC LIMIT 20000`,
      f.params,
    );
    const l = messageLocale(ctx.site, req);
    const head = (
      [
        'csv_date',
        'csv_user',
        'csv_name',
        'csv_action',
        'csv_section',
        'csv_target',
        'csv_target_id',
        'csv_details',
        'csv_ip',
      ] as const
    ).map((k) => t(k, l));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${t('csv_log_file', l)}.csv"`);
    res.send(
      csv([
        head,
        ...rows.map((x) => [
          x.created_at,
          x.user_email,
          x.user_name,
          x.action,
          x.section,
          x.target_label,
          x.target_id,
          x.details,
          x.ip,
        ]),
      ]),
    );
  });

  return r;
}
