import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderAt, Route } from '@/test/render';
import { ChoosePassword, ForgotPassword } from './ChoosePassword';

const LINK = '/#token=abc123';
const routes = (
  <>
    <Route path="/forgot" element={<ForgotPassword />} />
    <Route path="/reset" element={<ChoosePassword kind="reset" />} />
    <Route path="/invitation" element={<ChoosePassword kind="invitation" />} />
    <Route path="/sign-in" element={<p>sign in page</p>} />
  </>
);

beforeEach(() => window.history.replaceState(null, '', LINK));
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('a forgotten password', () => {
  it('shows the API’s answer, which says nothing about the account', async () => {
    const { calls } = mockApi({
      'GET /api/auth/options': () => ({ reset: true }),
      'POST /api/auth/password/forgot': () => ({ ok: true, message: 'Si un compte existe…' }),
    });
    renderAt('/forgot', routes);
    fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: 'a@b.ma' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer le lien' }));
    expect(await screen.findByText('Si un compte existe…')).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ path: '/api/auth/password/forgot', body: { email: 'a@b.ma' } });
  });

  it('says to ask an administrator when no e-mail can leave', async () => {
    mockApi({ 'GET /api/auth/options': () => ({ reset: false }) });
    renderAt('/forgot', routes);
    expect(await screen.findByText(/Demandez à un administrateur/)).toBeTruthy();
    expect(screen.queryByLabelText('E-mail')).toBeNull();
  });

  it('takes the secret off the address, then saves the password', async () => {
    const { calls } = mockApi({
      'POST /api/auth/password/check': () => ({ email: 'a•••z@b.ma' }),
      'POST /api/auth/password/reset': () => ({ ok: true }),
    });
    renderAt('/reset', routes);
    fireEvent.change(await screen.findByLabelText('Nouveau mot de passe'), { target: { value: 'Violet-harbour-42' } });
    expect(window.location.hash).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }));
    expect(await screen.findByText('Mot de passe changé')).toBeTruthy();
    expect(calls.at(-1)?.body).toEqual({ token: 'abc123', password: 'Violet-harbour-42' });
  });

  it('offers a new link when this one no longer works', async () => {
    mockApi({ 'POST /api/auth/password/check': () => [400, { error: 'x', code: 'link_invalid' }] });
    renderAt('/reset', routes);
    expect(await screen.findByText('Ce lien ne marche plus')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Demander un nouveau lien' })).toBeTruthy();
  });
});

it('an invitation: the person gives their name and password, then signs in', async () => {
  const { calls } = mockApi({
    'POST /api/auth/invitation/check': () => ({ email: 'sara@b.ma', name: '' }),
    'POST /api/auth/invitation/accept': () => ({ email: 'sara@b.ma' }),
  });
  renderAt('/invitation', routes);
  expect(await screen.findByText(/sara@b\.ma/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Votre nom'), { target: { value: 'Sara' } });
  fireEvent.change(screen.getByLabelText('Nouveau mot de passe'), { target: { value: 'Violet-harbour-42' } });
  fireEvent.click(screen.getByRole('button', { name: 'Créer mon compte' }));
  expect(await screen.findByText('Votre compte est prêt')).toBeTruthy();
  expect(calls.at(-1)?.body).toEqual({ token: 'abc123', name: 'Sara', password: 'Violet-harbour-42' });
});
