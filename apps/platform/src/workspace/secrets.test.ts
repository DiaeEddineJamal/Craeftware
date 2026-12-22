import { expect, it } from 'vitest';
import { secretIn } from './secrets';

// made up here, in pieces, so no scanner takes them for real ones
const made = (start: string, n = 40) => start + 'a1B2'.repeat(n / 4);

it('knows the usual secrets', () => {
  expect(secretIn(`use ${made('sk-ant-')} for it`)).toBe('secret_key');
  expect(secretIn(made('ghp_'))).toBe('secret_key');
  expect(secretIn('-----BEGIN RSA PRIVATE KEY-----')).toBe('secret_private_key');
  expect(secretIn('postgres://admin:hunter22@db.example.com/app')).toBe('secret_address');
  expect(secretIn(`${made('eyJ', 12)}.${made('eyJ', 12)}.${made('x', 12)}`)).toBe('secret_token');
  expect(secretIn('SMTP_PASSWORD=hunter22!x')).toBe('secret_named');
  expect(secretIn('"api_key": "a1b2c3d4e5"')).toBe('secret_named');
});

it('leaves ordinary requests and code alone', () => {
  for (const text of [
    'Add a password field to the sign-in page',
    'The token: it expires too soon',
    'const token = process.env.API_TOKEN;',
    'password: z.string().min(8)',
    'API_KEY=your-key-here',
    'http://localhost:3000/a?b=c',
    'password: required',
    'postgres://localhost:5432/app',
  ])
    expect(secretIn(text), text).toBeNull();
});
