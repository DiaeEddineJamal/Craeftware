/*
 * Sign-in (lifted from Legacy's server.ts). Step 1 checks the password; when OTP is on (default) it
 * e-mails a code and returns a challenge instead of a session. Step 2 (/otp/verify) returns the session.
 * Accounts are locked after repeated failures (security/lockout.ts), and an address that fails too
 * often waits (`signIn`), so one password cannot be tried on many accounts.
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
  sessionToken,
  setSessionCookie,
  type Ctx,
} from '../http.js';
import { t } from '../messages.js';
import { clientIp } from '../security/audit.js';
import { maskEmail, OtpError } from '../security/otp.js';
import { passwordProblem } from '../security/passwords.js';
import { addressKey } from '../security/rate-limit.js';
import { sessionUser } from '../security/rbac.js';

// compared against when the e-mail is unknown, so both cases take the same time
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);

export function authRoutes(ctx: Ctx): Router {
  const r = Router();
  const { db, lockout, otp, audit, sessions, signInLimiter: limiter } = ctx;

  /** A session for the account, null when it went, or its password changed since `passwordHash` was checked. */
  const issueSession = async (id: number, passwordHash: string) => {
    const admin = await sessionUser(db, id, ctx.permissionKeys);
    const token = admin && (await sessions.create(admin, passwordHash));
    return token ? { token, admin } : null;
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

  /*
   * The limit per address. An attempt is counted when it arrives and given back when it was right.
   * Colleagues share an office's address, so one of them (or someone on the same Wi-Fi) must not
   * lock out the others: a person who signed in from this address in the last 30 days goes on, and
   * their account keeps its own lockout; so does a person who already gave their password.
   */
  const keyOf = (req: Request) => addressKey(clientIp(req));
  const signedInHere = (req: Request, email: string) =>
    db.one(
      `SELECT 1 FROM audit_logs WHERE user_email = $1 AND action = 'auth.login' AND ip = $2
         AND created_at > now() - interval '30 days' LIMIT 1`,
      [email, clientIp(req)],
    );
  const told = new Map<string, number>();
  const addressFail = (req: Request, res: Response) => {
    const key = keyOf(req);
    const now = Date.now();
    // one line of the log per address and period, not one per attempt
    if (now - (told.get(key) ?? 0) > ctx.opts.signIn.windowMs) {
      if (told.size > 10_000) told.clear();
      told.set(key, now);
      audit(req, null, { action: 'auth.address_blocked', section: 'auth', details: { address: key } });
    }
    return sendError(ctx, req, res, 429, 'address_limited', {}, { code: 'address_limited' });
  };

  r.post('/login', async (req, res) => {
    const { email, password } = body(req);
    const counted = limiter.allow(keyOf(req));
    const key = String(email ?? '')
      .trim()
      .toLowerCase()
      .slice(0, 200);
    const u = await db.one<any>('SELECT * FROM admins WHERE lower(email) = lower($1)', [key]);
    if (!counted && !(u && (await signedInHere(req, u.email)))) return addressFail(req, res);
    const actor = { id: u?.id ?? null, email: key, name: u?.name };
    // counted before the password is compared (security/lockout.ts)
    const attempt = u ? await lockout.claim(u.id) : lockout.claimGhost(key);
    if (!attempt.ok) {
      audit(req, actor, {
        action: 'auth.login_blocked',
        section: 'auth',
        details: { reason: 'locked', minutes: attempt.minutes },
      });
      return lockedFail(req, res, attempt.minutes);
    }
    const ok = await bcrypt.compare(String(password ?? ''), u?.password_hash ?? DUMMY_HASH);
    if (!u || !ok) {
      // failed attempts are logged under the e-mail that was typed, so they show up for that person
      audit(req, actor, {
        action: 'auth.login_failed',
        section: 'auth',
        details: { reason: u ? 'wrong_password' : 'unknown_account' },
      });
      if (attempt.last) {
        if (u) audit(req, actor, { action: 'auth.locked', section: 'auth', details: { minutes: lockout.lockMinutes } });
        return lockedFail(req, res, lockout.lockMinutes);
      }
      return sendError(ctx, req, res, 401, 'login_invalid');
    }
    if (counted) limiter.forgive(keyOf(req));
    if (!ctx.opts.otp.enabled) {
      await lockout.reset(u.id);
      const s = await issueSession(u.id, u.password_hash);
      if (!s) return sendError(ctx, req, res, 401, 'account_gone');
      audit(req, s.admin, { action: 'auth.login', section: 'auth', details: { otp: false } });
      return sendSession(req, res, s);
    }
    // the wrong attempts before this one still count until the code is given
    await lockout.release(u.id);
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
    const counted = limiter.allow(keyOf(req));
    const who = await otp.owner(challenge);
    if (!who) {
      if (!counted) return addressFail(req, res);
      return sendError(ctx, req, res, 400, 'otp_invalid_challenge', {}, { code: 'invalid_challenge' });
    }
    // a code is an attempt on the account too, counted before it is compared
    const attempt = await lockout.claim(who.id);
    if (!attempt.ok) return lockedFail(req, res, attempt.minutes);
    try {
      const { adminId, passwordHash } = await otp.verify(challenge, code);
      if (counted) limiter.forgive(keyOf(req));
      // with codes on, failures are cleared only here: a correct password alone must not reset
      // the count of wrong codes
      await lockout.reset(adminId);
      const s = await issueSession(adminId, passwordHash);
      if (!s) return sendError(ctx, req, res, 401, 'session_expired');
      audit(req, s.admin, { action: 'auth.login', section: 'auth', details: { otp: true } });
      sendSession(req, res, s);
    } catch (e) {
      if (!(e instanceof OtpError)) throw e;
      if (e.code === 'wrong_code' || e.code === 'locked') {
        audit(req, who, {
          action: e.code === 'locked' ? 'auth.otp_locked' : 'auth.otp_failed',
          section: 'auth',
          details: { reason: e.code },
        });
      }
      if (!e.wrongCode) await lockout.release(who.id);
      else if (attempt.last) {
        audit(req, who, { action: 'auth.locked', section: 'auth', details: { minutes: lockout.lockMinutes } });
        return lockedFail(req, res, lockout.lockMinutes);
      }
      otpFail(req, res, e);
    }
  });

  r.post('/otp/resend', async (req, res) => {
    const counted = limiter.allow(keyOf(req));
    if (!counted && !(await otp.owner(body(req).challenge))) return addressFail(req, res);
    try {
      const x = await otp.resend(body(req).challenge, messageLocale(ctx.site, req));
      if (counted) limiter.forgive(keyOf(req));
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

  /* ---------- a forgotten password, an invitation (security/account-links.ts) */
  const { links } = ctx;

  /** What the pages before sign-in may offer. */
  r.get('/options', (_req, res) => {
    res.json({ reset: links.available });
  });

  /*
   * The same answer whether the account exists or not, sent before anything is looked up: neither its words
   * nor its time says who has an account.
   */
  r.post('/password/forgot', (req, res) => {
    if (!links.available) return sendError(ctx, req, res, 503, 'reset_unavailable', {}, { code: 'reset_unavailable' });
    if (!ctx.resetLimiter.allow(keyOf(req)))
      return sendError(ctx, req, res, 429, 'reset_limited', {}, { code: 'reset_limited' });
    const email = String(body(req).email ?? '')
      .trim()
      .slice(0, 200);
    const locale = messageLocale(ctx.site, req);
    res.json({ ok: true, message: t('reset_sent', locale) });
    ctx.later(
      links.reset.start(email, locale).then((u) => {
        if (u) audit(req, u, { action: 'auth.reset_sent', section: 'auth', details: { to: maskEmail(u.email) } });
      }),
    );
  });

  const linkFail = (req: Request, res: Response) =>
    sendError(ctx, req, res, 400, 'link_invalid', {}, { code: 'link_invalid' });

  /** Whether a link still holds, so the page says so before anyone types a password. */
  r.post('/password/check', async (req, res) => {
    const who = await links.reset.owner(body(req).token);
    if (!who) return linkFail(req, res);
    res.json({ email: maskEmail(who.email) });
  });

  r.post('/password/reset', async (req, res) => {
    const { token, password } = body(req);
    const who = await links.reset.owner(token);
    if (!who) return linkFail(req, res);
    const problem = passwordProblem(String(password ?? ''), who);
    if (problem) return sendError(ctx, req, res, 400, problem, {}, { field: 'password' });
    if (!(await links.reset.use(token, who.id, await bcrypt.hash(String(password), 10)))) return linkFail(req, res);
    // whoever reads the account's e-mail is its owner: a lock from someone's guesses ends too
    await lockout.reset(who.id);
    audit(req, who, { action: 'auth.password_reset', section: 'auth' });
    res.json({ ok: true });
  });

  r.post('/invitation/check', async (req, res) => {
    const i = await links.invitations.open(body(req).token);
    if (!i) return linkFail(req, res);
    res.json({ email: i.email, name: i.name });
  });

  r.post('/invitation/accept', async (req, res) => {
    const { token, password } = body(req);
    const i = await links.invitations.open(token);
    if (!i) return linkFail(req, res);
    const name =
      String(body(req).name ?? '')
        .trim()
        .slice(0, 120) || i.name;
    const problem = passwordProblem(String(password ?? ''), { email: i.email, name });
    if (problem) return sendError(ctx, req, res, 400, problem, {}, { field: 'password' });
    const u = await links.invitations.accept(token, name, await bcrypt.hash(String(password), 10));
    if (!u) return linkFail(req, res);
    audit(req, u, { action: 'user.join', section: 'team', targetId: u.id, targetLabel: u.email });
    res.json({ email: u.email });
  });

  const auth = authenticate(ctx);

  /** Ends this session, the cookie's or the bearer token's. Nothing to end is not an error. */
  r.post('/logout', async (req, res) => {
    const s = await sessions.read(sessionToken(req));
    if (s) await sessions.end(s.sid);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  /** Ends every session of the person, this one included. */
  r.post('/logout-everywhere', auth, async (req, res) => {
    await sessions.endAll(req.admin!.id);
    audit(req, req.admin, { action: 'auth.logout_everywhere', section: 'auth' });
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
    if (!u) return sendError(ctx, req, res, 401, 'account_gone');
    // guessing the current password counts like a sign-in
    const attempt = await lockout.claim(u.id);
    if (!attempt.ok) return lockedFail(req, res, attempt.minutes);
    if (!(await bcrypt.compare(String(current ?? ''), u.password_hash))) {
      audit(req, req.admin, { action: 'auth.password_failed', section: 'auth' });
      if (!attempt.last) return sendError(ctx, req, res, 400, 'password_current_wrong');
      audit(req, req.admin, { action: 'auth.locked', section: 'auth', details: { minutes: lockout.lockMinutes } });
      return lockedFail(req, res, lockout.lockMinutes);
    }
    await lockout.release(u.id);
    const problem = passwordProblem(String(nextPw ?? ''), u);
    if (problem) return sendError(ctx, req, res, 400, problem);
    // the person's other sessions end, this one goes on
    const hash = await bcrypt.hash(String(nextPw), 10);
    if (!(await sessions.changePassword(u.id, hash, { was: u.password_hash, keep: req.sessionId })))
      return sendError(ctx, req, res, 400, 'password_current_wrong');
    audit(req, req.admin, { action: 'auth.password', section: 'auth' });
    res.json({ ok: true });
  });

  return r;
}
