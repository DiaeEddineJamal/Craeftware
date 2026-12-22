/*
 * Outgoing e-mail. The engine only needs `send`; `smtpMailer` is the SMTP implementation
 * (lifted from Legacy's mailer.ts), and tests pass a mailer that keeps messages in memory.
 */
import nodemailer, { type Transporter } from 'nodemailer';

/** An inline image, shown in the HTML with `<img src="cid:<cid>">`. */
export type MailAttachment = { filename: string; content: Uint8Array; contentType: string; cid: string };
export type MailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
  /** The sender's name from the client's brand; without it, the mailer's own (MAIL_FROM_NAME). */
  fromName?: string;
};
export type Mailer = { send(message: MailMessage): Promise<void> };

export type SmtpConfig = {
  host: string;
  port?: number;
  user?: string;
  password?: string;
  /** Send the username and password. Default true. */
  auth?: boolean;
  /** STARTTLS on port 587 (port 465 uses implicit TLS). Default true. */
  startTls?: boolean;
  startTlsRequired?: boolean;
  from: { address: string; name?: string };
};

export function smtpMailer(cfg: SmtpConfig): Mailer {
  const port = cfg.port ?? 587;
  const startTls = cfg.startTls ?? true;
  let transporter: Transporter | null = null;
  const transport = () =>
    (transporter ??= nodemailer.createTransport({
      host: cfg.host,
      port,
      secure: port === 465,
      requireTLS: port !== 465 && (cfg.startTlsRequired ?? startTls),
      ignoreTLS: port !== 465 && !startTls,
      auth: cfg.auth === false ? undefined : { user: cfg.user ?? '', pass: cfg.password ?? '' },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
    }));
  return {
    async send({ fromName, ...m }) {
      await transport().sendMail({
        from: { name: fromName ?? cfg.from.name ?? '', address: cfg.from.address },
        ...m,
        attachments: m.attachments?.map((a) => ({ ...a, content: Buffer.from(a.content) })),
      });
    },
  };
}
