/*
 * The mail catcher for projects run here (DECISIONS.md D109): it speaks enough SMTP for nodemailer,
 * the project's own mailer, keeps each message, and finds its sign-in code whatever the encoding.
 */
import nodemailer from 'nodemailer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readMail, startMailSink, type CaughtMail } from '../server/mailsink.js';

const caught: CaughtMail[] = [];
let sink: Awaited<ReturnType<typeof startMailSink>>;
beforeAll(async () => {
  sink = await startMailSink((m) => caught.push(m));
});
afterAll(() => sink.close());

describe('the mail catcher', () => {
  it('takes what the project sends, as its mailer does, and finds the sign-in code', async () => {
    const transport = nodemailer.createTransport({
      host: '127.0.0.1',
      port: sink.port,
      secure: false,
      ignoreTLS: true,
    });
    await transport.sendMail({
      from: 'backoffice@atlas.test',
      to: 'admin@atlas.test',
      subject: 'Votre code de connexion : 482913',
      text: 'Votre code : 482913. Il expire dans 10 minutes.',
      html: '<p>Votre code : <strong>482913</strong></p>',
    });
    expect(caught).toHaveLength(1);
    expect(caught[0]).toMatchObject({ to: 'admin@atlas.test', code: '482913' });
    expect(caught[0]!.subject).toContain('code de connexion');
  });

  it('reads base64 and quoted-printable parts, and encoded subjects', () => {
    const b64 = Buffer.from('رمزك: 731205').toString('base64');
    const mail = readMail(
      [
        'To: admin@x.test',
        'Subject: =?UTF-8?B?' + Buffer.from('رمز الدخول').toString('base64') + '?=',
        'Content-Type: multipart/alternative; boundary="b1"',
        '',
        '--b1',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        b64,
        '--b1',
        'Content-Type: text/html; charset=utf-8',
        'Content-Transfer-Encoding: quoted-printable',
        '',
        '<p>Code =3D 731205</p>',
        '--b1--',
      ].join('\r\n'),
    );
    expect(mail).toMatchObject({ to: 'admin@x.test', subject: 'رمز الدخول', code: '731205' });
  });
});
