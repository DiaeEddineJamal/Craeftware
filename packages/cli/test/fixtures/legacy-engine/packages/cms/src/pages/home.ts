import { f, type PageDef } from '../types';

export const homePage: PageDef = {
  slug: 'home',
  label: 'Accueil',
  route: '/',
  group: 'Site',
  sections: [{ key: 'hero', label: 'Ouverture', fields: [f.text('title', 'Titre'), f.image('image', 'Image'), f.text('href', 'Lien')] }],
  defaults: { hero: { title: 'Bienvenue', image: { src: '' }, href: '/notes' } },
};
