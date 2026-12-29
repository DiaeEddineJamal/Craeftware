/*
 * Account lockout after repeated failed sign-ins (lifted from Legacy's lockout.ts).
 *
 * - An attempt is counted before the password (or the e-mailed code) is compared, in one statement:
 *   attempts arriving together cannot all pass a check made before any of them was counted. A
 *   right password gives its attempt back; a wrong one stays counted.
 * - After `maxAttempts` failures within `lockMinutes`, the account is locked for `lockMinutes`:
 *   sign-in is refused, even with the right password.
 * - A completed sign-in resets the counter. A superadmin can unlock an account; resetting
 *   someone's password also unlocks it.
 * - E-mails that match no account get the same treatment in memory, so the responses do not
 *   reveal which e-mails exist.
 *
 * TODO(craeftware): the unknown-e-mail counters are per process (DECISIONS.md D11).
 */
import type { Db } from '../db.js';

export type Lockout = ReturnType<typeof createLockout>;

/**
 * An attempt: refused because the account is locked (for `minutes`), or counted. `last`: it is the
 * last one allowed, and the account is locked unless it turns out right.
 */
export type Attempt = { ok: false; minutes: number } | { ok: true; last: boolean };

export function createLockout(db: Db, opts: { maxAttempts: number; lockMinutes: number }) {
  const { maxAttempts, lockMinutes } = opts;
  const ghosts = new Map<string, { n: number; until: number; at: number }>();
  const windowMs = lockMinutes * 60_000;

  return {
    lockMinutes,

    /** Counts an attempt, before anything is compared. Only a counted attempt may go on. */
    async claim(adminId: number): Promise<Attempt> {
      // failures older than the window, or that led to a lock now over, are forgotten
      const n = `(CASE WHEN last_failed_at > now() - ($3 || ' minutes')::interval AND locked_until IS NULL
                       THEN failed_logins ELSE 0 END + 1)`;
      const r = await db.one<{ last: boolean }>(
        `UPDATE admins SET
           failed_logins  = ${n},
           locked_until   = CASE WHEN ${n} >= $2 THEN now() + ($3 || ' minutes')::interval END,
           last_failed_at = now()
         WHERE id = $1 AND (locked_until IS NULL OR locked_until <= now())
         RETURNING locked_until IS NOT NULL AS last`,
        [adminId, maxAttempts, String(lockMinutes)],
      );
      if (r) return { ok: true, last: r.last };
      const l = await db.one<{ m: number | null }>(
        'SELECT ceil(extract(epoch FROM locked_until - now()) / 60)::int AS m FROM admins WHERE id = $1',
        [adminId],
      );
      return { ok: false, minutes: Math.max(1, l?.m ?? 1) };
    },

    /** Gives back a counted attempt that was not a failure, and lifts the lock it alone caused. */
    async release(adminId: number) {
      await db.q(
        `UPDATE admins SET failed_logins = greatest(failed_logins - 1, 0),
                locked_until = CASE WHEN failed_logins - 1 < $2 THEN NULL ELSE locked_until END
          WHERE id = $1`,
        [adminId, maxAttempts],
      );
    },

    async reset(adminId: number) {
      await db.q('UPDATE admins SET failed_logins = 0, locked_until = NULL, last_failed_at = NULL WHERE id = $1', [
        adminId,
      ]);
    },

    /** `claim` for an e-mail without an account. */
    claimGhost(key: string): Attempt {
      const now = Date.now();
      if (ghosts.size > 10_000)
        for (const [k, g] of ghosts) if (g.until < now && now - g.at > windowMs) ghosts.delete(k);
      const g = ghosts.get(key) ?? { n: 0, until: 0, at: 0 };
      if (g.until > now) return { ok: false, minutes: Math.ceil((g.until - now) / 60_000) };
      if (now - g.at > windowMs) g.n = 0;
      g.at = now;
      g.n++;
      const last = g.n >= maxAttempts;
      if (last) {
        g.n = 0;
        g.until = now + windowMs;
      }
      ghosts.set(key, g);
      return { ok: true, last };
    },
  };
}
