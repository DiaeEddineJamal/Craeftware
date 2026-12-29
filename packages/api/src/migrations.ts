/*
 * Numbered schema migrations (DECISIONS.md D3), applied in order, each exactly once, recorded in
 * `frescokit_migrations`. A Postgres advisory lock makes concurrent starts (several instances)
 * wait for each other instead of racing, which Legacy worked around by ignoring "already exists".
 *
 * Never edit a migration that has shipped: add a new one.
 */
import type { Db } from './db.js';

export type Migration = { id: number; name: string; sql: string };

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'core',
    // Legacy's tables (db.ts, rbac.ts, audit.ts, otp.ts, lockout.ts, custom-pages.ts, page-blocks.ts),
    // in one place, plus: media.storage_key (storage adapter), custom_pages.locale and
    // translation_group (one route per language, DECISIONS.md D7), page_blocks per language (D12).
    sql: `
CREATE TABLE admins (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_failed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX admins_email_lower_idx ON admins (lower(email));

CREATE TABLE roles (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  rank INTEGER NOT NULL DEFAULT 0,
  permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE TABLE pages (
  slug TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  seo JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);

CREATE TABLE entries (
  id SERIAL PRIMARY KEY,
  collection TEXT NOT NULL,
  slug TEXT,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort INTEGER NOT NULL DEFAULT 0,
  published BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);
CREATE INDEX entries_collection_idx ON entries (collection, sort, id);
CREATE INDEX entries_slug_idx ON entries (collection, slug);

CREATE TABLE media (
  id SERIAL PRIMARY KEY,
  storage_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL DEFAULT '',
  mime TEXT NOT NULL DEFAULT '',
  size BIGINT NOT NULL DEFAULT 0,
  url TEXT NOT NULL,
  alt TEXT NOT NULL DEFAULT '',
  folder TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX media_url_idx ON media (url);

CREATE TABLE submissions (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX submissions_type_idx ON submissions (type, created_at DESC);

CREATE TABLE revisions (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT
);
CREATE INDEX revisions_ref_idx ON revisions (kind, ref, created_at DESC);

CREATE TABLE audit_logs (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id INTEGER,
  user_email TEXT,
  user_name TEXT,
  action TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT '',
  target_id TEXT,
  target_label TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC, id DESC);
CREATE INDEX audit_logs_user_idx ON audit_logs (user_email, created_at DESC);
CREATE INDEX audit_logs_section_idx ON audit_logs (section, created_at DESC);

CREATE TABLE login_challenges (
  id TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sends INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  ip TEXT
);
CREATE INDEX login_challenges_admin_idx ON login_challenges (admin_id, created_at DESC);

CREATE TABLE custom_pages (
  id SERIAL PRIMARY KEY,
  locale TEXT NOT NULL,
  translation_group TEXT NOT NULL,
  route TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  published BOOLEAN NOT NULL DEFAULT false,
  doc JSONB NOT NULL DEFAULT '{}'::jsonb,
  placements JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);
CREATE UNIQUE INDEX custom_pages_translation_idx ON custom_pages (translation_group, locale);

CREATE TABLE custom_page_previews (
  token TEXT PRIMARY KEY,
  data JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE page_blocks (
  slug TEXT NOT NULL,
  locale TEXT NOT NULL,
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT,
  PRIMARY KEY (slug, locale)
);
`,
  },
  {
    id: 2,
    name: 'privacy',
    // Law 09-08 (DECISIONS.md D21): consent proof, per-person search, retention, unsubscribe,
    // and the register of access / rectification / opposition / erasure requests.
    sql: `
ALTER TABLE submissions
  ADD COLUMN locale TEXT,
  ADD COLUMN subject TEXT,
  ADD COLUMN consent JSONB,
  ADD COLUMN marketing JSONB,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN status_at TIMESTAMPTZ,
  ADD COLUMN retain_until TIMESTAMPTZ,
  ADD COLUMN held_until TIMESTAMPTZ,
  ADD COLUMN anonymised_at TIMESTAMPTZ,
  ADD COLUMN unsubscribe_token TEXT;
UPDATE submissions SET updated_at = created_at;
CREATE INDEX submissions_subject_idx ON submissions (subject);
CREATE INDEX submissions_retain_idx ON submissions (retain_until);
CREATE UNIQUE INDEX submissions_unsubscribe_idx ON submissions (unsubscribe_token);

CREATE TABLE suppressions (
  type TEXT NOT NULL,
  subject_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (type, subject_hash)
);

CREATE TABLE privacy_requests (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  identity_checked BOOLEAN NOT NULL DEFAULT false,
  outcome TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  closed_at TIMESTAMPTZ,
  created_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
);
CREATE INDEX privacy_requests_subject_idx ON privacy_requests (subject);
`,
  },
  {
    id: 3,
    name: 'permission keys seen',
    // the permission keys the engine knew at its last start: a key new since then (a module added
    // to the site) is given to the built-in roles that would have it (security/rbac.ts)
    sql: `
CREATE TABLE permission_keys (
  key TEXT PRIMARY KEY,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`,
  },
  {
    id: 4,
    name: 'sessions',
    // sessions that can be ended (security/sessions.ts). Tokens signed before have no row: everyone
    // signs in once more after the upgrade
    sql: `
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_admin_idx ON sessions (admin_id);
`,
  },
  {
    id: 5,
    name: 'drafts',
    // drafts and Publish everywhere (drafts.ts): the columns there were are what is online, so what
    // is published stays published and what was a draft stays one. An item someone took off the site
    // is told from one never published by the activity log.
    sql: `
ALTER TABLE pages
  ADD COLUMN draft JSONB, ADD COLUMN draft_at TIMESTAMPTZ, ADD COLUMN draft_by TEXT,
  ADD COLUMN published_at TIMESTAMPTZ, ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE settings
  ADD COLUMN draft JSONB, ADD COLUMN draft_at TIMESTAMPTZ, ADD COLUMN draft_by TEXT,
  ADD COLUMN published_at TIMESTAMPTZ, ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE entries
  ADD COLUMN draft JSONB, ADD COLUMN draft_at TIMESTAMPTZ, ADD COLUMN draft_by TEXT,
  ADD COLUMN published_at TIMESTAMPTZ, ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE custom_pages
  ADD COLUMN draft JSONB, ADD COLUMN draft_at TIMESTAMPTZ, ADD COLUMN draft_by TEXT,
  ADD COLUMN published_at TIMESTAMPTZ, ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE page_blocks
  ADD COLUMN draft JSONB, ADD COLUMN draft_at TIMESTAMPTZ, ADD COLUMN draft_by TEXT,
  ADD COLUMN published_at TIMESTAMPTZ, ADD COLUMN version INTEGER NOT NULL DEFAULT 1;

UPDATE pages SET published_at = updated_at;
UPDATE settings SET published_at = updated_at;
UPDATE page_blocks SET published_at = updated_at;
UPDATE entries e SET published_at = e.updated_at
 WHERE e.published OR EXISTS (
   SELECT 1 FROM audit_logs a
    WHERE a.action = 'entry.unpublish' AND a.section = 'collection:' || e.collection AND a.target_id = e.id::text);
UPDATE custom_pages p SET published_at = p.updated_at
 WHERE p.published OR EXISTS (
   SELECT 1 FROM audit_logs a WHERE a.action = 'cpage.unpublish' AND a.target_id = p.id::text);

ALTER TABLE revisions ADD COLUMN meta JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE custom_page_previews ADD COLUMN seen_at TIMESTAMPTZ;
`,
  },
  {
    id: 6,
    name: 'account links',
    // links to choose a password: a forgotten one, an invitation (security/account-links.ts). Only the
    // hash of what the link holds is stored
    sql: `
CREATE TABLE password_resets (
  id TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);
CREATE INDEX password_resets_admin_idx ON password_resets (admin_id, created_at DESC);

CREATE TABLE invitations (
  id SERIAL PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  invited_by_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  invited_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX invitations_email_idx ON invitations (lower(email));
`,
  },
  {
    id: 7,
    name: 'translation checks',
    // an editor said a translation still fits what the default language now says (translations.ts)
    sql: `
CREATE TABLE translation_checks (
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  locale TEXT NOT NULL,
  version BIGINT NOT NULL,
  checked_by TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref, locale)
);
`,
  },
];

/** An arbitrary constant: the advisory lock key Craeftware migrations hold while they run. */
const LOCK_KEY = 4_172_026;

/** Applies pending migrations. Returns the ids applied by this call. */
export async function migrate(db: Db, migrations: Migration[] = MIGRATIONS): Promise<number[]> {
  // content is French, English and Arabic: a database in another encoding (Windows defaults to
  // WIN1252) would fail on the first Arabic text, so refuse it up front
  const enc = await db.one<{ e: string }>(
    'SELECT pg_encoding_to_char(encoding) AS e FROM pg_database WHERE datname = current_database()',
  );
  if (enc && enc.e !== 'UTF8')
    throw new Error(
      `The database encoding is ${enc.e}: Craeftware needs a UTF8 database (CREATE DATABASE … ENCODING 'UTF8' TEMPLATE template0).`,
    );
  return db.tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    await c.query(`CREATE TABLE IF NOT EXISTS frescokit_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    const done = new Set((await c.query<{ id: number }>('SELECT id FROM frescokit_migrations')).rows.map((r) => r.id));
    const applied: number[] = [];
    for (const m of [...migrations].sort((a, b) => a.id - b.id)) {
      if (done.has(m.id)) continue;
      await c.query(m.sql);
      await c.query('INSERT INTO frescokit_migrations (id, name) VALUES ($1, $2)', [m.id, m.name]);
      applied.push(m.id);
    }
    return applied;
  });
}
