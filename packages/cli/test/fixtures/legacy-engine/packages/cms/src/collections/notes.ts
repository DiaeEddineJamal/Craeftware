import { f, type CollectionDef } from '../types';

export const notes: CollectionDef = {
  name: 'notes',
  label: 'Notes',
  singular: 'note',
  titleField: 'title',
  route: '/notes/:slug',
  fields: [f.text('title', 'Titre'), f.text('slug', 'Adresse'), f.rich('body', 'Texte'), f.ref('related', 'Liée', 'notes')],
  defaults: [],
};
