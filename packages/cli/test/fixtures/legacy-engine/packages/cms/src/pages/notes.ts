import { f, type PageDef } from '../types';

export const pages: PageDef[] = [
  { slug: 'notes', label: 'Notes', route: '/notes', group: 'Site', sections: [{ key: 'intro', label: 'Intro', fields: [f.rich('text', 'Texte')] }], defaults: { intro: { text: '' } } },
  { slug: 'note', label: 'Une note', route: '/notes/:slug', group: 'Site', sections: [], defaults: {} },
];
