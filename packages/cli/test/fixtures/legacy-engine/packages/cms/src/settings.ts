import { f, type SettingsDef } from './types';

export const SETTINGS: SettingsDef[] = [
  { key: 'site', label: 'Site', fields: [f.text('name', 'Nom'), f.text('email', 'E-mail')], defaults: { name: 'Exemple', email: 'contact@example.test' } },
];
