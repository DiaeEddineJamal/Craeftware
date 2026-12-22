import { describe, expect, it } from 'vitest';
import type { AdminSchema } from '@/api/schema';
import { buildNav } from './nav';
import type { Admin } from './session';

const schema = {
  collections: [
    { name: 'news', label: { fr: 'Actualités', en: 'News' } },
    { name: 'events', label: 'Événements' },
  ],
  settings: [{ key: 'site', label: 'Site' }],
} as unknown as AdminSchema;

const user = (role: string, permissions: string[]): Admin => ({
  id: 1,
  email: 'a@b.ma',
  name: 'A',
  role,
  roleLabel: role,
  permissions,
});
const paths = (nav: ReturnType<typeof buildNav>) => nav.flatMap((g) => g.items.map((i) => i.to));

describe('the menu', () => {
  it('shows a superadmin everything, with the unread count on submissions', () => {
    const nav = buildNav(schema, user('superadmin', []), 3);
    expect(paths(nav)).toEqual([
      '/',
      '/pages',
      '/custom-pages',
      '/collections/news',
      '/collections/events',
      '/settings/site',
      '/media',
      '/submissions',
      '/privacy',
      '/bin',
      '/team',
      '/activity',
    ]);
    expect(nav.flatMap((g) => g.items).find((i) => i.to === '/submissions')?.badge).toBe(3);
  });

  it('shows an editor only what their role allows, and drops empty groups', () => {
    const nav = buildNav(schema, user('editor', ['collection:news', 'media']));
    expect(paths(nav)).toEqual(['/', '/collections/news', '/media', '/bin']);
    expect(nav.map((g) => g.key)).toEqual(['home', 'content', 'management']);
  });
});
