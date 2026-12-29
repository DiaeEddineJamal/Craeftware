import { expect, it } from 'vitest';
import { secretIn, secretsOf } from './secrets';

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

it('finds each secret whole, with the name it was given (D211)', () => {
  const key = made('sk-ant-');
  expect(secretsOf(`stripeKey_token = "${key}" and again ${key}`)).toEqual([{ value: key, name: 'stripeKey_token' }]);
  expect(secretsOf(`db: postgres://me:hunter22@host/db then ${key}`).map((x) => x.value)).toEqual([
    'postgres://me:hunter22@host/db',
    key,
  ]);
  expect(secretsOf('DB_PASSWORD=Kx81mPq2z;9vRt!, then')).toEqual([{ value: 'Kx81mPq2z;9vRt!', name: 'DB_PASSWORD' }]);
  expect(secretsOf(`password: "abcdefgh9 and ,more" x`)[0]!.value).toBe('abcdefgh9 and ,more');
  expect(secretsOf('password = your-password')).toEqual([]);
  expect(secretsOf('-----BEGIN PRIVATE KEY-----\nabc')).toEqual([]);
});

it('does not take a variable’s name for its value', () => {
  expect(secretIn('use stripe_token=STRIPE_KEY for it')).toBeNull();
  expect(secretIn('password=HUNTER22X')).toBe('secret_named');
});
