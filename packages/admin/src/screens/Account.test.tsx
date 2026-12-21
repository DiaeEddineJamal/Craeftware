import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderAt, Route } from '@/test/render';
import { RequireSession } from '@/app/session';
import { Account } from './Account';

const ADMIN = { id: 1, email: 'a@b.ma', name: 'Salma', role: 'editor', roleLabel: 'Éditeur', permissions: [] };
// happy-dom ends Web Animations in a way motion's dialogs don't expect: without them motion uses its own
delete (Element.prototype as Partial<Element>).animate;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () =>
  renderAt(
    '/account',
    <>
      <Route
        path="/account"
        element={
          <RequireSession>
            <Account />
          </RequireSession>
        }
      />
      <Route path="/sign-in" element={<p>sign-in page</p>} />
    </>,
  );
const confirmEverywhere = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Se déconnecter partout' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Se déconnecter partout' }));
};

describe('my account', () => {
  it('signs out everywhere after a confirmation, then goes to sign-in', async () => {
    const { calls } = mockApi({
      'GET /api/auth/me': () => ({ admin: ADMIN }),
      'POST /api/auth/logout-everywhere': () => ({ ok: true }),
    });
    show();
    await confirmEverywhere();
    expect(await screen.findByText('sign-in page')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/api/auth/logout-everywhere')).toHaveLength(1);
  });

  it('says so and stays when the sessions could not be ended', async () => {
    const { calls } = mockApi({
      'GET /api/auth/me': () => ({ admin: ADMIN }),
      'POST /api/auth/logout-everywhere': () => [500, { error: 'Raté.' }],
    });
    show();
    await confirmEverywhere();
    await waitFor(() => expect(calls.some((c) => c.path === '/api/auth/logout-everywhere')).toBe(true));
    expect(screen.queryByText('sign-in page')).toBeNull();
    expect(screen.getByText('a@b.ma')).toBeTruthy();
  });

  it('asks for a new password of 12 characters', async () => {
    mockApi({ 'GET /api/auth/me': () => ({ admin: ADMIN }) });
    show();
    fireEvent.change(await screen.findByLabelText('Mot de passe actuel'), { target: { value: 'x' } });
    const next = screen.getByLabelText('Nouveau mot de passe');
    const button = screen.getByRole('button', { name: 'Changer le mot de passe' });
    fireEvent.change(next, { target: { value: 'eleven-char' } });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.change(next, { target: { value: 'twelve-chars' } });
    expect(button).toHaveProperty('disabled', false);
  });
});
