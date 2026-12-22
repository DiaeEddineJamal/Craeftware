import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newQueryClient, Providers } from '@/app/Providers';
import { mockApi } from '@/test/render';
import { hexColors, RichText } from './RichText';

afterEach(() => vi.unstubAllGlobals());

describe('rich text', () => {
  it('stores colours as hex, as the API allows', () => {
    expect(hexColors('<span style="color: rgb(49, 67, 113)">a</span>')).toBe('<span style="color: #314371">a</span>');
    expect(hexColors('<span style="color: rgba(255, 141, 21, 0.5)">a</span>')).toBe(
      '<span style="color: #ff8d15">a</span>',
    );
  });

  it('shows the content in the edited language’s direction, with Legacy’s toolbar', async () => {
    mockApi({ 'GET /api/admin/schema': () => ({ brand: { name: 'X', colors: {} } }) });
    localStorage.setItem('fk-admin-locale', 'fr');
    render(
      <Providers client={newQueryClient()}>
        <RichText id="body" value="<p>مرحبا <strong>بكم</strong></p>" onChange={() => {}} dir="rtl" lang="ar" />
      </Providers>,
    );
    const box = await screen.findByRole('textbox');
    expect(box.getAttribute('dir')).toBe('rtl');
    expect(box.getAttribute('lang')).toBe('ar');
    expect(box.innerHTML).toContain('<strong>بكم</strong>');
    for (const name of ['Titre', 'Gras', 'Italique', 'Souligné', 'Lien', 'Liste à puces', 'Citation'])
      expect(screen.getByRole('button', { name })).toBeTruthy();
  });
});
