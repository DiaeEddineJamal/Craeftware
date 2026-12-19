import { describe, expect, it } from 'vitest';
import { roleName } from './roles';

const en = (k: string) => ({ role_superadmin: 'Super administrator', role_editor: 'Editor' })[k] ?? k;

describe('roleName', () => {
  it('shows a built-in role in the interface language', () => {
    expect(roleName('superadmin', 'Super administrateur', en)).toBe('Super administrator');
    expect(roleName('editor', 'محرر', en)).toBe('Editor');
  });
  it('keeps a renamed built-in role and a custom role as the site wrote them', () => {
    expect(roleName('editor', 'Rédaction', en)).toBe('Rédaction');
    expect(roleName('sales', 'Commerciaux', en)).toBe('Commerciaux');
  });
});
