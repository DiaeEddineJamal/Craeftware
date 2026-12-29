/*
 * Engine options from environment variables, for a client's server. The engine itself never reads
 * the environment (DECISIONS.md D4). The variables are listed in examples/starter/.env.example.
 */
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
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
    siteUrl: env.SITE_URL || undefined,
    // on this machine the address is known; in production a wrong guess would go out in e-mails
    adminUrl:
      env.ADMIN_URL?.trim() ||
      (env.NODE_ENV === 'production' ? undefined : `http://localhost:${num(env.PORT) ?? 4100}/admin`),
    // set by the Craeftware platform when it runs the project on this machine (D110); local origins only
    adminFrameAncestors: list(env.ADMIN_FRAME_ANCESTORS),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    storage: localDiskStorage({ dir: env.UPLOAD_DIR || 'uploads' }),
    maxStorage: num(env.UPLOAD_MAX_TOTAL_MB) ? num(env.UPLOAD_MAX_TOTAL_MB)! * 1024 * 1024 : undefined,
    mailer: smtpHost
      ? smtpMailer({
          host: smtpHost,
          port: num(env.SMTP_PORT),
          user: env.SMTP_USER,
          password: env.SMTP_PASSWORD,
          auth: bool(env.SMTP_AUTH, true),
          startTls: bool(env.SMTP_STARTTLS, true),
          startTlsRequired: env.SMTP_STARTTLS_REQUIRED ? bool(env.SMTP_STARTTLS_REQUIRED, true) : undefined,
          from: { address: env.MAIL_FROM || env.SMTP_USER || '', name: env.MAIL_FROM_NAME },
        })
      : undefined,
    emailLogo: logoFile(env.MAIL_LOGO),
    otp: {
      enabled: otpEnabled,
      ttlMinutes: num(env.OTP_TTL_MINUTES),
      maxAttempts: num(env.OTP_MAX_ATTEMPTS),
      maxPerWindow: num(env.OTP_MAX_PER_WINDOW),
    },
    lockout: { maxAttempts: num(env.LOGIN_MAX_ATTEMPTS), lockMinutes: num(env.LOGIN_LOCK_MINUTES) },
    signIn: { perIp: num(env.LOGIN_MAX_PER_ADDRESS) },
  };
}

/** MAIL_LOGO: path to a PNG or JPEG file shown at the top of the e-mails. */
function logoFile(path: string | undefined): ApiOptions['emailLogo'] {
  if (!path?.trim()) return undefined;
  const ext = extname(path).toLowerCase();
  const contentType = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : undefined;
  if (!contentType) throw new Error('MAIL_LOGO must be a .png or .jpg file');
  return { content: readFileSync(path.trim()), contentType };
}
