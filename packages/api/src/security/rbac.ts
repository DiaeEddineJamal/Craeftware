/*
 * Roles and permissions (lifted from Legacy's rbac.ts).
 *
 * Permission keys come from the site definition: `pages`, `collection:<name>`, `settings:<key>`,
 * `media`, `submissions`. Superadmin always has every permission and is the only role that
 * manages the team, the roles and the activity log.
 */
import { labelText, type Label, type Site } from '@craeftware/schema';
import type { Db } from '../db.js';

export const SUPERADMIN = 'superadmin';

/** `groupKey` is stable across languages, so a back office can group permissions by it. */
export type Permission = { key: string; label: Label; group: Label; groupKey: string; description?: Label };
export type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: string;
  roleLabel: string;
  permissions: string[];
};

export function sitePermissions(site: Site): Permission[] {
  const content: Label = { en: 'Site content', fr: 'Contenu du site', ar: 'محتوى الموقع' };
  const appearance: Label = { en: 'Appearance', fr: 'Apparence', ar: 'المظهر' };
  const management: Label = { en: 'Management', fr: 'Gestion', ar: 'الإدارة' };
  const collectionsGroup: Label = { en: 'Collections', fr: 'Collections', ar: 'المجموعات' };
  return [
    {
      key: 'pages',
      label: { en: 'Site pages', fr: 'Pages du site', ar: 'صفحات الموقع' },
      group: content,
      groupKey: 'content',
      description: {
        en: 'Edit the texts, images, videos and sections of every page, and create new pages.',
        fr: 'Modifier les textes, images, vidéos et sections de toutes les pages, et créer de nouvelles pages.',
        ar: 'تعديل نصوص وصور وفيديوهات وأقسام كل الصفحات، وإنشاء صفحات جديدة.',
      },
    },
    ...site.collections.map((c) => ({
      key: `collection:${c.name}`,
      label: c.label,
      group: collectionsGroup,
      groupKey: 'collections',
    })),
    ...site.settings.map((s) => ({
      key: `settings:${s.key}`,
      label: s.label,
      group: appearance,
      groupKey: 'appearance',
      description: s.description,
    })),
    {
      key: 'media',
      label: { en: 'Media library', fr: 'Médiathèque', ar: 'مكتبة الوسائط' },
      group: management,
      groupKey: 'management',
    },
    {
      key: 'submissions',
      label: { en: 'Submissions', fr: 'Demandes reçues', ar: 'الطلبات الواردة' },
      group: management,
      groupKey: 'management',
    },
    {
      key: 'privacy',
      label: { en: 'Personal data', fr: 'Données personnelles', ar: 'المعطيات الشخصية' },
      group: management,
      groupKey: 'management',
      description: {
        en: 'Answer access, correction and erasure requests (law 09-08) and see the processing register.',
        fr: 'Répondre aux demandes d’accès, de rectification et d’effacement (loi 09-08) et consulter le registre des traitements.',
        ar: 'الرد على طلبات الولوج والتصحيح والمحو (القانون 09-08) والاطلاع على سجل المعالجات.',
      },
    },
  ];
}

/**
 * The built-in roles. `notForEditors`: collection keys of modules editors don't see (D53).
 */
export function defaultRoles(keys: string[], locale: string, notForEditors: ReadonlySet<string> = new Set()) {
  const content = keys.filter(
    (k) => (k === 'pages' || k === 'media' || k.startsWith('collection:')) && !notForEditors.has(k),
  );
  const l = (label: Label) => labelText(label, locale);
  return [
    {
      key: SUPERADMIN,
      label: l({ en: 'Super administrator', fr: 'Super administrateur', ar: 'المسؤول الأعلى' }),
      rank: 1,
      permissions: keys,
      description: l({
        en: 'Full access. The only role that manages the team, roles and permissions.',
        fr: 'Accès complet. Seul rôle qui gère l’équipe, les rôles et les permissions.',
        ar: 'صلاحيات كاملة. الدور الوحيد الذي يدير الفريق والأدوار والصلاحيات.',
      }),
    },
    {
      key: 'admin',
      label: l({ en: 'Administrator', fr: 'Administrateur', ar: 'مسؤول' }),
      rank: 2,
      permissions: keys,
      description: l({
        en: 'Manages the content, the site appearance and the submissions.',
        fr: 'Gère le contenu, l’apparence du site et les demandes reçues.',
        ar: 'يدير المحتوى ومظهر الموقع والطلبات الواردة.',
      }),
    },
    {
      key: 'editor',
      label: l({ en: 'Editor', fr: 'Éditeur', ar: 'محرر' }),
      rank: 3,
      permissions: content,
      description: l({
        en: 'Edits the site content: pages, collections and media.',
        fr: 'Modifie le contenu du site : pages, collections et médias.',
        ar: 'يعدّل محتوى الموقع: الصفحات والمجموعات والوسائط.',
      }),
    },
  ];
}

/** Effective permissions of a role: superadmin gets everything, others only known keys. */
export function permissionsOf(role: string, stored: unknown, keys: string[]): string[] {
  if (role === SUPERADMIN) return keys;
  return Array.isArray(stored) ? keys.filter((k) => stored.includes(k)) : [];
}

export const can = (user: { role: string; permissions: string[] } | undefined, perm: string) =>
  !!user && (user.role === SUPERADMIN || user.permissions.includes(perm));

/** Load a user with their current role and permissions (never trust the role stored in the token). */
export async function sessionUser(db: Db, id: number, keys: string[]): Promise<SessionUser | null> {
  const u = await db.one<any>(
    `SELECT a.id, a.email, a.name, a.role, r.label AS role_label, r.permissions
       FROM admins a LEFT JOIN roles r ON r.key = a.role WHERE a.id = $1`,
    [id],
  );
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    roleLabel: u.role_label || u.role,
    permissions: permissionsOf(u.role, u.permissions, keys),
  };
}

/**
 * Seeds the default roles (existing ones are kept) and makes sure a superadmin exists: the oldest
 * administrator is promoted when there is none.
 */
/** Collection keys the editor role doesn't get by default: modules that say so (D53). */
export const notForEditors = (site: Site) =>
  new Set(site.collections.filter((c) => c.editors === false).map((c) => `collection:${c.name}`));

export async function ensureRoles(
  db: Db,
  keys: string[],
  locale: string,
  log: (msg: string) => void,
  hidden: ReadonlySet<string> = new Set(),
) {
  const roles = defaultRoles(keys, locale, hidden);
  for (const r of roles) {
    await db.q(
      'INSERT INTO roles (key, label, description, rank, permissions) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (key) DO NOTHING',
      [r.key, r.label, r.description, r.rank, JSON.stringify(r.permissions)],
    );
  }
  // Keys new since the last start (a module added) go to the built-in roles that would have them.
  // Known keys are left alone, so a permission a superadmin took away stays away.
  const known = new Set((await db.q<{ key: string }>('SELECT key FROM permission_keys')).map((x) => x.key));
  const added = known.size ? keys.filter((k) => !known.has(k)) : [];
  for (const r of roles) {
    const grant = added.filter((k) => r.permissions.includes(k));
    if (!grant.length) continue;
    await db.q(
      `UPDATE roles SET permissions = (
         SELECT jsonb_agg(DISTINCT k) FROM jsonb_array_elements_text(permissions || $2::jsonb) AS k
       ) WHERE key = $1`,
      [r.key, JSON.stringify(grant)],
    );
    log(`${r.key}: given ${grant.join(', ')}`);
  }
  for (const k of keys) await db.q('INSERT INTO permission_keys (key) VALUES ($1) ON CONFLICT (key) DO NOTHING', [k]);
  const hasSuper = await db.one('SELECT id FROM admins WHERE role = $1 LIMIT 1', [SUPERADMIN]);
  if (!hasSuper) {
    const first = await db.one<{ id: number; email: string }>(
      `SELECT id, email FROM admins ORDER BY (role = 'admin') DESC, id ASC LIMIT 1`,
    );
    if (first) {
      await db.q('UPDATE admins SET role = $1 WHERE id = $2', [SUPERADMIN, first.id]);
      log(`${first.email} promoted to superadmin (no superadmin existed)`);
    }
  }
}
