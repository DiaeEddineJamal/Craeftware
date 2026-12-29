/*
 * Modules the spec suite is run with on every stack: one with every field type the builder offers
 * (admins only), and a small one editors see.
 */
import type { ModuleSpec } from '@craeftware/schema';

const L = (fr: string, en: string, ar: string) => ({ fr, en, ar });

/** Every field type, a list one level deep, a select, a reference to `target`. */
export const everyField = (target: string): ModuleSpec => ({
  spec: 1,
  name: 'test-drives',
  version: '1.0.0',
  label: L('Essais', 'Test drives', 'تجارب القيادة'),
  singular: L('Essai', 'Test drive', 'تجربة'),
  fields: [
    { type: 'text', name: 'customer', label: L('Client', 'Customer', 'العميل') },
    { type: 'textarea', name: 'notes', label: 'Notes' },
    { type: 'richtext', name: 'report', label: 'Rapport' },
    { type: 'url', name: 'website', label: 'Site' },
    { type: 'date', name: 'day', label: 'Date' },
    { type: 'color', name: 'paint', label: 'Couleur' },
    { type: 'number', name: 'km', label: 'Km' },
    { type: 'boolean', name: 'done', label: 'Fait' },
    { type: 'image', name: 'photo', label: 'Photo' },
    { type: 'video', name: 'clip', label: 'Vidéo' },
    { type: 'link', name: 'more', label: 'Lien' },
    {
      type: 'select',
      name: 'status',
      label: 'Statut',
      options: [
        { value: 'asked', label: L('Demandé', 'Asked', 'مطلوب') },
        { value: 'done', label: L('Fait', 'Done', 'تم') },
      ],
    },
    { type: 'reference', name: 'related', label: 'Lié', collection: target },
    { type: 'reference', name: 'others', label: 'Autres', collection: target, multiple: true },
    {
      type: 'list',
      name: 'stops',
      label: 'Étapes',
      fields: [
        { type: 'text', name: 'place', label: 'Lieu' },
        { type: 'number', name: 'minutes', label: 'Minutes' },
      ],
    },
  ],
  screen: { titleField: 'customer', imageField: 'photo', subtitleField: 'day' },
  access: { editors: false },
});

export const forEditors: ModuleSpec = {
  spec: 1,
  name: 'dealers',
  version: '1.0.0',
  label: L('Concessionnaires', 'Dealers', 'الوكلاء'),
  singular: L('Concessionnaire', 'Dealer', 'وكيل'),
  fields: [
    { type: 'text', name: 'name', label: 'Nom' },
    { type: 'text', name: 'city', label: 'Ville' },
  ],
  screen: { titleField: 'name' },
  access: { editors: true },
};
