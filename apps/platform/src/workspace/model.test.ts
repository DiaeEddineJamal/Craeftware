import { describe, expect, it } from 'vitest';
import { buildGraph, defaultLayout, type SiteSummary } from './model';

const site: SiteSummary = {
  name: 'Acme',
  locales: [{ code: 'fr', label: 'Français', dir: 'ltr' }],
  defaultLocale: 'fr',
  brand: { name: 'Acme' },
  pages: [
    {
      slug: 'home',
      label: { fr: 'Accueil' },
      route: '/',
      blocks: true,
      sections: [
        {
          key: 'news',
          label: 'Actualités',
          fields: [{ name: 'items', type: 'reference', label: 'Articles', collection: 'news', multiple: true }],
        },
      ],
    },
  ],
  collections: [
    {
      name: 'news',
      label: 'Actualités',
      singular: 'Actualité',
      titleField: 'title',
      fields: [
        { name: 'title', type: 'text', label: 'Titre' },
        // a reference nested in a list, and one to a collection that does not exist
        {
          name: 'related',
          type: 'list',
          label: 'Liées',
          fields: [
            { name: 'item', type: 'reference', label: 'Article', collection: 'news' },
            { name: 'gone', type: 'reference', label: 'Gone', collection: 'nowhere' },
          ],
        },
      ],
    },
    {
      name: 'models',
      label: 'Modèles',
      singular: 'Modèle',
      titleField: 'name',
      fields: [{ name: 'news', type: 'reference', label: 'Actu', collection: 'news' }],
    },
  ],
  settings: [{ key: 'site', label: 'Site', fields: [{ name: 'name', type: 'text', label: 'Nom' }] }],
  forms: [{ type: 'contact', label: 'Contact', fields: [{ name: 'email', label: 'E-mail', required: true }] }],
  builder: { blocks: 17, templates: 3 },
};

describe('a project’s map', () => {
  it('marks a module’s collection with its version', () => {
    const withModule = {
      ...site,
      collections: [
        ...site.collections,
        {
          name: 'leads',
          label: 'Leads',
          singular: 'Lead',
          titleField: 'name',
          fields: [],
          module: { version: '1.2.0' },
        },
      ],
    };
    const leads = buildGraph(withModule, []).blocks.find((b) => b.id === 'collection:leads')!;
    expect(leads).toMatchObject({ provider: 'module', module: { version: '1.2.0' } });
    expect(buildGraph(withModule, []).blocks.find((b) => b.id === 'collection:news')!.provider).toBe('site');
  });

  it('has the platform modules and every block the site declares', () => {
    const { blocks } = buildGraph(site, []);
    expect(blocks.map((b) => b.id)).toEqual([
      'platform:auth',
      'platform:media',
      'platform:privacy',
      'platform:team',
      'platform:builder',
      'page:home',
      'settings:site',
      'collection:news',
      'collection:models',
      'form:contact',
    ]);
    expect(blocks.find((b) => b.id === 'platform:builder')!.lead).toEqual({
      key: 'mod_builder_lead',
      params: { blocks: 17, templates: 3 },
    });
  });

  it('links references to their collection (nested too, never to itself or a missing one), forms to personal data', () => {
    const { links } = buildGraph(site, []);
    expect(links.map((l) => l.id).sort()).toEqual(
      [
        'collection:models->collection:news',
        'form:contact->platform:privacy',
        'page:home->collection:news',
        'platform:builder->platform:privacy',
      ].sort(),
    );
  });

  it('puts the client’s hooks on the blocks they apply to', () => {
    const { blocks } = buildGraph(site, ['entry.beforeSave', 'submission.afterSave', 'customPage.beforePublish']);
    const hooks = (id: string) => blocks.find((b) => b.id === id)!.hooks;
    expect(hooks('collection:news')).toEqual(['entry.beforeSave']);
    expect(hooks('collection:models')).toEqual(['entry.beforeSave']);
    expect(hooks('form:contact')).toEqual(['submission.afterSave']);
    expect(hooks('platform:builder')).toEqual(['customPage.beforePublish']);
    expect(hooks('page:home')).toEqual([]);
  });

  it('lays blocks out in a column per kind until someone moves them', () => {
    const layout = defaultLayout(buildGraph(site, []).blocks);
    expect(layout['platform:auth']).toEqual({ x: 0, y: 0 });
    expect(layout['platform:media']).toEqual({ x: 0, y: 104 });
    expect(layout['page:home']).toEqual({ x: 232, y: 0 });
    expect(layout['collection:models']).toEqual({ x: 696, y: 104 });
    expect(layout['form:contact']).toEqual({ x: 928, y: 0 });
  });
});
