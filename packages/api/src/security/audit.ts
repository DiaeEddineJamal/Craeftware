/*
 * Activity log: who did what in the back office, and when (lifted from Legacy's audit.ts).
 *
 * Every write in the admin API and every sign-in attempt is recorded. Writing a log line never
 * blocks or fails the request it describes. Only superadmins read the log.
 */
import type { Request } from 'express';
import type { Db } from '../db.js';
import type { Logger } from '../config.js';

export type AuditActor = { id: number | null; email: string; name?: string | null } | null | undefined;
export type AuditEvent = {
  /** e.g. `page.update`, `entry.delete`, `auth.login` (labels live in the back office). */
  action: string;
  /** The section, using permission keys: `pages`, `collection:news`, `settings:header`, `media`, `submissions`, `team`, `auth`. */
  section: string;
  targetId?: string | number | null;
  targetLabel?: string | null;
  details?: Record<string, unknown>;
};
export type Audit = (req: Request, actor: AuditActor, e: AuditEvent) => void;

/** Client IP: X-Forwarded-For is only honoured from trusted proxies, so it cannot be spoofed. */
export const clientIp = (req: Request) => String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '');

export function createAudit(db: Db, log: Logger): Audit & { flush(): Promise<void> } {
  const pending = new Set<Promise<unknown>>();
  const audit = (req: Request, actor: AuditActor, e: AuditEvent) => {
    const p = db
      .q(
        `INSERT INTO audit_logs (user_id, user_email, user_name, action, section, target_id, target_label, details, ip, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          actor?.id ?? null,
          actor?.email ?? null,
          actor?.name ?? null,
          e.action,
          e.section,
          e.targetId == null ? null : String(e.targetId),
          e.targetLabel ?? null,
          JSON.stringify(e.details ?? {}),
          clientIp(req),
          String(req.headers['user-agent'] ?? '').slice(0, 300),
        ],
      )
      .catch((err) => log.error('audit log failed:', err?.message ?? err))
      .finally(() => pending.delete(p));
    pending.add(p);
  };
  /** Wait for the log lines still being written (tests, shutdown). */
  audit.flush = async () => {
    await Promise.all([...pending]);
  };
  return audit;
}

const strip = (s: unknown) =>
  String(s ?? '')
    .replace(/<[^>]+>/g, '')
    .trim();

/** Short plain text for a log label. */
export const plain = (s: unknown, max = 140) => {
  const t = strip(typeof s === 'object' && s !== null ? Object.values(s)[0] : s);
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

/**
 * Labels of the top-level keys that differ between two documents.
 * `labels` maps a key (page section key, or field name) to its label.
 */
export function changedKeys(before: any, after: any, labels: Record<string, string>): string[] {
  const a = before && typeof before === 'object' ? before : {};
  const b = after && typeof after === 'object' ? after : {};
  const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
  const out: string[] = [];
  for (const k of keys) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue;
    const label = labels[k] ?? k;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}
