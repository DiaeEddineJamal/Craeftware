/*
 * The two links that let someone choose a password: a forgotten one, and an invitation to the team.
 *
 * - The link holds 32 random bytes; the database keeps their hash only. It carries them after `#`, which
 *   browsers send to no server: not in a proxy's log, not in a Referer.
 * - The address is the configured one (`adminUrl`), never the request's Host header, which anyone can set.
 * - A link works once and not for long. It is claimed under a lock, so of two requests together one wins.
 * - Neither gives a session: the person signs in after, with their code when codes are on.
 */
import crypto from 'node:crypto';
import type { Site } from '@craeftware/schema';
import type { Db } from '../db.js';
import type { Mailer } from '../mail.js';
import type { MailLayout } from '../mail-layout.js';
import { t } from '../messages.js';
import { permissionsOf, sessionUser, SUPERADMIN, type SessionUser } from './rbac.js';

export const RESET_MINUTES = 30;
/** Messages one account gets per hour, whoever asks. */
export const RESETS_PER_HOUR = 3;
export const INVITATION_DAYS = 3;
export const INVITATION_COOLDOWN_S = 60;

const sha = (s: unknown) =>
  crypto
    .createHash('sha256')
    .update(String(s ?? ''))
    .digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');

/**
 * The back office's address from the configuration, without a trailing slash; undefined when it is missing
 * or not a plain web address. `https://api.client.com` means its /admin.
 */
export function adminAddress(v: string | undefined): string | undefined {
  if (!v?.trim() || !URL.canParse(v.trim())) return undefined;
  const u = new URL(v.trim());
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return undefined;
  const path = u.pathname.replace(/\/+$/, '');
  return u.origin + (path || '/admin');
}

/** Whether someone may give a role: a superadmin any, anyone else only one with no more than their own rights. */
export const mayGive = (
  who: Pick<SessionUser, 'role' | 'permissions'>,
  role: { key: string; permissions: unknown },
  keys: string[],
) =>
  who.role === SUPERADMIN ||
  (role.key !== SUPERADMIN &&
    permissionsOf(role.key, role.permissions, keys).every((k) => who.permissions.includes(k)));

export type Invitation = {
  id: number;
  email: string;
  name: string;
  role: string;
  invited_by: string | null;
  sent_at: string;
  expires_at: string;
  expired: boolean;
};
const INVITATION_COLS =
  'id, email, name, role, invited_by_email AS invited_by, sent_at, expires_at, expires_at <= now() AS expired';

export type AccountLinks = ReturnType<typeof createAccountLinks>;

export function createAccountLinks(deps: {
  db: Db;
  site: Site;
  layout: MailLayout;
  mailer?: Mailer;
  adminUrl?: string;
  permissionKeys: string[];
}) {
  const { db, site, layout, mailer, adminUrl, permissionKeys } = deps;

  const send = async (
    to: { email: string; name?: string | null },
    locale: string,
    kind: 'reset' | 'invite',
    token: string,
    params: Record<string, string | number>,
  ) => {
    const p = { site: site.brand.name, ...params };
    await mailer!.send({
      to: to.email,
      subject: t(`${kind}_email_subject`, locale, p),
      ...layout({
        locale,
        name: to.name,
        body: t(`${kind}_email_body`, locale, p),
        button: {
          label: t(`${kind}_email_button`, locale),
          href: `${adminUrl}/${kind === 'reset' ? 'reset' : 'invitation'}#token=${token}`,
        },
        note: t(`${kind}_email_note`, locale),
      }),
    });
  };

  const inviteMail = (i: { email: string; name: string }, by: SessionUser, token: string, locale: string) =>
    send(i, locale, 'invite', token, { by: by.name || by.email, days: INVITATION_DAYS });

  /** An invitation that still holds: not expired, and whoever sent it may still give that role. */
  const holds = async (i: { role: string; invited_by_id: number | null }) => {
    const by = i.invited_by_id === null ? null : await sessionUser(db, i.invited_by_id, permissionKeys);
    const role = await db.one<{ key: string; permissions: unknown }>(
      'SELECT key, permissions FROM roles WHERE key = $1',
      [i.role],
    );
    return !!by && !!role && by.role === SUPERADMIN && mayGive(by, role, permissionKeys);
  };

  return {
    /** Whether links can be sent: a mailer, and an address to build them from. */
    available: !!mailer && !!adminUrl,

    reset: {
      /** Sends a link to an account, null when it does not exist or had enough of them. */
      async start(email: string, locale: string) {
        const token = newToken();
        const user = await db.tx(async (c) => {
          // requests for one account wait here for each other: the count below includes them
          const u = (
            await c.query<{ id: number; email: string; name: string }>(
              'SELECT id, email, name FROM admins WHERE lower(email) = lower($1) FOR NO KEY UPDATE',
              [email],
            )
          ).rows[0];
          if (!u) return null;
          const n = await c.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM password_resets WHERE admin_id = $1 AND created_at > now() - interval '1 hour'",
            [u.id],
          );
          if (n.rows[0]!.n >= RESETS_PER_HOUR) return null;
          await c.query("DELETE FROM password_resets WHERE expires_at < now() - interval '1 day'");
          await c.query(
            "INSERT INTO password_resets (id, admin_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 minute')",
            [sha(token), u.id, RESET_MINUTES],
          );
          return u;
        });
        if (user) await send(user, locale, 'reset', token, { minutes: RESET_MINUTES });
        return user;
      },

      /** Whose link it is, null when it was used, expired, or never existed. */
      owner: (token: unknown) =>
        db.one<{ id: number; email: string; name: string }>(
          `SELECT a.id, a.email, a.name FROM password_resets r JOIN admins a ON a.id = r.admin_id
            WHERE r.id = $1 AND r.used_at IS NULL AND r.expires_at > now()`,
          [sha(token)],
        ),

      /**
       * Uses the link: stores the password's hash, and ends the person's sessions, sign-ins under way and
       * other links. False when it no longer holds.
       */
      use: (token: unknown, adminId: number, hash: string) =>
        db.tx(async (c) => {
          await c.query('SELECT 1 FROM admins WHERE id = $1 FOR NO KEY UPDATE', [adminId]);
          const claimed = await c.query(
            `UPDATE password_resets SET used_at = now()
              WHERE id = $1 AND admin_id = $2 AND used_at IS NULL AND expires_at > now() RETURNING id`,
            [sha(token), adminId],
          );
          if (!claimed.rowCount) return false;
          await c.query('UPDATE admins SET password_hash = $2 WHERE id = $1', [adminId, hash]);
          // the others stop working but still count in the hour's limit
          await c.query('UPDATE password_resets SET used_at = now() WHERE admin_id = $1 AND used_at IS NULL', [
            adminId,
          ]);
          await c.query('DELETE FROM login_challenges WHERE admin_id = $1', [adminId]);
          await c.query('DELETE FROM sessions WHERE admin_id = $1', [adminId]);
          return true;
        }),
    },

    invitations: {
      list: () => db.q<Invitation>(`SELECT ${INVITATION_COLS} FROM invitations ORDER BY id DESC`),
      get: (id: number) => db.one<Invitation>(`SELECT ${INVITATION_COLS} FROM invitations WHERE id = $1`, [id]),

      /** Creates it and sends it; null when that address is invited already. Throws when the e-mail does not leave. */
      async create(i: { email: string; name: string; role: string }, by: SessionUser, locale: string) {
        const token = newToken();
        const row = await db.one<Invitation>(
          `INSERT INTO invitations (token_hash, email, name, role, invited_by_id, invited_by_email, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, now() + $7 * interval '1 day')
           ON CONFLICT DO NOTHING RETURNING ${INVITATION_COLS}`,
          [sha(token), i.email, i.name, i.role, by.id, by.email, INVITATION_DAYS],
        );
        if (!row) return null;
        try {
          await inviteMail(i, by, token, locale);
        } catch (e) {
          await db.q('DELETE FROM invitations WHERE id = $1', [row.id]);
          throw e;
        }
        return row;
      },

      /** A new link, the old one stops working; null when one left less than a minute ago. */
      async resend(id: number, by: SessionUser, locale: string) {
        const token = newToken();
        // claimed before the e-mail leaves: of several requests together, one sends
        const row = await db.one<Invitation & { was: string; was_until: string }>(
          `UPDATE invitations i SET token_hash = $2, invited_by_id = $3, invited_by_email = $4, sent_at = now(),
                  expires_at = now() + $5 * interval '1 day'
             FROM (SELECT id, token_hash AS was, expires_at AS was_until FROM invitations
                    WHERE id = $1 AND sent_at <= now() - $6 * interval '1 second' FOR UPDATE) old
            WHERE i.id = old.id RETURNING i.id, i.email, i.name, i.role, old.was, old.was_until`,
          [id, sha(token), by.id, by.email, INVITATION_DAYS, INVITATION_COOLDOWN_S],
        );
        if (!row) return null;
        try {
          await inviteMail(row, by, token, locale);
        } catch (e) {
          // the link they already have goes on working, and trying again needs no wait
          await db.q(
            `UPDATE invitations SET token_hash = $3, expires_at = $4, sent_at = now() - interval '1 day'
              WHERE id = $1 AND token_hash = $2`,
            [id, sha(token), row.was, row.was_until],
          );
          throw e;
        }
        return row;
      },

      cancel: (id: number) =>
        db.one<{ email: string; role: string }>('DELETE FROM invitations WHERE id = $1 RETURNING email, role', [id]),

      /** The invitation behind a link, null when it was used, cancelled, expired, or its sender lost the right. */
      async open(token: unknown) {
        const i = await db.one<{ id: number; email: string; name: string; role: string; invited_by_id: number | null }>(
          'SELECT id, email, name, role, invited_by_id FROM invitations WHERE token_hash = $1 AND expires_at > now()',
          [sha(token)],
        );
        return i && (await holds(i)) ? i : null;
      },

      /** Uses it: the account, with the invitation's address and role whatever was sent with the request. */
      accept: (token: unknown, name: string, hash: string) =>
        db.tx(async (c) => {
          const i = (
            await c.query<{ email: string; role: string }>(
              'DELETE FROM invitations WHERE token_hash = $1 AND expires_at > now() RETURNING email, role',
              [sha(token)],
            )
          ).rows[0];
          if (!i) return null;
          const u = await c.query<{ id: number; email: string; name: string; role: string }>(
            `INSERT INTO admins (email, name, password_hash, role) VALUES ($1, $2, $3, $4)
             ON CONFLICT DO NOTHING RETURNING id, email, name, role`,
            [i.email, name, hash, i.role],
          );
          return u.rows[0] ?? null;
        }),
    },
  };
}
