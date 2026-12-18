/*
 * Account lockout after repeated failed sign-ins (lifted from Legacy's lockout.ts).
 *
 * - Each wrong password (and each wrong e-mailed code) counts as a failure for the account.
 * - After `maxAttempts` failures within `lockMinutes`, the account is locked for `lockMinutes`:
 *   sign-in is refused, even with the right password.
 * - A successful sign-in resets the counter. A superadmin can unlock an account; resetting
 *   someone's password also unlocks it.
 * - E-mails that match no account get the same treatment in memory, so the responses do not
 *   reveal which e-mails exist.
 *
 * TODO(frescokit): the unknown-e-mail counters are per process (DECISIONS.md D11).
 */
import type { Db } from '../db.js';

export type Lockout = ReturnType<typeof createLockout>;

export function createLockout(db: Db, opts: { maxAttempts: number; lockMinutes: number }) {
  const { maxAttempts, lockMinutes } = opts;
  const ghosts = new Map<string, { n: number; until: number; at: number }>();
  const windowMs = lockMinutes * 60_000;

  return {
    lockMinutes,

    /** Minutes left on the account's lock, 0 when it is not locked. */
    async minutesLeft(adminId: number): Promise<number> {
      const r = await db.one<{ m: number | null }>(
        `SELECT CASE WHEN locked_until > now() THEN ceil(extract(epoch FROM locked_until - now()) / 60)::int END AS m
           FROM admins WHERE id = $1`,
        [adminId],
      );
      return r?.m ?? 0;
    },

    /** Record a failure; returns true when this failure locked the account. */
    async recordFailure(adminId: number): Promise<boolean> {
      // failures older than the lock window are forgotten (the counter restarts)
      const r = await db.one<{ locked: boolean }>(
        `WITH prev AS (SELECT id, CASE WHEN last_failed_at > now() - ($3 || ' minutes')::interval THEN failed_logins ELSE 0 END AS n
                         FROM admins WHERE id = $1)
         UPDATE admins a SET
           locked_until   = CASE WHEN prev.n + 1 >= $2 THEN now() + ($3 || ' minutes')::interval ELSE a.locked_until END,
           failed_logins  = CASE WHEN prev.n + 1 >= $2 THEN 0 ELSE prev.n + 1 END,
           last_failed_at = now()
         FROM prev WHERE a.id = prev.id RETURNING coalesce(a.locked_until > now(), false) AS locked`,
        [adminId, maxAttempts, String(lockMinutes)],
      );
      return !!r?.locked;
    },

    async reset(adminId: number) {
      await db.q('UPDATE admins SET failed_logins = 0, locked_until = NULL, last_failed_at = NULL WHERE id = $1', [
        adminId,
      ]);
    },

    ghostMinutesLeft(key: string): number {
      const g = ghosts.get(key);
      return g && g.until > Date.now() ? Math.ceil((g.until - Date.now()) / 60_000) : 0;
    },

    ghostFailure(key: string): boolean {
      const now = Date.now();
      if (ghosts.size > 10_000)
        for (const [k, g] of ghosts) if (g.until < now && now - g.at > windowMs) ghosts.delete(k);
      const g = ghosts.get(key) ?? { n: 0, until: 0, at: 0 };
      if (now - g.at > windowMs) g.n = 0;
      g.at = now;
      g.n++;
      const locked = g.n >= maxAttempts;
      if (locked) {
        g.n = 0;
        g.until = now + windowMs;
      }
      ghosts.set(key, g);
      return locked;
    },
  };
}
