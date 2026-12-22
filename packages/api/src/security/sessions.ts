/*
 * Back-office sessions that can be ended. A session is a signed token and a row: signing out, a
 * password change, an administrator's reset or a deleted account removes rows, and a token
 * without its row is refused at once, on every instance.
 */
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { Db } from '../db.js';

export type Sessions = ReturnType<typeof createSessions>;

export function createSessions(db: Db, opts: { jwtSecret: string; sessionTtl: string }) {
  return {
    /**
     * A session's token, or null when the password changed (or the account went) since
     * `passwordHash` was read: the row is locked while the session is written, so a sign-in racing
     * a reset never outlives it.
     */
    async create(user: { id: number; email: string }, passwordHash: string): Promise<string | null> {
      const sid = crypto.randomUUID();
      const token = jwt.sign({ id: user.id, email: user.email, sid }, opts.jwtSecret, {
        expiresIn: opts.sessionTtl as jwt.SignOptions['expiresIn'],
      });
      const { exp } = jwt.decode(token) as { exp: number };
      const row = await db.one(
        `WITH a AS (SELECT id FROM admins WHERE id = $2 AND password_hash = $3 FOR SHARE)
         INSERT INTO sessions (id, admin_id, expires_at) SELECT $1, a.id, to_timestamp($4) FROM a RETURNING id`,
        [sid, user.id, passwordHash, exp],
      );
      await db.q('DELETE FROM sessions WHERE expires_at < now()');
      return row ? token : null;
    },

    /** Who a token belongs to, null when it is forged, expired, ended, or from before sessions had rows. */
    async read(token: string): Promise<{ id: number; sid: string; active: boolean } | null> {
      let p: { id?: unknown; sid?: unknown };
      try {
        p = jwt.verify(token, opts.jwtSecret, { algorithms: ['HS256'] }) as typeof p;
      } catch {
        return null;
      }
      const id = Number(p.id);
      if (typeof p.sid !== 'string' || !Number.isInteger(id)) return null;
      const row = await db.one('SELECT 1 FROM sessions WHERE id = $1 AND admin_id = $2 AND expires_at > now()', [
        p.sid,
        id,
      ]);
      return { id, sid: p.sid, active: !!row };
    },

    async end(sid: string) {
      await db.q('DELETE FROM sessions WHERE id = $1', [sid]);
    },

    /** Ends every session of a person, and the sign-ins waiting for their code. */
    async endAll(adminId: number) {
      await db.tx(async (c) => {
        await c.query('SELECT 1 FROM admins WHERE id = $1 FOR NO KEY UPDATE', [adminId]);
        await c.query('DELETE FROM login_challenges WHERE admin_id = $1', [adminId]);
        await c.query('DELETE FROM sessions WHERE admin_id = $1', [adminId]);
      });
    },

    /**
     * Stores a new password and ends the person's sessions (all but `keep`) and their sign-ins
     * under way. `was`: only while the password is still that one. False when nothing changed.
     */
    async changePassword(adminId: number, hash: string, o: { was?: string; keep?: string } = {}): Promise<boolean> {
      return db.tx(async (c) => {
        const r = await c.query(
          'UPDATE admins SET password_hash = $2 WHERE id = $1 AND ($3::text IS NULL OR password_hash = $3)',
          [adminId, hash, o.was ?? null],
        );
        if (!r.rowCount) return false;
        await c.query('DELETE FROM login_challenges WHERE admin_id = $1', [adminId]);
        // a link to choose a password sent before this change must not undo it
        await c.query('UPDATE password_resets SET used_at = now() WHERE admin_id = $1 AND used_at IS NULL', [adminId]);
        await c.query('DELETE FROM sessions WHERE admin_id = $1 AND ($2::text IS NULL OR id <> $2)', [
          adminId,
          o.keep ?? null,
        ]);
        return true;
      });
    },
  };
}
