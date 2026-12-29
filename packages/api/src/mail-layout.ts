/*
 * The look of every e-mail the back office sends (a sign-in code, a new password, an invitation): the
 * client's logo, colour and last line, in the reader's language and direction. Plain tables and inline
 * styles, so it renders the same in every mail app.
 */
import { brandLook, type Site } from '@craeftware/schema';
import type { MailMessage } from './mail.js';
import { t } from './messages.js';

export type MailLogo = { content: Uint8Array; contentType: string };
export type MailLayout = (m: {
  locale: string;
  /** The person written to; their first name opens the message. */
  name?: string | null;
  body: string;
  /** A code to copy, or a button to follow. */
  code?: string;
  button?: { label: string; href: string };
  /** What to do when the message was not expected. */
  note: string;
}) => Pick<MailMessage, 'html' | 'text' | 'attachments'>;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const lines = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

/** What it needs of a site: the platform's Brand screen draws the same message from a description of one. */
export type MailSite = Pick<Site, 'brand' | 'defaultLocale'> & {
  locale(code: string): { dir: 'ltr' | 'rtl' } | undefined;
};

export function mailLayout(site: MailSite, logo?: MailLogo): MailLayout {
  const { brand } = site;
  // on the message's white card: the same corrected colours as the back office's light theme
  const { accent, foreground, ink } = brandLook(brand).accents.light;
  const color = brand.colors?.primary ? ink : '#111111';
  const radius = Math.min(brand.radius ?? 10, 14);
  return ({ locale, name, body, code, button, note }) => {
    const dir = site.locale(locale)?.dir ?? (locale === 'ar' ? 'rtl' : 'ltr');
    const first = (name ?? '').trim().split(/\s+/)[0] ?? '';
    const hello = first
      ? t('otp_email_hello', locale, { name: first })
      : t('otp_email_hello', locale, { name: '' }).replace(/\s+([,،])/, '$1');
    const texts = brand.email?.footer as Record<string, string> | undefined;
    const footer = texts?.[locale] ?? texts?.[site.defaultLocale];
    const main = code
      ? `<tr><td style="padding:24px 0;font-family:'SF Mono',Consolas,'Courier New',monospace;font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;direction:ltr">${esc(code)}</td></tr>`
      : button
        ? `<tr><td style="padding:24px 0"><a href="${esc(button.href)}" style="display:inline-block;padding:12px 20px;border-radius:${Math.min(radius, 10)}px;background:${accent};color:${foreground};font-size:15px;font-weight:600;text-decoration:none">${esc(button.label)}</a></td></tr>
<tr><td style="padding-bottom:20px;font-size:13px;line-height:1.6;color:#71717a">${esc(t('mail_link_hint', locale))}<br><span style="direction:ltr;unicode-bidi:embed;word-break:break-all;color:#3f3f46">${esc(button.href)}</span></td></tr>`
        : '';
    const html = `<!doctype html><html lang="${esc(locale)}" dir="${dir}"><head><meta charset="utf-8"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:${radius}px;padding:32px" dir="${dir}">
<tr><td style="font-size:16px;font-weight:600;color:${color}">${
      logo
        ? `<img src="cid:brand-logo" alt="${esc(brand.name)}" height="32" style="display:block;height:32px;border:0">`
        : esc(brand.name)
    }</td></tr>
<tr><td style="padding-top:24px;font-size:15px;line-height:1.6">${esc(hello)}<br>${esc(body)}</td></tr>
${main}
<tr><td style="font-size:13px;line-height:1.6;color:#71717a">${esc(note)}</td></tr>
${footer ? `<tr><td style="padding-top:20px"><div style="border-top:1px solid #e4e4e7;padding-top:16px;font-size:12px;line-height:1.6;color:#71717a"><bdi>${lines(footer)}</bdi></div></td></tr>` : ''}
</table></td></tr></table></body></html>`;
    const text = [hello, body, code ?? button?.href, note, footer].filter(Boolean).join('\n\n');
    return {
      html,
      text,
      ...(logo
        ? {
            attachments: [
              {
                filename: logo.contentType === 'image/png' ? 'logo.png' : 'logo.jpg',
                content: logo.content,
                contentType: logo.contentType,
                cid: 'brand-logo',
              },
            ],
          }
        : {}),
    };
  };
}
