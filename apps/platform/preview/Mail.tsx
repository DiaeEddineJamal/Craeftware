/* An invitation, as the engine writes and sends it (packages/api): its logo, coloured button and last line. */
import { useEffect, useRef } from 'react';
import { mailLayout } from '../../../packages/api/src/mail-layout';
import { t } from '../../../packages/api/src/messages';
import type { PreviewState } from './protocol';

export function Mail({ state: { mail, look, site, locale, words } }: { state: PreviewState }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const p = { site: look.name, by: words.someone, days: 3 };
  const { html } = mailLayout(
    {
      brand: mail.brand,
      defaultLocale: (site?.defaultLocale ?? 'fr') as 'fr',
      locale: (code) => site?.locales.find((l) => l.code === code),
    },
    mail.logo ? { content: new Uint8Array(), contentType: 'image/png' } : undefined,
  )({
    locale,
    body: t('invite_email_body', locale, p),
    button: { label: t('invite_email_button', locale), href: 'https://example.com/admin/invitation' },
    note: t('invite_email_note', locale),
  });
  // a message carries its logo inside it; here it is at an address
  const shown = mail.logo ? html!.replace('cid:brand-logo', () => mail.logo!) : html!;
  useEffect(() => {
    document.documentElement.classList.remove('dark');
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);
  useEffect(() => {
    // written in place: a new srcdoc at each letter would flash
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(shown);
    doc.close();
  }, [shown]);
  return (
    <div className="flex h-svh flex-col bg-white text-[#18181b]">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-b border-[#e4e4e7] px-6 py-4 text-sm">
        <dt className="text-[#71717a]">{words.from}</dt>
        <dd className="truncate font-medium">
          <bdi>{words.sender}</bdi>
        </dd>
        <dt className="text-[#71717a]">{words.subject}</dt>
        <dd className="truncate">{t('invite_email_subject', locale, p)}</dd>
      </dl>
      <iframe ref={frame} title={words.subject} className="min-h-0 w-full flex-1 border-0" />
    </div>
  );
}
