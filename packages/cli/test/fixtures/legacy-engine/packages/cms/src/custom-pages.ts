/* The page builder, in the engine's shape: blocks, layouts, colours. */
import { f } from './types';

export const LAYOUTS = [
  { key: '1', label: 'Une colonne', cols: [12] },
  { key: '1-1', label: 'Deux colonnes', cols: [6, 6] },
];
export const SECTION_BG = [{ value: 'white', label: 'Blanc', swatch: '#FFFFFF' }];
export const SECTION_SPACE = [{ value: 'md', label: 'Normal' }];
export const HERO_STYLES = [{ value: 'plain', label: 'Simple' }];
export const BLOCK_CATEGORIES = ['Texte', 'Formulaires'];
export const BLOCKS = [
  { type: 'text', label: 'Texte', description: 'Un paragraphe.', category: 'Texte', icon: 'Text', fields: [f.rich('text', 'Texte')], defaults: { text: '' } },
  { type: 'form', label: 'Formulaire', description: 'Un formulaire.', category: 'Formulaires', icon: 'Form', fields: [f.text('title', 'Titre')], defaults: { title: '' } },
];
export const TEMPLATE_PAGES = ['note'];
export const canHaveBlocks = (slug: string) => !TEMPLATE_PAGES.includes(slug);
