/*
 * Two-step sign-in (lifted from Legacy's otp.ts): after a correct password, a 6-digit code is
 * e-mailed and must be entered to get a session.
 *
 * - A "challenge" ties the code to one sign-in attempt. The browser only holds an opaque token;
 *   the database stores hashes of the token and of the code.
 * - Codes expire after `ttlMinutes`, allow `maxAttempts` wrong tries, and can be re-sent after a
 *   60 s cooldown, up to 5 times per challenge. At most `maxPerWindow` codes go to one account
 *   per 15 minutes.
 * - Every limit is claimed in one statement (or under the account's row lock) before anything is
 *   compared or sent, so requests arriving together cannot get past it.
 * New: the e-mail is in the user's language and carries the client's brand, not Legacy's.
 */
import crypto from 'node:crypto';
import type { Site } from '@frescokit/schema';
import type { Db } from '../db.js';
import type { Mailer } from '../mail.js';
import { t, type MessageKey } from '../messages.js';

const RESEND_COOLDOWN_S = 60;
const MAX_SENDS = 5;

export class OtpError extends Error {
  /** true when this request typed a wrong code (also on the last try, whose code is 'locked'). */
  wrongCode = false;
  constructor(
    readonly key: MessageKey,
    readonly code: string,
    readonly status = 400,
    readonly params: Record<string, string | number> = {},
  ) {
    super(key);
  }
}

/** a•••r@example.com */
export const maskEmail = (email: string) => {
  const [user = '', domain] = email.split('@');
  if (!domain) return email;
  const shown = user.length <= 2 ? user[0] + '•' : user[0] + '•••' + user[user.length - 1];
  return `${shown}@${domain}`;
};

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const sameHash = (a: string, b: string) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type Otp = ReturnType<typeof createOtp>;

export function createOtp(deps: {
  db: Db;
  mailer?: Mailer;
  logo?: { content: Uint8Array; contentType: string };
  site: Site;
  secret: string;
  ttlMinutes: number;
  maxAttempts: number;
  maxPerWindow: number;
  log: (...a: unknown[]) => void;
}) {
  const { db, site, ttlMinutes, maxAttempts, maxPerWindow } = deps;
  const codeHash = (challengeHash: string, code: string) =>
    crypto.createHmac('sha256', deps.secret).update(`${challengeHash}:${code}`).digest('hex');

  /** The sign-in code e-mail: plain tables and inline styles, so it renders the same in every mail app. */
  function email(code: string, name: string | null | undefined, locale: string) {
    const brand = site.brand;
    const accent = brand.colors?.primary ?? '#111111';
    const dir = site.locale(locale)?.dir ?? (locale === 'ar' ? 'rtl' : 'ltr');
    const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
    const hello = first
      ? t('otp_email_hello', locale, { name: first })
      : t('otp_email_hello', locale, { name: '' }).replace(/\s+([,،])/, '$1');
    const body = t('otp_email_body', locale, { site: brand.name, minutes: ttlMinutes });
    const ignore = t('otp_email_ignore', locale);
    const html = `<!doctype html><html lang="${esc(locale)}" dir="${dir}"><head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:12px;padding:32px" dir="${dir}">
<tr><td style="font-size:14px;font-weight:600;color:${esc(accent)}">${
      deps.logo
        ? `<img src="cid:brand-logo" alt="${esc(brand.name)}" height="32" style="display:block;height:32px;border:0">`
        : esc(brand.name)
    }</td></tr>
<tr><td style="padding-top:24px;font-size:15px;line-height:1.6">${esc(hello)}<br>${esc(body)}</td></tr>
<tr><td style="padding:24px 0;font-family:'SF Mono',Consolas,'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;direction:ltr">${code}</td></tr>
<tr><td style="font-size:13px;line-height:1.6;color:#71717a">${esc(ignore)}</td></tr>
</table></td></tr></table></body></html>`;
    const text = `${hello}\n\n${body}\n\n${code}\n\n${ignore}`;
    const attachments = deps.logo
      ? [
          {
            filename: deps.logo.contentType === 'image/png' ? 'logo.png' : 'logo.jpg',
            content: deps.logo.content,
            contentType: deps.logo.contentType,
            cid: 'brand-logo',
          },
        ]
      : undefined;
    return { subject: t('otp_email_subject', locale, { code }), html, text, ...(attachments ? { attachments } : {}) };
  }

  async function mailCode(user: { email: string; name?: string | null }, code: string, locale: string) {
    if (!deps.mailer) throw new Error('no mailer configured');
    const m = email(code, user.name, locale);
    await deps.mailer.send({ to: user.email, ...m });
  }

  return {
    /**
     * Password was correct: create a challenge and e-mail a code. Returns the opaque challenge
     * token. `password_hash` is the one just checked: nothing starts when it changed since.
     */
    async start(
      user: { id: number; email: string; name?: string | null; password_hash: string },
      meta: { ip: string },
      locale: string,
    ) {
      const token = crypto.randomBytes(32).toString('base64url');
      const id = sha(token);
      const code = newCode();
      await db.tx(async (c) => {
        // sign-ins of one account wait here for each other: the count below includes them
        const a = await c.query('SELECT 1 FROM admins WHERE id = $1 AND password_hash = $2 FOR NO KEY UPDATE', [
          user.id,
          user.password_hash,
        ]);
        if (!a.rowCount) throw new OtpError('otp_invalid_challenge', 'invalid_challenge');
        const recent = await c.query<{ n: number }>(
          `SELECT coalesce(sum(sends), 0)::int AS n FROM login_challenges
            WHERE admin_id = $1 AND last_sent_at > now() - interval '15 minutes'`,
          [user.id],
        );
        if (recent.rows[0]!.n >= maxPerWindow) throw new OtpError('otp_rate_limited', 'rate_limited', 429);
        await c.query(
          `INSERT INTO login_challenges (id, admin_id, code_hash, expires_at, ip)
           VALUES ($1, $2, $3, now() + ($4 || ' minutes')::interval, $5)`,
          [id, user.id, codeHash(id, code), String(ttlMinutes), meta.ip],
        );
      });
      try {
        await mailCode(user, code, locale);
      } catch (e: any) {
        await db.q('DELETE FROM login_challenges WHERE id = $1', [id]);
        deps.log('OTP mail failed:', e?.message ?? e);
        throw new OtpError('otp_mail_failed', 'mail_failed', 502);
      }
      // housekeeping: challenges are useless a day after they expire
      await db.q("DELETE FROM login_challenges WHERE expires_at < now() - interval '1 day'");
      return { challenge: token, expiresIn: ttlMinutes * 60, resendIn: RESEND_COOLDOWN_S };
    },

    /**
     * Check a code. Returns the admin id, and the password's hash as it was when the code was used
     * (the session is only given while it still is); throws OtpError otherwise.
     */
    async verify(token: string, code: string): Promise<{ adminId: number; passwordHash: string }> {
      const id = sha(String(token ?? ''));
      // the attempt is counted first: only a counted one is compared
      const c = await db.one<{ code_hash: string; attempts: number }>(
        `UPDATE login_challenges SET attempts = attempts + 1
          WHERE id = $1 AND consumed_at IS NULL AND expires_at >= now() AND attempts < $2
          RETURNING code_hash, attempts`,
        [id, maxAttempts],
      );
      if (!c) {
        const why = await db.one<any>(
          'SELECT consumed_at, expires_at < now() AS expired FROM login_challenges WHERE id = $1',
          [id],
        );
        if (!why || why.consumed_at) throw new OtpError('otp_invalid_challenge', 'invalid_challenge');
        if (why.expired) throw new OtpError('otp_expired', 'expired');
        throw new OtpError('otp_locked', 'locked', 429);
      }
      const clean = String(code ?? '').replace(/\D/g, '');
      if (clean.length !== 6 || !sameHash(codeHash(id, clean), c.code_hash)) {
        const left = maxAttempts - c.attempts;
        const err =
          left <= 0
            ? new OtpError('otp_locked', 'locked', 429)
            : new OtpError('otp_wrong_code', 'wrong_code', 400, { left });
        err.wrongCode = true;
        throw err;
      }
      // single use: only the first concurrent request wins
      const ok = await db.one<{ admin_id: number; password_hash: string }>(
        `UPDATE login_challenges l SET consumed_at = now() FROM admins a
          WHERE l.id = $1 AND l.consumed_at IS NULL AND a.id = l.admin_id RETURNING l.admin_id, a.password_hash`,
        [id],
      );
      if (!ok) throw new OtpError('otp_invalid_challenge', 'invalid_challenge');
      return { adminId: ok.admin_id, passwordHash: ok.password_hash };
    },

    /** Who a challenge belongs to (for the activity log of a failed code). */
    async owner(token: string) {
      return db.one<{ id: number; email: string; name: string }>(
        'SELECT a.id, a.email, a.name FROM login_challenges l JOIN admins a ON a.id = l.admin_id WHERE l.id = $1',
        [sha(String(token ?? ''))],
      );
    },

    /** Send a fresh code for the same challenge (cooldown and cap). */
    async resend(token: string, locale: string) {
      const id = sha(String(token ?? ''));
      const c = await db.one<any>(
        `SELECT l.*, a.email, a.name, extract(epoch FROM now() - l.last_sent_at)::int AS since
           FROM login_challenges l JOIN admins a ON a.id = l.admin_id WHERE l.id = $1`,
        [id],
      );
      if (!c || c.consumed_at || c.attempts >= maxAttempts)
        throw new OtpError('otp_invalid_challenge', 'invalid_challenge');
      if (c.since < RESEND_COOLDOWN_S)
        throw new OtpError('otp_cooldown', 'cooldown', 429, { seconds: RESEND_COOLDOWN_S - c.since });
      if (c.sends >= MAX_SENDS) throw new OtpError('otp_too_many_sends', 'too_many_sends', 429);
      // the send is claimed before the e-mail leaves: of several requests together, one sends
      const claimed = await db.one(
        `UPDATE login_challenges SET sends = sends + 1, last_sent_at = now()
          WHERE id = $1 AND sends = $2 AND consumed_at IS NULL RETURNING id`,
        [id, c.sends],
      );
      if (!claimed) throw new OtpError('otp_cooldown', 'cooldown', 429, { seconds: RESEND_COOLDOWN_S });
      const code = newCode();
      try {
        await mailCode({ email: c.email, name: c.name }, code, locale);
      } catch (e: any) {
        // the code sent before is still the right one
        await db.q('UPDATE login_challenges SET sends = sends - 1, last_sent_at = $2 WHERE id = $1', [
          id,
          c.last_sent_at,
        ]);
        deps.log('OTP mail failed:', e?.message ?? e);
        throw new OtpError('otp_mail_failed', 'mail_failed', 502);
      }
      await db.q(
        `UPDATE login_challenges SET code_hash = $1,
                expires_at = now() + ($2 || ' minutes')::interval WHERE id = $3`,
        [codeHash(id, code), String(ttlMinutes), id],
      );
      return {
        adminId: c.admin_id as number,
        email: c.email as string,
        name: c.name as string,
        expiresIn: ttlMinutes * 60,
        resendIn: RESEND_COOLDOWN_S,
      };
    },
  };
}
