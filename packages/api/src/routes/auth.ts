/*
 * Sign-in (lifted from Legacy's server.ts). Step 1 checks the password; when OTP is on (default) it
 * e-mails a code and returns a challenge instead of a session. Step 2 (/otp/verify) returns the session.
 * Accounts are locked after repeated failures (security/lockout.ts).
 *
 * The back office sends `session: 'cookie'` with both steps: the session then goes into an
 * httpOnly cookie and the answer carries no token (DECISIONS.md D28). Other callers get the token.
 */
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router, type Request, type Response } from 'express';
import {
  authenticate,
  body,
  clearSessionCookie,
  messageLocale,
  sendError,
  setSessionCookie,
  signSession,
  type Ctx,
} from '../http.js';
import { clientIp } from '../security/audit.js';
import { maskEmail, OtpError } from '../security/otp.js';
import { sessionUser } from '../security/rbac.js';

// compared against when the e-mail is unknown, so both cases take the same time
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

export function authRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, lockout, otp, audit } = ctx;

  const issueSession = async (id: number) => {
    const admin = await sessionUser(db, id, ctx.permissionKeys);
    return admin ? { token: signSession(ctx, admin), admin } : null;
  };
  /** Answers with the session: in the cookie when the caller asked for it, else in the body. */
  const sendSession = (req: Request, res: Response, s: { token: string; admin: unknown }) => {
    if (body(req).session !== 'cookie') return res.json(s);
    setSessionCookie(res, s.token);
    res.json({ admin: s.admin });
  };
  const otpFail = (req: Request, res: Response, e: OtpError) =>
    sendError(ctx, req, res, e.status, e.key, e.params, { code: e.code });
  const lockedFail = (req: Request, res: Response, minutes: number) =>
    sendError(ctx, req, res, 429, 'locked', { minutes: Math.max(1, minutes) }, { code: 'locked' });

  r.post('/login', async (req, res) => {
    const { email, password } = body(req);
    const key = String(email ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 200);
    const u = await db.one<any>('SELECT * FROM admins WHERE lower(email) = lower($1)', [key]);
    const actor = { id: u?.id ?? null, email: key, name: u?.name };
    const locked = u ? await lockout.minutesLeft(u.id) : lockout.ghostMinutesLeft(key);
    if (locked) {
      audit(req, actor, {
        action: 'auth.login_blocked',
        section: 'auth',
        details: { reason: 'locked', minutes: locked },
      });
      return lockedFail(req, res, locked);
    }
    const ok = await bcrypt.compare(String(password ?? ''), u?.password_hash ?? DUMMY_HASH);
    if (!u || !ok) {
      const nowLocked = u ? await lockout.recordFailure(u.id) : lockout.ghostFailure(key);
      // failed attempts are logged under the e-mail that was typed, so they show up for that person
      audit(req, actor, {
        action: 'auth.login_failed',
        section: 'auth',
        details: { reason: u ? 'wrong_password' : 'unknown_account' },
      });
      if (nowLocked) {
        if (u) audit(req, actor, { action: 'auth.locked', section: 'auth', details: { minutes: lockout.lockMinutes } });
        return lockedFail(req, res, lockout.lockMinutes);
      }
      return sendError(ctx, req, res, 401, 'login_invalid');
    }
    if (!ctx.opts.otp.enabled) {
      await lockout.reset(u.id);
      const s = await issueSession(u.id);
      if (!s) return sendError(ctx, req, res, 401, 'account_gone');
      audit(req, s.admin, { action: 'auth.login', section: 'auth', details: { otp: false } });
      return sendSession(req, res, s);
    }
    try {
      const c = await otp.start(u, { ip: clientIp(req) }, messageLocale(ctx.site, req));
      audit(req, u, { action: 'auth.otp_sent', section: 'auth', details: { to: maskEmail(u.email) } });
      res.json({ otpRequired: true, ...c, email: maskEmail(u.email) });
    } catch (e) {
      if (!(e instanceof OtpError)) throw e;
      audit(req, u, { action: 'auth.otp_error', section: 'auth', details: { reason: e.code } });
      otpFail(req, res, e);
    }
  });

  r.post('/otp/verify', async (req, res) => {
    const { challenge, code } = body(req);
    try {
      const { adminId } = await otp.verify(challenge, code);
      const locked = await lockout.minutesLeft(adminId);
      if (locked) return lockedFail(req, res, locked);
      // with codes on, failures are cleared only here: a correct password alone must not reset
      // the count of wrong codes
      await lockout.reset(adminId);
      const s = await issueSession(adminId);
      if (!s) return sendError(ctx, req, res, 401, 'account_gone');
      audit(req, s.admin, { action: 'auth.login', section: 'auth', details: { otp: true } });
      sendSession(req, res, s);
    } catch (e) {
      if (!(e instanceof OtpError)) throw e;
      const who = await otp.owner(challenge);
      if (who && (e.code === 'wrong_code' || e.code === 'locked')) {
        audit(req, who, {
          action: e.code === 'locked' ? 'auth.otp_locked' : 'auth.otp_failed',
          section: 'auth',
          details: { reason: e.code },
        });
      }
      // a wrong code counts as a failed sign-in for the account too
      if (who && e.wrongCode && (await lockout.recordFailure(who.id))) {
        audit(req, who, { action: 'auth.locked', section: 'auth', details: { minutes: lockout.lockMinutes } });
        return lockedFail(req, res, lockout.lockMinutes);
      }
      otpFail(req, res, e);
    }
  });

  r.post('/otp/resend', async (req, res) => {
    try {
      const x = await otp.resend(body(req).challenge, messageLocale(ctx.site, req));
      audit(
        req,
        { id: x.adminId, email: x.email, name: x.name },
        { action: 'auth.otp_sent', section: 'auth', details: { to: maskEmail(x.email), resend: true } },
      );
      res.json({ ok: true, expiresIn: x.expiresIn, resendIn: x.resendIn });
    } catch (e) {
      if (!(e instanceof OtpError)) throw e;
      otpFail(req, res, e);
    }
  });

  const auth = authenticate(ctx);

  /** Ends a cookie session. A bearer token simply stops being sent. */
  r.post('/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  r.get('/me', auth, (req, res) => {
    res.json({ admin: req.admin });
  });

  r.put('/profile', auth, async (req, res) => {
    const name = String(body(req).name ?? '')
      .trim()
      .slice(0, 120);
    await db.q('UPDATE admins SET name = $1 WHERE id = $2', [name, req.admin!.id]);
    if (name !== req.admin!.name)
      audit(req, req.admin, { action: 'auth.profile', section: 'auth', details: { from: req.admin!.name, to: name } });
    res.json({ admin: await sessionUser(db, req.admin!.id, ctx.permissionKeys) });
  });

  r.post('/password', auth, async (req, res) => {
    const { current, next: nextPw } = body(req);
    const u = await db.one<any>('SELECT * FROM admins WHERE id = $1', [req.admin!.id]);
    if (!u || !(await bcrypt.compare(String(current ?? ''), u.password_hash)))
      return sendError(ctx, req, res, 400, 'password_current_wrong');
    if (String(nextPw ?? '').length < 8) return sendError(ctx, req, res, 400, 'password_too_short');
    await db.q('UPDATE admins SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(String(nextPw), 10), u.id]);
    audit(req, req.admin, { action: 'auth.password', section: 'auth' });
    res.json({ ok: true });
  });

  return r;
}
