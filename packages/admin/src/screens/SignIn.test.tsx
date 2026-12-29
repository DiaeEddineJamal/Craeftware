import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderAt, Route } from '@/test/render';
import { brandLook } from '@craeftware/schema';
import { safeNext, SignIn } from './SignIn';

const ADMIN = { id: 1, email: 'a@b.ma', name: 'Salma', role: 'superadmin', roleLabel: 'Super', permissions: [] };
const LOOK = { ...brandLook({ name: 'Legacy', colors: { primary: '#314371' } }), font: { family: "'Cairo Variable'" } };

afterEach(() => vi.unstubAllGlobals());

describe('sign-in', () => {
  it('signs in with the e-mailed code and goes back to the page asked for', async () => {
    let signedIn = false;
    const { calls } = mockApi({
      'GET /api/auth/me': () => (signedIn ? { admin: ADMIN } : [401, { error: 'no' }]),
      'GET /api/auth/brand': () => LOOK,
      'POST /api/auth/login': () => ({
        otpRequired: true,
        challenge: 'ch1',
        expiresIn: 600,
        resendIn: 30,
        email: 'a***@b.ma',
      }),
      'POST /api/auth/otp/verify': (b) => {
        if (b.code !== '123456') return [400, { error: 'Code incorrect.', code: 'wrong_code' }];
        signedIn = true;
        return { admin: ADMIN };
      },
    });
    renderAt(
      '/sign-in?next=/pages/home',
      <>
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/pages/home" element={<p>page home</p>} />
      </>,
    );

    // the name is in the header and in the brand panel
    expect((await screen.findAllByText('Legacy')).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'a@b.ma' } });
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuer' }));

    const code = await screen.findByLabelText('Code à 6 chiffres');
    expect(screen.getByText(/a\*\*\*@b\.ma/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Nouveau code dans 30 s/ })).toHaveProperty('disabled', true);

    fireEvent.change(code, { target: { value: '000000' } });
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Code incorrect.');

    fireEvent.change(code, { target: { value: '12-34 56' } });
    expect(await screen.findByText('page home')).toBeTruthy();

    expect(calls.find((c) => c.path === '/api/auth/login')?.body).toMatchObject({ session: 'cookie' });
    expect(calls.find((c) => c.path === '/api/auth/otp/verify')?.body).toMatchObject({ session: 'cookie' });
    await waitFor(() => expect(document.documentElement.style.getPropertyValue('--primary')).toBe('#314371'));
    expect(document.documentElement.style.getPropertyValue('--font-brand')).toBe("'Cairo Variable'");
  });

  it('never follows a next address outside the back office', async () => {
    mockApi({
      'GET /api/auth/me': () => [401, {}],
      'GET /api/auth/brand': () => LOOK,
      'POST /api/auth/login': () => ({ admin: ADMIN }),
    });
    renderAt(
      '/sign-in?next=//evil.example/x',
      <>
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/" element={<p>home</p>} />
      </>,
    );
    fireEvent.change(await screen.findByLabelText('E-mail'), { target: { value: 'a@b.ma' } });
    fireEvent.change(screen.getByLabelText('Mot de passe'), { target: { value: 'secret-pass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continuer' }));
    expect(await screen.findByText('home')).toBeTruthy();
  });

  it('reads the next address as a browser would', () => {
    for (const next of ['/pages/home?x=1', '/collections/news/3']) expect(safeNext(next), next).toBe(next);
    for (const next of [
      null,
      '',
      '//evil.test',
      '/\\evil.test',
      '\\\\evil.test',
      '/\t/evil.test',
      '/\n/evil.test',
      'https://evil.test',
      'javascript:alert(1)',
      'evil',
    ])
      expect(safeNext(next), String(next)).toBe('/');
  });
});
