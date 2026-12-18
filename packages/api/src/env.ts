/*
 * Engine options from environment variables, for a client's server. The engine itself never reads
 * the environment (DECISIONS.md D4). The variables are listed in examples/starter/.env.example.
 */
import { parseTrustProxy, type ApiOptions } from './config.js';
import { smtpMailer } from './mail.js';
import { localDiskStorage } from './storage.js';

const bool = (v: string | undefined, fallback: boolean) =>
  v === undefined || v.trim() === '' ? fallback : !/^(0|false|no|off)$/i.test(v.trim());
const num = (v: string | undefined) => (v && /^\d+$/.test(v.trim()) ? Number(v) : undefined);
const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function configFromEnv(env: Record<string, string | undefined> = process.env): ApiOptions {
  const smtpHost = env.SMTP_HOST?.trim();
  const otpEnabled = bool(env.OTP_ENABLED, true);
  return {
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET ?? '',
    sessionTtl: env.SESSION_TTL || undefined,
    corsOrigins: list(env.CORS_ORIGINS),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    storage: localDiskStorage({ dir: env.UPLOAD_DIR || 'uploads' }),
    mailer: smtpHost
      ? smtpMailer({
          host: smtpHost,
          port: num(env.SMTP_PORT),
          user: env.SMTP_USER,
          password: env.SMTP_PASSWORD,
          auth: bool(env.SMTP_AUTH, true),
          startTls: bool(env.SMTP_STARTTLS, true),
          from: { address: env.MAIL_FROM || env.SMTP_USER || '', name: env.MAIL_FROM_NAME },
        })
      : undefined,
    otp: { enabled: otpEnabled, ttlMinutes: num(env.OTP_TTL_MINUTES) },
    lockout: { maxAttempts: num(env.LOGIN_MAX_ATTEMPTS), lockMinutes: num(env.LOGIN_LOCK_MINUTES) },
  };
}
